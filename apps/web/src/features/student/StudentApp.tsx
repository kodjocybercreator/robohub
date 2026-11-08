import { lazy, Suspense } from 'react'
import { Route, Routes } from 'react-router-dom'
import { RequireAuth } from '@/components/RequireAuth'
import { PageLoader } from '@/components/ui/PageLoader'
import { RoleShell } from '@/layouts/RoleShell'
import type { NavItem } from '@/layouts/AppShell'
import {
  ClipboardList,
  GaugeCircle,
  History,
  Link2,
  ScanFace,
  UserSquare2,
} from 'lucide-react'

const Dashboard = lazy(() => import('./StudentDashboard'))
const MyClasses = lazy(() => import('./StudentClasses'))
const HistoryPage = lazy(() => import('./StudentHistory'))
const JoinClass = lazy(() => import('./JoinClass'))
const FaceEnrolment = lazy(() => import('./FaceEnrolment'))
const ProfilePage = lazy(() => import('@/features/account/ProfilePage'))

const nav: NavItem[] = [
  { label: 'Dashboard', href: '/student', icon: GaugeCircle, end: true },
  { label: 'My Classes', href: '/student/classes', icon: ClipboardList },
  { label: 'Attendance History', href: '/student/history', icon: History },
  { label: 'Face enrolment', href: '/student/face', icon: ScanFace },
  { label: 'Join a Class', href: '/student/join', icon: Link2 },
  { label: 'Profile', href: '/student/profile', icon: UserSquare2 },
]

function resolve(pathname: string) {
  const section = pathname.split('/')[2] ?? ''
  const map: Record<string, { heading: string; subheading?: string }> = {
    '': { heading: 'Student dashboard', subheading: 'Your classes, attendance and enrolment status' },
    classes: { heading: 'My classes', subheading: 'Everything you are enrolled in this semester' },
    history: { heading: 'Attendance history', subheading: 'Every confirmed session, with reference numbers' },
    face: { heading: 'Face enrolment', subheading: 'Register the face that verifies you at attendance' },
    join: { heading: 'Join a class', subheading: 'Paste an enrolment link or code from your lecturer' },
    profile: { heading: 'My profile', subheading: 'Account and security settings' },
  }
  return map[section] ?? { heading: 'Student portal' }
}

/** Student area — read-only with respect to other people's records. */
export default function StudentApp() {
  return (
    <RequireAuth permission="student.dashboard" roles={['student']}>
      <RoleShell nav={nav} roleLabel="Student" resolve={resolve}>
        <Suspense fallback={<PageLoader />}>
          <Routes>
            <Route index element={<Dashboard />} />
            <Route path="classes" element={<MyClasses />} />
            <Route path="history" element={<HistoryPage />} />
            <Route path="face" element={<FaceEnrolment />} />
            <Route path="join" element={<JoinClass />} />
            <Route path="profile" element={<ProfilePage />} />
            <Route path="*" element={<Dashboard />} />
          </Routes>
        </Suspense>
      </RoleShell>
    </RequireAuth>
  )
}
