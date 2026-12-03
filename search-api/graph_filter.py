"""A filter on the contracting graph, as data: what the explorer's filter panel sends and what the model
turns a sentence into (nl_filter.py). It never carries Cypher: `normalize` keeps only the keys and values it
knows, and `contract_where` / `find_query` write the Cypher themselves with every value as a parameter, so
nothing a user or a model writes reaches the query text.

A filter (every key optional):
  entity          what to list: "authority" | "company" | "contract"        (find only)
  date_from/to    award date (else publication date) of the contracts, "YYYY-MM-DD"
  amount_min/max  contract budget, euros
  cpv             CPV code prefixes of any of its lots: ["45", "9091"]
  nuts            NUTS prefixes of where it is done: ["ES30", "ES51"]
  contract_type   codes: 1 Suministros, 2 Servicios, 3 Obras, 21/22 concesión de servicios, 31/32 de obras…
  procedure       codes: 1 Abierto, 2 Restringido, 3 Negociado sin publicidad, 4 con publicidad, 6 Menor, 9 Abierto simplificado…
  authority_ids   contracts of these authorities
  company_nifs    contracts these companies took part in, as `role`: "won" | "bid" | "any"
  authority_name  contracts of authorities whose name contains these words
  company_name    contracts a company whose name contains these words took part in, as `role`
  max_bids        some lot received at most this many offers (1: a single bidder)
  min_bids        some lot received at least this many offers
  name            the listed entity's name contains these words
  is_ute          companies that are (or are not) joint ventures (UTE)
  include_bids    list companies for the contracts they bid on, not only those they won
  min_contracts   the listed entity has at least this many matching contracts
  sort            "contracts" (default) | "amount" | "date"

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
CONTRACT_KEYS = ("date_from", "date_to", "amount_min", "amount_max", "cpv", "nuts", "contract_type", "procedure",
                 "authority_ids", "company_nifs", "authority_name", "company_name", "role", "max_bids", "min_bids")
KEYS = ("entity", *CONTRACT_KEYS, "name", "is_ute", "include_bids", "min_contracts", "sort")
MAX_LIST = 50


class FilterError(ValueError):
    """A filter that cannot be used; the message is for the user (Spanish)."""


def _date(v, key):
    if v in (None, ""):
        return None
    s = str(v).strip()[:10]
    if re.fullmatch(r"\d{4}", s):                     # a bare year: its first or last day
        s = f"{s}-01-01" if key == "date_from" else f"{s}-12-31"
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
    for k in ("date_from", "date_to"):
        out[k] = _date(spec.get(k), k)
    for k in ("amount_min", "amount_max"):
        out[k] = _num(spec.get(k), k)
    for k in ("max_bids", "min_bids", "min_contracts"):
        out[k] = _num(spec.get(k), k, integer=True)
    out["cpv"] = _codes(spec.get("cpv"), "cpv", r"\d{2,8}")
    out["nuts"] = _codes(spec.get("nuts"), "nuts", r"ES[0-9A-Z]{0,3}")
    out["contract_type"] = _codes(spec.get("contract_type"), "contract_type", r"\d{1,3}", CONTRACT_TYPES)
    out["procedure"] = _codes(spec.get("procedure"), "procedure", r"\d{1,3}", PROCEDURES)
    out["authority_ids"] = _ids(spec.get("authority_ids"), "authority_ids")
    out["company_nifs"] = _ids(spec.get("company_nifs"), "company_nifs")
    for k in ("authority_name", "company_name"):
        out[k] = _text(spec.get(k))
    if out["company_nifs"] or out["company_name"]:
        role = spec.get("role") or "any"
        if role not in ROLES:
            raise FilterError(f"Papel desconocido: {role!r}")
        out["role"] = role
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
    if out.get("date_from") and out.get("date_to") and out["date_from"] > out["date_to"]:
        raise FilterError("La fecha inicial es posterior a la final")
    if out.get("amount_min") is not None and out.get("amount_max") is not None and out["amount_min"] > out["amount_max"]:
        raise FilterError("El importe mínimo es mayor que el máximo")
    if out.get("min_bids") is not None and out.get("max_bids") is not None and out["min_bids"] > out["max_bids"]:
        raise FilterError("El mínimo de ofertas es mayor que el máximo")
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


def contract_where(spec: dict, v: str = "ct") -> tuple[str, dict]:
    """The conditions on the contract bound to `v`, as a Cypher boolean ("true" when there are none) and
    its parameters (all prefixed f_). `spec` must come from normalize()."""
    conds, p = [], {}
    when = f"coalesce({v}.award_date, {v}.publication_date)"
    if "date_from" in spec:
        conds.append(f"{when} >= $f_date_from"); p["f_date_from"] = spec["date_from"]
    if "date_to" in spec:                               # dates may carry a time: compare the day
        conds.append(f"substring({when}, 0, 10) <= $f_date_to"); p["f_date_to"] = spec["date_to"]
    if "amount_min" in spec:
        conds.append(f"{v}.budget_amount >= $f_amount_min"); p["f_amount_min"] = spec["amount_min"]
    if "amount_max" in spec:
        conds.append(f"{v}.budget_amount <= $f_amount_max"); p["f_amount_max"] = spec["amount_max"]
    if "contract_type" in spec:
        conds.append(f"toString({v}.contract_type_code) IN $f_contract_type"); p["f_contract_type"] = spec["contract_type"]
    if "procedure" in spec:
        conds.append(f"toString({v}.procedure_code) IN $f_procedure"); p["f_procedure"] = spec["procedure"]
    if "cpv" in spec:
        conds.append(f"EXISTS {{ MATCH ({v})-[:HAS_LOT]->(:Lot)-[:CLASSIFIED_AS]->(fcp:Cpv) "
                     "WHERE any(x IN $f_cpv WHERE fcp.code STARTS WITH x) }")
        p["f_cpv"] = spec["cpv"]
    if "nuts" in spec:
        conds.append(f"EXISTS {{ MATCH ({v})-[:LOCATED_IN]->(fnu:Nuts) WHERE any(x IN $f_nuts WHERE fnu.code STARTS WITH x) }}")
        p["f_nuts"] = spec["nuts"]
    if "authority_ids" in spec:
        conds.append(f"EXISTS {{ MATCH (fau:Authority)-[:TENDERED]->({v}) WHERE fau.id IN $f_authority_ids }}")
        p["f_authority_ids"] = spec["authority_ids"]
    if "company_nifs" in spec:
        conds.append(_PARTICIPATED[spec.get("role", "any")].format(v=v)); p["f_nifs"] = spec["company_nifs"]
    if "company_name" in spec:
        conds.append(_PARTICIPATED_NAMED[spec.get("role", "any")].format(v=v)); p["f_cwords"] = _words(spec["company_name"])
    if "authority_name" in spec:
        conds.append(f"EXISTS {{ MATCH (fau:Authority)-[:TENDERED]->({v}) "
                     "WHERE all(w IN $f_awords WHERE toLower(coalesce(fau.name, '')) CONTAINS w) }")
        p["f_awords"] = _words(spec["authority_name"])
    if "max_bids" in spec:
        conds.append(f"EXISTS {{ MATCH ({v})-[:HAS_LOT]->(flo:Lot) WHERE flo.n_bids <= $f_max_bids }}"); p["f_max_bids"] = spec["max_bids"]
    if "min_bids" in spec:
        conds.append(f"EXISTS {{ MATCH ({v})-[:HAS_LOT]->(flo:Lot) WHERE flo.n_bids >= $f_min_bids }}"); p["f_min_bids"] = spec["min_bids"]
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


def describe(spec: dict) -> list[str]:
    """The filter in words, one phrase per condition, for the user to check what was understood."""
    out = []
    ent = {"authority": "Órganos de contratación", "company": "Empresas", "contract": "Contratos"}
    if "entity" in spec:
        out.append(ent[spec["entity"]])
    if "date_from" in spec and "date_to" in spec:
        out.append(f"adjudicados entre {spec['date_from']} y {spec['date_to']}")
    elif "date_from" in spec:
        out.append(f"adjudicados desde {spec['date_from']}")
    elif "date_to" in spec:
        out.append(f"adjudicados hasta {spec['date_to']}")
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
    if "max_bids" in spec:
        out.append("un solo licitador" if spec["max_bids"] == 1 else f"como mucho {spec['max_bids']} ofertas")
    if "min_bids" in spec:
        out.append(f"al menos {spec['min_bids']} ofertas")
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
