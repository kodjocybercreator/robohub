import { useMemo, useState } from 'react'
import {
  CalendarDays,
  CalendarRange,
  CheckCircle2,
  Layers,
  Plus,
  Star,
} from 'lucide-react'
import { Card, CardBody, CardHeader } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { EmptyState, StatCard } from '@/components/ui/Feedback'
import { Modal } from '@/components/ui/Modal'
import { Field, FormError, Input, Select } from '@/components/ui/Form'
import { DemoBadge } from '@/components/ui/DemoBadge'
import { useAuth } from '@/store/AuthProvider'
import { useStore } from '@/store/StoreProvider'
import { useToast } from '@/components/ui/Toast'
import {
  createAcademicYear,
  createSemester,
  setCurrentAcademicYear,
  setCurrentSemester,
} from '@/services/admin'
import type { Actor } from '@/services/core'
import { formatDate } from '@/lib/format'
import type { AcademicYear, Semester } from '@/store/types'

interface YearForm {
  name: string
  startDate: string
  endDate: string
}

interface SemesterForm {
  academicYearId: string
  name: Semester['name']
  startDate: string
  endDate: string
}

const month = (offset: number) => {
  const d = new Date()
  d.setMonth(d.getMonth() + offset)
  return d.toISOString().slice(0, 10)
}

const emptyYear: YearForm = { name: '', startDate: month(0), endDate: month(10) }

export default function AcademicYear() {
  const { session } = useAuth()
  const { db, update } = useStore()
  const toast = useToast()

  const [yearOpen, setYearOpen] = useState(false)
  const [yearForm, setYearForm] = useState<YearForm>(emptyYear)
  const [yearError, setYearError] = useState('')

  const [semOpen, setSemOpen] = useState(false)
  const [semForm, setSemForm] = useState<SemesterForm>({
    academicYearId: '',
    name: 'First Semester',
    startDate: month(0),
    endDate: month(4),
  })
  const [semError, setSemError] = useState('')

  const [busy, setBusy] = useState(false)

  const actor: Actor = {
    id: session?.userId ?? 'admin',
    role: session?.role ?? 'admin',
    name: session?.displayName ?? 'Administrator',
  }

  const years = useMemo(
    () => [...db.academicYears].sort((a, b) => b.startDate.localeCompare(a.startDate)),
    [db.academicYears],
  )
  const currentYear = years.find((y) => y.isCurrent)
  const currentSemester = db.semesters.find((s) => s.isCurrent)

  const semestersFor = (yearId: string) =>
    db.semesters
      .filter((s) => s.academicYearId === yearId)
      .sort((a, b) => a.name.localeCompare(b.name))

  const stats = {
    years: years.length,
    semesters: db.semesters.length,
    classes: db.sections.filter((s) => !s.isArchived).length,
    ready: currentYear && currentSemester ? 1 : 0,
  }

  /* ---------------- Academic years ---------------- */

  function openYear() {
    setYearForm(emptyYear)
    setYearError('')
    setYearOpen(true)
  }

  async function saveYear(e: React.FormEvent) {
    e.preventDefault()
    setYearError('')
    if (new Date(yearForm.endDate) <= new Date(yearForm.startDate)) {
      setYearError('The end date must be after the start date.')
      return
    }
    setBusy(true)
    try {
      const created = await update((d) => createAcademicYear(d, yearForm, actor))
      toast.success('Academic year created', `${created.name} is ready for semesters.`)
      setYearOpen(false)
    } catch (err) {
      setYearError(err instanceof Error ? err.message : 'Could not create the year.')
    } finally {
      setBusy(false)
    }
  }

  function makeCurrentYear(year: AcademicYear) {
    if (year.isCurrent) return
    if (
      !window.confirm(
        `Set ${year.name} as the current academic year? Classes and reports will switch to it, and the first semester of that year becomes active.`,
      )
    )
      return
    try {
      void update((d) => setCurrentAcademicYear(d, year.id, actor))
      toast.success('Academic year switched', `${year.name} is now active.`)
    } catch (err) {
      toast.error('Action failed', err instanceof Error ? err.message : 'Unexpected error.')
    }
  }

  /* ---------------- Semesters ---------------- */

  function openSemester(yearId?: string) {
    setSemForm({
      academicYearId: yearId ?? currentYear?.id ?? years[0]?.id ?? '',
      name: 'First Semester',
      startDate: month(0),
      endDate: month(4),
    })
    setSemError('')
    setSemOpen(true)
  }

  async function saveSemester(e: React.FormEvent) {
    e.preventDefault()
    setSemError('')
    if (new Date(semForm.endDate) <= new Date(semForm.startDate)) {
      setSemError('The end date must be after the start date.')
      return
    }
    setBusy(true)
    try {
      const created = await update((d) => createSemester(d, semForm, actor))
      toast.success('Semester created', `${created.name} added.`)
      setSemOpen(false)
    } catch (err) {
      setSemError(err instanceof Error ? err.message : 'Could not create the semester.')
    } finally {
      setBusy(false)
    }
  }

  function makeCurrentSemester(semester: Semester) {
    if (semester.isCurrent) return
    if (!window.confirm(`Set ${semester.name} as the current semester?`)) return
    try {
      void update((d) => setCurrentSemester(d, semester.id, actor))
      toast.success('Semester switched', `${semester.name} is now active.`)
    } catch (err) {
      toast.error('Action failed', err instanceof Error ? err.message : 'Unexpected error.')
    }
  }

  return (
    <div className="space-y-6">
      {/* Status banner */}
      <div
        className={`rounded-2xl border px-5 py-4 ${
          stats.ready
            ? 'border-success/30 bg-success-soft'
            : 'border-warning/40 bg-warning-soft'
        }`}
      >
        <p
          className={`flex items-center gap-2 text-sm font-bold ${
            stats.ready ? 'text-success' : 'text-warning'
          }`}
        >
          {stats.ready ? (
            <CheckCircle2 className="size-4" aria-hidden="true" />
          ) : (
            <CalendarRange className="size-4" aria-hidden="true" />
          )}
          {stats.ready
            ? `Active term: ${currentYear?.name} · ${currentSemester?.name}`
            : 'No active term set — class creation and reports are blocked until this is configured'}
        </p>
        {!stats.ready && (
          <p className="mt-1 text-sm leading-relaxed text-warning/90">
            Create an academic year, then a semester inside it, and mark both as current.
          </p>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Academic years" value={stats.years} icon={<CalendarDays className="size-5" />} tone="brand" />
        <StatCard label="Semesters" value={stats.semesters} icon={<Layers className="size-5" />} />
        <StatCard label="Active classes" value={stats.classes} icon={<Layers className="size-5" />} hint="Scheduled this term" />
        <StatCard
          label="Term configured"
          value={stats.ready}
          icon={<CheckCircle2 className="size-5" />}
          tone={stats.ready ? 'success' : 'warning'}
          hint={stats.ready ? 'Ready for sessions' : 'Action needed'}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <Badge tone="brand">{stats.years} years</Badge>
          <Badge tone="neutral">{stats.semesters} semesters</Badge>
          <DemoBadge />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => openSemester()} icon={<Layers className="size-4" />}>
            New semester
          </Button>
          <Button onClick={openYear} icon={<Plus className="size-4" />}>
            New academic year
          </Button>
        </div>
      </div>

      {/* Years */}
      {years.length === 0 ? (
        <Card className="p-6">
          <EmptyState
            icon={<CalendarDays className="size-7" />}
            title="No academic years yet"
            description="Create the current teaching year first — every class section, session and report belongs to one."
            action={
              <Button onClick={openYear} icon={<Plus className="size-4" />}>
                New academic year
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="grid gap-5 lg:grid-cols-2">
          {years.map((year) => {
            const semesters = semestersFor(year.id)
            const classCount = db.sections.filter(
              (s) => s.academicYearId === year.id && !s.isArchived,
            ).length
            return (
              <Card key={year.id}>
                <CardHeader
                  title={
                    <span className="flex flex-wrap items-center gap-2">
                      {year.name}
                      {year.isCurrent ? (
                        <Badge tone="success" icon={<Star className="size-3" />}>
                          Current
                        </Badge>
                      ) : (
                        <Badge tone="neutral">Inactive</Badge>
                      )}
                    </span>
                  }
                  description={`${formatDate(year.startDate)} → ${formatDate(year.endDate)} · ${classCount} class${classCount === 1 ? '' : 'es'}`}
                  actions={
                    year.isCurrent ? (
                      <Button size="sm" variant="outline" onClick={() => openSemester(year.id)} icon={<Plus className="size-4" />}>
                        Semester
                      </Button>
                    ) : (
                      <Button size="sm" onClick={() => makeCurrentYear(year)}>
                        Make current
                      </Button>
                    )
                  }
                />
                <CardBody className="space-y-2.5">
                  {semesters.length === 0 && (
                    <p className="py-3 text-sm text-muted">
                      No semesters yet — add one so classes can be scheduled.
                    </p>
                  )}
                  {semesters.map((s) => {
                    const classCount = db.sections.filter(
                      (sec) => sec.semesterId === s.id && !sec.isArchived,
                    ).length
                    return (
                      <div
                        key={s.id}
                        className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 ${
                          s.isCurrent
                            ? 'border-success/30 bg-success-soft'
                            : 'border-line bg-cream-light'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink">
                            {s.name}
                            {s.isCurrent && <Badge tone="success">Active</Badge>}
                          </p>
                          <p className="text-xs text-muted">
                            {formatDate(s.startDate)} → {formatDate(s.endDate)} · {classCount} classes
                          </p>
                        </div>
                        {!s.isCurrent && (
                          <Button size="sm" variant="outline" onClick={() => makeCurrentSemester(s)}>
                            Make current
                          </Button>
                        )}
                      </div>
                    )
                  })}
                </CardBody>
              </Card>
            )
          })}
        </div>
      )}

      <p className="text-xs leading-relaxed text-muted">
        Classes created while a term is active are stamped with that year and semester, which is
        how reports are grouped. Changing the active term never rewrites history — past sessions
        keep the term they ran in.
      </p>

      {/* Year modal */}
      <Modal
        open={yearOpen}
        onClose={() => setYearOpen(false)}
        title="New academic year"
        description="e.g. 2026/2027 — give it the exact name your institution uses."
        footer={
          <>
            <Button variant="ghost" onClick={() => setYearOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="year-form" loading={busy}>
              Create year
            </Button>
          </>
        }
      >
        <form id="year-form" onSubmit={saveYear} className="space-y-4" noValidate>
          <FormError message={yearError} />
          <Field label="Year name" htmlFor="ay-name" required>
            <Input
              id="ay-name"
              value={yearForm.name}
              onChange={(e) => setYearForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="2026/2027"
              required
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Start date" htmlFor="ay-start" required>
              <Input
                id="ay-start"
                type="date"
                value={yearForm.startDate}
                onChange={(e) => setYearForm((f) => ({ ...f, startDate: e.target.value }))}
                required
              />
            </Field>
            <Field label="End date" htmlFor="ay-end" required>
              <Input
                id="ay-end"
                type="date"
                value={yearForm.endDate}
                onChange={(e) => setYearForm((f) => ({ ...f, endDate: e.target.value }))}
                required
              />
            </Field>
          </div>
          <p className="rounded-lg bg-cream px-3.5 py-2.5 text-xs leading-relaxed text-muted">
            The year is created inactive. Mark it current from the card once you are ready to
            schedule classes into it.
          </p>
        </form>
      </Modal>

      {/* Semester modal */}
      <Modal
        open={semOpen}
        onClose={() => setSemOpen(false)}
        title="New semester"
        description="Semesters belong to one academic year."
        footer={
          <>
            <Button variant="ghost" onClick={() => setSemOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="sem-form" loading={busy}>
              Create semester
            </Button>
          </>
        }
      >
        <form id="sem-form" onSubmit={saveSemester} className="space-y-4" noValidate>
          <FormError message={semError} />
          <Field label="Academic year" htmlFor="sem-year" required>
            <Select
              id="sem-year"
              value={semForm.academicYearId}
              onChange={(e) => setSemForm((f) => ({ ...f, academicYearId: e.target.value }))}
              required
            >
              <option value="">Select a year…</option>
              {years.map((y) => (
                <option key={y.id} value={y.id}>
                  {y.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Semester" htmlFor="sem-name" required>
            <Select
              id="sem-name"
              value={semForm.name}
              onChange={(e) =>
                setSemForm((f) => ({ ...f, name: e.target.value as Semester['name'] }))
              }
            >
              <option value="First Semester">First Semester</option>
              <option value="Second Semester">Second Semester</option>
            </Select>
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Start date" htmlFor="sem-start" required>
              <Input
                id="sem-start"
                type="date"
                value={semForm.startDate}
                onChange={(e) => setSemForm((f) => ({ ...f, startDate: e.target.value }))}
                required
              />
            </Field>
            <Field label="End date" htmlFor="sem-end" required>
              <Input
                id="sem-end"
                type="date"
                value={semForm.endDate}
                onChange={(e) => setSemForm((f) => ({ ...f, endDate: e.target.value }))}
                required
              />
            </Field>
          </div>
        </form>
      </Modal>
    </div>
  )
}
