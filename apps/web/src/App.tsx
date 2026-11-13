import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { PublicLayout } from '@/layouts/PublicLayout'
import { LandingPage } from '@/features/landing/LandingPage'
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

function ForbiddenPage() {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="flex min-h-screen flex-col items-center justify-center bg-cream-light px-6 text-center"
    >
      <p className="font-display text-7xl font-extrabold text-brand">403</p>
      <h1 className="mt-4 font-display text-2xl font-bold">You don't have access here</h1>
      <p className="mt-2 max-w-md text-sm text-muted">
        This area is restricted to authorised roles. If you believe this is a mistake,
        contact your administrator.
      </p>
      <a
        href="/"
        className="mt-6 rounded-lg bg-ink px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-charcoal"
      >
        Return home
      </a>
    </motion.div>
  )
}

export default function App() {
  return (
    <Suspense fallback={<PageLoader standalone />}>
      <AnimatedRoutes />
    </Suspense>
  )
}

export { Navigate }
