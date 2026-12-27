# Backend

The API uses Python 3.12, FastAPI, SQLAlchemy, Alembic, and PostgreSQL on Neon. The shared Neon `production` branch is the team's development database. Local PostgreSQL and automatic seed scripts are no longer used.

## Connect to the shared database

1. Ask the Neon project owner for access to project `crm`, branch `production`.
2. In Neon, select that branch and click **Connect**. Copy the connection string into `backend/.env.local` as `DATABASE_URL`.
3. If using a pooled URL for the app, copy the matching direct URL into `DATABASE_URL_UNPOOLED` for migrations. Both URLs must come from the same branch. A direct URL can be used for both values during local development.
4. Keep `.env.local` private. It is ignored by Git. Do not put database URLs in frontend files.

From `backend/`:

```powershell
uv sync --dev
uv run alembic upgrade head
uv run uvicorn app.main:app --reload
```

Open `http://127.0.0.1:8000/api/health/database` to check the database connection. Start the frontend separately from `frontend/` with `npm.cmd run dev`, then open `http://localhost:5173`.

`DATABASE_URL` is required. There is no local database fallback. `DATABASE_URL_UNPOOLED` is optional, but recommended when the app uses a pooled Neon URL. SQLAlchemy automatically uses psycopg 3 for Neon-provided `postgresql://` URLs.

## Users and records

The database keeps records already entered by the team. The previous fictional demo records and seed scripts were removed. A sales lead can create users through `POST /api/users`; companies, contacts, notes, and tasks are managed through the CRM API and UI. There is no public sign-up route.

The shared Neon development database also contains initial fictional CRM records. They were added once directly to Neon; there is no import or seed file in the repository. The locally running website sends requests to the local API, and that API writes to Neon through `DATABASE_URL`. A change made by one teammate is stored in the same database used by the others. Refresh an open page to see another teammate's changes; the Tasks page also refetches periodically.

## Adding records from another tool or LLM

Run the backend locally with the shared Neon URL. Authenticate with `POST /api/auth/login`, then send the returned bearer token to the normal API routes:

| Record | Route |
| --- | --- |
| Companies | `POST /api/companies` |
| Contacts | `POST /api/contacts` |
| Company notes | `POST /api/companies/{company_id}/notes` |
| Contact notes | `POST /api/contacts/{contact_id}/notes` |
| Tasks and meeting reminders | `POST /api/tasks` |
| Users (sales lead only) | `POST /api/users` |

An LLM or API client running on a teammate's computer can call that computer's local API at `http://127.0.0.1:8000`; it follows the same validation and permissions as the website. The API is not publicly deployed yet, so a remote LLM service cannot reach a teammate's `localhost` directly. Give each teammate access to the same Neon project and branch, and keep connection strings and login tokens out of Git and prompts shared publicly.

`POST /api/auth/login` accepts `{ "email": "...", "password": "..." }` and returns a JWT. Send the JWT in `Authorization: Bearer <token>` for authenticated routes. Set a private `SECRET_KEY` in the backend environment when deploying.

## Quotation bank accounts

Set `QUOTE_BANK_ACCOUNT_KEY` in the backend secret environment before saving bank
accounts. Generate a Fernet key with
`uv run python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"`
and store it privately. API instances that share a database must use the same
key. Keep the key when restoring the database or already issued quotes will
lose access to their selected account numbers.

Leads manage the issuing company's accounts in **Quotes → Bank accounts**.
When creating a quote, select a matching-currency account to include it.
The full number is included only in the authorized quotation PDF when
**Show on quotes → Bank details** is enabled in Print Settings.

## Quote reminders

The existing hourly GitHub Actions reminder workflow calls `POST /api/jobs/run-reminders`.
Set its `CRM_API_URL` and `CRON_SECRET` secrets to the deployed API URL and the
matching backend `CRON_SECRET`. For a local scheduler or a one-time check from
`backend/`, run `uv run python -m app.jobs`. Leads can also run just the quote
reminder checks from **Quotes → Automatic reminders**.

Reminders notify the quote owner in the CRM. Use **Mark as sent to customer**
to start response reminders, then **Mark response received** to stop them.
Intervals use UTC calendar days, and the worker skips outdated milestones
when a more recent one is due. The history tracks each scheduled milestone once.

To also email owners, configure `QUOTE_REMINDER_SMTP_HOST` and
`QUOTE_REMINDER_SMTP_FROM` on the backend, then enable email in the settings
page. The SMTP connection uses TLS and defaults to port 465. Set
`QUOTE_REMINDER_SMTP_PORT`, `QUOTE_REMINDER_SMTP_USERNAME`, and
`QUOTE_REMINDER_SMTP_PASSWORD` if required by the provider. The history reports
provider acceptance separately from CRM notifications. An interrupted or
unconfirmed send stays in history and is not automatically sent again.

## Tests

```powershell
uv run pytest
uv run ruff check .
```

Tests use disposable in-memory SQLite sessions. Their configuration overrides the Neon URL so tests never write to the shared database.

## Deploy to Render

`render.yaml` defines a Render web service. Configure the Neon URL as `DATABASE_URL`, set `SECRET_KEY`, and set `CORS_ORIGINS` to the frontend origin. The service runs Alembic before Uvicorn. Use the direct Neon URL for migrations.
