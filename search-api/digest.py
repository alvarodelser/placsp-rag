"""Email digests of saved searches (Suscripciones).

A saved search with a frequency other than 'off' is a subscription: at its slot (daily, weekly on
a weekday, or monthly on a day of the month, at an hour in Europe/Madrid) the scheduler runs the
search over what was updated since the last run, drops the results already emailed, and sends the
rest to the owner. A subscription that finds nothing new sends nothing when `skip_empty` is set.

The scheduler is a thread inside the API (start_scheduler), on when SMTP_HOST is set. Each due
subscription is claimed with a conditional UPDATE, so several workers never send one twice.
`python digest.py` runs one pass by hand (cron, or to try the SMTP settings).

Env:
  SMTP_HOST, SMTP_PORT (587), SMTP_USER, SMTP_PASSWORD, SMTP_FROM (default SMTP_USER)
  SMTP_SECURITY        starttls (default) | ssl | none
  APP_URL              public URL of the search UI, for the links in the email
  DIGEST_SCHEDULER     0 switches the in-API scheduler off
  DIGEST_INTERVAL_SECONDS  how often the scheduler looks for due subscriptions (default 300)
"""

import html
import json
import logging
import os
import smtplib
import threading
import time
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from typing import Callable
from zoneinfo import ZoneInfo

import users

log = logging.getLogger(__name__)

TZ = ZoneInfo("Europe/Madrid")
WEEKDAYS = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"]
FREQ_LABEL = {"off": "Sin emails", "daily": "Diaria", "weekly": "Semanal", "monthly": "Mensual"}
# How far back the first digest looks, when there is no previous run.
FIRST_WINDOW = {"daily": 1, "weekly": 7, "monthly": 31}
# How many candidates a run asks the search for, before dropping those already sent.
POOL = 50


# ── Schedule ───────────────────────────────────────────────────────────────

def _parse(ts: str | None) -> datetime | None:
    return datetime.fromisoformat(ts) if ts else None


def last_slot(sub: dict, now: datetime) -> datetime | None:
    """The latest scheduled moment at or before *now* (aware, UTC), or None when it sends no email."""
    freq = sub["frequency"]
    if freq == "off":
        return None
    local = now.astimezone(TZ)
    at = local.replace(hour=sub["hour"], minute=0, second=0, microsecond=0)
    if freq == "daily":
        slot = at if at <= local else at - timedelta(days=1)
    elif freq == "weekly":
        slot = at - timedelta(days=(local.weekday() - sub["weekday"]) % 7)
        if slot > local:
            slot -= timedelta(days=7)
    elif freq == "monthly":
        slot = at.replace(day=sub["month_day"])
        if slot > local:
            prev = (slot.replace(day=1) - timedelta(days=1))
            slot = prev.replace(day=sub["month_day"], hour=sub["hour"])
    else:
        return None
    return slot.astimezone(timezone.utc)


def next_slot(sub: dict, now: datetime) -> datetime | None:
    """The next scheduled moment after *now* (UTC), for the UI. Slots are at least a day
    apart, so the first day ahead whose latest slot is past *now* holds the next one."""
    if sub["frequency"] == "off":
        return None
    for d in range(1, 33):
        slot = last_slot(sub, now + timedelta(days=d))
        if slot and slot > now:
            return slot
    return None


def is_due(sub: dict, now: datetime) -> bool:
    slot = last_slot(sub, now)
    if slot is None:
        return False
    created = _parse(sub["created_at"])
    if created and created > slot:     # subscribed after this slot: wait for the next one
        return False
    last = _parse(sub.get("last_run_at"))
    return last is None or last < slot


# ── Collect ────────────────────────────────────────────────────────────────

def since_date(sub: dict, now: datetime) -> str:
    """The `updated_from` date for a run: the day of the last run (or the frequency's window
    before the first), so nothing updated in between is missed; repeats are dropped later."""
    last = _parse(sub.get("last_run_at"))
    start = last if last else now - timedelta(days=FIRST_WINDOW.get(sub["frequency"], 7))
    return start.astimezone(TZ).date().isoformat()


def collect(conn, sub: dict, search_fn: Callable[..., dict], now: datetime,
            *, include_sent: bool = False) -> dict:
    """Run the subscription's search over what changed since its last run.
    Returns {"items": [...new results...], "total": int, "since": date}."""
    params = sub["params"]
    flt = json.loads(params.get("filter") or '{"groups": [{}]}')
    since = since_date(sub, now)
    flt["updated_from"] = since
    data = search_fn(filter=json.dumps(flt), terms=params.get("terms"),
                     sort=params.get("sort") or "updated desc", k=POOL)
    hits = data.get("results") or []
    sent = set() if include_sent else users.sent_item_ids(conn, sub["id"])
    fresh = [h for h in hits if (h.get("_id") or h.get("syndication_id")) not in sent]
    return {"items": fresh[: sub["max_results"]], "total": len(fresh), "since": since}


# ── Render ─────────────────────────────────────────────────────────────────

def _money(v) -> str:
    if v in (None, ""):
        return ""
    try:
        return f"{float(v):,.0f} €".replace(",", ".")
    except (TypeError, ValueError):
        return ""


def schedule_text(sub: dict) -> str:
    h = f"{sub['hour']:02d}:00"
    f = sub["frequency"]
    if f == "daily":
        return f"cada día a las {h}"
    if f == "weekly":
        return f"cada {WEEKDAYS[sub['weekday']]} a las {h}"
    if f == "monthly":
        return f"el día {sub['month_day']} de cada mes a las {h}"
    return "sin emails"


def render(sub: dict, found: dict, app_url: str = "") -> tuple[str, str, str]:
    """(subject, plain text, html) of a digest."""
    items, total = found["items"], found["total"]
    name = sub["name"]
    if total:
        noun = "licitación nueva" if total == 1 else "licitaciones nuevas"
        subject = f"{total} {noun} · {name}"
    else:
        subject = f"Sin novedades · {name}"
    link = f"{app_url.rstrip('/')}/#/cuenta/suscripciones" if app_url else ""

    lines = [f"Suscripción «{name}» ({schedule_text(sub)})",
             f"Actualizadas desde el {found['since']}: {total} nueva(s).", ""]
    rows = []
    for h in items:
        title = h.get("title") or h.get("expediente") or h.get("syndication_id") or "Sin título"
        meta = [h.get("contracting_authority"), _money(h.get("budget_amount")),
                h.get("status_label"), h.get("submission_deadline") and f"Plazo: {h['submission_deadline'][:10]}"]
        meta = " · ".join(m for m in meta if m)
        url = h.get("source_url") or ""
        lines += [f"- {title}", f"  {meta}" if meta else "", f"  {url}" if url else ""]
        t = html.escape(title)
        title_html = f'<a href="{html.escape(url)}" style="color:#1d4ed8;text-decoration:none">{t}</a>' if url else t
        rows.append(
            f'<tr><td style="padding:12px 0;border-bottom:1px solid #e5e7eb">'
            f'<div style="font-weight:600;font-size:15px">{title_html}</div>'
            f'<div style="color:#6b7280;font-size:13px;margin-top:4px">{html.escape(meta)}</div></td></tr>')
    if total > len(items):
        lines.append(f"… y {total - len(items)} más.")
    if link:
        lines += ["", f"Gestiona tus suscripciones: {link}"]
    text = "\n".join(l for l in lines if l is not None)

    more = (f'<p style="color:#6b7280">… y {total - len(items)} más. Ábrela en el buscador para verlas todas.</p>'
            if total > len(items) else "")
    footer = (f'<p style="font-size:12px;color:#9ca3af;margin-top:24px">Recibes este email porque estás suscrito a '
              f'«{html.escape(name)}». <a href="{html.escape(link)}" style="color:#6b7280">Gestionar suscripciones</a></p>'
              if link else "")
    body = "".join(rows) or '<tr><td style="padding:12px 0;color:#6b7280">No hay licitaciones nuevas.</td></tr>'
    html_doc = (
        '<!DOCTYPE html><html><body style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;'
        'color:#111827;max-width:640px;margin:0 auto;padding:24px">'
        f'<div style="font-size:12px;color:#6b7280;text-transform:uppercase;letter-spacing:.05em">Licitaciones PLACSP · {html.escape(FREQ_LABEL[sub["frequency"]])}</div>'
        f'<h1 style="font-size:20px;margin:6px 0 4px">{html.escape(name)}</h1>'
        f'<p style="color:#4b5563;margin:0 0 12px">{total} nueva(s) actualizadas desde el {found["since"]}</p>'
        f'<table style="width:100%;border-collapse:collapse">{body}</table>{more}{footer}</body></html>')
    return subject, text, html_doc


# ── Send ───────────────────────────────────────────────────────────────────

def smtp_configured() -> bool:
    return bool(os.getenv("SMTP_HOST"))


def send_email(to: str, subject: str, text: str, html_body: str) -> None:
    """Send one email with the SMTP_* settings. Raises on failure."""
    host = os.getenv("SMTP_HOST")
    if not host:
        raise RuntimeError("SMTP_HOST is not set: email is not configured")
    port = int(os.getenv("SMTP_PORT", "587"))
    security = os.getenv("SMTP_SECURITY", "starttls").lower()
    user, password = os.getenv("SMTP_USER"), os.getenv("SMTP_PASSWORD")
    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = os.getenv("SMTP_FROM") or user or "no-reply@localhost"
    msg["To"] = to
    msg.set_content(text)
    msg.add_alternative(html_body, subtype="html")
    cls = smtplib.SMTP_SSL if security == "ssl" else smtplib.SMTP
    with cls(host, port, timeout=30) as s:
        if security == "starttls":
            s.starttls()
        if user:
            s.login(user, password or "")
        s.send_message(msg)


# ── Run ────────────────────────────────────────────────────────────────────

def _claim(conn, sub: dict, now: datetime) -> bool:
    """Take the subscription for this run; False when another worker already did."""
    cur = conn.execute(
        "UPDATE saved_searches SET last_run_at = ? WHERE id = ? AND "
        "(last_run_at IS ? OR last_run_at = ?)",
        (now.isoformat(), sub["id"], sub.get("last_run_at"), sub.get("last_run_at")))
    conn.commit()
    return cur.rowcount == 1


def deliver(conn, sub: dict, search_fn, send_fn, now: datetime, *, force: bool = False,
            app_url: str | None = None) -> dict:
    """Collect and email one subscription's digest; records what was sent.
    *force* sends even when nothing is new (the "Enviar ahora" button)."""
    found = collect(conn, sub, search_fn, now)
    if not found["items"] and sub["skip_empty"] and not force:
        users.mark_sent(conn, sub["id"], [], emailed=False, when=now.isoformat())
        return {"sent": False, "new": 0}
    subject, text, html_body = render(sub, found, app_url if app_url is not None else os.getenv("APP_URL", ""))
    send_fn(sub["email"], subject, text, html_body)
    ids = [h.get("_id") or h.get("syndication_id") for h in found["items"]]
    users.mark_sent(conn, sub["id"], [i for i in ids if i], emailed=True, when=now.isoformat())
    return {"sent": True, "new": found["total"]}


def run_due(conn, search_fn, send_fn=send_email, now: datetime | None = None) -> list[dict]:
    """One scheduler pass: deliver every due subscription. Returns a line per subscription handled."""
    now = now or datetime.now(timezone.utc)
    done = []
    for sub in users.active_subscriptions(conn):
        if not is_due(sub, now) or not _claim(conn, sub, now):
            continue
        try:
            res = deliver(conn, sub, search_fn, send_fn, now)
        except Exception as e:  # leave it due: the next pass tries again
            log.exception("digest %s failed", sub["id"])
            conn.execute("UPDATE saved_searches SET last_run_at = ? WHERE id = ?",
                         (sub.get("last_run_at"), sub["id"]))
            conn.commit()
            res = {"sent": False, "error": str(e)}
        done.append({"id": sub["id"], **res})
    return done


def start_scheduler(conn_factory, search_fn) -> threading.Thread | None:
    """Start the background scheduler thread, when email is configured."""
    if not smtp_configured() or os.getenv("DIGEST_SCHEDULER", "1").lower() in ("0", "false", "no"):
        log.info("digest scheduler off (SMTP_HOST unset or DIGEST_SCHEDULER=0)")
        return None
    interval = int(os.getenv("DIGEST_INTERVAL_SECONDS", "300"))

    def loop():
        while True:
            try:
                conn = conn_factory()
                try:
                    for line in run_due(conn, search_fn):
                        log.info("digest %s", line)
                finally:
                    conn.close()
            except Exception:
                log.exception("digest pass failed")
            time.sleep(interval)

    t = threading.Thread(target=loop, name="digest-scheduler", daemon=True)
    t.start()
    return t


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    import search_api
    c = search_api._users_conn()
    for line in run_due(c, search_api.run_saved_search):
        print(line)
