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


# ── Budgeted neighbourhoods ──────────────────────────────────────────────────

def test_bidders_mode_keeps_the_old_booleans():
    assert [shape.bidders_mode(v) for v in ("all", "true", "1", "True", True)] == ["all"] * 5
    assert [shape.bidders_mode(v) for v in ("winners", "false", "0", None, False)] == ["winners"] * 5
    import pytest
    with pytest.raises(ValueError):
        shape.bidders_mode("some")


def test_rank_contracts_latest_or_largest_empty_last_ties_by_id():
    cts = [{"syndication_id": "b", "award_date": "2025-01-01", "budget_amount": 5.0},
           {"syndication_id": "a", "award_date": "2025-01-01", "budget_amount": None},
           {"syndication_id": "c", "publication_date": "2025-06-01", "budget_amount": 5.0},
           {"syndication_id": "d", "budget_amount": 9.0}]
    assert [c["syndication_id"] for c in shape.rank_contracts(cts, "recent")] == ["c", "a", "b", "d"]
    assert [c["syndication_id"] for c in shape.rank_contracts(cts, "count")] == ["c", "a", "b", "d"]
    assert [c["syndication_id"] for c in shape.rank_contracts(cts, "amount")] == ["d", "c", "b", "a"]


def test_order_clauses_put_empty_values_last_and_break_ties():
    assert shape.contract_order("recent").endswith("ct.syndication_id")
    assert shape.contract_order("count") == shape.contract_order("recent")
    assert shape.contract_order("amount", "c").startswith("c.budget_amount IS NULL, c.budget_amount DESC")
    assert shape.counterpart_order("count").startswith("n_contracts DESC")
    assert shape.counterpart_order("amount").startswith("amount IS NULL")
    assert all(shape.counterpart_order(s).endswith("okey") for s in shape.SORTS)


def test_rank_counterparts():
    rows = [{"key": "B", "contracts": 3, "amount": None, "last": "2024-01-01"},
            {"key": "A", "contracts": 1, "amount": 50.0, "last": "2025-01-01"},
            {"key": "C", "contracts": 3, "amount": 50.0, "last": "2024-01-01"}]
    assert [r["key"] for r in shape.rank_counterparts(rows, "recent")] == ["A", "B", "C"]
    assert [r["key"] for r in shape.rank_counterparts(rows, "amount")] == ["A", "C", "B"]
    assert [r["key"] for r in shape.rank_counterparts(rows, "count")] == ["B", "C", "A"]


def test_winners_only_keeps_the_centre_and_counts_who_is_hidden():
    rows = [row("c", "A", "c:1", "won"), row("c", "B", "c:1", "lost"), row("c", "C", None, "excluded"),
            row("d", "B", "d:1", "lost"), row("d", "D", "d:1", "won"), row("d", "D", "d:2", "won")]
    kept = shape.keep_participants(rows, "winners", keep="B")
    assert {(r["sid"], r["nif"]) for r in kept} == {("c", "A"), ("c", "B"), ("d", "B"), ("d", "D")}
    assert shape.keep_participants(rows, "all") == rows
    g = shape.Graph()
    for sid in ("c", "d", "e"):
        g.node("contract", sid)
    shape.add_participation(g, kept)
    shape.mark_bidders(g, ["c", "d", "e"], rows, kept)
    n = g.nodes
    assert (n["contract:c"]["n_bidders"], n["contract:c"]["n_hidden_bidders"]) == (3, 1)
    assert (n["contract:d"]["n_bidders"], n["contract:d"]["n_hidden_bidders"]) == (2, 0)
    assert (n["contract:e"]["n_bidders"], n["contract:e"]["n_hidden_bidders"]) == (0, 0)
    shape.mark_bidders(g, ["c"], rows, rows)
    assert n["contract:c"]["n_hidden_bidders"] == 0


def test_around_a_company_only_the_winners_of_its_lots():
    # m: many lots; B bid on m:1 (lost to A) and won m:2 with E; C and D won other lots it had no part in.
    # s: one lot, B bid without naming it; F won it. u: lots, B bid without naming one: no winner drawn.
    rows = [row("m", "A", "m:1", "won"), row("m", "B", "m:1", "lost"), row("m", "B", "m:2", "won"), row("m", "E", "m:2", "won"),
            row("m", "C", "m:3", "won"), row("m", "D", "m:4", "won"),
            row("s", "B", None, "lost"), row("s", "F", "s:1", "won"),
            row("u", "B", None, "lost"), row("u", "G", "u:1", "won"), row("u", "H", "u:2", "won")]
    kept = shape.keep_participants(rows, "winners", keep="B")
    assert {(r["sid"], r["nif"]) for r in kept} == {("m", "A"), ("m", "B"), ("m", "E"), ("s", "B"), ("s", "F"), ("u", "B")}
    g = shape.Graph()
    for sid in ("m", "s", "u"):
        g.node("contract", sid)
    shape.mark_bidders(g, ["m", "s", "u"], rows, kept)
    assert (g.nodes["contract:m"]["n_bidders"], g.nodes["contract:m"]["n_hidden_bidders"]) == (5, 2)
    assert g.nodes["contract:u"]["n_hidden_bidders"] == 2
    # around an authority (no centre company), every winner as before
    assert {r["nif"] for r in shape.keep_participants(rows, "winners")} == {"A", "B", "E", "C", "D", "F", "G", "H"}


class _Date:
    def iso_format(self):
        return "2025-03-01"


def test_dealt_edges_go_from_authority_to_company():
    g = shape.Graph()
    au = g.node("authority", "L1", name="Ayto")
    shape.add_dealt(g, au, "authority", [
        {"key": "B1", "name": "EMPRESA", "is_ute": False, "contracts": 4, "won": 2, "amount": 30.0, "last": "2025-06-01"},
        {"key": "B2", "name": None, "contracts": 1, "won": 0, "amount": None, "last": _Date()}])
    out = g.out(au)
    assert out["nodes"][1] == {"id": "company:B1", "kind": "company", "key": "B1", "name": "EMPRESA", "is_ute": False}
    e = {x["dst"]: x for x in out["edges"]}
    assert e["company:B1"] == {"src": "authority:L1", "dst": "company:B1", "rel": "DEALT",
                               "contracts": 4, "won": 2, "amount": 30.0, "last": "2025-06-01"}
    assert e["company:B2"]["amount"] is None and e["company:B2"]["last"] == "2025-03-01"
    g = shape.Graph()
    co = g.node("company", "B1", name="EMPRESA")
    shape.add_dealt(g, co, "company", [{"key": "L1", "name": "Ayto", "org_top_level": "Local",
                                        "contracts": 1, "won": 1, "amount": 3.0, "last": None}])
    e = g.out(co)["edges"][0]
    assert (e["src"], e["dst"], e["last"]) == ("authority:L1", "company:B1", None)
    assert g.nodes["authority:L1"]["org_top_level"] == "Local"


def test_top_drops_rows_without_id_and_ranks_by_amount():
    rows = [{"id": "a", "name": "A", "amount": 5}, {"id": None, "amount": 99}, {"id": "b", "name": "B", "amount": None},
            {"id": "c", "name": "C", "amount": 7}]
    assert [r["id"] for r in shape.top(rows, n=2)] == ["c", "a"]
    assert [r["id"] for r in shape.top(rows)] == ["c", "a", "b"]


def test_cpv_divisions_group_by_two_digits():
    rows = [{"code": "90", "n": 2}, {"code": "45", "n": 3}, {"code": "90", "n": 2}, {"code": None, "n": 9}]
    assert shape.cpv_divisions(rows) == [{"code": "90000000", "n": 4}, {"code": "45000000", "n": 3}]


def test_contract_details_lots_winners_and_bidders():
    ct = {"syndication_id": "c2", "title": "Parques", "budget_amount": 100.0, "procedure_code": "1"}
    lots = [{"lot_key": "c2:2", "name": "Sur", "cpv": ["77310000"], "winners": [{"nif": "A1", "name": "SER", "amount": 20.0}]},
            {"lot_key": "c2:1", "name": "Norte", "cpv": ["77310000", "45000000"], "winners": [{"nif": "B1", "name": "LIM", "amount": 10.0}]}]
    d = shape.contract_details(ct, {"id": "au1", "name": "Ayto"}, ["ES300", None], lots, ["A1", "B1", "B1", None])
    assert d["name"] == "Parques" and d["authority"]["name"] == "Ayto" and d["nuts"] == ["ES300"]
    assert [lo["key"] for lo in d["lots"]] == ["c2:1", "c2:2"]
    assert d["cpv"] == ["45000000", "77310000"] and d["awarded"] == 30.0 and d["n_bidders"] == 2
    assert shape.contract_details(ct, None, [], [], [])["authority"] is None


def test_add_twins_marks_public_and_brings_the_other_side():
    g = shape.Graph()
    g.node("company", "A1", name="TRAGSA")
    g.node("authority", "X9", name="Ayuntamiento")
    shape.add_twins(g, [
        {"nif": "A1", "co_name": "TRAGSA", "is_ute": False, "au_id": "AU1", "au_name": "Órgano de Tragsa", "depth": 1, "contracts": 3},
        {"nif": "P1", "co_name": "Empresa municipal", "is_ute": False, "au_id": "X9", "au_name": "Ayuntamiento", "depth": 2, "contracts": 9},
        {"nif": "A2", "co_name": "Pública sin órgano", "is_ute": False, "au_id": None},
    ])
    n = g.nodes
    assert n["company:A1"]["public"] and n["authority:AU1"]["public"] and n["authority:X9"]["public"]
    assert n["authority:AU1"].get("twin_only") and n["company:P1"].get("twin_only") and n["company:A2"].get("twin_only")
    assert not n["company:A1"].get("twin_only") and not n["authority:X9"].get("twin_only")
    assert ("company:A1", "authority:AU1", "SAME_ENTITY_AS") in g.edges
    assert ("company:P1", "authority:X9", "SAME_ENTITY_AS") in g.edges
    assert n["authority:AU1"]["main"] and n["authority:AU1"]["nif"] == "A1" and n["authority:AU1"]["units"] == 0


def test_one_nif_is_one_body_its_main_organo_the_shallowest():
    g = shape.Graph()
    g.node("authority", "U2", name="Dirección de obras")             # a unit already drawn
    rows = [{"nif": "Q1", "co_name": "UNIVERSIDAD", "au_id": u, "au_name": u, "depth": d, "contracts": c}
            for u, d, c in [("U2", 3, 50), ("U1", 2, 4), ("U3", 2, 1), ("U4", None, 900)]]
    shape.add_twins(g, rows)
    n = g.nodes
    assert n["authority:U1"]["main"] and n["authority:U1"]["units"] == 3          # shallowest wins over contracts
    assert n["authority:U2"]["unit_of"] == "authority:U1" and n["authority:U2"]["nif"] == "Q1"
    assert "authority:U3" not in n and "authority:U4" not in n                    # the other units stay folded
    assert ("company:Q1", "authority:U1", "SAME_ENTITY_AS") in g.edges and ("company:Q1", "authority:U2", "SAME_ENTITY_AS") in g.edges
    assert shape.main_unit([{"au_id": "B", "depth": 1, "contracts": 2}, {"au_id": "A", "depth": 1, "contracts": 9}])["au_id"] == "A"
    assert shape.main_unit([{"au_id": None}]) is None
    assert shape.contract_props({"syndication_id": "s", "category": "propios"})["channel"] == "propios"

