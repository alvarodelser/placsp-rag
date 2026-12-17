"""User persistence — SQLite.

Stores user accounts, refresh tokens, saved licitaciones, saved searches with
their email subscriptions, and behavioural events.  Plain ``sqlite3``:
Row factory, busy_timeout, schema-init on connect.

See docs/auth_explainer.md for the plain-language description.
"""

import json
import re
import secrets
import sqlite3
import uuid
from datetime import datetime, timezone

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    user_id         TEXT PRIMARY KEY,
    email           TEXT UNIQUE NOT NULL,
    display_name    TEXT NOT NULL,
    hashed_password TEXT NOT NULL,
    is_active       INTEGER DEFAULT 1,
    created_at      TEXT NOT NULL,
    last_seen_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS refresh_tokens (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id         TEXT NOT NULL REFERENCES users(user_id),
    token_hash      TEXT NOT NULL,
    expires_at      TEXT NOT NULL,
    created_at      TEXT NOT NULL,
    UNIQUE(user_id, token_hash)
);

CREATE TABLE IF NOT EXISTS saved_items (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id         TEXT NOT NULL REFERENCES users(user_id),
    item_id         TEXT NOT NULL,
    syndication_id  TEXT,
    title           TEXT,
    saved_at        TEXT NOT NULL,
    removed_at      TEXT,
    UNIQUE(user_id, item_id)
);

CREATE TABLE IF NOT EXISTS user_events (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id         TEXT NOT NULL REFERENCES users(user_id),
    event_type      TEXT NOT NULL,
    item_id         TEXT,
    context_json    TEXT,
    ts              TEXT NOT NULL
);

-- A search the user keeps: the UI state to reopen it, the API params to run it, and how often
-- its new results are emailed (frequency 'off' = kept, no emails). digest.py sends them.
CREATE TABLE IF NOT EXISTS saved_searches (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id         TEXT NOT NULL REFERENCES users(user_id),
    name            TEXT NOT NULL,
    state_json      TEXT NOT NULL,            -- search-ui filter state + terms
    params_json     TEXT NOT NULL,            -- /api/search params: filter, terms, sort
    frequency       TEXT NOT NULL DEFAULT 'weekly',   -- off | daily | weekly | monthly
    weekday         INTEGER NOT NULL DEFAULT 0,       -- 0 = Monday (weekly)
    month_day       INTEGER NOT NULL DEFAULT 1,       -- 1..28 (monthly)
    hour            INTEGER NOT NULL DEFAULT 8,       -- Europe/Madrid
    max_results     INTEGER NOT NULL DEFAULT 20,
    skip_empty      INTEGER NOT NULL DEFAULT 1,       -- no email when nothing is new
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL,
    last_sent_at    TEXT,                     -- last digest emailed
    last_run_at     TEXT                      -- last time the scheduler handled it
);

-- Emails about the user's saved licitaciones (digest.py): at its slot, what changed in each since it was last
-- reported (status, deadline, award, amounts) and the deadlines about to close. One row per user; none = off.
CREATE TABLE IF NOT EXISTS saved_alerts (
    user_id         TEXT PRIMARY KEY REFERENCES users(user_id),
    frequency       TEXT NOT NULL DEFAULT 'off',      -- off | daily | weekly | monthly
    weekday         INTEGER NOT NULL DEFAULT 0,
    month_day       INTEGER NOT NULL DEFAULT 1,
    hour            INTEGER NOT NULL DEFAULT 8,       -- Europe/Madrid
    changes_json    TEXT NOT NULL DEFAULT '["status","deadline","award","amount"]',  -- what counts as a change
    remind_days     INTEGER NOT NULL DEFAULT 3,       -- remind this many days before a deadline; 0 = never
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL,
    last_sent_at    TEXT,
    last_run_at     TEXT
);

-- Search suggestions computed for the user (suggestions.py), keyed by what they depend on (profile CIF or
-- email domain): a change of either recomputes them.
CREATE TABLE IF NOT EXISTS user_suggestions (
    user_id         TEXT PRIMARY KEY REFERENCES users(user_id),
    key             TEXT NOT NULL,
    payload         TEXT NOT NULL,            -- the /api/users/me/suggestions answer, as JSON
    computed_at     TEXT NOT NULL
);

-- The results a subscription has already emailed, so a digest never repeats one.
CREATE TABLE IF NOT EXISTS subscription_hits (
    search_id       INTEGER NOT NULL REFERENCES saved_searches(id),
    item_id         TEXT NOT NULL,
    sent_at         TEXT NOT NULL,
    PRIMARY KEY (search_id, item_id)
);

-- Company codes (manage_users.py code …): whoever signs up with one gets its CIF, locked, while seats remain.
-- A revoked code takes no new sign-ups; its members keep their access (remove them one by one).
CREATE TABLE IF NOT EXISTS company_codes (
    code            TEXT PRIMARY KEY,         -- XXXX-XXXX-XXXX, upper case
    company_nif     TEXT NOT NULL,
    seats           INTEGER NOT NULL,
    note            TEXT,
    created_at      TEXT NOT NULL,
    revoked_at      TEXT
);

-- Invite-only: the emails that may create an account and sign in (manage_users.py).
CREATE TABLE IF NOT EXISTS allowed_emails (
    email           TEXT PRIMARY KEY,         -- lower case
    note            TEXT,
    added_at        TEXT NOT NULL
);
"""

def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _row_to_dict(row: sqlite3.Row | None) -> dict | None:
    return dict(row) if row else None


# ── Connection ─────────────────────────────────────────────────────────────

# Columns added after the first release: (table, column, definition).
MIGRATIONS = [
    ("users", "email_notifications", "INTEGER NOT NULL DEFAULT 1"),
    ("saved_items", "snapshot_json", "TEXT"),
    ("users", "company_nif", "TEXT"),          # the CIF of the user's company, if they gave it
    ("users", "guide_json", "TEXT"),           # the guide (tutorials, hints) seen by the user: search-ui/src/guide
    ("users", "signup_code", "TEXT"),          # the company code (invite link) they signed up with
    ("users", "company_nif_locked", "INTEGER NOT NULL DEFAULT 0"),   # CIF given by the admin: the user cannot change it
    ("allowed_emails", "company_nif", "TEXT"),  # the CIF the account gets when this email signs up
    ("users", "email_prefs_json", "TEXT"),     # how the user's emails look (email_prefs)
    ("saved_items", "seen_json", "TEXT"),      # the licitación as last reported by a saved alert (digest.py)
]


def init_db(conn: sqlite3.Connection) -> None:
    conn.executescript(SCHEMA)
    for table, col, ddl in MIGRATIONS:
        have = {r[1] for r in conn.execute(f"PRAGMA table_info({table})")}
        if col not in have:
            conn.execute(f"ALTER TABLE {table} ADD COLUMN {col} {ddl}")
    conn.commit()


def connect(path: str) -> sqlite3.Connection:
    """Open (or create) the users database at *path*."""
    conn = sqlite3.connect(path)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA busy_timeout=3000")
    init_db(conn)
    return conn


# ── Allowed emails (invite-only) ───────────────────────────────────────────

def is_allowed(conn: sqlite3.Connection, email: str) -> bool:
    return conn.execute("SELECT 1 FROM allowed_emails WHERE email = ?",
                        ((email or "").strip().lower(),)).fetchone() is not None


def allow_email(conn: sqlite3.Connection, email: str, note: str | None = None, company_nif: str | None = None) -> None:
    """Let EMAIL sign up (and in). With `company_nif`, the account gets that CIF, locked (also an existing one)."""
    nif = (company_nif or "").strip().upper() or None
    conn.execute("INSERT INTO allowed_emails (email, note, added_at, company_nif) VALUES (?, ?, ?, ?)"
                 " ON CONFLICT(email) DO UPDATE SET note = COALESCE(excluded.note, note),"
                 " company_nif = COALESCE(excluded.company_nif, company_nif)",
                 (email.strip().lower(), note, _now(), nif))
    if nif:
        conn.execute("UPDATE users SET company_nif = ?, company_nif_locked = 1 WHERE email = ?", (nif, email.strip().lower()))
    conn.execute("UPDATE users SET is_active = 1 WHERE email = ?", (email.strip().lower(),))
    conn.commit()


def disallow_email(conn: sqlite3.Connection, email: str) -> bool:
    """Take EMAIL off the list and switch its account off (it may have come in with a company code)."""
    email = email.strip().lower()
    cur = conn.execute("DELETE FROM allowed_emails WHERE email = ?", (email,))
    acc = conn.execute("UPDATE users SET is_active = 0 WHERE email = ? AND is_active = 1", (email,))
    conn.commit()
    return cur.rowcount > 0 or acc.rowcount > 0


def has_access(conn: sqlite3.Connection, user: dict) -> bool:
    """An active account whose email is invited, or that came in with a company code."""
    if not user or not user.get("is_active", 1):
        return False
    return bool(user.get("signup_code")) or is_allowed(conn, user["email"])


def list_allowed(conn: sqlite3.Connection) -> list[dict]:
    rows = conn.execute(
        "SELECT a.email, a.note, a.added_at, a.company_nif, u.display_name, u.created_at AS registered_at"
        " FROM allowed_emails a LEFT JOIN users u ON u.email = a.email ORDER BY a.email").fetchall()
    return [dict(r) for r in rows]


# ── Company codes ──────────────────────────────────────────────────────────

CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"   # no 0/O, 1/I


class CodeError(ValueError):
    """A company code that cannot be used to sign up; the message says why, in Spanish."""


def normalize_code(code: str | None) -> str:
    """«7k3q 9xpa-m2ht» → «7K3Q-9XPA-M2HT»: case, spaces and dashes do not matter."""
    raw = re.sub(r"[^A-Z0-9]", "", (code or "").upper())
    return "-".join(raw[i:i + 4] for i in range(0, len(raw), 4))


def new_code(conn: sqlite3.Connection, company_nif: str, seats: int, note: str | None = None) -> str:
    nif = company_nif.strip().upper()
    while True:
        code = "-".join("".join(secrets.choice(CODE_ALPHABET) for _ in range(4)) for _ in range(3))
        try:
            conn.execute("INSERT INTO company_codes (code, company_nif, seats, note, created_at) VALUES (?, ?, ?, ?, ?)",
                         (code, nif, int(seats), note, _now()))
            conn.commit()
            return code
        except sqlite3.IntegrityError:
            continue


def code_status(conn: sqlite3.Connection, code: str) -> dict:
    """{ok, reason, code, company_nif, seats, used, …}: whether one more person can sign up with it."""
    norm = normalize_code(code)
    row = conn.execute("SELECT * FROM company_codes WHERE code = ?", (norm,)).fetchone()
    if not row:
        return {"ok": False, "reason": "Ese código de empresa no existe. Revisa que esté bien escrito.", "code": norm}
    used = conn.execute("SELECT COUNT(*) FROM users WHERE signup_code = ?", (norm,)).fetchone()[0]
    out = {**dict(row), "used": used, "ok": True, "reason": None}
    if row["revoked_at"]:
        out.update(ok=False, reason="Ese código de empresa ya no está activo. Pide uno nuevo al administrador.")
    elif used >= row["seats"]:
        out.update(ok=False, reason="Ese código de empresa ya no tiene plazas libres. Pide más al administrador.")
    return out


def list_codes(conn: sqlite3.Connection) -> list[dict]:
    rows = conn.execute(
        "SELECT c.*, (SELECT COUNT(*) FROM users u WHERE u.signup_code = c.code) AS used"
        " FROM company_codes c ORDER BY c.company_nif, c.created_at").fetchall()
    return [dict(r) for r in rows]


def set_code_seats(conn: sqlite3.Connection, code: str, seats: int) -> bool:
    cur = conn.execute("UPDATE company_codes SET seats = ? WHERE code = ?", (int(seats), normalize_code(code)))
    conn.commit()
    return cur.rowcount > 0


def revoke_code(conn: sqlite3.Connection, code: str) -> bool:
    cur = conn.execute("UPDATE company_codes SET revoked_at = ? WHERE code = ? AND revoked_at IS NULL",
                       (_now(), normalize_code(code)))
    conn.commit()
    return cur.rowcount > 0


def set_company_nif(conn: sqlite3.Connection, email: str, company_nif: str | None) -> bool:
    """The administrator's way to set (or clear, with None) an account's CIF, locked or not."""
    nif = (company_nif or "").strip().upper() or None
    cur = conn.execute("UPDATE users SET company_nif = ?, company_nif_locked = ? WHERE email = ?",
                       (nif, 1 if nif else 0, email.strip().lower()))
    conn.commit()
    return cur.rowcount > 0


# ── Users ──────────────────────────────────────────────────────────────────

def create_user(conn: sqlite3.Connection, *, email: str, display_name: str,
                hashed_password: str, code: str | None = None) -> dict:
    """Insert a new user and return its dict.  Raises ``sqlite3.IntegrityError``
    if the email already exists. With `code`, the user takes its CIF; raises CodeError when the code is
    unknown, revoked or full (checked and the seat taken in one transaction)."""
    user_id = str(uuid.uuid4())
    now = _now()
    nif, locked = None, 0
    if code is None:                                   # an invited email may come with its CIF
        row = conn.execute("SELECT company_nif FROM allowed_emails WHERE email = ?", (email.lower().strip(),)).fetchone()
        nif = row["company_nif"] if row else None
        locked = 1 if nif else 0
    else:
        conn.commit()
        conn.execute("BEGIN IMMEDIATE")
        c = code_status(conn, code)
        if not c["ok"]:
            conn.rollback()
            raise CodeError(c["reason"])
        code, nif, locked = c["code"], c["company_nif"], 1
    try:
        conn.execute(
            "INSERT INTO users "
            "(user_id, email, display_name, hashed_password, is_active, created_at, last_seen_at, company_nif, signup_code, company_nif_locked) "
            "VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?)",
            (user_id, email.lower().strip(), display_name.strip(), hashed_password, now, now, nif, code, locked),
        )
    except Exception:
        conn.rollback()
        raise
    conn.commit()
    return {"user_id": user_id, "email": email.lower().strip(),
            "display_name": display_name.strip(), "created_at": now, "company_nif": nif, "signup_code": code}


def get_user_by_email(conn: sqlite3.Connection, email: str) -> dict | None:
    """Return user dict or ``None``."""
    row = conn.execute("SELECT * FROM users WHERE email = ?",
                       (email.lower().strip(),)).fetchone()
    return _row_to_dict(row)


def get_user_by_id(conn: sqlite3.Connection, user_id: str) -> dict | None:
    """Return user dict or ``None``."""
    row = conn.execute("SELECT * FROM users WHERE user_id = ?",
                       (user_id,)).fetchone()
    return _row_to_dict(row)


def update_last_seen(conn: sqlite3.Connection, user_id: str) -> None:
    conn.execute("UPDATE users SET last_seen_at = ? WHERE user_id = ?",
                 (_now(), user_id))
    conn.commit()


def delete_user(conn: sqlite3.Connection, email: str) -> bool:
    """Delete the account for *email* with its tokens, saved items and events.
    The email stays on the allowed list, so the person can register again."""
    user = get_user_by_email(conn, email)
    if user is None:
        return False
    delete_user_data(conn, user["user_id"])
    return True


def delete_user_data(conn: sqlite3.Connection, user_id: str) -> None:
    """Delete a user and everything that belongs to them."""
    conn.execute("DELETE FROM subscription_hits WHERE search_id IN"
                 " (SELECT id FROM saved_searches WHERE user_id = ?)", (user_id,))
    for table in ("refresh_tokens", "saved_items", "saved_searches", "saved_alerts", "user_events", "user_suggestions", "users"):
        conn.execute(f"DELETE FROM {table} WHERE user_id = ?", (user_id,))
    conn.commit()


def update_profile(conn: sqlite3.Connection, user_id: str, *,
                   display_name: str | None = None,
                   email_notifications: bool | None = None,
                   company_nif: str | None = None) -> None:
    """Change the fields given (None = keep; company_nif "" = forget it)."""
    if company_nif is not None:
        conn.execute("UPDATE users SET company_nif = ? WHERE user_id = ?",
                     (company_nif.strip().upper() or None, user_id))
    if display_name is not None:
        conn.execute("UPDATE users SET display_name = ? WHERE user_id = ?",
                     (display_name.strip(), user_id))
    if email_notifications is not None:
        conn.execute("UPDATE users SET email_notifications = ? WHERE user_id = ?",
                     (1 if email_notifications else 0, user_id))
    conn.commit()


def get_guide(conn: sqlite3.Connection, user_id: str) -> dict:
    """What the user has seen of the guide (welcome, tutorials, hints) and its settings; {} if nothing."""
    row = conn.execute("SELECT guide_json FROM users WHERE user_id = ?", (user_id,)).fetchone()
    try:
        state = json.loads(row[0]) if row and row[0] else {}
    except ValueError:
        return {}
    return state if isinstance(state, dict) else {}


def set_guide(conn: sqlite3.Connection, user_id: str, state: dict) -> None:
    conn.execute("UPDATE users SET guide_json = ? WHERE user_id = ?",
                 (json.dumps(state, ensure_ascii=False, separators=(",", ":")), user_id))
    conn.commit()


def set_password_hash(conn: sqlite3.Connection, user_id: str, hashed_password: str) -> None:
    conn.execute("UPDATE users SET hashed_password = ? WHERE user_id = ?",
                 (hashed_password, user_id))
    conn.commit()


def account_stats(conn: sqlite3.Connection, user_id: str) -> dict:
    """Counts shown on the profile page."""
    saved = count_saved(conn, user_id)
    row = conn.execute(
        "SELECT COUNT(*) AS n, SUM(frequency != 'off') AS active FROM saved_searches"
        " WHERE user_id = ?", (user_id,)).fetchone()
    sessions = conn.execute(
        "SELECT COUNT(*) AS n FROM refresh_tokens WHERE user_id = ? AND expires_at > ?",
        (user_id, _now())).fetchone()["n"]
    return {"saved_items": saved, "searches": row["n"] or 0,
            "active_subscriptions": row["active"] or 0, "sessions": sessions}


# ── Refresh tokens ─────────────────────────────────────────────────────────

def store_refresh_token(conn: sqlite3.Connection, *, user_id: str,
                        token_hash: str, expires_at: str) -> None:
    """Persist a hashed refresh token."""
    conn.execute(
        "INSERT OR REPLACE INTO refresh_tokens "
        "(user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?)",
        (user_id, token_hash, expires_at, _now()),
    )
    conn.commit()


def validate_refresh_token(conn: sqlite3.Connection, *, user_id: str,
                           token_hash: str) -> bool:
    """Return ``True`` if the token exists and has not expired."""
    row = conn.execute(
        "SELECT expires_at FROM refresh_tokens "
        "WHERE user_id = ? AND token_hash = ?",
        (user_id, token_hash),
    ).fetchone()
    if not row:
        return False
    return row["expires_at"] > _now()


def refresh_token_user(conn: sqlite3.Connection, token_hash: str) -> str | None:
    """The user_id a valid, unexpired refresh token belongs to, else ``None``.
    The refresh endpoint identifies the user from this alone: the access-token cookie
    has expired (and been dropped by the browser) by the time a refresh is needed."""
    row = conn.execute(
        "SELECT user_id FROM refresh_tokens WHERE token_hash = ? AND expires_at > ?",
        (token_hash, _now()),
    ).fetchone()
    return row["user_id"] if row else None


def delete_refresh_token(conn: sqlite3.Connection, token_hash: str) -> str | None:
    """Remove one refresh token (one device's sign-out); returns its user_id, if it existed."""
    row = conn.execute("SELECT user_id FROM refresh_tokens WHERE token_hash = ?", (token_hash,)).fetchone()
    conn.execute("DELETE FROM refresh_tokens WHERE token_hash = ?", (token_hash,))
    conn.commit()
    return row["user_id"] if row else None


def delete_user_refresh_tokens(conn: sqlite3.Connection, user_id: str) -> None:
    """Remove all refresh tokens for a user (logout-all)."""
    conn.execute("DELETE FROM refresh_tokens WHERE user_id = ?", (user_id,))
    conn.commit()


# ── Saved items ────────────────────────────────────────────────────────────

def save_item(conn: sqlite3.Connection, *, user_id: str, item_id: str,
              syndication_id: str | None = None,
              title: str | None = None, snapshot: dict | None = None) -> dict:
    """Save (or re-save) a licitación.  If previously soft-deleted, reactivate
    it.  Returns the saved-item dict."""
    now = _now()
    snap = json.dumps(snapshot, ensure_ascii=False) if snapshot else None
    # Try to reactivate a soft-deleted row first.
    cur = conn.execute(
        "UPDATE saved_items SET removed_at = NULL, saved_at = ?, "
        "syndication_id = COALESCE(?, syndication_id), "
        "title = COALESCE(?, title), "
        "snapshot_json = COALESCE(?, snapshot_json) "
        "WHERE user_id = ? AND item_id = ?",
        (now, syndication_id, title, snap, user_id, item_id),
    )
    if cur.rowcount == 0:
        conn.execute(
            "INSERT OR IGNORE INTO saved_items "
            "(user_id, item_id, syndication_id, title, saved_at, snapshot_json) "
            "VALUES (?, ?, ?, ?, ?, ?)",
            (user_id, item_id, syndication_id, title, now, snap),
        )
    conn.commit()
    return {"user_id": user_id, "item_id": item_id,
            "syndication_id": syndication_id, "title": title, "saved_at": now}


def unsave_item(conn: sqlite3.Connection, *, user_id: str,
                item_id: str) -> None:
    """Soft-delete a saved item (sets ``removed_at``)."""
    conn.execute(
        "UPDATE saved_items SET removed_at = ? "
        "WHERE user_id = ? AND item_id = ? AND removed_at IS NULL",
        (_now(), user_id, item_id),
    )
    conn.commit()


def list_saved(conn: sqlite3.Connection, user_id: str, *,
               offset: int = 0, limit: int = 50) -> list[dict]:
    """Return active (non-removed) saved items, newest first."""
    rows = conn.execute(
        "SELECT item_id, syndication_id, title, saved_at, snapshot_json "
        "FROM saved_items WHERE user_id = ? AND removed_at IS NULL "
        "ORDER BY saved_at DESC LIMIT ? OFFSET ?",
        (user_id, limit, offset),
    ).fetchall()
    out = []
    for r in rows:
        d = dict(r)
        d["snapshot"] = json.loads(d.pop("snapshot_json") or "null") or {}
        out.append(d)
    return out


def count_saved(conn: sqlite3.Connection, user_id: str) -> int:
    """Count active saved items."""
    row = conn.execute(
        "SELECT COUNT(*) AS n FROM saved_items "
        "WHERE user_id = ? AND removed_at IS NULL",
        (user_id,),
    ).fetchone()
    return row["n"] if row else 0


def get_saved_ids(conn: sqlite3.Connection, user_id: str) -> list[str]:
    """Return just the ``item_id`` values of active saves (for fast UI state)."""
    rows = conn.execute(
        "SELECT item_id FROM saved_items "
        "WHERE user_id = ? AND removed_at IS NULL",
        (user_id,),
    ).fetchall()
    return [r["item_id"] for r in rows]


# ── Saved searches / subscriptions ─────────────────────────────────────────

FREQUENCIES = ("off", "daily", "weekly", "monthly")
SEARCH_SETTINGS = ("name", "frequency", "weekday", "month_day", "hour", "max_results", "skip_empty")


def _search_row(row: sqlite3.Row) -> dict:
    d = dict(row)
    d["state"] = json.loads(d.pop("state_json"))
    d["params"] = json.loads(d.pop("params_json"))
    d["skip_empty"] = bool(d["skip_empty"])
    return d


def check_search_settings(s: dict) -> dict:
    """Validate the settings given; raises ValueError. Returns the cleaned subset."""
    out = {}
    if "name" in s:
        name = (s["name"] or "").strip()
        if not name:
            raise ValueError("El nombre es obligatorio")
        out["name"] = name[:120]
    if "frequency" in s:
        if s["frequency"] not in FREQUENCIES:
            raise ValueError(f"frequency must be one of {FREQUENCIES}")
        out["frequency"] = s["frequency"]
    for key, lo, hi in (("weekday", 0, 6), ("month_day", 1, 28), ("hour", 0, 23), ("max_results", 1, 50)):
        if key in s:
            v = int(s[key])
            if not lo <= v <= hi:
                raise ValueError(f"{key} must be in {lo}..{hi}")
            out[key] = v
    if "skip_empty" in s:
        out["skip_empty"] = 1 if s["skip_empty"] else 0
    return out


def create_search(conn: sqlite3.Connection, user_id: str, *, state: dict, params: dict,
                  **settings) -> dict:
    s = check_search_settings({"frequency": "weekly", **settings})
    if "name" not in s:
        raise ValueError("El nombre es obligatorio")
    now = _now()
    cols = ["user_id", "state_json", "params_json", "created_at", "updated_at", *s]
    vals = [user_id, json.dumps(state, ensure_ascii=False), json.dumps(params, ensure_ascii=False),
            now, now, *s.values()]
    cur = conn.execute(f"INSERT INTO saved_searches ({', '.join(cols)}) "
                       f"VALUES ({', '.join('?' * len(cols))})", vals)
    conn.commit()
    return get_search(conn, user_id, cur.lastrowid)


def get_search(conn: sqlite3.Connection, user_id: str, search_id: int) -> dict | None:
    row = conn.execute("SELECT * FROM saved_searches WHERE id = ? AND user_id = ?",
                       (search_id, user_id)).fetchone()
    return _search_row(row) if row else None


def list_searches(conn: sqlite3.Connection, user_id: str) -> list[dict]:
    rows = conn.execute("SELECT * FROM saved_searches WHERE user_id = ? ORDER BY created_at DESC",
                        (user_id,)).fetchall()
    return [_search_row(r) for r in rows]


def update_search(conn: sqlite3.Connection, user_id: str, search_id: int, *,
                  state: dict | None = None, params: dict | None = None, **settings) -> dict | None:
    s = check_search_settings(settings)
    if state is not None:
        s["state_json"] = json.dumps(state, ensure_ascii=False)
    if params is not None:
        s["params_json"] = json.dumps(params, ensure_ascii=False)
    if s:
        s["updated_at"] = _now()
        conn.execute(f"UPDATE saved_searches SET {', '.join(f'{k} = ?' for k in s)}"
                     " WHERE id = ? AND user_id = ?", (*s.values(), search_id, user_id))
        conn.commit()
    return get_search(conn, user_id, search_id)


def delete_search(conn: sqlite3.Connection, user_id: str, search_id: int) -> bool:
    if not get_search(conn, user_id, search_id):
        return False
    conn.execute("DELETE FROM subscription_hits WHERE search_id = ?", (search_id,))
    conn.execute("DELETE FROM saved_searches WHERE id = ?", (search_id,))
    conn.commit()
    return True


def active_subscriptions(conn: sqlite3.Connection) -> list[dict]:
    """Every subscription that sends email, with its owner's email and name."""
    rows = conn.execute(
        "SELECT s.*, u.email, u.display_name, u.email_prefs_json FROM saved_searches s JOIN users u USING (user_id)"
        " WHERE s.frequency != 'off' AND u.is_active = 1 AND u.email_notifications = 1").fetchall()
    out = []
    for r in rows:
        d = _search_row(r)
        d["prefs"] = email_prefs_of(d.pop("email_prefs_json"))
        out.append(d)
    return out


def sent_item_ids(conn: sqlite3.Connection, search_id: int) -> set[str]:
    return {r[0] for r in conn.execute(
        "SELECT item_id FROM subscription_hits WHERE search_id = ?", (search_id,))}


def mark_sent(conn: sqlite3.Connection, search_id: int, item_ids: list[str], *,
              emailed: bool, when: str | None = None) -> None:
    """Record a scheduler run: the items emailed, and when."""
    when = when or _now()
    conn.executemany("INSERT OR IGNORE INTO subscription_hits (search_id, item_id, sent_at)"
                     " VALUES (?, ?, ?)", [(search_id, i, when) for i in item_ids])
    if emailed:
        conn.execute("UPDATE saved_searches SET last_sent_at = ?, last_run_at = ? WHERE id = ?",
                     (when, when, search_id))
    else:
        conn.execute("UPDATE saved_searches SET last_run_at = ? WHERE id = ?", (when, search_id))
    conn.commit()


# ── Event logging ──────────────────────────────────────────────────────────

def log_event(conn: sqlite3.Connection, *, user_id: str, event_type: str,
              item_id: str | None = None, context: dict | None = None) -> None:
    """Append an immutable behavioural event."""
    conn.execute(
        "INSERT INTO user_events (user_id, event_type, item_id, context_json, ts) "
        "VALUES (?, ?, ?, ?, ?)",
        (user_id, event_type, item_id,
         json.dumps(context) if context else None, _now()),
    )
    conn.commit()


def get_suggestions(conn: sqlite3.Connection, user_id: str) -> dict | None:
    row = conn.execute("SELECT key, payload, computed_at FROM user_suggestions WHERE user_id = ?", (user_id,)).fetchone()
    return dict(row) if row else None


def put_suggestions(conn: sqlite3.Connection, user_id: str, key: str, payload: str, computed_at: str) -> None:
    conn.execute("INSERT INTO user_suggestions (user_id, key, payload, computed_at) VALUES (?, ?, ?, ?)"
                 " ON CONFLICT(user_id) DO UPDATE SET key = excluded.key, payload = excluded.payload,"
                 " computed_at = excluded.computed_at", (user_id, key, payload, computed_at))
    conn.commit()


# ── Email preferences ──────────────────────────────────────────────────────
# One set per user for the subscription emails (the layout, where the links go — our licitación page
# or PLACSP — which facts each licitación shows, whether the search criteria go along), and under
# "saved" the same, bar the criteria, for the saved-licitaciones alert. A user who never set the
# alert's own format gets the subscriptions' one.

EMAIL_LAYOUTS = ("compact", "detailed")
EMAIL_LINKS = ("app", "placsp")
EMAIL_FIELDS = ("status", "type", "authority", "amount", "deadline", "place", "procedure", "award")
SAVED_PREF_KEYS = ("layout", "links", "fields")
DEFAULT_EMAIL_PREFS = {"layout": "compact", "links": "app",
                       "fields": ["status", "authority", "amount", "deadline", "award"], "criteria": False}
DEFAULT_EMAIL_PREFS["saved"] = {k: DEFAULT_EMAIL_PREFS[k] for k in SAVED_PREF_KEYS}


def check_email_prefs(p: dict, _saved: bool = False) -> dict:
    """The valid subset of *p*; raises ValueError."""
    if not isinstance(p, dict):
        raise ValueError("email prefs must be an object")
    out = {}
    if "layout" in p:
        if p["layout"] not in EMAIL_LAYOUTS:
            raise ValueError(f"layout must be one of {EMAIL_LAYOUTS}")
        out["layout"] = p["layout"]
    if "links" in p:
        if p["links"] not in EMAIL_LINKS:
            raise ValueError(f"links must be one of {EMAIL_LINKS}")
        out["links"] = p["links"]
    if "fields" in p:
        if not isinstance(p["fields"], list) or any(f not in EMAIL_FIELDS for f in p["fields"]):
            raise ValueError(f"fields must be a list of {EMAIL_FIELDS}")
        out["fields"] = [f for f in EMAIL_FIELDS if f in p["fields"]]
    if _saved:
        return out
    if "criteria" in p:
        out["criteria"] = bool(p["criteria"])
    if "saved" in p:
        out["saved"] = check_email_prefs(p["saved"], _saved=True)
    return out


def merge_email_prefs(base: dict, patch: dict) -> dict:
    """*base* (whole prefs) changed by *patch* (checked); "saved" merges key by key."""
    out = {**base, **{k: v for k, v in patch.items() if k != "saved"}}
    saved = base.get("saved") or {k: base[k] for k in SAVED_PREF_KEYS if k in base}
    out["saved"] = {**saved, **patch.get("saved", {})}
    return out


def saved_email_prefs(prefs: dict) -> dict:
    """The flat prefs the saved-licitaciones alert is drawn with (no "saved", no criteria)."""
    if "saved" not in prefs:
        return prefs
    return {**{k: v for k, v in prefs.items() if k != "saved"}, **prefs["saved"], "criteria": False}


def email_prefs_of(raw: str | None) -> dict:
    try:
        stored = check_email_prefs(json.loads(raw or "{}"))
    except (ValueError, TypeError):
        stored = {}
    flat = {**{k: v for k, v in DEFAULT_EMAIL_PREFS.items() if k != "saved"}, **{k: v for k, v in stored.items() if k != "saved"}}
    return merge_email_prefs(flat, {"saved": stored.get("saved", {})})


def get_email_prefs(conn: sqlite3.Connection, user_id: str) -> dict:
    row = conn.execute("SELECT email_prefs_json FROM users WHERE user_id = ?", (user_id,)).fetchone()
    return email_prefs_of(row["email_prefs_json"] if row else None)


def set_email_prefs(conn: sqlite3.Connection, user_id: str, patch: dict) -> dict:
    prefs = merge_email_prefs(get_email_prefs(conn, user_id), check_email_prefs(patch))
    conn.execute("UPDATE users SET email_prefs_json = ? WHERE user_id = ?", (json.dumps(prefs), user_id))
    conn.commit()
    return prefs


# ── Saved alerts ───────────────────────────────────────────────────────────

ALERT_CHANGES = ("status", "deadline", "award", "amount")
# "instant": an email at the first scheduler pass that finds a change (or a close to remind of);
# "daily"/"weekly": the changes gathered into one email at the hour (and weekday) set.
ALERT_FREQUENCIES = ("off", "instant", "daily", "weekly")
ALERT_SETTINGS = ("frequency", "weekday", "month_day", "hour", "changes", "remind_days")


def _alert_row(row) -> dict:
    d = dict(row)
    d["changes"] = json.loads(d.pop("changes_json"))
    return d


def get_saved_alert(conn: sqlite3.Connection, user_id: str) -> dict:
    """The user's saved alert; when they never set one, the defaults (off, not stored)."""
    row = conn.execute("SELECT * FROM saved_alerts WHERE user_id = ?", (user_id,)).fetchone()
    if row:
        return _alert_row(row)
    return {"user_id": user_id, "frequency": "off", "weekday": 0, "month_day": 1, "hour": 8,
            "changes": list(ALERT_CHANGES), "remind_days": 3, "created_at": None, "updated_at": None,
            "last_sent_at": None, "last_run_at": None}


def check_saved_alert(settings: dict) -> dict:
    """The valid columns of *settings* for saved_alerts; raises ValueError."""
    sched = {k: v for k, v in settings.items() if k in ("weekday", "month_day", "hour")}
    out = check_search_settings(sched)
    if "frequency" in settings:
        if settings["frequency"] not in ALERT_FREQUENCIES:
            raise ValueError(f"frequency must be one of {ALERT_FREQUENCIES}")
        out["frequency"] = settings["frequency"]
    if "changes" in settings:
        ch = settings["changes"]
        if not isinstance(ch, list) or any(c not in ALERT_CHANGES for c in ch):
            raise ValueError(f"changes must be a list of {ALERT_CHANGES}")
        out["changes_json"] = json.dumps([c for c in ALERT_CHANGES if c in ch])
    if "remind_days" in settings:
        v = int(settings["remind_days"])
        if not 0 <= v <= 30:
            raise ValueError("remind_days must be in 0..30")
        out["remind_days"] = v
    return out


def set_saved_alert(conn: sqlite3.Connection, user_id: str, settings: dict) -> dict:
    out = check_saved_alert(settings)
    now = _now()
    conn.execute("INSERT OR IGNORE INTO saved_alerts (user_id, created_at, updated_at) VALUES (?, ?, ?)",
                 (user_id, now, now))
    if out:
        conn.execute(f"UPDATE saved_alerts SET {', '.join(f'{k} = ?' for k in out)}, updated_at = ? WHERE user_id = ?",
                     (*out.values(), now, user_id))
    conn.commit()
    return get_saved_alert(conn, user_id)


def active_saved_alerts(conn: sqlite3.Connection) -> list[dict]:
    """Every saved alert that sends email, with its owner's email and email preferences."""
    rows = conn.execute(
        "SELECT a.*, u.email, u.display_name, u.email_prefs_json FROM saved_alerts a JOIN users u USING (user_id)"
        " WHERE a.frequency != 'off' AND u.is_active = 1 AND u.email_notifications = 1").fetchall()
    out = []
    for r in rows:
        d = _alert_row(r)
        d["prefs"] = email_prefs_of(d.pop("email_prefs_json"))
        out.append(d)
    return out


def saved_for_alert(conn: sqlite3.Connection, user_id: str) -> list[dict]:
    """The user's saved licitaciones with the state last reported (else the one saved)."""
    rows = conn.execute(
        "SELECT item_id, syndication_id, title, snapshot_json, seen_json FROM saved_items"
        " WHERE user_id = ? AND removed_at IS NULL ORDER BY saved_at DESC", (user_id,)).fetchall()
    out = []
    for r in rows:
        snap = json.loads(r["snapshot_json"] or "null") or {}
        seen = json.loads(r["seen_json"] or "null")
        out.append({"item_id": r["item_id"], "syndication_id": r["syndication_id"], "title": r["title"],
                    "snapshot": snap, "seen": seen if seen is not None else snap})
    return out


def set_seen(conn: sqlite3.Connection, user_id: str, rows: list[tuple[str, dict, dict]]) -> None:
    """Record (item_id, seen, fresh snapshot) for saved items after an alert run."""
    conn.executemany(
        "UPDATE saved_items SET seen_json = ?, snapshot_json = ? WHERE user_id = ? AND item_id = ?",
        [(json.dumps(seen, ensure_ascii=False), json.dumps(snap, ensure_ascii=False), user_id, i)
         for i, seen, snap in rows])
    conn.commit()


def mark_alert_run(conn: sqlite3.Connection, user_id: str, *, emailed: bool, when: str | None = None) -> None:
    when = when or _now()
    if emailed:
        conn.execute("UPDATE saved_alerts SET last_sent_at = ?, last_run_at = ? WHERE user_id = ?", (when, when, user_id))
    else:
        conn.execute("UPDATE saved_alerts SET last_run_at = ? WHERE user_id = ?", (when, user_id))
    conn.commit()
