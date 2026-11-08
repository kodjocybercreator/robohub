import { lazy, Suspense } from 'react'
import { Route, Routes } from 'react-router-dom'
import { RequireAuth } from '@/components/RequireAuth'
import { PageLoader } from '@/components/ui/PageLoader'
import { RoleShell } from '@/layouts/RoleShell'
import type { NavItem } from '@/layouts/AppShell'
import {
  CalendarCheck,
  ClipboardList,
  GaugeCircle,
  ListChecks,
  PlayCircle,
  QrCode,
  Radio,
  UserSquare2,
} from 'lucide-react'

const Dashboard = lazy(() => import('./Dashboard'))
const MyClasses = lazy(() => import('./MyClasses'))
const ClassDetail = lazy(() => import('./ClassDetail'))
const EnrolmentManagement = lazy(() => import('./EnrolmentManagement'))
const StartAttendance = lazy(() => import('./StartAttendance'))
const LiveSession = lazy(() => import('./LiveSession'))
const SessionsList = lazy(() => import('./SessionsList'))
const Reports = lazy(() => import('./Reports'))
const ProfilePage = lazy(() => import('@/features/account/ProfilePage'))

const nav: NavItem[] = [
  { label: 'Dashboard', href: '/lecturer', icon: GaugeCircle, end: true },
  { label: 'Start Attendance', href: '/lecturer/start', icon: PlayCircle },
  { label: 'Live Session', href: '/lecturer/live', icon: Radio },
  { label: 'My Classes', href: '/lecturer/classes', icon: ClipboardList },
  { label: 'Enrolment', href: '/lecturer/enrolments', icon: ListChecks },
  { label: 'Session History', href: '/lecturer/sessions', icon: CalendarCheck },
  { label: 'Reports', href: '/lecturer/reports', icon: QrCode },
  { label: 'Profile', href: '/lecturer/profile', icon: UserSquare2 },
]

function resolve(pathname: string) {
  const parts = pathname.split('/')
  // `/lecturer/classes/:sectionId` — the detail screen titles itself.
  if (parts[3]) return { heading: 'Class details', subheading: 'Roster, sessions and enrolment link' }

  const section = parts[2] ?? ''
  const map: Record<string, { heading: string; subheading?: string }> = {
    '': { heading: 'Lecturer dashboard', subheading: 'Your classes, sessions and attendance at a glance' },
    start: { heading: 'Start attendance', subheading: 'Choose a class, room and beacon, then go live' },
    live: { heading: 'Live session', subheading: 'Display the QR code and watch arrivals in real time' },
    classes: { heading: 'My classes', subheading: 'Courses you teach this semester' },
    enrolments: { heading: 'Enrolment management', subheading: 'Invitation links, rosters and requests' },
    sessions: { heading: 'Session history', subheading: 'Every attendance session you have run' },
    reports: { heading: 'Reports & exports', subheading: 'Class and student attendance analysis' },
    profile: { heading: 'My profile', subheading: 'Account and security settings' },
  }
  return map[section] ?? { heading: 'Class details' }
}

/**
 * Lecturer area.
 *
 * All lecturer-scoped screens read and write only the class sections owned
 * by the signed-in lecturer — enforced here and again in the services.
 */
export default function LecturerApp() {
  return (
    <RequireAuth permission="lecturer.dashboard" roles={['lecturer', 'super_admin', 'admin']}>
      <RoleShell nav={nav} roleLabel="Lecturer" resolve={resolve}>
        <Suspense fallback={<PageLoader />}>
          <Routes>
            <Route index element={<Dashboard />} />
            <Route path="start" element={<StartAttendance />} />
            <Route path="live" element={<LiveSession />} />
            <Route path="classes" element={<MyClasses />} />
            <Route path="classes/:sectionId" element={<ClassDetail />} />
            <Route path="enrolments" element={<EnrolmentManagement />} />
            <Route path="sessions" element={<SessionsList />} />
            <Route path="reports" element={<Reports />} />
            <Route path="profile" element={<ProfilePage />} />
            <Route path="*" element={<Dashboard />} />
          </Routes>
        </Suspense>
      </RoleShell>
    </RequireAuth>
  )
}
