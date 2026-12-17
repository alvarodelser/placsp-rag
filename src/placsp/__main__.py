import argparse
from placsp.config import load_config
from placsp.storage.weaviate_schema import ensure_class
from placsp.storage.graph_sink import GraphSink

def _graph_sink(cfg):
    if not cfg.neo4j_url:
        return None
    return GraphSink(cfg.neo4j_url, cfg.neo4j_user, cfg.neo4j_password)

def _loader(cfg):
    from placsp.ai.embedder import Embedder
    from placsp.storage.upserter import Upserter
    from placsp.staging.load import Loader
    return Loader(cfg.data_dir,
                  Embedder(cfg.vectorizer_url, cfg.embed_batch_size, cfg.request_timeout, workers=cfg.embed_workers),
                  Upserter(cfg.weaviate_url, cfg.weaviate_api_key, cfg.weaviate_class, cfg.request_timeout,
                           batch_size=cfg.upsert_batch_size),
                  graph_sink=_graph_sink(cfg))

def _bid_sink(cfg):
    if not cfg.neo4j_url:
        return None
    from placsp.storage.bid_sink import BidSink
    return BidSink(cfg.neo4j_url, cfg.neo4j_user, cfg.neo4j_password)

def _enrich_sink(cfg):
    if not cfg.neo4j_url:
        return None
    from placsp.storage.enrich_sink import EnrichSink
    return EnrichSink(cfg.neo4j_url, cfg.neo4j_user, cfg.neo4j_password)

def _stage(cfg, steps, channels=None, years=None, workers=2, memory="4GB", threads=None, docs=None, reload=False,
           force=False):
    """Run steps in order: live, download, registers, extract, build, load, enrich, docs, bids or backlog."""
    from placsp.documents import store
    from placsp.staging import sources, extract, build, live
    if "live" in steps:
        print(live.fetch_live(cfg.data_dir, channels))
    if "download" in steps:
        print(sources.download_missing(cfg.data_dir, sources.archives(channels, years)))
    if "registers" in steps:
        from placsp.staging import registers
        print(registers.run(cfg.data_dir, force=force, invente=cfg.invente_fetch))
    if "extract" in steps:
        print(f"extracted {len(extract.extract_all(cfg.data_dir, workers))} archives")
    if "build" in steps:
        print(build.build(cfg.data_dir, cfg.codelist_dir, memory, threads))
    if "load" in steps:
        print(_loader(cfg).load())
    if "enrich" in steps:
        from placsp.staging import enrich
        sink = _enrich_sink(cfg)
        try:
            print(enrich.run(cfg.data_dir, sink, reload=reload))
        finally:
            if sink is not None:
                sink.close()
    if "docs" in steps:
        from placsp.documents import fetch
        try:
            print(fetch.run(cfg.data_dir, workers=cfg.docs_workers, delay=cfg.docs_delay, **(docs or {})))
        except store.Busy:
            print("docs: another run (backfill?) has the documents and will take the new ones")
    if "bids" in steps:
        from placsp.documents import bids
        try:
            print(bids.run(cfg.data_dir, _bid_sink(cfg), reload))
        except store.Busy:
            print("bids: another run (backfill?) has the documents")
    if "backlog" in steps:
        from placsp.documents import backlog
        opts = {k: v for k, v in (docs or {}).items() if k != "recent"}
        print(backlog.run(cfg.data_dir, _bid_sink(cfg), workers=cfg.docs_workers, delay=cfg.docs_delay, **opts))

# backfill: every archive not on disk yet, everything that changed into search and graph, then every
# document not fetched yet and its bids (backlog).
# reconcile: the same without the documents; run monthly it picks up the month that just finished.
# daily: the live feed since the latest staged update, then documents (docs) for a while, the recent ones
# first and older ones with the time left, and the bids in them (bids).
# registers (DIR3, INVENTE) fetch only when their copy is a month old; enrich writes only what changed.
RUNS = {"backfill": ("download", "registers", "extract", "build", "load", "enrich", "backlog"),
        "reconcile": ("download", "registers", "extract", "build", "load", "enrich", "bids"),
        "daily": ("live", "extract", "build", "load", "enrich", "docs", "bids")}

def main(argv=None):
    parser = argparse.ArgumentParser(prog="placsp")
    sub = parser.add_subparsers(dest="cmd", required=True)
    for name in ("init-schema", "init-graph", "backfill", "daily", "reconcile"):
        sub.add_parser(name)
    sub.add_parser("backfill-updated-month",
                   help="one-off: set updated_month on the objects loaded before it existed")
    stage = sub.add_parser("stage", help="run one staging step (or all of the backfill ones)")
    stage.add_argument("step", choices=["live", "download", "registers", "extract", "build", "load", "enrich", "bids",
                                               "backlog", "all"])
    stage.add_argument("--channel", action="append", help="limit live/download to these channels")
    stage.add_argument("--year", action="append", type=int, help="limit download to these years")
    stage.add_argument("--workers", type=int, default=2, help="archives extracted in parallel")
    stage.add_argument("--memory", default=None, help="DuckDB memory limit for build (PLACSP_BUILD_MEMORY)")
    stage.add_argument("--threads", type=int, default=None, help="DuckDB threads for build (PLACSP_BUILD_THREADS)")
    stage.add_argument("--kind", action="append", choices=["award", "pcap", "ppt"], help="backlog: only these documents")
    stage.add_argument("--since", help="backlog: published from this day (YYYY-MM-DD)")
    stage.add_argument("--until", help="backlog: published up to this day")
    stage.add_argument("--limit", type=int, help="backlog: one round of at most this many documents")
    stage.add_argument("--minutes", type=float, help="backlog: stop after this long (the next run continues)")
    stage.add_argument("--reload", action="store_true",
                       help="bids, enrich: write everything to the graph again (after rebuilding Neo4j)")
    stage.add_argument("--force", action="store_true", help="registers: fetch even if the copy is recent")
    args = parser.parse_args(argv)
    cfg = load_config()
    if args.cmd == "stage":
        steps = RUNS["backfill"] if args.step == "all" else (args.step,)
        _stage(cfg, steps, args.channel, args.year, args.workers, args.memory or cfg.build_memory,
               args.threads or cfg.build_threads,
               docs={"kinds": args.kind or ("award", "pcap", "ppt"), "since": args.since, "until": args.until,
                     "limit": args.limit, "minutes": args.minutes},
               reload=args.reload, force=args.force)
        return
    if args.cmd == "init-schema":
        from placsp.storage.weaviate_schema import CLASS_DEF, PLIEGO_CRITERIA_CLASS_DEF
        for name, d in ((cfg.weaviate_class, CLASS_DEF), ("Placsp_pliego_criteria", PLIEGO_CRITERIA_CLASS_DEF)):
            created = ensure_class(cfg.weaviate_url, cfg.weaviate_api_key, name, class_def=d, timeout=cfg.request_timeout)
            print(name, "created" if created else "exists")
        return
    if args.cmd == "backfill-updated-month":
        from placsp.storage.weaviate_schema import CLASS_DEF
        from placsp.storage.month_backfill import backfill_updated_month
        ensure_class(cfg.weaviate_url, cfg.weaviate_api_key, cfg.weaviate_class, class_def=CLASS_DEF,
                     timeout=cfg.request_timeout)
        print(backfill_updated_month(cfg.weaviate_url, cfg.weaviate_api_key, cfg.weaviate_class))
        return
    if args.cmd == "init-graph":
        gs = _graph_sink(cfg)
        if gs is None:
            print("neo4j not configured"); return
        gs.ensure_constraints(); gs.close()
        print("constraints ensured")
        return
    docs = None
    if args.cmd == "daily":
        from placsp.documents.fetch import since_days
        docs = {"recent": since_days(cfg.docs_days), "minutes": cfg.docs_minutes}
    _stage(cfg, RUNS[args.cmd], workers=cfg.extract_workers, memory=cfg.build_memory, threads=cfg.build_threads, docs=docs)

if __name__ == "__main__":
    main()
