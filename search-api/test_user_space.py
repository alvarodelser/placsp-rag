"""User space: profile and account endpoints, saved searches, subscription digests."""
import importlib
from urllib.parse import unquote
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


def test_render_lists_new_then_updated_and_flags_deadlines():
    s = sub(name="Obras", user_id="u1", state={"summary": ["Términos: «obras»"]})
    items = [
        {"_id": "a", "title": "Nueva", "publication_date": "2026-12-02T00:00:00Z",
         "submission_deadline": "2026-12-05T00:00:00Z", "budget_amount": 245000, "source_url": "https://placsp/a"},
        {"_id": "b", "title": "Vieja", "publication_date": "2026-10-01T00:00:00Z",
         "adjudicatario": "ACME SL", "awarded_amount": 1000},
    ]
    found = {"items": items, "total": 2, "new_total": 1, "since": "2026-12-01"}
    subject, text, html_doc = digest.render(s, found, "https://x.es/placsprag", now=utc("2026-12-02T10:00:00"))
    assert subject == "2 novedades · Obras"
    assert "1 nueva · 1 actualizada desde el 1 dic 2026" in html_doc
    assert html_doc.index("Nueva") < html_doc.index("Vieja") and ">Actualizada<" in html_doc
    assert "Cierra en 3 días" in html_doc and "245.000\u00a0€" in html_doc and "Adjudicada a ACME SL por 1.000\u00a0€" in html_doc
    assert "Términos" not in html_doc                     # criteria are off by default
    assert "https://x.es/placsprag/#/licitacion/a" in html_doc   # links go to our page by default
    assert "https://x.es/placsprag/#/cuenta/suscripciones?abrir=1" in html_doc
    assert "https://x.es/placsprag/api/unsubscribe?t=" in text


def test_render_follows_email_prefs():
    s = sub(name="Obras", state={"summary": ["Términos: «obras»"]})
    items = [{"_id": "a", "title": "Nueva", "source_url": "https://placsp/a", "contracting_authority": "Ayto X",
              "budget_amount": 1000, "nuts_label": "Soria", "status_label": "En plazo"}]
    found = {"items": items, "total": 1, "since": "2026-12-01"}
    prefs = {"layout": "detailed", "links": "placsp", "fields": ["place"], "criteria": True}
    _, text, html_doc = digest.render(s, found, "https://x.es", now=utc("2026-12-02T10:00:00"), prefs=prefs)
    assert 'href="https://placsp/a"' in html_doc and "#/licitacion/a" not in html_doc
    body = html_doc.split("</div>", 1)[1]                # past the inbox preview line
    assert "Soria" in body and "Ayto X" not in body and "1.000" not in body and "En plazo" not in body
    assert "Términos: «obras»" in html_doc and "Términos: «obras»" in text
    # links to our page fall back to PLACSP when the app URL is not configured
    assert digest.item_url({"_id": "a", "source_url": "https://placsp/a"}, {"links": "app"}, "") == "https://placsp/a"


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
    assert unquote(r.headers["x-email-subject"]) and r.headers["x-email-total"] == "1" and r.headers["x-email-since"]
    assert client.get(f"/api/users/me/searches/{sid}/email?only_new=1").status_code == 200


# ── Email preferences ──────────────────────────────────────────────────────

def test_email_settings_endpoints(env):
    client, _, _ = env
    got = client.get("/api/users/me/emails").json()
    assert got["prefs"] == users.DEFAULT_EMAIL_PREFS and got["saved_alert"]["frequency"] == "off"
    r = client.patch("/api/users/me/emails", json={"prefs": {"layout": "detailed", "fields": ["deadline", "status"]},
                                                  "saved_alert": {"frequency": "daily", "hour": 9, "changes": ["status"], "remind_days": 7}})
    assert r.status_code == 200
    assert r.json()["prefs"]["layout"] == "detailed" and r.json()["prefs"]["fields"] == ["status", "deadline"]
    a = r.json()["saved_alert"]
    assert a["frequency"] == "daily" and a["changes"] == ["status"] and a["remind_days"] == 7 and a["next_send_at"]
    assert client.patch("/api/users/me/emails", json={"prefs": {"links": "nope"}}).status_code == 422
    assert client.patch("/api/users/me/emails", json={"saved_alert": {"changes": ["x"]}}).status_code == 422


def test_email_format_preview(env):
    client, _, _ = env
    r = client.get("/api/users/me/emails/preview", params={"kind": "search", "prefs": json.dumps({"links": "placsp"})})
    assert r.status_code == 200 and r.headers["x-email-sample"] == "1" and "Servicio de limpieza" in r.text
    assert unquote(r.headers["x-email-subject"]) == "3 licitaciones nuevas · Limpieza de edificios"
    r = client.get("/api/users/me/emails/preview", params={"kind": "saved"})
    assert "Tus licitaciones guardadas" in r.text and "Adjudicada" in r.text
    assert client.get("/api/users/me/emails/preview", params={"prefs": "{bad"}).status_code == 422


def test_saved_alert_has_its_own_format(env):
    client, _, _ = env
    r = client.patch("/api/users/me/emails", json={"prefs": {"saved": {"layout": "detailed", "fields": ["amount"]}}})
    p = r.json()["prefs"]
    assert p["layout"] == "compact" and p["saved"] == {"layout": "detailed", "links": "app", "fields": ["amount"]}
    p = client.patch("/api/users/me/emails", json={"prefs": {"links": "placsp", "saved": {"layout": "compact"}}}).json()["prefs"]
    assert p["links"] == "placsp" and p["saved"] == {"layout": "compact", "links": "app", "fields": ["amount"]}
    assert client.patch("/api/users/me/emails", json={"prefs": {"saved": {"links": "x"}}}).status_code == 422
    r = client.get("/api/users/me/emails/preview", params={"kind": "saved", "prefs": json.dumps({"saved": {"links": "placsp"}})})
    assert r.status_code == 200 and "contrataciondelestado.es" in r.text


def test_saved_preview_follows_the_alert_being_edited(env):
    client, _, _ = env
    r = client.get("/api/users/me/emails/preview", params={"kind": "saved", "alert": json.dumps({"changes": ["award"], "remind_days": 0})})
    assert r.status_code == 200 and "Servicios Integrales de Ejemplo" in r.text and "Adjudicada" not in r.text
    assert unquote(r.headers["x-email-subject"]).startswith("Cambios en")
    r = client.get("/api/users/me/emails/preview", params={"kind": "saved", "alert": json.dumps({"frequency": "instant"})})
    assert "en cuanto cambian" in r.text
    assert client.get("/api/users/me/emails/preview", params={"kind": "saved", "alert": json.dumps({"changes": ["x"]})}).status_code == 422


def test_saved_format_falls_back_to_the_subscriptions_one():
    p = users.email_prefs_of(json.dumps({"layout": "detailed", "links": "placsp", "fields": ["type"], "criteria": True}))
    assert p["saved"] == {"layout": "detailed", "links": "placsp", "fields": ["type"]}
    flat = users.saved_email_prefs(p)
    assert flat["criteria"] is False and "saved" not in flat


def test_licitacion_by_index_id_or_syndication_id(env, monkeypatch):
    client, _, api = env
    import uuid
    sid = "https://contrataciondelestado.es/sindicacion/licitacionesPerfilContratante/123"
    uid = str(uuid.uuid5(uuid.NAMESPACE_URL, f"https://placsp.id/{sid}"))   # as placsp.storage.upserter.object_uuid
    assert api._doc_uuid(sid) == uid and api._doc_uuid(uid.upper()) == uid
    asked = []
    monkeypatch.setattr(api, "_doc_full", lambda u: asked.append(u) or ({"_id": u, "syndication_id": sid, "title": "X"} if u == uid else None))
    monkeypatch.setattr(api, "_pliego_or_none", lambda s: {"criterios_adjudicacion": []})
    monkeypatch.setattr(api, "_graph_or_none", lambda s: None)
    monkeypatch.setattr(api, "_pilot_or_none", lambda s: {"id": s, "documents": 4})
    from urllib.parse import quote
    r = client.get(f"/api/licitacion/{quote(sid, safe='')}")
    assert r.status_code == 200 and r.json()["doc"]["title"] == "X"
    assert r.json()["pilot"] == {"id": sid, "documents": 4} and r.json()["award"] is None
    assert client.get(f"/api/licitacion/{uid}").status_code == 200
    assert client.get("/api/licitacion/otra").status_code == 404


def test_similar_leaves_itself_out_and_can_keep_open_ones(env, monkeypatch):
    client, _, api = env
    seen = []
    monkeypatch.setattr(api, "_run_get", lambda gql: seen.append(gql) or (
        [{"_id": "b", "title": "B", "content": " long " + "x" * 500, "_score": None, "_distance": 0.125}], None))
    uid = "0b6e7f5e-1d2c-5a3b-9c4d-1e2f3a4b5c6d"
    r = client.get(f"/api/licitacion/{uid}/similar", params={"open": "true", "limit": 1})
    hit = r.json()["results"][0]
    assert hit["_id"] == "b" and hit["_score"] == 0.875 and hit["_score_basis"] == "document" and len(hit["content"]) == 400
    assert r.json()["more"] is True   # a full page: there may be more
    assert f'nearObject: {{ id: "{uid}" }}' in seen[0] and "NotEqual" in seen[0] and '"PUB"' in seen[0]
    assert "limit: 1, offset: 0" in seen[0]
    r = client.get(f"/api/licitacion/{uid}/similar", params={"limit": 30, "offset": 100})
    assert "limit: 20, offset: 100" in seen[1] and r.json()["more"] is False   # SIMILAR_MAX caps the scroll
    assert client.get(f"/api/licitacion/{uid}/similar", params={"offset": 120}).json() == {"results": [], "more": False}


# ── Saved alerts ───────────────────────────────────────────────────────────

def test_changes_compares_only_watched_fields():
    before = {"status_label": "En plazo", "budget_amount": 1000, "submission_deadline": "2026-12-10T00:00:00Z"}
    after = {"status_label": "Resuelta", "budget_amount": 1000.0, "submission_deadline": "2026-12-20",
             "adjudicatario": "ACME SL"}
    got = {c["field"]: (c["before"], c["after"]) for c in digest.changes(before, after, ["status", "deadline", "award", "amount"])}
    assert got == {"status_label": ("En plazo", "Resuelta"), "submission_deadline": ("10 dic 2026", "20 dic 2026"),
                   "adjudicatario": ("—", "ACME SL")}
    assert [c["field"] for c in digest.changes(before, after, ["status"])] == ["status_label"]
    assert digest.changes(before, {}, ["status", "amount"]) == []     # a field gone is not a change


@pytest.fixture
def saved(conn):
    uid = conn.execute("SELECT user_id FROM users").fetchone()[0]
    users.save_item(conn, user_id=uid, item_id="a", title="Limpieza",
                    snapshot={"status_label": "En plazo", "submission_deadline": "2026-12-30"})
    users.save_item(conn, user_id=uid, item_id="b", title="Obras",
                    snapshot={"status_label": "En plazo", "submission_deadline": "2026-12-04"})
    users.set_saved_alert(conn, uid, {"frequency": "daily", "remind_days": 3})
    conn.execute("UPDATE saved_alerts SET created_at = '2026-01-01T00:00:00+00:00'")
    conn.commit()
    return conn, uid


def test_saved_alert_reports_each_change_and_reminder_once(saved):
    conn, uid = saved
    docs = {"a": {"title": "Limpieza", "status_label": "Resuelta", "submission_deadline": "2026-12-30", "source_url": "https://p/a"},
            "b": {"title": "Obras", "status_label": "En plazo", "submission_deadline": "2026-12-04"}}
    fetch = lambda ids: {i: {**docs[i], "_id": i} for i in ids if i in docs}
    sent = []
    send = lambda to, subject, text, html, headers=None: sent.append((subject, text, headers))
    out = digest.run_due(conn, lambda **kw: {"results": []}, send, utc("2026-12-02T07:30:00"), fetch_fn=fetch)
    assert {"saved_alert": uid, "sent": True, "changes": 2} in out
    subject, text, headers = sent[0]
    assert subject == "1 cambio y 1 cierre próximo · Licitaciones guardadas"
    assert "Estado: En plazo → Resuelta" in text and "Cierra en 2 días" in text
    # the next day: nothing new to tell
    sent.clear()
    out = digest.run_due(conn, lambda **kw: {"results": []}, send, utc("2026-12-03T07:30:00"), fetch_fn=fetch)
    assert {"saved_alert": uid, "sent": False, "changes": 0} in out and sent == []
    # the saved list shows the fresh state
    assert users.list_saved(conn, uid)[-1]["snapshot"]["status_label"] in ("Resuelta", "En plazo")
    assert {i["item_id"]: i["snapshot"]["status_label"] for i in users.list_saved(conn, uid)}["a"] == "Resuelta"


def test_instant_saved_alert_sends_at_the_next_pass(saved):
    conn, uid = saved
    users.set_saved_alert(conn, uid, {"frequency": "instant", "remind_days": 0})
    docs = {"a": {"title": "Limpieza", "status_label": "Resuelta", "submission_deadline": "2026-12-30"},
            "b": {"title": "Obras", "status_label": "En plazo", "submission_deadline": "2026-12-04"}}
    fetch = lambda ids: {i: {**docs[i], "_id": i} for i in ids if i in docs}
    sent = []
    send = lambda to, subject, text, html, headers=None: sent.append(text)
    search = lambda **kw: {"results": []}
    out = digest.run_due(conn, search, send, utc("2026-12-02T15:05:00"), fetch_fn=fetch)
    assert {"saved_alert": uid, "sent": True, "changes": 1} in out and "en cuanto cambian" in sent[0]
    out = digest.run_due(conn, search, send, utc("2026-12-02T15:10:00"), fetch_fn=fetch)
    assert {"saved_alert": uid, "sent": False, "changes": 0} in out and len(sent) == 1
    assert digest.next_slot(users.get_saved_alert(conn, uid), utc("2026-12-02T15:10:00")) is None
    with pytest.raises(ValueError):
        users.set_saved_alert(conn, uid, {"frequency": "monthly"})


def test_saved_alert_off_or_notifications_off_sends_nothing(saved):
    conn, uid = saved
    fetch = lambda ids: {i: {"_id": i, "status_label": "Anulada"} for i in ids}
    users.update_profile(conn, uid, email_notifications=False)
    assert digest.run_due(conn, lambda **kw: {"results": []}, lambda *a, **k: None,
                          utc("2026-12-02T07:30:00"), fetch_fn=fetch) == []
    users.update_profile(conn, uid, email_notifications=True)
    users.set_saved_alert(conn, uid, {"frequency": "off"})
    assert not any("saved_alert" in x for x in digest.run_due(
        conn, lambda **kw: {"results": []}, lambda *a, **k: None, utc("2026-12-03T07:30:00"), fetch_fn=fetch))


def test_saved_alert_unsubscribe_link(env):
    client, db, _ = env
    client.patch("/api/users/me/emails", json={"saved_alert": {"frequency": "weekly"}})
    uid = client.get("/api/auth/me").json()["user_id"]
    token = digest.unsubscribe_token({"user_id": uid, "id": 0})
    anon = TestClient(client.app)
    assert "licitaciones guardadas" in anon.get(f"/api/unsubscribe?t={token}").text
    assert "Hecho" in anon.post(f"/api/unsubscribe?t={token}").text
    assert client.get("/api/users/me/emails").json()["saved_alert"]["frequency"] == "off"
