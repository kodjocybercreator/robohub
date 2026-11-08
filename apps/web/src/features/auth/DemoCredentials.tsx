import { useState } from 'react'
import { Copy, Check, FlaskConical } from 'lucide-react'
import { copyText } from '@/lib/format'
import { useToast } from '@/components/ui/Toast'
import { cn } from '@/lib/cn'

const accounts = [
  { role: 'Super Admin', email: 'super@robohub.edu.gh', password: 'Admin@123' },
  { role: 'Administrator', email: 'admin@robohub.edu.gh', password: 'Admin@123' },
  { role: 'Lecturer', email: 'k.asante@robohub.edu.gh', password: 'Lecturer@123' },
  { role: 'Student', email: 'RH/ROB/2023/001', password: 'PIN 4821' },
]

/**
 * Clearly-labelled sample credentials.
 *
 * This build has no backend, so demonstration accounts are provided for
 * review. They are labelled as sample data and are not production accounts.
 */
export function DemoCredentials() {
  const [copied, setCopied] = useState<string | null>(null)
  const toast = useToast()

  async function copy(value: string, key: string) {
    const ok = await copyText(value)
    if (ok) {
      setCopied(key)
      toast.success('Copied', value)
      window.setTimeout(() => setCopied(null), 1800)
    } else {
      toast.error('Could not copy', 'Copy manually from the table.')
    }
  }

  return (
    <div className="mt-8 rounded-xl border border-warning/30 bg-warning-soft/60 p-4">
      <div className="flex items-center gap-2">
        <FlaskConical className="size-4 text-warning" aria-hidden="true" />
        <p className="text-xs font-bold uppercase tracking-wide text-warning">
          Demo mode — sample accounts
        </p>
      </div>
      <p className="mt-1.5 text-xs leading-relaxed text-muted">
        No backend is connected in this build. These are sample accounts for
        reviewing the interface.
      </p>

      <ul className="mt-3 space-y-1.5">
        {accounts.map((a) => (
          <li
            key={a.email}
            className="flex items-center justify-between gap-2 rounded-lg bg-white/80 px-2.5 py-2"
          >
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-ink">{a.email}</p>
              <p className="text-[11px] text-muted">
                {a.role} · {a.password}
              </p>
            </div>
            <button
              type="button"
              onClick={() => copy(a.email, a.email)}
              aria-label={`Copy ${a.email}`}
              className={cn(
                'shrink-0 rounded p-1.5 transition-colors',
                copied === a.email ? 'text-success' : 'text-muted hover:bg-ink/6 hover:text-ink',
              )}
            >
              {copied === a.email ? <Check className="size-4" /> : <Copy className="size-4" />}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
