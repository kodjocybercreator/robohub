import { forwardRef } from 'react'
import type {
  InputHTMLAttributes,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from 'react'
import { cn } from '@/lib/cn'

const controlBase =
  'w-full rounded-lg border bg-white px-3.5 text-sm text-ink placeholder:text-muted/70 ' +
  'transition-colors duration-150 disabled:bg-cream disabled:text-muted ' +
  'focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20'

const invalid = 'border-danger focus:border-danger focus:ring-danger/20'

interface FieldProps {
  label: string
  htmlFor: string
  hint?: string
  error?: string
  required?: boolean
  children: React.ReactNode
  className?: string
}

export function Field({ label, htmlFor, hint, error, required, children, className }: FieldProps) {
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={htmlFor} className="text-sm font-semibold text-ink">
        {label}
        {required && (
          <span className="ml-1 text-brand" aria-hidden="true">
            *
          </span>
        )}
        {required && <span className="sr-only"> (required)</span>}
      </label>
      {children}
      {hint && !error && <p className="text-xs text-muted">{hint}</p>}
      {error && (
        <p id={`${htmlFor}-error`} role="alert" className="text-xs font-medium text-danger">
          {error}
        </p>
      )}
    </div>
  )
}

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  invalid?: boolean
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { className, invalid: hasError, ...rest },
  ref,
) {
  return (
    <input
      ref={ref}
      className={cn(controlBase, 'h-11', hasError && invalid, className)}
      aria-invalid={hasError || undefined}
      {...rest}
    />
  )
})

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  invalid?: boolean
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { className, invalid: hasError, children, ...rest },
  ref,
) {
  return (
    <select
      ref={ref}
      className={cn(controlBase, 'h-11 appearance-none bg-[length:14px] bg-[right_0.85rem_center] bg-no-repeat pr-9', hasError && invalid, className)}
      style={{
        backgroundImage:
          "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%23777777' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")",
      }}
      {...rest}
    >
      {children}
    </select>
  )
})

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  invalid?: boolean
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { className, invalid: hasError, ...rest },
  ref,
) {
  return (
    <textarea
      ref={ref}
      className={cn(controlBase, 'min-h-24 py-2.5', hasError && invalid, className)}
      aria-invalid={hasError || undefined}
      {...rest}
    />
  )
})

/** Consistent form-level error banner. */
export function FormError({ message, className }: { message?: string; className?: string }) {
  if (!message) return null
  return (
    <div
      role="alert"
      className={cn(
        'rounded-lg border border-danger/25 bg-danger-soft px-4 py-3 text-sm font-medium text-danger',
        className,
      )}
    >
      {message}
    </div>
  )
}

interface SwitchProps {
  checked: boolean
  onChange: (checked: boolean) => void
  label: string
  disabled?: boolean
}

/**
 * Accessible toggle — a real `role="switch"` button with a visible label, so
 * the control works with a keyboard and is announced correctly by screen
 * readers. State is never communicated by colour alone.
 */
export function Switch({ checked, onChange, label, disabled }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full border-2 transition-colors',
        'focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/40',
        checked ? 'border-brand bg-brand' : 'border-line-strong bg-ink/15',
        disabled && 'cursor-not-allowed opacity-50',
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'inline-block size-4 rounded-full bg-white shadow transition-transform',
          checked ? 'translate-x-5' : 'translate-x-0.5',
        )}
      />
    </button>
  )
}
