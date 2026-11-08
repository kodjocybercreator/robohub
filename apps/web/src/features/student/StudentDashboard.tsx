import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import {
  ArrowRight,
  CalendarClock,
  ClipboardList,
  ExternalLink,
  History,
  QrCode,
  Radio,
} from 'lucide-react'
import { Card, CardBody, CardHeader } from '@/components/ui/Card'
import { StatCard, EmptyState } from '@/components/ui/Feedback'
import { Badge, StatusBadge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { useAuth, useCurrentUser } from '@/store/AuthProvider'
import { useStore } from '@/store/StoreProvider'
import { studentClassViews } from '@/services/classes'
import {
  formatDateTime,
  formatPercent,
  formatTime,
  DAY_NAMES,
} from '@/lib/format'

const ease = [0.22, 1, 0.36, 1] as const

export default function StudentDashboard() {
  const { session } = useAuth()
  const { student } = useCurrentUser()
  const { db } = useStore()

  const studentId = session?.studentId ?? ''
  const classes = useMemo(
    () => (studentId ? studentClassViews(db, studentId) : []),
    [db, studentId],
  )
  const enrolled = classes.filter((c) => c.enrolment.status === 'enrolled')
  const pending = classes.filter((c) => c.enrolment.status === 'pending')

  const myRecords = useMemo(
    () =>
      db.records
        .filter((r) => r.studentId === studentId && r.status === 'present')
        .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt)),
    [db, studentId],
  )

  const overall = useMemo(() => {
    let attended = 0
    let possible = 0
    for (const c of enrolled) {
      attended += c.attended
      possible += c.totalSessions
    }
    return { attended, possible, rate: possible ? Math.round((attended / possible) * 100) : 0 }
  }, [enrolled])

  // A live session in one of this student's classes.
  const live = useMemo(() => {
    const sectionIds = enrolled.map((c) => c.section.id)
    return (
      db.sessions.find(
        (s) =>
          (s.status === 'active' || s.status === 'paused') &&
          sectionIds.includes(s.courseSectionId),
      ) ?? null
    )
  }, [db, enrolled])

  const liveClass = live ? enrolled.find((c) => c.section.id === live.courseSectionId) : null

  const nextClass = useMemo(() => {
    const upcoming = enrolled
      .map((c) => ({ c, at: c.section.schedule.length ? nextSlot(c.section.schedule) : null }))
      .filter((x) => x.at)
      .sort((a, b) => a.at!.localeCompare(b.at!))
    return upcoming[0] ?? null
  }, [enrolled])

  return (
    <div className="space-y-6">
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, ease }}
        className="flex flex-wrap items-end justify-between gap-4"
      >
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-brand">
            {db.settings.institutionName || 'ROBOHUB Attendance'}
          </p>
          <h2 className="mt-1.5 font-display text-2xl font-extrabold tracking-tight text-ink">
            Hello, {student?.fullName ?? session?.displayName}
          </h2>
          <p className="mt-1 text-sm text-muted">
            {student?.universityId} · {student?.programme} · Level {student?.level}
          </p>
        </div>
        <div className="flex gap-2">
          <Link to="/student/join">
            <Button variant="outline" icon={<ClipboardList className="size-4" />}>
              Join a class
            </Button>
          </Link>
          <Link to="/student/history">
            <Button variant="ghost" icon={<History className="size-4" />}>
              History
            </Button>
          </Link>
        </div>
      </motion.div>

      {/* Live attendance alert */}
      {live && liveClass && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.06, ease }}
          className="flex flex-col gap-4 rounded-2xl border border-success/30 bg-success-soft px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-3">
            <span className="relative mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl bg-success text-white">
              <Radio className="size-5" aria-hidden="true" />
              <span className="absolute inset-0 animate-ping rounded-xl bg-success/40" aria-hidden="true" />
            </span>
            <div>
              <p className="font-display text-base font-bold text-ink">Attendance is open now</p>
              <p className="text-sm text-muted">
                {liveClass.course.code} {liveClass.section.name} · closes {formatTime(live.endsAt)}
              </p>
            </div>
          </div>
          <Link to={`/attend/${live.qrToken}`}>
            <Button icon={<QrCode className="size-4" />}>Open attendance page</Button>
          </Link>
        </motion.div>
      )}

      {/* Stats */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Enrolled classes" value={enrolled.length} icon={<ClipboardList className="size-5" />} tone="brand" hint={pending.length ? `${pending.length} awaiting approval` : 'All approved'} />
        <StatCard label="Overall attendance" value={overall.rate} suffix="%" icon={<CalendarClock className="size-5" />} tone={overall.rate >= 75 ? 'success' : 'warning'} hint="Keep it above 75%" />
        <StatCard label="Sessions attended" value={overall.attended} icon={<History className="size-5" />} hint={`of ${overall.possible} run`} />
        <StatCard label="Confirmed records" value={myRecords.length} icon={<QrCode className="size-5" />} tone="success" hint="With reference numbers" />
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        {/* Next class */}
        <Card>
          <CardHeader title="Next class" description="Based on your timetable" />
          <CardBody>
            {nextClass ? (
              <div className="space-y-4">
                <div>
                  <p className="font-display text-lg font-extrabold text-ink">{nextClass.c.course.code}</p>
                  <p className="text-sm text-muted">
                    {nextClass.c.course.title} · {nextClass.c.section.name}
                  </p>
                </div>
                <dl className="space-y-2.5 text-sm">
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted">When</dt>
                    <dd className="text-right font-semibold text-ink">{formatDateTime(nextClass.at)}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted">Room</dt>
                    <dd className="font-semibold text-ink">{nextClass.c.classroom.code}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted">Lecturer</dt>
                    <dd className="text-right font-semibold text-ink">{nextClass.c.lecturer.fullName}</dd>
                  </div>
                </dl>
                <div className="rounded-lg bg-cream px-3.5 py-3 text-xs leading-relaxed text-muted">
                  Turn on Bluetooth before class. On the day, scan the QR code shown by your
                  lecturer and confirm with your University ID.
                </div>
              </div>
            ) : (
              <EmptyState
                icon={<CalendarClock className="size-6" />}
                title="No upcoming classes"
                description="Your timetable has no scheduled slots in the next seven days."
                action={
                  <Link to="/student/join" className="text-sm font-semibold text-brand">
                    Join another class
                  </Link>
                }
              />
            )}
          </CardBody>
        </Card>

        {/* Class list */}
        <Card className="lg:col-span-2">
          <CardHeader
            title="My classes"
            description="Attendance for each class this semester"
            actions={
              <Link to="/student/classes" className="text-sm font-semibold text-brand hover:text-brand-deep">
                View all
              </Link>
            }
          />
          <CardBody className="space-y-3">
            {enrolled.length === 0 && (
              <EmptyState
                icon={<ClipboardList className="size-7" />}
                title="You are not enrolled in any class yet"
                description="Ask your lecturer for the class enrolment link, or paste it in Join a Class."
                action={
                  <Link to="/student/join">
                    <Button>Join a class</Button>
                  </Link>
                }
              />
            )}
            {enrolled.slice(0, 4).map((c, i) => (
              <motion.div
                key={c.section.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.05, duration: 0.35, ease }}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-cream-light px-4 py-3.5"
              >
                <div className="min-w-0">
                  <p className="font-display text-sm font-bold text-ink">
                    {c.course.code} · {c.section.name}
                  </p>
                  <p className="mt-0.5 truncate text-xs text-muted">
                    {c.lecturer.fullName} · {c.classroom.code} ·{' '}
                    {c.section.schedule
                      .map((s) => `${DAY_NAMES[s.day].slice(0, 3)} ${s.startTime}`)
                      .join(', ')}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-xs tabular text-muted">
                    {c.attended}/{c.totalSessions}
                  </span>
                  <span
                    className={`font-display text-sm font-extrabold tabular ${
                      c.attendanceRate >= 75 ? 'text-success' : c.attendanceRate >= 50 ? 'text-warning' : 'text-danger'
                    }`}
                  >
                    {formatPercent(c.attendanceRate)}
                  </span>
                </div>
              </motion.div>
            ))}
          </CardBody>
        </Card>
      </div>

      {/* Recent confirmations */}
      <Card>
        <CardHeader
          title="Recent attendance"
          description="Confirmed sessions with their reference numbers"
          actions={
            <Link to="/student/history" className="inline-flex items-center gap-1 text-sm font-semibold text-brand hover:text-brand-deep">
              Full history <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          }
        />
        <CardBody className="space-y-3">
          {myRecords.length === 0 ? (
            <EmptyState
              icon={<QrCode className="size-7" />}
              title="No attendance confirmed yet"
              description="Once you scan a session QR code and your beacon check passes, the record appears here."
            />
          ) : (
            myRecords.slice(0, 5).map((r) => {
              const section = db.sections.find((s) => s.id === r.courseSectionId)
              const course = section ? db.courses.find((c) => c.id === section.courseId) : null
              return (
                <div
                  key={r.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line px-4 py-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-ink">
                      {course?.code} {section?.name}
                    </p>
                    <p className="text-xs text-muted">{formatDateTime(r.recordedAt)}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="tabular text-xs font-semibold text-ink">{r.reference}</span>
                    <StatusBadge status={r.status} />
                  </div>
                </div>
              )
            })
          )}
        </CardBody>
      </Card>

      {/* Help strip */}
      <div className="flex flex-col gap-3 rounded-2xl border border-line bg-paper px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <QrCode className="mt-0.5 size-5 shrink-0 text-brand" aria-hidden="true" />
          <div>
            <p className="text-sm font-semibold text-ink">Bluetooth trouble or beacon not found?</p>
            <p className="text-sm text-muted">The help centre walks through every common cause.</p>
          </div>
        </div>
        <Link to="/support">
          <Button variant="outline" size="sm" iconRight={<ExternalLink className="size-4" />}>
            Open help centre
          </Button>
        </Link>
      </div>

      {pending.length > 0 && (
        <div className="rounded-xl border border-warning/30 bg-warning-soft px-4 py-3 text-sm text-warning">
          {pending.length} enrolment request{pending.length === 1 ? ' is' : 's are'} waiting for
          lecturer approval: {pending.map((c) => `${c.course.code} ${c.section.name}`).join(', ')}.
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="neutral">Status: active</Badge>
        <Badge tone="brand">{db.settings.institutionName || 'Institution pending setup'}</Badge>
      </div>
    </div>
  )
}

/** Next occurrence of any slot in a weekly schedule (ISO string). */
function nextSlot(schedule: Array<{ day: number; startTime: string }>): string | null {
  const now = new Date()
  let best: Date | null = null

  for (const slot of schedule) {
    for (let offset = 0; offset < 8; offset++) {
      const d = new Date(now)
      d.setHours(0, 0, 0, 0)
      d.setDate(d.getDate() + offset)
      const dayDiff = (slot.day - d.getDay() + 7) % 7
      d.setDate(d.getDate() + dayDiff)
      const [h, m] = slot.startTime.split(':').map(Number)
      d.setHours(h, m, 0, 0)
      if (d.getTime() <= now.getTime()) continue
      if (!best || d.getTime() < best.getTime()) best = d
      break
    }
  }

  return best ? best.toISOString() : null
}
