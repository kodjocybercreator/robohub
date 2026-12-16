# ROBOHUB Attendance — web client

The React + TypeScript + Vite application for the ROBOHUB Attendance System.
The browser talks to the Express + PostgreSQL API in `server/`: the
application state is read from `GET /api/state`, an edit sends the rows it
changed to `POST /api/state/commit`, and a sign-in is a server session
(`/api/auth/*`). Read the repository-level
[`docs/BACKEND-DEFERRAL.md`](../../docs/BACKEND-DEFERRAL.md) for what is still a
stand-in.

## Requirements

- Node.js 20 or newer (developed against Node 24)
- A secure context for the camera (`https://` or `http://localhost`)

## Commands

```bash
npm install
npm run dev              # http://localhost:5173
npm run build            # tsc -b && vite build  → dist/
npm run preview          # serve the production build
npm run verify           # typecheck + lint + tests + nested-link audit
```

Individual gates:

```bash
npx tsc -b                    # type-check (strict)
npm run lint                  # oxlint
npm test                      # vitest run
npm run audit:nested-links    # no button-inside-link / link-inside-button
```

## Backend (Express API + PostgreSQL)

The API lives in `server/` and is served by one Vercel function (`api/index.ts`).
To run it on this machine against a local database:

```bash
docker run -d --name robohub-pg -e POSTGRES_PASSWORD=robohub \
  -e POSTGRES_DB=robohub -p 5433:5432 postgres:18-alpine

printf 'DATABASE_URL=postgresql://postgres:robohub@127.0.0.1:5433/robohub\n' > .env.local
npm run db:seed          # applies every pending migration, then seeds the demo data
npm run api:dev          # http://127.0.0.1:8787/api/health
```

`.env.local` is gitignored (`*.local`). Production sets `DATABASE_URL` in the
Vercel project instead.

### How the browser talks to the server

- `src/lib/api.ts` is the only transport: same-origin `fetch`, session cookie
  included, never a token in JavaScript.
- Page load: `GET /api/auth/me`, then `GET /api/state` when a session exists or
  `GET /api/public/state` when it does not. Without a running API the app shows a
  "try again" screen — there is no local fallback any more.
- An invite link never downloads the roster: `POST /api/enrolments/join` compares
  the index number and the name on the server.
- Each edit runs the service layer in the browser, then posts the changed rows to
  `POST /api/state/commit`. The server checks the session, decides which tables
  the role may write, and drops every credential column.
- Writes that need server authority go through the RPC registry instead:
  `attendance.record` (the PIN is verified against the stored verifier),
  `admin.lecturerCreate`, `admin.studentResetPin`.
- Activation (`/activate`) and credential changes use `/api/auth/activate` and
  `/api/auth/password`, so a PIN or password is hashed on the server only.
- Editing in the browser keeps the screens synchronous: `update(recipe)` applies
  the change immediately and queues the commit behind the previous one.

```bash
npm run api:dev                # local API server (scripts/serve-api.ts)
npm test -- server              # integration tests, need DATABASE_URL
npm run db:seed -- --force     # clear the application rows, seed again
npm run db:import-admitted     # pull the published UMaT admission list (see below)
```

## Deploying

The API is one Vercel function (`api/index.ts`) and the SPA is a static build in
the same project, so `/api/*` is same-origin and the session cookie just works.

Environment variables — set them for **Production and Preview**:

| Name | What it is |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string; `sslmode=require` for a hosted database |
| `CRON_SECRET` | shared secret for `GET /api/cron/maintenance`; Vercel Cron sends it as a bearer token |

```bash
npm run build        # bundles the API, type-checks, writes dist/
npx vercel deploy    # the first run links the project
```

`vercel.json` holds the security headers, the `/api/:path*` rewrite that keeps
one function, and one daily cron (`0 3 * * *`) for expired sessions and the
biometric retention policy.

What a signed-out visitor can read: `GET /api/public/state` returns settings,
academic years, semesters, courses, sections, classrooms, lecturer names and live
invitation links — never the roster, staff accounts, attendance history or the
audit trail (about 7 KB, not 4.3 MB).

### Database on Neon

Neon is a hosted PostgreSQL service with a free plan. The API talks to it with
the normal `pg` driver, so no code changes are needed.

1. Sign in at https://console.neon.tech and create a project. Pick the region
   closest to your users. Neon creates a database named `neondb`.
2. Open **Connect** and copy the connection string. It looks like
   `postgresql://user:password@host.neondb.net/neondb?sslmode=require`.
3. Put it in `apps/web/.env.local` as `PUSH_DATABASE_URL=...` (gitignored).
4. Start the local database (`robohub-pg`), then copy your data to Neon:

   ```bash
   npm run db:push              # applies migrations to Neon, then copies every table
   npm run db:push -- --force   # replace what is already in Neon
   ```

   `db:push` reads the source from `DATABASE_URL` and the target from
   `PUSH_DATABASE_URL`. It refuses to copy into a database that already has
   users unless you pass `--force`.
5. Set `DATABASE_URL` in the Vercel project (Production and Preview) to the same
   Neon connection string.

`npm run db:seed` also works against Neon: set `DATABASE_URL` to the Neon string
and run it. It applies pending migrations and seeds the demo data when the
database has no users.

### Importing the published admission list

`scripts/import-admitted.ts` reads the public list behind
`https://apply.umat.edu.gh/en/admission-list`. The page itself carries no data:
its client calls `GET /api/admitted-applicants`. The script calls that endpoint
page by page, keeps admissions on or after `2025-05-01` (both the 2025 and 2026
intakes), and inserts one `students` row each. Existing reference numbers are
left alone; no PIN is created.

The site is behind Cloudflare, so a clearance cookie is required. Open the page
in a browser, copy the `cf_clearance` cookie, and add it to `.env.local`:

```bash
UMAT_CF_CLEARANCE=<value from the browser>
```

```bash
npm run db:import-admitted -- --dry-run                    # pull, print, write nothing
npm run db:import-admitted -- --dump /tmp/admitted.json    # keep the raw payload
npm run db:import-admitted -- --since 2025-05-01 --from-year 2025 --to-year 2026
npm run db:import-admitted -- --from-file /tmp/admitted.json   # saved payload, no network
```

Cloudflare also refuses plain HTTP clients on `/api/*` even with a valid cookie; a
real browser session gets through. If `--dump` is not possible, open the list in a
browser, copy the JSON response of `admitted-applicants` from DevTools → Network,
save it, and pass it with `--from-file`.

Migration `0003_student_admitted_on.sql` adds `students.admitted_on`, the column
that keeps the intake date. Apply it with `npm run db:seed` (which applies every
pending migration) or by hand with `psql`.

## Demo credentials

| Role | Credential |
|---|---|
| Super admin | `super@robohub.edu.gh` / `Admin@123` |
| Admin | `admin@robohub.edu.gh` / `Admin@123` |
| Lecturer | `k.asante@robohub.edu.gh` / `Lecturer@123` |
| Student | Index number `FCM.41.031.023.25` / PIN `4821` (all eight seeded students share it) |

Seeded data carries a **DEMO MODE** badge. Reset it from **Settings → Demo
data**. The student roster is the real class list (`src/data/roster.ts`).

**Face biometrics are gated off while the ESP32 hardware is unfinished** — the
camera entry points show “No ESP32 detected” and the facial layer is skipped
(`src/lib/hardware.ts`).

## Where things live

```
src/
├── components/      UI kit, face scanner, receipt, QR card
├── features/        landing, auth, student, lecturer, admin, legal
├── services/        domain logic — the seam the API will replace
├── store/           schema, persistence, migrations, seed, auth, permissions,
│                    credentials (PBKDF2 hashing)
├── lib/             export (CSV/Excel/PDF), format, links, template crypto
└── test/            shared fixtures for the service tests
```

`services/*` is the only layer that mutates state. Components render decisions;
they never make them. Every authorisation check lives in `store/permissions.ts`
and is enforced again inside the service that writes.

## Credential handling

- PINs and passwords are stored as **PBKDF2-SHA256 verifiers** (120 000
  rounds) with a per-account random salt — never in clear text. See
  `src/store/credentials.ts`.
- Legacy v2 stores (which held PINs in clear text and used one shared salt) are
  migrated to v3 automatically on load; staff credentials are re-hashed with a
  per-account salt on the next successful sign-in.
- Hashing now happens on the server only (`/api/auth/*`, the RPC registry).
  Moving PBKDF2 to argon2id with a server-side pepper is the remaining step.

## Tests

`vitest` covers the security-critical service layer: the attendance gate order,
the PIN requirement, biometric threshold/liveness/rate-limit decisions,
template encryption round-trips, retention purge, and the permission matrix.
These are unit tests only — camera and BLE paths still need real devices
(see `docs/BIOMETRICS.md` §10).

## Caveats

One shared PostgreSQL database, server sessions, simulated BLE and on-device
face comparison. An edit's business rules still run in the browser: the server
guarantees who wrote, which table they wrote, and that credentials stay with it —
not the attendance gate order. `GET /api/state` is public so an invitation link
works before sign-in. Do not deploy with real personal data.
