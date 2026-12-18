import { afterEach, describe, expect, it, vi } from 'vitest'
import { getDefaultElectionDates, toFlooredTimeInputValue } from '../../src/lib/dates'

describe('date defaults', () => {
  const originalTz = process.env.TZ

  afterEach(() => {
    vi.useRealTimers()
    process.env.TZ = originalTz
  })

  it('floors the default opening time to the previous 15-minute slot', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-05-08T12:37:00.000Z'))

    const defaults = getDefaultElectionDates()

    expect(defaults.openTime).toBe(toFlooredTimeInputValue('2026-05-08T12:37:00.000Z'))
    expect(defaults.closeTime).toBe(defaults.openTime)
  })

  it('uses the local Madrid time instead of adding the timezone offset twice', () => {
    process.env.TZ = 'Europe/Madrid'
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-05-08T16:24:00.000Z'))

    const defaults = getDefaultElectionDates()

    expect(defaults.openDate).toBe('2026-05-08')
    expect(defaults.openTime).toBe('18:15')
    expect(defaults.closeTime).toBe('18:15')
  })
})
