function triggerBrowserDownload(blob: Blob, filename: string): void
{
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}

export function downloadJsonFile(data: unknown, filename: string): void
{
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  triggerBrowserDownload(blob, filename)
}

export function downloadCsvFile(rows: string[][], filename: string): void
{
  const csv = rows
    .map((row) => row.map((cell) => `"${cell.replace(/"/g, '""')}"`).join(','))
    .join('\n')
  const blob = new Blob([csv], { type: 'text/csv' })
  triggerBrowserDownload(blob, filename)
}

export function downloadBlob(blob: Blob, filename: string): void
{
  triggerBrowserDownload(blob, filename)
}
