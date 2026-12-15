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
    """The participation rows to draw: all of them, or with "winners" the winning ones and every row
    of the company `keep` (the centre of the drawing, whatever it got)."""
    if mode == "all":
        return list(rows)
    return [r for r in rows if r.get("outcome") == "won" or (keep is not None and r["nif"] == keep)]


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
