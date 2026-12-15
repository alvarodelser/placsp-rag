"""Search suggestions from the user's company (suggestions.py) and /api/users/me/suggestions."""
import importlib
import json

import pytest
from fastapi.testclient import TestClient

import suggestions as sg
import users


class FakeSession:
    """Answers the module's queries by which one it is."""
    def __init__(self, companies=(), facts=None):
        self.companies, self.f, self.queries = list(companies), facts, []

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def run(self, query, **kw):
        q = query
        self.queries.append((q, kw))
        test = self

        class R(list):
            def single(self):
                return self[0] if self else None
        if "fulltext" in q:
            return R(test.companies)
        if q == sg._BY_NIF:
            return R([c for c in test.companies if c["nif"] == kw["nif"]])
        return R([test.f] if test.f else [])


FACTS = {
    "titles": ["Servicio de limpieza de edificios municipales", "Limpieza de edificios del hospital",
               "Servicio de limpieza de colegios públicos", "Limpieza de colegios públicos de Getafe"],
    "cpvs": ["90910000-9", "90911200-8", "90919200-4", "90911200-8"],
    "nuts": ["ES300", "ES300", "ES612"],
}
ACME = {"nif": "B11111111", "name": "LIMPIEZAS ACME SL", "score": 3.0, "won": 40}


def test_rules_from_what_was_won():
    r = sg.rule_suggestions(FACTS)
    texts = [s["text"] for s in r["searches"]]
    assert texts[0].startswith("servicios de limpieza")           # the top CPV class, as text
    assert "limpieza de edificios" in texts or "colegios públicos" in texts
    assert r["province"] == {"nuts": "ES300", "name": "Madrid"}
    assert any("Madrid" in e for e in r["filter_examples"])


def test_compute_from_the_cif_with_the_model_first():
    s = FakeSession([ACME], FACTS)
    model = lambda company, f, rules: {"searches": [{"text": "limpieza hospitalaria", "why": "x"}],
                                       "filter_examples": ["limpieza en plazo en Madrid", "a", "limpieza de colegios adjudicada"]}
    out = sg.compute({"email": "ana@otra.es", "company_nif": "b11111111"}, lambda: s, model)
    assert out["company"] == {"name": "LIMPIEZAS ACME SL", "nif": "B11111111", "source": "profile"}
    assert out["searches"][0]["text"] == "limpieza hospitalaria" and len(out["searches"]) >= 3
    assert out["generic"] is False and out["province"]["nuts"] == "ES300"


def test_compute_falls_back_to_generic():
    boom = lambda: (_ for _ in ()).throw(RuntimeError())
    for user, factory in [({"email": "ana@acme.es"}, lambda: FakeSession([ACME], FACTS)),   # no CIF
                          ({"company_nif": "B11111111"}, None),                          # no graph
                          ({"company_nif": "B11111111"}, boom),                          # graph down
                          ({"company_nif": "B99999999"}, lambda: FakeSession())]:        # won nothing
        out = sg.compute(user, factory, ask=lambda *a: None)
        assert out["generic"] is True and len(out["searches"]) >= 3
        assert len(out["filter_examples"]) >= 3 and out["province"] is None


def test_clean_model_drops_junk():
    assert sg.clean_model("x") is None
    out = sg.clean_model({"searches": [{"text": "«limpieza de colegios»", "why": 3}, {"text": "x"}, "y"],
                          "filter_examples": ["corta", "limpieza en plazo en Madrid"]})
    assert out == {"searches": [{"text": "limpieza de colegios", "why": None}], "filter_examples": ["limpieza en plazo en Madrid"]}


# ── Endpoint and cache ────────────────────────────────────────────────────────

NEW = {"email": "ana@acme.es", "password": "contraseña-larga", "display_name": "Ana"}


def test_no_cif_is_generic_at_once_without_a_job(tmp_path, monkeypatch):
    monkeypatch.setattr(sg, "compute", lambda *a, **k: pytest.fail("no job without a CIF"))
    out = sg.get(lambda: users.connect(str(tmp_path / "u.db")), {"user_id": "u1", "email": "a@acme.es"})
    assert out["status"] == "ready" and out["generic"] is True and out["company"] is None


@pytest.fixture
def env(tmp_path, monkeypatch):
    db = str(tmp_path / "users.db")
    monkeypatch.setenv("USERS_DB", db)
    monkeypatch.delenv("AUTH_REQUIRED", raising=False)
    import search_api
    importlib.reload(search_api)
    calls, real_get = [], sg.get

    def fake_get(conn_factory, user, **kw):        # compute in place, with a fake graph and no model
        calls.append(user)
        return real_get(conn_factory, user, session_factory=lambda: FakeSession([ACME], FACTS),
                      ask=lambda *a: None, background=False)
    monkeypatch.setattr(search_api.suggestions, "get", fake_get)
    users.allow_email(users.connect(db), NEW["email"])
    client = TestClient(search_api.app)
    client.post("/api/auth/register", json=NEW)
    return client, db, calls


def test_endpoint_shape_and_profile_cif(env):
    client, db, _ = env
    out = client.get("/api/users/me/suggestions").json()
    assert set(out) == {"status", "generic", "company", "searches", "filter_examples", "province"}
    assert out["generic"] is True and out["company"] is None
    assert client.patch("/api/users/me", json={"company_nif": "nope"}).status_code == 400
    r = client.patch("/api/users/me", json={"company_nif": "b-11111111"})
    assert r.status_code == 200 and r.json()["company_nif"] == "B11111111"
    assert client.get("/api/users/me/suggestions").json()["company"]["source"] == "profile"
    assert users.get_suggestions(users.connect(db), r.json()["user_id"])["key"] == "nif:B11111111"
    assert client.patch("/api/users/me", json={"company_nif": ""}).json()["company_nif"] is None


def test_cache_is_reused_until_the_key_changes(env, monkeypatch):
    client, db, _ = env
    client.patch("/api/users/me", json={"company_nif": "B11111111"})
    client.get("/api/users/me/suggestions")
    monkeypatch.setattr(sg, "compute", lambda *a, **k: pytest.fail("recomputed a fresh cache"))
    assert client.get("/api/users/me/suggestions").json()["status"] == "ready"


def test_pending_while_the_job_runs(tmp_path):
    db = str(tmp_path / "u.db")
    conn = users.connect(db)
    conn.execute("INSERT INTO users (user_id, email, display_name, hashed_password, created_at, last_seen_at)"
                 " VALUES ('u1', 'a@acme.es', 'A', 'x', 'now', 'now')")
    conn.commit()
    import threading
    gate = threading.Event()

    def slow(*a, **k):
        gate.wait(5)
        return sg.generic_answer()
    import unittest.mock as m
    with m.patch.object(sg, "compute", slow):
        out = sg.get(lambda: users.connect(db), {"user_id": "u1", "company_nif": "B11111111"})
        assert out["status"] == "pending" and out["generic"] is True
        gate.set()
    sg._pool.submit(lambda: None).result()      # let the job finish
    import time
    for _ in range(50):
        if users.get_suggestions(users.connect(db), "u1"):
            break
        time.sleep(0.05)
    assert users.get_suggestions(users.connect(db), "u1") is not None
