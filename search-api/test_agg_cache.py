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


def test_updated_tab_is_one_groupby_plus_exact_presets(monkeypatch, tmp_path):
    """Última actualización: the plot comes from one groupBy on updated_month over the window, the
    presets from exact counts; the months before the window are set aside as `older`."""
    monkeypatch.setenv("AUTH_REQUIRED", "0")
    monkeypatch.setenv("USERS_DB", str(tmp_path / "u.db"))
    import search_api
    importlib.reload(search_api)
    sent = []
    window = None

    def fake_post(url, json, headers, timeout):
        gql = json["query"]
        sent.append(gql)
        if "updated_month" in gql:
            return _Resp({"data": {"Aggregate": {"updated_month": [
                {"groupedBy": {"value": window[-1]}, "meta": {"count": 10}},
                {"groupedBy": {"value": window[0]}, "meta": {"count": 5}}]}}})
        agg = {a: [{"meta": {"count": n}}] for a, n in (("all", 100), ("m1", 10), ("m4", 30), ("m12", 60))}
        return _Resp({"data": {"Aggregate": agg}})

    monkeypatch.setattr(search_api.httpx, "post", fake_post)
    from datetime import date
    window = [search_api._months_ago(date.today(), n).strftime("%Y-%m")
              for n in range(search_api.UPDATED_SPAN - 1, -1, -1)]
    body = TestClient(search_api.app).get("/api/facets/updated").json()
    assert len(sent) == 2 and sum("groupBy" in q for q in sent) == 1
    assert body["months"] == {"1": 10, "4": 30, "12": 60}
    assert len(body["series"]) == search_api.UPDATED_SPAN
    assert body["series"][0] == {"month": window[0], "count": 5} and body["series"][-1]["count"] == 10
    assert body["older"] == 85
