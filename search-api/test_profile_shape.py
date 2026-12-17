"""The profile pages' sums (profile_shape), on rows shaped as graph_api's queries return them."""
import profile_shape as ps


def lot(sid, key, winners, cpv=(), proc="1", n_bids=None, sme=None):
    return {"sid": sid, "lot_key": key, "procedure_code": proc, "n_bids": n_bids, "sme_awarded": sme,
            "cpv": list(cpv), "winners": [{"nif": n, "name": n.lower(), "amount": a} for n, a in winners]}


AUTH_ROWS = [
    # c1: two lots, one company, cleaning and waste
    lot("c1", "c1:1", [("A", 100.0)], cpv=["90910000", "90500000"], n_bids=1, sme=True),
    lot("c1", "c1:2", [("A", 50.0)], cpv=["90910000"], n_bids=3, sme=True),
    # c2: works, another company, negotiated
    lot("c2", "c2:0", [("B", 300.0)], cpv=["45200000"], proc="3", n_bids=6, sme=False),
    # c3: not awarded: left out of everything
    lot("c3", "c3:0", [], cpv=["45200000"], n_bids=2),
]


def test_authority_kpis_count_each_contract_once():
    p = ps.authority_profile({"id": "AU", "name": "Ayto"}, AUTH_ROWS)
    assert p["kpis"] == {"contracts": 2, "awarded": 450.0, "companies": 2}
    assert [(c["id"], c["n"], c["eur"]) for c in p["companies"]] == [("B", 1, 300.0), ("A", 1, 150.0)]


def test_sunburst_centre_is_distinct_while_sectors_overlap():
    p = ps.authority_profile({"id": "AU"}, AUTH_ROWS)
    cpv = p["cpv"]
    assert cpv["total"] == {"n": 2, "eur": 450.0}
    divs = {d["code"]: d for d in cpv["divisions"]}
    # c1 touches 909 and 905: counted once in division 90, once in each group
    assert (divs["90"]["n"], divs["90"]["eur"]) == (1, 150.0)
    assert {g["code"]: g["n"] for g in divs["90"]["groups"]} == {"909": 1, "905": 1}
    assert (divs["45"]["n"], divs["45"]["eur"]) == (1, 300.0)
    # the chart's leaves: 5-digit prefixes, which it sums up to the divisions
    assert {l["code"]: (l["n"], l["eur"]) for l in cpv["leaves"]} == {
        "90910": (1, 150.0), "90500": (1, 150.0), "45200": (1, 300.0)}


def test_how_it_awards_keeps_each_indicator_apart():
    how = ps.authority_profile({"id": "AU"}, AUTH_ROWS)["how"]
    procs = {p["code"]: p for p in how["procedures"]}
    assert procs["1"]["n"] == 1 and procs["3"]["eur"] == 300.0
    assert round(procs["3"]["share_eur"], 3) == round(300 / 450, 3)
    comp = how["competition"]
    assert comp["known"]["n"] == 3 and comp["median"] == 3
    b = {x["key"]: x for x in comp["buckets"]}
    assert (b["1"]["n"], b["2-3"]["n"], b["6+"]["n"]) == (1, 1, 1)
    assert how["sme"] == {"known": {"n": 3, "eur": 450.0}, "yes": {"n": 2, "eur": 150.0}}


def crow(sid, won, amount=None, lot_key=None, au="AU", cpv=(), name=None, date="2025-01-01"):
    return {"sid": sid, "title": f"T {sid}", "date": date, "authority_id": au, "authority_name": au.lower(),
            "lot_key": lot_key, "won": won, "amount": amount, "name": name, "cpv": list(cpv)}


def test_company_profile_success_and_sectors():
    rows = [
        crow("c1", True, 100.0, "c1:1", cpv=["90910000"], name="LIMPIEZAS SL"),
        crow("c1", True, 100.0, "c1:1", cpv=["90910000"], name="LIMPIEZAS SL"),   # WON and BID_ON won: once
        crow("c1", True, 40.0, "c1:2", cpv=["90910000", "77300000"], name="Limpiezas, S.L."),
        crow("c2", False, None, "c2:0", au="AU2", cpv=["90910000"]),
        crow("c3", True, 10.0, "c3:0", au="AU2", cpv=["45000000"], name="LIMPIEZAS SL", date="2026-01-01"),
    ]
    p = ps.company_profile({"nif": "B1", "canonical_name": "LIMPIEZAS SL"}, rows)
    assert p["kpis"] == {"won": 2, "awarded": 150.0, "took_part": 3, "authorities": 2}
    assert p["aliases"] == ["Limpiezas, S.L."]
    assert p["bid_data"] is True
    divs = {d["code"]: d for d in p["cpv"]["divisions"]}
    assert (divs["90"]["n"], divs["90"]["took_part"]) == (1, 2)
    assert p["cpv"]["total"] == {"n": 2, "eur": 150.0}
    assert [c["id"] for c in p["contracts"]["won"]] == ["c3", "c1"]
    assert p["contracts"]["lost"][0]["eur"] is None


def test_company_without_bid_records_has_no_success_rate():
    p = ps.company_profile({"nif": "B1"}, [crow("c1", True, 5.0, "c1:0", cpv=["90910000"])])
    assert p["bid_data"] is False and p["kpis"]["took_part"] is None
    assert "took_part" not in p["cpv"]["divisions"][0]


def test_rivals_by_bids_head_to_head():
    rows = [{"nif": "R", "name": "Rival", "me_won": 1, "they_won": 0},
            {"nif": "R", "name": "Rival", "me_won": 0, "they_won": 1},
            {"nif": "Q", "name": "Otra", "me_won": 0, "they_won": 1}]
    out = ps.rivals_by_bids(rows)
    assert out[0] == {"id": "R", "name": "Rival", "is_ute": None, "together": 2, "me_won": 1, "they_won": 1}


def test_rivals_by_similar_counts_a_contract_once_and_skips_itself():
    h = lambda i, nif, s: {"_id": i, "adjudicatario_nif": nif, "adjudicatario": nif, "title": f"t{i}", "_similarity": s}
    out = ps.rivals_by_similar("ME", [[h(1, "R", 0.9), h(2, "ME", 0.95)], [h(1, "R", 0.8), h(3, "R", 0.7)]])
    assert out == [{"id": "R", "name": "R", "contracts": 2, "similarity": 0.8, "example": "t1", "example_id": 1}]


def test_a_lost_lot_of_a_won_contract_is_bid_data():
    p = ps.company_profile({"nif": "B1"}, [crow("c1", True, 5.0, "c1:1"), crow("c1", False, None, "c1:2")])
    assert p["bid_data"] is True and p["kpis"]["took_part"] == 1 and p["contracts"]["n_lost"] == 0


def test_encargos_by_administration():
    rows = [
        {**crow("e1", True, 300.0, "e1:0"), "channel": "propios", "admin": "Junta de Andalucía"},
        {**crow("e2", True, 100.0, "e2:0", au="AU2"), "channel": "propios", "admin": None},
        {**crow("m1", True, 100.0, "m1:0"), "channel": "placsp_mayores", "admin": "Junta de Andalucía"},
    ]
    p = ps.company_profile({"nif": "A1", "invente": "X1", "invente_type": "Sociedad mercantil"}, rows)
    e = p["encargos"]
    assert (e["n"], e["eur"], e["share_n"], e["share_eur"]) == (2, 400.0, 2 / 3, 0.8)
    assert [(a["name"], a["n"]) for a in e["by_admin"]] == [("Junta de Andalucía", 1), ("au2", 1)]
    assert p["register"] == {"invente": "X1", "invente_type": "Sociedad mercantil"}
    assert ps.company_profile({"nif": "B1"}, rows[2:])["encargos"] is None


def test_authority_tree_scope_counts_the_órganos_that_tendered():
    rows = [{**lot("c1", "c1:1", [("B1", 10)]), "by": "A1"},
            {**lot("c2", "c2:1", [("B2", 5)]), "by": "A2"},
            {**lot("c3", "c3:1", [("B1", 1)]), "by": "A2"}]
    p = ps.authority_profile({"id": "A1"}, rows, tree=True)
    assert p["scope"] == {"tree": True, "authorities": 2}
    assert p["kpis"]["contracts"] == 3
    assert ps.authority_profile({"id": "A1"}, [lot("c1", "c1:1", [("B1", 10)])])["scope"] == {"tree": False, "authorities": 1}
