"""Register properties and edges on the feed's Company and Authority nodes (staging/enrich.py).
Nodes are only matched, never created. Each write replaces a node's register properties and its
outgoing register edges."""
from neo4j import GraphDatabase

from placsp.staging.enrich import AUTHORITY_PROPS, COMPANY_PROPS


def _remove(var: str, props: list[str]) -> str:
    return "REMOVE " + ", ".join(f"{var}.{p}" for p in props)


_AUTH_PROPS = (f"UNWIND $rows AS r MATCH (a:Authority {{id:r.id}}) {_remove('a', AUTHORITY_PROPS)} "
               "SET a += r.props")
_AUTH_OLD = "UNWIND $rows AS r MATCH (:Authority {id:r.id})-[e:PART_OF]->() DELETE e"
_AUTH_EDGES = ("UNWIND $rows AS r UNWIND r.part_of AS p MATCH (a:Authority {id:r.id}), (b:Authority {id:p.to}) "
               "MERGE (a)-[e:PART_OF]->(b) SET e.via = p.via")
_COMP_PROPS = (f"UNWIND $rows AS r MATCH (c:Company {{nif:r.id}}) {_remove('c', COMPANY_PROPS)} "
               "SET c += r.props")
_COMP_OLD = ("UNWIND $rows AS r MATCH (:Company {nif:r.id})-[e]->() "
             "WHERE type(e) IN ['SAME_ENTITY_AS', 'SAME_NIF_AS'] DELETE e")
_COMP_ENTITY = ("UNWIND $rows AS r UNWIND r.same_entity AS x MATCH (c:Company {nif:r.id}), (a:Authority {id:x.to}) "
                "MERGE (c)-[e:SAME_ENTITY_AS]->(a) SET e.via = x.via")
_COMP_NIF = ("UNWIND $rows AS r UNWIND r.same_nif AS x MATCH (c:Company {nif:r.id}), (d:Company {nif:x.to}) "
             "MERGE (c)-[:SAME_NIF_AS]->(d)")


class EnrichSink:
    def __init__(self, uri, user, password):
        self._driver = GraphDatabase.driver(uri, auth=(user, password))

    def close(self):
        self._driver.close()

    def _ids(self, q: str) -> set[str]:
        with self._driver.session() as s:
            return {r["id"] for r in s.run(q)}

    def authority_ids(self) -> set[str]:
        return self._ids("MATCH (a:Authority) RETURN a.id AS id")

    def company_nifs(self) -> set[str]:
        return self._ids("MATCH (c:Company) RETURN c.nif AS id")

    def _write(self, statements, rows):
        def tx(t):
            for q in statements:
                t.run(q, rows=rows)
        with self._driver.session() as s:
            s.execute_write(tx)

    def write_authorities(self, rows: list[dict]):
        self._write((_AUTH_PROPS, _AUTH_OLD, _AUTH_EDGES), rows)

    def write_companies(self, rows: list[dict]):
        self._write((_COMP_PROPS, _COMP_OLD, _COMP_ENTITY, _COMP_NIF), rows)
