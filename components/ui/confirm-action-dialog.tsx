'use client'

import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { CheckCircle2, Loader2, RotateCcw, Trash2, X } from 'lucide-react'
import { cn } from '@/lib/utils'

export interface ConfirmActionDialogDetail {
  label: string
  value: string
}

export interface ConfirmActionDialogProps {
  open: boolean
  title: string
  description: string
  variant?: 'delete' | 'restore' | 'confirm'
  confirmLabel?: string
  cancelLabel?: string
  busyLabel?: string
  details?: ConfirmActionDialogDetail[]
  busy?: boolean
  onConfirm: () => void | Promise<void>
  onCancel: () => void
}

/**
 * Viewport-centered modal confirmation dialog (portaled to document.body so it
 * stays dead-center even inside fixed/overflow-hidden mobile dashboard shells).
 */
export function ConfirmActionDialog({
  open,
  title,
  description,
  variant = 'delete',
  confirmLabel,
  cancelLabel = 'Cancel',
  busyLabel = 'Syncing...',
  details,
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmActionDialogProps) {
  useEffect(() => {
    if (!open) return
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onCancel()
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [open, busy, onCancel])

  if (!open) return null

  const isDelete = variant === 'delete'
  const isConfirm = variant === 'confirm'
  const resolvedConfirmLabel =
    confirmLabel ?? (isDelete ? 'Remove' : isConfirm ? 'Confirm & Save' : 'Restore')

  const dialogContent = (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-action-dialog-title"
      className="fixed inset-0 z-[220] flex min-h-dvh w-screen items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      onClick={() => {
        if (!busy) onCancel()
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-3xl border border-border/70 bg-card p-5 shadow-2xl dark:bg-[#141A1F]"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span
              className={cn(
                'flex size-10 shrink-0 items-center justify-center rounded-2xl',
                isDelete
                  ? 'bg-red-500/15 text-red-600 dark:text-red-400'
                  : isConfirm
                    ? 'bg-[#0095F6]/15 text-[#0095F6]'
                    : 'bg-amber-500/15 text-amber-600 dark:text-amber-400',
              )}
            >
              {isDelete ? (
                <Trash2 className="size-5" aria-hidden="true" />
              ) : isConfirm ? (
                <CheckCircle2 className="size-5" aria-hidden="true" />
              ) : (
                <RotateCcw className="size-5" aria-hidden="true" />
              )}
            </span>
            <div className="min-w-0">
              <h3
                id="confirm-action-dialog-title"
                className="text-sm font-bold text-foreground"
              >
                {title}
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                {description}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            aria-label="Close confirmation"
            className="flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        {details && details.length > 0 && (
          <div className="mt-3.5 space-y-1.5 rounded-2xl border border-border/60 bg-muted/45 px-3.5 py-2.5 text-xs">
            {details.map((row) => (
              <div key={`${row.label}-${row.value}`} className="flex items-center justify-between gap-3">
                <span className="shrink-0 font-medium text-muted-foreground">{row.label}</span>
                <span className="truncate text-right font-semibold text-foreground">
                  {row.value}
                </span>
              </div>
            ))}
          </div>
        )}

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="inline-flex h-10 items-center justify-center rounded-full bg-muted px-4 text-xs font-semibold text-foreground transition-all hover:bg-muted/80 active:scale-[0.98] disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void onConfirm()}
            className={cn(
              'inline-flex h-10 items-center justify-center gap-1.5 rounded-full px-4 text-xs font-semibold text-white transition-all active:scale-[0.98] disabled:opacity-60',
              isDelete
                ? 'bg-red-600 hover:bg-red-700'
                : isConfirm
                  ? 'bg-[#0095F6] hover:bg-[#0077CC]'
                  : 'bg-amber-600 hover:bg-amber-700',
            )}
          >
            {busy ? (
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            ) : isDelete ? (
              <Trash2 className="size-3.5" aria-hidden="true" />
            ) : isConfirm ? (
              <CheckCircle2 className="size-3.5" aria-hidden="true" />
            ) : (
              <RotateCcw className="size-3.5" aria-hidden="true" />
            )}
            <span>{busy ? busyLabel : resolvedConfirmLabel}</span>
          </button>
        </div>
      </div>
    </div>
  )

  if (typeof document !== 'undefined') {
    return createPortal(dialogContent, document.body)
  }

  return dialogContent
}
