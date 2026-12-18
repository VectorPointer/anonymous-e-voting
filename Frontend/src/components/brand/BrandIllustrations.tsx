import { useId } from 'react'

interface IllustrationProps
{
  className?: string
}

function useSvgId(prefix: string)
{
  return `${prefix}-${useId().replace(/:/g, '')}`
}

export function HeroSignalIllustration({ className = '' }: IllustrationProps)
{
  const glowId = useSvgId('hero-glow')
  const panelId = useSvgId('hero-panel')

  return (
    <svg viewBox="0 0 560 420" className={className} fill="none" aria-hidden="true">
      <defs>
        <radialGradient id={glowId} cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(280 210) rotate(90) scale(170 240)">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.08" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={panelId} x1="210" y1="126" x2="350" y2="294" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.1" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0.02" />
        </linearGradient>
      </defs>

      <rect x="1" y="1" width="558" height="418" rx="32" fill="#050506" stroke="rgba(255,255,255,0.08)" />
      <rect x="1" y="1" width="558" height="418" rx="32" fill={`url(#${glowId})`} />

      <g fill="rgba(255,255,255,0.08)">
        <circle cx="112" cy="86" r="2" />
        <circle cx="156" cy="114" r="2" />
        <circle cx="118" cy="142" r="2" />
        <circle cx="444" cy="92" r="2" />
        <circle cx="416" cy="124" r="2" />
        <circle cx="452" cy="148" r="2" />
        <circle cx="132" cy="308" r="2" />
        <circle cx="166" cy="340" r="2" />
        <circle cx="420" cy="304" r="2" />
        <circle cx="452" cy="334" r="2" />
      </g>

      <g opacity="0.24" stroke="rgba(255,255,255,0.12)" strokeWidth="2">
        <circle cx="280" cy="210" r="118" />
        <circle cx="280" cy="210" r="78" />
      </g>

      <g stroke="rgba(255,255,255,0.14)" strokeWidth="2.4" strokeLinecap="round">
        <path d="M196 140L243 187" />
        <path d="M364 140L317 187" />
        <path d="M178 210H224" />
        <path d="M382 210H336" />
        <path d="M206 294L245 249" />
        <path d="M354 294L315 249" />
      </g>

      <circle cx="178" cy="210" r="16" fill="#0b0b0d" stroke="rgba(255,255,255,0.12)" />
      <circle cx="196" cy="140" r="16" fill="#0b0b0d" stroke="rgba(255,255,255,0.12)" />
      <circle cx="364" cy="140" r="16" fill="#0b0b0d" stroke="rgba(255,255,255,0.12)" />
      <circle cx="382" cy="210" r="16" fill="#0b0b0d" stroke="rgba(255,255,255,0.12)" />
      <circle cx="206" cy="294" r="16" fill="#0b0b0d" stroke="rgba(255,255,255,0.12)" />
      <circle cx="354" cy="294" r="16" fill="#0b0b0d" stroke="rgba(255,255,255,0.12)" />

      <circle cx="178" cy="210" r="4" fill="#f4f4f5" />
      <path d="M191 140H201" stroke="var(--state-registration-accent)" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M359 140L364 145L371 136" stroke="#f4f4f5" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M377 210H387" stroke="#f4f4f5" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M206 287V301" stroke="#f4f4f5" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M347 294H361" stroke="var(--state-voting-accent)" strokeWidth="2.4" strokeLinecap="round" />

      <rect x="211" y="141" width="138" height="138" rx="38" fill={`url(#${panelId})`} stroke="rgba(255,255,255,0.12)" />
      <path
        d="M280 168L318 186V212C318 235.5 302.4 253.6 280 264C257.6 253.6 242 235.5 242 212V186L280 168Z"
        fill="#0f0f12"
        stroke="rgba(255,255,255,0.16)"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <rect x="258" y="194" width="44" height="28" rx="10" fill="#f4f4f5" />
      <path d="M267.5 208L273.5 214L291 196.5" stroke="#09090b" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M280 168V154" stroke="rgba(255,255,255,0.16)" strokeWidth="2.4" strokeLinecap="round" />
      <circle cx="280" cy="150" r="9" fill="#0b0b0d" stroke="rgba(255,255,255,0.12)" />
      <circle cx="280" cy="150" r="3.5" fill="#f4f4f5" />

      <rect x="82" y="108" width="86" height="48" rx="18" fill="#0a0a0c" stroke="rgba(255,255,255,0.08)" />
      <path d="M104 132H146" stroke="rgba(255,255,255,0.14)" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M118 120H132" stroke="#f4f4f5" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="150" cy="132" r="4" fill="var(--state-registration-accent)" />

      <rect x="392" y="108" width="86" height="48" rx="18" fill="#0a0a0c" stroke="rgba(255,255,255,0.08)" />
      <path d="M416 118L445 132L416 146V118Z" fill="#17171b" stroke="rgba(255,255,255,0.14)" strokeLinejoin="round" />
      <path d="M425 132L431 138L444 124" stroke="#f4f4f5" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />

      <rect x="236" y="314" width="88" height="48" rx="18" fill="#0a0a0c" stroke="rgba(255,255,255,0.08)" />
      <path d="M257 338H303" stroke="rgba(255,255,255,0.14)" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="280" cy="338" r="10" fill="#17171b" stroke="rgba(255,255,255,0.14)" />
      <path d="M275.5 338L278.5 341L284.5 335" stroke="var(--state-voting-accent)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function AccessMatrixIllustration({ className = '' }: IllustrationProps)
{
  return (
    <svg viewBox="0 0 320 220" className={className} fill="none" aria-hidden="true">
      <rect x="1" y="1" width="318" height="218" rx="28" fill="#070708" stroke="rgba(255,255,255,0.08)" />
      <rect x="52" y="44" width="216" height="132" rx="24" fill="#0b0b0d" stroke="rgba(255,255,255,0.08)" />

      {[
        [72, 66], [72, 108], [72, 150], [136, 66], [136, 108], [136, 150], [200, 66], [200, 108], [200, 150],
      ].map(([x, y], index) => (
        <rect
          key={`${x}-${y}`}
          x={x}
          y={y}
          width="46"
          height="22"
          rx="11"
          fill={index === 1 || index === 4 || index === 7 ? '#f4f4f5' : '#17171b'}
        />
      ))}

      <rect x="78" y="30" width="74" height="22" rx="11" fill="rgba(255,255,255,0.06)" stroke="rgba(255,255,255,0.08)" />
      <text x="96" y="44" fill="#ffffff" fontFamily="'Geist', sans-serif" fontSize="11" fontWeight="600">CSV list</text>

      <rect x="168" y="30" width="90" height="22" rx="11" fill="rgba(59,130,246,0.12)" stroke="rgba(59,130,246,0.3)" />
      <text x="190" y="44" fill="#bfdbfe" fontFamily="'Geist', sans-serif" fontSize="11" fontWeight="600">Domain rule</text>

      <path d="M160 62V174" stroke="rgba(255,255,255,0.12)" strokeWidth="2" strokeDasharray="4 6" />
      <circle cx="160" cy="104" r="8" fill="var(--state-registration-accent)" />
      <circle cx="160" cy="146" r="8" fill="var(--state-voting-accent)" />
    </svg>
  )
}

export function WorkspaceRolesIllustration({ className = '' }: IllustrationProps)
{
  return (
    <svg viewBox="0 0 320 220" className={className} fill="none" aria-hidden="true">
      <rect x="1" y="1" width="318" height="218" rx="28" fill="#070708" stroke="rgba(255,255,255,0.08)" />
      <rect x="46" y="42" width="228" height="136" rx="24" fill="#0b0b0d" stroke="rgba(255,255,255,0.08)" />

      <rect x="66" y="62" width="86" height="96" rx="22" fill="#121216" />
      <rect x="168" y="62" width="86" height="96" rx="22" fill="#121216" />

      <circle cx="109" cy="92" r="16" fill="#f4f4f5" />
      <rect x="84" y="118" width="50" height="10" rx="5" fill="#27272a" />
      <rect x="78" y="136" width="62" height="10" rx="5" fill="#18181b" />

      <circle cx="211" cy="92" r="16" fill="#d4d4d8" />
      <rect x="186" y="118" width="50" height="10" rx="5" fill="#27272a" />
      <rect x="180" y="136" width="62" height="10" rx="5" fill="#18181b" />

      <rect x="72" y="30" width="70" height="22" rx="11" fill="rgba(255,255,255,0.06)" stroke="rgba(255,255,255,0.08)" />
      <text x="90" y="44" fill="#ffffff" fontFamily="'Space Grotesk', 'Geist', sans-serif" fontSize="11" fontWeight="700">Manager</text>

      <rect x="178" y="30" width="66" height="22" rx="11" fill="rgba(255,255,255,0.06)" stroke="rgba(255,255,255,0.08)" />
      <text x="195" y="44" fill="#ffffff" fontFamily="'Space Grotesk', 'Geist', sans-serif" fontSize="11" fontWeight="700">Auditor</text>

      <path d="M114 184H206" stroke="rgba(255,255,255,0.08)" strokeWidth="2" strokeLinecap="round" />
      <circle cx="160" cy="184" r="10" fill="var(--state-voting-accent)" />
    </svg>
  )
}

export function AuditTrailIllustration({ className = '' }: IllustrationProps)
{
  return (
    <svg viewBox="0 0 320 220" className={className} fill="none" aria-hidden="true">
      <rect x="1" y="1" width="318" height="218" rx="28" fill="#070708" stroke="rgba(255,255,255,0.08)" />
      <rect x="48" y="38" width="224" height="144" rx="24" fill="#0b0b0d" stroke="rgba(255,255,255,0.08)" />

      <rect x="72" y="60" width="88" height="18" rx="9" fill="#17171b" />
      <rect x="72" y="94" width="176" height="12" rx="6" fill="#202024" />
      <rect x="72" y="118" width="148" height="12" rx="6" fill="#17171b" />
      <rect x="72" y="142" width="164" height="12" rx="6" fill="#202024" />

      <path d="M230 74L250 94L230 114" stroke="var(--state-tallying-accent)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M198 94H248" stroke="var(--state-tallying-accent)" strokeWidth="3" strokeLinecap="round" />

      <circle cx="252" cy="146" r="16" fill="rgba(251,146,60,0.14)" stroke="rgba(251,146,60,0.34)" />
      <path d="M246 146L250 150L258 142" stroke="#fdba74" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function ElectionFlowIllustration({ className = '' }: IllustrationProps)
{
  return (
    <svg viewBox="0 0 680 360" className={className} fill="none" aria-hidden="true">
      <rect x="1" y="1" width="678" height="358" rx="32" fill="#050506" stroke="rgba(255,255,255,0.08)" />
      <path d="M136 180H544" stroke="rgba(255,255,255,0.14)" strokeWidth="2" strokeDasharray="6 10" />

      <circle cx="136" cy="180" r="10" fill="var(--state-setup-accent)" />
      <circle cx="340" cy="180" r="10" fill="var(--state-voting-accent)" />
      <circle cx="544" cy="180" r="10" fill="var(--state-closed-accent)" />

      <rect x="48" y="118" width="176" height="118" rx="26" fill="#0a0a0c" stroke="rgba(255,255,255,0.08)" />
      <text x="72" y="154" fill="#ffffff" fontFamily="'Space Grotesk', 'Geist', sans-serif" fontSize="18" fontWeight="700">01</text>
      <text x="72" y="180" fill="#ffffff" fontFamily="'Geist', sans-serif" fontSize="18" fontWeight="600">Configure</text>
      <text x="72" y="206" fill="#a1a1aa" fontFamily="'Geist', sans-serif" fontSize="14">Prepare the election</text>
      <text x="72" y="226" fill="#a1a1aa" fontFamily="'Geist', sans-serif" fontSize="14">before it opens.</text>

      <rect x="252" y="118" width="176" height="118" rx="26" fill="#0a0a0c" stroke="rgba(255,255,255,0.08)" />
      <text x="276" y="154" fill="#ffffff" fontFamily="'Space Grotesk', 'Geist', sans-serif" fontSize="18" fontWeight="700">02</text>
      <text x="276" y="180" fill="#ffffff" fontFamily="'Geist', sans-serif" fontSize="18" fontWeight="600">Operate</text>
      <text x="276" y="206" fill="#a1a1aa" fontFamily="'Geist', sans-serif" fontSize="14">Validate and run</text>
      <text x="276" y="226" fill="#a1a1aa" fontFamily="'Geist', sans-serif" fontSize="14">the live process.</text>

      <rect x="456" y="118" width="176" height="118" rx="26" fill="#0a0a0c" stroke="rgba(255,255,255,0.08)" />
      <text x="480" y="154" fill="#ffffff" fontFamily="'Space Grotesk', 'Geist', sans-serif" fontSize="18" fontWeight="700">03</text>
      <text x="480" y="180" fill="#ffffff" fontFamily="'Geist', sans-serif" fontSize="18" fontWeight="600">Publish</text>
      <text x="480" y="206" fill="#a1a1aa" fontFamily="'Geist', sans-serif" fontSize="14">Close and expose</text>
      <text x="480" y="226" fill="#a1a1aa" fontFamily="'Geist', sans-serif" fontSize="14">clear final results.</text>
    </svg>
  )
}
