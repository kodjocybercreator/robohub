# ROBOHUB Attendance — Facial Verification (Biometrics)

> **Status:** frontend preview build. Comparisons run on the device against an
> obfuscated template while the backend is deferred. This document is the
> privacy, retention, security and testing reference for the facial-identity
> layer. It must be re-read before any deployment.

---

## 1. What the face layer is — and is not

Facial verification is the **third independent attendance layer**, added to the
existing architecture without replacing anything:

```
QR code  →  University ID / enrolment  →  ESP32 BLE beacon  →  FACE  →  final validation  →  receipt
```

All three original layers (QR, ID/enrolment, beacon) still run exactly as
before. The face check is an additional identity proof layered on top:

- **It is** a similarity comparison between a live capture and a
  student-registered biometric template, decided by the service layer
  (`src/services/biometrics.ts`), gated by consent, a similarity threshold,
  a liveness rule and a per-session attempt limit.
- **It is not** a claim of certainty. Facial verification **is not foolproof**.
  It raises the cost of impersonation; it does not eliminate it. Nothing in
  this product may be described to users or stakeholders as foolproof.

**Production rule:** *Do not use simulated facial verification in production.*
The web preview runs the real `@vladmandic/face-api` models locally (no fake
results), but a production deployment must run real models — or a vetted
biometric service — on real devices, server-authoritatively. Any "mock"
verification path must never be reachable in a production build.

---

## 2. How a check runs

| Step | Where | What happens |
|---|---|---|
| 1. Consent | UI + service | Camera never opens before explicit, versioned consent (`FaceConsentNotice`). Decline records a refusal and routes to the alternative path. |
| 2. Capture | `components/face/FaceScanner.tsx` | Live preview, positioning/lighting/sharpness gates, multi-sample burst (6–8 descriptors), blink liveness signal. Frames are held in memory only. |
| 3. Evidence | `components/face/faceEngine.ts` | TinyFaceDetector (416) → 68-point landmarks → EAR blink → 128-D descriptor; samples averaged into one vector. |
| 4. Decision | `services/biometrics.ts → verifyFace()` | Decrypts the stored template, computes similarity, applies threshold + liveness + rate limit, writes an attempt audit row, advances the check-in stage. |
| 5. Write | `services/attendance.ts → recordAttendance()` | Re-checks that the face stage is `identity`/`confirmed`. If not, it throws. The UI never gets to declare "verified". |

**Similarity:** Euclidean distance between 128-D descriptors mapped to 0–100
(`(1 − distance) × 100`). Same-person distances are typically 0.3–0.5
(score 50–70); different-person distances are typically > 0.6 (score < 40).
Default threshold: **50**, tunable per institution (0–100).

**Stage machine** (drives the lecturer's live table):

```
waiting → qr → beacon → face_pending → identity → confirmed
                ↘ failed (recoverable — a retry moves forward again)
```

**Verification authority:** the service decides, the UI renders. A record is
only written after `recordAttendance` re-validates every stage itself.

---

## 3. Consent

- Consent is **collected before the camera opens**, with the exact explanation
  and purpose clause exported from `services/biometrics.ts`
  (`FACE_ENROLMENT_EXPLANATION`, `FACE_CONSENT_PURPOSE`) so every surface
  shows identical copy.
- Every decision stores a **consent record**: granted/declined, version,
  timestamp, purpose. Default consent version: `2026-01`.
- **Declining is always a real option** while the alternative path is enabled:
  the student records a refusal and uses lecturer-assisted verification.
- **Re-enrolment** (appearance change, better lighting, template replacement)
  runs through the same consented, audited path and replaces the previous
  template — one enrolled face per student account.
- **Withdrawal** deletes the template outright (`deleteFaceTemplate`), from
  both the student profile and the admin biometrics console, and is audited.

---

## 4. Template storage & protection

### What is stored

A **128-float descriptor** (an encrypted mathematical representation), never a
photograph, never a video, never raw frame data. Frames exist only in memory
during the capture burst.

### Frontend stand-in (this build)

`src/lib/biometricCrypto.ts` encrypts templates **AES-256-GCM** via WebCrypto
with a per-student derived key (`SHA-256('robohub.face.template.v1:' +
studentId)`), IV‖ciphertext base64-encoded; an `xor-v1` keystream fallback
exists only for non-secure contexts. This is obfuscation-grade protection: the
derivation secret ships inside the bundle. It exists so a leaked
`localStorage` dump does not yield usable templates — **it is not equivalent
to production protection**.

Templates live in a dedicated collection (`biometricTemplates`) that no UI
query selects; only `services/biometrics.ts` reads it, and only to compare.

### Required production design

- AES-256-GCM with keys held in a **KMS/HSM**, never derived in the client.
- Dedicated biometric store, separate from profile records, with its own
  access controls and access auditing.
- **Never return template bytes to any client** — upload once, compare
  server-side, return a decision only.
- TLS 1.3 in transit; encryption at rest; documented key rotation.
- Lecturers and administrators must never be able to view, export or bulk
  download facial data. There is no such screen in this product and there
  must never be one.

---

## 5. Retention & deletion

| Data | Retention | Mechanism |
|---|---|---|
| Biometric template | Until the student withdraws consent, re-registers, or the account is removed | Explicit delete (student or admin), audited |
| Attempt audit rows (`faceAttempts`) | **90 days** default (configurable 7–3650) | `purgeExpiredAttempts()` — runs automatically on every store hydrate (in `StoreProvider`) **and** on demand from "Run retention purge" in admin |
| Check-in stage rows (`checkIns`) | Life of the session record | Follows session/record retention |
| Camera frames | Never persisted | In-memory only, discarded after the burst |

Every deletion and purge is written to the audit log with the actor, the count
and the policy in force.

---

## 6. Roles — what each can see

| Role | Facial data visible |
|---|---|
| Student | Own status, consent record, dates; can register, replace and delete own template |

> **Credential gate:** attendance also requires the student's PIN (PBKDF2
> verifier, per-student salt). A University ID alone never proves identity —
> IDs appear on class lists. The documented staff-assisted path satisfies the
> same gate, because a lecturer confirming the student in person is a stronger
> proof than a typed PIN.
| Lecturer | Pass/fail **stage badges only** in the live table; can approve assisted checks |
| Administrator | Coverage stats, consent metadata, attempt audit (outcome/score/reason), policy — **no templates, no imagery, no bulk export** |
| Anyone | Nothing template-shaped, anywhere, ever |

Permissions: `admin.biometrics` (super_admin + admin). RBAC is client-side
only in this build and must be re-enforced server-side.

---

## 7. Limits, stated honestly

- **Not foolproof.** Say so in every stakeholder conversation and every piece
  of user-facing copy. Threshold tuning trades false accepts against false
  rejects; it does not create certainty.
- **Liveness is a blink check** (eye-aspect-ratio drop during capture). It
  defeats printed photographs and static screens. A **recorded video of a
  blinking person can still pass**. This is presentation-attack-detection
  *Lite*, not certified PAD. Before production: adopt a certified liveness/PAD
  provider or implement server-side challenge-response liveness.
- **Attempt limits:** 3 failed attempts per session (configurable 1–10), then
  lockout with a `rate_limited` audit row; the student is routed to the
  assisted path.
- **Failed attempts are audited** (outcome, score, threshold, liveness,
  reason, time) — never silently retried.
- **No backend yet.** Comparisons run client-side; a determined client could
  tamper with its own results. Server-side re-validation is mandatory before
  this means anything in production.
- **Environment:** camera access requires a secure context (HTTPS/localhost);
  model weights ship in `public/models/` and must ship with the build.

---

## 8. Alternative (non-biometric) path

When `alternativeAllowed` is on (default):

1. Student declines consent, has no camera, or runs out of attempts →
   **"Request a lecturer-assisted check"**.
2. The service marks the check-in `face_pending` +
   `alternativeRequestedAt`, notifies the lecturer, and audits the request.
3. The lecturer confirms the student **in person** →
   `approveAlternativeVerification()` writes a `manual_approved` attempt,
   advances the stage to `identity`, notifies the student.
4. The student's open screen continues automatically to final validation.

The alternative note (what students are told) is editable in
**Admin → Biometrics → Policy**.

---

## 9. Ghana Data Protection Act — pre-deployment checklist

A Data Protection Act (2012, Act 843) impact assessment must be completed
**before** biometric attendance is deployed for real students. At minimum:

- [ ] **Lawful basis & consent:** the consent notice is accurate, versioned,
      freely given, and as easy to withdraw as to give; refusal does not deny
      access to education (alternative path exists).
- [ ] **Data Protection Act registration** with the Data Protection
      Commission where required, and appointment of a responsible owner.
- [ ] **Purpose limitation:** facial templates used only for attendance
      identity verification — never advertising, profiling or tracking.
- [ ] **Storage limitation:** retention schedule (Section 5) implemented
      server-side with automated purge; documented deletion SLA.
- [ ] **Security of processing:** KMS encryption, access controls, audit
      logging, penetration test of the biometric endpoints.
- [ ] **Subject rights:** access, correction and deletion requests handled
      (the in-product delete is the fast path; a documented process covers
      everything else).
- [ ] **Transfers:** any cloud processing of templates occurs under a
      documented transfer basis; prefer in-country or contracted processors.
- [ ] **Vendor due diligence** if a biometric service is adopted (PAD
      certification claims, sub-processors, breach notification terms).
- [ ] **Breach response:** template leaks treated as personal-data breaches
      with statutory notification timelines.
- [ ] **Stakeholder notice:** students and staff are told what is collected,
      why, for how long, and how to object — before go-live, not after.

---

## 10. Test matrix (17 scenarios)

Run every scenario on **real devices** — at least one recent iPhone (Safari)
and one Android (Chrome) — before sign-off. Desktop is for development only.

| # | Scenario | Expected result |
|---|---|---|
| 1 | First-time enrolment, good lighting | Consent → capture → template stored → consent record v-current → notification |
| 2 | Enrolment with poor lighting | Quality gate blocks capture with "too dark/too bright" guidance; no template written |
| 3 | Enrolment with face out of frame | "No face detected" guidance; capture button disabled until ready |
| 4 | Re-enrol an enrolled student | Previous template replaced, audited as `face.enrol.update`, one template only |
| 5 | Decline consent at enrolment | Decline recorded, alternative path offered, camera never opened |
| 6 | Verify with the enrolled face + blink | Pass (score ≥ threshold), stage → identity, attempt `pass` audited |
| 7 | Verify without blinking (liveness on) | Fail with blink guidance; attempt `fail` audited; retries decrement |
| 8 | Verify with a different person's face | Fail (score below threshold), stage → failed, reason shown |
| 9 | Verify against a printed photo | Fail (no blink; static EAR) |
| 10 | Verify from a recorded video | **Documented residual risk** — may pass a blink check; confirm PAD control is in place before production |
| 11 | Three failed attempts | Lockout (`rate_limited`), stage → failed, assisted-check route offered |
| 12 | Request assisted check | Lecturer notified, waiting screen shown, attempt not consumed |
| 13 | Lecturer approves assisted check | `manual_approved` attempt, stage → identity, student's screen auto-advances |
| 14 | Full happy path | QR → ID → beacon → face → confirmation receipt (PDF download + share work) |
| 15 | Face layer switched off in policy | Face step disappears; QR + beacon still enforce; no camera access |
| 16 | Template deleted mid-attendance | Next verify demands re-registration (service error), assisted path available |
| 17 | Retention purge | Attempt rows older than policy removed; audit entry written; counts drop |

Also verify on every run: no template or frame ever appears in any
lecturer/admin view, export or download; the audit log contains every
enrolment, verification, approval, deletion and policy change.

---

## 11. Where the code lives

| Concern | File |
|---|---|
| Decision authority, stages, policy, retention | `src/services/biometrics.ts` |
| Three-layer checklist + record write enforcement | `src/services/attendance.ts` |
| Template encryption stand-in | `src/lib/biometricCrypto.ts` |
| Models, capture, quality, liveness | `src/components/face/faceEngine.ts` |
| Camera UI (enrol + verify) | `src/components/face/FaceScanner.tsx` |
| Consent notice | `src/components/face/FaceConsentNotice.tsx` |
| Student enrolment page | `src/features/student/FaceEnrolment.tsx` |
| Attendance flow (face phase) | `src/features/student/AttendPage.tsx` |
| Receipt / confirmation | `src/components/attendance/AttendanceReceipt.tsx` |
| Lecturer live stage columns | `src/features/lecturer/LiveSession.tsx` |
| Admin console | `src/features/admin/Biometrics.tsx` |
| Model weights (must ship) | `public/models/` |
