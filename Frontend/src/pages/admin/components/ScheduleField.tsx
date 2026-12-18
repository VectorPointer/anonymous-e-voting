
import { Input } from '../../../components'
import { combineDateAndTime, formatEuropeanDateTime } from '../../../lib/dates'

interface ScheduleFieldProps
{
  idPrefix: string
  label: string
  dateValue: string
  timeValue: string
  onDateChange: (value: string) => void
  onTimeChange: (value: string) => void
  dateError?: string
  timeError?: string
  timeZoneLabel: string
}

const TIME_OPTIONS = Array.from({ length: 24 * 4 }, (_, index) =>
{
  const hours = String(Math.floor(index / 4)).padStart(2, '0')
  const minutes = String((index % 4) * 15).padStart(2, '0')
  return `${hours}:${minutes}`
})



export function ScheduleField(
  {
    idPrefix,
    label,
    dateValue,
    timeValue,
    onDateChange,
    onTimeChange,
    dateError,
    timeError,
    timeZoneLabel,
  }: ScheduleFieldProps,
)
{

  const combined = combineDateAndTime(dateValue, timeValue)
  const preview = combined ? formatEuropeanDateTime(combined.toISOString()) : null

  return (
    <section className="rounded-[1.4rem] border border-white/8 bg-[#0b0b0c] p-4 sm:p-5">
      <div className="mb-4 space-y-1">
        <p className="text-sm font-medium text-white">{label}</p>
        <p className="text-xs text-zinc-500">Timezone: {timeZoneLabel}</p>
      </div>

      <div className="grid gap-4 md:grid-cols-[1.2fr_0.8fr]">
        <Input
          id={`${idPrefix}-date`}
          type="date"
          value={dateValue}
          onChange={(event) => onDateChange(event.target.value)}
          label="Date"
          error={dateError}
        />

        <div className="space-y-1.5">
          <label htmlFor={`${idPrefix}-time`} className="block text-sm text-zinc-300">
            Time
          </label>
          <select
            id={`${idPrefix}-time`}
            value={timeValue}
            onChange={(event) => onTimeChange(event.target.value)}
            className={`w-full rounded-xl border bg-[#0b0b0c] px-3.5 py-2.5 text-sm text-white transition-colors focus:outline-none ${
              timeError
                ? 'border-red-800/80 focus:border-red-500'
                : 'border-white/10 focus:border-white/30'
            }`}
          >
            <option value="">Select time</option>
            {TIME_OPTIONS.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
          {timeError ? (
            <p className="text-xs text-red-400">{timeError}</p>
          ) : (
            <p className="text-xs text-zinc-500">15-minute slots for a cleaner schedule.</p>
          )}
        </div>
      </div>

      <div className="mt-4 rounded-xl border border-white/8 bg-black/30 px-4 py-3">
        <p className="text-[11px] uppercase tracking-[0.24em] text-zinc-500">Preview</p>
        <p className="mt-2 text-sm text-zinc-200">
          {preview ?? 'Choose both date and time to preview the final schedule.'}
        </p>
      </div>
    </section>
  )
}
