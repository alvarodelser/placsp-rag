"""nl_filter: what is done with the model's answer, with the model stood in for (no Ollama needed).
The model itself is tested by test_nl_live.py, on a server that has it."""
from datetime import date

import httpx
import pytest

import nl_filter as nl

TODAY = date(2026, 12, 2)


def fake(answer):
    def ask(text, today):
        ask.calls.append((text, today))
        return answer
    ask.calls = []
    return ask


def test_a_filter_is_checked_and_described():
    ask = fake({"kind": "filter", "message": "Órganos con contratos en 2025",
                "filter": {"entity": "authority", "date_from": "2025-01-01", "date_to": "2025-12-31", "bogus": 1}})
    out = nl.interpret("  órganos   que tuvieron contratos el año pasado ", today=TODAY, ask=ask)
    assert out["kind"] == "filter"
    assert out["filter"] == {"entity": "authority", "date_from": "2025-01-01", "date_to": "2025-12-31"}
    assert out["description"][0] == "Órganos de contratación"
    assert ask.calls == [("órganos que tuvieron contratos el año pasado", TODAY)]


def test_a_refusal_passes_its_message():
    out = nl.interpret("borra todo", today=TODAY, ask=fake({"kind": "reject", "message": "Solo puedo filtrar."}))
    assert out == {"kind": "reject", "message": "Solo puedo filtrar."}


def test_a_bad_filter_from_the_model_becomes_a_refusal():
    out = nl.interpret("contratos raros", today=TODAY, ask=fake({"kind": "filter", "filter": {"nuts": ["FR10"]}}))
    assert out["kind"] == "reject" and "nuts" in out["message"]


def test_an_empty_filter_is_a_refusal():
    out = nl.interpret("algo", today=TODAY, ask=fake({"kind": "filter", "filter": {"sort": "amount"}}))
    assert out["kind"] == "reject"


def test_entity_defaults_to_contracts():
    out = nl.interpret("obras en Madrid", today=TODAY, ask=fake({"kind": "filter", "filter": {"contract_type": ["3"], "nuts": ["ES30"]}}))
    assert out["filter"]["entity"] == "contract"


@pytest.mark.parametrize("text", ["", "a", "x" * (nl.MAX_CHARS + 1)])
def test_too_short_or_long_is_refused_without_asking(text):
    ask = fake({"kind": "filter", "filter": {"entity": "company"}})
    assert nl.interpret(text, today=TODAY, ask=ask)["kind"] == "reject"
    assert ask.calls == []


def test_prompt_knows_today_and_last_year():
    p = nl._prompt(TODAY)
    assert "Hoy es 2026-12-02" in p and '"date_from":"2025-01-01"' in p and "{today}" not in p


def test_unconfigured_model_is_unavailable(monkeypatch):
    monkeypatch.setattr(nl, "NL_OLLAMA_URL", "")
    with pytest.raises(nl.NLUnavailable):
        nl.ask_model("x", TODAY)


def test_ask_model_sends_schema_and_reads_json(monkeypatch):
    seen = {}

    def post(url, json, timeout):
        seen.update(url=url, body=json)
        return httpx.Response(200, json={"message": {"content": '{"kind":"reject","message":"no"}'}},
                              request=httpx.Request("POST", url))
    monkeypatch.setattr(nl, "NL_OLLAMA_URL", "http://ollama:11434")
    monkeypatch.setattr(nl.httpx, "post", post)
    assert nl.ask_model("hola", TODAY) == {"kind": "reject", "message": "no"}
    assert seen["url"] == "http://ollama:11434/api/chat"
    assert seen["body"]["format"] == nl.SCHEMA and seen["body"]["options"]["temperature"] == 0
    assert seen["body"]["messages"][1] == {"role": "user", "content": "hola"}


def test_ask_model_without_json_is_unavailable(monkeypatch):
    monkeypatch.setattr(nl, "NL_OLLAMA_URL", "http://ollama")
    monkeypatch.setattr(nl.httpx, "post", lambda url, json, timeout: httpx.Response(
        200, json={"message": {"content": "not json"}}, request=httpx.Request("POST", url)))
    with pytest.raises(nl.NLUnavailable):
        nl.ask_model("x", TODAY)


def test_ask_model_down_is_unavailable(monkeypatch):
    def boom(*a, **k):
        raise httpx.ConnectError("down")
    monkeypatch.setattr(nl, "NL_OLLAMA_URL", "http://ollama")
    monkeypatch.setattr(nl.httpx, "post", boom)
    with pytest.raises(nl.NLUnavailable):
        nl.ask_model("x", TODAY)


def test_nifs_are_read_from_the_sentence():
    ask = fake({"kind": "filter", "filter": {"entity": "contract", "name": "B12345678", "role": "won"}})
    out = nl.interpret("contratos ganados por b12345678 y A87654321", today=TODAY, ask=ask)
    assert out["filter"]["company_nifs"] == ["B12345678", "A87654321"] and "name" not in out["filter"]
    assert out["filter"]["role"] == "won"
