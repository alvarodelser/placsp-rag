import filters as f


def test_build_where_none_when_empty():
    assert f.build_where() is None


def test_build_where_single_cpv_prefix():
    w = f.build_where(cpv=["45"])
    assert w == {"path": ["cpv"], "operator": "Like", "valueText": "45*"}


def test_build_where_multi_cpv_is_or():
    w = f.build_where(cpv=["45", "72"])
    assert w["operator"] == "Or"
    assert {"path": ["cpv"], "operator": "Like", "valueText": "45*"} in w["operands"]
    assert {"path": ["cpv"], "operator": "Like", "valueText": "72*"} in w["operands"]


def test_build_where_status_exact():
    w = f.build_where(status=["PUB"])
    assert w == {"path": ["status_code"], "operator": "Equal", "valueText": "PUB"}


def test_build_where_date_range_rfc3339():
    w = f.build_where(pub_from="2026-01-01", pub_to="2026-01-31")
    paths = [o for o in w["operands"]]
    assert w["operator"] == "And"
    assert {"path": ["publication_date"], "operator": "GreaterThanEqual",
            "valueDate": "2026-01-01T00:00:00Z"} in paths
    assert {"path": ["publication_date"], "operator": "LessThanEqual",
            "valueDate": "2026-01-31T23:59:59Z"} in paths


def test_build_where_budget_range():
    w = f.build_where(budget_min=1000, budget_max=5000)
    assert {"path": ["budget_amount"], "operator": "GreaterThanEqual",
            "valueNumber": 1000.0} in w["operands"]


def test_build_where_combines_with_and():
    w = f.build_where(cpv=["45"], status=["PUB"])
    assert w["operator"] == "And"
    assert len(w["operands"]) == 2


def test_where_to_gql_leaf():
    s = f.where_to_gql({"path": ["cpv"], "operator": "Like", "valueText": "45*"})
    assert s == 'where: { path: ["cpv"], operator: Like, valueText: "45*" }'


def test_where_to_gql_nested_enums_unquoted():
    w = {"operator": "And", "operands": [
        {"path": ["cpv"], "operator": "Like", "valueText": "45*"},
        {"path": ["status_code"], "operator": "Equal", "valueText": "PUB"},
    ]}
    s = f.where_to_gql(w)
    assert "operator: And" in s
    assert "operator: Like" in s
    assert '"And"' not in s  # operator enum must not be quoted


def test_build_sort_default_and_allowlist():
    assert f.build_sort(None) == [{"path": ["publication_date"], "order": "desc"}]
    assert f.build_sort("budget_amount asc") == [{"path": ["budget_amount"], "order": "asc"}]
    # unknown field falls back to default
    assert f.build_sort("DROP TABLE desc") == [{"path": ["publication_date"], "order": "desc"}]


def test_sort_to_gql():
    s = f.sort_to_gql([{"path": ["publication_date"], "order": "desc"}])
    assert s == 'sort: [{ path: ["publication_date"], order: desc }]'


def test_award_range_and_company_shared_with_the_network():
    w = f.build_where(award_from="2025-01-01", award_to="2025-12-31", company=["B12345678"])
    assert {"path": ["award_date"], "operator": "GreaterThanEqual", "valueDate": "2025-01-01T00:00:00Z"} in w["operands"]
    assert {"path": ["award_date"], "operator": "LessThanEqual", "valueDate": "2025-12-31T23:59:59Z"} in w["operands"]
    assert {"path": ["adjudicatario_nif"], "operator": "Equal", "valueText": "B12345678"} in w["operands"]
    spec = f.parse_filter({"groups": [{"company": ["b-1234 5678"], "award_from": "2025-01-01", "soft": {"award": 0.3}}]})
    g = spec["groups"][0]
    assert g["company"] == ["B12345678"] and g["soft"] == {"award": 0.3}
    doc = {"adjudicatario_nif": "b12345678", "award_date": "2025-03-01T00:00:00Z"}
    assert f.matches(doc, "company", g) and f.matches(doc, "award", g)
    assert not f.matches({**doc, "award_date": "2024-12-31T00:00:00Z"}, "award", g)
    assert not f.matches({}, "company", g)


def test_a_cpv_code_from_the_screen_matches_everything_below_it():
    assert f.build_where(cpv=["45000000"]) == {"path": ["cpv"], "operator": "Like", "valueText": "45*"}
    assert f.matches({"cpv": ["45233140"]}, "cpv", {"cpv": ["45000000"]})
    assert not f.matches({"cpv": ["90910000"]}, "cpv", {"cpv": ["45000000"]})


def test_freshness_is_a_criterion_of_each_group():
    import json
    spec = f.parse_filter({"groups": [{"status": ["PUB"], "updated_from": "2026-08-01"}, {"status": ["ADJ"]}]})
    assert spec["groups"][0]["updated_from"] == "2026-08-01" and "updated_from" not in spec["groups"][1]
    w = json.dumps(f.expression_where(spec))
    assert w.count('"updated"') == 1  # only the first filtro asks for it
    fresh = {"status_code": "PUB", "updated": "2026-09-01T00:00:00Z"}
    stale = {"status_code": "PUB", "updated": "2026-01-01T00:00:00Z"}
    assert f.score_doc(fresh, spec)[1] == 0
    assert f.score_doc(stale, spec) is None


def test_met_groups_lists_every_filtro_a_result_meets():
    spec = {"groups": [
        {"cpv": ["90910000"]},
        {"cpv": ["45000000"]},
        {"cpv": ["45000000"], "nuts": ["ES30"], "soft": {"nuts": 0.3}},
        {"cpv": ["90910000"], "negate": True},
    ]}
    doc = {"cpv": ["45000000"], "nuts": "ES51"}
    assert f.met_groups(doc, spec) == [1, 2]  # a failed soft criterion still meets the filtro
    assert f.met_groups({"cpv": ["90910000"]}, spec) == [0]
