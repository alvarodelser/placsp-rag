"""award_text -> `award` and `bid` (parsed, checked against the feed) -> BID_ON edges in the graph.

A resolution is parsed again when its tender or the parser changes. Only resolutions whose check is ok
reach the graph, and only bidders with a NIF, or joint ventures with their members' NIFs (MEMBER_OF);
the rest stay in the tables with the reason.
"""
import hashlib
import json
import os
import time

import structlog

from placsp.core.nif import clean, is_entity
from placsp.documents import awards, store
from placsp.storage.graph_ops import is_ute_winner, normalize_nif

log = structlog.get_logger(service="placsp")

CHUNK = 500
FRAMEWORKS = ("1", "2")     # setting up a framework agreement or a dynamic system: several companies are awarded


def known_names(con, data_dir: str) -> dict[str, set[str]]:
    """name_key -> NIFs of the companies the feed has published under that name."""
    out: dict[str, set[str]] = {}
    path = os.path.join(data_dir, "current", "company.parquet")
    for nif, names in con.execute(f"SELECT nif_norm, names FROM read_parquet('{path}')").fetchall():
        n = clean(nif)
        if not is_entity(n):
            continue
        for x in names or []:
            k = awards.name_key(x)
            if len(k) >= 4:
                out.setdefault(k, set()).add(n)
    return out


def outcome(b: awards.Bid, winners, framework: bool) -> str:
    if awards.is_winner(b, winners):
        return "won"
    if b.excluded:
        return "excluded"
    return "unknown" if framework or not winners else "lost"


def parse_new(con, data_dir: str) -> dict:
    cur = lambda t: f"read_parquet('{os.path.join(data_dir, 'current', t + '.parquet')}')"
    con.execute(f"""
        CREATE OR REPLACE TEMP TABLE todo AS
        SELECT a.key, a.entry_id, v.fp, (row_number() OVER (ORDER BY a.entry_id) - 1) // {CHUNK} AS chunk
        FROM award_text a JOIN (
            SELECT entry_id, md5(concat_ws('|', CAST(last_updated AS VARCHAR), '{awards.PARSER_VERSION}')) AS fp
            FROM {cur('tender')}) v USING (entry_id)
        WHERE a.parsed IS DISTINCT FROM v.fp""")
    chunks = con.execute("SELECT coalesce(max(chunk) + 1, 0) FROM todo").fetchone()[0]
    stats: dict[str, int] = {}
    known = known_names(con, data_dir) if chunks else {}
    for k in range(chunks):
        docs = con.execute("SELECT t.key, t.entry_id, t.fp, a.text, a.tables FROM todo t JOIN award_text a USING (key) WHERE chunk = ?", [k]).fetchall()
        ids = list({d[1] for d in docs})
        tenders = {r[0]: r[1:] for r in con.execute(
            f"SELECT entry_id, auth_nif, contracting_system_code FROM {cur('tender')} WHERE list_contains(?, entry_id)", [ids]).fetchall()}
        winners, results = {}, {}
        for e, name, nif in con.execute(f"SELECT DISTINCT entry_id, name, nif FROM {cur('winner')} WHERE list_contains(?, entry_id)", [ids]).fetchall():
            winners.setdefault(e, []).append((name, nif))
        for e, n, lots, amt in con.execute(f"""SELECT entry_id, bids_received, lot_ids, amount_tax_excl FROM {cur('result')}
                                              WHERE list_contains(?, entry_id)""", [ids]).fetchall():
            results.setdefault(e, []).append((n, lots, amt))
        award_rows, bid_rows = [], []
        for key, e, _, text, tables in docs:
            auth_nif, system = tenders[e]
            w, res = winners.get(e, []), results.get(e, [])
            received = sum(r[0] or 0 for r in res) or None
            try:
                bids = awards.parse(text, json.loads(tables), known, {clean(auth_nif)} - {None}, w)
                status = awards.check(bids, text, w, received)
                awards.validate_figures(bids, w, [r[2] for r in res if r[2]])
            except Exception as exc:  # noqa: BLE001  one resolution the parser trips on must not stop the rest
                log.warning("bids_parse_error", key=key, error=f"{type(exc).__name__}: {exc}"[:200])
                bids, status = [], "error"
            lot = (res[0][1] or ["0"])[0] if len(res) == 1 else None
            admitted = sum(not b.excluded for b in bids)
            award_rows.append([key, e, status, received, len(bids), bool(status == "ok" and len(res) == 1 and received and admitted >= received)])
            for i, b in enumerate(bids):
                bid_rows.append([key, e, i, b.name, b.nif, lot, outcome(b, w, system in FRAMEWORKS), b.price, b.score, b.rank,
                                 sorted(b.evidence), b.members, json.dumps(b.detail, ensure_ascii=False)])
            stats[status] = stats.get(status, 0) + 1
        con.execute("BEGIN")
        con.execute("DELETE FROM bid WHERE key IN (SELECT key FROM todo WHERE chunk = ?)", [k])
        con.executemany("INSERT OR REPLACE INTO award VALUES (?, ?, ?, ?, ?, ?)", award_rows)
        if bid_rows:
            con.executemany("INSERT INTO bid VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", bid_rows)
        con.execute("UPDATE award_text SET parsed = todo.fp FROM todo WHERE todo.key = award_text.key AND todo.chunk = ?", [k])
        con.execute("COMMIT")
        log.info("bids_parsed", chunk=k + 1, of=chunks)
    return stats


def ute_key(members) -> str:
    """The node of a joint venture the feed has no NIF for: its members, which make it the same one wherever it bids."""
    return "UTE-" + "-".join(sorted(set(members)))


def graph_bids(con, data_dir: str) -> dict[str, list[dict]]:
    """entry_id -> its bids for the graph, one per company and lot, for every tender with a parsed resolution.

    A joint venture read from its members' NIFs ("B1-B2 UTE ...") has no NIF of its own: it is the feed's
    UTE winner when its name says so, or when it is the only UTE of the resolution, the feed's only UTE
    winner and no other bidder was read as the winner; otherwise a node keyed by its members (ute_key).
    Its bid carries `members`, the companies that form it."""
    path = os.path.join(data_dir, "current", "winner.parquet")
    feed_nif = {}       # the node of a winner is the one the feed's NIF made, spelled its way
    feed_utes: dict[str, set[str]] = {}
    for e, name, nif in con.execute(f"SELECT DISTINCT entry_id, name, nif FROM read_parquet('{path}') WHERE entry_id IN (SELECT entry_id FROM award)").fetchall():
        if is_entity(clean(nif)):
            feed_nif[(e, clean(nif))] = normalize_nif(nif)
            feed_nif[(e, awards.loose_key(name))] = normalize_nif(nif)
            if is_ute_winner(name, nif):
                feed_utes.setdefault(e, set()).add(normalize_nif(nif))
    companies = {}      # clean NIF -> (node, name) of the companies the feed has
    path = os.path.join(data_dir, "current", "company.parquet")
    for nif, name, nodes in con.execute(f"SELECT nif_norm, name, graph_nifs FROM read_parquet('{path}')").fetchall():
        if is_entity(clean(nif)):
            companies.setdefault(clean(nif), ((nodes or [nif])[0], name))
    out: dict[str, list[dict]] = {e: [] for e, in con.execute("SELECT DISTINCT entry_id FROM award").fetchall()}
    rows = con.execute("""
            SELECT b.entry_id, b.name, b.nif, b.lot_id, b.outcome, b.price, b.score, b.rank, b.detail, d.url, b.members
            FROM bid b JOIN award a USING (key) JOIN doc d USING (key)
            WHERE a.status = 'ok' ORDER BY d.doc_date, b.key, b.idx""").fetchall()
    utes: dict[str, set] = {}       # entry_id -> the member sets of its joint ventures
    won: set[str] = set()           # tenders where a bidder with a NIF was read as the winner
    for e, _, nif, _, oc, *_, members in rows:
        if members and not nif:
            utes.setdefault(e, set()).add(tuple(sorted(members)))
        elif oc == "won":
            won.add(e)
    best: dict[tuple, dict] = {}
    for e, name, nif, lot, oc, price, score, rank, detail, url, members in rows:
        node, made = feed_nif.get((e, nif)) or (feed_nif.get((e, awards.loose_key(name))) if oc == "won" else None) or nif, False
        if members and not nif:
            node = feed_nif.get((e, awards.loose_key(name)))
            if node is None and len(utes[e]) == 1 and len(feed_utes.get(e, ())) == 1 and e not in won and oc != "excluded":
                node = next(iter(feed_utes[e]))
            if node is not None:
                oc = "won"
            else:
                node, made = ute_key(members), True
        if not node:
            continue
        b = {"nif": node, "name": name, "is_ute": bool(members) or is_ute_winner(name, node), "lot_id": lot,
             "props": {"outcome": oc, "price": price, "score": score, "rank": rank,
                       "detail": detail if detail != "[]" else None, "name_display": name,
                       "source": "award_resolution", "doc_url": url}}
        if members:     # only then, so the fingerprint of every other tender stays as it was
            b["members"] = [{"nif": companies.get(m, (m, None))[0], "name": companies.get(m, (m, None))[1]} for m in sorted(set(members))]
            if made:
                b["from_members"] = True
        prev = best.get((e, node, lot))     # a later resolution wins, without losing figures only an earlier one had
        if prev:
            for f in ("price", "score", "rank", "detail"):
                if b["props"][f] is None:
                    b["props"][f] = prev["props"][f]
        best[(e, node, lot)] = b
    for (e, _, _), b in best.items():
        out[e].append(b)
    return out


def load_graph(con, data_dir: str, sink, reload: bool = False) -> dict:
    """Write the tenders whose bids changed. A tender whose contract is not in the graph yet is tried again."""
    if reload:
        con.execute("DELETE FROM graph_state")
    state = dict(con.execute("SELECT entry_id, fp FROM graph_state").fetchall())
    stats = {"tenders": 0, "bids": 0, "not_in_graph": 0}
    todo = []
    for e, bids in graph_bids(con, data_dir).items():
        fp = hashlib.md5(json.dumps(bids, sort_keys=True).encode()).hexdigest()
        if state.get(e) != fp and (bids or e in state):
            todo.append((e, bids, fp))
    for i in range(0, len(todo), CHUNK):
        part = todo[i:i + CHUNK]
        present, n = sink.write({e: bids for e, bids, _ in part})
        rows = [[e, fp] for e, _, fp in part if e in present]
        if rows:
            con.executemany("INSERT OR REPLACE INTO graph_state VALUES (?, ?, now())", rows)
        stats["tenders"] += len(rows)
        stats["bids"] += n
        stats["not_in_graph"] += len(part) - len(rows)
    return stats


def run(data_dir: str, sink=None, reload: bool = False) -> dict:
    t0 = time.time()
    con = store.connect(data_dir)
    stats = {"parsed": parse_new(con, data_dir)}
    stats["graph"] = load_graph(con, data_dir, sink, reload) if sink is not None else "neo4j not configured"
    stats["tables"] = store.export(con, data_dir)
    con.close()
    stats["seconds"] = round(time.time() - t0, 1)
    log.info("bids_done", **stats)
    return stats
