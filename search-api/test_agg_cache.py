"""Aggregate answers are cached for a while, and the date histograms run as concurrent requests."""
import importlib

import pytest
from fastapi.testclient import TestClient


class _Resp:
    def __init__(self, data):
        self._data = data

    def raise_for_status(self):
        pass

    def json(self):
        return self._data


@pytest.fixture
def api(monkeypatch, tmp_path):
    monkeypatch.setenv("AUTH_REQUIRED", "0")
    monkeypatch.setenv("USERS_DB", str(tmp_path / "u.db"))
    import search_api
    importlib.reload(search_api)
    sent = []

    def fake_post(url, json, headers, timeout):
        gql = json["query"]
        sent.append(gql)
        if "pub_month" in gql:
            agg = {"pub_month": [{"groupedBy": {"value": "2026-01"}, "meta": {"count": 3}}]}
        elif "deadline_month" in gql:
            agg = {"deadline_month": [{"groupedBy": {"value": "2026-02"}, "meta": {"count": 5}}]}
        else:
            agg = {"budget": [{"groupedBy": {"value": "b00"}, "meta": {"count": 7}}]}
        return _Resp({"data": {"Aggregate": agg}})

    monkeypatch.setattr(search_api.httpx, "post", fake_post)
    return search_api, TestClient(search_api.app), sent


def test_same_aggregate_is_asked_once(api):
    _, client, sent = api
    a = client.get("/api/facets/budget?status=PUB").json()
    b = client.get("/api/facets/budget?status=PUB").json()
    assert a == b and a["budget"][0]["count"] == 7
    assert len(sent) == 1
    client.get("/api/facets/budget?status=RES")
    assert len(sent) == 2


def test_cache_expires(api, monkeypatch):
    search_api, client, sent = api
    client.get("/api/facets/budget")
    monkeypatch.setattr(search_api, "AGG_CACHE_TTL", 0.0)
    client.get("/api/facets/budget")
    assert len(sent) == 2


def test_dates_merge_two_requests(api):
    _, client, sent = api
    out = client.get("/api/facets/dates").json()
    assert len(sent) == 2
    assert {"2026-01": 3}.items() <= {s["month"]: s["count"] for s in out["dates"]["publication"]}.items()
    assert {"2026-02": 5}.items() <= {s["month"]: s["count"] for s in out["dates"]["plazo"]}.items()
