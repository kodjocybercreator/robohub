import { useEffect, useState } from 'react'
import { cn } from '@/lib/cn'

/**
 * Location of the official ROBOHUB logo.
 *
 * Source asset (original):  assets/logo/robohub-logo.jpg
 * Served from:              apps/web/public/logo/robohub-logo.jpg
 *
 * The logo must never be redesigned, recoloured, cropped or recreated —
 * the image is rendered exactly as supplied (1080 × 616 lockup with the
 * LEARN · BUILD · INNOVATE · INSPIRE tagline).
 * If the asset is ever absent we render an explicitly labelled placeholder
 * — we do not invent an official mark.
 */
export const LOGO_SRC = '/logo/robohub-logo.jpg'

type Variant = 'light' | 'dark'
type Size = 'sm' | 'md' | 'lg'

const sizeStyles: Record<Size, string> = {
  // The official asset is a vertical lockup (icon, wordmark, tagline) at
  // 1080 × 616 — sizes scale the whole image, never crop it.
  sm: 'h-10',
  md: 'h-14',
  lg: 'h-20',
}

interface LogoProps {
  /**
   * `light`  — for light/cream surfaces, image shown directly.
   * `dark`   — for black/charcoal surfaces, image sits on a cream brand plate
   *            so its solid light background reads as an intentional container.
   */
  variant?: Variant
  size?: Size
  className?: string
  /** Accessible label; defaults to the brand name. */
  alt?: string
}

export function Logo({ variant = 'light', size = 'md', className, alt = 'ROBOHUB' }: LogoProps) {
  const [failed, setFailed] = useState(false)

  // Reset if the source changes (e.g. the real asset lands during a session).
  useEffect(() => setFailed(false), [])

  if (failed) {
    return <LogoPlaceholder variant={variant} size={size} className={className} />
  }

  return (
    <span
      className={cn(
        'inline-flex items-center',
        variant === 'dark' && 'rounded-lg bg-cream px-3 py-2',
        className,
      )}
    >
      <img
        src={LOGO_SRC}
        alt={alt}
        className={cn('w-auto object-contain', sizeStyles[size])}
        onError={() => setFailed(true)}
        draggable={false}
      />
    </span>
  )
}

/**
 * Temporary placeholder — wordmark only, no invented iconography.
 * Clearly identified as pending so nobody mistakes it for the real asset.
 */
function LogoPlaceholder({
  variant,
  size,
  className,
}: {
  variant: Variant
  size: Size
  className?: string
}) {
  const wordSize =
    size === 'lg' ? 'text-3xl' : size === 'md' ? 'text-xl' : 'text-base'

  return (
    <span
      className={cn(
        'inline-flex flex-col items-start gap-1',
        variant === 'dark' && 'rounded-lg bg-cream px-3 py-2',
        className,
      )}
      title="Official ROBOHUB logo pending — placeholder shown"
    >
      <span
        className={cn('font-display font-extrabold tracking-tight text-ink', wordSize)}
      >
        ROBOHUB
        <span className="ml-0.5 block h-0.5 w-10 bg-brand" aria-hidden="true" />
      </span>
      <span className="text-[9px] font-semibold uppercase tracking-[0.18em] text-muted">
        Logo placeholder
      </span>
    </span>
  )
}
