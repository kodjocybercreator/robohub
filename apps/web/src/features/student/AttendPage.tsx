import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import {
  BadgeCheck,
  Bluetooth,
  IdCard,
  Loader2,
  RefreshCw,
  ScanFace,
  ScanLine,
  WifiOff,
  XCircle,
} from 'lucide-react'
import { Logo } from '@/components/ui/Logo'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { Field, Input } from '@/components/ui/Form'
import { rpc } from '@/lib/api'
import { useStore } from '@/store/StoreProvider'
import { useToast } from '@/components/ui/Toast'
import {
  runVerification,
  type BleProbe,
  type VerificationCheck,
  type VerificationOutcome,
} from '@/services/attendance'
import {
  advanceCheckIn,
  checkInFor,
  declineFaceEnrolment,
  enrolFace,
  isFaceEnrolled,
  remainingAttempts,
  requestAlternativeVerification,
  verifyFace,
  type FaceDecision,
} from '@/services/biometrics'
import type { Actor } from '@/services/core'
import { resolveSessionToken } from '@/services/sessions'
import { matchesIndexNumber } from '@/data/roster'
import { FaceConsentNotice } from '@/components/face/FaceConsentNotice'
import type { ScannerEvidence, ScannerVerdict } from '@/components/face/FaceScanner'
import { LazyFaceScanner } from '@/components/face/LazyFaceScanner'
import { AttendanceReceipt } from '@/components/attendance/AttendanceReceipt'
import type { AttendanceRecord, AttendanceSession, Student } from '@/store/types'
import { formatTime } from '@/lib/format'
import { isFaceScanAvailable } from '@/lib/hardware'
import { cn } from '@/lib/cn'

/**
 * Attendance page opened by scanning a session QR code.
 *
 * Four phases, three independent verification layers:
 *
 *   1. Identity  — University ID (no PIN: the QR + beacon already scope the
 *                  request to one live session).
 *   2. Beacon    — classroom ESP32 BLE beacon (simulated in the web build).
 *   3. Face      — facial identity check through the biometrics service,
 *                  with first-time enrolment inline when no face is
 *                  registered yet, and a lecturer-assisted alternative.
 *                  Gated on the classroom ESP32 (`lib/hardware.ts`): until
 *                  that hardware is installed this phase renders "No ESP32
 *                  detected" and the check is reported as skipped.
 *   4. Confirm   — final validation, then the receipt.
 *
 * The service layer (`services/biometrics.ts`, `services/attendance.ts`)
 * makes every biometric decision — this screen only renders outcomes.
 */
type Phase = 'identity' | 'bluetooth' | 'face' | 'confirm' | 'success' | 'failed'

export default function AttendPage() {
  const { token = '' } = useParams()
  const { db, update, refresh } = useStore()
  const toast = useToast()

  const [session, setSession] = useState<AttendanceSession | null>(null)
  const [tokenError, setTokenError] = useState<string | null>(null)
  const [phase, setPhase] = useState<Phase>('identity')
  const [universityId, setUniversityId] = useState('')
  const [pin, setPin] = useState('')
  const [pinError, setPinError] = useState('')
  const [ble, setBle] = useState<BleProbe | null>(null)
  const [scanning, setScanning] = useState(false)
  const [record, setRecord] = useState<AttendanceRecord | null>(null)
  const [failure, setFailure] = useState<string>('')
  const [busy, setBusy] = useState(false)
  const [consentAccepted, setConsentAccepted] = useState(false)
  const [alternativeRequested, setAlternativeRequested] = useState(false)
  const [faceDecision, setFaceDecision] = useState<FaceDecision | null>(null)

  useEffect(() => {
    try {
      setSession(resolveSessionToken(db, token))
    } catch (err) {
      setTokenError(err instanceof Error ? err.message : 'This QR code is not valid.')
    }
  }, [db, token])

  const section = session ? db.sections.find((s) => s.id === session.courseSectionId) : undefined
  const course = section ? db.courses.find((c) => c.id === section.courseId) : undefined
  const classroom = session ? db.classrooms.find((c) => c.id === session.classroomId) : undefined
  const beacon = session ? db.beacons.find((b) => b.id === session.beaconId) : undefined

  const bio = db.settings.biometric
  /**
   * Face layer only runs when the institution enabled it AND the classroom
   * ESP32 is installed. Kept in one place so copy and routing agree.
   */
  const faceLayerActive = bio.enabled && isFaceScanAvailable()
  const student: Student | null = useMemo(
    () =>
      db.students.find(
        (x) => matchesIndexNumber(universityId, x.universityId),
      ) ?? null,
    [db.students, universityId],
  )
  const enrolled = student ? isFaceEnrolled(db, student.id) : false
  const checkIn = student && session ? checkInFor(db, session.id, student.id) : null
  const remaining = student && session ? remainingAttempts(db, session.id, student.id) : bio.maxAttemptsPerSession
  const waitingForLecturer =
    alternativeRequested || Boolean(checkIn?.alternativeRequestedAt)
  const faceDone = checkIn?.stage === 'identity' || checkIn?.stage === 'confirmed'

  /*
   * The checklist is produced by the service, which now verifies the PIN
   * asynchronously, so it is state rather than a synchronous memo.
   */
  const [outcome, setOutcome] = useState<VerificationOutcome | null>(null)
  useEffect(() => {
    if (!session || !universityId.trim()) {
      setOutcome(null)
      return
    }
    let cancelled = false
    void runVerification(db, { token, universityId, ble, pin }).then((next) => {
      if (!cancelled) setOutcome(next)
    })
    return () => {
      cancelled = true
    }
  }, [db, token, universityId, ble, pin, session])

  const checks: VerificationCheck[] = outcome?.checks ?? []
  const failedCheck = checks.find((c) => c.status === 'fail')
  const readyToConfirm = Boolean(outcome?.ok)

  const actor: Actor = useMemo(
    () => ({
      id: student?.userId ?? student?.id ?? 'guest',
      role: 'student',
      name: student?.fullName ?? 'Student check-in',
    }),
    [student],
  )

  /*
   * Lecturer approved the assisted check (or a previous attempt already
   * passed) — move straight to confirmation. The scanner never decides
   * this itself; the service wrote the stage.
   */
  useEffect(() => {
    if (phase !== 'face' || !session || !student) return
    const row = checkInFor(db, session.id, student.id)
    if (row && (row.stage === 'identity' || row.stage === 'confirmed')) setPhase('confirm')
  }, [phase, db, session, student])

  /* ---------------- Invalid token ---------------- */
  if (tokenError || !session) {
    return (
      <Shell>
        <div className="text-center">
          <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-danger-soft text-danger">
            <XCircle className="size-7" aria-hidden="true" />
          </div>
          <h1 className="mt-5 font-display text-2xl font-extrabold text-ink">
            This QR code can't be used
          </h1>
          <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-muted">
            {tokenError ?? 'Looking up the session…'}
          </p>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-muted">
            Codes expire regularly as a security measure. Ask your lecturer to display the
            current code and scan again.
          </p>
          <Link
            to="/support"
            className="mt-7 inline-block rounded-lg border border-line-strong bg-white px-5 py-3 text-sm font-semibold text-ink transition-colors hover:border-ink"
          >
            Visit help centre
          </Link>
        </div>
      </Shell>
    )
  }

  /* ---------------- Step 1: identity ---------------- */
  async function submitIdentity(e: React.FormEvent) {
    e.preventDefault()
    setPinError('')
    if (!universityId.trim()) return
    if (!pin.trim()) {
      setPinError('Enter the PIN that belongs to this University ID.')
      return
    }

    // Re-run against fresh state rather than the debounced checklist render.
    const fresh = await runVerification(db, { token, universityId, ble, pin })
    setOutcome(fresh)

    const credentialFail = fresh.checks.find((c) => c.id === 'credential' && c.status === 'fail')
    if (credentialFail) {
      setPinError(credentialFail.detail)
      return
    }

    if (fresh.checks.some((c) => c.status === 'fail' && ['identity', 'enrolment', 'duplicate', 'window', 'token'].includes(c.id))) {
      const reason = fresh.reason ?? 'We could not verify your details.'
      if (student) {
        try {
          update((d) =>
            advanceCheckIn(d, {
              sessionId: session!.id,
              studentId: student.id,
              stage: 'failed',
              reason,
            }),
          )
        } catch {
          /* stage row is a progress aid — never block the student on it */
        }
      }
      setPhase('failed')
      setFailure(reason)
      return
    }
    // QR layer passed: valid code + a recognised, eligible student.
    if (student) {
      try {
        update((d) =>
          advanceCheckIn(d, { sessionId: session!.id, studentId: student.id, stage: 'qr' }),
        )
      } catch {
        /* non-fatal */
      }
    }
    setPhase('bluetooth')
  }

  /* ---------------- Step 2: simulated BLE scan ---------------- */
  function scanBeacon() {
    if (!beacon) return
    setScanning(true)
    // Web preview: the native build performs a real BLE scan here. We
    // reproduce the same shape of result from the registered beacon state.
    window.setTimeout(() => {
      const detected = beacon.bleAdvertising
      const probe: BleProbe = detected
        ? {
            detected: true,
            deviceId: beacon.deviceId,
            rssi: -42 - Math.floor(Math.random() * 26),
            method: 'ble-simulated',
          }
        : { detected: false, deviceId: null, rssi: null, method: 'ble-simulated' }
      setBle(probe)
      setScanning(false)
      if (detected) {
        toast.success('Beacon detected', `${beacon.deviceId} answered the scan.`)
        if (student) {
          try {
            update((d) =>
              advanceCheckIn(d, {
                sessionId: session!.id,
                studentId: student.id,
                stage: 'beacon',
              }),
            )
          } catch {
            /* non-fatal */
          }
        }
      } else {
        toast.error('No beacon found', 'Bluetooth is on, but the room beacon is not advertising.')
      }
    }, 1400)
  }

  /**
   * Beacon layer done → open the face phase (or skip it if switched off).
   *
   * With no ESP32 the face phase still runs, but it renders the hardware
   * gate ("No ESP32 detected" + Continue to confirmation) instead of the
   * camera — so the flow never dead-ends on missing hardware.
   */
  function continueAfterBeacon() {
    if (bio.enabled && student) {
      try {
        update((d) =>
          advanceCheckIn(d, {
            sessionId: session!.id,
            studentId: student.id,
            stage: 'face_pending',
          }),
        )
      } catch {
        /* non-fatal */
      }
      setPhase('face')
    } else {
      setPhase('confirm')
    }
  }

  /* ---------------- Step 3: face ---------------- */

  /**
   * The scanner hands over captured evidence; the SERVICE decides whether
   * it matched. When no face is registered yet, enrolment and the first
   * verification happen in one consented, audited sequence.
   */
  async function handleFace(evidence: ScannerEvidence): Promise<ScannerVerdict> {
    if (!student || !session) return { ok: false, message: 'No student record found.' }
    try {
      const qualityScore = Math.round(
        evidence.quality.sharpness * 0.6 + evidence.quality.brightness * 0.4,
      )
      const decision = await update(async (d) => {
        if (!isFaceEnrolled(d, student.id)) {
          await enrolFace(
            d,
            {
              studentId: student.id,
              descriptor: evidence.descriptor,
              sampleCount: evidence.sampleCount,
              qualityScore,
            },
            actor,
          )
        }
        return verifyFace(d, {
          sessionId: session.id,
          studentId: student.id,
          descriptor: evidence.descriptor,
          liveness: evidence.liveness,
          actor,
        })
      })
      setFaceDecision(decision)
      if (decision.ok) {
        setPhase('confirm')
        return { ok: true, message: '' }
      }
      return { ok: false, message: decision.reason }
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'Face verification could not run.',
      }
    }
  }

  /** Student asks the lecturer to confirm their identity in person. */
  function requestAlternative() {
    if (!student || !session) return
    try {
      update((d) =>
        requestAlternativeVerification(
          d,
          { sessionId: session.id, studentId: student.id },
          actor,
        ),
      )
      setAlternativeRequested(true)
      toast.info(
        'Request sent to your lecturer',
        'Stay on this screen — you will continue as soon as they confirm your identity.',
      )
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'The request could not be sent.')
    }
  }

  /** Student declines biometric consent during attendance. */
  function declineConsent() {
    if (!student || !session) return
    try {
      update((d) => declineFaceEnrolment(d, { studentId: student.id }, actor))
      if (bio.alternativeAllowed) {
        requestAlternative()
      } else {
        setFailure(
          'Facial registration is required by your institution for attendance. Contact your administrator or lecturer.',
        )
        setPhase('failed')
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Your choice could not be recorded.')
    }
  }

  /* ---------------- Step 4: confirm ---------------- */
  async function confirm() {
    if (!readyToConfirm || !outcome) return
    setBusy(true)
    try {
      /*
       * Recorded by the server. It verifies the PIN against the stored verifier,
       * re-runs every gate on its own state and stamps the record with its clock;
       * this browser no longer holds a PIN hash at all.
       */
      const created = await rpc<AttendanceRecord>('attendance.record', {
        token,
        universityId,
        ble,
        ...(pin ? { pin } : {}),
      })
      await refresh()
      setRecord(created)
      setPhase('success')
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Attendance could not be recorded.'
      setFailure(message)
      if (student) {
        try {
          update((d) =>
            advanceCheckIn(d, {
              sessionId: session!.id,
              studentId: student.id,
              stage: 'failed',
              reason: message,
            }),
          )
        } catch {
          /* non-fatal */
        }
      }
      setPhase('failed')
    } finally {
      setBusy(false)
    }
  }

  /* ---------------- Success: receipt ---------------- */
  if (phase === 'success' && record) {
    const receiptStudent = db.students.find((s) => s.id === record.studentId) ?? student
    return (
      <Shell>
        <AttendanceReceipt record={record} student={receiptStudent} />
      </Shell>
    )
  }

  /* ---------------- Failed ---------------- */
  if (phase === 'failed') {
    return (
      <Shell>
        <div className="text-center" role="alert">
          <div className="mx-auto flex size-16 items-center justify-center rounded-full bg-danger text-white">
            <XCircle className="size-9" aria-hidden="true" />
          </div>
          <h1 className="mt-5 font-display text-3xl font-extrabold tracking-tight text-danger">
            Attendance Failed
          </h1>
          <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-muted">{failure}</p>

          {checks.length > 0 && (
            <ul className="mx-auto mt-5 max-w-md space-y-2 text-left">
              {checks.map((c) => (
                <li
                  key={c.id}
                  className={cn(
                    'rounded-lg border px-3.5 py-2.5 text-sm',
                    c.status === 'pass'
                      ? 'border-success/25 bg-success-soft text-success'
                      : c.status === 'fail'
                        ? 'border-danger/25 bg-danger-soft text-danger'
                        : 'border-line bg-cream-light text-muted',
                  )}
                >
                  <span className="font-semibold">{c.label}</span>
                  <span className="mt-0.5 block text-xs">{c.detail}</span>
                </li>
              ))}
            </ul>
          )}

          <p className="mx-auto mt-5 max-w-md text-xs leading-relaxed text-muted">
            Nothing was recorded. Your attendance is only stored after every check passes.
          </p>

          <div className="mt-7 flex flex-col justify-center gap-3 sm:flex-row">
            <Button
              onClick={() => {
                setPhase('identity')
                setBle(null)
                setPin('')
                setPinError('')
                setFailure('')
                setFaceDecision(null)
                setConsentAccepted(false)
                setAlternativeRequested(false)
              }}
              icon={<RefreshCw className="size-4" />}
            >
              Try again
            </Button>
            <Link
              to="/support"
              className="rounded-lg border border-line-strong bg-white px-5 py-3 text-sm font-semibold text-ink transition-colors hover:border-ink"
            >
              Get help
            </Link>
          </div>
        </div>
      </Shell>
    )
  }

  /* Steps — the face step disappears when the institution switched it off. */
  const steps = bio.enabled ? ['identity', 'bluetooth', 'face', 'confirm'] : ['identity', 'bluetooth', 'confirm']
  const stepLabels: Record<string, string> = {
    identity: 'Identity',
    bluetooth: 'Beacon',
    face: 'Face',
    confirm: 'Confirm',
  }

  /* ---------------- Main flow ---------------- */
  return (
    <Shell>
      {/* Session header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="brand">{course?.code}</Badge>
            <Badge tone={session.status === 'active' ? 'success' : 'warning'}>
              {session.status === 'active' ? 'Session live' : session.status}
            </Badge>
          </div>
          <h1 className="mt-3 font-display text-2xl font-extrabold tracking-tight text-ink">
            {course?.title}
          </h1>
          <p className="mt-1 text-sm text-muted">
            {section?.name} · {classroom?.code} · {classroom?.name}
          </p>
        </div>
        <div className="rounded-xl border border-line bg-cream px-3.5 py-2.5 text-right">
          <p className="text-[10px] font-bold uppercase tracking-wider text-muted">Closes at</p>
          <p className="font-display text-base font-extrabold tabular text-ink">
            {formatTime(session.endsAt)}
          </p>
        </div>
      </div>

      {/* Step indicator */}
      <ol className="mt-6 flex items-center gap-2" aria-label="Progress">
        {steps.map((step, i) => {
          const currentIdx = steps.indexOf(phase === 'success' ? 'confirm' : phase)
          const active = currentIdx === i
          const done = currentIdx > i
          return (
            <li key={step} className="flex flex-1 items-center gap-2">
              <span
                className={cn(
                  'flex size-7 shrink-0 items-center justify-center rounded-full text-[11px] font-bold',
                  active
                    ? 'bg-brand text-white'
                    : done
                      ? 'bg-success text-white'
                      : 'bg-ink/8 text-muted',
                )}
                aria-current={active ? 'step' : undefined}
              >
                {done ? '✓' : i + 1}
              </span>
              <span
                className={cn(
                  'hidden text-xs font-semibold uppercase tracking-wide sm:block',
                  active ? 'text-ink' : 'text-muted',
                )}
              >
                {stepLabels[step]}
              </span>
              {i < steps.length - 1 && <span className="h-px flex-1 bg-line" aria-hidden="true" />}
            </li>
          )
        })}
      </ol>

      <AnimatePresence mode="wait">
        {phase === 'identity' && (
          <motion.form
            key="identity"
            onSubmit={submitIdentity}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.25 }}
            className="mt-6"
            noValidate
          >
            <div className="rounded-xl border border-line bg-cream p-4">
              <p className="flex items-start gap-2.5 text-sm leading-relaxed text-muted">
                <IdCard className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden="true" />
                Enter your University ID and PIN. The PIN proves this account is yours —
                the QR code and classroom beacon only prove you are in the room.
              </p>
            </div>

            <div className="mt-5">
              <Field
                label="University ID"
                htmlFor="a-sid"
                required
                hint="Example: FCM.41.031.023.25"
              >
                <Input
                  id="a-sid"
                  value={universityId}
                  onChange={(e) => setUniversityId(e.target.value)}
                  placeholder="FCM.41.031.023.25"
                  autoComplete="username"
                  autoCapitalize="characters"
                  spellCheck={false}
                  required
                  autoFocus
                  className="h-13 text-base uppercase tracking-wide"
                />
              </Field>

              <div className="mt-4">
                <Field
                  label="PIN"
                  htmlFor="a-pin"
                  required
                  hint="The 4+ digit PIN you set when you activated your account"
                  error={pinError}
                >
                  <Input
                    id="a-pin"
                    type="password"
                    inputMode="numeric"
                    value={pin}
                    onChange={(e) => {
                      setPin(e.target.value.replace(/\D/g, '').slice(0, 12))
                      setPinError('')
                    }}
                    placeholder="••••"
                    autoComplete="current-password"
                    required
                    className="tabular tracking-[0.3em]"
                  />
                </Field>
              </div>
            </div>

            {/* A credential failure is already shown inline on the PIN field. */}
            {outcome && failedCheck && failedCheck.id !== 'credential' && (
              <div
                className="mt-4 rounded-lg border border-danger/25 bg-danger-soft px-4 py-3 text-sm font-medium text-danger"
                role="alert"
              >
                {failedCheck.detail}
              </div>
            )}

            <Button
              type="submit"
              size="lg"
              block
              className="mt-6"
              disabled={!universityId.trim() || !pin.trim()}
            >
              Continue
            </Button>
          </motion.form>
        )}

        {phase === 'bluetooth' && (
          <motion.div
            key="bluetooth"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.25 }}
            className="mt-6"
          >
            <div className="rounded-xl border border-line bg-cream p-4">
              <p className="flex items-start gap-2.5 text-sm leading-relaxed text-muted">
                <Bluetooth className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden="true" />
                Turn on Bluetooth if it is off, then scan for the beacon mounted in this
                classroom. Your phone must hear <strong className="text-ink">{beacon?.deviceId}</strong>{' '}
                before attendance can be confirmed.
              </p>
            </div>

            <div className="mt-5 flex flex-col items-center rounded-xl border border-line bg-paper px-4 py-8 text-center">
              <motion.div
                animate={scanning ? { scale: [1, 1.08, 1] } : undefined}
                transition={{ duration: 1, repeat: scanning ? Infinity : 0 }}
                className={cn(
                  'flex size-16 items-center justify-center rounded-2xl',
                  ble?.detected ? 'bg-success-soft text-success' : 'bg-brand-soft text-brand',
                )}
              >
                <ScanLine className="size-8" aria-hidden="true" />
              </motion.div>

              <p className="mt-4 font-display text-base font-bold text-ink">
                {scanning
                  ? 'Searching for classroom beacon…'
                  : ble?.detected
                    ? 'Beacon detected'
                    : ble
                      ? 'No beacon heard'
                      : 'Ready to scan'}
              </p>
              <p className="mt-1 text-sm text-muted">
                {ble?.detected
                  ? `${ble.deviceId} · ${ble.rssi} dBm`
                  : scanning
                    ? 'Keep Bluetooth on and stay in the room.'
                    : 'The scan takes about a second.'}
              </p>

              <div className="mt-5 flex flex-col gap-2 sm:flex-row">
                <Button
                  onClick={scanBeacon}
                  loading={scanning}
                  disabled={!beacon?.bleAdvertising}
                  icon={<Bluetooth className="size-4" />}
                >
                  {ble ? 'Scan again' : 'Scan for beacon'}
                </Button>
                <Button variant="ghost" onClick={() => setPhase('identity')}>
                  Change ID
                </Button>
              </div>

              {!beacon?.bleAdvertising && (
                <p className="mt-4 max-w-sm text-xs leading-relaxed text-danger">
                  This beacon is not advertising. Ask your lecturer to check the device before
                  you retry.
                </p>
              )}
            </div>

            <p className="mt-3 text-center text-[11px] leading-relaxed text-muted">
              Stay within range of the classroom beacon until the scan completes.
            </p>

            {ble?.detected && (
              <Button onClick={continueAfterBeacon} size="lg" block className="mt-5">
                {faceLayerActive ? 'Continue to face check' : 'Continue to confirmation'}
              </Button>
            )}
          </motion.div>
        )}

        {phase === 'face' && (
          <motion.div
            key="face"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.25 }}
            className="mt-6"
          >
            {!isFaceScanAvailable() ? (
              /*
               * Hardware gate FIRST: with no ESP32 there is no scan, so the
               * student must never be asked for biometric consent or shown a
               * camera. Skipped (not failed) — attendance continues.
               */
              <section
                role="status"
                className="mt-6 rounded-xl border border-line bg-paper p-6 text-center"
              >
                <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-cream text-muted">
                  <WifiOff className="size-7" aria-hidden="true" />
                </div>
                <h2 className="mt-4 flex items-center justify-center gap-2 font-display text-lg font-extrabold tracking-tight text-ink">
                  <ScanFace className="size-5 text-muted" aria-hidden="true" />
                  No ESP32 detected
                </h2>
                <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-muted">
                  Facial scanning is switched off until the classroom ESP32 device is
                  connected, so your face check is skipped for now. Your QR code, PIN and
                  classroom beacon checks still count.
                </p>
                <Button onClick={() => setPhase('confirm')} size="lg" block className="mt-5">
                  Continue to confirmation
                </Button>
              </section>
            ) : (
              <>
                <div className="rounded-xl border border-line bg-cream p-4">
                  <p className="flex items-start gap-2.5 text-sm leading-relaxed text-muted">
                    <ScanFace className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden="true" />
                    Final layer: your live face is compared against the identity registered to
                    your account. The camera opens automatically — nothing is recorded as
                    present until this passes and the checklist is confirmed.
                  </p>
                </div>

                {waitingForLecturer && !faceDone ? (
                  <div className="mt-5 flex flex-col items-center rounded-xl border border-line bg-paper px-4 py-8 text-center">
                    <div className="flex size-16 items-center justify-center rounded-2xl bg-brand-soft text-brand">
                      <Loader2 className="size-8 animate-spin" aria-hidden="true" />
                    </div>
                    <p className="mt-4 font-display text-base font-bold text-ink">
                      Waiting for your lecturer
                    </p>
                    <p className="mx-auto mt-1 max-w-sm text-sm leading-relaxed text-muted">
                      Your assisted identity check request was sent. Your lecturer confirms your
                      identity in person, then this screen continues automatically.
                    </p>
                    <p className="mt-4 rounded-lg bg-cream px-3.5 py-2.5 text-xs font-medium text-ink">
                      Stay on this screen — do not close the page.
                    </p>
                  </div>
                ) : !consentAccepted && !enrolled ? (
                  <section className="mt-5 rounded-xl border border-line bg-paper p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h2 className="font-display text-lg font-extrabold tracking-tight text-ink">
                          REGISTER YOUR FACE
                        </h2>
                        <p className="mt-1 text-sm text-muted">
                          First-time step — register your face and verify it in one flow.
                        </p>
                      </div>
                      <Badge tone="brand">Consent v{bio.consentVersion}</Badge>
                    </div>

                    <div className="mt-4">
                      <FaceConsentNotice
                        consentVersion={bio.consentVersion}
                        onAccept={() => setConsentAccepted(true)}
                        onDecline={declineConsent}
                        declineLabel="I cannot or do not wish to use face verification"
                      />
                    </div>
                  </section>
                ) : (
                  <div className="mt-5">
                    <LazyFaceScanner
                      mode={enrolled ? 'verify' : 'enrol'}
                      onSubmit={handleFace}
                      requireLiveness={bio.livenessRequired}
                      hint={
                        !enrolled
                          ? 'You are registering your face now — the same capture also completes this session’s identity check.'
                          : remaining < bio.maxAttemptsPerSession
                            ? `${remaining} attempt${remaining === 1 ? '' : 's'} left in this session. After that, ask your lecturer for an assisted check.`
                            : `Up to ${bio.maxAttemptsPerSession} attempts per session (threshold ${bio.minSimilarity}%).`
                      }
                      onAlternative={
                        bio.alternativeAllowed && !waitingForLecturer
                          ? requestAlternative
                          : undefined
                      }
                      alternativeLabel="Request a lecturer-assisted check instead"
                      onCancel={() => setPhase('bluetooth')}
                    />
                    {faceDecision && !faceDecision.ok && faceDecision.remaining === 0 && (
                      <p className="mt-3 rounded-lg border border-danger/25 bg-danger-soft px-3.5 py-2.5 text-center text-sm font-medium text-danger">
                        No attempts left in this session. Ask your lecturer to confirm your
                        identity in person.
                      </p>
                    )}
                  </div>
                )}

                <p className="mt-3 text-center text-[11px] leading-relaxed text-muted">
                  {enrolled
                    ? 'Your facial template is encrypted and used only to verify you.'
                    : 'Your face becomes an encrypted template — not a photograph. You can delete it any time from your profile.'}
                </p>
              </>
            )}
          </motion.div>
        )}

        {phase === 'confirm' && (
          <motion.div
            key="confirm"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.25 }}
            className="mt-6"
          >
            <h2 className="font-display text-base font-bold text-ink">Verification checklist</h2>
            <p className="mt-1 text-sm text-muted">
              Every check must pass before your attendance is stored.
            </p>

            <ul className="mt-4 space-y-2">
              {checks.map((c, i) => (
                <motion.li
                  key={c.id}
                  initial={{ opacity: 0, x: -8 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: i * 0.05, duration: 0.25 }}
                  className={cn(
                    'flex items-start gap-3 rounded-lg border px-3.5 py-3',
                    c.status === 'pass'
                      ? 'border-success/25 bg-success-soft'
                      : c.status === 'fail'
                        ? 'border-danger/25 bg-danger-soft'
                        : 'border-warning/30 bg-warning-soft',
                  )}
                >
                  <span
                    className={cn(
                      'mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white',
                      c.status === 'pass'
                        ? 'bg-success'
                        : c.status === 'fail'
                          ? 'bg-danger'
                          : 'bg-warning',
                    )}
                    aria-hidden="true"
                  >
                    {c.status === 'pass' ? '✓' : c.status === 'fail' ? '✕' : '…'}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-ink">{c.label}</span>
                    <span className="mt-0.5 block text-xs leading-relaxed text-muted">
                      {c.detail}
                    </span>
                  </span>
                </motion.li>
              ))}
            </ul>

            <Button
              onClick={confirm}
              loading={busy}
              size="lg"
              block
              className="mt-6"
              disabled={!readyToConfirm}
              icon={<BadgeCheck className="size-5" />}
            >
              Mark me present
            </Button>

            {!readyToConfirm && (
              <p className="mt-3 text-center text-xs text-muted">
                Resolve the outstanding check above to continue.
              </p>
            )}

            <button
              type="button"
              onClick={() => {
                setPhase(faceLayerActive ? 'face' : 'bluetooth')
                setBle(null)
              }}
              className="mt-4 block w-full text-center text-sm font-semibold text-brand hover:text-brand-deep"
            >
              {faceLayerActive ? 'Re-do the face check' : 'Re-scan the beacon'}
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </Shell>
  )
}

/** Centred public shell used by the attendance flow. */
function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-ink">
      <div
        className="absolute inset-0"
        aria-hidden="true"
        style={{
          backgroundImage:
            'radial-gradient(circle at 20% 10%, rgba(198,40,40,0.28), transparent 45%), radial-gradient(circle at 85% 80%, rgba(153,27,27,0.25), transparent 45%)',
        }}
      />
      <header className="relative z-10 flex h-20 items-center px-5 sm:px-8">
        <Link to="/" aria-label="ROBOHUB home">
          <Logo variant="dark" size="sm" />
        </Link>
      </header>

      <main className="relative z-10 mx-auto -mt-10 w-full max-w-2xl px-4 pb-16 sm:px-6">
        <div className="rounded-2xl border border-white/10 bg-paper p-5 shadow-pop sm:p-7">
          {children}
        </div>
        <p className="mt-6 text-center text-xs text-cream/50">
          ROBOHUB Attendance System · Scan. Verify. Attend.
        </p>
      </main>
    </div>
  )
}
