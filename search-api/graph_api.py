import atexit
import os
import threading
from contextlib import contextmanager

import json
from datetime import date
from typing import Annotated

from fastapi import APIRouter, Body, HTTPException, Query
from neo4j import READ_ACCESS, GraphDatabase, Query as CypherQuery
from neo4j.exceptions import ClientError

import graph_filter as gf
import graph_shape as shape
import profile_shape as pshape
import structure_shape as sshape
import nl_filter

router = APIRouter(prefix="/api/graph", tags=["graph"])

NEO4J_URL = os.getenv("NEO4J_URL", "bolt://localhost:7687")
NEO4J_USER = os.getenv("NEO4J_USER", "neo4j")
NEO4J_PASSWORD = os.getenv("NEO4J_PASSWORD", "")

_driver = None


def get_driver():
    global _driver
    if _driver is None:
        if not NEO4J_PASSWORD:
            raise HTTPException(503, "Neo4j not configured — set NEO4J_PASSWORD to enable graph endpoints")
        _driver = GraphDatabase.driver(NEO4J_URL, auth=(NEO4J_USER, NEO4J_PASSWORD))
    return _driver


def read_session():
    """A session whose transactions can only read: a filter's Cypher conditions run in these, so the server
    refuses anything that would write, whatever the text checks in graph_filter let through."""
    return get_driver().session(default_access_mode=READ_ACCESS)


def _client_error(e: ClientError) -> HTTPException:
    """A query the server refused: 504 when it ran out of time (the driver files that as a client error), else
    422 with the server's reason, for a Cypher condition that does not compile."""
    if "Transaction" in (e.code or ""):
        return HTTPException(504, "La consulta no terminó a tiempo: prueba con condiciones más concretas.")
    return HTTPException(422, f"La consulta no es válida: {(e.message or '').splitlines()[0][:200]}")


# Queries with Cypher conditions at once, for the whole API: one that runs on past its timeout (the server
# only checks it between rows) holds its slot until it ends, so a few such requests cannot fill Neo4j.
CYPHER_SLOTS = threading.BoundedSemaphore(int(os.getenv("GRAPH_CYPHER_CONCURRENCY", "3")))


@contextmanager
def cypher_slot(spec: dict):
    if not spec.get("cypher"):
        yield
        return
    if not CYPHER_SLOTS.acquire(timeout=10):
        raise HTTPException(429, "Hay demasiadas consultas con condiciones Cypher en curso; inténtalo en unos segundos.")
    try:
        yield
    finally:
        CYPHER_SLOTS.release()


@atexit.register
def _close_driver():
    if _driver is not None:
        _driver.close()


# ── Explorer: find an organization, draw a neighbourhood ─────────────────────

FULLTEXT = "org_names"
_FULLTEXT_DDL = (f"CREATE FULLTEXT INDEX {FULLTEXT} IF NOT EXISTS FOR (n:Company|Authority) "
                 "ON EACH [n.canonical_name, n.name, n.nif, n.id]")
_fulltext_ready = False


def _ensure_fulltext(session) -> bool:
    """The name index, made the first time it is needed. False while it cannot be used (being built,
    or no right to create it): the lookup then scans names instead."""
    global _fulltext_ready
    if _fulltext_ready:
        return True
    try:
        session.run(_FULLTEXT_DDL).consume()
        state = session.run("SHOW INDEXES YIELD name, state WHERE name = $n RETURN state", n=FULLTEXT).single()
        _fulltext_ready = bool(state and state["state"] == "ONLINE")
    except Exception:  # noqa: BLE001 — a read-only user, an old server: fall back to the scan
        _fulltext_ready = False
    return _fulltext_ready


_LOOKUP_FT = """
CALL db.index.fulltext.queryNodes($index, $q, {limit: $pool}) YIELD node, score
WHERE ($kind = 'all' OR ($kind = 'company' AND node:Company) OR ($kind = 'authority' AND node:Authority))
RETURN node, score
"""
_LOOKUP_SCAN = """
MATCH (node) WHERE (node:Company OR node:Authority)
  AND ($kind = 'all' OR ($kind = 'company' AND node:Company) OR ($kind = 'authority' AND node:Authority))
  AND all(w IN $words WHERE toLower(coalesce(node.canonical_name, node.name, '')) CONTAINS w)
RETURN node, 1.0 AS score LIMIT $pool
"""
_LOOKUP_ID = """
MATCH (node) WHERE (node:Company AND node.nif = $id) OR (node:Authority AND node.id = $id)
RETURN node, 100.0 AS score
"""
# How much each hit has to explore: contracts tendered, contracts won (by lot), bids.
_LOOKUP_SIZE = """
UNWIND $ids AS eid MATCH (node) WHERE elementId(node) = eid
RETURN eid,
       COUNT { (node)-[:TENDERED]->(:Contract) } AS tendered,
       COUNT { (node)-[:WON]->(:Lot) } AS won,
       COUNT { (node)-[:BID_ON]->() } AS bids
"""


def _org(node) -> dict:
    if "Company" in node.labels:
        return {"kind": "company", "id": node["nif"], "name": node.get("canonical_name") or node["nif"],
                "is_ute": node.get("is_ute")}
    return {"kind": "authority", "id": node["id"], "name": node.get("name") or node["id"],
            "org_top_level": node.get("org_top_level")}


@router.get("/lookup")
def lookup(q: str = Query(..., min_length=2, max_length=120),
           kind: str = Query("all", pattern="^(all|company|authority)$"),
           limit: int = Query(10, ge=1, le=30)):
    """Companies and contracting authorities whose name (every word a prefix) or exact NIF/id matches `q`,
    the busiest first among equally good matches. For filter pickers and the explorer's search box."""
    ft = shape.lucene_query(q)
    words = [w.lower() for w in shape._WORD.findall(q)]
    exact = shape.looks_like_id(q)
    hits: dict[str, tuple] = {}
    with get_driver().session() as s:
        if exact:
            for r in s.run(_LOOKUP_ID, id=exact):
                hits[r["node"].element_id] = (r["node"], r["score"])
        if ft:
            use_ft = _ensure_fulltext(s)
            rows = (s.run(_LOOKUP_FT, index=FULLTEXT, q=ft, pool=limit * 4, kind=kind) if use_ft
                    else s.run(_LOOKUP_SCAN, words=words, pool=limit * 4, kind=kind))
            for r in rows:
                hits.setdefault(r["node"].element_id, (r["node"], r["score"]))
        sizes = {r["eid"]: r for r in s.run(_LOOKUP_SIZE, ids=list(hits))} if hits else {}
    out = []
    for eid, (node, score) in hits.items():
        o = _org(node)
        if kind != "all" and o["kind"] != kind:
            continue
        z = sizes.get(eid)
        o.update(contracts=z["tendered"] if z else 0, lots_won=z["won"] if z else 0, bids=z["bids"] if z else 0)
        o["_rank"] = (score, o["contracts"] + o["lots_won"] + o["bids"])
        out.append(o)
    out.sort(key=lambda o: o.pop("_rank"), reverse=True)
    return {"q": q, "results": out[:limit]}


# Who took part in some contracts: winners (WON on a lot) and bidders (BID_ON a lot or the contract).
_PARTICIPANTS = """
UNWIND $sids AS sid
MATCH (ct:Contract {syndication_id: sid})
CALL {
  WITH ct MATCH (co:Company)-[r:WON]->(lo:Lot)<-[:HAS_LOT]-(ct)
  RETURN co, lo.lot_key AS lot_key, 'won' AS outcome, r.amount AS amount, null AS price, null AS rank, null AS score
  UNION
  WITH ct MATCH (co:Company)-[r:BID_ON]->(lo:Lot)<-[:HAS_LOT]-(ct)
  RETURN co, lo.lot_key AS lot_key, r.outcome AS outcome, null AS amount, r.price AS price, r.rank AS rank, r.score AS score
  UNION
  WITH ct MATCH (co:Company)-[r:BID_ON]->(ct)
  RETURN co, null AS lot_key, r.outcome AS outcome, null AS amount, r.price AS price, r.rank AS rank, r.score AS score
}
RETURN ct.syndication_id AS sid, co.nif AS nif, co.canonical_name AS name, co.is_ute AS is_ute,
       lot_key, outcome, amount, price, rank, score
"""
_CONTRACT = """
MATCH (ct:Contract {syndication_id: $id})
OPTIONAL MATCH (au:Authority)-[:TENDERED]->(ct)
OPTIONAL MATCH (ct)-[:HAS_LOT]->(lo:Lot)
RETURN ct {.*} AS ct, au {.*} AS au, collect(lo {.*}) AS lots
"""
# A page of an authority's (filter-matching) contracts, ranked by %(order)s; the total counted apart.
_AUTHORITY = """
MATCH (au:Authority {id: $id})
CALL { WITH au MATCH (au)-[:TENDERED]->(ct:Contract) WHERE %(where)s RETURN count(ct) AS total }
CALL { WITH au MATCH (au)-[:TENDERED]->(ct:Contract) WHERE %(where)s
       WITH ct ORDER BY %(order)s SKIP $offset LIMIT $limit
       RETURN collect(ct {.*}) AS cts }
RETURN au {.*} AS au, total, cts
"""
# A page of the contracts a company won or bid on, with their authorities. The union is walked once:
# ranked and counted together, then sliced.
_COMPANY = """
MATCH (co:Company {nif: $id})
CALL { WITH co
  CALL { WITH co MATCH (co)-[:WON|BID_ON]->(:Lot)<-[:HAS_LOT]-(ct:Contract) WHERE %(where)s RETURN ct
         UNION
         WITH co MATCH (co)-[:BID_ON]->(ct:Contract) WHERE %(where)s RETURN ct }
  WITH ct ORDER BY %(order)s
  WITH collect(ct) AS cts
  RETURN size(cts) AS total, cts[$offset..($offset + $limit)] AS cts }
UNWIND (CASE WHEN size(cts) = 0 THEN [null] ELSE cts END) AS ct
OPTIONAL MATCH (au:Authority)-[:TENDERED]->(ct)
RETURN co {.*} AS co, total, [x IN collect({ct: ct {.*}, au: au {.*}}) WHERE x.ct IS NOT NULL] AS rows
"""
# The "orgs" view: who an organization dealt with, one row per counterpart over the filter-matching
# contracts. Per contract first (did the company win it, for how much over its lots), then per counterpart:
# contracts shared, won, the amount won (null when nothing was won or no amount is known) and the latest date.
# With $winners only counterparts with a win count. Ranked by %(order)s, counted and sliced in one pass.
_DEALT_TAIL = """
  WITH other, ct, max(w) AS w, sum(amount) AS ct_sum, count(amount) AS ct_n
  WITH other, count(ct) AS n_contracts, sum(w) AS n_won, sum(ct_sum) AS amount_sum, sum(ct_n) AS amount_n,
       max(coalesce(ct.award_date, ct.publication_date)) AS last_at
  WHERE NOT $winners OR n_won > 0
  WITH other, n_contracts, n_won, CASE WHEN amount_n > 0 THEN amount_sum END AS amount, last_at, %(key)s AS okey
  ORDER BY %(order)s
  WITH collect({other: other %(props)s, contracts: n_contracts, won: n_won, amount: amount, last: last_at}) AS rows
  RETURN size(rows) AS total, rows[$offset..($offset + $limit)] AS rows }
RETURN %(center)s {.*} AS center, total, rows
"""
_AUTHORITY_ORGS = """
MATCH (au:Authority {id: $id})
CALL { WITH au
  MATCH (au)-[:TENDERED]->(ct:Contract) WHERE %(where)s
  CALL { WITH ct MATCH (other:Company)-[r:WON]->(:Lot)<-[:HAS_LOT]-(ct) RETURN other, 1 AS w, r.amount AS amount
         UNION ALL
         WITH ct MATCH (other:Company)-[:BID_ON]->(:Lot)<-[:HAS_LOT]-(ct) RETURN other, 0 AS w, null AS amount
         UNION ALL
         WITH ct MATCH (other:Company)-[:BID_ON]->(ct) RETURN other, 0 AS w, null AS amount }
""" + _DEALT_TAIL % {"key": "other.nif", "center": "au", "order": "%(order)s",
                  "props": "{.nif, .canonical_name, .is_ute}"}
_COMPANY_ORGS = """
MATCH (co:Company {nif: $id})
CALL { WITH co
  CALL { WITH co MATCH (co)-[r:WON]->(:Lot)<-[:HAS_LOT]-(ct:Contract) WHERE %(where)s RETURN ct, 1 AS w, r.amount AS amount
         UNION ALL
         WITH co MATCH (co)-[:BID_ON]->(:Lot)<-[:HAS_LOT]-(ct:Contract) WHERE %(where)s RETURN ct, 0 AS w, null AS amount
         UNION ALL
         WITH co MATCH (co)-[:BID_ON]->(ct:Contract) WHERE %(where)s RETURN ct, 0 AS w, null AS amount }
  MATCH (other:Authority)-[:TENDERED]->(ct)
""" + _DEALT_TAIL % {"key": "other.id", "center": "co", "order": "%(order)s",
                  "props": "{.id, .name, .org_top_level}"}
QUERY_TIMEOUT_S = float(os.getenv("GRAPH_QUERY_TIMEOUT", "30"))


def _spec(raw: str | dict | None) -> dict:
    """A filter from the request (JSON text in a query string, or an object), checked; 422 when it is wrong."""
    if raw in (None, "", {}):
        return {}
    try:
        return gf.normalize(json.loads(raw) if isinstance(raw, str) else raw)
    except json.JSONDecodeError:
        raise HTTPException(422, "El filtro no es JSON válido") from None
    except gf.FilterError as e:
        raise HTTPException(422, str(e)) from None


def _participants(session, sids: list[str]) -> list[dict]:
    return shape.dedupe_rows([dict(r) for r in session.run(_PARTICIPANTS, sids=sids)])


@router.get("/neighbourhood")
def neighbourhood(kind: str = Query(..., pattern="^(contract|authority|company)$"),
                  id: str = Query(..., min_length=1, max_length=300),
                  limit: Annotated[int, Query(ge=1, le=200)] = 20,
                  offset: Annotated[int, Query(ge=0, description="skip the first items of the ranked list")] = 0,
                  sort: Annotated[str, Query(pattern="^(recent|amount|count)$")] = "recent",
                  bidders: Annotated[str, Query(max_length=10, description="all: every company that took part; "
                                                "winners: who won. true/false (1/0) still mean all/winners")] = "winners",
                  view: Annotated[str, Query(pattern="^(contracts|orgs|structure)$")] = "contracts",
                  filter: Annotated[str | None, Query(max_length=4000, description="graph_filter spec as JSON: which contracts")] = None):
    """A node and what it touches, ready to draw, on a budget: a page of `limit` items after `offset`.

    contract: its authority, its lots (when it has more than one) and the companies that won (or, with
    bidders=all, also those that bid).
    authority: a page of its contracts, ranked by `sort`, and who won (or bid on) them.
    company: a page of the contracts it won or bid on, their authorities and the other companies that won
    (or took part): its competitors and partners. The company itself always stays.
    Every contract node carries n_bidders (companies that took part) and n_hidden_bidders (those not drawn).
    view=structure (authority, company): the public registers' links instead (structure_shape.draw):
    PART_OF up the chain and down to the órganos that depend on it, SAME_ENTITY_AS, SAME_NIF_AS; `items` is
    the dial's order; the filter and paging do not apply (the first `limit` dependants).
    view=orgs (authority, company): no contracts, the counterparts instead (companies of an authority,
    authorities of a company), each joined by one DEALT edge authority -> company with {contracts, won,
    amount, last}; with bidders=winners only counterparts with a win. It also carries the registers'
    structure: the centre's chain, dependants and twins (twin_only), and PART_OF between the órganos drawn.
    sort: recent (latest first), amount (largest first), count (most contracts shared; orgs view only, else
    recent). `filter` (graph_filter) restricts which contracts count.
    meta: total, shown, offset, sort, view, bidders and truncated (more after this page)."""
    if view in ("orgs", "structure") and kind == "contract":
        raise HTTPException(422, "Esta vista solo existe para órganos y empresas")
    if view == "structure":                           # the registers' links, not contracts: no filter, no pages
        st = read_structure(kind, id, limit)
        g = shape.Graph()
        center, items = sshape.draw(g, st)
        return g.out(center, kind=kind, id=id, view=view, filtered=False, offset=0, sort=sort, bidders="winners",
                     total=len(items), shown=len(items), truncated=False, items=items, register=st.get("register"),
                     children_total=st.get("children_total", 0))
    try:
        mode = shape.bidders_mode(bidders)
    except ValueError:
        raise HTTPException(422, "bidders debe ser all o winners") from None
    spec = _spec(filter)
    where, fp = gf.contract_where(spec)
    g = shape.Graph()
    meta = {"kind": kind, "id": id, "filtered": gf.has_contract_terms(spec), "offset": 0 if kind == "contract" else offset,
            "sort": sort, "view": view, "bidders": mode}
    try:
        with cypher_slot(spec):
            if view == "orgs":
                center = _draw_orgs(g, meta, kind, id, limit, offset, sort, mode, where, fp)
            else:
                center = _draw(g, meta, kind, id, limit, offset, sort, mode, where, fp)
    except HTTPException:
        raise
    except ClientError as e:                          # a condition the server refuses: say why
        raise _client_error(e) from e
    except Exception as e:  # noqa: BLE001 — a timeout or a driver error: say so, do not hang
        raise HTTPException(504, f"La consulta no terminó a tiempo o falló: {type(e).__name__}") from e
    meta["truncated"] = meta["offset"] + meta["shown"] < meta["total"]
    try:
        if view == "orgs":                            # «Organizaciones» is also the registers' structure
            _structure_into(g, kind, id)
        _twins(g)
        if view == "orgs":
            _part_of_among(g)
    except Exception:  # noqa: BLE001 — these links are an extra: a failure leaves the page as it was
        pass
    return g.out(center, **meta)


STRUCTURE_IN_ORGS = 20       # dependants drawn round the centre in «Organizaciones»


def _structure_into(g: shape.Graph, kind: str, id: str) -> None:
    """The centre's place in the registers (structure_shape.draw) added to the orgs view: the órganos above
    it, those that depend on it, the empresa or órgano it also is, its NIF twins. What only this brings is
    marked twin_only (drawn, not an item of the page)."""
    had = set(g.nodes)
    try:
        st = read_structure(kind, id, STRUCTURE_IN_ORGS)
    except HTTPException:
        return
    sshape.draw(g, st)
    for nid, n in g.nodes.items():
        if nid not in had:
            n["twin_only"] = True


_PART_OF_AMONG = """
MATCH (a:Authority)-[p:PART_OF]->(b:Authority)
WHERE a.id IN $ids AND b.id IN $ids AND a <> b
RETURN a.id AS src, b.id AS dst, p.via AS via
"""


def _part_of_among(g: shape.Graph) -> None:
    """«Depende de» between the órganos already drawn, so the orgs view shows who hangs from whom."""
    ids = [n["key"] for n in g.nodes.values() if n["kind"] == "authority"]
    if len(ids) < 2:
        return
    for r in _read(_PART_OF_AMONG, ids=ids):
        g.edge(shape.node_id("authority", r["src"]), shape.node_id("authority", r["dst"]), "PART_OF", via=r.get("via"))


_TWINS = """
CALL {
  UNWIND $nifs AS nif MATCH (co:Company {nif: nif}) WHERE co.invente IS NOT NULL RETURN co
  UNION
  UNWIND $ids AS aid MATCH (co:Company)-[:SAME_ENTITY_AS]->(:Authority {id: aid}) RETURN co
}
OPTIONAL MATCH (co)-[:SAME_ENTITY_AS]->(au:Authority)
RETURN co.nif AS nif, coalesce(co.canonical_name, co.nif) AS co_name, co.is_ute AS is_ute,
       au.id AS au_id, au.name AS au_name, au.org_top_level AS org_top_level,
       CASE WHEN au.ancestors IS NULL THEN null ELSE size(au.ancestors) END AS depth,
       CASE WHEN au IS NULL THEN 0 ELSE COUNT { (au)-[:TENDERED]->(:Contract) } END AS contracts
"""


def _twins(g: shape.Graph) -> None:
    """Public bodies in `g`, marked and never alone: an empresa that is a public entity (INVENTE) gets
    public=True and comes with the main órgano of its NIF, joined by SAME_ENTITY_AS (graph_shape.add_twins:
    the client draws the two as one blue dot). A twin brought only for that is marked twin_only, so it is
    not counted as an item of the page."""
    nifs = [n["key"] for n in g.nodes.values() if n["kind"] == "company"]
    ids = [n["key"] for n in g.nodes.values() if n["kind"] == "authority"]
    if not nifs and not ids:
        return
    rows = _read(_TWINS, nifs=nifs, ids=ids)
    shape.add_twins(g, rows)


_DETAILS_CONTRACT = """
MATCH (ct:Contract {syndication_id: $id})
OPTIONAL MATCH (au:Authority)-[:TENDERED]->(ct)
OPTIONAL MATCH (ct)-[:LOCATED_IN]->(nu:Nuts)
WITH ct, head(collect(au)) AS au, collect(DISTINCT nu.code) AS nuts
CALL {
  WITH ct
  OPTIONAL MATCH (ct)-[:HAS_LOT]->(lo:Lot)
  OPTIONAL MATCH (lo)-[:CLASSIFIED_AS]->(cp:Cpv)
  WITH lo, collect(DISTINCT cp.code) AS cpv
  OPTIONAL MATCH (co:Company)-[w:WON]->(lo)
  WITH lo, cpv, collect(CASE WHEN co IS NULL THEN null
                        ELSE {nif: co.nif, name: coalesce(co.canonical_name, w.name_display, co.nif), amount: w.amount} END) AS winners
  RETURN collect(CASE WHEN lo IS NULL THEN null ELSE lo {.*, cpv: cpv, winners: winners} END) AS lots
}
CALL {
  WITH ct
  OPTIONAL MATCH (a:Company)-[:BID_ON|WON]->(:Lot)<-[:HAS_LOT]-(ct)
  WITH ct, collect(DISTINCT a.nif) AS on_lots
  OPTIONAL MATCH (b:Company)-[:BID_ON]->(ct)
  RETURN on_lots + collect(DISTINCT b.nif) AS bidders
}
RETURN ct {.*} AS ct, au {.*} AS au, nuts, lots, bidders
"""
_DETAILS_AUTHORITY = """
MATCH (au:Authority {id: $id})
CALL {
  WITH au
  OPTIONAL MATCH (au)-[:TENDERED]->(ct:Contract)
  RETURN count(ct) AS contracts, sum(ct.budget_amount) AS budget,
         min(coalesce(ct.award_date, ct.publication_date)) AS first, max(coalesce(ct.award_date, ct.publication_date)) AS last
}
CALL {
  WITH au
  OPTIONAL MATCH (au)-[:TENDERED]->(ct:Contract)-[:HAS_LOT]->(lo:Lot)<-[w:WON]-(co:Company)
  WITH co, count(DISTINCT ct) AS contracts, sum(w.amount) AS amount
  RETURN collect(CASE WHEN co IS NULL THEN null
                 ELSE {id: co.nif, name: coalesce(co.canonical_name, co.nif), contracts: contracts, amount: amount} END) AS companies,
         sum(amount) AS awarded
}
CALL {
  WITH au
  OPTIONAL MATCH (au)-[:TENDERED]->(ct:Contract)-[:HAS_LOT]->(:Lot)-[:CLASSIFIED_AS]->(cp:Cpv)
  WITH substring(cp.code, 0, 2) AS div, count(DISTINCT ct) AS n
  RETURN collect(CASE WHEN div IS NULL THEN null ELSE {code: div, n: n} END) AS cpv
}
RETURN au {.*} AS au, contracts, budget, first, last, companies, awarded, cpv
"""
_DETAILS_COMPANY = """
MATCH (co:Company {nif: $id})
CALL {
  WITH co
  OPTIONAL MATCH (co)-[w:WON]->(lo:Lot)<-[:HAS_LOT]-(ct:Contract)
  RETURN count(DISTINCT ct) AS won, count(DISTINCT lo) AS lots_won, sum(w.amount) AS awarded,
         min(coalesce(w.award_date, ct.award_date)) AS first, max(coalesce(w.award_date, ct.award_date)) AS last
}
CALL {
  WITH co
  OPTIONAL MATCH (co)-[:BID_ON|WON]->(x)
  OPTIONAL MATCH (p:Contract)-[:HAS_LOT]->(x)
  RETURN count(DISTINCT coalesce(p, x)) AS took_part
}
CALL {
  WITH co
  OPTIONAL MATCH (co)-[w:WON]->(:Lot)<-[:HAS_LOT]-(ct:Contract)<-[:TENDERED]-(au:Authority)
  WITH au, count(DISTINCT ct) AS contracts, sum(w.amount) AS amount
  RETURN collect(CASE WHEN au IS NULL THEN null ELSE {id: au.id, name: au.name, contracts: contracts, amount: amount} END) AS authorities
}
CALL {
  WITH co
  OPTIONAL MATCH (co)-[:WON]->(lo:Lot)-[:CLASSIFIED_AS]->(cp:Cpv)
  WITH substring(cp.code, 0, 2) AS div, count(DISTINCT lo) AS n
  RETURN collect(CASE WHEN div IS NULL THEN null ELSE {code: div, n: n} END) AS cpv
}
RETURN co {.*} AS co, won, lots_won, awarded, first, last, took_part, authorities, cpv
"""


@router.get("/details")
def details(kind: str = Query(..., pattern="^(contract|authority|company)$"),
            id: str = Query(..., min_length=1, max_length=300)):
    """What the explorer's side panel says about one node, whatever is drawn of it.
    contract: its facts (expediente, type, procedure, status, budget, dates), authority, NUTS, CPVs, how many
    companies took part, and each lot with its winners. authority: how many contracts, their budget, the
    amount awarded, first and last date, its top companies (by amount won) and CPV divisions. company: how
    many contracts it won (and lots) and took part in, the amount won, first and last award, its top
    authorities and CPV divisions. Tops are the 5 largest, with how many there are in all."""
    q = {"contract": _DETAILS_CONTRACT, "authority": _DETAILS_AUTHORITY, "company": _DETAILS_COMPANY}[kind]
    try:
        with read_session() as s:
            r = s.run(CypherQuery(q, timeout=QUERY_TIMEOUT_S), id=id).single()
    except HTTPException:
        raise
    except ClientError as e:
        raise _client_error(e) from e
    except Exception as e:  # noqa: BLE001 — a timeout or a driver error
        raise HTTPException(504, f"La consulta no terminó a tiempo o falló: {type(e).__name__}") from e
    if not r or r[0] is None:
        raise HTTPException(404, f"{kind} not in the graph")
    if kind == "contract":
        return shape.contract_details(r["ct"], r["au"], r["nuts"], r["lots"], r["bidders"])
    if kind == "authority":
        au, companies = r["au"], [c for c in r["companies"] if c]
        return {"kind": "authority", "id": au.get("id"), "name": au.get("name"), "org_top_level": au.get("org_top_level"),
                "contracts": r["contracts"], "budget": r["budget"], "awarded": r["awarded"],
                "first": r["first"], "last": r["last"], "n_companies": len(companies),
                "top_companies": shape.top(companies), "cpv": shape.cpv_divisions(r["cpv"]),
                "register": sshape.register(au)}
    co, authorities = r["co"], [a for a in r["authorities"] if a]
    return {"kind": "company", "id": co.get("nif"), "name": co.get("canonical_name") or co.get("nif"), "is_ute": co.get("is_ute"),
            "won": r["won"], "lots_won": r["lots_won"], "took_part": r["took_part"], "awarded": r["awarded"],
            "first": r["first"], "last": r["last"], "n_authorities": len(authorities),
            "top_authorities": shape.top(authorities), "cpv": shape.cpv_divisions(r["cpv"]),
            "register": sshape.register(co)}


# ── Profile pages: an órgano (#/organo/<id>) and an empresa (#/empresa/<nif>) ──────────────────────────────
# One row per lot of the authority's contracts; profile_shape adds them up.
_PROFILE_AUTHORITY = """
MATCH (au:Authority {id: $id})
OPTIONAL MATCH (au)-[:TENDERED]->(ct:Contract)-[:HAS_LOT]->(lo:Lot)
OPTIONAL MATCH (co:Company)-[w:WON]->(lo)
WITH au, ct, lo, collect(CASE WHEN co IS NULL THEN null
                         ELSE {nif: co.nif, name: coalesce(co.canonical_name, w.name_display, co.nif), amount: w.amount} END) AS winners
RETURN au {.*} AS au, ct.syndication_id AS sid, ct.procedure_code AS procedure_code, lo.lot_key AS lot_key,
       lo.n_bids AS n_bids, lo.sme_awarded AS sme_awarded, winners,
       CASE WHEN lo IS NULL THEN [] ELSE [(lo)-[:CLASSIFIED_AS]->(cp:Cpv) | cp.code] END AS cpv
"""
# The same, over the órgano and every órgano that depends on it (PART_OF, from the public registers): each
# contract has one órgano, so the union counts nothing twice. `by` names the one that tendered it.
_PROFILE_AUTHORITY_TREE = """
MATCH (root:Authority {id: $id})
OPTIONAL MATCH (d:Authority)-[:PART_OF*1..12]->(root)
WITH root, [root] + collect(DISTINCT d) AS aus
UNWIND aus AS au
OPTIONAL MATCH (au)-[:TENDERED]->(ct:Contract)-[:HAS_LOT]->(lo:Lot)
OPTIONAL MATCH (co:Company)-[w:WON]->(lo)
WITH root, au, ct, lo, collect(CASE WHEN co IS NULL THEN null
                         ELSE {nif: co.nif, name: coalesce(co.canonical_name, w.name_display, co.nif), amount: w.amount} END) AS winners
RETURN root {.*} AS au, au.id AS by, ct.syndication_id AS sid, ct.procedure_code AS procedure_code, lo.lot_key AS lot_key,
       lo.n_bids AS n_bids, lo.sme_awarded AS sme_awarded, winners,
       CASE WHEN lo IS NULL THEN [] ELSE [(lo)-[:CLASSIFIED_AS]->(cp:Cpv) | cp.code] END AS cpv
"""
# One row per (contract, lot) the company won or bid on; a bid on a whole contract has no lot.
_PROFILE_COMPANY = """
MATCH (co:Company {nif: $id})
CALL {
  WITH co MATCH (co)-[r:WON|BID_ON]->(lo:Lot)<-[:HAS_LOT]-(ct:Contract)
  RETURN ct, lo.lot_key AS lot_key, (type(r) = 'WON' OR r.outcome = 'won') AS won,
         CASE WHEN type(r) = 'WON' THEN r.amount END AS amount, CASE WHEN type(r) = 'WON' THEN r.name_display END AS name,
         [(lo)-[:CLASSIFIED_AS]->(cp:Cpv) | cp.code] AS cpv
  UNION ALL
  WITH co MATCH (co)-[r:BID_ON]->(ct:Contract)
  RETURN ct, null AS lot_key, r.outcome = 'won' AS won, null AS amount, null AS name,
         [(ct)-[:HAS_LOT]->(:Lot)-[:CLASSIFIED_AS]->(cp:Cpv) | cp.code] AS cpv
}
OPTIONAL MATCH (au:Authority)-[:TENDERED]->(ct)
RETURN co {.*} AS co, ct.syndication_id AS sid, ct.title AS title, coalesce(ct.award_date, ct.publication_date) AS date,
       au.id AS authority_id, au.name AS authority_name, lot_key, won, amount, name, cpv,
       ct.category AS channel, au.root_name AS admin
"""
# Head to head: each lot (or whole contract) both took part in, and who won it.
_RIVALS_BIDS = """
MATCH (co:Company {nif: $id})-[r1:WON|BID_ON]->(x)<-[r2:WON|BID_ON]-(o:Company)
WHERE o <> co AND (x:Lot OR x:Contract)
WITH o, x, max(CASE WHEN type(r1) = 'WON' OR r1.outcome = 'won' THEN 1 ELSE 0 END) AS me_won,
     max(CASE WHEN type(r2) = 'WON' OR r2.outcome = 'won' THEN 1 ELSE 0 END) AS they_won
RETURN o.nif AS nif, o.canonical_name AS name, o.is_ute AS is_ute, me_won, they_won
"""
# Who wins lots under the same CPV codes: codes in common, lots won there and their amount.
_RIVALS_CPV = """
MATCH (co:Company {nif: $id})-[:WON]->(:Lot)-[:CLASSIFIED_AS]->(cp:Cpv)
WITH co, collect(DISTINCT cp) AS mine
UNWIND mine AS cp
MATCH (cp)<-[:CLASSIFIED_AS]-(lo:Lot)<-[w:WON]-(o:Company)
WHERE o <> co
WITH o, count(DISTINCT cp) AS shared, count(DISTINCT lo) AS lots, sum(w.amount) AS amount
ORDER BY shared DESC, lots DESC LIMIT $limit
RETURN o.nif AS id, o.canonical_name AS name, o.is_ute AS is_ute, shared, lots, amount
"""
RIVALS_MAX = 50


def _read(q: str, **params) -> list[dict]:
    try:
        with read_session() as s:
            return [dict(r) for r in s.run(CypherQuery(q, timeout=QUERY_TIMEOUT_S), **params)]
    except HTTPException:
        raise
    except ClientError as e:
        raise _client_error(e) from e
    except Exception as e:  # noqa: BLE001 — a timeout or a driver error
        raise HTTPException(504, f"La consulta no terminó a tiempo o falló: {type(e).__name__}") from e


@router.get("/profile")
def profile(kind: str = Query(..., pattern="^(authority|company)$"),
            id: str = Query(..., min_length=1, max_length=300),
            scope: Annotated[str, Query(pattern="^(self|tree)$", description="authority: tree adds the órganos that depend on it")] = "self"):
    """What an órgano's or an empresa's page shows, over everything the graph holds of it.
    authority: KPIs (contracts awarded, amount, companies), the companies it awards to, CPV sectors
    (sunburst) and how it awards (procedure, offers per lot, pymes). company: KPIs (contracts won, amount,
    contracts it took part in, authorities), its authorities, the CPV sectors it wins in (with, when bids
    are known, how many it took part in there), its contracts won and not won, and the encargos a medios
    propios among them. scope=tree (authority): over the órgano and those that depend on it. See profile_shape."""
    if kind == "authority":
        tree = scope == "tree"
        rows = _read(_PROFILE_AUTHORITY_TREE if tree else _PROFILE_AUTHORITY, id=id)
        if not rows:
            raise HTTPException(404, "Órgano no encontrado en el grafo")
        return pshape.authority_profile(rows[0]["au"], [r for r in rows if r["lot_key"]], tree=tree)
    rows = _read(_PROFILE_COMPANY, id=id)
    if not rows:   # a company with nothing won or bid (or none at all)
        rows = [{"co": r["co"], "sid": None} for r in _read("MATCH (co:Company {nif: $id}) RETURN co {.*} AS co", id=id)]
    if not rows:
        raise HTTPException(404, "Empresa no encontrada en el grafo")
    for r in rows:
        r["date"] = shape.iso(r.get("date"))
    return pshape.company_profile(rows[0]["co"], [r for r in rows if r["sid"]])


@router.get("/profile/rivals")
def rivals(id: str = Query(..., min_length=1, max_length=300),
           by: str = Query("bids", pattern="^(bids|cpv)$")):
    """A company's competitors. bids: those it met in the same lots (award resolutions), with who won each;
    cpv: those that win lots under the same CPV codes. (By similar contracts: /api/profile/company/<nif>/similar.)"""
    if by == "bids":
        return {"by": by, "rivals": pshape.rivals_by_bids(_read(_RIVALS_BIDS, id=id))[:RIVALS_MAX]}
    return {"by": by, "rivals": _read(_RIVALS_CPV, id=id, limit=RIVALS_MAX)}


def company_contract_ids(nif: str, limit: int = 15) -> list[str]:
    """The syndication_ids of the contracts a company won most recently, for the similar-contracts rivals."""
    q = """MATCH (:Company {nif: $id})-[:WON]->(:Lot)<-[:HAS_LOT]-(ct:Contract)
           WITH DISTINCT ct ORDER BY coalesce(ct.award_date, ct.publication_date) DESC LIMIT $limit
           RETURN ct.syndication_id AS sid"""
    return [r["sid"] for r in _read(q, id=nif, limit=limit)]


def _bidders(g, s, sids, mode, keep=None, lots_as_nodes=False):
    """Who took part in the drawn contracts: the companies kept by `mode`, and on each contract how many
    took part and how many of them are left out."""
    rows = _participants(s, sids)
    kept = shape.keep_participants(rows, mode, keep)
    shape.add_participation(g, kept, lots_as_nodes=lots_as_nodes)
    shape.mark_bidders(g, sids, rows, kept)


def _draw(g, meta, kind, id, limit, offset, sort, mode, where, fp):
    page = {"limit": limit, "offset": offset, **fp}
    with read_session() as s:
        if kind == "contract":
            r = s.run(_CONTRACT, id=id).single()
            if not r or r["ct"] is None:
                raise HTTPException(404, "Contract not in the graph")
            center = g.node("contract", id, **shape.contract_props(r["ct"]))
            if r["au"]:
                g.edge(g.node("authority", r["au"]["id"], name=r["au"].get("name"),
                              org_top_level=r["au"].get("org_top_level")), center, "TENDERED")
            lots = [lo for lo in r["lots"] if lo.get("lot_key")]
            if len(lots) > 1:
                for lo in sorted(lots, key=lambda x: x["lot_key"]):
                    g.edge(center, g.node("lot", lo["lot_key"], name=lo.get("name") or lo["lot_key"].split(":")[-1],
                                          amount=lo.get("amount"), n_bids=lo.get("n_bids")), "HAS_LOT")
            _bidders(g, s, [id], mode, lots_as_nodes=len(lots) > 1)
            meta.update(total=1, shown=1)
        elif kind == "authority":
            q = _AUTHORITY % {"where": where, "order": shape.contract_order(sort)}
            r = s.run(CypherQuery(q, timeout=QUERY_TIMEOUT_S), id=id, **page).single()
            if not r or r["au"] is None:
                raise HTTPException(404, "Authority not in the graph")
            center = g.node("authority", id, name=r["au"].get("name"), org_top_level=r["au"].get("org_top_level"))
            cts = shape.rank_contracts(r["cts"], sort)
            for ct in cts:
                g.edge(center, g.node("contract", ct["syndication_id"], **shape.contract_props(ct)), "TENDERED")
            _bidders(g, s, [ct["syndication_id"] for ct in cts], mode)
            meta.update(total=r["total"], shown=len(cts))
        else:
            q = _COMPANY % {"where": where, "order": shape.contract_order(sort)}
            r = s.run(CypherQuery(q, timeout=QUERY_TIMEOUT_S), id=id, **page).single()
            if not r or r["co"] is None:
                raise HTTPException(404, "Company not in the graph")
            center = g.node("company", id, name=r["co"].get("canonical_name") or id, is_ute=r["co"].get("is_ute"))
            rows = list(r["rows"])
            order = {ct["syndication_id"]: i for i, ct in enumerate(shape.rank_contracts([x["ct"] for x in rows], sort))}
            rows.sort(key=lambda x: order[x["ct"]["syndication_id"]])
            for row in rows:
                ct, au = row["ct"], row["au"]
                cid = g.node("contract", ct["syndication_id"], **shape.contract_props(ct))
                if au:
                    g.edge(g.node("authority", au["id"], name=au.get("name"), org_top_level=au.get("org_top_level")),
                           cid, "TENDERED")
            _bidders(g, s, list(order), mode, keep=id)
            meta.update(total=r["total"], shown=len(order))
    return center


def _draw_orgs(g, meta, kind, id, limit, offset, sort, mode, where, fp):
    """The orgs view: the centre and a page of its counterparts, each with its DEALT edge."""
    q = (_AUTHORITY_ORGS if kind == "authority" else _COMPANY_ORGS) % {"where": where, "order": shape.counterpart_order(sort)}
    with read_session() as s:
        r = s.run(CypherQuery(q, timeout=QUERY_TIMEOUT_S), id=id, limit=limit, offset=offset,
                  winners=mode == "winners", **fp).single()
    if not r or r["center"] is None:
        raise HTTPException(404, ("Authority" if kind == "authority" else "Company") + " not in the graph")
    c = r["center"]
    if kind == "authority":
        center = g.node("authority", id, name=c.get("name"), org_top_level=c.get("org_top_level"))
    else:
        center = g.node("company", id, name=c.get("canonical_name") or id, is_ute=c.get("is_ute"))
    rows = []
    for x in r["rows"]:
        o = x["other"]
        rows.append({"key": o.get("nif") if kind == "authority" else o.get("id"),
                     "name": o.get("canonical_name") if kind == "authority" else o.get("name"),
                     "is_ute": o.get("is_ute"), "org_top_level": o.get("org_top_level"),
                     "contracts": x["contracts"], "won": x["won"], "amount": x["amount"], "last": x["last"]})
    rows = shape.rank_counterparts(rows, sort)
    shape.add_dealt(g, center, kind, rows)
    meta.update(total=r["total"], shown=len(rows))
    return center


def run_find(spec: dict, limit: int = 50) -> list[dict]:
    q, p = gf.find_query(spec, limit)
    with cypher_slot(spec), read_session() as s:
        return [dict(r) for r in s.run(CypherQuery(q, timeout=QUERY_TIMEOUT_S), p)]


@router.post("/find")
def find(body: dict = Body(...)):
    """The authorities, companies or contracts a filter describes, most relevant first, with how many of
    their contracts match: {filter, description, cypher, results: [{kind, id, name, contracts, amount, last}]}."""
    spec = _spec(body.get("filter"))
    if "entity" not in spec:
        raise HTTPException(422, "Falta qué listar: órganos, empresas o contratos")
    limit = max(1, min(int(body.get("limit") or 50), 500))
    try:
        rows = run_find(spec, limit)
    except HTTPException:
        raise
    except ClientError as e:
        raise _client_error(e) from e
    except Exception as e:  # noqa: BLE001 — a timeout or a driver error: say so, do not hang
        raise HTTPException(504, f"La consulta no terminó a tiempo o falló: {type(e).__name__}") from e
    return {"filter": spec, "description": gf.describe(spec), "cypher": gf.find_query(spec, limit)[0], "results": rows}


def explain_cypher(where: str) -> str | None:
    """None when a Cypher condition compiles in a filter, else the server's reason (first line). Only plans
    the query (EXPLAIN): nothing is read."""
    q = f"EXPLAIN MATCH (ct:Contract) WHERE ({gf.check_cypher(where)}) RETURN count(ct)"
    try:
        with read_session() as s:
            s.run(CypherQuery(q, timeout=QUERY_TIMEOUT_S)).consume()
    except HTTPException:
        raise
    except Exception as e:  # noqa: BLE001 — a syntax or semantic error: its message is the answer
        msg = getattr(e, "message", None) or str(e)
        return msg.strip().splitlines()[0][:300] if msg.strip() else type(e).__name__
    return None


@router.post("/check")
def check(body: dict = Body(...)):
    """Whether a Cypher condition can go in a filter: {ok: true, where} | {ok: false, message}. For the
    filter screen's advanced tab, before the condition is used."""
    try:
        where = gf.check_cypher(body.get("where"))
    except gf.FilterError as e:
        return {"ok": False, "message": str(e)}
    err = explain_cypher(where)
    return {"ok": False, "message": err} if err else {"ok": True, "where": where}


@router.post("/nl")
def natural_language(body: dict = Body(...)):
    """A sentence → a filter (and, with run, what it finds), or a refusal with a message for the user:
    {kind: "filter", filter, description, message, cypher, results?} | {kind: "reject", message}."""
    text = str(body.get("text") or "")
    try:
        out = nl_filter.interpret(text, today=date.today(), check=explain_cypher)
    except nl_filter.NLUnavailable as e:
        raise HTTPException(503, str(e)) from e
    if out["kind"] == "filter":
        out["cypher"] = gf.find_query(out["filter"], 50)[0]
        if body.get("run", True):
            try:
                out["results"] = run_find(out["filter"], max(1, min(int(body.get("limit") or 50), 500)))
            except HTTPException:
                raise
            except Exception as e:  # noqa: BLE001
                out["results"], out["error"] = [], f"La consulta no terminó a tiempo o falló: {type(e).__name__}"
    return out


_IDS_FOR_COMPANIES = {
    "won": "MATCH (co:Company)-[:WON]->(:Lot)<-[:HAS_LOT]-(ct:Contract) WHERE co.nif IN $nifs RETURN DISTINCT ct.syndication_id AS sid LIMIT $cap",
    "bid": """CALL { MATCH (co:Company)-[:BID_ON]->(:Lot)<-[:HAS_LOT]-(ct:Contract) WHERE co.nif IN $nifs RETURN ct
                     UNION MATCH (co:Company)-[:BID_ON]->(ct:Contract) WHERE co.nif IN $nifs RETURN ct }
              RETURN DISTINCT ct.syndication_id AS sid LIMIT $cap""",
    "any": """CALL { MATCH (co:Company)-[:WON|BID_ON]->(:Lot)<-[:HAS_LOT]-(ct:Contract) WHERE co.nif IN $nifs RETURN ct
                     UNION MATCH (co:Company)-[:BID_ON]->(ct:Contract) WHERE co.nif IN $nifs RETURN ct }
              RETURN DISTINCT ct.syndication_id AS sid LIMIT $cap""",
}


def contract_ids_for_companies(nifs: list[str], role: str = "any", cap: int = 5000) -> list[str] | None:
    """syndication_ids of the contracts these companies won (role "won"), bid on ("bid": including the bids
    they won, as resolutions record them) or either ("any"), at most `cap`. None when Neo4j cannot be asked,
    so a caller can tell "no contracts" from "no graph". For the search filters."""
    if role not in _IDS_FOR_COMPANIES:
        raise ValueError(f"unknown role {role!r}")
    nifs = [n for n in (shape.looks_like_id(x) for x in nifs) if n]
    if not nifs:
        return []
    try:
        with get_driver().session() as s:
            return [r["sid"] for r in s.run(_IDS_FOR_COMPANIES[role], nifs=nifs, cap=cap)]
    except Exception:  # noqa: BLE001 — HTTPException (not configured) or a driver error
        return None

@router.get("/company/{nif}")
def get_company(nif: str):
    """Get company profile and aggregate statistics."""
    cypher = """
    MATCH (c:Company {nif: $nif})
    OPTIONAL MATCH (c)-[w:WON]->(lo:Lot)<-[:HAS_LOT]-(ct:Contract)
    WITH c, w, lo, ct
    OPTIONAL MATCH (lo)-[:CLASSIFIED_AS]->(cpv:Cpv)
    OPTIONAL MATCH (au:Authority)-[:TENDERED]->(ct)
    
    WITH c,
         count(DISTINCT ct) as total_contracts_won,
         count(DISTINCT lo) as total_lots_won,
         sum(w.amount) as total_awarded_eur,
         collect(DISTINCT {code: cpv.code}) as all_cpv,
         collect(DISTINCT {id: au.id, name: au.name}) as all_au
         
    RETURN c.nif AS nif, c.canonical_name AS canonical_name, c.is_ute AS is_ute,
           total_contracts_won, total_lots_won, total_awarded_eur,
           size(all_cpv) as unique_cpv_count, size(all_au) as unique_authorities_count
    """
    
    with get_driver().session() as session:
        result = session.run(cypher, nif=nif).single()
        if not result:
            raise HTTPException(404, "Company not found in graph")
            
        return {
            "nif": result["nif"],
            "canonical_name": result["canonical_name"],
            "is_ute": result["is_ute"],
            "stats": {
                "total_contracts_won": result["total_contracts_won"],
                "total_lots_won": result["total_lots_won"],
                "total_awarded_eur": result["total_awarded_eur"],
            },
            "unique_cpv_count": result["unique_cpv_count"],
            "unique_authorities_count": result["unique_authorities_count"],
        }

@router.get("/company/{nif}/contracts")
def get_company_contracts(nif: str, limit: int = Query(15, ge=1, le=50), offset: int = Query(0, ge=0)):
    """List contracts won by a company."""
    cypher = """
    MATCH (c:Company {nif: $nif})-[w:WON]->(lo:Lot)<-[:HAS_LOT]-(ct:Contract)
    OPTIONAL MATCH (au:Authority)-[:TENDERED]->(ct)
    RETURN ct.syndication_id AS syndication_id, ct.title AS title, 
           ct.budget_amount AS budget_amount_eur, ct.award_date AS award_date,
           au.id AS authority_id, au.name AS authority_name,
           w.amount AS won_amount_eur
    ORDER BY ct.award_date DESC
    SKIP $offset LIMIT $limit
    """
    
    count_cypher = "MATCH (:Company {nif: $nif})-[:WON]->(:Lot)<-[:HAS_LOT]-(ct:Contract) RETURN count(DISTINCT ct) AS total"
    
    with get_driver().session() as session:
        count_res = session.run(count_cypher, nif=nif).single()
        total = count_res["total"] if count_res else 0
        
        results = []
        for record in session.run(cypher, nif=nif, limit=limit, offset=offset):
            results.append({
                "syndication_id": record["syndication_id"],
                "title": record["title"],
                "budget_amount_eur": record["budget_amount_eur"],
                "award_date": record["award_date"],
                "authority_id": record["authority_id"],
                "authority_name": record["authority_name"],
                "won_amount_eur": record["won_amount_eur"],
            })
            
        return {
            "nif": nif,
            "total": total,
            "offset": offset,
            "results": results
        }

@router.get("/contract/{syndication_id}")
def get_contract_graph(syndication_id: str):
    """Get the graph neighbourhood for a specific contract."""
    cypher = """
    MATCH (ct:Contract {syndication_id: $sid})
    OPTIONAL MATCH (au:Authority)-[:TENDERED]->(ct)
    OPTIONAL MATCH (ct)-[:LOCATED_IN]->(nu:Nuts)
    OPTIONAL MATCH (ct)-[:HAS_LOT]->(lo:Lot)
    OPTIONAL MATCH (co:Company)-[w:WON]->(lo)
    OPTIONAL MATCH (lo)-[:CLASSIFIED_AS]->(cpv:Cpv)
    
    WITH ct, au, nu, lo, w, co, collect(DISTINCT cpv.code) as cpvs
    
    RETURN ct.syndication_id AS syndication_id, ct.title AS title, ct.budget_amount AS budget_amount_eur,
           ct.award_date AS award_date,
           au.id AS authority_id, au.name AS authority_name, au.org_top_level AS org_top_level,
           nu.code AS nuts_code,
           collect({
               lot_key: lo.lot_key, 
               name: lo.name, 
               amount_eur: lo.amount, 
               n_bids: lo.n_bids,
               winner_nif: co.nif,
               winner_name: co.canonical_name,
               cpv: cpvs
           }) AS lots
    """
    
    with get_driver().session() as session:
        result = session.run(cypher, sid=syndication_id).single()
        if not result or not result["syndication_id"]:
            raise HTTPException(404, "Contract not found in graph")
            
        lots_data = [l for l in result["lots"] if l["lot_key"]]
        
        return {
            "syndication_id": result["syndication_id"],
            "title": result["title"],
            "budget_amount_eur": result["budget_amount_eur"],
            "award_date": result["award_date"],
            "authority": {
                "id": result["authority_id"],
                "name": result["authority_name"],
                "org_top_level": result["org_top_level"]
            } if result["authority_id"] else None,
            "nuts": result["nuts_code"],
            "lots": lots_data
        }

@router.get("/similar/companies/{nif}")
def get_similar_companies(nif: str, limit: int = Query(10, ge=1, le=50)):
    """Find similar companies based on shared CPV categories."""
    cypher = """
    MATCH (a:Company {nif: $nif})-[:WON]->(:Lot)-[:CLASSIFIED_AS]->(cpv:Cpv)
    MATCH (lo2:Lot)-[:CLASSIFIED_AS]->(cpv)<-[:CLASSIFIED_AS]-(lo3:Lot)
    MATCH (b:Company)-[:WON]->(lo2)
    WHERE b.nif <> $nif
    WITH b, count(DISTINCT cpv) AS shared_cpv, count(DISTINCT lo2) AS shared_lots
    RETURN b.nif AS nif, b.canonical_name AS canonical_name, b.is_ute AS is_ute, 
           shared_cpv, shared_lots
    ORDER BY shared_lots DESC LIMIT $limit
    """
    
    with get_driver().session() as session:
        results = []
        for record in session.run(cypher, nif=nif, limit=limit):
            results.append({
                "nif": record["nif"],
                "canonical_name": record["canonical_name"],
                "is_ute": record["is_ute"],
                "shared_cpv_count": record["shared_cpv"],
                "shared_lots_count": record["shared_lots"],
            })
            
        return {
            "nif": nif,
            "similar_companies": results
        }


# ── Structure: the public registers (DIR3, INVENTE) in the graph — structure_shape.py ──
_STRUCTURE_AUTHORITY = """
MATCH (au:Authority {id: $id})
CALL {
  WITH au
  OPTIONAL MATCH (au)-[:PART_OF*1..12]->(x:Authority)
  RETURN collect(DISTINCT CASE WHEN x IS NULL THEN null ELSE {id: x.id, dir3: x.dir3} END) AS chain
}
CALL {
  WITH au
  OPTIONAL MATCH (au)-[p:PART_OF]->(x:Authority)
  RETURN collect(CASE WHEN x IS NULL THEN null ELSE {id: x.id, name: x.name, via: p.via, level: x.level,
                 entity_type: x.entity_type, contracts: COUNT { (x)-[:TENDERED]->() }} END) AS parents
}
CALL {
  WITH au
  OPTIONAL MATCH (ch:Authority)-[p:PART_OF]->(au)
  WITH ch, p, CASE WHEN ch IS NULL THEN 0 ELSE COUNT { (ch)-[:TENDERED]->() } END AS n
  ORDER BY n DESC
  WITH collect(CASE WHEN ch IS NULL THEN null ELSE {id: ch.id, name: ch.name, via: p.via, level: ch.level,
               entity_type: ch.entity_type, contracts: n} END) AS kids
  RETURN kids[0..$limit] AS children, size(kids) AS children_total
}
CALL {
  WITH au
  OPTIONAL MATCH (co:Company)-[s:SAME_ENTITY_AS]->(au)
  RETURN collect(CASE WHEN co IS NULL THEN null ELSE {nif: co.nif, name: coalesce(co.canonical_name, co.nif),
                 via: s.via, is_ute: co.is_ute, won: COUNT { (co)-[:WON]->() }} END) AS same_entity
}
RETURN au {.*} AS au, chain, parents, children, children_total, same_entity
"""
_STRUCTURE_COMPANY = """
MATCH (co:Company {nif: $id})
CALL {
  WITH co
  OPTIONAL MATCH (co)-[s:SAME_ENTITY_AS]->(au:Authority)
  RETURN collect(CASE WHEN au IS NULL THEN null ELSE {id: au.id, name: au.name, via: s.via, level: au.level,
                 entity_type: au.entity_type, contracts: COUNT { (au)-[:TENDERED]->() }} END) AS same_entity
}
CALL {
  WITH co
  OPTIONAL MATCH (co)-[:SAME_NIF_AS*1..2]-(o:Company)
  WHERE o <> co
  RETURN collect(DISTINCT CASE WHEN o IS NULL THEN null ELSE {nif: o.nif, name: coalesce(o.canonical_name, o.nif),
                 is_ute: o.is_ute, won: COUNT { (o)-[:WON]->() }} END) AS same_nif
}
RETURN co {.*} AS co, same_entity, same_nif
"""


def read_structure(kind: str, id: str, limit: int = 50) -> dict:
    """An órgano's or an empresa's place among the others (structure_shape.py); 404 when not in the graph."""
    rows = _read(_STRUCTURE_AUTHORITY if kind == "authority" else _STRUCTURE_COMPANY, id=id, limit=limit)
    if not rows:
        raise HTTPException(404, ("Authority" if kind == "authority" else "Company") + " not in the graph")
    return (sshape.authority_structure if kind == "authority" else sshape.company_structure)(rows[0])


@router.get("/structure")
def structure(kind: str = Query(..., pattern="^(authority|company)$"),
              id: str = Query(..., min_length=1, max_length=300),
              limit: Annotated[int, Query(ge=1, le=500, description="most órganos that depend on it")] = 50):
    """What the public registers say about an órgano or an empresa, and the órganos and empresas they tie it to.
    authority: register {dir3, official_name, level, entity_type, root_dir3, root_name, invente, invente_type,
    dir3_scope}, ancestors (DIR3 chain, root first: {dir3, name, id when an órgano in the graph}), parents
    (PART_OF out), children (PART_OF in, by contracts, at most `limit`; children_total all of them), each
    {id, name, via, level, entity_type, contracts}, and same_entity: the empresas it also is {nif, name, won}.
    company: register {invente, invente_type}, same_entity: the órganos it also is {id, name, contracts}, and
    same_nif: the same NIF written another way {nif, name, won}. `won` counts lots won."""
    return read_structure(kind, id, limit)
