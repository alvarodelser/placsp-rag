"""BID_ON edges: (Company)-[:BID_ON]->(Lot), or ->(Contract) when the tender has several results and the
resolution does not say which lot. Contracts and lots are only read: the feed's load creates them."""
import structlog
from neo4j import GraphDatabase

log = structlog.get_logger(service="placsp")

_PRESENT = ("MATCH (ct:Contract) WHERE ct.syndication_id IN $sids "
            "OPTIONAL MATCH (ct)-[:HAS_LOT]->(lo:Lot) RETURN ct.syndication_id AS sid, collect(lo.lot_key) AS lots")
_OLD_LOT = ("MATCH (co:Company)-[r:BID_ON]->(:Lot)<-[:HAS_LOT]-(ct:Contract) WHERE ct.syndication_id IN $sids "
            "DELETE r RETURN collect(DISTINCT co.nif) AS nifs")
_OLD_CONTRACT = ("MATCH (co:Company)-[r:BID_ON]->(ct:Contract) WHERE ct.syndication_id IN $sids "
                 "DELETE r RETURN collect(DISTINCT co.nif) AS nifs")
_COMPANY = ("UNWIND $rows AS b MERGE (co:Company {nif:b.nif}) "
            "ON CREATE SET co.is_ute = b.is_ute, co.canonical_name = b.name")
_LOT = ("UNWIND $rows AS b MATCH (co:Company {nif:b.nif}), (lo:Lot {lot_key:b.lot_key}) "
        "MERGE (co)-[r:BID_ON]->(lo) SET r += b.props")
_CONTRACT = ("UNWIND $rows AS b MATCH (co:Company {nif:b.nif}), (ct:Contract {syndication_id:b.sid}) "
             "MERGE (co)-[r:BID_ON]->(ct) SET r += b.props")
# A company that only existed through a bid that no longer holds.
_ORPHANS = "MATCH (co:Company) WHERE co.nif IN $nifs AND NOT (co)--() DELETE co"


class BidSink:
    def __init__(self, uri, user, password):
        self._driver = GraphDatabase.driver(uri, auth=(user, password))

    def close(self):
        self._driver.close()

    def write(self, by_tender: dict[str, list[dict]]) -> tuple[set[str], int]:
        """Replace the bids of these tenders; (tenders whose contract is in the graph, bids written)."""
        with self._driver.session() as s:
            return s.execute_write(self._write, by_tender)

    @staticmethod
    def _write(tx, by_tender):
        lots = {r["sid"]: set(r["lots"]) for r in tx.run(_PRESENT, sids=list(by_tender))}
        sids = list(lots)
        if not sids:
            return set(), 0
        old = set()
        for q in (_OLD_LOT, _OLD_CONTRACT):
            for r in tx.run(q, sids=sids):
                old |= set(r["nifs"])
        rows = [{**b, "sid": sid, "lot_key": f"{sid}:{b['lot_id']}"} for sid in sids for b in by_tender[sid]]
        on_lot = [r for r in rows if r["lot_id"] is not None and r["lot_key"] in lots[r["sid"]]]
        on_contract = [r for r in rows if not (r["lot_id"] is not None and r["lot_key"] in lots[r["sid"]])]
        if rows:
            tx.run(_COMPANY, rows=rows)
        if on_lot:
            tx.run(_LOT, rows=on_lot)
        if on_contract:
            tx.run(_CONTRACT, rows=on_contract)
        if old:
            tx.run(_ORPHANS, nifs=list(old))
        return set(sids), len(rows)
