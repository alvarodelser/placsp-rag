"""Pure helpers for the graph explorer (stdlib only, no neo4j/FastAPI), so they test without a database.

The explorer draws a neighbourhood as {nodes, edges}:
  node ids   "contract:<syndication_id>", "authority:<id>", "company:<nif>", "lot:<lot_key>"
  edge rels  TENDERED (authority -> contract), HAS_LOT (contract -> lot),
             PARTICIPATED (company -> contract or lot) with an `outcome`: won | lost | excluded | unknown
A company's WON edge and its BID_ON edge (from an award resolution) on the same target become one
PARTICIPATED edge: what it won says the outcome, what it bid gives the price and rank.
"""
import re

KINDS = ("contract", "authority", "company")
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


def contract_props(c: dict) -> dict:
    return {"name": c.get("title") or c.get("expediente") or c.get("syndication_id"),
            "expediente": c.get("expediente"), "amount": c.get("budget_amount"),
            "date": c.get("award_date") or c.get("publication_date"),
            "status_code": c.get("status_code"), "contract_type_code": c.get("contract_type_code")}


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
