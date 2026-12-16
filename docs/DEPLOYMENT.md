# PLACSP — Deployment Reference

## Services

All services are defined in `docker-compose.yml` and launched with:

```bash
cp .env.example .env   # set WEAVIATE_API_KEY and NEO4J_PASSWORD
docker compose up -d
```

| Container | Role | Port(s) |
|---|---|---|
| `placsp-weaviate` | Vector store (Weaviate 1.28) | `8087` (HTTP), `50052` (gRPC) |
| `placsp-neo4j` | Company graph (Neo4j 5) | `7474` (browser), `7687` (Bolt) — localhost only |
| `placsp-search-api` | Search API (FastAPI/uvicorn) | `8092` — localhost only |
| `placsp-init-schema` | One-shot: creates Weaviate schema | — |
| `placsp-init-graph` | One-shot: creates Neo4j constraints | — |

**Volumes:** `placsp_weaviate_data`, `placsp_neo4j_data`, `placsp_feedback_data` — persisted across restarts, removed only by `docker compose down -v`.

## External dependencies

Shared AI services on the server's internal network `wiig-net` (`oeg-metacognition/wiig-*`).
They publish no host port; `placsp-search-api` and `placsp-ingester` join `wiig-net` and call
them by name.

| Service | Address | Used by |
|---|---|---|
| `wiig-embed` (BGE-M3) | `http://wiig-embed:8089` | `placsp-search-api`, `placsp-ingester`, pilot |
| `wiig-rerank` (bge-reranker-v2-m3) | `http://wiig-rerank:80` | `placsp-search-api` (Preguntar) |
| `ollama_high` | `http://ollama_high:11434` | `placsp-search-api` (answers), pilot |
| `wiig-extract`, `wiig-summarize`, `wiig-nli`, `wiig-ocr` | `http://wiig-<name>:8000` (ocr: `:8084`) | pilot |

`wiig-net` must exist before `docker compose up`.

## Startup sequence

On `docker compose up -d`:

1. `placsp-weaviate` and `placsp-neo4j` start.
2. `placsp-init-schema` polls Weaviate until ready, then runs `python -m placsp init-schema` (idempotent).
3. `placsp-init-graph` waits for Neo4j and for `placsp-init-schema` to complete, then runs `python -m placsp init-graph` (idempotent).
4. `placsp-search-api` starts after `placsp-init-schema` completes.

## Ingestion

Ingestion runs on the **host** (not in Docker), talking to published ports.

`scripts/placsp` is the entrypoint — it auto-creates the venv, installs the package, and populates codelists on first run:

```bash
./scripts/placsp <command>
```

| Command | What it does |
|---|---|
| `init-schema` | Creates or verifies the Weaviate schema |
| `backfill` | Downloads every PLACSP archive not on disk yet (`data/zips/`) and the registers (`registers`), extracts them into the staging tables, builds the current state of every tender, and loads what changed into Weaviate and Neo4j, then the register links (`enrich`); then `backlog`: every document of the corpus not fetched yet, and its bids, in rounds of an hour. Safe to rerun: each step resumes where it stopped |
| `daily` | Saves the live feed since the latest staged update as one more archive, then extract, build, load and `enrich`; then `docs` for up to `PLACSP_DOCS_MINUTES` (documents of the last `PLACSP_DOCS_DAYS` days, then older ones not fetched yet) and `bids` |
| `reconcile` | The same as `backfill` (registers included) without the documents (it only writes pending bids); run monthly it picks up the month that just finished |
| `stage <step>` | One step on its own: `live`, `download`, `registers`, `extract`, `build`, `load`, `enrich`, `bids`, `backlog` (or `all` = the backfill steps). `--channel`/`--year` limit `download`; `--kind`/`--since`/`--until`/`--limit`/`--limit`/`--minutes` limit `backlog`; `--force` fetches the registers before their month is up; `--reload` writes every bid or register link again. Documents need no flag: `daily` and `backfill` fetch them |

All of it is described in [STAGING_REPORT.md](STAGING_REPORT.md). Nothing is deleted from the
index any more: tenders the feed marks as annulled or closed are kept, with `removed_reason`.

### Public registers (DIR3, INVENTE)

`registers` keeps local copies of two free public registers in `data/registers/` (spec:
`docs/superpowers/specs/2026-12-01-public-registers-enrichment-design.md`):

- **DIR3**, the directory of administrative units: five Excel lists from administracionelectronica.gob.es.
- **INVENTE**, the inventory of public-sector entities: one JSON call to the IGAE.

Each is fetched once its copy is 25 days old, as `placsp-ingest`, a few seconds between files. A new
snapshot is used only if it parses, has the expected columns and at least 90% of the previous rows;
otherwise the previous copy stays and the reason is in `REJECTED`. A refusal stops that register for the
run, with no retries. To load files by hand, put them in a new `data/registers/dir3/<yyyymmdd>/` folder
(any name with AGE, CCAA, EELL, Univ or Inst) or as `data/registers/invente/<yyyymmdd>.json`; the next run
checks them the same way. The INVENTE host's robots.txt disallows all paths: `PLACSP_INVENTE_FETCH=0`
leaves it to files dropped by hand.

`build` matches authorities and winners against the copies (`current/authority_register`,
`company_public_entity`, `company_authority`), and `enrich` writes the result to Neo4j: DIR3 and INVENTE
properties on `Authority` and `Company`, `PART_OF`, `SAME_ENTITY_AS` and `SAME_NIF_AS`. No node is created;
only what changed is written (`data/enriched.duckdb`). After rebuilding Neo4j: `stage enrich --reload`.
`python scripts/sample_register_links.py data out_dir` writes random links per rule to check by hand.

Reuse: BOE and PAE allow commercial reuse citing the source; DIR3 comes under the PAE notice.

### Documents and bids

`docs` downloads, for PLACSP major contracts, every award resolution (single-bid ones too: they can name excluded bidders and the winner's scores) and the
PCAP and PPT, keeps text and drops the file. `bids` reads the bidders out of the resolutions by rule (no model)
and writes `(Company)-[:BID_ON {outcome, price, score, rank, detail, doc_url}]->(Lot)`, or `->(Contract)` when the
tender has several results. `outcome`: `won`, `lost`, `excluded` or `unknown` (framework agreements).

| Where (`PLACSP_DATA_DIR`) | What |
|---|---|
| `documents/pliego_text.parquet` | `objeto` (the clause) and `opening` (first 8,000 characters) of each PCAP and PPT. For experiments: nothing reads it |
| `documents/bid.parquet`, `award.parquet` | Every bidder found, with the table rows about it in `detail`; and each resolution's check (`status`) |
| `documents/coverage.parquet` | By kind and month: how many documents there are, done, left to do, given up, on the refused path |
| `documents.duckdb` | State, and the resolutions' text to parse again without downloading |

- Only resolutions whose `status` is `ok` reach the graph, and only companies with a NIF; individuals are left out.
  `unchecked`: the feed has neither winner nor bids to compare with. `excess`: more bidders than bids received. `winner_absent`: the feed's winner is not in the document.
- A price or score is written only when the feed's winner confirms the column read.
- Documents from before about September 2024, and actas and reports, are on a path PLACSP's firewall refuses to
  this client; they are not requested, only counted. `served_from` in the output is the month worked out from the links.
- Twenty failures in a row (or three refusals): a document fetched before is asked for again. If it fails too, the
  run ends and nothing is counted as tried. If it is served and five older ones spread over the rest all fail, the
  day is kept as that kind's `cutoff`, and older documents are not asked for again for 30 days.
- A failed document is tried again after 20 hours, three times in all.
- `documents.duckdb` takes one writer. While `backfill` has it, `daily` skips documents (the backfill takes the new
  ones in its next round); while `daily` has it, `backfill` waits.

Past data: `backfill` does it; only the documents (nothing is extracted or loaded again):

```bash
./scripts/placsp-docker stage backlog                 # award resolutions, then PCAP and PPT; rerun to continue
./scripts/placsp-docker stage backlog --kind award    # only the award resolutions
```

After rebuilding Neo4j from nothing: `stage bids --reload`.

Scheduled via cron (example):

```cron
15 3 * * * cd /home/afontecha/placsp && { echo "=== $(date) daily"; ./scripts/placsp-docker daily; echo "=== exit=$?"; } >> /home/afontecha/placsp/logs/placsp-daily.log 2>&1
30 4 1 * * cd /home/afontecha/placsp && { echo "=== $(date) reconcile"; ./scripts/placsp-docker reconcile; echo "=== exit=$?"; } >> /home/afontecha/placsp/logs/placsp-reconcile.log 2>&1
```

The log must be somewhere the crontab's user can write. With `>> /var/log/...` as a normal user,
the shell can't open the file and cron drops the whole command: nothing runs and nothing is
logged. Each run leaves its date and exit code; `tail ~/placsp/logs/placsp-daily.log` shows the
last one.

`placsp-docker` runs the same commands in a container on `wiig-net`, where the shared embedding
service (`wiig-embed`) lives; it publishes no host port. `scripts/placsp` (host, venv) still works
for anything that doesn't embed, or with wiig-embed's debug port up (`VECTORIZER_URL=http://localhost:9901`).

Codelists are pre-populated automatically on first run. To refresh against a new feed file:

```bash
python scripts/fetch_codelists.py <feed.atom> ./codelists
```

## Environment variables

Loaded from `.env` in the repo root (auto-sourced by `scripts/placsp`).

| Variable | Required | Default | Notes |
|---|---|---|---|
| `WEAVIATE_API_KEY` | ✓ | — | Shared by Weaviate container and ingester |
| `NEO4J_PASSWORD` | ✓ | — | Neo4j auth |
| `WEAVIATE_URL` | | `http://localhost:8087` | Override for Docker-mode ingestion |
| `VECTORIZER_URL` | | `http://wiig-embed:8089` | BGE-M3 (`wiig-embed`); host-side scripts: `http://localhost:9901` (its debug port) |
| `WEAVIATE_HTTP_PORT` | | `8087` | Published Weaviate HTTP port |
| `WEAVIATE_GRPC_PORT` | | `50052` | Published Weaviate gRPC port |
| `WEAVIATE_GOMEMLIMIT` | | `32GiB` | Weaviate Go memory limit; too low shows as `cleanup_skipped_oom` in its log and slow queries |
| `NEO4J_HTTP_PORT` | | `7474` | Published Neo4j browser port |
| `NEO4J_BOLT_PORT` | | `7687` | Published Neo4j Bolt port |
| `NEO4J_HEAP` | | `2G` | Neo4j JVM heap |
| `SEARCH_API_PORT` | | `8092` | Published search-api port |
| `CORS_ORIGINS` | | `*` | CORS origins for search-api |
| `SLOW_REQUEST_MS` | | `1500` | search-api logs requests slower than this, with their Server-Timing |
| `RANK_CACHE_TTL` | | `300` | search-api: seconds a ranked search's candidates are kept for paging |
| `PLACSP_CODELIST_DIR` | | `./codelists` | Codelist cache directory |
| `PLACSP_DATA_DIR` | | `./data` | Staging area: archives, Parquet tables, load state (`loaded.duckdb`) |
| `PLACSP_EXTRACT_WORKERS` | | `2` | Archives extracted in parallel |
| `PLACSP_BUILD_MEMORY` | | `4GB` | DuckDB memory limit for the build; it spills to `data/tmp` beyond it |
| `PLACSP_BUILD_THREADS` | | `4` | DuckDB threads for the build; each needs its own memory, so fewer threads need less |
| `PLACSP_DOCS_DAYS` | | `14` | `daily`: documents published in this many days go first |
| `PLACSP_DOCS_MINUTES` | | `60` | `daily`: longest time on documents |
| `PLACSP_DOCS_WORKERS` | | `2` | Documents downloaded in parallel |
| `PLACSP_DOCS_DELAY` | | `0.5` | Seconds each download waits before starting |
| `PLACSP_REGISTERS_DIR` | | `$PLACSP_DATA_DIR/registers` | DIR3 and INVENTE snapshots and copies |
| `PLACSP_INVENTE_FETCH` | | `1` | `0`: do not call the INVENTE API; use files dropped by hand |
| `PLACSP_EMBED_BATCH` | | `48` | Vectorizer batch size |
| `PLACSP_EMBED_WORKERS` | | `2` | Embedding requests in flight |

## Rollback

```bash
# Drop indexed data, keep containers:
python -m placsp init-schema   # after manually deleting the Weaviate class

# Wipe everything (data volumes too):
docker compose down -v
```

---

For one-feed end-to-end validation see [RUNBOOK.md](RUNBOOK.md).
For known issues and hardening backlog see [FOLLOWUPS.md](FOLLOWUPS.md).
