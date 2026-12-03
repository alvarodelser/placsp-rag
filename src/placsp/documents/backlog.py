"""Every document of the corpus not fetched yet, in rounds: an hour of `docs`, then `bids`, until none is left.

It starts from what the database already holds, so stopping it and running it again loses nothing. Each round
plans again, newest first, so what `daily` stages meanwhile is picked up too. Between rounds the database is free.
"""
import time

import duckdb
import structlog

from placsp.documents import bids, fetch, store

log = structlog.get_logger(service="placsp")

ROUND_MINUTES = 60
WAIT_SECONDS = 60
MAX_WAITS = 240     # four hours


def _retry(step):
    """Wait while another process has the database (`daily`), or is replacing the tables (`build`)."""
    for i in range(MAX_WAITS):
        try:
            return step()
        except (store.Busy, duckdb.IOException) as exc:
            if i == MAX_WAITS - 1:
                raise
            log.info("backlog_waiting", error=str(exc)[:120])
            time.sleep(WAIT_SECONDS)


def run(data_dir: str, sink=None, kinds=fetch.KINDS, since=None, until=None, minutes: float | None = None,
        limit: int | None = None,
        workers: int = 2, delay: float = 0.5, transport=None) -> dict:
    """`limit`: one round of at most that many documents (to try a few)."""
    t0, rounds = time.time(), 0
    while True:
        left = None if not minutes else minutes - (time.time() - t0) / 60
        budget = ROUND_MINUTES if left is None else max(0.01, min(ROUND_MINUTES, left))
        docs = _retry(lambda: fetch.run(data_dir, kinds, since, until, limit, minutes=budget, workers=workers,
                                        delay=delay, transport=transport))
        out = {"docs": docs, "bids": _retry(lambda: bids.run(data_dir, sink))}
        rounds += 1
        print(out, flush=True)
        if limit or docs["refused"] or docs["unavailable"] or not docs["out_of_time"]:
            break
        if minutes and time.time() - t0 >= minutes * 60:
            break
    return {"rounds": rounds, "hours": round((time.time() - t0) / 3600, 2), "coverage": docs["coverage"]}
