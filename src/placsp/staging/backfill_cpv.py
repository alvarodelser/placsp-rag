"""One-off: the CPV of every awarded lot already in the graph, from the staging tables.

Until 2026-12-17 a lot took CPV codes only from its own <cac:ProcurementProjectLot>; a single-lot contract
has none, so most of the graph's lots had no CLASSIFIED_AS and the profile pages said «Sin códigos CPV»
while the licitaciones showed them. load.to_record now gives such a lot the contract's codes; this writes the
same for what was loaded before (MERGE: running it again changes nothing).

    ./scripts/placsp-docker python -m placsp.staging.backfill_cpv          (or with the venv: python -m …)
    … --dry-run    only count
"""
import argparse
import os

import duckdb
import structlog

log = structlog.get_logger(service="placsp")

BATCH = 5000
_WRITE = ("UNWIND $rows AS x MERGE (cp:Cpv {code: x.cpv}) "
          "WITH x, cp MATCH (lo:Lot {lot_key: x.lot_key}) MERGE (lo)-[r:CLASSIFIED_AS]->(cp) "
          "RETURN count(r) AS n")


def lot_cpv_rows(data_dir: str) -> list[dict]:
    """[{lot_key, cpv}] for every result row, as load.to_record classifies it: the lot's own codes, else the
    contract's (lot_key = entry_id:first lot id of the result, '0' when none)."""
    cur = lambda t: f"read_parquet('{os.path.join(data_dir, 'current', t + '.parquet')}')"
    con = duckdb.connect()
    rows = con.execute(f"""
        WITH r AS (SELECT DISTINCT entry_id, coalesce(lot_ids[1], '0') AS lot_id FROM {cur('result')}),
             l AS (SELECT entry_id, lot_id, any_value(cpv) AS cpv FROM {cur('lot')} GROUP BY ALL)
        SELECT DISTINCT r.entry_id || ':' || r.lot_id AS lot_key, unnest(
               CASE WHEN len(coalesce(l.cpv, [])) > 0 THEN l.cpv ELSE coalesce(t.cpv, []) END) AS cpv
        FROM r JOIN {cur('tender')} t USING (entry_id)
        LEFT JOIN l ON l.entry_id = r.entry_id AND l.lot_id = r.lot_id
    """).fetchall()
    return [{"lot_key": k, "cpv": c} for k, c in rows if c]


def backfill(data_dir: str, uri: str, user: str, password: str, dry_run: bool = False) -> dict:
    rows = lot_cpv_rows(data_dir)
    stats = {"pairs": len(rows), "lots": len({r["lot_key"] for r in rows}), "written": 0}
    log.info("cpv_backfill_rows", **stats)
    if dry_run:
        return stats
    from neo4j import GraphDatabase
    with GraphDatabase.driver(uri, auth=(user, password)) as drv, drv.session() as s:
        for i in range(0, len(rows), BATCH):
            stats["written"] += s.run(_WRITE, rows=rows[i:i + BATCH]).single()["n"]
            if (i // BATCH) % 20 == 0:
                log.info("cpv_backfill_progress", done=i + BATCH, of=len(rows))
    log.info("cpv_backfill_done", **stats)
    return stats


def main(argv=None):
    from placsp.config import load_config
    ap = argparse.ArgumentParser(description="Give every awarded lot in the graph its CPV codes")
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args(argv)
    cfg = load_config()
    print(backfill(cfg.data_dir, cfg.neo4j_url, cfg.neo4j_user, cfg.neo4j_password, a.dry_run))


if __name__ == "__main__":
    main()
