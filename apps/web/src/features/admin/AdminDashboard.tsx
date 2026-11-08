import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import {
  ArrowRight,
  Bluetooth,
  BookOpen,
  CalendarCheck,
  GraduationCap,
  ListChecks,
  Radio,
  Settings as SettingsIcon,
  ShieldCheck,
  Users,
} from 'lucide-react'
import { Card, CardBody, CardHeader } from '@/components/ui/Card'
import { StatCard, EmptyState, Avatar } from '@/components/ui/Feedback'
import { Badge, StatusBadge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { DemoBadge } from '@/components/ui/DemoBadge'
import { useAuth, useCurrentUser } from '@/store/AuthProvider'
import { useStore } from '@/store/StoreProvider'
import { adminAlerts, platformStats } from '@/services/admin'
import { formatDateTime, formatPercent, formatRelative, formatTime } from '@/lib/format'

const ease = [0.22, 1, 0.36, 1] as const

const toneClass = {
  warning: 'border-warning/40 bg-warning-soft text-warning',
  danger: 'border-danger/30 bg-danger-soft text-danger',
  info: 'border-info/30 bg-info-soft text-info',
} as const

export default function AdminDashboard() {
  const { session } = useAuth()
  const { user } = useCurrentUser()
  const { db } = useStore()

  const stats = useMemo(() => platformStats(db), [db])
  const alerts = useMemo(() => adminAlerts(db), [db])

  const live = useMemo(
    () =>
      db.sessions
        .filter((s) => s.status === 'active' || s.status === 'paused')
        .sort((a, b) => b.startsAt.localeCompare(a.startsAt)),
    [db],
  )

  const audit = useMemo(() => db.audit.slice(0, 6), [db.audit])

  const recentSessions = useMemo(
    () =>
      db.sessions
        .filter((s) => s.status === 'ended')
        .sort((a, b) => b.startsAt.localeCompare(a.startsAt))
        .slice(0, 4),
    [db.sessions],
  )

  const classLabel = (sectionId: string) => {
    const section = db.sections.find((s) => s.id === sectionId)
    const course = section ? db.courses.find((c) => c.id === section.courseId) : null
    return course ? `${course.code} ${section?.name ?? ''}` : 'Class'
  }

  const currentYear = db.academicYears.find((y) => y.isCurrent)
  const currentSemester = db.semesters.find((s) => s.isCurrent)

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
            {db.settings.institutionName || 'Institution not configured yet'}
          </p>
          <h2 className="mt-1.5 font-display text-2xl font-extrabold tracking-tight text-ink">
            Welcome back, {session?.displayName}
          </h2>
          <p className="mt-1 text-sm text-muted">
            {currentYear?.name ?? 'No academic year set'} ·{' '}
            {currentSemester?.name ?? 'No semester set'} · signed in as{' '}
            {session?.role === 'super_admin' ? 'super administrator' : 'administrator'}
          </p>
        </div>
        <div className="flex gap-2">
          <Link to="/admin/students">
            <Button icon={<Users className="size-4" />}>Add student</Button>
          </Link>
          <Link to="/admin/settings">
            <Button variant="outline" icon={<SettingsIcon className="size-4" />}>
              Settings
            </Button>
          </Link>
        </div>
      </motion.div>

      {/* Alerts */}
      {alerts.length > 0 && (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {alerts.map((a, i) => (
            <motion.div
              key={a.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.05, duration: 0.35, ease }}
            >
              <Link
                to={a.href}
                className={`block h-full rounded-2xl border px-4 py-3.5 transition-transform hover:-translate-y-0.5 ${toneClass[a.tone]}`}
              >
                <p className="flex items-center gap-2 text-sm font-bold">
                  {a.title}
                  <ArrowRight className="size-3.5 shrink-0" aria-hidden="true" />
                </p>
                <p className="mt-1 text-sm leading-relaxed opacity-90">{a.body}</p>
              </Link>
            </motion.div>
          ))}
        </div>
      )}

      {/* Stats */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Active students"
          value={stats.students}
          icon={<Users className="size-5" />}
          tone="brand"
          hint={`${stats.enrolledStudents} class enrolments`}
        />
        <StatCard
          label="Teaching staff"
          value={stats.lecturers}
          icon={<GraduationCap className="size-5" />}
          hint={`${stats.courses} courses · ${stats.sections} sections`}
        />
        <StatCard
          label="Attendance rate"
          value={stats.attendanceRate}
          suffix="%"
          icon={<CalendarCheck className="size-5" />}
          tone={stats.attendanceRate >= 75 ? 'success' : 'warning'}
          hint={`${stats.recordsToday} records today`}
        />
        <StatCard
          label="Live sessions"
          value={stats.liveSessions}
          icon={<Radio className="size-5" />}
          tone={stats.liveSessions ? 'success' : 'default'}
          hint={`${stats.sessionsToday} sessions started today`}
        />
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        {/* Live sessions */}
        <Card className="lg:col-span-2">
          <CardHeader
            title="Live attendance"
            description="Sessions running right now across the institution"
            actions={
              <Link
                to="/admin/enrolments"
                className="text-sm font-semibold text-brand hover:text-brand-deep"
              >
                Enrolments
              </Link>
            }
          />
          <CardBody className="space-y-3">
            {live.length === 0 ? (
              <EmptyState
                icon={<Radio className="size-7" />}
                title="No session is running"
                description="Sessions started by lecturers appear here in real time."
                action={
                  <Link to="/admin/devices" className="text-sm font-semibold text-brand">
                    Check beacon health
                  </Link>
                }
              />
            ) : (
              live.map((s) => {
                const present = db.records.filter(
                  (r) => r.session_id === s.id && r.status === 'present',
                ).length
                const enrolled = db.enrolments.filter(
                  (e) => e.courseSectionId === s.courseSectionId && e.status === 'enrolled',
                ).length
                const beacon = db.beacons.find((b) => b.id === s.beaconId)
                const room = db.classrooms.find((c) => c.id === s.classroomId)
                const lecturer = db.lecturers.find((l) => l.id === s.lecturerId)
                return (
                  <div
                    key={s.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-success/30 bg-success-soft px-4 py-3"
                  >
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2 font-display text-sm font-bold text-ink">
                        {classLabel(s.courseSectionId)}
                        <StatusBadge status={s.status} />
                      </p>
                      <p className="mt-0.5 text-xs text-muted">
                        {room?.code} · {beacon?.deviceId} · {lecturer?.fullName} · closes{' '}
                        {formatTime(s.endsAt)}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-display text-lg font-extrabold tabular text-success">
                        {present}/{enrolled}
                      </span>
                      <Link to="/admin/audit">
                        <Button size="sm" variant="outline">
                          Trail
                        </Button>
                      </Link>
                    </div>
                  </div>
                )
              })
            )}
          </CardBody>
        </Card>

        {/* Quick actions */}
        <Card>
          <CardHeader title="Quick actions" description="Common administrative tasks" />
          <CardBody className="space-y-2">
            {[
              { label: 'Add a student record', href: '/admin/students', icon: <Users className="size-4" /> },
              { label: 'Create a class section', href: '/admin/sections', icon: <BookOpen className="size-4" /> },
              { label: 'Register a beacon', href: '/admin/devices', icon: <Bluetooth className="size-4" /> },
              { label: 'Review enrolment requests', href: '/admin/enrolments', icon: <ListChecks className="size-4" /> },
              { label: 'Set the academic year', href: '/admin/academic', icon: <CalendarCheck className="size-4" /> },
              { label: 'Roles & permissions', href: '/admin/roles', icon: <ShieldCheck className="size-4" /> },
            ].map((a) => (
              <Link
                key={a.href}
                to={a.href}
                className="flex items-center justify-between gap-3 rounded-xl border border-line bg-cream-light px-4 py-3 text-sm font-semibold text-ink transition-colors hover:border-brand/40 hover:bg-white"
              >
                <span className="flex items-center gap-2.5">
                  <span className="text-brand" aria-hidden="true">
                    {a.icon}
                  </span>
                  {a.label}
                </span>
                <ArrowRight className="size-4 text-muted" aria-hidden="true" />
              </Link>
            ))}
          </CardBody>
        </Card>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        {/* Infrastructure */}
        <Card>
          <CardHeader title="Infrastructure" description="Rooms and classroom beacons" />
          <CardBody className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <Mini label="Classrooms" value={String(stats.classrooms)} />
              <Mini label="Beacons" value={String(stats.beacons)} />
            </div>
            <ul className="space-y-2">
              {db.beacons.slice(0, 4).map((b) => (
                <li
                  key={b.id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-line px-3 py-2 text-sm"
                >
                  <span className="flex items-center gap-2">
                    <span
                      className={`size-2 rounded-full ${
                        b.bleAdvertising ? 'bg-success' : 'bg-danger'
                      }`}
                      aria-hidden="true"
                    />
                    <span className="font-semibold tabular text-ink">{b.deviceId}</span>
                  </span>
                  <span className="flex items-center gap-2 text-xs text-muted">
                    {b.batteryLevel !== null ? `${b.batteryLevel}%` : '—'}
                    <StatusBadge status={b.status} />
                  </span>
                </li>
              ))}
            </ul>
            <Link to="/admin/devices" className="block">
              <Button variant="outline" size="sm" block icon={<Bluetooth className="size-4" />}>
                Manage beacons
              </Button>
            </Link>
          </CardBody>
        </Card>

        {/* Recent sessions */}
        <Card>
          <CardHeader title="Recent sessions" description="Latest completed attendance runs" />
          <CardBody className="space-y-2.5">
            {recentSessions.length === 0 && (
              <p className="py-6 text-center text-sm text-muted">No completed sessions yet.</p>
            )}
            {recentSessions.map((s) => {
              const present = db.records.filter(
                (r) => r.session_id === s.id && r.status === 'present',
              ).length
              const enrolled = db.enrolments.filter(
                (e) => e.courseSectionId === s.courseSectionId && e.status === 'enrolled',
              ).length
              return (
                <div
                  key={s.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-line px-3.5 py-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-ink">
                      {classLabel(s.courseSectionId)}
                    </p>
                    <p className="text-xs text-muted">{formatDateTime(s.startsAt)}</p>
                  </div>
                  <span className="shrink-0 text-sm font-bold tabular text-ink">
                    {present}/{enrolled}
                  </span>
                </div>
              )
            })}
          </CardBody>
        </Card>

        {/* Audit */}
        <Card>
          <CardHeader
            title="Audit trail"
            actions={
              <Link
                to="/admin/audit"
                className="text-sm font-semibold text-brand hover:text-brand-deep"
              >
                Full log
              </Link>
            }
          />
          <CardBody className="space-y-3">
            {audit.length === 0 && (
              <p className="py-6 text-center text-sm text-muted">Nothing recorded yet.</p>
            )}
            {audit.map((entry) => (
              <div key={entry.id} className="flex gap-3">
                <Avatar name={entry.actorName} className="size-8 text-[11px]" />
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-ink">{entry.action}</p>
                  <p className="truncate text-xs text-muted">{entry.detail}</p>
                  <p className="mt-0.5 text-[11px] text-muted/80">
                    {entry.actorName} · {formatRelative(entry.createdAt)}
                  </p>
                </div>
              </div>
            ))}
          </CardBody>
        </Card>
      </div>

      {/* Account strip */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-paper px-4 py-3">
        <Avatar name={session?.displayName ?? '?'} />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-ink">{user?.displayName}</p>
          <p className="truncate text-xs text-muted">{user?.email}</p>
        </div>
        <span className="ml-auto flex flex-wrap items-center gap-2">
          <Badge tone="brand">{session?.role === 'super_admin' ? 'Super admin' : 'Admin'}</Badge>
          <Badge tone="neutral">{user?.status ?? 'active'}</Badge>
          <DemoBadge />
        </span>
      </div>

      <p className="text-xs leading-relaxed text-muted">
        Platform attendance rate is calculated as confirmed records ÷ (enrolled students ×
        sessions with records) — currently {formatPercent(stats.attendanceRate)} across{' '}
        {stats.pendingEnrolments} pending enrolment request
        {stats.pendingEnrolments === 1 ? '' : 's'}.
      </p>
    </div>
  )
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-line bg-cream-light px-3 py-2.5 text-center">
      <p className="text-[10px] font-bold uppercase tracking-wide text-muted">{label}</p>
      <p className="font-display text-xl font-extrabold tabular text-ink">{value}</p>
    </div>
  )
}
