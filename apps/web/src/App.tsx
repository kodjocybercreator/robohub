import { lazy, Suspense } from 'react'
import { Route, Routes, useLocation } from 'react-router-dom'
import { AnimatePresence } from 'framer-motion'
import { PublicLayout } from '@/layouts/PublicLayout'
import { LandingPage } from '@/features/landing/LandingPage'
import { ForbiddenPage } from '@/features/errors/ForbiddenPage'
import { PageLoader } from '@/components/ui/PageLoader'

/* Public */
const PrivacyPage = lazy(() => import('@/features/legal/PrivacyPage'))
const TermsPage = lazy(() => import('@/features/legal/TermsPage'))
const SupportPage = lazy(() => import('@/features/support/SupportPage'))

/* Auth */
const LoginPage = lazy(() => import('@/features/auth/LoginPage'))
const ActivatePage = lazy(() => import('@/features/auth/ActivatePage'))
const StudentLoginPage = lazy(() => import('@/features/auth/StudentLoginPage'))

/* Attendance flow */
const EnrolPage = lazy(() => import('@/features/enrol/EnrolPage'))
const AttendPage = lazy(() => import('@/features/student/AttendPage'))

/* Dashboards */
const LecturerApp = lazy(() => import('@/features/lecturer/LecturerApp'))
const AdminApp = lazy(() => import('@/features/admin/AdminApp'))
const StudentApp = lazy(() => import('@/features/student/StudentApp'))

/* Errors */
const NotFoundPage = lazy(() => import('@/features/errors/NotFoundPage'))

function AnimatedRoutes() {
  const location = useLocation()

  return (
    <AnimatePresence mode="wait">
      <Routes location={location} key={location.pathname.split('/')[1] || 'root'}>
        {/* ---------- Public ---------- */}
        <Route element={<PublicLayout />}>
          <Route path="/" element={<LandingPage />} />
          <Route path="/privacy" element={<PrivacyPage />} />
          <Route path="/terms" element={<TermsPage />} />
          <Route path="/support" element={<SupportPage />} />
        </Route>

        {/* ---------- Authentication ---------- */}
        <Route path="/login" element={<LoginPage />} />
        <Route path="/student/login" element={<StudentLoginPage />} />
        <Route path="/activate" element={<ActivatePage />} />

        {/* ---------- Enrolment invitation ---------- */}
        <Route path="/enrol/:token" element={<EnrolPage />} />

        {/* ---------- Student attendance (from QR) ---------- */}
        <Route path="/attend/:token" element={<AttendPage />} />

        {/* ---------- Role dashboards ---------- */}
        <Route path="/lecturer/*" element={<LecturerApp />} />
        <Route path="/admin/*" element={<AdminApp />} />
        <Route path="/student/*" element={<StudentApp />} />

        {/* ---------- Errors ---------- */}
        <Route path="/403" element={<ForbiddenPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </AnimatePresence>
  )
}

export default function App() {
  return (
    <Suspense fallback={<PageLoader standalone />}>
      <AnimatedRoutes />
    </Suspense>
  )
}

