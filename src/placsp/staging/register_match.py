"""Authorities and winners against the DIR3 and INVENTE copies (spec 2026-12-01, §6.3, §6.4).

Authority → DIR3, first rule that gives a candidate:
  1 dir3_code   the feed's DIR3 code is a known unit                       scope unit
  2 nif         the shallowest unit carrying the NIF (a tie is ambiguous)  scope entity
  4 name        one unit has exactly the name                              scope unit
  6 name_core   one unit has the name without its office part              scope entity
  7 parent      a body of the feed's parent chain is a known unit          scope parent (no identity)
Authority → INVENTE: 3 the NIF, else the DIR3 code (the feed's or the linked unit's); 5 the exact name.
Name rules (4, 5, 6) need a name of two words or more that is not an office ("Pleno", "Alcaldía"...), a
unique match, and, when the feed gives a parent chain, one parent that is the unit or one of its
ancestors; parents that are no unit (the platform's categories) are not counted. A match that fails
these stays as `rejected`, with the reason.

Winner → INVENTE: the same valid NIF; funds that share their manager's NIF give way to it.
Both sides: a winner and an authority are the same body when the winner's NIF leads to the INVENTE
entity or the DIR3 unit (shallowest with the NIF) the authority is linked to.
Every lookup is recomputed by build: about 13k authorities and 200k winners against 80k register rows
take seconds, so no per-entity lookup state is kept for these two registers.
"""
import collections
import os
import re
import unicodedata

import duckdb
import pyarrow as pa
import pyarrow.parquet as pq

from placsp.core import nif as nifs
from placsp.staging.registers import registers_dir

# Offices, not bodies: a name that is only one of these identifies nothing.
OFFICES = {
    "alcaldia", "alcaldia presidencia", "presidencia", "pleno", "pleno municipal", "junta de gobierno",
    "junta de gobierno local", "comision de gobierno", "consejo de gobierno", "consejo de administracion",
    "consejo rector", "comision ejecutiva", "comite de direccion", "consejo de direccion", "patronato",
    "asamblea general", "junta general", "gerencia", "direccion", "direccion general", "direccion gerencia",
    "gerente", "secretaria general", "secretaria", "intervencion", "tesoreria", "rectorado", "rector",
    "vicerrectorado", "decanato", "organo de contratacion", "mesa de contratacion", "junta de contratacion",
    "servicio de contratacion", "unidad de contratacion", "seccion de contratacion", "contratacion",
    "departamento de contratacion", "area de contratacion", "consejero delegado", "director general",
    "direccion economico financiera", "administracion", "compras", "servicio de compras",
}
_OFFICE_PREFIX = re.compile(r"^(%s) (?:de la|de los|de las|del|de) (.+)$"
                            % "|".join(sorted(map(re.escape, OFFICES), key=len, reverse=True)))
_PARTS = re.compile(r"\s+[-–—/|]\s+|,\s+|\.\s+|[()]")
# What is left once the office is removed must name a body, not a subject ("Dirección General de
# Fomento Empresarial" is no "Fomento Empresarial" of some council).
_BODY_START = re.compile(r"^(ayuntamiento|ajuntament|concello|udala|mancomunidad|mancomunitat|consorcio|consorci|"
                         r"fundacion|fundacio|organismo|organisme|instituto|institut|agencia|centro|centre|"
                         r"universidad|universitat|empresa|sociedad|societat|entidad|entitat|patronato|patronat|"
                         r"cabildo|consell|consejo insular|diputacion|comarca|comunidad|parque|servicio|servei|"
                         r"corporacion|ente|autoridad|camara|tribunal|real|hospital)\b")
_LEGAL_END = re.compile(r"\b(sa|sau|sl|slu|sal|sll|aie|sme|mp|epel|epe|sociedad anonima|sociedad limitada)$")
# Chains of local bodies: only local units can be their parents (not the region named as a place).
_LOCAL_CHAIN = ("entidades locales", "ayuntamientos", "entitats municipals", "administracio local",
                "entitats de l administracio local")
# Administrations themselves: INVENTE lists none, so an INVENTE entity with their NIF borrowed it.
ADMINISTRATIONS = {"CA", "MN", "AY", "DP", "CI", "CO"}
FUND_TYPE = 5           # INVENTE "fondos": they carry their manager's NIF

AUTHORITY_REGISTER = pa.schema([("authority_key", pa.string()), ("register", pa.string()), ("code", pa.string()),
                                ("method", pa.string()), ("scope", pa.string()), ("status", pa.string()),
                                ("reason", pa.string()), ("snapshot", pa.string())])
COMPANY_PUBLIC_ENTITY = pa.schema([("nif_norm", pa.string()), ("nif_clean", pa.string()), ("invente", pa.string()),
                                   ("status", pa.string()), ("snapshot", pa.string())])
COMPANY_AUTHORITY = pa.schema([("nif_norm", pa.string()), ("authority_key", pa.string()), ("via", pa.string())])


def norm(s: str | None) -> str:
    """Lower case, no accents, letters and digits separated by single spaces; runs of single letters
    joined, so "S.A.", "S. A." and "SA" are one word."""
    s = unicodedata.normalize("NFKD", s or "")
    s = "".join(c for c in s if not unicodedata.combining(c)).lower()
    words, run = [], ""
    for w in re.sub(r"[^a-z0-9]+", " ", s).split():
        if len(w) == 1 and w.isalpha():
            run += w
            continue
        if run:
            words.append(run)
            run = ""
        words.append(w)
    return " ".join(words + [run] if run else words)


def usable(n: str) -> bool:
    return len(n.split()) >= 2 and n not in OFFICES


def cores(name: str | None) -> set[str]:
    """The name without its office part: "Alcaldía del Ayuntamiento de X", "Ayuntamiento de X - Pleno"."""
    full, out = norm(name), set()
    m = _OFFICE_PREFIX.match(full)
    if m:
        out.add(m.group(2))
    parts = [norm(p) for p in _PARTS.split(name or "")]
    parts = [p for p in parts if p]
    if len(parts) > 1 and any(p in OFFICES for p in parts):
        rest = [p for p in parts if p not in OFFICES]
        if len(rest) == 1:
            out.add(rest[0])
    return {c for c in out if c != full and usable(c) and (_BODY_START.match(c) or _LEGAL_END.search(c))}


class Registers:
    """The two copies, indexed for lookups."""

    def __init__(self, units: list[dict], entities: list[dict], unit_snapshot=None, entity_snapshot=None):
        self.units = {u["dir3"]: u for u in units}
        self.unit_snapshot, self.entity_snapshot = unit_snapshot, entity_snapshot
        self.unit_by_nif = collections.defaultdict(list)
        self.unit_by_name = collections.defaultdict(list)
        for u in units:
            if u["nif"]:
                self.unit_by_nif[u["nif"]].append(u)
            n = norm(u["name"])
            if usable(n):
                self.unit_by_name[n].append(u)
        self.entities = {e["invente"]: e for e in entities}
        self.ent_by_nif = collections.defaultdict(list)
        self.ent_by_dir3 = collections.defaultdict(list)
        self.ent_by_name = collections.defaultdict(list)
        for e in entities:
            if e["nif"] and nifs.is_valid(e["nif"]):
                self.ent_by_nif[e["nif"]].append(e)
            if e["dir3"]:
                self.ent_by_dir3[e["dir3"]].append(e)
            n = norm(e["name"])
            if usable(n):
                self.ent_by_name[n].append(e)

    @classmethod
    def load(cls, reg_dir: str) -> "Registers":
        con = duckdb.connect()
        def rows(f):
            p = os.path.join(reg_dir, f)
            if not os.path.exists(p):
                return [], None
            res = con.execute(f"SELECT * FROM read_parquet('{p}')")
            cols = [d[0] for d in res.description]
            out = [dict(zip(cols, r)) for r in res.fetchall()]
            return out, max((r["last_seen"] for r in out), default=None)
        (units, us), (ents, es) = rows("public_unit.parquet"), rows("public_entity.parquet")
        return cls(units, ents, us, es)

    def shallowest_by_nif(self, n: str | None) -> list[dict]:
        cands = self.unit_by_nif.get(n or "", [])
        if not cands:
            return []
        top = min(u["depth"] for u in cands)
        return [u for u in cands if u["depth"] == top]

    def entities_by_nif(self, n: str | None) -> list[dict]:
        if any(u["entity_type"] in ADMINISTRATIONS for u in self.shallowest_by_nif(n)):
            return []                               # an administration's NIF, borrowed by an entity
        cands = self.ent_by_nif.get(n or "", [])
        others = [e for e in cands if e["type_code"] != FUND_TYPE]
        return others or cands

    def lineage(self, u: dict) -> tuple[set[str], set[str]]:
        """Codes and names of the unit and its ancestors."""
        chain = [u] + [self.units[a] for a in (u["ancestors"] or []) if a in self.units]
        return {x["dir3"] for x in chain}, {norm(x["name"]) for x in chain}


def _parents(a: dict) -> tuple[set[str], set[str]]:
    ids = {i.strip() for i in (a.get("parent_ids") or []) if i and i.strip()}
    names = {norm(n) for n in (a.get("parent_names") or []) if norm(n)} - {norm(a.get("name"))}
    return ids, names


def _agrees(R: Registers, u: dict, parents) -> bool:
    """True unless the feed's chain names known units of the unit's own administration level and none
    of them is the unit or an ancestor of it. Most chains are the platform's categories ("Sector
    Público") and places ("Región de Murcia" over a council), which neither confirm nor contradict."""
    known = {c for c in _known_parents(parents, R) if R.units[c]["level"] == u["level"]}
    if not known:
        return True
    codes, _ = R.lineage(u)
    return bool(known & codes)


def _known_parents(parents, R: Registers) -> set[str]:
    """The feed's parents that are units: by code, if the chain's names agree with the unit's (the
    platform fills in codes such as LA0011720 for a hundred unrelated bodies), or by a name only one
    unit has. A chain of local bodies keeps only local units."""
    ids, names = parents
    words = {w for n in names for w in n.split()}
    def named(u):
        own = {w for w in norm(u["name"]).split() if len(w) > 3}
        return not names or not own or len(own & words) * 2 >= len(own)
    out = {i for i in ids if i in R.units and named(R.units[i])}
    for n in names:
        c = R.unit_by_name.get(n, [])
        if len(c) == 1:
            out.add(c[0]["dir3"])
    if any(m in n for n in names for m in _LOCAL_CHAIN):
        out = {c for c in out if R.units[c]["level"] == "3"}
    return out


def _name_match(index, names, parents, R, check_parents=True):
    """(candidate, None) if exactly one, else (None, reason)."""
    found = {}
    for n in names:
        for x in index.get(n, []):
            found[x.get("dir3") if "depth" in x else x["invente"]] = x
    if not found:
        return None, None
    if len(found) > 1:
        return None, f"{len(found)} with this name"
    (x,) = found.values()
    if check_parents and not _agrees(R, x, parents):
        return None, "parent chain disagrees"
    return x, None


def match_authority(a: dict, R: Registers) -> list[dict]:
    """The candidate links of one authority (rows of authority_register without the key)."""
    out = []
    row = lambda reg, code, method, scope, status, reason=None: out.append(
        {"register": reg, "code": code, "method": method, "scope": scope, "status": status, "reason": reason,
         "snapshot": R.unit_snapshot if reg == "dir3" else R.entity_snapshot})
    parents = _parents(a)
    names = {norm(n) for n in [a.get("name")] + list(a.get("names") or []) if n}
    names = {n for n in names if usable(n)}
    a_nif = nifs.clean(a.get("nif"))

    unit = None
    if a.get("dir3") and a["dir3"] in R.units:
        unit = R.units[a["dir3"]]
        row("dir3", unit["dir3"], "dir3_code", "unit", "linked")
    if unit is None and a_nif:
        top = R.shallowest_by_nif(a_nif)
        if len(top) == 1:
            unit = top[0]
            row("dir3", unit["dir3"], "nif", "entity", "linked")
        for u in top if len(top) > 1 else []:
            row("dir3", u["dir3"], "nif", "entity", "ambiguous", f"{len(top)} units at the top with this NIF")
        if len(top) > 1:
            unit = False                    # ambiguous by key: names must not decide
    if unit is None:
        unit, why = _name_match(R.unit_by_name, names, parents, R)
        if unit:
            row("dir3", unit["dir3"], "name", "unit", "linked")
        elif why:
            row("dir3", None, "name", "unit", "rejected", why)
    if unit is None:
        core = set().union(*(cores(n) for n in [a.get("name")] + list(a.get("names") or []) if n))
        unit, why = _name_match(R.unit_by_name, core, parents, R)
        if unit:
            row("dir3", unit["dir3"], "name_core", "entity", "linked")
        elif why:
            row("dir3", None, "name_core", "entity", "rejected", why)
    if not unit:
        p = _parent_unit(parents, R)
        if p:
            row("dir3", p["dir3"], "parent", "parent", "linked")

    # INVENTE
    ent = None
    if a_nif:
        cands = R.entities_by_nif(a_nif)
        if len(cands) == 1:
            ent = cands[0]
            row("invente", ent["invente"], "nif", "entity", "linked")
        elif cands:
            ent = False
            for e in cands:
                row("invente", e["invente"], "nif", "entity", "ambiguous", f"{len(cands)} entities with this NIF")
    if ent is None:
        codes = {a.get("dir3")} | ({unit["dir3"]} if unit else set())     # unit: linked, never by parent
        cands = {e["invente"]: e for c in codes if c for e in R.ent_by_dir3.get(c, [])}
        if len(cands) == 1:
            ent = next(iter(cands.values()))
            row("invente", ent["invente"], "dir3_code", "entity", "linked")
        elif cands:
            ent = False
    if ent is None:
        ent, why = _name_match(R.ent_by_name, names, parents, R, check_parents=False)
        if ent:
            row("invente", ent["invente"], "name", "entity", "linked")
        elif why:
            row("invente", None, "name", "entity", "rejected", why)
    return out


def _parent_unit(parents, R: Registers) -> dict | None:
    """The deepest body of the feed's chain that is a known unit (by code, else by a unique exact name)."""
    found = [R.units[c] for c in _known_parents(parents, R)]
    if not found:
        return None
    top = max(u["depth"] for u in found)
    deepest = [u for u in found if u["depth"] == top]
    return deepest[0] if len(deepest) == 1 else None


RULE_ORDER = [("dir3", "dir3_code"), ("dir3", "nif"), ("invente", "nif"), ("invente", "dir3_code"),
              ("dir3", "name"), ("invente", "name"), ("dir3", "name_core"), ("dir3", "parent")]


def run(out_dir: str, data_dir: str) -> dict:
    """Write authority_register, company_public_entity and company_authority into out_dir."""
    R = Registers.load(registers_dir(data_dir))
    con = duckdb.connect()
    cur = lambda t: f"read_parquet('{os.path.join(out_dir, t + '.parquet')}')"
    res = con.execute(f"SELECT authority_key, dir3, nif, name, names, parent_names, parent_ids, tenders "
                      f"FROM {cur('authority')}")
    cols = [d[0] for d in res.description]
    authorities = [dict(zip(cols, r)) for r in res.fetchall()]

    reg_rows, first_rule = [], collections.Counter()
    linked = {}                                     # (register, code) -> authority keys, for both-sides links
    for a in authorities if R.units or R.entities else []:
        rows = match_authority(a, R)
        for r in rows:
            reg_rows.append({"authority_key": a["authority_key"], **r})
            if r["status"] == "linked" and r["scope"] != "parent":
                linked.setdefault((r["register"], r["code"]), []).append(a["authority_key"])
        got = {(r["register"], r["method"]) for r in rows if r["status"] == "linked"}
        first_rule[next((f"{reg}:{m}" for reg, m in RULE_ORDER if (reg, m) in got), "none")] += a["tenders"] or 0
    _write(reg_rows, AUTHORITY_REGISTER, os.path.join(out_dir, "authority_register.parquet"))

    comp_rows, both = [], []
    res = con.execute(f"SELECT nif_norm, nif_clean FROM {cur('company')} WHERE nif_valid")
    for nif_norm, clean in res.fetchall() if (R.units or R.entities) else []:
        ents = R.entities_by_nif(clean)
        if len(ents) == 1:
            comp_rows.append({"nif_norm": nif_norm, "nif_clean": clean, "invente": ents[0]["invente"],
                              "status": "linked", "snapshot": R.entity_snapshot})
            both += [{"nif_norm": nif_norm, "authority_key": k, "via": "invente"}
                     for k in linked.get(("invente", ents[0]["invente"]), [])]
        for e in ents if len(ents) > 1 else []:
            comp_rows.append({"nif_norm": nif_norm, "nif_clean": clean, "invente": e["invente"],
                              "status": "ambiguous", "snapshot": R.entity_snapshot})
        top = R.shallowest_by_nif(clean)
        if len(top) == 1:
            both += [{"nif_norm": nif_norm, "authority_key": k, "via": "dir3"}
                     for k in linked.get(("dir3", top[0]["dir3"]), [])]
    _write(comp_rows, COMPANY_PUBLIC_ENTITY, os.path.join(out_dir, "company_public_entity.parquet"))
    seen, uniq = set(), []
    for b in both:                                  # one pair once, the INVENTE way first
        if (b["nif_norm"], b["authority_key"]) not in seen:
            seen.add((b["nif_norm"], b["authority_key"]))
            uniq.append(b)
    _write(uniq, COMPANY_AUTHORITY, os.path.join(out_dir, "company_authority.parquet"))

    total = sum(first_rule.values()) or 1
    return {"authority_links": sum(1 for r in reg_rows if r["status"] == "linked"),
            "company_public_entity": sum(1 for r in comp_rows if r["status"] == "linked"),
            "company_authority": len(uniq),
            "tenders_by_first_rule": {k: f"{v / total:.1%}" for k, v in first_rule.most_common()}}


def _write(rows: list[dict], schema: pa.Schema, dest: str):
    pq.write_table(pa.Table.from_pylist(rows, schema=schema), dest, compression="zstd")
