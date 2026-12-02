# Company and authority enrichment: sources and plan

*Draft 2026-11-30. Extends `DATA_PLATFORM_REPORT.md` §3.A, which covers GLEIF, BORME, VIES, the Registro Mercantil and paid aggregators. This document adds the sources used in procurement research (TheyBuyForYou, OpenTender, pAtChWoRK and others) and the Spanish public registers about **authorities**, which §3.A doesn't cover.*

**License column:**
- ✅ commercial reuse allowed (attribution);
- ⚠️ terms not confirmed, check before production;
- ⛔ non-commercial: research and internal evaluation only, never in the product.

---

## 1. Where we start

| Entity | What the feed gives today | Keys |
|---|---|---|
| **Company** (`winner`, `company`) | name, NIF, SME flag, won lots and amounts, UTE flag | `nif` (winner) |
| **Authority** (`authority`, `tender.auth_*`) | name, NIF, DIR3 (79%), platform id, type (12 legal types), activity (20 functions, ~97% since 2021), address, parent chain (~97% since 2021), buyer profile | `dir3`, `nif`, `platform_id` |

Missing: for companies, sector, size, age, ownership, grants, classifications and exclusions; for authorities, size (population, budget), functional class (hospital, university…) and the official hierarchy for the 21% of authorities without a DIR3 code.

---

## 2. Source catalogue

### 2.1 Companies

| # | Source | Key | Adds | Access | License | Effort | Priority |
|---|---|---|---|---|---|---|---|
| C1 | **NIF letter decoding** (internal) | NIF | legal form: A = SA, B = SL, F = cooperative, G = association/foundation, J = civil partnership, U = UTE, N/W = foreign, P/Q/S = public bodies. **Flags "companies" that are really public entities** | none | — | hours | ★ 1 |
| C2 | **Sector fingerprint from won CPVs** (internal; §3.A-4) | NIF | dominant CPV divisions, specialisation index | none | — | hours | ★ 1 |
| C3 | **Behaviour statistics** (internal; §3.A-7) | NIF | win rate, discount vs budget, authority concentration (HHI), NUTS footprint, single-bid wins, UTE partners | none | — | days | ★ 1 |
| C4 | **GLEIF LEI** (§3.A-1) | NIF (registration authority id) | legal name, addresses, **parent / ultimate parent** | daily golden copy | ✅ CC0 | days | ★ 2 |
| C5 | **ROLECSP (formerly ROLECE): classified companies** ([datos.gob.es](https://datos.gob.es/catalogo/e05250001-empresas-clasificadas-para-contratar-con-las-administraciones-publicas)) | company name + locality (**no NIF**, so name matching) | official **classification group/subgroup/category**, the same vocabulary as `requirement` (classification). Makes profile-vs-solvency matching deterministic. Inscription is mandatory for the simplified open procedure | open-data download | ⚠️ Hacienda reuse terms | days (matching) | ★ 2 |
| C6 | **BORME** (§3.A-2) | name (no reliable NIF) | incorporation date (age), dissolution, capital changes, **directors** | BOE open-data API | ✅ BOE reuse conditions (attribution). **Directors are personal data:** GDPR legitimate-interest assessment before showing them | weeks | 3 |
| C7 | **BDNS: Base de Datos Nacional de Subvenciones** ([datos.gob.es](https://datos.gob.es/es/catalogo/e05250001-base-de-datos-nacional-de-subvenciones)) | beneficiary NIF (legal entities; individuals are restricted) | **public grants received**: amount, granting body, programme. Shows companies that live off public funding | REST API (JSON), CSV/XLS export | ⚠️ Hacienda reuse terms; NIF publication for legal entities to confirm | days | 3 |
| C8 | **TED eForms** (§3.B-5) | name / national id | the same companies' **EU-level and cross-border awards** | bulk XML | ✅ EU reuse policy | weeks | 3 |
| C9 | **EU Financial Transparency System** and **Kohesio** ([data.europa.eu](https://data.europa.eu/en/publications/datastories/linking-data-kohesio-platform)) | name, VAT | EU-budget and cohesion-fund beneficiaries (Kohesio: ~1.7M projects, ~500k beneficiaries) | CSV/XLSX/RDF downloads | ⚠️ (only the Italian OpenCoesione part is confirmed CC BY 4.0) | days | 4 |
| C10 | **CORDIS** | name, PIC | EU research participation: an innovation / R&D signal | bulk download | ✅ EU reuse policy | days | 4 |
| C11 | **Exclusion lists:** EU **EDES** public list ([Commission](https://commission.europa.eu/strategy-and-policy/eu-budget/how-it-works/annual-lifecycle/implementation/anti-fraud-measures/edes/edes-database_en)), World Bank debarred firms, **prohibiciones de contratar** (bans on contracting, recorded in ROLECSP), CNMC sanction decisions (cartels) | name, NIF where present | **integrity flags**: excluded or sanctioned operators | EC page (public subset only), web lists, CNMC resolutions | ⚠️ per source (use the EC original, not the OpenSanctions copy) | days–weeks | 4 |
| C12 | **OpenSanctions** ([licensing](https://www.opensanctions.org/licensing/)) | name, ids | sanctions, PEPs and debarments aggregated (includes EDES) | bulk / API | ⛔ CC BY-NC 4.0; a paid license is needed for any business use | — | research only |
| C13 | **OpenTender / DIGIWHIST** (GTI; [Spain on OCDS registry](https://data.open-contracting.org/en/publication/89)) | tender ids | TED + PLACSP 2006–2024 with **corruption-risk indicators** (Fazekas) | CSV/JSON | ⛔ CC BY-NC-SA (shown for Spain; verify) | — | research only; **reimplement the indicators on our data (A9)** |
| C14 | **OpenCorporates** (used by TheyBuyForYou) | registry id | company records and officers | API | ⛔ for us: ODbL share-alike; the API is paid for commercial use | — | skip |

### 2.2 Authorities

| # | Source | Key | Adds | Access | License | Effort | Priority |
|---|---|---|---|---|---|---|---|
| A1 | **DIR3: Directorio Común de Unidades Orgánicas y Oficinas** ([datos.gob.es](https://datos.gob.es/es/catalogo/e05251701-directorio-comun-de-unidades-organicas-y-oficinas-dir3)) | DIR3 code | the **official hierarchy** (unit → body → administration), administration level, territorial scope; fills parents for older tenders; resolves the same buyer across name variants | monthly RDF/XML + Excel per administration level (administracionelectronica.gob.es/ctt/dir3/descargas) | ⚠️ no explicit license found; Hacienda reuse terms expected | days | ★ 1 |
| A2 | **INVENTE: Inventario de Entes del Sector Público** (state, regional and local; [IGAE](https://www.igae.pap.hacienda.gob.es/sitios/igae/en-GB/BasesDatos/Invente/Paginas/inicio.aspx)) | NIF, name | every public entity, **including public companies, foundations and consortia**, with legal form and controlling administration. Two uses: (1) authority type and parent for entities outside DIR3; (2) **flags "winners" that are public entities** (in-house "medios propios" assignments, e.g. Tragsa, Ineco) | consultation app; local inventory as XLS; the integrated bulk file is not confirmed (ask datos.abiertos@hacienda.gob.es) | ⚠️ Hacienda reuse terms | days–weeks | ★ 2 |
| A3 | **Organisation-name classifier** (our SWJ paper) | name | **functional class** from the name alone (hospital, university hospital, local government, primary/secondary school), multilingual | our model | ✅ ours | hours | ★ 2 |
| A4 | **INE municipal register + LAU/NUTS** | municipality code (from DIR3 / postal code) | **population**, so spend per inhabitant and comparable peer groups of authorities | INE downloads | ✅ INE reuse (attribution) | days | 3 |
| A5 | **Local-government budgets** (Hacienda budget settlements of local entities) | INE municipality code / entity code | budget size and spending by programme: the authority's spending capacity, to normalise procurement volumes | Hacienda open data | ⚠️ Hacienda reuse terms | days | 4 |
| A6 | **Wikidata** | name → QID (the org-names pipeline) | class (instance of / subclass of), coordinates, website, parent organisation, for hospitals, universities, municipalities | SPARQL / dumps | ✅ CC0 | days | 4 |

### 2.3 Derived indicators (internal, no new source)

| # | Indicator | Entity | Basis |
|---|---|---|---|
| D1 | CPV mix, procedure mix, average budget | authority | feed |
| D2 | **Single-bidder rate**, decision speed, TED-publication rate (PPDS indicators) | authority, company | `n_bids`, dates |
| D3 | Supplier concentration (HHI), top-supplier share, repeat-winner streaks | authority | awards |
| D4 | Modification rate and size | authority, company | `modification` table |
| D5 | **Corruption-risk indicators** in the style of Fazekas / OpenTender (single bid, non-open procedure, short call period, long decision period, award to the same supplier, modification overrun) | tender → authority, company | the methodology is published; reimplementing it on our data avoids the NC license of C13 |
| D6 | SME share of awards and amounts | authority | `sme_awarded` |

---

## 3. Entity resolution

- **NIF normalisation:** uppercase, strip `ES` and separators, validate the check character. Keep invalid NIFs but flag them. UTEs (letter U) get their member companies from the award text or BORME when available.
- **Authority key:** DIR3 ★, then NIF, then PLACSP platform id, then normalised name + city. The DIR3 hierarchy (A1) and INVENTE (A2) resolve the rest.
- **Name matching** (C5, C6, C9, C11): normalise (legal-form suffixes such as S.L./S.A./SLU, accents, punctuation), block by province, then fuzzy-match (token-set ratio plus the embedding similarity we already have). **Keep the match score**, and show "probable match" in the UI below a threshold.
- **Provenance:** every enriched attribute carries `source`, `retrieved_at` and `match_method` / `match_score`.

## 4. Graph additions (Neo4j)

```
(Company)-[:SUBSIDIARY_OF {source:'GLEIF'}]->(Company)
(Company)-[:CLASSIFIED_AS {group, subgroup, category, valid_until}]->(Classification)   // ROLECSP
(Company)-[:RECEIVED_GRANT {amount, date, programme}]->(Grant)-[:GRANTED_BY]->(Authority)   // BDNS
(Company)-[:EXCLUDED {from, to, source}]->(ExclusionList)     // EDES, bans on contracting
(Company)-[:IS_PUBLIC_ENTITY]->(PublicEntity)                 // INVENTE, NIF letter
(Person)-[:DIRECTOR_OF {from, to}]->(Company)                 // BORME; GDPR review first
(Authority)-[:PART_OF]->(Authority)                           // DIR3 hierarchy
(Authority)-[:LOCATED_IN]->(Municipality {population})        // INE
(Authority)-[:HAS_FUNCTION {class, score}]->(FunctionClass)   // org-names classifier
```

## 5. Roadmap

| Phase | Items | Product value |
|---|---|---|
| **1. Internal, no new data** | C1 NIF decoding, C2 sector fingerprint, C3 behaviour stats, D1–D3, D6 | company and authority profile pages, similar-company search |
| **2. Free registries with strong keys** | C4 GLEIF, A1 DIR3, A3 org-names classifier, A2 INVENTE | ownership trees, clean authority hierarchy, public-entity flags, functional peer groups |
| **3. Matching-based enrichment** | C5 ROLECSP classifications, C7 BDNS grants, A4 population, D5 risk indicators | deterministic solvency matching, grants panel, per-capita benchmarks, risk dashboard |
| **4. EU and integrity** | C8 TED, C9 FTS/Kohesio, C10 CORDIS, C11 exclusion lists, A5 budgets, A6 Wikidata | cross-border view, EU funding, integrity flags |
| Research only | C12 OpenSanctions, C13 OpenTender | validation of D5 against the published indicators |

## 6. Open questions
1. Confirm the reuse terms of the Hacienda datasets (ROLECSP, BDNS, INVENTE, DIR3) and the Kohesio bulk files.
2. Does BDNS expose beneficiary NIFs for legal entities in bulk?
3. Is there an integrated INVENTE bulk file? (Ask datos.abiertos@hacienda.gob.es.)
4. GDPR: is showing directors (BORME) to paying users acceptable under legitimate interest? Get a short legal review before phase 3.
