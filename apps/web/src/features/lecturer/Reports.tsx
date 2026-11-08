import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import { Download, FileSpreadsheet, FileText, GraduationCap, Info } from 'lucide-react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { Button } from '@/components/ui/Button'
import { Card, CardBody, CardHeader } from '@/components/ui/Card'
import { Field, Select } from '@/components/ui/Form'
import { DataTable, type Column } from '@/components/ui/Table'
import { EmptyState, StatCard } from '@/components/ui/Feedback'
import { useAuth } from '@/store/AuthProvider'
import { useStore } from '@/store/StoreProvider'
import { useToast } from '@/components/ui/Toast'
import { classViewsForLecturer, rosterForSection } from '@/services/classes'
import { attendanceTrend, sessionRowsForSection } from '@/services/attendance'
import { downloadCsv, downloadExcel, downloadPdf } from '@/lib/export'
import { formatDate, formatPercent } from '@/lib/format'

export default function Reports() {
  const { session } = useAuth()
  const { db } = useStore()
  const toast = useToast()

  const lecturerId = session?.lecturerId ?? ''
  const classes = useMemo(
    () => (lecturerId ? classViewsForLecturer(db, lecturerId) : []),
    [db, lecturerId],
  )

  const [sectionId, setSectionId] = useState(classes[0]?.section.id ?? '')
  const selected = classes.find((c) => c.section.id === sectionId) ?? classes[0] ?? null

  const roster = useMemo(
    () => (selected ? rosterForSection(db, selected.section.id) : []),
    [db, selected],
  )
  const trend = useMemo(
    () => (selected ? attendanceTrend(db, selected.section.id, 6) : []),
    [db, selected],
  )
  const sessions = useMemo(
    () => (selected ? sessionRowsForSection(db, selected.section.id) : []),
    [db, selected],
  )

  const summary = useMemo(() => {
    if (!selected) return null
    const attended = roster.reduce((n, r) => n + r.attended, 0)
    const possible = roster.reduce((n, r) => n + r.sessionCount, 0)
    const perfect = roster.filter((r) => r.sessionCount > 0 && r.rate === 100).length
    const atRisk = roster.filter((r) => r.sessionCount > 0 && r.rate < 50).length
    return {
      rate: possible ? Math.round((attended / possible) * 100) : 0,
      perfect,
      atRisk,
      sessions: sessions.length,
    }
  }, [roster, selected, sessions])

  if (classes.length === 0 || !selected || !summary) {
    return (
      <EmptyState
        icon={<GraduationCap className="size-7" />}
        title="No classes to report on"
        description="Reports are generated per class. Assign yourself to a class section first."
        action={
          <Link to="/lecturer/classes">
            <Button variant="outline">Go to my classes</Button>
          </Link>
        }
      />
    )
  }

  const institution = db.settings.institutionName || 'ROBOHUB Attendance System'

  const exportRows = roster.map((r) => [
    r.student.universityId,
    r.student.fullName,
    r.student.programme,
    r.student.level,
    r.enrolment.status,
    r.attended,
    r.sessionCount,
    r.rate,
  ])
  const exportHeaders = [
    'University ID',
    'Full name',
    'Programme',
    'Level',
    'Enrolment',
    'Sessions attended',
    'Sessions run',
    'Attendance %',
  ]

  function fileStem(): string {
    return `robohub-${selected!.course.code.replace(/\s+/g, '-')}-${selected!.section.name.replace(/\s+/g, '-').toLowerCase()}-attendance`
  }

  async function toCsv() {
    downloadCsv(fileStem(), exportHeaders, exportRows)
    toast.success('CSV downloaded')
  }

  async function toExcel() {
    await downloadExcel(fileStem(), 'Attendance', exportHeaders, exportRows)
    toast.success('Excel workbook downloaded')
  }

  function toPdf() {
    downloadPdf(
      fileStem(),
      `${selected!.course.code} ${selected!.section.name} — Attendance report`,
      `${selected!.course.title} · ${summary!.sessions} sessions · ${summary!.rate}% average`,
      exportHeaders,
      exportRows,
      institution,
    )
    toast.success('PDF downloaded')
  }

  const columns: Column<(typeof roster)[number]>[] = [
    {
      key: 'student',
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
      key: 'programme',
      header: 'Programme',
      sortValue: (r) => r.student.programme,
      hideOnMobile: true,
      render: (r) => (
        <div>
          <p className="text-ink">{r.student.programme}</p>
          <p className="text-xs text-muted">Level {r.student.level}</p>
        </div>
      ),
    },
    {
      key: 'attended',
      header: 'Attended',
      sortValue: (r) => r.attended,
      align: 'right',
      render: (r) => (
        <span className="tabular text-ink">
          {r.attended}/{r.sessionCount}
        </span>
      ),
    },
    {
      key: 'rate',
      header: 'Rate',
      sortValue: (r) => r.rate,
      align: 'right',
      render: (r) => (
        <span
          className={`font-bold tabular ${
            r.rate >= 75 ? 'text-success' : r.rate >= 50 ? 'text-warning' : 'text-danger'
          }`}
        >
          {r.sessionCount ? formatPercent(r.rate) : '—'}
        </span>
      ),
    },
    {
      key: 'flag',
      header: 'Standing',
      render: (r) =>
        r.sessionCount === 0 ? (
          <span className="text-xs text-muted">No sessions yet</span>
        ) : r.rate < 50 ? (
          <span className="text-xs font-semibold text-danger">Below 50% — follow up</span>
        ) : r.rate === 100 ? (
          <span className="text-xs font-semibold text-success">Perfect record</span>
        ) : (
          <span className="text-xs text-muted">On track</span>
        ),
    },
  ]

  return (
    <div className="space-y-6">
      {/* Selector */}
      <Card>
        <CardBody className="flex flex-col gap-4 sm:flex-row sm:items-end">
          <Field label="Class to analyse" htmlFor="report-class" className="flex-1">
            <Select id="report-class" value={selected.section.id} onChange={(e) => setSectionId(e.target.value)}>
              {classes.map((c) => (
                <option key={c.section.id} value={c.section.id}>
                  {c.course.code} — {c.section.name} ({c.course.title})
                </option>
              ))}
            </Select>
          </Field>

          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="md" onClick={toCsv} icon={<Download className="size-4" />}>
              CSV
            </Button>
            <Button variant="outline" size="md" onClick={toExcel} icon={<FileSpreadsheet className="size-4" />}>
              Excel
            </Button>
            <Button size="md" onClick={toPdf} icon={<FileText className="size-4" />}>
              PDF
            </Button>
          </div>
        </CardBody>
      </Card>

      {/* Stats */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Average attendance" value={summary.rate} suffix="%" icon={<GraduationCap className="size-5" />} tone={summary.rate >= 75 ? 'success' : 'warning'} />
        <StatCard label="Sessions analysed" value={summary.sessions} icon={<Download className="size-5" />} tone="brand" />
        <StatCard label="Perfect records" value={summary.perfect} icon={<GraduationCap className="size-5" />} tone="success" hint="Attended every session" />
        <StatCard label="Below 50%" value={summary.atRisk} icon={<Info className="size-5" />} tone={summary.atRisk ? 'warning' : 'default'} hint="Students to follow up with" />
      </div>

      {/* Chart */}
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title="Weekly attendance" description="Percentage present, last six weeks" />
          <CardBody>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={trend} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E6E2D8" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#777777' }} tickLine={false} axisLine={false} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#777777' }} tickLine={false} axisLine={false} />
                  <Tooltip
                    cursor={{ fill: 'rgba(198,40,40,0.06)' }}
                    contentStyle={{
                      borderRadius: 12,
                      border: '1px solid #E6E2D8',
                      fontSize: 12,
                      boxShadow: '0 12px 30px -16px rgba(17,17,17,0.35)',
                    }}
                    formatter={(value) => [`${value}%`, 'Attendance']}
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="value" name="Attendance" fill="#C62828" radius={[6, 6, 0, 0]} maxBarSize={42} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Session breakdown" description="Every session included in this report" />
          <CardBody className="space-y-2.5">
            {sessions.slice(0, 7).map((s) => (
              <motion.div
                key={s.session.id}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                className="flex items-center gap-3"
              >
                <span className="w-20 shrink-0 text-xs text-muted">{formatDate(s.session.startsAt)}</span>
                <span className="h-2.5 flex-1 overflow-hidden rounded-full bg-ink/8">
                  <motion.span
                    className="block h-2.5 rounded-full bg-brand"
                    initial={{ width: 0 }}
                    animate={{ width: `${s.rate}%` }}
                    transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
                  />
                </span>
                <span className="w-20 shrink-0 text-right text-xs font-bold tabular text-ink">
                  {s.present}/{s.enrolled}
                </span>
              </motion.div>
            ))}
            {sessions.length === 0 && (
              <p className="py-6 text-center text-sm text-muted">No sessions have been run yet.</p>
            )}
          </CardBody>
        </Card>
      </div>

      {/* Student table */}
      <Card>
        <CardHeader
          title="Student attendance"
          description={`Generated for ${institution} · ${selected.course.code} ${selected.section.name}`}
          actions={<span className="text-xs text-muted">Auto-updating</span>}
        />
        <DataTable
          columns={columns}
          rows={roster}
          getRowId={(r) => r.enrolment.id}
          caption={`Attendance report for ${selected.course.code}`}
          empty={
            <EmptyState
              icon={<GraduationCap className="size-7" />}
              title="No students enrolled"
              description="Share an enrolment link so students can join this class."
            />
          }
        />
      </Card>

      <p className="text-xs leading-relaxed text-muted">
        Reports exclude sessions with no enrolled students. Exports carry the institution name
        recorded in settings — complete first-run setup if it is still blank.
      </p>
    </div>
  )
}
