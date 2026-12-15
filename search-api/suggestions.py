"""Search suggestions for one user, from the company they work for.

The company is the one whose CIF the user gave (at sign-up, or later in their profile): source "profile". Without a
CIF, the generic set.

What it searches, from what the company has won (Neo4j: WON → Lot → Cpv, Contract titles, Nuts): rules first
(its most frequent CPV classes, the phrases that repeat in its titles, the province where it wins most), then, when
NL_OLLAMA_URL is set, the model (nl_filter's) rewrites them as the searches a bidder would type. With nothing
found, a generic set. Computing never blocks a request: `get(…)` answers from the cache or with the generic set and
`status: "pending"` while a background job fills the cache (users DB, table user_suggestions).

suggest_labels.json holds the CPV class names and the Spanish NUTS names, taken from search-ui/src/codelists:
    python suggestions.py --labels ../search-ui/src/codelists
"""
from __future__ import annotations

import json
import logging
import os
import re
import threading
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

import httpx

log = logging.getLogger("suggestions")

MAX_AGE_S = 30 * 24 * 3600          # a company's profile changes slowly
FAILED_RETRY_S = 6 * 3600           # an empty result (graph down, model off) is retried sooner
N_SEARCHES = 5
N_EXAMPLES = 4

GENERIC = {
    "searches": [
        {"text": "servicios de limpieza de edificios", "why": None},
        {"text": "mantenimiento de instalaciones", "why": None},
        {"text": "suministro de material informático", "why": None},
        {"text": "obras de urbanización", "why": None},
        {"text": "servicios de consultoría", "why": None},
    ],
    "filter_examples": [
        "obras en plazo en Madrid de más de un millón",
        "servicios de limpieza publicados este mes",
        "suministros adjudicados el año pasado en Andalucía",
        "licitaciones abiertas de mantenimiento de ascensores",
    ],
}

STOP = set("""a al ante bajo con contra de del desde durante e el en entre hacia hasta la las lo los mediante o
para por según sin so sobre su sus tras u un una unas uno unos y que se lote lotes n nº num expediente exp
contrato contratos contratación servicio servicios suministro suministros obra obras prestación
municipal municipales ayuntamiento año años 2018 2019 2020 2021 2022 2023 2024 2025 2026""".split())

_labels = None


def labels() -> dict:
    global _labels
    if _labels is None:
        path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "suggest_labels.json")
        try:
            with open(path, encoding="utf-8") as f:
                _labels = json.load(f)
        except OSError:
            log.warning("suggest_labels.json missing: suggestions without CPV or province names")
            _labels = {"cpv": {}, "nuts": {}}
    return _labels


# ── What it does ──────────────────────────────────────────────────────────────

_FACTS = """
MATCH (c:Company {nif: $nif})-[:WON]->(lo:Lot)<-[:HAS_LOT]-(ct:Contract)
WITH DISTINCT ct, lo ORDER BY ct.publication_date DESC LIMIT 400
OPTIONAL MATCH (lo)-[:CLASSIFIED_AS]->(cp:Cpv)
OPTIONAL MATCH (ct)-[:LOCATED_IN]->(nu:Nuts)
RETURN collect(DISTINCT ct.title) AS titles, collect(cp.code) AS cpvs, collect(nu.code) AS nuts
"""


def facts(session, nif: str) -> dict:
    r = session.run(_FACTS, nif=nif).single()
    if not r:
        return {"titles": [], "cpvs": [], "nuts": []}
    return {"titles": [t for t in r["titles"] if t], "cpvs": [c for c in r["cpvs"] if c], "nuts": [n for n in r["nuts"] if n]}


def _cpv_class(code: str) -> str:
    return (re.sub(r"\D", "", code or "")[:5]).ljust(8, "0")


def cpv_terms(cpvs: list[str], n: int = 3) -> list[tuple[str, int]]:
    """The company's most frequent CPV classes, as search text: «Servicios de limpieza de edificios.» → lower."""
    names = labels()["cpv"]
    out = []
    for code, k in Counter(_cpv_class(c) for c in cpvs).most_common():
        name = names.get(code)
        if not name:
            continue
        text = name.rstrip(". ").strip()
        text = text[0].lower() + text[1:] if text[:2] != text[:2].upper() else text
        if len(text) <= 60:
            out.append((text, k))
        if len(out) >= n:
            break
    return out


def title_phrases(titles: list[str], n: int = 3) -> list[str]:
    """Two- and three-word phrases that repeat across the titles (stopwords at their edges dropped)."""
    counts: Counter = Counter()
    for t in titles:
        words = re.findall(r"[a-záéíóúüñ]+", (t or "").lower())
        seen = set()
        for size in (3, 2):
            for i in range(len(words) - size + 1):
                g = words[i:i + size]
                if g[0] in STOP or g[-1] in STOP or sum(w not in STOP for w in g) < 2 or any(len(w) < 3 and w not in STOP for w in g):
                    continue
                p = " ".join(g)
                if p not in seen:
                    seen.add(p)
                    counts[p] += 1
    out: list[str] = []
    for p, k in counts.most_common():
        if k < 2:
            break
        if any(p in q or q in p for q in out):
            continue
        out.append(p)
        if len(out) >= n:
            break
    return out


def province(nuts: list[str]) -> dict | None:
    """Where the company wins most, at province level (NUTS 3)."""
    prov = Counter(c for c in nuts if c.startswith("ES") and len(c) == 5)
    if not prov:
        return None
    code = prov.most_common(1)[0][0]
    return {"nuts": code, "name": labels()["nuts"].get(code, code)}


def rule_suggestions(f: dict) -> dict:
    cpv = cpv_terms(f["cpvs"])
    phrases = title_phrases(f["titles"])
    prov = province(f["nuts"])
    searches, seen = [], set()
    for text, k in cpv:
        searches.append({"text": text, "why": f"{k} lotes ganados con este CPV"})
    for p in phrases:
        searches.append({"text": p, "why": "Se repite en los títulos de lo que has ganado"})
    searches = [s for s in searches if not (s["text"].lower() in seen or seen.add(s["text"].lower()))][:N_SEARCHES]
    examples = []
    if cpv:
        top = cpv[0][0]
        examples.append(f"{top} en plazo" + (f" en {prov['name']}" if prov else ""))
        examples.append(f"{top} adjudicados el año pasado")
    if phrases:
        examples.append(f"{phrases[0]} de más de 100.000 euros")
    return {"searches": searches, "filter_examples": examples, "province": prov}


# ── For the invite page ───────────────────────────────────────────────────────

_WON = "MATCH (c:Company {nif: $nif}) RETURN c.canonical_name AS name, COUNT { (c)-[:WON]->(:Lot)<-[:HAS_LOT]-(:Contract) } AS won"
_teasers: dict[str, tuple[float, dict | None]] = {}
TEASER_TTL_S = 24 * 3600


def company_teaser(session_factory, nif: str) -> dict | None:
    """What the sign-up page of an invite link shows about the company: {name, contracts_won, sectors, province}.
    Never the CIF. None when the graph does not know it (or is down). Kept for a day."""
    hit = _teasers.get(nif)
    if hit and time.time() - hit[0] < TEASER_TTL_S:
        return hit[1]
    out = None
    try:
        with session_factory() as s:
            r = s.run(_WON, nif=nif).single()
            if r and r["name"]:
                f = facts(s, nif)
                prov = province(f["nuts"])
                out = {"name": r["name"], "contracts_won": r["won"] or 0,
                       "sectors": [t for t, _ in cpv_terms(f["cpvs"], 3)], "province": prov["name"] if prov else None}
    except Exception as e:  # noqa: BLE001 — graph down or not configured: the page goes without it
        log.info("suggestions: teaser unavailable (%s)", type(e).__name__)
        return None
    _teasers[nif] = (time.time(), out)
    return out


# ── The model ─────────────────────────────────────────────────────────────────

_SCHEMA = {
    "type": "object",
    "properties": {
        "searches": {"type": "array", "items": {"type": "object", "properties": {
            "text": {"type": "string"}, "why": {"type": "string"}}, "required": ["text", "why"]}},
        "filter_examples": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["searches", "filter_examples"],
}
_SYSTEM = """Ayudas a una empresa a encontrar licitaciones públicas españolas (PLACSP) que le interesen.
Te doy su nombre y lo que ha ganado. Propón:
- "searches": {n_s} búsquedas cortas (2 a 6 palabras, en minúscula, sin comillas), como las escribiría alguien de la
  empresa en un buscador de licitaciones, sobre lo que hace. "why": por qué, en una frase corta.
- "filter_examples": {n_e} frases para un filtro en lenguaje natural que combinen tema con estado (en plazo,
  adjudicadas), lugar, importe o fecha. Ejemplo: «obras en plazo en Madrid de más de un millón».
No inventes actividades que no aparezcan en los datos. Responde solo con el JSON."""


def ask_model(company: dict, f: dict, rules: dict) -> dict | None:
    import nl_filter
    if not nl_filter.NL_OLLAMA_URL:
        return None
    data = {
        "empresa": company["name"],
        "cpv_frecuentes": [t for t, _ in cpv_terms(f["cpvs"], 6)],
        "titulos_recientes": f["titles"][:25],
        "provincia_principal": (rules.get("province") or {}).get("name"),
    }
    body = {"model": nl_filter.NL_MODEL, "stream": False, "think": False, "format": _SCHEMA,
            "options": {"temperature": 0.2, "num_ctx": 8192},
            "messages": [{"role": "system", "content": _SYSTEM.format(n_s=N_SEARCHES, n_e=N_EXAMPLES)},
                         {"role": "user", "content": json.dumps(data, ensure_ascii=False)}]}
    try:
        r = httpx.post(f"{nl_filter.NL_OLLAMA_URL}/api/chat", json=body, timeout=httpx.Timeout(120, connect=10))
        r.raise_for_status()
        out = json.loads((r.json().get("message") or {}).get("content") or "")
    except (httpx.HTTPError, json.JSONDecodeError, ValueError) as e:
        log.info("suggestions: model unavailable (%s)", type(e).__name__)
        return None
    return clean_model(out)


def clean_model(out) -> dict | None:
    """Keep only well-formed, short items; None when nothing usable came back."""
    if not isinstance(out, dict):
        return None
    searches = []
    for s in out.get("searches") or []:
        if isinstance(s, dict) and isinstance(s.get("text"), str):
            text = " ".join(s["text"].strip(" «»\"'").split())
            if 3 <= len(text) <= 80:
                why = s.get("why") if isinstance(s.get("why"), str) else None
                searches.append({"text": text, "why": (why or "").strip()[:160] or None})
    examples = [" ".join(e.strip(" «»\"'").split()) for e in out.get("filter_examples") or [] if isinstance(e, str)]
    examples = [e for e in examples if 8 <= len(e) <= 120]
    if not searches and not examples:
        return None
    return {"searches": searches[:N_SEARCHES], "filter_examples": examples[:N_EXAMPLES]}


# ── Putting it together ───────────────────────────────────────────────────────

_BY_NIF = "MATCH (c:Company {nif: $nif}) RETURN c.nif AS nif, c.canonical_name AS name"


def user_nif(user: dict) -> str | None:
    return (user.get("company_nif") or "").strip().upper() or None


def compute(user: dict, session_factory=None, ask=ask_model) -> dict:
    """The full answer for `user` (no cache). `session_factory()` gives a Neo4j read session; None: the graph is
    not used."""
    nif = user_nif(user)
    if not nif:
        return generic_answer()
    company, f = {"name": nif, "nif": nif, "source": "profile"}, None
    if session_factory is not None:
        try:
            with session_factory() as s:
                r = s.run(_BY_NIF, nif=nif).single()
                if r and r["name"]:
                    company["name"] = r["name"]
                f = facts(s, nif)
        except Exception as e:  # noqa: BLE001 — graph down or not configured: generic, retried later
            log.info("suggestions: graph unavailable (%s)", type(e).__name__)
    rules = rule_suggestions(f) if f and (f["titles"] or f["cpvs"]) else {"searches": [], "filter_examples": [], "province": None}
    model = ask(company, f, rules) if (f and ask) else None
    searches = (model or {}).get("searches") or []
    searches += [s for s in rules["searches"] if s["text"].lower() not in {x["text"].lower() for x in searches}]
    examples = (model or {}).get("filter_examples") or rules["filter_examples"]
    generic = not searches
    if len(searches) < 3:
        searches += [g for g in GENERIC["searches"] if g["text"] not in {x["text"] for x in searches}]
    if len(examples) < 3:
        examples = examples + [e for e in GENERIC["filter_examples"] if e not in examples]
    return {"status": "ready", "generic": generic, "company": company,
            "searches": searches[:N_SEARCHES], "filter_examples": examples[:N_EXAMPLES],
            "province": rules["province"]}


def generic_answer(status: str = "ready") -> dict:
    return {"status": status, "generic": True, "company": None, "searches": list(GENERIC["searches"]),
            "filter_examples": list(GENERIC["filter_examples"]), "province": None}


def cache_key(user: dict) -> str:
    """What the answer depends on: a change of CIF recomputes it."""
    return f"nif:{user_nif(user)}"


# Background jobs: one per user at a time.
_pool = ThreadPoolExecutor(max_workers=2, thread_name_prefix="suggest")
_running: set[str] = set()
_lock = threading.Lock()


def get(conn_factory, user: dict, *, session_factory=None, ask=ask_model, background=True) -> dict:
    """The cached answer when it is fresh for this user; else the generic set (status "pending") and a job.
    Without a CIF, the generic set at once."""
    import users
    if not user_nif(user):
        return generic_answer()
    key = cache_key(user)
    conn = conn_factory()
    try:
        row = users.get_suggestions(conn, user["user_id"])
    finally:
        conn.close()
    if row and row["key"] == key:
        payload = json.loads(row["payload"])
        age = time.time() - datetime.fromisoformat(row["computed_at"]).timestamp()
        if age < (FAILED_RETRY_S if payload.get("generic") else MAX_AGE_S):
            return payload

    def job():
        try:
            out = compute(user, session_factory, ask)
            c = conn_factory()
            try:
                users.put_suggestions(c, user["user_id"], key, json.dumps(out, ensure_ascii=False),
                                      datetime.now(timezone.utc).isoformat())
            finally:
                c.close()
        except Exception:  # noqa: BLE001
            log.exception("suggestions: job failed")
        finally:
            with _lock:
                _running.discard(user["user_id"])

    if not background:      # tests: compute in place
        with _lock:
            _running.add(user["user_id"])
        job()
        return _read(conn_factory, user)
    with _lock:
        start = user["user_id"] not in _running
        _running.add(user["user_id"])
    if start:
        _pool.submit(job)
    return generic_answer("pending")


def _read(conn_factory, user):
    import users
    conn = conn_factory()
    try:
        row = users.get_suggestions(conn, user["user_id"])
    finally:
        conn.close()
    return json.loads(row["payload"]) if row else generic_answer()


if __name__ == "__main__":
    import sys
    if len(sys.argv) == 3 and sys.argv[1] == "--labels":
        src = sys.argv[2]
        cpv = json.load(open(os.path.join(src, "cpv.json"), encoding="utf-8"))
        nuts = json.load(open(os.path.join(src, "nuts.json"), encoding="utf-8"))
        out = {"cpv": {k: v for k, v in cpv.items() if k[5:8] == "000"},
               "nuts": {k: v for k, v in nuts.items() if k.startswith("ES")}}
        dst = os.path.join(os.path.dirname(os.path.abspath(__file__)), "suggest_labels.json")
        with open(dst, "w", encoding="utf-8") as f:
            json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
        print(f"{dst}: {len(out['cpv'])} CPV classes, {len(out['nuts'])} NUTS")
    else:
        print(__doc__)
