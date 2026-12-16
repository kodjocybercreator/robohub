import { useMemo, useState } from 'react'
import {
  Download,
  GraduationCap,
  KeyRound,
  Pencil,
  Plus,
  Users,
} from 'lucide-react'
import { Card } from '@/components/ui/Card'
import { DataTable, TableToolbar, type Column } from '@/components/ui/Table'
import { Badge, StatusBadge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { EmptyState, StatCard, Avatar } from '@/components/ui/Feedback'
import { Modal } from '@/components/ui/Modal'
import { Field, FormError, Input } from '@/components/ui/Form'
import { Pagination, paginate } from '@/components/ui/Pagination'
import { rpc } from '@/lib/api'
import { useAuth } from '@/store/AuthProvider'
import { useStore } from '@/store/StoreProvider'
import { useToast } from '@/components/ui/Toast'
import { updateLecturer, type LecturerInput } from '@/services/admin'
import { ServiceError, type Actor } from '@/services/core'
import { downloadCsv } from '@/lib/export'
import { formatDate } from '@/lib/format'
import type { Lecturer } from '@/store/types'

const PAGE_SIZE = 10

interface Row {
  lecturer: Lecturer
  classes: number
}

const emptyForm: LecturerInput = {
  staffId: '',
  fullName: '',
  email: '',
  department: '',
}

export default function Lecturers() {
  const { session } = useAuth()
  const { db, update, refresh } = useStore()
  const toast = useToast()

  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('all')
  const [page, setPage] = useState(0)

  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Lecturer | null>(null)
  const [form, setForm] = useState<LecturerInput>(emptyForm)
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState(false)

  const actor: Actor = {
    id: session?.userId ?? 'admin',
    role: session?.role ?? 'admin',
    name: session?.displayName ?? 'Administrator',
  }

  const rows = useMemo<Row[]>(
    () =>
      db.lecturers
        .map((lecturer) => ({
          lecturer,
          classes: db.sections.filter((s) => s.lecturerId === lecturer.id && !s.isArchived)
            .length,
        }))
        .sort((a, b) => a.lecturer.fullName.localeCompare(b.lecturer.fullName)),
    [db],
  )

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return rows.filter((r) => {
      if (status !== 'all' && r.lecturer.status !== status) return false
      if (!q) return true
      return `${r.lecturer.fullName} ${r.lecturer.staffId} ${r.lecturer.email} ${r.lecturer.department}`
        .toLowerCase()
        .includes(q)
    })
  }, [rows, query, status])

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const safePage = Math.min(page, pageCount - 1)
  const visible = paginate(filtered, safePage, PAGE_SIZE)

  const stats = useMemo(
    () => ({
      total: db.lecturers.length,
      active: db.lecturers.filter((l) => l.status === 'active').length,
      teaching: db.sections.filter((s) => !s.isArchived).length,
      departments: new Set(db.lecturers.map((l) => l.department)).size,
    }),
    [db],
  )

  function openCreate() {
    setEditing(null)
    setForm(emptyForm)
    setFormError('')
    setFormOpen(true)
  }

  function openEdit(lecturer: Lecturer) {
    setEditing(lecturer)
    setForm({
      staffId: lecturer.staffId,
      fullName: lecturer.fullName,
      email: lecturer.email,
      department: lecturer.department,
    })
    setFormError('')
    setFormOpen(true)
  }

  function set<K extends keyof LecturerInput>(key: K, value: LecturerInput[K]) {
    setForm((f) => ({ ...f, [key]: value }))
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setFormError('')
    setBusy(true)
    try {
      if (editing) {
        await update((d) => updateLecturer(d, editing.id, form, actor))
        toast.success('Lecturer updated', form.fullName)
      } else {
        // Created on the server: the account row carries a hashed password,
        // and a client commit may never write a credential column.
        const created = await rpc<{ fullName: string; email: string }>(
          'admin.lecturerCreate',
          { ...form },
        )
        await refresh()
        toast.success(
          'Lecturer added',
          `${created.fullName} can sign in with ${created.email} and the default password Lecturer@123.`,
        )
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

  function toggleStatus(lecturer: Lecturer) {
    const next = lecturer.status === 'active' ? 'inactive' : 'active'
    if (
      !window.confirm(
        `${next === 'inactive' ? 'Deactivate' : 'Reactivate'} ${lecturer.fullName}? ${
          next === 'inactive'
            ? 'They will not be able to sign in, and their classes stay assigned.'
            : 'They will be able to sign in again.'
        }`,
      )
    )
      return
    try {
      void update((d) => updateLecturer(d, lecturer.id, { status: next }, actor))
      toast.info(next === 'active' ? 'Lecturer reactivated' : 'Lecturer deactivated', lecturer.fullName)
    } catch (err) {
      toast.error('Action failed', err instanceof Error ? err.message : 'Unexpected error.')
    }
  }

  function exportCsv() {
    if (filtered.length === 0) return toast.info('Nothing to export')
    downloadCsv(
      'robohub-lecturers',
      ['Staff ID', 'Full name', 'Email', 'Department', 'Status', 'Classes', 'Added'],
      filtered.map((r) => [
        r.lecturer.staffId,
        r.lecturer.fullName,
        r.lecturer.email,
        r.lecturer.department,
        r.lecturer.status,
        r.classes,
        formatDate(r.lecturer.createdAt),
      ]),
    )
    toast.success('CSV downloaded')
  }

  const columns: Column<Row>[] = [
    {
      key: 'name',
      header: 'Lecturer',
      sortValue: (r) => r.lecturer.fullName,
      render: (r) => (
        <div className="flex items-center gap-3">
          <Avatar name={r.lecturer.fullName} className="size-9 text-xs" />
          <div className="min-w-0">
            <p className="truncate font-semibold text-ink">{r.lecturer.fullName}</p>
            <p className="truncate text-xs tabular text-muted">{r.lecturer.staffId}</p>
          </div>
        </div>
      ),
    },
    {
      key: 'contact',
      header: 'Contact',
      hideOnMobile: true,
      sortValue: (r) => r.lecturer.email,
      render: (r) => (
        <div className="min-w-0">
          <p className="truncate text-ink">{r.lecturer.email}</p>
          <p className="truncate text-xs text-muted">{r.lecturer.department}</p>
        </div>
      ),
    },
    {
      key: 'classes',
      header: 'Classes',
      align: 'right',
      sortValue: (r) => r.classes,
      render: (r) => <span className="tabular text-ink">{r.classes}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      sortValue: (r) => r.lecturer.status,
      render: (r) => <StatusBadge status={r.lecturer.status} />,
    },
    {
      key: 'created',
      header: 'Added',
      hideOnMobile: true,
      sortValue: (r) => r.lecturer.createdAt,
      render: (r) => <span className="text-muted">{formatDate(r.lecturer.createdAt)}</span>,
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
            onClick={() => openEdit(r.lecturer)}
            icon={<Pencil className="size-4" />}
            aria-label={`Edit ${r.lecturer.fullName}`}
          />
          <Button
            size="sm"
            variant={r.lecturer.status === 'active' ? 'danger' : 'success'}
            onClick={() => toggleStatus(r.lecturer)}
          >
            {r.lecturer.status === 'active' ? 'Deactivate' : 'Reactivate'}
          </Button>
        </span>
      ),
    },
  ]

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <Badge tone="brand">{stats.total} staff</Badge>
          <Badge tone="success">{stats.active} active</Badge>
          <Badge tone="neutral">{stats.departments} departments</Badge>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={exportCsv} icon={<Download className="size-4" />}>
            Export CSV
          </Button>
          <Button onClick={openCreate} icon={<Plus className="size-4" />}>
            Add lecturer
          </Button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Lecturers" value={stats.total} icon={<GraduationCap className="size-5" />} tone="brand" />
        <StatCard label="Active accounts" value={stats.active} icon={<Users className="size-5" />} tone="success" />
        <StatCard label="Class sections" value={stats.teaching} icon={<Users className="size-5" />} hint="Running this term" />
        <StatCard label="Departments" value={stats.departments} icon={<GraduationCap className="size-5" />} />
      </div>

      <Card>
        <TableToolbar
          search={query}
          onSearch={(v) => {
            setQuery(v)
            setPage(0)
          }}
          placeholder="Search name, staff ID, department…"
        >
          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value)
              setPage(0)
            }}
            aria-label="Filter by status"
            className="h-10 rounded-lg border border-line bg-white px-3 text-sm text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"
          >
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
            <option value="suspended">Suspended</option>
          </select>
        </TableToolbar>

        <DataTable
          columns={columns}
          rows={visible}
          getRowId={(r) => r.lecturer.id}
          caption="Lecturer accounts"
          empty={
            <EmptyState
              icon={<GraduationCap className="size-7" />}
              title={query || status !== 'all' ? 'No lecturers match these filters' : 'No lecturers yet'}
              description={
                query || status !== 'all'
                  ? 'Clear the filters to see every account.'
                  : 'Add teaching staff so class sections can be assigned.'
              }
              action={
                query || status !== 'all' ? (
                  <Button
                    variant="outline"
                    onClick={() => {
                      setQuery('')
                      setStatus('all')
                    }}
                  >
                    Clear filters
                  </Button>
                ) : (
                  <Button onClick={openCreate} icon={<Plus className="size-4" />}>
                    Add lecturer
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

      <p className="text-xs leading-relaxed text-muted">
        New lecturers are created with the password <strong>Lecturer@123</strong> and must
        change it from their profile. Deactivating an account keeps its classes and history
        intact — it only blocks sign-in.
      </p>

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        size="lg"
        title={editing ? 'Edit lecturer' : 'Add a lecturer'}
        description={
          editing ? 'Contact details are mirrored to the sign-in account.' : 'Creates a staff account in the same step.'
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="lecturer-form" loading={busy}>
              {editing ? 'Save changes' : 'Add lecturer'}
            </Button>
          </>
        }
      >
        <form id="lecturer-form" onSubmit={save} className="space-y-4" noValidate>
          <FormError message={formError} />

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Staff ID" htmlFor="l-id" required hint="e.g. RH-L005">
              <Input
                id="l-id"
                value={form.staffId}
                onChange={(e) => set('staffId', e.target.value)}
                placeholder="RH-L005"
                required
              />
            </Field>
            <Field label="Full name" htmlFor="l-name" required>
              <Input
                id="l-name"
                value={form.fullName}
                onChange={(e) => set('fullName', e.target.value)}
                placeholder="Dr Kwame Asante"
                required
              />
            </Field>
          </div>

          <Field label="Email address" htmlFor="l-email" required hint="Used to sign in">
            <Input
              id="l-email"
              type="email"
              value={form.email}
              onChange={(e) => set('email', e.target.value)}
              placeholder="lecturer@university.edu.gh"
              required
            />
          </Field>

          <Field label="Department" htmlFor="l-dept" required>
            <Input
              id="l-dept"
              value={form.department}
              onChange={(e) => set('department', e.target.value)}
              placeholder="Robotics Engineering"
              required
            />
          </Field>

          {!editing && (
            <p className="flex items-start gap-2 rounded-lg bg-cream px-3.5 py-2.5 text-xs leading-relaxed text-muted">
              <KeyRound className="mt-0.5 size-3.5 shrink-0 text-brand" aria-hidden="true" />
              The account is created with a temporary password and appears in the audit log as
              <span className="font-semibold text-ink"> lecturer.create</span>.
            </p>
          )}
        </form>
      </Modal>
    </div>
  )
}
