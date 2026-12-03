"""graph_filter: checking a filter and writing its Cypher, without a database."""
import pytest

import graph_filter as gf


def test_normalize_keeps_known_keys_in_canonical_form():
    spec = gf.normalize({"entity": "authority", "date_from": "2025", "date_to": "2025", "amount_min": "1000,5",
                         "cpv": ["45000000", "9091 0000"], "nuts": ["es30"], "contract_type": [3, "2"],
                         "company_nifs": ["b-12.345.678"], "unknown": "x", "name": "  ayuntamiento   de ",
                         "cypher": [{"where": "  ct.budget_amount > 1  "}, {"label": "", "where": ""}], "sort": ""})
    assert spec == {"entity": "authority", "date_from": "2025-01-01", "date_to": "2025-12-31", "amount_min": 1000.5,
                    "cpv": ["45", "9091"], "nuts": ["ES30"], "contract_type": ["3", "2"],
                    "company_nifs": ["B12345678"], "role": "any", "name": "ayuntamiento de",
                    "cypher": [{"label": "ct.budget_amount > 1", "where": "ct.budget_amount > 1"}]}


@pytest.mark.parametrize("bad", [
    {"entity": "person"}, {"date_from": "ayer"}, {"amount_min": -1}, {"amount_min": "mucho"},
    {"cpv": ["45; DROP"]}, {"nuts": ["FR10"]}, {"contract_type": ["99"]}, {"procedure": ["x"]},
    {"company_nifs": ["B1"], "role": "owner"}, {"sort": "random"},
    {"date_from": "2025-02-01", "date_to": "2025-01-01"}, {"amount_min": 10, "amount_max": 5},
    {"cypher": [{"where": "x"}] * 6}, {"cypher": [42]}, "not a dict",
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
                         "role": "won"})
    q, p = gf.contract_where(spec, "c")
    for frag in ["coalesce(c.award_date, c.publication_date) >= $f_date_from", "c.budget_amount <= $f_amount_max",
                 "CLASSIFIED_AS", "LOCATED_IN", "toString(c.procedure_code) IN $f_procedure", "fau.id IN $f_authority_ids",
                 "[:WON]"]:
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
    d = gf.describe(gf.normalize({"entity": "authority", "date_from": "2025", "date_to": "2025",
                                  "cypher": [{"label": "Un solo licitador", "where": "EXISTS { MATCH (ct)-[:HAS_LOT]->(l:Lot) WHERE l.n_bids = 1 }"}],
                                  "contract_type": ["3"], "amount_min": 1e6}))
    assert d == ["Órganos de contratación", "adjudicados entre 2025-01-01 y 2025-12-31", "importe ≥ 1.000.000 €",
                 "tipo: Obras", "Un solo licitador"]


def test_named_authority_and_company():
    spec = gf.normalize({"entity": "contract", "authority_name": "Ayuntamiento  Madrid", "company_name": "Ferrovial", "role": "won"})
    q, p = gf.contract_where(spec)
    assert p["f_awords"] == ["ayuntamiento", "madrid"] and p["f_cwords"] == ["ferrovial"]
    assert "fau.name" in q and "fco.canonical_name" in q and "BID_ON" not in q
    assert gf.describe(spec)[1:] == ["ganados por una empresa «Ferrovial»", "del órgano «Ayuntamiento Madrid»"]


SOLO = "EXISTS { MATCH (ct)-[:HAS_LOT]->(l:Lot) WHERE l.n_bids = 1 }"


def test_cypher_conditions_go_in_as_written_on_ct():
    spec = gf.normalize({"cypher": [{"label": "Un solo licitador", "where": SOLO}, "ct.budget_amount > 10"]})
    q, p = gf.contract_where(spec)
    assert q == f"({SOLO}) AND (ct.budget_amount > 10)" and p == {}
    assert gf.has_contract_terms(spec)
    with pytest.raises(ValueError):
        gf.contract_where(spec, "c")                  # conditions name the contract ct


@pytest.mark.parametrize("ok", [
    SOLO, "COUNT { (ct)-[:HAS_LOT]->(:Lot) } > 5", "ct.title CONTAINS 'set; delete // (' ",
    "EXISTS { MATCH (a:Authority)-[:TENDERED]->(ct) WHERE a.name =~ '(?i).*ayto.*' }", "ct.title STARTS WITH 'x' AND ct.title ENDS WITH 'y'",
    "date(substring(ct.award_date, 0, 10)) >= date('2025-01-01')", "any(x IN ['1', '2'] WHERE ct.contract_type_code = x)",
    "duration.between(date('2025-01-01'), date(ct.award_date)).days > 30", "toLower(ct.title) CONTAINS 'limpieza'",
])
def test_check_cypher_lets_read_only_expressions_through(ok):
    assert gf.check_cypher(ok) == ok.strip()


@pytest.mark.parametrize("bad", [
    "", "   ", "x" * 2000,
    "true) DETACH DELETE ct //", "true } MATCH (n) DETACH DELETE n {", "true) RETURN 1 UNION MATCH (n",
    "EXISTS { MATCH (n) SET n.x = 1 }", "EXISTS { CREATE (n) }", "EXISTS { MERGE (n:X) }",
    "EXISTS { CALL db.labels() YIELD label }", "apoc.text.join(['a'], '') = 'a'", "dbms . info() IS NULL",
    "ct.x = 1; MATCH (n) DELETE n", "ct.x = 1 /* */", "ct.title = 'unclosed", "(ct.x = 1", "ct.x = 1)", "[1, 2)",
    "EXISTS { LOAD CSV FROM 'http://x' AS r }", "ct.`create` IS NULL", "`gds`.version() IS NOT NULL",
    "gds.util.asNode(0) IS NULL", "file() IS NULL", "linenumber() IS NULL", "size(range(1, 200000000)) > 0",
    "reduce(s = '', x IN [1] | s + 'x') = ''", "size(replace(ct.title, '', 'xxxxxxxxxx')) > 0", "ct.x = $f_nifs",
    "[x IN [1, 2] | x] = [1]", "[(ct)-->(n) | n] = []", "(" * 13 + "true" + ")" * 13,
    "any(a IN [1] WHERE any(b IN [1] WHERE any(c IN [1] WHERE any(d IN [1] WHERE true))))", "count(ct) > 1",
    "EXISTS { MATCH (n) UNWIND [1] AS x }", "EXISTS { MATCH (n) ORDER BY n.x }",
    "EXISTS { MATCH (n) WITH n RETURN n }", "EXISTS { FOREACH (x IN [] | REMOVE ct.a) }",
])
def test_check_cypher_refuses_writes_clauses_and_escapes(bad):
    with pytest.raises(gf.FilterError):
        gf.check_cypher(bad)
