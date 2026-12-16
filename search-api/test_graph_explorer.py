"""The explorer's endpoints against a real Neo4j, seeded here with the graph sink's schema.

Runs only when GRAPH_TEST_URL names a disposable database (it is wiped), e.g.
  docker run -d --rm --name placsp-graphtest -p 127.0.0.1:7697:7687 -e NEO4J_AUTH=neo4j/testtest123 neo4j:5
  GRAPH_TEST_URL=bolt://localhost:7697 GRAPH_TEST_PASSWORD=testtest123 pytest test_graph_explorer.py
"""
import os

import pytest

URL = os.getenv("GRAPH_TEST_URL")
pytestmark = pytest.mark.skipif(not URL, reason="GRAPH_TEST_URL not set (needs a disposable Neo4j)")

SEED = """
CREATE (a1:Authority {id: 'L01280796', name: 'Ayuntamiento de Madrid', org_top_level: 'Entidades Locales'}),
       (a2:Authority {id: 'P4100000A', name: 'Diputación Provincial de Sevilla'}),
       (lim:Company {nif: 'B12345678', canonical_name: 'LIMPIEZAS MADRID SL', is_ute: false}),
       (ser:Company {nif: 'A87654321', canonical_name: 'SERVICIOS INTEGRALES SA', is_ute: false}),
       (exc:Company {nif: 'B11111111', canonical_name: 'EXCLUIDA SL', is_ute: false}),
       (c1:Contract {syndication_id: 'c1', title: 'Limpieza de colegios', award_date: '2025-03-01', budget_amount: 1000.0,
                     contract_type_code: '2', procedure_code: '1'}),
       (c2:Contract {syndication_id: 'c2', title: 'Mantenimiento de parques', award_date: '2025-06-01'}),
       (c3:Contract {syndication_id: 'c3', title: 'Limpieza de edificios', award_date: '2024-01-10', budget_amount: 5e6,
                     contract_type_code: '3', procedure_code: '3'}),
       (l1:Lot {lot_key: 'c1:0', n_bids: 3}), (l21:Lot {lot_key: 'c2:1', name: 'Norte'}), (l22:Lot {lot_key: 'c2:2', name: 'Sur'}),
       (l3:Lot {lot_key: 'c3:0', n_bids: 1}),
       (cpv:Cpv {code: '90910000'}), (es3:Nuts {code: 'ES300'}), (es6:Nuts {code: 'ES618'}),
       (l1)-[:CLASSIFIED_AS]->(cpv), (l3)-[:CLASSIFIED_AS]->(cpv), (c1)-[:LOCATED_IN]->(es3), (c3)-[:LOCATED_IN]->(es6),
       (a1)-[:TENDERED]->(c1), (a1)-[:TENDERED]->(c2), (a2)-[:TENDERED]->(c3),
       (c1)-[:HAS_LOT]->(l1), (c2)-[:HAS_LOT]->(l21), (c2)-[:HAS_LOT]->(l22), (c3)-[:HAS_LOT]->(l3),
       (lim)-[:WON {amount: 950.0}]->(l1),
       (lim)-[:BID_ON {outcome: 'won', price: 950.0, rank: 1}]->(l1),
       (ser)-[:BID_ON {outcome: 'lost', price: 990.0, rank: 2}]->(l1),
       (exc)-[:BID_ON {outcome: 'excluded'}]->(c1),
       (lim)-[:WON {amount: 10.0}]->(l21), (ser)-[:WON {amount: 20.0}]->(l22),
       (lim)-[:BID_ON {outcome: 'lost'}]->(l22),
       (ser)-[:WON {amount: 30.0}]->(l3)
"""


@pytest.fixture(scope="module")
def api():
    os.environ.update(NEO4J_URL=URL, NEO4J_PASSWORD=os.getenv("GRAPH_TEST_PASSWORD", "testtest123"))
    import importlib
    import graph_api
    importlib.reload(graph_api)
    with graph_api.get_driver().session() as s:
        s.run("MATCH (n) DETACH DELETE n").consume()
        s.run(SEED).consume()
    yield graph_api
    graph_api._close_driver()


def by(out):
    nodes = {n["id"]: n for n in out["nodes"]}
    edges = {(e["src"], e["dst"]): e for e in out["edges"]}
    return nodes, edges


def test_contract_single_lot_puts_bidders_on_the_contract(api):
    nodes, edges = by(api.neighbourhood(kind="contract", id="c1", limit=40, bidders=True))
    assert edges[("authority:L01280796", "contract:c1")]["rel"] == "TENDERED"
    assert edges[("company:B12345678", "contract:c1")]["outcome"] == "won"
    assert edges[("company:B12345678", "contract:c1")]["price"] == 950.0
    assert edges[("company:A87654321", "contract:c1")]["outcome"] == "lost"
    assert edges[("company:B11111111", "contract:c1")]["outcome"] == "excluded"
    assert not any(n["kind"] == "lot" for n in nodes.values())


def test_contract_without_bidders_keeps_winners_only(api):
    _, edges = by(api.neighbourhood(kind="contract", id="c1", limit=40, bidders=False))
    assert {s for s, _ in edges if s.startswith("company:")} == {"company:B12345678"}


def test_contract_with_lots_draws_them(api):
    nodes, edges = by(api.neighbourhood(kind="contract", id="c2", limit=40, bidders=True))
    assert {"lot:c2:1", "lot:c2:2"} <= set(nodes)
    assert edges[("company:B12345678", "lot:c2:1")]["outcome"] == "won"
    assert edges[("company:B12345678", "lot:c2:2")]["outcome"] == "lost"
    assert edges[("company:A87654321", "lot:c2:2")]["outcome"] == "won"


def test_authority_latest_contracts_first_and_truncation(api):
    out = api.neighbourhood(kind="authority", id="L01280796", limit=1, bidders=True)
    nodes, edges = by(out)
    assert out["total"] == 2 and out["shown"] == 1 and out["truncated"]
    assert "contract:c2" in nodes and "contract:c1" not in nodes   # c2 is the later one
    assert edges[("company:B12345678", "contract:c2")]["lots"] == 2


def test_company_reaches_authorities_and_competitors(api):
    out = api.neighbourhood(kind="company", id="A87654321", limit=40, bidders=True)
    nodes, edges = by(out)
    assert out["total"] == 3
    assert {"authority:L01280796", "authority:P4100000A"} <= set(nodes)
    assert edges[("company:A87654321", "contract:c1")]["outcome"] == "lost"
    assert edges[("company:B12345678", "contract:c1")]["outcome"] == "won"   # the competitor that beat it


def test_missing_node_is_404(api):
    from fastapi import HTTPException
    with pytest.raises(HTTPException) as e:
        api.neighbourhood(kind="company", id="X0000000", limit=40, bidders=True)
    assert e.value.status_code == 404


def test_lookup_by_name_prefix_and_by_nif(api):
    names = [r["name"] for r in api.lookup(q="limp madr", kind="all", limit=10)["results"]]
    assert names == ["LIMPIEZAS MADRID SL"]
    hit = api.lookup(q="b-12345678", kind="all", limit=10)["results"][0]
    assert hit["kind"] == "company" and hit["id"] == "B12345678"
    auth = api.lookup(q="ayuntamiento", kind="authority", limit=10)["results"]
    assert [a["id"] for a in auth] == ["L01280796"] and auth[0]["contracts"] == 2
    assert api.lookup(q="ayuntamiento", kind="company", limit=10)["results"] == []


def test_lookup_scan_fallback(api, monkeypatch):
    monkeypatch.setattr(api, "_ensure_fulltext", lambda s: False)
    names = [r["name"] for r in api.lookup(q="sevilla", kind="all", limit=10)["results"]]
    assert names == ["Diputación Provincial de Sevilla"]


def test_contract_ids_for_companies(api):
    assert sorted(api.contract_ids_for_companies(["B12345678"], "won")) == ["c1", "c2"]
    assert sorted(api.contract_ids_for_companies(["B11111111"], "bid")) == ["c1"]
    assert sorted(api.contract_ids_for_companies(["A87654321"], "any")) == ["c1", "c2", "c3"]
    assert api.contract_ids_for_companies(["not a nif"], "any") == []


# ── Filters: the explorer's panel and the sentences the model turns into filters ──

import graph_filter as gf  # noqa: E402


def ids(rows):
    return {r["id"]: r["contracts"] for r in rows}


def test_find_authorities_with_contracts_last_year(api):
    out = api.find({"filter": {"entity": "authority", "date_from": "2025", "date_to": "2025"}})
    assert ids(out["results"]) == {"L01280796": 2}
    assert out["description"][0] == "Órganos de contratación" and "MATCH" in out["cypher"]


def test_find_companies_counts_won_unless_bids_are_asked_for(api):
    assert ids(api.find({"filter": {"entity": "company", "date_from": "2025-01-01"}})["results"]) == {"B12345678": 2, "A87654321": 1}
    out = api.find({"filter": {"entity": "company", "cpv": ["9091"], "include_bids": True}})["results"]
    assert ids(out) == {"B12345678": 1, "A87654321": 2, "B11111111": 1}


def test_find_single_bidder_works_and_contracts(api):
    out = api.find({"filter": {"entity": "contract", "cypher": [{"label": "solo", "where": "EXISTS { MATCH (ct)-[:HAS_LOT]->(l:Lot) WHERE l.n_bids = 1 }"}], "contract_type": ["3"], "nuts": ["ES61"]}})
    assert [r["id"] for r in out["results"]] == ["c3"]
    assert ids(api.find({"filter": {"entity": "contract", "amount_min": 2000}})["results"]) == {"c3": 1}


def test_find_by_company_role_and_name(api):
    won = api.find({"filter": {"entity": "authority", "company_nifs": ["A87654321"], "role": "won"}})["results"]
    assert ids(won) == {"L01280796": 1, "P4100000A": 1}
    bid = api.find({"filter": {"entity": "contract", "company_nifs": ["B11111111"], "role": "bid"}})["results"]
    assert [r["id"] for r in bid] == ["c1"]
    assert ids(api.find({"filter": {"entity": "authority", "name": "sevilla"}})["results"]) == {"P4100000A": 1}
    assert ids(api.find({"filter": {"entity": "authority", "min_contracts": 2}})["results"]) == {"L01280796": 2}
    assert ids(api.find({"filter": {"entity": "contract", "authority_name": "madrid"}})["results"]) == {"c1": 1, "c2": 1}
    assert ids(api.find({"filter": {"entity": "authority", "company_name": "servicios integrales", "role": "won"}})["results"]) == \
        {"L01280796": 1, "P4100000A": 1}


def test_find_refuses_a_filter_without_entity_or_wrong(api):
    from fastapi import HTTPException
    for body in [{"filter": {"cpv": ["45"]}}, {"filter": {"nuts": ["FR1"], "entity": "company"}}, {"filter": "{nope"}]:
        with pytest.raises(HTTPException) as e:
            api.find(body)
        assert e.value.status_code == 422


@pytest.mark.parametrize("spec", [
    {"entity": e, **extra} for e in gf.ENTITIES for extra in [
        {}, {"date_from": "2020-01-01", "date_to": "2026-12-31", "sort": "date"},
        {"amount_min": 1, "amount_max": 1e9, "sort": "amount"}, {"cpv": ["45", "9091"], "nuts": ["ES"]},
        {"contract_type": ["1", "2", "3"], "procedure": ["1", "3", "6"]}, {"authority_ids": ["L01280796"]},
        {"company_nifs": ["B12345678"], "role": "any"}, {"company_nifs": ["B12345678"], "role": "bid"},
        {"cypher": ["EXISTS { MATCH (ct)-[:HAS_LOT]->(l:Lot) WHERE l.n_bids = 1 }", "COUNT { (ct)-[:HAS_LOT]->(:Lot) } >= 1"]}, {"name": "limpieza madrid"}, {"authority_name": "madrid"},
        {"company_name": "limpiezas", "role": "won"}, {"company_name": "servicios", "role": "bid"}, {"is_ute": True, "include_bids": True, "min_contracts": 2},
    ]])
def test_every_filter_runs_on_neo4j(api, spec):
    api.find({"filter": spec, "limit": 5})        # Cypher that the server refuses would raise here


def test_neighbourhood_filter_restricts_contracts(api):
    out = api.neighbourhood(kind="authority", id="L01280796", limit=40, bidders=True, filter='{"date_from": "2025-06-01"}')
    assert {n["id"] for n in out["nodes"] if n["kind"] == "contract"} == {"contract:c2"}
    assert out["total"] == 1 and out["filtered"] is True
    out = api.neighbourhood(kind="company", id="A87654321", limit=40, bidders=True, filter='{"contract_type": ["3"]}')
    assert {n["id"] for n in out["nodes"] if n["kind"] == "contract"} == {"contract:c3"}


def test_nl_endpoint_runs_what_the_model_understood(api, monkeypatch):
    import nl_filter
    monkeypatch.setattr(nl_filter, "ask_model", lambda text, today: {
        "kind": "filter", "message": "ok", "filter": {"entity": "authority", "date_from": "2025", "date_to": "2025"}})
    out = api.natural_language({"text": "órganos con contratos el año pasado"})
    assert out["kind"] == "filter" and ids(out["results"]) == {"L01280796": 2}
    monkeypatch.setattr(nl_filter, "ask_model", lambda text, today: {"kind": "reject", "message": "Solo filtro."})
    assert api.natural_language({"text": "borra todo"}) == {"kind": "reject", "message": "Solo filtro."}


def test_cypher_conditions_run_read_only_and_are_checked(api):
    import graph_api
    active_2025 = ("EXISTS { MATCH (a:Authority)-[:TENDERED]->(ct) WHERE EXISTS { MATCH (a)-[:TENDERED]->(c2:Contract) "
                   "WHERE coalesce(c2.award_date, c2.publication_date) >= '2025-01-01' } }")
    out = api.find({"filter": {"entity": "authority", "cypher": [{"label": "activo", "where": active_2025}]}})
    assert ids(out["results"]) == {"L01280796": 2} and out["description"][-1] == "activo"
    nb = api.neighbourhood(kind="authority", id="L01280796", limit=40, bidders=True,
                           filter='{"cypher": ["COUNT { (ct)-[:HAS_LOT]->(:Lot) } >= 0"]}')
    assert nb["filtered"] is True
    assert graph_api.check({"where": active_2025}) == {"ok": True, "where": active_2025}
    bad = graph_api.check({"where": "ct.x = = 1"})
    assert bad["ok"] is False and bad["message"]
    assert graph_api.check({"where": "EXISTS { MATCH (n) DETACH DELETE n }"})["ok"] is False
    with graph_api.read_session() as s:              # the session itself refuses writes
        with pytest.raises(Exception):
            s.run("CREATE (:Probe)").consume()


# ── Budgeted neighbourhoods: pages, winners only, the orgs view ───────────────

def test_winners_by_default_with_hidden_bidder_counts(api):
    out = api.neighbourhood(kind="authority", id="L01280796")
    nodes, edges = by(out)
    assert (out["bidders"], out["view"], out["sort"], out["offset"]) == ("winners", "contracts", "recent", 0)
    assert "company:B11111111" not in nodes and "company:A87654321" in nodes      # SER won a lot of c2
    assert (nodes["contract:c1"]["n_bidders"], nodes["contract:c1"]["n_hidden_bidders"]) == (3, 2)
    assert (nodes["contract:c2"]["n_bidders"], nodes["contract:c2"]["n_hidden_bidders"]) == (2, 0)
    nodes, _ = by(api.neighbourhood(kind="authority", id="L01280796", bidders="all"))
    assert nodes["contract:c1"]["n_hidden_bidders"] == 0 and "company:B11111111" in nodes


def test_pages_and_sorts(api):
    out = api.neighbourhood(kind="authority", id="L01280796", limit=1, offset=1)
    assert [n["id"] for n in out["nodes"] if n["kind"] == "contract"] == ["contract:c1"]
    assert (out["total"], out["shown"], out["offset"], out["truncated"]) == (2, 1, 1, False)
    out = api.neighbourhood(kind="authority", id="L01280796", limit=1, sort="amount")
    assert [n["id"] for n in out["nodes"] if n["kind"] == "contract"] == ["contract:c1"]   # the only amount
    out = api.neighbourhood(kind="company", id="A87654321", limit=2, offset=1, sort="amount")
    assert [n["id"] for n in out["nodes"] if n["kind"] == "contract"] == ["contract:c1", "contract:c2"]
    assert out["truncated"] is False and out["total"] == 3


def test_company_winners_keeps_its_own_lost_bids(api):
    nodes, edges = by(api.neighbourhood(kind="company", id="A87654321", bidders="false"))
    assert edges[("company:A87654321", "contract:c1")]["outcome"] == "lost"
    assert "company:B11111111" not in nodes
    assert nodes["contract:c1"]["n_hidden_bidders"] == 1


def test_orgs_view_of_an_authority(api):
    out = api.neighbourhood(kind="authority", id="L01280796", view="orgs", bidders="all", sort="count")
    nodes, edges = by(out)
    assert out["total"] == 3 and out["shown"] == 3 and not out["truncated"]
    assert not any(n["kind"] == "contract" for n in nodes.values())
    lim = edges[("authority:L01280796", "company:B12345678")]
    assert lim == {"src": "authority:L01280796", "dst": "company:B12345678", "rel": "DEALT",
                   "contracts": 2, "won": 2, "amount": 960.0, "last": "2025-06-01"}
    exc = edges[("authority:L01280796", "company:B11111111")]
    assert (exc["contracts"], exc["won"], exc["amount"]) == (1, 0, None)
    assert nodes["company:B12345678"]["name"] == "LIMPIEZAS MADRID SL" and nodes["company:B12345678"]["is_ute"] is False
    out = api.neighbourhood(kind="authority", id="L01280796", view="orgs", sort="amount", limit=1)
    assert out["total"] == 2 and out["truncated"] and [e["dst"] for e in out["edges"]] == ["company:B12345678"]
    out = api.neighbourhood(kind="authority", id="L01280796", view="orgs", filter='{"date_from": "2025-06-01"}')
    assert by(out)[1][("authority:L01280796", "company:A87654321")]["amount"] == 20.0 and out["total"] == 2


def test_orgs_view_of_a_company(api):
    out = api.neighbourhood(kind="company", id="A87654321", view="orgs", bidders="all")
    nodes, edges = by(out)
    assert out["total"] == 2
    assert [e["src"] for e in out["edges"]] == ["authority:L01280796", "authority:P4100000A"]   # latest first
    assert edges[("authority:L01280796", "company:A87654321")] == {
        "src": "authority:L01280796", "dst": "company:A87654321", "rel": "DEALT",
        "contracts": 2, "won": 1, "amount": 20.0, "last": "2025-06-01"}
    assert nodes["authority:L01280796"]["org_top_level"] == "Entidades Locales"
    out = api.neighbourhood(kind="company", id="B11111111", view="orgs")
    assert out["total"] == 0 and out["edges"] == []                  # it won nothing
    assert api.neighbourhood(kind="company", id="B11111111", view="orgs", bidders="all")["total"] == 1


def test_orgs_view_refuses_a_contract_and_bad_bidders(api):
    from fastapi import HTTPException
    for kw in [{"kind": "contract", "id": "c1", "view": "orgs"}, {"kind": "authority", "id": "L01280796", "bidders": "x"}]:
        with pytest.raises(HTTPException) as e:
            api.neighbourhood(**kw)
        assert e.value.status_code == 422
    with pytest.raises(HTTPException) as e:
        api.neighbourhood(kind="company", id="X0000000", view="orgs")
    assert e.value.status_code == 404


def test_details_of_each_kind(api):
    c = api.details(kind="contract", id="c2")
    assert c["authority"]["id"] == "L01280796" and [lo["name"] for lo in c["lots"]] == ["Norte", "Sur"]
    assert c["lots"][1]["winners"][0]["nif"] == "A87654321" and c["n_bidders"] == 2
    a = api.details(kind="authority", id="L01280796")
    assert a["contracts"] == 2 and a["n_companies"] == 2 and a["top_companies"][0]["id"] == "B12345678"
    assert a["cpv"] == [{"code": "90000000", "n": 1}]
    co = api.details(kind="company", id="A87654321")
    assert co["won"] == 2 and co["took_part"] == 3 and co["awarded"] == 50.0 and co["n_authorities"] == 2
    from fastapi import HTTPException
    with pytest.raises(HTTPException) as e:
        api.details(kind="company", id="X0000000")
    assert e.value.status_code == 404


def test_profile_authority(api):
    p = api.profile(kind="authority", id="L01280796")
    assert p["kpis"]["contracts"] == 2 and p["kpis"]["awarded"] == 980.0
    assert {c["id"] for c in p["companies"]} == {"B12345678", "A87654321"}
    assert p["cpv"]["total"]["n"] == 2 and p["cpv"]["divisions"][0]["code"] == "90"


def test_profile_company_and_rivals(api):
    p = api.profile(kind="company", id="B12345678")
    assert p["kpis"]["won"] == 2 and p["bid_data"] is True and p["kpis"]["took_part"] == 2
    r = api.rivals(id="B12345678", by="bids")["rivals"]
    ser = next(x for x in r if x["id"] == "A87654321")
    assert ser["together"] == 2 and ser["they_won"] == 1
    assert api.rivals(id="A87654321", by="cpv")["rivals"][0]["id"] == "B12345678"


def test_profile_unknown_is_404(api):
    import pytest as _pytest
    from fastapi import HTTPException
    with _pytest.raises(HTTPException):
        api.profile(kind="company", id="X00000000")
