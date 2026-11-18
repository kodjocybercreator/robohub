# ROBOHUB Attendance — web client

The React + TypeScript + Vite application for the ROBOHUB Attendance System.
It is a **frontend-complete preview**: data persists in the browser
(`localStorage`) and the Express + PostgreSQL API is the next phase. Read the
repository-level [`docs/BACKEND-DEFERRAL.md`](../../docs/BACKEND-DEFERRAL.md)
before treating anything here as production behaviour.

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
- This is still browser-side, so it is a demonstration stand-in. The API must
  move to argon2id with a server-side pepper.

## Tests

`vitest` covers the security-critical service layer: the attendance gate order,
the PIN requirement, biometric threshold/liveness/rate-limit decisions,
template encryption round-trips, retention purge, and the permission matrix.
These are unit tests only — camera and BLE paths still need real devices
(see `docs/BIOMETRICS.md` §10).

## Caveats

No backend, no cross-device sync, client-side RBAC, simulated BLE, and
on-device face comparison. Do not deploy with real personal data.
