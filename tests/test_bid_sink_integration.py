import os

import pytest

from placsp.core.models import LotResult, ProcurementRecord
from placsp.storage.bid_sink import BidSink
from placsp.storage.graph_sink import GraphSink

URI = os.getenv("NEO4J_TEST_URL")
USER = os.getenv("NEO4J_TEST_USER", "neo4j")
PWD = os.getenv("NEO4J_TEST_PASSWORD", "testpassword")

pytestmark = pytest.mark.skipif(not URI, reason="NEO4J_TEST_URL not set")


@pytest.fixture
def sinks():
    g, b = GraphSink(URI, USER, PWD), BidSink(URI, USER, PWD)
    g.ensure_constraints()
    with g._driver.session() as s:
        s.run("MATCH (n) DETACH DELETE n")
    g.upsert([ProcurementRecord(syndication_id="1", category="placsp_mayores", updated="2026-09-01", title="T",
                                lot_results=[LotResult(lot_id="0", winner_name="Acme SL", winner_nif="B1", amount=1.0)])])
    yield g, b
    g.close(); b.close()


def _one(g, q):
    with g._driver.session() as s:
        return s.run(q).single()[0]


def _bid(nif, lot="0", **props):
    return {"nif": nif, "name": f"N {nif}", "is_ute": False, "lot_id": lot, "props": props}


def test_bids_are_replaced_and_orphans_removed(sinks):
    g, b = sinks
    present, n = b.write({"1": [_bid("B1", outcome="won"), _bid("B2", outcome="lost", score=80.0)], "404": [_bid("B9")]})
    assert present == {"1"} and n == 2
    assert _one(g, "MATCH (:Company)-[r:BID_ON]->(:Lot) RETURN count(r)") == 2
    assert _one(g, "MATCH (c:Company {nif:'B2'}) RETURN c.canonical_name") == "N B2"
    assert _one(g, "MATCH (c:Company {nif:'B1'}) RETURN c.canonical_name") == "Acme SL"     # the feed's name stays
    assert _one(g, "MATCH (c:Company {nif:'B9'}) RETURN count(c)") == 0
    b.write({"1": [_bid("B1", outcome="won"), _bid("B3", None, outcome="lost")]})           # B2 gone; B3's lot unknown
    assert _one(g, "MATCH (c:Company {nif:'B2'}) RETURN count(c)") == 0
    assert _one(g, "MATCH (:Company {nif:'B3'})-[r:BID_ON]->(:Contract) RETURN count(r)") == 1
    b.write({"1": []})
    assert _one(g, "MATCH ()-[r:BID_ON]->() RETURN count(r)") == 0
    assert _one(g, "MATCH (:Company)-[r:WON]->(:Lot) RETURN count(r)") == 1


def test_joint_venture_members_come_and_go_with_the_ute(sinks):
    g, b = sinks
    ute = {**_bid("UTE-B2-B3", outcome="lost"), "is_ute": True, "from_members": True,
           "members": [{"nif": "B2", "name": "Beta SA"}, {"nif": "B1", "name": None}]}
    b.write({"1": [_bid("B1", outcome="won"), ute]})
    assert _one(g, "MATCH (m:Company)-[:MEMBER_OF]->(:Company {nif:'UTE-B2-B3'}) RETURN count(m)") == 2
    assert _one(g, "MATCH (c:Company {nif:'UTE-B2-B3'}) RETURN c.is_ute AND c.from_members")
    assert _one(g, "MATCH (c:Company {nif:'B1'}) RETURN c.canonical_name") == "Acme SL"     # a member that was there keeps its name
    b.write({"1": [_bid("B1", outcome="won"), ute]})                                          # written again: no duplicates
    assert _one(g, "MATCH ()-[r:MEMBER_OF]->() RETURN count(r)") == 2
    b.write({"1": [_bid("B1", outcome="won")]})                                               # the UTE's bid is gone
    assert _one(g, "MATCH (c:Company) WHERE c.nif IN ['UTE-B2-B3', 'B2'] RETURN count(c)") == 0
    assert _one(g, "MATCH (:Company {nif:'B1'})-[r:WON]->() RETURN count(r)") == 1
