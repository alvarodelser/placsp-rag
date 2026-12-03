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

    def fake_get(clause, where, limit, offset=0, sort=None):
        limits.append(limit)
        return [dict(h) for h in corpus[offset:offset + limit]], None

    monkeypatch.setattr(search_api, "_get", fake_get)
    monkeypatch.setattr(search_api, "_count", lambda where: 500)
    monkeypatch.setattr(search_api, "_term_clause", lambda t, a: "hybrid")
    return TestClient(search_api.app), limits


def test_a_term_over_everything_reports_the_scope(api):
    client, _ = api
    r = client.get("/api/search", params={"q": "limpieza", "filter": F}).json()
    assert r["total"] == 500 and r["total_kind"] == "scope" and r["page_limit"] == 10000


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
