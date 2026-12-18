"""Pure helpers for the graph explorer (stdlib only, no neo4j/FastAPI), so they test without a database.

The explorer draws a neighbourhood as {nodes, edges}:
  node ids   "contract:<syndication_id>", "authority:<id>", "company:<nif>", "lot:<lot_key>"
  edge rels  TENDERED (authority -> contract), HAS_LOT (contract -> lot),
             PARTICIPATED (company -> contract or lot) with an `outcome`: won | lost | excluded | unknown
A company's WON edge and its BID_ON edge (from an award resolution) on the same target become one
PARTICIPATED edge: what it won says the outcome, what it bid gives the price and rank.

A neighbourhood is drawn on a budget: a page of the organization's contracts (or counterparts), ranked by
`sort` (recent | amount | count), and by default only the winners of each. A contract node then says how
many companies took part (`n_bidders`) and how many of them are not drawn (`n_hidden_bidders`).
The "orgs" view leaves the contracts out: one DEALT edge (authority -> company) per pair sums up the
contracts between them: {contracts, won, amount, last}.
"""
import re

KINDS = ("contract", "authority", "company")
SORTS = ("recent", "amount", "count")
VIEWS = ("contracts", "orgs")
BIDDERS = {"all": "all", "true": "all", "1": "all", "winners": "winners", "false": "winners", "0": "winners"}
OUTCOMES = ("won", "lost", "excluded", "unknown")   # a stronger outcome first
_RANK = {o: i for i, o in enumerate(OUTCOMES)}

_WORD = re.compile(r"[0-9A-Za-zÁÉÍÓÚÜÑáéíóúüñÇç]+")


def node_id(kind: str, key: str) -> str:
    return f"{kind}:{key}"


def lucene_query(text: str) -> str | None:
    """A fulltext query where every word of `text` must start a word of the name: "limp madrid" ->
    "limp* AND madrid*". Only letters and digits get through, so nothing the user types is Lucene syntax."""
    words = [w.lower() for w in _WORD.findall(text or "")]
    if not words:
        return None
    return " AND ".join(f"{w}*" for w in words[:8])


def looks_like_id(text: str) -> str | None:
    """The text as an exact NIF / authority id, when it is one token with a digit in it."""
    t = re.sub(r"[\s.\-]", "", text or "").upper()
    return t if t and len(t) >= 5 and any(c.isdigit() for c in t) and t.isalnum() else None


def better(a: str | None, b: str | None) -> str:
    """The stronger of two outcomes (won > lost > excluded > unknown)."""
    a, b = a or "unknown", b or "unknown"
    return a if _RANK.get(a, 9) <= _RANK.get(b, 9) else b


class Graph:
    """Collects nodes and edges once each, in arrival order."""

    def __init__(self):
        self.nodes: dict[str, dict] = {}
        self.edges: dict[tuple, dict] = {}

    def node(self, kind: str, key: str | None, **props) -> str | None:
        if not key:
            return None
        nid = node_id(kind, key)
        n = self.nodes.setdefault(nid, {"id": nid, "kind": kind, "key": key})
        n.update({k: v for k, v in props.items() if v is not None})
        return nid

    def edge(self, src: str | None, dst: str | None, rel: str, **props) -> None:
        if not src or not dst:
            return
        e = self.edges.setdefault((src, dst, rel), {"src": src, "dst": dst, "rel": rel})
        if rel == "PARTICIPATED":
            e["outcome"] = better(e.get("outcome"), props.pop("outcome", None))
            e["lots"] = e.get("lots", 0) + props.pop("lots", 0)
            e["lots_won"] = e.get("lots_won", 0) + props.pop("lots_won", 0)
            if props.get("amount") is not None:
                e["amount"] = (e.get("amount") or 0) + props.pop("amount")
        for k, v in props.items():
            if v is not None and e.get(k) is None:
                e[k] = v

    def out(self, center: str | None, **meta) -> dict:
        return {"center": center, "nodes": list(self.nodes.values()), "edges": list(self.edges.values()), **meta}


def main_unit(units: list[dict]) -> dict | None:
    """The órgano a public NIF is drawn as, of the rows {au_id, depth, contracts} of its órganos: the shallowest
    in DIR3 (fewest ancestors; unknown depth last), then the one with most contracts, then the lowest id."""
    us = [u for u in units if u.get("au_id")]
    if not us:
        return None
    return min(us, key=lambda u: (u.get("depth") if u.get("depth") is not None else 99, -(u.get("contracts") or 0), str(u["au_id"])))


def add_twins(g: Graph, rows: list[dict]) -> None:
    """Rows {nif, co_name, is_ute, au_id?, au_name, org_top_level, depth, contracts} from graph_api._TWINS
    (every órgano of each public empresa) into `g`. One NIF is one public body: the empresa is marked public
    and joined by SAME_ENTITY_AS to its main órgano (main_unit), which comes along, marked main, with its nif
    and `units`, how many other órganos the NIF has. Those others are only drawn when already in `g`: then
    they carry the nif and `unit_of` (the main órgano's node id), and keep their SAME_ENTITY_AS. A node that
    was not in `g` before is marked twin_only."""
    had = set(g.nodes)
    by_nif: dict[str, list[dict]] = {}
    for r in rows:
        if r.get("nif"):
            by_nif.setdefault(r["nif"], []).append(r)
    for nif, rs in by_nif.items():
        r0 = rs[0]
        cid = g.node("company", nif, name=r0.get("co_name"), is_ute=r0.get("is_ute"), public=True)
        m = main_unit(rs)
        if not m:
            continue
        units = {u["au_id"]: u for u in rs if u.get("au_id")}
        mid = g.node("authority", m["au_id"], name=m.get("au_name"), org_top_level=m.get("org_top_level"),
                     public=True, main=True, nif=nif, units=len(units) - 1)
        g.edge(cid, mid, "SAME_ENTITY_AS")
        for aid, u in units.items():
            nid = node_id("authority", aid)
            if aid == m["au_id"] or nid not in g.nodes:
                continue
            g.node("authority", aid, name=u.get("au_name"), public=True, nif=nif, unit_of=mid)
            g.edge(cid, nid, "SAME_ENTITY_AS")
    for nid, n in g.nodes.items():
        if nid not in had:
            n["twin_only"] = True


def contract_props(c: dict) -> dict:
    return {"name": c.get("title") or c.get("expediente") or c.get("syndication_id"),
            "expediente": c.get("expediente"), "amount": c.get("budget_amount"),
            "date": c.get("award_date") or c.get("publication_date"),
            "status_code": c.get("status_code"), "contract_type_code": c.get("contract_type_code"),
            "channel": c.get("category")}   # the feed it came from: "propios" is an encargo a medio propio


def add_participation(g: Graph, rows: list[dict], lots_as_nodes: bool = False) -> None:
    """Rows of who took part in a contract: {sid, nif, name, is_ute, lot_key, outcome, amount, price, rank,
    score}. A row's lot_key is None when the bid named no lot. With lots_as_nodes the company is joined
    to the lot it took part in (when there is one), else to the contract."""
    for r in rows:
        co = g.node("company", r["nif"], name=r.get("name") or r["nif"], is_ute=r.get("is_ute"))
        on_lot = lots_as_nodes and r.get("lot_key") and node_id("lot", r["lot_key"]) in g.nodes
        dst = node_id("lot", r["lot_key"]) if on_lot else node_id("contract", r["sid"])
        if dst not in g.nodes:
            continue
        won = (r.get("outcome") or "unknown") == "won"
        g.edge(co, dst, "PARTICIPATED", outcome=r.get("outcome"),
               lots=1 if r.get("lot_key") else 0, lots_won=1 if won and r.get("lot_key") else 0,
               amount=r.get("amount") if won else None,
               price=r.get("price"), rank=r.get("rank"), score=r.get("score"))


def dedupe_rows(rows: list[dict]) -> list[dict]:
    """One row per (contract, company, lot): a WON row and a BID_ON row for the same lot join up."""
    out: dict[tuple, dict] = {}
    for r in rows:
        k = (r["sid"], r["nif"], r.get("lot_key"))
        prev = out.get(k)
        if prev is None:
            out[k] = dict(r)
            continue
        prev["outcome"] = better(prev.get("outcome"), r.get("outcome"))
        for f in ("name", "is_ute", "amount", "price", "rank", "score"):
            if prev.get(f) is None and r.get(f) is not None:
                prev[f] = r[f]
    # A bid that named no lot, from a company that also has a row on one of the contract's lots, says nothing more.
    on_lot = {(s, n) for (s, n, lk) in out if lk}
    return [r for (s, n, lk), r in out.items() if lk or (s, n) not in on_lot]


# ── Budgeted neighbourhoods: ranking, winners only, counterparts ─────────────

def bidders_mode(value: str | None) -> str:
    """"all" or "winners" from the request; the old true/false (1/0) still mean all/winners."""
    mode = BIDDERS.get(str(value if value is not None else "winners").strip().lower())
    if mode is None:
        raise ValueError(f"bidders must be all or winners, not {value!r}")
    return mode


_WHEN = "coalesce({v}.award_date, {v}.publication_date)"


def contract_order(sort: str, v: str = "ct") -> str:
    """The ORDER BY of a page of contracts: the latest first, or the largest (budget_amount, the amount
    contract_props shows) with the latest among equals; empty values last, the id breaks ties. `count`
    means nothing for single contracts, so it is `recent`."""
    when = _WHEN.format(v=v)
    by_date = f"{when} IS NULL, {when} DESC"
    if sort == "amount":
        return f"{v}.budget_amount IS NULL, {v}.budget_amount DESC, {by_date}, {v}.syndication_id"
    return f"{by_date}, {v}.syndication_id"


def counterpart_order(sort: str) -> str:
    """The ORDER BY of a page of counterparts, over the query's columns last_at (latest date), amount (won),
    n_contracts and okey (the counterpart's id, which breaks ties). Empty values last."""
    return {"amount": "amount IS NULL, amount DESC, last_at IS NULL, last_at DESC, okey",
            "count": "n_contracts DESC, last_at IS NULL, last_at DESC, okey",
            }.get(sort, "last_at IS NULL, last_at DESC, n_contracts DESC, okey")


def _ranked(items: list[dict], keys: list[tuple]) -> list[dict]:
    """`items` ordered by (getter, descending) keys, most significant first, empty values last."""
    out = list(items)
    for get, desc in reversed(keys):          # stable sorts, least significant key first
        out = sorted([x for x in out if get(x) is not None], key=get, reverse=desc) + \
              [x for x in out if get(x) is None]
    return out


def rank_contracts(cts: list[dict], sort: str) -> list[dict]:
    """Contracts (their stored properties) in the order contract_order() gives."""
    when = lambda c: c.get("award_date") or c.get("publication_date")  # noqa: E731
    keys = [(when, True), (lambda c: c.get("syndication_id"), False)]
    if sort == "amount":
        keys.insert(0, (lambda c: c.get("budget_amount"), True))
    return _ranked(cts, keys)


def rank_counterparts(rows: list[dict], sort: str) -> list[dict]:
    """Counterpart rows {key, contracts, won, amount, last} in the order counterpart_order() gives."""
    last, amount, n, key = (lambda r: r.get("last")), (lambda r: r.get("amount")), \
        (lambda r: r.get("contracts")), (lambda r: r.get("key"))
    keys = {"amount": [(amount, True), (last, True), (key, False)],
            "count": [(n, True), (last, True), (key, False)]}.get(sort, [(last, True), (n, True), (key, False)])
    return _ranked(rows, keys)


def keep_participants(rows: list[dict], mode: str, keep: str | None = None) -> list[dict]:
    """The participation rows to draw: all of them, or with "winners" the winning ones. Around a company
    (`keep`, the centre of the drawing) "winners" is narrower: every row of its own, whatever it got, and
    the winners of the lots it took part in (its partners, or who beat it), not those of the contracts'
    other lots, which only share an authority with it. A bid of its that named no lot counts as one on the
    contract's lot when the contract's winners won a single one."""
    if mode == "all":
        return list(rows)
    if keep is None:
        return [r for r in rows if r.get("outcome") == "won"]
    won_lots: dict[str, set] = {}
    for r in rows:
        if r.get("outcome") == "won" and r.get("lot_key"):
            won_lots.setdefault(r["sid"], set()).add(r["lot_key"])
    its = set()
    for r in rows:
        if r["nif"] != keep:
            continue
        if r.get("lot_key"):
            its.add((r["sid"], r["lot_key"]))
        elif len(won_lots.get(r["sid"], ())) == 1:
            its.add((r["sid"], next(iter(won_lots[r["sid"]]))))
    return [r for r in rows if r["nif"] == keep
            or (r.get("outcome") == "won" and (r["sid"], r.get("lot_key")) in its)]


def mark_bidders(g: Graph, sids: list[str], rows: list[dict], kept: list[dict]) -> None:
    """On each drawn contract: n_bidders, the companies that won or bid on it (all `rows`), and
    n_hidden_bidders, those of them not among the `kept` rows that are drawn."""
    every: dict[str, set] = {s: set() for s in sids}
    shown: dict[str, set] = {s: set() for s in sids}
    for r in rows:
        every.setdefault(r["sid"], set()).add(r["nif"])
    for r in kept:
        shown.setdefault(r["sid"], set()).add(r["nif"])
    for sid in sids:
        n = g.nodes.get(node_id("contract", sid))
        if n is not None:
            n["n_bidders"] = len(every[sid])
            n["n_hidden_bidders"] = len(every[sid] - shown[sid])


def iso(value) -> str | None:
    """A date as ISO text, whether stored as text or as a Neo4j/Python date."""
    if value is None:
        return None
    for name in ("iso_format", "isoformat"):
        f = getattr(value, name, None)
        if callable(f):
            return f()
    return str(value)


def add_dealt(g: Graph, center: str, center_kind: str, rows: list[dict]) -> None:
    """The counterparts of an authority (companies) or of a company (authorities), each joined to the
    centre by one DEALT edge authority -> company. Rows: {key, name, is_ute | org_top_level, contracts,
    won, amount, last}; amount stays null when the company won nothing there."""
    for r in rows:
        if center_kind == "authority":
            other = g.node("company", r["key"], name=r.get("name") or r["key"], is_ute=r.get("is_ute"))
            src, dst = center, other
        else:
            other = g.node("authority", r["key"], name=r.get("name") or r["key"], org_top_level=r.get("org_top_level"))
            src, dst = other, center
        if not src or not dst:
            continue
        g.edge(src, dst, "DEALT")
        g.edges[(src, dst, "DEALT")].update(contracts=r.get("contracts") or 0, won=r.get("won") or 0,
                                            amount=r.get("amount"), last=iso(r.get("last")))


# ── A node's details (the explorer's side panel) ─────────────────────────────

def top(rows: list[dict], key: str = "amount", n: int = 5, id_field: str = "id") -> list[dict]:
    """The `n` rows with the most `key` (None counts as 0), rows without an id dropped, then by name."""
    rows = [r for r in rows or [] if r.get(id_field)]
    return sorted(rows, key=lambda r: (-(r.get(key) or 0), str(r.get("name") or "")))[:n]


def cpv_divisions(rows: list[dict], n: int = 5) -> list[dict]:
    """[{code: 8-digit CPV, n}] by CPV division (first two digits), most first: {code: "90000000", n}."""
    out: dict[str, int] = {}
    for r in rows or []:
        code = str(r.get("code") or "")
        if len(code) >= 2 and code[:2].isdigit():
            div = code[:2] + "000000"
            out[div] = out.get(div, 0) + int(r.get("n") or 0)
    return [{"code": c, "n": k} for c, k in sorted(out.items(), key=lambda x: (-x[1], x[0]))[:n]]


def contract_details(ct: dict, au: dict | None, nuts: list, lots: list[dict], bidders: list) -> dict:
    """A contract as the panel shows it: its facts, authority, place, CPVs and each lot with its winners."""
    lots = sorted([lo for lo in lots or [] if lo and lo.get("lot_key")], key=lambda lo: lo["lot_key"])
    cpv = sorted({c for lo in lots for c in (lo.get("cpv") or []) if c})
    return {
        "kind": "contract", "id": ct.get("syndication_id"), "name": ct.get("title") or ct.get("expediente"),
        "expediente": ct.get("expediente"), "status_code": ct.get("status_code"), "result_code": ct.get("result_code"),
        "contract_type_code": ct.get("contract_type_code"), "procedure_code": ct.get("procedure_code"),
        "budget_amount": ct.get("budget_amount"), "estimated_value": ct.get("estimated_value"),
        "publication_date": ct.get("publication_date"), "award_date": ct.get("award_date"),
        "authority": {"id": au.get("id"), "name": au.get("name"), "org_top_level": au.get("org_top_level")} if au else None,
        "nuts": sorted(c for c in nuts or [] if c), "cpv": cpv,
        "awarded": sum((w.get("amount") or 0) for lo in lots for w in lo.get("winners") or []) or None,
        "n_bidders": len({b for b in bidders or [] if b}),
        "lots": [{"key": lo["lot_key"], "name": lo.get("name"), "amount": lo.get("amount"), "award_date": lo.get("award_date"),
                  "n_bids": lo.get("n_bids"), "sme_awarded": lo.get("sme_awarded"),
                  "lower_tender_amount": lo.get("lower_tender_amount"), "higher_tender_amount": lo.get("higher_tender_amount"),
                  "winners": top(lo.get("winners") or [], n=50, id_field="nif")} for lo in lots],
    }
