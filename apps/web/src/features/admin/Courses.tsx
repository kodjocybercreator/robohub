import { useMemo, useState } from 'react'
import { BookOpen, Download, Layers, Pencil, Plus, Users } from 'lucide-react'
import { Card } from '@/components/ui/Card'
import { DataTable, TableToolbar, type Column } from '@/components/ui/Table'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { EmptyState, StatCard } from '@/components/ui/Feedback'
import { Modal } from '@/components/ui/Modal'
import { Field, FormError, Input, Select, Textarea } from '@/components/ui/Form'
import { Pagination, paginate } from '@/components/ui/Pagination'
import { DemoBadge } from '@/components/ui/DemoBadge'
import { useAuth } from '@/store/AuthProvider'
import { useStore } from '@/store/StoreProvider'
import { useToast } from '@/components/ui/Toast'
import { createCourse, updateCourse } from '@/services/admin'
import { ServiceError, type Actor } from '@/services/core'
import { downloadCsv } from '@/lib/export'
import { formatDate } from '@/lib/format'
import type { Course } from '@/store/types'

const PAGE_SIZE = 10

interface Row {
  course: Course
  sections: number
  students: number
  lead: string
}

interface FormState {
  code: string
  title: string
  creditHours: number
  description: string
  leadLecturerId: string
}

const emptyForm: FormState = {
  code: '',
  title: '',
  creditHours: 3,
  description: '',
  leadLecturerId: '',
}

export default function Courses() {
  const { session } = useAuth()
  const { db, update } = useStore()
  const toast = useToast()

  const [query, setQuery] = useState('')
  const [page, setPage] = useState(0)
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Course | null>(null)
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
      db.courses
        .map((course) => {
          const sections = db.sections.filter((s) => s.courseId === course.id && !s.isArchived)
          const students = db.enrolments.filter(
            (e) =>
              e.status === 'enrolled' && sections.some((s) => s.id === e.courseSectionId),
          ).length
          const lead = db.lecturers.find((l) => l.id === course.leadLecturerId)
          return {
            course,
            sections: sections.length,
            students,
            lead: lead?.fullName ?? 'Unassigned',
          }
        })
        .sort((a, b) => a.course.code.localeCompare(b.course.code)),
    [db],
  )

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return rows
    return rows.filter((r) =>
      `${r.course.code} ${r.course.title} ${r.lead}`.toLowerCase().includes(q),
    )
  }, [rows, query])

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const safePage = Math.min(page, pageCount - 1)
  const visible = paginate(filtered, safePage, PAGE_SIZE)

  const stats = useMemo(
    () => ({
      courses: db.courses.length,
      sections: db.sections.filter((s) => !s.isArchived).length,
      credits: db.courses.reduce((n, c) => n + c.creditHours, 0),
      enrolled: db.enrolments.filter((e) => e.status === 'enrolled').length,
    }),
    [db],
  )

  function openCreate() {
    setEditing(null)
    setForm({
      ...emptyForm,
      leadLecturerId: db.lecturers.find((l) => l.status === 'active')?.id ?? '',
    })
    setFormError('')
    setFormOpen(true)
  }

  function openEdit(course: Course) {
    setEditing(course)
    setForm({
      code: course.code,
      title: course.title,
      creditHours: course.creditHours,
      description: course.description ?? '',
      leadLecturerId: course.leadLecturerId,
    })
    setFormError('')
    setFormOpen(true)
  }

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((f) => ({ ...f, [key]: value }))
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setFormError('')
    setBusy(true)
    try {
      if (editing) {
        await update((d) => updateCourse(d, editing.id, form, actor))
        toast.success('Course updated', `${form.title}`)
      } else {
        const created = await update((d) => createCourse(d, form, actor))
        toast.success('Course created', `${created.code} is ready for class sections.`)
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

  function exportCsv() {
    if (filtered.length === 0) return toast.info('Nothing to export')
    downloadCsv(
      'robohub-courses',
      ['Code', 'Title', 'Credits', 'Lead lecturer', 'Sections', 'Enrolled students', 'Created'],
      filtered.map((r) => [
        r.course.code,
        r.course.title,
        r.course.creditHours,
        r.lead,
        r.sections,
        r.students,
        formatDate(r.course.createdAt),
      ]),
    )
    toast.success('CSV downloaded')
  }

  const columns: Column<Row>[] = [
    {
      key: 'code',
      header: 'Course',
      sortValue: (r) => r.course.code,
      render: (r) => (
        <div className="min-w-0">
          <p className="font-display text-sm font-bold text-ink">{r.course.code}</p>
          <p className="truncate text-xs text-muted">{r.course.title}</p>
        </div>
      ),
    },
    {
      key: 'lead',
      header: 'Lead lecturer',
      sortValue: (r) => r.lead,
      hideOnMobile: true,
      render: (r) => <span className="text-ink">{r.lead}</span>,
    },
    {
      key: 'credits',
      header: 'Credits',
      align: 'right',
      sortValue: (r) => r.course.creditHours,
      render: (r) => <span className="tabular text-ink">{r.course.creditHours}</span>,
    },
    {
      key: 'sections',
      header: 'Sections',
      align: 'right',
      sortValue: (r) => r.sections,
      render: (r) => <span className="tabular text-ink">{r.sections}</span>,
    },
    {
      key: 'students',
      header: 'Students',
      align: 'right',
      sortValue: (r) => r.students,
      hideOnMobile: true,
      render: (r) => <span className="tabular text-ink">{r.students}</span>,
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (r) => (
        <Button
          size="sm"
          variant="outline"
          onClick={() => openEdit(r.course)}
          icon={<Pencil className="size-4" />}
          aria-label={`Edit ${r.course.code}`}
        >
          Edit
        </Button>
      ),
    },
  ]

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <Badge tone="brand">{stats.courses} courses</Badge>
          <Badge tone="neutral">{stats.sections} sections</Badge>
          <DemoBadge />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={exportCsv} icon={<Download className="size-4" />}>
            Export CSV
          </Button>
          <Button onClick={openCreate} icon={<Plus className="size-4" />}>
            New course
          </Button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Courses" value={stats.courses} icon={<BookOpen className="size-5" />} tone="brand" />
        <StatCard label="Class sections" value={stats.sections} icon={<Layers className="size-5" />} />
        <StatCard label="Credit hours" value={stats.credits} icon={<BookOpen className="size-5" />} hint="Across the catalogue" />
        <StatCard label="Enrolled students" value={stats.enrolled} icon={<Users className="size-5" />} tone="success" />
      </div>

      <Card>
        <TableToolbar
          search={query}
          onSearch={(v) => {
            setQuery(v)
            setPage(0)
          }}
          placeholder="Search code, title or lecturer…"
        />

        <DataTable
          columns={columns}
          rows={visible}
          getRowId={(r) => r.course.id}
          caption="Course catalogue"
          empty={
            <EmptyState
              icon={<BookOpen className="size-7" />}
              title={query ? 'No courses match that search' : 'No courses yet'}
              description={
                query
                  ? 'Try a course code such as “ROB 201”.'
                  : 'Create the first course, then open Class sections to schedule it.'
              }
              action={
                query ? (
                  <Button variant="outline" onClick={() => setQuery('')}>
                    Clear search
                  </Button>
                ) : (
                  <Button onClick={openCreate} icon={<Plus className="size-4" />}>
                    New course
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
        title={editing ? `Edit ${editing.code}` : 'Create a course'}
        description="Course codes are unique across the catalogue and cannot be changed later."
        footer={
          <>
            <Button variant="ghost" onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="course-form" loading={busy}>
              {editing ? 'Save changes' : 'Create course'}
            </Button>
          </>
        }
      >
        <form id="course-form" onSubmit={save} className="space-y-4" noValidate>
          <FormError message={formError} />

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Course code" htmlFor="c-code" required hint="e.g. ROB 201">
              <Input
                id="c-code"
                value={form.code}
                onChange={(e) => set('code', e.target.value)}
                placeholder="ROB 201"
                disabled={Boolean(editing)}
                required
              />
            </Field>
            <Field label="Credit hours" htmlFor="c-credits" required>
              <Input
                id="c-credits"
                type="number"
                min={1}
                max={12}
                value={form.creditHours}
                onChange={(e) => set('creditHours', Number(e.target.value))}
              />
            </Field>
          </div>

          <Field label="Title" htmlFor="c-title" required>
            <Input
              id="c-title"
              value={form.title}
              onChange={(e) => set('title', e.target.value)}
              placeholder="Embedded Systems Design"
              required
            />
          </Field>

          <Field label="Lead lecturer" htmlFor="c-lead" required>
            <Select
              id="c-lead"
              value={form.leadLecturerId}
              onChange={(e) => set('leadLecturerId', e.target.value)}
              required
            >
              <option value="">Select a lecturer…</option>
              {db.lecturers.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.fullName} — {l.department}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Description" htmlFor="c-desc" hint="Shown to lecturers when creating a class">
            <Textarea
              id="c-desc"
              value={form.description}
              onChange={(e) => set('description', e.target.value)}
              placeholder="What the course covers…"
            />
          </Field>
        </form>
      </Modal>
    </div>
  )
}
