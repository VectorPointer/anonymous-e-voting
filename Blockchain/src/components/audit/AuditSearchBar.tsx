import type { ReactNode } from 'react'
import { Button, Input } from '@isego/ui'

interface AuditSearchBarProps {
  readonly value: string
  readonly placeholder: string
  readonly onChange: (value: string) => void
  readonly onClear: () => void
  readonly actions?: ReactNode
}

export function AuditSearchBar({ value, placeholder, onChange, onClear, actions }: AuditSearchBarProps) {
  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="min-w-[240px] flex-1">
        <Input
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          className="font-mono"
        />
      </div>
      {actions}
      <Button variant="secondary" type="button" onClick={onClear}>Clear</Button>
    </div>
  )
}
