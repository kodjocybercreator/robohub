import { lazy, Suspense } from 'react'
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

export function LazyFaceScanner(props: FaceScannerProps) {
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
