"""Company codes: sign-up with a code gives the company's CIF (locked) and access, while seats remain."""
import importlib

import pytest
from fastapi.testclient import TestClient

import manage_users
import users

PW = "contraseña-larga"


@pytest.fixture
def env(tmp_path, monkeypatch):
    db = str(tmp_path / "users.db")
    monkeypatch.setenv("USERS_DB", db)
    monkeypatch.delenv("AUTH_REQUIRED", raising=False)
    import search_api
    importlib.reload(search_api)
    monkeypatch.setattr(search_api, "_warm_suggestions", lambda user: None)
    return search_api, db


def reg(app, email, code=None):
    c = TestClient(app.app)
    body = {"email": email, "password": PW, "display_name": email.split("@")[0]}
    if code is not None:
        body["code"] = code
    return c, c.post("/api/auth/register", json=body)


def test_normalize_code():
    assert users.normalize_code(" 7k3q 9xpa-m2ht ") == "7K3Q-9XPA-M2HT"


def test_code_signs_up_without_invite_and_locks_the_cif(env):
    app, db = env
    code = users.new_code(users.connect(db), "b11111111", 2)
    c, r = reg(app, "ana@acme.es", code.lower().replace("-", " "))
    assert r.status_code == 200
    me = c.get("/api/auth/me").json()
    assert me["company_nif"] == "B11111111" and me["company_nif_locked"] is True
    assert c.patch("/api/users/me", json={"company_nif": "B22222222"}).status_code == 403
    inv = TestClient(app.app).get(f"/api/auth/invite/{code}").json()
    assert inv["ok"] is True and "B11111111" not in str(inv)
    assert TestClient(app.app).get("/api/auth/invite/ZZZZ-ZZZZ-ZZZZ").json()["ok"] is False
    assert c.patch("/api/users/me", json={"company_nif": "B11111111"}).status_code == 200   # unchanged is fine
    c2 = TestClient(app.app)                                       # signs in again: access comes from the code
    assert c2.post("/api/auth/login", data={"username": "ana@acme.es", "password": PW}).status_code == 200


def test_seats_revoke_and_unknown(env):
    app, db = env
    conn = users.connect(db)
    code = users.new_code(conn, "B11111111", 1)
    assert reg(app, "a@acme.es", code)[1].status_code == 200
    r = reg(app, "b@acme.es", code)[1]
    assert r.status_code == 403 and "plazas" in r.json()["detail"]
    users.set_code_seats(conn, code, 2)
    assert reg(app, "b@acme.es", code)[1].status_code == 200
    users.set_code_seats(conn, code, 5)
    users.revoke_code(conn, code)
    r = reg(app, "c@acme.es", code)[1]
    assert r.status_code == 403 and "activo" in r.json()["detail"]
    r = reg(app, "d@acme.es", "ZZZZ-ZZZZ-ZZZZ")[1]
    assert r.status_code == 403 and "no existe" in r.json()["detail"]
    assert users.code_status(conn, code)["used"] == 2


def test_invited_email_still_works_without_code(env):
    app, db = env
    users.allow_email(users.connect(db), "eva@otra.es")
    c, r = reg(app, "eva@otra.es")
    assert r.status_code == 200
    me = c.get("/api/auth/me").json()
    assert me["company_nif"] is None and me["company_nif_locked"] is False
    assert c.patch("/api/users/me", json={"company_nif": "B33333333"}).json()["company_nif"] == "B33333333"
    r = reg(app, "nadie@otra.es")[1]
    assert r.status_code == 403 and "código" in r.json()["detail"]


def test_remove_takes_a_code_member_out_and_allow_lets_them_back(env):
    app, db = env
    conn = users.connect(db)
    code = users.new_code(conn, "B11111111", 3)
    reg(app, "ana@acme.es", code)
    users.disallow_email(conn, "ana@acme.es")
    login = lambda: TestClient(app.app).post("/api/auth/login", data={"username": "ana@acme.es", "password": PW})
    assert login().status_code == 403
    users.allow_email(conn, "ana@acme.es")
    assert login().status_code == 200


def test_manage_users_commands(env, capsys):
    _, db = env
    assert manage_users.main(["m", "code", "new", "b11111111", "3", "Acme", "SL"]) == 0
    code = capsys.readouterr().out.split()[0]
    assert users.code_status(users.connect(db), code)["seats"] == 3
    assert manage_users.main(["m", "code", "new", "nope"]) == 2
    assert manage_users.main(["m", "code", "list"]) == 0
    assert "0/3 seats  active  · Acme SL" in capsys.readouterr().out
    assert manage_users.main(["m", "code", "revoke", code.lower()]) == 0
    assert "revoked:" in capsys.readouterr().out
    users.allow_email(users.connect(db), "eva@otra.es")
    users.create_user(users.connect(db), email="eva@otra.es", display_name="Eva", hashed_password="x")
    assert manage_users.main(["m", "cif", "eva@otra.es", "b22222222"]) == 0
    assert users.get_user_by_email(users.connect(db), "eva@otra.es")["company_nif"] == "B22222222"
    assert manage_users.main(["m", "cif", "eva@otra.es", "-"]) == 0
    assert users.get_user_by_email(users.connect(db), "eva@otra.es")["company_nif"] is None


def test_invited_email_with_cif_gets_it_locked(env, capsys):
    app, db = env
    assert manage_users.main(["m", "allow", "Luis@Acme.es", "b11111111", "cliente", "piloto"]) == 0
    assert "CIF B11111111" in capsys.readouterr().out
    c, r = reg(app, "luis@acme.es")
    assert r.status_code == 200
    me = c.get("/api/auth/me").json()
    assert me["company_nif"] == "B11111111" and me["company_nif_locked"] is True
    assert c.patch("/api/users/me", json={"company_nif": "B22222222"}).status_code == 403
    users.allow_email(users.connect(db), "eva@otra.es")                # no CIF: the user may set their own
    c, _ = reg(app, "eva@otra.es")
    assert c.patch("/api/users/me", json={"company_nif": "B22222222"}).status_code == 200
    users.allow_email(users.connect(db), "eva@otra.es", company_nif="B33333333")   # later: the admin's wins, locked
    me = c.get("/api/auth/me").json()
    assert me["company_nif"] == "B33333333" and me["company_nif_locked"] is True


def test_code_new_prints_the_invite_link(env, capsys, monkeypatch):
    monkeypatch.setenv("APP_URL", "https://x.es/placsp/")
    assert manage_users.main(["m", "code", "new", "B11111111"]) == 0
    out = capsys.readouterr().out
    code = out.split()[0]
    assert f"https://x.es/placsp/?invitacion={code}" in out


def test_teaser_never_carries_the_cif(monkeypatch):
    import suggestions as sg
    from test_suggestions import FakeSession, FACTS

    class S(FakeSession):
        def run(self, query, **kw):
            if query == sg._WON:
                class R(list):
                    def single(self):
                        return self[0]
                return R([{"name": "LIMPIEZAS ACME SL", "won": 112}])
            return super().run(query, **kw)
    sg._teasers.clear()
    t = sg.company_teaser(lambda: S([], FACTS), "B11111111")
    assert t == {"name": "LIMPIEZAS ACME SL", "contracts_won": 112, "sectors": t["sectors"], "province": "Madrid"}
    assert t["sectors"] and "B11111111" not in str(t)
    sg._teasers.clear()
    assert sg.company_teaser(lambda: (_ for _ in ()).throw(RuntimeError()), "B1") is None
