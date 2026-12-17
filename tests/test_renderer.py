from placsp.core.models import ProcurementRecord
from placsp.parsers.renderer import render
from tests.conftest import staged_records

def _rec(staged, cat):
    return next(r for r, _ in staged_records(staged).values() if r.category == cat)

def test_summary_is_spanish_prose_with_key_facts(staged):
    rec = _rec(staged, "placsp_mayores")
    text, props = render(rec)
    assert isinstance(text, str) and len(text) > 20
    assert rec.title.split()[0] in text
    assert props["content"] == text
    assert props["syndication_id"] == rec.syndication_id
    assert props["category"] == "placsp_mayores"

def test_properties_omit_empty_and_serialize_lists(staged):
    rec = _rec(staged, "placsp_menores")
    text, props = render(rec)
    assert "status_history" in props and isinstance(props["status_history"], list)
    assert props["status_history"][0]["code"] == rec.status_code
    # None scalars omitted
    assert all(v is not None for v in props.values())

def test_date_fields_normalized_to_rfc3339():
    rec = ProcurementRecord(syndication_id="1", category="placsp_mayores",
                            updated="2026-06-19T21:50:27+02:00")
    rec.submission_deadline = "1908-10-30Z"        # date-only with a stray trailing Z
    rec.publication_date = "2020-05-01"            # clean date-only
    rec.award_date = "2020-05-01T09:30:00Z"        # already a full timestamp
    _, props = render(rec)
    assert props["submission_deadline"] == "1908-10-30T00:00:00Z"
    assert props["publication_date"] == "2020-05-01T00:00:00Z"
    assert props["award_date"] == "2020-05-01T09:30:00Z"
    # full timestamps with an offset (e.g. updated) must be left untouched
    assert props["updated"] == "2026-06-19T21:50:27+02:00"

def test_unparseable_date_is_dropped():
    rec = ProcurementRecord(syndication_id="1", category="placsp_mayores", updated="2026-06-19")
    rec.submission_deadline = "no-es-fecha"
    _, props = render(rec)
    assert "submission_deadline" not in props


def test_encargos_a_medios_propios_read_as_resuelta_not_en_plazo(staged):
    recs = [r for r, _ in staged_records(staged).values() if r.category == "propios"]
    assert recs and all(r.status_code == r.status_label == "RES" for r in recs)  # fixtures carry no status labels
    assert all("EN PLAZO" not in render(r)[0] for r in recs)

def test_updated_month_is_the_bucket_of_the_last_update():
    rec = ProcurementRecord(syndication_id="1", category="placsp_mayores", updated="2026-06-19T21:50:27+02:00")
    assert render(rec)[1]["updated_month"] == "2026-06"
