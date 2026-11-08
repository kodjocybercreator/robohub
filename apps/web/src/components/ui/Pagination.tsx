import { ChevronLeft, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/cn'

interface PaginationProps {
  page: number
  pageCount: number
  total: number
  pageSize: number
  onPageChange: (page: number) => void
  className?: string
}

/** Accessible pagination with a live result count. */
export function Pagination({
  page,
  pageCount,
  total,
  pageSize,
  onPageChange,
  className,
}: PaginationProps) {
  if (pageCount <= 1) {
    return (
      <p className={cn('px-4 py-3 text-xs text-muted', className)} aria-live="polite">
        {total} result{total === 1 ? '' : 's'}
      </p>
    )
  }

  const from = page * pageSize + 1
  const to = Math.min(total, (page + 1) * pageSize)

  return (
    <nav
      aria-label="Pagination"
      className={cn(
        'flex flex-col items-center justify-between gap-3 px-4 py-3 sm:flex-row',
        className,
      )}
    >
      <p className="text-xs text-muted" aria-live="polite">
        Showing <span className="font-semibold tabular text-ink">{from}</span>–
        <span className="font-semibold tabular text-ink">{to}</span> of{' '}
        <span className="font-semibold tabular text-ink">{total}</span>
      </p>

      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => onPageChange(page - 1)}
          disabled={page === 0}
          aria-label="Previous page"
          className="rounded-lg border border-line bg-white p-2 text-ink transition-colors hover:border-ink disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ChevronLeft className="size-4" aria-hidden="true" />
        </button>

        {Array.from({ length: pageCount }, (_, i) => i)
          .filter((i) => i === 0 || i === pageCount - 1 || Math.abs(i - page) <= 1)
          .map((i, idx, arr) => (
            <span key={i} className="flex items-center">
              {idx > 0 && arr[idx - 1] !== i - 1 && (
                <span className="px-1 text-xs text-muted" aria-hidden="true">
                  …
                </span>
              )}
              <button
                type="button"
                onClick={() => onPageChange(i)}
                aria-current={i === page ? 'page' : undefined}
                aria-label={`Page ${i + 1}`}
                className={cn(
                  'min-w-9 rounded-lg px-2.5 py-2 text-sm font-semibold tabular transition-colors',
                  i === page
                    ? 'bg-ink text-white'
                    : 'border border-line bg-white text-ink hover:border-ink',
                )}
              >
                {i + 1}
              </button>
            </span>
          ))}

        <button
          type="button"
          onClick={() => onPageChange(page + 1)}
          disabled={page >= pageCount - 1}
          aria-label="Next page"
          className="rounded-lg border border-line bg-white p-2 text-ink transition-colors hover:border-ink disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ChevronRight className="size-4" aria-hidden="true" />
        </button>
      </div>
    </nav>
  )
}

/** Simple slicing helper so pages stay declarative. */
export function paginate<T>(rows: T[], page: number, pageSize: number): T[] {
  const start = page * pageSize
  return rows.slice(start, start + pageSize)
}
