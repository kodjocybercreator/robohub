# apps/db

PostgreSQL schema for the ROBOHUB backend (Phase 3 — the Express + PostgreSQL
API described in [`docs/BACKEND-DEFERRAL.md`](../../docs/BACKEND-DEFERRAL.md)).

## Status: provisioned AND seeded

The schema is applied and the demo database is seeded with the application's
own sample data (see [Seeding](#seeding)). The browser build still persists to
`localStorage` while the UI migration is in progress, but the Express API
(`apps/web/server`) is now the code that reads and writes these tables — the
service layer is no longer the only authority once a request reaches `/api`.

| | |
|---|---|
| Neon project | `robohub` (`delicate-hat-15244274`) |
| Region | `aws-us-east-2` (PostgreSQL 18) |
| Org | `kodjo-cyber` |
| Applied | `0001_init` — 21 tables, 62 indexes, 34 foreign keys |
| Seeded | 8-student class roster, 6 staff accounts, 5 sections, 26 sessions |

Get the connection string from the [Neon console](https://console.neon.tech)
(project **robohub** → *Connection details*), or with the Neon MCP:

```
get_connection_string({ project_id: "delicate-hat-15244274" })
```

Store it as `DATABASE_URL` in the Vercel project's environment variables
(**never** in a committed file); `apps/web/server` reads it on the server only.

## Migrations

Files are applied in filename order and recorded in `schema_migrations`.

```sql
-- psql "$DATABASE_URL" -f migrations/0001_init.sql
```

1. Add `migrations/0002_<name>.sql` — mirror every change in
   `apps/web/src/store/db.ts` (the `STORAGE_VERSION` bump) here.
2. Never edit an applied migration; write a new one.
3. Only the API (`apps/web/server`, through `server/store/*`) reads or writes
   these tables; the browser keeps going through `src/services/*` →
   `localStorage`. The only file Vercel builds as a function is
   `apps/web/api/[...path].ts` (the Hobby plan caps a deployment at 12), so
   new server modules belong under `server/`, never under `api/`.

## Seeding

From `apps/web`:

```powershell
npm run db:seed              # seed only when the database has no users
npm run db:seed -- --force   # clear the application rows, then seed again
```

`apps/web/scripts/seed-db.ts`:

- reads `DATABASE_URL` from the environment or the gitignored
  `apps/web/.env.local` — a connection string is never committed or hard-coded;
- checks `schema_migrations` / `settings`, applies `migrations/0001_init.sql`
  **only** when the schema is absent, and refuses to re-run a migration that is
  already recorded (a half-applied schema is reported, not papered over);
- writes through `hydrate → diff → persistChanges` under the same advisory lock
  the API uses, so a seeded row is exactly what the application itself writes;
- is idempotent — with rows present it exits 0 and prints "already seeded".

Seed content comes from `apps/web/src/store/seed.ts` (`buildSeed()`), not from
the script: the real eight-student class roster in
`apps/web/src/data/roster.ts` (index number = University ID, shared demo PIN
stored only as a per-student PBKDF2 verifier), the staff accounts, the academic
calendar, courses/sections, devices, and five weeks of attendance history. The
`settings` row is seeded blank on purpose — first-run setup fills it.

`--force` deletes children-first in foreign-key order and keeps the `settings`
singleton (pinned to `id = 1`; deleting it would leave the tables unhydratable),
updating it in place afterwards.

Two seed-time mappings are deliberate: local `role:*` notification inboxes are
delivered to the seeded account holding that role (`notifications.user_id` is a
foreign key to `users`), and jsonb columns are bound as JSON text because
`pg` would otherwise send a JS array as a Postgres array literal, which
`::jsonb` rejects.

## Layout

| Table | Source type in `store/types.ts` |
|---|---|
| `users`, `students`, `lecturers` | `User`, `Student`, `Lecturer` |
| `academic_years`, `semesters`, `courses`, `course_sections`, `classrooms`, `beacons` | academic + infrastructure entities |
| `enrolments`, `invitations` | `ClassEnrolment`, `EnrolmentInvitation` |
| `sessions`, `attendance_records`, `check_ins` | `AttendanceSession`, `AttendanceRecord`, `CheckIn` |
| `face_enrolments`, `biometric_templates`, `face_attempts` | biometrics — see [`docs/BIOMETRICS.md`](../../docs/BIOMETRICS.md) |
| `notifications`, `audit_log`, `settings` | `AppNotification`, `AuditLogEntry`, `SystemSettings` |

## Decisions worth knowing before you change anything

- **CHECK constraints, not enums.** The TypeScript model uses string-literal
  unions (`erasableSyntaxOnly`); adding a value is a plain `ALTER TABLE …
  DROP CONSTRAINT` + re-add rather than `ALTER TYPE`.
- **Deletion policy is deliberate.** `attendance_records.student_id` is
  `ON DELETE RESTRICT` so attendance history can never be destroyed by
  deleting a student — erasure must anonymise the row (Ghana DPA,
  `docs/BIOMETRICS.md` §9). Academic references on `course_sections`,
  `sessions` and `courses` are `RESTRICT` for the same reason; reassign
  before deleting.
- **`audit_log` has no foreign keys.** The trail must outlive the actor.
- **`biometric_templates` is the protected store.** No UI query may follow
  `face_enrolments.template_id` into it (deliberately not a foreign key), and
  payloads must become AES-256-GCM encrypted before any real biometric data
  is collected.
- **Timestamps are `timestamptz` and server-written.** The API must never
  accept `recordedAt` from a client.
- **Singleton `settings`** is pinned to `id = 1` by a `CHECK`, pre-seeded with
  the same defaults as `defaultBiometricSettings()` in `store/db.ts`.

## Before this holds real data

Per `docs/BACKEND-DEFERRAL.md` the API must still: move password/PIN hashing
to argon2id with a server pepper, re-implement every `permissions.ts` check as
route middleware, issue server-signed QR tokens, move face comparison
server-side, and add WebSocket/SSE fan-out for the live session table.
