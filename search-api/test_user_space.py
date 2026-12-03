"""User space: profile and account endpoints, saved searches, subscription digests."""
import importlib
import json
from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient

import digest
import users

NEW = {"email": "ana@ejemplo.es", "password": "contraseña-larga", "display_name": "Ana"}
FILTER = json.dumps({"groups": [{"status": ["PUB"]}]})
SEARCH = {"name": "Limpieza Madrid", "state": {"filters": {"groups": []}, "terms": []},
          "params": {"filter": FILTER, "sort": "publication_date desc"}}


@pytest.fixture
def env(tmp_path, monkeypatch):
    db = str(tmp_path / "users.db")
    monkeypatch.setenv("USERS_DB", db)
    monkeypatch.delenv("AUTH_REQUIRED", raising=False)
    monkeypatch.delenv("SMTP_HOST", raising=False)
    import search_api
    importlib.reload(search_api)
    users.allow_email(users.connect(db), NEW["email"])
    client = TestClient(search_api.app)
    client.post("/api/auth/register", json=NEW)
    return client, db, search_api


def hits(*ids):
    return {"results": [{"_id": i, "title": f"Contrato {i}", "source_url": f"https://x/{i}",
                         "contracting_authority": "Ayto", "budget_amount": 1000} for i in ids]}


# ── Profile / account ──────────────────────────────────────────────────────

def test_me_has_profile_and_stats(env):
    client, _, _ = env
    me = client.get("/api/auth/me").json()
    assert me["display_name"] == "Ana" and me["email_notifications"] is True
    assert me["stats"] == {"saved_items": 0, "searches": 0, "active_subscriptions": 0, "sessions": 1}


def test_update_profile(env):
    client, _, _ = env
    r = client.patch("/api/users/me", json={"display_name": "Ana G.", "email_notifications": False})
    assert r.status_code == 200
    assert r.json()["display_name"] == "Ana G." and r.json()["email_notifications"] is False
    assert client.patch("/api/users/me", json={"display_name": "  "}).status_code == 400


def test_change_password_needs_current(env):
    client, _, _ = env
    bad = {"current_password": "otra-cosa", "new_password": "nueva-contraseña"}
    assert client.post("/api/users/me/password", json=bad).status_code == 403
    ok = {"current_password": NEW["password"], "new_password": "nueva-contraseña"}
    assert client.post("/api/users/me/password", json=ok).status_code == 200
    assert client.get("/api/auth/me").status_code == 200          # still signed in here
    client.cookies.clear()
    assert client.post("/api/auth/login", data={"username": NEW["email"], "password": "nueva-contraseña"}).status_code == 200


def test_logout_all_drops_sessions(env):
    client, db, _ = env
    assert client.post("/api/users/me/logout-all").status_code == 200
    me = users.get_user_by_email(users.connect(db), NEW["email"])
    assert users.account_stats(users.connect(db), me["user_id"])["sessions"] == 0


def test_delete_account(env):
    client, db, _ = env
    client.post("/api/users/me/searches", json=SEARCH)
    assert client.post("/api/users/me/delete", json={"password": "mal"}).status_code == 403
    assert client.post("/api/users/me/delete", json={"password": NEW["password"]}).status_code == 200
    conn = users.connect(db)
    assert users.get_user_by_email(conn, NEW["email"]) is None
    assert conn.execute("SELECT COUNT(*) FROM saved_searches").fetchone()[0] == 0
    assert users.is_allowed(conn, NEW["email"])


def test_saved_item_keeps_snapshot(env):
    client, _, _ = env
    client.post("/api/users/me/saved", json={"item_id": "a", "title": "T",
                                             "snapshot": {"budget_amount": 5, "status_label": "En plazo"}})
    item = client.get("/api/users/me/saved").json()["items"][0]
    assert item["snapshot"]["status_label"] == "En plazo"


def test_export(env):
    client, _, _ = env
    client.post("/api/users/me/searches", json=SEARCH)
    data = client.get("/api/users/me/export").json()
    assert data["profile"]["email"] == NEW["email"] and len(data["saved_searches"]) == 1


# ── Saved searches ─────────────────────────────────────────────────────────

def test_search_crud(env):
    client, _, _ = env
    r = client.post("/api/users/me/searches", json={**SEARCH, "frequency": "daily", "hour": 9})
    assert r.status_code == 200
    sub = r.json()
    assert sub["frequency"] == "daily" and sub["schedule"] == "cada día a las 09:00" and sub["next_send_at"]
    r = client.patch(f"/api/users/me/searches/{sub['id']}", json={"frequency": "weekly", "weekday": 4})
    assert r.json()["schedule"] == "cada viernes a las 09:00"
    assert client.patch(f"/api/users/me/searches/{sub['id']}", json={"hour": 30}).status_code == 422
    listed = client.get("/api/users/me/searches").json()
    assert len(listed["items"]) == 1 and listed["email_configured"] is False
    assert client.delete(f"/api/users/me/searches/{sub['id']}").status_code == 200
    assert client.get("/api/users/me/searches").json()["items"] == []


def test_search_validation(env):
    client, _, _ = env
    assert client.post("/api/users/me/searches", json={**SEARCH, "name": ""}).status_code == 422
    assert client.post("/api/users/me/searches", json={**SEARCH, "params": {}}).status_code == 422
    assert client.post("/api/users/me/searches", json={**SEARCH, "frequency": "hourly"}).status_code == 422


def test_searches_are_private(env, tmp_path):
    client, db, search_api = env
    sid = client.post("/api/users/me/searches", json=SEARCH).json()["id"]
    users.allow_email(users.connect(db), "otro@ejemplo.es")
    other = TestClient(search_api.app)
    other.post("/api/auth/register", json={**NEW, "email": "otro@ejemplo.es"})
    assert other.get("/api/users/me/searches").json()["items"] == []
    assert other.delete(f"/api/users/me/searches/{sid}").status_code == 404


def test_send_now_needs_smtp(env):
    client, _, _ = env
    sid = client.post("/api/users/me/searches", json=SEARCH).json()["id"]
    assert client.post(f"/api/users/me/searches/{sid}/send").status_code == 503


def test_preview(env, monkeypatch):
    client, _, search_api = env
    seen = {}

    def fake(**kw):
        seen.update(kw)
        return hits("a", "b")
    monkeypatch.setattr(search_api, "run_saved_search", fake)
    sid = client.post("/api/users/me/searches", json=SEARCH).json()["id"]
    r = client.get(f"/api/users/me/searches/{sid}/preview").json()
    assert [h["_id"] for h in r["items"]] == ["a", "b"]
    assert json.loads(seen["filter"])["updated_from"] == r["since"]


# ── Schedule ───────────────────────────────────────────────────────────────

def sub(**kw):
    base = {"id": 1, "frequency": "daily", "weekday": 0, "month_day": 1, "hour": 8,
            "created_at": "2026-01-01T00:00:00+00:00", "last_run_at": None}
    return {**base, **kw}


def utc(s):
    return datetime.fromisoformat(s).replace(tzinfo=timezone.utc)


def test_daily_slot_in_madrid_time():
    # 8:00 in Madrid is 07:00 UTC in winter
    assert digest.last_slot(sub(), utc("2026-12-02T07:30:00")) == utc("2026-12-02T07:00:00")
    assert digest.last_slot(sub(), utc("2026-12-02T06:30:00")) == utc("2026-12-01T07:00:00")
    assert digest.next_slot(sub(), utc("2026-12-02T07:30:00")) == utc("2026-12-03T07:00:00")


def test_weekly_and_monthly_slots():
    # 2026-12-02 is a Wednesday
    friday = sub(frequency="weekly", weekday=4)
    assert digest.last_slot(friday, utc("2026-12-02T12:00:00")) == utc("2026-11-27T07:00:00")
    assert digest.next_slot(friday, utc("2026-12-02T12:00:00")) == utc("2026-12-04T07:00:00")
    monthly = sub(frequency="monthly", month_day=15)
    assert digest.last_slot(monthly, utc("2026-12-02T12:00:00")) == utc("2026-11-15T07:00:00")
    assert digest.next_slot(monthly, utc("2026-12-02T12:00:00")) == utc("2026-12-15T07:00:00")
    assert digest.last_slot(sub(frequency="off"), utc("2026-12-02T12:00:00")) is None


def test_is_due():
    now = utc("2026-12-02T07:30:00")
    assert digest.is_due(sub(), now)
    assert not digest.is_due(sub(last_run_at="2026-12-02T07:10:00+00:00"), now)
    assert not digest.is_due(sub(created_at="2026-12-02T07:20:00+00:00"), now)   # created after the slot
    assert not digest.is_due(sub(frequency="off"), now)


# ── Digest runs ────────────────────────────────────────────────────────────

@pytest.fixture
def conn(tmp_path):
    c = users.connect(str(tmp_path / "u.db"))
    u = users.create_user(c, email="b@x.es", display_name="B", hashed_password="h")
    users.create_search(c, u["user_id"], state={}, params={"filter": FILTER},
                        name="Obras", frequency="daily")
    c.execute("UPDATE saved_searches SET created_at = '2026-01-01T00:00:00+00:00'")
    c.commit()
    return c


def test_run_due_sends_new_items_once(conn):
    sent = []
    send = lambda to, subject, text, html, headers=None: sent.append((to, subject, text, html))
    now = utc("2026-12-02T07:30:00")
    out = digest.run_due(conn, lambda **kw: hits("a", "b"), send, now)
    assert out == [{"id": 1, "sent": True, "new": 2}]
    assert sent[0][0] == "b@x.es" and "2 licitaciones nuevas" in sent[0][1] and "Contrato a" in sent[0][3]
    # same slot: not due again
    assert digest.run_due(conn, lambda **kw: hits("a", "b"), send, now) == []
    # next day: only the new one
    out = digest.run_due(conn, lambda **kw: hits("a", "b", "c"), send, utc("2026-12-03T07:30:00"))
    assert out[0]["new"] == 1 and "Contrato c" in sent[1][2] and "Contrato a" not in sent[1][2]


def test_nothing_new_sends_nothing(conn):
    sent = []
    out = digest.run_due(conn, lambda **kw: {"results": []}, lambda *a, **k: sent.append(a), utc("2026-12-02T07:30:00"))
    assert out == [{"id": 1, "sent": False, "new": 0}] and sent == []


def test_failed_send_stays_due(conn):
    def boom(*a, **k):
        raise OSError("smtp down")
    now = utc("2026-12-02T07:30:00")
    assert digest.run_due(conn, lambda **kw: hits("a"), boom, now)[0]["error"] == "smtp down"
    s = users.active_subscriptions(conn)[0]
    assert digest.is_due(s, now)


def test_notifications_off_skips_user(conn):
    uid = conn.execute("SELECT user_id FROM users").fetchone()[0]
    users.update_profile(conn, uid, email_notifications=False)
    assert digest.run_due(conn, lambda **kw: hits("a"), lambda *a, **k: None, utc("2026-12-02T07:30:00")) == []


def test_render_escapes_html():
    s = sub(name="<b>x</b>", max_results=1)
    _, _, html_doc = digest.render(s, {"items": [{"title": "<script>"}], "total": 3, "since": "2026-12-01"})
    assert "<script>" not in html_doc and "&lt;b&gt;" in html_doc and "2 más" in html_doc


def test_render_splits_new_and_updated_and_flags_deadlines():
    s = sub(name="Obras", user_id="u1", state={"summary": ["Términos: «obras»"]})
    items = [
        {"_id": "a", "title": "Nueva", "publication_date": "2026-12-02T00:00:00Z",
         "submission_deadline": "2026-12-05T00:00:00Z", "budget_amount": 245000},
        {"_id": "b", "title": "Vieja", "publication_date": "2026-10-01T00:00:00Z",
         "adjudicatario": "ACME SL", "awarded_amount": 1000},
    ]
    subject, text, html_doc = digest.render(
        s, {"items": items, "total": 2, "new_total": 1, "since": "2026-12-01"},
        "https://x.es/placsprag", now=utc("2026-12-02T10:00:00"))
    assert subject == "2 novedades · Obras"
    assert "Nuevas publicaciones (1)" in html_doc and "Actualizadas (1)" in html_doc
    assert "Cierra en 3 días" in html_doc and "245.000\u00a0€" in html_doc and "Adjudicada a <b>ACME SL</b>" in html_doc
    assert "Términos: «obras»" in html_doc and "Términos: «obras»" in text
    assert "https://x.es/placsprag/#/cuenta/suscripciones?abrir=1" in html_doc
    assert "https://x.es/placsprag/api/unsubscribe?t=" in text


def test_subjects():
    s = sub(name="X")
    assert digest.subject_for(s, 1, 0) == "1 licitación nueva · X"
    assert digest.subject_for(s, 0, 3) == "3 licitaciones actualizadas · X"
    assert digest.subject_for(s, 0, 0) == "Sin novedades · X"


def test_deliver_sends_one_click_unsubscribe_header(conn, monkeypatch):
    monkeypatch.setenv("APP_URL", "https://x.es/placsprag")
    got = {}
    digest.run_due(conn, lambda **kw: hits("a"), lambda *a, headers=None: got.update(headers or {}),
                   utc("2026-12-02T07:30:00"))
    assert got["List-Unsubscribe"].startswith("<https://x.es/placsprag/api/unsubscribe?t=")
    assert got["List-Unsubscribe-Post"] == "List-Unsubscribe=One-Click"


def test_unsubscribe_link_turns_emails_off(env):
    client, db, _ = env
    s = client.post("/api/users/me/searches", json={**SEARCH, "frequency": "daily"}).json()
    token = digest.unsubscribe_token(s)
    anon = TestClient(client.app)                      # no session cookie
    page = anon.get(f"/api/unsubscribe?t={token}")
    assert page.status_code == 200 and "Dejar de recibir" in page.text
    assert client.get("/api/users/me/searches").json()["items"][0]["frequency"] == "daily"  # GET changes nothing
    assert "Hecho" in anon.post(f"/api/unsubscribe?t={token}").text
    assert client.get("/api/users/me/searches").json()["items"][0]["frequency"] == "off"
    assert "no es válido" in anon.get("/api/unsubscribe?t=basura").text


def test_email_preview_endpoint(env, monkeypatch):
    client, _, search_api = env
    monkeypatch.setattr(search_api, "run_saved_search", lambda **kw: hits("a"))
    sid = client.post("/api/users/me/searches", json=SEARCH).json()["id"]
    r = client.get(f"/api/users/me/searches/{sid}/email")
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/html")
    assert "Contrato a" in r.text and "Limpieza Madrid" in r.text
