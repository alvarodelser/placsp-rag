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

    def fake_get(clause, where, limit, offset=0, sort=None):
        calls.append((clause, where))
        strict = "cpv" in json.dumps(where)  # the strict pass carries the soft cpv criterion
        if clause is None:  # browse, newest first
            hits = [doc(1, "72000000", "2026-11-30"), doc(2, "45000000", "2026-11-20")]
            return ([h for h in hits if h["cpv"][0].startswith("45")] if strict else hits), None
        if "adjudicatario" in clause:  # company term finds only d2
            return [doc(2, "45000000", score=3.0)], None
        return [doc(1, "72000000", score=0.9), doc(2, "45000000", score=0.6)], None

    monkeypatch.setattr(search_api, "_get", fake_get)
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
    # d1: (1.0 + 0) / 2 = 0.5 ; d2: (0.6/0.9 + 1.0) / 2 = 0.833
    assert [h["_id"] for h in r["results"]] == ["d2", "d1"]
    assert r["results"][0]["_match"]["terms"] == [pytest.approx(0.6667, abs=1e-3), 1.0]


def test_bad_filter_is_a_422(api):
    client, _ = api
    assert client.get("/api/search", params={"filter": "{"}).status_code == 422
