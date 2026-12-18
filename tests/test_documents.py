import datetime
import io
import json

import duckdb
import httpx
import pyarrow as pa
import pyarrow.parquet as pq
import pytest

from placsp.core.nif import clean, is_entity, is_person, is_valid
from placsp.documents import awards, backlog, bids, fetch, openings, store
from placsp.documents.awards import Bid, check, is_winner, name_key, parse, validate_figures

# Invented companies; NIFs built with a right check character.
ACME, BETA, GAMA, DELTA = "B12345674", "A87654323", "B11111119", "B22222228"


def test_nif():
    assert all(map(is_entity, (ACME, BETA, GAMA, DELTA))) and not is_entity("B12345675")
    assert clean("ES000" + ACME) == ACME and clean(" b-12.345.674 ") == ACME and clean("") is None
    assert is_person("12345678Z") and not is_person("12345678A") and not is_person(ACME)


def test_nif_padding_zero():
    assert clean("B012345674") == ACME and clean("012345678Z") == "12345678Z"
    assert clean("X01234567L") == "X1234567L" and is_person("X1234567L")
    assert clean("B123045674") == "B123045674"            # a zero elsewhere is not padding
    assert clean("B012345675") == "B012345675"            # still invalid without it: left as it was
    assert is_valid(ACME) and is_valid("12345678Z") and not is_valid("B123456") and not is_valid(None)


def test_redact_removes_valid_dni_only():
    t = store.redact("D. X, DNI 12.345.678-Z y 12345678Z; expediente 12345678A; NIF " + ACME)
    assert "345" not in t.split(";")[0] and "12345678A" in t and ACME in t


def test_name_key():
    assert name_key("Acmé Obras, S.L.U.") == name_key("ACME OBRAS SLU") == name_key("Acme Obras, Sociedad Limitada") == "ACME OBRAS"


def _by(bids_):
    return {b.nif: b for b in bids_}


def test_parse_bidders_table_with_scores():
    tables = [[["Orden", "Licitador", "NIF", "Precio (sin IVA)", "Puntuación total"],
               ["1", "ACME OBRAS, S.L.", ACME, "10.000,00 €", "95,50"],
               ["2", "BETA SERVICIOS, S.A.", BETA, "12.500,00 €", "80,00"]]]
    text = "Se adjudica a ACME OBRAS, S.L. con NIF " + ACME + " por 10.000,00 € (IVA excluido)." + " relleno" * 40
    out = parse(text, tables, {}, set(), [("Acme Obras SL", ACME)])
    assert set(_by(out)) == {ACME, BETA}
    assert (_by(out)[BETA].price, _by(out)[BETA].score, _by(out)[BETA].rank) == (12500.0, 80.0, 2)
    validate_figures(out, [("Acme Obras SL", ACME)], [10000.0])
    assert _by(out)[BETA].score == 80.0 and _by(out)[BETA].price == 12500.0
    assert {"column": "Puntuación total", "value": "80,00"} in _by(out)[BETA].detail
    assert not any(b.excluded for b in out)          # "IVA excluido" is not an exclusion


def test_figures_the_feed_does_not_confirm_are_dropped():
    b = [Bid("ACME", ACME, price=10.0, score=50.0), Bid("BETA", BETA, price=9.0, score=70.0)]
    validate_figures(b, [("ACME", ACME)], [10000.0])
    assert [(x.price, x.score) for x in b] == [(None, None)] * 2


@pytest.mark.parametrize("lines", [
    f"NIF: {ACME} ACME OBRAS SL\nNIF: {BETA} BETA SERVICIOS SA\n",
    f"ACME OBRAS S.L. - {ACME}\nBETA SERVICIOS, S.A. - {BETA}\n",
    f"- ACME OBRAS, S.L., con C.I.F. {ACME}.\n- BETA SERVICIOS, S.A., con C.I.F. {BETA}.\n"])
def test_parse_nif_layouts_pair_the_right_name(lines):
    out = _by(parse("Empresas licitadoras:\n" + lines, [], {}, set()))
    assert name_key(out[ACME].name) == "ACME OBRAS" and name_key(out[BETA].name) == "BETA SERVICIOS"


def test_parse_leaves_out_buyer_signatures_guarantors_and_people():
    text = (f"Licitadores:\nACME OBRAS, S.L. NIF {ACME}\n\nFirmado por: GAMA CERT, S.L. VATES-{GAMA}\n\n"
            f"Constituida mediante aval de DELTA BANCA, S.L. {DELTA}\n\nEl órgano de contratación, {BETA}\n\nDNI 12345678Z\n"
            "con C.I.F 90245556")
    assert set(_by(parse(text, [], {}, {BETA}))) == {ACME}


def test_parse_joint_venture_members_are_not_bidders():
    text = f"Licitadores:\nNIF: {ACME}-{BETA} UTE ACME OBRAS SL - BETA SERVICIOS SA\nNIF: {GAMA} GAMA SL\n"
    out = parse(text, [], {"ACME OBRAS": {ACME}}, set())
    assert [b.nif for b in out if b.nif] == [GAMA]
    assert next(b for b in out if b.members).members == [ACME, BETA]


def test_parse_name_only_needs_a_known_company():
    text = "Han presentado oferta las siguientes empresas:\n- ACME OBRAS, S.L.\n- DESCONOCIDA, S.L.\n"
    out = parse(text, [], {"ACME OBRAS": {ACME}}, set())
    assert [(b.nif, name_key(b.name)) for b in out] == [(ACME, "ACME OBRAS")]


def test_parse_excluded():
    text = (f"Licitadores:\nACME OBRAS, S.L. NIF {ACME}\nBETA SERVICIOS, S.A. NIF {BETA}\n\n"
            "La mesa acuerda excluir a la empresa BETA SERVICIOS, S.A. por no acreditar solvencia.")
    out = _by(parse(text, [], {}, set()))
    assert out[BETA].excluded and not out[ACME].excluded


def test_check():
    long, w = "x" * 300, [("Acme Obras SL", ACME)]
    two = [Bid("ACME OBRAS", ACME), Bid("BETA", BETA)]
    assert check(two, "x", w, 2) == "no_text"
    assert check(two, long, [("Otra SL", GAMA)], 2) == "winner_absent"
    assert check(two, long + " Acme Obras", w, 2) == "ok"
    assert check(two, long + ACME, w, 1) == "excess"
    two[1].excluded = True
    assert check(two, long + ACME, w, 1) == "ok"          # the feed may not count excluded bids
    assert check([], long + ACME, w, 2) == "none"
    assert check(two, long, [], None) == "unchecked"


def test_figures_when_the_winner_is_read_as_excluded():
    w, b = Bid("ACME", ACME, score=90.0), Bid("BETA", BETA, score=80.0)
    w.excluded = b.excluded = True
    validate_figures([w, b], [("Acme", ACME)], [])
    assert w.score is None and b.score is None


def test_a_resolution_the_parser_trips_on_is_marked_and_the_rest_go_on(data, monkeypatch):
    fetch.run(data, ["award"], delay=0, transport=_serve([], {"award1": AWARD, "award2": AWARD}))
    real, calls = awards.parse, []
    def parse(*a):
        calls.append(1)
        if len(calls) == 1:
            raise ValueError("boom")
        return real(*a)
    monkeypatch.setattr(awards, "parse", parse)
    out = bids.run(data)["parsed"]
    assert out.get("error") == 1 and sum(out.values()) == 2


def test_winner_with_masked_nif_is_matched_by_name():
    assert is_winner(Bid("INFRAESTRUCTURAS DE ANDALUCIA S.L.", ACME), [("Infraestructuras Andalucia SL", "****7750*")])


def test_openings():
    text = ("INDICE\n1. OBJETO DEL CONTRATO ........ 3\n2. PRECIO ........ 4\n\n1. OBJETO DEL CONTRATO\n"
            "El contrato tiene por objeto la reparación mecánica, eléctrica y de chapa de los vehículos municipales.\n"
            "2. PRECIO DEL CONTRATO\nEl precio es")
    assert openings.objeto(text).startswith("El contrato tiene por objeto la reparación") and "PRECIO" not in openings.objeto(text)
    assert openings.objeto("Nada que ver") is None
    assert openings.opening(["INDICE\n" + "Cláusula ....... 3\n" * 9, "Primera página con texto"]) == "Primera página con texto"


# --- fetch, parse and load over a small staging area -----------------------------------------------

FS = "https://contrataciondelestado.es/FileSystem/servlet/Get?id="


@pytest.fixture
def data(tmp_path):
    cur = tmp_path / "current"
    cur.mkdir()
    ts = datetime.datetime(2026, 9, 1, tzinfo=datetime.timezone.utc)
    def put(name, rows):
        pq.write_table(pa.Table.from_pylist(rows), str(cur / f"{name}.parquet"))
    put("tender", [{"entry_id": e, "channel": "placsp_mayores", "auth_nif": "P0300000H", "contracting_system_code": "0",
                    "last_updated": ts} for e in ("1", "2")])
    put("notice", [{"entry_id": "1", "notice_idx": 0, "dates": ["2026-08-01"]}, {"entry_id": "1", "notice_idx": 1, "dates": ["2026-09-01"]},
                   {"entry_id": "2", "notice_idx": 0, "dates": ["2026-09-02"]}])
    doc = lambda e, s, i, u, t=None, h=None: {"entry_id": e, "source": s, "notice_idx": i, "type_code": t, "url": u, "hash": h}
    put("document", [doc("1", "notice", 1, FS + "award1", "ACTA_ADJ"), doc("1", "legal", None, FS + "pcap1", None, "h1"),
                     doc("1", "general", None, FS + "other", "12"),
                     doc("1", "technical", None, "https://contrataciondelestado.es/wps/x?cmpntname=GetDocumentsById", None, "h2"),
                     doc("2", "notice", 0, FS + "award2", "ACTA_ADJ")])
    put("result", [{"entry_id": "1", "bids_received": 2.0, "lot_ids": ["0"], "amount_tax_excl": 10000.0},
                   {"entry_id": "2", "bids_received": 1.0, "lot_ids": ["0"], "amount_tax_excl": 5.0}])
    put("winner", [{"entry_id": "1", "name": "Acme Obras SL", "nif": "ES000" + ACME}])
    put("company", [{"nif_norm": ACME, "name": "Acme Obras SL", "names": ["Acme Obras SL"], "graph_nifs": ["ES000" + ACME]}])
    return str(tmp_path)


def _docx(*paras):
    import zipfile
    ns = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("word/document.xml", f'<w:document xmlns:w="{ns}"><w:body>' +
                   "".join(f"<w:p><w:r><w:t>{p}</w:t></w:r></w:p>" for p in paras) + "</w:body></w:document>")
    return buf.getvalue()


AWARD = _docx("Empresas licitadoras:", f"ACME OBRAS, S.L. NIF {ACME}", f"BETA SERVICIOS, S.A. NIF {BETA}",
              "Representante con DNI 12345678Z", "Se adjudica a ACME OBRAS, S.L. " + "texto " * 40)
PCAP = _docx("1. OBJETO DEL CONTRATO", "El contrato tiene por objeto la limpieza de los edificios municipales y sus patios. " * 4, "2. PRECIO DEL CONTRATO")


def _serve(seen, answers):
    def handler(req):
        seen.append(str(req.url).rsplit("=", 1)[-1])
        a = answers[seen[-1]]
        return a if isinstance(a, httpx.Response) else httpx.Response(200, content=a)
    return httpx.MockTransport(handler)


def test_fetch_takes_awards_and_served_pliegos_once(data):
    seen = []
    t = _serve(seen, {"award1": AWARD, "award2": AWARD, "pcap1": PCAP})
    s = fetch.run(data, delay=0, transport=t)
    assert seen == ["award2", "award1", "pcap1"] and s["ok"] == 3     # single-bid too; not the general one nor the refused path
    assert fetch.run(data, delay=0, transport=t)["pending"] == 0 and len(seen) == 3
    con = store.connect(data)
    assert "12345678" not in con.execute("SELECT text FROM award_text").fetchall()[0][0]
    con.close()
    rows = duckdb.sql(f"SELECT kind, objeto, opening FROM read_parquet('{data}/documents/pliego_text.parquet')").fetchall()
    assert rows[0][0] == "pcap" and rows[0][1].startswith("El contrato tiene por objeto la limpieza") and rows[0][2]


def test_fetch_dates_kinds_and_retries(data, monkeypatch):
    con = store.connect(data)
    assert [d["kind"] for d in fetch.pending(con, data, since="2026-08-15")] == ["award", "award"]     # the pliego is from August 1
    assert [d["kind"] for d in fetch.pending(con, data, kinds=["pcap"])] == ["pcap"]
    con.close()
    seen = []
    fetch.run(data, ["award"], until="2026-09-01", delay=0, transport=_serve(seen, {"award1": httpx.Response(500)}))
    fetch.run(data, ["award"], until="2026-09-01", delay=0, transport=_serve(seen, {"award1": httpx.Response(500)}))
    assert len(seen) == 1       # not again the same day
    monkeypatch.setattr(fetch, "RETRY_HOURS", 0)
    for _ in range(5):
        fetch.run(data, ["award"], until="2026-09-01", delay=0, transport=_serve(seen, {"award1": httpx.Response(500)}))
    assert len(seen) == fetch.MAX_ATTEMPTS


def test_fetch_stops_when_refused_without_using_up_attempts(data, monkeypatch):
    monkeypatch.setattr(fetch, "MAX_REFUSALS", 1)
    seen, no = [], b"<html><head><title>Request Rejected</title></head></html>"
    s = fetch.run(data, delay=0, workers=1, transport=_serve(seen, {"award1": no, "award2": no, "pcap1": no}))
    assert s["refused"] and len(seen) == 1
    con = store.connect(data)
    assert len(fetch.pending(con, data)) == 3
    con.close()


class _Sink:
    def __init__(self, present):
        self.present, self.calls = present, []

    def write(self, by_tender):
        self.calls.append(by_tender)
        return set(by_tender) & self.present, sum(len(v) for k, v in by_tender.items() if k in self.present)


def test_bids_reach_the_graph_once_and_wait_for_their_contract(data):
    fetch.run(data, ["award"], delay=0, transport=_serve([], {"award1": AWARD}))
    sink = _Sink(set())
    assert bids.run(data, sink)["graph"] == {"tenders": 0, "bids": 0, "not_in_graph": 1}
    sink = _Sink({"1"})
    out = bids.run(data, sink)
    assert out["graph"] == {"tenders": 1, "bids": 2, "not_in_graph": 0} and out["parsed"] == {}
    got = {b["nif"]: b for b in sink.calls[0]["1"]}
    assert got["ES000" + ACME]["props"]["outcome"] == "won"      # the node the feed made for the winner
    assert got[BETA]["props"]["outcome"] == "lost" and got[BETA]["lot_id"] == "0"
    again = _Sink({"1"})
    bids.run(data, again)
    assert again.calls == []
    bids.run(data, again, reload=True)
    assert len(again.calls) == 1
    row = duckdb.sql(f"SELECT status, bidders, complete FROM read_parquet('{data}/documents/award.parquet')").fetchall()
    assert row == [("ok", 2, True)]


def test_a_resolution_that_does_not_check_is_kept_out_of_the_graph(data):
    pq.write_table(pa.Table.from_pylist([{"entry_id": "1", "name": "Otra Cosa SL", "nif": GAMA}]), f"{data}/current/winner.parquet")
    fetch.run(data, ["award"], delay=0, transport=_serve([], {"award1": AWARD}))
    sink = _Sink({"1"})
    assert bids.run(data, sink)["parsed"] == {"winner_absent": 1} and sink.calls == []


UTE = "U98765431"
UTE_AWARD = _docx("Empresas licitadoras:", f"NIF: {ACME}-{BETA} UTE ACME OBRAS SL - BETA SERVICIOS SA",
                  f"GAMA SL NIF {GAMA}", "Se adjudica a UTE ACME-BETA y GAMA SL queda segunda " + "texto " * 40)


def _ute_tender(data, winner):
    pq.write_table(pa.Table.from_pylist([{"entry_id": "1", "name": winner[0], "nif": winner[1]}]), f"{data}/current/winner.parquet")
    fetch.run(data, ["award"], delay=0, transport=_serve([], {"award1": UTE_AWARD}))
    sink = _Sink({"1"})
    bids.run(data, sink)
    return {b["nif"]: b for b in sink.calls[0]["1"]}


def test_a_joint_venture_that_won_is_the_feeds_ute_with_its_members(data):
    got = _ute_tender(data, ("UTE ACME-BETA", UTE))     # another spelling: the only UTE on both sides
    ute = got[UTE]
    assert ute["is_ute"] and ute["props"]["outcome"] == "won" and "from_members" not in ute
    assert ute["members"] == [{"nif": BETA, "name": None}, {"nif": "ES000" + ACME, "name": "Acme Obras SL"}]
    assert got[GAMA]["props"]["outcome"] == "lost" and "members" not in got[GAMA]


def test_a_joint_venture_without_a_nif_is_keyed_by_its_members(data):
    got = _ute_tender(data, ("Gama SL", GAMA))
    key = bids.ute_key([BETA, ACME])
    assert key == f"UTE-{BETA}-{ACME}" and got[key]["from_members"] and got[key]["props"]["outcome"] == "lost"
    assert got[GAMA]["props"]["outcome"] == "won"


# --- the whole corpus: where to start again and where PLACSP stops serving ---------------------------

def _pliegos(data, days):
    """A corpus of one pliego a tender, published on these days; document `d<i>` is the one of days[i]."""
    ts = datetime.datetime(2026, 9, 1, tzinfo=datetime.timezone.utc)
    def put(name, rows):
        pq.write_table(pa.Table.from_pylist(rows), f"{data}/current/{name}.parquet")
    put("tender", [{"entry_id": str(i), "channel": "placsp_mayores", "auth_nif": None, "contracting_system_code": "0",
                    "last_updated": ts} for i in range(len(days))])
    put("notice", [{"entry_id": str(i), "notice_idx": 0, "dates": [x]} for i, x in enumerate(days)])
    put("document", [{"entry_id": str(i), "source": "legal", "notice_idx": None, "type_code": None, "url": f"{FS}d{i}", "hash": f"h{i}"}
                     for i in range(len(days))])


def _days(n):
    return [(datetime.date(2026, 9, 1) - datetime.timedelta(days=i)).isoformat() for i in range(n)]


def _until(last, seen, up=lambda: True):
    def handler(req):
        i = int(str(req.url).rsplit("=d", 1)[-1])
        seen.append(i)
        return httpx.Response(200, content=PCAP) if up() and i <= last else httpx.Response(404)
    return httpx.MockTransport(handler)


def test_the_day_placsp_stops_serving_is_found_and_not_asked_again(data):
    days, seen = _days(200), []
    _pliegos(data, days)
    s = fetch.run(data, delay=0, workers=1, transport=_until(49, seen))
    assert s["ok"] == 50 and s["coverage"]["pcap"]["cutoff"] == days[50 + fetch.CUT_AFTER - 1]
    assert len(seen) == 50 + fetch.CUT_AFTER + 1 + fetch.PROBES     # and the control
    assert s["coverage"]["pcap"]["out_of_reach"] == 131 and s["coverage"]["pcap"]["to_do"] == 19
    assert fetch.run(data, delay=0, transport=_until(49, seen))["pending"] == 0
    con = store.connect(data)                                        # a month later it is asked again; now it is served
    con.execute("UPDATE cutoff SET checked_at = now() - INTERVAL 40 DAY")
    con.execute("UPDATE doc SET fetched_at = fetched_at - INTERVAL 40 DAY")
    con.close()
    s = fetch.run(data, delay=0, workers=1, transport=_until(999, seen))
    assert s["ok"] == 150 and s["coverage"]["pcap"]["cutoff"] is None


def test_a_run_limited_by_date_looks_for_older_documents_outside_it(data):
    days = _days(100)
    _pliegos(data, days)
    def handler(req):
        return httpx.Response(404) if 5 <= int(str(req.url).rsplit("=d", 1)[-1]) <= 30 else httpx.Response(200, content=PCAP)
    s = fetch.run(data, delay=0, workers=1, since=days[30], transport=httpx.MockTransport(handler))
    assert s["failed"] == 26 and s["ok"] == 6 and s["coverage"]["pcap"]["cutoff"] is None


def test_a_bad_patch_is_not_a_cutoff(data):
    _pliegos(data, _days(120))
    seen = []
    def handler(req):
        i = int(str(req.url).rsplit("=d", 1)[-1])
        seen.append(i)
        return httpx.Response(404) if 30 <= i < 75 else httpx.Response(200, content=PCAP)
    s = fetch.run(data, delay=0, workers=1, transport=httpx.MockTransport(handler))
    assert s["ok"] == 75 and s["coverage"]["pcap"]["cutoff"] is None and s["coverage"]["pcap"]["to_do"] == 45


def test_an_outage_is_neither_a_cutoff_nor_an_attempt(data):
    _pliegos(data, _days(100))
    seen = []
    s = fetch.run(data, delay=0, workers=1, transport=_until(999, seen, lambda: len(seen) <= 10))
    assert s["unavailable"] and s["ok"] == 10 and s["failed"] == 0
    assert s["coverage"]["pcap"]["cutoff"] is None
    assert fetch.run(data, delay=0, transport=_until(999, seen))["ok"] == 90


def test_backlog_goes_on_from_what_is_stored_until_nothing_is_left(data, monkeypatch):
    _pliegos(data, _days(30))
    seen = []
    assert backlog.run(data, limit=12, delay=0, transport=_until(999, seen))["rounds"] == 1 and len(seen) == 12
    out = backlog.run(data, delay=0, transport=_until(999, seen))
    assert sorted(seen) == list(range(30)) and out["coverage"]["pcap"]["done"] == 30
    monkeypatch.setattr(backlog, "WAIT_SECONDS", 0)
    waits = []
    def busy():
        waits.append(1)
        if len(waits) < 3:
            raise store.Busy("lock")
        return "done"
    assert backlog._retry(busy) == "done"


def test_recent_documents_go_first_and_unknown_bid_counts_are_fetched(data):
    pq.write_table(pa.Table.from_pylist([{"entry_id": "1", "bids_received": None, "lot_ids": ["0"], "amount_tax_excl": 1.0},
                                         {"entry_id": "2", "bids_received": 0.0, "lot_ids": ["0"], "amount_tax_excl": 5.0}]),
                   f"{data}/current/result.parquet")
    con = store.connect(data)
    assert [d["url"].rsplit("=", 1)[-1] for d in fetch.pending(con, data)] == ["award2", "award1", "pcap1"]
    assert [d["url"].rsplit("=", 1)[-1] for d in fetch.pending(con, data, recent="2026-09-02")][0] == "award2"
    cov = (fetch.coverage(con, data))
    assert cov["ppt"]["link_refused"] == 1 and cov["award"]["to_do"] == 2
    con.close()
