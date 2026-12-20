# Team Notes — Branch `Siddhant_adding_tasks`

> Note for teammates: this branch builds on `main` (Auth, Companies, Contacts) and adds **Contact Notes (`T18`)** plus **Tasks & Meeting Reminders (`T30`, `T31`, and task deadline `ReminderBanner`)**. Deals & Pipeline (`T19–T24`) and later phases (`T25–T29`, `T32–T39`, `T41`) are intentionally left untouched for teammates.

## What Is Implemented on This Branch

- **Already on `main` (kept intact):**
  - Auth & Users (`POST /api/auth/login`, `/api/auth/me`, `/api/users`), Role checks (`rep` vs `lead`).
  - Companies (`CompaniesPage`, `CompanyDetailPage`, `CompanyFormPage`, shared `CompanyNote`).
  - Contacts (`ContactsPage`, `ContactDetailPage`, `ContactFormPage`, company switching & `ContactCompanyHistory`).
- **Contact Notes (`T18`):**
  - `contact_notes` table (`0008_contact_notes.py`), `ContactNote` model, `/api/contacts/{contact_id}/notes` endpoints, and `ContactNotes.tsx` UI.
- **Tasks & Meeting Reminders (`T30`, `T31`, + 24h Reminder Banner):**
  - `tasks` table (`0009_tasks.py`), `Task` model (`backend/app/models/task.py`), and `/api/tasks` CRUD (`GET`, `POST`, `PUT`, `DELETE`) in `backend/app/routers/tasks.py`.
  - Self-added tasks/meeting reminders (`source="manual"`) and lead-assigned tasks (`source="lead-assigned"`, `created_by_id` tracked).
  - Reps see/manage their own tasks; the Sales Lead can see all tasks and assign tasks to any rep.
  - Frontend `/tasks` (`TasksPage.tsx`) with Overdue / Today / Upcoming / Done grouping, edit/complete/reopen/delete, rep filter, and `?company_id=` / `?contact_id=` pre-fill.
  - `TaskSummary.tsx` embedded in the **Tasks** tab of `CompanyDetailPage` and `ContactDetailPage`, plus the top 24-hour / overdue `ReminderBanner` and live sidebar open-task badge.
- **Database:** The team uses one Neon database. Demo record and user seed scripts were removed. Create and edit CRM records through the API/UI.

## What Is Left for Teammates ("Coming soon" in the UI)

- **Phase 3 — Deals & Pipeline (`T19–T24`):** `/deals`, `/pipeline`, and the Company `Deals` tab currently show `"Coming soon"` placeholders. When Deals is added, `tasks` can optionally add a `deal_id` foreign key in a new migration.
- **Phase 4 — Activity, Timeline, Customer Feedback & Response Patterns (`T25–T29`):** Company & Contact `Timeline` tabs currently show `"Coming soon"`.
- **Phase 6 — In-App Notifications Bell, Cron Jobs, 10-Day Follow-up & Presentation Alerts (`T32–T36`).**
- **Phase 7 — Sales Lead Overview, Cascade Reassign & Deal Comments (`T37–T39`).**
- **Phase 8 — HubSpot Comparison (`T41`)** and **Public Deployment (`T06`, deferred per `PLAN.md`)**.

## Database Migrations

Latest Alembic revision on this branch: **`0009_tasks`** (revises `0008_contact_notes` → `0007_contact_history`).
Run `alembic upgrade head` in `backend/` before starting the API.
