import os

import pytest

from placsp.storage.enrich_sink import EnrichSink

URI = os.getenv("NEO4J_TEST_URL")
USER = os.getenv("NEO4J_TEST_USER", "neo4j")
PWD = os.getenv("NEO4J_TEST_PASSWORD", "testpassword")

pytestmark = pytest.mark.skipif(not URI, reason="NEO4J_TEST_URL not set")


@pytest.fixture
def sink():
    s = EnrichSink(URI, USER, PWD)
    with s._driver.session() as ses:
        ses.run("MATCH (n) DETACH DELETE n")
        ses.run("CREATE (:Authority {id:'L1', name:'Ayto'}), (:Authority {id:'LA2', name:'Área'}), "
                "(:Company {nif:'B1'}), (:Company {nif:'ESB1'})")
    yield s
    s.close()


def _one(sink, q):
    with sink._driver.session() as ses:
        return ses.run(q).single()[0]


def test_write_replace_and_clear(sink):
    assert sink.authority_ids() == {"L1", "LA2"} and sink.company_nifs() == {"B1", "ESB1"}
    sink.write_authorities([{"id": "LA2", "props": {"dir3": "LA2", "official_name": "Área de Urbanismo"},
                             "part_of": [{"to": "L1", "via": "L1"}]},
                            {"id": "NOPE", "props": {"dir3": "X"}, "part_of": []}])
    sink.write_companies([{"id": "ESB1", "props": {"invente": "INV1"}, "same_entity": [{"to": "L1", "via": "dir3"}],
                           "same_nif": [{"to": "B1"}]}])
    assert _one(sink, "MATCH (:Authority {id:'LA2'})-[e:PART_OF {via:'L1'}]->(:Authority {id:'L1'}) RETURN count(e)") == 1
    assert _one(sink, "MATCH (:Company {nif:'ESB1'})-[:SAME_ENTITY_AS]->(:Authority {id:'L1'}) RETURN count(*)") == 1
    assert _one(sink, "MATCH (:Company {nif:'ESB1'})-[:SAME_NIF_AS]->(:Company {nif:'B1'}) RETURN count(*)") == 1
    assert _one(sink, "MATCH (n) RETURN count(n)") == 4                       # no node created
    # Rewriting replaces: properties not given any more and old edges go, the feed's own stay.
    sink.write_authorities([{"id": "LA2", "props": {}, "part_of": []}])
    sink.write_companies([{"id": "ESB1", "props": {}, "same_entity": [], "same_nif": []}])
    assert _one(sink, "MATCH (a:Authority {id:'LA2'}) RETURN a.official_name IS NULL AND a.name = 'Área'")
    assert _one(sink, "MATCH ()-[e]->() RETURN count(e)") == 0
