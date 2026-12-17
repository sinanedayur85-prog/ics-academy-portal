'use client'

import { useEffect, useMemo, useState } from 'react'
import { Check, CheckCircle2, ClipboardCheck, Search, UserCheck } from 'lucide-react'
import {
  applyOpenDaysUsthadHolidayReturnRollCall,
  getCanonicalUsthadId,
  getOpenDaysUsthadHolidayRollCallCandidates,
  loadUsthadLeaveRecordsLocal,
  type Notice,
} from '@/components/dashboard/data'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ThemeSelect } from '@/components/ui/theme-select'
import { cn } from '@/lib/utils'

export interface OpenDaysUsthadReturnRollCallCardProps {
  actorId: string
  actorName: string
  actorRole: string
  customNotices: Notice[]
  onApplied?: (summary: string) => void
}

function getCurrentUnreturnedUsthadIds(
  eligibleUsthadIds: string[],
  savedUnreturnedIds?: string[],
): string[] {
  const savedSet = new Set((savedUnreturnedIds ?? []).map((id) => getCanonicalUsthadId(id)))
  const out: string[] = []
  for (const rawId of eligibleUsthadIds) {
    const cid = getCanonicalUsthadId(rawId)
    const entries = loadUsthadLeaveRecordsLocal(cid)
    const sorted = [...entries].sort(
      (a, b) => (Number(b.createdAtMs ?? 0) || 0) - (Number(a.createdAtMs ?? 0) || 0),
    )
    const latest = sorted[0]
    const onManualLeave = Boolean(latest && latest.recordType === 'application')
    if (onManualLeave || (savedSet.size > 0 && savedSet.has(cid))) {
      out.push(cid)
    }
  }
  return Array.from(new Set(out))
}

export function OpenDaysUsthadReturnRollCallCard({
  actorId,
  actorName,
  actorRole,
  customNotices,
  onApplied,
}: OpenDaysUsthadReturnRollCallCardProps) {
  const [clockTick, setClockTick] = useState(() => Date.now())
  const [selectedNoticeId, setSelectedNoticeId] = useState<string>('')
  const [searchQuery, setSearchQuery] = useState<string>('')
  const [selectedUnreturnedIds, setSelectedUnreturnedIds] = useState<string[]>([])
  const [customReason, setCustomReason] = useState<string>('')
  const [resultFeedback, setResultFeedback] = useState<{
    ok: boolean
    message: string
  } | null>(null)

  useEffect(() => {
    const timer = window.setInterval(() => setClockTick(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [])

  const candidates = useMemo(
    () => getOpenDaysUsthadHolidayRollCallCandidates(customNotices, clockTick),
    [customNotices, clockTick],
  )

  const activeCandidate = useMemo(() => {
    if (candidates.length === 0) return null
    return candidates.find((c) => c.notice.id === selectedNoticeId) ?? candidates[0]
  }, [candidates, selectedNoticeId])

  const rollCallRecord = activeCandidate?.usthadReturnRollCall ?? null

  useEffect(() => {
    if (!activeCandidate) {
      setSelectedUnreturnedIds([])
      return
    }
    const eligibleIds = activeCandidate.eligibleUsthads.map((u) => getCanonicalUsthadId(u.id))
    if (rollCallRecord) {
      setSelectedUnreturnedIds(
        getCurrentUnreturnedUsthadIds(eligibleIds, rollCallRecord.unreturnedUsthadIds),
      )
    } else {
      setSelectedUnreturnedIds(getCurrentUnreturnedUsthadIds(eligibleIds))
    }
    setSearchQuery('')
  }, [activeCandidate?.notice.id, rollCallRecord])

  const filteredUsthads = useMemo(() => {
    if (!activeCandidate) return []
    const q = searchQuery.trim().toLowerCase()
    if (!q) return activeCandidate.eligibleUsthads
    return activeCandidate.eligibleUsthads.filter(
      (u) =>
        u.name.toLowerCase().includes(q) ||
        u.staffId.toLowerCase().includes(q) ||
        u.className.toLowerCase().includes(q),
    )
  }, [activeCandidate, searchQuery])

  if (!activeCandidate) {
    return null
  }

  const selectedSet = new Set(selectedUnreturnedIds.map((id) => getCanonicalUsthadId(id)))
  const totalUsthads = activeCandidate.eligibleUsthads.length
  const unreturnedCount = activeCandidate.eligibleUsthads.filter((u) =>
    selectedSet.has(getCanonicalUsthadId(u.id)),
  ).length
  const inAcademyCount = Math.max(0, totalUsthads - unreturnedCount)

  function toggleUsthadSelection(usthadId: string) {
    const cid = getCanonicalUsthadId(usthadId)
    setSelectedUnreturnedIds((prev) =>
      prev.includes(cid) ? prev.filter((id) => id !== cid) : [...prev, cid],
    )
  }

  function handleApplyRollCall() {
    if (!activeCandidate) return
    const result = applyOpenDaysUsthadHolidayReturnRollCall({
      noticeId: activeCandidate.notice.id,
      unreturnedUsthadIds: selectedUnreturnedIds,
      actorId,
      actorName,
      actorRole,
      customReason: customReason.trim() || undefined,
    })

    if (!result.ok) {
      setResultFeedback({
        ok: false,
        message: result.error || 'Could not apply Usthad Return Roll-Call.',
      })
      return
    }

    const msg = `Usthad Roll-Call saved: ${result.unreturnedCount} On Leave, ${result.returnedCount} In Academy.`
    setResultFeedback({ ok: true, message: msg })
    onApplied?.(msg)
    window.setTimeout(() => {
      setResultFeedback((prev) => (prev?.message === msg ? null : prev))
    }, 5500)
  }

  return (
    <section
      aria-label="Usthad Holiday Return Roll-Call"
      className="flex min-w-0 flex-col gap-3.5 rounded-2xl bg-card p-4 ring-1 ring-inset ring-border/70"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex items-center gap-2">
            <ClipboardCheck
              className="size-4 shrink-0 text-[#0077CC] dark:text-[#0095F6]"
              aria-hidden="true"
            />
            <h3 className="text-sm font-semibold text-foreground">
              Usthad Holiday Return Roll-Call
            </h3>
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Select only Usthads who have not returned from the Open-Days holiday. All unselected Usthads will become <strong className="text-foreground">In Academy</strong> automatically.
          </p>
        </div>
        <span
          className={cn(
            'shrink-0 text-[11px] font-semibold tabular-nums',
            rollCallRecord
              ? 'text-emerald-700 dark:text-emerald-400'
              : activeCandidate.isActiveWindow
                ? 'text-amber-700 dark:text-amber-300'
                : 'text-[#0077CC] dark:text-[#0095F6]',
          )}
        >
          {rollCallRecord
            ? 'Roll-Call Saved'
            : activeCandidate.isActiveWindow
              ? 'Active Leave Window'
              : 'Return Window Ended'}
        </span>
      </div>

      {candidates.length > 1 ? (
        <div className="flex min-w-0 flex-col gap-1">
          <Label
            htmlFor="usthad-holiday-rollcall-notice"
            className="text-[11px] font-semibold text-muted-foreground"
          >
            Open-Days Holiday Notice
          </Label>
          <ThemeSelect
            id="usthad-holiday-rollcall-notice"
            value={activeCandidate.notice.id}
            onChange={(e) => setSelectedNoticeId(e.target.value)}
            className="h-9 rounded-xl border border-border/70 bg-background px-2.5 text-xs font-medium text-foreground"
          >
            {candidates.map((c) => (
              <option key={c.notice.id} value={c.notice.id}>
                {c.title} ({c.returnLabel})
              </option>
            ))}
          </ThemeSelect>
        </div>
      ) : (
        <div className="flex min-w-0 flex-col justify-center rounded-xl bg-muted/45 px-3 py-2 text-xs">
          <p className="truncate font-semibold text-foreground">{activeCandidate.title}</p>
          <p className="mt-0.5 truncate font-mono text-[11px] tabular-nums text-muted-foreground">
            {activeCandidate.departureLabel} → {activeCandidate.returnLabel}
          </p>
        </div>
      )}

      {rollCallRecord ? (
        <p className="rounded-xl bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-800 dark:text-emerald-300">
          Last Usthad roll-call saved by <strong>{rollCallRecord.recordedByName}</strong> ({rollCallRecord.recordedByRole}). You can adjust selections and re-apply anytime.
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[180px] flex-1">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={`Search ${totalUsthads} faculty Usthads...`}
            className="h-9 rounded-xl pl-8 text-xs"
          />
        </div>
        <button
          type="button"
          onClick={() => setSelectedUnreturnedIds([])}
          disabled={selectedUnreturnedIds.length === 0}
          className="h-9 shrink-0 whitespace-nowrap rounded-xl bg-muted/60 px-3 text-[11px] font-semibold text-foreground transition-colors hover:bg-muted disabled:opacity-45"
        >
          Clear All ({selectedUnreturnedIds.length})
        </button>
      </div>

      <ul className="flex max-h-64 min-w-0 flex-col gap-1.5 overflow-y-auto pr-0.5">
        {filteredUsthads.length === 0 ? (
          <li className="rounded-xl bg-muted/40 px-3 py-4 text-center text-xs text-muted-foreground">
            No matching Usthads found.
          </li>
        ) : (
          filteredUsthads.map((u) => {
            const cid = getCanonicalUsthadId(u.id)
            const isChecked = selectedSet.has(cid)
            const clsLabel =
              u.teachingBatches && u.teachingBatches.length > 0
                ? u.teachingBatches.join(', ')
                : u.className || 'Faculty'
            return (
              <li key={cid}>
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={isChecked}
                  onClick={() => toggleUsthadSelection(cid)}
                  className={cn(
                    'flex w-full min-w-0 items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition-colors',
                    isChecked
                      ? 'bg-red-500/12 ring-1 ring-inset ring-red-500/35'
                      : 'bg-muted/35 hover:bg-muted/60',
                  )}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className={cn(
                        'flex size-4 shrink-0 items-center justify-center rounded border transition-colors',
                        isChecked
                          ? 'border-red-600 bg-red-600 text-white'
                          : 'border-muted-foreground/45 bg-background',
                      )}
                    >
                      {isChecked ? <Check className="size-3 stroke-[3]" aria-hidden="true" /> : null}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-foreground">{u.name}</p>
                      <p className="font-mono text-[10.5px] tabular-nums text-muted-foreground">
                        {u.staffId} · {clsLabel}
                      </p>
                    </div>
                  </div>
                  <span
                    className={cn(
                      'shrink-0 whitespace-nowrap text-[11px] font-semibold',
                      isChecked
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-emerald-700 dark:text-emerald-400',
                    )}
                  >
                    {isChecked ? 'Mark On Leave' : 'At Academy'}
                  </span>
                </button>
              </li>
            )
          })
        )}
      </ul>

      <div className="flex flex-col gap-2 border-t border-border/50 pt-3">
        <div className="flex min-w-0 flex-col gap-1">
          <Label
            htmlFor="usthad-holiday-rollcall-reason"
            className="text-[11px] font-medium text-muted-foreground"
          >
            Leave Note for Selected Unreturned Usthads (Optional)
          </Label>
          <Input
            id="usthad-holiday-rollcall-reason"
            type="text"
            value={customReason}
            onChange={(e) => setCustomReason(e.target.value)}
            placeholder={`Late Return — ${activeCandidate.title}`}
            className="h-9 rounded-xl text-xs"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
          <p className="text-xs font-medium tabular-nums text-muted-foreground">
            Unreturned On Leave:{' '}
            <strong className="text-red-600 dark:text-red-400">{unreturnedCount}</strong>
            {' · '}
            Confirmed In Academy:{' '}
            <strong className="text-emerald-700 dark:text-emerald-400">{inAcademyCount}</strong>
          </p>

          <Button
            type="button"
            onClick={handleApplyRollCall}
            className="h-9 shrink-0 whitespace-nowrap rounded-full bg-[#0095F6] px-4 text-xs font-semibold text-white hover:bg-[#0077CC]"
          >
            <UserCheck className="mr-1.5 size-3.5" aria-hidden="true" />
            Apply Usthad Return Roll-Call
          </Button>
        </div>
      </div>

      {resultFeedback ? (
        <p
          role="status"
          className={cn(
            'flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium',
            resultFeedback.ok
              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
              : 'bg-red-500/15 text-red-700 dark:text-red-300',
          )}
        >
          <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 break-words">{resultFeedback.message}</span>
        </p>
      ) : null}
    </section>
  )
}
