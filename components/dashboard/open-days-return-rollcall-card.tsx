'use client'

import { useEffect, useMemo, useState } from 'react'
import { Check, CheckCircle2, ClipboardCheck, Search, UserCheck } from 'lucide-react'
import {
  applyOpenDaysHolidayReturnRollCall,
  getOpenDaysHolidayRollCallCandidates,
  loadStudentLeaveRecordsLocal,
  normalizeClassName,
  students,
  type Notice,
} from '@/components/dashboard/data'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ThemeSelect } from '@/components/ui/theme-select'
import { cn } from '@/lib/utils'

export interface OpenDaysReturnRollCallCardProps {
  eligibleClasses: string[]
  actorId: string
  actorName: string
  actorRole: string
  customNotices: Notice[]
  defaultClassFilter?: string
  onApplied?: (summary: string) => void
}

function getCurrentUnreturnedIdsForClass(
  className: string,
  savedUnreturnedIds?: string[],
): string[] {
  const normClass = normalizeClassName(className)
  const roster = students.filter((s) => normalizeClassName(s.className) === normClass)
  const savedSet = new Set(savedUnreturnedIds ?? [])
  const out: string[] = []
  for (const stu of roster) {
    const entries = loadStudentLeaveRecordsLocal<{
      recordType?: string
      type?: string
      createdAtMs?: number
    }>(stu.id)
    const sorted = [...entries].sort(
      (a, b) => (Number(b.createdAtMs ?? 0) || 0) - (Number(a.createdAtMs ?? 0) || 0),
    )
    const latest = sorted[0]
    const onManualLeave = Boolean(
      latest && (latest.recordType === 'application' || (!latest.recordType && latest.type === 'leave')),
    )
    if (onManualLeave || (savedSet.size > 0 && savedSet.has(stu.id))) {
      out.push(stu.id)
    }
  }
  return Array.from(new Set(out))
}

export function OpenDaysReturnRollCallCard({
  eligibleClasses,
  actorId,
  actorName,
  actorRole,
  customNotices,
  defaultClassFilter,
  onApplied,
}: OpenDaysReturnRollCallCardProps) {
  const [clockTick, setClockTick] = useState(() => Date.now())
  const [selectedNoticeId, setSelectedNoticeId] = useState<string>('')
  const [selectedClass, setSelectedClass] = useState<string>('')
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

  const eligibleSet = useMemo(
    () => new Set(eligibleClasses.map((c) => normalizeClassName(c))),
    [eligibleClasses],
  )

  const matchingCandidates = useMemo(() => {
    if (eligibleSet.size === 0) return []
    return getOpenDaysHolidayRollCallCandidates(customNotices, clockTick)
      .map((candidate) => {
        const scopedClasses = candidate.targetClasses.filter((cls) =>
          eligibleSet.has(normalizeClassName(cls)),
        )
        return {
          ...candidate,
          scopedClasses,
        }
      })
      .filter((c) => c.scopedClasses.length > 0)
  }, [customNotices, clockTick, eligibleSet])

  const activeCandidate = useMemo(() => {
    if (matchingCandidates.length === 0) return null
    return (
      matchingCandidates.find((c) => c.notice.id === selectedNoticeId) ??
      matchingCandidates[0]
    )
  }, [matchingCandidates, selectedNoticeId])

  const activeClass = useMemo(() => {
    if (!activeCandidate) return ''
    const available = activeCandidate.scopedClasses
    if (selectedClass && available.some((c) => normalizeClassName(c) === normalizeClassName(selectedClass))) {
      return available.find((c) => normalizeClassName(c) === normalizeClassName(selectedClass)) ?? available[0]
    }
    if (
      defaultClassFilter &&
      defaultClassFilter !== 'ALL' &&
      available.some((c) => normalizeClassName(c) === normalizeClassName(defaultClassFilter))
    ) {
      return (
        available.find((c) => normalizeClassName(c) === normalizeClassName(defaultClassFilter)) ??
        available[0]
      )
    }
    return available[0] ?? ''
  }, [activeCandidate, selectedClass, defaultClassFilter])

  useEffect(() => {
    if (
      defaultClassFilter &&
      defaultClassFilter !== 'ALL' &&
      activeCandidate?.scopedClasses.some(
        (c) => normalizeClassName(c) === normalizeClassName(defaultClassFilter),
      )
    ) {
      setSelectedClass(normalizeClassName(defaultClassFilter))
    }
  }, [defaultClassFilter, activeCandidate])

  const classRollCallRecord = useMemo(() => {
    if (!activeCandidate || !activeClass) return null
    return activeCandidate.returnRollCalls[normalizeClassName(activeClass)] ?? null
  }, [activeCandidate, activeClass])

  useEffect(() => {
    if (!activeCandidate || !activeClass) {
      setSelectedUnreturnedIds([])
      return
    }
    if (classRollCallRecord) {
      setSelectedUnreturnedIds(
        getCurrentUnreturnedIdsForClass(activeClass, classRollCallRecord.unreturnedStudentIds),
      )
    } else {
      setSelectedUnreturnedIds(getCurrentUnreturnedIdsForClass(activeClass))
    }
    setSearchQuery('')
  }, [activeCandidate?.notice.id, activeClass, classRollCallRecord])

  const classRoster = useMemo(() => {
    if (!activeClass) return []
    const norm = normalizeClassName(activeClass)
    return students.filter((s) => normalizeClassName(s.className) === norm)
  }, [activeClass])

  const filteredRoster = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return classRoster
    return classRoster.filter(
      (s) =>
        s.name.toLowerCase().includes(q) || s.admissionNo.toLowerCase().includes(q),
    )
  }, [classRoster, searchQuery])

  if (!activeCandidate || !activeClass) {
    return null
  }

  const selectedSet = new Set(selectedUnreturnedIds)
  const unreturnedCount = classRoster.filter((s) => selectedSet.has(s.id)).length
  const atAcademyCount = Math.max(0, classRoster.length - unreturnedCount)

  function toggleStudentSelection(studentId: string) {
    setSelectedUnreturnedIds((prev) =>
      prev.includes(studentId)
        ? prev.filter((id) => id !== studentId)
        : [...prev, studentId],
    )
  }

  function handleApplyRollCall() {
    if (!activeCandidate || !activeClass) return
    const result = applyOpenDaysHolidayReturnRollCall({
      noticeId: activeCandidate.notice.id,
      className: activeClass,
      unreturnedStudentIds: selectedUnreturnedIds,
      actorId,
      actorName,
      actorRole,
      customReason: customReason.trim() || undefined,
    })

    if (!result.ok) {
      setResultFeedback({
        ok: false,
        message: result.error || 'Could not apply Holiday Return Roll-Call.',
      })
      return
    }

    const msg = `Roll-Call saved for Class ${result.className}: ${result.unreturnedCount} On Leave, ${result.returnedCount} At Academy.`
    setResultFeedback({ ok: true, message: msg })
    onApplied?.(msg)
    window.setTimeout(() => {
      setResultFeedback((prev) => (prev?.message === msg ? null : prev))
    }, 5500)
  }

  return (
    <section
      aria-label="Open-Days Holiday Return Roll-Call"
      className="flex min-w-0 flex-col gap-3.5 rounded-2xl bg-card p-4 ring-1 ring-inset ring-border/70"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex items-center gap-2">
            <ClipboardCheck className="size-4 shrink-0 text-[#0077CC] dark:text-[#0095F6]" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-foreground">
              Holiday Return Roll-Call
            </h3>
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Select only students who have not returned from the Open-Days holiday. All unselected students will become <strong className="text-foreground">At Academy</strong> automatically.
          </p>
        </div>
        <span
          className={cn(
            'shrink-0 text-[11px] font-semibold tabular-nums',
            classRollCallRecord
              ? 'text-emerald-700 dark:text-emerald-400'
              : activeCandidate.isActiveWindow
                ? 'text-amber-700 dark:text-amber-300'
                : 'text-[#0077CC] dark:text-[#0095F6]',
          )}
        >
          {classRollCallRecord
            ? 'Roll-Call Saved'
            : activeCandidate.isActiveWindow
              ? 'Active Leave Window'
              : 'Return Window Ended'}
        </span>
      </div>

      <div className="grid min-w-0 gap-2.5 sm:grid-cols-2">
        {matchingCandidates.length > 1 ? (
          <div className="flex min-w-0 flex-col gap-1">
            <Label htmlFor="holiday-rollcall-notice" className="text-[11px] font-semibold text-muted-foreground">
              Open-Days Holiday Notice
            </Label>
            <ThemeSelect
              id="holiday-rollcall-notice"
              value={activeCandidate.notice.id}
              onChange={(e) => setSelectedNoticeId(e.target.value)}
              className="h-9 rounded-xl border border-border/70 bg-background px-2.5 text-xs font-medium text-foreground"
            >
              {matchingCandidates.map((c) => (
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

        <div className="flex min-w-0 flex-col gap-1">
          <Label htmlFor="holiday-rollcall-class" className="text-[11px] font-semibold text-muted-foreground">
            Class
          </Label>
          <ThemeSelect
            id="holiday-rollcall-class"
            value={activeClass}
            onChange={(e) => setSelectedClass(e.target.value)}
            className="h-9 rounded-xl border border-border/70 bg-background px-2.5 text-xs font-medium text-foreground"
          >
            {activeCandidate.scopedClasses.map((cls) => {
              const saved = Boolean(activeCandidate.returnRollCalls[normalizeClassName(cls)])
              return (
                <option key={cls} value={cls}>
                  Class {cls} {saved ? '· Saved' : '· Pending'}
                </option>
              )
            })}
          </ThemeSelect>
        </div>
      </div>

      {classRollCallRecord ? (
        <p className="rounded-xl bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-800 dark:text-emerald-300">
          Last roll-call for Class <strong>{activeClass}</strong> saved by{' '}
          <strong>{classRollCallRecord.recordedByName}</strong> ({classRollCallRecord.recordedByRole}). You can adjust selections and re-apply anytime.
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
            placeholder={`Search ${classRoster.length} students in Class ${activeClass}...`}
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
        {filteredRoster.length === 0 ? (
          <li className="rounded-xl bg-muted/40 px-3 py-4 text-center text-xs text-muted-foreground">
            No matching students found in Class {activeClass}.
          </li>
        ) : (
          filteredRoster.map((st) => {
            const isChecked = selectedSet.has(st.id)
            return (
              <li key={st.id}>
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={isChecked}
                  onClick={() => toggleStudentSelection(st.id)}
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
                      <p className="truncate text-xs font-semibold text-foreground">
                        {st.name}
                      </p>
                      <p className="font-mono text-[10.5px] tabular-nums text-muted-foreground">
                        {st.admissionNo}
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
          <Label htmlFor="holiday-rollcall-reason" className="text-[11px] font-medium text-muted-foreground">
            Leave Note for Selected Unreturned Students (Optional)
          </Label>
          <Input
            id="holiday-rollcall-reason"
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
            Confirmed At Academy:{' '}
            <strong className="text-emerald-700 dark:text-emerald-400">{atAcademyCount}</strong>
          </p>

          <Button
            type="button"
            onClick={handleApplyRollCall}
            className="h-9 shrink-0 whitespace-nowrap rounded-full bg-[#0095F6] px-4 text-xs font-semibold text-white hover:bg-[#0077CC]"
          >
            <UserCheck className="mr-1.5 size-3.5" aria-hidden="true" />
            Apply Return Roll-Call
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
