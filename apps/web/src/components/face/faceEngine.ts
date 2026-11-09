/**
 * Face engine — camera capture, detection, quality and liveness signals.
 *
 * Runs the same models the backend will run server-side once the API
 * exists: TinyFaceDetector (localisation), 68-point landmarks (eye aspect
 * ratio for the blink liveness signal) and the 128-D recognition network
 * (the descriptor that becomes the biometric template).
 *
 * HONEST STATUS: the liveness signal here is a blink check — it defeats
 * printed photographs and static screens, but a recorded video of a
 * blinking person can still pass. That is presentation-attack detection
 * Lite, not production-grade PAD. Before deployment the institution must
 * adopt a certified liveness/PAD provider or implement server-side
 * challenge-response liveness, and must not claim facial verification is
 * foolproof. See docs/BIOMETRICS.md.
 */

import * as faceapi from '@vladmandic/face-api'

/* ------------------------------------------------------------------ */
/* Model loading                                                       */
/* ------------------------------------------------------------------ */

let modelsPromise: Promise<void> | null = null

/** Load (once) the three networks from /models. Resolves when ready. */
export function ensureModels(): Promise<void> {
  if (!modelsPromise) {
    modelsPromise = Promise.all([
      faceapi.nets.tinyFaceDetector.loadFromUri('/models'),
      faceapi.nets.faceLandmark68Net.loadFromUri('/models'),
      faceapi.nets.faceRecognitionNet.loadFromUri('/models'),
    ])
      .then(() => undefined)
      .catch((err) => {
        modelsPromise = null // allow a retry on the next attempt
        throw err
      })
  }
  return modelsPromise
}

export function modelsReady(): boolean {
  return (
    faceapi.nets.tinyFaceDetector.isLoaded &&
    faceapi.nets.faceLandmark68Net.isLoaded &&
    faceapi.nets.faceRecognitionNet.isLoaded
  )
}

const DETECT_OPTIONS = new faceapi.TinyFaceDetectorOptions({
  inputSize: 416,
  scoreThreshold: 0.4,
})

/* ------------------------------------------------------------------ */
/* Camera                                                              */
/* ------------------------------------------------------------------ */

export type CameraErrorCode = 'denied' | 'no-camera' | 'insecure' | 'busy' | 'unknown'

export class CameraError extends Error {
  readonly code: CameraErrorCode

  constructor(code: CameraErrorCode, message: string) {
    super(message)
    this.name = 'CameraError'
    this.code = code
  }
}

/** Ask the browser for the front camera; maps failures to friendly codes. */
export async function openCamera(video: HTMLVideoElement): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new CameraError(
      globalThis.isSecureContext === false ? 'insecure' : 'no-camera',
      'This browser cannot open a camera here.',
    )
  }

  let stream: MediaStream
  try {
    // A permission prompt that is never answered must not strand the student
    // on "Starting the camera…" — time out into a retryable state.
    let timedOut = false
    const request = navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false,
    })
    // If the timeout wins, release the stream if it arrives afterwards.
    request.then(
      (s) => {
        if (timedOut) s.getTracks().forEach((t) => t.stop())
      },
      () => undefined,
    )
    stream = await Promise.race([
      request,
      new Promise<never>((_, reject) =>
        setTimeout(() => {
          timedOut = true
          reject(new CameraError('unknown', 'The camera took too long to start.'))
        }, 20_000),
      ),
    ])
  } catch (err) {
    // Our own timeout (or any already-mapped failure) keeps its message.
    if (err instanceof CameraError) throw err
    const name = err instanceof DOMException ? err.name : ''
    if (name === 'NotAllowedError' || name === 'SecurityError') {
      throw new CameraError('denied', 'Camera permission was denied.')
    }
    if (name === 'NotFoundError' || name === 'OverconstrainedError') {
      throw new CameraError('no-camera', 'No camera was found on this device.')
    }
    if (name === 'NotReadableError' || name === 'AbortError') {
      throw new CameraError('busy', 'The camera is already in use by another app.')
    }
    throw new CameraError('unknown', 'The camera could not be opened.')
  }

  video.srcObject = stream
  try {
    await video.play()
  } catch {
    /* autoplay can reject before metadata arrives; the loop waits on readyState */
  }
  return stream
}

export function closeCamera(stream: MediaStream | null): void {
  stream?.getTracks().forEach((track) => track.stop())
}

/* ------------------------------------------------------------------ */
/* Detection                                                           */
/* ------------------------------------------------------------------ */

export interface FaceFrame {
  /** False until the video has drawable frames. */
  ready: boolean
  found: boolean
  /** Detector confidence, 0–1. */
  score: number
  /** Face width as a percentage of the frame width. */
  sizePct: number
  /** Face centre as a fraction of the frame (0–1). */
  cx: number
  cy: number
  /** Mean luminance of the face region, 0–100. */
  brightness: number
  /** Laplacian variance of the face region, 0–100 (higher = sharper). */
  sharpness: number
  /** Eye aspect ratio — used for the blink liveness signal. */
  ear: number | null
  /** Present only when the caller asked for the descriptor. */
  descriptor: Float32Array | null
}

const EMPTY_FRAME: FaceFrame = {
  ready: false,
  found: false,
  score: 0,
  sizePct: 0,
  cx: 0.5,
  cy: 0.5,
  brightness: 0,
  sharpness: 0,
  ear: null,
  descriptor: null,
}

let scratchCanvas: HTMLCanvasElement | null = null

function regionQuality(
  video: HTMLVideoElement,
  box: { x: number; y: number; width: number; height: number },
): { brightness: number; sharpness: number } {
  const W = 160
  const H = 120
  if (!scratchCanvas) scratchCanvas = document.createElement('canvas')
  const canvas = scratchCanvas
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return { brightness: 50, sharpness: 50 }

  try {
    ctx.drawImage(video, 0, 0, W, H)
    const x = Math.max(0, Math.round(box.x * W))
    const y = Math.max(0, Math.round(box.y * H))
    const w = Math.max(1, Math.min(W - x, Math.round(box.width * W)))
    const h = Math.max(1, Math.min(H - y, Math.round(box.height * H)))
    const data = ctx.getImageData(x, y, w, h).data

    // Luma mean.
    let sum = 0
    const luma = new Float32Array(w * h)
    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
      const v = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]
      luma[p] = v
      sum += v
    }
    const mean = sum / luma.length
    const brightness = Math.round((mean / 255) * 100)

    // Variance of a 4-neighbour Laplacian, scaled into 0–100.
    let lapSum = 0
    let lapSq = 0
    let n = 0
    for (let row = 1; row < h - 1; row++) {
      for (let col = 1; col < w - 1; col++) {
        const i = row * w + col
        const lap = 4 * luma[i] - luma[i - 1] - luma[i + 1] - luma[i - w] - luma[i + w]
        lapSum += lap
        lapSq += lap * lap
        n++
      }
    }
    const variance = n > 0 ? lapSq / n - (lapSum / n) ** 2 : 0
    const sharpness = Math.max(0, Math.min(100, Math.round((variance / 400) * 100)))

    return { brightness, sharpness }
  } catch {
    return { brightness: 50, sharpness: 50 }
  }
}

function eyeAspectRatio(eye: faceapi.Point[]): number {
  const dist = (a: faceapi.Point, b: faceapi.Point) => Math.hypot(a.x - b.x, a.y - b.y)
  if (eye.length < 6) return 0
  const vertical = dist(eye[1], eye[5]) + dist(eye[2], eye[4])
  const horizontal = dist(eye[0], eye[3])
  return horizontal === 0 ? 0 : vertical / (2 * horizontal)
}

/**
 * One detection pass. Pass `withDescriptor` only when a descriptor is
 * actually needed (capture time) — the recognition network is the expensive
 * part of the loop.
 */
export async function detectFrame(
  video: HTMLVideoElement,
  withDescriptor = false,
): Promise<FaceFrame> {
  if (video.readyState < 2 || video.videoWidth === 0) return EMPTY_FRAME

  let result:
    | (faceapi.WithFaceLandmarks<faceapi.WithFaceDetection<{}>> &
        Partial<faceapi.WithFaceDescriptor<{}>>)
    | undefined
  try {
    const task = faceapi.detectSingleFace(video, DETECT_OPTIONS).withFaceLandmarks()
    result = withDescriptor ? await task.withFaceDescriptor() : await task.run()
  } catch {
    return { ...EMPTY_FRAME, ready: true }
  }
  if (!result) return { ...EMPTY_FRAME, ready: true }

  const { detection, landmarks } = result
  const box = detection.box
  const frameW = video.videoWidth
  const frameH = video.videoHeight

  const quality = regionQuality(video, {
    x: box.x / frameW,
    y: box.y / frameH,
    width: box.width / frameW,
    height: box.height / frameH,
  })

  const left = landmarks.getLeftEye()
  const right = landmarks.getRightEye()
  const ear = (eyeAspectRatio(left) + eyeAspectRatio(right)) / 2

  return {
    ready: true,
    found: true,
    score: detection.score,
    sizePct: Math.round((box.width / frameW) * 100),
    cx: (box.x + box.width / 2) / frameW,
    cy: (box.y + box.height / 2) / frameH,
    brightness: quality.brightness,
    sharpness: quality.sharpness,
    ear,
    descriptor: withDescriptor && result.descriptor ? result.descriptor : null,
  }
}

/* ------------------------------------------------------------------ */
/* Quality & liveness                                                  */
/* ------------------------------------------------------------------ */

export interface QualityThresholds {
  /** Minimum face width as % of frame. */
  minSizePct: number
  minBrightness: number
  maxBrightness: number
  minSharpness: number
}

export const DEFAULT_QUALITY: QualityThresholds = {
  minSizePct: 20,
  minBrightness: 22,
  maxBrightness: 94,
  minSharpness: 12,
}

/** Blocking quality problems for a frame — empty when the sample is usable. */
export function qualityIssues(
  frame: FaceFrame,
  thresholds: QualityThresholds = DEFAULT_QUALITY,
): string[] {
  if (!frame.ready) return ['Starting the camera…']
  if (!frame.found) return ['No face detected — position your face inside the frame.']
  const issues: string[] = []
  if (frame.sizePct < thresholds.minSizePct) {
    issues.push('Move closer so your face fills more of the frame.')
  }
  if (frame.brightness < thresholds.minBrightness) {
    issues.push('Too dark — improve the lighting on your face.')
  } else if (frame.brightness > thresholds.maxBrightness) {
    issues.push('Too bright — reduce glare or move away from the light.')
  }
  if (frame.sharpness < thresholds.minSharpness) {
    issues.push('The image looks blurry — hold still and refocus.')
  }
  return issues
}

/** Average several descriptors into one enrolment template. */
export function averageDescriptors(list: Float32Array[]): Float32Array {
  if (list.length === 0) throw new Error('No descriptors to average.')
  const out = new Float32Array(list[0].length)
  for (const d of list) {
    for (let i = 0; i < out.length; i++) out[i] += d[i]
  }
  for (let i = 0; i < out.length; i++) out[i] /= list.length
  return out
}

/**
 * Blink signal: the eye aspect ratio drops noticeably when the eyes close.
 * A live person blinking during the capture window trips this; a printed
 * photograph or a static screen never changes its EAR.
 */
export function blinkDetected(ears: Array<number | null>): boolean {
  const valid = ears.filter((e): e is number => e !== null && e > 0)
  if (valid.length < 4) return false
  const open = Math.max(...valid)
  if (open <= 0) return false
  return valid.some((e) => e < open * 0.78)
}

/* ------------------------------------------------------------------ */
/* Capture burst                                                       */
/* ------------------------------------------------------------------ */

export interface BurstOptions {
  /** How many descriptor samples to collect. */
  samples: number
  /** Pause between samples. */
  intervalMs: number
  /** Give up after this long even if samples are missing. */
  timeoutMs: number
  /** Require a usable (quality-passed) frame for a sample to count. */
  requireQuality: boolean
}

export interface BurstResult {
  descriptors: Float32Array[]
  ears: Array<number | null>
  framesSeen: number
  framesUsable: number
  /** Averaged quality across the usable samples. */
  brightness: number
  sharpness: number
  sizePct: number
}

/**
 * Collect a burst of samples over time — several frames are averaged into
 * one template (enrolment) or one robust comparison (verification), which
 * is markedly more stable than a single snapshot.
 */
export async function captureBurst(
  video: HTMLVideoElement,
  options: BurstOptions,
  onTick?: (collected: number, frame: FaceFrame) => void,
): Promise<BurstResult> {
  const descriptors: Float32Array[] = []
  const ears: Array<number | null> = []
  let framesSeen = 0
  let framesUsable = 0
  let brightnessSum = 0
  let sharpnessSum = 0
  let sizeSum = 0

  const deadline = Date.now() + options.timeoutMs

  while (descriptors.length < options.samples && Date.now() < deadline) {
    const frame = await detectFrame(video, true)
    framesSeen++
    const usable = frame.found && qualityIssues(frame).length === 0

    if (frame.found) ears.push(frame.ear)
    if (usable || !options.requireQuality) {
      if (frame.found && frame.descriptor) {
        descriptors.push(frame.descriptor)
        framesUsable++
        brightnessSum += frame.brightness
        sharpnessSum += frame.sharpness
        sizeSum += frame.sizePct
      }
    }
    onTick?.(descriptors.length, frame)
    await new Promise((resolve) => setTimeout(resolve, options.intervalMs))
  }

  const n = Math.max(1, framesUsable)
  return {
    descriptors,
    ears,
    framesSeen,
    framesUsable,
    brightness: Math.round(brightnessSum / n),
    sharpness: Math.round(sharpnessSum / n),
    sizePct: Math.round(sizeSum / n),
  }
}
