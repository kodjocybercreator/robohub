import { useEffect, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { RefreshCw, Timer, Download } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import type { AttendanceSession } from '@/store/types'
import { formatCountdown, formatTime } from '@/lib/format'
import { cn } from '@/lib/cn'

interface QrCardProps {
  session: AttendanceSession
  /** Absolute URL encoded in the code. */
  value: string
  onRotate: () => void
  /** Seconds until the code is replaced, or null when unknown. */
  className?: string
}

/**
 * Large on-screen QR display for the lecture hall.
 *
 * The code carries only a short-lived session token — never student data,
 * room numbers or a permanent device secret.
 */
export function QrCard({ session, value, onRotate, className }: QrCardProps) {
  const [now, setNow] = useState(Date.now())

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [])

  const msLeft = new Date(session.qrExpiresAt).getTime() - now
  const secondsLeft = Math.max(0, Math.floor(msLeft / 1000))
  const urgent = secondsLeft <= 30
  const expired = secondsLeft <= 0

  const download = () => {
    const svg = document.getElementById('session-qr')?.querySelector('svg')
    if (!svg) return
    const xml = new XMLSerializer().serializeToString(svg)
    const blob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `robohub-qr-${session.id}.svg`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return (
    <div className={cn('flex flex-col items-center rounded-2xl border border-line bg-paper p-5', className)}>
      <div className="flex w-full items-center justify-between gap-2">
        <Badge tone={expired ? 'danger' : urgent ? 'warning' : 'success'}>
          {expired ? 'Code expired' : 'Code active'}
        </Badge>
        <span className="flex items-center gap-1.5 text-xs font-semibold tabular text-muted">
          <Timer className="size-4" aria-hidden="true" />
          {formatCountdown(secondsLeft * 1000)}
        </span>
      </div>

      <div
        id="session-qr"
        className={cn(
          'mt-4 rounded-xl bg-white p-4 shadow-card transition-opacity',
          expired && 'opacity-40',
        )}
      >
        <QRCodeSVG
          value={value}
          size={232}
          level="M"
          bgColor="#FFFFFF"
          fgColor="#111111"
          marginSize={0}
          aria-label="Attendance QR code"
        />
      </div>

      <p className="mt-4 text-center text-sm leading-relaxed text-muted">
        Students scan this code, enter their University ID, then confirm the classroom beacon.
      </p>

      <p className="mt-1 text-center text-[11px] text-muted">
        Token ends …{session.qrToken.slice(-6)} · issued {formatTime(session.qrExpiresAt)}
      </p>

      <div className="mt-4 flex w-full gap-2">
        <Button onClick={onRotate} variant="outline" size="sm" className="flex-1" icon={<RefreshCw className="size-4" />}>
          Rotate
        </Button>
        <Button onClick={download} variant="ghost" size="sm" className="flex-1" icon={<Download className="size-4" />}>
          Save
        </Button>
      </div>
    </div>
  )
}
