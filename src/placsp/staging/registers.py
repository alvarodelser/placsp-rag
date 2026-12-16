"""DIR3 and INVENTE: monthly download and the simplified local copies (spec 2026-12-01, §4.2, §4.3, §5).

    registers/dir3/<yyyymmdd>/{age,ccaa,eell,univ,inst}.xlsx   the five unit lists, as published
    registers/dir3/<yyyymmdd>/units.parquet                    their rows, once all five passed the checks
    registers/invente/<yyyymmdd>.json, .parquet                the entity list, and its rows
    registers/public_unit.parquet, public_entity.parquet       the copies matching reads (build)

A snapshot is accepted only if every file parses, has the expected columns and at least 90% of the
previous snapshot's rows; otherwise it is left without its parquet, the previous copy stays in use and
the reason is in REJECTED. A person can drop the files in a new snapshot folder by hand (any name that
says which list it is): the next run checks and accepts them the same way. Old snapshots are kept:
units that leave the lists keep their last row, which is our history of closed units.

Both servers are asked as `placsp-ingest`, a few seconds apart, once a month. A refusal stops that
register for this run and is reported; there is no retry loop and no browser imitation.
"""
import datetime
import glob
import json
import os
import time

import duckdb
import httpx
import structlog

from placsp.core import nif

log = structlog.get_logger(service="placsp")

DIR3_BASE = "https://administracionelectronica.gob.es/ctt/resources/Soluciones/238/Descargas"
# key: (published file name, element id, words that identify a file dropped by hand)
DIR3_FILES = {
    "age": ("Listado Unidades AGE.xlsx", 2741, ("age",)),
    "ccaa": ("Listado Unidades CCAA.xlsx", 2742, ("ccaa",)),
    "eell": ("Listado Unidades EELL.xlsx", 2744, ("eell",)),
    "univ": ("Listado Unidades Universidades.xlsx", 2808, ("univ",)),
    "inst": ("Listado Unidades Institucionales.xlsx", 2810, ("inst",)),
}
INVENTE_URL = "https://www.pap.hacienda.gob.es/Invente2/api/EntidadesSPI"
USER_AGENT = "placsp-ingest"
MIN_DAYS = 25           # a register is asked for again only when its latest snapshot is older
MIN_SHARE = 0.9         # a new snapshot needs this share of the previous one's rows
PAUSE = 5.0             # seconds between two files of one server

# DIR3 columns kept (contacts are not). The unit's name is the column right after its code: the
# file repeats C_DNM_UD_ORGANICA for the unit, its superior, its root and its public-law entity.
_DIR3_COLS = {"C_ID_UD_ORGANICA": "dir3", "C_ID_NIVEL_ADMON": "level", "C_ID_TIPO_ENT_PUBLICA": "entity_type",
              "N_NIVEL_JERARQUICO": "hier_level", "C_ID_AMB_PROVINCIA": "province",
              "C_ID_DEP_UD_SUPERIOR": "parent", "C_ID_DEP_UD_PRINCIPAL": "root",
              "B_SW_DEP_EDP_PRINCIPAL": "is_edp", "C_ID_DEP_EDP_PRINCIPAL": "edp", "C_ID_ESTADO": "state",
              "D_VIG_ALTA_OFICIAL": "created", "NIF_CIF": "nif"}
_DIR3_REQUIRED = ("C_ID_UD_ORGANICA", "C_ID_NIVEL_ADMON", "C_ID_TIPO_ENT_PUBLICA", "C_ID_DEP_UD_SUPERIOR",
                  "C_ID_DEP_UD_PRINCIPAL", "C_ID_ESTADO", "NIF_CIF")
UNIT_COLUMNS = ["dir3", "name", "level", "entity_type", "hier_level", "province", "parent", "root", "is_edp",
                "edp", "state", "created", "nif", "list"]
ENTITY_COLUMNS = ["invente", "name", "nif", "dir3", "type_code", "registered"]
# Catalogues printed in the DIR3 files ("Catálogos de clasificación"); types not listed keep their code.
LEVELS = {"1": "Administración del Estado", "2": "Administración Autonómica", "3": "Administración Local",
          "4": "Universidades", "5": "Otras Instituciones"}
ENTITY_TYPES = {"AE": "Agencia Estatal", "AY": "Ayuntamiento", "CA": "Comunidad Autónoma",
                "CI": "Cabildo o Consell Insular", "CO": "Comarca", "DP": "Diputación Provincial o Foral",
                "EM": "Entidad Local Menor", "EP": "Entidad de Derecho Público", "MA": "Mancomunidad",
                "MN": "Ministerio", "OA": "Organismo Autónomo", "UN": "Universidad"}


class Refused(Exception):
    """The server answered, but not with the register (an error page, a firewall, a short file)."""


def registers_dir(data_dir: str) -> str:
    return os.getenv("PLACSP_REGISTERS_DIR") or os.path.join(data_dir, "registers")


def run(data_dir: str, transport=None, today: datetime.date | None = None, force: bool = False,
        invente: bool = True) -> dict:
    """The registers step: fetch what is due, accept what passes, rebuild the copies."""
    reg = registers_dir(data_dir)
    today = today or datetime.date.today()
    out = {}
    with httpx.Client(timeout=180, transport=transport, follow_redirects=True,
                      headers={"User-Agent": USER_AGENT}) as http:
        out["dir3"] = _guard("dir3", lambda: fetch_dir3(reg, http, today, force))
        out["invente"] = (_guard("invente", lambda: fetch_invente(reg, http, today, force)) if invente
                          else "not fetched (PLACSP_INVENTE_FETCH=0)")
    out["dir3_accepted"] = accept_dir3(reg)
    out["invente_accepted"] = accept_invente(reg)
    out.update(copies(reg))
    log.info("registers", **{k: v for k, v in out.items() if not isinstance(v, (list, dict))})
    return out


def _guard(name, fn):
    try:
        return fn()
    except (Refused, httpx.HTTPError, OSError) as exc:
        log.warning("register_fetch_failed", register=name, error=str(exc))
        return f"failed: {exc}"


def _snapshots(root: str) -> list[str]:
    return sorted(d for d in glob.glob(os.path.join(root, "[0-9]" * 8)) if os.path.isdir(d))


def _due(latest: str | None, today: datetime.date, force: bool) -> bool:
    if force or latest is None:
        return True
    return (today - datetime.datetime.strptime(latest, "%Y%m%d").date()).days >= MIN_DAYS


def _latest_accepted_dir3(reg: str) -> str | None:
    done = [os.path.basename(d) for d in _snapshots(os.path.join(reg, "dir3"))
            if os.path.exists(os.path.join(d, "units.parquet"))]
    return done[-1] if done else None


def fetch_dir3(reg: str, http: httpx.Client, today: datetime.date, force: bool = False) -> str:
    if not _due(_latest_accepted_dir3(reg), today, force):
        return "up to date"
    snap = os.path.join(reg, "dir3", today.strftime("%Y%m%d"))
    os.makedirs(snap, exist_ok=True)
    for i, (key, (name, element, _)) in enumerate(DIR3_FILES.items()):
        if i:
            time.sleep(PAUSE)
        url = f"{DIR3_BASE}/{name.replace(' ', '%20')}?idIniciativa=238&idElemento={element}"
        r = http.get(url)
        if r.status_code != 200 or not r.content.startswith(b"PK"):   # an xlsx is a zip
            raise Refused(f"{key}: HTTP {r.status_code}, {r.headers.get('content-type')}, {len(r.content)} bytes")
        _write(os.path.join(snap, f"{key}.xlsx"), r.content)
    return f"downloaded {os.path.basename(snap)}"


def fetch_invente(reg: str, http: httpx.Client, today: datetime.date, force: bool = False) -> str:
    root = os.path.join(reg, "invente")
    done = sorted(os.path.basename(p)[:8] for p in glob.glob(os.path.join(root, "[0-9]" * 8 + ".parquet")))
    if not _due(done[-1] if done else None, today, force):
        return "up to date"
    r = http.get(INVENTE_URL, headers={"Accept": "application/json"})
    if r.status_code != 200 or "json" not in r.headers.get("content-type", ""):
        raise Refused(f"HTTP {r.status_code}, {r.headers.get('content-type')}, {len(r.content)} bytes")
    _write(os.path.join(root, today.strftime("%Y%m%d") + ".json"), r.content)
    return f"downloaded {today:%Y%m%d}"


def _write(path: str, data: bytes):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path + ".part", "wb") as f:
        f.write(data)
    os.replace(path + ".part", path)


# ── accepting snapshots ─────────────────────────────────────────────────────────────────────────────


def _blank(v):
    if v is None:
        return None
    v = str(v).strip()
    return v or None


def parse_dir3(path: str) -> list[dict]:
    """The rows of one DIR3 unit list; Refused if its columns are not the expected ones."""
    import openpyxl
    try:
        wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    except Exception as exc:  # noqa: BLE001  any unreadable file is a refusal of that file
        raise Refused(f"{os.path.basename(path)}: not a workbook ({exc})")
    try:
        for ws in wb.worksheets:
            ws.reset_dimensions()       # the files declare no size: read-only mode would see nothing
            rows = ws.iter_rows(values_only=True)
            for _, header in zip(range(10), rows):
                header = [_blank(h) for h in (header or ())]
                if "C_ID_UD_ORGANICA" in header:
                    return _dir3_rows(header, rows, os.path.basename(path))
        raise Refused(f"{os.path.basename(path)}: no sheet with C_ID_UD_ORGANICA")
    finally:
        wb.close()


def _dir3_rows(header: list, rows, fname: str) -> list[dict]:
    missing = [c for c in _DIR3_REQUIRED if c not in header]
    if missing:
        raise Refused(f"{fname}: missing columns {missing}")
    at = {}
    for i, h in enumerate(header):
        if h in _DIR3_COLS and _DIR3_COLS[h] not in at:
            at[_DIR3_COLS[h]] = i
    name_at = at["dir3"] + 1
    if not (header[name_at] or "").startswith("C_DNM"):
        raise Refused(f"{fname}: the unit's name does not follow its code")
    out = []
    for r in rows:
        r = list(r or ()) + [None] * (len(header) - len(r or ()))
        code = _blank(r[at["dir3"]])
        if not code or code.endswith("9999999"):    # the list's pseudo-root ("Entidades Locales"): no body
            continue
        row = {k: _blank(r[i]) for k, i in at.items()}
        row["name"] = _blank(r[name_at])
        row["nif"] = nif.clean(row["nif"])
        for k in ("parent", "root", "edp"):          # A99999999, EA9999999...: the lists' pseudo-roots
            if row.get(k) and row[k].endswith("9999999"):
                row[k] = None
        out.append(row)
    return out


def _dir3_kind(fname: str) -> str | None:
    low = fname.lower()
    hits = [k for k, (_, _, words) in DIR3_FILES.items() if any(w in low for w in words)]
    return hits[0] if len(hits) == 1 else None


def accept_dir3(reg: str) -> list[str]:
    """Check every snapshot folder that has no units.parquet yet; return what happened to each."""
    out, prev = [], None
    for snap in _snapshots(os.path.join(reg, "dir3")):
        dest = os.path.join(snap, "units.parquet")
        if os.path.exists(dest):
            prev = dest
            continue
        files = {}
        for p in glob.glob(os.path.join(snap, "*.xlsx")):
            k = _dir3_kind(os.path.basename(p))
            if k:
                files[k] = p
        if set(files) != set(DIR3_FILES):
            out.append(f"{os.path.basename(snap)}: waiting, has {sorted(files)}")
            continue
        try:
            rows = []
            for k, p in sorted(files.items()):
                part = parse_dir3(p)
                _check_share(f"dir3 {k}", len(part), _previous_rows(prev, f"\"list\" = '{k}'"))
                rows += [{**r, "list": k} for r in part]
        except Refused as exc:
            _reject(snap, str(exc))
            out.append(f"{os.path.basename(snap)}: rejected, {exc}")
            continue
        _parquet(rows, UNIT_COLUMNS, dest)
        _clear_reject(snap)
        prev = dest
        out.append(f"{os.path.basename(snap)}: accepted {len(rows)} units")
    return out


def parse_invente(path: str) -> list[dict]:
    try:
        data = json.load(open(path, encoding="utf-8"))
        items = data["EntidadesSPI"] if isinstance(data, dict) else data
        assert isinstance(items, list) and all(isinstance(e, dict) and "codigoInvente" in e for e in items)
    except (ValueError, KeyError, AssertionError, TypeError) as exc:
        raise Refused(f"{os.path.basename(path)}: not the entity list ({exc.__class__.__name__})")
    out = []
    for e in items:
        reg_date = _blank(e.get("fechaAlta"))
        try:
            reg_date = datetime.datetime.strptime(reg_date, "%d/%m/%Y").date().isoformat() if reg_date else None
        except ValueError:
            reg_date = None
        out.append({"invente": _blank(e.get("codigoInvente")), "name": _blank(e.get("nombre")),
                    # blank and whitespace NIFs matched placeholder winners in the test: null
                    "nif": nif.clean(_blank(e.get("nif"))), "dir3": _blank(e.get("codigoDir3")),
                    "type_code": e.get("tipoEnte"), "registered": reg_date})
    return out


def accept_invente(reg: str) -> list[str]:
    root = os.path.join(reg, "invente")
    out, prev = [], None
    for p in sorted(glob.glob(os.path.join(root, "*.json"))):
        dest = p[:-5] + ".parquet"
        if os.path.exists(dest):
            prev = dest
            continue
        try:
            rows = parse_invente(p)
            _check_share("invente", len(rows), _previous_rows(prev))
        except Refused as exc:
            os.replace(p, p + ".rejected")
            _write(p + ".rejected.txt", str(exc).encode())
            out.append(f"{os.path.basename(p)}: rejected, {exc}")
            continue
        _parquet(rows, ENTITY_COLUMNS, dest)
        prev = dest
        out.append(f"{os.path.basename(p)}: accepted {len(rows)} entities")
    return out


def _previous_rows(prev: str | None, where: str = "true") -> int:
    if not prev:
        return 0
    return duckdb.connect().execute(f"SELECT count(*) FROM read_parquet('{prev}') WHERE {where}").fetchone()[0]


def _check_share(what: str, n: int, before: int):
    if n == 0 or n < MIN_SHARE * before:
        raise Refused(f"{what}: {n} rows, the previous copy had {before}")


def _reject(snap: str, why: str):
    _write(os.path.join(snap, "REJECTED"), why.encode())


def _clear_reject(snap: str):
    p = os.path.join(snap, "REJECTED")
    if os.path.exists(p):
        os.remove(p)


def _parquet(rows: list[dict], columns: list[str], dest: str):
    import pyarrow as pa
    import pyarrow.parquet as pq
    types = {"type_code": pa.int32()}
    table = pa.table({c: pa.array([r.get(c) for r in rows], types.get(c, pa.string())) for c in columns})
    pq.write_table(table, dest + ".part", compression="zstd")
    os.replace(dest + ".part", dest)


# ── the copies ──────────────────────────────────────────────────────────────────────────────────────


def copies(reg: str) -> dict:
    """public_unit: every unit ever seen, with its latest row, first/last snapshot and its ancestors.
    public_entity: every INVENTE entity ever seen, the same way. Missing registers give empty tables."""
    con = duckdb.connect()
    snaps = [p for p in sorted(glob.glob(os.path.join(reg, "dir3", "*", "units.parquet")))]
    if snaps:
        con.execute(f"""
            CREATE TABLE u AS SELECT *, regexp_extract(filename, '(\\d{{8}})/units\\.parquet$', 1) AS snap
            FROM read_parquet({snaps!r}, filename=true)""")
    else:
        con.execute("CREATE TABLE u AS SELECT " + ", ".join(f"NULL::VARCHAR AS {c}" for c in UNIT_COLUMNS)
                    + ", NULL::VARCHAR AS snap WHERE false")
    latest = con.execute("SELECT max(snap) FROM u").fetchone()[0]
    units = con.execute(f"""
        SELECT {', '.join(f'arg_max({c}, snap) AS {c}' for c in UNIT_COLUMNS if c != 'dir3')}, dir3,
               min(snap) AS first_seen, max(snap) AS last_seen, max(snap) = '{latest}' AS listed
        FROM u GROUP BY dir3""").fetchall()
    cols = [d[0] for d in con.description]
    units = [dict(zip(cols, r)) for r in units]
    by = {u["dir3"]: u for u in units}
    for u in units:
        chain, seen, p = [], {u["dir3"]}, u["parent"]
        while p and p in by and p not in seen:     # a unit whose parent is unknown keeps a short chain
            chain.append(p)
            seen.add(p)
            p = by[p]["parent"]
        u["ancestors"] = chain                      # nearest first
        u["depth"] = len(chain)
    import pyarrow as pa
    import pyarrow.parquet as pq
    os.makedirs(reg, exist_ok=True)
    unit_cols = UNIT_COLUMNS + ["first_seen", "last_seen", "listed", "depth", "ancestors"]
    types = {"listed": pa.bool_(), "depth": pa.int32(), "ancestors": pa.list_(pa.string())}
    pq.write_table(pa.table({c: pa.array([u[c] for u in units], types.get(c, pa.string())) for c in unit_cols}),
                   os.path.join(reg, "public_unit.parquet"))

    ents = sorted(glob.glob(os.path.join(reg, "invente", "[0-9]" * 8 + ".parquet")))
    if ents:
        con.execute(f"""
            CREATE TABLE e AS SELECT *, regexp_extract(filename, '(\\d{{8}})\\.parquet$', 1) AS snap
            FROM read_parquet({ents!r}, filename=true)""")
    else:
        con.execute("CREATE TABLE e (invente VARCHAR, name VARCHAR, nif VARCHAR, dir3 VARCHAR, type_code INTEGER, "
                    "registered VARCHAR, snap VARCHAR)")
    elatest = con.execute("SELECT max(snap) FROM e").fetchone()[0]
    con.execute(f"""
        COPY (SELECT invente, {', '.join(f'arg_max({c}, snap) AS {c}' for c in ENTITY_COLUMNS if c != 'invente')},
                     min(snap) AS first_seen, max(snap) AS last_seen, max(snap) = '{elatest}' AS listed
              FROM e GROUP BY invente ORDER BY invente)
        TO '{os.path.join(reg, "public_entity.parquet")}' (FORMAT parquet)""")
    n_ent = con.execute("SELECT count(DISTINCT invente) FROM e").fetchone()[0]
    return {"units": len(units), "dir3_snapshot": latest, "entities": n_ent, "invente_snapshot": elatest}
