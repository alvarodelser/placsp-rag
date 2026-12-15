"""Fill `updated_at` (the range-indexed copy of `updated`) on objects indexed before it existed.

An ad hoc reprocess instead of a re-index: walks the class with Weaviate's cursor (`after`), reads
`updated` and `updated_at` only, and PATCHes `updated_at` where it is missing or stale. A PATCH
merges one property and keeps the object's vector, so nothing is re-embedded. Safe to stop and run
again: objects already filled are skipped (pass the last printed id as `after` to skip the walk too).
"""
from concurrent.futures import ThreadPoolExecutor
import json
import time

import httpx


def _page(client: httpx.Client, base: str, cls: str, size: int, after: str | None) -> list[dict]:
    cursor = f', after: {json.dumps(after)}' if after else ""
    gql = f"{{ Get {{ {cls}(limit: {size}{cursor}) {{ updated updated_at _additional {{ id }} }} }} }}"
    r = client.post(f"{base}/v1/graphql", json={"query": gql})
    r.raise_for_status()
    data = r.json()
    if data.get("errors"):
        raise RuntimeError(f"weaviate: {data['errors']}")
    return ((data.get("data") or {}).get("Get") or {}).get(cls) or []


def run(base_url: str, api_key: str, cls: str, *, workers: int = 8, page_size: int = 1000,
        after: str | None = None, transport=None, log=print) -> dict:
    headers = {"Authorization": f"Bearer {api_key}"} if api_key else {}
    base = base_url.rstrip("/")
    seen = patched = failed = 0
    t0 = time.monotonic()
    with httpx.Client(timeout=120, headers=headers, transport=transport) as client:

        def patch(oid: str, value: str) -> bool:
            for attempt in range(3):
                try:
                    r = client.patch(f"{base}/v1/objects/{cls}/{oid}",
                                     json={"class": cls, "properties": {"updated_at": value}})
                    if r.status_code < 300:
                        return True
                    if r.status_code == 404:  # deleted meanwhile
                        return True
                except httpx.HTTPError:
                    pass
                time.sleep(0.5 * (attempt + 1))
            return False

        with ThreadPoolExecutor(max_workers=workers) as pool:
            while True:
                hits = _page(client, base, cls, page_size, after)
                if not hits:
                    break
                todo = [(h["_additional"]["id"], h["updated"]) for h in hits
                        if h.get("updated") and h.get("updated_at") != h["updated"]]
                results = list(pool.map(lambda t: patch(*t), todo))
                seen += len(hits)
                patched += sum(results)
                failed += len(results) - sum(results)
                after = hits[-1]["_additional"]["id"]
                if seen % (page_size * 20) < page_size:
                    log(f"backfill-updated-at: {seen} seen, {patched} patched, {failed} failed, "
                        f"{seen / max(time.monotonic() - t0, 1e-6):.0f}/s, after={after}")
    out = {"seen": seen, "patched": patched, "failed": failed, "last": after}
    log(f"backfill-updated-at: done {out}")
    return out
