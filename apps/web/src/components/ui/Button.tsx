import { motion } from 'framer-motion'
import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode } from 'react'
import { Loader2 } from 'lucide-react'
import { Link } from 'react-router-dom'
import { cn } from '@/lib/cn'

type Variant = 'primary' | 'dark' | 'outline' | 'ghost' | 'danger' | 'success'
type Size = 'sm' | 'md' | 'lg'

const variants: Record<Variant, string> = {
  primary:
    'bg-brand text-white hover:bg-brand-deep active:bg-brand-deep shadow-[0_1px_0_rgba(0,0,0,0.06)]',
  dark: 'bg-ink text-white hover:bg-charcoal active:bg-charcoal',
  outline:
    'border border-line-strong bg-white text-ink hover:border-ink hover:bg-cream-light',
  ghost: 'text-ink hover:bg-ink/6 active:bg-ink/10',
  danger: 'bg-danger text-white hover:bg-brand-deep',
  success: 'bg-success text-white hover:brightness-95',
}

const sizes: Record<Size, string> = {
  sm: 'h-9 px-3.5 text-sm gap-1.5',
  md: 'h-11 px-5 text-sm gap-2',
  lg: 'h-13 px-7 text-base gap-2.5',
}

const shell =
  'inline-flex items-center justify-center rounded-lg font-semibold tracking-tight ' +
  'transition-colors duration-200 ' +
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand'

const tap = { type: 'spring', stiffness: 500, damping: 30 } as const

/**
 * Native handlers that framer-motion redefines with different signatures are
 * omitted so the motion.button props accept this component's own props.
 */
type MotionConflictingKeys =
  | 'onAnimationStart'
  | 'onAnimationEnd'
  | 'onAnimationIteration'
  | 'onTransitionEnd'
  | 'onDrag'
  | 'onDragStart'
  | 'onDragEnd'
  | 'onDragEnter'
  | 'onDragLeave'
  | 'onDragOver'
  | 'onDrop'

type NativeButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, MotionConflictingKeys>

type AnchorProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, MotionConflictingKeys>

interface ButtonProps extends NativeButtonProps {
  variant?: Variant
  size?: Size
  loading?: boolean
  icon?: ReactNode
  iconRight?: ReactNode
  block?: boolean
  /**
   * Navigate instead of submitting: renders a router link with the exact same
   * visual treatment. Never nest this inside another link/anchor — that is
   * invalid HTML and doubles the keyboard tab stop.
   */
  to?: string
  /** External link: renders a real anchor with the same visual treatment. */
  href?: string
  /** Only meaningful with `to`/`href` (e.g. target="_blank"). */
  target?: AnchorHTMLAttributes<HTMLAnchorElement>['target']
  rel?: string
}

const MotionLink = motion.create(Link)

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  icon,
  iconRight,
  block = false,
  className,
  children,
  disabled,
  to,
  href,
  target,
  rel,
  ...rest
}: ButtonProps) {
  const interactive = Boolean(to || href)
  const inert = disabled || loading

  const classes = cn(
    shell,
    'disabled:cursor-not-allowed disabled:opacity-55',
    variants[variant],
    sizes[size],
    block && 'w-full',
    className,
  )

  const content = (
    <>
      {loading ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : icon}
      {children}
      {!loading && iconRight}
    </>
  )

  // Link-styled button: a real anchor element — valid HTML, one tab stop,
  // real navigation.
  if (interactive) {
    if (inert) {
      return (
        <span className={cn(classes, 'cursor-not-allowed opacity-55')} aria-disabled="true">
          {content}
        </span>
      )
    }
    const anchorProps = {
      className: classes,
      target,
      rel,
      // The caller's props are typed for a button element; at runtime the
      // shared subset (onClick, aria-*, title, style…) is what we forward.
      ...(rest as unknown as AnchorProps),
    }
    if (to) {
      return (
        <MotionLink
          to={to}
          whileTap={{ scale: 0.975 }}
          transition={tap}
          {...anchorProps}
        >
          {content}
        </MotionLink>
      )
    }
    return (
      <motion.a href={href} whileTap={{ scale: 0.975 }} transition={tap} {...anchorProps}>
        {content}
      </motion.a>
    )
  }

  return (
    <motion.button
      whileTap={inert ? undefined : { scale: 0.975 }}
      transition={tap}
      className={classes}
      disabled={inert}
      {...rest}
    >
      {content}
    </motion.button>
  )
}
