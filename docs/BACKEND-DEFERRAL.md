# Backend deferral — what runs locally, and what the API must own

**Honest status:** this build is a frontend-complete product with a
browser-persisted store. It is *not* a production system. Everything below is
either a documented stand-in or an explicit gap.

---

## Why the backend is deferred

Phase 1 + Phase 2 of the project shipped as a frontend-only deliverable so the
complete product surface (landing, student, lecturer, admin, attendance flow,
biometrics) could be reviewed end to end without infrastructure. The Express +
PostgreSQL API is the next phase; the code is structured so only the
`src/services/*` layer changes.

---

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

1. **No cross-device sync.** Two browsers do not share state. A lecturer's
   live table only updates on the device that made the change. *Within one
   browser* tabs of the same origin do stay in sync: `StoreProvider` listens
   for the native `storage` event and reloads the store, so a check-in
   written in a student tab appears in the lecturer tab without a refresh.
   That is a convenience for demo/review, not a replacement for fan-out —
   the listener only fires in *other* tabs of the same profile.
2. **Client-side RBAC is advisory.** Anyone with the dev tools can read the
   store. Never deploy this build with real personal data.
3. **Biometric comparison runs on the client.** A tampered client could
   claim anything — the service-layer authority is a design stand-in, not a
   security boundary, until the API exists.
4. **Reset/export/import operate on the whole local store** — fine for demo
   data, unacceptable for production records.
5. **Institution identity is entered at runtime** and lives in the local
   store; there is no server-side tenancy.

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

1. Create the PostgreSQL schema from `src/store/types.ts` (one table per
   collection; `STORAGE_VERSION` migrations map to SQL migrations).
2. Move each `src/services/*` module behind an Express router with identical
   function signatures — the UI already calls through `update()` /
   selectors, so the seam is single-point.
3. Re-implement every `permissions.ts` check as route middleware.
4. Swap the PBKDF2 verifiers in `store/credentials.ts` for argon2id; issue
   real sessions.
5. Move face comparison server-side; encrypt templates with KMS keys; delete
   the client-side decode path entirely.
6. Replace the simulated BLE probe with the native scanner (the `BleProbe`
   result shape is already the contract).
7. Add WebSocket/SSE fan-out for the live session table.
8. Complete the Ghana Data Protection Act assessment in
   `docs/BIOMETRICS.md` §9 **before** any real biometric data is collected.

Until those steps are done, this build is for development, demonstration and
review only.
