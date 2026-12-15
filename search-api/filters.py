"""Pure filter logic for the PLACSP search API (stdlib only, no FastAPI/httpx).

Translates structured filter params into Weaviate `where` / `sort` objects and
serializes them to GraphQL argument strings. Kept dependency-free so it is
unit-testable without a running Weaviate.
"""
import json
import os

# The property the freshness filter (updated_from) runs on. `updated_at` holds the same value with a
# range index (indexRangeFilters), so `>=` does not walk every distinct timestamp; set
# UPDATED_PROP=updated_at once `placsp backfill-updated-at` has filled it (docs/DEPLOYMENT.md).
UPDATED_PROP = os.getenv("UPDATED_PROP", "updated")

SORT_FIELDS = {
    "publication_date", "submission_deadline", "award_date",
    "budget_amount", "estimated_value",
}
_DEFAULT_SORT = [{"path": ["publication_date"], "order": "desc"}]


def _or(operands: list[dict]) -> dict:
    return operands[0] if len(operands) == 1 else {"operator": "Or", "operands": operands}


def _prefix(prop: str, values: list[str]) -> dict:
    return _or([{"path": [prop], "operator": "Like", "valueText": f"{v}*"} for v in values])


def cpv_prefix(code: str) -> str:
    """A CPV code's significant prefix: "45000000" (the division) → "45", "90910000" → "9091". The filter
    screen holds whole codes; a node covers every code below it."""
    d = str(code).replace('-', '')
    return d[:max(len(d.rstrip('0')), 2)]


def _equal(prop: str, values: list[str]) -> dict:
    return _or([{"path": [prop], "operator": "Equal", "valueText": v} for v in values])


def _date(prop: str, value: str, op: str, end_of_day: bool) -> dict:
    suffix = "T23:59:59Z" if end_of_day else "T00:00:00Z"
    return {"path": [prop], "operator": op, "valueDate": f"{value}{suffix}"}


def _number(prop: str, value: float, op: str) -> dict:
    return {"path": [prop], "operator": op, "valueNumber": float(value)}


def build_where(*, cpv=None, status=None, result=None, contract_type=None,
                procedure=None, nuts=None, authority=None, company=None, pub_from=None, pub_to=None,
                award_from=None, award_to=None, deadline_from=None, deadline_to=None,
                budget_min=None, budget_max=None, updated_from=None) -> dict | None:
    ops: list[dict] = []
    if cpv:
        ops.append(_prefix("cpv", [cpv_prefix(c) for c in cpv]))
    if nuts:
        ops.append(_prefix("nuts", nuts))
    if authority:
        ops.append(_equal("contracting_authority_id", authority))
    if company:  # the index knows the (first) adjudicataria only: a company that bid and lost is not there
        ops.append(_equal("adjudicatario_nif", company))
    if status:
        ops.append(_equal("status_code", status))
    if result:
        ops.append(_equal("result_code", result))
    if contract_type:
        ops.append(_equal("contract_type_code", contract_type))
    if procedure:
        ops.append(_equal("procedure_code", procedure))
    if pub_from:
        ops.append(_date("publication_date", pub_from, "GreaterThanEqual", False))
    if pub_to:
        ops.append(_date("publication_date", pub_to, "LessThanEqual", True))
    if award_from:
        ops.append(_date("award_date", award_from, "GreaterThanEqual", False))
    if award_to:
        ops.append(_date("award_date", award_to, "LessThanEqual", True))
    if deadline_from:
        ops.append(_date("submission_deadline", deadline_from, "GreaterThanEqual", False))
    if deadline_to:
        ops.append(_date("submission_deadline", deadline_to, "LessThanEqual", True))
    if budget_min is not None:
        ops.append(_number("budget_amount", budget_min, "GreaterThanEqual"))
    if budget_max is not None:
        ops.append(_number("budget_amount", budget_max, "LessThanEqual"))
    if updated_from:
        ops.append(_date(UPDATED_PROP, updated_from, "GreaterThanEqual", False))
    if not ops:
        return None
    return ops[0] if len(ops) == 1 else {"operator": "And", "operands": ops}


def _node_to_gql(node: dict) -> str:
    if "operands" in node:
        inner = ", ".join(_node_to_gql(o) for o in node["operands"])
        return f"{{ operator: {node['operator']}, operands: [{inner}] }}"
    path = json.dumps(node["path"])  # ["cpv"] with double quotes -> valid GraphQL
    parts = [f"path: {path}", f"operator: {node['operator']}"]
    if "valueText" in node:
        parts.append(f"valueText: {json.dumps(node['valueText'])}")
    elif "valueDate" in node:
        parts.append(f"valueDate: {json.dumps(node['valueDate'])}")
    elif "valueNumber" in node:
        parts.append(f"valueNumber: {node['valueNumber']}")
    return "{ " + ", ".join(parts) + " }"


def where_to_gql(where: dict) -> str:
    return f"where: {_node_to_gql(where)}"


def cpv_code_where(code: str) -> dict:
    """WHERE clause that matches documents whose cpv array contains any code
    under the given CPV node (uses its significant prefix, e.g. '45' for '45000000')."""
    return {"path": ["cpv"], "operator": "Like", "valueText": f"{cpv_prefix(code.replace('-', '').ljust(8, '0')[:8])}*"}


def build_sort(sort: str | None) -> list[dict]:
    if not sort:
        return list(_DEFAULT_SORT)
    parts = sort.split()
    field = parts[0] if parts else ""
    order = parts[1].lower() if len(parts) > 1 else "desc"
    if field not in SORT_FIELDS or order not in ("asc", "desc"):
        return list(_DEFAULT_SORT)
    return [{"path": [field], "order": order}]


def sort_to_gql(sort: list[dict]) -> str:
    items = ", ".join(
        f'{{ path: {json.dumps(s["path"])}, order: {s["order"]} }}' for s in sort
    )
    return f"sort: [{items}]"


# ── Filter expressions: OR of condiciones, each an AND of criteria ─────────────
#
# The UI sends one JSON `filter` param:
#   {"groups": [{"cpv": [...], "pub_from": "2026-01-01", ..., "soft": {"cpv": 0.3}}, ...],
#    "updated_from": "2026-08-02"}
# A document matches the expression when it satisfies at least one group (and, if the top-level
# `updated_from` is set, was updated since then: digests use it for "new since the last run").
# Each group carries its own freshness as the criterion `updated_from`. Inside a group a criterion is strict
# (it must hold) unless it is listed in `soft`: then a document that fails it is kept but
# its score is multiplied by (1 - penalty). Weaviate cannot score that, so soft criteria
# are left out of the `where` and applied when re-ranking (`score_doc`).
#
# A group with "negate": true is an exclusion: never a search of its own, it subtracts what it
# matches (all its criteria, strictly) from what the other groups and the terms return:
#   (A or B) and not N1 and not N2.  With no positive group the expression is "all but N".

# criterion key -> the flat params that make it up
CRITERIA = {
    "cpv": ("cpv",), "nuts": ("nuts",), "status": ("status",), "result": ("result",),
    "contract_type": ("contract_type",), "procedure": ("procedure",), "authority": ("authority",),
    "company": ("company",),
    "pub": ("pub_from", "pub_to"), "award": ("award_from", "award_to"), "deadline": ("deadline_from", "deadline_to"),
    "budget": ("budget_min", "budget_max"),
    "updated": ("updated_from",),  # the filtro's freshness: updated in PLACSP on or after this day
}
# company: NIFs of the adjudicataria (the UI's Empresa with role "ganó"; the other roles are the network's).
_LIST_PARAMS = {"cpv", "nuts", "status", "result", "contract_type", "procedure", "authority", "company"}
_NUM_PARAMS = {"budget_min", "budget_max"}
FLAT_PARAMS = tuple(p for ps in CRITERIA.values() for p in ps)
MAX_GROUPS = 8


def _clean_group(raw: dict) -> dict:
    g: dict = {}
    for p in FLAT_PARAMS:
        v = raw.get(p)
        if v is None or v == "" or v == []:
            continue
        if p in _LIST_PARAMS:
            vals = [str(x) for x in (v if isinstance(v, list) else [v]) if str(x)]
            if p == "company":
                vals = [x.replace(" ", "").replace("-", "").replace(".", "").upper() for x in vals]
            if vals:
                g[p] = vals
        elif p in _NUM_PARAMS:
            try:
                g[p] = float(v)
            except (TypeError, ValueError):
                raise ValueError(f"{p} must be a number")
        else:
            g[p] = str(v)[:10]
    soft = {}
    for k, pen in (raw.get("soft") or {}).items():
        if k not in CRITERIA:
            raise ValueError(f"unknown soft criterion {k!r}")
        try:
            pen = float(pen)
        except (TypeError, ValueError):
            raise ValueError(f"penalty for {k} must be a number")
        if _has(g, k):  # a soft flag on an empty criterion means nothing
            soft[k] = min(1.0, max(0.0, pen))
    g["negate"] = bool(raw.get("negate"))
    g["soft"] = {} if g["negate"] else soft  # an exclusion is always strict
    return g


def parse_filter(raw: str | dict) -> dict:
    """Validate a `filter` JSON payload into {"groups": [...], "updated_from": str | None}.
    Raises ValueError with a readable message on bad input."""
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except json.JSONDecodeError as e:
            raise ValueError(f"filter is not valid JSON: {e}")
    if not isinstance(raw, dict):
        raise ValueError("filter must be an object")
    groups = raw.get("groups") or [{}]
    if not isinstance(groups, list) or not all(isinstance(g, dict) for g in groups):
        raise ValueError("filter.groups must be a list of objects")
    if len(groups) > MAX_GROUPS:
        raise ValueError(f"at most {MAX_GROUPS} condiciones")
    upd = raw.get("updated_from")
    return {"groups": [_clean_group(g) for g in groups], "updated_from": str(upd)[:10] if upd else None}


def spec_from_flat(**flat) -> dict:
    """The one-group expression the legacy flat query params describe."""
    upd = flat.pop("updated_from", None)
    return {"groups": [_clean_group(flat)], "updated_from": upd}


def _has(group: dict, key: str) -> bool:
    return any(group.get(p) not in (None, "", []) for p in CRITERIA[key])


def has_soft(spec: dict) -> bool:
    return any(g.get("soft") for g in spec["groups"])


def soft_keys(spec: dict) -> list[str]:
    """The criteria that are soft in some group, in CRITERIA order."""
    keys = {k for g in spec["groups"] for k in (g.get("soft") or {})}
    return [k for k in CRITERIA if k in keys]


def group_where(group: dict, include_soft: bool = False, enforce=()) -> dict | None:
    """AND of the group's criteria; soft ones only when include_soft, or the soft ones named in
    `enforce`."""
    skip = set() if include_soft else set(group.get("soft") or {}) - set(enforce)
    kw = {p: group[p] for k, ps in CRITERIA.items() if k not in skip for p in ps if p in group}
    return build_where(**kw)


def positive_groups(spec: dict) -> list[tuple[int, dict]]:
    return [(i, g) for i, g in enumerate(spec["groups"]) if not g.get("negate")]


def negated_groups(spec: dict) -> list[dict]:
    """The exclusions that exclude something (an empty one would exclude everything: ignored)."""
    return [g for g in spec["groups"] if g.get("negate") and group_where(g) is not None]


def expression_where(spec: dict, strict: bool = False, enforce=()) -> dict | None:
    """Where for the whole expression. strict=True also enforces every soft criterion, and
    `enforce` the soft criteria it names (both used to fetch re-ranking candidates).
    Needs Weaviate >= 1.33 for the Not of the exclusions."""
    parts = [group_where(g, include_soft=strict, enforce=enforce) for _, g in positive_groups(spec)]
    if not parts or any(p is None for p in parts):
        ors = None  # no positive group, or one with no (hard) criteria: it matches everything
    else:
        ors = parts[0] if len(parts) == 1 else {"operator": "Or", "operands": parts}
    upd = build_where(updated_from=spec.get("updated_from"))
    nots = [{"operator": "Not", "operands": [group_where(g)]} for g in negated_groups(spec)]
    ops = [o for o in (upd, ors) if o is not None] + nots
    if not ops:
        return None
    return ops[0] if len(ops) == 1 else {"operator": "And", "operands": ops}


def flat_params(group: dict, updated_from: str | None = None, hard_only: bool = True) -> dict:
    """A group as flat build_where kwargs (for the per-tab facet endpoints)."""
    skip = set(group.get("soft") or {}) if hard_only else set()
    kw = {p: group[p] for k, ps in CRITERIA.items() if k not in skip for p in ps if p in group}
    if updated_from:
        kw["updated_from"] = updated_from
    return kw


# ── Matching one document in Python (mirrors build_where) ────────────────────

def _day(v) -> str:
    return str(v or "")[:10]


def matches(doc: dict, key: str, group: dict) -> bool:
    """Does `doc` (a search hit with the *_code fields) satisfy criterion `key` of `group`?
    An empty criterion always holds."""
    if key == "cpv":
        want = [cpv_prefix(w) for w in group.get("cpv") or []]
        return not want or any(str(c).startswith(w) for c in (doc.get("cpv") or []) for w in want)
    if key == "nuts":
        want = group.get("nuts")
        return not want or any(str(doc.get("nuts") or "").startswith(w) for w in want)
    if key in ("status", "result", "contract_type", "procedure", "authority"):
        want = group.get(key)
        prop = {"status": "status_code", "result": "result_code", "authority": "contracting_authority_id",
                "contract_type": "contract_type_code", "procedure": "procedure_code"}[key]
        return not want or doc.get(prop) in want
    if key == "company":
        want = group.get("company")
        return not want or str(doc.get("adjudicatario_nif") or "").upper() in want
    if key in ("pub", "award", "deadline"):
        lo, hi = CRITERIA[key]
        d = _day(doc.get({"pub": "publication_date", "award": "award_date", "deadline": "submission_deadline"}[key]))
        if group.get(lo) and not (d and d >= group[lo]):
            return False
        if group.get(hi) and not (d and d <= group[hi]):
            return False
        return True
    if key == "updated":
        d = _day(doc.get("updated"))
        return not group.get("updated_from") or bool(d and d >= group["updated_from"])
    if key == "budget":
        b = doc.get("budget_amount")
        if group.get("budget_min") is not None and not (b is not None and b >= group["budget_min"]):
            return False
        if group.get("budget_max") is not None and not (b is not None and b <= group["budget_max"]):
            return False
        return True
    raise KeyError(key)


def score_doc(doc: dict, spec: dict) -> tuple[float, int, list[str]] | None:
    """(multiplier, group index, failed soft criteria) for the best group `doc` satisfies,
    or None when it satisfies none. The multiplier is the product of (1 - penalty) over the
    soft criteria it fails, so 1.0 is an exact match."""
    for g in negated_groups(spec):
        if all(matches(doc, key, g) for key in CRITERIA if _has(g, key)):
            return None  # excluded
    pos = positive_groups(spec)
    if not pos:
        return (1.0, None, [])
    best = None
    for gi, g in pos:
        soft = g.get("soft") or {}
        mult, failed, ok = 1.0, [], True
        for key in CRITERIA:
            if not _has(g, key) or matches(doc, key, g):
                continue
            if key in soft:
                mult *= 1.0 - soft[key]
                failed.append(key)
            else:
                ok = False
                break
        if ok and (best is None or mult > best[0]):
            best = (mult, gi, failed)
    return best


def met_groups(doc: dict, spec: dict) -> list[int]:
    """Indices of every positive group `doc` satisfies: all its hard criteria hold (a failed
    soft criterion only lowers the score). Shown as one colour band per filtro on the result."""
    return [gi for gi, g in positive_groups(spec)
            if all(matches(doc, key, g) for key in CRITERIA
                   if _has(g, key) and key not in (g.get("soft") or {}))]


# ── Search terms: several queries whose scores add up ────────────────────────

# target -> BM25 properties (None = the whole document, hybrid with the vector)
TERM_TARGETS = {
    "all": None,
    "company": ["adjudicatario", "adjudicatario_nif"],
    "authority": ["contracting_authority", "org_top_level"],
}
MAX_TERMS = 5


def parse_terms(raw: str | list) -> list[dict]:
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except json.JSONDecodeError as e:
            raise ValueError(f"terms is not valid JSON: {e}")
    if not isinstance(raw, list):
        raise ValueError("terms must be a list")
    out = []
    for t in raw:
        if not isinstance(t, dict):
            raise ValueError("each term must be an object")
        text = str(t.get("text") or "").strip()
        target = t.get("target") or "all"
        if target not in TERM_TARGETS:
            raise ValueError(f"unknown term target {target!r}")
        if text:
            out.append({"text": text, "target": target})
    if len(out) > MAX_TERMS:
        raise ValueError(f"at most {MAX_TERMS} search terms")
    return out
