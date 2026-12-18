# Backend

The API uses **Python 3.12**, [uv](https://docs.astral.sh/uv/), SQLAlchemy 2.0, Alembic, and PostgreSQL 16. Dependencies are declared in `pyproject.toml` and locked in `uv.lock`.

Models use UUID primary keys. `UUIDTimestampMixin` provides `created_at` and `updated_at` timestamps normalized to UTC.

## Install and start PostgreSQL

From the repository root:

```powershell
docker compose up -d db
```

Then from `backend/`:

```powershell
uv sync --dev
Copy-Item .env.example .env
uv run alembic upgrade head
```

Edit `.env` for local settings as needed. `DATABASE_URL` defaults to the Compose Postgres service credentials; the password special character is URL-encoded.

## Run

From `backend/`:

```powershell
uv run uvicorn app.main:app --reload
```

The health endpoint is available at `http://127.0.0.1:8000/api/health` and returns `{"status":"ok"}`.

## Test and lint

```powershell
uv run pytest
uv run ruff check .
```

Each test that requests the `db_session` fixture receives a fresh in-memory SQLite database, so tests do not require a running Postgres service and cannot share database state.

## Development seed accounts (local only)

After starting local Postgres, run these commands from backend/. They explicitly select the Compose database so a Neon URL in .env.local is not used:

    $env:DATABASE_URL = "postgresql+psycopg://crm:%40crm123@localhost:5433/custom_crm"
    $env:DATABASE_URL_UNPOOLED = ""
    uv run alembic upgrade head
    uv run python -m app.seed
    Remove-Item Env:DATABASE_URL
    Remove-Item Env:DATABASE_URL_UNPOOLED

The seed command refuses remote database hosts by default, hashes passwords with Argon2, and skips any seed email already present. For an isolated Neon demo branch only, you can explicitly run `uv run python -m app.seed --allow-remote`. Never use this flag with production. These credentials are for development only.

| Role / team | Email | Development password |
|---|---|---|
| Sales lead | lead@crm.local | LeadDev2026! |
| Sales rep | rep1@crm.local | RepOneDev2026! |
| Sales rep | rep2@crm.local | RepTwoDev2026! |
| Sales rep | rep3@crm.local | RepThreeDev2026! |
| Presentation team rep | presentation@crm.local | PresentationDev2026! |


## Fictional SaaS demo data

After configuring an isolated development database, run migrations and seed the sample records:

```powershell
uv run alembic upgrade head
uv run python -m app.seed_demo
```

The demo seed creates five development users (if missing), 20 companies, 40 contacts, 60 tasks, and related notes and history. Repeating the command skips records it already created. It refuses non-local database hosts unless `--allow-remote` is supplied; use that flag only for an isolated Neon demo branch, never production. Deals, pipelines, activities, and notifications are left for upcoming PRs; see `TEAM_NOTES.md` at the repo root for details.

## Authentication API

- `POST /api/auth/login` accepts JSON `{ "email": "...", "password": "..." }` and returns a 30-minute JWT access token.
- Send it in `Authorization: Bearer <token>` to call `GET /api/auth/me`.
- `GET /api/users` lists active users for owner dropdowns.
- `POST /api/users` creates a user and requires a lead token. There is no public sign-up route.
- Passwords are stored as Argon2 hashes. Set `SECRET_KEY` to a private random value outside local development.
## Deploy to Render

The repository includes render.yaml for a free Render web service rooted at backend/. Create the Blueprint from the repository. Enter the Neon connection string as DATABASE_URL and set CORS_ORIGINS to a JSON list containing the deployed Vercel origin, for example ["https://your-app.vercel.app"]. Render generates SECRET_KEY. The free service runs alembic upgrade head before starting Uvicorn.
## Settings

Settings are read from environment variables, with a local `.env` file loaded when present:

- `DATABASE_URL` — defaults to `postgresql+psycopg://crm:%40crm123@localhost:5433/custom_crm`.
- `SECRET_KEY` — defaults to a development-only value; set a strong secret outside local development.
- `CORS_ORIGINS` — JSON list of allowed browser origins; defaults to `["http://localhost:5173"]`.
