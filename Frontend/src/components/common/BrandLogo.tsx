import { Link } from 'react-router-dom'
import { APP_ROUTES } from '../../lib/routes'
import { BrandMark } from '@isego/ui'

type BrandLogoSize = 'sm' | 'md' | 'lg'
type BrandLogoAlign = 'left' | 'center'

interface BrandLogoProps
{
  subtitle?: string
  size?: BrandLogoSize
  align?: BrandLogoAlign
  className?: string
}

const SIZE_CLASSES: Record<BrandLogoSize, { mark: string; wordmark: string; subtitle: string }> =
{
  sm: {
    mark: 'h-10 w-10 sm:h-11 sm:w-11',
    wordmark: 'text-lg sm:text-xl',
    subtitle: 'text-[11px]',
  },
  md: {
    mark: 'h-11 w-11 sm:h-12 sm:w-12',
    wordmark: 'text-xl sm:text-2xl',
    subtitle: 'text-xs',
  },
  lg: {
    mark: 'h-14 w-14 sm:h-16 sm:w-16',
    wordmark: 'text-2xl sm:text-[2rem]',
    subtitle: 'text-sm',
  },
}

export function BrandLogo(
  {
    subtitle,
    size = 'md',
    align = 'left',
    className = '',
  }: BrandLogoProps,
)
{
  const alignmentClass = align === 'center' ? 'items-center text-center' : 'items-start text-left'

  return (
    <Link
      to={APP_ROUTES.home}
      aria-label="Go to the main menu"
      className={`group inline-flex flex-col gap-1 ${alignmentClass} ${className}`}
    >
      <div className="inline-flex items-center gap-3 transition-transform duration-200 group-hover:scale-[1.01]">
        <BrandMark className={SIZE_CLASSES[size].mark} />
        <span
          className={`${SIZE_CLASSES[size].wordmark} font-brand font-semibold tracking-[0.34em] text-white`}
          aria-hidden="true"
        >
          ISEGO
        </span>
      </div>

      {subtitle && (
        <span className={`${SIZE_CLASSES[size].subtitle} text-zinc-500`}>
          {subtitle}
        </span>
      )}
    </Link>
  )
}
