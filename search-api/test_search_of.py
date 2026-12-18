"""/api/search/of: an authority's or a company's licitaciones, searched within, with Weaviate and the graph stubbed."""
import importlib
import json
import sys
import types

import pytest
from fastapi.testclient import TestClient


@pytest.fixture
def api(monkeypatch, tmp_path):
    monkeypatch.setenv("AUTH_REQUIRED", "0")
    monkeypatch.setenv("USERS_DB", str(tmp_path / "u.db"))
    import search_api
    importlib.reload(search_api)
    gql = []
    dates = {"a": "2026-01-01", "b": "2026-06-01", "c": "2026-03-01"}
    dist = {"a": 0.2, "b": 0.5, "c": 0.3}

    def fake_run_get(q):
        gql.append(q)
        uid = {search_api._doc_uuid(x): x for x in dates}
        hits = [{"_id": u, "publication_date": dates[x], **({"_distance": dist[x]} if "nearVector" in q else {})}
                for u, x in uid.items() if u in q]
        return hits, None

    graph = types.ModuleType("graph_api")
    graph.contract_ids_for_companies = lambda nifs, role, cap: {"won": ["a"], "bid": ["a", "b"], "any": ["a", "b", "c"]}[role]
    monkeypatch.setitem(sys.modules, "graph_api", graph)
    monkeypatch.setattr(search_api, "_run_get", fake_run_get)
    monkeypatch.setattr(search_api, "_embed_cached", lambda text: (0.1, 0.2))
    monkeypatch.setattr(search_api, "_by_id", lambda ids: {i: {"title": i} for i in ids})
    return TestClient(search_api.app), search_api, gql


def test_a_company_without_words_newest_first(api):
    client, sa, _ = api
    r = client.get("/api/search/of/company/B1").json()
    assert [h["title"] for h in r["results"]] == [sa._doc_uuid(x) for x in "bca"]
    assert r["total"] == 3 and r["total_exact"] and all(h["_score"] is None for h in r["results"])


def test_a_company_with_words_scores_each_by_its_cosine(api):
    client, sa, gql = api
    r = client.get("/api/search/of/company/B1", params={"q": "limpieza", "status": "open"}).json()
    assert [(h["_score"], h["_score_basis"]) for h in r["results"]] == [(0.8, "query"), (0.7, "query"), (0.5, "query")]
    assert "PUB" in gql[0] and "nearVector" in gql[0]


def test_lost_is_bid_but_not_won(api):
    client, sa, _ = api
    r = client.get("/api/search/of/company/B1", params={"role": "lost"}).json()
    assert [h["_id"] for h in r["results"]] == [sa._doc_uuid("b")]


def test_an_authority_is_a_search_with_its_filter(api, monkeypatch):
    client, sa, _ = api
    seen = {}

    def fake_search(**kw):
        seen.update(kw)
        return {"total": 7, "total_kind": "scope", "results": [{"_id": "x", "_score": 0.6, "_score_basis": "query"}]}
    monkeypatch.setattr(sa, "search", fake_search)
    r = client.get("/api/search/of/authority/AU1", params={"q": "obra", "status": "open"}).json()
    assert r["total"] == 7 and r["results"][0]["_score"] == 0.6
    assert json.loads(seen["filter"]) == {"groups": [{"authority": ["AU1"], "status": ["PUB", "PRE"]}]}
    assert seen["q"] == "obra" and seen["sort"] is None
