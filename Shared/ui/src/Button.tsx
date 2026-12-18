import type { ButtonHTMLAttributes } from 'react'

type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost'
type ButtonSize = 'sm' | 'md'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>
{
  variant?: ButtonVariant
  size?: ButtonSize
  isLoading?: boolean
  loadingText?: string
}

const VARIANT_CLASSES: Record<ButtonVariant, string> =
{
  primary: 'border border-white bg-white text-black hover:bg-zinc-200 disabled:bg-zinc-600 disabled:border-zinc-600 disabled:text-zinc-400',
  secondary: 'border border-white/12 bg-white/4 text-zinc-100 hover:border-white/20 hover:bg-white/8 disabled:text-zinc-600 disabled:border-white/6',
  danger: 'border border-red-900/60 bg-red-950/40 text-red-200 hover:bg-red-950/60 disabled:text-red-400/40 disabled:border-red-900/30',
  ghost: 'text-zinc-400 hover:text-white disabled:text-zinc-700',
}

const SIZE_CLASSES: Record<ButtonSize, string> =
{
  sm: 'px-3 py-1.5 text-xs min-h-[32px]',
  md: 'px-4 py-2 text-sm min-h-[40px]',
}

export function Button(
  {
    variant = 'primary',
    size = 'md',
    isLoading = false,
    loadingText,
    children,
    disabled,
    className = '',
    ...rest
  }: ButtonProps,
)
{
  const isDisabled = disabled || isLoading

  return (
    <button
      disabled={isDisabled}
      className={`cursor-pointer rounded-xl font-medium transition-all duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/30 focus-visible:ring-offset-1 focus-visible:ring-offset-black disabled:cursor-not-allowed ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
      {...rest}
    >
      {isLoading ? (loadingText ?? 'Loading...') : children}
    </button>
  )
}
