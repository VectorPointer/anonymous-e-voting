import { useRef, useState } from 'react'
import { Alert, Button } from '../../../components'
import { VALIDATION } from '../../../types'

interface CensusUploadFormProps
{
  isUploading: boolean
  error?: string | null
  onUpload: (file: File) => void
}

interface CsvPreview
{
  invalidLines: string[]
}

function parseCsvPreview(text: string): CsvPreview
{
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)

  const invalidLines: string[] = []

  for (const line of lines)
  {
    const columns = line.split(';')
    if (columns.length !== 2)
    {
      invalidLines.push(line)
      continue
    }

    const user = columns[0]?.trim()
    const code = columns[1]?.trim()

    if (!user || !code)
    {
      invalidLines.push(line)
      continue
    }

  }

  return {
    invalidLines,
  }
}

export function CensusUploadForm({ isUploading, error: externalError, onUpload }: CensusUploadFormProps)
{
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<CsvPreview | null>(null)
  const [formError, setFormError] = useState<string | null>(null)

  async function handleFileChange(event: React.ChangeEvent<HTMLInputElement>)
  {
    setFormError(null)
    setPreview(null)

    const file = event.target.files?.[0]
    if (!file)
    {
      setSelectedFile(null)
      return
    }

    if (file.size > VALIDATION.CSV_MAX_SIZE_BYTES)
    {
      setFormError(`File is too large. Maximum size is ${VALIDATION.CSV_MAX_SIZE_BYTES / (1024 * 1024)} MB.`)
      setSelectedFile(null)
      return
    }

    if (!file.name.endsWith('.csv') && file.type !== 'text/csv')
    {
      setFormError('Please select a CSV file.')
      setSelectedFile(null)
      return
    }

    setSelectedFile(file)

    try
    {
      const text = await file.text()
      const csvPreview = parseCsvPreview(text)

      if (text.trim().length === 0)
      {
        setFormError('The file does not contain `user;code` rows.')
        return
      }

      if (csvPreview.invalidLines.length > 0)
      {
        setFormError('The file contains invalid rows. Use exact `user;code` lines and do not include a header.')
        return
      }

      setPreview(csvPreview)
    }
    catch
    {
      setFormError('Failed to read the CSV file.')
    }
  }

  function handleSubmit(event: React.FormEvent)
  {
    event.preventDefault()
    if (!selectedFile || !preview || preview.invalidLines.length > 0)
    {
      return
    }

    onUpload(selectedFile)
  }

  function handleReset()
  {
    setSelectedFile(null)
    setPreview(null)
    setFormError(null)
    if (fileInputRef.current)
    {
      fileInputRef.current.value = ''
    }
  }

  const displayError = formError ?? externalError

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-2">
        <p className="text-sm leading-6 text-zinc-400">
          Upload the CA census in plain `user;code` format. The first line is already data, not a header.
        </p>
        <p className="text-xs text-zinc-600">
          Example: `alice42;482913`
        </p>
        <p className="text-xs text-zinc-600">
          Once a user registers a commitment, that row becomes locked. Future census uploads must keep the same `user;code` for that user.
        </p>

        <div className="flex flex-wrap items-center gap-3">
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,text/csv"
            onChange={handleFileChange}
            className="text-sm text-zinc-400 file:mr-3 file:rounded-xl file:border file:border-white/10 file:bg-[#0b0b0c] file:px-3.5 file:py-2 file:text-sm file:text-zinc-200 file:transition-colors hover:file:bg-white/6"
          />
          {selectedFile && (
            <button
              type="button"
              onClick={handleReset}
              className="text-sm text-zinc-500 transition-colors hover:text-white"
            >
              Clear
            </button>
          )}
        </div>
      </div>

      {displayError && <Alert>{displayError}</Alert>}

      {preview && (
        <div className="space-y-2 rounded-xl border border-white/8 bg-[#0b0b0c] p-4">
          <p className="text-sm text-white">File format validated locally.</p>
          <p className="text-xs text-zinc-500">
            The CA will replace the full election census with this file.
          </p>
        </div>
      )}

      {preview && (
        <Button
          type="submit"
          isLoading={isUploading}
          loadingText="Uploading..."
        >
          Upload census to CA
        </Button>
      )}
    </form>
  )
}
