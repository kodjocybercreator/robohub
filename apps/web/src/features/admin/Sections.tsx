import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { CalendarDays, Layers, Pencil, Plus, Trash2, Users } from 'lucide-react'
import { Card } from '@/components/ui/Card'
import { DataTable, TableToolbar, type Column } from '@/components/ui/Table'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { EmptyState, StatCard } from '@/components/ui/Feedback'
import { Modal } from '@/components/ui/Modal'
import { Field, FormError, Input, Select } from '@/components/ui/Form'
import { Pagination, paginate } from '@/components/ui/Pagination'
import { DemoBadge } from '@/components/ui/DemoBadge'
import { useAuth } from '@/store/AuthProvider'
import { useStore } from '@/store/StoreProvider'
import { useToast } from '@/components/ui/Toast'
import { createSection, updateSection, type SectionInput } from '@/services/admin'
import { ServiceError, type Actor } from '@/services/core'
import { DAY_NAMES, formatDate } from '@/lib/format'
import type { ClassSchedule, CourseSection } from '@/store/types'

const PAGE_SIZE = 10

interface Row {
  section: CourseSection
  courseCode: string
  courseTitle: string
  lecturer: string
  room: string
  enrolled: number
  pending: number
  sessions: number
}

type FormState = SectionInput

const emptyForm: FormState = {
  courseId: '',
  name: 'Group A',
  lecturerId: '',
  classroomId: '',
  capacity: 40,
  schedule: [],
  requiresApproval: false,
}

export default function Sections() {
  const { session } = useAuth()
  const { db, update } = useStore()
  const toast = useToast()

  const [query, setQuery] = useState('')
  const [archived, setArchived] = useState<'active' | 'archived' | 'all'>('active')
  const [page, setPage] = useState(0)

  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<CourseSection | null>(null)
  const [form, setForm] = useState<FormState>(emptyForm)
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState(false)

  const actor: Actor = {
    id: session?.userId ?? 'admin',
    role: session?.role ?? 'admin',
    name: session?.displayName ?? 'Administrator',
  }

  const rows = useMemo<Row[]>(
    () =>
      db.sections
        .map((section) => {
          const course = db.courses.find((c) => c.id === section.courseId)
          const lecturer = db.lecturers.find((l) => l.id === section.lecturerId)
          const room = db.classrooms.find((r) => r.id === section.classroomId)
          const enrolments = db.enrolments.filter((e) => e.courseSectionId === section.id)
          return {
            section,
            courseCode: course?.code ?? '—',
            courseTitle: course?.title ?? 'Unknown course',
            lecturer: lecturer?.fullName ?? 'Unassigned',
            room: room?.code ?? '—',
            enrolled: enrolments.filter((e) => e.status === 'enrolled').length,
            pending: enrolments.filter((e) => e.status === 'pending').length,
            sessions: db.sessions.filter((s) => s.courseSectionId === section.id).length,
          }
        })
        .sort((a, b) => a.courseCode.localeCompare(b.courseCode)),
    [db],
  )

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return rows.filter((r) => {
      if (archived === 'active' && r.section.isArchived) return false
      if (archived === 'archived' && !r.section.isArchived) return false
      if (!q) return true
      return `${r.courseCode} ${r.courseTitle} ${r.section.name} ${r.lecturer} ${r.room}`
        .toLowerCase()
        .includes(q)
    })
  }, [rows, query, archived])

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const safePage = Math.min(page, pageCount - 1)
  const visible = paginate(filtered, safePage, PAGE_SIZE)

  const stats = useMemo(
    () => ({
      sections: db.sections.filter((s) => !s.isArchived).length,
      archived: db.sections.filter((s) => s.isArchived).length,
      withApproval: db.sections.filter((s) => s.requiresApproval && !s.isArchived).length,
      seats: db.sections
        .filter((s) => !s.isArchived)
        .reduce((n, s) => n + s.capacity, 0),
    }),
    [db.sections],
  )

  const currentYear = db.academicYears.find((y) => y.isCurrent)
  const currentSemester = db.semesters.find((s) => s.isCurrent)
  const calendarReady = Boolean(currentYear && currentSemester)

  function openCreate() {
    setEditing(null)
    setForm({
      ...emptyForm,
      courseId: db.courses[0]?.id ?? '',
      lecturerId: db.lecturers.find((l) => l.status === 'active')?.id ?? '',
      classroomId: db.classrooms[0]?.id ?? '',
    })
    setFormError('')
    setFormOpen(true)
  }

  function openEdit(section: CourseSection) {
    setEditing(section)
    setForm({
      courseId: section.courseId,
      name: section.name,
      lecturerId: section.lecturerId,
      classroomId: section.classroomId,
      capacity: section.capacity,
      schedule: section.schedule.map((s) => ({ ...s })),
      requiresApproval: section.requiresApproval,
    })
    setFormError('')
    setFormOpen(true)
  }

  function set<K extends keyof SectionInput>(key: K, value: SectionInput[K]) {
    setForm((f) => ({ ...f, [key]: value }))
  }

  function addSlot() {
    setForm((f) => ({
      ...f,
      schedule: [...f.schedule, { day: 1, startTime: '09:00', endTime: '10:00' }],
    }))
  }

  function updateSlot(index: number, patch: Partial<ClassSchedule>) {
    setForm((f) => ({
      ...f,
      schedule: f.schedule.map((s, i) => (i === index ? { ...s, ...patch } : s)),
    }))
  }

  function removeSlot(index: number) {
    setForm((f) => ({ ...f, schedule: f.schedule.filter((_, i) => i !== index) }))
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setFormError('')

    if (!calendarReady) {
      setFormError('Set a current academic year and semester before creating a class.')
      return
    }
    if (form.schedule.some((s) => !s.startTime || !s.endTime)) {
      setFormError('Every timetable slot needs a start and end time.')
      return
    }

    setBusy(true)
    try {
      if (editing) {
        await update((d) => updateSection(d, editing.id, form, actor))
        toast.success('Class updated', `${form.name} saved.`)
      } else {
        const created = await update((d) => createSection(d, form, actor))
        toast.success('Class created', `${created.name} is ready for enrolment.`)
      }
      setFormOpen(false)
    } catch (err) {
      setFormError(
        err instanceof ServiceError || err instanceof Error ? err.message : 'Could not save.',
      )
    } finally {
      setBusy(false)
    }
  }

  function toggleArchive(row: Row) {
    const next = !row.section.isArchived
    if (
      !window.confirm(
        next
          ? `Archive ${row.courseCode} ${row.section.name}? It disappears from lecturer lists but keeps its history.`
          : `Restore ${row.courseCode} ${row.section.name}?`,
      )
    )
      return
    try {
      void update((d) => updateSection(d, row.section.id, { isArchived: next }, actor))
      toast.info(next ? 'Class archived' : 'Class restored', `${row.courseCode} ${row.section.name}`)
    } catch (err) {
      toast.error('Action failed', err instanceof Error ? err.message : 'Unexpected error.')
    }
  }

  const columns: Column<Row>[] = [
    {
      key: 'class',
      header: 'Class',
      sortValue: (r) => `${r.courseCode} ${r.section.name}`,
      render: (r) => (
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 font-display text-sm font-bold text-ink">
            {r.courseCode} · {r.section.name}
            {r.section.requiresApproval && <Badge tone="warning">Approval</Badge>}
            {r.section.isArchived && <Badge tone="neutral">Archived</Badge>}
          </p>
          <p className="truncate text-xs text-muted">{r.courseTitle}</p>
        </div>
      ),
    },
    {
      key: 'lecturer',
      header: 'Lecturer',
      sortValue: (r) => r.lecturer,
      hideOnMobile: true,
      render: (r) => (
        <div className="min-w-0">
          <p className="truncate text-ink">{r.lecturer}</p>
          <p className="truncate text-xs text-muted">{r.room}</p>
        </div>
      ),
    },
    {
      key: 'schedule',
      header: 'Timetable',
      hideOnMobile: true,
      render: (r) =>
        r.section.schedule.length ? (
          <span className="text-xs text-muted">
            {r.section.schedule
              .map((s) => `${DAY_NAMES[s.day].slice(0, 3)} ${s.startTime}–${s.endTime}`)
              .join(', ')}
          </span>
        ) : (
          <span className="text-xs text-muted">Not set</span>
        ),
    },
    {
      key: 'roster',
      header: 'Roster',
      align: 'right',
      sortValue: (r) => r.enrolled,
      render: (r) => (
        <span className="tabular text-ink">
          {r.enrolled}/{r.section.capacity}
          {r.pending > 0 && <span className="ml-1 text-xs text-warning">+{r.pending}</span>}
        </span>
      ),
    },
    {
      key: 'sessions',
      header: 'Sessions',
      align: 'right',
      hideOnMobile: true,
      sortValue: (r) => r.sessions,
      render: (r) => <span className="tabular text-muted">{r.sessions}</span>,
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (r) => (
        <span className="flex justify-end gap-1.5">
          <Button
            size="sm"
            variant="outline"
            onClick={() => openEdit(r.section)}
            icon={<Pencil className="size-4" />}
            aria-label={`Edit ${r.courseCode} ${r.section.name}`}
          >
            Edit
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => toggleArchive(r)}
            icon={<Trash2 className="size-4" />}
            aria-label={`${r.section.isArchived ? 'Restore' : 'Archive'} ${r.courseCode}`}
          />
        </span>
      ),
    },
  ]

  return (
    <div className="space-y-6">
      {!calendarReady && (
        <div className="rounded-xl border border-warning/40 bg-warning-soft px-4 py-3 text-sm leading-relaxed text-warning">
          Classes belong to an academic year and semester.{' '}
          <Link to="/admin/academic" className="font-semibold underline">
            Set the current term
          </Link>{' '}
          before creating one.
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <Badge tone="brand">{stats.sections} active</Badge>
          <Badge tone="neutral">{stats.archived} archived</Badge>
          <Badge tone="info">{stats.withApproval} need approval</Badge>
          <DemoBadge />
        </div>
        <Button onClick={openCreate} icon={<Plus className="size-4" />} disabled={!calendarReady}>
          New class section
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Class sections" value={stats.sections} icon={<Layers className="size-5" />} tone="brand" />
        <StatCard label="Seats available" value={stats.seats} icon={<Users className="size-5" />} hint="Sum of section capacities" />
        <StatCard label="Approval required" value={stats.withApproval} icon={<CalendarDays className="size-5" />} tone={stats.withApproval ? 'warning' : 'default'} />
        <StatCard label="Courses scheduled" value={new Set(db.sections.filter((s) => !s.isArchived).map((s) => s.courseId)).size} icon={<Layers className="size-5" />} />
      </div>

      <Card>
        <TableToolbar
          search={query}
          onSearch={(v) => {
            setQuery(v)
            setPage(0)
          }}
          placeholder="Search course, section, lecturer or room…"
        >
          <select
            value={archived}
            onChange={(e) => {
              setArchived(e.target.value as 'active' | 'archived' | 'all')
              setPage(0)
            }}
            aria-label="Filter by archive state"
            className="h-10 rounded-lg border border-line bg-white px-3 text-sm text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"
          >
            <option value="active">Active classes</option>
            <option value="archived">Archived</option>
            <option value="all">All classes</option>
          </select>
        </TableToolbar>

        <DataTable
          columns={columns}
          rows={visible}
          getRowId={(r) => r.section.id}
          caption="Class sections"
          empty={
            <EmptyState
              icon={<Layers className="size-7" />}
              title={query || archived !== 'active' ? 'No classes match these filters' : 'No class sections yet'}
              description={
                query || archived !== 'active'
                  ? 'Try clearing the search or switching the archive filter.'
                  : 'Create a class to assign a lecturer, room and timetable — then share the enrolment link.'
              }
              action={
                query || archived !== 'active' ? (
                  <Button
                    variant="outline"
                    onClick={() => {
                      setQuery('')
                      setArchived('active')
                    }}
                  >
                    Clear filters
                  </Button>
                ) : (
                  <Button onClick={openCreate} disabled={!calendarReady} icon={<Plus className="size-4" />}>
                    New class section
                  </Button>
                )
              }
            />
          }
        />

        <div className="border-t border-line">
          <Pagination
            page={safePage}
            pageCount={pageCount}
            total={filtered.length}
            pageSize={PAGE_SIZE}
            onPageChange={setPage}
          />
        </div>
      </Card>

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        size="lg"
        title={editing ? `Edit ${editing.name}` : 'Create a class section'}
        description="A section is one teaching group of a course — it owns its own roster, timetable and sessions."
        footer={
          <>
            <Button variant="ghost" onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="section-form" loading={busy}>
              {editing ? 'Save changes' : 'Create class'}
            </Button>
          </>
        }
      >
        <form id="section-form" onSubmit={save} className="space-y-4" noValidate>
          <FormError message={formError} />

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Course" htmlFor="sec-course" required>
              <Select
                id="sec-course"
                value={form.courseId}
                onChange={(e) => set('courseId', e.target.value)}
                required
              >
                <option value="">Select a course…</option>
                {db.courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} — {c.title}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Section name" htmlFor="sec-name" required hint='e.g. "Group A"'>
              <Input
                id="sec-name"
                value={form.name}
                onChange={(e) => set('name', e.target.value)}
                required
              />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Lecturer" htmlFor="sec-lecturer" required>
              <Select
                id="sec-lecturer"
                value={form.lecturerId}
                onChange={(e) => set('lecturerId', e.target.value)}
                required
              >
                <option value="">Select a lecturer…</option>
                {db.lecturers
                  .filter((l) => l.status === 'active')
                  .map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.fullName} — {l.department}
                    </option>
                  ))}
              </Select>
            </Field>
            <Field label="Classroom" htmlFor="sec-room" required>
              <Select
                id="sec-room"
                value={form.classroomId}
                onChange={(e) => set('classroomId', e.target.value)}
                required
              >
                <option value="">Select a room…</option>
                {db.classrooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.code} — {r.name} ({r.capacity})
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Capacity" htmlFor="sec-capacity" required hint="Maximum enrolled students">
              <Input
                id="sec-capacity"
                type="number"
                min={1}
                value={form.capacity}
                onChange={(e) => set('capacity', Number(e.target.value))}
              />
            </Field>
            <Field label="Enrolment approval" htmlFor="sec-approval" hint="Students wait for lecturer approval">
              <Select
                id="sec-approval"
                value={form.requiresApproval ? 'on' : 'off'}
                onChange={(e) => set('requiresApproval', e.target.value === 'on')}
              >
                <option value="off">Off — join immediately</option>
                <option value="on">On — approve each request</option>
              </Select>
            </Field>
          </div>

          {/* Timetable */}
          <div className="rounded-xl border border-line bg-cream-light p-4">
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm font-semibold text-ink">Weekly timetable</p>
              <Button size="sm" variant="outline" onClick={addSlot} type="button" icon={<Plus className="size-4" />}>
                Add slot
              </Button>
            </div>

            {form.schedule.length === 0 ? (
              <p className="mt-3 text-xs leading-relaxed text-muted">
                No slots yet. A class without a timetable still works — students just will not
                see a “next class” time.
              </p>
            ) : (
              <ul className="mt-3 space-y-2">
                {form.schedule.map((slot, i) => (
                  <li key={i} className="flex flex-wrap items-end gap-2">
                    <label className="flex-1 min-w-[8rem]">
                      <span className="sr-only">Day {i + 1}</span>
                      <Select
                        value={slot.day}
                        onChange={(e) => updateSlot(i, { day: Number(e.target.value) })}
                        className="h-10"
                      >
                        {DAY_NAMES.map((d, idx) => (
                          <option key={d} value={idx}>
                            {d}
                          </option>
                        ))}
                      </Select>
                    </label>
                    <label className="w-32">
                      <span className="sr-only">Start time {i + 1}</span>
                      <Input
                        type="time"
                        value={slot.startTime}
                        onChange={(e) => updateSlot(i, { startTime: e.target.value })}
                        className="h-10"
                      />
                    </label>
                    <label className="w-32">
                      <span className="sr-only">End time {i + 1}</span>
                      <Input
                        type="time"
                        value={slot.endTime}
                        onChange={(e) => updateSlot(i, { endTime: e.target.value })}
                        className="h-10"
                      />
                    </label>
                    <Button
                      size="sm"
                      variant="ghost"
                      type="button"
                      onClick={() => removeSlot(i)}
                      icon={<Trash2 className="size-4" />}
                      aria-label={`Remove slot ${i + 1}`}
                    />
                  </li>
                ))}
              </ul>
            )}
          </div>
        </form>
      </Modal>

      <p className="text-xs leading-relaxed text-muted">
        Classes are created against the current term ({currentYear?.name ?? 'unset'} ·{' '}
        {currentSemester?.name ?? 'unset'}) and were added on{' '}
        {editing ? formatDate(editing.createdAt) : 'creation'}. Archiving keeps every session
        and attendance record intact.
      </p>
    </div>
  )
}
