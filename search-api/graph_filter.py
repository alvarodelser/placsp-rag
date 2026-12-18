"""A filter on the contracting graph, as data: what the explorer's filter panel sends and what the model
turns a sentence into (nl_filter.py). `normalize` keeps only the keys and values it knows, and
`contract_where` / `find_query` write the Cypher themselves with every value as a parameter. The one
exception is `cypher`: conditions written in Cypher, for what no other key can say. Each is a boolean
expression on the contract `ct`, checked by `check_cypher` (no writes, procedures, clauses or comments, and
it cannot close the parentheses it is put in) and the queries run in read-only transactions (graph_api).

A filter (every key optional):
  entity          what to list: "authority" | "company" | "contract"        (find only)
  pub_from/to     publication date of the contracts, "YYYY-MM-DD"
  award_from/to   award date of the contracts
  date_from/to    legacy: award date, else publication date (what the model and old saved filters send;
                  the UI reads it as the award range)
  amount_min/max  contract budget, euros
  cpv             CPV code prefixes of any of its lots: ["45", "9091"]
  nuts            NUTS prefixes of where it is done: ["ES30", "ES51"]
  contract_type   codes: 1 Suministros, 2 Servicios, 3 Obras, 21/22 concesión de servicios, 31/32 de obras…
  procedure       codes: 1 Abierto, 2 Restringido, 3 Negociado sin publicidad, 4 con publicidad, 6 Menor, 9 Abierto simplificado…
  authority_ids   contracts of these authorities
  syndication_ids these contracts only (at most MAX_LIST): what a search within a node found, added to the map
  company_nifs    contracts these companies took part in, as `role`: "won" | "bid" | "any"
  authority_name  contracts of authorities whose name contains these words
  company_name    contracts a company whose name contains these words took part in, as `role`
  cypher          conditions in Cypher on the contract `ct`, all of which must hold:
                  [{"label": "Un solo licitador", "where": "EXISTS { MATCH (ct)-[:HAS_LOT]->(l:Lot) WHERE l.n_bids = 1 }"}]
  name            the listed entity's name contains these words
  is_ute          companies that are (or are not) joint ventures (UTE)
  include_bids    list companies for the contracts they bid on, not only those they won
  min_contracts   the listed entity has at least this many matching contracts
  sort            "contracts" (default) | "amount" | "date"
  groups          an OR of filters, like the tender search's filtros: [{<contract keys>, "negate": bool}, ...].
                  A contract passes when it meets every top-level contract key, at least one group without
                  `negate` (each an AND of its keys; one with no keys lets everything through) and none of the
                  groups with `negate` (exclusions; an empty one is ignored, as in the search).
                  normalize() moves each group's `cypher` to the top-level list, tagged {"group": i}, so a
                  filter's Cypher conditions are always at the top (graph_api.cypher_slot looks there).

Pure (stdlib only): tested without a database.
"""
from __future__ import annotations

import re
from datetime import date

ENTITIES = ("authority", "company", "contract")
ROLES = ("won", "bid", "any")
SORTS = ("contracts", "amount", "date")
CONTRACT_TYPES = {"1": "Suministros", "2": "Servicios", "21": "Gestión de Servicios Públicos", "22": "Concesión de Servicios",
                  "3": "Obras", "31": "Concesión de Obras Públicas", "32": "Concesión de Obras", "40": "Colaboración público-privada",
                  "50": "Patrimonial", "7": "Administrativo especial", "8": "Privado"}
PROCEDURES = {"1": "Abierto", "2": "Restringido", "3": "Negociado sin publicidad", "4": "Negociado con publicidad",
              "5": "Diálogo competitivo", "6": "Contrato menor", "7": "Derivado de acuerdo marco", "8": "Concurso de proyectos",
              "9": "Abierto simplificado", "10": "Asociación para la innovación", "12": "Sistema dinámico de adquisición",
              "13": "Licitación con negociación", "100": "Normas internas", "999": "Otros"}
DATE_KEYS = ("date_from", "date_to", "pub_from", "pub_to", "award_from", "award_to")
CONTRACT_KEYS = ("date_from", "date_to", "pub_from", "pub_to", "award_from", "award_to", "amount_min", "amount_max", "cpv", "nuts", "contract_type", "procedure",
                 "authority_ids", "syndication_ids", "company_nifs", "authority_name", "company_name", "role", "cypher", "groups")
GROUP_KEYS = tuple(k for k in CONTRACT_KEYS if k != "groups")
KEYS = ("entity", *CONTRACT_KEYS, "name", "is_ute", "include_bids", "min_contracts", "sort")
MAX_GROUPS = 8
MAX_LIST = 50
MAX_CYPHER = 5            # conditions in one filter
MAX_CYPHER_CHARS = 1500   # characters in one condition


class FilterError(ValueError):
    """A filter that cannot be used; the message is for the user (Spanish)."""


def _date(v, key):
    if v in (None, ""):
        return None
    s = str(v).strip()[:10]
    if re.fullmatch(r"\d{4}", s):                     # a bare year: its first or last day
        s = f"{s}-01-01" if key.endswith("_from") else f"{s}-12-31"
    try:
        return date.fromisoformat(s).isoformat()
    except ValueError:
        raise FilterError(f"Fecha no válida en {key}: {v!r}") from None


def _num(v, key, integer=False):
    if v in (None, ""):
        return None
    try:
        x = float(str(v).replace(",", ".")) if isinstance(v, str) else float(v)
    except (TypeError, ValueError):
        raise FilterError(f"Número no válido en {key}: {v!r}") from None
    if x < 0:
        raise FilterError(f"{key} no puede ser negativo")
    return int(x) if integer else x


def _codes(v, key, pattern, known=None):
    if v in (None, "", []):
        return None
    items = v if isinstance(v, list) else [v]
    out = []
    for it in items[:MAX_LIST]:
        s = re.sub(r"[\s.\-]", "", str(it)).upper()
        if key == "cpv":
            s = s.rstrip("0") or s[:2]                # 45000000 is the division "45"
        if not re.fullmatch(pattern, s):
            raise FilterError(f"Código no válido en {key}: {it!r}")
        if known is not None and s not in known:
            raise FilterError(f"Código desconocido en {key}: {it!r}")
        if s not in out:
            out.append(s)
    return out or None


def _ids(v, key):
    if v in (None, "", []):
        return None
    items = v if isinstance(v, list) else [v]
    out = [str(x).strip() for x in items[:MAX_LIST] if str(x).strip()]
    if key == "company_nifs":
        out = [re.sub(r"[\s.\-]", "", x).upper() for x in out]
    if any(len(x) > 300 for x in out):
        raise FilterError(f"Identificador demasiado largo en {key}")
    return out or None


def _text(v):
    return re.sub(r"\s+", " ", str(v or "")).strip()[:120] or None


def _words(text: str) -> list[str]:
    return [w for w in text.lower().split() if w][:8]


# A condition is checked as text before it reaches a query, on its code (strings blanked out):
# - no clause that writes, calls a procedure, returns, chains queries, loads files or administers;
# - no function but those listed (an allowlist: plugins such as GDS or APOC add functions, and a name in
#   backquotes would get past any list of forbidden namespaces), and none that loops or multiplies text
#   (range, reduce, replace), so one row's expression stays small: the server's timeout is only checked
#   between rows, and an expression that builds a huge list or string runs on, past it, eating the heap;
# - no backquotes, parameters ($), comprehensions (|), comments or ";"; brackets balanced, never closing one
#   opened outside the condition, and nested at most MAX_CYPHER_DEPTH deep;
# and the queries run in read-only sessions (graph_api.read_session), which the server enforces.
_CYPHER_FORBIDDEN = re.compile(
    r"\b(CREATE|MERGE|DELETE|DETACH|SET|REMOVE|DROP|LOAD|CSV|CALL|FOREACH|RETURN|UNION|WITH|USE|FINISH|YIELD|SHOW|"
    r"GRANT|DENY|REVOKE|ALTER|RENAME|START|STOP|TERMINATE|ENABLE|IMPORT|PERIODIC|TRANSACTIONS|INSERT|ORDER|LIMIT|SKIP|UNWIND)\b"
    r"|\b(db|dbms|apoc|gds|tx|genai|n10s)\s*\.", re.IGNORECASE)
_STARTS_ENDS_WITH = re.compile(r"\b(STARTS|ENDS)\s+WITH\b", re.IGNORECASE)
_CALL = re.compile(r"\b([A-Za-z_]\w*(?:\s*\.\s*[A-Za-z_]\w*)*)\s*\(")
# Words a "(" may follow that are not function calls.
_BEFORE_PAREN = {"match", "optional", "where", "and", "or", "xor", "not", "in", "is", "case", "when", "then", "else", "exists"}
CYPHER_FUNCTIONS = {
    "coalesce", "tolower", "toupper", "trim", "ltrim", "rtrim", "btrim", "substring", "left", "right", "split",
    "size", "length", "char_length", "character_length", "normalize", "isempty", "isnan",
    "tostring", "tostringornull", "tointeger", "tointegerornull", "tofloat", "tofloatornull", "toboolean", "tobooleanornull",
    "abs", "ceil", "floor", "round", "sign", "head", "last", "labels", "type", "keys", "elementid", "id",
    "startnode", "endnode", "nodes", "relationships",
    "date", "datetime", "localdatetime", "time", "localtime", "duration", "date.truncate", "datetime.truncate",
    "duration.between", "duration.inmonths", "duration.indays", "duration.inseconds",
    "point", "point.distance", "point.withinbbox", "any", "all", "none", "single",
}
QUANTIFIERS = {"any", "all", "none", "single"}
MAX_CYPHER_DEPTH = 12     # nested brackets
MAX_QUANTIFIERS = 3       # any/all/none/single: nested over literal lists, they multiply
_PAIRS = {")": "(", "}": "{", "]": "["}


def check_cypher(where) -> str:
    """A condition in Cypher, trimmed, if it is one boolean expression that can only read and stays small;
    raises FilterError (saying why) otherwise. See the rules above."""
    s = str(where or "").strip()
    if not s:
        raise FilterError("La condición Cypher está vacía")
    if len(s) > MAX_CYPHER_CHARS:
        raise FilterError(f"La condición Cypher es demasiado larga (máximo {MAX_CYPHER_CHARS} caracteres)")
    code, stack, i = [], [], 0
    while i < len(s):
        c = s[i]
        if c in "'\"":                               # a string, to its closing quote
            j = i + 1
            while j < len(s) and s[j] != c:
                j += 2 if s[j] == "\\" else 1
            if j >= len(s):
                raise FilterError("La condición Cypher tiene una cadena sin cerrar")
            code.append(" 'x' ")
            i = j + 1
            continue
        if s.startswith("//", i) or s.startswith("/*", i):
            raise FilterError("La condición Cypher no puede llevar comentarios")
        if c in ";`$|":
            raise FilterError(f"La condición Cypher no puede llevar «{c}»")
        if c in "({[":
            stack.append(c)
            if len(stack) > MAX_CYPHER_DEPTH:
                raise FilterError(f"La condición Cypher anida demasiado (máximo {MAX_CYPHER_DEPTH} niveles)")
        elif c in ")}]":
            if not stack or stack.pop() != _PAIRS[c]:
                raise FilterError("La condición Cypher tiene paréntesis o llaves sin pareja")
        code.append(c)
        i += 1
    if stack:
        raise FilterError("La condición Cypher tiene paréntesis o llaves sin cerrar")
    text = _STARTS_ENDS_WITH.sub(r"\1 _", "".join(code))
    bad = _CYPHER_FORBIDDEN.search(text)
    if bad:
        raise FilterError(f"La condición Cypher solo puede leer: «{bad.group(0).strip()}» no está permitido")
    names = [re.sub(r"\s+", "", m.group(1)).lower() for m in _CALL.finditer(text)]
    for n in names:
        if n not in _BEFORE_PAREN and n not in CYPHER_FUNCTIONS:
            raise FilterError(f"La función «{n}» no está permitida en una condición Cypher")
    if sum(n in QUANTIFIERS for n in names) > MAX_QUANTIFIERS:
        raise FilterError(f"Como mucho {MAX_QUANTIFIERS} any/all/none/single en una condición Cypher")
    return s


def _cypher(v, group: int | None = None) -> list[dict] | None:
    """Conditions in canonical form; `group` tags them all with a group's index, else each keeps the
    "group" it came with (a filter normalized before)."""
    if v in (None, "", []):
        return None
    items = v if isinstance(v, list) else [v]
    if len(items) > MAX_CYPHER:
        raise FilterError(f"Como mucho {MAX_CYPHER} condiciones Cypher")
    out = []
    for it in items:
        if isinstance(it, str):
            it = {"where": it}
        if not isinstance(it, dict):
            raise FilterError("Cada condición Cypher es un objeto {label, where}")
        if not str(it.get("where") or "").strip():
            continue
        where = check_cypher(it.get("where"))
        g = group if group is not None else it.get("group")
        c = {"label": _text(it.get("label")) or where[:80], "where": where}
        if g is not None:
            if not isinstance(g, int) or isinstance(g, bool) or not 0 <= g < MAX_GROUPS:
                raise FilterError("Condición Cypher de un filtro que no existe")
            c["group"] = g
        if all((x["where"], x.get("group")) != (where, g) for x in out):
            out.append(c)
    return out or None


def _contract_terms(spec: dict, out: dict) -> None:
    """The contract keys of `spec`, checked, into `out` (cypher apart: the caller places it)."""
    for k in DATE_KEYS:
        out[k] = _date(spec.get(k), k)
    for k in ("amount_min", "amount_max"):
        out[k] = _num(spec.get(k), k)
    out["cpv"] = _codes(spec.get("cpv"), "cpv", r"\d{2,8}")
    out["nuts"] = _codes(spec.get("nuts"), "nuts", r"ES[0-9A-Z]{0,3}")
    out["contract_type"] = _codes(spec.get("contract_type"), "contract_type", r"\d{1,3}", CONTRACT_TYPES)
    out["procedure"] = _codes(spec.get("procedure"), "procedure", r"\d{1,3}", PROCEDURES)
    out["authority_ids"] = _ids(spec.get("authority_ids"), "authority_ids")
    out["company_nifs"] = _ids(spec.get("company_nifs"), "company_nifs")
    out["syndication_ids"] = _ids(spec.get("syndication_ids"), "syndication_ids")
    for k in ("authority_name", "company_name"):
        out[k] = _text(spec.get(k))
    if out["company_nifs"] or out["company_name"]:
        role = spec.get("role") or "any"
        if role not in ROLES:
            raise FilterError(f"Papel desconocido: {role!r}")
        out["role"] = role


def _check_ranges(out: dict) -> None:
    for lo, hi in (("date_from", "date_to"), ("pub_from", "pub_to"), ("award_from", "award_to")):
        if out.get(lo) and out.get(hi) and out[lo] > out[hi]:
            raise FilterError("La fecha inicial es posterior a la final")
    if out.get("amount_min") is not None and out.get("amount_max") is not None and out["amount_min"] > out["amount_max"]:
        raise FilterError("El importe mínimo es mayor que el máximo")


def _groups(v, cypher: list[dict]) -> list[dict] | None:
    """The OR of groups, checked. Each group's Cypher conditions join `cypher` (in place), tagged with its
    index; conditions already tagged (a filter normalized before) follow their group. An exclusion with no
    terms is dropped (it would exclude everything); so are the groups when none excludes or narrows (an
    empty positive group lets everything through)."""
    if v in (None, "", []):
        return None
    if not isinstance(v, list) or not all(isinstance(g, dict) for g in v):
        raise FilterError("Los filtros deben ser una lista de objetos")
    if len(v) > MAX_GROUPS:
        raise FilterError(f"Como mucho {MAX_GROUPS} filtros")
    tagged = [c for c in cypher if "group" in c]
    cypher[:] = [c for c in cypher if "group" not in c]
    out = []
    for j, raw in enumerate(v):
        g: dict = {}
        _contract_terms(raw, g)
        g = {k: x for k, x in g.items() if x is not None}
        _check_ranges(g)
        conds = [*(_cypher(raw.get("cypher")) or []), *(c for c in tagged if c["group"] == j)]
        if raw.get("negate") in (True, "true", "1", 1):
            if not g and not conds:
                continue
            g["negate"] = True
        cypher += [{**c, "group": len(out)} for c in conds]
        out.append(g)
    if any(c["group"] >= len(v) for c in tagged):
        raise FilterError("Condición Cypher de un filtro que no existe")
    if not any(g.get("negate") or len(g) for g in out) and not any("group" in c for c in cypher):
        return None
    return out


def normalize(spec: dict | None) -> dict:
    """The filter with its values checked and in canonical form; empty values dropped, unknown keys
    ignored. Raises FilterError when a value is wrong (the message says which)."""
    if not spec:
        return {}
    if not isinstance(spec, dict):
        raise FilterError("El filtro debe ser un objeto")
    out: dict = {}
    if spec.get("entity") not in (None, ""):
        if spec["entity"] not in ENTITIES:
            raise FilterError(f"Entidad desconocida: {spec['entity']!r}")
        out["entity"] = spec["entity"]
    _contract_terms(spec, out)
    out["min_contracts"] = _num(spec.get("min_contracts"), "min_contracts", integer=True)
    cypher = _cypher(spec.get("cypher")) or []
    out["groups"] = _groups(spec.get("groups"), cypher)
    n = len(out["groups"] or [])
    if any("group" in c and c["group"] >= n for c in cypher):
        raise FilterError("Condición Cypher de un filtro que no existe")
    if len(cypher) > MAX_CYPHER:
        raise FilterError(f"Como mucho {MAX_CYPHER} condiciones Cypher")
    out["cypher"] = cypher or None
    out["name"] = _text(spec.get("name"))
    if spec.get("is_ute") is not None:
        out["is_ute"] = spec["is_ute"] in (True, "true", "1", 1)
    if spec.get("include_bids") in (True, "true", "1", 1):
        out["include_bids"] = True
    if spec.get("sort") not in (None, ""):
        if spec["sort"] not in SORTS:
            raise FilterError(f"Orden desconocido: {spec['sort']!r}")
        out["sort"] = spec["sort"]
    out = {k: v for k, v in out.items() if v is not None}
    _check_ranges(out)
    return out


def has_contract_terms(spec: dict) -> bool:
    return any(k in spec for k in CONTRACT_KEYS if k != "role")


_PARTICIPATED = {
    "won": "EXISTS {{ MATCH (fco:Company)-[:WON]->(:Lot)<-[:HAS_LOT]-({v}) WHERE fco.nif IN $f_nifs }}",
    "bid": ("(EXISTS {{ MATCH (fco:Company)-[:BID_ON]->(:Lot)<-[:HAS_LOT]-({v}) WHERE fco.nif IN $f_nifs }}"
            " OR EXISTS {{ MATCH (fco:Company)-[:BID_ON]->({v}) WHERE fco.nif IN $f_nifs }})"),
}
_PARTICIPATED["any"] = f"({_PARTICIPATED['won']} OR {_PARTICIPATED['bid']})"
_NAMED = "all(w IN $f_cwords WHERE toLower(coalesce(fco.canonical_name, '')) CONTAINS w)"
_PARTICIPATED_NAMED = {k: v.replace("fco.nif IN $f_nifs", _NAMED) for k, v in _PARTICIPATED.items()}


def _terms_where(spec: dict, v: str, px: str, cypher: list[dict]) -> tuple[list[str], dict]:
    """The conditions of one set of contract keys on `v`, with parameters named px + key."""
    conds, p = [], {}

    def add(cond: str, key: str, value):
        conds.append(cond.replace("$f_", f"${px}")); p[px + key] = value

    when = f"coalesce({v}.award_date, {v}.publication_date)"
    # dates may carry a time: the lower bound compares as text (a day sorts before its times), the upper the day
    for key, expr in (("date", when), ("pub", f"{v}.publication_date"), ("award", f"{v}.award_date")):
        if f"{key}_from" in spec:
            add(f"{expr} >= $f_{key}_from", f"{key}_from", spec[f"{key}_from"])
        if f"{key}_to" in spec:
            add(f"substring({expr}, 0, 10) <= $f_{key}_to", f"{key}_to", spec[f"{key}_to"])
    if "amount_min" in spec:
        add(f"{v}.budget_amount >= $f_amount_min", "amount_min", spec["amount_min"])
    if "amount_max" in spec:
        add(f"{v}.budget_amount <= $f_amount_max", "amount_max", spec["amount_max"])
    if "contract_type" in spec:
        add(f"toString({v}.contract_type_code) IN $f_contract_type", "contract_type", spec["contract_type"])
    if "procedure" in spec:
        add(f"toString({v}.procedure_code) IN $f_procedure", "procedure", spec["procedure"])
    if "cpv" in spec:
        add(f"EXISTS {{ MATCH ({v})-[:HAS_LOT]->(:Lot)-[:CLASSIFIED_AS]->(fcp:Cpv) "
            "WHERE any(x IN $f_cpv WHERE fcp.code STARTS WITH x) }", "cpv", spec["cpv"])
    if "nuts" in spec:
        add(f"EXISTS {{ MATCH ({v})-[:LOCATED_IN]->(fnu:Nuts) WHERE any(x IN $f_nuts WHERE fnu.code STARTS WITH x) }}",
            "nuts", spec["nuts"])
    if "authority_ids" in spec:
        add(f"EXISTS {{ MATCH (fau:Authority)-[:TENDERED]->({v}) WHERE fau.id IN $f_authority_ids }}",
            "authority_ids", spec["authority_ids"])
    if "syndication_ids" in spec:
        add(f"{v}.syndication_id IN $f_syndication_ids", "syndication_ids", spec["syndication_ids"])
    if "company_nifs" in spec:
        add(_PARTICIPATED[spec.get("role", "any")].format(v=v), "nifs", spec["company_nifs"])
    if "company_name" in spec:
        add(_PARTICIPATED_NAMED[spec.get("role", "any")].format(v=v), "cwords", _words(spec["company_name"]))
    if "authority_name" in spec:
        add(f"EXISTS {{ MATCH (fau:Authority)-[:TENDERED]->({v}) "
            "WHERE all(w IN $f_awords WHERE toLower(coalesce(fau.name, '')) CONTAINS w) }", "awords", _words(spec["authority_name"]))
    if cypher:                                         # written on `ct`: the contract must have that name
        if v != "ct":
            raise ValueError("Cypher conditions need the contract bound to ct")
        conds += [f"({c['where']})" for c in cypher]
    return conds, p


def contract_where(spec: dict, v: str = "ct") -> tuple[str, dict]:
    """The conditions on the contract bound to `v`, as a Cypher boolean ("true" when there are none) and
    its parameters (all prefixed f_; a group's f_g<i>_). `spec` must come from normalize()."""
    cypher = spec.get("cypher") or []
    conds, p = _terms_where(spec, v, "f_", [c for c in cypher if "group" not in c])
    ors = []
    for i, g in enumerate(spec.get("groups") or []):
        gc, gp = _terms_where(g, v, f"f_g{i}_", [c for c in cypher if c.get("group") == i])
        p.update(gp)
        clause = " AND ".join(gc) or "true"
        if g.get("negate"):
            conds.append(f"NOT ({clause})")
        else:
            ors.append(clause)
    if ors and "true" not in ors:                      # an empty filtro lets every contract through
        conds.append(ors[0] if len(ors) == 1 else "(" + " OR ".join(f"({c})" for c in ors) + ")")
    return (" AND ".join(conds) or "true"), p


def _name_cond(var: str, prop: str, spec: dict, p: dict) -> str:
    if "name" not in spec:
        return "true"
    p["f_words"] = _words(spec["name"])
    return f"all(w IN $f_words WHERE toLower(coalesce({var}.{prop}, '')) CONTAINS w)"


def find_query(spec: dict, limit: int = 50) -> tuple[str, dict]:
    """The Cypher that lists the entities a filter describes, with their counts, and its parameters.
    Rows: {kind, id, name, contracts, amount, last}. `spec` must come from normalize() and name an entity."""
    entity = spec.get("entity")
    if entity not in ENTITIES:
        raise FilterError("Falta qué listar: órganos, empresas o contratos")
    where, p = contract_where(spec)
    p["f_limit"] = max(1, min(int(limit), 500))
    p["f_min"] = spec.get("min_contracts", 1)
    order = {"contracts": "contracts DESC, amount DESC", "amount": "amount DESC, contracts DESC",
             "date": "last DESC, contracts DESC"}[spec.get("sort", "contracts")]
    when = "coalesce(ct.award_date, ct.publication_date)"
    if entity == "contract":
        name = _name_cond("ct", "title", spec, p)
        order = {"amount": "amount DESC", "contracts": "last DESC", "date": "last DESC"}[spec.get("sort", "date")]
        q = (f"MATCH (ct:Contract) WHERE {where} AND {name}\n"
             f"RETURN 'contract' AS kind, ct.syndication_id AS id, coalesce(ct.title, ct.expediente) AS name, "
             f"1 AS contracts, ct.budget_amount AS amount, {when} AS last\n"
             f"ORDER BY {order} LIMIT $f_limit")
        return q, p
    if entity == "authority":
        name = _name_cond("au", "name", spec, p)
        q = (f"MATCH (au:Authority)-[:TENDERED]->(ct:Contract) WHERE {name} AND {where}\n"
             f"WITH au, count(DISTINCT ct) AS contracts, sum(ct.budget_amount) AS amount, max({when}) AS last\n"
             f"WHERE contracts >= $f_min\n"
             f"RETURN 'authority' AS kind, au.id AS id, au.name AS name, contracts, amount, last\n"
             f"ORDER BY {order} LIMIT $f_limit")
        return q, p
    name = _name_cond("co", "canonical_name", spec, p)
    ute = "true"
    if "is_ute" in spec:
        ute = "coalesce(co.is_ute, false) = $f_is_ute"; p["f_is_ute"] = spec["is_ute"]
    # A company is listed for the contracts it won; with include_bids, for those it bid on too.
    cond = f"WHERE {name} AND {ute} AND {where}"
    branches = [f"MATCH (co:Company)-[:WON]->(:Lot)<-[:HAS_LOT]-(ct:Contract) {cond} RETURN co, ct"]
    if spec.get("include_bids"):
        branches += [f"MATCH (co:Company)-[:BID_ON]->(:Lot)<-[:HAS_LOT]-(ct:Contract) {cond} RETURN co, ct",
                     f"MATCH (co:Company)-[:BID_ON]->(ct:Contract) {cond} RETURN co, ct"]
    q = ("CALL { " + "\n        UNION ".join(branches) + " }\n"
         f"WITH co, count(DISTINCT ct) AS contracts, sum(ct.budget_amount) AS amount, max({when}) AS last\n"
         f"WHERE contracts >= $f_min\n"
         f"RETURN 'company' AS kind, co.nif AS id, coalesce(co.canonical_name, co.nif) AS name, contracts, amount, last\n"
         f"ORDER BY {order} LIMIT $f_limit")
    return q, p


def _range(spec: dict, key: str, verb: str) -> list[str]:
    lo, hi = spec.get(f"{key}_from"), spec.get(f"{key}_to")
    if lo and hi:
        return [f"{verb} entre {lo} y {hi}"]
    return [f"{verb} desde {lo}"] if lo else [f"{verb} hasta {hi}"] if hi else []


def _describe_terms(spec: dict) -> list[str]:
    out = _range(spec, "date", "adjudicados") + _range(spec, "award", "adjudicados") + _range(spec, "pub", "publicados")
    if "amount_min" in spec:
        out.append(f"importe ≥ {spec['amount_min']:,.0f} €".replace(",", "."))
    if "amount_max" in spec:
        out.append(f"importe ≤ {spec['amount_max']:,.0f} €".replace(",", "."))
    if "contract_type" in spec:
        out.append("tipo: " + ", ".join(CONTRACT_TYPES[c] for c in spec["contract_type"]))
    if "procedure" in spec:
        out.append("procedimiento: " + ", ".join(PROCEDURES[c] for c in spec["procedure"]))
    if "cpv" in spec:
        out.append("CPV " + ", ".join(spec["cpv"]))
    if "nuts" in spec:
        out.append("NUTS " + ", ".join(spec["nuts"]))
    if "authority_ids" in spec:
        out.append(f"de {len(spec['authority_ids'])} órgano(s) elegido(s)")
    verb = {"won": "ganados por", "bid": "licitados por", "any": "con participación de"}[spec.get("role", "any")]
    if "company_nifs" in spec:
        out.append(f"{verb} {', '.join(spec['company_nifs'])}")
    if "company_name" in spec:
        out.append(f"{verb} una empresa «{spec['company_name']}»")
    if "authority_name" in spec:
        out.append(f"del órgano «{spec['authority_name']}»")
    return out


def describe(spec: dict) -> list[str]:
    """The filter in words, one phrase per condition, for the user to check what was understood."""
    out = []
    ent = {"authority": "Órganos de contratación", "company": "Empresas", "contract": "Contratos"}
    if "entity" in spec:
        out.append(ent[spec["entity"]])
    out += _describe_terms(spec)
    cypher = spec.get("cypher") or []
    out += [c["label"] for c in cypher if "group" not in c]
    for i, g in enumerate(spec.get("groups") or []):
        words = _describe_terms(g) + [c["label"] for c in cypher if c.get("group") == i]
        head = f"excepto Filtro {i + 1}" if g.get("negate") else f"Filtro {i + 1}"
        out.append(f"{head}: {', '.join(words)}" if words else f"{head}: todos los contratos")
    if "name" in spec:
        out.append(f"nombre contiene «{spec['name']}»")
    if "is_ute" in spec:
        out.append("solo UTE" if spec["is_ute"] else "sin UTE")
    if spec.get("include_bids"):
        out.append("contando ofertas no ganadas")
    if spec.get("min_contracts", 1) > 1:
        out.append(f"al menos {spec['min_contracts']} contratos")
    if "sort" in spec:
        out.append({"contracts": "por nº de contratos", "amount": "por importe", "date": "más recientes primero"}[spec["sort"]])
    return out
