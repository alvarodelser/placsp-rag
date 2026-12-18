"""PLACSP search backend (API only).

Embeds the query with the BGE-M3 vectorizer and runs a vector / hybrid / BM25 search over
the Placsp_licitaciones Weaviate class. The Weaviate API key stays server-side; the React
app (deployed separately) only calls /api/search. CORS is enabled for cross-origin use.

Env:
  VECTORIZER_URL    default http://wiig-embed:8089
  WEAVIATE_URL      default http://localhost:8087
  WEAVIATE_API_KEY  (sent as Authorization: Bearer)
  PLACSP_CLASS      default Placsp_licitaciones
  CORS_ORIGINS      comma-separated allowed origins, default "*"
Run:  uvicorn search_api:app --host 0.0.0.0 --port 8092
"""
import json
import re
import os
from urllib.parse import quote
from html import escape as html_escape
import sqlite3
import subprocess
import logging
import contextvars
from contextlib import asynccontextmanager, contextmanager
from datetime import date, datetime, timezone
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache
import threading
import time

log = logging.getLogger(__name__)

import httpx
from fastapi import Body, Depends, FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse, JSONResponse
from fastapi.security import OAuth2PasswordRequestForm
from pydantic import BaseModel

import auth
import digest
import facets as fac
import filters as filt
import names
import nl_filter
import suggestions
import users
from graph_api import lookup as graph_lookup, read_session as graph_session, router as graph_router
from pilot_api import router as pilot_router

VECTORIZER_URL = os.getenv("VECTORIZER_URL", "http://wiig-embed:8089").rstrip("/")
WEAVIATE_URL = os.getenv("WEAVIATE_URL", "http://localhost:8087").rstrip("/")
WEAVIATE_API_KEY = os.getenv("WEAVIATE_API_KEY", "")
CLASS = os.getenv("PLACSP_CLASS", "Placsp_licitaciones")
CORS_ORIGINS = [o.strip() for o in os.getenv("CORS_ORIGINS", "*").split(",") if o.strip()]


def _resolve_version() -> str:
    """The deployed build: APP_VERSION env (baked in by `make deploy`), else the short
    git commit, else 'unknown'. Resolved once at import; reported by /api/health."""
    v = os.getenv("APP_VERSION")
    if v:
        return v
    try:
        out = subprocess.check_output(
            ["git", "rev-parse", "--short", "HEAD"],
            cwd=os.path.dirname(__file__) or ".", stderr=subprocess.DEVNULL,
        )
        return out.decode().strip() or "unknown"
    except Exception:
        return "unknown"


APP_VERSION = _resolve_version()

FIELDS = [
    "syndication_id", "title", "content", "category", "expediente",
    "contracting_authority", "org_top_level", "contract_type", "procedure",
    "status_label", "result_label", "budget_amount", "estimated_value",
    "awarded_amount", "cpv", "adjudicatario", "nuts_label", "city",
    "publication_date", "award_date", "funding_program", "source_url",
    # codes and dates the re-ranker matches soft criteria against (filters.matches)
    "nuts", "status_code", "result_code", "contract_type_code", "procedure_code",
    "submission_deadline", "updated",
    # ids the result card links to the contracting network with (search-ui/src/red)
    "contracting_authority_id", "adjudicatario_nif",
]

@asynccontextmanager
async def lifespan(_app):
    # Saved-search email digests (digest.py): a background thread, on when SMTP_HOST is set.
    digest.start_scheduler(_users_conn, run_saved_search, _by_id)
    yield


app = FastAPI(title="PLACSP Search API", lifespan=lifespan)

# Invite-only: every /api route needs a signed-in user, except signing in itself and the health
# check (Docker's). Accounts are only for emails in allowed_emails (manage_users.py), checked at
# register, login and refresh, so an email taken off the list loses access within one access
# token (ACCESS_TOKEN_MINUTES). AUTH_REQUIRED=0 opens the API (local development, tests).
OPEN_PATHS = {"/api/health", "/api/auth/login", "/api/auth/register", "/api/auth/refresh", "/api/auth/logout",
              "/api/unsubscribe"}  # the email's unsubscribe link carries its own signed token


@app.middleware("http")
async def require_login(request: Request, call_next):
    path = request.url.path
    if (os.getenv("AUTH_REQUIRED", "1").lower() in ("0", "false", "no") or request.method == "OPTIONS"
            or not path.startswith("/api/") or path in OPEN_PATHS or path.startswith("/api/auth/invite/")):
        return await call_next(request)
    try:
        await auth.get_current_user(request)
    except HTTPException as e:
        return JSONResponse({"detail": e.detail}, status_code=e.status_code)
    return await call_next(request)


# ── Server-Timing: where a request spent its time ─────────────────────────────
# Every outside call (embedding, Weaviate Get, count, aggregate) adds to its request's tally, which
# goes back in a Server-Timing header (the browser's network tab shows it) and, for slow requests,
# to the log: `embed;desc="1x";dur=40.2, wv_get;desc="5x";dur=1830.0, app;dur=1912.4`. A wv_get
# of 5x 1830 ms in parallel means the slowest of the five took about that long.
_timings: contextvars.ContextVar[dict | None] = contextvars.ContextVar("timings", default=None)
_timing_lock = threading.Lock()
SLOW_REQUEST_MS = float(os.getenv("SLOW_REQUEST_MS", "1500"))


@contextmanager
def _timed(name: str):
    t0 = time.perf_counter()
    try:
        yield
    finally:
        acc = _timings.get()
        if acc is not None:
            ms = (time.perf_counter() - t0) * 1000
            with _timing_lock:  # parallel calls add to the same request's tally
                n, total = acc.get(name, (0, 0.0))
                acc[name] = (n + 1, total + ms)


def _concurrently(*calls):
    """Run zero-argument callables in parallel threads and return their results in order. Each
    runs in a copy of the caller's context, so its timings count for the request."""
    if len(calls) == 1:
        return [calls[0]()]
    with ThreadPoolExecutor(max_workers=min(8, len(calls))) as ex:
        futures = [ex.submit(contextvars.copy_context().run, c) for c in calls]
        return [f.result() for f in futures]


@app.middleware("http")
async def server_timing(request: Request, call_next):
    acc: dict = {}
    token = _timings.set(acc)
    t0 = time.perf_counter()
    try:
        response = await call_next(request)
    finally:
        _timings.reset(token)
    total = (time.perf_counter() - t0) * 1000
    parts = [f'{k};desc="{n}x";dur={ms:.1f}' for k, (n, ms) in acc.items()] + [f"app;dur={total:.1f}"]
    response.headers["Server-Timing"] = ", ".join(parts)
    if total >= SLOW_REQUEST_MS and request.url.path.startswith("/api/"):
        log.warning("slow %s %s: %s", request.method, request.url.path, response.headers["Server-Timing"])
    return response


# Added after the login check, so it wraps it: a 401 still carries the CORS headers.
app.add_middleware(
    CORSMiddleware, allow_origins=CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"], allow_headers=["*"],
    expose_headers=["X-Email-Sample", "X-Email-Subject", "X-Email-Total", "X-Email-Since"],
)
app.include_router(graph_router)
app.include_router(pilot_router)  # document pilot, read-only, separate namespace


def _users_conn():
    return users.connect(os.getenv("USERS_DB", "users.db"))


def _wv_headers():
    return {"Authorization": f"Bearer {WEAVIATE_API_KEY}"} if WEAVIATE_API_KEY else {}


def _embed(text: str) -> list[float]:
    with _timed("embed"):
        r = httpx.post(f"{VECTORIZER_URL}/embed", json={"texts": [text], "normalize": True}, timeout=120)
    r.raise_for_status()
    return r.json()["embeddings"][0]


@app.get("/api/health")
def health():
    return {"weaviate": WEAVIATE_URL, "vectorizer": VECTORIZER_URL, "class": CLASS, "version": APP_VERSION}


def flat_filters(
    cpv: list[str] | None = Query(None),
    nuts: list[str] | None = Query(None),
    status: list[str] | None = Query(None),
    result: list[str] | None = Query(None),
    contract_type: list[str] | None = Query(None),
    procedure: list[str] | None = Query(None),
    authority: list[str] | None = Query(None),
    company: list[str] | None = Query(None),
    pub_from: str | None = Query(None),
    pub_to: str | None = Query(None),
    award_from: str | None = Query(None),
    award_to: str | None = Query(None),
    deadline_from: str | None = Query(None),
    deadline_to: str | None = Query(None),
    budget_min: float | None = Query(None),
    budget_max: float | None = Query(None),
    updated_from: str | None = Query(None),
) -> dict:
    """The flat filter query params shared by every search/facet endpoint, as build_where kwargs.
    The facet tabs send one condición's strict criteria this way."""
    return dict(cpv=cpv, nuts=nuts, status=status, result=result,
                contract_type=contract_type, procedure=procedure, authority=authority, company=company,
                pub_from=pub_from, pub_to=pub_to, award_from=award_from, award_to=award_to,
                deadline_from=deadline_from, deadline_to=deadline_to,
                budget_min=budget_min, budget_max=budget_max, updated_from=updated_from)


def _spec(filter_json: str | None, flat: dict) -> dict:
    """The filter expression: the JSON `filter` param when given, else the flat params."""
    try:
        return filt.parse_filter(filter_json) if filter_json else filt.spec_from_flat(**flat)
    except ValueError as e:
        raise HTTPException(422, str(e))


def _terms(terms_json: str | None, q: str | None) -> list[dict]:
    try:
        if terms_json:
            return filt.parse_terms(terms_json)
    except ValueError as e:
        raise HTTPException(422, str(e))
    q = (q or "").strip()
    return [{"text": q, "target": "all"}] if q else []


@lru_cache(maxsize=256)
def _embed_cached(text: str) -> tuple[float, ...]:
    return tuple(_embed(text))


def _term_clause(term: dict, alpha: float) -> str:
    """The GraphQL search argument for one term: hybrid over the whole document, or BM25 over
    the target's properties (company, authority)."""
    props = filt.TERM_TARGETS[term["target"]]
    text = json.dumps(term["text"])
    if props:
        # The spelling-corrected words, and the typed ones too in case the correction is wrong.
        query = term["text"] if not term.get("corrected") else f'{term["corrected"]} {term["text"]}'
        return f"bm25: {{ query: {json.dumps(query)}, properties: {json.dumps(props)} }}"
    try:
        vec = list(_embed_cached(term["text"]))
    except httpx.HTTPError as exc:
        raise HTTPException(502, f"vectorizer error: {exc}")
    return f"hybrid: {{ query: {text}, alpha: {alpha}, vector: {json.dumps(vec)} }}"


def _with_corrections(terms: list[dict]) -> list[dict]:
    """Company and authority terms with their spelling corrected (names.correct) under
    "corrected", when the correction changed something."""
    out = []
    for t in terms:
        if filt.TERM_TARGETS[t["target"]]:
            fixed = names.correct(t["text"], t["target"])
            if fixed != t["text"]:
                t = {**t, "corrected": fixed}
        out.append(t)
    return out


def _get(clause: str | None, where: dict | None, limit: int, offset: int = 0,
         sort: str | None = None, fields: list[str] | None = None) -> tuple[list[dict], list | None]:
    """One Weaviate Get; returns (hits with _id/_score, graphql errors). `fields`: the properties
    to fetch, FIELDS (what a result card shows) by default."""
    args = [clause] if clause else [filt.sort_to_gql(filt.build_sort(sort))]
    if where is not None:
        args.append(filt.where_to_gql(where))
    args += [f"limit: {limit}", f"offset: {offset}"]
    extra = ("_additional { id distance }" if clause.startswith("nearVector") else "_additional { id score }") \
        if clause else "_additional { id }"
    gql = f"{{ Get {{ {CLASS}({', '.join(args)}) {{ {' '.join(fields or FIELDS)} {extra} }} }} }}"
    return _run_get(gql)


def _as_fraction(hits: list[dict], clause: str | None, where, offset: int) -> None:
    """Every `_score` on the scale 0–1 the client shows as a percentage. Hybrid scores already
    are (relative fusion: the best hit 1); a nearVector hit's is its similarity, 1 − distance;
    a BM25 one is relative to the query's best hit, as the ranked path scores terms."""
    if not clause:
        return
    if clause.startswith("nearVector"):
        for h in hits:
            if h.get("_distance") is not None:
                h["_score"] = round(max(0.0, 1 - h["_distance"]), 4)
    elif clause.startswith("bm25"):
        best = hits[0] if offset == 0 and hits else next(iter(_get(clause, where, 1, 0, fields=["title"])[0]), None)
        top = (best or {}).get("_score") or 0.0
        for h in hits:
            if h.get("_score") is not None:
                h["_score"] = round(min(1.0, h["_score"] / top), 4) if top > 0 else 0.0


def _run_get(gql: str) -> tuple[list[dict], list | None]:
    try:
        with _timed("wv_get"):
            r = httpx.post(f"{WEAVIATE_URL}/v1/graphql", json={"query": gql},
                           headers=_wv_headers(), timeout=120)
            r.raise_for_status()
    except httpx.HTTPError as exc:
        raise HTTPException(502, f"weaviate error: {exc}")
    data = r.json()
    hits = ((data.get("data") or {}).get("Get") or {}).get(CLASS) or []
    for h in hits:
        add = h.pop("_additional", {}) or {}
        h["_id"] = add.get("id")
        s = add.get("score")
        h["_score"] = float(s) if s is not None else None
        if add.get("distance") is not None:
            h["_distance"] = float(add["distance"])
    return hits, data.get("errors")


def _by_id(ids: list[str]) -> dict[str, dict]:
    """The result-card fields of these documents, by id (one Get)."""
    if not ids:
        return {}
    where = {"operator": "Or", "operands": [{"path": ["id"], "operator": "Equal", "valueText": i} for i in ids]} \
        if len(ids) > 1 else {"path": ["id"], "operator": "Equal", "valueText": ids[0]}
    gql = (f"{{ Get {{ {CLASS}({filt.where_to_gql(where)}, limit: {len(ids)}) "
           f"{{ {' '.join(FIELDS)} _additional {{ id }} }} }} }}")
    hits, _ = _run_get(gql)
    return {h["_id"]: h for h in hits}


COSINE_BATCH = 200   # ids per nearVector-by-id query


def _semantic(term: dict | None, mode: str = "hybrid") -> bool:
    """A term whose score is its meaning: over the whole document, not a keyword-only search."""
    return bool(term) and not filt.TERM_TARGETS[term["target"]] and mode != "keyword"


def _basis(terms: list[dict], mode: str = "hybrid") -> str | None:
    """What a list's `_score` measures, for the badge's words: "query", cosine to the searched text (every
    term semantic); "keyword", relative to the best hit (some keyword-only term); None without terms.
    Similares are "document": cosine between two licitaciones."""
    if not terms:
        return None
    return "query" if all(_semantic(t, mode) for t in terms) else "keyword"


def _cosines(text: str, ids: list[str]) -> dict[str, float]:
    """The cosine similarity (1 − distance, 0–1) between the text's vector and each document's stored
    one, by id: nearVector restricted to those ids, in batches at once. The absolute score every
    licitación list shows, the same measure as Similares (there document to document)."""
    ids = list(dict.fromkeys(i for i in ids if i))
    if not ids:
        return {}
    try:
        vec = json.dumps(list(_embed_cached(text)))
    except httpx.HTTPError as exc:
        raise HTTPException(502, f"vectorizer error: {exc}")

    def batch(chunk):
        where = {"operator": "Or", "operands": [{"path": ["id"], "operator": "Equal", "valueText": i} for i in chunk]} \
            if len(chunk) > 1 else {"path": ["id"], "operator": "Equal", "valueText": chunk[0]}
        hits, _ = _run_get(f"{{ Get {{ {CLASS}(nearVector: {{ vector: {vec} }}, {filt.where_to_gql(where)}, "
                           f"limit: {len(chunk)}) {{ _additional {{ id distance }} }} }} }}")
        return hits

    chunks = [ids[i:i + COSINE_BATCH] for i in range(0, len(ids), COSINE_BATCH)]
    out = {}
    for hits in _concurrently(*[(lambda c=c: batch(c)) for c in chunks]):
        for h in hits:
            if h.get("_distance") is not None:
                out[h["_id"]] = round(max(0.0, 1.0 - h["_distance"]), 4)
    return out


def _count(where: dict | None) -> int | None:
    """The documents `where` lets through. Through the aggregate cache: paging through results asks
    for the same count again, and the filter screen's live count has usually asked for it already."""
    try:
        return fac.parse_aggregate(_aggregate([fac.agg_total(CLASS, where)]), [], [])["total"]
    except HTTPException:
        return None  # degrade: client uses the page-size heuristic


# How many candidates each (term, where) query contributes when results are re-ranked. Paging
# further than that asks for more (up to Weaviate's QUERY_MAXIMUM_RESULTS, 10000 by default).
RANK_POOL = int(os.getenv("RANK_POOL", "200"))
MAX_RESULTS = int(os.getenv("WEAVIATE_MAX_RESULTS", "10000"))

# What the re-ranker reads of a candidate (filters.matches, the sort): candidates are fetched with
# these only, and the page shown with every result-card field (_by_id).
SCORE_FIELDS = ["cpv", "nuts", "status_code", "result_code", "contract_type_code", "procedure_code",
                "contracting_authority_id", "adjudicatario_nif", "publication_date", "award_date",
                "submission_deadline", "updated", "budget_amount"]

# A ranked search's scored candidates, kept for a few minutes: the next pages of the same search are
# slices of it instead of every candidate query again. The data only changes when the pipeline loads.
RANK_CACHE_TTL = float(os.getenv("RANK_CACHE_TTL", "300"))
RANK_CACHE_MAX = 200
_rank_cache: "OrderedDict[str, tuple[float, dict]]" = OrderedDict()
_rank_lock = threading.Lock()


def _rank_cached(key: str) -> dict | None:
    with _rank_lock:
        hit = _rank_cache.get(key)
        if hit and time.monotonic() - hit[0] < RANK_CACHE_TTL:
            _rank_cache.move_to_end(key)
            return hit[1]
    return None


def _rank_store(key: str, entry: dict) -> None:
    if RANK_CACHE_TTL <= 0:
        return
    with _rank_lock:
        _rank_cache[key] = (time.monotonic(), entry)
        _rank_cache.move_to_end(key)
        while len(_rank_cache) > RANK_CACHE_MAX:
            _rank_cache.popitem(last=False)


def _in_order(hits: list[dict], sort: str | None) -> list[dict]:
    """Hits in build_sort's order, missing values last."""
    s = filt.build_sort(sort)[0]
    field, desc = s["path"][0], s["order"] == "desc"
    have = sorted((h for h in hits if h.get(field) is not None), key=lambda h: h[field], reverse=desc)
    return have + [h for h in hits if h.get(field) is None]


def _rank_candidates(spec: dict, terms: list[dict], alpha: float, sort: str | None, pool: int) -> dict:
    """Every candidate query of a ranked search (see _ranked), in parallel, scored and in order:
    {"ranked": [slim hits with _score/_match], "more": bool, "pool": int, "errors": list}."""
    wheres = [filt.expression_where(spec)]
    soft = filt.soft_keys(spec)
    if soft:
        wheres.append(filt.expression_where(spec, strict=True))
        if len(soft) > 1:
            wheres += [filt.expression_where(spec, enforce=(k,)) for k in soft]
    sort_field = filt.build_sort(sort)[0]["path"][0]
    fields = SCORE_FIELDS + ([sort_field] if sort_field not in SCORE_FIELDS else [])
    # The clauses first (they embed the terms), then every (term, where) query at once.
    jobs = [(ti, term, _term_clause(term, alpha) if term else None, w)
            for ti, term in enumerate(terms or [None]) for w in wheres]
    answers = _concurrently(*[
        (lambda c=clause, w=w: _get(c, w, pool, sort=sort, fields=fields)) for _, _, clause, w in jobs])
    docs: dict[str, dict] = {}
    rel: dict[str, list[float]] = {}
    errors = []
    more = False  # some query filled its pool: there are candidates beyond what was scored
    for (ti, term, _, _), (hits, errs) in zip(jobs, answers):
        if errs:
            errors += errs
        more = more or len(hits) >= pool
        top = max((h["_score"] or 0.0 for h in hits), default=0.0) or 1.0
        for h in hits:
            docs.setdefault(h["_id"], h)
            if term:
                row = rel.setdefault(h["_id"], [0.0] * len(terms))
                row[ti] = max(row[ti], (h["_score"] or 0.0) / top)
    # A semantic term's part is absolute, its cosine to the candidate (as in Similares), for every
    # candidate whichever query brought it; a keyword-only term's stays relative to its best hit.
    sem = [ti for ti, t in enumerate(terms or []) if _semantic(t)]
    if sem and docs:
        cos = _concurrently(*[(lambda t=terms[ti]: _cosines(t["text"], list(docs))) for ti in sem])
        for ti, c in zip(sem, cos):
            for did in docs:
                rel.setdefault(did, [0.0] * len(terms))[ti] = c.get(did, 0.0)
    basis = _basis(terms)
    ranked = []
    for did, h in docs.items():
        m = filt.score_doc(h, spec)
        if m is None:  # retrieved by a strict-only query of a group it now fails: impossible,
            continue   # but never show a document the expression excludes
        mult, gi, failed = m
        parts = rel.get(did, [0.0] * len(terms)) if terms else []
        relevance = sum(parts) / len(parts) if parts else 1.0
        h["_score"] = round(relevance * mult, 4)
        h["_score_basis"] = basis
        h["_match"] = {"group": gi, "groups": filt.met_groups(h, spec), "penalized": failed,
                       "multiplier": round(mult, 4), "terms": [round(p, 4) for p in parts]}
        ranked.append(h)
    if sort:   # an order was chosen: the candidates by it, the score breaking ties
        ranked.sort(key=lambda h: -(h["_score"] or 0.0))
        ranked = _in_order(ranked, sort)
    else:      # by relevance, ties newest first
        ranked = _in_order(ranked, sort)
        ranked.sort(key=lambda h: -(h["_score"] or 0.0))
    return {"ranked": ranked, "more": more, "pool": pool, "errors": errors}


def _ranked(spec: dict, terms: list[dict], alpha: float, sort: str | None,
            k: int, offset: int) -> dict:
    """Re-ranked search, for soft criteria and for several terms.

    Candidates: for every term (or a plain browse when there is none), the top RANK_POOL hits
    of the expression with soft criteria relaxed; when there are soft criteria, also the top
    RANK_POOL that meet all of them, and the top RANK_POOL that meet each one, so documents
    that pass some flexible criteria are never crowded out by better-scored ones that fail
    them. The relaxed candidates are then scored down for what they fail.
    Score of a candidate = mean over terms of (its score for the term / best score for the
    term; 0 when the term did not retrieve it) × product of (1 − penalty) of the soft
    criteria it fails in its best-matching condición. Without terms the relevance part is 1
    and ties keep the chosen sort order. When a `sort` is given the candidates go in its order
    instead, the score only breaking ties (missing values last).
    The scored candidates are cached (RANK_CACHE_TTL): another page of the same search is a
    slice of them, plus one Get for the page's result-card fields."""
    # The pool grows with the page asked for (one page beyond it, to know whether there is a
    # next one), so paging never runs into the first RANK_POOL candidates.
    need = min(MAX_RESULTS, max(RANK_POOL, offset + 2 * k))
    key = json.dumps([spec, terms, alpha, sort], sort_keys=True, default=str)
    entry = _rank_cached(key)
    if entry is not None and entry["more"] and entry["pool"] < need:
        entry = None  # paged past what was scored: a bigger pool
    if entry is None:
        entry = _rank_candidates(spec, terms, alpha, sort, need)
        if not entry["errors"]:
            _rank_store(key, entry)
    else:
        with _timed("rank_cache"):
            pass
    ranked = entry["ranked"]
    page = ranked[offset:offset + k]
    full = _by_id([h["_id"] for h in page])
    results = [{**h, **full.get(h["_id"], {}), "_score": h["_score"], "_score_basis": h["_score_basis"],
                "_match": h["_match"]} for h in page]
    # total: the candidates scored; when a pool was full there are more, so it is a lower bound.
    return {"total": len(ranked), "total_exact": not entry["more"], "page_limit": MAX_RESULTS, "offset": offset,
            "results": results, "ranked": True, "pool": entry["pool"],
            "errors": entry["errors"] or None, "terms": terms}


@app.get("/api/search")
def search(
    q: str | None = Query(None),
    mode: str = Query("hybrid", pattern="^(hybrid|vector|keyword)$"),
    k: int = Query(15, ge=1, le=50),
    offset: int = Query(0, ge=0),
    alpha: float = Query(0.5, ge=0.0, le=1.0),
    sort: str | None = Query(None),
    filter: str | None = Query(None, description="JSON filter expression (see filters.parse_filter)"),
    terms: str | None = Query(None, description='JSON list of {"text", "target": all|company|authority}'),
    flat: dict = Depends(flat_filters),
):
    spec = _spec(filter, flat)
    term_list = _with_corrections(_terms(terms, q))
    where = filt.expression_where(spec)

    # Guard: no query AND no filters -> don't dump the whole index.
    if not term_list and where is None:
        return {"query": None, "mode": "browse", "count": 0, "results": [], "errors": None}

    # Weaviate does not sort a scored query: a term with a chosen order takes the ranked path too,
    # its best candidates in that order.
    if len(term_list) > 1 or filt.has_soft(spec) or (term_list and sort):
        return _ranked(spec, term_list, alpha, sort, k, offset)

    # Fast path: Weaviate filters and pages exactly.
    term = term_list[0] if term_list else None
    if term and term["target"] == "all" and mode != "hybrid":
        if mode == "keyword":
            clause = f"bm25: {{ query: {json.dumps(term['text'])} }}"
        else:
            try:
                clause = f"nearVector: {{ vector: {json.dumps(list(_embed_cached(term['text'])))} }}"
            except httpx.HTTPError as exc:
                raise HTTPException(502, f"vectorizer error: {exc}")
    else:
        clause = _term_clause(term, alpha) if term else None
    # Browsing (no term): the total is the number of contracts the filters let through.
    # A hybrid or vector term over everything ranks all of those same contracts, so that count
    # is the total too ("scope": ordered by relevance, the last ones barely relevant). BM25-only
    # terms (keyword mode, company, authority) match an unknown subset: no total, the client
    # pages while pages come back full. The page and the count are asked for at once.
    kind = "exact" if not term else "scope" if term["target"] == "all" and mode != "keyword" else None
    if kind:
        (hits, errors), total = _concurrently(lambda: _get(clause, where, k, offset, sort), lambda: _count(where))
    else:
        (hits, errors), total = _get(clause, where, k, offset, sort), None
    _as_fraction(hits, clause, where, offset)
    if _semantic(term, mode) and clause.startswith("hybrid"):
        # Ordered by hybrid relevance (words and meaning); the score shown is the meaning, absolute.
        cos = _cosines(term["text"], [h["_id"] for h in hits])
        for h in hits:
            h["_score"] = cos.get(h["_id"], h["_score"])
    if term:
        for h in hits:
            h["_score_basis"] = _basis([term], mode)
    if len(filt.positive_groups(spec)) > 1:  # say which condición each result met
        for h in hits:
            m = filt.score_doc(h, spec)
            if m:
                h["_match"] = {"group": m[1], "groups": filt.met_groups(h, spec),
                               "penalized": [], "multiplier": 1.0, "terms": []}
    # page_limit: Weaviate pages no further than this, whatever the total.
    return {"total": total, "total_kind": kind, "page_limit": MAX_RESULTS,
            "offset": offset, "results": hits, "errors": errors,
            "mode": "browse" if not term else mode, "terms": term_list}


def run_saved_search(*, filter: str, terms: str | None = None, sort: str | None = None,
                     k: int = 50) -> dict:
    """/api/search called from Python (saved-search digests and previews)."""
    return search(q=None, mode="hybrid", k=k, offset=0, alpha=0.5, sort=sort, filter=filter,
                  terms=terms, flat=_no_flat())


# ── A filtro written in words (nl_filter, target "search") ──────────────────

def _lookup_one(name: str, kind: str) -> dict | None:
    """The best match for a name among the graph's authorities or companies (graph_api.lookup), or None
    when there is none or the graph cannot be asked."""
    try:
        hits = graph_lookup(q=name[:120], kind=kind, limit=1)["results"]
    except Exception:  # noqa: BLE001 — no graph here (503) or a driver error: the name stays unresolved
        return None
    return hits[0] if hits else None


def resolve_names(out: dict, lookup=None) -> dict:
    """A named authority or company in an interpreted filtro, as the ids the search filters on: the best
    match from the graph's lookup goes into the group (with its name as the chip's label) and into the
    description; one that cannot be found is said in `unresolved`, for the reader to pick it by hand."""
    lookup = lookup or _lookup_one
    g = out["group"]
    unresolved = []
    for key, kind, field, what in (("authority_name", "authority", "authority", "órgano"),
                                   ("company_name", "company", "company", "adjudicataria")):
        name = out["names"].get(key)
        if not name:
            continue
        hit = lookup(name, kind)
        if not hit:
            unresolved.append(f"No encuentro {'el órgano' if kind == 'authority' else 'la empresa'} «{name}»: "
                              f"elígelo en la pestaña {'Órgano de contratación' if kind == 'authority' else 'Empresa'}.")
            continue
        g[field] = list(dict.fromkeys([*(g.get(field) or []), hit["id"]]))
        g.setdefault("labels", {})[hit["id"]] = hit.get("name") or hit["id"]
        if kind == "company":
            g["company_role"] = "won"
        out["description"].append(f"{what}: {hit.get('name') or hit['id']}")
    out["unresolved"] = unresolved
    return out


@app.post("/api/search/nl")
def search_nl(body: dict = Body(...)):
    """A sentence → a filtro for the search, to review before applying: {kind: "filter", target: "search",
    group (filters.js group fields), query (words for the search bar, or ""), description, unresolved,
    message} | {kind: "reject", message}. 503 when the model is not configured or does not answer."""
    try:
        out = nl_filter.interpret(str(body.get("text") or ""), today=date.today(), target="search")
    except nl_filter.NLUnavailable as e:
        raise HTTPException(503, str(e)) from e
    return resolve_names(out) if out["kind"] == "filter" else out


@app.get("/api/pliegos/{syndication_id:path}")
def get_pliegos(syndication_id: str):
    """The platform criteria of a licitación (award criteria, guarantees, solvency, documents),
    loaded from the feed by the staging load."""
    # Weaviate query for Placsp_pliego_criteria
    where = f'{{ path: ["syndication_id"], operator: Equal, valueText: {json.dumps(syndication_id)} }}'
    fields = "syndication_id expediente criteria_json extracted_at"
    gql = f"{{ Get {{ Placsp_pliego_criteria(where: {where}) {{ {fields} }} }} }}"
    
    try:
        r = httpx.post(f"{WEAVIATE_URL}/v1/graphql", json={"query": gql},
                       headers=_wv_headers(), timeout=30)
        r.raise_for_status()
    except httpx.HTTPError as exc:
        raise HTTPException(502, f"weaviate error: {exc}")

    data = r.json()
    if data.get("errors"):
        raise HTTPException(500, f"weaviate query errors: {data['errors']}")
        
    hits = ((data.get("data") or {}).get("Get") or {}).get("Placsp_pliego_criteria") or []
    if not hits:
        raise HTTPException(404, "No platform criteria for this syndication_id")
        
    hit = hits[0]
    
    # Parse the criteria_json string back into a dict so the API returns actual JSON
    try:
        hit["criteria"] = json.loads(hit.pop("criteria_json", "{}"))
    except json.JSONDecodeError:
        hit["criteria"] = {}
        
    return hit


# Aggregates are full scans of the matching contracts (the groupBy histograms most of all) and
# the data only changes when the pipeline loads, so answers are kept for a few minutes: the
# same filter state, from any user, is then answered without asking Weaviate again.
AGG_CACHE_TTL = float(os.environ.get("AGG_CACHE_TTL", "600"))
AGG_CACHE_MAX = 2000
_agg_cache: "OrderedDict[str, tuple[float, dict]]" = OrderedDict()
_agg_lock = threading.Lock()


def _aggregate(fields: list[str]) -> dict:
    gql = fac.wrap_aggregate(fields)
    now = time.monotonic()
    fresh = None
    with _agg_lock:
        hit = _agg_cache.get(gql)
        if hit and now - hit[0] < AGG_CACHE_TTL:
            _agg_cache.move_to_end(gql)
            fresh = hit[1]
    if fresh is not None:
        with _timed("agg_cache"):
            return fresh
    try:
        with _timed("wv_agg"):
            r = httpx.post(f"{WEAVIATE_URL}/v1/graphql", json={"query": gql},
                           headers=_wv_headers(), timeout=30)
            r.raise_for_status()
    except httpx.HTTPError as exc:
        raise HTTPException(502, f"weaviate error: {exc}")
    data = r.json()
    if AGG_CACHE_TTL > 0 and not data.get("errors"):
        with _agg_lock:
            _agg_cache[gql] = (now, data)
            _agg_cache.move_to_end(gql)
            while len(_agg_cache) > AGG_CACHE_MAX:
                _agg_cache.popitem(last=False)
    return data


def _aggregate_parallel(field_lists: list[list[str]]) -> dict:
    """Several aggregates as concurrent requests, merged into one response, so that their scans
    overlap instead of following each other."""
    with ThreadPoolExecutor(max_workers=len(field_lists)) as pool:
        parts = list(pool.map(_aggregate, field_lists))
    merged: dict = {}
    for part in parts:
        merged.update((part.get("data") or {}).get("Aggregate") or {})
    return {"data": {"Aggregate": merged}}


@app.get("/api/facets")
def facets(
    q: str | None = Query(None),
    filter: str | None = Query(None, description="JSON filter expression; total covers all of it"),
    flat: dict = Depends(flat_filters),
):
    """Fast facets: the total of the whole expression (soft criteria do not exclude, so they
    are not counted against it) + per-dimension totals of the flat params.
    Budget/date histograms are served by the per-tab endpoints below."""
    if filter:
        spec = _spec(filter, flat)
        return fac.parse_aggregate(_aggregate([fac.agg_total(CLASS, filt.expression_where(spec))]), [], [], [])
    fields = [fac.agg_total(CLASS, filt.build_where(**flat))]
    for dim in ("cpv", "nuts", "status", "result", "contract_type", "procedure"):
        fields.append(fac.agg_total(CLASS, filt.build_where(**{**flat, dim: None}), alias=f"t_{dim}"))
    return fac.parse_aggregate(_aggregate(fields), [], [], [])


def _run_groupby(where, wv_prop: str, alias: str) -> dict:
    """Execute a single groupBy aggregate and return {value: count}."""
    return fac.parse_groupby(_aggregate([fac.agg_groupby_field(CLASS, where, wv_prop, alias)]), alias)


@app.get("/api/facets/budget")
def facets_budget(flat: dict = Depends(flat_filters)):
    """Budget histogram — 1 groupBy query. Excludes budget filter so the full range is visible."""
    where = filt.build_where(**{**flat, "budget_min": None, "budget_max": None})
    res = _aggregate([fac.agg_dist_groupby(CLASS, where, "budget_bucket", "budget")])
    return fac.parse_distributions(res, fac.budget_buckets())


@app.get("/api/facets/dates")
def facets_dates(flat: dict = Depends(flat_filters)):
    """Date histograms — 2 groupBy queries, run concurrently. Excludes date filters so the full timeline is visible."""
    where = filt.build_where(**{**flat, "pub_from": None, "pub_to": None,
                                "deadline_from": None, "deadline_to": None})
    res = _aggregate_parallel([
        [fac.agg_dist_groupby(CLASS, where, "pub_month", "pub_month")],
        [fac.agg_dist_groupby(CLASS, where, "deadline_month", "deadline_month")],
    ])
    return fac.parse_distributions(res, fac.budget_buckets())


def _cat_endpoint(flat: dict, exclude: str, wv_prop: str, alias: str):
    return _run_groupby(filt.build_where(**{**flat, exclude: None}), wv_prop, alias)


@app.get("/api/facets/location")
def facets_location(flat: dict = Depends(flat_filters)):
    return _cat_endpoint(flat, exclude="nuts", wv_prop="nuts", alias="nuts")


@app.get("/api/facets/status")
def facets_status(flat: dict = Depends(flat_filters)):
    return _cat_endpoint(flat, exclude="status", wv_prop="status_code", alias="status")


@app.get("/api/facets/result")
def facets_result(flat: dict = Depends(flat_filters)):
    return _cat_endpoint(flat, exclude="result", wv_prop="result_code", alias="result")


@app.get("/api/facets/type")
def facets_type(flat: dict = Depends(flat_filters)):
    return _cat_endpoint(flat, exclude="contract_type", wv_prop="contract_type_code", alias="contract_type")


@app.get("/api/facets/procedure")
def facets_procedure(flat: dict = Depends(flat_filters)):
    return _cat_endpoint(flat, exclude="procedure", wv_prop="procedure_code", alias="procedure")


@app.get("/api/facets/updated")
def facets_updated(flat: dict = Depends(flat_filters)):
    """The Última actualización tab, with the rest of the condición applied (`updated_from` itself is
    ignored: this is its own tab). `months`: how many each preset keeps (updated >= the same day N months
    ago), exact. `series`: expedientes per month of last update over the last UPDATED_SPAN months, from
    one groupBy on the pre-bucketed `updated_month` (as the Presentación plot does); `older`: the rest,
    set aside from the plot. Two concurrent requests."""
    from datetime import date
    base = {**flat, "updated_from": None}
    today = date.today()
    cutoffs = {f"m{n}": _months_ago(today, n).isoformat() for n in UPDATED_PRESETS}
    totals = [fac.agg_total(CLASS, filt.build_where(**base), alias="all")]
    totals += [fac.agg_total(CLASS, filt.build_where(**{**base, "updated_from": d}), alias=a)
               for a, d in cutoffs.items()]
    window = [_months_ago(today, n).strftime("%Y-%m") for n in range(UPDATED_SPAN - 1, -1, -1)]
    in_window = filt.build_where(**{**base, "updated_from": f"{window[0]}-01"})   # ≤ UPDATED_SPAN groups
    res = _aggregate_parallel([totals, [fac.agg_dist_groupby(CLASS, in_window, "updated_month", "updated_month")]])
    agg = (res.get("data") or {}).get("Aggregate") or {}
    count = lambda a: ((agg.get(a) or [{}])[0].get("meta") or {}).get("count", 0)
    by_month = {(g.get("groupedBy") or {}).get("value"): (g.get("meta") or {}).get("count", 0)
                for g in agg.get("updated_month") or []}
    series = [{"month": m, "count": by_month.get(m, 0)} for m in window]
    total = count("all")
    return {"all": total, "months": {a[1:]: count(a) for a in cutoffs},
            "series": series, "older": max(0, total - sum(x["count"] for x in series))}


UPDATED_PRESETS = (1, 4, 12)
UPDATED_SPAN = 18   # months the Última actualización plot covers; older expedientes are set aside


def _months_ago(d, n: int):
    from calendar import monthrange
    y, m = divmod(d.month - 1 - n, 12)
    y, m = d.year + y, m + 1
    return d.replace(year=y, month=m, day=min(d.day, monthrange(y, m)[1]))


@app.get("/api/facets/cpv")
def facets_cpv(
    codes: list[str] | None = Query(None),   # CPV codes visible in current miller column
    flat: dict = Depends(flat_filters),
):
    """Count documents per CPV node for the visible miller column.
    `codes` = the CPV codes currently shown in the active column (max ~50).
    Runs one alias per code (prefix-match), all in a single GraphQL request.
    """
    visible = (codes or [])[:50]
    if not visible:
        return {}
    base_where = filt.build_where(**{**flat, "cpv": None})
    fields = []
    for i, code in enumerate(visible):
        code_where = filt.cpv_code_where(code)
        combined   = ({"operator": "And", "operands": [base_where, code_where]}
                      if base_where else code_where)
        fields.append(fac.agg_total(CLASS, combined, alias=f"c{i}"))
    agg = (_aggregate(fields).get("data") or {}).get("Aggregate") or {}
    return {
        code: ((agg.get(f"c{i}") or [{}])[0].get("meta") or {}).get("count", 0)
        for i, code in enumerate(visible)
    }


# ── Saved items ────────────────────────────────────────────────────────────


# ── Auth endpoints ──────────────────────────────────────────────────────────

class RegisterIn(BaseModel):
    email: str
    password: str
    display_name: str
    code: str | None = None                   # a company code (manage_users.py code new): gives the CIF


@app.get("/api/auth/invite/{code}")
def check_invite(code: str):
    """Whether an invite link's code can still be used to sign up, and, when it can, the company it is for as
    the sign-up page shows it (name, contracts won, sectors, province: suggestions.company_teaser). Never the CIF."""
    conn = _users_conn()
    try:
        st = users.code_status(conn, code)
    finally:
        conn.close()
    company = suggestions.company_teaser(graph_session, st["company_nif"]) if st["ok"] else None
    return {"ok": st["ok"], "reason": st["reason"], "company": company}


@app.post("/api/auth/register")
def register(body: RegisterIn):
    """Create a new user account, set auth cookies, return the user."""
    email = body.email.strip().lower()
    if not email or "@" not in email:
        raise HTTPException(400, "Invalid email")
    if len(body.password) < 8:
        raise HTTPException(400, "Password must be at least 8 characters")
    if not body.display_name.strip():
        raise HTTPException(400, "Display name is required")

    conn = _users_conn()
    try:
        # In with a company code, or with an invited email (either is enough).
        code = (body.code or "").strip() or None
        if not code and not users.is_allowed(conn, email):
            raise HTTPException(403, "Este email no está invitado. Si tu empresa te ha dado un código, escríbelo; si no, pide acceso al administrador.")
        hashed = auth.hash_password(body.password)
        try:
            user = users.create_user(
                conn, email=email, display_name=body.display_name,
                hashed_password=hashed, code=code,
            )
        except users.CodeError as e:
            raise HTTPException(403, str(e))
        except sqlite3.IntegrityError:
            raise HTTPException(409, "Email already registered")

        access = auth.create_access_token(user["user_id"], user["email"])
        raw_refresh, refresh_hash = auth.create_refresh_token()
        users.store_refresh_token(
            conn, user_id=user["user_id"],
            token_hash=refresh_hash, expires_at=auth.refresh_token_expiry(),
        )
        users.log_event(conn, user_id=user["user_id"], event_type="register")
    finally:
        conn.close()

    resp = JSONResponse({
        "user_id": user["user_id"],
        "email": user["email"],
        "display_name": user["display_name"],
    })
    auth.set_auth_cookies(resp, access, raw_refresh)
    return resp


@app.post("/api/auth/login")
def login(form: OAuth2PasswordRequestForm = Depends()):
    """Authenticate with email (username field) + password.  Sets auth cookies."""
    conn = _users_conn()
    try:
        user = users.get_user_by_email(conn, form.username.strip().lower())
        if not user or not auth.verify_password(form.password, user["hashed_password"]):
            raise HTTPException(401, "Invalid email or password")
        if not user.get("is_active", True):
            raise HTTPException(403, "Account disabled")
        if not users.has_access(conn, user):
            raise HTTPException(403, "Este email ya no tiene acceso. Pide acceso al administrador.")

        users.update_last_seen(conn, user["user_id"])
        access = auth.create_access_token(user["user_id"], user["email"])
        raw_refresh, refresh_hash = auth.create_refresh_token()
        users.store_refresh_token(
            conn, user_id=user["user_id"],
            token_hash=refresh_hash, expires_at=auth.refresh_token_expiry(),
        )
        users.log_event(conn, user_id=user["user_id"], event_type="login")
    finally:
        conn.close()
    _warm_suggestions(user)

    resp = JSONResponse({
        "user_id": user["user_id"],
        "email": user["email"],
        "display_name": user["display_name"],
    })
    auth.set_auth_cookies(resp, access, raw_refresh)
    return resp


@app.post("/api/auth/refresh")
def refresh(request: Request):
    """Issue a fresh access token using the refresh-token cookie."""
    raw_refresh = request.cookies.get("refresh_token")
    if not raw_refresh:
        raise HTTPException(401, "No refresh token")

    # The refresh token alone identifies the user: the access-token cookie expires with the
    # token (max_age), so the browser has usually dropped it by the time we get here.
    conn = _users_conn()
    try:
        user_id = users.refresh_token_user(conn, auth.hash_refresh_token(raw_refresh))
        if not user_id:
            raise HTTPException(401, "Refresh token invalid or expired")

        user = users.get_user_by_id(conn, user_id)
        if not user:
            raise HTTPException(401, "User not found")
        if not users.has_access(conn, user):
            raise HTTPException(403, "Access revoked")

        users.update_last_seen(conn, user_id)
    finally:
        conn.close()

    new_access = auth.create_access_token(user["user_id"], user["email"])
    resp = JSONResponse({"ok": True})
    resp.set_cookie(
        key="access_token", value=new_access, httponly=True,
        secure=auth._SECURE, samesite="lax",
        max_age=auth.ACCESS_TOKEN_EXPIRE_MINUTES * 60, path="/",
    )
    return resp


@app.post("/api/auth/logout")
def logout(request: Request):
    """Sign out this device: clear its cookies and revoke its refresh token. Other devices stay
    signed in (before, every refresh token of the user was revoked, so signing out on one device
    sent the others to the sign-in page once their access token expired); "Cerrar sesión en todos
    los dispositivos" is /api/users/me/logout-all."""
    raw = request.cookies.get("refresh_token")
    if raw:
        conn = _users_conn()
        try:
            user_id = users.delete_refresh_token(conn, auth.hash_refresh_token(raw))
            if user_id:
                users.log_event(conn, user_id=user_id, event_type="logout")
        finally:
            conn.close()

    resp = JSONResponse({"ok": True})
    auth.clear_auth_cookies(resp)
    return resp


def _profile(conn, user: dict) -> dict:
    return {
        "user_id": user["user_id"],
        "email": user["email"],
        "display_name": user["display_name"],
        "created_at": user["created_at"],
        "last_seen_at": user["last_seen_at"],
        "email_notifications": bool(user.get("email_notifications", 1)),
        "company_nif": user.get("company_nif"),
        "company_nif_locked": bool(user.get("company_nif_locked")),   # given by the admin: only they change it
        "stats": users.account_stats(conn, user["user_id"]),
        "email_configured": digest.smtp_configured(),
    }


@app.get("/api/auth/me")
def me(current: dict = Depends(auth.get_current_user)):
    """Return the authenticated user's profile."""
    conn = _users_conn()
    try:
        user = users.get_user_by_id(conn, current["user_id"])
        if not user:
            raise HTTPException(404, "User not found")
        users.update_last_seen(conn, current["user_id"])
        return _profile(conn, user)
    finally:
        conn.close()


# ── User-space endpoints (protected) ───────────────────────────────────────

class ProfileIn(BaseModel):
    display_name: str | None = None
    email_notifications: bool | None = None
    company_nif: str | None = None            # "" forgets it


def _warm_suggestions(user: dict) -> None:
    """Start computing the user's search suggestions (never blocks, never fails the caller)."""
    try:
        suggestions.get(_users_conn, user, session_factory=graph_session)
    except Exception:  # noqa: BLE001
        logging.getLogger("suggestions").exception("warm-up failed")


@app.get("/api/users/me/suggestions")
def my_suggestions(current: dict = Depends(auth.get_current_user)):
    """Searches to suggest to this user, from what their company has won (suggestions.py). Answers at once: with
    status "pending" and the generic set while the user's own are being computed."""
    conn = _users_conn()
    try:
        user = users.get_user_by_id(conn, current["user_id"])
    finally:
        conn.close()
    if not user:
        raise HTTPException(404, "User not found")
    return suggestions.get(_users_conn, user, session_factory=graph_session)


@app.patch("/api/users/me")
def update_me(body: ProfileIn, current: dict = Depends(auth.get_current_user)):
    """Change the display name or the email preference."""
    if body.display_name is not None and not body.display_name.strip():
        raise HTTPException(400, "El nombre no puede estar vacío")
    nif = body.company_nif.strip().upper().replace("-", "").replace(" ", "") if body.company_nif is not None else None
    if nif and not nl_filter.NIF.fullmatch(nif):
        raise HTTPException(400, "Ese CIF no parece válido (por ejemplo, B12345678)")
    conn = _users_conn()
    try:
        if nif is not None:
            me_now = users.get_user_by_id(conn, current["user_id"]) or {}
            if me_now.get("company_nif_locked") and nif != (me_now.get("company_nif") or ""):
                raise HTTPException(403, "El CIF de tu empresa lo asigna el administrador: para cambiarlo, pídeselo.")
        users.update_profile(conn, current["user_id"], display_name=body.display_name,
                             email_notifications=body.email_notifications, company_nif=nif)
        users.log_event(conn, user_id=current["user_id"], event_type="profile_update")
        return _profile(conn, users.get_user_by_id(conn, current["user_id"]))
    finally:
        conn.close()


GUIDE_MAX_BYTES = 16_000


@app.get("/api/users/me/guide")
def my_guide(current: dict = Depends(auth.get_current_user)):
    """What the user has seen of the guide (search-ui/src/guide): welcome, tutorials, hints, settings."""
    conn = _users_conn()
    try:
        return {"state": users.get_guide(conn, current["user_id"])}
    finally:
        conn.close()


class GuideIn(BaseModel):
    state: dict


@app.put("/api/users/me/guide")
def put_guide(body: GuideIn, current: dict = Depends(auth.get_current_user)):
    """Replace the user's guide state. The UI owns its shape; the server only bounds its size."""
    if len(json.dumps(body.state)) > GUIDE_MAX_BYTES:
        raise HTTPException(413, "Estado de la guía demasiado grande")
    conn = _users_conn()
    try:
        users.set_guide(conn, current["user_id"], body.state)
        return {"state": body.state}
    finally:
        conn.close()


class PasswordIn(BaseModel):
    current_password: str
    new_password: str


@app.post("/api/users/me/password")
def change_password(body: PasswordIn, request: Request,
                    current: dict = Depends(auth.get_current_user)):
    """Change the password (needs the current one). Signs out every other session."""
    if len(body.new_password) < 8:
        raise HTTPException(400, "La nueva contraseña debe tener al menos 8 caracteres")
    conn = _users_conn()
    try:
        user = users.get_user_by_id(conn, current["user_id"])
        if not user or not auth.verify_password(body.current_password, user["hashed_password"]):
            raise HTTPException(403, "La contraseña actual no es correcta")
        users.set_password_hash(conn, user["user_id"], auth.hash_password(body.new_password))
        # Other devices lose their refresh tokens; this one gets a fresh pair.
        users.delete_user_refresh_tokens(conn, user["user_id"])
        access = auth.create_access_token(user["user_id"], user["email"])
        raw_refresh, refresh_hash = auth.create_refresh_token()
        users.store_refresh_token(conn, user_id=user["user_id"], token_hash=refresh_hash,
                                  expires_at=auth.refresh_token_expiry())
        users.log_event(conn, user_id=user["user_id"], event_type="password_change")
    finally:
        conn.close()
    resp = JSONResponse({"ok": True})
    auth.set_auth_cookies(resp, access, raw_refresh)
    return resp


@app.post("/api/users/me/logout-all")
def logout_all(current: dict = Depends(auth.get_current_user)):
    """Close every session, this one included."""
    conn = _users_conn()
    try:
        users.delete_user_refresh_tokens(conn, current["user_id"])
        users.log_event(conn, user_id=current["user_id"], event_type="logout_all")
    finally:
        conn.close()
    resp = JSONResponse({"ok": True})
    auth.clear_auth_cookies(resp)
    return resp


class DeleteAccountIn(BaseModel):
    password: str


@app.post("/api/users/me/delete")
def delete_me(body: DeleteAccountIn, current: dict = Depends(auth.get_current_user)):
    """Delete the account with its saved items and searches (needs the password).
    The email stays invited, so the person can register again."""
    conn = _users_conn()
    try:
        user = users.get_user_by_id(conn, current["user_id"])
        if not user or not auth.verify_password(body.password, user["hashed_password"]):
            raise HTTPException(403, "La contraseña no es correcta")
        users.delete_user_data(conn, user["user_id"])
    finally:
        conn.close()
    resp = JSONResponse({"ok": True})
    auth.clear_auth_cookies(resp)
    return resp


@app.get("/api/users/me/export")
def export_me(current: dict = Depends(auth.get_current_user)):
    """Everything kept about the user, as JSON (profile, saved items, saved searches)."""
    conn = _users_conn()
    try:
        user = users.get_user_by_id(conn, current["user_id"])
        if not user:
            raise HTTPException(404, "User not found")
        data = {
            "profile": {k: user[k] for k in ("email", "display_name", "created_at", "last_seen_at")},
            "saved_items": users.list_saved(conn, user["user_id"], limit=100000),
            "saved_searches": users.list_searches(conn, user["user_id"]),
        }
    finally:
        conn.close()
    return JSONResponse(data, headers={"Content-Disposition": 'attachment; filename="mis-datos-placsp.json"'})


# ── Saved searches / subscriptions ─────────────────────────────────────────

class SearchIn(BaseModel):
    name: str | None = None
    state: dict | None = None
    params: dict | None = None
    frequency: str | None = None
    weekday: int | None = None
    month_day: int | None = None
    hour: int | None = None
    max_results: int | None = None
    skip_empty: bool | None = None


def _with_schedule(sub: dict) -> dict:
    nxt = digest.next_slot(sub, datetime.now(timezone.utc))
    return {**sub, "next_send_at": nxt.isoformat() if nxt else None,
            "schedule": digest.schedule_text(sub)}


def _own_search(conn, user_id: str, search_id: int) -> dict:
    sub = users.get_search(conn, user_id, search_id)
    if not sub:
        raise HTTPException(404, "Búsqueda no encontrada")
    return sub


@app.get("/api/users/me/searches")
def list_my_searches(current: dict = Depends(auth.get_current_user)):
    conn = _users_conn()
    try:
        items = [_with_schedule(s) for s in users.list_searches(conn, current["user_id"])]
    finally:
        conn.close()
    return {"items": items, "email_configured": digest.smtp_configured()}


@app.post("/api/users/me/searches")
def create_my_search(body: SearchIn, current: dict = Depends(auth.get_current_user)):
    if body.state is None or not body.params or not body.params.get("filter"):
        raise HTTPException(422, "state and params.filter are required")
    _spec(body.params["filter"], {})  # 422 when the filter does not parse
    settings = body.model_dump(exclude_none=True, exclude={"state", "params"})
    conn = _users_conn()
    try:
        sub = users.create_search(conn, current["user_id"], state=body.state, params=body.params, **settings)
        users.log_event(conn, user_id=current["user_id"], event_type="search_save",
                        context={"search_id": sub["id"]})
    except ValueError as e:
        raise HTTPException(422, str(e))
    finally:
        conn.close()
    return _with_schedule(sub)


@app.patch("/api/users/me/searches/{search_id}")
def update_my_search(search_id: int, body: SearchIn, current: dict = Depends(auth.get_current_user)):
    if body.params and body.params.get("filter"):
        _spec(body.params["filter"], {})
    settings = body.model_dump(exclude_none=True, exclude={"state", "params"})
    conn = _users_conn()
    try:
        _own_search(conn, current["user_id"], search_id)
        sub = users.update_search(conn, current["user_id"], search_id,
                                  state=body.state, params=body.params, **settings)
    except ValueError as e:
        raise HTTPException(422, str(e))
    finally:
        conn.close()
    return _with_schedule(sub)


@app.delete("/api/users/me/searches/{search_id}")
def delete_my_search(search_id: int, current: dict = Depends(auth.get_current_user)):
    conn = _users_conn()
    try:
        if not users.delete_search(conn, current["user_id"], search_id):
            raise HTTPException(404, "Búsqueda no encontrada")
    finally:
        conn.close()
    return {"ok": True}


@app.get("/api/users/me/searches/{search_id}/preview")
def preview_my_search(search_id: int, current: dict = Depends(auth.get_current_user)):
    """What the next email would carry right now (nothing is recorded as sent)."""
    conn = _users_conn()
    try:
        sub = _own_search(conn, current["user_id"], search_id)
        found = digest.collect(conn, sub, run_saved_search, datetime.now(timezone.utc))
    finally:
        conn.close()
    return found


@app.post("/api/users/me/searches/{search_id}/send")
def send_my_search(search_id: int, current: dict = Depends(auth.get_current_user)):
    """Email the digest now, to the account's address, whatever the schedule."""
    if not digest.smtp_configured():
        raise HTTPException(503, "El envío de emails no está configurado en el servidor (SMTP_HOST)")
    conn = _users_conn()
    try:
        sub = _own_search(conn, current["user_id"], search_id)
        user = users.get_user_by_id(conn, current["user_id"])
        sub = {**sub, "email": user["email"], "display_name": user["display_name"]}
        try:
            res = digest.deliver(conn, sub, run_saved_search, digest.send_email,
                                 datetime.now(timezone.utc), force=True)
        except Exception as e:
            raise HTTPException(502, f"No se pudo enviar el email: {e}")
    finally:
        conn.close()
    return res


@app.get("/api/users/me/searches/{search_id}/email", response_class=HTMLResponse)
def email_preview(search_id: int, only_new: bool = False, current: dict = Depends(auth.get_current_user)):
    """The digest email as it would look now. By default results already sent are included, so it is
    never empty for lack of history; only_new shows the next email as it would go. Nothing is sent or
    recorded. The headers carry its subject and how many results it finds, and since when."""
    conn = _users_conn()
    try:
        sub = _own_search(conn, current["user_id"], search_id)
        now = datetime.now(timezone.utc)
        found = digest.collect(conn, sub, run_saved_search, now, include_sent=not only_new)
    finally:
        conn.close()
    app_url = os.getenv("APP_URL", "")
    conn = _users_conn()
    try:
        prefs = users.get_email_prefs(conn, current["user_id"])
    finally:
        conn.close()
    subject, _, html_doc = digest.render(sub, found, app_url, os.getenv("PUBLIC_API_URL", "") or app_url, now, prefs)
    since = found.get("since")
    return HTMLResponse(html_doc, headers={
        "Cache-Control": "no-store", "X-Email-Subject": quote(subject),
        "X-Email-Total": str(found.get("total", 0)),
        "X-Email-Since": since.isoformat() if hasattr(since, "isoformat") else str(since or "")})


def _unsub_page(title: str, body: str, form: str = "") -> HTMLResponse:
    return HTMLResponse(
        '<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
        f'<title>{title}</title></head><body style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;background:#f4f6fb;'
        'color:#161a23;margin:0;padding:48px 16px"><div style="max-width:440px;margin:0 auto;background:#fff;border:1px solid #e5e8f0;'
        f'border-radius:14px;padding:28px"><h1 style="font-size:20px;margin:0 0 10px">{title}</h1>'
        f'<p style="color:#6b7280;line-height:1.5;margin:0">{body}</p>{form}</div></body></html>')


def _unsub_target(t: str):
    """(open connection, (user_id, search_id), (name, active)) for a valid token of an existing
    subscription, else (None, None, None). Search id 0 is the user's saved alert."""
    claim = digest.read_unsubscribe_token(t or "")
    if not claim:
        return None, None, None
    conn = _users_conn()
    if claim[1] == 0:
        alert = users.get_saved_alert(conn, claim[0])
        if alert["created_at"]:
            return conn, claim, ("los avisos de tus licitaciones guardadas", alert["frequency"] != "off")
    else:
        sub = users.get_search(conn, *claim)
        if sub:
            return conn, claim, (f"«{sub['name']}»", sub["frequency"] != "off")
    conn.close()
    return None, None, None


@app.get("/api/unsubscribe", response_class=HTMLResponse)
def unsubscribe_page(t: str = Query("")):
    """Asks before turning a subscription off: mail scanners open links in emails, so a GET
    must never change anything."""
    conn, claim, what = _unsub_target(t)
    if not claim:
        return _unsub_page("Enlace no válido", "Este enlace no es válido o la suscripción ya no existe.")
    conn.close()
    name, active = what
    if not active:
        return _unsub_page("Ya no recibes este aviso", f"Ya no recibes los emails de {html_escape(name)}.")
    form = (f'<form method="post" action="?t={html_escape(t)}" style="margin-top:20px">'
            '<button type="submit" style="background:#4f46e5;color:#fff;border:0;border-radius:9px;padding:11px 18px;'
            'font-size:14px;font-weight:600;cursor:pointer">Dejar de recibir este aviso</button></form>')
    return _unsub_page("¿Dejar de recibir este aviso?",
                       f"Dejarás de recibir los emails de {html_escape(name)}. Puedes volver a activarlos desde Tu espacio.", form)


@app.post("/api/unsubscribe", response_class=HTMLResponse)
def unsubscribe(t: str = Query("")):
    """Turns the subscription's emails off (the button above, or a mail client's one-click
    List-Unsubscribe POST)."""
    conn, claim, what = _unsub_target(t)
    if not claim:
        return _unsub_page("Enlace no válido", "Este enlace no es válido o la suscripción ya no existe.")
    try:
        if claim[1] == 0:
            users.set_saved_alert(conn, claim[0], {"frequency": "off"})
        else:
            users.update_search(conn, *claim, frequency="off")
        users.log_event(conn, user_id=claim[0], event_type="unsubscribe", context={"search_id": claim[1]})
    finally:
        conn.close()
    return _unsub_page("Hecho", f"Ya no recibirás los emails de {html_escape(what[0])}. "
                       "Puedes volver a activarlos desde Tu espacio.")


# ── Email preferences and saved alerts ─────────────────────────────────────

class EmailSettingsIn(BaseModel):
    prefs: dict | None = None
    saved_alert: dict | None = None


def _alert_out(a: dict) -> dict:
    nxt = digest.next_slot(a, datetime.now(timezone.utc))
    return {**{k: v for k, v in a.items() if k not in ("email", "display_name", "prefs")},
            "next_send_at": nxt.isoformat() if nxt else None, "schedule": digest.schedule_text(a)}


def _email_settings(conn, user_id: str) -> dict:
    return {"prefs": users.get_email_prefs(conn, user_id), "saved_alert": _alert_out(users.get_saved_alert(conn, user_id)),
            "email_configured": digest.smtp_configured()}


@app.get("/api/users/me/emails")
def my_email_settings(current: dict = Depends(auth.get_current_user)):
    conn = _users_conn()
    try:
        return _email_settings(conn, current["user_id"])
    finally:
        conn.close()


@app.patch("/api/users/me/emails")
def update_my_email_settings(body: EmailSettingsIn, current: dict = Depends(auth.get_current_user)):
    conn = _users_conn()
    try:
        if body.prefs is not None:
            users.set_email_prefs(conn, current["user_id"], body.prefs)
        if body.saved_alert is not None:
            users.set_saved_alert(conn, current["user_id"], body.saved_alert)
        return _email_settings(conn, current["user_id"])
    except ValueError as e:
        raise HTTPException(422, str(e))
    finally:
        conn.close()


def _sample_items(conn, user_id: str, today: date) -> list[dict]:
    """Licitaciones for the saved-alert preview: the user's saved ones, else the subscription examples."""
    saved = users.list_saved(conn, user_id, limit=4)
    if saved:
        return [{**i["snapshot"], "_id": i["item_id"], "title": i["title"]} for i in saved]
    return _example_items(today)


def _example_items(today: date) -> list[dict]:
    """Three tidy, made-up licitaciones that fit the example subscription (cleaning services, open):
    the format preview shows the same clean email whatever the user has saved."""
    day = lambda n: date.fromordinal(today.toordinal() + n).isoformat()
    base = {"status_label": "En plazo", "contract_type": "Servicios", "procedure": "Abierto",
            "source_url": "https://contrataciondelestado.es", "publication_date": day(-1)}
    return [
        {**base, "_id": "ejemplo-1", "title": "Servicio de limpieza de los colegios públicos del municipio",
         "contracting_authority": "Ayuntamiento de Ejemplo", "budget_amount": 248000, "submission_deadline": day(12),
         "nuts_label": "Madrid"},
        {**base, "_id": "ejemplo-2", "title": "Limpieza y mantenimiento de las instalaciones deportivas",
         "contracting_authority": "Diputación Provincial de Ejemplo", "budget_amount": 96500, "submission_deadline": day(5),
         "nuts_label": "Valencia", "procedure": "Abierto simplificado", "publication_date": day(-3)},
        {**base, "_id": "ejemplo-3", "title": "Servicio de limpieza de la sede central y sus oficinas",
         "contracting_authority": "Consorcio de Transportes de Ejemplo", "budget_amount": 512000, "submission_deadline": day(20),
         "nuts_label": "Sevilla"},
    ]


def _sample_saved(items: list[dict], alert: dict, today: date) -> dict:
    """An example saved alert over *items*: one change of the first kind the alert reports, and a
    close to remind of when it reminds."""
    day = lambda n: date.fromordinal(today.toordinal() + n).isoformat()
    h = items[0]
    def ex(field, before, after):
        return {"field": field, "label": digest.FIELD_LABEL[field],
                "before": digest._show(field, before), "after": digest._show(field, after)}
    examples = {
        "status": ex("status_label", h.get("status_label") or "En plazo", "Adjudicada"),
        "deadline": ex("submission_deadline", h.get("submission_deadline") or day(5), day(15)),
        "award": ex("adjudicatario", None, "Servicios Integrales de Ejemplo, S.L."),
        "amount": ex("budget_amount", h.get("budget_amount") or 248000, round((h.get("budget_amount") or 248000) * 1.08)),
    }
    kinds = [c for c in users.ALERT_CHANGES if c in (alert.get("changes") or [])]
    changed = [{**h, "changes": [examples[kinds[0]]]}] if kinds else []
    days = alert.get("remind_days") or 0
    closing = [{**x, "submission_deadline": day(min(days, 2))} for x in items[1:2]] if days else []
    return {"changed": changed, "closing": closing}


@app.get("/api/users/me/emails/preview", response_class=HTMLResponse)
def preview_my_email(kind: str = Query("search", pattern="^(search|saved)$"), prefs: str | None = Query(None),
                     alert: str | None = Query(None), current: dict = Depends(auth.get_current_user)):
    """How the user's emails look with these preferences (the stored ones, changed by *prefs*):
    a subscription email over sample licitaciones, or the saved alert (its real changes, else an
    example). Nothing is sent or recorded. X-Email-Sample says when the content is an example."""
    uid = current["user_id"]
    now = datetime.now(timezone.utc)
    today = now.astimezone(digest.TZ).date()
    app_url = os.getenv("APP_URL", "")
    api_url = os.getenv("PUBLIC_API_URL", "") or app_url
    conn = _users_conn()
    try:
        p = users.get_email_prefs(conn, uid)
        if prefs:
            try:
                p = users.merge_email_prefs(p, users.check_email_prefs(json.loads(prefs)))
            except (ValueError, TypeError) as e:
                raise HTTPException(422, str(e))
        sample = True
        if kind == "search":
            items = _example_items(today)
            sub = {"id": 0, "name": "Limpieza de edificios", "frequency": "weekly", "weekday": 0, "month_day": 1, "hour": 8,
                   "state": {"summary": ["Términos: limpieza", "Estado: En plazo"]}}
            since = date.fromordinal(today.toordinal() - 7).isoformat()
            found = {"items": items, "total": len(items), "new_total": len(items), "since": since}
            subject, _, html_doc = digest.render(sub, found, app_url, "", now, p)
        else:
            stored = users.get_saved_alert(conn, uid)
            try:  # the settings being edited, not yet saved
                edit = users.check_saved_alert(json.loads(alert)) if alert else {}
            except (ValueError, TypeError) as e:
                raise HTTPException(422, str(e))
            if "changes_json" in edit:
                edit["changes"] = json.loads(edit.pop("changes_json"))
            alert = {**stored, **edit, "user_id": uid}
            found = digest.collect_saved(conn, alert, _by_id, now) if users.count_saved(conn, uid) else {"changed": [], "closing": []}
            if found["changed"] or found["closing"]:
                sample = False
            else:
                found = _sample_saved(_sample_items(conn, uid, today)[:3], alert, today)
            subject, _, html_doc = digest.render_saved(alert, found, app_url, api_url if not sample else "", now, p)
    finally:
        conn.close()
    return HTMLResponse(html_doc, headers={"X-Email-Sample": "1" if sample else "0", "Cache-Control": "no-store",
                                           "X-Email-Subject": quote(subject)})


@app.post("/api/users/me/saved-alert/send")
def send_my_saved_alert(current: dict = Depends(auth.get_current_user)):
    """Email the saved alert now, whatever its schedule, and record what it reported."""
    if not digest.smtp_configured():
        raise HTTPException(503, "El envío de emails no está configurado en el servidor (SMTP_HOST)")
    conn = _users_conn()
    try:
        user = users.get_user_by_id(conn, current["user_id"])
        alert = {**users.set_saved_alert(conn, user["user_id"], {}), "email": user["email"]}
        try:
            return digest.deliver_saved(conn, alert, _by_id, digest.send_email, datetime.now(timezone.utc), force=True)
        except Exception as e:
            raise HTTPException(502, f"No se pudo enviar el email: {e}")
    finally:
        conn.close()


# ── One licitación (the #/licitacion/<id> page) ────────────────────────────
#
# Everything stored about one licitación, in one answer: the document with every property the index
# keeps (lots, status history, document URLs…), the pliego criteria the platform publishes, what the
# graph knows of its award (winners and offers per lot, how many took part) and whether the document
# pilot has analysed it. Each source is optional: a part that cannot be read is null, never an error.

DETAIL_FIELDS = FIELDS + ["buyer_profile_url", "notice_type", "document_urls", "n_bids", "sme_awarded", "country",
                          "removed_reason", "status_history { code date }", "lots { lot_id name amount cpv }"]
_UUID = re.compile(r"[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}")


def _doc_uuid(id: str) -> str:
    """The index id of a licitación given its index id or its syndication_id (the loader's uuid5)."""
    import uuid
    return id.lower() if _UUID.fullmatch(id) else str(uuid.uuid5(uuid.NAMESPACE_URL, f"https://placsp.id/{id}"))


def _doc_full(uid: str) -> dict | None:
    where = {"path": ["id"], "operator": "Equal", "valueText": uid}
    hits, _ = _run_get(f"{{ Get {{ {CLASS}({filt.where_to_gql(where)}, limit: 1) "
                       f"{{ {' '.join(DETAIL_FIELDS)} _additional {{ id }} }} }} }}")
    return hits[0] if hits else None


def _pliego_or_none(sid: str | None) -> dict | None:
    if not sid:
        return None
    try:
        return get_pliegos(sid).get("criteria") or None
    except HTTPException:
        return None


def _graph_or_none(sid: str | None) -> dict | None:
    if not sid:
        return None
    try:
        from graph_api import details as graph_details
        return graph_details(kind="contract", id=sid)
    except Exception:  # noqa: BLE001 — not in the graph, or no graph here
        return None


def _pilot_or_none(sid: str | None) -> dict | None:
    """Whether the document pilot has this tender (#/pilot/t/<id>), and how many documents it read."""
    if not sid:
        return None
    try:
        import pilot_api
        pts = pilot_api.qdrant().retrieve(pilot_api.coll("tenders"), ids=[pilot_api.point_id("tender", sid)],
                                          with_payload=["counts"])
    except Exception:  # noqa: BLE001 — no pilot store here
        return None
    if not pts:
        return None
    return {"id": sid, "documents": ((pts[0].payload or {}).get("counts") or {}).get("documents")}


SIMILAR_MAX = 120   # how far down the similar list may be scrolled


# ── An organization's licitaciones, searched within ─────────────────────────────────────────────────────
# One list for a profile's Licitaciones tab and the Red popup's search: an authority's (the search index knows
# them: a search with its filter) or a company's (the graph knows which it won or bid on: those ids, searched
# within). Same score as any search: with `q`, each one's cosine to it (basis "query"); without, newest first.
OF_STATUS = {"all": None, "open": ["PUB", "PRE"], "awarded": ["ADJ", "RES"]}
OF_CAP = 3000          # a company's contracts searched within, at most


def _no_flat() -> dict:
    """flat_filters with nothing set, for calling search() from Python."""
    return {key: None for key in ("cpv", "nuts", "status", "result", "contract_type", "procedure", "authority", "company",
                                  "pub_from", "pub_to", "award_from", "award_to", "deadline_from", "deadline_to",
                                  "budget_min", "budget_max", "updated_from")}


def _within(sids: list[str], q: str | None, extra: dict | None) -> list[dict]:
    """These licitaciones (syndication_ids) that `extra` lets through, slim (SCORE_FIELDS), with their cosine to
    `q` as `_score` and best first; without `q`, newest first. Batches of COSINE_BATCH ids, at once."""
    uuids = list(dict.fromkeys(_doc_uuid(x) for x in sids if x))
    if not uuids:
        return []
    vec = None
    if q:
        try:
            vec = json.dumps(list(_embed_cached(q)))
        except httpx.HTTPError as exc:
            raise HTTPException(502, f"vectorizer error: {exc}")

    def batch(chunk):
        ids = {"operator": "Or", "operands": [{"path": ["id"], "operator": "Equal", "valueText": i} for i in chunk]} \
            if len(chunk) > 1 else {"path": ["id"], "operator": "Equal", "valueText": chunk[0]}
        where = {"operator": "And", "operands": [ids, extra]} if extra else ids
        near = f"nearVector: {{ vector: {vec} }}, " if vec else ""
        add = "_additional { id distance }" if vec else "_additional { id }"
        hits, errs = _run_get(f"{{ Get {{ {CLASS}({near}{filt.where_to_gql(where)}, limit: {len(chunk)}) "
                              f"{{ {' '.join(SCORE_FIELDS)} {add} }} }} }}")
        return hits

    chunks = [uuids[i:i + COSINE_BATCH] for i in range(0, len(uuids), COSINE_BATCH)]
    hits = [h for part in _concurrently(*[(lambda c=c: batch(c)) for c in chunks]) for h in part]
    hits = _in_order(hits, "publication_date desc")
    if vec:
        for h in hits:
            d = h.pop("_distance", None)
            h["_score"] = round(max(0.0, 1.0 - d), 4) if d is not None else 0.0
            h["_score_basis"] = "query"
        hits.sort(key=lambda h: -h["_score"])
    else:
        for h in hits:
            h["_score"] = None
    return hits


@app.get("/api/search/of/{kind}/{id:path}")
def search_of(kind: str, id: str, q: str | None = Query(None, max_length=300),
              status: str = Query("all", pattern="^(all|open|awarded)$"),
              role: str = Query("any", pattern="^(any|won|lost)$"),
              since: int | None = Query(None, ge=1, le=30, description="published in the last N years"),
              k: int = Query(15, ge=1, le=50), offset: int = Query(0, ge=0)):
    """An authority's or a company's licitaciones, `q` searched within them: {total, total_exact, offset, results}.
    A company's `role`: those it won, bid on without winning (lost), or either."""
    if kind not in ("authority", "company"):
        raise HTTPException(404, "kind: authority or company")
    q = (q or "").strip() or None
    pub_from = date(date.today().year - since + 1, 1, 1).isoformat() if since else None
    if kind == "authority":
        group = {"authority": [id], "status": OF_STATUS[status] or [], "pub_from": pub_from}
        r = search(q=q, mode="hybrid", k=k, offset=offset, alpha=0.5, sort=None if q else "publication_date desc",
                   filter=json.dumps({"groups": [{key: v for key, v in group.items() if v}]}), terms=None, flat=_no_flat())
        return {"total": r.get("total"), "total_exact": r.get("total_kind") == "exact" or bool(r.get("total_exact")),
                "offset": offset, "results": r.get("results") or []}
    from graph_api import contract_ids_for_companies
    key = json.dumps(["of", kind, id, q, status, role, since])
    entry = _rank_cached(key)
    if entry is None:
        got = _concurrently(*[(lambda r=r: contract_ids_for_companies([id], r, OF_CAP))
                              for r in (["won"] if role == "won" else ["bid", "won"] if role == "lost" else ["any"])])
        if any(x is None for x in got):
            raise HTTPException(503, "El grafo no está disponible en este servidor.")
        sids = [x for x in got[0] if x not in set(got[1])] if role == "lost" else got[0]
        extra = filt.build_where(status=OF_STATUS[status], pub_from=pub_from)
        entry = {"ranked": _within(sids, q, extra), "more": len(got[0]) >= OF_CAP}
        _rank_store(key, entry)
    page = entry["ranked"][offset:offset + k]
    full = _by_id([h["_id"] for h in page])
    results = [{**h, **full.get(h["_id"], {}), "_score": h["_score"], **({"_score_basis": "query"} if q else {})}
               for h in page]
    return {"total": len(entry["ranked"]), "total_exact": not entry["more"], "offset": offset, "results": results}


@app.get("/api/licitacion/{item_id:path}/similar")
def licitacion_similar(item_id: str, limit: int = Query(6, ge=1, le=30), offset: int = Query(0, ge=0),
                       open: bool = False):
    """The licitaciones closest in meaning to this one (its stored vector), itself left out, nearest
    first, a page at a time; with `open`, only those still open for bids (status PUB). Each carries
    `_score` (basis "document", as a search's: see _cosines), 1 − the cosine distance between the two vectors (1 = the same text), and the
    snippet a search result has. {results, more}: `more` while the next page may hold some."""
    if offset >= SIMILAR_MAX:
        return {"results": [], "more": False}
    limit = min(limit, SIMILAR_MAX - offset)
    uid = _doc_uuid(item_id)
    ops = [{"path": ["id"], "operator": "NotEqual", "valueText": uid}]
    if open:
        ops.append({"path": ["status_code"], "operator": "Equal", "valueText": "PUB"})
    where = {"operator": "And", "operands": ops}
    hits, errors = _run_get(f"{{ Get {{ {CLASS}(nearObject: {{ id: {json.dumps(uid)} }}, {filt.where_to_gql(where)}, "
                            f"limit: {limit}, offset: {offset}) {{ {' '.join(FIELDS)} _additional {{ id distance }} }} }} }}")
    if errors and not hits and offset == 0:
        raise HTTPException(404, "Licitación no encontrada")
    out = []
    for h in hits:
        d = h.pop("_distance", None)
        content = (h.pop("content", None) or "").strip()
        out.append({**h, "content": content[:400] or None, "_score_basis": "document",
                    "_score": round(max(0.0, 1.0 - d), 4) if d is not None else None})
    return {"results": out, "more": len(hits) == limit and offset + limit < SIMILAR_MAX}


@app.get("/api/licitacion/{item_id:path}")
def licitacion(item_id: str):
    """One licitación, by its index id or its syndication_id: {doc, pliego, award, pilot}."""
    doc = _doc_full(_doc_uuid(item_id))
    if not doc:
        raise HTTPException(404, "Licitación no encontrada")
    sid = doc.get("syndication_id")
    with ThreadPoolExecutor(max_workers=3) as ex:
        pliego, award, pilot = (ex.submit(f, sid) for f in (_pliego_or_none, _graph_or_none, _pilot_or_none))
        return {"doc": doc, "pliego": pliego.result(), "award": award.result(), "pilot": pilot.result()}


PEERS_FROM = 15     # the company's latest won contracts the similar ones are looked for from
PEERS_EACH = 10     # the nearest licitaciones to each


@app.get("/api/profile/company/{nif}/similar")
def company_similar_rivals(nif: str):
    """Competitors by similar contracts: who wins the licitaciones closest in meaning (stored vectors) to the
    ones this company won lately (PEERS_FROM most recent, the PEERS_EACH nearest to each; only awarded ones count).
    {rivals: [{id, name, contracts, similarity, example, example_id}], from: how many of its contracts}."""
    from graph_api import company_contract_ids
    import profile_shape
    sids = company_contract_ids(nif, PEERS_FROM)
    where = {"path": ["adjudicatario_nif"], "operator": "NotEqual", "valueText": nif}   # unawarded ones dropped later
    fields = "syndication_id title adjudicatario adjudicatario_nif _additional { id distance }"

    def near(sid):
        try:
            hits, _ = _run_get(f"{{ Get {{ {CLASS}(nearObject: {{ id: {json.dumps(_doc_uuid(sid))} }}, "
                               f"{filt.where_to_gql(where)}, limit: {2 * PEERS_EACH}) {{ {fields} }} }} }}")
        except Exception:  # noqa: BLE001 — a contract not in the index: no neighbours from it
            return []
        hits = [h for h in hits if h.get("adjudicatario_nif")][:PEERS_EACH]
        for h in hits:
            d = h.pop("_distance", None)
            h["_similarity"] = round(max(0.0, 1.0 - d), 4) if d is not None else None
        return hits

    if not sids:
        return {"rivals": [], "from": 0}
    with ThreadPoolExecutor(max_workers=min(6, len(sids))) as ex:
        per = list(ex.map(near, sids))
    return {"rivals": profile_shape.rivals_by_similar(nif, per)[:30], "from": len(sids)}


class SaveItemIn(BaseModel):
    item_id: str
    syndication_id: str | None = None
    title: str | None = None
    snapshot: dict | None = None


@app.get("/api/users/me/saved")
def list_user_saved(
    current: dict = Depends(auth.get_current_user),
    offset: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=100),
):
    """List the current user's saved licitaciones."""
    conn = _users_conn()
    try:
        items = users.list_saved(conn, current["user_id"],
                                 offset=offset, limit=limit)
        total = users.count_saved(conn, current["user_id"])
    finally:
        conn.close()
    return {"total": total, "offset": offset, "items": items}


@app.get("/api/users/me/saved/ids")
def get_user_saved_ids(current: dict = Depends(auth.get_current_user)):
    """Return just the item IDs for fast UI hydration."""
    conn = _users_conn()
    try:
        ids = users.get_saved_ids(conn, current["user_id"])
    finally:
        conn.close()
    return {"ids": ids}


@app.post("/api/users/me/saved")
def save_user_item(body: SaveItemIn,
                   current: dict = Depends(auth.get_current_user)):
    """Save a licitación to the current user's space."""
    conn = _users_conn()
    try:
        item = users.save_item(
            conn, user_id=current["user_id"], item_id=body.item_id,
            syndication_id=body.syndication_id, title=body.title,
            snapshot=body.snapshot,
        )
        users.log_event(
            conn, user_id=current["user_id"],
            event_type="save", item_id=body.item_id,
        )
    finally:
        conn.close()

    return {"ok": True, "item": item}


@app.delete("/api/users/me/saved/{item_id}")
def unsave_user_item(item_id: str,
                     current: dict = Depends(auth.get_current_user)):
    """Soft-delete a saved item."""
    conn = _users_conn()
    try:
        users.unsave_item(conn, user_id=current["user_id"], item_id=item_id)
        users.log_event(
            conn, user_id=current["user_id"],
            event_type="unsave", item_id=item_id,
        )
    finally:
        conn.close()
    return {"ok": True}
