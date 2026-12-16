"""A sentence → a filter, by a local model (Ollama), or a refusal for the user. Two targets share one core:

- target "graph" (the contracting network, /api/graph/nl): "Órganos que tuvieron contratos el año pasado"
  becomes {"entity": "authority", "date_from": "2025-01-01", "date_to": "2025-12-31"}, a graph_filter.
- target "search" (the tender search, /api/search/nl): "obras en plazo en Madrid" becomes a search filtro
  (the group of search-ui/src/filters.js: contract_type, status, nuts…) plus, if it has one, a free-text query.

The core keys (CORE_PROPS: cpv, nuts, contract_type, procedure, amount, award and publication dates, a named
authority or company, NIFs) mean the same in both; each target adds its own (TARGET_PROPS: what to list,
roles and Cypher for the graph; state, result, deadline and words for the search). The model sees the keys of
its target only and must answer with JSON in that shape (Ollama structured output): a filter or a refusal.
What the filter's keys cover goes in them (the filter screen's tabs); only what none can say ("órganos que
tuvieron contratos el año pasado", for the network; "un solo licitador") goes in `cypher`: conditions on the
contract `ct`, which graph_filter.check_cypher checks (read only, one expression) and `check` compiles before
they are accepted. A request that is not a filter ("borra los contratos", "escribe un poema", "¿quién
ganará?") is refused with a message.

Configuration (environment):
  NL_OLLAMA_URL   the Ollama that reads the sentences; default ANSWER_OLLAMA_URL; empty: the feature is off
  NL_MODEL        default ANSWER_MODEL, else gemma4:e4b
  NL_KEEP_ALIVE   default 30m
"""
from __future__ import annotations

import json
import os
import re
from datetime import date

import httpx

import graph_filter as gf

NL_OLLAMA_URL = os.getenv("NL_OLLAMA_URL", os.getenv("ANSWER_OLLAMA_URL", "")).rstrip("/")
NL_MODEL = os.getenv("NL_MODEL", os.getenv("ANSWER_MODEL", "gemma4:e4b"))
NL_KEEP_ALIVE = os.getenv("NL_KEEP_ALIVE", "30m")
MAX_CHARS = 400


# A Spanish NIF/CIF/NIE as written in a sentence: B12345678, 12345678Z, X1234567L.
NIF = re.compile(r"\b([A-HJ-NP-SUVW]\d{7}[0-9A-J]|\d{8}[A-Z]|[XYZ]\d{7}[A-Z])\b")


class NLUnavailable(RuntimeError):
    """The model cannot be asked (not configured, not answering)."""


# What the model may answer: exactly this shape (Ollama checks it while generating).
_STR_LIST = {"type": "array", "items": {"type": "string"}}
_STR = {"type": "string"}
CORE_PROPS = {
    "date_from": _STR, "date_to": _STR, "pub_from": _STR, "pub_to": _STR,
    "amount_min": {"type": "number"}, "amount_max": {"type": "number"},
    "cpv": _STR_LIST, "nuts": _STR_LIST,
    "contract_type": {"type": "array", "items": {"type": "string", "enum": list(gf.CONTRACT_TYPES)}},
    "procedure": {"type": "array", "items": {"type": "string", "enum": list(gf.PROCEDURES)}},
    "company_nifs": _STR_LIST, "authority_name": _STR, "company_name": _STR,
}
# The search's own: the tender's state (search-ui/src/codelists/status.json), its result as the filter screen
# groups it (facetGroups.js RESULT_GROUPS), the deadline for offers, and words to search for.
STATUSES = {"PUB": "En plazo", "PRE": "Anuncio previo", "EV": "Pendiente de adjudicación", "ADJ": "Adjudicada",
            "RES": "Resuelta", "ANUL": "Anulada"}
RESULTS = {"adjudicado": ["1", "2", "8", "9", "10", "11"], "desierto": ["3", "6", "7"], "cancelado": ["4", "5"]}
TARGET_PROPS = {
    "graph": {
        "entity": {"type": "string", "enum": list(gf.ENTITIES)}, "role": {"type": "string", "enum": list(gf.ROLES)},
        "cypher": {"type": "array", "items": {"type": "object", "required": ["label", "where"],
                   "properties": {"label": _STR, "where": _STR}}},
        "name": _STR, "is_ute": {"type": "boolean"}, "include_bids": {"type": "boolean"},
        "min_contracts": {"type": "integer"}, "sort": {"type": "string", "enum": list(gf.SORTS)},
    },
    "search": {
        "status": {"type": "array", "items": {"type": "string", "enum": list(STATUSES)}},
        "result": {"type": "array", "items": {"type": "string", "enum": list(RESULTS)}},
        "deadline_from": _STR, "deadline_to": _STR, "query": _STR,
    },
}
TARGETS = tuple(TARGET_PROPS)


def schema(target: str = "graph") -> dict:
    """The JSON shape the model must answer in, for one target."""
    return {
        "type": "object",
        "properties": {
            "kind": {"type": "string", "enum": ["filter", "reject"]},
            "message": _STR,
            "filter": {"type": "object", "properties": {**CORE_PROPS, **TARGET_PROPS[target]}},
        },
        "required": ["kind"],
    }


SCHEMA = schema("graph")

_codes = lambda d: "; ".join(f"{k} {v}" for k, v in d.items())  # noqa: E731

# What the core keys are, in both prompts: codes and place names the model cannot guess.
CORE_KEYS_TEXT = f"""- amount_min, amount_max: importe (presupuesto) del contrato en euros ("más de un millón" → amount_min 1000000).
- cpv: prefijos CPV (45 obras de construcción; 4523 carreteras; 9091 limpieza; 72 informática; 79 servicios a empresas;
  3314 material médico; 1513 alimentación; 0913 combustibles; 50 reparación y mantenimiento; 7131 ingeniería).
- nuts: prefijos NUTS de España (ES30 Madrid; ES51 Cataluña; ES61 Andalucía; ES52 C. Valenciana; ES21 País Vasco;
  ES11 Galicia; ES41 Castilla y León; ES24 Aragón; ES62 Murcia; ES70 Canarias; ES53 Baleares; ES22 Navarra;
  ES42 Castilla-La Mancha; ES43 Extremadura; ES12 Asturias; ES13 Cantabria; ES23 La Rioja; ES613 Córdoba; ES618 Sevilla;
  ES511 Barcelona; ES523 Valencia).
- contract_type: códigos: {_codes(gf.CONTRACT_TYPES)}.
- procedure: códigos: {_codes(gf.PROCEDURES)}."""

SYSTEM = f"""Eres el traductor de filtros de un explorador de contratación pública española (PLACSP).
Conviertes la petición del usuario en un FILTRO en JSON sobre este grafo, o la rechazas.

Grafo (Neo4j):
- (:Authority {{id, name}}) órgano de contratación -[:TENDERED]-> (:Contract)
- (:Contract {{syndication_id, title, expediente, budget_amount (euros), award_date, publication_date,
  contract_type_code, procedure_code}}) -[:HAS_LOT]-> (:Lot {{n_bids = nº de ofertas recibidas}})
- (:Company {{nif, canonical_name, is_ute}}) -[:WON]-> (:Lot) ; (:Company) -[:BID_ON {{outcome}}]-> (:Lot|:Contract)
- (:Company) -[:WON {{amount}}]-> (:Lot {{lot_key, name, amount, n_bids}}) ; BID_ON lleva {{outcome, price, rank, score}}
- (:Lot) -[:CLASSIFIED_AS]-> (:Cpv {{code}}) ; (:Contract) -[:LOCATED_IN]-> (:Nuts {{code}})
- De los registros públicos (DIR3, INVENTE), solo en parte de los nodos: Authority {{official_name, level
  ("Administración del Estado" | "Administración Autonómica" | "Administración Local" | "Universidades" |
  "Otras Instituciones"), entity_type ("Ayuntamiento", "Diputación Provincial o Foral", "Comunidad Autónoma",
  "Ministerio", "Organismo Autónomo", "Universidad", "Entidad de Derecho Público", "Mancomunidad", "Comarca"…),
  root_dir3, root_name (la administración de la que cuelga: "Junta de Andalucía", "Ayuntamiento de Madrid"…)}}
  ; Company {{invente}} (no nulo: entidad del sector público)
- (:Authority) -[:PART_OF]-> (:Authority) depende de ; (:Company) -[:SAME_ENTITY_AS]-> (:Authority) la misma
  entidad pública como adjudicataria y como órgano ; (:Company) -[:SAME_NIF_AS]-> (:Company) mismo NIF escrito de otra forma
Las fechas son cadenas "YYYY-MM-DD…"; la fecha de un contrato es coalesce(ct.award_date, ct.publication_date).
Solo hay contratos ya adjudicados.

Claves del filtro (todas opcionales; usa solo las que la petición pida):
- entity: qué listar: "authority" (órganos, ayuntamientos, ministerios…), "company" (empresas, adjudicatarias,
  licitadoras, UTE), "contract" (contratos, licitaciones, expedientes).
- date_from, date_to: fechas "YYYY-MM-DD" de adjudicación. Hoy es {{today}}.
- pub_from, pub_to: fechas de publicación del anuncio, SOLO si la petición habla de publicación ("publicados en marzo").
{CORE_KEYS_TEXT}
- company_nifs + role: contratos en que participaron esas empresas (NIF), role "won" ganó, "bid" licitó, "any".
- company_name + role: igual, pero la empresa se nombra ("contratos ganados por Ferrovial" → company_name "ferrovial", role "won").
- authority_name: contratos de un órgano que se nombra ("contratos del Ayuntamiento de Madrid" → authority_name
  "ayuntamiento madrid"). No uses name para esto: name es el nombre de lo que se lista.
- name: palabras que contiene el nombre de lo listado ("ayuntamientos" → name "ayuntamiento"; "hospitales" → "hospital").
- is_ute: true solo UTE / uniones temporales. include_bids: true para contar también ofertas no ganadas.
- min_contracts: lo listado tiene al menos N contratos que cumplan el filtro.
- sort: "contracts" (más contratos), "amount" (más importe), "date" (más recientes).
- cypher: SOLO para lo que ninguna clave anterior puede expresar: lista de {{"label": "<la condición en pocas
  palabras>", "where": "<expresión booleana Cypher sobre el contrato ct>"}}. Un contrato pasa si cumple todas.
  "where" es UNA expresión (sin MATCH suelto, RETURN, WITH, CALL, UNWIND ni escrituras); para llegar a otros
  nodos usa EXISTS {{ MATCH ... WHERE ... }} o COUNT {{ ... }} partiendo de ct. Solo estas funciones: coalesce,
  toLower, toUpper, trim, substring, left, right, split, size, toString, toInteger, toFloat, abs, round, date,
  datetime, duration.between, any, all, none, single. Sin comillas invertidas, sin $ y sin "|" (nada de reduce,
  range, replace ni listas por comprensión). Ejemplos de where:
  · un solo licitador: EXISTS {{ MATCH (ct)-[:HAS_LOT]->(l:Lot) WHERE l.n_bids = 1 }}
  · al menos 10 ofertas: EXISTS {{ MATCH (ct)-[:HAS_LOT]->(l:Lot) WHERE l.n_bids >= 10 }}
  · lo ganó una UTE: EXISTS {{ MATCH (co:Company)-[:WON]->(:Lot)<-[:HAS_LOT]-(ct) WHERE co.is_ute }}
  · su órgano tuvo contratos en 2025: EXISTS {{ MATCH (a:Authority)-[:TENDERED]->(ct) WHERE EXISTS {{ MATCH
    (a)-[:TENDERED]->(c2:Contract) WHERE coalesce(c2.award_date, c2.publication_date) >= '2025-01-01'
    AND coalesce(c2.award_date, c2.publication_date) < '2026-01-01' }} }}
  · más de 5 lotes: COUNT {{ (ct)-[:HAS_LOT]->(:Lot) }} > 5
  · de ayuntamientos: EXISTS {{ MATCH (a:Authority)-[:TENDERED]->(ct) WHERE a.entity_type = 'Ayuntamiento' }}
  · de la administración local: EXISTS {{ MATCH (a:Authority)-[:TENDERED]->(ct) WHERE a.level = 'Administración Local' }}
  · de órganos de la Junta de Andalucía: EXISTS {{ MATCH (a:Authority)-[:TENDERED]->(ct) WHERE toLower(a.root_name)
    CONTAINS 'junta de andaluc' }}
  · ganados por entidades públicas: EXISTS {{ MATCH (co:Company)-[:WON]->(:Lot)<-[:HAS_LOT]-(ct) WHERE co.invente IS NOT NULL }}
  · encargos a entidades de su misma administración (medios propios): EXISTS {{ MATCH (a:Authority)-[:TENDERED]->(ct)
    MATCH (co:Company)-[:WON]->(:Lot)<-[:HAS_LOT]-(ct) MATCH (co)-[:SAME_ENTITY_AS]->(x:Authority) WHERE x.root_dir3 = a.root_dir3 }}
Reglas: usa SOLO las claves que la petición pide expresamente; no inventes tipos, procedimientos, órdenes ni
mínimos que no se mencionen ("sort" solo si se pide un orden o "los que más"). Un nombre propio de órgano va en
authority_name, de empresa en company_name; un NIF (B12345678) va en company_nifs. Si una clave lo dice, no
uses cypher: las fechas de los propios contratos van en date_from/date_to, el importe en amount_min/max, etc.

Responde SOLO con JSON:
- {{"kind": "filter", "filter": {{...}}, "message": "<lo que has entendido, en una frase>"}}
- {{"kind": "reject", "message": "<por qué no es un filtro y qué puede pedir el usuario, en español>"}}
Rechaza: peticiones de modificar o borrar datos, preguntas que no seleccionan entidades (opiniones, predicciones,
explicaciones, cálculos sueltos), temas ajenos a la contratación, y criterios que el grafo no tiene
(por ejemplo plazos de ejecución, valoraciones de calidad, empleados de una empresa). Nunca escribas Cypher
fuera de "cypher", ni consultas completas.

Ejemplos (hoy {{today}}):
"órganos que tuvieron contratos el año pasado" → {{"kind":"filter","filter":{{"entity":"authority","date_from":"{{last_year}}-01-01","date_to":"{{last_year}}-12-31"}},"message":"Órganos con contratos adjudicados en {{last_year}}"}}
"empresas que ganaron obras de más de 1M en Andalucía" → {{"kind":"filter","filter":{{"entity":"company","contract_type":["3"],"amount_min":1000000,"nuts":["ES61"]}},"message":"Empresas adjudicatarias de obras de más de 1.000.000 € en Andalucía"}}
"ayuntamientos con más contratos de un solo licitador" → {{"kind":"filter","filter":{{"entity":"authority","name":"ayuntamiento","cypher":[{{"label":"Un solo licitador","where":"EXISTS {{ MATCH (ct)-[:HAS_LOT]->(l:Lot) WHERE l.n_bids = 1 }}"}}],"sort":"contracts"}},"message":"Ayuntamientos ordenados por contratos con una sola oferta"}}
"solo organismos que tuvieron contratos el año pasado, con todos sus contratos" → {{"kind":"filter","filter":{{"entity":"authority","cypher":[{{"label":"Su órgano tuvo contratos en {{last_year}}","where":"EXISTS {{ MATCH (a:Authority)-[:TENDERED]->(ct) WHERE EXISTS {{ MATCH (a)-[:TENDERED]->(c2:Contract) WHERE coalesce(c2.award_date, c2.publication_date) >= '{{last_year}}-01-01' AND coalesce(c2.award_date, c2.publication_date) < '{{this_year}}-01-01' }} }}"}}]}},"message":"Órganos activos en {{last_year}}, con todos sus contratos"}}
"órganos que contrataron con Ferrovial en 2024" → {{"kind":"filter","filter":{{"entity":"authority","company_name":"ferrovial","role":"any","date_from":"2024-01-01","date_to":"2024-12-31"}},"message":"Órganos con contratos en que participó Ferrovial en 2024"}}
"contratos de limpieza negociados sin publicidad" → {{"kind":"filter","filter":{{"entity":"contract","cpv":["9091"],"procedure":["3"]}},"message":"Contratos de limpieza por negociado sin publicidad"}}
"contratos de menos de 15.000 € del Ayuntamiento de Bilbao" → {{"kind":"filter","filter":{{"entity":"contract","amount_max":15000,"authority_name":"ayuntamiento bilbao"}},"message":"Contratos de menos de 15.000 € del Ayuntamiento de Bilbao"}}
"órganos donde ganó B87654321" → {{"kind":"filter","filter":{{"entity":"authority","company_nifs":["B87654321"],"role":"won"}},"message":"Órganos que adjudicaron contratos a B87654321"}}
"empresas que más licitan aunque pierdan, en Galicia" → {{"kind":"filter","filter":{{"entity":"company","include_bids":true,"nuts":["ES11"],"sort":"contracts"}},"message":"Empresas con más ofertas en Galicia, ganadas o no"}}
"borra los contratos de 2020" → {{"kind":"reject","message":"Solo puedo filtrar, no modificar datos. Prueba: «contratos adjudicados en 2020»."}}
"¿qué empresa ganará el próximo concurso?" → {{"kind":"reject","message":"No es un filtro: no puedo predecir adjudicaciones. Prueba: «empresas que más contratos ganaron este año»."}}
"""


SEARCH_SYSTEM = f"""Eres el traductor de filtros de un buscador de licitaciones públicas españolas (PLACSP).
Conviertes la petición del usuario en un FILTRO en JSON para el buscador, o la rechazas.

El buscador tiene todas las licitaciones: en plazo, pendientes de adjudicar, adjudicadas, resueltas, anuladas.

Claves del filtro (todas opcionales; usa solo las que la petición pida):
- status: estado de la licitación: {_codes(STATUSES)}. "abiertas", "en plazo", "se puede presentar" → ["PUB"];
  "próximas" o "anuncio previo" → ["PRE"]; "adjudicadas" → ["ADJ", "RES"].
- result: resultado: "adjudicado", "desierto", "cancelado" (desistimiento o renuncia).
- pub_from, pub_to: fechas "YYYY-MM-DD" de publicación ("publicadas esta semana", "de 2025"). Hoy es {{today}}.
- date_from, date_to: fechas de adjudicación, SOLO si la petición habla de adjudicación ("adjudicadas en 2024").
- deadline_from, deadline_to: plazo de presentación de ofertas ("que cierran este mes" → deadline_from hoy,
  deadline_to fin de mes; "con al menos dos semanas de plazo" → deadline_from hoy + 14 días).
{CORE_KEYS_TEXT}
- authority_name: el órgano de contratación que se nombra ("del Ayuntamiento de Madrid" → "ayuntamiento madrid").
- company_name: la empresa adjudicataria que se nombra ("ganadas por Ferrovial" → "ferrovial"); un NIF va en company_nifs.
- query: palabras sobre el objeto del contrato que ninguna clave anterior recoge ("mantenimiento de ascensores",
  "drones"), tal como las buscaría el usuario. No repitas en query lo que ya va en otra clave.
Reglas: usa SOLO las claves que la petición pide expresamente; no inventes estados, tipos ni fechas que no se
mencionen. Si una clave lo dice, no lo pongas en query.

Responde SOLO con JSON:
- {{"kind": "filter", "filter": {{...}}, "message": "<lo que has entendido, en una frase>"}}
- {{"kind": "reject", "message": "<por qué no es un filtro y qué puede pedir el usuario, en español>"}}
Rechaza: peticiones de modificar o borrar datos, preguntas que no seleccionan licitaciones (opiniones,
predicciones, explicaciones, cálculos sueltos) y temas ajenos a la contratación.

Ejemplos (hoy {{today}}):
"obras en plazo en Madrid de más de un millón" → {{"kind":"filter","filter":{{"status":["PUB"],"contract_type":["3"],"nuts":["ES30"],"amount_min":1000000}},"message":"Obras en plazo en Madrid de más de 1.000.000 €"}}
"licitaciones de limpieza publicadas el año pasado" → {{"kind":"filter","filter":{{"cpv":["9091"],"pub_from":"{{last_year}}-01-01","pub_to":"{{last_year}}-12-31"}},"message":"Limpieza publicada en {{last_year}}"}}
"contratos adjudicados a B12345678 en {{last_year}}" → {{"kind":"filter","filter":{{"company_nifs":["B12345678"],"date_from":"{{last_year}}-01-01","date_to":"{{last_year}}-12-31"}},"message":"Adjudicados a B12345678 en {{last_year}}"}}
"mantenimiento de ascensores del Ayuntamiento de Bilbao que quedaron desiertos" → {{"kind":"filter","filter":{{"query":"mantenimiento de ascensores","authority_name":"ayuntamiento bilbao","result":["desierto"]}},"message":"Mantenimiento de ascensores del Ayuntamiento de Bilbao, desiertos"}}
"borra las licitaciones de 2020" → {{"kind":"reject","message":"Solo puedo filtrar, no modificar datos. Prueba: «licitaciones publicadas en 2020»."}}
"""

PROMPTS = {"graph": SYSTEM, "search": SEARCH_SYSTEM}


def _prompt(today: date, target: str = "graph") -> str:
    return (PROMPTS[target].replace("{today}", today.isoformat()).replace("{last_year}", str(today.year - 1))
            .replace("{this_year}", str(today.year)))


def ask_model(text: str, today: date, target: str = "graph") -> dict:
    """The model's raw answer (a dict). Raises NLUnavailable when it cannot be asked or answers no JSON."""
    if not NL_OLLAMA_URL:
        raise NLUnavailable("El filtro en lenguaje natural no está configurado (NL_OLLAMA_URL)")
    body = {"model": NL_MODEL, "stream": False, "think": False, "keep_alive": NL_KEEP_ALIVE, "format": schema(target),
            "options": {"temperature": 0, "num_ctx": 8192},
            "messages": [{"role": "system", "content": _prompt(today, target)}, {"role": "user", "content": text}]}
    try:
        r = httpx.post(f"{NL_OLLAMA_URL}/api/chat", json=body, timeout=httpx.Timeout(120, connect=10))
        r.raise_for_status()
        content = (r.json().get("message") or {}).get("content") or ""
    except httpx.HTTPError as e:
        raise NLUnavailable(f"El modelo {NL_MODEL} no responde: {type(e).__name__}") from e
    try:
        out = json.loads(content)
    except json.JSONDecodeError as e:
        raise NLUnavailable("El modelo no devolvió JSON") from e
    if not isinstance(out, dict):
        raise NLUnavailable("El modelo no devolvió un objeto JSON")
    return out


def interpret(text: str, today: date | None = None, ask=None, check=None, target: str = "graph") -> dict:
    """The sentence as a filter for `target`, or {"kind": "reject", "message"}.
    graph: {"kind": "filter", "filter" (graph_filter), "description", "message"};
    search: {"kind": "filter", "target": "search", "group" (a filters.js group), "query", "names", "description",
    "message"} (see search_result). `ask(text, today)` stands in for the model in tests. `check(where)` compiles a
    Cypher condition the model wrote: None when it is good, else why not (graph_api.explain_cypher); without it,
    conditions are only checked as text. Raises NLUnavailable."""
    if target not in TARGETS:
        raise ValueError(f"unknown target {target!r}")
    today = today or date.today()
    text = " ".join((text or "").split())
    example = "«órganos con contratos el año pasado»" if target == "graph" else "«obras en plazo en Madrid»"
    if len(text) < 3:
        return {"kind": "reject", "message": f"Escribe qué quieres ver, por ejemplo {example}."}
    if len(text) > MAX_CHARS:
        return {"kind": "reject", "message": f"La petición es demasiado larga (máximo {MAX_CHARS} caracteres)."}
    raw = (ask or (lambda t, d: ask_model(t, d, target)))(text, today)
    nifs = NIF.findall(text.upper())
    if nifs and raw.get("kind") == "filter":
        # NIFs are read from the sentence itself, not trusted to the model's copying; one the model put
        # in a name instead is taken out of it.
        f = dict(raw.get("filter") or {})
        f["company_nifs"] = list(dict.fromkeys([*(f.get("company_nifs") or []), *nifs]))
        for k in ("name", "company_name", "query"):
            if f.get(k) and any(n in str(f[k]).upper() for n in nifs):
                f.pop(k)
        raw = {**raw, "filter": f}
    if raw.get("kind") == "reject":
        return {"kind": "reject", "message": str(raw.get("message") or "No es un filtro.")[:500]}
    if target == "search":
        return search_result(raw.get("filter") or {}, str(raw.get("message") or "")[:300])
    try:
        spec = gf.normalize(raw.get("filter") or {})
    except gf.FilterError as e:
        return {"kind": "reject", "message": f"No he podido construir el filtro: {e}"}
    for c in spec.get("cypher", []) if check else []:
        err = check(c["where"])
        if err:
            return {"kind": "reject", "message": f"No he sabido escribir la condición «{c['label']}» en Cypher ({err}). "
                                                 "Prueba a escribirla en la pestaña Avanzado del filtro."}
    if not spec or set(spec) <= {"sort"}:
        return {"kind": "reject", "message": "No he encontrado ningún criterio de filtro en la petición."}
    spec.setdefault("entity", "contract")
    return {"kind": "filter", "filter": spec, "description": gf.describe(spec),
            "message": str(raw.get("message") or "")[:300]}


# ── The search's filtro ──────────────────────────────────────────────────────

_CORE_KEYS = tuple(CORE_PROPS)
B_LO, B_HI = 1000, 100_000_000     # the budget slider's ends (search-ui filters.js): beyond them, no limit


def _cpv8(prefix: str) -> str:
    """A CPV prefix as the code the search's CPV columns hold: "9091" → "90910000"."""
    return prefix.ljust(8, "0")[:8]


def search_result(f: dict, message: str = "") -> dict:
    """The model's filter (core + search keys) as the search's filtro, or a refusal. The core keys are
    checked by graph_filter.normalize, the search's here. Returns {"kind": "filter", "target": "search",
    "group": {fields of a filters.js group, only those set}, "query": words or "", "names": {authority_name,
    company_name: to resolve to ids (search_api does, with the graph's lookup)}, "description", "message"}.
    A company is always the adjudicataria: the search only knows who won."""
    try:
        core = {k: f.get(k) for k in _CORE_KEYS}
        spec = gf.normalize(core)
        dates = {k: gf._date(f.get(k), k) for k in ("deadline_from", "deadline_to")}
    except gf.FilterError as e:
        return {"kind": "reject", "message": f"No he podido construir el filtro: {e}"}
    if dates["deadline_from"] and dates["deadline_to"] and dates["deadline_from"] > dates["deadline_to"]:
        return {"kind": "reject", "message": "No he podido construir el filtro: el plazo empieza después de acabar"}
    status = [s for s in dict.fromkeys(f.get("status") or []) if s in STATUSES]
    results = [r for r in dict.fromkeys(f.get("result") or []) if r in RESULTS]
    query = gf._text(f.get("query")) or ""
    g: dict = {}
    if spec.get("cpv"):
        g["cpv"] = [_cpv8(c) for c in spec["cpv"]]
    for k in ("nuts", "contract_type", "procedure"):
        if spec.get(k):
            g[k] = spec[k]
    if status:
        g["status"] = status
    if results:
        g["result"] = [c for r in results for c in RESULTS[r]]
    for src, dst in (("pub_from", "pub_from"), ("pub_to", "pub_to"), ("date_from", "award_from"), ("date_to", "award_to")):
        if spec.get(src):
            g[dst] = spec[src]
    for k, v in dates.items():
        if v:
            g[k] = v
    if spec.get("amount_min") is not None and spec["amount_min"] > B_LO:
        g["budget_min"] = str(int(spec["amount_min"]))
    if spec.get("amount_max") is not None and spec["amount_max"] < B_HI:
        g["budget_max"] = str(int(spec["amount_max"]))
    if spec.get("company_nifs"):
        g["company"], g["company_role"] = spec["company_nifs"], "won"
    names = {k: spec[k] for k in ("authority_name", "company_name") if spec.get(k)}
    if not g and not query and not names:
        return {"kind": "reject", "message": "No he encontrado ningún criterio de filtro en la petición."}
    return {"kind": "filter", "target": "search", "group": g, "query": query, "names": names,
            "description": describe_search(g, query), "message": message}


def _span(lo: str | None, hi: str | None, what: str) -> list[str]:
    if lo and hi:
        return [f"{what} entre {lo} y {hi}"]
    return [f"{what} desde {lo}"] if lo else [f"{what} hasta {hi}"] if hi else []


def describe_search(g: dict, query: str = "") -> list[str]:
    """A search filtro in words, one phrase per criterion (names of authorities and companies apart: the
    caller says what they were resolved to)."""
    out = [f"«{query}»"] if query else []
    if g.get("status"):
        out.append("estado: " + ", ".join(STATUSES[s] for s in g["status"]))
    if g.get("result"):
        out.append("resultado: " + ", ".join(r for r, codes in RESULTS.items() if set(codes) <= set(g["result"])))
    out += _span(g.get("pub_from"), g.get("pub_to"), "publicadas")
    out += _span(g.get("award_from"), g.get("award_to"), "adjudicadas")
    out += _span(g.get("deadline_from"), g.get("deadline_to"), "plazo de presentación")
    if g.get("budget_min"):
        out.append(f"presupuesto ≥ {int(g['budget_min']):,} €".replace(",", "."))
    if g.get("budget_max"):
        out.append(f"presupuesto ≤ {int(g['budget_max']):,} €".replace(",", "."))
    if g.get("contract_type"):
        out.append("tipo: " + ", ".join(gf.CONTRACT_TYPES[c] for c in g["contract_type"]))
    if g.get("procedure"):
        out.append("procedimiento: " + ", ".join(gf.PROCEDURES[c] for c in g["procedure"]))
    if g.get("cpv"):
        out.append("CPV " + ", ".join(c.rstrip("0") for c in g["cpv"]))
    if g.get("nuts"):
        out.append("NUTS " + ", ".join(g["nuts"]))
    if g.get("company"):
        out.append("adjudicadas a " + ", ".join(g["company"]))
    return out


def status() -> str:
    """"ok (<model>)", "off" or "error: …", for /api/health."""
    if not NL_OLLAMA_URL:
        return "off"
    try:
        names = [m.get("name") for m in httpx.get(f"{NL_OLLAMA_URL}/api/tags", timeout=10).json().get("models", [])]
        return f"ok ({NL_MODEL})" if NL_MODEL in names else f"error: {NL_MODEL} not pulled"
    except Exception as e:  # noqa: BLE001
        return f"error: {type(e).__name__}"
