# PLACSP Search API

FastAPI backend for PLACSP search. Embeds the query (BGE-M3 vectorizer) and runs a
vector / hybrid / BM25 search over the `Placsp_licitaciones` Weaviate class. Holds the
Weaviate API key server-side; the React UI (`../search-ui`) only calls `/api/search`.

## Deploy (recommended)

Use the root `docker-compose.yml` — it brings up Weaviate, the search-api, and the UI
together with the correct networking and health-check ordering:

```bash
# from repo root
cp .env.example .env   # edit: set WEAVIATE_API_KEY and VITE_API_BASE
docker compose up -d
```

## Run standalone (dev)

```bash
pip install -r requirements.txt
export WEAVIATE_URL=http://localhost:8087
export WEAVIATE_API_KEY=<same key as in .env>
export VECTORIZER_URL=http://localhost:9901   # wiig-embed debug port
uvicorn search_api:app --host 0.0.0.0 --port 8092 --reload
```

## Endpoints

- `GET /api/search?q=<text>&mode=hybrid|vector|keyword&k=15&alpha=0.5` → JSON results
- `GET /api/health` — reports configured upstream URLs and reachability

`CORS_ORIGINS` defaults to `*`; set it to your UI's public origin in production.

## Access (invite-only)

Every `/api` route needs a signed-in user, except sign-in itself and `/api/health`. Only emails
on the allowed list can create an account or sign in; taking one off the list ends its access
within `ACCESS_TOKEN_MINUTES` (30). The list lives in the users database (`USERS_DB`):

```bash
docker compose exec placsp-search-api python manage_users.py allow persona@ejemplo.es "nota"
docker compose exec placsp-search-api python manage_users.py remove persona@ejemplo.es
docker compose exec placsp-search-api python manage_users.py list
```

`AUTH_REQUIRED=0` opens the API (local development).

## User space

The signed-in reader has a user space in the UI (`#/cuenta/...`), backed by these routes:

- **Mi perfil** — `GET /api/auth/me` (profile, counts), `PATCH /api/users/me` (name, email
  notifications on/off), `POST /api/users/me/password` (needs the current one; closes the other
  sessions), `POST /api/users/me/logout-all`, `GET /api/users/me/export` (JSON of everything kept),
  `POST /api/users/me/delete` (needs the password; the email stays invited).
- **Suscripciones** — saved searches: `GET|POST /api/users/me/searches`,
  `PATCH|DELETE /api/users/me/searches/{id}`, `GET .../{id}/preview` (what the next email would
  carry), `POST .../{id}/send` (email it now). A search is saved from the search page ("Guardar
  búsqueda") with its frequency: daily, weekly (a weekday), monthly (a day 1–28) or off, at an hour
  in Europe/Madrid, up to N results, optionally skipped when nothing is new.
- **Licitaciones guardadas** — `GET|POST /api/users/me/saved`, `DELETE /api/users/me/saved/{id}`.
  Each save keeps a snapshot of the result (authority, amounts, deadline…) for the list.
  Their email alert (off until the user turns it on) is part of **Emails**.
- **Emails** — `GET|PATCH /api/users/me/emails`: `prefs` (how every email looks: `layout` compact |
  detailed, `links` app | placsp — the licitación page `#/licitacion/<id>` or PLACSP —, `fields`
  shown per licitación, `criteria` of the search on top) and `saved_alert` (schedule, `changes`
  watched: status, deadline, award, amount; `remind_days` before a deadline, 0 = never).
  `GET /api/users/me/emails/preview?kind=search|saved&prefs=<json>` renders an email with unsaved
  prefs (`X-Email-Sample: 1` when its content is an example); `POST /api/users/me/saved-alert/send`
  emails the alert now.
- **Licitación** — `GET /api/licitacion/{id}` (index id or syndication_id) for `#/licitacion/<id>`:
  `{doc, pliego, award, pilot}` — every property the index keeps (lots, status history, document URLs…),
  the platform's pliego criteria, the graph's award per lot (winners, offers, bidders) and whether the
  document pilot has the tender; a source that cannot be read is null. `GET .../{id}/similar?open=&limit=`:
  the nearest licitaciones by vector (Weaviate nearObject), itself left out; `open` keeps those in plazo.

### Email digests

`digest.py` runs inside the API as a background thread when `SMTP_HOST` is set (`DIGEST_SCHEDULER=0`
turns it off; it looks for due subscriptions every `DIGEST_INTERVAL_SECONDS`, 300). At each slot it
runs the search over what was updated since the last run, drops the results already emailed
(`subscription_hits`) and sends the rest. Settings: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`,
`SMTP_PASSWORD`, `SMTP_FROM`, `SMTP_SECURITY` (starttls | ssl | none), `APP_URL` (links in the
email). One pass by hand: `docker compose exec placsp-search-api python digest.py`.

Saved alerts run in the same pass: at its slot, each user's saved licitaciones are read again from the
index and compared with the state last reported (`saved_items.seen_json`, at first the snapshot taken
when saved); the changes watched and the deadlines within `remind_days` are emailed once, and the
saved list's snapshot is refreshed. Both unsubscribe links use the same signed token (search id 0 =
the saved alert).
