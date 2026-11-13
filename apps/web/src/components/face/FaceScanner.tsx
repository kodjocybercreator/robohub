import { useCallback, useEffect, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import {
  Camera,
  CircleAlert,
  Fingerprint,
  Lightbulb,
  Loader2,
  RefreshCw,
  ScanFace,
  ShieldCheck,
  VideoOff,
} from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { cn } from '@/lib/cn'
import {
  averageDescriptors,
  blinkDetected,
  captureBurst,
  closeCamera,
  detectFrame,
  ensureModels,
  openCamera,
  qualityIssues,
  type CameraErrorCode,
  type FaceFrame,
} from './faceEngine'

export interface ScannerEvidence {
  /** Averaged 128-D descriptor from the captured burst. */
  descriptor: Float32Array
  /** How many usable samples went into it. */
  sampleCount: number
  quality: { brightness: number; sharpness: number; sizePct: number }
  /** Blink liveness signal — 'unknown' when not required. */
  liveness: 'pass' | 'fail' | 'unknown'
}

export interface ScannerVerdict {
  ok: boolean
  /** Student-safe explanation shown under the preview. */
  message: string
}

export interface FaceScannerProps {
  mode: 'enrol' | 'verify'
  /** Parent runs the service and returns the verdict — the scanner never decides alone. */
  onSubmit: (evidence: ScannerEvidence) => Promise<ScannerVerdict>
  /** Extra guidance line (e.g. "2 attempts remaining"). */
  hint?: string
  /** Show the escape hatch to lecturer-assisted verification. */
  onAlternative?: () => void
  alternativeLabel?: string
  onCancel?: () => void
  /** Require a natural blink during capture (liveness). */
  requireLiveness?: boolean
}

const ENROL_SAMPLES = 8
const VERIFY_SAMPLES = 6

/**
 * Premium camera surface for enrolment and verification.
 *
 * Live preview inside an animated scanning frame, positioning guidance,
 * lighting + sharpness indicators, multi-sample capture with quality gates
 * and a blink liveness signal. The captured evidence is handed to the
 * parent, which calls the biometrics service — this component never
 * declares a match.
 */
export function FaceScanner({
  mode,
  onSubmit,
  hint,
  onAlternative,
  alternativeLabel = 'Use lecturer-assisted verification instead',
  onCancel,
  requireLiveness = true,
}: FaceScannerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const loopRef = useRef<number | null>(null)
  const busyRef = useRef(false)

  const [engine, setEngine] = useState<'loading' | 'ready' | 'error'>('loading')
  const [cam, setCam] = useState<'starting' | 'live' | CameraErrorCode | 'stopped'>('starting')
  const [frame, setFrame] = useState<FaceFrame | null>(null)
  const [capturing, setCapturing] = useState(false)
  const [collected, setCollected] = useState(0)
  const [submitting, setSubmitting] = useState(false)
  const [verdict, setVerdict] = useState<ScannerVerdict | null>(null)

  /* ---------------- camera + engine ---------------- */

  useEffect(() => {
    let disposed = false
    const video = videoRef.current

    void (async () => {
      const [modelResult, cameraResult] = await Promise.allSettled([
        ensureModels(),
        video
          ? openCamera(video)
          : Promise.reject(new Error('no video element')),
      ])
      if (disposed) {
        // Page went away while the prompt was open — release the stream.
        if (cameraResult.status === 'fulfilled') {
          cameraResult.value.getTracks().forEach((t) => t.stop())
        }
        return
      }
      if (modelResult.status === 'rejected') setEngine('error')
      else setEngine('ready')

      // Camera failures must surface as a friendly state — never leave the
      // student staring at "Starting the camera…" forever.
      if (cameraResult.status === 'fulfilled') {
        streamRef.current = cameraResult.value
        setCam('live')
      } else {
        const code = (cameraResult.reason as { code?: CameraErrorCode } | undefined)?.code
        setCam(code ?? 'unknown')
      }
    })().catch(() => {
      if (!disposed) setCam((c) => (c === 'starting' ? 'unknown' : c))
    })

    return () => {
      disposed = true
      if (loopRef.current !== null) window.clearInterval(loopRef.current)
      closeCamera(streamRef.current)
      streamRef.current = null
    }
  }, [])

  /* ---------------- live detection loop ---------------- */

  useEffect(() => {
    if (engine !== 'ready' || cam !== 'live') return
    const video = videoRef.current
    if (!video) return

    loopRef.current = window.setInterval(() => {
      if (busyRef.current || capturing) return
      busyRef.current = true
      void detectFrame(video, false)
        .then(setFrame)
        .finally(() => {
          busyRef.current = false
        })
    }, 160)

    return () => {
      if (loopRef.current !== null) window.clearInterval(loopRef.current)
      loopRef.current = null
    }
  }, [engine, cam, capturing])

  /* ---------------- capture ---------------- */

  const capture = useCallback(async () => {
    const video = videoRef.current
    if (!video || capturing || submitting) return

    setVerdict(null)
    setCapturing(true)
    setCollected(0)
    try {
      const samples = mode === 'enrol' ? ENROL_SAMPLES : VERIFY_SAMPLES
      const burst = await captureBurst(
        video,
        {
          samples,
          intervalMs: 260,
          timeoutMs: samples * 700,
          requireQuality: true,
        },
        (n) => setCollected(n),
      )

      if (burst.descriptors.length < 3) {
        setVerdict({
          ok: false,
          message:
            'Not enough clear samples were captured. Check the lighting, face the camera directly and try again.',
        })
        return
      }

      setSubmitting(true)
      const liveness = blinkDetected(burst.ears) ? 'pass' : 'fail'
      const result = await onSubmit({
        descriptor: averageDescriptors(burst.descriptors),
        sampleCount: burst.descriptors.length,
        quality: {
          brightness: burst.brightness,
          sharpness: burst.sharpness,
          sizePct: burst.sizePct,
        },
        liveness: requireLiveness ? liveness : 'unknown',
      })
      setVerdict(result.ok ? null : result)
    } catch {
      setVerdict({ ok: false, message: 'Something went wrong while capturing. Please try again.' })
    } finally {
      setCapturing(false)
      setSubmitting(false)
    }
  }, [capturing, submitting, mode, requireLiveness, onSubmit])

  /* ---------------- derived state ---------------- */

  const issues = frame ? qualityIssues(frame) : ['Starting the camera…']
  const faceReady = engine === 'ready' && cam === 'live' && frame?.found === true && issues.length === 0
  const busy = capturing || submitting

  const brightnessLabel =
    frame && frame.brightness < 22
      ? 'Too dark'
      : frame && frame.brightness > 94
        ? 'Too bright'
        : frame?.found
          ? 'Good'
          : '—'

  /* ---------------- non-camera states ---------------- */

  if (cam !== 'live' && cam !== 'starting') {
    const denied = cam === 'denied'
    return (
      <div className="rounded-xl border border-line bg-paper p-6 text-center">
        <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-danger-soft text-danger">
          {denied ? <Camera className="size-7" /> : <VideoOff className="size-7" />}
        </div>
        <h3 className="mt-4 font-display text-lg font-extrabold text-ink">
          {denied
            ? 'Camera permission needed'
            : cam === 'no-camera'
              ? 'No camera found'
              : cam === 'insecure'
                ? 'Camera unavailable here'
                : 'Camera could not start'}
        </h3>
        <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-muted">
          {denied
            ? 'Your browser blocked the camera. Allow camera access for this site in your browser settings, then try again.'
            : cam === 'no-camera'
              ? 'This device does not report a camera. You can ask your lecturer for an assisted identity check instead.'
              : cam === 'insecure'
                ? 'Browsers only expose the camera on secure (HTTPS or localhost) pages.'
                : 'The camera is busy or unavailable. Close other apps using it and retry.'}
        </p>
        <div className="mt-5 flex flex-col justify-center gap-2 sm:flex-row">
          <Button
            onClick={() => {
              setCam('starting')
              const video = videoRef.current
              if (!video) return
              void openCamera(video)
                .then((s) => {
                  streamRef.current = s
                  setCam('live')
                })
                .catch((err: { code?: CameraErrorCode }) => setCam(err.code ?? 'unknown'))
            }}
            icon={<RefreshCw className="size-4" />}
          >
            Try the camera again
          </Button>
          {onAlternative && (
            <Button variant="outline" onClick={onAlternative}>
              {alternativeLabel}
            </Button>
          )}
          {onCancel && (
            <Button variant="ghost" onClick={onCancel}>
              Cancel
            </Button>
          )}
        </div>
      </div>
    )
  }

  if (engine === 'error') {
    return (
      <div className="rounded-xl border border-line bg-paper p-6 text-center">
        <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-warning-soft text-warning">
          <CircleAlert className="size-7" />
        </div>
        <h3 className="mt-4 font-display text-lg font-extrabold text-ink">
          Face engine could not load
        </h3>
        <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-muted">
          The verification models failed to download from this build. Check your connection and
          retry — or ask your lecturer for an assisted identity check.
        </p>
        <div className="mt-5 flex flex-col justify-center gap-2 sm:flex-row">
          <Button
            onClick={() => {
              setEngine('loading')
              void ensureModels()
                .then(() => setEngine('ready'))
                .catch(() => setEngine('error'))
            }}
            icon={<RefreshCw className="size-4" />}
          >
            Reload the face engine
          </Button>
          {onAlternative && (
            <Button variant="outline" onClick={onAlternative}>
              {alternativeLabel}
            </Button>
          )}
        </div>
      </div>
    )
  }

  /* ---------------- main scanner ---------------- */

  return (
    <div className="rounded-xl border border-line bg-paper p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-display text-base font-extrabold text-ink">
            {mode === 'enrol' ? 'REGISTER YOUR FACE' : 'Verify Your Identity'}
          </h3>
          <p className="mt-0.5 text-sm text-muted">
            {mode === 'enrol'
              ? 'Capture a few clear samples to create your biometric template.'
              : 'Position your face within the frame to confirm that you are the registered student.'}
          </p>
        </div>
        {engine === 'loading' && (
          <span className="flex items-center gap-2 rounded-full bg-cream px-3 py-1.5 text-xs font-semibold text-muted">
            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            Loading engine…
          </span>
        )}
      </div>

      {/* -------- preview -------- */}
      <div className="relative mt-4 overflow-hidden rounded-[28px] bg-white/15 p-[3px]">
        <div
          className="face-ring-spin absolute inset-0"
          style={{
            background:
              'conic-gradient(from 0deg, rgba(255,255,255,0) 0deg, rgba(255,255,255,0.95) 55deg, rgba(198,40,40,0.95) 105deg, rgba(255,255,255,0) 170deg, rgba(255,255,255,0) 360deg)',
          }}
          aria-hidden="true"
        />
        <div className="relative aspect-[4/3] overflow-hidden rounded-[25px] bg-ink">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="absolute inset-0 size-full object-cover"
          />

          {/* vignette so the guide frame reads clearly */}
          <div
            className="absolute inset-0"
            aria-hidden="true"
            style={{
              background:
                'radial-gradient(ellipse at center, rgba(0,0,0,0) 42%, rgba(0,0,0,0.55) 100%)',
            }}
          />

          {/* scanning frame */}
          <div className="absolute inset-0 flex items-center justify-center" aria-hidden="true">
            <div
              className={cn(
                'face-frame relative h-[78%] max-w-[62%] rounded-[26%] border-2',
                faceReady ? 'border-success/80' : 'border-white/70',
              )}
            >
              {/* animated scan line */}
              {!busy && <div className="face-scanline absolute inset-x-3 h-px bg-gradient-to-r from-transparent via-white to-transparent" />}
              {/* corner brackets */}
              <span className="absolute -left-1 -top-1 size-6 rounded-tl-2xl border-l-2 border-t-2 border-white" />
              <span className="absolute -right-1 -top-1 size-6 rounded-tr-2xl border-r-2 border-t-2 border-white" />
              <span className="absolute -bottom-1 -left-1 size-6 rounded-bl-2xl border-b-2 border-l-2 border-white" />
              <span className="absolute -bottom-1 -right-1 size-6 rounded-br-2xl border-b-2 border-r-2 border-white" />
            </div>
          </div>

          {/* status pill */}
          <div className="absolute left-3 top-3 flex items-center gap-2 rounded-full bg-black/55 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur">
            <span
              className={cn(
                'size-2 rounded-full',
                faceReady ? 'bg-success' : frame?.found ? 'bg-warning' : 'bg-white/60',
              )}
            />
            {engine !== 'ready'
              ? 'Preparing engine…'
              : capturing
                ? `Capturing ${collected}/${mode === 'enrol' ? ENROL_SAMPLES : VERIFY_SAMPLES}…`
                : frame?.found
                  ? issues.length === 0
                    ? 'Face detected — ready'
                    : 'Hold on…'
                  : 'Looking for your face…'}
          </div>

          {/* quality meter */}
          <div className="absolute bottom-3 left-3 right-3 flex items-center gap-3 rounded-full bg-black/55 px-3 py-1.5 text-[11px] font-semibold text-white backdrop-blur">
            <span className="flex items-center gap-1.5">
              <Lightbulb className="size-3.5" aria-hidden="true" />
              {brightnessLabel}
            </span>
            <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/25">
              <span
                className={cn(
                  'block h-full rounded-full transition-all duration-300',
                  frame && frame.brightness < 22
                    ? 'bg-danger'
                    : frame && frame.brightness > 94
                      ? 'bg-warning'
                      : 'bg-success',
                )}
                style={{ width: `${Math.max(4, Math.min(100, frame?.brightness ?? 4))}%` }}
              />
            </span>
            <span className="tabular">{frame?.sizePct ?? 0}% frame</span>
            <span className="tabular">{frame?.sharpness ?? 0} sharp</span>
          </div>
        </div>
      </div>

      {/* -------- guidance -------- */}
      <ul className="mt-4 grid gap-1.5 text-sm text-muted sm:grid-cols-2">
        <Guidance>Position your face inside the frame.</Guidance>
        <Guidance>Look directly at the camera.</Guidance>
        <Guidance>Remove anything obstructing your face where reasonably possible.</Guidance>
        <Guidance>Ensure adequate lighting and keep your face clearly visible.</Guidance>
        {requireLiveness && (
          <Guidance strong>Blink naturally while the samples are captured.</Guidance>
        )}
      </ul>

      {issues.length > 0 && frame?.found !== true && (
        <p className="mt-3 rounded-lg bg-cream px-3.5 py-2.5 text-sm font-medium text-ink">
          {issues[0]}
        </p>
      )}

      {hint && (
        <p className="mt-3 flex items-center gap-2 rounded-lg bg-brand-soft px-3.5 py-2.5 text-sm font-medium text-brand-deep">
          <ShieldCheck className="size-4 shrink-0" aria-hidden="true" />
          {hint}
        </p>
      )}

      {verdict && !verdict.ok && (
        <motion.p
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          role="alert"
          className="mt-3 rounded-lg border border-danger/25 bg-danger-soft px-3.5 py-2.5 text-sm font-medium text-danger"
        >
          {verdict.message}
        </motion.p>
      )}

      {/* -------- controls -------- */}
      <div className="mt-4 flex flex-col gap-2 sm:flex-row">
        <Button
          onClick={capture}
          loading={busy}
          disabled={!faceReady || engine !== 'ready' || busy}
          size="lg"
          className="sm:flex-1"
          icon={capturing || submitting ? <Loader2 className="size-4 animate-spin" /> : <ScanFace className="size-4" />}
        >
          {capturing
            ? 'Capturing samples…'
            : submitting
              ? 'Checking your identity…'
              : mode === 'enrol'
                ? 'Capture my face'
                : 'Verify my face'}
        </Button>
        {!busy && (
          <Button
            variant="outline"
            onClick={() => {
              setVerdict(null)
              setFrame(null)
            }}
            icon={<RefreshCw className="size-4" />}
          >
            Reset
          </Button>
        )}
        {onCancel && (
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>

      {onAlternative && (
        <button
          type="button"
          onClick={onAlternative}
          className="mt-3 block w-full text-center text-sm font-semibold text-brand hover:text-brand-deep"
        >
          {alternativeLabel}
        </button>
      )}

      <p className="mt-4 flex items-start gap-2 text-[11px] leading-relaxed text-muted">
        <Fingerprint className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
        Web preview build — samples are processed on this device by the same face engine the
        native app uses; nothing is uploaded while the backend is deferred. Liveness is a blink
        check and is not foolproof; see docs/BIOMETRICS.md.
      </p>
    </div>
  )
}

function Guidance({ children, strong }: { children: React.ReactNode; strong?: boolean }) {
  return (
    <li className="flex items-start gap-2">
      <span
        className={cn(
          'mt-1.5 size-1.5 shrink-0 rounded-full',
          strong ? 'bg-brand' : 'bg-line-strong',
        )}
        aria-hidden="true"
      />
      <span className={cn('leading-relaxed', strong && 'font-semibold text-ink')}>{children}</span>
    </li>
  )
}
