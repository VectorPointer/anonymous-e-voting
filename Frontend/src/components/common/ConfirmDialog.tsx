import { useEffect, useRef } from 'react'
import { Button } from '@isego/ui'

// ──────────────────────────────────────────────────────────
// ConfirmDialog — replaces window.confirm with a proper modal
// ──────────────────────────────────────────────────────────

interface ConfirmDialogProps
{
  open: boolean
  title: string
  message: string
  confirmLabel?: string
  cancelLabel?: string
  variant?: 'danger' | 'primary'
  isLoading?: boolean
  onConfirm: () => void
  onCancel: () => void
}

export function ConfirmDialog(
  {
    open,
    title,
    message,
    confirmLabel = 'Confirm',
    cancelLabel = 'Cancel',
    variant = 'primary',
    isLoading = false,
    onConfirm,
    onCancel,
  }: ConfirmDialogProps,
)
{
  // === BASE CASE
  const dialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() =>
  {
    const dialog = dialogRef.current
    if (!dialog)
    {
      return
    }

    if (open && !dialog.open)
    {
      dialog.showModal()
    }
    else if (!open && dialog.open)
    {
      dialog.close()
    }
  }, [open])

  // === GENERAL CASE
  return (
    <dialog
      ref={dialogRef}
      onClose={onCancel}
      className="fixed inset-0 m-auto w-[min(calc(100vw-2rem),28rem)] max-w-md rounded-lg border border-[#2a2a2a] bg-[#0a0a0a] p-6 text-white shadow-2xl backdrop:bg-black/60"
    >
      <h2 className="text-lg font-semibold text-white mb-2">{title}</h2>
      <p className="text-zinc-400 text-sm mb-6">{message}</p>
      <div className="flex justify-end gap-3">
        <Button variant="secondary" onClick={onCancel} disabled={isLoading}>
          {cancelLabel}
        </Button>
        <Button
          variant={variant === 'danger' ? 'danger' : 'primary'}
          onClick={onConfirm}
          isLoading={isLoading}
          loadingText="Processing..."
        >
          {confirmLabel}
        </Button>
      </div>
    </dialog>
  )
}
