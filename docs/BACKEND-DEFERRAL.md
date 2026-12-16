# Backend deferral — what runs locally, and what the API must own

**Honest status:** the API exists (Stages A–D below) and the SPA uses it —
state is read from `/api/state`, edits are committed to `/api/state/commit`, and
sign-in is a server session. What is still a stand-in is documented below and
nothing here has been silently promoted.

---

## Phase 3 status: API landed, client not cut over

| Stage | What it is | State |
|---|---|---|
| **A — reads** | `GET /api/health`, `GET /api/state`, hydrate/persist over one `Database` shape (`server/store/*`) | ✅ shipped |
| **B — auth** | `/api/auth/login`, `/student-login`, `/logout`, `/me`; sessions in `auth_sessions` (migration `0002`), only the SHA-256 hash of the cookie token at rest, PBKDF2 verification, `requireAuth` / `requireRole` / `requirePermission` guards, per-IP failure limiter | ✅ shipped |
| **C — RPC** | `POST /api/rpc/:method` registry (`server/rpc/*`) that runs the existing `src/services/*` mutators server-side: one advisory-locked transaction per call, hydrate → mutate → persist, permission checked from the registry entry, never from the client | ✅ shipped |
| **D — client cut-over** | No `localStorage`: `StoreProvider` reads `GET /api/state` and commits changed rows to `POST /api/state/commit` (role-scoped tables, credentials dropped); `AuthProvider` calls `/api/auth/*` with the `HttpOnly` cookie; credentials and authority-sensitive writes use `/api/auth/activate`, `/api/auth/password` and `/api/rpc/:method` | ✅ shipped, with the limits below |

Deployment: Vercel serves `api/index.ts` — the **only** file in `api/`,
because Vercel builds every file there into its own function and the Hobby
plan allows 12 per deployment — and `vercel.json` rewrites every `/api/*`
path to it (the function then restores the original path before Express
routes it). It imports the Express app from the esbuild bundle produced by
`scripts/bundle-api.mjs`; `DATABASE_URL` is set as a secret for production
**and** preview.
Neon project `robohub`,
migrations `0001_init` + `0002_auth_sessions` applied, seeded with
`npm run db:seed` (idempotent, `--force` to reseed — content comes from
`src/store/seed.ts`, the real class roster).

So today: **the server is the only store, but it is not the only judge.** An
ordinary edit still runs the service layer in the browser — the same functions
Stage C runs server-side — and the commit route stores the rows that edit
produced. The server decides *who* is writing, *which tables* their role may
write, that a student may only write their own records, check-ins and
enrolments, and that `pin_hash`, `pin_salt`, `password_hash` and
`password_salt` are never written from a payload. It does not re-run the
attendance gate order or the enrolment capacity rules for that path. Writes where
that matters are on the registry instead: `attendance.record`,
`admin.lecturerCreate`, `admin.studentResetPin`, enrolment decisions and session
control. The API is exercised by `server/__tests__/*` (74 tests, `npm run
verify`) and by direct HTTP calls.

### Follow-ups flagged during the build

- Client cut-over of `AuthProvider` (`/api/auth/me`, logout POST,
  `credentials: 'same-origin'` on every fetch).
- Move password/PIN hashing to argon2id + server pepper (`@node-rs/argon2`
  is already a dependency) with re-hash on sign-in.
- Replace the in-memory rate limiter with a shared store (Redis/Upstash or an
  `auth_attempts` table) and add an account-keyed bucket alongside the IP one.
- Row-scoped authorisation: guards authenticate, but a lecturer must only
  reach their own sections and a student only their own records.
- Wire `purgeExpiredSessions()` / `revokeSessionsForUser()` to a cron and to
  password change / admin lock-out.
- SSE fan-out for the live session table; QR tokens issued server-side.

---

## Why these stand-ins still describe the running app

Phases 1–2 shipped frontend-only so the whole product surface could be
reviewed without infrastructure; Phase 3 built the API (stages A–C above).
Until the client is cut over to it, the deployed SPA still executes the
service layer in the browser, so every row below is still accurate for the
app a user opens.

## What stands in for a server today

| Concern | Stand-in (this build) | Real implementation |
|---|---|---|
| Database | `localStorage` via `src/store/db.ts` (versioned schema + migrations) | PostgreSQL, normalised schema mirroring `src/store/types.ts` |
| Passwords / PINs | PBKDF2-SHA256, 120 000 rounds, per-account random salt (`src/store/credentials.ts`). v2 clear-text PINs are migrated on load; legacy shared-salt digests are re-hashed on next sign-in. | argon2id, per-user salt, pepper in KMS |
| Sessions | Client-side auth context | Server sessions / JWT with rotation + revocation |
| Authorisation | `store/permissions.ts` enforced in the service layer | **Every check re-enforced on every API route** — hiding a button is never authorisation |
| QR tokens | Random tokens resolved client-side, expiry enforced in `resolveSessionToken` | Signed, server-issued, server-validated tokens with rotation |
| Attendance writes | `recordAttendance` in the service layer | Server-authoritative timestamp + server-side re-validation of all layers |
| Facial verification | Real face-api models run **on device** against an obfuscated template | Server-side comparison, KMS-encrypted template store, no template bytes to clients (see `docs/BIOMETRICS.md`) |
| Bluetooth (BLE) | Simulated probe reproducing the native result shape, labelled `ble-simulated` | Native app `BluetoothLeScanner` against ESP32 beacons; web build reports `ble-native` only when it really is |
| Real-time live table | Re-renders on local store changes | WebSocket/SSE fan-out; cross-device sync works only with this |
| Notifications | In-app list only; share actions open the user's own mail/WhatsApp | Email/SMS delivery + push |
| Audit log | `db.audit` array written by the services | Append-only server table, tamper-evident |
| Rate limiting | In-store attempt counters | Server-side limiter independent of the client |
| Tests | Vitest unit tests over the service layer (`npm test`) | Integration + device tests against the API |

## Known limitations while deferred

1. **No live push.** Two browsers now share one PostgreSQL database, but a
   screen only sees another user's change after a reload: there is no
   WebSocket/SSE fan-out, and `StoreProvider` no longer listens for the
   `storage` event (nothing is stored in the browser any more).
2. **The commit path is not a security boundary for business rules.** A
   tampered client can still write rows its role is allowed to write — for
   example a student could insert a check-in stage the UI would not produce.
   The guarantees on that path are identity, table scope, row ownership for
   attendance rows, credential integrity and schema shape. Anything that must
   be authoritative belongs on `/api/rpc/:method`.
3. **Biometric comparison runs on the client.** A tampered client could
   claim anything — the service-layer authority is a design stand-in, not a
   security boundary, until the API exists.
4. **Reset/export/import operate on the whole local store** — fine for demo
   data, unacceptable for production records.
5. **Institution identity is entered at runtime** and is one shared settings
   row; there is no server-side tenancy.
6. **A signed-out visitor reads `GET /api/public/state`, not the whole state.**
   It carries settings, the timetable, lecturer names and live invitation links —
   no roster, no staff accounts, no attendance history, no audit trail. The full
   state needs a session, and an invitation link is verified on the server
   (`POST /api/enrolments/join`), so the roster is never published.

## Quality gates in this build

- **Automated tests.** `npm test` runs a Vitest suite over the parts that
  must not regress silently: the attendance gate order and PIN requirement,
  biometric threshold/liveness/rate-limit decisions, template
  encode/decode round-trips, retention purge, credential hashing and the
  permission matrix. It is a unit suite — it does not replace the device
  matrix in `docs/BIOMETRICS.md`.
- **Credentials are never stored in clear text.** PINs and passwords are
  PBKDF2-SHA256 verifiers with a per-account salt; the v2 → v3 migration
  deletes any clear-text PIN it finds. The in-product note about hashing is
  therefore accurate as of v3, where v2 was not.
- **Retention is enforced, not just offered.** `purgeExpiredAttempts()` runs
  on every store hydrate as well as from the admin button, so expired face
  attempt-audit rows cannot accumulate because nobody pressed it.

- **No dead interactions.** A static audit of all 75 TSX files found zero
  buttons without a handler or submit context, zero empty/`console.log`
  handlers, zero `alert()`/placeholder copy ("coming soon", "TODO"), and no
  `href="#"` anchors. Disabled controls expose their reason via `title`.
- **No nested interactive elements.** `npm run audit:nested-links`
  (`apps/web/scripts/find-nested-links.cjs`, JSX-aware) verifies nothing
  renders a button inside a link or a link inside a button — all 35
  historical sites were converted so every control is a single element with
  one keyboard tab stop. The script runs clean in both directions and
  should stay at `TOTAL 0`.
- **Bundle discipline.** Route-level `React.lazy` plus click-time dynamic
  imports keep the entry chunk at ~319 kB (gzip ~100 kB). The Excel/PDF
  stack (exceljs + jsPDF + jspdf-autotable, ~1.3 MB combined) is fetched
  only when an export button is clicked — CSV needs no library — and the
  face scanner (face-api.js + model weights) loads only when the face step
  actually renders, behind `LazyFaceScanner`'s local Suspense boundary so
  the surrounding flow never unmounts. The only chunks above 500 kB are
  those deliberate on-demand loads.
- **Accessibility.** axe-core 4.12 audits of `/`, `/login`, `/student`,
  `/lecturer`, `/admin` and `/admin/students` — including desktop-only
  chrome forced visible so hidden sidebars are covered — report zero
  violations; Lighthouse scores **100 accessibility / 100 best practices /
  100 SEO** on all five sampled surfaces. Every load phase has a `<main>`
  landmark (boot splash and route loader included), skip links target the
  shell's main, tab order follows DOM order with no positive `tabindex`,
  and focus rings use brand red. Where the sampled brand palette missed
  WCAG AA for small text, darker derivatives were introduced with the
  rationale documented beside the tokens in `src/index.css`.
- **Reduced motion.** The global `prefers-reduced-motion` block in
  `index.css` covers CSS animation and transitions; `MotionConfig
  reducedMotion="user"` in `main.tsx` covers framer-motion, which animates
  inline styles from JavaScript and is otherwise unreachable by that CSS.
- **Responsive.** Every authenticated and public surface was measured at a
  real 417 px viewport with zero horizontal overflow.

## Migration path

1. ✅ Create the PostgreSQL schema from `src/store/types.ts` — one table per
   collection in `apps/db/migrations/0001_init.sql`.
2. ✅ Move each `src/services/*` module behind an API surface — Stage C's
   registry runs the *same* functions, so no logic was duplicated.
3. ✅ Re-implement every `permissions.ts` check as middleware — the registry
   entry's `permission` / `roles` are enforced by `requirePermission` /
   `requireRole` on every call.
4. ⏳ Swap the PBKDF2 verifiers in `store/credentials.ts` for argon2id; the
   server sessions already exist (Stage B).
5. Move face comparison server-side; encrypt templates with KMS keys; delete
   the client-side decode path entirely.
6. Replace the simulated BLE probe with the native scanner (the `BleProbe`
   result shape is already the contract).
7. Add WebSocket/SSE fan-out for the live session table.
8. Complete the Ghana Data Protection Act assessment in
   `docs/BIOMETRICS.md` §9 **before** any real biometric data is collected.

Until those steps are done, this build is for development, demonstration and
review only.
