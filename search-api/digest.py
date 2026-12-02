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
  PUBLIC_API_URL       public URL the API is reached at (default APP_URL: /api under the UI)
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
    new, _ = split_new(fresh, since)
    return {"items": fresh[: sub["max_results"]], "total": len(fresh), "new_total": len(new), "since": since}


# ── Render ─────────────────────────────────────────────────────────────────
#
# Email HTML is not web HTML: Gmail, Outlook and Apple Mail drop <style> blocks unevenly and
# Outlook lays out with Word, so the digest is nested tables, inline styles, a 600px column,
# system fonts, no images and no scripts. Every value is escaped. A plain-text part goes with it.

MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"]
INK, MUTED, LINE, ACCENT, BG = "#161a23", "#6b7280", "#e5e8f0", "#4f46e5", "#f4f6fb"
FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"


def _money(v) -> str:
    if v in (None, ""):
        return ""
    try:
        return f"{float(v):,.0f}\u00a0€".replace(",", ".")  # no-break space: "€" never wraps alone
    except (TypeError, ValueError):
        return ""


# Status pill colours (background, text): open = green, waiting = amber, done = blue, void = red.
STATUS_COLORS = [("plazo", ("#e8f7ef", "#1a7a4d")), ("previo", ("#e8f7ef", "#1a7a4d")),
                 ("pendiente", ("#fff1e0", "#b45309")), ("adjudicada", ("#e8f0fe", "#1d4ed8")),
                 ("resuelta", ("#e8f0fe", "#1d4ed8")), ("anulada", ("#fdecec", "#b42318")),
                 ("desierta", ("#fdecec", "#b42318"))]


def status_colors(label: str) -> tuple[str, str]:
    low = (label or "").lower()
    return next((c for k, c in STATUS_COLORS if k in low), ("#eef1f6", "#4a5568"))


def _day(iso: str | None) -> str:
    """'2026-12-06…' → '6 dic 2026'."""
    if not iso:
        return ""
    try:
        y, m, d = (int(x) for x in iso[:10].split("-"))
        return f"{d} {MONTHS[m - 1]} {y}"
    except (ValueError, IndexError):
        return iso[:10]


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


def deadline(iso: str | None, today) -> tuple[str, str] | None:
    """(text, colour) for a submission deadline, or None."""
    if not iso:
        return None
    try:
        d = datetime.fromisoformat(iso[:10]).date()
    except ValueError:
        return None
    days = (d - today).days
    if days < 0:
        return f"Plazo cerrado el {_day(iso)}", MUTED
    if days == 0:
        return "Cierra hoy", "#b42318"
    if days <= 7:
        return f"Cierra en {days} día{'s' if days != 1 else ''} · {_day(iso)}", "#b45309"
    return f"Plazo hasta el {_day(iso)}", INK


def split_new(items: list[dict], since: str) -> tuple[list[dict], list[dict]]:
    """(published since the last run, published before and updated since)."""
    new, upd = [], []
    for h in items:
        pub = (h.get("publication_date") or "")[:10]
        (new if not pub or pub >= since else upd).append(h)
    return new, upd


def unsubscribe_token(sub: dict) -> str:
    """A signed, non-expiring token that turns this subscription's emails off (no sign-in)."""
    import auth
    import jwt
    return jwt.encode({"sub": sub["user_id"], "sid": sub["id"], "purpose": "unsubscribe"},
                      auth.SECRET_KEY, algorithm=auth.ALGORITHM)


def read_unsubscribe_token(token: str) -> tuple[str, int] | None:
    import auth
    import jwt
    try:
        p = jwt.decode(token, auth.SECRET_KEY, algorithms=[auth.ALGORITHM])
    except jwt.InvalidTokenError:
        return None
    if p.get("purpose") != "unsubscribe":
        return None
    return p["sub"], int(p["sid"])


def links(sub: dict, app_url: str, api_url: str) -> dict:
    """The URLs an email carries; empty when the public URLs are not configured."""
    app_url, api_url = app_url.rstrip("/"), (api_url or app_url).rstrip("/")
    out = {"open": "", "manage": "", "unsubscribe": ""}
    if app_url:
        out["open"] = f"{app_url}/#/cuenta/suscripciones?abrir={sub['id']}"
        out["manage"] = f"{app_url}/#/cuenta/suscripciones"
    if api_url and sub.get("user_id"):
        out["unsubscribe"] = f"{api_url}/api/unsubscribe?t={unsubscribe_token(sub)}"
    return out


def subject_for(sub: dict, n_new: int, n_upd: int) -> str:
    name = sub["name"]
    if n_new and n_upd:
        return f"{n_new + n_upd} novedades · {name}"
    if n_new:
        return f"{n_new} licitación nueva · {name}" if n_new == 1 else f"{n_new} licitaciones nuevas · {name}"
    if n_upd:
        return f"{n_upd} licitación actualizada · {name}" if n_upd == 1 else f"{n_upd} licitaciones actualizadas · {name}"
    return f"Sin novedades · {name}"


def _esc(s) -> str:
    return html.escape(str(s or ""), quote=True)


def _card_html(h: dict, today) -> str:
    title = h.get("title") or h.get("expediente") or h.get("syndication_id") or "Sin título"
    url = h.get("source_url") or ""
    t = f'<a href="{_esc(url)}" style="color:{ACCENT};text-decoration:none">{_esc(title)}</a>' if url else _esc(title)
    pills = []
    if h.get("status_label"):
        bg, fg = status_colors(h["status_label"])
        pills.append(f'<span style="display:inline-block;background:{bg};color:{fg};font-size:11px;font-weight:700;'
                     f'text-transform:uppercase;letter-spacing:.3px;padding:2px 8px;border-radius:999px">{_esc(h["status_label"])}</span>')
    if h.get("contract_type"):
        pills.append(f'<span style="display:inline-block;background:#eef0fe;color:{ACCENT};font-size:11px;font-weight:700;'
                     f'text-transform:uppercase;letter-spacing:.3px;padding:2px 8px;border-radius:999px">{_esc(h["contract_type"])}</span>')
    dl = deadline(h.get("submission_deadline"), today)
    if dl:
        pills.append(f'<span style="display:inline-block;white-space:nowrap;font-size:12px;font-weight:600;color:{dl[1]}">{_esc(dl[0])}</span>')
    authority = h.get("contracting_authority") or ""
    facts = []
    if _money(h.get("budget_amount")):
        facts.append(f'<b style="color:{INK}">Presupuesto:</b> {_money(h["budget_amount"])}')
    elif _money(h.get("estimated_value")):
        facts.append(f'<b style="color:{INK}">Valor estimado:</b> {_money(h["estimated_value"])}')
    place = h.get("nuts_label") or h.get("city")
    if place:
        facts.append(_esc(place))
    if h.get("procedure"):
        facts.append(_esc(h["procedure"]))
    award = ""
    if h.get("adjudicatario"):
        amt = _money(h.get("awarded_amount"))
        award = (f'<div style="margin-top:6px;font-size:13px;color:#1a7a4d">Adjudicada a <b>{_esc(h["adjudicatario"])}</b>'
                 f'{" por " + amt if amt else ""}</div>')
    return (
        f'<tr><td style="padding:16px 0;border-top:1px solid {LINE}">'
        f'<div style="margin-bottom:6px">{" &nbsp;".join(pills)}</div>'
        f'<div style="font-size:16px;line-height:1.35;font-weight:600">{t}</div>'
        + (f'<div style="font-size:13px;color:{MUTED};margin-top:4px">{_esc(authority)}</div>' if authority else "")
        + (f'<div style="font-size:13px;color:{MUTED};margin-top:4px">{" &nbsp;·&nbsp; ".join(facts)}</div>' if facts else "")
        + award + "</td></tr>")


def _card_text(h: dict, today) -> list[str]:
    title = h.get("title") or h.get("expediente") or h.get("syndication_id") or "Sin título"
    dl = deadline(h.get("submission_deadline"), today)
    meta = [h.get("status_label"), h.get("contracting_authority"),
            _money(h.get("budget_amount")) or _money(h.get("estimated_value")), dl and dl[0]]
    lines = [f"* {title}", "  " + " · ".join(m for m in meta if m)]
    if h.get("adjudicatario"):
        amt = _money(h.get("awarded_amount"))
        lines.append(f"  Adjudicada a {h['adjudicatario']}{' por ' + amt if amt else ''}")
    if h.get("source_url"):
        lines.append(f"  {h['source_url']}")
    return lines


def _section_html(title: str, items: list[dict], today) -> str:
    if not items:
        return ""
    return (f'<tr><td style="padding:22px 0 6px;font-size:12px;font-weight:700;color:{MUTED};'
            f'text-transform:uppercase;letter-spacing:.6px">{_esc(title)} ({len(items)})</td></tr>'
            + "".join(_card_html(h, today) for h in items))


def render(sub: dict, found: dict, app_url: str = "", api_url: str = "",
           now: datetime | None = None) -> tuple[str, str, str]:
    """(subject, plain text, html) of a digest."""
    now = now or datetime.now(timezone.utc)
    today = now.astimezone(TZ).date()
    items, total, since = found["items"], found["total"], found["since"]
    new, upd = split_new(items, since)
    # The counts in the subject cover everything found, not only the items shown.
    n_new = found.get("new_total", len(new))
    subject = subject_for(sub, n_new, total - n_new)
    url = links(sub, app_url, api_url)
    summary = (sub.get("state") or {}).get("summary") or []
    when = schedule_text(sub)
    more = total - len(items)

    # ── plain text
    text = [sub["name"], f"{total} novedad{'es' if total != 1 else ''} desde el {_day(since)} ({when})", ""]
    if summary:
        text += ["Criterios: " + " | ".join(summary), ""]
    for label, group in (("NUEVAS PUBLICACIONES", new), ("ACTUALIZADAS", upd)):
        if group:
            text += [f"{label} ({len(group)})", ""]
            for h in group:
                text += _card_text(h, today) + [""]
    if not items:
        text += ["No hay licitaciones nuevas desde el último envío.", ""]
    if more > 0:
        text.append(f"… y {more} más.")
    if url["open"]:
        text.append(f"Ver todas en el buscador: {url['open']}")
    text += ["", "--", f"Recibes este email porque estás suscrito a «{sub['name']}» ({when})."]
    if url["manage"]:
        text.append(f"Cambiar o pausar: {url['manage']}")
    if url["unsubscribe"]:
        text.append(f"Dejar de recibir este aviso: {url['unsubscribe']}")

    # ── html
    first = items[0] if items else None
    preheader = (f"{first.get('title') or ''} — {first.get('contracting_authority') or ''}"
                 + (f" y {total - 1} más" if total > 1 else "")) if first else "No hay licitaciones nuevas desde el último envío."
    crit = ""
    if summary:
        crit = (f'<tr><td style="padding:14px 16px;background:{BG};border-radius:10px;font-size:12.5px;color:{MUTED};line-height:1.6">'
                + "<br>".join(_esc(s) for s in summary) + "</td></tr>")
    body = (_section_html("Nuevas publicaciones", new, today) + _section_html("Actualizadas", upd, today)) or (
        f'<tr><td style="padding:24px 0;color:{MUTED};font-size:14px;border-top:1px solid {LINE}">'
        'No hay licitaciones nuevas desde el último envío.</td></tr>')
    cta = ""
    if url["open"]:
        label = f"Ver las {total} en el buscador" if more > 0 else "Abrir la búsqueda"
        cta = (f'<tr><td style="padding:24px 0 4px" align="left">'
               + (f'<div style="font-size:13px;color:{MUTED};margin-bottom:12px">… y {more} más que no caben en este email.</div>' if more > 0 else "")
               + f'<a href="{_esc(url["open"])}" style="display:inline-block;background:{ACCENT};color:#ffffff;text-decoration:none;'
               f'font-weight:600;font-size:14px;padding:11px 20px;border-radius:9px">{_esc(label)}</a></td></tr>')
    elif more > 0:
        cta = f'<tr><td style="padding:20px 0 0;font-size:13px;color:{MUTED}">… y {more} más.</td></tr>'
    foot_links = " &nbsp;·&nbsp; ".join(
        f'<a href="{_esc(u)}" style="color:{MUTED};text-decoration:underline">{l}</a>'
        for l, u in (("Cambiar o pausar", url["manage"]), ("Dejar de recibir este aviso", url["unsubscribe"])) if u)
    html_doc = f"""<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">
<title>{_esc(subject)}</title></head>
<body style="margin:0;padding:0;background:{BG};font-family:{FONT};color:{INK}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">{_esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:{BG}"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#ffffff;border-radius:14px;border:1px solid {LINE}">
<tr><td style="height:4px;background:{ACCENT};border-radius:14px 14px 0 0;font-size:0;line-height:0">&nbsp;</td></tr>
<tr><td style="padding:24px 28px 28px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<tr><td style="font-size:11.5px;font-weight:700;color:{ACCENT};text-transform:uppercase;letter-spacing:.8px">Licitaciones PLACSP · Suscripción {_esc(FREQ_LABEL[sub["frequency"]].lower())}</td></tr>
<tr><td style="padding:6px 0 2px;font-size:22px;font-weight:700;letter-spacing:-.3px;line-height:1.3">{_esc(sub["name"])}</td></tr>
<tr><td style="padding-bottom:14px;font-size:14px;color:{MUTED}">{total} novedad{"es" if total != 1 else ""} desde el {_esc(_day(since))}</td></tr>
{crit}
{body}
{cta}
</table></td></tr></table>
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px">
<tr><td style="padding:18px 28px;font-size:12px;line-height:1.6;color:{MUTED}" align="center">
Recibes este email porque estás suscrito a «{_esc(sub["name"])}» ({_esc(when)}).<br>{foot_links}
</td></tr></table>
</td></tr></table></body></html>"""
    return subject, "\n".join(text), html_doc


# ── Send ───────────────────────────────────────────────────────────────────

def smtp_configured() -> bool:
    return bool(os.getenv("SMTP_HOST"))


def send_email(to: str, subject: str, text: str, html_body: str, headers: dict | None = None) -> None:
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
    for k, v in (headers or {}).items():
        msg[k] = v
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
    app = app_url if app_url is not None else os.getenv("APP_URL", "")
    api = os.getenv("PUBLIC_API_URL", "") or app
    subject, text, html_body = render(sub, found, app, api, now)
    headers = {}
    unsub = links(sub, app, api)["unsubscribe"]
    if unsub:  # RFC 8058 one-click unsubscribe: mail clients show their own "Cancelar suscripción"
        headers = {"List-Unsubscribe": f"<{unsub}>", "List-Unsubscribe-Post": "List-Unsubscribe=One-Click"}
    send_fn(sub["email"], subject, text, html_body, headers=headers)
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
