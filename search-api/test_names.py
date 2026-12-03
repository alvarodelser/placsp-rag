"""Spelling correction of company / authority terms (names.py), Neo4j stubbed out."""
import names


def test_levenshtein():
    assert names.levenshtein("acsiona", "acciona") == 1
    assert names.levenshtein("limpiesa", "limpieza") == 1
    assert names.levenshtein("abc", "abc") == 0
    assert names.levenshtein("", "abc") == 3


def test_short_words_are_never_corrected():
    assert names.max_edits("sa") == 0 and names.max_edits("sacyr") == 1 and names.max_edits("ferrovial") == 2


def test_lucene_query_is_fuzzy_and_safe():
    assert names.lucene_fuzzy("Acsiona S.A.") == "(acsiona* OR acsiona~2) OR s* OR a*"
    assert names.lucene_fuzzy("Ñúñez") == "(nunez* OR nunez~1)"
    assert names.lucene_fuzzy("*:~") is None


def test_correct_words_fixes_typos_and_keeps_what_exists():
    found = ["ACCIONA FACILITY SERVICES SA", "ACCIONA CONSTRUCCION SA", "Limpiezas Pérez SL"]
    assert names.correct_words(["acsiona", "constr"], found) == ["acciona", "constr"]  # prefix kept
    assert names.correct_words(["limpiesas"], found) == ["limpiezas"]
    assert names.correct_words(["zzzzzzzz"], found) == ["zzzzzzzz"]  # too far: as typed


def test_correct_uses_the_graph_and_skips_ids(monkeypatch):
    names.correct.cache_clear()
    monkeypatch.setattr(names, "candidate_names", lambda t, k: ["FERROVIAL SERVICIOS SA"])
    assert names.correct("ferrobial", "company") == "ferrovial"
    assert names.correct("ferrovial servicios", "company") == "ferrovial servicios"
    assert names.correct("B12345678", "company") == "B12345678"


def test_correct_without_graph_is_a_no_op(monkeypatch):
    names.correct.cache_clear()
    monkeypatch.setattr(names, "candidate_names", lambda t, k: None)
    assert names.correct("ferrobial", "company") == "ferrobial"
