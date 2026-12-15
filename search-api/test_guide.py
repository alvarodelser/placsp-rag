"""The guide state endpoints: what the user has seen of the tutorials and hints (search-ui/src/guide)."""
import importlib

import pytest
from fastapi.testclient import TestClient

import users

NEW = {"email": "ana@ejemplo.es", "password": "contraseña-larga", "display_name": "Ana"}


@pytest.fixture
def client(tmp_path, monkeypatch):
    db = str(tmp_path / "users.db")
    monkeypatch.setenv("USERS_DB", db)
    monkeypatch.delenv("AUTH_REQUIRED", raising=False)
    import search_api
    importlib.reload(search_api)
    users.allow_email(users.connect(db), NEW["email"])
    c = TestClient(search_api.app)
    c.post("/api/auth/register", json=NEW)
    return c


def test_new_user_has_empty_guide(client):
    assert client.get("/api/users/me/guide").json() == {"state": {}}


def test_guide_round_trips(client):
    state = {"welcome": "started", "done": {"primeros-pasos": "2026-12-15"}, "hints": {"red": 1}, "hintsOn": True}
    assert client.put("/api/users/me/guide", json={"state": state}).status_code == 200
    assert client.get("/api/users/me/guide").json() == {"state": state}


def test_guide_is_bounded(client):
    r = client.put("/api/users/me/guide", json={"state": {"x": "a" * 20_000}})
    assert r.status_code == 413


def test_guide_rejects_non_object(client):
    assert client.put("/api/users/me/guide", json={"state": [1, 2]}).status_code == 422


def test_guide_needs_a_session(client):
    client.cookies.clear()
    assert client.get("/api/users/me/guide").status_code == 401
