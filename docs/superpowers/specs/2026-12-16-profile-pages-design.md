# Órgano and empresa profile pages

2026-12-16. Design canvas: https://claude.ai/artifact/PBiDgVzj35ckTLDTD58LD5 (v2). This spec records what
was built from it, what changed on the way, and how the data still being ingested will reach the pages.

## Built (first pass)

Routes `#/organo/<graph authority id>` and `#/empresa/<NIF>` (`search-ui/src/components/profile/`), with
`?tab=` like the licitación page. Names of órganos and empresas on result cards and on the licitación page now
open these pages; the Red popup has «Ver la ficha». Each page links on to the Red.

API:
- `GET /api/graph/profile?kind=authority|company&id=`: one query of rows, added up in
  `search-api/profile_shape.py` (pure, tested in `test_profile_shape.py`).
- `GET /api/graph/profile/rivals?id=&by=bids|cpv`: competitors by offers in the same lots, by CPV codes.
- `GET /api/profile/company/<nif>/similar`: competitors by similar contracts (nearest licitaciones to its 15
  latest wins, by stored vectors; who won those).

Órgano: head (id, «Dentro de» org_top_level, Ver en la red, Avisarme), KPIs (contratos, importe, empresas,
abiertas ahora from the search index), tabs Resumen | Licitaciones.
- A quién adjudica: ranked list, Importe / Nº contratos.
- Qué compra: CPV sunburst.
- Cómo adjudica: three questions side by side, each with its own unit and nothing else on its scale:
  ¿Por qué procedimiento? (share of contracts or importe), ¿Cuánta competencia tienen sus lotes? (median
  offers; lots by 1 / 2–3 / 4–5 / 6+ offers), ¿Cuánto va a pymes? (share of lots or importe). One switch
  Por número / Por importe for the card.
- Licitaciones: the search index's, Abiertas / Todas, «Abrir en el buscador».

Empresa: head (NIF, UTE, «También como» aliases, Ver en la red, Avisarme cuando gane, its awards in the
search), KPIs (ganados, importe, tasa de éxito when bids are known, órganos), tabs Resumen | Competencia |
Licitaciones.
- De quién depende: ranked list of authorities.
- Qué vende: CPV sunburst of what it wins; per division, the share of the contracts it took part in there
  that it won.
- Competencia: Por ofertas / Por sectores / Por contratos parecidos («Similares»).
- Licitaciones: Ganadas / Sin ganar (graph), 200 most recent each.

### Changes from canvas v2 (user, 2026-12-16)

- Sunburst coloured by sector (categorical), not by importe or success. The largest divisions by contracts
  take the 7 categorical slots (fixed per page, so switching to importe does not repaint them), the rest
  share one grey; groups are lighter steps of their division's hue. Size = importe or nº contratos.
- The centre counts each contract once: a contract with several CPVs counts in each sector it touches, so
  the sectors share out the circle by their own sums while the centre shows the distinct total. Said under
  the card's title.
- «Cómo adjudica» no longer mixes indicators in one table (and no «Parecidos» column until there are
  peers; see below).
- Removed for now: «Cuándo contrata» (órgano), «Ofertas y adjudicaciones» per month (empresa), «Empresas
  parecidas» (already in Competencia › Por contratos parecidos).

### Not yet checked

- The Cypher ran only against fakes: `test_graph_explorer.py` has profile cases for a disposable Neo4j
  (`GRAPH_TEST_URL`). Run them, and time `/api/graph/profile` on the biggest authorities (tens of
  thousands of lots come back as rows); if slow, aggregate in Cypher or cache like the facets.
- «Abiertas que le encajan» (empresa) is left out of this pass.

## Plan for the data being ingested

Every addition is optional in the profile response: the page draws a section only when its data is there,
so each source can land on its own.

### 1. Registers (spec 2026-12-01, `staging/enrich.py` → `storage/enrich_sink.py`)

Lands as Authority props `dir3, official_name, level, entity_type, root_dir3, root_name, ancestors[],
ancestor_names[], invente, invente_type` and edges `(Authority)-[:PART_OF {via}]->(Authority)`; Company props
`invente, invente_type` and edges `SAME_ENTITY_AS -> Authority`, `SAME_NIF_AS -> Company`.

- API: `authority_profile` passes `register` {dir3, official_name, level, entity_type, root} and
  `hierarchy` {ancestors: [{id?, name}] (id when the ancestor is an Authority in the graph), parents:
  PART_OF out, children: PART_OF in, each with contracts and importe}. Company: `public_entity`
  {invente, invente_type, authority: SAME_ENTITY_AS target} and `same_nif` [{nif, name, won}].
- Órgano head: kicker «Órgano de contratación · <entity_type>»; official name under the title when it
  differs; ancestors as a breadcrumb («Junta de Castilla y León › Consejería de … ›»), linked where in the graph.
- New tab «Dependencias»: de quién depende (parents) and qué órganos cuelgan de él (children), as ranked
  lists (blue cards) with the same Importe / Nº switch; a child's figures link to its page.
- «Cómo adjudica» vs. peers: peers = same level + entity_type. Benchmarks per peer group computed once per
  load (cached like the aggregates), shown as a tick on each bar («media de órganos parecidos») and one line
  per question, not as a second column.
- Empresa head: badge «Entidad pública» (INVENTE) with a link to the authority it also is
  (SAME_ENTITY_AS: «También compra como …»); «También con NIF …» for SAME_NIF_AS, and a switch to count
  their contracts together.

#### 1b. Structure endpoint and proposals from the registers session (2026-12-16)

The registers session builds `GET /api/graph/structure?kind=authority|company&id=` (with the Red side and
`structure_shape.py`); these pages only consume it. Response: `register` {dir3, official_name, level,
entity_type, root_dir3, root_name, invente, invente_type}, `ancestors` [{dir3, name, id?}] (id when the ancestor
is an Authority in the graph), `parents` (PART_OF out), `children` (PART_OF in, with contracts and amount),
`same_entity` (SAME_ENTITY_AS either way), `same_nif` [{nif, name, won}]. That covers the breadcrumb,
Dependencias, «Entidad pública» and the NIF twins in section 1, without this side writing Cypher.

**Built 2026-12-16** (user confirmed a–c): `components/profile/structure.jsx` (Crumbs, Dependencias tab,
head facts, Encargos card, NearNet), `/profile?scope=tree` (`_PROFILE_AUTHORITY_TREE`, `profile.scope`
{tree, authorities}), and `profile.encargos` {n, eur, share_n, share_eur, by_admin} from Contract.category
= 'propios' (the encargos feed), grouped by the órgano's DIR3 root (`au.root_name`). Checked on mocks only.
The Red's Avanzado templates use another notion (won by an entity of the buyer's own administration, by
SAME_ENTITY_AS and root_dir3); that one also catches encargos published in the ordinary feeds.

Proposals, as they were sent:
- a) **Red cercana**, both pages: a small read-only graph on the Red canvas (GraphCanvas). Órgano: parent,
  main dependents, top 5 empresas. Empresa: top órganos, the órgano it also is, NIF twins, top 3 rivals.
  «Abrir en la red» → `#/red/<kind>/<id>?view=structure`.
- b) Órgano **Solo este órgano / Con sus dependientes**: KPIs and charts over the PART_OF subtree. Needs the
  profile query to take a set of authority ids (sum contracts once each).
- c) Empresa that is a public entity (`invente` set): **Encargos**: the share of its wins that are encargos a
  medios propios (channel 'propios' / procedure), by administration.

For (a): `search-ui/src/red/GraphCanvas.jsx` (default export) renders read-only with no store: pass
`graph={{center, nodes: [{id, kind, key, name}], edges: [{src, dst, rel}]}}`, `layout={{center, items}}`,
`height`, `label`; onSelect/onOpen/onEdge/api/popup are optional. Node ids are `<kind>:<key>` (`nodeId` in
`red/model.js`); a click can open the Red with `onOpen={(n) => location.hash = redHref(n.kind, n.key)}`. Data:
`GET /api/graph/neighbourhood?kind=&id=&view=structure` returns that `{center, nodes, edges}` shape; `linkStyle`
gains PART_OF, SAME_ENTITY_AS and SAME_NIF_AS.

File split: that session owns `search-ui/src/red/*`, `graph_filter.py`, `structure_shape.py` and appends to
`graph_api.py`; this one owns `components/profile/*` and `profile_shape.py`.

### 2. Ficha and contact (staging `auth_*`, `staging/build.py`)

Fields: address, city, postal code, country, website, email, phone, contact name, buyer profile,
ContractingPartyTypeCode, activity codes. Most common value per authority (build.py already takes `mode()`).

- Graph: Authority props `contact_address, contact_city, contact_postal_code, website, email, phone,
  buyer_profile, party_type_code, activity_codes` (write in the load, or in the enrich step, like the
  register props: replaced as a set so stale ones clear).
- Órgano Resumen: a «Ficha» aside on the right (as the licitación page's tv-ficha): Dirección, Web, Email,
  Teléfono, Perfil del contratante, Tipo de poder adjudicador, Actividad. The head keeps only the city.
- Company: city, postal code, NUTS, country (no street, by design) → head facts («Soria · España»;
  «Empresa extranjera · Francia»). Needs the company-side staging fields promoted the same way.

### 3. UTEs and members (documents.duckdb `bid.members`, rule «NIF-NIF UTE»)

- Graph: `(member:Company)-[:MEMBER_OF {source: 'acta', share?}]->(ute:Company {is_ute: true})`, members
  matched by NIF; share only where the pilot has it.
- UTE page: «Miembros» card (green) at the top of Resumen, each linking to its page.
- Member page: «UTE de las que forma parte» and «Socios habituales» (companies it shares UTEs with, by how
  many and how much the UTEs won). KPIs gain «En N UTE». In Competencia › Por ofertas, mark rivals who
  are also partners.
- The Red's mini-network can then show the órgano's hierarchy and the empresa's partners (canvas note).

### 4. Later

Contract modifications (staging): a fourth «Cómo adjudica» question, ¿Cuánto se modifican sus contratos?
(share modified, mean increase). Declared subcontracting: «Cuánto subcontrata» on the empresa. BORME /
GLEIF (spec 2026-12-01, partial coverage): «Quién es» on the empresa. People and administrators stay out
until the GDPR review.
