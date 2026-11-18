import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import {
  CalendarClock,
  CircleSlash,
  ScanFace,
  ShieldCheck,
  Trash2,
  UserCheck,
} from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Card, CardBody, CardHeader } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { Modal } from '@/components/ui/Modal'
import { FaceConsentNotice } from '@/components/face/FaceConsentNotice'
import type { ScannerEvidence, ScannerVerdict } from '@/components/face/FaceScanner'
import { FaceScanBlocked, LazyFaceScanner } from '@/components/face/LazyFaceScanner'
import { useAuth, useCurrentUser } from '@/store/AuthProvider'
import { useStore } from '@/store/StoreProvider'
import { useToast } from '@/components/ui/Toast'
import {
  declineFaceEnrolment,
  deleteFaceTemplate,
  enrolFace,
  faceEnrolmentFor,
  isFaceEnrolled,
} from '@/services/biometrics'
import type { Actor } from '@/services/core'
import { formatDateTime } from '@/lib/format'
import { isFaceScanAvailable } from '@/lib/hardware'

/**
 * REGISTER YOUR FACE — the student's one-time facial enrolment surface.
 *
 * Consent first, camera second. The captured descriptor is handed straight
 * to the biometrics service, which owns the template; this screen only ever
 * shows status, consent and retention information — never template data.
 */
export default function FaceEnrolment() {
  const { session } = useAuth()
  const { student } = useCurrentUser()
  const { db, update } = useStore()
  const toast = useToast()

  const [scanning, setScanning] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)

  const settings = db.settings.biometric
  const enrolment = student ? faceEnrolmentFor(db, student.id) : null
  const enrolled = student ? isFaceEnrolled(db, student.id) : false
  /**
   * The camera can only open when the classroom ESP32 is installed. With it
   * missing this page shows the "No ESP32 detected" notice and never enters
   * the consent → scan path, so no biometric data is collected.
   */
  const scanAvailable = isFaceScanAvailable()

  const actor: Actor = useMemo(
    () => ({
      id: session?.userId ?? student?.id ?? 'unknown',
      role: session?.role ?? 'student',
      name: session?.displayName ?? student?.fullName ?? 'Student',
    }),
    [session, student],
  )

  if (!student) {
    return (
      <Card>
        <CardBody>
          <p className="text-sm text-muted">No student record is linked to this account.</p>
        </CardBody>
      </Card>
    )
  }

  const statusBadge = enrolled ? (
    <Badge tone="success">Face registered</Badge>
  ) : enrolment?.status === 'revoked' ? (
    <Badge tone="neutral">Template deleted</Badge>
  ) : enrolment?.consent.declinedAt ? (
    <Badge tone="warning">Declined — assisted checks only</Badge>
  ) : (
    <Badge tone="neutral">Not registered</Badge>
  )

  async function submitEnrolment(evidence: ScannerEvidence): Promise<ScannerVerdict> {
    if (!student) return { ok: false, message: 'No student record found.' }
    // Defence in depth: the UI is gated, but nothing may write a template
    // while the classroom ESP32 is missing.
    if (!isFaceScanAvailable()) {
      return { ok: false, message: 'No ESP32 detected — facial registration is unavailable.' }
    }
    try {
      const qualityScore = Math.round(
        evidence.quality.sharpness * 0.6 + evidence.quality.brightness * 0.4,
      )
      await update((d) =>
        enrolFace(
          d,
          {
            studentId: student.id,
            descriptor: evidence.descriptor,
            sampleCount: evidence.sampleCount,
            qualityScore,
          },
          actor,
        ),
      )
      setScanning(false)
      toast.success(
        'Face registered',
        'Your biometric template is stored and will be used to verify you at attendance.',
      )
      return { ok: true, message: 'Registered.' }
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'Registration could not be completed.',
      }
    }
  }

  function decline() {
    try {
      update((d) => declineFaceEnrolment(d, { studentId: student!.id }, actor))
      setScanning(false)
      toast.info(
        'Facial enrolment declined',
        'You can still mark attendance through a lecturer-assisted identity check.',
      )
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not record your choice.')
    }
  }

  function removeTemplate() {
    setDeleting(true)
    try {
      update((d) => deleteFaceTemplate(d, { studentId: student!.id }, actor))
      toast.success('Template deleted', 'Your facial template has been securely removed.')
      setScanning(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not delete your template.')
    } finally {
      setDeleting(false)
      setConfirmDelete(false)
    }
  }

  /* ---------------- page ---------------- */

  return (
    <div className="space-y-6">
      {/* Status header */}
      <Card>
        <CardHeader
          title="Facial identity status"
          description="One verified account holds exactly one enrolled face."
          actions={
            <div className="flex flex-wrap items-center gap-2">
              {statusBadge}
            </div>
          }
        />
        <CardBody>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat
              label="Enrolment"
              value={enrolled ? 'Complete' : 'Pending'}
              icon={<UserCheck className="size-4" />}
            />
            <Stat
              label="Consent"
              value={
                enrolment?.consent.granted
                  ? `v${enrolment.consent.version}`
                  : enrolment?.consent.declinedAt
                    ? 'Declined'
                    : 'Not given'
              }
              icon={<ShieldCheck className="size-4" />}
            />
            <Stat
              label="Registered on"
              value={enrolment?.enrolledAt ? formatDateTime(enrolment.enrolledAt) : '—'}
              icon={<CalendarClock className="size-4" />}
            />
            <Stat
              label="Samples kept"
              value={enrolled ? `${enrolment?.sampleCount ?? 0} of 8` : '—'}
              icon={<ScanFace className="size-4" />}
            />
          </div>

          {enrolled && (
            <p className="mt-4 rounded-lg bg-success-soft px-3.5 py-2.5 text-sm leading-relaxed text-success">
              {scanAvailable
                ? 'Your face is registered. During attendance the camera opens automatically after the classroom beacon check and compares your live face against this template.'
                : 'Your face is registered. Facial scanning is paused until the classroom ESP32 device is connected — attendance currently relies on the QR code, PIN and beacon checks.'}
            </p>
          )}
        </CardBody>
      </Card>

      {/* Registration / scanner */}
      {!settings.enabled ? (
        <Card>
          <CardBody className="text-center">
            <CircleSlash className="mx-auto size-8 text-muted" aria-hidden="true" />
            <h2 className="mt-3 font-display text-lg font-extrabold text-ink">
              Facial verification is switched off
            </h2>
            <p className="mx-auto mt-2 max-w-lg text-sm leading-relaxed text-muted">
              The administrator has disabled face verification for this institution, so no facial
              data is collected. Attendance uses the QR code and classroom beacon checks.
            </p>
          </CardBody>
        </Card>
      ) : !scanAvailable ? (
        /*
         * Hardware gate before the consent step: accepting consent would
         * otherwise lead straight into a scan that cannot happen.
         */
        <div>
          <FaceScanBlocked />
          <p className="mt-3 text-center text-xs leading-relaxed text-muted">
            Registration and re-capture unlock automatically once the device is connected.
            Nothing is captured or stored before then, and your attendance keeps working
            through the QR code, PIN and classroom beacon checks.
          </p>
        </div>
      ) : scanning ? (
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
          <LazyFaceScanner
            mode="enrol"
            onSubmit={submitEnrolment}
            onAlternative={decline}
            alternativeLabel="I cannot or do not wish to use face verification"
            onCancel={() => setScanning(false)}
            hint={
              enrolled
                ? 'Capturing replaces your previous template through the same consented, audited process.'
                : undefined
            }
          />
        </motion.div>
      ) : (
        <section className="rounded-xl border border-line bg-paper p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="font-display text-xl font-extrabold tracking-tight text-ink">
                REGISTER YOUR FACE
              </h1>
              <p className="mt-1 text-sm text-muted">
                {enrolled
                  ? 'Your face is already registered. You can re-capture it if your appearance or lighting setup has changed.'
                  : 'A one-time, consented step that unlocks face verification at attendance.'}
              </p>
            </div>
            <Badge tone="brand">Consent v{settings.consentVersion}</Badge>
          </div>

          <div className="mt-4">
            <FaceConsentNotice
              consentVersion={settings.consentVersion}
              onAccept={() => {
                // Explicit hardware check at the entry point to the camera.
                if (isFaceScanAvailable()) setScanning(true)
              }}
              onDecline={enrolled ? undefined : decline}
            />
          </div>

          {enrolled && (
            <div className="mt-4 flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => setScanning(true)} icon={<ScanFace className="size-4" />}>
                Update my face
              </Button>
              <Button
                variant="ghost"
                onClick={() => setConfirmDelete(true)}
                icon={<Trash2 className="size-4" />}
              >
                Delete my template
              </Button>
            </div>
          )}
        </section>
      )}

      {/* Privacy & control */}
      <Card>
        <CardHeader
          title={
            <span className="flex items-center gap-2">
              <ShieldCheck className="size-5 text-brand" aria-hidden="true" />
              Your biometric data, your control
            </span>
          }
          description="What is stored, why, and how long for."
        />
        <CardBody>
          <dl className="divide-y divide-line">
            <Row label="Stored" value="An encrypted 128-point face template — not a photograph." />
            <Row
              label="Used for"
              value="Comparing your live face when you mark attendance. Nothing else."
            />
            <Row
              label="Attempt retention"
              value={`${settings.retentionDays} days for verification attempt logs, then purged automatically.`}
            />
            <Row
              label="Who can see it"
              value="Nobody directly. Lecturers and administrators only ever see pass/fail status."
            />
            <Row
              label="Alternative"
              value={settings.alternativeAllowed ? settings.alternativeNote : 'Not available'}
            />
          </dl>

          <div className="mt-4 flex flex-wrap gap-2">
            {enrolled && (
              <Button
                variant="outline"
                onClick={() => setConfirmDelete(true)}
                icon={<Trash2 className="size-4" />}
              >
                Delete my template
              </Button>
            )}
            <Link
              to="/support"
              className="rounded-lg border border-line-strong bg-white px-4 py-2.5 text-sm font-semibold text-ink transition-colors hover:border-ink"
            >
              Request my data
            </Link>
          </div>
        </CardBody>
      </Card>

      {/* Delete confirmation */}
      <Modal
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Delete your facial template?"
        description="Your enrolled face is removed immediately. You will need to register again to use face verification, and your attendance history is unaffected."
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
              Keep it
            </Button>
            <Button
              variant="danger"
              loading={deleting}
              onClick={removeTemplate}
              icon={<Trash2 className="size-4" />}
            >
              Delete permanently
            </Button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-muted">
          Deletion is recorded in the audit log. Until you register again, attendance will ask your
          lecturer for an assisted identity check.
        </p>
      </Modal>
    </div>
  )
}

function Stat({ label, value, icon }: { label: string; value: string; icon: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-line bg-cream px-3.5 py-3">
      <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-muted">
        <span className="text-brand">{icon}</span>
        {label}
      </p>
      <p className="mt-1 truncate font-display text-sm font-extrabold text-ink">{value}</p>
    </div>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5 py-3 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6">
      <dt className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</dt>
      <dd className="text-sm leading-relaxed text-ink sm:max-w-lg sm:text-right">{value}</dd>
    </div>
  )
}
