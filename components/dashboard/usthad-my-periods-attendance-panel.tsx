'use client'

import { useEffect, useMemo, useState } from 'react'
import {
  Ban,
  CheckCircle2,
  ChevronDown,
  Clock,
  Coffee,
  Download,
  Loader2,
  Lock,
  UserCheck,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CalendarDatePicker } from '@/components/ui/calendar-time-pickers'
import { ThemeSelect } from '@/components/ui/theme-select'
import { ClassLeaderAttendanceCard } from '@/components/dashboard/class-leader-attendance-card'
import { exportUsthadDailyAttendanceVectorPdf } from '@/components/dashboard/daily-attendance-pdf'
import {
  OFFICIAL_CLASS_USTHADS,
  clampAttendanceDateToToday,
  deletePeriodAttendanceSubmission,
  getActiveSemester,
  getAttendanceDayHolidayStatus,
  getAttendancePeriodTimeLockStatus,
  getCanonicalUsthadId,
  getLocalTodayIsoDate,
  getOfficialHolidayForPeriod,
  getUsthadEffectivePeriodsForDate,
  getUsthadRegisteredLeaveForPeriod,
  normalizeArabicTimetableText,
  savePeriodAttendanceSubmissions,
  students,
  type ClassUsthad,
  type Notice,
  type PeriodAttendanceSubmission,
  type UsthadEffectivePeriodSlot,
} from '@/components/dashboard/data'
import { cn } from '@/lib/utils'

interface UsthadMyPeriodsAttendancePanelProps {
  usthad: ClassUsthad
  initialDateIso?: string
  actorStaffId: string
  actorName: string
  actorShortName: string
  actorRoleLabel?: 'Principal' | 'Usthad'
  periodSubmissionsMap: Record<string, PeriodAttendanceSubmission>
  customNotices: Notice[]
  configVersion: number
  onSubmissionsUpdated?: (nextMap: Record<string, PeriodAttendanceSubmission>) => void
  onClose?: () => void
}

export function UsthadMyPeriodsAttendancePanel({
  usthad,
  initialDateIso,
  actorStaffId,
  actorName,
  actorShortName,
  actorRoleLabel = 'Principal',
  periodSubmissionsMap,
  customNotices,
  configVersion,
  onSubmissionsUpdated,
  onClose,
}: UsthadMyPeriodsAttendancePanelProps) {
  const attendanceTodayIso = getLocalTodayIsoDate()
  const [periodAttendanceDate, setPeriodAttendanceDate] = useState<string>(() =>
    clampAttendanceDateToToday(initialDateIso || getLocalTodayIsoDate()),
  )
  const [expandedPeriodKey, setExpandedPeriodKey] = useState<string | null>(null)
  const [dailyPdfBusy, setDailyPdfBusy] = useState(false)
  const [periodSubmittedToast, setPeriodSubmittedToast] = useState<string | null>(null)
  const [substituteToast, setSubstituteToast] = useState<string | null>(null)
  const [substituteDraftBySlotKey, setSubstituteDraftBySlotKey] = useState<Record<string, string>>(
    {},
  )
  const [attendanceTimeTick, setAttendanceTimeTick] = useState(0)

  useEffect(() => {
    const timer = window.setInterval(() => {
      setAttendanceTimeTick((t) => t + 1)
    }, 30_000)
    return () => window.clearInterval(timer)
  }, [])

  // Sync date when initialDateIso changes from parent date selector
  useEffect(() => {
    if (initialDateIso) {
      setPeriodAttendanceDate(clampAttendanceDateToToday(initialDateIso))
      setExpandedPeriodKey(null)
    }
  }, [initialDateIso, usthad.id])

  const activeSemester = getActiveSemester()

  const effectivePeriodsForDate = useMemo<UsthadEffectivePeriodSlot[]>(
    () =>
      getUsthadEffectivePeriodsForDate(
        usthad,
        periodAttendanceDate,
        activeSemester,
        periodSubmissionsMap,
      ),
    [usthad, periodAttendanceDate, activeSemester, periodSubmissionsMap, configVersion],
  )

  const availableSubstituteUsthads = useMemo(() => {
    const selfCanonical = getCanonicalUsthadId(usthad.id)
    return OFFICIAL_CLASS_USTHADS.filter(
      (u) => getCanonicalUsthadId(u.id) !== selfCanonical,
    )
  }, [usthad.id, configVersion])

  function handleAssignSubstituteForPeriod(
    slot: UsthadEffectivePeriodSlot,
    substituteUsthadId: string,
  ) {
    if (!substituteUsthadId) return
    const subUsthad = OFFICIAL_CLASS_USTHADS.find((u) => u.id === substituteUsthadId)
    if (!subUsthad) return

    const subKey = `${periodAttendanceDate}__${slot.className}__${slot.periodIndex}`
    const existing = periodSubmissionsMap[subKey]
    const nowIso = new Date().toISOString()
    const updatedSub: PeriodAttendanceSubmission = {
      key: subKey,
      date: periodAttendanceDate,
      className: slot.className,
      periodIndex: slot.periodIndex,
      periodLabel: slot.periodLabel,
      periodTime: slot.time,
      subject: slot.subject,
      teacher: `${subUsthad.shortName} (Substitute for ${usthad.shortName})`,
      submittedByLeaderId: existing?.submittedByLeaderId ?? actorStaffId,
      submittedByName: existing?.submittedByName ?? actorName,
      submittedByRole: existing?.submittedByRole ?? actorRoleLabel,
      submittedAt: existing?.submittedAt ?? nowIso,
      ...(existing
        ? {
            lastEditedByName: actorName,
            lastEditedByRole: actorRoleLabel,
            lastEditedById: actorStaffId,
            lastEditedAt: nowIso,
            editCount: (existing.editCount ?? 0) + 1,
          }
        : { editCount: 0 }),
      records: existing?.records ?? {},
      reasons: existing?.reasons ?? {},
      sessionStatus: 'substituted',
      notHeldReason: existing?.notHeldReason ?? 'Substitute Arranged',
      markedNotHeldBy: actorName,
      substituteUsthad: {
        usthadId: getCanonicalUsthadId(subUsthad.id),
        usthadName: subUsthad.name,
        assignedBy: actorName,
        assignedAt: nowIso,
      },
    }

    const nextMap = { ...periodSubmissionsMap, [subKey]: updatedSub }
    savePeriodAttendanceSubmissions(nextMap)
    onSubmissionsUpdated?.(nextMap)
    setExpandedPeriodKey(null)
    setSubstituteToast(
      `${subUsthad.name} assigned as Substitute for Class ${slot.className} · ${slot.periodLabel} (${periodAttendanceDate}).`,
    )
    window.setTimeout(() => setSubstituteToast(null), 5000)
  }

  function handleCancelSubstituteForPeriod(slot: UsthadEffectivePeriodSlot) {
    const subKey = `${periodAttendanceDate}__${slot.className}__${slot.periodIndex}`
    const nextMap = deletePeriodAttendanceSubmission(subKey, {
      name: actorName,
      role: actorRoleLabel,
    })
    onSubmissionsUpdated?.(nextMap)
    setExpandedPeriodKey(null)
    setSubstituteToast(
      `Substitute cancelled for Class ${slot.className} · ${slot.periodLabel}.`,
    )
    window.setTimeout(() => setSubstituteToast(null), 4000)
  }

  // Keep attendanceTimeTick referenced in render for timely period unlock updates
  void attendanceTimeTick

  return (
    <div className="mt-1 rounded-2xl border border-[#0095F6]/25 bg-[#0095F6]/[0.08] p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="min-w-0">
          <p className="text-[11px] font-bold tracking-wider text-[#0077CC] uppercase dark:text-[#0095F6]">
            My Periods · {usthad.shortName}
          </p>
          <h4 className="mt-0.5 font-display text-sm font-bold text-foreground sm:text-base">
            Teaching Periods ({effectivePeriodsForDate.length})
          </h4>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor={`principal-usthad-periods-date-${usthad.id}`} className="sr-only">
            Attendance Date
          </label>
          <CalendarDatePicker
            id={`principal-usthad-periods-date-${usthad.id}`}
            value={clampAttendanceDateToToday(periodAttendanceDate)}
            disallowFuture
            maxDate={attendanceTodayIso}
            onChange={(nextIso) => {
              if (nextIso) {
                setPeriodAttendanceDate(clampAttendanceDateToToday(nextIso))
                setExpandedPeriodKey(null)
              }
            }}
            ariaLabel={`Select period attendance date for ${usthad.name}`}
            title="Attendance Date"
            className="h-9 rounded-full border-0 bg-card px-3 text-xs"
          />
          {effectivePeriodsForDate.length > 0 && (
            <Button
              type="button"
              size="sm"
              disabled={dailyPdfBusy}
              onClick={async () => {
                if (dailyPdfBusy) return
                setDailyPdfBusy(true)
                try {
                  await exportUsthadDailyAttendanceVectorPdf({
                    usthad,
                    dateIso: periodAttendanceDate,
                    semester: activeSemester,
                    periodSubmissionsMap,
                  })
                } finally {
                  setDailyPdfBusy(false)
                }
              }}
              className="h-9 rounded-full bg-foreground px-3 text-xs font-semibold text-background hover:bg-foreground/90"
              title={`Export ${usthad.shortName}'s daily period attendance as a Vector PDF`}
            >
              {dailyPdfBusy ? (
                <Loader2 className="mr-1.5 size-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Download className="mr-1.5 size-3.5" aria-hidden="true" />
              )}
              Daily PDF
            </Button>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close periods attendance"
              className="flex size-8 items-center justify-center rounded-full bg-card text-muted-foreground transition-colors hover:text-foreground"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {periodSubmittedToast && (
        <div
          role="status"
          className="mt-3 flex items-center gap-2 rounded-xl bg-emerald-500/15 px-3.5 py-2.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300"
        >
          <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
          <span>{periodSubmittedToast}</span>
        </div>
      )}

      {substituteToast && (
        <div
          role="status"
          className="mt-3 rounded-xl bg-emerald-500/15 px-3.5 py-2.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300"
        >
          {substituteToast}
        </div>
      )}

      {effectivePeriodsForDate.length === 0 ? (
        <div className="mt-3 rounded-2xl bg-card/85 px-4 py-4 text-center text-xs text-muted-foreground">
          No scheduled teaching periods found for{' '}
          <strong className="text-foreground">{usthad.name}</strong> in Semester {activeSemester}.
        </div>
      ) : (
        (() => {
          const academyWideDayHoliday = getAttendanceDayHolidayStatus(
            periodAttendanceDate,
            undefined,
            customNotices,
          )
          const slotHolidays = effectivePeriodsForDate.map((slot) => {
            const baseHol = getAttendanceDayHolidayStatus(
              periodAttendanceDate,
              slot.className,
              customNotices,
            )
            if (baseHol.isHoliday) return { slot, holiday: baseHol }
            const periodHol = getOfficialHolidayForPeriod(
              slot.className,
              periodAttendanceDate,
              slot.time,
              customNotices,
            )
            if (periodHol) {
              return {
                slot,
                holiday: {
                  ...baseHol,
                  isHoliday: true,
                  kind:
                    periodHol.deductionScope === 'working-days'
                      ? ('class-leave' as const)
                      : ('official-holiday' as const),
                  deductionScope: periodHol.deductionScope,
                  title: periodHol.title,
                  subtitle:
                    periodHol.notice.body ||
                    `Official Leave active for ${slot.className} during this period.`,
                  scheduleLabel: periodHol.scheduleLabel,
                  notice: periodHol.notice,
                },
              }
            }
            return { slot, holiday: baseHol }
          })
          const allSlotsOnHoliday =
            slotHolidays.length > 0 && slotHolidays.every((item) => item.holiday.isHoliday)
          const wholeDayHoliday = academyWideDayHoliday.isHoliday
            ? academyWideDayHoliday
            : allSlotsOnHoliday
              ? slotHolidays[0].holiday
              : null

          if (wholeDayHoliday) {
            return (
              <div className="mt-3 flex flex-col gap-2.5 rounded-2xl border border-amber-500/30 bg-card p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/20 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300">
                    <Coffee className="size-3" aria-hidden="true" />
                    {wholeDayHoliday.kind === 'friday'
                      ? 'Friday Weekly Holiday'
                      : wholeDayHoliday.kind === 'class-leave'
                        ? 'Class Leave Notice'
                        : 'Official Academy Leave'}
                  </span>
                  <span className="text-xs font-medium text-muted-foreground tabular-nums">
                    {wholeDayHoliday.dateFormatted}
                  </span>
                </div>
                <div className="space-y-1">
                  <h5 className="font-display text-sm font-bold text-foreground">
                    {wholeDayHoliday.title}
                  </h5>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {wholeDayHoliday.subtitle}
                  </p>
                </div>
                {wholeDayHoliday.scheduleLabel ? (
                  <p className="rounded-xl bg-amber-500/10 px-3 py-2 text-xs font-medium text-foreground">
                    Schedule: <span className="font-semibold">{wholeDayHoliday.scheduleLabel}</span>
                  </p>
                ) : null}
                <p className="text-[11px] font-medium text-amber-800/90 dark:text-amber-300/90">
                  Attendance marking is closed for this day. Select another date above to view or mark attendance.
                </p>
              </div>
            )
          }

          return (
            <div className="mt-3 flex flex-col gap-2">
              {slotHolidays.map(({ slot, holiday: slotHoliday }) => {
                const slotKey = `${slot.className}_p${slot.periodIndex}`
                if (slotHoliday.isHoliday) {
                  return (
                    <div
                      key={slotKey}
                      className="flex flex-col gap-1.5 rounded-2xl border border-amber-500/25 bg-amber-500/10 px-3.5 py-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-xs font-bold uppercase text-amber-900 dark:text-amber-200">
                          Class {slot.className} · {slot.periodLabel} · {slot.time}
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2.5 py-0.5 text-[10px] font-bold uppercase text-amber-800 dark:text-amber-300">
                          <Lock className="size-3" aria-hidden="true" />
                          Official Leave
                          {slotHoliday.deductionScope === 'working-days' ? ' · Working Days' : ''}
                        </span>
                      </div>
                      <p className="text-xs font-semibold text-foreground">{slotHoliday.title}</p>
                      {slotHoliday.scheduleLabel ? (
                        <p className="text-[11px] text-muted-foreground">
                          {slotHoliday.scheduleLabel} · Attendance locked as Official Leave
                        </p>
                      ) : null}
                    </div>
                  )
                }

                const periodTimeLock = getAttendancePeriodTimeLockStatus(
                  periodAttendanceDate,
                  slot.time,
                )
                const isFuturePeriodLocked = periodTimeLock.isLocked
                const isExpanded = !isFuturePeriodLocked && expandedPeriodKey === slotKey
                const submissionKey = `${periodAttendanceDate}__${slot.className}__${slot.periodIndex}`
                const slotSub = periodSubmissionsMap[submissionKey]
                const hasMarkedSubstituteAttendance =
                  slotSub?.sessionStatus === 'substituted' &&
                  Object.keys(slotSub.records ?? {}).length > 0
                const hasRecordedConductedAttendance = Boolean(
                  slotSub &&
                    slotSub.sessionStatus !== 'not-held' &&
                    slotSub.sessionStatus !== 'substituted' &&
                    Object.keys(slotSub.records ?? {}).length > 0,
                )
                const slotRegisteredLeave = !slot.isSubstituteSlot
                  ? getUsthadRegisteredLeaveForPeriod(usthad, periodAttendanceDate, slot.time)
                  : null
                const isAutoNotHeldBecauseUsthadOnLeave = Boolean(
                  slotRegisteredLeave &&
                    !slot.isSubstituteSlot &&
                    !slot.substitutedToUsthad &&
                    !hasRecordedConductedAttendance &&
                    slotSub?.sessionStatus !== 'substituted',
                )
                const slotStatus = isAutoNotHeldBecauseUsthadOnLeave
                  ? 'not-held-leave'
                  : slotSub
                    ? slotSub.sessionStatus === 'not-held'
                      ? 'not-held'
                      : slotSub.sessionStatus === 'substituted'
                        ? hasMarkedSubstituteAttendance
                          ? 'substituted-marked'
                          : 'substituted'
                        : 'submitted'
                    : 'pending'
                const slotClassLeader = students.find((s) => s.className === slot.className)
                const isArabicSubject = /[\u0600-\u06FF]/.test(slot.subject)
                const draftSubId =
                  substituteDraftBySlotKey[slotKey] ??
                  slot.substitutedToUsthad?.usthadId ??
                  availableSubstituteUsthads[0]?.id ??
                  ''

                return (
                  <div key={slotKey} className="flex min-w-0 flex-col">
                    <button
                      type="button"
                      disabled={isFuturePeriodLocked}
                      aria-expanded={isExpanded}
                      onClick={() => {
                        if (isFuturePeriodLocked) return
                        setExpandedPeriodKey(isExpanded ? null : slotKey)
                      }}
                      className={cn(
                        'flex min-h-[60px] w-full items-center justify-between gap-3 rounded-2xl px-3.5 py-3 text-left transition-all',
                        isFuturePeriodLocked
                          ? 'cursor-not-allowed bg-card/55 text-muted-foreground opacity-65'
                          : isExpanded
                            ? 'bg-[#0095F6] text-white shadow-sm active:scale-[0.99]'
                            : 'bg-card text-foreground hover:bg-muted/70 active:scale-[0.99]',
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                          <span
                            className={cn(
                              'font-mono font-bold tracking-tight uppercase',
                              isFuturePeriodLocked
                                ? 'text-muted-foreground'
                                : isExpanded
                                  ? 'text-white'
                                  : 'text-[#0077CC] dark:text-[#0095F6]',
                            )}
                          >
                            Class {slot.className} · {slot.periodLabel}
                          </span>
                          {slot.isSubstituteSlot && (
                            <span
                              className={cn(
                                'rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase',
                                isExpanded
                                  ? 'bg-white/20 text-white'
                                  : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
                              )}
                            >
                              Substitute
                            </span>
                          )}
                          <span
                            aria-hidden="true"
                            className={isExpanded ? 'text-white/60' : 'text-muted-foreground/60'}
                          >
                            ·
                          </span>
                          <span
                            className={cn(
                              'font-mono text-[11px] font-medium tabular-nums',
                              isExpanded ? 'text-white/90' : 'text-muted-foreground',
                            )}
                          >
                            {slot.time}
                          </span>
                          <span
                            aria-hidden="true"
                            className={isExpanded ? 'text-white/60' : 'text-muted-foreground/60'}
                          >
                            ·
                          </span>
                          {isFuturePeriodLocked ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
                              <Lock className="size-3 shrink-0" aria-hidden="true" />
                              Starts at {periodTimeLock.startLabel || slot.time}
                            </span>
                          ) : slotStatus === 'submitted' || slotStatus === 'substituted-marked' ? (
                            <span
                              className={cn(
                                'inline-flex items-center gap-1 text-[11px] font-semibold',
                                isExpanded ? 'text-white' : 'text-emerald-600 dark:text-emerald-400',
                              )}
                            >
                              <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
                              {slotStatus === 'substituted-marked' ? 'Marked (Sub)' : 'Marked'}
                            </span>
                          ) : slotStatus === 'substituted' ? (
                            <span
                              className={cn(
                                'inline-flex items-center gap-1 text-[11px] font-semibold',
                                isExpanded ? 'text-white' : 'text-sky-600 dark:text-sky-400',
                              )}
                            >
                              <UserCheck className="size-3.5 shrink-0" aria-hidden="true" />
                              {slot.isSubstituteSlot
                                ? 'Assigned Sub'
                                : `Sub: ${slot.substitutedToUsthad?.usthadName || 'Assigned'}`}
                            </span>
                          ) : slotStatus === 'not-held' || slotStatus === 'not-held-leave' ? (
                            <span
                              className={cn(
                                'inline-flex items-center gap-1 text-[11px] font-semibold',
                                isExpanded ? 'text-white' : 'text-red-600 dark:text-red-400',
                              )}
                            >
                              <Ban className="size-3.5 shrink-0" aria-hidden="true" />
                              {slotStatus === 'not-held-leave'
                                ? slotRegisteredLeave?.canUnlockSameDayReturn
                                  ? 'Not Held · Tap to Unlock'
                                  : 'Not Held · Usthad On Leave'
                                : 'Not Held'}
                            </span>
                          ) : (
                            <span
                              className={cn(
                                'inline-flex items-center gap-1 text-[11px] font-medium',
                                isExpanded ? 'text-white/85' : 'text-amber-600 dark:text-amber-400',
                              )}
                            >
                              <Clock className="size-3 shrink-0" aria-hidden="true" />
                              Pending
                            </span>
                          )}
                        </div>
                        <p
                          dir={isArabicSubject ? 'rtl' : 'ltr'}
                          className={cn(
                            'mt-1 line-clamp-1 text-left font-bold',
                            isArabicSubject ? 'font-arabic text-base' : 'text-sm',
                          )}
                        >
                          {normalizeArabicTimetableText(slot.subject) || slot.subject}
                        </p>
                        {slot.isSubstituteSlot && slot.assignedBy && (
                          <p
                            className={cn(
                              'mt-0.5 text-[11px]',
                              isExpanded ? 'text-white/85' : 'text-muted-foreground',
                            )}
                          >
                            Substitute duty · Assigned by {slot.assignedBy}
                          </p>
                        )}
                      </div>
                      {isFuturePeriodLocked ? (
                        <Lock
                          className="size-4 shrink-0 text-muted-foreground"
                          aria-hidden="true"
                        />
                      ) : (
                        <ChevronDown
                          className={cn(
                            'size-5 shrink-0 transition-transform duration-150',
                            isExpanded ? 'rotate-180 text-white' : 'text-muted-foreground',
                          )}
                          aria-hidden="true"
                        />
                      )}
                    </button>

                    {isExpanded && !slot.isSubstituteSlot && availableSubstituteUsthads.length > 0 && (
                      <div className="mt-2 rounded-2xl bg-card p-3 sm:p-3.5">
                        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                          <div className="min-w-0">
                            <p className="text-[11px] font-bold tracking-wider text-[#0077CC] uppercase dark:text-[#0095F6]">
                              Substitute Usthad ({periodAttendanceDate})
                            </p>
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              {slot.substitutedToUsthad
                                ? `Assigned to ${slot.substitutedToUsthad.usthadName} — appears in their My Periods & 30s alarm.`
                                : `Assign a substitute for ${usthad.shortName}'s period.`}
                            </p>
                          </div>
                          <div className="flex min-w-0 flex-wrap items-center gap-2">
                            <ThemeSelect
                              aria-label="Select Substitute Usthad"
                              value={draftSubId}
                              onChange={(e) =>
                                setSubstituteDraftBySlotKey((prev) => ({
                                  ...prev,
                                  [slotKey]: e.target.value,
                                }))
                              }
                              className="h-9 w-full rounded-xl bg-background px-3 text-xs font-medium text-foreground ring-1 ring-border sm:w-auto sm:min-w-[170px]"
                            >
                              {availableSubstituteUsthads.map((u) => (
                                <option key={u.id} value={u.id}>
                                  {u.name}
                                </option>
                              ))}
                            </ThemeSelect>
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => handleAssignSubstituteForPeriod(slot, draftSubId)}
                              className="h-9 rounded-xl px-3.5 text-xs font-semibold"
                            >
                              {slot.substitutedToUsthad ? 'Update Substitute' : 'Assign Substitute'}
                            </Button>
                            {slot.substitutedToUsthad && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => handleCancelSubstituteForPeriod(slot)}
                                className="h-9 rounded-xl px-3 text-xs font-semibold"
                              >
                                Cancel
                              </Button>
                            )}
                          </div>
                        </div>
                      </div>
                    )}

                    {isExpanded && slotClassLeader ? (
                      <div className="mt-2">
                        <ClassLeaderAttendanceCard
                          key={`${usthad.id}_${slot.className}_p${slot.periodIndex}`}
                          leader={slotClassLeader}
                          leaderId={actorStaffId}
                          eyebrowLabel={
                            slot.isSubstituteSlot
                              ? `Class ${slot.className} · ${slot.periodLabel} · Substitute`
                              : `Class ${slot.className} · ${slot.periodLabel}`
                          }
                          submittedByNameOverride={actorShortName}
                          highlightLeaderBadge={false}
                          actorRoleLabel={actorRoleLabel}
                          controlledDate={clampAttendanceDateToToday(periodAttendanceDate)}
                          onControlledDateChange={(d) =>
                            setPeriodAttendanceDate(clampAttendanceDateToToday(d))
                          }
                          controlledPeriodIndex={slot.periodIndex}
                          inlineFocusedMode
                          onAttendanceSubmitted={(msg) => {
                            setPeriodSubmittedToast(msg)
                            setExpandedPeriodKey(null)
                            window.setTimeout(() => setPeriodSubmittedToast(null), 5000)
                          }}
                        />
                      </div>
                    ) : null}
                  </div>
                )
              })}
            </div>
          )
        })()
      )}
    </div>
  )
}
