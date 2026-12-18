import { Button } from '@isego/ui'
import { BrandLockup } from './BrandLockup'

interface AuditNavbarProps {
  email: string
  onSignOut: () => void
}

export function AuditNavbar({ email, onSignOut }: AuditNavbarProps) {
  return (
    <nav className="sticky top-0 z-40 border-b border-white/8 bg-[linear-gradient(180deg,rgba(8,8,10,0.94),rgba(8,8,10,0.82))] px-4 py-3 backdrop-blur-xl sm:px-6 sm:py-4">
      <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-4">
        <BrandLockup size="sm" subtitle="Auditor workspace" />
        <div className="flex min-w-0 items-center gap-2 sm:gap-4">
          <span className="hidden min-w-0 truncate text-xs text-zinc-500 sm:inline sm:text-sm">{email}</span>
          <Button variant="ghost" size="sm" onClick={onSignOut}>Sign out</Button>
        </div>
      </div>
    </nav>
  )
}
