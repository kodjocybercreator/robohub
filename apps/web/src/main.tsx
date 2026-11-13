import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { MotionConfig } from 'framer-motion'
import App from './App'
import { AuthProvider } from './store/AuthProvider'
import { StoreProvider } from './store/StoreProvider'
import { ToastProvider } from './components/ui/Toast'
import './index.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <StoreProvider>
      <AuthProvider>
        <ToastProvider>
          {/* reducedMotion="user": framer-motion animates inline styles from JS,
              so the CSS prefers-reduced-motion override in index.css cannot reach
              it. This hands the OS preference to every motion component — opacity
              still fades, transforms and layout animations stop. */}
          <MotionConfig reducedMotion="user">
            <BrowserRouter>
              <App />
            </BrowserRouter>
          </MotionConfig>
        </ToastProvider>
      </AuthProvider>
    </StoreProvider>
  </StrictMode>,
)
