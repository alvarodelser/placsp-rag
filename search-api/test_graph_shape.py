import graph_shape as shape


def test_lucene_query_prefixes_every_word_and_drops_syntax():
    assert shape.lucene_query("Limp  Madrid") == "limp* AND madrid*"
    assert shape.lucene_query('ayto. "de" (Sevilla)~ OR *') == "ayto* AND de* AND sevilla* AND or*"
    assert shape.lucene_query("  -- ") is None


def test_looks_like_id():
    assert shape.looks_like_id("b-12.345.678") == "B12345678"
    assert shape.looks_like_id("L01280796") == "L01280796"
    assert shape.looks_like_id("limpiezas") is None
    assert shape.looks_like_id("ab 12") is None


def test_better_prefers_won():
    assert shape.better("lost", "won") == "won"
    assert shape.better("excluded", "lost") == "lost"
    assert shape.better(None, "excluded") == "excluded"


def row(sid, nif, lot=None, outcome="won", **kw):
    return {"sid": sid, "nif": nif, "name": kw.pop("name", nif), "is_ute": False, "lot_key": lot,
            "outcome": outcome, "amount": None, "price": None, "rank": None, "score": None, **kw}


def test_dedupe_joins_won_and_bid_on_the_same_lot():
    rows = shape.dedupe_rows([row("c", "A", "c:1", "won", amount=100.0),
                              row("c", "A", "c:1", "won", price=99.0, rank=1)])
    assert len(rows) == 1 and rows[0]["amount"] == 100.0 and rows[0]["price"] == 99.0 and rows[0]["rank"] == 1


def test_dedupe_drops_a_lotless_bid_covered_by_a_lot_row():
    rows = shape.dedupe_rows([row("c", "A", "c:1", "won"), row("c", "A", None, "lost"), row("c", "B", None, "lost")])
    assert {(r["nif"], r["lot_key"]) for r in rows} == {("A", "c:1"), ("B", None)}


def test_participation_on_contract_aggregates_lots():
    g = shape.Graph()
    g.node("contract", "c", name="C")
    shape.add_participation(g, [row("c", "A", "c:1", "won", amount=10.0), row("c", "A", "c:2", "lost"),
                                row("c", "B", "c:2", "won", amount=5.0)])
    edges = {e["src"]: e for e in g.out("contract:c")["edges"]}
    assert edges["company:A"]["outcome"] == "won"
    assert edges["company:A"]["lots"] == 2 and edges["company:A"]["lots_won"] == 1
    assert edges["company:A"]["amount"] == 10.0
    assert edges["company:B"]["dst"] == "contract:c"


def test_participation_on_lots_when_drawn():
    g = shape.Graph()
    c = g.node("contract", "c", name="C")
    g.edge(c, g.node("lot", "c:1"), "HAS_LOT")
    g.edge(c, g.node("lot", "c:2"), "HAS_LOT")
    shape.add_participation(g, [row("c", "A", "c:1", "won"), row("c", "B", "c:2", "lost"), row("c", "C", None, "excluded")],
                            lots_as_nodes=True)
    dst = {e["src"]: (e["dst"], e["outcome"]) for e in g.out(c)["edges"] if e["rel"] == "PARTICIPATED"}
    assert dst == {"company:A": ("lot:c:1", "won"), "company:B": ("lot:c:2", "lost"),
                   "company:C": ("contract:c", "excluded")}


def test_participation_skips_contracts_not_drawn():
    g = shape.Graph()
    shape.add_participation(g, [row("x", "A")])
    assert g.out(None)["edges"] == []
