import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import {
  ArrowLeft,
  ArrowRight,
  Bluetooth,
  Building2,
  CheckCircle2,
  Clock,
  PlayCircle,
  Radio,
} from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Card, CardBody, CardHeader } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { Field, FormError, Select, Input } from '@/components/ui/Form'
import { EmptyState } from '@/components/ui/Feedback'
import { useAuth } from '@/store/AuthProvider'
import { useStore } from '@/store/StoreProvider'
import { useToast } from '@/components/ui/Toast'
import { classViewsForLecturer } from '@/services/classes'
import { startSession } from '@/services/sessions'
import { ServiceError, type Actor } from '@/services/core'
import { formatTime, DAY_NAMES } from '@/lib/format'
import { cn } from '@/lib/cn'

const ease = [0.22, 1, 0.36, 1] as const

type Step = 1 | 2 | 3

/** Three-step wizard: class → room & beacon → confirm and go live. */
export default function StartAttendance() {
  const { session } = useAuth()
  const { db, update } = useStore()
  const toast = useToast()
  const navigate = useNavigate()

  const [step, setStep] = useState<Step>(1)
  const [sectionId, setSectionId] = useState('')
  const [classroomId, setClassroomId] = useState('')
  const [beaconId, setBeaconId] = useState('')
  const [duration, setDuration] = useState(db.settings.defaultDurationMinutes)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const actor: Actor = {
    id: session?.userId ?? 'unknown',
    role: session?.role ?? 'lecturer',
    name: session?.displayName ?? 'Lecturer',
  }

  const lecturerId = session?.lecturerId ?? ''
  const classes = useMemo(
    () => (lecturerId ? classViewsForLecturer(db, lecturerId) : []),
    [db, lecturerId],
  )

  const liveSession = useMemo(
    () =>
      db.sessions.find(
        (s) =>
          (s.status === 'active' || s.status === 'paused') &&
          classes.some((c) => c.section.id === s.courseSectionId),
      ) ?? null,
    [db, classes],
  )

  const selected = classes.find((c) => c.section.id === sectionId) ?? null

  const availableBeacons = useMemo(
    () =>
      db.beacons.filter(
        (b) =>
          b.status !== 'revoked' &&
          b.bleAdvertising &&
          !db.sessions.some(
            (s) => s.beaconId === b.id && (s.status === 'active' || s.status === 'paused'),
          ),
      ),
    [db],
  )

  // Pre-fill room from the timetable when a class is chosen.
  useEffect(() => {
    if (!selected) return
    setClassroomId(selected.classroom.id)
    const suggested = availableBeacons.find((b) => b.currentClassroomId === selected.classroom.id)
    setBeaconId(suggested?.id ?? '')
  }, [selected, availableBeacons])

  function validateStep1(): string {
    if (!sectionId) return 'Choose the class you are taking attendance for.'
    return ''
  }

  function validateStep2(): string {
    if (!classroomId) return 'Choose the classroom.'
    if (!beaconId) return 'Choose an available beacon — students cannot verify without one.'
    return ''
  }

  async function begin() {
    setError('')
    const problem = validateStep1() || validateStep2()
    if (problem) {
      setError(problem)
      return
    }
    setBusy(true)
    try {
      const created = update((d) =>
        startSession(
          d,
          { courseSectionId: sectionId, classroomId, beaconId, durationMinutes: duration },
          actor,
        ),
      )
      toast.success('Session started', 'Your QR code is now live.')
      navigate('/lecturer/live', { state: { sessionId: created.id }, replace: true })
    } catch (err) {
      setError(err instanceof ServiceError || err instanceof Error ? err.message : 'Could not start the session.')
    } finally {
      setBusy(false)
    }
  }

  if (classes.length === 0) {
    return (
      <EmptyState
        icon={<PlayCircle className="size-7" />}
        title="No classes to start"
        description="You need at least one assigned class section before you can run attendance."
        action={
          <Link to="/lecturer/classes">
            <Button variant="outline">Go to my classes</Button>
          </Link>
        }
      />
    )
  }

  const steps: Array<{ id: Step; label: string }> = [
    { id: 1, label: 'Class' },
    { id: 2, label: 'Room & beacon' },
    { id: 3, label: 'Confirm' },
  ]

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      {liveSession && (
        <div className="flex flex-col gap-3 rounded-2xl border border-success/30 bg-success-soft px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <Radio className="mt-0.5 size-5 shrink-0 text-success" aria-hidden="true" />
            <div>
              <p className="font-display text-sm font-bold text-ink">A session is already live</p>
              <p className="text-sm text-muted">
                Only one session can run per class at a time. Open the live view to manage it.
              </p>
            </div>
          </div>
          <Link to="/lecturer/live">
            <Button size="sm" variant="dark">
              Open live session
            </Button>
          </Link>
        </div>
      )}

      {/* Stepper */}
      <ol className="flex items-center gap-2" aria-label="Steps to start attendance">
        {steps.map((s, i) => {
          const active = step === s.id
          const done = step > s.id
          return (
            <li key={s.id} className="flex flex-1 items-center gap-2">
              <span
                className={cn(
                  'flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-bold',
                  active ? 'bg-brand text-white' : done ? 'bg-success text-white' : 'bg-ink/8 text-muted',
                )}
                aria-current={active ? 'step' : undefined}
              >
                {done ? '✓' : s.id}
              </span>
              <span className={cn('text-xs font-semibold uppercase tracking-wide', active ? 'text-ink' : 'text-muted')}>
                {s.label}
              </span>
              {i < steps.length - 1 && <span className="h-px flex-1 bg-line" aria-hidden="true" />}
            </li>
          )
        })}
      </ol>

      <AnimatePresence mode="wait">
        {step === 1 && (
          <motion.div key="s1" initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }} transition={{ duration: 0.25, ease }}>
            <Card>
              <CardHeader title="Which class are you taking attendance for?" description="Only your assigned class sections are listed" />
              <CardBody className="space-y-3">
                {classes.map((c) => (
                  <button
                    key={c.section.id}
                    type="button"
                    onClick={() => setSectionId(c.section.id)}
                    className={cn(
                      'flex w-full items-center justify-between gap-3 rounded-xl border px-4 py-3.5 text-left transition-colors',
                      sectionId === c.section.id
                        ? 'border-brand bg-brand-soft'
                        : 'border-line bg-white hover:border-ink/40',
                    )}
                    aria-pressed={sectionId === c.section.id}
                  >
                    <span className="min-w-0">
                      <span className="block font-display text-sm font-bold text-ink">
                        {c.course.code} · {c.section.name}
                      </span>
                      <span className="block truncate text-xs text-muted">
                        {c.course.title} · {c.classroom.code} · {c.enrolledCount} enrolled
                      </span>
                      {c.section.schedule.length > 0 && (
                        <span className="mt-0.5 block text-xs text-muted">
                          {c.section.schedule
                            .map((s) => `${DAY_NAMES[s.day]} ${s.startTime}–${s.endTime}`)
                            .join(' · ')}
                        </span>
                      )}
                    </span>
                    <CheckCircle2
                      className={cn('size-5 shrink-0', sectionId === c.section.id ? 'text-brand' : 'text-line-strong')}
                      aria-hidden="true"
                    />
                  </button>
                ))}
              </CardBody>
            </Card>

            <div className="mt-4 flex justify-end">
              <Button
                size="lg"
                onClick={() => {
                  const problem = validateStep1()
                  if (problem) return toast.error('Choose a class', problem)
                  setStep(2)
                }}
                disabled={!sectionId}
                iconRight={<ArrowRight className="size-5" />}
              >
                Continue
              </Button>
            </div>
          </motion.div>
        )}

        {step === 2 && (
          <motion.div key="s2" initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }} transition={{ duration: 0.25, ease }}>
            <Card>
              <CardHeader
                title="Room, beacon and duration"
                description="The beacon must be in the room so students' phones can detect it"
              />
              <CardBody className="space-y-5">
                <FormError message={error} />

                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Classroom" htmlFor="room" required hint="Usually the room on your timetable">
                    <Select id="room" value={classroomId} onChange={(e) => setClassroomId(e.target.value)}>
                      <option value="">Select a room…</option>
                      {db.classrooms.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.code} — {r.name} ({r.capacity})
                        </option>
                      ))}
                    </Select>
                  </Field>

                  <Field label="Beacon" htmlFor="beacon" required hint="ESP32 device broadcasting in the room">
                    <Select id="beacon" value={beaconId} onChange={(e) => setBeaconId(e.target.value)}>
                      <option value="">Select a beacon…</option>
                      {availableBeacons.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.deviceId} — {b.name}
                          {b.batteryLevel !== null ? ` (${b.batteryLevel}%)` : ''}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>

                {availableBeacons.length === 0 && (
                  <div className="rounded-lg border border-danger/25 bg-danger-soft px-4 py-3 text-sm text-danger">
                    No beacon is free right now. Check that a device is powered, advertising, and
                    not already running a session.
                  </div>
                )}

                <Field label="Session duration (minutes)" htmlFor="duration" hint="Between 5 and 180 minutes">
                  <Input
                    id="duration"
                    type="number"
                    min={5}
                    max={180}
                    value={duration}
                    onChange={(e) => setDuration(Number(e.target.value))}
                    className="max-w-[10rem]"
                  />
                </Field>

                <div className="rounded-xl border border-line bg-cream-light p-4">
                  <p className="flex items-start gap-2.5 text-sm leading-relaxed text-muted">
                    <Bluetooth className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden="true" />
                    Students need Bluetooth switched on. The QR code carries a short-lived token
                    only — classroom and beacon details stay on the server.
                  </p>
                </div>
              </CardBody>
            </Card>

            <div className="mt-4 flex justify-between gap-3">
              <Button variant="ghost" onClick={() => setStep(1)} icon={<ArrowLeft className="size-4" />}>
                Back
              </Button>
              <Button
                size="lg"
                onClick={() => {
                  const problem = validateStep2()
                  if (problem) return toast.error('Check the room and beacon', problem)
                  setError('')
                  setStep(3)
                }}
                disabled={!classroomId || !beaconId}
                iconRight={<ArrowRight className="size-5" />}
              >
                Review
              </Button>
            </div>
          </motion.div>
        )}

        {step === 3 && (
          <motion.div key="s3" initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }} transition={{ duration: 0.25, ease }}>
            <Card>
              <CardHeader title="Confirm and start" description="Check the details before going live" />
              <CardBody className="space-y-5">
                <FormError message={error} />

                <dl className="divide-y divide-line overflow-hidden rounded-xl border border-line">
                  <Summary label="Class" value={selected ? `${selected.course.code} ${selected.section.name} — ${selected.course.title}` : '—'} />
                  <Summary
                    label="Timetable"
                    value={
                      selected?.section.schedule.length
                        ? selected.section.schedule
                            .map((s) => `${DAY_NAMES[s.day]} ${s.startTime}–${s.endTime}`)
                            .join(', ')
                        : 'No fixed schedule'
                    }
                  />
                  <Summary label="Classroom" value={db.classrooms.find((r) => r.id === classroomId)?.code ?? '—'} />
                  <Summary label="Beacon" value={db.beacons.find((b) => b.id === beaconId)?.deviceId ?? '—'} />
                  <Summary label="Duration" value={`${duration} minutes · closes at ${formatTime(new Date(Date.now() + duration * 60_000).toISOString())}`} />
                  <Summary label="Enrolled students" value={`${selected?.enrolledCount ?? 0}`} />
                  <Summary label="QR refresh" value={`every ${db.settings.qrExpiryMinutes} minutes`} />
                </dl>

                <div className="rounded-xl border border-brand/25 bg-brand-soft px-4 py-3 text-sm leading-relaxed text-brand">
                  Starting opens the live view with a QR code you can project. Students scan it,
                  enter their University ID and confirm the beacon.
                </div>
              </CardBody>
            </Card>

            <div className="mt-4 flex justify-between gap-3">
              <Button variant="ghost" onClick={() => setStep(2)} icon={<ArrowLeft className="size-4" />}>
                Back
              </Button>
              <Button size="lg" loading={busy} onClick={begin} icon={<PlayCircle className="size-5" />}>
                Start attendance
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="flex items-center justify-center gap-4 text-xs text-muted">
        <span className="flex items-center gap-1.5">
          <Clock className="size-3.5" aria-hidden="true" />
          Defaults: {db.settings.defaultDurationMinutes} min sessions
        </span>
        <span className="flex items-center gap-1.5">
          <Building2 className="size-3.5" aria-hidden="true" />
          {db.classrooms.length} rooms · {availableBeacons.length} beacons free
        </span>
        <Badge tone="neutral">Live preview</Badge>
      </div>
    </div>
  )
}

function Summary({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 px-4 py-3">
      <dt className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</dt>
      <dd className="text-right text-sm font-semibold text-ink">{value}</dd>
    </div>
  )
}
