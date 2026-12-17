"""data_checks: the page checks over plain payloads (no Neo4j, no API)."""
import data_checks as dc
import profile_shape as ps


def _codes(rows):
    return {code for _, code, _ in rows}


def _lot_rows():
    w = lambda nif, amount: {"nif": nif, "name": nif, "amount": amount}
    return [
        {"sid": "c1", "lot_key": "c1:0", "procedure_code": "1", "n_bids": 3, "sme_awarded": True, "cpv": ["90910000"], "winners": [w("A", 100)]},
        {"sid": "c2", "lot_key": "c2:1", "procedure_code": "3", "n_bids": 1, "sme_awarded": False, "cpv": ["45200000"], "winners": [w("B", 300)]},
        {"sid": "c2", "lot_key": "c2:2", "procedure_code": "3", "n_bids": None, "sme_awarded": None, "cpv": [], "winners": [w("A", 50)]},
    ]


def test_a_consistent_authority_passes():
    p = ps.authority_profile({"id": "L01", "name": "Ayto"}, _lot_rows())
    rc = {"contracts": 2, "awarded": 450, "companies": 2, "with_cpv": 2}
    st = {"parents": [{"id": "X"}], "children_total": 0}
    assert dc.check_authority(p, rc, structure=st) == []


def test_contracts_without_cpv_are_the_bug_seen_on_the_page():
    rows = [{**r, "cpv": []} for r in _lot_rows()]
    p = ps.authority_profile({"id": "L01"}, rows)
    found = dc.check_authority(p, {"contracts": 2, "awarded": 450, "companies": 2, "with_cpv": 0}, structure={"parents": [{}]})
    assert ("error", "A-cpv-none") in {(lv, c) for lv, c, _ in found}


def test_kpis_that_differ_from_the_recount_are_errors():
    p = ps.authority_profile({"id": "L01"}, _lot_rows())
    found = dc.check_authority(p, {"contracts": 3, "awarded": 900, "companies": 2, "with_cpv": 2}, structure={"parents": [{}]})
    assert {"A-contracts", "A-awarded"} <= _codes(found)


def test_a_smaller_tree_and_no_register_are_flagged():
    p = ps.authority_profile({"id": "L01"}, _lot_rows())
    tree = {"kpis": {"contracts": 1, "awarded": 100, "companies": 1}}
    found = dc.check_authority(p, {"contracts": 2, "awarded": 450, "companies": 2, "with_cpv": 2}, tree=tree, structure=None)
    assert {"A-tree", "A-register"} <= _codes(found)


def test_company_checks():
    rows = [{"sid": "c1", "lot_key": "c1:0", "won": True, "amount": 100, "authority_id": "L01", "cpv": ["90910000"]},
            {"sid": "c2", "lot_key": "c2:1", "won": False, "authority_id": "L01", "cpv": ["90910000"]}]
    p = ps.company_profile({"nif": "B1"}, rows)
    assert dc.check_company(p, {"won": 1, "awarded": 100, "authorities": 1, "with_cpv": 1}) == []
    bad = dc.check_company(p, {"won": 2, "awarded": 100, "authorities": 1, "with_cpv": 0})
    assert {"E-won", "E-cpv-none"} <= _codes(bad)


def test_licitacion_index_against_graph():
    doc = {"contracting_authority_id": "L01", "adjudicatario_nif": "B-1", "awarded_amount": 100, "cpv": ["90910000", "90911000"]}
    award = {"authority": {"id": "L01"}, "awarded": 100, "cpv": ["90910000", "90911000"],
             "lots": [{"winners": [{"nif": "B1", "amount": 100}]}]}
    assert dc.check_licitacion({"doc": doc, "award": award}) == []
    found = dc.check_licitacion({"doc": doc, "award": {**award, "cpv": [], "lots": [{"winners": [{"nif": "B9"}]}]}})
    assert {("error", "L-cpv"), ("error", "L-winner")} <= {(lv, c) for lv, c, _ in found}
    assert _codes(dc.check_licitacion({"doc": doc, "award": None})) == {"L-graph"}


def test_summary_puts_errors_first():
    found = [{"page": "órgano", "id": "L1", "level": "warn", "code": "A-register", "message": "x"},
             {"page": "órgano", "id": "L2", "level": "error", "code": "A-cpv-none", "message": "y"}]
    out = dc.summary(found, dc.Counter({"órganos": 2})).splitlines()
    assert out[1].startswith("ERROR A-cpv-none")
