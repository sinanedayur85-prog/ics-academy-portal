'use client'

import { useEffect, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { BACK_PRIORITY, useBackHandler } from '@/lib/app-back-navigation'
import { Check, Pencil, X } from 'lucide-react'
import {
  LEAVE_OTHER_OPTION,
  isLeaveDateTimeInFuture,
  leaveReasons,
  parseLeaveDateTimeToMs,
} from '@/components/dashboard/data'
import {
  DateSelectGroup,
  TimeSelectGroup,
  type DateValue,
  type Time12Value,
} from '@/components/dashboard/leave-register'
import { fieldClassName } from '@/components/dashboard/panel'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'

const MODAL_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const

type ModalMonth = (typeof MODAL_MONTHS)[number]

function parseDateStringToDateValue(dateStr?: string): DateValue {
  const now = new Date()
  const fallback: DateValue = {
    day: String(now.getDate()).padStart(2, '0'),
    month: MODAL_MONTHS[now.getMonth()] ?? 'Jan',
    year: String(now.getFullYear()),
  }
  const clean = String(dateStr ?? '').trim()
  if (!clean) return fallback

  // Match "12 Dec 2026"
  const dmy = clean.match(/^(\d{1,2})\s+([A-Za-z]{3})\s+(\d{4})$/)
  if (dmy) {
    const mon = MODAL_MONTHS.find((m) => m.toLowerCase() === dmy[2].toLowerCase())
    if (mon) {
      return {
        day: dmy[1].padStart(2, '0'),
        month: mon,
        year: dmy[3],
      }
    }
  }

  // Match ISO "2026-12-12"
  const iso = clean.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (iso) {
    const monthIdx = Math.max(0, Math.min(11, Number(iso[2]) - 1))
    return {
      day: iso[3],
      month: (MODAL_MONTHS[monthIdx] ?? 'Jan') as ModalMonth,
      year: iso[1],
    }
  }

  return fallback
}

function parseTimeStringToTime12Value(timeStr?: string): Time12Value {
  const now = new Date()
  const h24 = now.getHours()
  const fallback: Time12Value = {
    hour: String(h24 % 12 === 0 ? 12 : h24 % 12).padStart(2, '0'),
    minute: String(now.getMinutes()).padStart(2, '0'),
    period: h24 >= 12 ? 'PM' : 'AM',
  }
  const clean = String(timeStr ?? '').trim()
  if (!clean) return fallback

  const m12 = clean.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i)
  if (m12) {
    return {
      hour: m12[1].padStart(2, '0'),
      minute: m12[2].padStart(2, '0'),
      period: m12[3].toUpperCase() === 'PM' ? 'PM' : 'AM',
    }
  }

  const m24 = clean.match(/^(\d{1,2}):(\d{2})$/)
  if (m24) {
    const hh = Number(m24[1])
    return {
      hour: String(hh % 12 === 0 ? 12 : hh % 12).padStart(2, '0'),
      minute: m24[2].padStart(2, '0'),
      period: hh >= 12 ? 'PM' : 'AM',
    }
  }

  return fallback
}

export interface EditableLeaveItem {
  id: string
  dateString: string
  timeString: string
  reason?: string
  details?: string
  createdAtMs: number
}

export interface LeaveCycleEditPatch {
  departure?: {
    id: string
    dateString: string
    timeString: string
    reason: string
    details: string
    createdAtMs: number
  }
  returnEntry?: {
    id: string
    dateString: string
    timeString: string
    details: string
    createdAtMs: number
  }
}

interface EditLeaveRecordModalProps {
  open: boolean
  personName: string
  personSubtitle?: string
  reasonOptions?: readonly string[]
  departure?: EditableLeaveItem | null
  returnEntry?: EditableLeaveItem | null
  onClose: () => void
  onSave: (patch: LeaveCycleEditPatch) => void | Promise<void>
}

export function EditLeaveRecordModal({
  open,
  personName,
  personSubtitle,
  reasonOptions = leaveReasons,
  departure,
  returnEntry,
  onClose,
  onSave,
}: EditLeaveRecordModalProps) {
  const [depDate, setDepDate] = useState<DateValue>(() =>
    parseDateStringToDateValue(departure?.dateString),
  )
  const [depTime, setDepTime] = useState<Time12Value>(() =>
    parseTimeStringToTime12Value(departure?.timeString),
  )
  const [selectedReason, setSelectedReason] = useState<string>(reasonOptions[0] ?? 'Personal')
  const [customReason, setCustomReason] = useState<string>('')
  const [depDetails, setDepDetails] = useState<string>('')

  const [retDate, setRetDate] = useState<DateValue>(() =>
    parseDateStringToDateValue(returnEntry?.dateString),
  )
  const [retTime, setRetTime] = useState<Time12Value>(() =>
    parseTimeStringToTime12Value(returnEntry?.timeString),
  )
  const [retDetails, setRetDetails] = useState<string>('')

  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useBackHandler(BACK_PRIORITY.MODAL, open, () => {
    if (!saving) onClose()
    return true
  })

  useEffect(() => {
    if (!open) return
    setErrorMsg(null)
    if (departure) {
      setDepDate(parseDateStringToDateValue(departure.dateString))
      setDepTime(parseTimeStringToTime12Value(departure.timeString))
      const existingReason = String(departure.reason ?? '').trim()
      if (existingReason && reasonOptions.includes(existingReason)) {
        setSelectedReason(existingReason)
        setCustomReason('')
      } else if (existingReason) {
        setSelectedReason(LEAVE_OTHER_OPTION)
        setCustomReason(existingReason)
      } else {
        setSelectedReason(reasonOptions[0] ?? 'Personal')
        setCustomReason('')
      }
      setDepDetails(String(departure.details ?? '').trim())
    }
    if (returnEntry) {
      setRetDate(parseDateStringToDateValue(returnEntry.dateString))
      setRetTime(parseTimeStringToTime12Value(returnEntry.timeString))
      setRetDetails(String(returnEntry.details ?? '').trim())
    }
  }, [open, departure, returnEntry, reasonOptions])

  useEffect(() => {
    if (!open) return
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose()
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [open, saving, onClose])

  if (!open || typeof document === 'undefined') return null

  const depDateStr = `${depDate.day} ${depDate.month} ${depDate.year}`
  const depTimeStr = `${depTime.hour}:${depTime.minute} ${depTime.period}`
  const retDateStr = `${retDate.day} ${retDate.month} ${retDate.year}`
  const retTimeStr = `${retTime.hour}:${retTime.minute} ${retTime.period}`

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setErrorMsg(null)

    const patch: LeaveCycleEditPatch = {}
    let depMs: number | null = null
    let retMs: number | null = null

    if (departure) {
      if (isLeaveDateTimeInFuture(depDateStr, depTimeStr)) {
        setErrorMsg('Leave departure date/time cannot be in the future.')
        return
      }
      const finalReason =
        selectedReason === LEAVE_OTHER_OPTION ? customReason.trim() : selectedReason.trim()
      if (!finalReason) {
        setErrorMsg('Please enter a valid leave reason.')
        return
      }
      depMs = parseLeaveDateTimeToMs(depDateStr, depTimeStr) ?? departure.createdAtMs
      patch.departure = {
        id: departure.id,
        dateString: depDateStr,
        timeString: depTimeStr,
        reason: finalReason,
        details: depDetails.trim() || finalReason,
        createdAtMs: depMs,
      }
    }

    if (returnEntry) {
      if (isLeaveDateTimeInFuture(retDateStr, retTimeStr)) {
        setErrorMsg('Campus return date/time cannot be in the future.')
        return
      }
      retMs = parseLeaveDateTimeToMs(retDateStr, retTimeStr) ?? returnEntry.createdAtMs
      if (depMs !== null && retMs < depMs) {
        setErrorMsg('Return date & time must be after the leave departure date & time.')
        return
      }
      patch.returnEntry = {
        id: returnEntry.id,
        dateString: retDateStr,
        timeString: retTimeStr,
        details: retDetails.trim(),
        createdAtMs: depMs !== null && retMs === depMs ? depMs + 60_000 : retMs,
      }
    }

    setSaving(true)
    try {
      await onSave(patch)
      onClose()
    } finally {
      setSaving(false)
    }
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm animate-in fade-in-0 duration-150"
      onClick={() => {
        if (!saving) onClose()
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-leave-modal-title"
    >
      <div
        className="flex max-h-[90svh] w-full max-w-lg flex-col overflow-hidden rounded-3xl border border-border/70 bg-card text-foreground shadow-2xl dark:bg-[#0D1318]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-border/50 px-5 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Pencil className="size-4 shrink-0 text-[#0095F6]" aria-hidden="true" />
              <h2 id="edit-leave-modal-title" className="truncate text-base font-bold text-foreground">
                Edit Leave Record
              </h2>
            </div>
            <p className="mt-0.5 truncate text-xs text-muted-foreground">
              {personName}
              {personSubtitle ? ` · ${personSubtitle}` : ''}
            </p>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label="Close edit leave modal"
            className="inline-flex size-9 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
            {departure ? (
              <div className="space-y-3.5">
                <p className="text-xs font-bold tracking-wider text-red-600 uppercase dark:text-red-400">
                  Leave Departure Details
                </p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <DateSelectGroup
                    idPrefix="edit-leave-dep-date"
                    label="Departure date"
                    value={depDate}
                    disallowFuture
                    onChange={setDepDate}
                  />
                  <TimeSelectGroup
                    idPrefix="edit-leave-dep-time"
                    label="Departure time"
                    value={depTime}
                    selectedDate={depDate}
                    disallowFuture
                    isManual
                    onChange={setDepTime}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs">Reason</Label>
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {[...reasonOptions, LEAVE_OTHER_OPTION].map((r) => {
                      const active = selectedReason === r
                      return (
                        <button
                          key={r}
                          type="button"
                          onClick={() => {
                            setSelectedReason(r)
                            if (r !== LEAVE_OTHER_OPTION) setCustomReason('')
                          }}
                          className={cn(
                            'flex min-h-[40px] items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium transition-colors',
                            active
                              ? 'bg-[#0095F6]/15 font-semibold text-[#0077CC] ring-1 ring-[#0095F6]/40 dark:text-[#38BDF8]'
                              : 'bg-muted/50 text-muted-foreground hover:text-foreground',
                          )}
                        >
                          <span
                            className={cn(
                              'flex size-4 shrink-0 items-center justify-center rounded-full border',
                              active
                                ? 'border-[#0095F6] bg-[#0095F6] text-white'
                                : 'border-muted-foreground/40',
                            )}
                          >
                            {active ? <Check className="size-2.5" aria-hidden="true" /> : null}
                          </span>
                          <span className="truncate">{r}</span>
                        </button>
                      )
                    })}
                  </div>
                </div>

                {selectedReason === LEAVE_OTHER_OPTION ? (
                  <div className="space-y-1.5">
                    <Label htmlFor="edit-leave-custom-reason" className="text-xs">
                      Specific Reason
                    </Label>
                    <input
                      id="edit-leave-custom-reason"
                      type="text"
                      required
                      value={customReason}
                      onChange={(e) => setCustomReason(e.target.value)}
                      placeholder="Enter leave reason..."
                      className={fieldClassName}
                    />
                  </div>
                ) : null}

                <div className="space-y-1.5">
                  <Label htmlFor="edit-leave-dep-details" className="text-xs">
                    Notes / Details (Optional)
                  </Label>
                  <input
                    id="edit-leave-dep-details"
                    type="text"
                    value={depDetails}
                    onChange={(e) => setDepDetails(e.target.value)}
                    placeholder="Additional details or notes..."
                    className={fieldClassName}
                  />
                </div>
              </div>
            ) : null}

            {returnEntry ? (
              <div
                className={cn(
                  'space-y-3.5',
                  departure && 'border-t border-border/50 pt-4',
                )}
              >
                <p className="text-xs font-bold tracking-wider text-emerald-700 uppercase dark:text-emerald-400">
                  Campus Return Details
                </p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <DateSelectGroup
                    idPrefix="edit-leave-ret-date"
                    label="Return date"
                    value={retDate}
                    disallowFuture
                    onChange={setRetDate}
                  />
                  <TimeSelectGroup
                    idPrefix="edit-leave-ret-time"
                    label="Return time"
                    value={retTime}
                    selectedDate={retDate}
                    disallowFuture
                    isManual
                    onChange={setRetTime}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="edit-leave-ret-details" className="text-xs">
                    Return Note (Optional)
                  </Label>
                  <input
                    id="edit-leave-ret-details"
                    type="text"
                    value={retDetails}
                    onChange={(e) => setRetDetails(e.target.value)}
                    placeholder="Return remarks..."
                    className={fieldClassName}
                  />
                </div>
              </div>
            ) : null}

            {errorMsg ? (
              <p className="rounded-xl bg-red-500/12 px-3 py-2 text-xs font-medium text-red-600 dark:text-red-400">
                {errorMsg}
              </p>
            ) : null}
          </div>

          <div className="flex items-center justify-end gap-2.5 border-t border-border/50 px-5 py-3.5">
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={onClose}
              className="h-11 rounded-full px-5 text-xs font-semibold"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={saving}
              className="h-11 rounded-full bg-[#0095F6] px-6 text-xs font-semibold text-white hover:bg-[#0077CC] disabled:opacity-50"
            >
              {saving ? 'Updating...' : 'Update Leave'}
            </Button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  )
}
