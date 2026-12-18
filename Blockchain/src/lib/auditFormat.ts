export function shortHex(value: string | null | undefined, visible = 10): string {
  if (!value || value === '-') {
    return '-'
  }
  return value.length <= visible * 2 ? value : `${value.slice(0, visible)}...${value.slice(-visible)}`
}

export function formatTimestampSeconds(value: number | null | undefined): string {
  if (!value && value !== 0) {
    return '-'
  }
  return new Date(value * 1000).toLocaleString('en-GB')
}

export function formatTimestampMs(value: number | null | undefined): string {
  if (!value && value !== 0) {
    return '-'
  }
  return new Date(value).toLocaleString('en-GB')
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) {
    return '-'
  }

  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString('en-GB')
}

export function formatNumber(value: string | number): string {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed.toLocaleString('en-GB') : String(value)
}
