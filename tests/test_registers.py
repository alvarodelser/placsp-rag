"""DIR3 and INVENTE: fetch, acceptance, copies, matching, enrich. Invented units, entities and NIFs."""
import datetime
import io
import json
import os

import duckdb
import httpx
import openpyxl
import pyarrow as pa
import pyarrow.parquet as pq
import pytest

from placsp.core.nif import is_entity
from placsp.staging import enrich, register_match, registers
from placsp.staging.register_match import Registers, cores, match_authority

TODAY = datetime.date(2026, 12, 16)


def _nif(stem: str) -> str:
    """A NIF with a right check character for a letter and seven digits."""
    return next(stem + c for c in "0123456789ABCDEFGHIJ" if is_entity(stem + c))


COUNCIL, SOCIETY, FUND = _nif("P2800001"), _nif("A2800002"), _nif("V2800003")
HEADER = [None, "C_ID_UD_ORGANICA", "C_DNM_UD_ORGANICA", "C_ID_NIVEL_ADMON", "C_ID_TIPO_ENT_PUBLICA",
          "N_NIVEL_JERARQUICO", "C_ID_DEP_UD_SUPERIOR", "C_DNM_UD_ORGANICA", "C_ID_DEP_UD_PRINCIPAL",
          "C_DNM_UD_ORGANICA", "B_SW_DEP_EDP_PRINCIPAL", "C_ID_DEP_EDP_PRINCIPAL", "C_DNM_UD_ORGANICA",
          "C_ID_ESTADO", "D_VIG_ALTA_OFICIAL", "NIF_CIF", "CONTACTOS"]
UNITS = [  # code, name, parent, root, nif
    ("LA9999999", "Entidades Locales", None, None, None),
    ("L01000001", "Ayuntamiento de Villaficticia", "LA9999999", "L01000001", COUNCIL),
    ("LA0000002", "Área de Urbanismo de Villaficticia", "L01000001", "L01000001", COUNCIL),
    ("LA0000003", "Servicio de Licencias de Villaficticia", "LA0000002", "L01000001", COUNCIL),
    ("LA0000004", "Consejo de Administración", "L01000001", "L01000001", None),
]


def _xlsx(units, header=HEADER, extra=0) -> bytes:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.append([])
    ws.append(header)
    for code, name, parent, root, nif in units:
        ws.append([None, code, name, "3", "AY", "1", parent or "", "", root or code, "", "N", "", "", "V", "",
                   nif or "", "alcalde@example.org"])
    for i in range(extra):
        ws.append([None, f"LX{i:07d}", f"Unidad de relleno {i}", "3", "", "2", "L01000001", "", "L01000001", "",
                   "N", "", "", "V", "", "", ""])
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


ENTITIES = [
    {"codigoInvente": "INV00000001", "nombre": "Sociedad Municipal de Aguas de Villaficticia, S.A.",
     "nif": SOCIETY, "codigoDir3": "LA0000009", "tipoEnte": 12, "fechaAlta": "01/02/2003"},
    {"codigoInvente": "INV00000002", "nombre": "Fondo de Inversión Ficticio", "nif": SOCIETY, "codigoDir3": "",
     "tipoEnte": 5, "fechaAlta": "01/02/2010"},
    {"codigoInvente": "INV00000003", "nombre": "Fundación Ejemplo", "nif": "  ", "codigoDir3": "",
     "tipoEnte": 6, "fechaAlta": ""},
]


class _Servers:
    def __init__(self, dir3=None, invente=None):
        self.calls = []
        self.dir3 = dir3 or (lambda key: httpx.Response(200, content=_xlsx(UNITS)))
        self.invente = invente or (lambda: httpx.Response(200, json={"EntidadesSPI": ENTITIES}))

    def __call__(self, req):
        self.calls.append(str(req.url))
        assert req.headers["user-agent"] == "placsp-ingest"
        if "Invente2" in str(req.url):
            return self.invente()
        return self.dir3(str(req.url))


@pytest.fixture(autouse=True)
def _fast(monkeypatch, tmp_path):
    monkeypatch.setattr(registers, "PAUSE", 0)
    monkeypatch.delenv("PLACSP_REGISTERS_DIR", raising=False)


def test_fetch_accept_and_copy(tmp_path):
    d = str(tmp_path)
    srv = _Servers()
    out = registers.run(d, transport=httpx.MockTransport(srv), today=TODAY)
    assert out["dir3"] == "downloaded 20261216" and out["invente"] == "downloaded 20261216"
    assert len(srv.calls) == 6
    con = duckdb.connect()
    units = {r[0]: r for r in con.execute(
        f"SELECT dir3, nif, depth, ancestors, parent FROM read_parquet('{d}/registers/public_unit.parquet')").fetchall()}
    assert "LA9999999" not in units                                  # the list's pseudo-root is no body
    assert units["LA0000003"][2:] == (2, ["LA0000002", "L01000001"], "LA0000002")
    assert units["L01000001"][2:] == (0, [], None)
    cols = [c[0] for c in con.execute(f"DESCRIBE SELECT * FROM read_parquet('{d}/registers/dir3/20261216/units.parquet')").fetchall()]
    assert "CONTACTOS" not in cols and "contacts" not in cols        # contacts are never kept
    ents = dict(con.execute(f"SELECT invente, nif FROM read_parquet('{d}/registers/public_entity.parquet')").fetchall())
    assert ents["INV00000003"] is None                               # a blank NIF is null
    # A month has not passed: nothing is asked for again.
    again = registers.run(d, transport=httpx.MockTransport(srv), today=TODAY + datetime.timedelta(days=3))
    assert again["dir3"] == again["invente"] == "up to date" and len(srv.calls) == 6


def test_refusal_keeps_the_previous_copy(tmp_path):
    d = str(tmp_path)
    registers.run(d, transport=httpx.MockTransport(_Servers()), today=TODAY)
    later = TODAY + datetime.timedelta(days=31)
    html = lambda *a: httpx.Response(200, html="<html>Request rejected</html>")
    out = registers.run(d, transport=httpx.MockTransport(_Servers(dir3=html, invente=html)), today=later)
    assert out["dir3"].startswith("failed") and out["invente"].startswith("failed")
    assert out["units"] == 4 and out["dir3_snapshot"] == "20261216" and out["entities"] == 3


def test_short_snapshot_is_rejected(tmp_path):
    d = str(tmp_path)
    full = lambda url: httpx.Response(200, content=_xlsx(UNITS, extra=40))
    registers.run(d, transport=httpx.MockTransport(_Servers(dir3=full)), today=TODAY)
    later = TODAY + datetime.timedelta(days=31)
    out = registers.run(d, transport=httpx.MockTransport(_Servers()), today=later)
    assert any("rejected" in x for x in out["dir3_accepted"])
    assert os.path.exists(f"{d}/registers/dir3/20270116/REJECTED") and out["dir3_snapshot"] == "20261216"


def test_missing_columns_and_bad_json_are_refused(tmp_path):
    p = tmp_path / "age.xlsx"
    p.write_bytes(_xlsx(UNITS, header=[h if h != "NIF_CIF" else "OTRA" for h in HEADER]))
    with pytest.raises(registers.Refused):
        registers.parse_dir3(str(p))
    j = tmp_path / "x.json"
    j.write_text('{"error": "too many requests"}')
    with pytest.raises(registers.Refused):
        registers.parse_invente(str(j))


def test_files_dropped_by_hand_are_accepted(tmp_path):
    snap = tmp_path / "registers" / "dir3" / "20261201"
    snap.mkdir(parents=True)
    for k, (name, _, _) in registers.DIR3_FILES.items():
        (snap / name).write_bytes(_xlsx(UNITS))
    assert registers.accept_dir3(str(tmp_path / "registers")) == ["20261201: accepted 20 units"]


# ── matching ───────────────────────────────────────────────────────────────────────────────────────

def _unit(code, name, parent=None, nif=None, level="3", ancestors=(), etype="AY"):
    return {"dir3": code, "name": name, "parent": parent, "root": (list(ancestors) or [code])[-1], "nif": nif,
            "level": level, "entity_type": etype, "depth": len(ancestors), "ancestors": list(ancestors),
            "last_seen": "20261216"}


R_UNITS = [
    _unit("L1", "Ayuntamiento de Villaficticia", nif=COUNCIL),
    _unit("LA2", "Área de Urbanismo de Villaficticia", "L1", COUNCIL, ancestors=["L1"]),
    _unit("LA3", "Consejo de Administración", "L1", ancestors=["L1"]),
    _unit("L4", "Ayuntamiento de Otrapuebla", nif=_nif("P2800004")),
    _unit("LA5", "Servicio de Deportes", "L4", ancestors=["L4"]),
    _unit("LA6", "Servicio de Deportes", "L1", ancestors=["L1"]),
    _unit("LA7", "Patronato de Cultura de Otrapuebla", "L4", ancestors=["L4"]),
    _unit("A1", "Comunidad Ficticia", level="2", etype="CA"),
    _unit("T1", "Unidad Compartida Uno", nif=_nif("S2800005")),
    _unit("T2", "Unidad Compartida Dos", nif=_nif("S2800005")),
]
R_ENTS = [{"invente": "INV1", "name": "Sociedad Municipal de Aguas de Villaficticia, S.A.", "nif": SOCIETY,
           "dir3": "LA9", "type_code": 12, "last_seen": "20261216"},
          {"invente": "INV2", "name": "Fondo de Inversión Ficticio", "nif": SOCIETY, "dir3": None, "type_code": 5,
           "last_seen": "20261216"}]


@pytest.fixture
def R():
    return Registers(R_UNITS, R_ENTS, "20261216", "20261216")


def _links(a, R):
    return {(r["register"], r["method"], r["status"]): (r["code"], r["scope"]) for r in match_authority(a, R)}


def test_rules_by_key(R):
    assert _links({"dir3": "LA2", "nif": COUNCIL}, R) == {("dir3", "dir3_code", "linked"): ("LA2", "unit")}
    # Many units share the council's NIF: the shallowest one, as the entity.
    assert _links({"dir3": "GONE", "nif": COUNCIL}, R) == {("dir3", "nif", "linked"): ("L1", "entity")}
    tie = match_authority({"nif": _nif("S2800005"), "name": "Unidad Compartida Uno"}, R)
    assert {r["status"] for r in tie} == {"ambiguous"} and len(tie) == 2      # and names do not decide
    # INVENTE by NIF: the fund that shares the company's NIF gives way to it.
    assert _links({"nif": SOCIETY}, R)[("invente", "nif", "linked")] == ("INV1", "entity")


def test_rules_by_name(R):
    a = {"name": "AYUNTAMIENTO DE VILLAFICTICIA", "parent_names": ["Sector Público", "Entidades Locales"]}
    assert _links(a, R)[("dir3", "name", "linked")] == ("L1", "unit")         # categories are no parent
    assert ("dir3", "name", "linked") not in _links({"name": "Consejo de Administración"}, R)   # an office
    homonym = _links({"name": "Servicio de Deportes"}, R)
    assert homonym[("dir3", "name", "rejected")] == (None, "unit")
    # A known unit of the same level in the chain must be the unit or an ancestor...
    wrong = {"name": "Patronato de Cultura de Otrapuebla", "parent_names": ["Ayuntamiento de Villaficticia"]}
    assert ("dir3", "name", "rejected") in _links(wrong, R)
    right = {"name": "Patronato de Cultura de Otrapuebla", "parent_names": ["Ayuntamiento de Otrapuebla"]}
    assert _links(right, R)[("dir3", "name", "linked")] == ("LA7", "unit")
    # ...while a place of another level ("Comunidad Ficticia" over a council) does not count.
    place = {"name": "Patronato de Cultura de Otrapuebla", "parent_names": ["Comunidad Ficticia"]}
    assert ("dir3", "name", "linked") in _links(place, R)
    office = {"name": "Alcaldía del Ayuntamiento de Villaficticia"}
    assert _links(office, R)[("dir3", "name_core", "linked")] == ("L1", "entity")
    assert _links({"name": "Sociedad Municipal de Aguas de Villaficticia SA"}, R)[("invente", "name", "linked")] == \
        ("INV1", "entity")


def test_parent_scope_is_no_identity(R):
    a = {"name": "Negociado Desconocido", "parent_names": ["Área de Urbanismo de Villaficticia"]}
    assert _links(a, R) == {("dir3", "parent", "linked"): ("LA2", "parent")}


def test_cores():
    assert cores("Junta de Gobierno Local del Ayuntamiento de Villa Uno") == {"ayuntamiento de villa uno"}
    assert cores("Ayuntamiento de Villa Uno - Pleno") == {"ayuntamiento de villa uno"}
    assert cores("Ayuntamiento de Villa Uno") == set()


# ── build tables and enrich ─────────────────────────────────────────────────────────────────────────

def _parquet(path, rows, schema):
    pq.write_table(pa.Table.from_pylist(rows, schema=schema), path)


S, LS = pa.string(), pa.list_(pa.string())
AUTH = pa.schema([("authority_key", S), ("dir3", S), ("nif", S), ("name", S), ("names", LS),
                  ("parent_names", LS), ("parent_ids", LS), ("tenders", pa.int64())])
COMP = pa.schema([("nif_norm", S), ("nif_clean", S), ("nif_valid", pa.bool_()), ("graph_nifs", LS),
                  ("awards", pa.int64())])
GID = pa.schema([("graph_id", S), ("authority_key", S), ("tenders", pa.int64())])


def _staging(d, authorities, companies, graph_ids):
    cur = os.path.join(d, "current")
    os.makedirs(cur, exist_ok=True)
    _parquet(f"{cur}/authority.parquet", authorities, AUTH)
    _parquet(f"{cur}/company.parquet", companies, COMP)
    _parquet(f"{cur}/authority_graph_id.parquet", graph_ids, GID)
    reg = os.path.join(d, "registers")
    os.makedirs(reg, exist_ok=True)
    unit_schema = pa.schema([(k, S) for k in ("dir3", "name", "parent", "root", "nif", "level", "entity_type",
                                               "last_seen")] + [("depth", pa.int32()), ("ancestors", LS)])
    _parquet(f"{reg}/public_unit.parquet", R_UNITS, unit_schema)
    ent_schema = pa.schema([(k, S) for k in ("invente", "name", "nif", "dir3", "last_seen")] + [("type_code", pa.int32())])
    _parquet(f"{reg}/public_entity.parquet", R_ENTS, ent_schema)
    register_match.run(cur, d)


class _Graph:
    def __init__(self, authorities, companies):
        self.a, self.c, self.writes = set(authorities), set(companies), []

    def authority_ids(self): return self.a
    def company_nifs(self): return self.c
    def write_authorities(self, rows): self.writes += [("authority", r) for r in rows]
    def write_companies(self, rows): self.writes += [("company", r) for r in rows]


def _a(key, **kw):
    return {"authority_key": key, "dir3": None, "nif": None, "name": None, "names": [], "parent_names": [],
            "parent_ids": [], "tenders": 1, **kw}


def test_enrich_writes_changes_only_and_clears(tmp_path):
    d = str(tmp_path)
    auths = [_a("DIR3:L1", dir3="L1", nif=COUNCIL), _a("DIR3:LA2", dir3="LA2"), _a("NIF:" + SOCIETY, nif=SOCIETY)]
    comps = [{"nif_norm": COUNCIL, "nif_clean": COUNCIL, "nif_valid": True, "graph_nifs": [COUNCIL], "awards": 9},
             {"nif_norm": "ES" + COUNCIL, "nif_clean": COUNCIL, "nif_valid": True, "graph_nifs": ["ES" + COUNCIL],
              "awards": 1},
             {"nif_norm": SOCIETY, "nif_clean": SOCIETY, "nif_valid": True, "graph_nifs": [SOCIETY], "awards": 3}]
    gids = [{"graph_id": "L1", "authority_key": "DIR3:L1", "tenders": 5},
            {"graph_id": "LA2", "authority_key": "DIR3:LA2", "tenders": 2},
            {"graph_id": SOCIETY, "authority_key": "NIF:" + SOCIETY, "tenders": 1}]
    _staging(d, auths, comps, gids)
    g = _Graph({"L1", "LA2"}, {COUNCIL, "ES" + COUNCIL, SOCIETY})
    out = enrich.run(d, g)
    w = {(k, r["id"]): r for k, r in g.writes}
    assert out["authorities_not_in_graph"] == 1                          # never created
    assert w[("authority", "LA2")]["part_of"] == [{"to": "L1", "via": "L1"}]
    assert w[("authority", "L1")]["props"]["official_name"] == "Ayuntamiento de Villaficticia"
    assert w[("company", COUNCIL)]["same_entity"] == [{"to": "L1", "via": "dir3"}]   # buys and wins
    assert w[("company", "ES" + COUNCIL)]["same_nif"] == [{"to": COUNCIL}]
    assert w[("company", SOCIETY)]["props"]["invente"] == "INV1"
    # Nothing changed: nothing written.
    g2 = _Graph(g.a, g.c)
    assert enrich.run(d, g2)["authority_written"] == 0 and g2.writes == []
    # The society's authority appears in the graph: it is written now, and nothing else.
    g3 = _Graph(g.a | {SOCIETY}, g.c)
    enrich.run(d, g3)
    assert {(k, r["id"]) for k, r in g3.writes} == {("authority", SOCIETY), ("company", SOCIETY)}
    # LA2's link stops holding (its code leaves the feed): its properties and edges are cleared.
    _staging(d, [auths[0], _a("DIR3:LA2"), auths[2]], comps, gids)
    g4 = _Graph(g3.a, g3.c)
    out = enrich.run(d, g4)
    cleared = [r for k, r in g4.writes if r["id"] == "LA2"]
    assert out["authority_cleared"] == 1 and cleared == [{"id": "LA2", "props": {}, "part_of": [], "same_entity": [],
                                                          "same_nif": []}]


def test_graph_id_whose_authorities_disagree_is_not_linked(tmp_path):
    d = str(tmp_path)
    auths = [_a("DIR3:L1", dir3="L1"), _a("DIR3:L4", dir3="L4")]
    gids = [{"graph_id": "X", "authority_key": "DIR3:L1", "tenders": 1},
            {"graph_id": "X", "authority_key": "DIR3:L4", "tenders": 1}]
    _staging(d, auths, [], gids)
    g = _Graph({"X"}, set())
    out = enrich.run(d, g)
    assert out["dir3_graph_id_conflicts"] == 1 and g.writes == []


def test_enrich_without_neo4j_does_nothing(tmp_path):
    assert enrich.run(str(tmp_path), None) == {"skipped": "neo4j not configured"}


def test_hand_check_fixes(R):
    # The rest of a name without its office must name a body, not a subject.
    assert cores("Dirección General de Fomento Empresarial") == set()
    assert cores("Consejo de Administración de Metro Ficticio, S.A.") == {"metro ficticio sa"}
    # A parent code the chain's names do not support is the platform's filler, not a parent.
    filler = {"name": "Gerencia de Aguas de Otro Sitio, S.A.", "parent_ids": ["LA7"],
              "parent_names": ["Aguas de Otro Sitio, S.A.", "SOCIEDADES ENTIDADES LOCALES"]}
    assert not any(r["method"] == "parent" for r in match_authority(filler, R))
    real = {"name": "Negociado Desconocido", "parent_ids": ["LA7"], "parent_names": ["Patronato de Cultura de Otrapuebla"]}
    assert _links(real, R)[("dir3", "parent", "linked")] == ("LA7", "parent")
    # A chain of local bodies does not hang from the region it names as a place.
    local = {"name": "Empresa Municipal Desconocida", "parent_names": ["Comunidad Ficticia", "ENTIDADES LOCALES"]}
    assert not any(r["method"] == "parent" for r in match_authority(local, R))
    # An INVENTE entity carrying an administration's NIF borrowed it: no link by NIF.
    borrowed = Registers(R_UNITS, R_ENTS + [{"invente": "INV3", "name": "Instituto Prestado", "nif": COUNCIL,
                                             "dir3": None, "type_code": 8, "last_seen": "20261216"}])
    assert borrowed.entities_by_nif(COUNCIL) == []
