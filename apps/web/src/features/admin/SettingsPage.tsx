import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  DatabaseBackup,
  Download,
  FileJson,
  GraduationCap,
  ListChecks,
  RotateCcw,
  Save,
  ShieldCheck,
  Upload,
} from 'lucide-react'
import { Card, CardBody, CardHeader } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Field, FormError, Input, Switch } from '@/components/ui/Form'
import { DemoBadge } from '@/components/ui/DemoBadge'
import { useAuth } from '@/store/AuthProvider'
import { useStore } from '@/store/StoreProvider'
import { useToast } from '@/components/ui/Toast'
import { saveSettings } from '@/services/admin'
import type { Actor } from '@/services/core'
import { STORAGE_KEY, STORAGE_VERSION } from '@/store/db'
import { formatDate } from '@/lib/format'

const ease = [0.22, 1, 0.36, 1] as const

/* ------------------------------------------------------------------ */
/* First-run wizard                                                    */
/* ------------------------------------------------------------------ */

const STEPS = [
  { id: 'institution', label: 'Institution', icon: <Building2 className="size-4" /> },
  { id: 'academic', label: 'Academic defaults', icon: <GraduationCap className="size-4" /> },
  { id: 'rules', label: 'Attendance rules', icon: <ListChecks className="size-4" /> },
]

function SetupWizard({ actor, onDone }: { actor: Actor; onDone: () => void }) {
  const { db, update } = useStore()
  const toast = useToast()

  const [step, setStep] = useState(0)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const [institutionName, setInstitutionName] = useState(db.settings.institutionName)
  const [institutionTagline, setInstitutionTagline] = useState(db.settings.institutionTagline)
  const [duration, setDuration] = useState(db.settings.defaultDurationMinutes)
  const [qrExpiry, setQrExpiry] = useState(db.settings.qrExpiryMinutes)
  const [approval, setApproval] = useState(db.settings.requiresEnrolmentApproval)
  const [window_, setWindow] = useState(db.settings.attendanceWindowSizeMinutes)
  const [minRssi, setMinRssi] = useState(db.settings.minRssi)

  function next(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    if (step === 0 && !institutionName.trim()) {
      setError('Enter the institution name — it appears on reports and exports.')
      return
    }
    if (step === 1 && (duration < 5 || duration > 240)) {
      setError('Session length must be between 5 and 240 minutes.')
      return
    }
    if (step === 1 && (qrExpiry < 1 || qrExpiry > duration)) {
      setError('QR expiry must be at least 1 minute and cannot exceed the session length.')
      return
    }
    setStep((s) => Math.min(STEPS.length - 1, s + 1))
  }

  async function finish() {
    setError('')
    if (window_ < 1 || window_ > 60) {
      setError('The check-in window must be between 1 and 60 minutes.')
      return
    }
    setBusy(true)
    try {
      await update((d) =>
        saveSettings(
          d,
          {
            institutionName: institutionName.trim(),
            institutionTagline: institutionTagline.trim(),
            defaultDurationMinutes: duration,
            qrExpiryMinutes: qrExpiry,
            requiresEnrolmentApproval: approval,
            attendanceWindowSizeMinutes: window_,
            minRssi,
            setupComplete: true,
          },
          actor,
        ),
      )
      toast.success('Setup complete', `${institutionName.trim()} is configured.`)
      onDone()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the settings.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="overflow-hidden">
      <div className="border-b border-line bg-cream-light px-5 py-4">
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-brand">First-run setup</p>
        <h2 className="mt-1 font-display text-xl font-extrabold text-ink">
          Tell us about your institution
        </h2>
        <p className="mt-1 text-sm text-muted">
          Three short steps. You can change any of this later from Settings.
        </p>

        {/* Stepper */}
        <ol className="mt-4 flex flex-wrap gap-2" aria-label="Setup progress">
          {STEPS.map((s, i) => (
            <li
              key={s.id}
              aria-current={i === step ? 'step' : undefined}
              className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold ${
                i === step
                  ? 'border-brand bg-brand-soft text-brand'
                  : i < step
                    ? 'border-success/30 bg-success-soft text-success'
                    : 'border-line bg-white text-muted'
              }`}
            >
              {i < step ? (
                <CheckCircle2 className="size-3.5" aria-hidden="true" />
              ) : (
                <span className="tabular">{i + 1}</span>
              )}
              {s.label}
            </li>
          ))}
        </ol>
      </div>

      <form onSubmit={step === STEPS.length - 1 ? finish : next} noValidate>
        <CardBody className="space-y-4">
          <FormError message={error} />

          {step === 0 && (
            <motion.div
              initial={{ opacity: 0, x: 12 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.3, ease }}
              className="space-y-4"
            >
              <Field
                label="Institution name"
                htmlFor="inst-name"
                required
                hint="Appears on every PDF, Excel export and report letterhead."
              >
                <Input
                  id="inst-name"
                  value={institutionName}
                  onChange={(e) => setInstitutionName(e.target.value)}
                  placeholder="e.g. Robohub Institute of Technology"
                  required
                  autoFocus
                />
              </Field>
              <Field
                label="Short tagline (optional)"
                htmlFor="inst-tag"
                hint="A few words under the institution name."
              >
                <Input
                  id="inst-tag"
                  value={institutionTagline}
                  onChange={(e) => setInstitutionTagline(e.target.value)}
                  placeholder="e.g. Office of the Registrar"
                />
              </Field>
              <div className="rounded-xl border border-line bg-cream-light px-4 py-3 text-xs leading-relaxed text-muted">
                This build is a frontend preview: no name is pre-filled and no affiliation is
                implied. Everything you enter here stays in this browser until a backend is
                connected.
              </div>
            </motion.div>
          )}

          {step === 1 && (
            <motion.div
              initial={{ opacity: 0, x: 12 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.3, ease }}
              className="space-y-4"
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Default session length (minutes)" htmlFor="w-duration" required hint="5–240">
                  <Input
                    id="w-duration"
                    type="number"
                    min={5}
                    max={240}
                    value={duration}
                    onChange={(e) => setDuration(Number(e.target.value))}
                  />
                </Field>
                <Field label="QR code expiry (minutes)" htmlFor="w-qr" required hint="Codes rotate automatically">
                  <Input
                    id="w-qr"
                    type="number"
                    min={1}
                    max={240}
                    value={qrExpiry}
                    onChange={(e) => setQrExpiry(Number(e.target.value))}
                  />
                </Field>
              </div>
              <div className="rounded-xl border border-line bg-cream-light px-4 py-3 text-xs leading-relaxed text-muted">
                Lecturers can override the session length whenever they start a session. The
                academic year and semester are set separately —{' '}
                <Link to="/admin/academic" className="font-semibold text-brand">
                  Academic year
                </Link>
                .
              </div>
            </motion.div>
          )}

          {step === 2 && (
            <motion.div
              initial={{ opacity: 0, x: 12 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.3, ease }}
              className="space-y-4"
            >
              <div className="flex items-start justify-between gap-4 rounded-xl border border-line bg-cream-light px-4 py-3">
                <div>
                  <p className="text-sm font-semibold text-ink">Enrolment approval</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-muted">
                    Off by default: students who open the class link are enrolled immediately.
                    Turn it on to review each request first.
                  </p>
                </div>
                <Switch
                  checked={approval}
                  onChange={setApproval}
                  label="Require enrolment approval"
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Check-in window (minutes)" htmlFor="w-window" required hint="How long a student may check in after the start">
                  <Input
                    id="w-window"
                    type="number"
                    min={1}
                    max={60}
                    value={window_}
                    onChange={(e) => setWindow(Number(e.target.value))}
                  />
                </Field>
                <Field label="Minimum beacon signal (dBm)" htmlFor="w-rssi" required hint="Higher = stricter. -70 is a typical classroom value.">
                  <Input
                    id="w-rssi"
                    type="number"
                    min={-100}
                    max={-20}
                    value={minRssi}
                    onChange={(e) => setMinRssi(Number(e.target.value))}
                  />
                </Field>
              </div>

              <div className="rounded-xl border border-warning/30 bg-warning-soft px-4 py-3 text-xs leading-relaxed text-warning">
                <AlertTriangle className="mr-1.5 inline size-3.5" aria-hidden="true" />
                Verification rules are enforced in the browser for now. The API must repeat every
                one of these checks server-side — see docs/BACKEND-DEFERRAL.md.
              </div>
            </motion.div>
          )}
        </CardBody>

        <div className="flex items-center justify-between gap-3 border-t border-line px-5 py-4">
          <Button
            type="button"
            variant="ghost"
            onClick={() => setStep((s) => Math.max(0, s - 1))}
            disabled={step === 0}
            title={step === 0 ? "You're on the first step — there's nothing to go back to" : undefined}
          >
            Back
          </Button>
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted">Step {step + 1} of {STEPS.length}</span>
            {step === STEPS.length - 1 ? (
              <Button type="submit" loading={busy} icon={<CheckCircle2 className="size-4" />}>
                Finish setup
              </Button>
            ) : (
              <Button type="submit" iconRight={<Save className="size-4" />}>
                Continue
              </Button>
            )}
          </div>
        </div>
      </form>
    </Card>
  )
}

/* ------------------------------------------------------------------ */
/* Settings screen                                                     */
/* ------------------------------------------------------------------ */

export default function SettingsPage() {
  const { session } = useAuth()
  const { db, update, resetDemoData, demoMode } = useStore()
  const toast = useToast()
  const fileRef = useRef<HTMLInputElement>(null)

  const actor: Actor = {
    id: session?.userId ?? 'admin',
    role: session?.role ?? 'admin',
    name: session?.displayName ?? 'Administrator',
  }

  /* Editable rule values */
  const [duration, setDuration] = useState(db.settings.defaultDurationMinutes)
  const [qrExpiry, setQrExpiry] = useState(db.settings.qrExpiryMinutes)
  const [approval, setApproval] = useState(db.settings.requiresEnrolmentApproval)
  const [window_, setWindow] = useState(db.settings.attendanceWindowSizeMinutes)
  const [minRssi, setMinRssi] = useState(db.settings.minRssi)
  const [institutionName, setInstitutionName] = useState(db.settings.institutionName)
  const [institutionTagline, setInstitutionTagline] = useState(db.settings.institutionTagline)
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState(false)

  if (!db.settings.setupComplete) {
    return (
      <SetupWizard
        actor={actor}
        onDone={() => window.setTimeout(() => window.location.reload(), 700)}
      />
    )
  }

  async function saveRules(e: React.FormEvent) {
    e.preventDefault()
    setFormError('')
    if (qrExpiry < 1 || qrExpiry > duration) {
      setFormError('QR expiry must be at least 1 minute and no longer than the session length.')
      return
    }
    if (window_ < 1 || window_ > 60) {
      setFormError('The check-in window must be between 1 and 60 minutes.')
      return
    }
    setBusy(true)
    try {
      await update((d) =>
        saveSettings(
          d,
          {
            institutionName: institutionName.trim(),
            institutionTagline: institutionTagline.trim(),
            defaultDurationMinutes: duration,
            qrExpiryMinutes: qrExpiry,
            requiresEnrolmentApproval: approval,
            attendanceWindowSizeMinutes: window_,
            minRssi,
          },
          actor,
        ),
      )
      toast.success('Settings saved', 'Every screen now uses the updated rules.')
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not save the settings.')
    } finally {
      setBusy(false)
    }
  }

  /* ---------------- Data ---------------- */

  function exportJson() {
    const blob = new Blob([JSON.stringify(db, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    const p = (n: number) => String(n).padStart(2, '0')
    const d = new Date()
    a.href = url
    a.download = `robohub-export-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}.json`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    toast.success('Export downloaded', 'A full JSON snapshot of this browser’s data was saved.')
  }

  async function importJson(file: File) {
    try {
      const text = await file.text()
      const parsed = JSON.parse(text) as { version?: number; users?: unknown[] }
      if (parsed.version !== STORAGE_VERSION || !Array.isArray(parsed.users)) {
        toast.error('Not a valid export', 'The file is not a ROBOHUB Attendance snapshot.')
        return
      }
      if (
        !window.confirm(
          'Importing replaces everything currently stored in this browser. Continue?',
        )
      ) {
        return
      }
      const incoming = parsed as unknown as Record<string, unknown>
      update((draft) => {
        const target = draft as unknown as Record<string, unknown>
        for (const key of Object.keys(target)) {
          if (key in incoming) target[key] = incoming[key]
        }
        return draft
      })
      toast.success('Data imported', 'The snapshot is now active in this browser.')
      setTimeout(() => window.location.reload(), 600)
    } catch {
      toast.error('Import failed', 'That file could not be read as JSON.')
    }
  }

  function resetDemo() {
    if (
      !window.confirm(
        'Reset demo data? Every record you have created or changed in this browser is replaced by the original sample dataset.',
      )
    )
      return
    resetDemoData()
    toast.info('Demo data restored', 'The original sample dataset is back.')
    setTimeout(() => window.location.reload(), 600)
  }

  const currentYear = db.academicYears.find((y) => y.isCurrent)
  const currentSemester = db.semesters.find((s) => s.isCurrent)

  return (
    <div className="space-y-6">
      {/* Setup reminder */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-success/30 bg-success-soft px-4 py-3">
        <CheckCircle2 className="size-4 shrink-0 text-success" aria-hidden="true" />
        <p className="text-sm font-semibold text-success">
          First-run setup complete — {db.settings.institutionName || 'institution unnamed'}
        </p>
        <Badge tone="neutral">{currentYear?.name ?? 'No academic year'}</Badge>
        <Badge tone="neutral">{currentSemester?.name ?? 'No semester'}</Badge>
        <DemoBadge className="ml-auto" />
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        {/* Identity */}
        <Card>
          <CardHeader
            title="Institution identity"
            description="Used on every report, export and letterhead"
            actions={<Building2 className="size-5 text-brand" aria-hidden="true" />}
          />
          <CardBody>
            <form id="identity-form" onSubmit={saveRules} className="space-y-4" noValidate>
              <FormError message={formError} />
              <Field label="Institution name" htmlFor="set-name" required>
                <Input
                  id="set-name"
                  value={institutionName}
                  onChange={(e) => setInstitutionName(e.target.value)}
                  required
                />
              </Field>
              <Field label="Tagline" htmlFor="set-tag">
                <Input
                  id="set-tag"
                  value={institutionTagline}
                  onChange={(e) => setInstitutionTagline(e.target.value)}
                />
              </Field>
              <div className="rounded-lg bg-cream px-3.5 py-2.5 text-xs leading-relaxed text-muted">
                <strong className="text-ink">Logo:</strong> drop the supplied file at{' '}
                <code className="rounded bg-white px-1 py-0.5">apps/web/public/logo/robohub-logo.png</code>{' '}
                and it is served unchanged. The logo is never recoloured or cropped — on dark
                surfaces it is placed on a cream container instead.
              </div>
            </form>
          </CardBody>
        </Card>

        {/* Attendance rules */}
        <Card>
          <CardHeader
            title="Attendance rules"
            description="Defaults applied to every new session"
            actions={<ShieldCheck className="size-5 text-brand" aria-hidden="true" />}
          />
          <CardBody className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Session length (minutes)" htmlFor="set-duration" required>
                <Input
                  id="set-duration"
                  type="number"
                  min={5}
                  max={240}
                  value={duration}
                  onChange={(e) => setDuration(Number(e.target.value))}
                />
              </Field>
              <Field label="QR expiry (minutes)" htmlFor="set-qr" required>
                <Input
                  id="set-qr"
                  type="number"
                  min={1}
                  max={240}
                  value={qrExpiry}
                  onChange={(e) => setQrExpiry(Number(e.target.value))}
                />
              </Field>
              <Field label="Check-in window (minutes)" htmlFor="set-window" required>
                <Input
                  id="set-window"
                  type="number"
                  min={1}
                  max={60}
                  value={window_}
                  onChange={(e) => setWindow(Number(e.target.value))}
                />
              </Field>
              <Field label="Minimum signal (dBm)" htmlFor="set-rssi" required>
                <Input
                  id="set-rssi"
                  type="number"
                  min={-100}
                  max={-20}
                  value={minRssi}
                  onChange={(e) => setMinRssi(Number(e.target.value))}
                />
              </Field>
            </div>

            <div className="flex items-start justify-between gap-4 rounded-xl border border-line bg-cream-light px-4 py-3">
              <div>
                <p className="text-sm font-semibold text-ink">Enrolment approval</p>
                <p className="mt-0.5 text-xs leading-relaxed text-muted">
                  Default is off. Turning it on makes every class require approval unless a class
                  overrides it.
                </p>
              </div>
              <Switch checked={approval} onChange={setApproval} label="Require enrolment approval" />
            </div>

            <div className="flex justify-end">
              <Button type="submit" form="identity-form" loading={busy} icon={<Save className="size-4" />}>
                Save changes
              </Button>
            </div>
          </CardBody>
        </Card>
      </div>

      {/* Data */}
      <Card>
        <CardHeader
          title="Data & demo controls"
          description="Everything lives in this browser while the backend is deferred"
          actions={<DatabaseBackup className="size-5 text-brand" aria-hidden="true" />}
        />
        <CardBody className="space-y-4">
          <div className="grid gap-3 md:grid-cols-3">
            <button
              type="button"
              onClick={exportJson}
              className="group rounded-xl border border-line bg-cream-light px-4 py-3.5 text-left transition-colors hover:border-brand/40 hover:bg-white"
            >
              <Download className="size-4 text-brand" aria-hidden="true" />
              <p className="mt-2 text-sm font-semibold text-ink">Export JSON</p>
              <p className="mt-0.5 text-xs leading-relaxed text-muted">
                Download a complete snapshot of users, classes and attendance records.
              </p>
            </button>

            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="group rounded-xl border border-line bg-cream-light px-4 py-3.5 text-left transition-colors hover:border-brand/40 hover:bg-white"
            >
              <Upload className="size-4 text-brand" aria-hidden="true" />
              <p className="mt-2 text-sm font-semibold text-ink">Import JSON</p>
              <p className="mt-0.5 text-xs leading-relaxed text-muted">
                Restore a snapshot. It replaces everything currently in this browser.
              </p>
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              className="sr-only"
              aria-label="Import a ROBOHUB data snapshot"
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) void importJson(file)
                e.target.value = ''
              }}
            />

            <button
              type="button"
              onClick={resetDemo}
              className="group rounded-xl border border-danger/30 bg-danger-soft px-4 py-3.5 text-left transition-colors hover:border-danger/60"
            >
              <RotateCcw className="size-4 text-danger" aria-hidden="true" />
              <p className="mt-2 text-sm font-semibold text-ink">Reset demo data</p>
              <p className="mt-0.5 text-xs leading-relaxed text-muted">
                Throw away local changes and rebuild the original sample dataset.
              </p>
            </button>
          </div>

          <div className="rounded-xl border border-line bg-cream px-4 py-3 text-xs leading-relaxed text-muted">
            <FileJson className="mr-1.5 inline size-3.5 text-brand" aria-hidden="true" />
            Storage key <code className="rounded bg-white px-1 py-0.5">{STORAGE_KEY}</code> ·
            format version {STORAGE_VERSION} · snapshot taken {formatDate(new Date().toISOString())} ·{' '}
            {db.users.length} accounts, {db.sections.length} classes, {db.records.length} attendance
            records · demo mode {demoMode ? 'on' : 'off'}. JSON export/import is the stand-in for
            real backups until PostgreSQL arrives.
          </div>
        </CardBody>
      </Card>

      {/* Honest limitations */}
      <Card>
        <CardHeader
          title="Known limitations of this build"
          description="Recorded so nothing here is mistaken for production hardening"
        />
        <CardBody className="space-y-2.5 text-sm leading-relaxed text-muted">
          <p className="flex gap-2.5">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
            Data is stored in this browser only — clearing site data removes it.
          </p>
          <p className="flex gap-2.5">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
            Permissions are enforced in the client. The API must re-check every one of them.
          </p>
          <p className="flex gap-2.5">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
            Passwords use a salted SHA-256 digest as a stand-in for argon2/bcrypt.
          </p>
          <p className="flex gap-2.5">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
            Bluetooth scanning is simulated in the browser; the native app reads real RSSI.
          </p>
        </CardBody>
      </Card>
    </div>
  )
}
