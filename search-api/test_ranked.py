"""/api/search re-ranking (soft criteria, several terms) with Weaviate stubbed out."""
import importlib
import json

import pytest
from fastapi.testclient import TestClient


def doc(i, cpv, date="2026-11-01", score=None):
    return {"_id": f"d{i}", "cpv": [cpv], "status_code": "PUB", "publication_date": date,
            "_score": score}


@pytest.fixture
def api(monkeypatch, tmp_path):
    monkeypatch.setenv("AUTH_REQUIRED", "0")
    monkeypatch.setenv("USERS_DB", str(tmp_path / "u.db"))
    import search_api
    importlib.reload(search_api)
    calls = []

    def fake_get(clause, where, limit, offset=0, sort=None, fields=None):
        calls.append((clause, where))
        strict = "cpv" in json.dumps(where)  # the strict pass carries the soft cpv criterion
        if clause is None:  # browse, newest first
            hits = [doc(1, "72000000", "2026-11-30"), doc(2, "45000000", "2026-11-20")]
            return ([h for h in hits if h["cpv"][0].startswith("45")] if strict else hits), None
        if "adjudicatario" in clause:  # company term finds only d2
            return [doc(2, "45000000", score=3.0)], None
        return [doc(1, "72000000", score=0.9), doc(2, "45000000", score=0.6)], None

    monkeypatch.setattr(search_api, "_get", fake_get)
    monkeypatch.setattr(search_api, "_by_id", lambda ids: {})
    cos = {"d1": 0.8, "d2": 0.7, "d3": 0.75}   # each candidate's cosine to a semantic term
    monkeypatch.setattr(search_api, "_cosines", lambda text, ids: {i: cos[i] for i in ids if i in cos})
    monkeypatch.setattr(search_api, "_term_clause",
                        lambda t, a: f"bm25: {t['target']} adjudicatario" if t["target"] == "company" else "hybrid")
    return TestClient(search_api.app), calls


def test_soft_criterion_keeps_but_penalises_non_matches(api):
    client, calls = api
    f = {"groups": [{"cpv": ["45"], "status": ["PUB"], "soft": {"cpv": 0.5}}]}
    r = client.get("/api/search", params={"filter": json.dumps(f)}).json()
    assert r["ranked"] and r["total"] == 2
    assert [h["_id"] for h in r["results"]] == ["d2", "d1"]  # exact first, though older
    assert r["results"][1]["_match"]["penalized"] == ["cpv"]
    assert r["results"][1]["_score"] == 0.5
    assert len(calls) == 2  # relaxed + strict candidate queries


def test_several_terms_add_up(api):
    client, _ = api
    terms = [{"text": "limpieza", "target": "all"}, {"text": "acme", "target": "company"}]
    r = client.get("/api/search", params={"terms": json.dumps(terms),
                                          "filter": json.dumps({"groups": [{"status": ["PUB"]}]})}).json()
    # the semantic term scores its cosine, the company one relative to its best hit:
    # d1: (0.8 + 0) / 2 = 0.4 ; d2: (0.7 + 1.0) / 2 = 0.85
    assert [h["_id"] for h in r["results"]] == ["d2", "d1"]
    assert r["results"][0]["_match"]["terms"] == [0.7, 1.0]
    assert r["results"][0]["_score"] == 0.85 and r["results"][0]["_score_basis"] == "keyword"


def test_a_semantic_term_scores_its_cosine(api):
    client, _ = api
    terms = [{"text": "limpieza", "target": "all"}]
    r = client.get("/api/search", params={"terms": json.dumps(terms), "sort": "publication_date desc",
                                          "filter": json.dumps({"groups": [{"status": ["PUB"]}]})}).json()
    assert {h["_id"]: h["_score"] for h in r["results"]} == {"d1": 0.8, "d2": 0.7}
    assert {h["_score_basis"] for h in r["results"]} == {"query"}


def test_bad_filter_is_a_422(api):
    client, _ = api
    assert client.get("/api/search", params={"filter": "{"}).status_code == 422


def test_each_soft_criterion_gets_its_own_candidate_query(api):
    client, calls = api
    f = {"groups": [{"cpv": ["45"], "nuts": ["ES3"], "status": ["PUB"], "soft": {"cpv": 0.3, "nuts": 0.3}}]}
    client.get("/api/search", params={"filter": json.dumps(f)})
    # relaxed, all soft enforced, cpv enforced, nuts enforced
    assert len(calls) == 4
    wh = [json.dumps(w) for _, w in calls]
    assert "ES3" not in wh[0] and "45" not in wh[0]
    assert "ES3" in wh[1] and "45" in wh[1]
    assert "45" in wh[2] and "ES3" not in wh[2]
    assert "ES3" in wh[3] and "45000000" not in wh[3]


def test_company_correction_is_reported(api, monkeypatch):
    client, _ = api
    import search_api
    monkeypatch.setattr(search_api.names, "correct", lambda t, k: "acme" if t == "acmee" else t)
    r = client.get("/api/search", params={"terms": json.dumps([{"text": "acmee", "target": "company"}]),
                                          "filter": json.dumps({"groups": [{"status": ["PUB"]}]})}).json()
    assert r["terms"] == [{"text": "acmee", "target": "company", "corrected": "acme"}]


def test_a_term_with_a_chosen_order_goes_in_that_order(api, monkeypatch):
    client, _ = api
    import search_api
    hits = [doc(1, "72000000", "2026-10-01", score=0.9), doc(2, "45000000", "2026-12-01", score=0.6),
            doc(3, "45000000", "2026-12-01", score=0.8)]
    monkeypatch.setattr(search_api, "_get", lambda *a, **kw: ([dict(h) for h in hits], None))
    params = {"terms": json.dumps([{"text": "limpieza", "target": "all"}]),
              "filter": json.dumps({"groups": [{"status": ["PUB"]}]})}
    r = client.get("/api/search", params={**params, "sort": "publication_date desc"}).json()
    assert r["ranked"]
    assert [h["_id"] for h in r["results"]] == ["d3", "d2", "d1"]  # newest first, the score breaking the tie


def test_fast_path_scores_are_fractions(api, monkeypatch):
    """BM25 relative to the query's best hit (fetched when paging past it); nearVector 1 − distance."""
    import search_api
    seen = []
    monkeypatch.setattr(search_api, "_get", lambda *a, **kw: (seen.append(a), ([{"_score": 8.0}], None))[1])
    hits = [{"_score": 4.0}, {"_score": 2.0}]
    search_api._as_fraction(hits, "bm25: {}", None, 10)
    assert [h["_score"] for h in hits] == [0.5, 0.25] and seen[0][2:4] == (1, 0)
    first = [{"_score": 5.0}, {"_score": 1.0}]
    search_api._as_fraction(first, "bm25: {}", None, 0)
    assert [h["_score"] for h in first] == [1.0, 0.2] and len(seen) == 1
    vec = [{"_score": None, "_distance": 0.25}]
    search_api._as_fraction(vec, "nearVector: {}", None, 0)
    assert vec[0]["_score"] == 0.75
