import { lazy, Suspense, type ReactNode } from 'react'
import { ScanFace, WifiOff } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { isFaceScanAvailable } from '@/lib/hardware'
import type { FaceScannerProps } from './FaceScanner'

/**
 * FaceScanner fetched on first render of the face step.
 *
 * The scanner statically pulls in face-api.js (~1.3 MB of JS), so loading it
 * with the attendance/enrolment page would inflate those bundles for users who
 * never reach the camera. The local Suspense boundary matters as much as the
 * split: without it the suspension would bubble to the route-level PageLoader,
 * unmounting the surrounding flow (and its state) while the chunk downloads.
 */
const FaceScanner = lazy(() =>
  import('./FaceScanner').then((m) => ({ default: m.FaceScanner })),
)

/**
 * Blocked panel shown wherever a face scan would have started.
 *
 * Shared so the attendance phase and the enrolment page say exactly the same
 * thing. Accessible by default (`role="status"`), and never touches
 * getUserMedia — the FaceScanner chunk is not even requested.
 */
export function FaceScanBlocked({ children }: { children?: ReactNode }) {
  return (
    <section
      role="status"
      className="rounded-xl border border-line bg-paper p-6 text-center"
    >
      <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-cream text-muted">
        <WifiOff className="size-7" aria-hidden="true" />
      </div>
      <h2 className="mt-4 flex items-center justify-center gap-2 font-display text-lg font-extrabold tracking-tight text-ink">
        <ScanFace className="size-5 text-muted" aria-hidden="true" />
        No ESP32 detected
      </h2>
      <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-muted">
        Facial scanning is switched off until the classroom ESP32 device is connected. No
        camera opens and no facial data is captured — your other verification steps still
        count.
      </p>
      {children ? (
        <div className="mt-5 flex flex-col justify-center gap-2 sm:flex-row">{children}</div>
      ) : null}
    </section>
  )
}

/**
 * Hardware gate in front of the lazy chunk.
 *
 * With no ESP32 the camera must never open, so the gate returns the blocked
 * panel before Suspense/lazy are even reachable. Props stay identical to
 * FaceScanner's, which keeps every call site unchanged.
 */
export function LazyFaceScanner(props: FaceScannerProps) {
  if (!isFaceScanAvailable()) {
    return (
      <FaceScanBlocked>
        {props.onAlternative ? (
          <Button onClick={props.onAlternative}>
            {props.alternativeLabel ?? 'Request a lecturer-assisted check instead'}
          </Button>
        ) : null}
        {props.onCancel ? (
          <Button variant="ghost" onClick={props.onCancel}>
            Back
          </Button>
        ) : null}
      </FaceScanBlocked>
    )
  }

  return (
    <Suspense
      fallback={
        <div
          role="status"
          className="rounded-xl border border-line bg-paper p-8 text-center"
        >
          <span
            className="mx-auto block size-6 animate-spin rounded-full border-2 border-line border-t-brand"
            aria-hidden="true"
          />
          <p className="mt-3 text-sm font-semibold text-ink">Preparing the camera…</p>
          <p className="mt-1 text-xs text-muted">Loading the face verification engine</p>
        </div>
      }
    >
      <FaceScanner {...props} />
    </Suspense>
  )
}
