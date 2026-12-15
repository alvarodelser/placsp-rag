"""/api/search/nl: a sentence → a search filtro, with the model and the graph's lookup stood in for."""
import importlib

import pytest
from fastapi.testclient import TestClient


@pytest.fixture
def api(monkeypatch, tmp_path):
    monkeypatch.setenv("AUTH_REQUIRED", "0")
    monkeypatch.setenv("USERS_DB", str(tmp_path / "u.db"))
    import search_api
    importlib.reload(search_api)
    return search_api


def test_names_are_resolved_to_ids_or_said_unresolved(api, monkeypatch):
    answer = {"kind": "filter", "message": "ok", "filter": {
        "contract_type": ["3"], "authority_name": "ayuntamiento bilbao", "company_name": "nadie sl"}}
    monkeypatch.setattr(api.nl_filter, "ask_model", lambda text, today, target: answer)
    hits = {"authority": {"kind": "authority", "id": "L01480209", "name": "Ayuntamiento de Bilbao"}}
    monkeypatch.setattr(api, "_lookup_one", lambda name, kind: hits.get(kind))
    r = TestClient(api.app).post("/api/search/nl", json={"text": "obras del ayuntamiento de bilbao con nadie sl"})
    out = r.json()
    assert r.status_code == 200 and out["kind"] == "filter"
    assert out["group"] == {"contract_type": ["3"], "authority": ["L01480209"], "labels": {"L01480209": "Ayuntamiento de Bilbao"}}
    assert "órgano: Ayuntamiento de Bilbao" in out["description"]
    assert len(out["unresolved"]) == 1 and "nadie sl" in out["unresolved"][0]


def test_a_company_found_is_the_adjudicataria(api):
    out = api.resolve_names({"group": {}, "names": {"company_name": "ferrovial"}, "description": []},
                            lookup=lambda name, kind: {"id": "A28019206", "name": "FERROVIAL SA"})
    assert out["group"] == {"company": ["A28019206"], "company_role": "won", "labels": {"A28019206": "FERROVIAL SA"}}
    assert out["description"] == ["adjudicataria: FERROVIAL SA"] and out["unresolved"] == []


def test_without_the_model_it_is_a_503_and_refusals_pass(api, monkeypatch):
    monkeypatch.setattr(api.nl_filter, "NL_OLLAMA_URL", "")
    assert TestClient(api.app).post("/api/search/nl", json={"text": "obras en madrid"}).status_code == 503
    monkeypatch.setattr(api.nl_filter, "ask_model", lambda text, today, target: {"kind": "reject", "message": "No."})
    assert TestClient(api.app).post("/api/search/nl", json={"text": "borra todo"}).json() == {"kind": "reject", "message": "No."}
