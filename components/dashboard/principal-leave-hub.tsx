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
  OFFICIAL_CLASS_USTHADS,
  USTHAD_LEAVE_REASONS,
  USTHAD_LEAVE_RECORDS_UPDATED_EVENT,
  extractLeaveActorMeta,
  getActiveLeaveSortTimestampMs,
  getCanonicalUsthadId,
  getCleanLeaveReason,
  getLeaveCycleActorAttribution,
  getLeaveReturnCooldownStatus,
  getUsthadOfficialHolidayStatus,
  isClassOnOfficialHolidayNowOrDate,
  isLeaveDateTimeInFuture,
  leaveReasons,
  loadActiveOnLeaveUsthads,
  loadAllUsthadLeaveRecordsLocal,
  loadUsthadLeaveRecordsLocal,
  normalizeClassName,
  pairLeaveAndReturnCycles,
  parseLeaveDateTimeToMs,
  publishCampusNotification,
  saveUsthadLeaveRecordsLocalAndSync,
  students,
  type Notice,
  type PrincipalProfile,
  type Student,
  type UsthadLeaveEntry,
} from '@/components/dashboard/data'
import {
  EditLeaveRecordModal,
  type LeaveCycleEditPatch,
} from '@/components/dashboard/edit-leave-modal'
import { LeavePermissionControls } from '@/components/dashboard/leave-permission-controls'
import { OpenDaysReturnRollCallCard } from '@/components/dashboard/open-days-return-rollcall-card'
import { OpenDaysUsthadReturnRollCallCard } from '@/components/dashboard/open-days-usthad-return-rollcall-card'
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

const HUB_MONTHS = [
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

function getLiveDateValue(): DateValue {
  const now = new Date()
  return {
    day: String(now.getDate()).padStart(2, '0'),
    month: HUB_MONTHS[now.getMonth()] ?? 'Jan',
    year: String(now.getFullYear()),
  }
}

function getLiveTime12Value(): Time12Value {
  const now = new Date()
  const hours24 = now.getHours()
  const period: 'AM' | 'PM' = hours24 >= 12 ? 'PM' : 'AM'
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12
  return {
    hour: String(hours12).padStart(2, '0'),
    minute: String(now.getMinutes()).padStart(2, '0'),
    period,
  }
}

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
  onUpdateLeaveCycle?: (studentId: string, patch: LeaveCycleEditPatch) => void | Promise<void>
  returnToAttendanceNotice?: { studentName: string } | null
  onCancelReturnToAttendance?: () => void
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
  onUpdateLeaveCycle,
  returnToAttendanceNotice,
  onCancelReturnToAttendance,
}: PrincipalLeaveHubProps) {
  const [leaveSubTab, setLeaveSubTab] = useState<PrincipalLeaveSubTab>('grant')
  const [leaveClassFilter, setLeaveClassFilter] = useState<string>('ALL')
  const [usthadLeaveVersion, setUsthadLeaveVersion] = useState(0)
  const [clockTick, setClockTick] = useState(() => Date.now())
  const [editingLeaveTarget, setEditingLeaveTarget] = useState<
    | {
        kind: 'usthad'
        usthadId: string
        personName: string
        personSubtitle: string
        departure?: UsthadLeaveEntry | null
        returnEntry?: UsthadLeaveEntry | null
      }
    | {
        kind: 'student'
        studentId: string
        personName: string
        personSubtitle: string
        departure?: SavedLeaveEntry | null
        returnEntry?: SavedLeaveEntry | null
      }
    | null
  >(null)

  // All non-Manager Usthads in ICS Academy (Principal, Swadr, Class & Subject Usthads)
  const eligibleUsthads = useMemo(() => {
    void configVersion
    return OFFICIAL_CLASS_USTHADS.filter(
      (u) => Boolean(u.id) && !u.id.startsWith('manager-'),
    )
  }, [configVersion])

  const [selectedUsthadId, setSelectedUsthadId] = useState<string>('')
  const [usthadActionType, setUsthadActionType] = useState<'application' | 'return'>('application')
  const [usthadLeaveReason, setUsthadLeaveReason] = useState<string>(USTHAD_LEAVE_REASONS[0])
  const [usthadLeaveDetails, setUsthadLeaveDetails] = useState<string>('')
  const [usthadLeaveDate, setUsthadLeaveDate] = useState<DateValue>(() => getLiveDateValue())
  const [usthadLeaveTime, setUsthadLeaveTime] = useState<Time12Value>(() => getLiveTime12Value())
  const [isManualUsthadDateTime, setIsManualUsthadDateTime] = useState(false)
  const [usthadSavedToast, setUsthadSavedToast] = useState<string | null>(null)

  useEffect(() => {
    if (
      selectedUsthadId &&
      !eligibleUsthads.some((u) => getCanonicalUsthadId(u.id) === getCanonicalUsthadId(selectedUsthadId))
    ) {
      setSelectedUsthadId('')
    }
  }, [eligibleUsthads, selectedUsthadId])

  useEffect(() => {
    const bump = () => setUsthadLeaveVersion((v) => v + 1)
    window.addEventListener(USTHAD_LEAVE_RECORDS_UPDATED_EVENT, bump)
    window.addEventListener('storage', bump)
    return () => {
      window.removeEventListener(USTHAD_LEAVE_RECORDS_UPDATED_EVENT, bump)
      window.removeEventListener('storage', bump)
    }
  }, [])

  useEffect(() => {
    if (isManualUsthadDateTime) return
    const syncClock = () => {
      setUsthadLeaveDate(getLiveDateValue())
      setUsthadLeaveTime(getLiveTime12Value())
    }
    syncClock()
    const timer = window.setInterval(syncClock, 1000)
    return () => window.clearInterval(timer)
  }, [isManualUsthadDateTime])

  function resetUsthadDateTimeToLive() {
    setIsManualUsthadDateTime(false)
    setUsthadLeaveDate(getLiveDateValue())
    setUsthadLeaveTime(getLiveTime12Value())
  }

  const filteredStudents = useMemo(() => {
    void configVersion
    if (leaveClassFilter === 'ALL') return students
    const norm = normalizeClassName(leaveClassFilter)
    return students.filter((st) => normalizeClassName(st.className) === norm)
  }, [leaveClassFilter, configVersion])

  // Clear selected student if class filter excludes them (never auto-select the first student)
  useEffect(() => {
    if (
      leaveStudentId &&
      !filteredStudents.some((st) => st.id === leaveStudentId)
    ) {
      onLeaveStudentIdChange('')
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

  const activeOnLeaveUsthadsMap = useMemo(() => {
    void configVersion
    void usthadLeaveVersion
    return loadActiveOnLeaveUsthads(undefined, customNotices, clockTick)
  }, [configVersion, usthadLeaveVersion, customNotices, clockTick])

  const activeOnLeaveUsthadsList = useMemo(() => {
    return Object.values(activeOnLeaveUsthadsMap).sort((a, b) => {
      const aMs = a.isHolidayAuto ? 0 : getActiveLeaveSortTimestampMs(a)
      const bMs = b.isHolidayAuto ? 0 : getActiveLeaveSortTimestampMs(b)
      if (bMs !== aMs) return bMs - aMs
      return (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0)
    })
  }, [activeOnLeaveUsthadsMap])

  const pairedUsthadCycles = useMemo(() => {
    void configVersion
    void usthadLeaveVersion
    const logs = loadAllUsthadLeaveRecordsLocal()
    return pairLeaveAndReturnCycles(logs, (e) => getCanonicalUsthadId(e.usthadId))
  }, [configVersion, usthadLeaveVersion])

  const targetUsthad = selectedUsthadId
    ? eligibleUsthads.find(
        (u) => getCanonicalUsthadId(u.id) === getCanonicalUsthadId(selectedUsthadId),
      ) ?? null
    : null
  const targetUsthadCanonicalId = targetUsthad ? getCanonicalUsthadId(targetUsthad.id) : ''
  const targetUsthadActiveLeave = targetUsthadCanonicalId
    ? activeOnLeaveUsthadsMap[targetUsthadCanonicalId] ?? null
    : null
  const targetUsthadHoliday = targetUsthad
    ? getUsthadOfficialHolidayStatus(targetUsthad, undefined, customNotices, clockTick)
    : { isOnHolidayLeave: false, holidayTitle: '', closedClasses: [] as string[] }
  const usthadDateStr = `${usthadLeaveDate.day} ${usthadLeaveDate.month} ${usthadLeaveDate.year}`
  const usthadTimeStr = `${usthadLeaveTime.hour}:${usthadLeaveTime.minute} ${usthadLeaveTime.period}`
  const isUsthadDateTimeFuture = isLeaveDateTimeInFuture(usthadDateStr, usthadTimeStr)
  const targetUsthadLatestEntries = useMemo(() => {
    void usthadLeaveVersion
    return targetUsthadCanonicalId ? loadUsthadLeaveRecordsLocal(targetUsthadCanonicalId) : []
  }, [targetUsthadCanonicalId, usthadLeaveVersion])
  const targetUsthadLatest = targetUsthadLatestEntries[0] ?? null
  const isTargetUsthadOnManualLeave = Boolean(
    targetUsthadActiveLeave && !targetUsthadActiveLeave.isHolidayAuto,
  )
  const isUsthadActionDuplicate =
    !targetUsthad
      ? true
      : usthadActionType === 'return'
        ? !isTargetUsthadOnManualLeave
        : isTargetUsthadOnManualLeave
  const selectedUsthadReturnMs = parseLeaveDateTimeToMs(usthadDateStr, usthadTimeStr) ?? Date.now()
  const targetUsthadReturnCooldown =
    usthadActionType === 'return' && targetUsthadLatest?.recordType === 'application'
      ? getLeaveReturnCooldownStatus(targetUsthadLatest, selectedUsthadReturnMs)
      : { blocked: false, remainingMinutes: 0, unlockAtFormatted: '' }

  function openUsthadReturnForm(usthadId: string) {
    const cid = getCanonicalUsthadId(usthadId)
    setSelectedUsthadId(cid)
    setUsthadActionType('return')
    resetUsthadDateTimeToLive()
    setLeaveSubTab('usthads')
    window.setTimeout(() => {
      document.getElementById('principal-usthad-leave-form')?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      })
    }, 80)
  }

  function handleSubmitUsthadLeaveForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!targetUsthad || isUsthadDateTimeFuture || targetUsthadReturnCooldown.blocked) return
    if (isUsthadActionDuplicate) return
    if (
      usthadActionType === 'application' &&
      usthadLeaveReason === LEAVE_OTHER_OPTION &&
      !usthadLeaveDetails.trim()
    ) {
      return
    }

    const canonicalId = getCanonicalUsthadId(targetUsthad.id)
    const existing = loadUsthadLeaveRecordsLocal(canonicalId)
    const resolvedReason =
      usthadActionType === 'return'
        ? 'Returned to Academy Campus'
        : usthadLeaveReason === LEAVE_OTHER_OPTION
          ? usthadLeaveDetails.trim() || 'Personal Leave'
          : usthadLeaveReason

    const newEntry: UsthadLeaveEntry = {
      id: `uleave-${canonicalId}-${Date.now()}`,
      usthadId: canonicalId,
      usthadName: targetUsthad.name,
      staffId: targetUsthad.staffId,
      recordType: usthadActionType,
      dateString: usthadDateStr,
      timeString: usthadTimeStr,
      reason: resolvedReason,
      details:
        usthadActionType === 'application'
          ? `Registered by Principal ${principal.name}`
          : `Campus Return confirmed by Principal ${principal.name}`,
      recordedById: getCanonicalUsthadId(principal.usthadId || principal.id),
      recordedByName: principal.name,
      recordedByRole: 'Principal',
      createdAtMs: Date.now(),
    }

    saveUsthadLeaveRecordsLocalAndSync(canonicalId, [newEntry, ...existing])
    setUsthadLeaveVersion((v) => v + 1)

    publishCampusNotification({
      type: 'leave',
      title:
        usthadActionType === 'application'
          ? `Usthad On Leave · ${targetUsthad.name}`
          : `Usthad Returned · ${targetUsthad.name}`,
      message:
        usthadActionType === 'application'
          ? `Principal ${principal.name} registered ${targetUsthad.name} On Leave (${resolvedReason}) on ${usthadDateStr} at ${usthadTimeStr}. ${targetUsthad.name} can mark return directly from their dashboard upon arrival.`
          : `Principal ${principal.name} marked ${targetUsthad.name} Returned to Academy on ${usthadDateStr} at ${usthadTimeStr}.`,
      targetStaffOnly: true,
      actorId: principal.usthadId || principal.id,
      actorName: `${principal.name} (Principal)`,
      href: '#leave',
    })

    setSelectedUsthadId('')
    setUsthadLeaveDetails('')
    resetUsthadDateTimeToLive()
    setUsthadSavedToast(
      usthadActionType === 'application'
        ? `Marked ${targetUsthad.name} On Leave & synced to Firebase!`
        : `Marked ${targetUsthad.name} Returned to Academy & synced to Firebase!`,
    )
    window.setTimeout(() => setUsthadSavedToast(null), 4500)
  }

  function handleDeleteUsthadLeaveEntry(entry: UsthadLeaveEntry) {
    const cid = getCanonicalUsthadId(entry.usthadId)
    const existing = loadUsthadLeaveRecordsLocal(cid)
    saveUsthadLeaveRecordsLocalAndSync(
      cid,
      existing.filter((e) => e.id !== entry.id),
    )
    setUsthadLeaveVersion((v) => v + 1)
  }

  function handleUpdateUsthadLeaveCycle(usthadId: string, patch: LeaveCycleEditPatch) {
    const cid = getCanonicalUsthadId(usthadId)
    const existing = loadUsthadLeaveRecordsLocal(cid)
    const updated = existing.map((item) => {
      if (patch.departure && item.id === patch.departure.id) {
        return {
          ...item,
          dateString: patch.departure.dateString,
          timeString: patch.departure.timeString,
          reason: patch.departure.reason,
          details: patch.departure.details,
          createdAtMs: patch.departure.createdAtMs,
        }
      }
      if (patch.returnEntry && item.id === patch.returnEntry.id) {
        return {
          ...item,
          dateString: patch.returnEntry.dateString,
          timeString: patch.returnEntry.timeString,
          details: patch.returnEntry.details || item.details,
          createdAtMs: patch.returnEntry.createdAtMs,
        }
      }
      return item
    })
    saveUsthadLeaveRecordsLocalAndSync(cid, updated)
    setUsthadLeaveVersion((v) => v + 1)
    setUsthadSavedToast('Usthad leave record updated & synced to Firebase!')
    window.setTimeout(() => setUsthadSavedToast(null), 4000)
  }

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

  useEffect(() => {
    const timer = window.setInterval(() => setClockTick(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [])

  const targetGrantStudent = leaveStudentId
    ? filteredStudents.find((s) => s.id === leaveStudentId) ??
      students.find((s) => s.id === leaveStudentId) ??
      null
    : null
  const targetStudentHoliday = targetGrantStudent
    ? isClassOnOfficialHolidayNowOrDate(targetGrantStudent.className, undefined, customNotices, clockTick)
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
                      ) : activeLeaveEntry ? (() => {
                        const leaveActor = extractLeaveActorMeta(activeLeaveEntry)
                        return (
                          <div className="space-y-0.5">
                            <p className="break-words text-xs text-muted-foreground">
                              Reason:{' '}
                              <span className="font-medium text-foreground">
                                {getCleanLeaveReason(activeLeaveEntry.reason) || activeLeaveEntry.reason}
                              </span>
                              {' · '}Departed {activeLeaveEntry.dateString} at{' '}
                              {activeLeaveEntry.timeString}
                            </p>
                            {leaveActor ? (
                              <p className="break-words text-[11px] font-medium text-muted-foreground">
                                Leave by:{' '}
                                <span className="font-semibold text-foreground">
                                  {leaveActor.displayLabel}
                                </span>
                              </p>
                            ) : null}
                          </div>
                        )
                      })() : null}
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
                    {(() => {
                      const { grantedByLabel, differentReturnByLabel } =
                        getLeaveCycleActorAttribution(cycle.departure, cycle.returnEntry)
                      const depReason = getCleanLeaveReason(cycle.departure?.reason)
                      return (
                        <div className="space-y-1 text-xs">
                          {cycle.departure ? (
                            <div className="space-y-0.5">
                              <p className="break-words text-muted-foreground">
                                <span className="font-semibold text-red-700 dark:text-red-400">
                                  Leave:
                                </span>{' '}
                                <span className="font-mono tabular-nums text-foreground">
                                  {cycle.departure.dateString} · {cycle.departure.timeString}
                                </span>
                                {depReason ? ` — ${depReason}` : ''}
                              </p>
                              {grantedByLabel ? (
                                <p className="break-words text-[11px] text-muted-foreground">
                                  Leave by:{' '}
                                  <span className="font-semibold text-foreground">
                                    {grantedByLabel}
                                  </span>
                                </p>
                              ) : null}
                            </div>
                          ) : null}
                          {cycle.returnEntry ? (
                            <div className="space-y-0.5">
                              <p className="break-words text-muted-foreground">
                                <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                                  Return:
                                </span>{' '}
                                <span className="font-mono tabular-nums text-foreground">
                                  {cycle.returnEntry.dateString} · {cycle.returnEntry.timeString}
                                </span>
                              </p>
                              {differentReturnByLabel ? (
                                <p className="break-words text-[11px] text-emerald-700 dark:text-emerald-400">
                                  Return by:{' '}
                                  <span className="font-semibold">
                                    {differentReturnByLabel}
                                  </span>
                                </p>
                              ) : null}
                            </div>
                          ) : (
                            <p className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                              Return: Still On Leave
                            </p>
                          )}
                        </div>
                      )
                    })()}
                  </div>
                  <DeleteActionMenu
                    ariaLabel="Options for leave record"
                    onEdit={
                      onUpdateLeaveCycle
                        ? () =>
                            setEditingLeaveTarget({
                              kind: 'student',
                              studentId: primary.studentId,
                              personName: primary.studentName,
                              personSubtitle: entryStudent
                                ? `${primary.admissionNo} · Class ${entryStudent.className}`
                                : primary.admissionNo,
                              departure: cycle.departure ?? null,
                              returnEntry: cycle.returnEntry ?? null,
                            })
                        : undefined
                    }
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
          <OpenDaysReturnRollCallCard
            eligibleClasses={[...ALL_ACADEMY_CLASS_NAMES]}
            actorId={principal.staffId}
            actorName={principal.name}
            actorRole="Principal"
            customNotices={customNotices}
            defaultClassFilter={leaveClassFilter}
          />
          <form
            id="principal-leave-form"
            onSubmit={onSubmitLeaveForm}
            className="flex min-w-0 flex-col gap-4 rounded-2xl bg-muted/40 p-4"
          >
            {returnToAttendanceNotice ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#0095F6]/12 px-3.5 py-2.5 text-xs ring-1 ring-inset ring-[#0095F6]/25">
                <p className="min-w-0 flex-1 font-medium text-foreground">
                  Registering leave for{' '}
                  <strong>{returnToAttendanceNotice.studentName}</strong> from Period Attendance — you will return to Attendance automatically after submitting.
                </p>
                {onCancelReturnToAttendance ? (
                  <button
                    type="button"
                    onClick={onCancelReturnToAttendance}
                    className="inline-flex h-8 shrink-0 items-center rounded-full bg-card px-3 text-[11px] font-semibold text-foreground ring-1 ring-border/70 transition-all hover:bg-muted active:scale-[0.98]"
                  >
                    Cancel &amp; Back
                  </button>
                ) : null}
              </div>
            ) : null}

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

            <div className="flex min-w-0 flex-col gap-1.5">
              <Label htmlFor="pr-hub-leave-student" className="text-xs">
                {leaveClassFilter === 'ALL'
                  ? 'Student (All Academy Classes)'
                  : `Student (Class ${leaveClassFilter})`}
              </Label>
              <ThemeSelect
                id="pr-hub-leave-student"
                value={leaveStudentId}
                onChange={(e) => {
                  const nextId = e.target.value
                  onLeaveStudentIdChange(nextId)
                  if (nextId) {
                    onLeaveActionTypeChange(
                      onLeaveStudentIdSet.has(nextId) ? 'return' : 'application',
                    )
                  }
                }}
                className={fieldClassName}
              >
                <option value="">— Select a Student —</option>
                {filteredStudents.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.name} ({st.admissionNo} · {st.className}
                    {onLeaveStudentIdSet.has(st.id) ? ' · On Leave' : ''})
                  </option>
                ))}
              </ThemeSelect>
            </div>

            {leaveSavedToast ? (
              <p className="flex items-center gap-2 rounded-xl bg-emerald-500/12 px-3 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0 break-words">{leaveSavedToast}</span>
              </p>
            ) : null}

            {!targetGrantStudent ? (
              <div className="rounded-2xl bg-card/70 px-3.5 py-3 text-xs text-muted-foreground ring-1 ring-inset ring-border/50">
                Select a student from the dropdown above to open Leave / Return options.
              </div>
            ) : targetStudentHoliday.isHoliday ? (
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
                        ? returnToAttendanceNotice
                          ? 'Submit Leave & Return to Attendance'
                          : 'Submit Leave Outpass'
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

      {/* TAB 4: USTHADS LEAVE REGISTRATION, CURRENTLY ON LEAVE & FACULTY LOG */}
      {leaveSubTab === 'usthads' && (
        <div className="flex min-w-0 flex-col gap-5">
          <OpenDaysUsthadReturnRollCallCard
            actorId={principal.staffId}
            actorName={principal.name}
            actorRole="Principal"
            customNotices={customNotices}
            onApplied={() => setUsthadLeaveVersion((v) => v + 1)}
          />
          {/* Direct Usthad Leave / Return Registration Form (All Usthads excluding Institution Manager) */}
          <form
            id="principal-usthad-leave-form"
            onSubmit={handleSubmitUsthadLeaveForm}
            className="flex min-w-0 flex-col gap-4 rounded-2xl bg-muted/40 p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-foreground">
                  Record Usthad Leave / Return
                </h3>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  Register leave or return for any Usthad (excludes Manager). Syncs live to their dashboard &amp; Firebase — Usthads can also mark themselves returned directly upon arrival.
                </p>
              </div>
              {targetUsthad ? (
                targetUsthadHoliday.isOnHolidayLeave ? (
                  <span className="inline-flex items-center rounded-full bg-red-600 px-2.5 py-0.5 text-[10px] font-bold text-white">
                    On Leave · Official Holiday
                  </span>
                ) : isTargetUsthadOnManualLeave ? (
                  <span className="inline-flex items-center rounded-full bg-red-600 px-2.5 py-0.5 text-[10px] font-bold text-white">
                    Currently On Leave
                  </span>
                ) : null
              ) : null}
            </div>

            <div className="flex min-w-0 flex-col gap-1.5">
              <Label htmlFor="pr-hub-usthad-select" className="text-xs">
                Usthad (All Faculty · {eligibleUsthads.length})
              </Label>
              <ThemeSelect
                id="pr-hub-usthad-select"
                value={targetUsthadCanonicalId}
                onChange={(e) => {
                  const nextId = e.target.value
                  setSelectedUsthadId(nextId)
                  if (nextId) {
                    const nextActive = activeOnLeaveUsthadsMap[getCanonicalUsthadId(nextId)]
                    setUsthadActionType(
                      nextActive && !nextActive.isHolidayAuto ? 'return' : 'application',
                    )
                  }
                }}
                className={fieldClassName}
              >
                <option value="">— Select an Usthad —</option>
                {eligibleUsthads.map((u) => {
                  const cid = getCanonicalUsthadId(u.id)
                  const isOut = Boolean(activeOnLeaveUsthadsMap[cid])
                  const clsLabel =
                    u.teachingBatches && u.teachingBatches.length > 0
                      ? u.teachingBatches.join(', ')
                      : u.className || 'Faculty'
                  return (
                    <option key={cid} value={cid}>
                      {u.name} ({u.staffId} · {clsLabel}
                      {isOut ? ' · On Leave' : ''})
                    </option>
                  )
                })}
              </ThemeSelect>
            </div>

            {usthadSavedToast ? (
              <p className="flex items-center gap-2 rounded-xl bg-emerald-500/12 px-3 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0 break-words">{usthadSavedToast}</span>
              </p>
            ) : null}

            {!targetUsthad ? (
              <div className="rounded-2xl bg-card/70 px-3.5 py-3 text-xs text-muted-foreground ring-1 ring-inset ring-border/50">
                Select an Usthad from the dropdown above to open Leave / Return options.
              </div>
            ) : targetUsthadHoliday.isOnHolidayLeave && !isTargetUsthadOnManualLeave ? (
              <div className="rounded-2xl bg-amber-500/12 p-3.5 text-xs text-foreground ring-1 ring-inset ring-amber-500/25">
                <p className="font-semibold text-amber-800 dark:text-amber-300">
                  Official Holiday Active — All Assigned Classes Closed
                </p>
                <p className="mt-1 text-muted-foreground">
                  {targetUsthad?.name}&apos;s scheduled classes are currently on Official Holiday (
                  {targetUsthadHoliday.holidayTitle || 'Academy Holiday'}).
                </p>
              </div>
            ) : (
              <>
                <div className="flex min-w-0 flex-col gap-1.5">
                  <Label htmlFor="pr-hub-usthad-action" className="text-xs">
                    Action
                  </Label>
                  <ThemeSelect
                    id="pr-hub-usthad-action"
                    value={usthadActionType}
                    onChange={(e) =>
                      setUsthadActionType(e.target.value as 'application' | 'return')
                    }
                    className={fieldClassName}
                  >
                    <option value="application">Register Usthad Leave Outpass</option>
                    <option value="return">Mark Usthad Returned to Academy</option>
                  </ThemeSelect>
                </div>

                <div className="grid gap-3.5 sm:grid-cols-2">
                  <DateSelectGroup
                    idPrefix="pr-hub-usthad-date"
                    label={usthadActionType === 'application' ? 'Departure date' : 'Return date'}
                    value={usthadLeaveDate}
                    disallowFuture
                    onChange={(nextDate) => {
                      setIsManualUsthadDateTime(true)
                      setUsthadLeaveDate(nextDate)
                    }}
                  />
                  <TimeSelectGroup
                    idPrefix="pr-hub-usthad-time"
                    label={usthadActionType === 'application' ? 'Departure time' : 'Return time'}
                    value={usthadLeaveTime}
                    selectedDate={usthadLeaveDate}
                    disallowFuture
                    isManual={isManualUsthadDateTime}
                    onResetToLive={resetUsthadDateTimeToLive}
                    onChange={(nextTime) => {
                      setIsManualUsthadDateTime(true)
                      setUsthadLeaveTime(nextTime)
                    }}
                  />
                </div>

                {isUsthadDateTimeFuture ? (
                  <p className="rounded-xl bg-amber-500/12 px-3 py-2 text-xs font-medium text-amber-800 dark:text-amber-300">
                    Future date or time is not allowed. Select current time or earlier.
                  </p>
                ) : null}

                {targetUsthadReturnCooldown.blocked ? (
                  <p className="rounded-xl bg-amber-500/12 px-3 py-2 text-xs font-medium text-amber-800 dark:text-amber-300">
                    Campus return unlocks 1 hour after leave departure — wait{' '}
                    <strong>{targetUsthadReturnCooldown.remainingMinutes} min</strong> (after{' '}
                    {targetUsthadReturnCooldown.unlockAtFormatted}).
                  </p>
                ) : null}

                {usthadActionType === 'application' && (
                  <div className="flex min-w-0 flex-col gap-2">
                    <Label className="text-xs font-semibold">
                      Reason for Leave (Select one)
                    </Label>
                    <div
                      role="radiogroup"
                      aria-label="Reason for Usthad Leave"
                      className="grid grid-cols-1 gap-2 sm:grid-cols-2"
                    >
                      {[...USTHAD_LEAVE_REASONS, LEAVE_OTHER_OPTION].map((option) => {
                        const isSelected = usthadLeaveReason === option
                        return (
                          <button
                            key={`u-reason-${option}`}
                            type="button"
                            role="radio"
                            aria-checked={isSelected}
                            onClick={() => {
                              setUsthadLeaveReason(option)
                              if (option !== LEAVE_OTHER_OPTION) {
                                setUsthadLeaveDetails('')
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

                    {usthadLeaveReason === LEAVE_OTHER_OPTION && (
                      <div className="mt-1 flex min-w-0 flex-col gap-1.5">
                        <Label htmlFor="pr-hub-usthad-details" className="text-xs">
                          Specify Reason
                        </Label>
                        <Input
                          id="pr-hub-usthad-details"
                          required
                          value={usthadLeaveDetails}
                          onChange={(e) => setUsthadLeaveDetails(e.target.value)}
                          placeholder="Type the specific reason for Usthad leave..."
                          className="h-10 rounded-xl text-xs"
                        />
                      </div>
                    )}
                  </div>
                )}

                <Button
                  type="submit"
                  disabled={
                    isUsthadActionDuplicate ||
                    isUsthadDateTimeFuture ||
                    targetUsthadReturnCooldown.blocked ||
                    (usthadActionType === 'application' &&
                      usthadLeaveReason === LEAVE_OTHER_OPTION &&
                      !usthadLeaveDetails.trim())
                  }
                  className="mt-auto h-10 w-full rounded-full text-xs font-semibold disabled:opacity-50"
                >
                  {targetUsthadReturnCooldown.blocked
                    ? `Return Unlocks in ${targetUsthadReturnCooldown.remainingMinutes} min`
                    : isUsthadActionDuplicate
                      ? usthadActionType === 'return'
                        ? 'Already At Academy ✓'
                        : 'Usthad Already On Leave ✓'
                      : usthadActionType === 'application'
                        ? 'Register Usthad Leave Outpass'
                        : 'Confirm Usthad Return'}
                </Button>
              </>
            )}
          </form>

          <div className="min-w-0 border-t border-border/40 pt-4">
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
                {activeOnLeaveUsthadsList.map((info) => {
                  const rowCooldown =
                    !info.isHolidayAuto && info.entry
                      ? getLeaveReturnCooldownStatus(info.entry)
                      : { blocked: false, remainingMinutes: 0, unlockAtFormatted: '' }
                  return (
                    <li
                      key={`pr-usthad-leave-${info.usthadId}`}
                      className="flex min-w-0 flex-col justify-between gap-2.5 rounded-2xl bg-muted/45 p-3.5 ring-1 ring-inset ring-border/60 sm:flex-row sm:items-center"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-bold text-foreground">{info.usthadName}</p>
                          <span className="inline-flex shrink-0 items-center rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-bold text-white">
                            On Leave
                          </span>
                        </div>
                        <p className="font-mono text-[11px] text-muted-foreground">
                          {info.staffId}
                        </p>
                        <p className="break-words text-xs text-muted-foreground">
                          Reason:{' '}
                          <span className="font-medium text-foreground">
                            {getCleanLeaveReason(info.reason) || info.reason}
                          </span>
                          {' · '}Since {info.sinceDate} at {info.sinceTime}
                        </p>
                        {!info.isHolidayAuto && (info.recordedByName || extractLeaveActorMeta(info.entry)?.displayLabel) ? (
                          <p className="break-words text-[11px] font-medium text-muted-foreground">
                            Leave by:{' '}
                            <span className="font-semibold text-foreground">
                              {info.recordedByName || extractLeaveActorMeta(info.entry)?.displayLabel}
                            </span>
                          </p>
                        ) : null}
                      </div>
                      {info.isHolidayAuto ? (
                        <span className="inline-flex shrink-0 items-center justify-center rounded-full bg-amber-500/15 px-3 py-1.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                          Official Holiday
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={rowCooldown.blocked}
                          onClick={() => openUsthadReturnForm(info.usthadId)}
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
                })}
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
                      className="flex min-w-0 items-start justify-between gap-2.5 rounded-2xl bg-muted/45 px-3.5 py-3 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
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
                        {(() => {
                          const { grantedByLabel, differentReturnByLabel } =
                            getLeaveCycleActorAttribution(cycle.departure, cycle.returnEntry)
                          const depReason = getCleanLeaveReason(cycle.departure?.reason)
                          return (
                            <div className="mt-1.5 space-y-1">
                              {cycle.departure ? (
                                <div className="space-y-0.5">
                                  <p className="break-words text-muted-foreground">
                                    <span className="font-semibold text-red-700 dark:text-red-400">
                                      Leave:
                                    </span>{' '}
                                    <span className="font-mono tabular-nums text-foreground">
                                      {cycle.departure.dateString} · {cycle.departure.timeString}
                                    </span>
                                    {depReason ? ` — ${depReason}` : ''}
                                  </p>
                                  {grantedByLabel ? (
                                    <p className="break-words text-[11px] text-muted-foreground">
                                      Leave by:{' '}
                                      <span className="font-semibold text-foreground">
                                        {grantedByLabel}
                                      </span>
                                    </p>
                                  ) : null}
                                </div>
                              ) : null}
                              {cycle.returnEntry ? (
                                <div className="space-y-0.5">
                                  <p className="break-words text-muted-foreground">
                                    <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                                      Return:
                                    </span>{' '}
                                    <span className="font-mono tabular-nums text-foreground">
                                      {cycle.returnEntry.dateString} · {cycle.returnEntry.timeString}
                                    </span>
                                  </p>
                                  {differentReturnByLabel ? (
                                    <p className="break-words text-[11px] text-emerald-700 dark:text-emerald-400">
                                      Return by:{' '}
                                      <span className="font-semibold">
                                        {differentReturnByLabel}
                                      </span>
                                    </p>
                                  ) : null}
                                </div>
                              ) : (
                                <p className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                                  Return: Still On Leave
                                </p>
                              )}
                            </div>
                          )
                        })()}
                      </div>
                      <DeleteActionMenu
                        ariaLabel={`Options for ${primary.usthadName} leave record`}
                        onEdit={() =>
                          setEditingLeaveTarget({
                            kind: 'usthad',
                            usthadId: primary.usthadId,
                            personName: primary.usthadName,
                            personSubtitle: primary.staffId,
                            departure: cycle.departure ?? null,
                            returnEntry: cycle.returnEntry ?? null,
                          })
                        }
                        onConfirmDelete={() => {
                          if (cycle.returnEntry) handleDeleteUsthadLeaveEntry(cycle.returnEntry)
                          if (cycle.departure) handleDeleteUsthadLeaveEntry(cycle.departure)
                        }}
                      />
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        </div>
      )}

      <EditLeaveRecordModal
        open={Boolean(editingLeaveTarget)}
        personName={editingLeaveTarget?.personName ?? ''}
        personSubtitle={editingLeaveTarget?.personSubtitle}
        reasonOptions={editingLeaveTarget?.kind === 'usthad' ? USTHAD_LEAVE_REASONS : leaveReasons}
        departure={editingLeaveTarget?.departure ?? null}
        returnEntry={editingLeaveTarget?.returnEntry ?? null}
        onClose={() => setEditingLeaveTarget(null)}
        onSave={async (patch) => {
          if (!editingLeaveTarget) return
          if (editingLeaveTarget.kind === 'usthad') {
            handleUpdateUsthadLeaveCycle(editingLeaveTarget.usthadId, patch)
          } else if (onUpdateLeaveCycle) {
            await onUpdateLeaveCycle(editingLeaveTarget.studentId, patch)
          }
        }}
      />
    </Panel>
  )
}
