import { useEffect, useMemo, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { motion } from 'framer-motion'
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  Pause,
  PlayCircle,
  Plus,
  Radio,
  ScanFace,
  Share2,
  ShieldCheck,
  Square,
  UserCheck,
} from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Card, CardBody, CardHeader } from '@/components/ui/Card'
import { Badge, StatusBadge } from '@/components/ui/Badge'
import { DataTable, type Column } from '@/components/ui/Table'
import { EmptyState, StatCard } from '@/components/ui/Feedback'
import { Modal } from '@/components/ui/Modal'
import { QrCard } from '@/components/attendance/QrCard'
import { useAuth } from '@/store/AuthProvider'
import { useStore } from '@/store/StoreProvider'
import { useToast } from '@/components/ui/Toast'
import { classView } from '@/services/classes'
import { extendSession, rotateQrToken, setSessionStatus } from '@/services/sessions'
import { recordAttendance } from '@/services/attendance'
import {
  advanceCheckIn,
  approveAlternativeVerification,
  biometricSettings,
} from '@/services/biometrics'
import type { CheckInStage } from '@/store/types'
import { type Actor } from '@/services/core'
import { attendanceUrl, sessionMessage, whatsappShare } from '@/lib/links'
import { copyText, formatCountdown, formatDateTime, formatTime } from '@/lib/format'
import { isFaceScanAvailable } from '@/lib/hardware'
import { cn } from '@/lib/cn'

/**
 * Stage badges shown in the live table — the exact labels from the spec,
 * each with a word, a glyph and a tone (never colour alone).
 */
const STAGE_BADGES: Record<
  CheckInStage,
  { label: string; tone: 'neutral' | 'info' | 'warning' | 'success' | 'danger'; dot: string }
> = {
  waiting: { label: 'Waiting', tone: 'neutral', dot: '○' },
  qr: { label: 'QR Verified', tone: 'info', dot: '◇' },
  beacon: { label: 'Beacon Verified', tone: 'info', dot: '◆' },
  face_pending: { label: 'Face Verification Pending', tone: 'warning', dot: '◐' },
  identity: { label: 'Identity Verified', tone: 'success', dot: '●' },
  confirmed: { label: 'Attendance Confirmed', tone: 'success', dot: '✓' },
  failed: { label: 'Verification Failed', tone: 'danger', dot: '✕' },
}

function StageBadge({ stage }: { stage: CheckInStage }) {
  const cfg = STAGE_BADGES[stage]
  // With no ESP32 the face layer is skipped, so a face_pending row is not
  // "pending a camera" — say what actually happens.
  const label =
    stage === 'face_pending' && !isFaceScanAvailable() ? 'Face Check Skipped' : cfg.label
  return (
    <Badge tone={cfg.tone} icon={<span aria-hidden="true">{cfg.dot}</span>}>
      {label}
    </Badge>
  )
}

const STAGE_RANK: Record<CheckInStage, number> = {
  waiting: 0,
  qr: 1,
  beacon: 2,
  face_pending: 3,
  identity: 4,
  confirmed: 5,
  failed: -1,
}

interface LiveRow {
  studentId: string
  name: string
  universityId: string
  /** Check-in stage for this session, or null before anything happened. */
  stage: CheckInStage | null
  /** QR + enrolment layer passed. */
  qrDone: boolean
  /** Beacon layer passed. */
  beaconDone: boolean
  /** Face layer state for the face column. */
  face: 'waiting' | 'pending' | 'verified' | 'assisted' | 'failed' | 'not-required'
  /** Lecturer-assisted check requested and awaiting approval. */
  alternativeRequested: boolean
  attemptCount: number
  confirmedAt?: string
  recordedAt?: string
  reference?: string
  rssi?: number | null
  hasRecord: boolean
}

/** Stage shown in the Status column — a confirmed record always wins. */
function rowStage(r: LiveRow): CheckInStage {
  if (r.hasRecord) return 'confirmed'
  return r.stage ?? 'waiting'
}

function stageRank(r: LiveRow): number {
  return STAGE_RANK[rowStage(r)]
}

function faceRank(f: LiveRow['face']): number {
  const order: Record<LiveRow['face'], number> = {
    'not-required': 0,
    waiting: 1,
    failed: 2,
    pending: 3,
    assisted: 4,
    verified: 5,
  }
  return order[f]
}

/** Face column badge — word + glyph + tone, attempts shown when spent. */
function FaceBadge({ face, attempts }: { face: LiveRow['face']; attempts: number }) {
  switch (face) {
    case 'verified':
      return (
        <Badge tone="success" icon={<span aria-hidden="true">✓</span>}>
          Verified
        </Badge>
      )
    case 'assisted':
      return (
        <Badge tone="success" icon={<span aria-hidden="true">✓</span>}>
          Assisted
        </Badge>
      )
    case 'pending':
      return (
        <Badge tone="warning" icon={<span aria-hidden="true">◐</span>}>
          {attempts > 0 ? `${attempts} failed` : 'Pending'}
        </Badge>
      )
    case 'failed':
      return (
        <Badge tone="danger" icon={<span aria-hidden="true">✕</span>}>
          Failed
        </Badge>
      )
    case 'not-required':
      return (
        <Badge tone="neutral" icon={<span aria-hidden="true">—</span>}>
          Not required
        </Badge>
      )
    default:
      return (
        <Badge tone="neutral" icon={<span aria-hidden="true">○</span>}>
          Waiting
        </Badge>
      )
  }
}

export default function LiveSession() {
  const location = useLocation()
  const { session } = useAuth()
  const { db, update } = useStore()
  const toast = useToast()

  const [now, setNow] = useState(Date.now())
  const [extendOpen, setExtendOpen] = useState(false)
  const [extra, setExtra] = useState(10)

  const actor: Actor = {
    id: session?.userId ?? 'unknown',
    role: session?.role ?? 'lecturer',
    name: session?.displayName ?? 'Lecturer',
  }

  const requestedId = (location.state as { sessionId?: string } | null)?.sessionId

  const live = useMemo(() => {
    const mine = db.sessions.filter(
      (s) =>
        (s.status === 'active' || s.status === 'paused') &&
        (!session?.lecturerId || s.lecturerId === session.lecturerId),
    )
    if (requestedId) return mine.find((s) => s.id === requestedId) ?? mine[0] ?? null
    return mine[0] ?? null
  }, [db, session, requestedId])

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [])

  const section = live ? db.sections.find((s) => s.id === live.courseSectionId) : undefined
  const view = useMemo(() => (section ? classView(db, section) : null), [db, section])
  const course = view?.course
  const classroom = live ? db.classrooms.find((c) => c.id === live.classroomId) : undefined
  const beacon = live ? db.beacons.find((b) => b.id === live.beaconId) : undefined

  const bio = biometricSettings(db)

  const rows: LiveRow[] = useMemo(() => {
    if (!live) return []
    const out: LiveRow[] = []
    for (const e of db.enrolments) {
      if (e.courseSectionId !== live.courseSectionId || e.status !== 'enrolled') continue
      const student = db.students.find((s) => s.id === e.studentId)
      if (!student) continue

      const record = db.records.find(
        (r) => r.session_id === live.id && r.studentId === student.id && r.status === 'present',
      )
      const checkIn = db.checkIns.find(
        (r) => r.sessionId === live.id && r.studentId === student.id,
      )
      const stage: CheckInStage | null = checkIn?.stage ?? null
      const rank = stage ? STAGE_RANK[stage] : -1
      const assisted = record?.faceVerification?.method === 'alternative'

      let face: LiveRow['face'] = 'waiting'
      if (stage === 'identity' || stage === 'confirmed') {
        face = assisted ? 'assisted' : 'verified'
      } else if (stage === 'face_pending') {
        face = 'pending'
      } else if (stage === 'failed') {
        face = 'failed'
      } else if (record) {
        // Record written before the biometrics layer existed.
        face = record.faceVerification?.method === 'alternative'
          ? 'assisted'
          : record.faceVerification
            ? 'verified'
            : 'not-required'
      }

      out.push({
        studentId: student.id,
        name: student.fullName,
        universityId: student.universityId,
        stage,
        qrDone: rank >= STAGE_RANK.qr || Boolean(record),
        beaconDone: rank >= STAGE_RANK.beacon || Boolean(record),
        face,
        alternativeRequested: Boolean(checkIn?.alternativeRequestedAt),
        attemptCount: checkIn?.attemptCount ?? 0,
        confirmedAt: checkIn?.confirmedAt ?? record?.recordedAt,
        recordedAt: record?.recordedAt,
        reference: record?.reference,
        rssi: record?.rssi ?? null,
        hasRecord: Boolean(record),
      })
    }
    return out.sort((a, b) => {
      // Furthest along first, then failures, then alphabetical.
      const rankOf = (r: LiveRow) => (r.hasRecord ? STAGE_RANK.confirmed : r.stage ? STAGE_RANK[r.stage] : 0)
      const ra = rankOf(a)
      const rb = rankOf(b)
      if (ra !== rb) return rb - ra
      return a.name.localeCompare(b.name)
    })
  }, [db, live, bio.enabled])

  const presentCount = rows.filter((r) => r.hasRecord).length
  const fullyVerified = rows.filter(
    (r) => r.hasRecord || r.stage === 'confirmed' || r.stage === 'identity',
  ).length
  const rate = rows.length ? Math.round((presentCount / rows.length) * 100) : 0
  const pendingAlternatives = rows.filter((r) => r.alternativeRequested).length

  function guard(fn: () => void, okTitle?: string, okBody?: string) {
    try {
      fn()
      if (okTitle) toast.success(okTitle, okBody)
    } catch (err) {
      toast.error('Action failed', err instanceof Error ? err.message : 'Unexpected error.')
    }
  }

  function togglePause() {
    if (!live) return
    const next = live.status === 'paused' ? 'active' : 'paused'
    guard(
      () => update((d) => setSessionStatus(d, live.id, next, actor)),
      next === 'paused' ? 'Session paused' : 'Session resumed',
      next === 'paused' ? 'No new attendance will be accepted.' : 'Students can check in again.',
    )
  }

  function endSession() {
    if (!live) return
    if (!window.confirm('End this session? Students will no longer be able to check in.')) return
    guard(
      () => update((d) => setSessionStatus(d, live.id, 'ended', actor)),
      'Session ended',
      `${presentCount} of ${rows.length} students attended.`,
    )
  }

  function rotate() {
    if (!live) return
    guard(
      () => update((d) => rotateQrToken(d, live.id, actor)),
      'QR code rotated',
      'The previous code no longer works.',
    )
  }

  function extend() {
    if (!live) return
    guard(
      () => update((d) => extendSession(d, live.id, extra, actor)),
      'Session extended',
      `Added ${extra} minutes.`,
    )
    setExtendOpen(false)
  }

  function simulateCheckIn() {
    if (!live) return
    const candidate = rows.find(
      (r) => !r.hasRecord && r.stage !== 'identity' && r.stage !== 'confirmed',
    )
    if (!candidate) return toast.info('Everyone already checked in', 'No students remain to check in.')
    if (!bio.alternativeAllowed) {
      return toast.info(
        isFaceScanAvailable() ? 'Face check required' : 'Assisted check unavailable',
        isFaceScanAvailable()
          ? 'Alternative verification is switched off — the student must scan their own face.'
          : 'Alternative verification is switched off. No ESP32 is connected either, so the student can confirm their own check-in from the attendance page — no face scan is needed.',
      )
    }
    guard(
      () => {
        update((d) => {
          // Walk the same stage machine the student flow writes.
          advanceCheckIn(d, {
            sessionId: live!.id,
            studentId: candidate.studentId,
            stage: 'qr',
          })
          advanceCheckIn(d, {
            sessionId: live!.id,
            studentId: candidate.studentId,
            stage: 'beacon',
          })
          advanceCheckIn(d, {
            sessionId: live!.id,
            studentId: candidate.studentId,
            stage: 'face_pending',
          })
          // This lecturer is physically present — an assisted identity check
          // is exactly what this demo button stands in for.
          approveAlternativeVerification(
            d,
            { sessionId: live!.id, studentId: candidate.studentId },
            actor,
          )
          return recordAttendance(
            d,
            {
              token: live!.qrToken,
              universityId: candidate.universityId,
              ble: {
                detected: beacon?.bleAdvertising ?? false,
                deviceId: beacon?.deviceId ?? null,
                rssi: -48 - Math.floor(Math.random() * 18),
                method: 'ble-simulated',
              },
            },
            { id: candidate.studentId, role: 'student', name: candidate.name },
          )
        })
      },
      `${candidate.name} checked in`,
      'Recorded through an assisted identity check — the live table has been updated.',
    )
  }

  /** Lecturer confirms a student's identity in person (assisted check). */
  function approve(r: LiveRow) {
    if (!live) return
    guard(
      () => {
        update((d) =>
          approveAlternativeVerification(
            d,
            { sessionId: live.id, studentId: r.studentId },
            actor,
          ),
        )
      },
      'Identity confirmed',
      `${r.name} can now complete their check-in.`,
    )
  }

  async function copyLink() {
    if (!live) return
    const ok = await copyText(attendanceUrl(live.qrToken))
    if (ok) toast.success('Attendance link copied', 'Students can open it directly.')
    else toast.error('Could not copy')
  }

  /* ---------------- No live session ---------------- */
  if (!live || !view || !section) {
    return (
      <div className="mx-auto max-w-2xl">
        <Card>
          <CardBody>
            <EmptyState
              icon={<Radio className="size-7" />}
              title="No attendance session is running"
              description="Start a session to generate a QR code and watch students arrive in real time."
              action={<Button to="/lecturer/start" icon={<PlayCircle className="size-4" />}>Start attendance</Button>}
            />
          </CardBody>
        </Card>
      </div>
    )
  }

  const msLeft = new Date(live.endsAt).getTime() - now

  const columns: Column<LiveRow>[] = [
    {
      key: 'id',
      header: 'Student ID',
      sortValue: (r) => r.universityId,
      render: (r) => (
        <span className="tabular text-xs font-semibold text-ink">{r.universityId}</span>
      ),
    },
    {
      key: 'name',
      header: 'Name',
      sortValue: (r) => r.name,
      render: (r) => (
        <span className="font-semibold text-ink">{r.name}</span>
      ),
    },
    {
      key: 'enrolment',
      header: 'Enrolment',
      sortValue: (r) => (r.qrDone ? 1 : 0),
      render: (r) =>
        r.qrDone ? (
          <Badge tone="success" icon={<span aria-hidden="true">✓</span>}>
            Verified
          </Badge>
        ) : (
          <Badge tone="neutral" icon={<span aria-hidden="true">○</span>}>
            Waiting
          </Badge>
        ),
    },
    {
      key: 'beacon',
      header: 'Beacon',
      sortValue: (r) => (r.beaconDone ? 1 : 0),
      render: (r) =>
        r.beaconDone ? (
          <Badge tone="success" icon={<span aria-hidden="true">✓</span>}>
            Verified
          </Badge>
        ) : (
          <Badge tone="neutral" icon={<span aria-hidden="true">○</span>}>
            Waiting
          </Badge>
        ),
    },
    {
      key: 'face',
      header: 'Face',
      sortValue: (r) => faceRank(r.face),
      render: (r) => (
        <div className="flex flex-col items-start gap-1.5">
          <FaceBadge face={r.face} attempts={r.attemptCount} />
          {r.alternativeRequested && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => approve(r)}
              title="Confirm this student's identity in person"
              icon={<UserCheck className="size-3.5" />}
            >
              Approve assisted check
            </Button>
          )}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      sortValue: (r) => stageRank(r),
      render: (r) => <StageBadge stage={rowStage(r)} />,
    },
    {
      key: 'time',
      header: 'Confirmation',
      sortValue: (r) => r.confirmedAt ?? '',
      render: (r) =>
        r.confirmedAt || r.recordedAt ? (
          <div>
            <p className="tabular text-sm font-semibold text-ink">
              {formatTime(r.confirmedAt ?? r.recordedAt)}
            </p>
            {r.reference && (
              <p className="tabular text-[11px] text-muted">{r.reference}</p>
            )}
          </div>
        ) : (
          <span className="text-muted">—</span>
        ),
    },
  ]

  const shareText = sessionMessage(
    `${course?.code ?? ''} ${section.name}`,
    classroom?.code ?? 'the room',
    formatTime(live.endsAt),
    attendanceUrl(live.qrToken),
  )

  return (
    <div className="space-y-6">
      {/* Live header */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
        className="flex flex-col gap-4 rounded-2xl border border-line bg-paper px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="flex items-center gap-3">
          <span
            className={cn(
              'relative flex size-10 items-center justify-center rounded-xl text-white',
              live.status === 'active' ? 'bg-success' : 'bg-warning',
            )}
          >
            <Radio className="size-5" aria-hidden="true" />
            {live.status === 'active' && (
              <span className="absolute inset-0 animate-ping rounded-xl bg-success/40" aria-hidden="true" />
            )}
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-display text-base font-extrabold text-ink">
                {course?.code} {section.name}
              </p>
              <StatusBadge status={live.status} />
            </div>
            <p className="text-sm text-muted">
              {classroom?.code} · {beacon?.deviceId} · closes {formatTime(live.endsAt)}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-lg bg-ink px-3 py-2 font-display text-sm font-extrabold tabular text-white">
            {formatCountdown(msLeft)}
          </span>
          <Button size="sm" variant="outline" onClick={() => setExtendOpen(true)} icon={<Plus className="size-4" />}>
            Extend
          </Button>
          <Button size="sm" variant="outline" onClick={togglePause} icon={live.status === 'paused' ? <PlayCircle className="size-4" /> : <Pause className="size-4" />}>
            {live.status === 'paused' ? 'Resume' : 'Pause'}
          </Button>
          <Button size="sm" variant="danger" onClick={endSession} icon={<Square className="size-4" />}>
            End
          </Button>
        </div>
      </motion.div>

      {live.status === 'paused' && (
        <div className="rounded-xl border border-warning/30 bg-warning-soft px-4 py-3 text-sm font-medium text-warning">
          Attendance is paused. Students who scan now will be told to wait.
        </div>
      )}

      {/* Stats */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard label="Present" value={presentCount} icon={<CheckCircle2 className="size-5" />} tone="success" hint={`of ${rows.length} enrolled`} />
        <StatCard label="Attendance" value={rate} suffix="%" icon={<UserCheck className="size-5" />} tone={rate >= 75 ? 'success' : 'warning'} />
        <StatCard
          label="Fully verified"
          value={fullyVerified}
          icon={<ShieldCheck className="size-5" />}
          tone="success"
          hint="Identity check passed"
        />
        <StatCard
          label="Not yet arrived"
          value={rows.filter((r) => r.stage === null || r.stage === 'waiting').length}
          icon={<Radio className="size-5" />}
        />
        <StatCard
          label="Verification failed"
          value={rows.filter((r) => r.stage === 'failed').length}
          icon={<Square className="size-5" />}
          tone="warning"
          hint="In this session"
        />
      </div>

      {pendingAlternatives > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning/30 bg-warning-soft px-4 py-3 text-sm font-medium text-warning">
          <span>
            {pendingAlternatives} student{pendingAlternatives === 1 ? '' : 's'} asked for a
            staff-assisted identity check. Confirm them in person from the Face column below.
          </span>
          <ScanFace className="size-5 shrink-0" aria-hidden="true" />
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[320px_1fr] xl:grid-cols-[360px_1fr]">
        {/* QR panel */}
        <div className="space-y-4">
          <QrCard session={live} value={attendanceUrl(live.qrToken)} onRotate={rotate} />

          <Card>
            <CardHeader title="Share with students" description="For anyone who cannot scan the screen" />
            <CardBody className="space-y-2">
              <Button variant="outline" size="sm" block onClick={copyLink} icon={<Copy className="size-4" />}>
                Copy attendance link
              </Button>
              <Button
                href={whatsappShare(shareText)}
                target="_blank"
                rel="noreferrer noopener"
                variant="outline"
                size="sm"
                block
                icon={<Share2 className="size-4" />}
              >
                Send on WhatsApp
              </Button>
              <Button
                to={`/attend/${live.qrToken}`}
                variant="ghost"
                size="sm"
                block
                icon={<ExternalLink className="size-4" />}
              >
                Preview the student screen
              </Button>
            </CardBody>
          </Card>
        </div>

        {/* Live table */}
        <Card className="overflow-hidden">
          <CardHeader
            title="Live attendance"
            description="Updates as students confirm their presence"
            actions={
              <Button
                size="sm"
                variant="outline"
                onClick={simulateCheckIn}
                disabled={rows.every((r) => r.hasRecord)}
                title={
                  rows.every((r) => r.hasRecord)
                    ? 'Everyone in this session already has an attendance record'
                    : 'Confirms the next student in person and records it through the same verification path'
                }
                icon={<UserCheck className="size-4" />}
              >
                Assisted check-in
              </Button>
            }
          />
          <div className="h-2 w-full bg-line" aria-hidden="true">
            <motion.div
              className="h-2 bg-success"
              initial={false}
              animate={{ width: `${rate}%` }}
              transition={{ type: 'spring', stiffness: 180, damping: 26 }}
            />
          </div>
          <DataTable
            columns={columns}
            rows={rows}
            getRowId={(r) => r.studentId}
            caption={`Live attendance for ${course?.code ?? ''} ${section.name}`}
            empty={
              <EmptyState
                icon={<Radio className="size-7" />}
                title="Nobody is enrolled yet"
                description="Share an enrolment link so students can register for this class."
                action={
                  <Button to="/lecturer/enrolments" variant="outline">
                    Manage enrolment
                  </Button>
                }
              />
            }
          />
          <p className="border-t border-line bg-cream-light px-4 py-2.5 text-[11px] text-muted">
            Last updated {formatDateTime(new Date(now).toISOString())} · session started{' '}
            {formatDateTime(live.startsAt)}
          </p>
        </Card>
      </div>

      {/* Extension modal */}
      <Modal
        open={extendOpen}
        onClose={() => setExtendOpen(false)}
        title="Extend session"
        description="Add time before the session closes."
        footer={
          <>
            <Button variant="ghost" onClick={() => setExtendOpen(false)}>
              Cancel
            </Button>
            <Button onClick={extend} disabled={extra < 1}>
              Add {extra} minutes
            </Button>
          </>
        }
      >
        <div className="flex flex-wrap gap-2">
          {[5, 10, 15, 30].map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setExtra(m)}
              className={cn(
                'rounded-lg border px-4 py-2 text-sm font-semibold transition-colors',
                extra === m ? 'border-brand bg-brand-soft text-brand' : 'border-line bg-white text-ink hover:border-ink',
              )}
            >
              +{m} min
            </button>
          ))}
        </div>
        <p className="mt-4 text-xs text-muted">
          The QR code keeps rotating on its own schedule — extending the session does not
          lengthen the code's lifetime.
        </p>
      </Modal>
    </div>
  )
}
