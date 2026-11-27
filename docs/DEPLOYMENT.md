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
| `backfill` | Downloads every PLACSP archive not on disk yet (`data/zips/`), extracts them into the staging tables, builds the current state of every tender, and loads what changed into Weaviate and Neo4j. Safe to rerun: each step resumes where it stopped |
| `daily` | Saves the live feed since the latest staged update as one more archive, then extract, build and load |
| `reconcile` | The same as `backfill`; run monthly it picks up the month that just finished |
| `stage <step>` | One step on its own: `live`, `download`, `extract`, `build`, `load` (or `all` = the backfill steps). `--channel`/`--year` limit `download` |

All of it is described in [STAGING_REPORT.md](STAGING_REPORT.md). Nothing is deleted from the
index any more: tenders the feed marks as annulled or closed are kept, with `removed_reason`.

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
| `WEAVIATE_GOMEMLIMIT` | | `4GiB` | Weaviate Go memory limit |
| `NEO4J_HTTP_PORT` | | `7474` | Published Neo4j browser port |
| `NEO4J_BOLT_PORT` | | `7687` | Published Neo4j Bolt port |
| `NEO4J_HEAP` | | `2G` | Neo4j JVM heap |
| `SEARCH_API_PORT` | | `8092` | Published search-api port |
| `CORS_ORIGINS` | | `*` | CORS origins for search-api |
| `PLACSP_CODELIST_DIR` | | `./codelists` | Codelist cache directory |
| `PLACSP_DATA_DIR` | | `./data` | Staging area: archives, Parquet tables, load state (`loaded.duckdb`) |
| `PLACSP_EXTRACT_WORKERS` | | `2` | Archives extracted in parallel |
| `PLACSP_BUILD_MEMORY` | | `4GB` | DuckDB memory limit for the build; it spills to `data/tmp` beyond it |
| `PLACSP_BUILD_THREADS` | | `4` | DuckDB threads for the build; each needs its own memory, so fewer threads need less |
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
