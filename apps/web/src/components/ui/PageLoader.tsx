import { Logo } from './Logo'

/**
 * Full-screen loading state used during route transitions.
 *
 * `standalone` marks the App-level Suspense fallback, where the loader IS the
 * entire document (the route chunk hasn't mounted a shell yet) — without a
 * <main> landmark, automated audits and screen readers see a page with no
 * main while this is on screen. When the loader renders *inside* AppShell's
 * `<main id="content">` it must stay a <div>, or the document would briefly
 * contain two mains (duplicate-landmark violation).
 */
export function PageLoader({ standalone = false }: { standalone?: boolean }) {
  const Shell = standalone ? 'main' : 'div'
  return (
    <Shell className="flex min-h-screen flex-col items-center justify-center gap-5 bg-cream-light">
      <Logo size="md" />
      <div className="flex items-center gap-2" role="status" aria-live="polite">
        <span className="size-2 animate-bounce rounded-full bg-brand [animation-delay:-0.3s]" />
        <span className="size-2 animate-bounce rounded-full bg-brand [animation-delay:-0.15s]" />
        <span className="size-2 animate-bounce rounded-full bg-brand" />
      </div>
      <span className="sr-only">Loading</span>
    </Shell>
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
