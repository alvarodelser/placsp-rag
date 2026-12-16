"""current/ register links -> Neo4j (spec 2026-12-01, §7).

Only Company and Authority nodes the feed's load created are touched; no node is ever created. For
each node this step works out the properties and edges the registers give it, compares a fingerprint
with the one in enriched.duckdb, and writes only what changed: it replaces the node's register
properties and its outgoing register edges, so what no longer holds is cleared. A node that is not in
the graph yet is skipped and counted; it is written once the load creates it. LOAD_VERSION is never
touched, so no tender is embedded again.

Authority: dir3, official_name, level, entity_type, root_dir3, root_name, ancestors[], ancestor_names[]
  (a parent-scope link writes only the ancestors), invente, invente_type, and per register
  <register>_method, _scope, _checked_at.
  (Authority)-[:PART_OF {via}]->(Authority): to the authorities linked to the nearest ancestor that buys.
Company: invente, invente_type, invente_method, invente_checked_at.
  (Company)-[:SAME_ENTITY_AS {via}]->(Authority): one body that both buys and wins.
  (Company)-[:SAME_NIF_AS]->(Company): the same cleaned NIF written another way, to the one with most awards.

Authority ids in the graph are the feed's first id (load.py), mapped to staging authorities by
authority_graph_id. When one graph id maps to several authorities, their links must agree.
"""
import collections
import hashlib
import json
import os
import time

import duckdb
import structlog

from placsp.staging.registers import ENTITY_TYPES, LEVELS, registers_dir

log = structlog.get_logger(service="placsp")

AUTHORITY_PROPS = ["dir3", "official_name", "level", "entity_type", "root_dir3", "root_name", "ancestors",
                   "ancestor_names", "invente", "invente_type", "dir3_method", "dir3_scope", "dir3_checked_at",
                   "invente_method", "invente_scope", "invente_checked_at"]
COMPANY_PROPS = ["invente", "invente_type", "invente_method", "invente_checked_at"]


def _rows(con, sql: str) -> list[dict]:
    res = con.execute(sql)
    cols = [d[0] for d in res.description]
    return [dict(zip(cols, r)) for r in res.fetchall()]


def _day(snapshot: str | None) -> str | None:
    return f"{snapshot[:4]}-{snapshot[4:6]}-{snapshot[6:8]}" if snapshot else None


def desired(data_dir: str) -> tuple[dict, dict, dict]:
    """({authority graph id: {props, part_of}}, {company graph nif: {props, same_entity, same_nif}}, counts)."""
    cur = lambda t: f"read_parquet('{os.path.join(data_dir, 'current', t + '.parquet')}')"
    reg = registers_dir(data_dir)
    con = duckdb.connect()
    counts = collections.Counter()
    if not os.path.exists(os.path.join(data_dir, "current", "authority_register.parquet")):
        return {}, {}, {"no_register_tables": 1}
    units = {u["dir3"]: u for u in _rows(con, f"SELECT * FROM read_parquet('{reg}/public_unit.parquet')")} \
        if os.path.exists(os.path.join(reg, "public_unit.parquet")) else {}
    ents = {e["invente"]: e for e in _rows(con, f"SELECT * FROM read_parquet('{reg}/public_entity.parquet')")} \
        if os.path.exists(os.path.join(reg, "public_entity.parquet")) else {}

    keys_of = collections.defaultdict(list)
    graph_of = collections.defaultdict(list)
    for r in _rows(con, f"SELECT graph_id, authority_key FROM {cur('authority_graph_id')}"):
        keys_of[r["graph_id"]].append(r["authority_key"])
        graph_of[r["authority_key"]].append(r["graph_id"])
    links = collections.defaultdict(list)          # (authority key, register) -> linked rows
    for r in _rows(con, f"SELECT * FROM {cur('authority_register')} WHERE status = 'linked'"):
        links[(r["authority_key"], r["register"])].append(r)

    # One link per graph id and register: its authorities' links, identities before parents, must agree.
    chosen = {}
    for gid, keys in keys_of.items():
        for register in ("dir3", "invente"):
            rows = [r for k in keys for r in links.get((k, register), [])]
            best = [r for r in rows if r["scope"] != "parent"] or rows
            if len({r["code"] for r in best}) == 1:
                chosen[(gid, register)] = best[0]
            elif best:
                counts[f"{register}_graph_id_conflicts"] += 1

    buyers = collections.defaultdict(set)           # unit code -> graph ids identified with it
    for (gid, register), r in chosen.items():
        if register == "dir3" and r["scope"] != "parent":
            buyers[r["code"]].add(gid)

    authorities = {}
    for gid in keys_of:
        props, part_of = {}, []
        d = chosen.get((gid, "dir3"))
        if d and d["code"] in units:
            u = units[d["code"]]
            chain = u["ancestors"] or []
            if d["scope"] == "parent":
                chain = [u["dir3"]] + list(chain)
            else:
                root = units.get(u["root"]) or (units.get(chain[-1]) if chain else u)
                props.update({"dir3": u["dir3"], "official_name": u["name"],
                              "level": LEVELS.get(u["level"], u["level"]),
                              "entity_type": ENTITY_TYPES.get(u["entity_type"], u["entity_type"]),
                              "root_dir3": root["dir3"] if root else None, "root_name": root["name"] if root else None})
            props.update({"ancestors": list(chain), "ancestor_names": [units[c]["name"] for c in chain if c in units],
                          "dir3_method": d["method"], "dir3_scope": d["scope"], "dir3_checked_at": _day(d["snapshot"])})
            for c in chain:                         # the nearest ancestor that buys
                targets = buyers.get(c, set()) - {gid}
                if targets:
                    part_of = [{"to": t, "via": c} for t in sorted(targets)]
                    break
        i = chosen.get((gid, "invente"))
        if i and i["code"] in ents:
            props.update({"invente": i["code"], "invente_type": ents[i["code"]]["type_code"],
                          "invente_method": i["method"], "invente_scope": i["scope"],
                          "invente_checked_at": _day(i["snapshot"])})
        if props or part_of:
            authorities[gid] = {"props": props, "part_of": part_of}

    companies = collections.defaultdict(lambda: {"props": {}, "same_entity": [], "same_nif": []})
    rows = _rows(con, f"SELECT nif_norm, nif_clean, graph_nifs, awards FROM {cur('company')}")
    by_norm = {r["nif_norm"]: r for r in rows}
    for r in _rows(con, f"SELECT * FROM {cur('company_public_entity')} WHERE status = 'linked'"):
        e = ents.get(r["invente"])
        for g in (by_norm.get(r["nif_norm"]) or {}).get("graph_nifs") or []:
            companies[g]["props"] = {"invente": r["invente"], "invente_type": e["type_code"] if e else None,
                                     "invente_method": "nif", "invente_checked_at": _day(r["snapshot"])}
    for r in _rows(con, f"SELECT * FROM {cur('company_authority')}"):
        for g in (by_norm.get(r["nif_norm"]) or {}).get("graph_nifs") or []:
            for gid in graph_of.get(r["authority_key"], []):
                companies[g]["same_entity"].append({"to": gid, "via": r["via"]})
    groups = collections.defaultdict(list)
    for r in rows:
        if r["nif_clean"]:
            groups[r["nif_clean"]].append(r)
    for group in groups.values():
        group.sort(key=lambda r: (-(r["awards"] or 0), r["nif_norm"]))
        nodes = [g for r in group for g in (r["graph_nifs"] or [])]
        for g in nodes[1:]:
            if g != nodes[0]:
                companies[g]["same_nif"].append({"to": nodes[0]})
    return authorities, dict(companies), dict(counts)


def _fp(d: dict) -> str:
    return hashlib.md5(json.dumps(d, sort_keys=True, default=str).encode()).hexdigest()


def run(data_dir: str, sink, reload: bool = False, chunk: int = 2000) -> dict:
    """Write what changed since the last run. sink: storage.enrich_sink.EnrichSink, or None (no Neo4j)."""
    if sink is None:
        return {"skipped": "neo4j not configured"}
    t0 = time.time()
    authorities, companies, counts = desired(data_dir)
    counts = collections.Counter(counts)
    in_graph = {"authority": sink.authority_ids(), "company": sink.company_nifs()}
    # Edges only between nodes that exist, so a node that appears later changes its neighbours' fingerprint.
    want = {"authority": {}, "company": {}}
    for gid, a in authorities.items():
        if gid not in in_graph["authority"]:
            counts["authorities_not_in_graph"] += 1
            continue
        want["authority"][gid] = {**a, "part_of": [p for p in a["part_of"] if p["to"] in in_graph["authority"]]}
    for nif, c in companies.items():
        if nif not in in_graph["company"]:
            counts["companies_not_in_graph"] += 1
            continue
        want["company"][nif] = {"props": c["props"],
                                "same_entity": sorted((x for x in c["same_entity"] if x["to"] in in_graph["authority"]),
                                                      key=lambda x: (x["to"], x["via"])),
                                "same_nif": [x for x in c["same_nif"] if x["to"] in in_graph["company"]]}

    state = duckdb.connect(os.path.join(data_dir, "enriched.duckdb"))
    state.execute("CREATE TABLE IF NOT EXISTS enriched (kind VARCHAR, id VARCHAR, fp VARCHAR, written_at TIMESTAMPTZ, "
                  "PRIMARY KEY (kind, id))")
    stats = dict(counts)
    for kind, write in (("authority", sink.write_authorities), ("company", sink.write_companies)):
        old = dict(state.execute("SELECT id, fp FROM enriched WHERE kind = ?", [kind]).fetchall())
        if reload:                                  # after a Neo4j rebuild: write everything again
            old = dict.fromkeys(old)
        todo = [{"id": i, **w} for i, w in want[kind].items() if old.get(i) != _fp(w)]
        # Nodes enriched before and not any more: their properties and edges are cleared.
        todo += [{"id": i, "props": {}, "part_of": [], "same_entity": [], "same_nif": []}
                 for i in old if i not in want[kind] and i in in_graph[kind]]
        for k in range(0, len(todo), chunk):
            part = todo[k:k + chunk]
            write(part)
            for t in part:
                if t["id"] in want[kind]:
                    state.execute("INSERT OR REPLACE INTO enriched VALUES (?, ?, ?, now())",
                                  [kind, t["id"], _fp(want[kind][t["id"]])])
                else:
                    state.execute("DELETE FROM enriched WHERE kind = ? AND id = ?", [kind, t["id"]])
        gone = [i for i in old if i not in want[kind] and i not in in_graph[kind]]
        for i in gone:                              # the node itself left the graph
            state.execute("DELETE FROM enriched WHERE kind = ? AND id = ?", [kind, i])
        stats[f"{kind}_written"] = sum(1 for t in todo if t["id"] in want[kind])
        stats[f"{kind}_cleared"] = len(todo) - stats[f"{kind}_written"]
        stats[f"{kind}_enriched"] = len(want[kind])
    state.close()
    stats["seconds"] = round(time.time() - t0, 1)
    log.info("enriched", **stats)
    return stats
