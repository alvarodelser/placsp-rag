import json

import httpx

from placsp.storage.month_backfill import backfill_updated_month


def test_backfill_pages_with_the_cursor_and_patches_only_what_is_missing():
    pages = [
        [{"updated": "2026-03-04T10:00:00Z", "updated_month": None, "_additional": {"id": "a"}},
         {"updated": "2025-11-30T00:00:00Z", "updated_month": "2025-11", "_additional": {"id": "b"}},
         {"updated": None, "updated_month": None, "_additional": {"id": "c"}}],
        [],
    ]
    afters, patched = [], {}

    def handler(req: httpx.Request):
        if req.url.path == "/v1/graphql":
            q = json.loads(req.content)["query"]
            afters.append('after: "c"' in q)
            return httpx.Response(200, json={"data": {"Get": {"Cls": pages.pop(0)}}})
        patched[req.url.path.rsplit("/", 1)[1]] = json.loads(req.content)["properties"]["updated_month"]
        return httpx.Response(204)

    stats = backfill_updated_month("http://wv", "", "Cls", transport=httpx.MockTransport(handler))
    assert patched == {"a": "2026-03"}
    assert afters == [False, True]
    assert stats["seen"] == 3 and stats["patched"] == 1 and stats["skipped"] == 2
