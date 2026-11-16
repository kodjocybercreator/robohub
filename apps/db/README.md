# apps/db

PostgreSQL schema for the ROBOHUB backend (Phase 3 — the Express + PostgreSQL
API described in [`docs/BACKEND-DEFERRAL.md`](../../docs/BACKEND-DEFERRAL.md)).

## Status: provisioned, NOT wired

The deployed frontend does **not** talk to this database. The web build still
persists to `localStorage` and all authority still sits in the service layer
(`apps/web/src/services/*`). This directory exists so the API phase starts
from a schema instead of an empty database.

| | |
|---|---|
| Neon project | `robohub` (`delicate-hat-15244274`) |
| Region | `aws-us-east-2` (PostgreSQL 18) |
| Org | `kodjo-cyber` |
| Applied | `0001_init` — 21 tables, 62 indexes, 34 foreign keys |

Get the connection string from the [Neon console](https://console.neon.tech)
(project **robohub** → *Connection details*), or with the Neon MCP:

```
get_connection_string({ project_id: "delicate-hat-15244274" })
```

Store it as `DATABASE_URL` in the Vercel project's environment variables
(**never** in a committed file) when the API lands.

## Migrations

Files are applied in filename order and recorded in `schema_migrations`.

```sql
-- psql "$DATABASE_URL" -f migrations/0001_init.sql
```

1. Add `migrations/0002_<name>.sql` — mirror every change in
   `apps/web/src/store/db.ts` (the `STORAGE_VERSION` bump) here.
2. Never edit an applied migration; write a new one.
3. The service layer is the only code allowed to read or write these tables.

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
