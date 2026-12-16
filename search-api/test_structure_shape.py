"""The registers' links (structure_shape), on rows shaped as graph_api's structure queries return them."""
import graph_shape as shape
import structure_shape as ss

AU_ROW = {
    "au": {"id": "U1", "name": "Servicio de Obras", "dir3": "A01000003", "official_name": "Servicio de Obras Públicas",
           "level": "Administración Autonómica", "entity_type": None, "root_dir3": "A01000001",
           "root_name": "Junta", "ancestors": ["A01000002", "A01000001"], "ancestor_names": ["Consejería", "Junta"]},
    "chain": [{"id": "C1", "dir3": "A01000002"}],          # the Consejería buys, the Junta does not
    "parents": [{"id": "C1", "name": "Consejería", "via": "A01000002", "contracts": 40}],
    "children": [{"id": "K2", "name": "b", "contracts": 3}, {"id": "K1", "name": "a", "contracts": 9}, None],
    "children_total": 5,
    "same_entity": [{"nif": "Q0100000A", "name": "Servicio SA", "won": 2}],
}
CO_ROW = {
    "co": {"nif": "A11111111", "canonical_name": "Empresa Pública SA", "invente": "E1", "invente_type": "4"},
    "same_entity": [{"id": "U1", "name": "Servicio de Obras", "contracts": 12}],
    "same_nif": [{"nif": "A-11111111", "name": "Empresa Pública", "won": 1}],
}


def test_authority_structure():
    s = ss.authority_structure(AU_ROW)
    assert s["register"]["official_name"] == "Servicio de Obras Públicas"
    assert "entity_type" not in s["register"]                    # empty facts left out
    assert s["ancestors"] == [{"dir3": "A01000001", "name": "Junta"},
                              {"dir3": "A01000002", "name": "Consejería", "id": "C1"}]   # root first, id where in graph
    assert [c["id"] for c in s["children"]] == ["K1", "K2"]       # by contracts
    assert s["children_total"] == 5 and ss.has_any(s)


def test_ancestor_names_short():
    out = ss.ancestors({"ancestors": ["X", "Y"], "ancestor_names": ["x"]}, [])
    assert out == [{"dir3": "Y", "name": None}, {"dir3": "X", "name": "x"}]


def test_register_empty():
    assert ss.register({"id": "x", "name": "y"}) is None
    assert not ss.has_any(ss.company_structure({"co": {"nif": "B1"}, "same_entity": [], "same_nif": []}))


def test_draw_authority():
    g = shape.Graph()
    center, items = ss.draw(g, ss.authority_structure(AU_ROW))
    assert center == "authority:U1"
    assert items == ["authority:C1", "authority:K1", "authority:K2", "company:Q0100000A"]   # up, down, the rest
    rels = {(e["src"], e["dst"], e["rel"]) for e in g.edges.values()}
    assert ("authority:U1", "authority:C1", "PART_OF") in rels      # child -> parent
    assert ("authority:K1", "authority:U1", "PART_OF") in rels
    assert ("company:Q0100000A", "authority:U1", "SAME_ENTITY_AS") in rels
    assert sum(1 for r in rels if r[0] == "authority:U1" and r[2] == "PART_OF") == 1   # chain and parent agree: one edge
    assert g.nodes["authority:U1"]["level"] == "Administración Autonómica"


def test_draw_company():
    g = shape.Graph()
    center, items = ss.draw(g, ss.company_structure(CO_ROW))
    assert center == "company:A11111111" and g.nodes[center]["invente"] == "E1"
    assert items == ["authority:U1", "company:A-11111111"]
    rels = {(e["src"], e["dst"], e["rel"]) for e in g.edges.values()}
    assert rels == {("company:A11111111", "authority:U1", "SAME_ENTITY_AS"),
                    ("company:A11111111", "company:A-11111111", "SAME_NIF_AS")}
