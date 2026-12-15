import json

import httpx

from placsp.storage import backfill_updated_at


def test_walks_the_cursor_and_patches_only_what_is_missing_or_stale():
    objs = [{"updated": "2026-01-01T00:00:00Z", "updated_at": None, "_additional": {"id": "a"}},
            {"updated": "2026-02-01T00:00:00Z", "updated_at": "2026-02-01T00:00:00Z", "_additional": {"id": "b"}},
            {"updated": None, "updated_at": None, "_additional": {"id": "c"}},
            {"updated": "2026-03-01T00:00:00Z", "updated_at": "2025-01-01T00:00:00Z", "_additional": {"id": "d"}}]
    patches, queries = {}, []

    def handler(req):
        if req.method == "POST":
            q = json.loads(req.content)["query"]
            queries.append(q)
            after = q.split('after: "')[1].split('"')[0] if "after:" in q else None
            start = 0 if after is None else [o["_additional"]["id"] for o in objs].index(after) + 1
            return httpx.Response(200, json={"data": {"Get": {"C": objs[start:start + 2]}}})
        patches[req.url.path.rsplit("/", 1)[1]] = json.loads(req.content)["properties"]["updated_at"]
        return httpx.Response(204)

    out = backfill_updated_at.run("http://wv", "", "C", page_size=2, workers=2,
                                  transport=httpx.MockTransport(handler), log=lambda *_: None)
    assert patches == {"a": "2026-01-01T00:00:00Z", "d": "2026-03-01T00:00:00Z"}
    assert out == {"seen": 4, "patched": 2, "failed": 0, "last": "d"}
    assert len(queries) == 3  # two pages, then the empty one
