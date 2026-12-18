import isegoMarkUrl from './isego.svg'

interface BrandMarkProps
{
  className?: string
  framed?: boolean
}

export function BrandMark({ className = '', framed = true }: BrandMarkProps)
{
  if (!framed)
  {
    return (
      <img
        src={isegoMarkUrl}
        alt="ISEGO"
        className={className}
        draggable="false"
      />
    )
  }

  return (
    <div className={`inline-flex items-center justify-center rounded-[1.2rem] border border-white/10 bg-[linear-gradient(180deg,rgba(14,14,16,0.98),rgba(7,7,9,0.98))] p-2 shadow-[0_18px_40px_rgba(0,0,0,0.24)] ${className}`.trim()}>
      <img
        src={isegoMarkUrl}
        alt="ISEGO"
        className="h-full w-full object-contain"
        draggable="false"
      />
    </div>
  )
}
