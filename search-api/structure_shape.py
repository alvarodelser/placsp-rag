"""How an órgano or an empresa sits among the others, from the public registers (DIR3, INVENTE) the ingester
writes into the graph (src/placsp/staging/enrich.py): what `/api/graph/structure` answers and what the
Red's «Estructura» view draws. Pure (stdlib and graph_shape only): tested without a database.

Graph data it reads:
  Authority props  dir3, official_name, level, entity_type, root_dir3, root_name, ancestors[] (DIR3 codes,
                   nearest first), ancestor_names[], invente, invente_type, dir3_scope ('parent': the órgano
                   was only placed under a unit, its own identity is unknown)
  Company props    invente, invente_type
  (Authority)-[:PART_OF {via}]->(Authority)        depends on: the nearest DIR3 ancestor that also buys
  (Company)-[:SAME_ENTITY_AS {via}]->(Authority)   the same public body, as winner and as buyer
  (Company)-[:SAME_NIF_AS]->(Company)              the same NIF written another way (to the canonical one)
"""
from __future__ import annotations

import graph_shape as shape

REGISTER_KEYS = ("dir3", "official_name", "level", "entity_type", "root_dir3", "root_name", "invente",
                 "invente_type", "dir3_scope")


def register(node: dict | None) -> dict | None:
    """The register facts of a node, or None when it has none."""
    if not node:
        return None
    out = {k: node.get(k) for k in REGISTER_KEYS if node.get(k) not in (None, "")}
    return out or None


def ancestors(au: dict, in_graph: list[dict]) -> list[dict]:
    """The órgano's DIR3 chain, root first: [{dir3, name, id?}], id when that unit is an Authority in the
    graph (`in_graph`: [{id, dir3}] of the órganos up its PART_OF chain)."""
    codes = au.get("ancestors") or []
    names = au.get("ancestor_names") or []
    if len(names) != len(codes):                    # a name missing in the register: keep what lines up
        names = (list(names) + [None] * len(codes))[:len(codes)]
    by_dir3 = {x["dir3"]: x["id"] for x in in_graph if x.get("dir3")}
    out = []
    for code, name in zip(codes, names):
        a = {"dir3": code, "name": name}
        if code in by_dir3:
            a["id"] = by_dir3[code]
        out.append(a)
    return out[::-1]


def _rank(rows: list[dict], key: str = "contracts") -> list[dict]:
    return sorted((r for r in rows if r), key=lambda r: (-(r.get(key) or 0), (r.get("name") or "").lower()))


def authority_structure(r: dict) -> dict:
    """The answer for an órgano, from the row of _STRUCTURE_AUTHORITY."""
    au = r["au"]
    return {"kind": "authority", "id": au.get("id"), "name": au.get("name"),
            "register": register(au),
            "ancestors": ancestors(au, r.get("chain") or []),
            "parents": _rank(r.get("parents") or []),
            "children": _rank(r.get("children") or []),
            "children_total": r.get("children_total") or 0,
            "same_entity": _rank(r.get("same_entity") or [], "won")}


def company_structure(r: dict) -> dict:
    """The answer for an empresa, from the row of _STRUCTURE_COMPANY."""
    co = r["co"]
    return {"kind": "company", "id": co.get("nif"), "name": co.get("canonical_name") or co.get("nif"),
            "register": register(co),
            "same_entity": _rank(r.get("same_entity") or []),
            "same_nif": _rank(r.get("same_nif") or [], "won")}


def has_any(s: dict) -> bool:
    """Whether there is anything to draw besides the node itself."""
    return bool(s.get("parents") or s.get("children") or s.get("same_entity") or s.get("same_nif")
                or any(a.get("id") for a in s.get("ancestors") or []))


def _org(g: shape.Graph, kind: str, x: dict) -> str | None:
    if kind == "authority":
        return g.node("authority", x.get("id"), name=x.get("name"), level=x.get("level"),
                      entity_type=x.get("entity_type"), contracts=x.get("contracts"))
    return g.node("company", x.get("nif"), name=x.get("name") or x.get("nif"), is_ute=x.get("is_ute"),
                  won=x.get("won"))


def draw(g: shape.Graph, s: dict) -> tuple[str, list[str]]:
    """The «Estructura» view of `s` (authority_structure / company_structure) into `g`: the node, the
    órganos above it (the whole chain that is in the graph, each joined to the next by PART_OF), the ones
    that depend on it, the empresa it also is or the órgano an empresa also is, and its NIF twins.
    Returns the centre's id and the items of its dial, in order: up, down, then the rest."""
    reg = s.get("register") or {}
    if s["kind"] == "authority":
        center = g.node("authority", s["id"], name=s.get("name"), level=reg.get("level"),
                        entity_type=reg.get("entity_type"), official_name=reg.get("official_name"))
        items = []
        below = center
        for a in reversed(s.get("ancestors") or []):    # nearest first: child -> parent, then up
            if not a.get("id") or a["id"] == s["id"]:
                continue
            up = g.node("authority", a["id"], name=a.get("name"))
            g.edge(below, up, "PART_OF", via=a.get("dir3"))
            items.append(up)
            below = up
        for p in s.get("parents") or []:                # a parent the chain did not name (another root)
            pid = _org(g, "authority", p)
            if pid and pid not in items:
                g.edge(center, pid, "PART_OF", via=p.get("via"))
                items.append(pid)
        for c in s.get("children") or []:
            cid = _org(g, "authority", c)
            g.edge(cid, center, "PART_OF", via=c.get("via"))
            items.append(cid)
        if s.get("same_entity"):
            g.nodes[center]["public"] = True
        for co in s.get("same_entity") or []:
            cid = _org(g, "company", co)
            g.nodes[cid]["public"] = True
            g.edge(cid, center, "SAME_ENTITY_AS", via=co.get("via"))
            items.append(cid)
    else:
        center = g.node("company", s["id"], name=s.get("name"), invente=reg.get("invente"),
                        invente_type=reg.get("invente_type"),
                        public=True if reg.get("invente") or s.get("same_entity") else None)
        items = []
        for a in s.get("same_entity") or []:
            aid = _org(g, "authority", a)
            g.nodes[aid]["public"] = True
            g.edge(center, aid, "SAME_ENTITY_AS", via=a.get("via"))
            items.append(aid)
        for t in s.get("same_nif") or []:
            tid = _org(g, "company", t)
            g.edge(center, tid, "SAME_NIF_AS")
            items.append(tid)
    return center, [i for i in dict.fromkeys(items) if i and i != center]
