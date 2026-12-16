# Public registers: BORME, DIR3 and INVENTE (SP2, first part) — Design Spec

**Date:** 2026-12-01
**Status:** Draft, pending review
**Builds on:** `2026-06-23-placsp-company-graph-design.md` (SP1), `docs/ENRICHMENT_SOURCES.md` (C6, A1, A2)

## 1. Goal

Complete what a company or a contracting authority *is*, from three free public registers:

| Register | Completes | Joins by |
|---|---|---|
| **BORME** Section A (Mercantile Registry gazette, 2009 on) | Companies, and authorities that are companies: business purpose (*objeto social*), incorporation, status, address, capital, name changes | Registered name (no NIF is published) |
| **DIR3** (directory of administrative units) | Authorities: official name, hierarchy, administration level, entity type | DIR3 code, NIF, name |
| **INVENTE** (inventory of public-sector entities) | Public companies, foundations, consortia, agencies, universities, mutuas: legal form. Also flags winners that are public entities | NIF, DIR3 code, name |

**How it works:** we keep a simplified local copy of each register. When a company or authority that is
new to us arrives in the feed, it is looked up in the copies, and what is found is written to Neo4j. The
registers themselves are never loaded: an entity that neither buys nor wins gets no node.

What companies win and authorities buy stays in the graph and is read from neighbours. Nothing here
copies it. LLM summaries come later and will read the graph plus these facts.

**Out of scope:** LLM summaries, embeddings or search changes, directors and shareholders, UTE members,
fuzzy name matching, natural persons, INE/budgets, sources needing payment.

## 2. What was measured

Local staging build: 13,286 authorities, 917,985 tenders, 205,525 winner NIFs. Non-mayores channels end
in 2023, so counts are lower bounds. BORME: 36 days (two a year, 2009–2026), 1,094 PDFs, 81,452 entries.

### 2.1 Winner NIFs

| | Count |
|---|---:|
| Non-empty NIFs | 205,525 |
| Valid check character as published | 191,144 |
| Valid after removing `ES` and one extra zero | 192,622 (191,494 distinct) |
| Natural persons (DNI/NIE) | 63,604: 31% of NIFs, 15% of winner rows |
| Valid A/B NIFs (SA, SL), the BORME target | about 105,500, of which 28,754 have 5 or more awards |

### 2.2 BORME

| | Result |
|---|---|
| API coverage | from 2009; 2001, 2005 and 2008 dates returned 404 |
| Download | 7–11 MB per sampled day; about 35 GB for roughly 4,400 days, transient |
| Time | 1,094 PDFs in 124 s with 4 connections, so about 4 h for the backfill |
| Kept rows | 3.1 MB per 81,452 entries without free text, so about 0.4 GB for 10M |
| Objeto social | cut at about 300 characters; 28% near the cut, 28% catch-all wording |
| Match, rules of §6.2 | 5,278 entries, 3,898 NIFs; 155 entries (3%) have more than one candidate and are dropped |
| Sanity check | of 224 unambiguous matched incorporations with a known first award, 1 was more than 180 days after that award |
| Objeto social, extrapolated | about 31k companies by incorporation (30% of A/B). Adding changes of purpose: at most 43% (upper bound, as companies repeat) |

The sanity check only sees wrong matches that happen to be out of order, so it supports the rules but is
not a precision figure. §9 asks for a hand-checked sample.

### 2.3 Authorities

Each authority is counted once, by the first rule that matches:

| Rule | Authorities | Share of tenders |
|---|---:|---:|
| 1. DIR3 code in the current lists | 6,038 | 59.7% |
| 2. NIF in DIR3 | 1,522 | 20.7% |
| 3. NIF or DIR3 code in INVENTE | 358 | 3.5% |
| 4. Unique exact name in DIR3 | 994 | 3.3% |
| 5. Exact name in INVENTE | 211 | 0.6% |
| 6. Unique DIR3 name after removing the office part | 246 | 1.1% |
| **Identified** | **9,369 (71%)** | **88.9%** |
| 7. Only a parent in the feed's chain is in DIR3 | 920 | 2.8% |
| 8. Nothing | 2,997 | 8.3% |

- Rules 1–3 use keys. Rules 4–6 use names and have not been checked by hand: rule 4 wrongly accepted
  "Consejo de Administración" (500 tenders). §6.3 adds a stop-list.
- Rule 7 does not identify the authority. It only places it under a body.
- 1,323 authorities (103k tenders) carry a DIR3 code missing from the lists, which hold current units only.
  Some are recovered by rules 2–6.

911 winner NIFs are INVENTE entities: 13,380 awards, 1.4% of all.

## 3. Principles

1. **Registers never block the feed.** A register that fails keeps its last good copy; the run continues.
2. **An uncertain match is not linked.** Candidates stay in the staging table with their status.
3. **Every link carries provenance:** `source`, `method`, `matched_at`.
4. **Whitelisted fields only.** BORME free text holds people's names and is never stored.
5. **Servers' limits are respected.** Generic `placsp-ingest` user agent, spaced calls, backoff. If a
   firewall refuses the client, the step stops and reports it; it does not imitate a browser.

## 4. Fetch

```
data/registers/
  borme/<yyyy>/<yyyymmdd>.parquet     one file per publication day (may be empty)
  dir3/<yyyymmdd>/{age,ccaa,eell,univ,inst}.xlsx
  invente/<yyyymmdd>.json
```

### 4.1 BORME (`src/placsp/staging/borme.py`)
- For each weekday from 2009-01-01 (or the last file) to today: summary from
  `boe.es/datosabiertos/api/borme/sumario/<yyyymmdd>`, then each Section A PDF, 4 at a time.
- A 404 on a past date writes an empty file. A 404 today or any other error writes nothing, so it is retried.
- PDFs are temporary and deleted even if parsing fails. The day's file is written only when **every** PDF
  parsed (`.part` then rename).
- **Completeness check:** entry numbers in a PDF are consecutive. A gap is logged and stored as `gaps`.
- **Fields:** `day, province, num, name, core, form, sheet, is_incorporation, start_date, purpose,
  new_purpose, new_name, address, capital, dissolved, extinguished, insolvency, merged`, plus
  `parser_version, norm_version`. Not stored: officers, auditors, proxies, sole shareholders, free text.
- `core`/`form` (normalised name and legal form) are computed here, so `build` never normalises 10M rows.
- **PDF library:** the test used PyMuPDF (AGPL or commercial). Use `pypdfium2` (permissive) if it gives the
  same entries on the fixture days.

### 4.2 DIR3 (`src/placsp/staging/registers.py`)
Excel lists, monthly. The files are named in the datos.gob.es catalogue, but the site's firewall refused
plain requests. In the test they downloaded only with a browser user agent, cookie and referer; which of
those mattered was not isolated. A later request as `placsp-ingest` was redirected and then got an empty
reply. Therefore:
- **Default:** a person downloads the five files and puts them in `data/registers/dir3/<date>/`. The
  step validates them (expected columns, at least 90% of the previous rows).
- **Automatic download** only after the publisher confirms an allowed way (or grants its web service).
- `state` is `V` on every row today. Old snapshots are kept: they become our history of closed units.

### 4.3 INVENTE (`registers.py`)
- One monthly call: `pap.hacienda.gob.es/Invente2/api/EntidadesSPI` (4,789 entities; 4,603 with a
  distinct usable NIF). Fields: INVENTE code, name, NIF, DIR3, legal form, registration date.
- Four quick follow-up calls were refused, so no calls per entity or per administration.
  The controlling administration is therefore not available yet (§10).
- A refusal arrives as HTML. Accept only valid JSON with at least 90% of the previous rows.
- Blank NIFs and whitespace NIFs become null. They matched placeholder winners in the test.

## 5. Build

A missing register gives empty tables with the right columns. Tables in `current/` are written before the
atomic directory swap.

Simplified copies (`data/registers/*.parquet`), local only:

| Table | Row | Main columns | Size |
|---|---|---|---|
| `registry_company` | Mercantile Registry sheet | `sheet, names[] (name, from, to), incorporated, purpose, purpose_date, purpose_truncated, address, capital, status, province, last_act` | about 0.4 GB (10M entries, estimate) |
| `public_unit` | DIR3 unit | `dir3, name, level, entity_type, depth, parent, root, nif, first_seen, last_seen` | 1.1 MB (74,048 units, measured) |
| `public_entity` | INVENTE entity | `invente, name, nif, dir3, legal_form, registered, last_seen` | under 1 MB (4,789 entities) |

What was looked up (`current/`):

| Table | Row | Main columns |
|---|---|---|
| `company_registry` | candidate link | `nif_clean, sheet, method, status (linked / ambiguous / rejected), reason` |
| `authority_register` | candidate link | `authority_key, dir3 / invente, method, scope (unit / entity / parent), status, reason` |
| `company_public_entity` | link | `nif_clean, invente` |
| `authority_graph_id` | mapping | `graph_id, authority_key` |

**When a lookup runs.** `register_lookup` (`entity, register, checked_at, copy_version, status`) records it:
1. **New entity:** a NIF or authority key not in `register_lookup` is looked up in the three copies.
2. **New name:** a known entity that appears under a new name and has no link yet is looked up again.
3. **New register data, the reverse direction:** each BORME day is matched against every PLACSP name, so a
   company registered, renamed or dissolved after we met it is found. A new DIR3 or INVENTE copy rechecks
   unlinked entities and refreshes linked ones.

2,000 names against 10M rows (the test sample replicated, so it compresses better than real data) took 0.05 s.

**Sheet keys change** when a company moves province. Same-name sheets in different provinces are joined
only if the old one records the move; otherwise they are two candidates.

**NIFs (`src/placsp/core/nif.py`).** `clean` (uppercase, alphanumeric, drop `ES`, drop one extra zero) and
`is_valid` (check character for DNI, NIE and companies). `company` gains `nif_clean`, `nif_valid` and
`graph_nifs[]`; `nif_norm` is unchanged. Nothing else is merged: a different valid NIF is a different
company even under the same name. In the test, 419 of 714 entries with several NIFs had several *valid* ones.

## 6. Matching

### 6.1 Order
Exact keys first, then exact names. No edit distance: one edit added 89 entries with visible errors
(`PAS`/`DAS`), two edits were mostly wrong.

### 6.2 Company → BORME
A candidate needs all of:
1. Valid `nif_clean` starting with A or B.
2. Equal `core`, against any name the sheet has had.
3. Letter and form agree: A with SA/SAU/SAL, B with SL/SLU/SLL/SLP/SLNE.
4. The name is at least 10% of that NIF's awards, to drop names the feed attached to the wrong NIF.
5. Not incorporated more than 180 days after the NIF's first award.

One NIF and one sheet → `linked`. Several → the sheet whose province matches the winner's address, if it
is the only one; else `ambiguous`. Province is a tie-break, not a filter: it disagreed in 19% of test matches.

Spain does not register two live companies with one name, but names are reused after extinction and
the 2009 start hides earlier companies, hence rules 4 and 5.

### 6.3 Authority → DIR3 / INVENTE
The rules of §2.3 in order, with these conditions:
- **NIF (rule 2):** many units share a NIF. Link to the shallowest unit carrying it, `scope = entity`; a tie is `ambiguous`.
- **Names (4–6):** unique match only, at least two words, and not in a stop-list of offices
  ("Consejo de Administración", "Alcaldía", "Junta de Gobierno Local", "Gerencia", "Pleno"…). If
  the feed gives a parent chain, one parent must agree with the unit's ancestors.
- **Parent (7):** `scope = parent`; only its place in the hierarchy (§7), never an identity.

Authorities with an A/B NIF (595) also go through §6.2. 11 of them appeared in the BORME sample by name.

### 6.4 Winner → INVENTE
Equal, valid, non-empty `nif_clean`. Funds sharing a parent's NIF are ignored when another entity has it.

## 7. Graph

Only `Company` and `Authority` nodes that the feed already created are touched. No register nodes are added.

| Where | What is written |
|---|---|
| `Company` properties | `borme_sheet, incorporated, registry_status, purpose, purpose_truncated, registered_address, capital`; `invente, legal_form` when it is a public entity |
| `Authority` properties | `dir3, official_name, level, entity_type, root_dir3, root_name, ancestors[]` (codes and names); `invente, legal_form`; the BORME properties when it is a company |
| Both | `<register>_method, <register>_scope, <register>_checked_at` |
| `(Authority)-[:PART_OF {via}]->(Authority)` | to the nearest DIR3 ancestor **that also buys**; non-buying levels in between are only in `ancestors[]` |
| `(Company)-[:SAME_ENTITY_AS]->(Authority)` | same valid NIF, resolving to one INVENTE entity or DIR3 unit: a body that both buys and wins |
| `(Company)-[:SAME_NIF_AS]->(Company)` | same `nif_clean`, written differently |

- A rule-7 match (`scope = parent`) writes only `ancestors[]` and `PART_OF`, never `official_name` or `dir3`.
- Several authorities of one council can carry the same `dir3`; that is a property, not a merge.
- Buying units need 228 further non-buying units to complete their chains (6,038 coded units, 6,266 with ancestors).
- **Identity gap to handle:** `Authority.id` in Neo4j is the value of the first id in the feed
  (`load.py:102`), while staging keys by DIR3, then NIF, and so on. `authority_graph_id` maps them. A
  graph id that maps to several staging authorities is linked only if they resolve to the same target.
- Neo4j only has authorities with awarded contracts; missing nodes are skipped and counted.

**Loading (`src/placsp/staging/enrich.py`).** A separate `enrich` step with its own state in
`data/enriched.duckdb` (fingerprint per entity). It writes changes, **clears properties and edges that no longer hold**,
and never touches `LOAD_VERSION`, so no tender is re-embedded. Without Neo4j it does nothing.

## 8. Commands

| Run | Steps |
|---|---|
| `daily` | live, **borme**, extract, build, load, **enrich** |
| `reconcile` (monthly) | download, **registers**, extract, build, load, **enrich** |
| `backfill` | download, **borme**, **registers**, extract, build, load, **enrich** |

`placsp stage borme|registers|enrich` runs one alone. BORME dates accept `--since` / `--until`.
New dependencies: `pypdfium2`, `openpyxl`. Settings: `PLACSP_BORME_WORKERS` (4), `PLACSP_REGISTERS_DIR`.

## 9. Tests and acceptance

**Unit tests** (fixtures with invented companies and people):
- BORME parser: incorporation, purpose change, name change, dissolution, entry across pages, number gap;
  no person's name reaches the output.
- NIF: valid and invalid check characters, `ES`, extra zero, DNI/NIE, foreign ids.
- Matching: wrong name on a NIF, homonyms, reused name, company incorporated after its award, province move.
- Authorities: each rule, shared NIFs, stop-list, parent scope, graph-id collision.
- Fetch: HTML refusal, short file, today's 404, interrupted day. Previous copy kept.
- Enrich: rerun writes nothing; a link that stops holding is cleared; no node is ever created.
- Lookup: new entity, new name, company registered after its first award, dissolved after linking.

**Before loading production:**

| Check | Target |
|---|---|
| 200 random `linked` company links, by hand | at least 98% right |
| 100 random authority links for each of rules 4, 5 and 6, by hand | at least 95% right, or the rule is disabled |
| BORME entry-number gaps | under 0.1% of entries |
| Stored BORME text searched for officer titles | none |
| Graph-id collisions | reported, reviewed |
| `build` time and memory with full BORME | within `PLACSP_BUILD_MEMORY` (4 GB) |

## 10. Open questions

1. **Reuse terms.** The datos.gob.es records of DIR3 and INVENTE list no license. Ask the publishers before
   production. BOE reuse conditions still to be read and the attribution added.
2. **DIR3 access** and its history of closed units.
3. **INVENTE controlling administration:** ask `inventepublicacion@igae.hacienda.gob.es` about call limits.
4. **Personal data.** Company names and addresses can identify a person, and the feed already brings 63,604
   natural persons into staging. That needs its own review; this work adds no data about them.
5. **PDF library:** parity of `pypdfium2`.

## 11. Order of work

1. `core/nif.py`, new `company` columns, `authority_graph_id` (no external source).
2. DIR3 and INVENTE: fetch, tables, matching, hand check, `enrich`.
3. BORME parser and daily fetch; match on recent days.
4. BORME backfill (about 4 h), hand check, load.

## 11a. Steps 1 and 2 as built (2026-12-16)

Source checks on 2026-12-16, from a residential connection, as `placsp-ingest`, no browser headers:
- **DIR3** files are on administracionelectronica.gob.es (not datos.gob.es) and downloaded with a plain
  client. §4.2 is therefore automatic, monthly, 5 s between files; a person can still drop files by hand.
  Reuse: the PAE notice (commercial use, cite the source).
- **INVENTE** host is `www.pap.hacienda.gob.es` (the bare host does not resolve). Its robots.txt is
  `Disallow: /`; one monthly call is made unless `PLACSP_INVENTE_FETCH=0`. Ask the IGAE (§10.3).
- **BOE** (for step 3): no firewall or limit headers; robots.txt delists 3 Section A PDFs and 37 BORME days
  since 2009 (right to be forgotten of Section C items). Proposed: skip those paths, 2 workers for the backfill.

Differences from §4–§7:
- NIF `clean` drops the padding zero only right after the letter or before a DNI; 192,872 valid NIFs.
- DIR3 pseudo-roots (`LA9999999 Entidades Locales`...) are dropped: they are no body.
- Names: runs of single letters are joined ("S.A." = "SA").
- Parent check of the name rules: only parents that are DIR3 units **of the candidate's administration
  level** count. The feed's chains are mostly platform categories ("Sector Público") and places ("Región de
  Murcia" over a council); with every parent counted, half of the right matches were rejected.
- `register_lookup` is not built for DIR3 and INVENTE: `build` recomputes every lookup (1 s). It stays for BORME.
- INVENTE returns `tipoEnte` as a number without labels: stored as `invente_type` (code), not `legal_form`.
  Codes seen: 12 companies, 6 foundations, 1 consortia, 8 and 7 autonomous bodies, 13 universities, 15
  mutuas, 5 funds; ask the IGAE for the catalogue.
- Graph properties also carry `ancestor_names[]` and `invente_scope`.

Measured on the local staging build (DIR3 74,043 units, INVENTE 4,784 entities):

| First rule that links | Share of tenders |
|---|---:|
| 1 DIR3 code | 59.7% |
| 2 NIF in DIR3 | 19.8% |
| 3 INVENTE by NIF / by DIR3 code | 3.9% / 2.4% |
| 4 Unique DIR3 name | 1.5% (958 authorities) |
| 5 INVENTE name | 0.9% |
| 6 DIR3 name without office | 0.6% (241 authorities) |
| **Identified** | **88.8%** |
| 7 Parent only | 3.0% |
| Nothing | 8.3% |

Graph, with every feed node present: 8,617 authorities and 2,605 companies enriched; 5,205 `PART_OF`,
1,068 `SAME_ENTITY_AS`, 1,445 `SAME_NIF_AS`. `build` +1 s; `enrich` 11 s first, 3 s when nothing changed.
Hand check (§9), 2026-12-16, on the server's samples: `dir3_name` 98/100, `dir3_name_core` 96/100,
`invente_name` 100/100, `dir3_nif` 49/50, `invente_nif` 48/50, `dir3_parent` 92/100. Every error had a
pattern, now fixed and tested, after which the reviewed errors no longer link:
- the rest of a name without its office must name a body ("Dirección General de Fomento Empresarial" had
  matched a council's "Fomento Empresarial");
- the platform fills some parent codes for unrelated bodies (`LA0011720`, 103 authorities): a parent code
  counts only if the chain's names agree with the unit's;
- a chain of local bodies takes only local units as parents (not the region named as a place);
- an INVENTE entity carrying an administration's NIF (government, ministry, council) borrowed it: no link
  by that NIF (75 company links fewer).
After the fixes: 88.5% of tenders identified; rule 4 991 authorities, rule 6 222. The remaining rule 4
errors are generic names whose chain names no known unit ("Departamento Técnico").

## 12. What the profile pages need

Added 2026-12-16. The órgano and empresa profile pages are designed on a canvas
(https://claude.ai/artifact/PBiDgVzj35ckTLDTD58LD5), not built yet. Each page has a header, four KPIs and tabs in
the licitación page's style; every chart switches between importe and nº de contratos.

| Page | Block | Data | Status |
|---|---|---|---|
| Órgano | Header: DIR3, «Depende de», place, buyer profile | Feed DIR3 code; parent chain (staging `auth_parent_*`); DIR3 hierarchy (§7) | Code in graph; chain parsed, not loaded; hierarchy is this spec |
| Órgano | KPIs, «A quién adjudica», «Qué compra» (CPV sunburst), «Cuándo contrata» | Contracts, lots, `WON`, CPV | In graph |
| Órgano | «Cómo adjudica» against similar órganos | Procedure, bids per lot, PYME; peer group from DIR3 `level`/`entity_type`, else feed `auth_type_code`; modifications; price weight from pliego criteria | Mostly in graph; type and modifications in staging; peer group needs this spec |
| Órgano | Licitaciones: abiertas / adjudicadas | Search index | In index |
| Empresa | Header: NIF, PYME, other names, UTEs it belongs to, public entity | `HAS_NAME` aliases (staging); UTE members; INVENTE `SAME_ENTITY_AS` (§7); BORME `purpose`, `incorporated` | Aliases parsed; UTE members see below; INVENTE and BORME are this spec |
| Empresa | KPIs, offers and wins per month, «De quién depende», sunburst by success rate | `WON`, `BID_ON` (actas), CPV | In graph |
| Empresa | Competencia: by shared lots / by CPV and province / by similar contracts | `BID_ON`; CPV, NUTS; contract vectors | In graph and index; queries to write |
| Empresa | Similar companies; open tenders that fit | `/similar/companies`; vectors | API exists, unused |
| Both | Mini-network | Org-to-org links: `PART_OF` (§7), UTE `MEMBER_OF`, GLEIF parents | Not yet; dropped from the pages until these links exist |

**Outside this spec but needed first:**
- **Parent chain:** load the feed's `auth_parent_names/ids` into the graph. It gives «Depende de» before DIR3 does.
- **UTE members:** the feed names only the UTE. Members come from award-resolution text (`documents/awards.py`, rule
  «NIF-NIF UTE», saved in `documents.duckdb` `bid.members`). Only pairs are caught, and `bid_sink` does not write
  them. Loading them as `(Company)-[:MEMBER_OF]->(Company)` is a separate step (out of scope, §1).
- **GLEIF** (group and parent companies, mostly large firms) is the next part of SP2.
- **People and administrators** stay out pending the personal-data review (§10.4).

## 13. Where the links show (2026-12-16)

- **API** (`search-api/structure_shape.py`, pure, `test_structure_shape.py`; queries in `graph_api.py`):
  - `GET /api/graph/structure?kind=authority|company&id=&limit=`: an órgano's register facts, its DIR3 chain
    (root first, with the graph id of each ancestor that is an órgano), the órganos it depends on and those that
    depend on it (by contracts, at most `limit`, with the total), and the empresa it also is; for an empresa, the
    órganos it also is and its NIF twins (`SAME_NIF_AS`, one or two hops).
  - `GET /api/graph/neighbourhood?view=structure`: the same, drawn: `PART_OF` up the chain and down, `SAME_ENTITY_AS`,
    `SAME_NIF_AS`, with `items` in dial order (up, down, the rest). No filter and no paging: up to 200 dependants.
  - `/api/graph/details` carries `register` for órganos and empresas, so the Red's popup shows it in any view.
- **Red:** a third view, «Estructura», next to Contratos and Solo organizaciones. The register links are darker
  than contract links: «Depende de» solid with an arrow towards the parent, «Es la misma entidad» and «Mismo NIF»
  dotted; the legend swaps to them while the view is on. The popup adds a register line (entity type or level, and
  the official name when it differs; «Entidad del sector público» for INVENTE empresas) and its links read in words.
- **Filters:** no new fields in the shared filter screen (that would need the search index too). The «Avanzado» tab
  gets register conditions as templates (administration level, «dentro de» a root administration, public-sector
  winner, winner of the same administration as the buyer, i.e. likely «encargos a medios propios»), and the sentence
  box (`nl_filter.py`) knows the new properties and links.
- **Profile pages:** the other session builds them on `/structure` (spec 2026-12-16-profile-pages-design.md),
  including the «Red cercana» mini-network, which can read `neighbourhood?view=structure` into `GraphCanvas`.
- **Not checked yet:** the Cypher ran on a small throwaway graph only; `test_graph_explorer.py` was not run (no
  FastAPI in the local venv). Time `/structure` on the biggest administrations once the server has the links.
