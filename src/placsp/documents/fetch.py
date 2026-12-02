"""Download documents the feed links to, keep the text needed, drop the file.

Kinds: `award` (award resolutions, including single-bid ones: excluded bidders and the winner's scores), `pcap` and `ppt` (the pliegos).
Only PLACSP major contracts, and only the path PLACSP serves to this client (/FileSystem/): its firewall
refuses the other one (GetDocumentsById), so those links are counted (`coverage`) and not requested.

Order: recent documents first when asked, then award resolutions, then pliegos, each newest first. Every
document is recorded when it is done, so a run can be cut at any point and the next one takes what is left.

When documents fail one after another (`CUT_AFTER`, or `MAX_REFUSALS` refusals), one fetched before is asked
for again. If that fails too, PLACSP is down or refusing us: the run ends and the failures don't count.
If it is served, documents spread over the older ones are tried; when none is served, everything of that kind
up to that day is out of reach: the day is stored (`cutoff`) and tried again after `RECHECK_DAYS`.
"""
import datetime
import json
import os
import time
from concurrent.futures import FIRST_COMPLETED, ThreadPoolExecutor, wait

import httpx
import structlog

from placsp.documents import openings, store
from placsp.documents.text import docx_text, pdf_pages, pdf_tables, sniff

log = structlog.get_logger(service="placsp")

KINDS = ("award", "pcap", "ppt")
MAX_BYTES = 40 << 20
MAX_ATTEMPTS = 3
RETRY_HOURS = 20        # a failed document waits this long, so its attempts are not spent in one bad hour
MAX_REFUSALS = 3
CUT_AFTER = 20
PROBES = 5
RECHECK_DAYS = 30
PAGE = 1000
SECONDS_PER_FILE = 90
OPENINGS_VERSION = "1"


class Refused(Exception):
    pass


def _candidates(data_dir: str) -> str:
    """SQL: every document of the corpus. Its day is the award notice's for `award`, the first publication's for pliegos."""
    cur = lambda t: f"read_parquet('{os.path.join(data_dir, 'current', t + '.parquet')}')"
    return f"""
        WITH d AS (
            SELECT d.entry_id, d.url, d.notice_idx, d.hash,
                   CASE WHEN d.source = 'notice' THEN 'award' WHEN d.source = 'legal' THEN 'pcap' ELSE 'ppt' END AS kind
            FROM {cur('document')} d JOIN {cur('tender')} t USING (entry_id)
            WHERE t.channel = 'placsp_mayores' AND d.url IS NOT NULL
              AND (d.source IN ('legal', 'technical') OR d.source = 'notice' AND d.type_code = 'ACTA_ADJ')),
        n AS (SELECT entry_id, notice_idx, dates[1] AS day FROM {cur('notice')}),
        first AS (SELECT entry_id, min(day) AS day FROM n GROUP BY 1)
        SELECT md5(concat_ws('|', d.entry_id, d.kind, CASE WHEN d.kind = 'award' THEN d.url ELSE coalesce(d.hash, d.url) END)) AS key,
               d.entry_id, d.kind, coalesce(max(d.url) FILTER (WHERE d.url LIKE 'https://contrataciondelestado.es/FileSystem/%'), max(d.url)) AS url,
               max(CASE WHEN d.kind = 'award' THEN n.day ELSE f.day END) AS day
        FROM d LEFT JOIN n ON n.entry_id = d.entry_id AND n.notice_idx = d.notice_idx
        LEFT JOIN first f ON f.entry_id = d.entry_id
        GROUP BY ALL"""


_SERVED = "q.url LIKE 'https://contrataciondelestado.es/FileSystem/%'"


def plan(con, data_dir: str, kinds=KINDS, since: str | None = None, until: str | None = None,
         limit: int | None = None, recent: str | None = None) -> int:
    """Temp tables `corpus` (every document) and `todo` (those to fetch now, in order); how many of the latter."""
    con.execute("CREATE OR REPLACE TEMP TABLE corpus AS " + _candidates(data_dir))
    con.execute(f"""
        CREATE OR REPLACE TEMP TABLE todo AS
        SELECT q.*, row_number() OVER (ORDER BY coalesce(day >= ?, false) DESC, kind <> 'award', day DESC NULLS LAST, key) AS pos
        FROM corpus q
        WHERE {_SERVED} AND list_contains(?, kind) AND (? IS NULL OR day >= ?) AND (? IS NULL OR day <= ?)
          AND NOT EXISTS (SELECT 1 FROM doc x WHERE x.key = q.key AND (x.status <> 'failed' OR x.attempts >= {MAX_ATTEMPTS}
                          OR x.fetched_at > now() - INTERVAL {RETRY_HOURS} HOUR))
          AND NOT EXISTS (SELECT 1 FROM cutoff c WHERE c.kind = q.kind AND coalesce(q.day, '') <= c.day
                          AND c.checked_at > now() - INTERVAL {RECHECK_DAYS} DAY)
        ORDER BY pos {f'LIMIT {int(limit)}' if limit else ''}""",
        [recent, list(kinds), since, since, until, until])
    return con.execute("SELECT count(*) FROM todo").fetchone()[0]


def _rows(con, sql: str, args=()) -> list[dict]:
    res = con.execute(sql, list(args))
    cols = [c[0] for c in res.description]
    return [dict(zip(cols, r)) for r in res.fetchall()]


def pending(con, data_dir: str, *args, **kw) -> list[dict]:
    plan(con, data_dir, *args, **kw)
    return _rows(con, "SELECT * FROM todo ORDER BY pos")


def _walk(con):
    """`todo` a page at a time."""
    last = 0
    while page := _rows(con, f"SELECT * FROM todo WHERE pos > {last} ORDER BY pos LIMIT {PAGE}"):
        yield from page
        last = page[-1]["pos"]


def coverage(con, data_dir: str) -> dict:
    """documents/coverage.parquet: by kind and month, how many there are, how many PLACSP serves and where each one
    stands. Returns a line per kind; `served_from` is the first month after the last one mostly on the refused path."""
    out = os.path.join(data_dir, "documents")
    os.makedirs(out, exist_ok=True)
    path = os.path.join(out, "coverage.parquet")
    con.execute(f"""
        CREATE OR REPLACE TEMP TABLE cov AS
        SELECT q.kind, left(q.day, 7) AS month, count(*) AS total, count(*) FILTER (NOT served) AS link_refused,
               count(*) FILTER (served AND status IS NOT NULL AND status <> 'failed') AS done,
               count(*) FILTER (served AND status = 'failed' AND attempts >= {MAX_ATTEMPTS}) AS given_up,
               count(*) FILTER (served AND out_of_reach) AS out_of_reach,
               count(*) FILTER (served AND NOT out_of_reach AND (status IS NULL OR status = 'failed' AND attempts < {MAX_ATTEMPTS})) AS to_do
        FROM (SELECT q.*, {_SERVED} AS served, x.status, x.attempts,
                     coalesce(coalesce(q.day, '') <= c.day, false) AND (x.status IS NULL OR x.status = 'failed' AND x.attempts < {MAX_ATTEMPTS}) AS out_of_reach
              FROM corpus q LEFT JOIN doc x USING (key) LEFT JOIN cutoff c ON c.kind = q.kind) q
        GROUP BY ALL""")
    con.execute(f"COPY (SELECT * FROM cov ORDER BY kind, month) TO '{path}.tmp' (FORMAT parquet)")
    os.replace(path + ".tmp", path)
    rows = _rows(con, """
        SELECT kind, sum(total)::BIGINT AS total, sum(done)::BIGINT AS done, sum(to_do)::BIGINT AS to_do,
               sum(given_up)::BIGINT AS given_up, sum(link_refused)::BIGINT AS link_refused, sum(out_of_reach)::BIGINT AS out_of_reach,
               (SELECT min(b.month) FROM cov b WHERE b.kind = cov.kind AND b.month > coalesce(
                   (SELECT max(a.month) FROM cov a WHERE a.kind = cov.kind AND a.link_refused * 2 > a.total), '')) AS served_from,
               (SELECT day FROM cutoff c WHERE c.kind = cov.kind) AS cutoff
        FROM cov GROUP BY kind ORDER BY kind""")
    return {r.pop("kind"): r for r in rows}


def get(http: httpx.Client, url: str) -> bytes:
    t0, buf = time.time(), bytearray()
    with http.stream("GET", url) as r:
        if r.status_code in (403, 429):
            raise Refused(f"HTTP {r.status_code}")
        r.raise_for_status()
        for chunk in r.iter_bytes():
            buf += chunk
            if len(buf) > MAX_BYTES:
                raise ValueError("larger than the limit")
            if time.time() - t0 > SECONDS_PER_FILE:
                raise TimeoutError("too slow")
    if b"Request Rejected" in buf[:300]:
        raise Refused("Request Rejected")
    return bytes(buf)


def _read(kind: str, data: bytes) -> tuple[str, list[str], int, list]:
    """(format, text of each page, pages, tables)"""
    fmt = sniff(data)
    if fmt == "pdf":
        pages, n = pdf_pages(data)
        tables = pdf_tables(data) if kind == "award" else []
        return fmt, pages, n, tables
    if fmt == "docx":
        return fmt, [docx_text(data)], None, []
    return fmt, [], None, []


def keep(con, d: dict, data: bytes) -> str:
    """Store what is kept of one file; its status: ok, no_text (scanned) or unsupported."""
    fmt, pages, n, tables = _read(d["kind"], data)
    text = store.redact("\n\n".join(pages))
    status = "unsupported" if fmt not in ("pdf", "docx") else "ok" if len(text.strip()) >= 200 else "no_text"
    con.execute("BEGIN")
    if status == "ok" and d["kind"] == "award":
        con.execute("INSERT OR REPLACE INTO award_text VALUES (?, ?, ?, ?, NULL)",
                    [d["key"], d["entry_id"], text, store.redact(json.dumps(tables, ensure_ascii=False))])
    elif status == "ok":
        opening = openings.opening([store.redact(p) for p in pages])
        con.execute("INSERT OR REPLACE INTO pliego_text VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                    [d["key"], d["entry_id"], d["kind"], openings.objeto(text), opening, len(text), n, OPENINGS_VERSION])
    con.execute("""INSERT OR REPLACE INTO doc SELECT ?, ?, ?, ?, ?, ?, coalesce((SELECT attempts FROM doc WHERE key = ?), 0) , NULL, ?, ?, ?, now()""",
                [d["key"], d["entry_id"], d["kind"], d["url"], d["day"], status, d["key"], fmt, len(data), n])
    con.execute("COMMIT")
    return status


def _failed(con, d: dict, error: str):
    con.execute("""INSERT OR REPLACE INTO doc SELECT ?, ?, ?, ?, ?, 'failed',
                   coalesce((SELECT attempts FROM doc WHERE key = ?), 0) + 1, ?, NULL, NULL, NULL, now()""",
                [d["key"], d["entry_id"], d["kind"], d["url"], d["day"], d["key"], error[:200]])


class _Run:
    def __init__(self, con, http, stats):
        self.con, self.http, self.stats = con, http, stats
        self.cut: set[str] = set()          # kinds out of reach from here on
        self.seen: set[str] = set()         # documents tried as probes
        self.streak: dict[str, list[dict]] = {}     # documents of each kind failed since the last one served
        self.refusals = 0

    def served(self, d: dict, data: bytes) -> None:
        self.refusals = 0
        self.streak[d["kind"]] = []
        self.con.execute("DELETE FROM cutoff WHERE kind = ? AND coalesce(?, '') <= day", [d["kind"], d["day"]])
        _failed(self.con, d, "reading")     # counted first: a file that kills the process is not read forever
        try:
            self.stats[keep(self.con, d, data)] += 1
        except Exception as exc:  # noqa: BLE001  one unreadable file must not stop the run
            try:
                self.con.execute("ROLLBACK")
            except Exception:  # noqa: BLE001
                pass
            self.con.execute("UPDATE doc SET error = ? WHERE key = ?", [f"{type(exc).__name__}: {exc}"[:200], d["key"]])
            self.stats["failed"] += 1

    def failed(self, d: dict, exc: Exception) -> bool:
        """Record it; False when the run must end."""
        kind = d["kind"]
        _failed(self.con, d, f"{type(exc).__name__}: {exc}")
        self.stats["failed"] += 1
        self.streak.setdefault(kind, []).append(d)
        self.refusals = self.refusals + 1 if isinstance(exc, Refused) else 0
        n = len(self.streak[kind])
        if kind in self.cut or (n % CUT_AFTER and self.refusals != MAX_REFUSALS):
            return True
        if not self.control():
            self.stats["refused" if isinstance(exc, Refused) else "unavailable"] = True
            lost = [x["key"] for docs in self.streak.values() for x in docs]
            self.con.execute("UPDATE doc SET attempts = attempts - 1 WHERE list_contains(?, key) AND status = 'failed'", [lost])
            self.con.execute("DELETE FROM doc WHERE attempts <= 0 AND status = 'failed'")
            self.stats["failed"] -= len(lost)
            log.warning("docs_unavailable", error=f"{type(exc).__name__}: {exc}"[:200])
            return False
        if n % CUT_AFTER == 0:
            self.find_cutoff(d)
        return True

    def control(self) -> bool:
        """Is a document fetched before still served?"""
        for (url,) in self.con.execute("SELECT url FROM doc WHERE status <> 'failed' ORDER BY fetched_at DESC LIMIT 2").fetchall():
            try:
                get(self.http, url)
                return True
            except Exception:  # noqa: BLE001
                continue
        return False

    def find_cutoff(self, d: dict) -> None:
        kind = d["kind"]
        day = min((x["day"] or "" for x in self.streak[kind]), default="")     # the oldest: newer ones may be retries
        older = _rows(self.con, f"""
            SELECT * EXCLUDE (part, rn) FROM (SELECT *, row_number() OVER (PARTITION BY part ORDER BY day DESC, key) AS rn FROM (
                SELECT q.*, ntile({PROBES}) OVER (ORDER BY day DESC, key) AS part FROM corpus q
                WHERE {_SERVED} AND key NOT IN (SELECT key FROM doc) AND kind = ? AND coalesce(day, '') < ? AND NOT list_contains(?, key)))
            WHERE rn = 1""", [kind, day, list(self.seen)])
        if len(older) < PROBES:     # too little left to tell
            return
        # the newest of each fifth of what is left: the cut is made only when all of them fail
        for p in older:
            self.seen.add(p["key"])
            try:
                data = get(self.http, p["url"])
            except Exception as exc:  # noqa: BLE001
                _failed(self.con, p, f"{type(exc).__name__}: {exc}")
                self.stats["failed"] += 1
                continue
            log.info("docs_bad_patch", kind=kind, day=day, older_served=p["day"])
            self.served(p, data)
            return
        self.cut.add(kind)
        self.con.execute("INSERT OR REPLACE INTO cutoff VALUES (?, ?, ?, now())",
                         [kind, day, f"{len(self.streak[kind])} in a row and {len(older)} older ones failed"])
        log.warning("docs_cutoff", kind=kind, day=day)


def run(data_dir: str, kinds=KINDS, since: str | None = None, until: str | None = None, limit: int | None = None,
        minutes: float | None = None, workers: int = 2, delay: float = 0.5, recent: str | None = None, transport=None) -> dict:
    """`recent`: documents published from this day go first, whatever their kind."""
    t0 = time.time()
    con = store.connect(data_dir)
    stats = {"pending": 0, "ok": 0, "no_text": 0, "unsupported": 0, "failed": 0, "refused": False,
             "unavailable": False, "out_of_time": False}
    try:
        stats["pending"] = plan(con, data_dir, kinds, since, until, limit, recent)
        log.info("docs_start", pending=stats["pending"], since=since, until=until)
        _fetch_all(con, stats, t0, minutes, max(1, workers), delay, transport)
        stats["coverage"] = coverage(con, data_dir)
        store.export(con, data_dir)
    finally:
        con.close()
    stats["seconds"] = round(time.time() - t0, 1)
    log.info("docs_done", **stats)
    return stats


def _fetch_all(con, stats, t0, minutes, workers, delay, transport):
    queue, running, n, stop = _walk(con), {}, 0, False

    def fetch(d):
        time.sleep(delay)
        return get(http, d["url"])

    # PLACSP chains to the Spanish FNMT CA, which is missing from most trust stores.
    with httpx.Client(verify=False, follow_redirects=True, timeout=60, transport=transport,
                      headers={"User-Agent": "placsp-ingest"}) as http, ThreadPoolExecutor(workers) as pool:
        state = _Run(con, http, stats)
        while True:
            while not stop and len(running) < workers:
                if minutes and time.time() - t0 > minutes * 60:
                    stats["out_of_time"] = stop = True
                    break
                d = next((x for x in queue if x["kind"] not in state.cut and x["key"] not in state.seen), None)
                if d is None:
                    stop = True
                    break
                running[pool.submit(fetch, d)] = d
            if not running:
                break
            done, _ = wait(running, return_when=FIRST_COMPLETED)
            for f in done:
                d = running.pop(f)
                try:
                    data = f.result()
                except Exception as exc:  # noqa: BLE001
                    if not stats["refused"] and not stats["unavailable"] and not state.failed(d, exc):
                        stop = True
                    continue
                state.served(d, data)
                n += 1
                if n % 200 == 0:
                    log.info("docs_progress", done=n, of=stats["pending"], seconds=round(time.time() - t0))


def since_days(days: int) -> str:
    return (datetime.date.today() - datetime.timedelta(days=days)).isoformat()
