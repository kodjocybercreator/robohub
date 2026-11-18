# ROBOHUB Attendance System

**LEARN · BUILD · INNOVATE · INSPIRE**

> **Live:** https://robohub-sooty.vercel.app

A contactless, multi-layer attendance platform for tertiary institutions:
students scan a session QR code, confirm their University ID, are located by an
ESP32 BLE classroom beacon, prove their identity with a consented facial check,
and receive a professional confirmation receipt — while lecturers watch every
verification stage live and administrators govern the whole policy surface.

> **Build status:** frontend-complete, backend deferred. Data persists in the
> browser (`localStorage`) and is resettable. See
> [`docs/BACKEND-DEFERRAL.md`](docs/BACKEND-DEFERRAL.md) for exactly what is
> real, what is a stand-in, and the migration path to Express + PostgreSQL.
> Do not deploy this build with real personal data.

---

## Verification layers

```
1. QR code            rotating token, expiry, single session scope
2. University ID      enrolment eligibility, roster, window, duplicate checks
3. ESP32 BLE beacon   classroom proximity (simulated in the web build, labelled honestly)
4. FACE               consent → capture → template comparison → liveness → attempt limits
        ↓
final validation (every layer re-checked by the service that writes)
        ↓
confirmation receipt (PDF download, share, dashboard, history)
```

Facial verification is an **additional** layer — the original three layers are
untouched. The service layer decides every biometric outcome; the UI never
declares a match. Full policy, privacy, retention, Ghana DPA checklist and the
17-scenario device test matrix live in [`docs/BIOMETRICS.md`](docs/BIOMETRICS.md).

---

## What's inside

**Students**
- Class dashboard, enrolment (join by link/code), attendance history with
  references, profile with PIN change
- `REGISTER YOUR FACE` — first-time consented facial enrolment with a premium
  camera scanning UI (animated frame, lighting/face indicators, multi-sample
  capture, quality gates, blink liveness), re-enrolment, and one-tap template
  deletion
- Check-in flow: **QR → ID + PIN → beacon → face → confirmation receipt**
  (the PIN proves the account, the beacon proves the room, the face proves the
  person)
  (green confirmation, profile circle, Programme/Lecturer/Reference fields,
  three green badges, PDF download, share, dashboard/history buttons)
- Non-biometric alternative: request a lecturer-assisted identity check

**Lecturers**
- **Add and edit their own classes, as many as they teach** — pick an existing
  course or create a new one inline (code, title, credits), set room, capacity,
  weekly timetable and approval mode; edit or archive any time from the class
  card or the class page (ownership enforced in the service layer)
- Class rosters, enrolment approvals, invitations, session start/pause/
  extend/end, QR rotation and sharing
- **Live attendance table**: Student ID · Name · Enrolment · Beacon · Face ·
  Status · Confirmation time, with stage badges (Waiting, QR Verified, Beacon
  Verified, Face Verification Pending, Identity Verified, Attendance Confirmed,
  Verification Failed), assisted-check approvals, and a fully-verified stat
- Reports with CSV/Excel/PDF export

**Administrators**
- Institution identity (first-run setup), students, lecturers, courses,
  sections, classrooms, beacons, enrolments, academic year, settings, roles &
  access matrix, audit log
- **Biometrics console**: coverage stats, per-student consent/template status,
  verification-attempt audit, retention purge, and the tunable policy
  (threshold, attempts, liveness, alternative path, consent version, retention)

**Platform**
- Landing page, accessibility (semantic markup, focus states, reduced motion,
  never colour-only status), responsive layouts, in-app notifications,
  demo-data reset/export/import, honest "no dead buttons" rule everywhere

---

## Getting started

```powershell
# requirements: Node.js 20+
cd apps/web
npm install
npm run dev        # http://localhost:5173
npm run build      # production build (tsc + vite)
npm run preview
npm test           # vitest — service-layer test suite
npm run verify     # typecheck + lint + tests + nested-link audit
```

Type-check alone: `npx tsc -b`

### Demo logins

| Role | Credential |
|---|---|
| Super admin | `super@robohub.edu.gh` / `Admin@123` |
| Admin | `admin@robohub.edu.gh` / `Admin@123` |
| Lecturer | `k.asante@robohub.edu.gh` / `Lecturer@123` |
| Student | Index number `FCM.41.031.023.25` / PIN `4821` (all eight seeded students share the PIN) |

The student roster is the real class list — eight students signing in with
their index numbers (see `apps/web/src/data/roster.ts`). The fictitious sample
students are gone. Seeded data still carries a **DEMO MODE** badge; the
institution name stays blank until an administrator enters it in **first-run
setup**.

**Face biometrics are gated off while the ESP32 hardware is unfinished:** every
camera entry point shows *“No ESP32 detected”* and the facial layer is skipped
so check-in still completes. Flip `hardware.esp32Detected` to `true` in
`apps/web/src/lib/hardware.ts` once the device work is done.

---

## Project layout

```
robohub-attendance/
├── apps/web/
│   ├── public/
│   │   ├── images/            # local Unsplash photography (no hotlinking)
│   │   └── models/            # face-api weights — must ship with the build
│   └── src/
│       ├── components/        # UI kit, face scanner, receipt, QR card
│       ├── features/          # landing, auth, student, lecturer, admin, legal
│       ├── services/          # domain logic — THE seam to the future API
│       ├── store/             # schema, persistence, seed, auth, permissions,
│       │                      #   credential hashing (PBKDF2)
│       └── lib/               # export (CSV/Excel/PDF), format, links, crypto
├── docs/
│   ├── BIOMETRICS.md          # privacy, retention, Ghana DPA, limits, test matrix
│   ├── BACKEND-DEFERRAL.md    # what is real, what is not, migration path
│   └── ATTRIBUTION.md         # photo licences and sources
└── assets/logo/               # official ROBOHUB logo (placeholder until supplied)
```

## Documentation

- [`docs/BIOMETRICS.md`](docs/BIOMETRICS.md) — facial verification: consent,
  template protection, retention, role visibility, stated limits, Ghana Data
  Protection Act checklist, 17-scenario device test matrix
- [`docs/BACKEND-DEFERRAL.md`](docs/BACKEND-DEFERRAL.md) — local-store
  stand-ins, known limitations, PostgreSQL migration path
- [`docs/ATTRIBUTION.md`](docs/ATTRIBUTION.md) — photography licences

## Known limitations (stated honestly)

- **No backend yet** — no cross-device sync; RBAC is client-side only;
  biometric comparison runs on the device.
- **Facial verification is not foolproof**, and the liveness check (blink) is
  not certified presentation-attack detection. See `docs/BIOMETRICS.md`.
- BLE is simulated in the web build and labelled `ble-simulated`; the native
  app performs the real scan.
- The official logo is in use: `public/logo/robohub-logo.jpg` (the original
  1080 × 616 lockup — never redesigned, recoloured or cropped; `Logo.tsx` falls
  back to a labelled placeholder only if the file is ever missing).
- Password/PIN hashing uses PBKDF2-SHA256 (120 000 rounds) with a per-account
  random salt, computed in the browser. Clear-text PINs are gone and every v2
  store is migrated forward on load — but the verifier still sits beside the
  data it protects, so the API must move to argon2id with a server-side
  pepper.

---

*ROBOHUB Attendance System — Scan. Verify. Attend.*
