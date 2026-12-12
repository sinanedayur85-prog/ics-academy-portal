'use client'

import { useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  Check,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  LogIn,
  LogOut,
  ShieldCheck,
  UserCheck,
  UserX,
} from 'lucide-react'
import {
  ALL_ACADEMY_CLASS_NAMES,
  LEAVE_OTHER_OPTION,
  getActiveLeaveSortTimestampMs,
  getCanonicalUsthadId,
  getLeaveReturnCooldownStatus,
  isClassOnOfficialHolidayNowOrDate,
  isLeaveDateTimeInFuture,
  leaveReasons,
  loadActiveOnLeaveUsthads,
  loadAllUsthadLeaveRecordsLocal,
  normalizeClassName,
  pairLeaveAndReturnCycles,
  parseLeaveDateTimeToMs,
  students,
  type Notice,
  type PrincipalProfile,
  type Student,
} from '@/components/dashboard/data'
import { LeavePermissionControls } from '@/components/dashboard/leave-permission-controls'
import {
  DateSelectGroup,
  TimeSelectGroup,
  type DateValue,
  type SavedLeaveEntry,
  type Time12Value,
} from '@/components/dashboard/leave-register'
import { Panel, fieldClassName } from '@/components/dashboard/panel'
import { Button } from '@/components/ui/button'
import { DeleteActionMenu } from '@/components/ui/delete-action-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ThemeSelect } from '@/components/ui/theme-select'
import { cn } from '@/lib/utils'

export type PrincipalLeaveSubTab = 'grant' | 'permissions' | 'on-leave' | 'usthads'

export interface EnrichedPrincipalLeaveStudent {
  student: Student
  isOnLeave: boolean
  isOfficialHoliday: boolean
  holidayTitle: string
  activeLeaveEntry: SavedLeaveEntry | null
}

export interface PrincipalLeaveHubProps {
  principal: PrincipalProfile
  enrichedCampusStudents: EnrichedPrincipalLeaveStudent[]
  campusLeaveMap: Record<string, SavedLeaveEntry[]>
  customNotices: Notice[]
  configVersion: number
  leaveStudentId: string
  leaveActionType: 'application' | 'return'
  leaveReason: string
  leaveDetails: string
  leaveDate: DateValue
  leaveTime: Time12Value
  isManualLeaveDateTime: boolean
  leaveSavedToast: string | null
  isPrincipalLeaveActionDuplicate: boolean
  onLeaveStudentIdChange: (id: string) => void
  onLeaveActionTypeChange: (action: 'application' | 'return') => void
  onLeaveReasonChange: (reason: string) => void
  onLeaveDetailsChange: (details: string) => void
  onLeaveDateChange: (date: DateValue) => void
  onLeaveTimeChange: (time: Time12Value) => void
  onResetLeaveDateTimeToLive: () => void
  onSubmitLeaveForm: (event: FormEvent<HTMLFormElement>) => void
  onDeleteLeaveLog: (entry: SavedLeaveEntry) => void
}

export function PrincipalLeaveHub({
  principal,
  enrichedCampusStudents,
  campusLeaveMap,
  customNotices,
  configVersion,
  leaveStudentId,
  leaveActionType,
  leaveReason,
  leaveDetails,
  leaveDate,
  leaveTime,
  isManualLeaveDateTime,
  leaveSavedToast,
  isPrincipalLeaveActionDuplicate,
  onLeaveStudentIdChange,
  onLeaveActionTypeChange,
  onLeaveReasonChange,
  onLeaveDetailsChange,
  onLeaveDateChange,
  onLeaveTimeChange,
  onResetLeaveDateTimeToLive,
  onSubmitLeaveForm,
  onDeleteLeaveLog,
}: PrincipalLeaveHubProps) {
  const [leaveSubTab, setLeaveSubTab] = useState<PrincipalLeaveSubTab>('grant')
  const [leaveClassFilter, setLeaveClassFilter] = useState<string>('ALL')

  const filteredStudents = useMemo(() => {
    void configVersion
    if (leaveClassFilter === 'ALL') return students
    const norm = normalizeClassName(leaveClassFilter)
    return students.filter((st) => normalizeClassName(st.className) === norm)
  }, [leaveClassFilter, configVersion])

  // Keep selected student synced when class filter narrows the list
  useEffect(() => {
    if (
      filteredStudents.length > 0 &&
      !filteredStudents.some((st) => st.id === leaveStudentId)
    ) {
      onLeaveStudentIdChange(filteredStudents[0].id)
    }
  }, [filteredStudents, leaveStudentId, onLeaveStudentIdChange])

  const filteredOnLeaveStudents = useMemo(() => {
    const norm = leaveClassFilter === 'ALL' ? null : normalizeClassName(leaveClassFilter)
    return enrichedCampusStudents
      .filter((item) => {
        if (!item.isOnLeave) return false
        if (norm && normalizeClassName(item.student.className) !== norm) return false
        return true
      })
      .sort((a, b) => {
        const aMs = a.activeLeaveEntry
          ? getActiveLeaveSortTimestampMs(a.activeLeaveEntry)
          : 0
        const bMs = b.activeLeaveEntry
          ? getActiveLeaveSortTimestampMs(b.activeLeaveEntry)
          : 0
        if (bMs !== aMs) return bMs - aMs
        return (b.activeLeaveEntry?.createdAtMs ?? 0) - (a.activeLeaveEntry?.createdAtMs ?? 0)
      })
  }, [enrichedCampusStudents, leaveClassFilter])

  const filteredLeaveLogs = useMemo(() => {
    const allowedIds = new Set(filteredStudents.map((s) => s.id))
    const all: SavedLeaveEntry[] = []
    for (const [sid, entries] of Object.entries(campusLeaveMap)) {
      if (!allowedIds.has(sid)) continue
      for (const e of entries) all.push(e)
    }
    return all.sort((a, b) => b.createdAtMs - a.createdAtMs)
  }, [campusLeaveMap, filteredStudents])

  const pairedStudentCycles = useMemo(
    () => pairLeaveAndReturnCycles(filteredLeaveLogs, (e) => e.studentId),
    [filteredLeaveLogs],
  )

  const activeOnLeaveUsthadsList = useMemo(() => {
    void configVersion
    const map = loadActiveOnLeaveUsthads(undefined, customNotices)
    return Object.values(map).sort((a, b) => {
      const aMs = a.isHolidayAuto ? 0 : getActiveLeaveSortTimestampMs(a)
      const bMs = b.isHolidayAuto ? 0 : getActiveLeaveSortTimestampMs(b)
      if (bMs !== aMs) return bMs - aMs
      return (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0)
    })
  }, [configVersion, customNotices])

  const pairedUsthadCycles = useMemo(() => {
    void configVersion
    const logs = loadAllUsthadLeaveRecordsLocal()
    return pairLeaveAndReturnCycles(logs, (e) => getCanonicalUsthadId(e.usthadId))
  }, [configVersion])

  function openSafeStudentReturnForm(targetStudent: Student) {
    if (
      leaveClassFilter !== 'ALL' &&
      normalizeClassName(leaveClassFilter) !== normalizeClassName(targetStudent.className)
    ) {
      setLeaveClassFilter('ALL')
    }
    onLeaveStudentIdChange(targetStudent.id)
    onLeaveActionTypeChange('return')
    onResetLeaveDateTimeToLive()
    setLeaveSubTab('grant')
    window.setTimeout(() => {
      document.getElementById('principal-leave-form')?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      })
    }, 80)
  }

  const targetGrantStudent =
    filteredStudents.find((s) => s.id === leaveStudentId) ??
    students.find((s) => s.id === leaveStudentId) ??
    filteredStudents[0]
  const targetStudentHoliday = targetGrantStudent
    ? isClassOnOfficialHolidayNowOrDate(targetGrantStudent.className, undefined, customNotices)
    : { isHoliday: false, notice: null }
  const selectedDateStr = `${leaveDate.day} ${leaveDate.month} ${leaveDate.year}`
  const selectedTimeStr = `${leaveTime.hour}:${leaveTime.minute} ${leaveTime.period}`
  const isSelectedFuture = isLeaveDateTimeInFuture(selectedDateStr, selectedTimeStr)
  const targetLatestLeave = targetGrantStudent
    ? (campusLeaveMap[targetGrantStudent.id] ?? [])[0] ?? null
    : null
  const selectedReturnMs = parseLeaveDateTimeToMs(selectedDateStr, selectedTimeStr) ?? Date.now()
  const targetReturnCooldown =
    leaveActionType === 'return' && targetLatestLeave?.recordType === 'application'
      ? getLeaveReturnCooldownStatus(targetLatestLeave, selectedReturnMs)
      : { blocked: false, remainingMinutes: 0, unlockAtFormatted: '' }

  const onLeaveStudentIdSet = useMemo(
    () => new Set(enrichedCampusStudents.filter((i) => i.isOnLeave).map((i) => i.student.id)),
    [enrichedCampusStudents],
  )

  function renderOnLeaveList(heading: string) {
    return (
      <div className="min-w-0">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          {heading} ({filteredOnLeaveStudents.length})
        </h3>
        {filteredOnLeaveStudents.length === 0 ? (
          <div className="mt-2.5 flex items-center gap-2.5 rounded-2xl bg-emerald-500/12 p-3.5 text-xs text-emerald-700 dark:text-emerald-400">
            <UserCheck className="size-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 break-words">
              All {filteredStudents.length} students
              {leaveClassFilter === 'ALL'
                ? ' across ICS Academy'
                : ` of Class ${leaveClassFilter}`}{' '}
              are currently present at the academy.
            </span>
          </div>
        ) : (
          <ul className="mt-2.5 flex min-w-0 flex-col gap-2.5">
            {filteredOnLeaveStudents.map(
              ({ student: st, activeLeaveEntry, isOfficialHoliday, holidayTitle }) => {
                const rowCooldown =
                  activeLeaveEntry && !isOfficialHoliday
                    ? getLeaveReturnCooldownStatus(activeLeaveEntry)
                    : { blocked: false, remainingMinutes: 0, unlockAtFormatted: '' }
                return (
                  <li
                    key={`pr-onleave-${st.id}`}
                    className="flex min-w-0 shrink-0 flex-col justify-between gap-2.5 rounded-2xl bg-muted/45 p-3.5 ring-1 ring-inset ring-border/60 sm:flex-row sm:items-center"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="break-words text-sm font-bold text-foreground">
                          {st.name}
                        </p>
                        <span className="inline-flex shrink-0 items-center rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-bold text-white">
                          On Leave
                        </span>
                      </div>
                      <p className="font-mono text-[11px] text-muted-foreground">
                        {st.admissionNo} · Class {st.className}
                      </p>
                      {isOfficialHoliday ? (
                        <p className="break-words text-xs text-muted-foreground">
                          Official Holiday:{' '}
                          <span className="font-medium text-foreground">{holidayTitle}</span>
                        </p>
                      ) : activeLeaveEntry ? (
                        <p className="break-words text-xs text-muted-foreground">
                          Reason:{' '}
                          <span className="font-medium text-foreground">
                            {activeLeaveEntry.reason}
                          </span>
                          {' · '}Departed {activeLeaveEntry.dateString} at{' '}
                          {activeLeaveEntry.timeString}
                        </p>
                      ) : null}
                    </div>
                    {isOfficialHoliday ? (
                      <span className="inline-flex shrink-0 items-center justify-center rounded-full bg-amber-500/15 px-3 py-1.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                        Official Holiday
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={rowCooldown.blocked}
                        onClick={() => openSafeStudentReturnForm(st)}
                        className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-full bg-[#0095F6] px-4 text-xs font-semibold text-white transition-all hover:bg-[#0077CC] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto sm:shrink-0"
                      >
                        <LogIn className="size-3.5 shrink-0" aria-hidden="true" />
                        {rowCooldown.blocked
                          ? `Unlocks in ${rowCooldown.remainingMinutes}m`
                          : 'Mark Returned'}
                      </button>
                    )}
                  </li>
                )
              },
            )}
          </ul>
        )}
      </div>
    )
  }

  function renderStudentLeaveLog() {
    return (
      <div className="min-w-0 border-t border-border/40 pt-4">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {leaveClassFilter === 'ALL'
              ? 'Academy Leave & Return Log'
              : `Class ${leaveClassFilter} Leave & Return Log`}
          </h3>
          <span className="shrink-0 font-mono text-xs tabular-nums text-muted-foreground">
            {pairedStudentCycles.length}{' '}
            {pairedStudentCycles.length === 1 ? 'record' : 'records'}
          </span>
        </div>
        {pairedStudentCycles.length === 0 ? (
          <p className="rounded-2xl bg-muted/40 p-4 text-center text-xs text-muted-foreground">
            No leave or return entries logged yet.
          </p>
        ) : (
          <ul className="flex max-h-96 min-w-0 flex-col gap-2.5 overflow-y-auto pr-0.5">
            {pairedStudentCycles.map((cycle) => {
              const primary = cycle.departure ?? cycle.returnEntry!
              const entryStudent = students.find((s) => s.id === primary.studentId)
              return (
                <li
                  key={`pr-log-${cycle.cycleId}`}
                  className="flex min-w-0 shrink-0 items-start justify-between gap-2.5 rounded-2xl bg-muted/45 px-3.5 py-3 text-xs"
                >
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="break-words text-sm font-semibold leading-snug text-foreground">
                        {primary.studentName}
                      </p>
                      <span
                        className={cn(
                          'inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[10px] font-bold',
                          cycle.isReturned
                            ? 'bg-emerald-600/15 text-emerald-700 dark:text-emerald-400'
                            : 'bg-red-600 text-white',
                        )}
                      >
                        {cycle.isReturned ? 'Returned' : 'On Leave'}
                      </span>
                    </div>
                    <p className="font-mono text-[11px] text-muted-foreground">
                      {primary.admissionNo}
                      {entryStudent ? ` · Class ${entryStudent.className}` : ''}
                    </p>
                    <div className="space-y-1 text-xs">
                      {cycle.departure ? (
                        <p className="break-words text-muted-foreground">
                          <span className="font-semibold text-red-700 dark:text-red-400">
                            Leave:
                          </span>{' '}
                          <span className="font-mono tabular-nums text-foreground">
                            {cycle.departure.dateString} · {cycle.departure.timeString}
                          </span>
                          {cycle.departure.reason ? ` — ${cycle.departure.reason}` : ''}
                        </p>
                      ) : null}
                      {cycle.returnEntry ? (
                        <p className="break-words text-muted-foreground">
                          <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                            Return:
                          </span>{' '}
                          <span className="font-mono tabular-nums text-foreground">
                            {cycle.returnEntry.dateString} · {cycle.returnEntry.timeString}
                          </span>
                          {cycle.returnEntry.details &&
                          cycle.returnEntry.details !== cycle.returnEntry.reason
                            ? ` — ${cycle.returnEntry.details}`
                            : ''}
                        </p>
                      ) : (
                        <p className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                          Return: Still On Leave
                        </p>
                      )}
                    </div>
                  </div>
                  <DeleteActionMenu
                    ariaLabel="Options for leave record"
                    onConfirmDelete={() => {
                      if (cycle.returnEntry) onDeleteLeaveLog(cycle.returnEntry)
                      if (cycle.departure) onDeleteLeaveLog(cycle.departure)
                    }}
                  />
                </li>
              )
            })}
          </ul>
        )}
      </div>
    )
  }

  return (
    <Panel
      id="principal-leave"
      eyebrow={
        leaveSubTab === 'usthads'
          ? 'Faculty Leaves · Institution-Wide'
          : leaveClassFilter === 'ALL'
            ? 'All Classes · Institution-Wide'
            : `Class ${leaveClassFilter} · Institution-Wide`
      }
      title="Leave"
      icon={ClipboardList}
      action={
        <div className="flex flex-wrap items-center gap-2">
          {leaveSubTab !== 'usthads' ? (
            <ThemeSelect
              aria-label="Filter Leave Class"
              value={leaveClassFilter}
              onChange={(e) => setLeaveClassFilter(e.target.value)}
              className="h-8 rounded-full bg-muted px-3 text-xs font-semibold text-foreground outline-none"
            >
              <option value="ALL">All Classes ({students.length})</option>
              {ALL_ACADEMY_CLASS_NAMES.map((cls) => (
                <option key={cls} value={cls}>
                  Class {cls}
                </option>
              ))}
            </ThemeSelect>
          ) : null}
          <span className="text-xs font-semibold tabular-nums text-muted-foreground">
            {leaveSubTab === 'usthads'
              ? `${activeOnLeaveUsthadsList.length} on leave`
              : `${filteredOnLeaveStudents.length} on leave`}
          </span>
        </div>
      }
    >
      {/* 4 Top Quick-Switch Sub-Tabs matching Usthad Dashboard Leave Hub */}
      <div
        role="tablist"
        aria-label="Principal leave section tabs"
        className="mb-5 grid w-full min-w-0 grid-cols-4 gap-1 rounded-2xl bg-muted/60 p-1"
      >
        {(
          [
            {
              id: 'grant' as const,
              label: 'Grant',
              icon: LogOut,
              badge: 0,
              redDot: false,
            },
            {
              id: 'permissions' as const,
              label: 'Requests',
              icon: ShieldCheck,
              badge: 0,
              redDot: false,
            },
            {
              id: 'on-leave' as const,
              label: 'On Leave',
              icon: UserX,
              badge: filteredOnLeaveStudents.length,
              redDot: false,
            },
            {
              id: 'usthads' as const,
              label: 'Usthads',
              icon: ClipboardCheck,
              badge: activeOnLeaveUsthadsList.length,
              redDot: false,
            },
          ] as const
        ).map((tab) => {
          const isActive = leaveSubTab === tab.id
          const Icon = tab.icon
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setLeaveSubTab(tab.id)}
              className={cn(
                'relative flex min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-1 py-2 text-[11px] font-semibold transition-all active:scale-[0.98]',
                isActive
                  ? 'bg-[#0095F6] text-white shadow-xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <span className="relative flex items-center justify-center">
                <Icon className="size-4" aria-hidden="true" />
                {tab.badge > 0 ? (
                  <span
                    className={cn(
                      'absolute -top-1.5 -right-3 flex h-4 min-w-4 items-center justify-center rounded-full px-1 font-mono text-[9px] font-bold tabular-nums',
                      isActive ? 'bg-white text-[#0095F6]' : 'bg-red-600 text-white',
                    )}
                  >
                    {tab.badge}
                  </span>
                ) : tab.redDot ? (
                  <span className="absolute -top-0.5 -right-1.5 size-2 rounded-full bg-red-500 ring-2 ring-background" />
                ) : null}
              </span>
              <span className="truncate">{tab.label}</span>
            </button>
          )
        })}
      </div>

      {/* TAB 1: DIRECT STUDENT LEAVE / RETURN FORM + CURRENTLY ON LEAVE + LOG */}
      {leaveSubTab === 'grant' && (
        <div className="flex min-w-0 flex-col gap-5">
          <form
            id="principal-leave-form"
            onSubmit={onSubmitLeaveForm}
            className="flex min-w-0 flex-col gap-4 rounded-2xl bg-muted/40 p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-foreground">
                Record Student Leave / Return
              </h3>
              {targetStudentHoliday.isHoliday ? (
                <span className="inline-flex items-center rounded-full bg-red-600 px-2.5 py-0.5 text-[10px] font-bold text-white">
                  On Leave · Official Holiday
                </span>
              ) : null}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex min-w-0 flex-col gap-1.5">
                <Label htmlFor="pr-hub-leave-student" className="text-xs">
                  {leaveClassFilter === 'ALL'
                    ? 'Student (All Academy Classes)'
                    : `Student (Class ${leaveClassFilter})`}
                </Label>
                <ThemeSelect
                  id="pr-hub-leave-student"
                  value={leaveStudentId}
                  onChange={(e) => onLeaveStudentIdChange(e.target.value)}
                  className={fieldClassName}
                >
                  {filteredStudents.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.name} ({st.admissionNo} · {st.className}
                      {onLeaveStudentIdSet.has(st.id) ? ' · On Leave' : ''})
                    </option>
                  ))}
                </ThemeSelect>
              </div>

              <div className="flex min-w-0 flex-col gap-1.5">
                <Label htmlFor="pr-hub-leave-action" className="text-xs">
                  Action
                </Label>
                <ThemeSelect
                  id="pr-hub-leave-action"
                  value={leaveActionType}
                  onChange={(e) =>
                    onLeaveActionTypeChange(e.target.value as 'application' | 'return')
                  }
                  className={fieldClassName}
                >
                  <option value="application">Grant Leave Outpass</option>
                  <option value="return">Mark Returned to Academy</option>
                </ThemeSelect>
              </div>
            </div>

            {targetStudentHoliday.isHoliday ? (
              <div className="rounded-2xl bg-amber-500/12 p-3.5 text-xs text-foreground ring-1 ring-inset ring-amber-500/25">
                <p className="font-semibold text-amber-800 dark:text-amber-300">
                  Official Holiday Active — Leave Registration Locked
                </p>
                <p className="mt-1 text-muted-foreground">
                  Class <strong className="text-foreground">{targetGrantStudent?.className}</strong>{' '}
                  is on Official Holiday ({targetStudentHoliday.notice?.title || 'Academy Leave'}).
                  Students are automatically marked On Leave during this holiday.
                </p>
              </div>
            ) : (
              <>
                <div className="grid gap-3.5 sm:grid-cols-2">
                  <DateSelectGroup
                    idPrefix="pr-hub-leave-date"
                    label={leaveActionType === 'application' ? 'Departure date' : 'Return date'}
                    value={leaveDate}
                    disallowFuture
                    onChange={onLeaveDateChange}
                  />
                  <TimeSelectGroup
                    idPrefix="pr-hub-leave-time"
                    label={leaveActionType === 'application' ? 'Departure time' : 'Return time'}
                    value={leaveTime}
                    selectedDate={leaveDate}
                    disallowFuture
                    isManual={isManualLeaveDateTime}
                    onResetToLive={onResetLeaveDateTimeToLive}
                    onChange={onLeaveTimeChange}
                  />
                </div>

                {isSelectedFuture ? (
                  <p className="rounded-xl bg-amber-500/12 px-3 py-2 text-xs font-medium text-amber-800 dark:text-amber-300">
                    Future date or time is not allowed. Select current time or earlier.
                  </p>
                ) : null}

                {targetReturnCooldown.blocked ? (
                  <p className="rounded-xl bg-amber-500/12 px-3 py-2 text-xs font-medium text-amber-800 dark:text-amber-300">
                    Campus return unlocks 1 hour after leave departure — wait{' '}
                    <strong>{targetReturnCooldown.remainingMinutes} min</strong> (after{' '}
                    {targetReturnCooldown.unlockAtFormatted}).
                  </p>
                ) : null}

                {leaveActionType === 'application' && (
                  <div className="flex min-w-0 flex-col gap-2">
                    <Label className="text-xs font-semibold">
                      Reason for Leave (Select one)
                    </Label>
                    <div
                      role="radiogroup"
                      aria-label="Reason for Leave"
                      className="grid grid-cols-1 gap-2 sm:grid-cols-2"
                    >
                      {[...leaveReasons, LEAVE_OTHER_OPTION].map((option) => {
                        const isSelected = leaveReason === option
                        return (
                          <button
                            key={option}
                            type="button"
                            role="radio"
                            aria-checked={isSelected}
                            onClick={() => {
                              onLeaveReasonChange(option)
                              if (option !== LEAVE_OTHER_OPTION) {
                                onLeaveDetailsChange('')
                              }
                            }}
                            className={cn(
                              'flex min-h-[40px] w-full min-w-0 items-center gap-2.5 rounded-xl border px-3 py-2 text-left text-xs font-semibold transition-all active:scale-[0.99]',
                              isSelected
                                ? 'border-[#0095F6] bg-[#0095F6]/12 text-[#0077CC] dark:text-[#0095F6]'
                                : 'border-border/70 bg-background text-foreground hover:bg-muted/50',
                            )}
                          >
                            <span
                              className={cn(
                                'flex size-4 shrink-0 items-center justify-center rounded-full border',
                                isSelected
                                  ? 'border-[#0095F6] bg-[#0095F6] text-white'
                                  : 'border-muted-foreground/40 bg-transparent',
                              )}
                            >
                              {isSelected && (
                                <Check className="size-2.5 stroke-[3]" aria-hidden="true" />
                              )}
                            </span>
                            <span className="min-w-0 break-words leading-snug">{option}</span>
                          </button>
                        )
                      })}
                    </div>

                    {leaveReason === LEAVE_OTHER_OPTION && (
                      <div className="mt-1 flex min-w-0 flex-col gap-1.5">
                        <Label htmlFor="pr-hub-leave-details" className="text-xs">
                          Specify Reason
                        </Label>
                        <Input
                          id="pr-hub-leave-details"
                          required
                          value={leaveDetails}
                          onChange={(e) => onLeaveDetailsChange(e.target.value)}
                          placeholder="Type the specific reason for leave..."
                          className="h-10 rounded-xl text-xs"
                        />
                      </div>
                    )}
                  </div>
                )}

                {leaveSavedToast ? (
                  <p className="flex items-center gap-2 rounded-xl bg-emerald-500/12 px-3 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
                    <span className="min-w-0 break-words">{leaveSavedToast}</span>
                  </p>
                ) : null}

                <Button
                  type="submit"
                  disabled={
                    isPrincipalLeaveActionDuplicate ||
                    isSelectedFuture ||
                    targetReturnCooldown.blocked ||
                    (leaveActionType === 'application' &&
                      leaveReason === LEAVE_OTHER_OPTION &&
                      !leaveDetails.trim())
                  }
                  className="mt-auto h-10 w-full rounded-full text-xs font-semibold disabled:opacity-50"
                >
                  {targetReturnCooldown.blocked
                    ? `Return Unlocks in ${targetReturnCooldown.remainingMinutes} min`
                    : isPrincipalLeaveActionDuplicate
                      ? leaveActionType === 'return'
                        ? 'Already At Academy ✓'
                        : 'Leave Already Recorded ✓'
                      : leaveActionType === 'application'
                        ? 'Submit Leave Outpass'
                        : 'Confirm Student Return'}
                </Button>
              </>
            )}
          </form>

          <div className="flex min-w-0 flex-col gap-5 border-t border-border/40 pt-4">
            {renderOnLeaveList('Currently On Leave')}
            {renderStudentLeaveLog()}
          </div>
        </div>
      )}

      {/* TAB 2: STUDENT LEAVE PERMISSION REQUESTS */}
      {leaveSubTab === 'permissions' && (
        <div className="min-w-0">
          <LeavePermissionControls
            eligibleStudents={students}
            actorId={principal.staffId}
            actorName={principal.name}
            actorRole="principal"
            classFilterOptions={ALL_ACADEMY_CLASS_NAMES}
          />
        </div>
      )}

      {/* TAB 3: CURRENTLY ON LEAVE STUDENTS & LOG */}
      {leaveSubTab === 'on-leave' && (
        <div className="flex min-w-0 flex-col gap-5">
          {renderOnLeaveList('On Leave')}
          {renderStudentLeaveLog()}
        </div>
      )}

      {/* TAB 4: USTHADS ON LEAVE & FACULTY LEAVE LOG */}
      {leaveSubTab === 'usthads' && (
        <div className="flex min-w-0 flex-col gap-5">
          <div className="min-w-0">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Usthads Currently On Leave ({activeOnLeaveUsthadsList.length})
            </h3>
            {activeOnLeaveUsthadsList.length === 0 ? (
              <div className="mt-2.5 flex items-center gap-2.5 rounded-2xl bg-emerald-500/12 p-3.5 text-xs text-emerald-700 dark:text-emerald-400">
                <UserCheck className="size-4 shrink-0" aria-hidden="true" />
                <span>All faculty Usthads are currently present at the academy.</span>
              </div>
            ) : (
              <ul className="mt-2.5 flex min-w-0 flex-col gap-2.5">
                {activeOnLeaveUsthadsList.map((info) => (
                  <li
                    key={`pr-usthad-leave-${info.usthadId}`}
                    className="flex min-w-0 flex-col gap-1 rounded-2xl bg-muted/45 p-3.5 ring-1 ring-inset ring-border/60"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-bold text-foreground">{info.usthadName}</p>
                      <span className="inline-flex shrink-0 items-center rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-bold text-white">
                        {info.isHolidayAuto ? 'Holiday' : 'On Leave'}
                      </span>
                    </div>
                    <p className="break-words text-xs text-muted-foreground">
                      Reason: <span className="font-medium text-foreground">{info.reason}</span>
                      {' · '}Since {info.sinceDate} at {info.sinceTime}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="min-w-0 border-t border-border/40 pt-4">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Faculty Leave & Return Log
              </h3>
              <span className="shrink-0 font-mono text-xs tabular-nums text-muted-foreground">
                {pairedUsthadCycles.length}{' '}
                {pairedUsthadCycles.length === 1 ? 'record' : 'records'}
              </span>
            </div>
            {pairedUsthadCycles.length === 0 ? (
              <p className="rounded-2xl bg-muted/40 p-4 text-center text-xs text-muted-foreground">
                No Usthad leave records logged yet.
              </p>
            ) : (
              <ul className="flex max-h-96 min-w-0 flex-col gap-2.5 overflow-y-auto pr-0.5">
                {pairedUsthadCycles.map((cycle) => {
                  const primary = cycle.departure ?? cycle.returnEntry!
                  return (
                    <li
                      key={`pr-ulog-${cycle.cycleId}`}
                      className="rounded-2xl bg-muted/45 px-3.5 py-3 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-semibold text-foreground">
                          {primary.usthadName}
                        </p>
                        <span
                          className={cn(
                            'inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[10px] font-bold',
                            cycle.isReturned
                              ? 'bg-emerald-600/15 text-emerald-700 dark:text-emerald-400'
                              : 'bg-red-600 text-white',
                          )}
                        >
                          {cycle.isReturned ? 'Returned' : 'On Leave'}
                        </span>
                      </div>
                      <div className="mt-1.5 space-y-1">
                        {cycle.departure ? (
                          <p className="break-words text-muted-foreground">
                            <span className="font-semibold text-red-700 dark:text-red-400">
                              Leave:
                            </span>{' '}
                            <span className="font-mono tabular-nums text-foreground">
                              {cycle.departure.dateString} · {cycle.departure.timeString}
                            </span>
                            {cycle.departure.reason ? ` — ${cycle.departure.reason}` : ''}
                          </p>
                        ) : null}
                        {cycle.returnEntry ? (
                          <p className="break-words text-muted-foreground">
                            <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                              Return:
                            </span>{' '}
                            <span className="font-mono tabular-nums text-foreground">
                              {cycle.returnEntry.dateString} · {cycle.returnEntry.timeString}
                            </span>
                          </p>
                        ) : (
                          <p className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                            Return: Still On Leave
                          </p>
                        )}
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </Panel>
  )
}
