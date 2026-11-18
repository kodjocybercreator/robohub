import { useMemo, useState } from 'react'
import {
  Activity,
  AlertTriangle,
  Clock,
  Fingerprint,
  Info,
  ScanFace,
  ShieldCheck,
  Trash2,
  Users,
  WifiOff,
} from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Card, CardBody, CardHeader } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { DataTable, TableToolbar, type Column } from '@/components/ui/Table'
import { EmptyState, StatCard } from '@/components/ui/Feedback'
import { Modal } from '@/components/ui/Modal'
import { Field, Input, Switch, Textarea } from '@/components/ui/Form'
import { Tabs } from '@/components/ui/Tabs'
import { useAuth } from '@/store/AuthProvider'
import { useStore } from '@/store/StoreProvider'
import { useToast } from '@/components/ui/Toast'
import {
  biometricStats,
  biometricSettings,
  deleteFaceTemplate,
  FACE_ENROLMENT_EXPLANATION,
  purgeExpiredAttempts,
  setBiometricSettings,
} from '@/services/biometrics'
import type { Actor } from '@/services/core'
import type { BiometricSettings, FaceAttempt } from '@/store/types'
import { formatDateTime, formatRelative } from '@/lib/format'
import { isFaceScanAvailable } from '@/lib/hardware'

/**
 * Administrator biometrics console.
 *
 * Four tabs: coverage overview, per-student enrolment management, the
 * verification-attempt audit trail, and the tunable verification policy.
 * No screen here ever exposes a biometric template or any facial imagery —
 * only status, consent metadata and audit outcomes.
 */
type TabId = 'overview' | 'students' | 'attempts' | 'policy'

export default function Biometrics() {
  const { session } = useAuth()
  const { db, update } = useStore()
  const toast = useToast()

  const [tab, setTab] = useState<TabId>('overview')
  const [query, setQuery] = useState('')
  const [purgeOpen, setPurgeOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<{ studentId: string; name: string } | null>(null)
  const [form, setForm] = useState<BiometricSettings>(() => biometricSettings(db))
  const [saving, setSaving] = useState(false)

  const actor: Actor = {
    id: session?.userId ?? 'admin',
    role: session?.role ?? 'admin',
    name: session?.displayName ?? 'Administrator',
  }

  const settings = biometricSettings(db)
  const stats = useMemo(() => biometricStats(db), [db])

  /* ---------------- students tab ---------------- */

  const studentRows = useMemo(() => {
    const q = query.trim().toLowerCase()
    return db.students
      .filter((s) => s.status === 'active')
      .map((s) => {
        const enrolment = db.faceEnrolments.find((f) => f.studentId === s.id) ?? null
        const template = enrolment?.templateId
          ? db.biometricTemplates.find((t) => t.id === enrolment.templateId)
          : undefined
        return { student: s, enrolment, hasTemplate: Boolean(template && !template.revokedAt) }
      })
      .filter(
        (r) =>
          !q ||
          r.student.fullName.toLowerCase().includes(q) ||
          r.student.universityId.toLowerCase().includes(q),
      )
      .sort((a, b) => a.student.fullName.localeCompare(b.student.fullName))
  }, [db, query])

  /* ---------------- attempts tab ---------------- */

  const attemptRows = useMemo(() => {
    const q = query.trim().toLowerCase()
    return [...db.faceAttempts]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((a) => ({ attempt: a, student: db.students.find((s) => s.id === a.studentId) }))
      .filter(
        (r) =>
          !q ||
          r.student?.fullName.toLowerCase().includes(q) ||
          r.student?.universityId.toLowerCase().includes(q) ||
          r.attempt.outcome.includes(q),
      )
  }, [db, query])

  /* ---------------- actions ---------------- */

  function savePolicy() {
    setSaving(true)
    try {
      update((d) => setBiometricSettings(d, form, actor))
      toast.success(
        'Verification policy saved',
        `Threshold ${form.minSimilarity}% · ${form.maxAttemptsPerSession} attempts per session · retention ${form.retentionDays} days.`,
      )
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Policy could not be saved.')
    } finally {
      setSaving(false)
    }
  }

  function purge() {
    try {
      const removed = update((d) => purgeExpiredAttempts(d, actor))
      toast.success(
        'Retention purge complete',
        removed === 0
          ? 'No attempt records were older than the retention window.'
          : `${removed} attempt record(s) older than ${settings.retentionDays} days were removed.`,
      )
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Purge failed.')
    } finally {
      setPurgeOpen(false)
    }
  }

  function removeTemplate() {
    if (!deleteTarget) return
    try {
      update((d) => deleteFaceTemplate(d, { studentId: deleteTarget.studentId }, actor))
      toast.success(
        'Template deleted',
        `${deleteTarget.name}'s facial template was removed and the student must re-register.`,
      )
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Deletion failed.')
    } finally {
      setDeleteTarget(null)
    }
  }

  /* ---------------- columns ---------------- */

  const enrolmentColumns: Column<(typeof studentRows)[number]>[] = [
    {
      key: 'name',
      header: 'Student',
      sortValue: (r) => r.student.fullName,
      render: (r) => (
        <div className="min-w-0">
          <p className="truncate font-semibold text-ink">{r.student.fullName}</p>
          <p className="truncate text-xs tabular text-muted">{r.student.universityId}</p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Enrolment',
      sortValue: (r) => r.enrolment?.status ?? 'none',
      render: (r) => {
        const status = r.enrolment?.status ?? 'none'
        if (status === 'enrolled')
          return (
            <Badge tone="success" icon={<span aria-hidden="true">●</span>}>
              Enrolled
            </Badge>
          )
        if (status === 'revoked')
          return (
            <Badge tone="neutral" icon={<span aria-hidden="true">—</span>}>
              Deleted
            </Badge>
          )
        if (r.enrolment?.consent.declinedAt)
          return (
            <Badge tone="warning" icon={<span aria-hidden="true">◐</span>}>
              Declined
            </Badge>
          )
        return (
          <Badge tone="neutral" icon={<span aria-hidden="true">○</span>}>
            Not registered
          </Badge>
        )
      },
    },
    {
      key: 'consent',
      header: 'Consent',
      sortValue: (r) => r.enrolment?.consent.version ?? '',
      hideOnMobile: true,
      render: (r) =>
        r.enrolment ? (
          <div>
            <p className="text-xs font-semibold text-ink">v{r.enrolment.consent.version}</p>
            <p className="text-[11px] text-muted">
              {r.enrolment.consent.grantedAt
                ? `granted ${formatRelative(r.enrolment.consent.grantedAt)}`
                : r.enrolment.consent.declinedAt
                  ? `declined ${formatRelative(r.enrolment.consent.declinedAt)}`
                  : 'not given'}
            </p>
          </div>
        ) : (
          <span className="text-muted">—</span>
        ),
    },
    {
      key: 'registered',
      header: 'Registered',
      sortValue: (r) => r.enrolment?.enrolledAt ?? '',
      hideOnMobile: true,
      render: (r) => (
        <span className="tabular text-xs text-muted">
          {r.enrolment?.enrolledAt ? formatDateTime(r.enrolment.enrolledAt) : '—'}
        </span>
      ),
    },
    {
      key: 'template',
      header: 'Template',
      sortValue: (r) => (r.hasTemplate ? 1 : 0),
      render: (r) =>
        r.hasTemplate ? (
          <Badge tone="info" icon={<Fingerprint className="size-3" />}>
            Stored
          </Badge>
        ) : (
          <Badge tone="neutral">None</Badge>
        ),
    },
    {
      key: 'actions',
      header: 'Action',
      align: 'right',
      render: (r) =>
        r.hasTemplate ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              setDeleteTarget({ studentId: r.student.id, name: r.student.fullName })
            }
            icon={<Trash2 className="size-3.5" />}
          >
            Delete
          </Button>
        ) : (
          <span className="text-xs text-muted">—</span>
        ),
    },
  ]

  const attemptColumns: Column<(typeof attemptRows)[number]>[] = [
    {
      key: 'when',
      header: 'When',
      sortValue: (r) => r.attempt.createdAt,
      render: (r) => (
        <div>
          <p className="tabular text-sm font-semibold text-ink">
            {formatDateTime(r.attempt.createdAt)}
          </p>
          <p className="text-[11px] text-muted">{formatRelative(r.attempt.createdAt)}</p>
        </div>
      ),
    },
    {
      key: 'student',
      header: 'Student',
      sortValue: (r) => r.student?.fullName ?? '',
      render: (r) => (
        <div className="min-w-0">
          <p className="truncate font-semibold text-ink">{r.student?.fullName ?? 'Unknown'}</p>
          <p className="truncate text-xs tabular text-muted">
            {r.student?.universityId ?? '—'}
          </p>
        </div>
      ),
    },
    {
      key: 'outcome',
      header: 'Outcome',
      sortValue: (r) => r.attempt.outcome,
      render: (r) => <OutcomeBadge attempt={r.attempt} />,
    },
    {
      key: 'similarity',
      header: 'Score',
      align: 'right',
      hideOnMobile: true,
      render: (r) => (
        <span className="tabular text-sm font-semibold text-ink">
          {r.attempt.outcome === 'manual_approved' ? (
            '—'
          ) : (
            <>
              {r.attempt.similarity}%{' '}
              <span className="text-[11px] font-normal text-muted">
                / {r.attempt.threshold}%
              </span>
            </>
          )}
        </span>
      ),
    },
    {
      key: 'liveness',
      header: 'Liveness',
      hideOnMobile: true,
      render: (r) => (
        <Badge tone={r.attempt.liveness === 'pass' ? 'success' : r.attempt.liveness === 'fail' ? 'danger' : 'neutral'}>
          {r.attempt.liveness}
        </Badge>
      ),
    },
    {
      key: 'reason',
      header: 'Reason',
      render: (r) => <span className="text-xs text-muted">{r.attempt.reason}</span>,
    },
  ]

  /* ---------------- page ---------------- */

  return (
    <div className="space-y-5">
      {!isFaceScanAvailable() && (
        <div
          className="flex flex-wrap items-start gap-3 rounded-xl border border-warning/30 bg-warning-soft px-4 py-3 text-sm text-warning"
          role="status"
        >
          <WifiOff className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <p className="leading-relaxed">
            <strong>No ESP32 detected.</strong> The classroom device that runs the face station
            is not installed yet, so facial scanning is switched off for every student regardless
            of the policy below. Attendance falls back to the QR code, PIN and beacon checks, and
            the face layer is reported as <em>skipped</em> — never as verified.
          </p>
        </div>
      )}

      {/* Honest-status banner */}
      <div className="flex flex-wrap items-start gap-3 rounded-xl border border-info/25 bg-info-soft px-4 py-3 text-sm text-info">
        <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <p className="leading-relaxed">
          <strong>Privacy by design:</strong> facial templates are stored as encrypted
          descriptors, never photographs. Every enrolment, verification, approval and deletion
          is written to the audit trail, and attempt records are purged on the retention
          schedule you set below.{' '}
          <a
            href="/docs/BIOMETRICS.md"
            target="_blank"
            rel="noreferrer"
            className="font-semibold underline"
          >
            See docs/BIOMETRICS.md
          </a>
          .
        </p>
      </div>

      <Tabs
        items={[
          { id: 'overview', label: 'Overview', icon: <Activity className="size-4" /> },
          { id: 'students', label: 'Students', icon: <Users className="size-4" />, count: stats.totalStudents },
          { id: 'attempts', label: 'Attempts', icon: <ScanFace className="size-4" />, count: stats.attempts.total },
          { id: 'policy', label: 'Policy', icon: <ShieldCheck className="size-4" /> },
        ]}
        value={tab}
        onChange={(id) => {
          setTab(id as TabId)
          setQuery('')
        }}
      />

      {/* ============ OVERVIEW ============ */}
      {tab === 'overview' && (
        <div className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Enrolled"
              value={stats.enrolled}
              icon={<Fingerprint className="size-5" />}
              tone="success"
              hint={`of ${stats.totalStudents} active students`}
            />
            <StatCard
              label="Awaiting registration"
              value={stats.awaiting}
              icon={<Users className="size-5" />}
              hint="No consent record yet"
            />
            <StatCard
              label="Declined"
              value={stats.declined}
              icon={<AlertTriangle className="size-5" />}
              tone="warning"
              hint="Using assisted checks"
            />
            <StatCard
              label="Templates stored"
              value={stats.templates}
              icon={<ShieldCheck className="size-5" />}
              tone={stats.templates === stats.enrolled ? 'success' : 'warning'}
              hint="Encrypted, never displayed"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Attempts (all time)"
              value={stats.attempts.total}
              icon={<ScanFace className="size-5" />}
              hint={`${stats.attempts.passed} passed · ${stats.attempts.failed} failed`}
            />
            <StatCard
              label="Failures last 7 days"
              value={stats.attempts.failuresLast7Days}
              icon={<Activity className="size-5" />}
              tone={stats.attempts.failuresLast7Days > 10 ? 'warning' : undefined}
              hint="Watch for impersonation"
            />
            <StatCard
              label="Rate-limited"
              value={stats.attempts.rateLimited}
              icon={<AlertTriangle className="size-5" />}
              tone="warning"
              hint="Locked out mid-session"
            />
            <StatCard
              label="Assisted approvals"
              value={stats.attempts.manual + stats.pendingAlternatives}
              icon={<Users className="size-5" />}
              hint={`${stats.pendingAlternatives} waiting now`}
            />
          </div>

          <Card>
            <CardHeader
              title="Retention & privacy"
              description="How long verification data lives, and what is never stored."
              actions={
                <Button size="sm" variant="outline" onClick={() => setPurgeOpen(true)} icon={<Clock className="size-4" />}>
                  Run retention purge
                </Button>
              }
            />
            <CardBody>
              <dl className="divide-y divide-line">
                <PrivacyRow
                  label="Templates"
                  value="Encrypted 128-point descriptors in a protected store — never a photograph, never rendered, never downloadable by any role."
                />
                <PrivacyRow
                  label="Attempt audit"
                  value={`${settings.retentionDays} days, then purged automatically (run the purge above to apply it now). Oldest record: ${
                    stats.oldestAttemptAt ? formatDateTime(stats.oldestAttemptAt) : 'none'
                  }.`}
                />
                <PrivacyRow
                  label="Imagery"
                  value="Frames are processed in memory for the capture burst and discarded — nothing is uploaded or persisted."
                />
                <PrivacyRow
                  label="Access"
                  value="Lecturers and administrators see pass/fail status only. There is no bulk export of facial data anywhere in this product."
                />
                <PrivacyRow
                  label="Before deployment"
                  value="Complete a Data Protection Act (Ghana) impact assessment, publish the consent notice, and appoint an owner for deletion requests."
                />
              </dl>
            </CardBody>
          </Card>
        </div>
      )}

      {/* ============ STUDENTS ============ */}
      {tab === 'students' && (
        <Card className="overflow-hidden">
          <CardHeader
            title="Facial enrolment by student"
            description="Consent records and template status — no biometric data is shown here."
          />
          <TableToolbar search={query} onSearch={setQuery} placeholder="Search students…" />
          <DataTable
            columns={enrolmentColumns}
            rows={studentRows}
            getRowId={(r) => r.student.id}
            caption="Facial enrolment status per student"
            empty={
              <EmptyState
                icon={<Users className="size-7" />}
                title="No students match"
                description="Adjust the search to see enrolment status."
              />
            }
          />
        </Card>
      )}

      {/* ============ ATTEMPTS ============ */}
      {tab === 'attempts' && (
        <Card className="overflow-hidden">
          <CardHeader
            title="Verification attempt audit"
            description={`Every decision the service made, kept for ${settings.retentionDays} days.`}
            actions={
              <Button size="sm" variant="outline" onClick={() => setPurgeOpen(true)} icon={<Clock className="size-4" />}>
                Purge expired
              </Button>
            }
          />
          <TableToolbar search={query} onSearch={setQuery} placeholder="Search students or outcomes…" />
          <DataTable
            columns={attemptColumns}
            rows={attemptRows}
            getRowId={(r) => r.attempt.id}
            caption="Facial verification attempt audit trail"
            empty={
              <EmptyState
                icon={<ScanFace className="size-7" />}
                title="No attempts recorded yet"
                description="Decisions appear here as soon as students verify their identity."
              />
            }
          />
        </Card>
      )}

      {/* ============ POLICY ============ */}
      {tab === 'policy' && (
        <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
          <Card>
            <CardHeader
              title="Verification policy"
              description="Changes apply to every session immediately and are written to the audit log."
            />
            <CardBody className="space-y-5">
              <div className="rounded-xl border border-line bg-cream p-4">
                <Switch
                  checked={form.enabled}
                  onChange={(v) => setForm((f) => ({ ...f, enabled: v }))}
                  label="Facial verification enabled — when off, attendance uses only the QR and beacon layers"
                />
                {!isFaceScanAvailable() && (
                  <p className="mt-2 text-xs leading-relaxed text-warning">
                    Stored for when the hardware is ready — not enforced until the classroom ESP32
                    is connected.
                  </p>
                )}
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <Field
                  label="Match threshold (%)"
                  htmlFor="p-threshold"
                  hint={`A live face must score at least this much like the registered template (default 50).`}
                >
                  <Input
                    id="p-threshold"
                    type="number"
                    min={0}
                    max={100}
                    value={form.minSimilarity}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, minSimilarity: Number(e.target.value) }))
                    }
                  />
                </Field>

                <Field
                  label="Attempts per session"
                  htmlFor="p-attempts"
                  hint="Failed attempts before the student is locked out (1–10)."
                >
                  <Input
                    id="p-attempts"
                    type="number"
                    min={1}
                    max={10}
                    value={form.maxAttemptsPerSession}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, maxAttemptsPerSession: Number(e.target.value) }))
                    }
                  />
                </Field>

                <Field
                  label="Attempt retention (days)"
                  htmlFor="p-retention"
                  hint="Audit rows older than this are purged (7–3650)."
                >
                  <Input
                    id="p-retention"
                    type="number"
                    min={7}
                    max={3650}
                    value={form.retentionDays}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, retentionDays: Number(e.target.value) }))
                    }
                  />
                </Field>

                <Field
                  label="Consent notice version"
                  htmlFor="p-consent"
                  hint="Recorded with every enrolment decision."
                >
                  <Input
                    id="p-consent"
                    value={form.consentVersion}
                    onChange={(e) => setForm((f) => ({ ...f, consentVersion: e.target.value }))}
                  />
                </Field>
              </div>

              <div className="space-y-3 rounded-xl border border-line bg-cream-light p-4">
                <Switch
                  checked={form.livenessRequired}
                  onChange={(v) => setForm((f) => ({ ...f, livenessRequired: v }))}
                  label="Require a liveness challenge (blink) — defeats printed photos; not foolproof against video"
                />
                <Switch
                  checked={form.alternativeAllowed}
                  onChange={(v) => setForm((f) => ({ ...f, alternativeAllowed: v }))}
                  label="Allow the non-biometric alternative (lecturer-assisted identity check)"
                />
              </div>

              <Field
                label="Alternative path note"
                htmlFor="p-alt-note"
                hint="Shown to students who decline or cannot use face verification."
              >
                <Textarea
                  id="p-alt-note"
                  rows={3}
                  value={form.alternativeNote}
                  onChange={(e) => setForm((f) => ({ ...f, alternativeNote: e.target.value }))}
                />
              </Field>

              <div className="flex flex-wrap gap-2">
                <Button onClick={savePolicy} loading={saving} icon={<ShieldCheck className="size-4" />}>
                  Save policy
                </Button>
                <Button variant="ghost" onClick={() => setForm(biometricSettings(db))}>
                  Reset changes
                </Button>
              </div>
            </CardBody>
          </Card>

          <div className="space-y-4">
            <Card>
              <CardHeader title="Consent copy (verbatim)" description="The consent text recorded with every enrolment decision." />
              <CardBody>
                <p className="rounded-lg border border-line bg-cream p-3.5 text-sm leading-relaxed text-muted">
                  {FACE_ENROLMENT_EXPLANATION}
                </p>
                <p className="mt-3 text-xs leading-relaxed text-muted">
                  Consent version in force: <strong className="text-ink">v{settings.consentVersion}</strong>.
                  Bumping the version asks every student to re-consent at their next enrolment.
                </p>
              </CardBody>
            </Card>

            <Card>
              <CardHeader title="Limits, stated honestly" />
              <CardBody>
                <ul className="space-y-2.5 text-sm leading-relaxed text-muted">
                  <li className="flex gap-2">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
                    Facial verification <strong className="text-ink">is not foolproof</strong> — it
                    raises the cost of impersonation, it does not eliminate it.
                  </li>
                  <li className="flex gap-2">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
                    Liveness is a blink check, not certified presentation-attack detection.
                  </li>
                </ul>
              </CardBody>
            </Card>
          </div>
        </div>
      )}

      {/* ============ DIALOGS ============ */}
      <Modal
        open={purgeOpen}
        onClose={() => setPurgeOpen(false)}
        title="Run the retention purge?"
        description={`Attempt audit rows older than ${settings.retentionDays} days will be removed permanently. Templates are not affected.`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setPurgeOpen(false)}>
              Cancel
            </Button>
            <Button onClick={purge} icon={<Trash2 className="size-4" />}>
              Purge now
            </Button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-muted">
          This applies the configured retention policy immediately. The purge itself is written
          to the audit log with your name.
        </p>
      </Modal>

      <Modal
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        title="Delete this facial template?"
        description={`${deleteTarget?.name ?? 'This student'} will need to register again to use face verification. Attendance history is unaffected, and the deletion is audited.`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={removeTemplate} icon={<Trash2 className="size-4" />}>
              Delete template
            </Button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-muted">
          Until a new face is registered, this student's attendance relies on the
          lecturer-assisted identity check.
        </p>
      </Modal>
    </div>
  )
}

function OutcomeBadge({ attempt }: { attempt: FaceAttempt }) {
  switch (attempt.outcome) {
    case 'pass':
      return (
        <Badge tone="success" icon={<span aria-hidden="true">✓</span>}>
          Passed
        </Badge>
      )
    case 'fail':
      return (
        <Badge tone="danger" icon={<span aria-hidden="true">✕</span>}>
          Failed
        </Badge>
      )
    case 'rate_limited':
      return (
        <Badge tone="warning" icon={<span aria-hidden="true">◐</span>}>
          Rate limited
        </Badge>
      )
    default:
      return (
        <Badge tone="info" icon={<span aria-hidden="true">◆</span>}>
          Assisted approval
        </Badge>
      )
  }
}

function PrivacyRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5 py-3 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6">
      <dt className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</dt>
      <dd className="text-sm leading-relaxed text-ink sm:max-w-xl sm:text-right">{value}</dd>
    </div>
  )
}
