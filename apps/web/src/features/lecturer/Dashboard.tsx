import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import {
  ArrowRight,
  CalendarClock,
  ListChecks,
  PlayCircle,
  Radio,
  Users,
} from 'lucide-react'
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { Card, CardBody, CardHeader } from '@/components/ui/Card'
import { StatCard, EmptyState, Avatar } from '@/components/ui/Feedback'
import { Badge, StatusBadge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { useAuth, useCurrentUser } from '@/store/AuthProvider'
import { useStore } from '@/store/StoreProvider'
import { classViewsForLecturer } from '@/services/classes'
import { DAY_NAMES, formatDate, formatDateTime, formatPercent, formatTime } from '@/lib/format'

const ease = [0.22, 1, 0.36, 1] as const

/** Weekly attendance across every class the signed-in lecturer teaches. */
function useTrend(sectionIds: string[]) {
  const { db } = useStore()
  return useMemo(() => {
    const now = Date.now()
    const points: Array<{ label: string; value: number }> = []

    for (let w = 5; w >= 0; w--) {
      const end = now - w * 7 * 86_400_000
      const start = end - 7 * 86_400_000
      const sessions = db.sessions.filter((s) => {
        if (!sectionIds.includes(s.courseSectionId)) return false
        const t = new Date(s.startsAt).getTime()
        return t >= start && t < end
      })

      let possible = 0
      let present = 0
      for (const s of sessions) {
        possible += db.enrolments.filter(
          (e) => e.courseSectionId === s.courseSectionId && e.status === 'enrolled',
        ).length
        present += db.records.filter(
          (r) => r.session_id === s.id && r.status === 'present',
        ).length
      }

      points.push({
        label: new Date(end).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }),
        value: possible ? Math.round((present / possible) * 100) : 0,
      })
    }
    return points
  }, [db, sectionIds])
}

export default function Dashboard() {
  const { session } = useAuth()
  const { lecturer } = useCurrentUser()
  const { db } = useStore()

  const lecturerId = session?.lecturerId ?? ''
  const classes = useMemo(
    () => (lecturerId ? classViewsForLecturer(db, lecturerId) : []),
    [db, lecturerId],
  )
  const sectionIds = useMemo(() => classes.map((c) => c.section.id), [classes])
  const trend = useTrend(sectionIds)

  const liveSession = useMemo(
    () =>
      db.sessions.find(
        (s) =>
          (s.status === 'active' || s.status === 'paused') &&
          sectionIds.includes(s.courseSectionId),
      ) ?? null,
    [db, sectionIds],
  )

  const stats = useMemo(() => {
    const enrolled = classes.reduce((n, c) => n + c.enrolledCount, 0)
    const pending = classes.reduce((n, c) => n + c.pendingCount, 0)
    const sessions = db.sessions.filter((s) => sectionIds.includes(s.courseSectionId))
    const past = sessions.filter((s) => s.status === 'ended')
    let possible = 0
    let present = 0
    for (const s of past) {
      possible += classes.find((c) => c.section.id === s.courseSectionId)?.enrolledCount ?? 0
      present += db.records.filter((r) => r.session_id === s.id && r.status === 'present').length
    }
    return {
      enrolled,
      pending,
      sessionCount: past.length,
      rate: possible ? Math.round((present / possible) * 100) : 0,
    }
  }, [classes, db, sectionIds])

  const nextClass = useMemo(() => {
    const upcoming = classes
      .map((c) => ({ view: c, at: c.nextClassAt }))
      .filter((x) => x.at && new Date(x.at).getTime() > Date.now())
      .sort((a, b) => a.at!.localeCompare(b.at!))
    return upcoming[0] ?? null
  }, [classes])

  const recentSessions = useMemo(
    () =>
      db.sessions
        .filter((s) => sectionIds.includes(s.courseSectionId))
        .sort((a, b) => b.startsAt.localeCompare(a.startsAt))
        .slice(0, 5),
    [db, sectionIds],
  )

  if (!lecturerId) {
    return (
      <EmptyState
        icon={<Users className="size-7" />}
        title="No lecturer profile linked to this account"
        description="Administrator accounts manage the platform. Ask an administrator to assign you a lecturer profile so classes and sessions appear here."
        action={
          <Link to="/admin" className="rounded-lg bg-ink px-5 py-3 text-sm font-semibold text-white">
            Open admin dashboard
          </Link>
        }
      />
    )
  }

  return (
    <div className="space-y-6">
      {/* Welcome */}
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
            Welcome back, {lecturer?.fullName ?? session?.displayName}
          </h2>
          <p className="mt-1 text-sm text-muted">
            {lecturer?.department} · {classes.length} class{classes.length === 1 ? '' : 'es'} this semester
          </p>
        </div>

        <Link to="/lecturer/start">
          <Button icon={<PlayCircle className="size-4" />} size="lg">
            Start attendance
          </Button>
        </Link>
      </motion.div>

      {/* Live session banner */}
      {liveSession && (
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
              <p className="font-display text-base font-bold text-ink">Attendance session in progress</p>
              <p className="text-sm text-muted">
                {classLabel(liveSession.courseSectionId)} · ends {formatTime(liveSession.endsAt)}
              </p>
            </div>
          </div>
          <Link to="/lecturer/live">
            <Button variant="dark" size="sm" iconRight={<ArrowRight className="size-4" />}>
              Open live view
            </Button>
          </Link>
        </motion.div>
      )}

      {/* Stats */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Students enrolled"
          value={stats.enrolled}
          icon={<Users className="size-5" />}
          tone="brand"
          hint={`Across ${classes.length} class${classes.length === 1 ? '' : 'es'}`}
        />
        <StatCard
          label="Attendance rate"
          value={stats.rate}
          suffix="%"
          icon={<CalendarClock className="size-5" />}
          tone={stats.rate >= 75 ? 'success' : 'warning'}
          hint={`From ${stats.sessionCount} completed sessions`}
        />
        <StatCard
          label="Pending requests"
          value={stats.pending}
          icon={<ListChecks className="size-5" />}
          tone={stats.pending > 0 ? 'warning' : 'default'}
          hint={stats.pending > 0 ? 'Waiting for your approval' : 'Roster is up to date'}
        />
        <StatCard
          label="Live sessions"
          value={liveSession ? 1 : 0}
          icon={<Radio className="size-5" />}
          tone={liveSession ? 'success' : 'default'}
          hint={liveSession ? 'Running now' : 'Nothing running'}
        />
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        {/* Trend chart */}
        <Card className="lg:col-span-2">
          <CardHeader
            title="Attendance trend"
            description="Percentage of expected students present, last six weeks"
            actions={
              <Link
                to="/lecturer/reports"
                className="text-sm font-semibold text-brand hover:text-brand-deep"
              >
                Full report
              </Link>
            }
          />
          <CardBody>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={trend} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                  <defs>
                    <linearGradient id="trendFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#C62828" stopOpacity={0.32} />
                      <stop offset="100%" stopColor="#C62828" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E6E2D8" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#777777' }} tickLine={false} axisLine={false} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#777777' }} tickLine={false} axisLine={false} />
                  <Tooltip
                    contentStyle={{
                      borderRadius: 12,
                      border: '1px solid #E6E2D8',
                      fontSize: 12,
                      boxShadow: '0 12px 30px -16px rgba(17,17,17,0.35)',
                    }}
                    formatter={(value) => [`${value}%`, 'Attendance']}
                  />
                  <Area
                    type="monotone"
                    dataKey="value"
                    stroke="#C62828"
                    strokeWidth={2.5}
                    fill="url(#trendFill)"
                    dot={{ r: 3, fill: '#C62828', strokeWidth: 0 }}
                    activeDot={{ r: 5 }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </CardBody>
        </Card>

        {/* Next class */}
        <Card>
          <CardHeader title="Next class" description="Based on your timetable" />
          <CardBody>
            {nextClass ? (
              <div className="space-y-4">
                <div>
                  <p className="font-display text-lg font-extrabold text-ink">
                    {nextClass.view.course.code}
                  </p>
                  <p className="text-sm text-muted">
                    {nextClass.view.course.title} · {nextClass.view.section.name}
                  </p>
                </div>

                <dl className="space-y-2.5 text-sm">
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted">When</dt>
                    <dd className="text-right font-semibold text-ink">
                      {formatDateTime(nextClass.at)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted">Room</dt>
                    <dd className="font-semibold text-ink">{nextClass.view.classroom.code}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted">Enrolled</dt>
                    <dd className="font-semibold tabular text-ink">
                      {nextClass.view.enrolledCount} / {nextClass.view.section.capacity}
                    </dd>
                  </div>
                </dl>

                <Link to="/lecturer/start" className="block">
                  <Button block icon={<PlayCircle className="size-4" />}>
                    Start this session
                  </Button>
                </Link>
              </div>
            ) : (
              <EmptyState
                icon={<CalendarClock className="size-6" />}
                title="Nothing scheduled"
                description="Your timetable has no upcoming slots in the next seven days."
                action={
                  <Link to="/lecturer/classes" className="text-sm font-semibold text-brand">
                    Review my classes
                  </Link>
                }
              />
            )}
          </CardBody>
        </Card>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        {/* Classes */}
        <Card className="lg:col-span-2">
          <CardHeader
            title="My classes"
            description="Enrolment and attendance for this semester"
            actions={
              <Link to="/lecturer/classes" className="text-sm font-semibold text-brand hover:text-brand-deep">
                Manage
              </Link>
            }
          />
          <CardBody className="space-y-3">
            {classes.length === 0 && (
              <EmptyState
                icon={<Users className="size-6" />}
                title="No classes assigned yet"
                description="An administrator can assign you to a class section."
              />
            )}
            {classes.map((c, i) => (
              <motion.div
                key={c.section.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.05, duration: 0.35, ease }}
              >
                <Link
                  to={`/lecturer/classes/${c.section.id}`}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-cream-light px-4 py-3.5 transition-colors hover:border-brand/40 hover:bg-white"
                >
                  <div className="min-w-0">
                    <p className="font-display text-sm font-bold text-ink">
                      {c.course.code} · {c.section.name}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-muted">
                      {c.classroom.code} ·{' '}
                      {c.section.schedule.length
                        ? c.section.schedule
                            .map((s) => `${DAY_NAMES[s.day].slice(0, 3)} ${s.startTime}`)
                            .join(', ')
                        : 'No fixed schedule'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge tone="neutral">{c.enrolledCount} enrolled</Badge>
                    {c.pendingCount > 0 && <Badge tone="warning">{c.pendingCount} pending</Badge>}
                    <span className="font-display text-sm font-extrabold tabular text-brand">
                      {formatPercent(c.attendanceRate)}
                    </span>
                    <ArrowRight className="size-4 text-muted" aria-hidden="true" />
                  </div>
                </Link>
              </motion.div>
            ))}
          </CardBody>
        </Card>

        {/* Recent sessions */}
        <Card>
          <CardHeader
            title="Recent sessions"
            actions={
              <Link to="/lecturer/sessions" className="text-sm font-semibold text-brand hover:text-brand-deep">
                All
              </Link>
            }
          />
          <CardBody className="space-y-3">
            {recentSessions.length === 0 && (
              <p className="py-6 text-center text-sm text-muted">No sessions yet.</p>
            )}
            {recentSessions.map((s) => {
              const present = db.records.filter(
                (r) => r.session_id === s.id && r.status === 'present',
              ).length
              const enrolled =
                classes.find((c) => c.section.id === s.courseSectionId)?.enrolledCount ?? 0
              return (
                <div
                  key={s.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-line px-3.5 py-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-ink">
                      {classLabel(s.courseSectionId)}
                    </p>
                    <p className="text-xs text-muted">{formatDate(s.startsAt)}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="text-sm font-bold tabular text-ink">
                      {present}/{enrolled}
                    </span>
                    <StatusBadge status={s.status} />
                  </div>
                </div>
              )
            })}
          </CardBody>
        </Card>
      </div>

      {/* Lecturer identity strip */}
      <div className="flex items-center gap-3 rounded-xl border border-line bg-paper px-4 py-3">
        <Avatar name={lecturer?.fullName ?? session?.displayName ?? '?'} />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-ink">{lecturer?.fullName}</p>
          <p className="truncate text-xs text-muted">
            {lecturer?.staffId} · {lecturer?.email}
          </p>
        </div>
        <span className="ml-auto">
          <Badge tone="brand">Lecturer</Badge>
        </span>
      </div>
    </div>
  )

  function classLabel(sectionId: string): string {
    const view = classes.find((c) => c.section.id === sectionId)
    if (view) return `${view.course.code} ${view.section.name}`
    const section = db.sections.find((s) => s.id === sectionId)
    const course = section ? db.courses.find((c) => c.id === section.courseId) : null
    return course ? `${course.code} ${section?.name ?? ''}` : 'Class'
  }
}
