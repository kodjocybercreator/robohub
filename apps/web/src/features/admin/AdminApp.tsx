import { lazy, Suspense } from 'react'
import { Link, Outlet, Route, Routes } from 'react-router-dom'
import {
  AlertTriangle,
  Bluetooth,
  BookOpen,
  Building2,
  CalendarDays,
  Fingerprint,
  GaugeCircle,
  GraduationCap,
  LayoutList,
  ListChecks,
  ScrollText,
  Settings as SettingsIcon,
  ShieldCheck,
  UserSquare2,
  Users,
} from 'lucide-react'
import { RequireAuth } from '@/components/RequireAuth'
import { PageLoader } from '@/components/ui/PageLoader'
import { RoleShell } from '@/layouts/RoleShell'
import type { NavItem } from '@/layouts/AppShell'
import { useStore } from '@/store/StoreProvider'

const AdminDashboard = lazy(() => import('./AdminDashboard'))
const Students = lazy(() => import('./Students'))
const Lecturers = lazy(() => import('./Lecturers'))
const Courses = lazy(() => import('./Courses'))
const Sections = lazy(() => import('./Sections'))
const Classrooms = lazy(() => import('./Classrooms'))
const Devices = lazy(() => import('./Devices'))
const Enrolments = lazy(() => import('./Enrolments'))
const AcademicYear = lazy(() => import('./AcademicYear'))
const Biometrics = lazy(() => import('./Biometrics'))
const SettingsPage = lazy(() => import('./SettingsPage'))
const Roles = lazy(() => import('./Roles'))
const AuditLog = lazy(() => import('./AuditLog'))
const ProfilePage = lazy(() => import('@/features/account/ProfilePage'))

const nav: NavItem[] = [
  { label: 'Dashboard', href: '/admin', icon: GaugeCircle, end: true },
  { label: 'Students', href: '/admin/students', icon: Users },
  { label: 'Lecturers', href: '/admin/lecturers', icon: GraduationCap },
  { label: 'Courses', href: '/admin/courses', icon: BookOpen },
  { label: 'Class sections', href: '/admin/sections', icon: LayoutList },
  { label: 'Classrooms', href: '/admin/classrooms', icon: Building2 },
  { label: 'Beacons', href: '/admin/devices', icon: Bluetooth },
  { label: 'Enrolments', href: '/admin/enrolments', icon: ListChecks },
  { label: 'Academic year', href: '/admin/academic', icon: CalendarDays },
  { label: 'Biometrics', href: '/admin/biometrics', icon: Fingerprint },
  { label: 'Settings', href: '/admin/settings', icon: SettingsIcon },
  { label: 'Roles & access', href: '/admin/roles', icon: ShieldCheck },
  { label: 'Audit log', href: '/admin/audit', icon: ScrollText },
  { label: 'Profile', href: '/admin/profile', icon: UserSquare2 },
]

function resolve(pathname: string) {
  const section = pathname.split('/')[2] ?? ''
  const map: Record<string, { heading: string; subheading?: string }> = {
    '': {
      heading: 'Platform overview',
      subheading: 'Enrolment, sessions and infrastructure across the institution',
    },
    students: { heading: 'Students', subheading: 'University records, activation and PIN resets' },
    lecturers: { heading: 'Lecturers & staff', subheading: 'Teaching accounts and departmental placement' },
    courses: { heading: 'Courses', subheading: 'The course catalogue for the current programme' },
    sections: { heading: 'Class sections', subheading: 'Create classes, assign lecturers and set timetables' },
    classrooms: { heading: 'Classrooms', subheading: 'Rooms, buildings and seating capacity' },
    devices: { heading: 'Beacons', subheading: 'ESP32 classroom devices, advertising state and battery' },
    enrolments: { heading: 'Enrolments', subheading: 'Platform-wide requests, rosters and invitation links' },
    academic: { heading: 'Academic year', subheading: 'Years, semesters and the active teaching term' },
    biometrics: {
      heading: 'Biometrics',
      subheading: 'Facial enrolment coverage, verification audit and policy',
    },
    settings: { heading: 'Settings', subheading: 'Institution identity, attendance rules and data export' },
    roles: { heading: 'Roles & access', subheading: 'Permission matrix and account status' },
    audit: { heading: 'Audit log', subheading: 'Every significant action, newest first' },
    profile: { heading: 'My profile', subheading: 'Account and security settings' },
  }
  return map[section] ?? { heading: 'Administration' }
}

/**
 * Blocks nothing, but never lets first-run setup pass unnoticed: every
 * administrator screen carries the prompt until the institution record exists.
 */
function SetupGate() {
  const { db } = useStore()
  if (db.settings.setupComplete) return <Outlet />

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-4 rounded-2xl border border-warning/40 bg-warning-soft px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 rounded-lg bg-warning/15 p-2 text-warning" aria-hidden="true">
            <AlertTriangle className="size-5" />
          </span>
          <div>
            <p className="font-display text-sm font-bold text-ink">
              Finish first-run setup before you add data
            </p>
            <p className="mt-0.5 text-sm leading-relaxed text-muted">
              Enter your institution name and academic defaults — reports, exports and PDF
              letterheads all read from there.
            </p>
          </div>
        </div>
        <Link
          to="/admin/settings"
          className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-lg bg-ink px-5 text-sm font-semibold text-white transition-colors hover:bg-charcoal"
        >
          <SettingsIcon className="size-4" aria-hidden="true" />
          Open setup
        </Link>
      </div>
      <Outlet />
    </div>
  )
}

/**
 * Administrator area.
 *
 * Every screen here is guarded by role *and* permission, and every mutation
 * goes through the services layer so it lands in the audit trail.
 */
export default function AdminApp() {
  return (
    <RequireAuth permission="admin.dashboard" roles={['admin', 'super_admin']}>
      <RoleShell nav={nav} roleLabel="Administrator" resolve={resolve}>
        <Suspense fallback={<PageLoader />}>
          <Routes>
            <Route element={<SetupGate />}>
              <Route index element={<AdminDashboard />} />
              <Route path="students" element={<Students />} />
              <Route path="lecturers" element={<Lecturers />} />
              <Route path="courses" element={<Courses />} />
              <Route path="sections" element={<Sections />} />
              <Route path="classrooms" element={<Classrooms />} />
              <Route path="devices" element={<Devices />} />
              <Route path="enrolments" element={<Enrolments />} />
              <Route path="academic" element={<AcademicYear />} />
              <Route path="biometrics" element={<Biometrics />} />
              <Route path="settings" element={<SettingsPage />} />
              <Route path="roles" element={<Roles />} />
              <Route path="audit" element={<AuditLog />} />
              <Route path="profile" element={<ProfilePage />} />
              <Route path="*" element={<AdminDashboard />} />
            </Route>
          </Routes>
        </Suspense>
      </RoleShell>
    </RequireAuth>
  )
}
