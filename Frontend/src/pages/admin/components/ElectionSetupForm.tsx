import { useState } from 'react'
import { Alert, Button, Input, Textarea } from '../../../components'
import { VALIDATION } from '../../../types'
import type { CreateElectionInput } from '../../../types'
import { combineDateAndTime, toDateInputValue, toTimeInputValue, getDefaultElectionDates } from '../../../lib/dates'
import { ScheduleField } from './ScheduleField'

interface ElectionSetupFormProps
{
  initialValues?: {
    title: string
    description: string | null
    options: string[]
    openTime: string
    closeTime: string
    voterAccessConfig: CreateElectionInput['voterAccessConfig']
  }
  isSaving: boolean
  error?: string | null
  submitLabel?: string
  loadingLabel?: string
  onSubmit: (input: CreateElectionInput) => void
}

type FieldKey = 'title' | 'options' | 'openDate' | 'openClock' | 'closeDate' | 'closeClock'
type FieldErrors = Partial<Record<FieldKey, string>>

function normalizeOptions(options: string[]): string[]
{
  return options.map((option) => option.trim()).filter(Boolean)
}

function getDuplicateOptions(options: string[]): string[]
{
  const seen = new Set<string>()
  const duplicates = new Set<string>()

  options.forEach((option) =>
  {
    const normalized = option.trim().toLowerCase()
    if (!normalized)
    {
      return
    }

    if (seen.has(normalized))
    {
      duplicates.add(option.trim())
      return
    }

    seen.add(normalized)
  })

  return [...duplicates]
}

export function ElectionSetupForm(
  {
    initialValues,
    isSaving,
    error: externalError,
    submitLabel = 'Save changes',
    loadingLabel = 'Saving...',
    onSubmit,
  }: ElectionSetupFormProps,
)
{
  const defaults = getDefaultElectionDates()
  const [title, setTitle] = useState(initialValues?.title ?? '')
  const [description, setDescription] = useState(initialValues?.description ?? '')
  const [options, setOptions] = useState(
    initialValues && initialValues.options.length >= VALIDATION.OPTIONS_MIN
      ? [...initialValues.options]
      : ['', ''],
  )
  const [openDate, setOpenDate] = useState(
    initialValues?.openTime ? toDateInputValue(initialValues.openTime) : defaults.openDate,
  )
  const [openClock, setOpenClock] = useState(
    initialValues?.openTime ? toTimeInputValue(initialValues.openTime) : defaults.openTime,
  )
  const [closeDate, setCloseDate] = useState(
    initialValues?.closeTime ? toDateInputValue(initialValues.closeTime) : defaults.closeDate,
  )
  const [closeClock, setCloseClock] = useState(
    initialValues?.closeTime ? toTimeInputValue(initialValues.closeTime) : defaults.closeTime,
  )
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const browserTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'local time'

  function handleOptionChange(index: number, value: string)
  {
    setFieldErrors((current) => ({ ...current, options: undefined }))
    const next = [...options]
    next[index] = value
    setOptions(next)
  }

  function handleAddOption()
  {
    if (options.length >= VALIDATION.OPTIONS_MAX)
    {
      return
    }
    setOptions([...options, ''])
  }

  function handleRemoveOption(index: number)
  {
    if (options.length <= VALIDATION.OPTIONS_MIN)
    {
      return
    }
    setOptions(options.filter((_, optionIndex) => optionIndex !== index))
  }

  function handleSubmit(event: React.FormEvent)
  {
    event.preventDefault()
    setFormError(null)
    setFieldErrors({})

    const nextFieldErrors: FieldErrors = {}
    const normalizedTitle = title.trim()
    const normalizedOptions = normalizeOptions(options)
    const duplicateOptions = getDuplicateOptions(options)
    const openDateTime = combineDateAndTime(openDate, openClock)
    const closeDateTime = combineDateAndTime(closeDate, closeClock)

    if (!normalizedTitle)
    {
      nextFieldErrors.title = 'Add a title before saving the election.'
    }

    if (normalizedOptions.length < VALIDATION.OPTIONS_MIN)
    {
      nextFieldErrors.options = `Add at least ${VALIDATION.OPTIONS_MIN} non-empty options.`
    }
    else if (duplicateOptions.length > 0)
    {
      nextFieldErrors.options = `Each option must be different. Repeated: ${duplicateOptions.join(', ')}.`
    }

    if (!openDate.trim())
    {
      nextFieldErrors.openDate = 'Choose the day when registration and voting should open.'
    }
    else if (!openDateTime)
    {
      nextFieldErrors.openDate = 'Choose a valid opening date.'
    }

    if (!openClock.trim())
    {
      nextFieldErrors.openClock = 'Select the opening time.'
    }

    if (!closeDate.trim())
    {
      nextFieldErrors.closeDate = 'Choose the day when voting should close.'
    }
    else if (!closeDateTime)
    {
      nextFieldErrors.closeDate = 'Choose a valid closing date.'
    }

    if (!closeClock.trim())
    {
      nextFieldErrors.closeClock = 'Select the closing time.'
    }

    if (Object.keys(nextFieldErrors).length > 0)
    {
      setFieldErrors(nextFieldErrors)
      return
    }

    if (!openDateTime || !closeDateTime)
    {
      setFormError('Review the schedule and make sure both date and time are complete.')
      return
    }

    if (openDateTime >= closeDateTime)
    {
      setFormError('The opening time must be earlier than the closing time.')
      return
    }

    onSubmit({
      title: normalizedTitle,
      description: description.trim() || undefined,
      options: normalizedOptions,
      openTime: openDateTime.toISOString(),
      closeTime: closeDateTime.toISOString(),
      voterAccessConfig: { mode: 'csv-upload' },
    })
  }

  const displayError = formError ?? externalError

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-5">
      {displayError && <Alert>{displayError}</Alert>}

      <Input
        id="edit-title"
        type="text"
        maxLength={VALIDATION.TITLE_MAX_LENGTH}
        value={title}
        onChange={(event) =>
        {
          setTitle(event.target.value)
          setFieldErrors((current) => ({ ...current, title: undefined }))
        }}
        label="Title"
        error={fieldErrors.title}
      />

      <Textarea
        id="edit-description"
        maxLength={VALIDATION.DESCRIPTION_MAX_LENGTH}
        rows={3}
        value={description}
        onChange={(event) => setDescription(event.target.value)}
        label="Description"
      />

      <div>
        <label className="mb-2 block text-sm text-zinc-300">Options (min {VALIDATION.OPTIONS_MIN}, max {VALIDATION.OPTIONS_MAX})</label>
        <div className="space-y-2">
          {options.map((option, index) => (
            <div key={index} className="flex gap-2">
              <Input
                type="text"
                maxLength={VALIDATION.OPTION_MAX_LENGTH}
                value={option}
                onChange={(event) => handleOptionChange(index, event.target.value)}
                placeholder={`Option ${index + 1}`}
                error={index === 0 ? fieldErrors.options : undefined}
              />
              {options.length > VALIDATION.OPTIONS_MIN && (
                <button
                  type="button"
                  onClick={() => handleRemoveOption(index)}
                  className="text-zinc-500 hover:text-red-400 text-sm px-2 transition-colors"
                >
                  x
                </button>
              )}
            </div>
          ))}
        </div>
        {options.length < VALIDATION.OPTIONS_MAX && (
          <button
            type="button"
            onClick={handleAddOption}
            className="text-zinc-500 hover:text-white text-sm mt-2 transition-colors"
          >
            + Add option
          </button>
        )}
        {fieldErrors.options && (
          <p className="mt-2 text-xs text-red-400">{fieldErrors.options}</p>
        )}
      </div>

      <div className="space-y-3">
        <div>
          <p className="mb-1 text-sm text-zinc-300">Schedule</p>
          <p className="text-xs text-zinc-500">
            Pick the day and the exact slot cleanly. The schedule is saved using your current timezone: {browserTimeZone}.
          </p>
        </div>
        <div className="grid gap-4 xl:grid-cols-2">
          <ScheduleField
            idPrefix="edit-open"
            label="Opens at"
            dateValue={openDate}
            timeValue={openClock}
            onDateChange={(value) =>
            {
              setOpenDate(value)
              setFieldErrors((current) => ({ ...current, openDate: undefined }))
            }}
            onTimeChange={(value) =>
            {
              setOpenClock(value)
              setFieldErrors((current) => ({ ...current, openClock: undefined }))
            }}
            dateError={fieldErrors.openDate}
            timeError={fieldErrors.openClock}
            timeZoneLabel={browserTimeZone}
          />

          <ScheduleField
            idPrefix="edit-close"
            label="Closes at"
            dateValue={closeDate}
            timeValue={closeClock}
            onDateChange={(value) =>
            {
              setCloseDate(value)
              setFieldErrors((current) => ({ ...current, closeDate: undefined }))
            }}
            onTimeChange={(value) =>
            {
              setCloseClock(value)
              setFieldErrors((current) => ({ ...current, closeClock: undefined }))
            }}
            dateError={fieldErrors.closeDate}
            timeError={fieldErrors.closeClock}
            timeZoneLabel={browserTimeZone}
          />
        </div>
      </div>

      <div className="rounded-[1.4rem] border border-white/8 bg-[#0b0b0c] p-4 sm:p-5">
        <p className="text-sm font-medium text-white">Voter access</p>
        <p className="mt-1 text-sm text-zinc-400">
          This election uses CSV onboarding only. After saving, upload the census file with the voters allowed to enter.
        </p>
        <p className="mt-2 text-xs text-zinc-500">
          The backend prepares and publishes the crypto artifacts automatically from the election setup.
        </p>
      </div>

      <Button type="submit" isLoading={isSaving} loadingText={loadingLabel}>
        {submitLabel}
      </Button>
    </form>
  )
}
