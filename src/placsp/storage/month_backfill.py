"""One-off: give every search object its `updated_month` (YYYY-MM of `updated`), the bucket the
Última actualización plot groups by. New loads set it in render(); this fills the objects loaded
before it existed, without re-embedding them: it pages through the class with Weaviate's cursor and
PATCHes only that property. Safe to run again: objects that already have the right month are skipped.
"""
import time
from concurrent.futures import ThreadPoolExecutor

import httpx
import structlog

from placsp.parsers.renderer import _month

log = structlog.get_logger(service="placsp")


def backfill_updated_month(base_url: str, api_key: str, class_name: str, page: int = 1000,
                           workers: int = 16, transport=None) -> dict:
    base = base_url.rstrip("/")
    headers = {"Authorization": f"Bearer {api_key}"} if api_key else {}
    stats = {"seen": 0, "patched": 0, "skipped": 0, "failed": 0}
    t0 = time.time()
    with httpx.Client(timeout=60, transport=transport, headers=headers) as c:
        def patch(item):
            oid, month = item
            r = c.patch(f"{base}/v1/objects/{class_name}/{oid}", json={"properties": {"updated_month": month}})
            return r.status_code < 300

        after = None
        with ThreadPoolExecutor(max_workers=workers) as pool:
            while True:
                cursor = f', after: "{after}"' if after else ""
                q = f"{{ Get {{ {class_name}(limit: {page}{cursor}) {{ updated updated_month _additional {{ id }} }} }} }}"
                r = c.post(f"{base}/v1/graphql", json={"query": q})
                r.raise_for_status()
                rows = ((r.json().get("data") or {}).get("Get") or {}).get(class_name) or []
                if not rows:
                    break
                after = rows[-1]["_additional"]["id"]
                stats["seen"] += len(rows)
                todo = []
                for row in rows:
                    m = _month(row.get("updated"))
                    if m and m != row.get("updated_month"):
                        todo.append((row["_additional"]["id"], m))
                    else:
                        stats["skipped"] += 1
                for ok in pool.map(patch, todo):
                    stats["patched" if ok else "failed"] += 1
                if stats["seen"] % (page * 20) == 0:
                    log.info("updated_month_progress", **stats, seconds=round(time.time() - t0))
    stats["seconds"] = round(time.time() - t0, 1)
    log.info("updated_month_done", **stats)
    return stats
