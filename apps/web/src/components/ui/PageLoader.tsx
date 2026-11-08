import { Logo } from './Logo'

/** Full-screen loading state used during route transitions. */
export function PageLoader() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-5 bg-cream-light">
      <Logo size="md" />
      <div className="flex items-center gap-2" role="status" aria-live="polite">
        <span className="size-2 animate-bounce rounded-full bg-brand [animation-delay:-0.3s]" />
        <span className="size-2 animate-bounce rounded-full bg-brand [animation-delay:-0.15s]" />
        <span className="size-2 animate-bounce rounded-full bg-brand" />
      </div>
      <span className="sr-only">Loading</span>
    </div>
  )
}

/** Inline spinner for panels and buttons. */
export function InlineLoader({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-3 py-10 text-sm text-muted">
      <span className="size-5 animate-spin rounded-full border-2 border-line border-t-brand" />
      {label}
    </div>
  )
}
