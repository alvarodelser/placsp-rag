"""Email digests of saved searches (Suscripciones), and alerts about saved licitaciones.

A saved search with a frequency other than 'off' is a subscription: at its slot (daily, weekly on
a weekday, or monthly on a day of the month, at an hour in Europe/Madrid) the scheduler runs the
search over what was updated since the last run, drops the results already emailed, and sends the
rest to the owner. A subscription that finds nothing new sends nothing when `skip_empty` is set.

The scheduler is a thread inside the API (start_scheduler), on when SMTP_HOST is set. Each due
subscription is claimed with a conditional UPDATE, so several workers never send one twice.
Saved alerts (saved_alerts) work the same way over the user's saved licitaciones: what changed in
each since it was last reported, and the deadlines about to close. How every email looks (layout,
facts shown, where links go) is the user's email preferences (users.get_email_prefs).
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
from urllib.parse import quote
from zoneinfo import ZoneInfo

import users

log = logging.getLogger(__name__)

TZ = ZoneInfo("Europe/Madrid")
WEEKDAYS = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"]
FREQ_LABEL = {"off": "Sin emails", "instant": "Al momento", "daily": "Diaria", "weekly": "Semanal", "monthly": "Mensual"}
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
    if freq == "instant":  # saved alerts only: due at every pass
        return now.astimezone(timezone.utc)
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
    if sub["frequency"] in ("off", "instant"):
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
    if f == "instant":
        return "en cuanto cambian"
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
    """The URLs a subscription email carries; empty when the public URLs are not configured."""
    app_url, api_url = app_url.rstrip("/"), (api_url or app_url).rstrip("/")
    out = {"open": "", "manage": "", "unsubscribe": ""}
    if app_url:
        out["open"] = f"{app_url}/#/cuenta/suscripciones?abrir={sub['id']}"
        out["manage"] = f"{app_url}/#/cuenta/suscripciones"
    if api_url and sub.get("user_id"):
        out["unsubscribe"] = f"{api_url}/api/unsubscribe?t={unsubscribe_token(sub)}"
    return out


def item_url(h: dict, prefs: dict, app_url: str) -> str:
    """Where a licitación's title links to: our licitación page or PLACSP, as the user chose
    (the other one when the chosen one is not available)."""
    app_url = app_url.rstrip("/")
    ours = f"{app_url}/#/licitacion/{quote(str(h['_id']), safe='')}" if app_url and h.get("_id") else ""
    theirs = h.get("source_url") or ""
    return (ours or theirs) if prefs.get("links", "app") == "app" else (theirs or ours)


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


def _title(h: dict) -> str:
    return h.get("title") or h.get("expediente") or h.get("syndication_id") or "Sin título"


def _facts(h: dict, prefs: dict, today, *, with_authority: bool) -> list[tuple[str, str | None]]:
    """The facts the user chose to see, in order, as (text, colour or None)."""
    f = set(prefs.get("fields") or [])
    out = []
    if "status" in f and h.get("status_label"):
        out.append((h["status_label"], status_colors(h["status_label"])[1]))
    if "type" in f and h.get("contract_type"):
        out.append((h["contract_type"], None))
    if with_authority and "authority" in f and h.get("contracting_authority"):
        out.append((h["contracting_authority"], None))
    if "amount" in f:
        amt = _money(h.get("budget_amount")) or _money(h.get("estimated_value"))
        if amt:
            out.append((amt, None))
    if "deadline" in f:
        dl = deadline(h.get("submission_deadline"), today)
        if dl:
            out.append(dl)
    if "place" in f and (h.get("nuts_label") or h.get("city")):
        out.append((h.get("nuts_label") or h.get("city"), None))
    if "procedure" in f and h.get("procedure"):
        out.append((h["procedure"], None))
    return out


def _award(h: dict, prefs: dict) -> str:
    if "award" not in (prefs.get("fields") or []) or not h.get("adjudicatario"):
        return ""
    amt = _money(h.get("awarded_amount"))
    return f"Adjudicada a {h['adjudicatario']}{' por ' + amt if amt else ''}"


def _facts_html(facts) -> str:
    return " &middot; ".join(
        f'<span style="color:{c};font-weight:600">{_esc(t)}</span>' if c and c not in (INK, MUTED) else _esc(t)
        for t, c in facts)


def _item_html(h: dict, prefs: dict, app_url: str, today, *, tag: str = "", extra: str = "") -> str:
    """One licitación: title (linked), then one line of facts (compact) or a few (detailed)."""
    url = item_url(h, prefs, app_url)
    title = _esc(_title(h))
    t = f'<a href="{_esc(url)}" style="color:{ACCENT};text-decoration:none">{title}</a>' if url else title
    detailed = prefs.get("layout") == "detailed"
    facts = _facts(h, prefs, today, with_authority=not detailed)
    award = _award(h, prefs)
    line = f'<div style="font-size:13px;color:{MUTED};margin-top:3px;line-height:1.5">{{}}</div>'
    rows = []
    if detailed and "authority" in (prefs.get("fields") or []) and h.get("contracting_authority"):
        rows.append(line.format(_esc(h["contracting_authority"])))
    if tag or facts:
        lead = f'<span style="color:{ACCENT};font-weight:600">{_esc(tag)}</span>' if tag else ""
        rows.append(line.format(" &middot; ".join(x for x in (lead, _facts_html(facts)) if x)))
    if award:
        rows.append(f'<div style="font-size:13px;color:#1a7a4d;margin-top:3px">{_esc(award)}</div>')
    pad = "14px" if detailed else "11px"
    return (f'<tr><td style="padding:{pad} 0;border-top:1px solid {LINE}">'
            f'<div style="font-size:{15 if detailed else 14.5}px;line-height:1.35;font-weight:600">{t}</div>'
            + extra + "".join(rows) + "</td></tr>")


def _item_text(h: dict, prefs: dict, app_url: str, today, *, tag: str = "", extra: list[str] = ()) -> list[str]:
    facts = [t for t, _ in _facts(h, prefs, today, with_authority=True)]
    lines = [f"* {_title(h)}", *extra]
    meta = " · ".join(([tag] if tag else []) + facts)
    if meta:
        lines.append("  " + meta)
    if _award(h, prefs):
        lines.append("  " + _award(h, prefs))
    url = item_url(h, prefs, app_url)
    if url:
        lines.append(f"  {url}")
    return lines


def _plural(n: int, one: str, many: str) -> str:
    return f"{n} {one if n == 1 else many}"


def _shell(subject: str, preheader: str, head: str, body: str, foot: str) -> str:
    """The frame every email shares: a 600px white card on a light background, a footer under it."""
    return f"""<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">
<title>{_esc(subject)}</title></head>
<body style="margin:0;padding:0;background:{BG};font-family:{FONT};color:{INK}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">{_esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:{BG}"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#ffffff;border-radius:12px;border:1px solid {LINE}">
<tr><td style="padding:22px 26px 24px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<tr><td style="font-size:12px;color:{MUTED}">Licitaciones PLACSP</td></tr>
{head}
{body}
</table></td></tr></table>
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px">
<tr><td style="padding:16px 26px;font-size:12px;line-height:1.6;color:{MUTED}" align="center">{foot}</td></tr></table>
</td></tr></table></body></html>"""


def _head(title: str, line: str) -> str:
    return (f'<tr><td style="padding:4px 0 2px;font-size:20px;font-weight:700;letter-spacing:-.2px;line-height:1.3">{_esc(title)}</td></tr>'
            f'<tr><td style="padding-bottom:12px;font-size:14px;color:{MUTED}">{_esc(line)}</td></tr>')


def _foot(why: str, url_pairs) -> str:
    links_html = " &nbsp;&middot;&nbsp; ".join(
        f'<a href="{_esc(u)}" style="color:{MUTED};text-decoration:underline">{_esc(l)}</a>' for l, u in url_pairs if u)
    return _esc(why) + (f"<br>{links_html}" if links_html else "")


def render(sub: dict, found: dict, app_url: str = "", api_url: str = "",
           now: datetime | None = None, prefs: dict | None = None) -> tuple[str, str, str]:
    """(subject, plain text, html) of a subscription digest, laid out as *prefs* says."""
    prefs = {**users.DEFAULT_EMAIL_PREFS, **(prefs or sub.get("prefs") or {})}
    now = now or datetime.now(timezone.utc)
    today = now.astimezone(TZ).date()
    items, total, since = found["items"], found["total"], found["since"]
    new, upd = split_new(items, since)
    # The counts cover everything found, not only the items shown.
    n_new = found.get("new_total", len(new))
    n_upd = total - n_new
    subject = subject_for(sub, n_new, n_upd)
    url = links(sub, app_url, api_url)
    summary = ((sub.get("state") or {}).get("summary") or []) if prefs.get("criteria") else []
    when = schedule_text(sub)
    more = total - len(items)
    counts = " · ".join(x for x in (n_new and _plural(n_new, "nueva", "nuevas"),
                                    n_upd and _plural(n_upd, "actualizada", "actualizadas")) if x)
    line = f"{counts} desde el {_day(since)}" if counts else f"Nada nuevo desde el {_day(since)}"
    ordered = [(h, "") for h in new] + [(h, "Actualizada") for h in upd]

    # ── plain text
    text = [sub["name"], line, ""]
    if summary:
        text += ["Criterios: " + " | ".join(summary), ""]
    for h, tag in ordered:
        text += _item_text(h, prefs, app_url, today, tag=tag) + [""]
    if more > 0:
        text.append(f"… y {more} más.")
    if url["open"]:
        text.append(f"Ver en el buscador: {url['open']}")
    text += ["", "--", f"Suscripción «{sub['name']}», {when}."]
    if url["manage"]:
        text.append(f"Cambiar o pausar: {url['manage']}")
    if url["unsubscribe"]:
        text.append(f"Darse de baja: {url['unsubscribe']}")

    # ── html
    first = items[0] if items else None
    preheader = (f"{_title(first)} — {first.get('contracting_authority') or ''}"
                 + (f" y {total - 1} más" if total > 1 else "")) if first else line
    crit = ""
    if summary:
        crit = (f'<tr><td style="padding:0 0 12px;font-size:12.5px;color:{MUTED};line-height:1.6">'
                + "<br>".join(_esc(x) for x in summary) + "</td></tr>")
    body = "".join(_item_html(h, prefs, app_url, today, tag=tag) for h, tag in ordered)
    cta = ""
    if url["open"] or more > 0:
        label = f"Ver las {total} en el buscador" if more > 0 else "Abrir la búsqueda"
        link = (f'<a href="{_esc(url["open"])}" style="color:{ACCENT};font-weight:600;text-decoration:none">{_esc(label)} &rarr;</a>'
                if url["open"] else f"… y {more} más.")
        cta = f'<tr><td style="padding:16px 0 0;border-top:1px solid {LINE};font-size:14px">{link}</td></tr>'
    foot = _foot(f"Suscripción «{sub['name']}», {when}.",
                 (("Cambiar o pausar", url["manage"]), ("Darse de baja", url["unsubscribe"])))
    return subject, "\n".join(text), _shell(subject, preheader, _head(sub["name"], line), crit + body + cta, foot)


# ── Saved alerts ───────────────────────────────────────────────────────────
#
# A user's saved licitaciones are looked up again at their alert's slot; what changed since they
# were last reported (the save itself, the first time) and the deadlines about to close are
# emailed. The state reported is kept per item (saved_items.seen_json), so a change is told once.

# What each kind of change compares, and how a field is named in the email.
TRACK = {"status": ("status_label", "result_label"), "deadline": ("submission_deadline",),
         "award": ("adjudicatario", "awarded_amount"), "amount": ("budget_amount", "estimated_value")}
FIELD_LABEL = {"status_label": "Estado", "result_label": "Resultado", "submission_deadline": "Plazo",
               "adjudicatario": "Adjudicataria", "awarded_amount": "Importe adjudicado",
               "budget_amount": "Presupuesto", "estimated_value": "Valor estimado"}
MONEY_KEYS = {"budget_amount", "estimated_value", "awarded_amount"}
# What a saved licitación keeps of the document (as search-ui/src/AuthContext.jsx SNAPSHOT_FIELDS).
SNAPSHOT_FIELDS = ["expediente", "contracting_authority", "org_top_level", "contract_type", "procedure",
                   "status_label", "result_label", "budget_amount", "estimated_value", "awarded_amount", "cpv",
                   "adjudicatario", "nuts_label", "city", "publication_date", "submission_deadline", "source_url"]


def snapshot_of(doc: dict) -> dict:
    return {k: doc[k] for k in SNAPSHOT_FIELDS if doc.get(k) not in (None, "", [])}


def _norm(key: str, v):
    if v in (None, "", []):
        return None
    if key == "submission_deadline":
        return str(v)[:10]
    if key in MONEY_KEYS:
        try:
            return round(float(v), 2)
        except (TypeError, ValueError):
            return str(v)
    return str(v).strip()


def _show(key: str, v) -> str:
    if v in (None, "", []):
        return "—"
    if key == "submission_deadline":
        return _day(str(v))
    if key in MONEY_KEYS:
        return _money(v) or str(v)
    return str(v)


def changes(before: dict, after: dict, kinds) -> list[dict]:
    """What changed from *before* to *after* among the *kinds* of change watched. A field the
    document no longer has is not a change (the index may simply lack it)."""
    out = []
    for kind in kinds:
        for k in TRACK.get(kind, ()):
            b, a = _norm(k, before.get(k)), _norm(k, after.get(k))
            if a is not None and a != b:
                out.append({"field": k, "label": FIELD_LABEL[k], "before": _show(k, before.get(k)), "after": _show(k, after.get(k))})
    return out


def collect_saved(conn, alert: dict, fetch_fn: Callable[[list[str]], dict], now: datetime) -> dict:
    """The saved licitaciones with changes, those closing soon, and the state to record for each."""
    today = now.astimezone(TZ).date()
    items = users.saved_for_alert(conn, alert["user_id"])
    ids = [i["item_id"] for i in items]
    docs: dict = {}
    for at in range(0, len(ids), 100):
        docs.update(fetch_fn(ids[at:at + 100]) or {})
    changed, closing, updates = [], [], []
    for it in items:
        doc = docs.get(it["item_id"])
        if not doc:
            continue
        base = it["seen"] or {}
        ch = changes(base, doc, alert.get("changes") or users.ALERT_CHANGES)
        dl = (doc.get("submission_deadline") or "")[:10]
        soon = False
        if alert.get("remind_days") and dl and base.get("_reminded") != dl:
            try:
                soon = 0 <= (datetime.fromisoformat(dl).date() - today).days <= alert["remind_days"]
            except ValueError:
                pass
        entry = {**doc, "_id": it["item_id"], "title": doc.get("title") or it["title"], "changes": ch}
        if ch:
            changed.append(entry)
        elif soon:
            closing.append(entry)
        seen = snapshot_of(doc)
        if dl and (soon or base.get("_reminded") == dl):
            seen["_reminded"] = dl
        updates.append((it["item_id"], seen, snapshot_of(doc)))
    return {"changed": changed, "closing": closing, "updates": updates, "checked": len(docs)}


def saved_links(alert: dict, app_url: str, api_url: str) -> dict:
    app_url, api_url = app_url.rstrip("/"), (api_url or app_url).rstrip("/")
    return {"manage": f"{app_url}/#/cuenta/guardadas" if app_url else "",
            "unsubscribe": f"{api_url}/api/unsubscribe?t={unsubscribe_token({'user_id': alert['user_id'], 'id': 0})}"
            if api_url and alert.get("user_id") else ""}


def saved_subject(found: dict) -> str:
    ch, cl = found["changed"], found["closing"]
    if ch and cl:
        return f"{_plural(len(ch), 'cambio', 'cambios')} y {_plural(len(cl), 'cierre próximo', 'cierres próximos')} · Licitaciones guardadas"
    if len(ch) == 1:
        return f"Cambios en «{_title(ch[0])[:60]}»"
    if ch:
        return f"Cambios en {len(ch)} licitaciones guardadas"
    if len(cl) == 1:
        return f"Cierra pronto: «{_title(cl[0])[:60]}»"
    if cl:
        return f"{len(cl)} licitaciones guardadas cierran pronto"
    return "Sin cambios en tus licitaciones guardadas"


def render_saved(alert: dict, found: dict, app_url: str = "", api_url: str = "",
                 now: datetime | None = None, prefs: dict | None = None) -> tuple[str, str, str]:
    """(subject, plain text, html) of a saved alert, in the alert's own format (prefs["saved"])."""
    prefs = {**users.saved_email_prefs(users.DEFAULT_EMAIL_PREFS), **users.saved_email_prefs(prefs or alert.get("prefs") or {})}
    now = now or datetime.now(timezone.utc)
    today = now.astimezone(TZ).date()
    subject = saved_subject(found)
    url = saved_links(alert, app_url, api_url)
    ch, cl = found["changed"], found["closing"]
    line = " · ".join(x for x in (ch and _plural(len(ch), "con cambios", "con cambios"),
                                  cl and _plural(len(cl), "cierra pronto", "cierran pronto")) if x) or "Sin cambios desde el último aviso"
    when = schedule_text(alert)

    def change_html(c):
        return (f'<div style="font-size:13px;margin-top:3px;line-height:1.5">{_esc(c["label"])}: '
                f'<span style="color:{MUTED};text-decoration:line-through">{_esc(c["before"])}</span> &rarr; '
                f'<b>{_esc(c["after"])}</b></div>')

    def without(fields):  # the facts a change or a reminder already tells
        return {**prefs, "fields": [f for f in prefs.get("fields") or [] if f not in fields]}

    def told(h):  # the facts of the fields that changed
        kinds = {"status_label": "status", "result_label": "status", "adjudicatario": "award", "awarded_amount": "award",
                 "submission_deadline": "deadline", "budget_amount": "amount", "estimated_value": "amount"}
        return without({kinds[c["field"]] for c in h["changes"]})

    def closes(h):
        dl = deadline(h.get("submission_deadline"), today)
        return dl[0] if dl else "Cierra pronto"

    body = "".join(_item_html(h, told(h), app_url, today, extra="".join(change_html(c) for c in h["changes"])) for h in ch)
    body += "".join(_item_html(h, without({"deadline"}), app_url, today, tag=closes(h)) for h in cl)
    if not body:
        body = f'<tr><td style="padding:14px 0;border-top:1px solid {LINE};font-size:14px;color:{MUTED}">Ninguna de tus licitaciones guardadas ha cambiado.</td></tr>'
    text = ["Tus licitaciones guardadas", line, ""]
    for h in ch:
        text += _item_text(h, told(h), app_url, today, extra=[f"  {c['label']}: {c['before']} → {c['after']}" for c in h["changes"]]) + [""]
    for h in cl:
        text += _item_text(h, without({"deadline"}), app_url, today, tag=closes(h)) + [""]
    text += ["--", f"Avisos de tus licitaciones guardadas, {when}."]
    if url["manage"]:
        text.append(f"Cambiar o pausar: {url['manage']}")
    if url["unsubscribe"]:
        text.append(f"Darse de baja: {url['unsubscribe']}")
    foot = _foot(f"Avisos de tus licitaciones guardadas, {when}.",
                 (("Cambiar o pausar", url["manage"]), ("Darse de baja", url["unsubscribe"])))
    pre = _title((ch or cl)[0]) if (ch or cl) else line
    return subject, "\n".join(text), _shell(subject, pre, _head("Tus licitaciones guardadas", line), body, foot)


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
    prefs = sub.get("prefs") or (users.get_email_prefs(conn, sub["user_id"]) if sub.get("user_id") else None)
    subject, text, html_body = render(sub, found, app, api, now, prefs)
    headers = {}
    unsub = links(sub, app, api)["unsubscribe"]
    if unsub:  # RFC 8058 one-click unsubscribe: mail clients show their own "Cancelar suscripción"
        headers = {"List-Unsubscribe": f"<{unsub}>", "List-Unsubscribe-Post": "List-Unsubscribe=One-Click"}
    send_fn(sub["email"], subject, text, html_body, headers=headers)
    ids = [h.get("_id") or h.get("syndication_id") for h in found["items"]]
    users.mark_sent(conn, sub["id"], [i for i in ids if i], emailed=True, when=now.isoformat())
    return {"sent": True, "new": found["total"]}


def _claim_alert(conn, alert: dict, now: datetime) -> bool:
    cur = conn.execute(
        "UPDATE saved_alerts SET last_run_at = ? WHERE user_id = ? AND (last_run_at IS ? OR last_run_at = ?)",
        (now.isoformat(), alert["user_id"], alert.get("last_run_at"), alert.get("last_run_at")))
    conn.commit()
    return cur.rowcount == 1


def deliver_saved(conn, alert: dict, fetch_fn, send_fn, now: datetime, *, force: bool = False,
                  app_url: str | None = None) -> dict:
    """Check and email one user's saved licitaciones; records the state reported.
    *force* sends even when nothing changed (the "Enviar ahora" button)."""
    found = collect_saved(conn, alert, fetch_fn, now)
    n = len(found["changed"]) + len(found["closing"])
    if not n and not force:
        users.set_seen(conn, alert["user_id"], found["updates"])
        users.mark_alert_run(conn, alert["user_id"], emailed=False, when=now.isoformat())
        return {"sent": False, "changes": 0}
    app = app_url if app_url is not None else os.getenv("APP_URL", "")
    api = os.getenv("PUBLIC_API_URL", "") or app
    prefs = alert.get("prefs") or users.get_email_prefs(conn, alert["user_id"])
    subject, text, html_body = render_saved(alert, found, app, api, now, prefs)
    unsub = saved_links(alert, app, api)["unsubscribe"]
    headers = {"List-Unsubscribe": f"<{unsub}>", "List-Unsubscribe-Post": "List-Unsubscribe=One-Click"} if unsub else {}
    send_fn(alert["email"], subject, text, html_body, headers=headers)
    users.set_seen(conn, alert["user_id"], found["updates"])
    users.mark_alert_run(conn, alert["user_id"], emailed=True, when=now.isoformat())
    return {"sent": True, "changes": n}


def run_due(conn, search_fn, send_fn=send_email, now: datetime | None = None,
            fetch_fn: Callable[[list[str]], dict] | None = None) -> list[dict]:
    """One scheduler pass: deliver every due subscription, and every due saved alert when *fetch_fn*
    (ids → documents) is given. Returns a line per subscription or alert handled."""
    now = now or datetime.now(timezone.utc)
    done = []
    if fetch_fn is not None:
        for alert in users.active_saved_alerts(conn):
            if not is_due(alert, now) or not _claim_alert(conn, alert, now):
                continue
            try:
                res = deliver_saved(conn, alert, fetch_fn, send_fn, now)
            except Exception as e:  # leave it due: the next pass tries again
                log.exception("saved alert %s failed", alert["user_id"])
                conn.execute("UPDATE saved_alerts SET last_run_at = ? WHERE user_id = ?",
                             (alert.get("last_run_at"), alert["user_id"]))
                conn.commit()
                res = {"sent": False, "error": str(e)}
            done.append({"saved_alert": alert["user_id"], **res})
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


def start_scheduler(conn_factory, search_fn, fetch_fn=None) -> threading.Thread | None:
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
                    for line in run_due(conn, search_fn, fetch_fn=fetch_fn):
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
    for line in run_due(c, search_api.run_saved_search, fetch_fn=search_api._by_id):
        print(line)
