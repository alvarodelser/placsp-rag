"""/api/search paging: totals with a term, and ranked searches that dig deeper page by page."""
import importlib
import json

import pytest
from fastapi.testclient import TestClient

F = json.dumps({"groups": [{"status": ["PUB"]}]})
SOFT = json.dumps({"groups": [{"cpv": ["45"], "status": ["PUB"], "soft": {"cpv": 0.5}}]})


@pytest.fixture
def api(monkeypatch, tmp_path):
    monkeypatch.setenv("AUTH_REQUIRED", "0")
    monkeypatch.setenv("USERS_DB", str(tmp_path / "u.db"))
    import search_api
    importlib.reload(search_api)
    limits = []
    corpus = [{"_id": f"d{i}", "cpv": ["45000000"], "status_code": "PUB", "_score": 1 - i / 1000}
              for i in range(500)]

    def fake_get(clause, where, limit, offset=0, sort=None, fields=None):
        limits.append(limit)
        return [dict(h) for h in corpus[offset:offset + limit]], None

    monkeypatch.setattr(search_api, "_get", fake_get)
    monkeypatch.setattr(search_api, "_count", lambda where: 500)
    by_id = {h["_id"]: h for h in corpus}
    monkeypatch.setattr(search_api, "_by_id",
                        lambda ids: {i: {**by_id[i], "title": f"t{i}", "_score": None} for i in ids})
    monkeypatch.setattr(search_api, "_term_clause", lambda t, a: "hybrid")
    monkeypatch.setattr(search_api, "_cosines", lambda text, ids: {i: 0.5 for i in ids})
    return TestClient(search_api.app), limits


def test_a_term_over_everything_reports_the_scope(api):
    client, _ = api
    r = client.get("/api/search", params={"q": "limpieza", "filter": F}).json()
    assert r["total"] == 500 and r["total_kind"] == "scope" and r["page_limit"] == 10000
    assert {(h["_score"], h["_score_basis"]) for h in r["results"]} == {(0.5, "query")}   # its cosine, not the fusion


def test_a_company_term_has_no_total(api):
    client, _ = api
    terms = json.dumps([{"text": "acme", "target": "company"}])
    r = client.get("/api/search", params={"terms": terms, "filter": F}).json()
    assert r["total"] is None


def test_browsing_total_is_exact(api):
    client, _ = api
    r = client.get("/api/search", params={"filter": F}).json()
    assert r["total"] == 500 and r["total_kind"] == "exact"


def test_ranked_paging_goes_past_the_first_pool(api):
    client, limits = api
    first = client.get("/api/search", params={"filter": SOFT, "k": 15}).json()
    assert first["total"] == 200 and first["total_exact"] is False  # pool full: more exist
    deep = client.get("/api/search", params={"filter": SOFT, "k": 15, "offset": 300}).json()
    assert [h["_id"] for h in deep["results"]][:1] == ["d300"]
    assert max(limits) >= 330
    last = client.get("/api/search", params={"filter": SOFT, "k": 15, "offset": 990}).json()
    assert last["total"] == 500 and last["total_exact"] is True and last["results"] == []


def test_ranked_pages_come_from_the_cache(api):
    client, limits = api
    client.get("/api/search", params={"filter": SOFT, "k": 15})
    asked = len(limits)
    second = client.get("/api/search", params={"filter": SOFT, "k": 15, "offset": 15}).json()
    assert len(limits) == asked  # page 2: a slice of the scored candidates, no candidate query
    assert [h["_id"] for h in second["results"]][:1] == ["d15"]


def test_ranked_page_carries_card_fields_and_its_own_score(api):
    client, _ = api
    r = client.get("/api/search", params={"filter": SOFT, "k": 15}).json()
    first = r["results"][0]
    assert first["title"] == "td0"  # fetched for the page (_by_id)
    assert first["_score"] == 1.0 and first["_match"]["penalized"] == []  # the ranker's, not the Get's


def test_search_answers_carry_server_timing(api):
    client, _ = api
    r = client.get("/api/search", params={"filter": SOFT, "k": 15})
    assert "app;dur=" in r.headers["Server-Timing"]
