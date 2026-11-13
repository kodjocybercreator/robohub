import { useState } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import {
  BadgeCheck,
  QrCode,
  Radio,
  ScanFace,
  Share2,
  FileDown,
} from 'lucide-react'
import { Avatar } from '@/components/ui/Feedback'
import { Button } from '@/components/ui/Button'
import { downloadAttendanceReceipt, type AttendanceReceiptFields } from '@/lib/export'
import { copyText, formatDate, formatDateTime, formatTime } from '@/lib/format'
import { useToast } from '@/components/ui/Toast'
import { useStore } from '@/store/StoreProvider'
import { cn } from '@/lib/cn'
import type { AttendanceRecord, Student } from '@/store/types'

/**
 * Attendance confirmation / receipt screen shown after all three
 * verification layers pass (QR → beacon → face → final validation).
 *
 * Cream page section, white card, green confirmation, profile circle,
 * receipt rows, three green badges, then the download/share/dashboard
 * actions. The PDF is produced by `downloadAttendanceReceipt` using the
 * same letterhead as every other export.
 */
export function AttendanceReceipt({
  record,
  student,
}: {
  record: AttendanceRecord
  student: Student | null
}) {
  const { db } = useStore()
  const toast = useToast()
  const [photoFailed, setPhotoFailed] = useState(false)
  const [savingPdf, setSavingPdf] = useState(false)

  const session = db.sessions.find((s) => s.id === record.session_id)
  const section = db.sections.find((s) => s.id === record.courseSectionId)
  const course = section ? db.courses.find((c) => c.id === section.courseId) : undefined
  const classroom = session ? db.classrooms.find((c) => c.id === session.classroomId) : undefined
  const lecturer = section ? db.lecturers.find((l) => l.id === section.lecturerId) : undefined
  const settings = db.settings.biometric

  const name = student?.fullName ?? 'Student'
  const universityId = student?.universityId ?? '—'
  const programme = student?.programme ?? '—'

  const faceMethod: AttendanceReceiptFields['faceMethod'] = !settings.enabled
    ? 'not-required'
    : record.faceVerification?.method === 'alternative'
      ? 'alternative'
      : 'face'

  const fields: AttendanceReceiptFields = {
    studentName: name,
    universityId,
    programme,
    course: `${course?.code ?? ''} ${course?.title ?? ''}`.trim(),
    section: section?.name ?? '—',
    lecturer: lecturer?.fullName ?? '—',
    classroom: `${classroom?.code ?? ''} ${classroom?.name ?? ''}`.trim() || '—',
    sessionDate: formatDate(record.recordedAt),
    checkInTime: `${formatTime(record.recordedAt)} (${formatDateTime(record.recordedAt)})`,
    reference: record.reference,
    verificationMethod: `${record.verificationMethod} · ${record.beaconDeviceId}${
      record.rssi !== null ? ` · ${record.rssi} dBm` : ''
    }`,
    faceMethod,
  }

  async function saveReceipt() {
    setSavingPdf(true)
    try {
      await downloadAttendanceReceipt(
        fields,
        db.settings.institutionName || 'ROBOHUB Attendance System',
      )
      toast.success('Receipt downloaded', 'Check your downloads folder.')
    } catch {
      toast.error('Could not build the PDF', 'Please try again.')
    } finally {
      setSavingPdf(false)
    }
  }

  async function share() {
    const text = `Attendance confirmed — ${fields.course} (${fields.section}) at ${fields.checkInTime}. Reference ${fields.reference}.`
    try {
      if (navigator.share) {
        await navigator.share({ title: 'ROBOHUB attendance receipt', text })
        return
      }
    } catch {
      /* user dismissed the share sheet — fall through to clipboard */
    }
    const ok = await copyText(text)
    if (ok) toast.success('Receipt summary copied', 'Paste it wherever you need.')
    else toast.error('Could not share', 'Copying to the clipboard was blocked by the browser.')
  }

  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
      className="rounded-2xl bg-cream p-4 sm:p-6"
      role="status"
      aria-live="polite"
    >
      <div className="rounded-xl border border-line bg-paper p-5 sm:p-7">
        {/* -------- confirmation header -------- */}
        <div className="text-center">
          <motion.div
            initial={{ scale: 0.4, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ delay: 0.15, type: 'spring', stiffness: 260, damping: 18 }}
            className="mx-auto flex size-16 items-center justify-center rounded-full bg-success text-white shadow-[0_10px_30px_-10px_rgba(21,127,61,0.7)]"
          >
            <BadgeCheck className="size-9" aria-hidden="true" />
          </motion.div>
          <h1 className="mt-4 font-display text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">
            ATTENDANCE RECORDED!
          </h1>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-muted">
            Your identity, classroom beacon and face checks all passed. Keep this receipt for
            your records.
          </p>
        </div>

        {/* -------- profile circle + headline rows -------- */}
        <div className="mt-6 flex items-center gap-4 rounded-xl border border-line bg-cream-light p-4">
          <span className="relative block size-16 shrink-0 overflow-hidden rounded-full ring-2 ring-success/60">
            {student?.photoUrl && !photoFailed ? (
              <img
                src={student.photoUrl}
                alt=""
                onError={() => setPhotoFailed(true)}
                className="size-full object-cover"
              />
            ) : (
              <Avatar name={name} className="size-16 text-lg" />
            )}
          </span>
          <div className="min-w-0">
            <p className="truncate font-display text-base font-extrabold text-ink">{name}</p>
            <p className="truncate text-sm font-semibold tabular text-brand">{universityId}</p>
            <p className="truncate text-xs text-muted">{programme}</p>
          </div>
        </div>

        {/* -------- receipt rows -------- */}
        <dl className="mt-4 divide-y divide-line overflow-hidden rounded-xl border border-line bg-paper text-left">
          <Row label="Course" value={fields.course} />
          <Row label="Class" value={`${fields.section} · ${fields.classroom}`} />
          <Row label="Lecturer" value={fields.lecturer} />
          <Row label="Session date" value={fields.sessionDate} />
          <Row label="Check-in time" value={fields.checkInTime} />
          <Row label="Verification" value={fields.verificationMethod} mono />
          <Row label="Identity check" value={identityLabel(faceMethod)} />
          <Row label="Reference number" value={record.reference} mono highlight />
        </dl>

        {/* -------- three green badges -------- */}
        <ul className="mt-4 grid gap-2 sm:grid-cols-3">
          <GreenBadge icon={<QrCode className="size-4" />} label="QR Verified" />
          <GreenBadge icon={<Radio className="size-4" />} label="Beacon Verified" />
          <GreenBadge
            icon={<ScanFace className="size-4" />}
            label={faceMethod === 'alternative' ? 'Identity Verified (assisted)' : 'Face Verified'}
          />
        </ul>

        <p className="mt-4 text-center text-xs leading-relaxed text-muted">
          This reference number links your presence to this session and appears in your
          attendance history. Facial verification adds a strong identity check but is not
          foolproof.
        </p>

        {/* -------- actions -------- */}
        <div className="mt-5 grid gap-2 sm:grid-cols-2">
          <Button
            onClick={saveReceipt}
            loading={savingPdf}
            icon={<FileDown className="size-4" />}
          >
            Download PDF receipt
          </Button>
          <Button variant="outline" onClick={share} icon={<Share2 className="size-4" />}>
            Share receipt
          </Button>
          <Link
            to="/student"
            className="rounded-lg bg-ink px-5 py-3 text-center text-sm font-semibold text-white transition-colors hover:bg-charcoal"
          >
            Open my dashboard
          </Link>
          <Link
            to="/student/history"
            className="rounded-lg border border-line-strong bg-white px-5 py-3 text-center text-sm font-semibold text-ink transition-colors hover:border-ink"
          >
            View attendance history
          </Link>
        </div>
      </div>
    </motion.section>
  )
}

function identityLabel(method: AttendanceReceiptFields['faceMethod']): string {
  if (method === 'face') return 'Face verified against your registered template'
  if (method === 'alternative') return 'Assisted identity check approved by your lecturer'
  return 'Not required by institution policy'
}

function Row({
  label,
  value,
  mono,
  highlight,
}: {
  label: string
  value: string
  mono?: boolean
  highlight?: boolean
}) {
  return (
    <div className="flex items-baseline justify-between gap-4 px-4 py-3">
      <dt className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</dt>
      <dd
        className={cn(
          'text-right text-sm font-semibold text-ink',
          mono && 'tabular break-all',
          highlight && 'text-brand',
        )}
      >
        {value}
      </dd>
    </div>
  )
}

function GreenBadge({ icon, label }: { icon: React.ReactNode; label: string }) {
  return (
    <li className="flex items-center justify-center gap-2 rounded-lg bg-success px-3 py-2.5 text-center text-xs font-bold text-white">
      <span aria-hidden="true">{icon}</span>
      {label}
    </li>
  )
}
