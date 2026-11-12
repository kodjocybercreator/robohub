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
| Passwords / PINs | Salted SHA-256 digest (`hashPassword`) | argon2id, per-user salt, pepper in KMS |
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

## Migration path

1. Create the PostgreSQL schema from `src/store/types.ts` (one table per
   collection; `STORAGE_VERSION` migrations map to SQL migrations).
2. Move each `src/services/*` module behind an Express router with identical
   function signatures — the UI already calls through `update()` /
   selectors, so the seam is single-point.
3. Re-implement every `permissions.ts` check as route middleware.
4. Swap `hashPassword` for argon2id; issue real sessions.
5. Move face comparison server-side; encrypt templates with KMS keys; delete
   the client-side decode path entirely.
6. Replace the simulated BLE probe with the native scanner (the `BleProbe`
   result shape is already the contract).
7. Add WebSocket/SSE fan-out for the live session table.
8. Complete the Ghana Data Protection Act assessment in
   `docs/BIOMETRICS.md` §9 **before** any real biometric data is collected.

Until those steps are done, this build is for development, demonstration and
review only.
