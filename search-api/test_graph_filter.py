"""graph_filter: checking a filter and writing its Cypher, without a database."""
import pytest

import graph_filter as gf


def test_normalize_keeps_known_keys_in_canonical_form():
    spec = gf.normalize({"entity": "authority", "date_from": "2025", "date_to": "2025", "amount_min": "1000,5",
                         "cpv": ["45000000", "9091 0000"], "nuts": ["es30"], "contract_type": [3, "2"],
                         "company_nifs": ["b-12.345.678"], "unknown": "x", "name": "  ayuntamiento   de ",
                         "max_bids": 1.0, "sort": ""})
    assert spec == {"entity": "authority", "date_from": "2025-01-01", "date_to": "2025-12-31", "amount_min": 1000.5,
                    "cpv": ["45", "9091"], "nuts": ["ES30"], "contract_type": ["3", "2"],
                    "company_nifs": ["B12345678"], "role": "any", "name": "ayuntamiento de", "max_bids": 1}


@pytest.mark.parametrize("bad", [
    {"entity": "person"}, {"date_from": "ayer"}, {"amount_min": -1}, {"amount_min": "mucho"},
    {"cpv": ["45; DROP"]}, {"nuts": ["FR10"]}, {"contract_type": ["99"]}, {"procedure": ["x"]},
    {"company_nifs": ["B1"], "role": "owner"}, {"sort": "random"},
    {"date_from": "2025-02-01", "date_to": "2025-01-01"}, {"amount_min": 10, "amount_max": 5},
    {"min_bids": 4, "max_bids": 2}, "not a dict",
])
def test_normalize_refuses_wrong_values(bad):
    with pytest.raises(gf.FilterError):
        gf.normalize(bad)


def test_empty_filter_is_true():
    assert gf.normalize(None) == {} and gf.normalize({}) == {}
    assert gf.contract_where({}) == ("true", {})
    assert not gf.has_contract_terms({"entity": "company", "name": "x"})
    assert gf.has_contract_terms({"cpv": ["45"]})


def test_values_are_parameters_never_text():
    nasty = "x' }) DETACH DELETE n //"
    spec = gf.normalize({"entity": "company", "name": nasty, "authority_ids": [nasty], "company_nifs": [nasty]})
    for q, p in [gf.find_query(spec), gf.contract_where(spec)]:
        assert "DELETE" not in q and nasty not in q
        assert nasty in str(p) or nasty.upper().replace(" ", "") in str(p)


def test_contract_where_writes_each_condition():
    spec = gf.normalize({"date_from": "2024-01-01", "date_to": "2024-12-31", "amount_max": 5e5, "cpv": ["9091"],
                         "nuts": ["ES61"], "procedure": ["3"], "authority_ids": ["L1"], "company_nifs": ["B1"],
                         "role": "won", "max_bids": 1, "min_bids": 1})
    q, p = gf.contract_where(spec, "c")
    for frag in ["coalesce(c.award_date, c.publication_date) >= $f_date_from", "c.budget_amount <= $f_amount_max",
                 "CLASSIFIED_AS", "LOCATED_IN", "toString(c.procedure_code) IN $f_procedure", "fau.id IN $f_authority_ids",
                 "[:WON]", "flo.n_bids <= $f_max_bids", "flo.n_bids >= $f_min_bids"]:
        assert frag in q
    assert "BID_ON" not in q                          # role won: only WON
    assert p["f_nifs"] == ["B1"] and p["f_cpv"] == ["9091"]


@pytest.mark.parametrize("entity,label", [("authority", ":Authority"), ("company", ":Company"), ("contract", ":Contract")])
def test_find_query_per_entity(entity, label):
    q, p = gf.find_query(gf.normalize({"entity": entity, "min_contracts": 3, "sort": "amount"}), limit=9999)
    assert label in q and "LIMIT $f_limit" in q and p["f_limit"] == 500
    assert "RETURN '" + entity + "' AS kind" in q


def test_company_listing_counts_bids_only_when_asked():
    q, _ = gf.find_query(gf.normalize({"entity": "company"}))
    assert "BID_ON" not in q
    q, _ = gf.find_query(gf.normalize({"entity": "company", "include_bids": True}))
    assert q.count("BID_ON") == 2


def test_find_needs_an_entity():
    with pytest.raises(gf.FilterError):
        gf.find_query({"cpv": ["45"]})


def test_describe_reads_the_filter():
    d = gf.describe(gf.normalize({"entity": "authority", "date_from": "2025", "date_to": "2025", "max_bids": 1,
                                  "contract_type": ["3"], "amount_min": 1e6}))
    assert d == ["Órganos de contratación", "adjudicados entre 2025-01-01 y 2025-12-31", "importe ≥ 1.000.000 €",
                 "tipo: Obras", "un solo licitador"]


def test_named_authority_and_company():
    spec = gf.normalize({"entity": "contract", "authority_name": "Ayuntamiento  Madrid", "company_name": "Ferrovial", "role": "won"})
    q, p = gf.contract_where(spec)
    assert p["f_awords"] == ["ayuntamiento", "madrid"] and p["f_cwords"] == ["ferrovial"]
    assert "fau.name" in q and "fco.canonical_name" in q and "BID_ON" not in q
    assert gf.describe(spec)[1:] == ["ganados por una empresa «Ferrovial»", "del órgano «Ayuntamiento Madrid»"]
