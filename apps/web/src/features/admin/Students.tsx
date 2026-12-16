import { useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import {
  CheckCircle2,
  Download,
  KeyRound,
  Pencil,
  Plus,
  SearchX,
  UserCheck,
  Users,
} from 'lucide-react'
import { Card } from '@/components/ui/Card'
import { DataTable, TableToolbar, type Column } from '@/components/ui/Table'
import { Badge, StatusBadge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { EmptyState, StatCard, Avatar } from '@/components/ui/Feedback'
import { Modal } from '@/components/ui/Modal'
import { Field, FormError, Input, Select } from '@/components/ui/Form'
import { Pagination, paginate } from '@/components/ui/Pagination'
import { rpc } from '@/lib/api'
import { useAuth } from '@/store/AuthProvider'
import { useStore } from '@/store/StoreProvider'
import { useToast } from '@/components/ui/Toast'
import { createStudent, updateStudent, type StudentInput } from '@/services/admin'
import { ServiceError, type Actor } from '@/services/core'
import { downloadCsv } from '@/lib/export'
import { formatDate } from '@/lib/format'
import type { Student } from '@/store/types'

const PAGE_SIZE = 10

interface Row {
  student: Student
  classes: number
  pending: number
}

const emptyForm: StudentInput & { status: Student['status'] } = {
  universityId: '',
  fullName: '',
  universityEmail: '',
  programme: '',
  department: '',
  level: 200,
  status: 'active',
}

export default function Students() {
  const { session } = useAuth()
  const { db, update, refresh } = useStore()
  const toast = useToast()

  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('all')
  const [page, setPage] = useState(0)

  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Student | null>(null)
  const [form, setForm] = useState(emptyForm)
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState(false)

  const [pinOpen, setPinOpen] = useState(false)
  const [pinTarget, setPinTarget] = useState<Student | null>(null)
  const [pin, setPin] = useState('')
  const [pinError, setPinError] = useState('')

  const actor: Actor = {
    id: session?.userId ?? 'admin',
    role: session?.role ?? 'admin',
    name: session?.displayName ?? 'Administrator',
  }

  const rows = useMemo<Row[]>(() => {
    return db.students
      .map((student) => ({
        student,
        classes: db.enrolments.filter(
          (e) => e.studentId === student.id && e.status === 'enrolled',
        ).length,
        pending: db.enrolments.filter(
          (e) => e.studentId === student.id && e.status === 'pending',
        ).length,
      }))
      .sort((a, b) => a.student.fullName.localeCompare(b.student.fullName))
  }, [db])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return rows.filter((r) => {
      if (status !== 'all' && r.student.status !== status) return false
      if (!q) return true
      return `${r.student.fullName} ${r.student.universityId} ${r.student.programme} ${r.student.department} ${r.student.universityEmail}`
        .toLowerCase()
        .includes(q)
    })
  }, [rows, query, status])

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const safePage = Math.min(page, pageCount - 1)
  const visible = paginate(filtered, safePage, PAGE_SIZE)

  const stats = useMemo(
    () => ({
      total: db.students.length,
      active: db.students.filter((s) => s.status === 'active').length,
      activated: db.students.filter((s) => s.pinSet).length,
      suspended: db.students.filter((s) => s.status === 'suspended').length,
    }),
    [db.students],
  )

  /* ---------------- Create / edit ---------------- */

  function openCreate() {
    setEditing(null)
    setForm(emptyForm)
    setFormError('')
    setFormOpen(true)
  }

  function openEdit(student: Student) {
    setEditing(student)
    setForm({
      universityId: student.universityId,
      fullName: student.fullName,
      universityEmail: student.universityEmail,
      programme: student.programme,
      department: student.department,
      level: student.level,
      status: student.status,
    })
    setFormError('')
    setFormOpen(true)
  }

  function set<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((f) => ({ ...f, [key]: value }))
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setFormError('')
    setBusy(true)
    try {
      if (editing) {
        await update((d) => updateStudent(d, editing.id, form, actor))
        toast.success('Student updated', `${form.fullName} has been saved.`)
      } else {
        const created = await update((d) => createStudent(d, form, actor))
        toast.success('Student added', `${created.universityId} is now on record.`)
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

  /* ---------------- PIN reset ---------------- */

  function openPin(student: Student) {
    setPinTarget(student)
    setPin('')
    setPinError('')
    setPinOpen(true)
  }

  async function savePin(e: React.FormEvent) {
    e.preventDefault()
    setPinError('')
    if (!pinTarget) return
    if (pin.trim().length < 4) {
      setPinError('PIN must be at least 4 digits.')
      return
    }
    setBusy(true)
    try {
      // Hashed and stored by the server; the PIN never leaves this call as text.
      await rpc('admin.studentResetPin', { studentId: pinTarget.id, pin: pin.trim() })
      await refresh()
      toast.success(
        pinTarget.pinSet ? 'PIN reset' : 'Account activated',
        `${pinTarget.universityId} can now sign in with the new PIN.`,
      )
      setPinOpen(false)
    } catch (err) {
      setPinError(err instanceof Error ? err.message : 'Could not update the PIN.')
    } finally {
      setBusy(false)
    }
  }

  function toggleStatus(student: Student) {
    const next = student.status === 'active' ? 'suspended' : 'active'
    const label = `${student.universityId} ${next === 'suspended' ? 'suspend' : 'reactivate'}?`
    if (!window.confirm(`${label} Suspended students cannot sign in or check in.`)) return
    try {
      void update((d) => updateStudent(d, student.id, { status: next }, actor))
      toast.info(
        next === 'suspended' ? 'Student suspended' : 'Student reactivated',
        `${student.fullName} is now ${next}.`,
      )
    } catch (err) {
      toast.error('Action failed', err instanceof Error ? err.message : 'Unexpected error.')
    }
  }

  function exportCsv() {
    if (filtered.length === 0) return toast.info('Nothing to export')
    downloadCsv(
      'robohub-students',
      ['University ID', 'Full name', 'Email', 'Programme', 'Department', 'Level', 'Status', 'Activated', 'Classes'],
      filtered.map((r) => [
        r.student.universityId,
        r.student.fullName,
        r.student.universityEmail,
        r.student.programme,
        r.student.department,
        r.student.level,
        r.student.status,
        r.student.pinSet ? 'Yes' : 'No',
        r.classes,
      ]),
    )
    toast.success('CSV downloaded', `${filtered.length} student records exported.`)
  }

  const columns: Column<Row>[] = [
    {
      key: 'name',
      header: 'Student',
      sortValue: (r) => r.student.fullName,
      render: (r) => (
        <div className="flex items-center gap-3">
          <Avatar name={r.student.fullName} className="size-9 text-xs" />
          <div className="min-w-0">
            <p className="truncate font-semibold text-ink">{r.student.fullName}</p>
            <p className="truncate text-xs tabular text-muted">{r.student.universityId}</p>
          </div>
        </div>
      ),
    },
    {
      key: 'programme',
      header: 'Programme',
      sortValue: (r) => r.student.programme,
      hideOnMobile: true,
      render: (r) => (
        <div className="min-w-0">
          <p className="truncate text-ink">{r.student.programme}</p>
          <p className="truncate text-xs text-muted">
            {r.student.department} · Level {r.student.level}
          </p>
        </div>
      ),
    },
    {
      key: 'classes',
      header: 'Classes',
      sortValue: (r) => r.classes,
      align: 'right',
      render: (r) => (
        <span className="tabular text-ink">
          {r.classes}
          {r.pending > 0 && <span className="ml-1 text-xs text-warning">+{r.pending}</span>}
        </span>
      ),
    },
    {
      key: 'account',
      header: 'Account',
      sortValue: (r) => (r.student.pinSet ? 1 : 0),
      render: (r) =>
        r.student.pinSet ? (
          <Badge tone="success" icon={<CheckCircle2 className="size-3" />}>
            PIN set
          </Badge>
        ) : (
          <Badge tone="warning">Not activated</Badge>
        ),
    },
    {
      key: 'status',
      header: 'Status',
      sortValue: (r) => r.student.status,
      render: (r) => <StatusBadge status={r.student.status} />,
    },
    {
      key: 'created',
      header: 'Added',
      hideOnMobile: true,
      sortValue: (r) => r.student.createdAt,
      render: (r) => <span className="text-muted">{formatDate(r.student.createdAt)}</span>,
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
            onClick={() => openPin(r.student)}
            icon={<KeyRound className="size-4" />}
            aria-label={
              r.student.pinSet
                ? `Reset PIN for ${r.student.fullName}`
                : `Activate account for ${r.student.fullName}`
            }
          >
            {r.student.pinSet ? 'PIN' : 'Activate'}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => openEdit(r.student)}
            icon={<Pencil className="size-4" />}
            aria-label={`Edit ${r.student.fullName}`}
          />
          <Button
            size="sm"
            variant={r.student.status === 'active' ? 'danger' : 'success'}
            onClick={() => toggleStatus(r.student)}
          >
            {r.student.status === 'active' ? 'Suspend' : 'Reactivate'}
          </Button>
        </span>
      ),
    },
  ]

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <Badge tone="brand">{stats.total} on record</Badge>
          <Badge tone="success">{stats.activated} activated</Badge>
          {stats.suspended > 0 && <Badge tone="danger">{stats.suspended} suspended</Badge>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={exportCsv} icon={<Download className="size-4" />}>
            Export CSV
          </Button>
          <Button onClick={openCreate} icon={<Plus className="size-4" />}>
            Add student
          </Button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Students" value={stats.total} icon={<Users className="size-5" />} tone="brand" />
        <StatCard label="Active" value={stats.active} icon={<UserCheck className="size-5" />} tone="success" />
        <StatCard
          label="Activated accounts"
          value={stats.activated}
          icon={<KeyRound className="size-5" />}
          hint="Have a PIN and can sign in"
        />
        <StatCard
          label="Suspended"
          value={stats.suspended}
          icon={<SearchX className="size-5" />}
          tone={stats.suspended ? 'warning' : 'default'}
        />
      </div>

      <Card>
        <TableToolbar
          search={query}
          onSearch={(v) => {
            setQuery(v)
            setPage(0)
          }}
          placeholder="Search name, ID, programme…"
        >
          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value)
              setPage(0)
            }}
            aria-label="Filter by account status"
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
          getRowId={(r) => r.student.id}
          caption="Student records"
          empty={
            <EmptyState
              icon={<Users className="size-7" />}
              title={query || status !== 'all' ? 'No students match these filters' : 'No students yet'}
              description={
                query || status !== 'all'
                  ? 'Try a different search term or clear the status filter.'
                  : 'Add the first student record to get enrolment and attendance working.'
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
                    Add student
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
        Students check in with their University ID only — no PIN is requested at attendance.
        PINs are used to activate an account and to review attendance history, and every reset
        is written to the audit log.
      </p>

      {/* Create / edit */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        size="lg"
        title={editing ? 'Edit student record' : 'Add a student'}
        description={
          editing
            ? 'Changes are recorded in the audit trail.'
            : 'The record must match the university register — the student enrols themselves later.'
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="student-form" loading={busy}>
              {editing ? 'Save changes' : 'Add student'}
            </Button>
          </>
        }
      >
        <form id="student-form" onSubmit={save} className="space-y-4" noValidate>
          <FormError message={formError} />

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Index number (University ID)" htmlFor="s-id" required hint="e.g. FCM.41.031.023.25">
              <Input
                id="s-id"
                value={form.universityId}
                onChange={(e) => set('universityId', e.target.value)}
                placeholder="FCM.41.031.023.25"
                className="uppercase"
                required
              />
            </Field>
            <Field label="Full name" htmlFor="s-name" required>
              <Input
                id="s-name"
                value={form.fullName}
                onChange={(e) => set('fullName', e.target.value)}
                placeholder="Ama Owusu"
                required
              />
            </Field>
          </div>

          <Field label="University email" htmlFor="s-email" hint="Leave blank to derive it from the ID">
            <Input
              id="s-email"
              type="email"
              value={form.universityEmail}
              onChange={(e) => set('universityEmail', e.target.value)}
              placeholder="student@university.edu.gh"
            />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Programme" htmlFor="s-prog" required>
              <Input
                id="s-prog"
                value={form.programme}
                onChange={(e) => set('programme', e.target.value)}
                placeholder="BSc Computer Science"
                required
              />
            </Field>
            <Field label="Department" htmlFor="s-dept">
              <Input
                id="s-dept"
                value={form.department}
                onChange={(e) => set('department', e.target.value)}
                placeholder="Computer Science"
              />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Level" htmlFor="s-level" hint="e.g. 200, 300, 400">
              <Input
                id="s-level"
                type="number"
                min={100}
                step={100}
                value={form.level}
                onChange={(e) => set('level', Number(e.target.value))}
              />
            </Field>
            <Field label="Account status" htmlFor="s-status">
              <Select
                id="s-status"
                value={form.status}
                onChange={(e) => set('status', e.target.value as Student['status'])}
              >
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
                <option value="suspended">Suspended</option>
              </Select>
            </Field>
          </div>
        </form>
      </Modal>

      {/* PIN */}
      <Modal
        open={pinOpen}
        onClose={() => setPinOpen(false)}
        title={pinTarget?.pinSet ? 'Reset student PIN' : 'Activate student account'}
        description={
          pinTarget
            ? `${pinTarget.fullName} · ${pinTarget.universityId}`
            : ''
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => setPinOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="pin-form" loading={busy}>
              {pinTarget?.pinSet ? 'Reset PIN' : 'Activate account'}
            </Button>
          </>
        }
      >
        <form id="pin-form" onSubmit={savePin} className="space-y-4" noValidate>
          <FormError message={pinError} />
          <Field
            label={pinTarget?.pinSet ? 'New PIN' : 'First PIN'}
            htmlFor="pin-value"
            required
            hint="At least 4 digits. Share it with the student in person and let them change it."
          >
            <Input
              id="pin-value"
              inputMode="numeric"
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 12))}
              placeholder="4821"
              className="tabular"
              required
            />
          </Field>

          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="rounded-lg bg-cream px-3.5 py-2.5 text-xs leading-relaxed text-muted"
          >
            This action is audited with your name, the student record and the time. The PIN is
            stored as a PBKDF2-SHA256 verifier with a per-student salt — never in clear text.
            The backend will move to argon2id when the API lands.
          </motion.div>
        </form>
      </Modal>
    </div>
  )
}
