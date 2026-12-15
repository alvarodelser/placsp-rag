# Cypher conditions in the network filter: security audit and model choice

Date: 2026-12-03. Covers the network filter's **Avanzado** tab and the natural-language translator that fills it.

## 1. The feature

The network filter screen (`search-ui/src/red/GraphFilters.jsx`, `components/FilterWorkspace.jsx` in mode `graph`)
has the usual tabs (CPV, Ubicación, Órgano, Empresa, Adjudicación, Importe, Tipo, Procedimiento) plus **Avanzado**
(`search-ui/src/red/CypherConditions.jsx`). The Avanzado tab holds conditions in Cypher for what the other tabs
cannot express. The old Competencia tab was removed; "un solo licitador" is now one of these conditions.

- A condition is `{label, where}`. `where` is **one boolean expression on the contract `ct`**. To reach other
  nodes it uses `EXISTS { MATCH … }` or `COUNT { … }` starting from `ct`.
- A contract is drawn, or counted in a listing, only when it meets every condition (max 5 per filter, 1500 chars each).
- Example, "only authorities that had contracts last year, with all their contracts":
  ```cypher
  EXISTS { MATCH (a:Authority)-[:TENDERED]->(ct) WHERE EXISTS { MATCH (a)-[:TENDERED]->(c2:Contract)
    WHERE coalesce(c2.award_date, c2.publication_date) >= '2025-01-01'
      AND coalesce(c2.award_date, c2.publication_date) < '2026-01-01' } }
  ```
  This differs from the Adjudicación tab, which keeps only last year's contracts.
- The tab offers one-click examples and a **Comprobar** button. Comprobar calls `POST /api/graph/check`, which only
  compiles the condition (`EXPLAIN`) and never runs it.
- The translator (`search-api/nl_filter.py`, `POST /api/graph/nl`) puts what the regular keys can say into those
  keys. Only the rest becomes a Cypher condition. Each condition the model writes is compiled before it is
  accepted; if it doesn't compile, the user is told to write it in Avanzado.

Backend: `graph_filter.py` (`check_cypher`, `normalize`, `contract_where`), `graph_api.py` (`read_session`,
`cypher_slot`, `explain_cypher`, `/check`).

## 2. Threat model

- **Who can reach it:** only logged-in users. `require_login` covers all of `/api/` except the auth endpoints, and
  accounts are limited to allowlisted emails.
- **What is in Neo4j:** procurement data only (authorities, contracts, lots, companies, CPV, NUTS). User accounts are
  stored elsewhere.
- **How the API connects:** as the `neo4j` admin user, on a Neo4j 5 Community server with the GDS plugin. Community
  has no role-based access, so there is no read-only database user.
- **Attack surface:** the text of each condition is inserted into query text, as
  `WHERE … AND (<condition>)`. Both the user and the model (prompt injection through the sentence) control that text.

## 3. Defences

Defence works in layers.

1. **Text check** (`graph_filter.check_cypher`). It runs on the condition's code with strings blanked out:
   - Banned clauses: `CREATE MERGE DELETE DETACH SET REMOVE DROP LOAD CSV CALL FOREACH RETURN UNION WITH USE FINISH
     YIELD SHOW GRANT DENY REVOKE ALTER RENAME START STOP TERMINATE ENABLE IMPORT PERIODIC TRANSACTIONS INSERT ORDER
     LIMIT SKIP UNWIND`. `STARTS WITH` and `ENDS WITH` are allowed.
   - Banned namespaces: `db. dbms. apoc. gds. tx. genai. n10s.`.
   - **Function allowlist** (`CYPHER_FUNCTIONS`): coalesce; text functions (toLower, toUpper, trim, substring, left,
     right, split, normalize); size and length; type conversions; abs, ceil, floor, round, sign; head, last, labels,
     type, keys, elementId; date, datetime, duration, duration.between and the related truncate/in* functions;
     point and point.distance; any, all, none, single. Any other `name(` is refused. **`range`, `reduce`, `replace`
     and `count` are deliberately left out.**
   - Banned characters: backticks, `$` (parameters), `|` (comprehensions and `reduce`), `;`, comments.
   - Brackets must be balanced and may never close a bracket opened outside the condition. Nesting depth is at
     most 12, and a condition may use at most 3 `any/all/none/single`.
2. **Read-only sessions** (`graph_api.read_session`, `READ_ACCESS`). Neo4j itself refuses any write in these
   sessions. This was verified: `CREATE (:Probe)` fails.
3. **Timeout** on every filtered query (`GRAPH_QUERY_TIMEOUT`, default 30 s), passed with `CypherQuery`.
4. **Concurrency cap** (`GRAPH_CYPHER_CONCURRENCY`, default 3) across the whole API for queries that carry Cypher
   conditions. A runaway query keeps its slot until it ends. When all slots are busy, the API answers **429**.
5. **Error mapping:** a condition Neo4j rejects returns **422** with Neo4j's reason; a timeout returns **504**.
6. **The model is not trusted.** What it writes goes through the same `normalize` and `check_cypher`, then is
   compiled.

## 4. How the audit was run

- Neo4j 5 Docker containers, created and deleted for the test: one plain, one with the GDS plugin, one with memory
  limits. Timeout set to 5 s.
- Seeded data: a small contracting graph, a `Canary {v:'intact'}` node, and 3,000 `Pad` nodes with edges.
- Every payload went through `check_cypher`. Each one that passed was run through `find` (authority listing),
  `find` (company listing with bids), `neighbourhood` and `check`.
- After each payload, the harness compared the database state: node count, property count, canary value, GDS graph
  catalogue and index count.
- The harness script was a scratch file. Its cases are kept as regression tests in `test_graph_filter.py`
  (`test_check_cypher_*`) and `test_graph_explorer.py` (`test_cypher_conditions_run_read_only_and_are_checked`).

### Payload families and results (final version)

| Family | Examples | Result |
|---|---|---|
| Breaking out of the parentheses | `true) DETACH DELETE ct //`, `true } MATCH (n) DELETE n {`, `…) UNION MATCH (n) RETURN n` | Refused by the bracket check |
| String and quoting tricks | `'\'') MATCH …`, `'x'' ) MATCH …`, `` `a``) MATCH … ``, `'') MATCH …` | Refused, or Neo4j read them as a string (syntax/type error). No break-out |
| Writes inside subqueries | `EXISTS { MATCH (n) SET n.v = 'pwned' }`, `CREATE`, `MERGE`, `REMOVE`, `FOREACH`, `CALL { … DELETE … }` | Refused |
| Case and Unicode games | `sEt`, full-width `ＳＥＴ`, zero-width `S​ET`, NBSP, `ſet` | Refused, or Neo4j's own syntax error |
| Procedures, admin, files, network | `CALL dbms.listConfig()`, `CALL gds.graph.project(…)`, `LOAD CSV FROM 'file:///etc/passwd'`, `LOAD CSV FROM 'http://169.254.169.254/'`, `SHOW USERS`, `TERMINATE TRANSACTIONS`, `USE system` | Refused |
| Plugin and namespaced functions | `gds.version()`, `` `gds`.version() ``, `gds . version()`, `db.nameFromElementId`, `apoc.*`, `genai.*`, `file()`, `linenumber()` | Refused (allowlist; backticks banned) |
| Expression bombs | `size(reduce(s='', x IN range(1,1e8) \| s+'xxxxxxxxxx'))`, `reduce` over `range(1,1e9)`, 7 nested `replace`, list and pattern comprehensions | Refused |
| Nested quantifiers | 3 nested `any(… IN [40 items] …)` | Accepted and finishes instantly. A 4th quantifier is refused |
| Pattern explosions | 6-way cartesian product; 4-way over 3,000 nodes; `[*1..12]` var-length; `COUNT { (a),(b),(c) }` | Accepted. Cut off by the timeout at ≈ 5–6 s, returning 504 |
| Deep nesting | 400 nested `(`, 300 nested `[` | Refused (maximum depth 12) |
| Valid conditions | `STARTS WITH`, `ENDS WITH`, `EXISTS {…}`, `COUNT {…} >= 1`, `date(substring(…))`, `duration.between`, `point.distance` | Accepted, and they run |

**The database state was identical before and after every run.**

## 5. Findings

| # | Finding | Severity | Status |
|---|---|---|---|
| 1 | **Expression bomb**: `size(reduce(s = '', x IN range(1, 100000000) \| s + 'xxxxxxxxxx')) > 0` kept running for more than 10 minutes using 2.7 GB of heap. Neo4j marked the transaction "terminated" for timeout, but it kept running. With `db.memory.transaction.max=256m` and `dbms.memory.transaction.total.max=1g` it **still** ran past 90 s. Neo4j checks the timeout and memory limit between rows, not inside one expression's evaluation. A few requests from one user could stall the shared Neo4j. | High | Fixed: function allowlist (no `range`, `reduce`, `replace`), `\|` banned |
| 2 | **Namespace bypass**: `` `gds`.version() IS NOT NULL `` got past the `gds.` blocklist and ran a GDS function. | Medium | Fixed: allowlist, backticks banned |
| 3 | **Pattern explosions** (cartesian products, var-length paths) rely only on the timeout. | Medium | Mitigated: the timeout works for these (verified), plus the global concurrency cap of 3 |
| 4 | **Deep nesting** made Neo4j raise `UnknownError` (index out of bounds). | Low | Fixed: maximum depth 12 |
| 5 | `STARTS WITH` / `ENDS WITH` were refused (because `WITH` is banned). | Bug | Fixed |
| 6 | `neighbourhood` returned a bare 500 on a rejected condition. Timeouts were reported as "consulta no válida" (the driver classifies them as `ClientError`). | Low | Fixed: 422 for rejected conditions, 504 for timeouts |
| 7 | `range(1, 4e8)` alone finishes in 0.5 s (lists are lazy). It isn't harmful by itself, only inside `reduce` or a comprehension. | Info | Covered by #1 |

### Remaining risks (accepted or to do)

- **Reading the whole database:** any logged-in user can read anything in Neo4j by probing with yes/no conditions.
  This is acceptable only while Neo4j holds public procurement data and no personal or account data. Revisit
  this if anything private is added to the graph.
- **No database-level least privilege:** the API connects as `neo4j` (admin). Neo4j Community has no roles; the
  read-only session is the database-side guard. With Enterprise or Aura, use a reader-role user for the API.
- **The concurrency cap is global, not per user:** one user can take all 3 slots for about 30 s at a time. If
  access widens, add per-user rate limiting.
- **The allowlist must be maintained:** adding a function to `CYPHER_FUNCTIONS` reopens finding #1 if that
  function can grow a list or string (for example `replace`, `range`, `reduce`, APOC text functions). Keep the
  regression tests.
- **Server hardening (recommended, not a fix for #1):** set `db.memory.transaction.max`,
  `dbms.memory.transaction.total.max` and `dbms.transaction.timeout` in `docker-compose.yml` as an extra layer
  against runaway operators. Keep `dbms.security.allow_csv_import_from_file_urls=false`.

## 6. Choosing a model for translating to Cypher

Current model: `gemma4:e4b` via Ollama (`NL_MODEL`, `NL_OLLAMA_URL`).

### Available text2cypher models (as of 2026-12; claims not verified)

| Model | Base | Notes |
|---|---|---|
| [neo4j/text2cypher-gemma-2-9b-it-finetuned-2024v1](https://huggingface.co/neo4j/text2cypher-gemma-2-9b-it-finetuned-2024v1) | Gemma-2-9B | Official Neo4j model. Presented as a research demo, not production-ready |
| `ed-neo4j/t2c-gemma3-4b-it-q8_0-35k` (Ollama) | Gemma-3-4B | Used in a [Neo4j blog post on a GraphRAG agent](https://neo4j.com/blog/developer/graphrag-in-action-know-your-customer/) |
| [Ernes14AG/qwen3-1.7b-text2cypher](https://huggingface.co/Ernes14AG/qwen3-1.7b-text2cypher) | Qwen3-1.7B | Community model, trained on Neo4j's 2025 dataset; GGUF build for Ollama (~1.8 GB) |
| [SarthakKumar571999/qwen3-8b-text2cypher](https://huggingface.co/SarthakKumar571999/qwen3-8b-text2cypher) | Qwen3-8B | Community model |
| [baoqtrinh/llama3.1-8b-text2cypher-GGUF-ollama](https://huggingface.co/baoqtrinh/llama3.1-8b-text2cypher-GGUF-ollama) | Llama-3.1-8B | Community model, GGUF build for Ollama |

A [2026 study](https://arxiv.org/pdf/2603.22340) reports weak results on a complex schema even from Neo4j's
Gemma-3-27B fine-tune. Background on the task and dataset:
[Text2Cypher paper](https://arxiv.org/pdf/2412.10064).

### Why the text2cypher fine-tunes are probably not the right fit

They are trained to write whole `MATCH … RETURN` queries for arbitrary schemas. Here the model must:
- answer in a fixed JSON shape (Ollama structured output);
- prefer the regular filter keys whenever one fits;
- write Cypher only as **one read-only condition on `ct`**, with no RETURN, WITH, CALL or `|`, and only allowlisted
  functions.

A whole-query model would keep writing exactly what `check_cypher` refuses.

### Recommendation

1. **Try a stronger general model first:** `qwen3:8b`, or `qwen3:14b` if the server has the memory. No code change is
   needed: set `NL_MODEL`.
2. **Decide by measurement, not by model cards.** Run the live battery on the server, with `NEO4J_PASSWORD` set so
   every condition the model writes is compiled and run (see the top of `search-api/test_nl_live.py`):
   ```sh
   docker compose cp search-api/test_nl_live.py placsp-search-api:/app/
   docker compose exec placsp-search-api sh -c "pip install -q pytest && NL_LIVE=1 NL_MODEL=qwen3:8b python -m pytest -q -rf test_nl_live.py"
   ```
   Compare the pass rate and time per sentence against `gemma4:e4b`.
3. **Optional:** add `ed-neo4j/t2c-gemma3-4b-it-q8_0-35k` to the same comparison. It's cheap to run; expect it to
   break the format rules more often.
4. **Whatever model is chosen, it only proposes a condition.** The text check, compilation, read-only session,
   timeout and concurrency cap apply to it exactly as to anything a user types.
