import httpx

def _props():
    text = lambda n: {"name": n, "dataType": ["text"]}
    num = lambda n: {"name": n, "dataType": ["number"]}
    date = lambda n: {"name": n, "dataType": ["date"]}
    out = [text(n) for n in [
        "syndication_id", "expediente", "title", "content", "lang", "category",
        "source_url", "buyer_profile_url", "status_code", "status_label",
        "result_code", "result_label", "contract_type_code", "contract_type",
        "procedure_code", "procedure", "notice_type", "contracting_authority",
        "contracting_authority_id", "org_top_level", "adjudicatario",
        "adjudicatario_nif", "nuts", "nuts_label", "city", "country", "funding_program",
        "removed_reason"]]
    out += [{"name": n, "dataType": ["text[]"]} for n in ["cpv", "document_urls"]]
    out += [text(n) for n in ["budget_bucket", "pub_month", "deadline_month"]]
    out += [num("budget_amount"), num("estimated_value"), num("awarded_amount"),
            {"name": "n_bids", "dataType": ["int"]},
            {"name": "sme_awarded", "dataType": ["boolean"]}]
    out += [date(n) for n in ["publication_date", "award_date", "submission_deadline", "updated"]]
    # `updated` again, range-indexed: the search's default freshness filter is `updated_at >= day`, and
    # without a range index Weaviate answers that by walking every distinct timestamp. Added to an
    # existing class in place (ensure_class); `placsp backfill-updated-at` fills the existing objects.
    out += [{"name": "updated_at", "dataType": ["date"], "indexFilterable": True, "indexRangeFilters": True}]
    out += [
        {"name": "status_history", "dataType": ["object[]"], "nestedProperties": [
            {"name": "code", "dataType": ["text"]}, {"name": "date", "dataType": ["text"]}]},
        {"name": "lots", "dataType": ["object[]"], "nestedProperties": [
            {"name": "lot_id", "dataType": ["text"]}, {"name": "name", "dataType": ["text"]},
            {"name": "amount", "dataType": ["number"]}, {"name": "cpv", "dataType": ["text[]"]}]},
    ]
    return out

CLASS_DEF = {
    "class": "Placsp_licitaciones",
    "description": "PLACSP procurement expedientes (latest state).",
    "vectorizer": "none",
    "vectorIndexConfig": {"distance": "cosine"},
    "invertedIndexConfig": {"bm25": {"b": 0.75, "k1": 1.2}},
    "properties": _props(),
}

PLIEGO_CRITERIA_CLASS_DEF = {
    "class": "Placsp_pliego_criteria",
    "vectorizer": "none",
    "vectorIndexConfig": {"distance": "cosine"},
    "properties": [
        {"name": "syndication_id", "dataType": ["text"]},
        {"name": "expediente", "dataType": ["text"]},
        {"name": "criteria_json", "dataType": ["text"]},
        {"name": "source_url", "dataType": ["text"]},
        {"name": "extracted_at", "dataType": ["date"]},
    ],
}

def ensure_class(base_url, api_key, class_name, class_def=CLASS_DEF, timeout=300, transport=None) -> bool:
    headers = {"Authorization": f"Bearer {api_key}"} if api_key else {}
    base = base_url.rstrip("/")
    with httpx.Client(timeout=timeout, transport=transport, headers=headers) as c:
        r = c.get(f"{base}/v1/schema/{class_name}")
        if r.status_code == 200:
            # Class exists: reconcile any properties added since it was created.
            # Weaviate can add new properties in place (it cannot drop or retype).
            existing = {p["name"] for p in r.json().get("properties", [])}
            for prop in class_def.get("properties", []):
                if prop["name"] not in existing:
                    c.post(f"{base}/v1/schema/{class_name}/properties",
                           json=prop).raise_for_status()
            return False
        body = dict(class_def, **{"class": class_name})
        c.post(f"{base}/v1/schema", json=body).raise_for_status()
        return True
