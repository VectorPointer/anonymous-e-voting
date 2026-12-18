function pad(value: number): string
{
  return String(value).padStart(2, '0')
}

function asDate(value: string): Date
{
  return new Date(value)
}

function toClockInputValue(totalMinutes: number): string
{
  const minutesPerDay = 24 * 60
  const normalizedMinutes = ((totalMinutes % minutesPerDay) + minutesPerDay) % minutesPerDay
  const hours = Math.floor(normalizedMinutes / 60)
  const minutes = normalizedMinutes % 60
  return `${pad(hours)}:${pad(minutes)}`
}

export function formatEuropeanDate(value: string): string
{
  const date = asDate(value)
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`
}

export function formatEuropeanDateTime(value: string): string
{
  const date = asDate(value)
  return `${formatEuropeanDate(value)} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function toDateInputValue(value: string): string
{
  const date = asDate(value)
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function toTimeInputValue(value: string): string
{
  const date = asDate(value)
  const totalMinutes = date.getHours() * 60 + date.getMinutes()
  // Redondear a 15 minutos
  const roundedMinutes = Math.round(totalMinutes / 15) * 15
  return toClockInputValue(roundedMinutes)
}

export function toFlooredTimeInputValue(value: string): string
{
  const date = asDate(value)
  const totalMinutes = date.getHours() * 60 + date.getMinutes()
  const flooredMinutes = Math.floor(totalMinutes / 15) * 15
  return toClockInputValue(flooredMinutes)
}

export function getDefaultElectionDates(): { openDate: string; openTime: string; closeDate: string; closeTime: string }
{
  const now = new Date()
  const oneWeekLater = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000)
  const nowTime = toFlooredTimeInputValue(now.toISOString())

  return {
    openDate: toDateInputValue(now.toISOString()),
    openTime: nowTime,
    closeDate: toDateInputValue(oneWeekLater.toISOString()),
    closeTime: nowTime,
  }
}

export function combineDateAndTime(datePart: string, timePart: string): Date | null
{
  if (!datePart || !timePart)
  {
    return null
  }

  const dateMatch = datePart.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/)
  const timeMatch = timePart.trim().match(/^(\d{2}):(\d{2})$/)

  if (!dateMatch || !timeMatch)
  {
    return null
  }

  const [, rawYear, rawMonth, rawDay] = dateMatch
  const [, rawHours, rawMinutes] = timeMatch

  const year = Number(rawYear)
  const month = Number(rawMonth)
  const day = Number(rawDay)
  const hours = Number(rawHours)
  const minutes = Number(rawMinutes)

  const combined = new Date(year, month - 1, day, hours, minutes)
  if (
    Number.isNaN(combined.getTime())
    || combined.getFullYear() !== year
    || combined.getMonth() !== month - 1
    || combined.getDate() !== day
    || combined.getHours() !== hours
    || combined.getMinutes() !== minutes
  )
  {
    return null
  }

  return combined
}
