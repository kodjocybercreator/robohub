import { useMemo, useState } from 'react'
import { Building2, DoorOpen, Pencil, Plus, Trash2, Users } from 'lucide-react'
import { Card } from '@/components/ui/Card'
import { DataTable, TableToolbar, type Column } from '@/components/ui/Table'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { EmptyState, StatCard } from '@/components/ui/Feedback'
import { Modal } from '@/components/ui/Modal'
import { Field, FormError, Input } from '@/components/ui/Form'
import { Pagination, paginate } from '@/components/ui/Pagination'
import { DemoBadge } from '@/components/ui/DemoBadge'
import { useAuth } from '@/store/AuthProvider'
import { useStore } from '@/store/StoreProvider'
import { useToast } from '@/components/ui/Toast'
import { createClassroom, deleteClassroom, updateClassroom } from '@/services/admin'
import { ServiceError, type Actor } from '@/services/core'
import { formatDate } from '@/lib/format'
import type { Classroom } from '@/store/types'

const PAGE_SIZE = 10

interface Row {
  room: Classroom
  sections: number
  beacons: number
}

interface FormState {
  code: string
  name: string
  building: string
  capacity: number
}

const emptyForm: FormState = { code: '', name: '', building: '', capacity: 60 }

export default function Classrooms() {
  const { session } = useAuth()
  const { db, update } = useStore()
  const toast = useToast()

  const [query, setQuery] = useState('')
  const [page, setPage] = useState(0)
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Classroom | null>(null)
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
      db.classrooms
        .map((room) => ({
          room,
          sections: db.sections.filter((s) => s.classroomId === room.id && !s.isArchived).length,
          beacons: db.beacons.filter((b) => b.currentClassroomId === room.id).length,
        }))
        .sort((a, b) => a.room.code.localeCompare(b.room.code)),
    [db],
  )

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return rows
    return rows.filter((r) =>
      `${r.room.code} ${r.room.name} ${r.room.building}`.toLowerCase().includes(q),
    )
  }, [rows, query])

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const safePage = Math.min(page, pageCount - 1)
  const visible = paginate(filtered, safePage, PAGE_SIZE)

  const stats = useMemo(
    () => ({
      rooms: db.classrooms.length,
      seats: db.classrooms.reduce((n, r) => n + r.capacity, 0),
      buildings: new Set(db.classrooms.map((r) => r.building)).size,
      assigned: db.beacons.filter((b) => b.currentClassroomId).length,
    }),
    [db],
  )

  function openCreate() {
    setEditing(null)
    setForm(emptyForm)
    setFormError('')
    setFormOpen(true)
  }

  function openEdit(room: Classroom) {
    setEditing(room)
    setForm({
      code: room.code,
      name: room.name,
      building: room.building,
      capacity: room.capacity,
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
        await update((d) => updateClassroom(d, editing.id, form, actor))
        toast.success('Room updated', form.code)
      } else {
        const created = await update((d) => createClassroom(d, form, actor))
        toast.success('Room added', `${created.code} can now host classes.`)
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

  function remove(row: Row) {
    const used = row.sections > 0
    if (
      !window.confirm(
        `Delete room ${row.room.code}? ${
          used
            ? 'It is currently assigned to class sections and will be refused.'
            : 'This cannot be undone.'
        }`,
      )
    )
      return
    try {
      void update((d) => deleteClassroom(d, row.room.id, actor))
      toast.info('Room deleted', row.room.code)
    } catch (err) {
      toast.error(
        'Room not deleted',
        err instanceof Error ? err.message : 'Unexpected error.',
      )
    }
  }

  const columns: Column<Row>[] = [
    {
      key: 'room',
      header: 'Room',
      sortValue: (r) => r.room.code,
      render: (r) => (
        <div className="min-w-0">
          <p className="font-display text-sm font-bold text-ink">{r.room.code}</p>
          <p className="truncate text-xs text-muted">{r.room.name}</p>
        </div>
      ),
    },
    {
      key: 'building',
      header: 'Building',
      sortValue: (r) => r.room.building,
      hideOnMobile: true,
      render: (r) => <span className="text-ink">{r.room.building}</span>,
    },
    {
      key: 'capacity',
      header: 'Capacity',
      align: 'right',
      sortValue: (r) => r.room.capacity,
      render: (r) => <span className="tabular text-ink">{r.room.capacity}</span>,
    },
    {
      key: 'sections',
      header: 'Classes',
      align: 'right',
      sortValue: (r) => r.sections,
      render: (r) => <span className="tabular text-ink">{r.sections}</span>,
    },
    {
      key: 'beacons',
      header: 'Beacons',
      align: 'right',
      hideOnMobile: true,
      sortValue: (r) => r.beacons,
      render: (r) => <span className="tabular text-muted">{r.beacons}</span>,
    },
    {
      key: 'created',
      header: 'Added',
      hideOnMobile: true,
      sortValue: (r) => r.room.createdAt,
      render: (r) => <span className="text-muted">{formatDate(r.room.createdAt)}</span>,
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
            onClick={() => openEdit(r.room)}
            icon={<Pencil className="size-4" />}
            aria-label={`Edit room ${r.room.code}`}
          />
          <Button
            size="sm"
            variant="danger"
            onClick={() => remove(r)}
            icon={<Trash2 className="size-4" />}
            aria-label={`Delete room ${r.room.code}`}
          />
        </span>
      ),
    },
  ]

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <Badge tone="brand">{stats.rooms} rooms</Badge>
          <Badge tone="neutral">{stats.buildings} buildings</Badge>
          <DemoBadge />
        </div>
        <Button onClick={openCreate} icon={<Plus className="size-4" />}>
          Add room
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Classrooms" value={stats.rooms} icon={<DoorOpen className="size-5" />} tone="brand" />
        <StatCard label="Total seats" value={stats.seats} icon={<Users className="size-5" />} hint="Across every room" />
        <StatCard label="Buildings" value={stats.buildings} icon={<Building2 className="size-5" />} />
        <StatCard label="Beacons assigned" value={stats.assigned} icon={<Building2 className="size-5" />} tone={stats.assigned ? 'success' : 'warning'} />
      </div>

      <Card>
        <TableToolbar
          search={query}
          onSearch={(v) => {
            setQuery(v)
            setPage(0)
          }}
          placeholder="Search room code, name or building…"
        />

        <DataTable
          columns={columns}
          rows={visible}
          getRowId={(r) => r.room.id}
          caption="Classrooms"
          empty={
            <EmptyState
              icon={<DoorOpen className="size-7" />}
              title={query ? 'No rooms match that search' : 'No classrooms yet'}
              description={
                query
                  ? 'Try a room code such as “LT-01”.'
                  : 'Add the teaching spaces your institution uses, then assign beacons to them.'
              }
              action={
                query ? (
                  <Button variant="outline" onClick={() => setQuery('')}>
                    Clear search
                  </Button>
                ) : (
                  <Button onClick={openCreate} icon={<Plus className="size-4" />}>
                    Add room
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
        A room in use by a class section or a past session cannot be deleted — archive the
        class first. Room codes appear on every session and report.
      </p>

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? `Edit ${editing.code}` : 'Add a classroom'}
        description="Room codes are unique and are shown to students during attendance."
        footer={
          <>
            <Button variant="ghost" onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="room-form" loading={busy}>
              {editing ? 'Save changes' : 'Add room'}
            </Button>
          </>
        }
      >
        <form id="room-form" onSubmit={save} className="space-y-4" noValidate>
          <FormError message={formError} />

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Room code" htmlFor="r-code" required hint="e.g. LT-01">
              <Input
                id="r-code"
                value={form.code}
                onChange={(e) => set('code', e.target.value)}
                placeholder="LT-01"
                className="uppercase"
                required
              />
            </Field>
            <Field label="Capacity" htmlFor="r-cap" required>
              <Input
                id="r-cap"
                type="number"
                min={1}
                value={form.capacity}
                onChange={(e) => set('capacity', Number(e.target.value))}
              />
            </Field>
          </div>

          <Field label="Room name" htmlFor="r-name" required>
            <Input
              id="r-name"
              value={form.name}
              onChange={(e) => set('name', e.target.value)}
              placeholder="Lecture Theatre 1"
              required
            />
          </Field>

          <Field label="Building" htmlFor="r-building" required>
            <Input
              id="r-building"
              value={form.building}
              onChange={(e) => set('building', e.target.value)}
              placeholder="Engineering Block"
              required
            />
          </Field>
        </form>
      </Modal>
    </div>
  )
}
