import { type ReactNode, type ButtonHTMLAttributes, forwardRef } from 'react'
import { cn } from '../lib/format'

/* ------------------------------------------------------------------- button */

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'rec'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: 'sm' | 'md' | 'lg'
  icon?: ReactNode
  iconRight?: ReactNode
  full?: boolean
}

const VARIANTS: Record<ButtonVariant, string> = {
  primary: 'btn-primary',
  secondary: 'btn-secondary',
  ghost: 'btn-ghost',
  danger: 'btn-danger',
  rec: 'btn-rec',
}

const SIZES = {
  sm: 'text-[12.5px] px-3 py-1.5',
  md: '',
  lg: 'text-[14.5px] px-6 py-3',
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', icon, iconRight, full, className, children, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      className={cn('btn', VARIANTS[variant], SIZES[size], full && 'w-full', className)}
      {...rest}
    >
      {icon}
      {children}
      {iconRight}
    </button>
  )
})

/* -------------------------------------------------------------------- card */

export function Card({
  children,
  className,
  padding = true,
}: {
  children: ReactNode
  className?: string
  padding?: boolean
}) {
  return <div className={cn('card', padding && 'p-5', className)}>{children}</div>
}

/* --------------------------------------------------------------- form bits */

export function Field({
  label,
  hint,
  children,
  className,
}: {
  label: string
  hint?: string
  children: ReactNode
  className?: string
}) {
  return (
    <div className={className}>
      <label className="label">{label}</label>
      {children}
      {hint && <p className="mt-1.5 text-[11.5px] text-[var(--color-dim)]">{hint}</p>}
    </div>
  )
}

export function Select({
  value,
  onChange,
  options,
  disabled,
  className,
}: {
  value: string | number
  onChange: (value: string) => void
  options: Array<{ value: string | number; label: string; disabled?: boolean }>
  disabled?: boolean
  className?: string
}) {
  return (
    <div className={cn('relative', className)}>
      <select
        className="input appearance-none pr-9 cursor-pointer"
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value} disabled={option.disabled}>
            {option.label}
          </option>
        ))}
      </select>
      <svg
        className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[var(--color-muted)]"
        width="12"
        height="12"
        viewBox="0 0 12 12"
        fill="none"
      >
        <path d="M3 4.5L6 7.5L9 4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    </div>
  )
}

export function Toggle({
  checked,
  onChange,
  disabled,
  label,
  description,
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  disabled?: boolean
  label?: string
  description?: string
}) {
  return (
    <div className="flex items-start justify-between gap-4">
      {(label || description) && (
        <div className="min-w-0">
          {label && <p className="text-[13.5px] font-medium text-[var(--color-text)]">{label}</p>}
          {description && (
            <p className="mt-0.5 text-[11.5px] leading-relaxed text-[var(--color-dim)]">
              {description}
            </p>
          )}
        </div>
      )}
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn(
          'relative h-[22px] w-[40px] shrink-0 rounded-full border transition-colors duration-150',
          checked
            ? 'border-[var(--color-accent)] bg-[var(--color-accent)]'
            : 'border-[var(--color-border-strong)] bg-[#242a34]',
          disabled && 'cursor-not-allowed opacity-45',
        )}
      >
        <span
          className={cn(
            'absolute top-[2px] h-[16px] w-[16px] rounded-full bg-white transition-transform duration-150',
            checked ? 'translate-x-[21px]' : 'translate-x-[2px]',
          )}
        />
      </button>
    </div>
  )
}

export function Slider({
  value,
  min,
  max,
  step = 1,
  onChange,
  suffix,
  disabled,
}: {
  value: number
  min: number
  max: number
  step?: number
  onChange: (value: number) => void
  suffix?: string
  disabled?: boolean
}) {
  const percent = ((value - min) / (max - min)) * 100
  return (
    <div className="flex items-center gap-3">
      <input
        type="range"
        className="h-1.5 flex-1 cursor-pointer appearance-none rounded-full outline-none disabled:cursor-not-allowed disabled:opacity-45 [&::-webkit-slider-thumb]:h-3.5 [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-[var(--color-accent)] [&::-webkit-slider-thumb]:shadow-[0_0_0_3px_rgba(139,92,246,0.18)]"
        style={{
          background: `linear-gradient(to right, var(--color-accent) ${percent}%, #242a34 ${percent}%)`,
        }}
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <span className="w-14 shrink-0 text-right text-[12px] tabular-nums text-[var(--color-muted)]">
        {value}
        {suffix}
      </span>
    </div>
  )
}

/* ------------------------------------------------------------------ layout */

export function SectionHeader({
  title,
  description,
  action,
}: {
  title: string
  description?: string
  action?: ReactNode
}) {
  return (
    <div className="mb-4 flex items-start justify-between gap-4">
      <div>
        <h2 className="text-[16px] font-semibold tracking-tight text-[var(--color-text)]">
          {title}
        </h2>
        {description && (
          <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--color-muted)]">
            {description}
          </p>
        )}
      </div>
      {action}
    </div>
  )
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode
  title: string
  description: string
  action?: ReactNode
}) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-dim)]">
        {icon}
      </div>
      <h3 className="text-[14.5px] font-semibold text-[var(--color-text)]">{title}</h3>
      <p className="mt-1.5 max-w-sm text-[12.5px] leading-relaxed text-[var(--color-muted)]">
        {description}
      </p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

export function Spinner({ size = 16 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      className="animate-spin"
      fill="none"
      style={{ animationDuration: '0.7s' }}
    >
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.22" strokeWidth="2.5" />
      <path
        d="M21 12a9 9 0 0 0-9-9"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
    </svg>
  )
}

export function Badge({
  children,
  tone = 'neutral',
}: {
  children: ReactNode
  tone?: 'neutral' | 'accent' | 'success' | 'warning' | 'danger'
}) {
  const tones = {
    neutral: 'bg-white/[0.06] text-[var(--color-muted)]',
    accent: 'bg-[rgba(139,92,246,0.16)] text-[#c4b1ff]',
    success: 'bg-[rgba(34,197,94,0.14)] text-[#6ee7a0]',
    warning: 'bg-[rgba(245,158,11,0.14)] text-[#fbbf24]',
    danger: 'bg-[rgba(255,69,69,0.14)] text-[#ff8a8a]',
  }
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-medium',
        tones[tone],
      )}
    >
      {children}
    </span>
  )
}

export function LevelMeter({
  level,
  label,
  muted,
}: {
  level: number
  label: string
  muted?: boolean
}) {
  const bars = 14
  const active = Math.round(level * bars)
  return (
    <div className="flex items-center gap-2.5">
      <span className="w-14 shrink-0 text-[11px] text-[var(--color-dim)]">{label}</span>
      <div className="flex flex-1 items-center gap-[2px]">
        {Array.from({ length: bars }).map((_, i) => {
          const on = !muted && i < active
          const hot = i > bars * 0.82
          return (
            <span
              key={i}
              className="h-2.5 flex-1 rounded-[1.5px] transition-colors duration-75"
              style={{
                background: on
                  ? hot
                    ? 'var(--color-rec)'
                    : i > bars * 0.6
                      ? 'var(--color-warning)'
                      : 'var(--color-success)'
                  : '#242a34',
              }}
            />
          )
        })}
      </div>
      {muted && <span className="text-[10px] text-[var(--color-rec)]">MUTE</span>}
    </div>
  )
}
