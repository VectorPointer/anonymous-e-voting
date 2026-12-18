import { Button, Alert } from '../../../components'

interface PublishResultsFormProps
{
  options: string[]
  results: Record<string, number> | null
  isSubmitting: boolean
  onSubmit: () => void
}

export function PublishResultsForm({ options, results, isSubmitting, onSubmit }: PublishResultsFormProps)
{
  const totalVotes = Object.values(results ?? {}).reduce((sum, value) => sum + value, 0)

  function handleSubmit(event: React.FormEvent)
  {
    event.preventDefault()
    onSubmit()
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {!results ? (
        <Alert variant="warning">
          The tally module has not synchronized the results yet. This screen is no longer manual.
        </Alert>
      ) : (
        <div className="space-y-3 rounded-lg border border-[#1f1f1f] bg-[#0a0a0a] p-4">
          {options.map((option) => (
            <div key={option} className="flex items-center justify-between gap-4 text-sm">
              <span className="text-zinc-300">{option}</span>
              <span className="text-white font-medium">{results[option] ?? 0}</span>
            </div>
          ))}
          <p className="border-t border-[#1f1f1f] pt-2 text-zinc-600 text-xs">
            Total votes in tally: {totalVotes}
          </p>
        </div>
      )}

      <p className="text-zinc-600 text-xs">
        Results are synchronized automatically by the tally pipeline. The platform only closes the election once those results exist.
      </p>

      <Button type="submit" disabled={!results} isLoading={isSubmitting} loadingText="Closing...">
        Close election with synchronized tally
      </Button>
    </form>
  )
}
