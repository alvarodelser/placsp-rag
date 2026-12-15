import pytest

import filters as f


def test_parse_filter_cleans_and_validates():
    spec = f.parse_filter('{"groups": [{"cpv": ["45"], "budget_min": "1000", "status": [],'
                          ' "soft": {"cpv": 0.3, "nuts": 0.5}}], "updated_from": "2026-08-02"}')
    g = spec["groups"][0]
    assert g["cpv"] == ["45"] and g["budget_min"] == 1000.0 and "status" not in g
    assert g["soft"] == {"cpv": 0.3}  # soft on an empty criterion is dropped
    assert spec["updated_from"] == "2026-08-02"
    with pytest.raises(ValueError):
        f.parse_filter('{"groups": [{"soft": {"bogus": 1}}]}')
    with pytest.raises(ValueError):
        f.parse_filter("not json")


def test_expression_is_freshness_and_or_of_groups():
    spec = f.parse_filter({"groups": [{"cpv": ["45"]}, {"status": ["PUB"]}], "updated_from": "2026-08-02"})
    w = f.expression_where(spec)
    assert w["operator"] == "And"
    upd, ors = w["operands"]
    assert upd == {"path": ["updated"], "operator": "GreaterThanEqual", "valueDate": "2026-08-02T00:00:00Z"}
    assert ors["operator"] == "Or" and len(ors["operands"]) == 2


def test_soft_criteria_leave_the_where_unless_strict():
    spec = f.parse_filter({"groups": [{"cpv": ["45"], "status": ["PUB"], "soft": {"cpv": 0.4}}]})
    assert f.expression_where(spec) == {"path": ["status_code"], "operator": "Equal", "valueText": "PUB"}
    assert f.expression_where(spec, strict=True)["operator"] == "And"


def test_an_empty_group_matches_everything():
    spec = f.parse_filter({"groups": [{"cpv": ["45"]}, {}], "updated_from": None})
    assert f.expression_where(spec) is None


DOC = {"cpv": ["45230000"], "nuts": "ES300", "status_code": "PUB", "result_code": None,
       "contract_type_code": "3", "procedure_code": "1", "publication_date": "2026-11-20T00:00:00Z",
       "submission_deadline": "2026-12-20T13:00:00Z", "budget_amount": 50000.0}


def test_matches_mirrors_the_where():
    assert f.matches(DOC, "cpv", {"cpv": ["452"]})
    assert not f.matches(DOC, "cpv", {"cpv": ["72"]})
    assert f.matches(DOC, "nuts", {"nuts": ["ES3"]})
    assert f.matches(DOC, "pub", {"pub_from": "2026-11-20", "pub_to": "2026-11-20"})
    assert not f.matches(DOC, "deadline", {"deadline_from": "2027-01-01"})
    assert f.matches(DOC, "budget", {"budget_min": 1000.0, "budget_max": 50000.0})
    assert not f.matches({}, "budget", {"budget_min": 1.0})


def test_score_doc_penalises_failed_soft_criteria_and_picks_best_group():
    spec = f.parse_filter({"groups": [
        {"cpv": ["72"], "status": ["PUB"], "soft": {"cpv": 0.3}},   # cpv fails -> 0.7
        {"nuts": ["ES3"]},                                           # exact -> 1.0
    ]})
    mult, gi, failed = f.score_doc(DOC, spec)
    assert (mult, gi, failed) == (1.0, 1, [])
    spec["groups"].pop()
    mult, gi, failed = f.score_doc(DOC, spec)
    assert gi == 0 and failed == ["cpv"] and mult == pytest.approx(0.7)
    spec["groups"][0]["status"] = ["ADJ"]  # strict criterion fails -> no group
    assert f.score_doc(DOC, spec) is None


def test_parse_terms():
    assert f.parse_terms('[{"text": " obras ", "target": "all"}, {"text": "", "target": "company"}]') \
        == [{"text": "obras", "target": "all"}]
    with pytest.raises(ValueError):
        f.parse_terms('[{"text": "x", "target": "nope"}]')


def test_authority_criterion_filters_by_id_and_matches_in_python():
    w = f.build_where(authority=["A1", "A2"])
    assert w == {"operator": "Or", "operands": [
        {"path": ["contracting_authority_id"], "operator": "Equal", "valueText": "A1"},
        {"path": ["contracting_authority_id"], "operator": "Equal", "valueText": "A2"}]}
    spec = f.parse_filter({"groups": [{"authority": ["A1"], "soft": {"authority": 0.4}}]})
    assert f.score_doc({"contracting_authority_id": "A1"}, spec)[0] == 1.0
    assert f.score_doc({"contracting_authority_id": "B"}, spec) == (0.6, 0, ["authority"])


def test_a_negated_group_subtracts_from_the_others():
    spec = f.parse_filter({"groups": [{"status": ["PUB"]}, {"cpv": ["45"], "negate": True, "soft": {"cpv": 0.3}}]})
    assert spec["groups"][1]["soft"] == {}  # an exclusion is always strict
    w = f.expression_where(spec)
    assert w["operator"] == "And"
    pos, neg = w["operands"]
    assert pos == {"path": ["status_code"], "operator": "Equal", "valueText": "PUB"}
    assert neg == {"operator": "Not", "operands": [{"path": ["cpv"], "operator": "Like", "valueText": "45*"}]}
    assert "operator: Not, operands: [{ path: [\"cpv\"]" in f.where_to_gql(w)


def test_only_negated_groups_mean_all_but_them():
    spec = f.parse_filter({"groups": [{"cpv": ["72"], "negate": True}, {"negate": True}]})
    assert f.expression_where(spec) == {"operator": "Not", "operands": [{"path": ["cpv"], "operator": "Like", "valueText": "72*"}]}
    assert f.score_doc(DOC, spec) == (1.0, None, [])
    assert f.score_doc({**DOC, "cpv": ["72000000"]}, spec) is None


def test_score_doc_drops_what_an_exclusion_matches():
    spec = f.parse_filter({"groups": [{"nuts": ["ES3"]}, {"cpv": ["452"], "status": ["PUB"], "negate": True}]})
    assert f.score_doc(DOC, spec) is None
    assert f.score_doc({**DOC, "status_code": "ADJ"}, spec) == (1.0, 0, [])
