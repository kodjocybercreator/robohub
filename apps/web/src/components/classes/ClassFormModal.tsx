import { useEffect, useState } from 'react'
import { Archive, ArchiveRestore, Plus, Trash2 } from 'lucide-react'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { Field, FormError, Input, Select } from '@/components/ui/Form'
import { useAuth } from '@/store/AuthProvider'
import { useStore } from '@/store/StoreProvider'
import { useToast } from '@/components/ui/Toast'
import {
  createLecturerClass,
  setLecturerClassArchived,
  updateLecturerClass,
  type LecturerClassInput,
} from '@/services/classes'
import { ServiceError, type Actor } from '@/services/core'
import { DAY_NAMES } from '@/lib/format'
import type { ClassSchedule, CourseSection } from '@/store/types'

/**
 * Add / edit modal for ONE of a lecturer's own classes.
 *
 * Used by "My classes" (add + edit) and the class detail page (edit).
 * The class always belongs to the signed-in lecturer; the service layer
 * re-checks ownership on every save. A lecturer may create a new course
 * inline or attach the class to an existing one — with no limit on how
 * many classes are added.
 */
interface ClassFormModalProps {
  open: boolean
  /** null = create mode. */
  section: CourseSection | null
  lecturerId: string
  onClose: () => void
}

type FormState = LecturerClassInput

const emptyForm: FormState = {
  courseMode: 'existing',
  courseId: '',
  newCourse: { code: '', title: '', creditHours: 3 },
  name: 'Group A',
  classroomId: '',
  capacity: 40,
  schedule: [],
  requiresApproval: false,
}

export function ClassFormModal({ open, section, lecturerId, onClose }: ClassFormModalProps) {
  const { session } = useAuth()
  const { db, update } = useStore()
  const toast = useToast()

  const [form, setForm] = useState<FormState>(emptyForm)
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState(false)

  const actor: Actor = {
    id: session?.userId ?? lecturerId,
    role: session?.role ?? 'lecturer',
    name: session?.displayName ?? 'Lecturer',
  }

  const currentYear = db.academicYears.find((y) => y.isCurrent)
  const currentSemester = db.semesters.find((s) => s.isCurrent)
  const calendarReady = Boolean(currentYear && currentSemester)

  /* Reset the form each time the modal opens (create vs edit). */
  useEffect(() => {
    if (!open) return
    setFormError('')
    setBusy(false)
    if (section) {
      setForm({
        courseMode: 'existing',
        courseId: section.courseId,
        newCourse: { code: '', title: '', creditHours: 3 },
        name: section.name,
        classroomId: section.classroomId,
        capacity: section.capacity,
        schedule: section.schedule.map((s) => ({ ...s })),
        requiresApproval: section.requiresApproval,
      })
    } else {
      setForm({
        ...emptyForm,
        courseId: db.courses[0]?.id ?? '',
        classroomId: db.classrooms[0]?.id ?? '',
      })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, section])

  function set<K extends keyof LecturerClassInput>(key: K, value: LecturerClassInput[K]) {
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
      setFormError(
        'Your institution has no current academic term yet — an administrator must set it before classes can be added.',
      )
      return
    }
    if (form.courseMode === 'existing' && !form.courseId) {
      setFormError('Choose a course, or switch to “Create a new course”.')
      return
    }
    if (form.courseMode === 'new' && (!form.newCourse.code.trim() || !form.newCourse.title.trim())) {
      setFormError('A new course needs both a code and a title.')
      return
    }

    setBusy(true)
    try {
      if (section) {
        await update((d) => updateLecturerClass(d, section.id, form, lecturerId, actor))
        toast.success('Class updated', `${form.name} saved.`)
      } else {
        const created = await update((d) => createLecturerClass(d, form, lecturerId, actor))
        toast.success(
          'Class added',
          `${created.name} is ready — share its enrolment link with your students.`,
        )
      }
      onClose()
    } catch (err) {
      setFormError(
        err instanceof ServiceError || err instanceof Error ? err.message : 'Could not save.',
      )
    } finally {
      setBusy(false)
    }
  }

  function toggleArchive() {
    if (!section) return
    const next = !section.isArchived
    if (
      !window.confirm(
        next
          ? `Restore ${section.name}? It returns to your class list.`
          : `Archive ${section.name}? It leaves your list but keeps every session and attendance record.`,
      )
    )
      return
    try {
      update((d) => setLecturerClassArchived(d, section.id, next, lecturerId, actor))
      toast.info(next ? 'Class restored' : 'Class archived', section.name)
      onClose()
    } catch (err) {
      toast.error('Action failed', err instanceof Error ? err.message : 'Unexpected error.')
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={section ? `Edit ${section.name}` : 'Add a class'}
      description="A class is one teaching group — it owns its own roster, timetable and sessions. Add as many as you teach."
      footer={
        <>
          {section && (
            <Button
              variant="outline"
              onClick={toggleArchive}
              icon={
                section.isArchived ? (
                  <ArchiveRestore className="size-4" />
                ) : (
                  <Archive className="size-4" />
                )
              }
            >
              {section.isArchived ? 'Restore' : 'Archive'}
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="lecturer-class-form" loading={busy}>
            {section ? 'Save changes' : 'Add class'}
          </Button>
        </>
      }
    >
      <form id="lecturer-class-form" onSubmit={save} className="space-y-4" noValidate>
        <FormError message={formError} />

        {!calendarReady && (
          <p className="rounded-lg border border-warning/40 bg-warning-soft px-3.5 py-3 text-sm leading-relaxed text-warning">
            An administrator must set the current academic year and semester before classes can
            be added.
          </p>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Course"
            htmlFor="cls-mode"
            required
            hint="Pick a course you already have, or create a new one."
          >
            <Select
              id="cls-mode"
              value={form.courseMode}
              onChange={(e) => set('courseMode', e.target.value as 'existing' | 'new')}
            >
              <option value="existing">Existing course…</option>
              <option value="new">Create a new course…</option>
            </Select>
          </Field>
          <Field label="Class name" htmlFor="cls-name" required hint='e.g. "Group A"'>
            <Input
              id="cls-name"
              value={form.name}
              onChange={(e) => set('name', e.target.value)}
              required
            />
          </Field>
        </div>

        {form.courseMode === 'existing' ? (
          <Field label="Which course" htmlFor="cls-course" required>
            <Select
              id="cls-course"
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
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Course code" htmlFor="cls-code" required hint='e.g. "ROB 305"'>
              <Input
                id="cls-code"
                value={form.newCourse.code}
                onChange={(e) =>
                  set('newCourse', { ...form.newCourse, code: e.target.value.toUpperCase() })
                }
                placeholder="ROB 305"
                required
              />
            </Field>
            <Field label="Credit hours" htmlFor="cls-credits" required>
              <Input
                id="cls-credits"
                type="number"
                min={0}
                max={10}
                value={form.newCourse.creditHours}
                onChange={(e) =>
                  set('newCourse', { ...form.newCourse, creditHours: Number(e.target.value) })
                }
              />
            </Field>
            <div className="sm:col-span-2">
              <Field label="Course title" htmlFor="cls-title" required hint='e.g. "Embedded Systems II"'>
                <Input
                  id="cls-title"
                  value={form.newCourse.title}
                  onChange={(e) => set('newCourse', { ...form.newCourse, title: e.target.value })}
                  required
                />
              </Field>
            </div>
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Classroom" htmlFor="cls-room" required>
            <Select
              id="cls-room"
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
          <Field label="Capacity" htmlFor="cls-capacity" required hint="Max students">
            <Input
              id="cls-capacity"
              type="number"
              min={1}
              value={form.capacity}
              onChange={(e) => set('capacity', Number(e.target.value))}
            />
          </Field>
          <Field label="Enrolment approval" htmlFor="cls-approval" hint="Joining rules">
            <Select
              id="cls-approval"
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
            <Button
              size="sm"
              variant="outline"
              onClick={addSlot}
              type="button"
              icon={<Plus className="size-4" />}
            >
              Add slot
            </Button>
          </div>

          {form.schedule.length === 0 ? (
            <p className="mt-3 text-xs leading-relaxed text-muted">
              No slots yet. A class without a timetable still works — students just will not see
              a “next class” time.
            </p>
          ) : (
            <ul className="mt-3 space-y-2">
              {form.schedule.map((slot, i) => (
                <li key={i} className="flex flex-wrap items-end gap-2">
                  <label className="min-w-[8rem] flex-1">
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

        {section && (
          <p className="text-xs leading-relaxed text-muted">
            Changes apply to this class only — students see the updated details on their next
            visit. Your roster, sessions and attendance history are never affected by edits.
          </p>
        )}
      </form>
    </Modal>
  )
}
