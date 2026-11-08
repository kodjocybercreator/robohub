import { useMemo, useState } from 'react'
import {
  Activity,
  Bluetooth,
  Building2,
  Pencil,
  Plus,
  Power,
  Radio,
  ShieldAlert,
  Zap,
} from 'lucide-react'
import { Card } from '@/components/ui/Card'
import { DataTable, TableToolbar, type Column } from '@/components/ui/Table'
import { Badge, StatusBadge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { EmptyState, StatCard } from '@/components/ui/Feedback'
import { Modal } from '@/components/ui/Modal'
import { Field, FormError, Input, Select } from '@/components/ui/Form'
import { Pagination, paginate } from '@/components/ui/Pagination'
import { DemoBadge } from '@/components/ui/DemoBadge'
import { useAuth } from '@/store/AuthProvider'
import { useStore } from '@/store/StoreProvider'
import { useToast } from '@/components/ui/Toast'
import { registerBeacon, revokeBeacon, updateBeacon } from '@/services/admin'
import { ServiceError, type Actor } from '@/services/core'
import { formatRelative } from '@/lib/format'
import type { Beacon } from '@/store/types'

const PAGE_SIZE = 10

interface Row {
  beacon: Beacon
  room: string
  live: boolean
  sessions: number
}

interface FormState {
  deviceId: string
  name: string
  hardware: string
  classroomId: string
}

const emptyForm: FormState = { deviceId: '', name: '', hardware: 'ESP32', classroomId: '' }

export default function Devices() {
  const { session } = useAuth()
  const { db, update } = useStore()
  const toast = useToast()

  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('all')
  const [page, setPage] = useState(0)

  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Beacon | null>(null)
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
      db.beacons
        .map((beacon) => ({
          beacon,
          room: db.classrooms.find((r) => r.id === beacon.currentClassroomId)?.code ?? 'Unassigned',
          live: db.sessions.some(
            (s) =>
              s.beaconId === beacon.id && (s.status === 'active' || s.status === 'paused'),
          ),
          sessions: db.sessions.filter((s) => s.beaconId === beacon.id).length,
        }))
        .sort((a, b) => a.beacon.deviceId.localeCompare(b.beacon.deviceId)),
    [db],
  )

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return rows.filter((r) => {
      if (status !== 'all' && r.beacon.status !== status) return false
      if (!q) return true
      return `${r.beacon.deviceId} ${r.beacon.name} ${r.beacon.hardware} ${r.room}`
        .toLowerCase()
        .includes(q)
    })
  }, [rows, query, status])

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const safePage = Math.min(page, pageCount - 1)
  const visible = paginate(filtered, safePage, PAGE_SIZE)

  const stats = useMemo(
    () => ({
      total: db.beacons.length,
      advertising: db.beacons.filter((b) => b.bleAdvertising && b.status !== 'revoked').length,
      low: db.beacons.filter((b) => b.batteryLevel !== null && b.batteryLevel < 35).length,
      unassigned: db.beacons.filter((b) => !b.currentClassroomId && b.status !== 'revoked').length,
    }),
    [db.beacons],
  )

  function openCreate() {
    setEditing(null)
    setForm({ ...emptyForm, classroomId: db.classrooms[0]?.id ?? '' })
    setFormError('')
    setFormOpen(true)
  }

  function openEdit(beacon: Beacon) {
    setEditing(beacon)
    setForm({
      deviceId: beacon.deviceId,
      name: beacon.name,
      hardware: beacon.hardware,
      classroomId: beacon.currentClassroomId ?? '',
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
        await update((d) =>
          updateBeacon(
            d,
            editing.id,
            {
              name: form.name,
              hardware: form.hardware,
              classroomId: form.classroomId || null,
            },
            actor,
          ),
        )
        toast.success('Beacon updated', form.deviceId)
      } else {
        const created = await update((d) =>
          registerBeacon(d, { ...form, classroomId: form.classroomId || null }, actor),
        )
        toast.success('Beacon registered', `${created.deviceId} is ready to assign.`)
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

  function heartbeat(row: Row) {
    try {
      void update((d) =>
        updateBeacon(
          d,
          row.beacon.id,
          {
            bleAdvertising: true,
            wifiConnected: true,
            batteryLevel:
              row.beacon.batteryLevel === null
                ? 92
                : Math.min(100, row.beacon.batteryLevel + 3),
            status: 'active',
          },
          actor,
        ),
      )
      toast.success('Heartbeat recorded', `${row.beacon.deviceId} is online and advertising.`)
    } catch (err) {
      toast.error('Action failed', err instanceof Error ? err.message : 'Unexpected error.')
    }
  }

  function toggleAdvertising(row: Row) {
    const next = !row.beacon.bleAdvertising
    if (
      !window.confirm(
        next
          ? `Start advertising on ${row.beacon.deviceId}? Students in its room will be able to verify.`
          : `Stop advertising on ${row.beacon.deviceId}? Attendance will fail in its room until it is switched back on.`,
      )
    )
      return
    try {
      void update((d) => updateBeacon(d, row.beacon.id, { bleAdvertising: next }, actor))
      toast.info(next ? 'Advertising on' : 'Advertising off', row.beacon.deviceId)
    } catch (err) {
      toast.error('Action failed', err instanceof Error ? err.message : 'Unexpected error.')
    }
  }

  function revoke(row: Row) {
    if (row.live) {
      return toast.error('Beacon busy', 'End the running session before revoking this device.')
    }
    if (!window.confirm(`Revoke ${row.beacon.deviceId}? It will no longer be usable for sessions.`))
      return
    try {
      void update((d) => revokeBeacon(d, row.beacon.id, actor))
      toast.info('Beacon revoked', row.beacon.deviceId)
    } catch (err) {
      toast.error('Action failed', err instanceof Error ? err.message : 'Unexpected error.')
    }
  }

  const columns: Column<Row>[] = [
    {
      key: 'device',
      header: 'Device',
      sortValue: (r) => r.beacon.deviceId,
      render: (r) => (
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 font-display text-sm font-bold tabular text-ink">
            {r.beacon.deviceId}
            {r.live && <Badge tone="success">In session</Badge>}
          </p>
          <p className="truncate text-xs text-muted">{r.beacon.name}</p>
        </div>
      ),
    },
    {
      key: 'room',
      header: 'Assigned room',
      sortValue: (r) => r.room,
      hideOnMobile: true,
      render: (r) => (
        <div className="min-w-0">
          <p className="truncate text-ink">{r.room}</p>
          <p className="truncate text-xs text-muted">{r.beacon.hardware}</p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      sortValue: (r) => r.beacon.status,
      render: (r) => <StatusBadge status={r.beacon.status} />,
    },
    {
      key: 'signal',
      header: 'Radio',
      sortValue: (r) => (r.beacon.bleAdvertising ? 1 : 0),
      render: (r) => (
        <span className="flex flex-col gap-1">
          <Badge tone={r.beacon.bleAdvertising ? 'success' : 'danger'}>
            {r.beacon.bleAdvertising ? 'BLE on' : 'BLE off'}
          </Badge>
          <Badge tone={r.beacon.wifiConnected ? 'success' : 'neutral'}>
            {r.beacon.wifiConnected ? 'Wi-Fi on' : 'Wi-Fi off'}
          </Badge>
        </span>
      ),
    },
    {
      key: 'battery',
      header: 'Battery',
      align: 'right',
      hideOnMobile: true,
      sortValue: (r) => r.beacon.batteryLevel ?? -1,
      render: (r) => (
        <span
          className={`font-bold tabular ${
            r.beacon.batteryLevel === null
              ? 'text-muted'
              : r.beacon.batteryLevel < 35
                ? 'text-danger'
                : 'text-success'
          }`}
        >
          {r.beacon.batteryLevel === null ? '—' : `${r.beacon.batteryLevel}%`}
        </span>
      ),
    },
    {
      key: 'seen',
      header: 'Last seen',
      hideOnMobile: true,
      sortValue: (r) => r.beacon.lastSeenAt ?? '',
      render: (r) => (
        <span className="text-xs text-muted">
          {r.beacon.lastSeenAt ? formatRelative(r.beacon.lastSeenAt) : 'Never'}
        </span>
      ),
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
            onClick={() => heartbeat(r)}
            title="Demo tooling: records an online heartbeat the way the device firmware would"
            icon={<Activity className="size-4" />}
          >
            Heartbeat
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => toggleAdvertising(r)}
            aria-label={`${r.beacon.bleAdvertising ? 'Stop' : 'Start'} advertising on ${r.beacon.deviceId}`}
            icon={<Power className="size-4" />}
          />
          <Button
            size="sm"
            variant="ghost"
            onClick={() => openEdit(r.beacon)}
            icon={<Pencil className="size-4" />}
            aria-label={`Edit ${r.beacon.deviceId}`}
          />
          <Button
            size="sm"
            variant="danger"
            onClick={() => revoke(r)}
            disabled={r.beacon.status === 'revoked'}
          >
            Revoke
          </Button>
        </span>
      ),
    },
  ]

  const needingAttention = rows.filter(
    (r) =>
      r.beacon.status !== 'revoked' &&
      (!r.beacon.bleAdvertising ||
        (r.beacon.batteryLevel !== null && r.beacon.batteryLevel < 35)),
  )

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <Badge tone="brand">{stats.total} registered</Badge>
          <Badge tone={stats.advertising ? 'success' : 'danger'}>{stats.advertising} advertising</Badge>
          {stats.low > 0 && <Badge tone="warning">{stats.low} low battery</Badge>}
          <DemoBadge />
        </div>
        <Button onClick={openCreate} icon={<Plus className="size-4" />}>
          Register beacon
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Beacons" value={stats.total} icon={<Bluetooth className="size-5" />} tone="brand" />
        <StatCard label="Advertising" value={stats.advertising} icon={<Radio className="size-5" />} tone={stats.advertising === stats.total ? 'success' : 'warning'} />
        <StatCard label="Low battery" value={stats.low} icon={<Zap className="size-5" />} tone={stats.low ? 'warning' : 'default'} hint="Below 35%" />
        <StatCard label="Unassigned" value={stats.unassigned} icon={<Building2 className="size-5" />} tone={stats.unassigned ? 'warning' : 'default'} />
      </div>

      {needingAttention.length > 0 && (
        <div className="rounded-2xl border border-warning/40 bg-warning-soft px-5 py-4">
          <p className="flex items-center gap-2 text-sm font-bold text-warning">
            <ShieldAlert className="size-4" aria-hidden="true" />
            {needingAttention.length} beacon{needingAttention.length === 1 ? '' : 's'} need attention
          </p>
          <ul className="mt-2 space-y-1 text-sm text-warning/90">
            {needingAttention.slice(0, 5).map((r) => (
              <li key={r.beacon.id}>
                {r.beacon.deviceId} —{' '}
                {!r.beacon.bleAdvertising
                  ? 'not advertising, so attendance will fail in its room'
                  : `battery at ${r.beacon.batteryLevel}%`}
              </li>
            ))}
          </ul>
        </div>
      )}

      <Card>
        <TableToolbar
          search={query}
          onSearch={(v) => {
            setQuery(v)
            setPage(0)
          }}
          placeholder="Search device ID, name or room…"
        >
          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value)
              setPage(0)
            }}
            aria-label="Filter by beacon status"
            className="h-10 rounded-lg border border-line bg-white px-3 text-sm text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"
          >
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="registered">Registered</option>
            <option value="inactive">Inactive</option>
            <option value="revoked">Revoked</option>
          </select>
        </TableToolbar>

        <DataTable
          columns={columns}
          rows={visible}
          getRowId={(r) => r.beacon.id}
          caption="Classroom beacons"
          empty={
            <EmptyState
              icon={<Bluetooth className="size-7" />}
              title={query || status !== 'all' ? 'No beacons match these filters' : 'No beacons registered'}
              description={
                query || status !== 'all'
                  ? 'Clear the filters to see every device.'
                  : 'Register the ESP32 in each classroom so students can verify they are in the room.'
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
                    Register beacon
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
        The web build cannot read real Bluetooth, so heartbeat and advertising controls are
        exposed here to demonstrate the flow. The native app reads the actual RSSI from the
        device — the service layer already accepts both (<code>ble-native</code> and{' '}
        <code>ble-simulated</code>).
      </p>

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? `Edit ${editing.deviceId}` : 'Register a beacon'}
        description="The device ID is printed on the ESP32 label and never changes."
        footer={
          <>
            <Button variant="ghost" onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="beacon-form" loading={busy}>
              {editing ? 'Save changes' : 'Register beacon'}
            </Button>
          </>
        }
      >
        <form id="beacon-form" onSubmit={save} className="space-y-4" noValidate>
          <FormError message={formError} />

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Device ID" htmlFor="b-id" required hint="e.g. RH-B005">
              <Input
                id="b-id"
                value={form.deviceId}
                onChange={(e) => set('deviceId', e.target.value)}
                placeholder="RH-B005"
                className="uppercase"
                disabled={Boolean(editing)}
                required
              />
            </Field>
            <Field label="Hardware" htmlFor="b-hw" required>
              <Input
                id="b-hw"
                value={form.hardware}
                onChange={(e) => set('hardware', e.target.value)}
                placeholder="ESP32-WROOM-32"
                required
              />
            </Field>
          </div>

          <Field label="Display name" htmlFor="b-name" hint="Shown in lecturer pickers">
            <Input
              id="b-name"
              value={form.name}
              onChange={(e) => set('name', e.target.value)}
              placeholder="Lecture Theatre 1 beacon"
            />
          </Field>

          <Field label="Assigned classroom" htmlFor="b-room" hint="A beacon can only run sessions in its room">
            <Select
              id="b-room"
              value={form.classroomId}
              onChange={(e) => set('classroomId', e.target.value)}
            >
              <option value="">Unassigned</option>
              {db.classrooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.code} — {r.name}
                </option>
              ))}
            </Select>
          </Field>
        </form>
      </Modal>
    </div>
  )
}
