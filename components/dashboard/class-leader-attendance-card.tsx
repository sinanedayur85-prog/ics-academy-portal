'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  Ban,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Coffee,
  FileText,
  History,
  Lock,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  Trash2,
  Unlock,
  UserCheck,
  UserMinus,
  UserX,
  Users,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CalendarDatePicker } from '@/components/ui/calendar-time-pickers'
import { ConfirmActionDialog } from '@/components/ui/confirm-action-dialog'
import { Input } from '@/components/ui/input'
import {
  ABSENT_REASONS,
  ATTENDANCE_LEAVE_REASONS,
  CLASS_USTHADS,
  LEAVE_OTHER_OPTION,
  LEAVE_RECORDS_UPDATED_EVENT,
  NOT_HELD_REASONS,
  OFFICIAL_CLASS_USTHADS,
  USTHAD_LEAVE_RECORDS_UPDATED_EVENT,
  clampAttendanceDateToToday,
  deletePeriodAttendanceSubmission,
  doesUsthadMatchTeacherName,
  ensureStudentLeavesRtdbSync,
  ensureUsthadLeavesRtdbSync,
  getActiveSemester,
  getAttendanceDayHolidayStatus,
  getAttendancePeriodTimeLockStatus,
  getCanonicalUsthadId,
  getClassLeadersForClass,
  getClassSemesterTimetable,
  getLocalTodayIsoDate,
  getOfficialHolidayForPeriod,
  getUsthadRegisteredLeaveForPeriod,
  isNonTeachingTimetableSlot,
  loadActiveOnLeaveStudentsForClass,
  loadCustomNotices,
  loadPeriodAttendanceSubmissions,
  normalizeArabicTimetableText,
  savePeriodAttendanceSubmissions,
  students,
  type ClassUsthad,
  type Notice,
  type PeriodAttendanceStatus,
  type PeriodAttendanceSubmission,
  type PeriodSessionStatus,
  type Student,
} from '@/components/dashboard/data'
import { Panel } from '@/components/dashboard/panel'
import { ParentReportModal } from '@/components/dashboard/parent-report-modal'
import { cn } from '@/lib/utils'

const STAFF_ATTENDANCE_ROLES = new Set<string>([
  'Usthad',
  'Substitute Usthad',
  'Class Usthad',
  'Principal',
])

function isStaffActorId(id?: string): boolean {
  const upper = String(id || '').trim().toUpperCase()
  return (
    upper.startsWith('UST') ||
    upper.startsWith('ADM') ||
    upper.startsWith('PRINCIPAL')
  )
}

function isSubmissionRecordedByStaff(sub?: PeriodAttendanceSubmission): boolean {
  if (!sub) return false
  if (sub.submittedByRole && STAFF_ATTENDANCE_ROLES.has(sub.submittedByRole)) return true
  if (sub.lastEditedByRole && STAFF_ATTENDANCE_ROLES.has(sub.lastEditedByRole)) return true
  if (isStaffActorId(sub.submittedByLeaderId) || isStaffActorId(sub.lastEditedById)) return true
  return false
}

function getTodayDateString(): string {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

type ClassLeaderAttendanceCardProps = {
  leader: Student
  leaderId: string
  eyebrowLabel?: string
  submittedByNameOverride?: string
  highlightLeaderBadge?: boolean
  actorRoleLabel?: 'Class Leader' | 'Usthad' | 'Substitute Usthad' | 'Class Usthad' | 'Principal'
  restrictedUsthad?: ClassUsthad
  controlledDate?: string
  onControlledDateChange?: (date: string) => void
  controlledPeriodIndex?: number
  onControlledPeriodIndexChange?: (periodIndex: number) => void
  inlineFocusedMode?: boolean
  initialAction?: 'mark' | 'not_held' | null
  actionNonce?: number
  initialExpandedPeriodIndex?: number | null
  onAttendanceSubmitted?: (summaryMessage: string) => void
  onRequestStudentLeaveRegistration?: (student: Student, periodIndex: number) => void
}

export function ClassLeaderAttendanceCard({
  leader,
  leaderId,
  eyebrowLabel,
  submittedByNameOverride,
  highlightLeaderBadge = true,
  actorRoleLabel,
  restrictedUsthad,
  controlledDate,
  onControlledDateChange,
  controlledPeriodIndex,
  onControlledPeriodIndexChange,
  inlineFocusedMode = false,
  initialAction = null,
  actionNonce = 0,
  initialExpandedPeriodIndex = null,
  onAttendanceSubmitted,
  onRequestStudentLeaveRegistration,
}: ClassLeaderAttendanceCardProps) {
  const [internalDate, setInternalDate] = useState<string>(getTodayDateString)
  const [attendanceTimeTick, setAttendanceTimeTick] = useState<number>(0)
  useEffect(() => {
    const id = window.setInterval(() => setAttendanceTimeTick((t) => t + 1), 30_000)
    return () => window.clearInterval(id)
  }, [])
  const todayIso = useMemo(() => getLocalTodayIsoDate(), [attendanceTimeTick])
  const selectedDate = clampAttendanceDateToToday(controlledDate ?? internalDate)
  const setSelectedDate = (nextDate: string) => {
    const clean = clampAttendanceDateToToday(nextDate || getTodayDateString())
    setInternalDate(clean)
    onControlledDateChange?.(clean)
  }

  const [internalPeriodIndex, setInternalPeriodIndex] = useState<number>(1)
  const selectedPeriodIndex = controlledPeriodIndex ?? internalPeriodIndex
  const setSelectedPeriodIndex = (nextIdx: number) => {
    setInternalPeriodIndex(nextIdx)
    onControlledPeriodIndexChange?.(nextIdx)
  }

  const [searchQuery, setSearchQuery] = useState<string>('')
  const [submissions, setSubmissions] = useState<Record<string, PeriodAttendanceSubmission>>({})
  const [draftRecords, setDraftRecords] = useState<Record<string, PeriodAttendanceStatus>>({})
  const [draftReasons, setDraftReasons] = useState<Record<string, string>>({})
  const [draftSessionStatus, setDraftSessionStatus] = useState<PeriodSessionStatus>('conducted')
  const [draftNotHeldReason, setDraftNotHeldReason] = useState<string>(NOT_HELD_REASONS[0])
  const [draftNotHeldCustomReason, setDraftNotHeldCustomReason] = useState<string>('')
  const resolvedNotHeldReason =
    draftNotHeldReason === LEAVE_OTHER_OPTION
      ? draftNotHeldCustomReason.trim()
      : draftNotHeldReason
  const [draftSubstituteUsthadId, setDraftSubstituteUsthadId] = useState<string>(
    () => CLASS_USTHADS[0]?.id ?? 'usthad-14',
  )
  const [onLeaveStudentsMap, setOnLeaveStudentsMap] = useState<
    Record<
      string,
      { reason: string; sinceDate: string; sinceTime: string; recordedByName?: string }
    >
  >({})
  const onLeaveStudentIds = useMemo(
    () => new Set<string>(Object.keys(onLeaveStudentsMap)),
    [onLeaveStudentsMap],
  )
  const [customNotices, setCustomNotices] = useState<Notice[]>(() => loadCustomNotices())
  const [justSubmittedMessage, setJustSubmittedMessage] = useState<string | null>(null)
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState<boolean>(false)
  const [confirmResetOpen, setConfirmResetOpen] = useState<boolean>(false)
  const [openReasonStudentId, setOpenReasonStudentId] = useState<string | null>(null)
  const [otherReasonStudentId, setOtherReasonStudentId] = useState<string | null>(null)
  const [otherReasonDraftByStudent, setOtherReasonDraftByStudent] = useState<
    Record<string, string>
  >({})
  const [expandedPeriodIndex, setExpandedPeriodIndex] = useState<number | null>(
    () => initialExpandedPeriodIndex,
  )
  const [notHeldReasonOpen, setNotHeldReasonOpen] = useState<boolean>(false)
  const [unlockedSameDayLeaveKeys, setUnlockedSameDayLeaveKeys] = useState<
    Record<string, boolean>
  >({})
  const [reportStudent, setReportStudent] = useState<Student | null>(null)
  const [configVersion, setConfigVersion] = useState(0)
  const lastDraftInitKeyRef = useRef<string>('')
  const lastDraftSavedSigRef = useRef<string>('')

  // Collapse open accordion period cleanly when switching class or date (unless restoring an exact period)
  useEffect(() => {
    if (initialExpandedPeriodIndex && initialExpandedPeriodIndex > 0) {
      setExpandedPeriodIndex(initialExpandedPeriodIndex)
      setSelectedPeriodIndex(initialExpandedPeriodIndex)
    } else {
      setExpandedPeriodIndex(null)
    }
    setNotHeldReasonOpen(false)
    setOpenReasonStudentId(null)
    setOtherReasonStudentId(null)
  }, [leader.className, selectedDate, initialExpandedPeriodIndex])

  const effectiveRoleLabel =
    actorRoleLabel ?? (highlightLeaderBadge ? 'Class Leader' : 'Usthad')
  const isStaffViewer =
    effectiveRoleLabel === 'Usthad' ||
    effectiveRoleLabel === 'Substitute Usthad' ||
    effectiveRoleLabel === 'Class Usthad' ||
    effectiveRoleLabel === 'Principal'

  const classStudents = useMemo(
    () => students.filter((s) => s.className === leader.className),
    [leader.className, configVersion],
  )

  const classLeaders = useMemo(
    () => getClassLeadersForClass(leader.className),
    [leader.className, configVersion],
  )

  const activeSemester = getActiveSemester()
  const timetable = useMemo(
    () => getClassSemesterTimetable(leader),
    [leader, configVersion],
  )
  const semesterSubjects =
    activeSemester === 1 ? timetable.semester1 : timetable.semester2

  const periods = useMemo(
    () =>
      timetable.periods.map((period, idx) => {
        const slot = semesterSubjects[idx] ?? {
          subject: 'General Study',
          teacher: 'Usthad',
        }
        return {
          index: idx + 1,
          label: period.label,
          time: period.time,
          subject: slot.subject,
          teacher: slot.teacher,
          isNonTeaching: isNonTeachingTimetableSlot(slot),
        }
      }),
    [timetable.periods, semesterSubjects],
  )

  // When restrictedUsthad is passed and class changes, auto-select the Usthad's first scheduled period in this class
  useEffect(() => {
    if (!restrictedUsthad) return
    const currentSlot = periods.find((p) => p.index === selectedPeriodIndex)
    const currentSubKey = `${selectedDate}__${leader.className}__${selectedPeriodIndex}`
    const currentSub = submissions[currentSubKey]
    const isAssignedSubstituteForCurrent = Boolean(
      currentSub?.sessionStatus === 'substituted' &&
        currentSub.substituteUsthad?.usthadId &&
        getCanonicalUsthadId(currentSub.substituteUsthad.usthadId) ===
          getCanonicalUsthadId(restrictedUsthad.id),
    )
    if (
      currentSlot &&
      !currentSlot.isNonTeaching &&
      (doesUsthadMatchTeacherName(restrictedUsthad, currentSlot.teacher) ||
        isAssignedSubstituteForCurrent)
    ) {
      return
    }
    const firstOwned = periods.find(
      (p) => !p.isNonTeaching && doesUsthadMatchTeacherName(restrictedUsthad, p.teacher),
    )
    if (firstOwned) {
      setInternalPeriodIndex(firstOwned.index)
      onControlledPeriodIndexChange?.(firstOwned.index)
    }
  }, [leader.className, restrictedUsthad, periods, selectedDate, selectedPeriodIndex, submissions, onControlledPeriodIndexChange])

  const activePeriod =
    periods.find((p) => p.index === selectedPeriodIndex) ?? periods[0]

  const isActivePeriodNonTeaching = Boolean(activePeriod?.isNonTeaching)
  const teachingPeriodsCount = useMemo(
    () => periods.filter((p) => !p.isNonTeaching).length,
    [periods],
  )

  const currentSubmissionKey = `${selectedDate}__${leader.className}__${activePeriod.index}`
  const existingSubmission = submissions[currentSubmissionKey]

  const isAssignedSubstituteForActivePeriod = useMemo(() => {
    if (!restrictedUsthad || !existingSubmission) return false
    if (existingSubmission.sessionStatus !== 'substituted') return false
    if (!existingSubmission.substituteUsthad?.usthadId) return false
    return (
      getCanonicalUsthadId(existingSubmission.substituteUsthad.usthadId) ===
      getCanonicalUsthadId(restrictedUsthad.id)
    )
  }, [restrictedUsthad, existingSubmission])

  const isPeriodLockedForUsthad = useMemo(() => {
    if (isActivePeriodNonTeaching) return true
    if (!restrictedUsthad) return false
    if (isAssignedSubstituteForActivePeriod) return false
    return !doesUsthadMatchTeacherName(restrictedUsthad, activePeriod.teacher)
  }, [
    isActivePeriodNonTeaching,
    restrictedUsthad,
    isAssignedSubstituteForActivePeriod,
    activePeriod.teacher,
  ])

  const dayHolidayStatus = useMemo(() => {
    const base = getAttendanceDayHolidayStatus(selectedDate, leader.className, customNotices)
    if (base.isHoliday) return base
    const teachSlots = periods.filter((p) => !p.isNonTeaching)
    if (teachSlots.length > 0) {
      const matchedPeriods = teachSlots.map((p) =>
        getOfficialHolidayForPeriod(leader.className, selectedDate, p.time, customNotices),
      )
      if (matchedPeriods.every(Boolean)) {
        const firstMatch = matchedPeriods[0]!
        return {
          ...base,
          isHoliday: true,
          kind:
            firstMatch.deductionScope === 'working-days'
              ? ('class-leave' as const)
              : ('official-leave' as const),
          title: firstMatch.title || 'Official Academy Leave',
          subtitle:
            firstMatch.notice.body ||
            (firstMatch.deductionScope === 'working-days'
              ? `Working-Days leave announced for ${leader.className} (campus open, no regular classes). Attendance marking is locked.`
              : `Official holiday announced for ${leader.className}. Attendance marking is locked during this holiday period.`),
          scheduleLabel: firstMatch.scheduleLabel,
          notice: firstMatch.notice,
        }
      }
    }
    return base
  }, [selectedDate, leader.className, customNotices, periods])

  const activePeriodOfficialHoliday = useMemo(
    () =>
      getOfficialHolidayForPeriod(
        leader.className,
        selectedDate,
        activePeriod.time,
        customNotices,
      ),
    [leader.className, selectedDate, activePeriod.time, customNotices],
  )

  const isLockedByUsthadForLeader = useMemo(
    () => !isStaffViewer && isSubmissionRecordedByStaff(existingSubmission),
    [isStaffViewer, existingSubmission],
  )

  const activePeriodTimeLock = useMemo(
    () => getAttendancePeriodTimeLockStatus(selectedDate, activePeriod.time),
    [selectedDate, activePeriod.time, attendanceTimeTick],
  )

  const isEditingLocked =
    isPeriodLockedForUsthad ||
    isLockedByUsthadForLeader ||
    dayHolidayStatus.isHoliday ||
    Boolean(activePeriodOfficialHoliday) ||
    activePeriodTimeLock.isLocked

  const activePeriodUsthadLeave = useMemo(
    () =>
      getUsthadRegisteredLeaveForPeriod(
        activePeriod.teacher,
        selectedDate,
        activePeriod.time,
      ),
    [activePeriod.teacher, activePeriod.time, selectedDate, configVersion],
  )

  const isExistingActivePeriodConducted = Boolean(
    existingSubmission &&
      existingSubmission.sessionStatus !== 'not-held' &&
      existingSubmission.sessionStatus !== 'substituted' &&
      Object.keys(existingSubmission.records ?? {}).length > 0,
  )

  const canUnlockActivePeriodLeave = Boolean(
    isStaffViewer &&
      !isEditingLocked &&
      activePeriodUsthadLeave?.canUnlockSameDayReturn &&
      !isAssignedSubstituteForActivePeriod &&
      !isExistingActivePeriodConducted &&
      existingSubmission?.sessionStatus !== 'substituted' &&
      draftSessionStatus !== 'substituted',
  )

  const isActivePeriodSameDayUnlocked = Boolean(
    canUnlockActivePeriodLeave && unlockedSameDayLeaveKeys[currentSubmissionKey],
  )

  const isAutoNotHeldByUsthadLeave = Boolean(
    activePeriodUsthadLeave &&
      !isAssignedSubstituteForActivePeriod &&
      !isExistingActivePeriodConducted &&
      !isActivePeriodSameDayUnlocked &&
      existingSubmission?.sessionStatus !== 'substituted' &&
      draftSessionStatus !== 'substituted',
  )

  function handleUnlockSameDayLeavePeriod() {
    if (!canUnlockActivePeriodLeave) return
    setUnlockedSameDayLeaveKeys((prev) => ({
      ...prev,
      [currentSubmissionKey]: true,
    }))
    setDraftSessionStatus('conducted')
    setNotHeldReasonOpen(false)
    setJustSubmittedMessage(null)
  }

  function handleRelockSameDayLeavePeriod() {
    setUnlockedSameDayLeaveKeys((prev) => {
      if (!prev[currentSubmissionKey]) return prev
      const next = { ...prev }
      delete next[currentSubmissionKey]
      return next
    })
    setNotHeldReasonOpen(false)
    setJustSubmittedMessage(null)
  }

  useEffect(() => {
    ensureStudentLeavesRtdbSync()
    ensureUsthadLeavesRtdbSync()
    function syncAll() {
      setSubmissions(loadPeriodAttendanceSubmissions())
      setOnLeaveStudentsMap(loadActiveOnLeaveStudentsForClass(leader.className, selectedDate))
      setCustomNotices(loadCustomNotices())
      setConfigVersion((v) => v + 1)
    }
    syncAll()
    window.addEventListener('ics-period-attendance-updated', syncAll)
    window.addEventListener('ics-academy-config-updated', syncAll)
    window.addEventListener(LEAVE_RECORDS_UPDATED_EVENT, syncAll)
    window.addEventListener(USTHAD_LEAVE_RECORDS_UPDATED_EVENT, syncAll)
    window.addEventListener('ics-notices-updated', syncAll)
    window.addEventListener('storage', syncAll)
    return () => {
      window.removeEventListener('ics-period-attendance-updated', syncAll)
      window.removeEventListener('ics-academy-config-updated', syncAll)
      window.removeEventListener(LEAVE_RECORDS_UPDATED_EVENT, syncAll)
      window.removeEventListener(USTHAD_LEAVE_RECORDS_UPDATED_EVENT, syncAll)
      window.removeEventListener('ics-notices-updated', syncAll)
      window.removeEventListener('storage', syncAll)
    }
  }, [leader.className, selectedDate])

  useEffect(() => {
    const saved = submissions[currentSubmissionKey]
    const savedSig = saved
      ? `${saved.submittedAt ?? ''}|${saved.sessionStatus ?? ''}|${JSON.stringify(saved.records ?? {})}|${JSON.stringify(saved.reasons ?? {})}`
      : '__unsaved__'
    const isSameKeyAndSavedState =
      lastDraftInitKeyRef.current === currentSubmissionKey &&
      lastDraftSavedSigRef.current === savedSig

    if (isSameKeyAndSavedState) {
      // Preserve unsaved Absent/Present drafts when only onLeaveStudentsMap updates
      // (for example, returning after registering a student's leave).
      setDraftRecords((prev) => {
        let changed = false
        const next = { ...prev }
        for (const student of classStudents) {
          if (onLeaveStudentIds.has(student.id)) {
            if (next[student.id] !== 'leave') {
              next[student.id] = 'leave'
              changed = true
            }
          } else if (!(student.id in next)) {
            next[student.id] = saved?.records?.[student.id] ?? 'present'
            changed = true
          }
        }
        return changed ? next : prev
      })
      setDraftReasons((prev) => {
        let changed = false
        const next = { ...prev }
        for (const student of classStudents) {
          if (onLeaveStudentIds.has(student.id)) {
            const leaveReason =
              onLeaveStudentsMap[student.id]?.reason ||
              saved?.reasons?.[student.id] ||
              ATTENDANCE_LEAVE_REASONS[0]
            if (next[student.id] !== leaveReason) {
              next[student.id] = leaveReason
              changed = true
            }
          }
        }
        return changed ? next : prev
      })
      return
    }

    lastDraftInitKeyRef.current = currentSubmissionKey
    lastDraftSavedSigRef.current = savedSig

    const statusFromSaved: PeriodSessionStatus = saved?.sessionStatus ?? 'conducted'
    setDraftSessionStatus(statusFromSaved)
    const savedNotHeld = saved?.notHeldReason?.trim()
    if (savedNotHeld && !(NOT_HELD_REASONS as readonly string[]).includes(savedNotHeld)) {
      setDraftNotHeldReason(LEAVE_OTHER_OPTION)
      setDraftNotHeldCustomReason(savedNotHeld)
    } else {
      setDraftNotHeldReason(savedNotHeld || NOT_HELD_REASONS[0])
      setDraftNotHeldCustomReason('')
    }
    if (saved?.substituteUsthad?.usthadId) {
      setDraftSubstituteUsthadId(saved.substituteUsthad.usthadId)
    } else {
      const otherUsthad =
        CLASS_USTHADS.find((u) => u.className !== leader.className) ?? CLASS_USTHADS[0]
      if (otherUsthad) setDraftSubstituteUsthadId(otherUsthad.id)
    }

    // Check if we have a pending round-trip draft saved right before jumping to Leave Registration
    let pendingRoundTripDraft: {
      records?: Record<string, PeriodAttendanceStatus>
      reasons?: Record<string, string>
    } | null = null
    try {
      const rawPending = window.sessionStorage.getItem(
        `ics_att_leave_jump_draft_${currentSubmissionKey}`,
      )
      if (rawPending) {
        pendingRoundTripDraft = JSON.parse(rawPending) as {
          records?: Record<string, PeriodAttendanceStatus>
          reasons?: Record<string, string>
        }
        window.sessionStorage.removeItem(
          `ics_att_leave_jump_draft_${currentSubmissionKey}`,
        )
      }
    } catch {
      pendingRoundTripDraft = null
    }

    if (pendingRoundTripDraft?.records) {
      const nextDraft: Record<string, PeriodAttendanceStatus> = {}
      const nextReasons: Record<string, string> = {}
      for (const student of classStudents) {
        if (onLeaveStudentIds.has(student.id)) {
          nextDraft[student.id] = 'leave'
          nextReasons[student.id] =
            onLeaveStudentsMap[student.id]?.reason || ATTENDANCE_LEAVE_REASONS[0]
          continue
        }
        const restored = pendingRoundTripDraft.records[student.id] ?? 'present'
        nextDraft[student.id] = restored
        if (restored === 'absent' || restored === 'leave') {
          nextReasons[student.id] =
            pendingRoundTripDraft.reasons?.[student.id] ??
            (restored === 'absent' ? ABSENT_REASONS[0] : ATTENDANCE_LEAVE_REASONS[0])
        }
      }
      setDraftRecords(nextDraft)
      setDraftReasons(nextReasons)
    } else if (saved && saved.records && Object.keys(saved.records).length > 0) {
      const nextDraft: Record<string, PeriodAttendanceStatus> = {}
      const nextReasons: Record<string, string> = {}
      for (const student of classStudents) {
        if (onLeaveStudentIds.has(student.id)) {
          nextDraft[student.id] = 'leave'
          nextReasons[student.id] =
            onLeaveStudentsMap[student.id]?.reason ||
            saved.reasons?.[student.id] ||
            ATTENDANCE_LEAVE_REASONS[0]
          continue
        }
        const stStatus = saved.records[student.id] ?? 'present'
        nextDraft[student.id] = stStatus
        if (stStatus === 'absent') {
          nextReasons[student.id] = saved.reasons?.[student.id] ?? ABSENT_REASONS[0]
        } else if (stStatus === 'leave') {
          nextReasons[student.id] = saved.reasons?.[student.id] ?? ATTENDANCE_LEAVE_REASONS[0]
        }
      }
      setDraftRecords(nextDraft)
      setDraftReasons(nextReasons)
    } else {
      const nextDraft: Record<string, PeriodAttendanceStatus> = {}
      const nextReasons: Record<string, string> = {}
      for (const student of classStudents) {
        const isLeave = onLeaveStudentIds.has(student.id)
        nextDraft[student.id] = isLeave ? 'leave' : 'present'
        if (isLeave) {
          nextReasons[student.id] =
            onLeaveStudentsMap[student.id]?.reason || ATTENDANCE_LEAVE_REASONS[0]
        }
      }
      setDraftRecords(nextDraft)
      setDraftReasons(nextReasons)
    }
    setJustSubmittedMessage(null)
    setConfirmDeleteOpen(false)
  }, [
    currentSubmissionKey,
    submissions,
    classStudents,
    onLeaveStudentIds,
    onLeaveStudentsMap,
    leader.className,
  ])

  // Apply deep-link action ('not_held' from Arabic 5 PM 'لا' button or 'mark' from 'نعم')
  useEffect(() => {
    if (!initialAction || isEditingLocked) return
    if (initialAction === 'not_held') {
      setDraftSessionStatus('not-held')
      setNotHeldReasonOpen(true)
      window.setTimeout(() => {
        const btn = document.getElementById(
          `confirm-not-held-btn-${leader.className}-${activePeriod.index}`,
        )
        if (btn) {
          btn.scrollIntoView({ behavior: 'smooth', block: 'center' })
          btn.focus()
        }
      }, 220)
    } else if (initialAction === 'mark') {
      if (!isAutoNotHeldByUsthadLeave) {
        setDraftSessionStatus('conducted')
        setNotHeldReasonOpen(false)
      }
    }
  }, [initialAction, actionNonce, isEditingLocked, isAutoNotHeldByUsthadLeave, leader.className, activePeriod.index])

  const isSessionNotHeld = draftSessionStatus === 'not-held' || isAutoNotHeldByUsthadLeave
  const isSessionSubstituted = draftSessionStatus === 'substituted'

  const selectedSubstituteUsthad = useMemo(
    () =>
      OFFICIAL_CLASS_USTHADS.find((u) => u.id === draftSubstituteUsthadId) ??
      CLASS_USTHADS.find((u) => u.id === draftSubstituteUsthadId) ??
      CLASS_USTHADS[0],
    [draftSubstituteUsthadId],
  )

  const hasUnsavedChanges = useMemo(() => {
    if (!existingSubmission) return true
    const savedSessionStatus: PeriodSessionStatus =
      existingSubmission.sessionStatus ?? 'conducted'
    if (draftSessionStatus !== savedSessionStatus) return true

    if (draftSessionStatus === 'not-held') {
      const savedReason = existingSubmission.notHeldReason ?? NOT_HELD_REASONS[0]
      return resolvedNotHeldReason !== savedReason
    }

    if (draftSessionStatus === 'substituted') {
      const savedReason = existingSubmission.notHeldReason ?? NOT_HELD_REASONS[0]
      if (resolvedNotHeldReason !== savedReason) return true
      const savedSubId = getCanonicalUsthadId(existingSubmission.substituteUsthad?.usthadId ?? '')
      if (getCanonicalUsthadId(selectedSubstituteUsthad?.id ?? '') !== savedSubId) return true
    }

    if (Object.keys(existingSubmission.records ?? {}).length === 0) return true

    for (const student of classStudents) {
      const curStatus = draftRecords[student.id] ?? 'present'
      const savedStatus = existingSubmission.records?.[student.id] ?? 'present'
      if (curStatus !== savedStatus) return true
      if (curStatus === 'absent') {
        const curReason = draftReasons[student.id] ?? ABSENT_REASONS[0]
        const savedReason = existingSubmission.reasons?.[student.id] ?? ABSENT_REASONS[0]
        if (curReason !== savedReason) return true
      } else if (curStatus === 'leave') {
        const curReason = draftReasons[student.id] ?? ATTENDANCE_LEAVE_REASONS[0]
        const savedReason =
          existingSubmission.reasons?.[student.id] ?? ATTENDANCE_LEAVE_REASONS[0]
        if (curReason !== savedReason) return true
      }
    }

    return false
  }, [
    existingSubmission,
    draftSessionStatus,
    resolvedNotHeldReason,
    selectedSubstituteUsthad,
    classStudents,
    draftRecords,
    draftReasons,
  ])

  const isAllDefaultPresent = useMemo(() => {
    if (isSessionNotHeld) return false
    return classStudents.every((s) => {
      const expected = onLeaveStudentIds.has(s.id) ? 'leave' : 'present'
      return (draftRecords[s.id] ?? 'present') === expected
    })
  }, [isSessionNotHeld, classStudents, onLeaveStudentIds, draftRecords])

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return classStudents
    return classStudents.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        ((isStaffViewer || s.id === leader.id) &&
          s.admissionNo.toLowerCase().includes(q)),
    )
  }, [classStudents, searchQuery, isStaffViewer, leader.id])

  const summaryCounts = useMemo(() => {
    if (isSessionNotHeld) {
      return {
        total: classStudents.length,
        present: 0,
        absent: 0,
        leave: 0,
      }
    }
    let present = 0
    let absent = 0
    let leave = 0
    for (const student of classStudents) {
      const status = draftRecords[student.id] ?? 'present'
      if (status === 'present') present += 1
      else if (status === 'absent') absent += 1
      else leave += 1
    }
    return {
      total: classStudents.length,
      present,
      absent,
      leave,
    }
  }, [classStudents, draftRecords, isSessionNotHeld])

  const periodStatusCountsForDate = useMemo(() => {
    void configVersion
    let conducted = 0
    let notHeld = 0
    let substituted = 0
    let officialLeave = 0
    for (const p of periods) {
      if (p.isNonTeaching) continue
      if (getOfficialHolidayForPeriod(leader.className, selectedDate, p.time, customNotices)) {
        officialLeave += 1
        continue
      }
      const sub = submissions[`${selectedDate}__${leader.className}__${p.index}`]
      const hasConducted = Boolean(
        sub &&
          sub.sessionStatus !== 'not-held' &&
          sub.sessionStatus !== 'substituted' &&
          Object.keys(sub.records ?? {}).length > 0,
      )
      const isSubstituted = Boolean(sub?.sessionStatus === 'substituted' || sub?.substituteUsthad)
      const periodUsthadLeave =
        !isSubstituted && !hasConducted
          ? getUsthadRegisteredLeaveForPeriod(p.teacher, selectedDate, p.time)
          : null

      if (isSubstituted) {
        substituted += 1
      } else if (periodUsthadLeave || sub?.sessionStatus === 'not-held') {
        notHeld += 1
      } else if (sub) {
        conducted += 1
      }
    }
    return {
      totalSubmitted: conducted + notHeld + substituted + officialLeave,
      conducted,
      notHeld,
      substituted,
      officialLeave,
    }
  }, [periods, submissions, selectedDate, leader.className, customNotices, configVersion])

  function handleStatusChange(studentId: string, status: PeriodAttendanceStatus) {
    if (isSessionNotHeld || isEditingLocked || onLeaveStudentIds.has(studentId)) return
    setDraftRecords((prev) => ({
      ...prev,
      [studentId]: status,
    }))
    setDraftReasons((prev) => {
      const next = { ...prev }
      if (status === 'absent') {
        const existingReason = (next[studentId] ?? '').trim()
        if (!existingReason || ATTENDANCE_LEAVE_REASONS.includes(existingReason)) {
          next[studentId] = ABSENT_REASONS[0]
        }
      } else if (status === 'leave') {
        if (!ATTENDANCE_LEAVE_REASONS.includes(next[studentId] ?? '')) {
          next[studentId] = ATTENDANCE_LEAVE_REASONS[0]
        }
      } else {
        delete next[studentId]
      }
      return next
    })
    if (status === 'absent' || status === 'leave') {
      setOpenReasonStudentId(studentId)
      if (otherReasonStudentId && otherReasonStudentId !== studentId) {
        setOtherReasonStudentId(null)
      }
    } else {
      if (openReasonStudentId === studentId) setOpenReasonStudentId(null)
      if (otherReasonStudentId === studentId) setOtherReasonStudentId(null)
    }
    setJustSubmittedMessage(null)
  }

  function handleReasonChange(studentId: string, reason: string) {
    if (isSessionNotHeld || isEditingLocked || onLeaveStudentIds.has(studentId)) return
    setDraftReasons((prev) => ({
      ...prev,
      [studentId]: reason,
    }))
    setJustSubmittedMessage(null)
  }

  function handleMarkAllPresent() {
    if (isSessionNotHeld || isEditingLocked) return
    const next: Record<string, PeriodAttendanceStatus> = {}
    const nextReasons: Record<string, string> = {}
    for (const student of classStudents) {
      const isLeave = onLeaveStudentIds.has(student.id)
      next[student.id] = isLeave ? 'leave' : 'present'
      if (isLeave) {
        nextReasons[student.id] =
          onLeaveStudentsMap[student.id]?.reason || ATTENDANCE_LEAVE_REASONS[0]
      }
    }
    setDraftRecords(next)
    setDraftReasons(nextReasons)
    setJustSubmittedMessage(null)
  }

  function handleResetPeriod() {
    if (isEditingLocked) return
    if (existingSubmission && Object.keys(existingSubmission.records ?? {}).length > 0) {
      const next: Record<string, PeriodAttendanceStatus> = { ...existingSubmission.records }
      const nextReasons: Record<string, string> = { ...(existingSubmission.reasons ?? {}) }
      for (const student of classStudents) {
        if (onLeaveStudentIds.has(student.id)) {
          next[student.id] = 'leave'
          nextReasons[student.id] =
            onLeaveStudentsMap[student.id]?.reason || ATTENDANCE_LEAVE_REASONS[0]
        }
      }
      setDraftRecords(next)
      setDraftReasons(nextReasons)
      setDraftSessionStatus(existingSubmission.sessionStatus ?? 'conducted')
      const existingNotHeld = existingSubmission.notHeldReason?.trim()
      if (existingNotHeld && !(NOT_HELD_REASONS as readonly string[]).includes(existingNotHeld)) {
        setDraftNotHeldReason(LEAVE_OTHER_OPTION)
        setDraftNotHeldCustomReason(existingNotHeld)
      } else {
        setDraftNotHeldReason(existingNotHeld || NOT_HELD_REASONS[0])
        setDraftNotHeldCustomReason('')
      }
    } else {
      setDraftSessionStatus('conducted')
      const next: Record<string, PeriodAttendanceStatus> = {}
      const nextReasons: Record<string, string> = {}
      for (const student of classStudents) {
        const isLeave = onLeaveStudentIds.has(student.id)
        next[student.id] = isLeave ? 'leave' : 'present'
        if (isLeave) {
          nextReasons[student.id] =
            onLeaveStudentsMap[student.id]?.reason || ATTENDANCE_LEAVE_REASONS[0]
        }
      }
      setDraftRecords(next)
      setDraftReasons(nextReasons)
    }
    setJustSubmittedMessage(null)
  }

  function handleSaveClassNotHeld() {
    if (isEditingLocked) return
    if (getOfficialHolidayForPeriod(leader.className, selectedDate, activePeriod.time, customNotices)) return
    if (getAttendancePeriodTimeLockStatus(selectedDate, activePeriod.time).isLocked) return
    if (!resolvedNotHeldReason) return
    if (existingSubmission && !hasUnsavedChanges) return
    const nowIso = new Date().toISOString()
    const actorName = submittedByNameOverride ?? leader.name
    const actorDisplay = `${effectiveRoleLabel} • ${actorName} (${leaderId})`
    const isUpdatingExisting = Boolean(existingSubmission)

    const persistedRole: 'Class Leader' | 'Substitute Usthad' | 'Class Usthad' | 'Principal' =
      effectiveRoleLabel === 'Usthad' ? 'Class Usthad' : effectiveRoleLabel

    const submission: PeriodAttendanceSubmission = {
      key: currentSubmissionKey,
      date: selectedDate,
      className: leader.className,
      periodIndex: activePeriod.index,
      periodLabel: activePeriod.label,
      periodTime: activePeriod.time,
      subject: activePeriod.subject,
      teacher: activePeriod.teacher,
      submittedByLeaderId: existingSubmission?.submittedByLeaderId ?? leaderId,
      submittedByName: existingSubmission?.submittedByName ?? actorName,
      submittedByRole: existingSubmission?.submittedByRole ?? persistedRole,
      submittedAt: existingSubmission?.submittedAt ?? nowIso,
      ...(isUpdatingExisting
        ? {
            lastEditedByName: actorName,
            lastEditedByRole: persistedRole,
            lastEditedById: leaderId,
            lastEditedAt: nowIso,
            editCount: (existingSubmission?.editCount ?? 0) + 1,
          }
        : { editCount: 0 }),
      records: {},
      reasons: {},
      sessionStatus: 'not-held',
      notHeldReason: resolvedNotHeldReason,
      markedNotHeldBy: actorDisplay,
    }

    const updated = {
      ...submissions,
      [currentSubmissionKey]: submission,
    }
    setDraftSessionStatus('not-held')
    setSubmissions(updated)
    savePeriodAttendanceSubmissions(updated)
    setConfirmDeleteOpen(false)
    setNotHeldReasonOpen(false)
    const submittedMsg = `${activePeriod.label} (${activePeriod.subject}) marked as "Class Not Held". Student attendance is locked for this period.`
    setJustSubmittedMessage(submittedMsg)
    if (!inlineFocusedMode) {
      setExpandedPeriodIndex(null)
    }
    onAttendanceSubmitted?.(submittedMsg)
  }

  function handleSubmitPeriodAttendance() {
    if (isEditingLocked) return
    if (getOfficialHolidayForPeriod(leader.className, selectedDate, activePeriod.time, customNotices)) return
    if (getAttendancePeriodTimeLockStatus(selectedDate, activePeriod.time).isLocked) return
    if (existingSubmission && !hasUnsavedChanges) return
    if (isSessionNotHeld) {
      handleSaveClassNotHeld()
      return
    }

    const nowIso = new Date().toISOString()
    const actorName = submittedByNameOverride ?? leader.name
    const isUpdatingExisting = Boolean(existingSubmission)
    const persistedRole: 'Class Leader' | 'Substitute Usthad' | 'Class Usthad' | 'Principal' =
      effectiveRoleLabel === 'Usthad' ? 'Class Usthad' : effectiveRoleLabel

    const cleanRecords: Record<string, PeriodAttendanceStatus> = {}
    const cleanReasons: Record<string, string> = {}
    for (const student of classStudents) {
      if (onLeaveStudentIds.has(student.id)) {
        cleanRecords[student.id] = 'leave'
        cleanReasons[student.id] =
          onLeaveStudentsMap[student.id]?.reason || ATTENDANCE_LEAVE_REASONS[0]
        continue
      }
      const stStatus = draftRecords[student.id] ?? 'present'
      cleanRecords[student.id] = stStatus
      if (stStatus === 'absent') {
        cleanReasons[student.id] = draftReasons[student.id] ?? ABSENT_REASONS[0]
      } else if (stStatus === 'leave') {
        cleanReasons[student.id] = draftReasons[student.id] ?? ATTENDANCE_LEAVE_REASONS[0]
      }
    }

    const keepSubstituteMeta =
      existingSubmission?.sessionStatus === 'substituted' &&
      Boolean(existingSubmission.substituteUsthad?.usthadId)

    const submission: PeriodAttendanceSubmission = {
      key: currentSubmissionKey,
      date: selectedDate,
      className: leader.className,
      periodIndex: activePeriod.index,
      periodLabel: activePeriod.label,
      periodTime: activePeriod.time,
      subject: activePeriod.subject,
      teacher: keepSubstituteMeta ? existingSubmission!.teacher : activePeriod.teacher,
      submittedByLeaderId: existingSubmission?.submittedByLeaderId ?? leaderId,
      submittedByName: existingSubmission?.submittedByName ?? actorName,
      submittedByRole: existingSubmission?.submittedByRole ?? persistedRole,
      submittedAt: existingSubmission?.submittedAt ?? nowIso,
      ...(isUpdatingExisting
        ? {
            lastEditedByName: actorName,
            lastEditedByRole: persistedRole,
            lastEditedById: leaderId,
            lastEditedAt: nowIso,
            editCount: (existingSubmission?.editCount ?? 0) + 1,
          }
        : { editCount: 0 }),
      records: cleanRecords,
      reasons: cleanReasons,
      sessionStatus: keepSubstituteMeta ? 'substituted' : 'conducted',
      ...(keepSubstituteMeta && existingSubmission?.substituteUsthad
        ? {
            substituteUsthad: existingSubmission.substituteUsthad,
            notHeldReason: existingSubmission.notHeldReason,
            markedNotHeldBy: existingSubmission.markedNotHeldBy,
          }
        : {}),
    }

    const updated = {
      ...submissions,
      [currentSubmissionKey]: submission,
    }
    setSubmissions(updated)
    savePeriodAttendanceSubmissions(updated)
    setConfirmDeleteOpen(false)
    setOpenReasonStudentId(null)
    setOtherReasonStudentId(null)
    const submittedMsg = isUpdatingExisting
      ? `${activePeriod.label} (${activePeriod.subject}) attendance updated (${summaryCounts.present} Present, ${summaryCounts.absent} Absent, ${summaryCounts.leave} Leave).`
      : `${activePeriod.label} (${activePeriod.subject}) attendance submitted (${summaryCounts.present} Present, ${summaryCounts.absent} Absent, ${summaryCounts.leave} Leave).`
    setJustSubmittedMessage(submittedMsg)
    if (!inlineFocusedMode) {
      setExpandedPeriodIndex(null)
    }
    onAttendanceSubmitted?.(submittedMsg)
  }

  function handleDeletePeriodSubmission() {
    if (isEditingLocked) return
    const actorName = submittedByNameOverride ?? leader.name
    const nextMap = deletePeriodAttendanceSubmission(currentSubmissionKey, {
      name: actorName,
      role: effectiveRoleLabel,
    })
    setSubmissions(nextMap)
    setDraftSessionStatus('conducted')
    const nextDraft: Record<string, PeriodAttendanceStatus> = {}
    const nextReasons: Record<string, string> = {}
    for (const student of classStudents) {
      const isLeave = onLeaveStudentIds.has(student.id)
      nextDraft[student.id] = isLeave ? 'leave' : 'present'
      if (isLeave) {
        nextReasons[student.id] =
          onLeaveStudentsMap[student.id]?.reason || ATTENDANCE_LEAVE_REASONS[0]
      }
    }
    setDraftRecords(nextDraft)
    setDraftReasons(nextReasons)
    setConfirmDeleteOpen(false)
    setNotHeldReasonOpen(false)
    if (!inlineFocusedMode) {
      setExpandedPeriodIndex(null)
    }
    setJustSubmittedMessage(
      `${activePeriod.label} (${activePeriod.subject}) attendance deleted and reset to Pending.`,
    )
  }

  const teachingPeriods = useMemo(
    () => periods.filter((p) => !p.isNonTeaching),
    [periods],
  )

  const activePeriodEditor = (
    <div className="flex min-w-0 flex-col gap-3.5">

        {/* Non-Teaching Slot Informational View (No Attendance Required) */}
        {isActivePeriodNonTeaching ? (
          <div className="flex flex-col justify-between gap-4 rounded-2xl bg-muted/40 p-5 sm:flex-row sm:items-center">
            <div className="flex items-start gap-3">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-card text-muted-foreground">
                <Clock className="size-5" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-bold text-foreground">
                  {activePeriod.label}
                  {normalizeArabicTimetableText(activePeriod.subject) ? (
                    <>
                      {' '}
                      (
                      <span
                        className={cn(
                          /[\u0600-\u06FF]/.test(activePeriod.subject) && 'font-arabic text-base',
                        )}
                      >
                        {normalizeArabicTimetableText(activePeriod.subject)}
                      </span>
                      )
                    </>
                  ) : null}{' '}
                  • {activePeriod.time}
                </p>
                <p className="text-xs text-muted-foreground">
                  Non-teaching schedule slot — no attendance needed.
                </p>
              </div>
            </div>
            {(() => {
              const nextTeaching = restrictedUsthad
                ? periods.find(
                    (p) => !p.isNonTeaching && doesUsthadMatchTeacherName(restrictedUsthad, p.teacher),
                  )
                : periods.find((p) => !p.isNonTeaching)
              if (!nextTeaching) return null
              return (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setSelectedPeriodIndex(nextTeaching.index)}
                  className="shrink-0 rounded-full bg-[#0095F6] px-4 text-xs font-semibold text-white hover:bg-[#0077CC]"
                >
                  {restrictedUsthad ? 'My Period' : `Go to ${nextTeaching.label}`}
                </Button>
              )
            })()}
          </div>
        ) : (
          <>
        {/* Strict Period Ownership Lock Notice when viewing another Usthad's period */}
        {isPeriodLockedForUsthad && restrictedUsthad && (
          <div className="flex flex-col justify-between gap-3 rounded-2xl bg-amber-500/12 p-4 sm:flex-row sm:items-center">
            <div className="flex items-start gap-3">
              <Lock
                className="mt-0.5 size-5 shrink-0 text-amber-700 dark:text-amber-400"
                aria-hidden="true"
              />
              <div className="space-y-1">
                <p className="text-xs font-bold text-amber-900 dark:text-amber-200">
                  {activePeriod.label} ({activePeriod.subject}) — Assigned to{' '}
                  <span className="underline">{activePeriod.teacher}</span>
                </p>
                <p className="text-xs text-amber-800/90 dark:text-amber-300/90">
                  Only {activePeriod.teacher} or the Class Leader can edit attendance for this period.
                </p>
              </div>
            </div>
            {periods.some((p) => !p.isNonTeaching && doesUsthadMatchTeacherName(restrictedUsthad, p.teacher)) && (
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  const myFirst = periods.find(
                    (p) => !p.isNonTeaching && doesUsthadMatchTeacherName(restrictedUsthad, p.teacher),
                  )
                  if (myFirst) setSelectedPeriodIndex(myFirst.index)
                }}
                className="shrink-0 rounded-full bg-[#0095F6] px-4 text-xs font-semibold text-white hover:bg-[#0077CC]"
              >
                My Period
              </Button>
            )}
          </div>
        )}

        {/* Usthad-Recorded Attendance Lock Notice for Class Leaders */}
        {isLockedByUsthadForLeader && existingSubmission && (
          <div className="flex items-start gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/12 p-4">
            <Lock
              className="mt-0.5 size-5 shrink-0 text-amber-700 dark:text-amber-400"
              aria-hidden="true"
            />
            <div className="space-y-1">
              <p className="text-xs font-bold text-amber-900 dark:text-amber-200">
                Attendance Locked by Usthad — Read-Only for Class Leader
              </p>
              <p className="text-xs text-amber-800/90 dark:text-amber-300/90">
                This period&apos;s attendance was recorded by{' '}
                <strong className="font-semibold">
                  {existingSubmission.lastEditedByRole &&
                  STAFF_ATTENDANCE_ROLES.has(existingSubmission.lastEditedByRole)
                    ? existingSubmission.lastEditedByName
                    : existingSubmission.submittedByName}
                </strong>
                . Once an Usthad marks attendance, Class Leaders cannot modify or delete it.
              </p>
            </div>
          </div>
        )}

        {/* Future Date / Upcoming Period Time-Lock Banner */}
        {activePeriodTimeLock.isLocked && (
          <div className="flex items-start gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/12 p-4">
            <Lock
              className="mt-0.5 size-5 shrink-0 text-amber-700 dark:text-amber-400"
              aria-hidden="true"
            />
            <div className="space-y-1">
              <p className="text-xs font-bold text-amber-900 dark:text-amber-200">
                {activePeriodTimeLock.reason === 'future-date'
                  ? 'Future Date Locked'
                  : `Upcoming Period — Starts at ${activePeriodTimeLock.startLabel}`}
              </p>
              <p className="text-xs text-amber-800/90 dark:text-amber-300/90">
                {activePeriodTimeLock.message}
              </p>
            </div>
          </div>
        )}

        {/* Period Session Status Control Bar (Conducted vs Class Not Held) */}
        <div
          className={cn(
            'flex flex-col rounded-2xl transition-colors',
            inlineFocusedMode ? 'gap-3 p-3' : 'gap-4 p-4',
            isSessionNotHeld
              ? 'bg-red-500/10'
              : 'bg-muted/45',
            isEditingLocked && 'opacity-65',
          )}
        >
          <div className="flex flex-col justify-between gap-2.5 sm:flex-row sm:items-center">
            {inlineFocusedMode ? (
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span className="font-semibold text-foreground">
                  Class {leader.className} · {summaryCounts.total} Students
                </span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{selectedDate}</span>
              </div>
            ) : (
              <div>
                <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                  {activePeriod.label} Status
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Select{' '}
                  <strong className="text-red-600 dark:text-red-400">
                    &ldquo;Class Not Held&rdquo;
                  </strong>{' '}
                  if this session did not take place.
                </p>
              </div>
            )}

            <div
              role="radiogroup"
              aria-label="Period session status"
              className="flex flex-wrap items-center gap-2"
            >
              <button
                type="button"
                role="radio"
                disabled={isEditingLocked || isAutoNotHeldByUsthadLeave}
                aria-checked={!isSessionNotHeld && draftSessionStatus === 'conducted'}
                onClick={() => {
                  if (isEditingLocked || isAutoNotHeldByUsthadLeave) return
                  setDraftSessionStatus('conducted')
                  setNotHeldReasonOpen(false)
                  setJustSubmittedMessage(null)
                }}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold transition-all active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50',
                  !isSessionNotHeld && draftSessionStatus === 'conducted'
                    ? 'bg-emerald-500/18 text-emerald-700 dark:text-emerald-400'
                    : 'bg-card text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                <CheckCircle2 className="size-4" aria-hidden="true" />
                Class Conducted
              </button>

              <button
                type="button"
                role="radio"
                disabled={isEditingLocked}
                aria-checked={isSessionNotHeld}
                onClick={() => {
                  if (isEditingLocked) return
                  if (isActivePeriodSameDayUnlocked) {
                    handleRelockSameDayLeavePeriod()
                    return
                  }
                  setDraftSessionStatus('not-held')
                  setNotHeldReasonOpen(true)
                  setJustSubmittedMessage(null)
                }}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold transition-all active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50',
                  isSessionNotHeld
                    ? 'bg-red-500/20 text-red-700 dark:text-red-300'
                    : 'bg-card text-muted-foreground hover:bg-red-500/10 hover:text-red-500',
                )}
              >
                <Ban className="size-4" aria-hidden="true" />
                Class Not Held
              </button>
            </div>
          </div>

          {isActivePeriodSameDayUnlocked && activePeriodUsthadLeave && (
            <div className="flex flex-col justify-between gap-2.5 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3 sm:flex-row sm:items-center">
              <div className="flex items-start gap-2.5">
                <Unlock
                  className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                  aria-hidden="true"
                />
                <div className="flex flex-col gap-0.5">
                  <p className="text-xs font-bold text-emerald-800 dark:text-emerald-300">
                    Period Unlocked (Same-Day Return)
                  </p>
                  <p className="text-xs text-emerald-700/90 dark:text-emerald-300/90">
                    Only {activePeriod.label} is unlocked for make-up attendance. Other periods during your leave ({activePeriodUsthadLeave.sinceTime} – {activePeriodUsthadLeave.returnTime}) remain Not Held.
                  </p>
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleRelockSameDayLeavePeriod}
                className="h-9 rounded-full border-emerald-500/35 px-3.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-300 whitespace-nowrap shrink-0"
              >
                <Lock className="mr-1.5 size-3.5" aria-hidden="true" />
                Keep Not Held
              </Button>
            </div>
          )}

          {/* Auto Not Held by Usthad Leave Lock Panel (with selective per-period Unlock ONLY on same-day return) */}
          {isAutoNotHeldByUsthadLeave && activePeriodUsthadLeave ? (
            <div className="flex flex-col justify-between gap-3 border-t border-border/40 pt-3 sm:flex-row sm:items-center">
              <div className="flex items-start gap-2.5">
                <Lock className="mt-0.5 size-4 shrink-0 text-red-600 dark:text-red-400" aria-hidden="true" />
                <div className="flex flex-col gap-0.5">
                  <p className="text-xs font-bold text-red-700 dark:text-red-300">
                    {canUnlockActivePeriodLeave
                      ? 'Auto Not Held (Same-Day Return) — Unlock this period to mark make-up attendance'
                      : 'Auto Not Held — Usthad On Registered Leave'}
                  </p>
                  <p className="text-xs text-red-600/90 dark:text-red-300/90">
                    {canUnlockActivePeriodLeave
                      ? `${activePeriodUsthadLeave.usthadName} left at ${activePeriodUsthadLeave.sinceTime} and returned the same day at ${activePeriodUsthadLeave.returnTime}. Unlock only this period if you took a make-up class — other periods stay locked.`
                      : activePeriodUsthadLeave.isReturned && activePeriodUsthadLeave.returnDate
                        ? `${activePeriodUsthadLeave.usthadName} returned on ${activePeriodUsthadLeave.returnDate} (${activePeriodUsthadLeave.returnTime || ''}). Unlocking is only available when returning on the same day.`
                        : `${activePeriodUsthadLeave.usthadName} is on leave since ${activePeriodUsthadLeave.sinceDate} ${activePeriodUsthadLeave.sinceTime}. Periods during leave stay locked until a same-day return is registered.`}
                  </p>
                </div>
              </div>
              {canUnlockActivePeriodLeave && (
                <Button
                  type="button"
                  onClick={handleUnlockSameDayLeavePeriod}
                  className="h-10 rounded-full bg-[#0095F6] px-4 text-xs font-semibold text-white hover:bg-[#0077CC] whitespace-nowrap shrink-0"
                >
                  <Unlock className="mr-1.5 size-4" aria-hidden="true" />
                  Unlock {activePeriod.label}
                </Button>
              )}
            </div>
          ) : isSessionNotHeld ? (
            /* Reason Controls when Manually Not Held (Auto-closes immediately after selecting a reason) */
            <div className="flex flex-col gap-3 border-t border-border/40 pt-3">
              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                    Reason:
                  </span>
                  <button
                    type="button"
                    disabled={isEditingLocked}
                    onClick={() => setNotHeldReasonOpen((prev) => !prev)}
                    className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-red-500/15 px-3 py-1.5 text-xs font-semibold text-red-700 transition-colors hover:bg-red-500/22 disabled:opacity-60 dark:text-red-300"
                  >
                    <span className="truncate">
                      {draftNotHeldReason === LEAVE_OTHER_OPTION
                        ? resolvedNotHeldReason || 'Other (Enter reason)'
                        : draftNotHeldReason}
                    </span>
                    <ChevronDown
                      className={cn(
                        'size-3.5 shrink-0 transition-transform duration-150',
                        notHeldReasonOpen && 'rotate-180',
                      )}
                      aria-hidden="true"
                    />
                  </button>
                </div>

                {notHeldReasonOpen && (
                  <div className="grid gap-1.5 sm:grid-cols-2">
                    {[...NOT_HELD_REASONS, LEAVE_OTHER_OPTION].map((reason) => {
                      const isSelected = draftNotHeldReason === reason
                      return (
                        <button
                          key={reason}
                          type="button"
                          disabled={isEditingLocked}
                          onClick={() => {
                            if (isEditingLocked) return
                            setDraftNotHeldReason(reason)
                            if (reason !== LEAVE_OTHER_OPTION) {
                              setDraftNotHeldCustomReason('')
                            }
                            setNotHeldReasonOpen(false)
                            setJustSubmittedMessage(null)
                          }}
                          className={cn(
                            'flex items-center gap-2 rounded-xl px-3 py-2.5 text-left text-xs font-medium transition-all disabled:cursor-not-allowed',
                            isSelected
                              ? 'bg-red-500/18 font-semibold text-red-700 dark:text-red-200'
                              : 'bg-card/80 text-muted-foreground hover:bg-muted hover:text-foreground',
                          )}
                        >
                          {isSelected ? (
                            <Check className="size-3.5 shrink-0" aria-hidden="true" />
                          ) : (
                            <span className="size-3.5 shrink-0 rounded-full bg-muted-foreground/25" />
                          )}
                          <span className="line-clamp-1">{reason}</span>
                        </button>
                      )
                    })}
                  </div>
                )}

                {draftNotHeldReason === LEAVE_OTHER_OPTION && (
                  <div className="pt-1">
                    <Input
                      type="text"
                      disabled={isEditingLocked}
                      value={draftNotHeldCustomReason}
                      onChange={(e) => {
                        setDraftNotHeldCustomReason(e.target.value)
                        setJustSubmittedMessage(null)
                      }}
                      placeholder="Enter reason for Class Not Held..."
                      className="h-10 rounded-xl border-red-500/30 bg-card text-xs"
                    />
                  </div>
                )}
              </div>

              <div className="flex flex-col justify-between gap-3 rounded-2xl bg-red-500/12 p-3.5 sm:flex-row sm:items-center">
                <div className="flex items-start gap-2.5">
                  <Lock className="mt-0.5 size-4 shrink-0 text-red-600 dark:text-red-400" aria-hidden="true" />
                  <div className="flex flex-col gap-0.5">
                    <p className="text-xs font-bold text-red-700 dark:text-red-300">
                      Student Attendance Locked — Cannot record attendance when class is not held
                    </p>
                    <p className="text-xs text-red-600/90 dark:text-red-300/90">
                      Present / Absent / Leave controls are locked because the Usthad did not take this period. This status is visible on the Principal Dashboard.
                    </p>
                  </div>
                </div>
                <Button
                  id={`confirm-not-held-btn-${leader.className}-${activePeriod.index}`}
                  type="button"
                  disabled={
                    isEditingLocked ||
                    !resolvedNotHeldReason ||
                    Boolean(existingSubmission && !hasUnsavedChanges)
                  }
                  onClick={handleSaveClassNotHeld}
                  className={cn(
                    'h-10 rounded-full bg-red-600 px-4 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50 whitespace-nowrap shrink-0',
                    initialAction === 'not_held' && 'ring-4 ring-red-500/40 animate-pulse',
                  )}
                >
                  <ShieldAlert className="mr-1.5 size-4" aria-hidden="true" />
                  {existingSubmission?.sessionStatus === 'not-held' && !hasUnsavedChanges
                    ? 'Class Not Held Saved ✓'
                    : 'Confirm Class Not Held'}
                </Button>
              </div>
            </div>
          ) : null}
        </div>

        {/* Active Period Banner + Live Counters */}
        {inlineFocusedMode ? (
          <div className="flex flex-col gap-2.5">
            <div className="grid grid-cols-4 gap-2 text-center">
              <div className="rounded-xl bg-muted/50 px-2 py-2">
                <p className="text-[11px] font-medium text-muted-foreground">Total</p>
                <p className="mt-0.5 font-display text-base font-bold text-foreground tabular-nums">
                  {summaryCounts.total}
                </p>
              </div>
              <div className="rounded-xl bg-emerald-500/12 px-2 py-2">
                <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">Present</p>
                <p className="mt-0.5 font-display text-base font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                  {isSessionNotHeld ? '—' : summaryCounts.present}
                </p>
              </div>
              <div className="rounded-xl bg-red-500/12 px-2 py-2">
                <p className="text-[11px] font-medium text-red-600 dark:text-red-400">Absent</p>
                <p className="mt-0.5 font-display text-base font-bold text-red-600 dark:text-red-400 tabular-nums">
                  {isSessionNotHeld ? '—' : summaryCounts.absent}
                </p>
              </div>
              <div className="rounded-xl bg-amber-500/12 px-2 py-2">
                <p className="text-[11px] font-medium text-amber-600 dark:text-amber-400">Leave</p>
                <p className="mt-0.5 font-display text-base font-bold text-amber-600 dark:text-amber-400 tabular-nums">
                  {isSessionNotHeld ? '—' : summaryCounts.leave}
                </p>
              </div>
            </div>
            {existingSubmission ? (
              <p
                className={cn(
                  'text-xs tabular-nums',
                  existingSubmission.sessionStatus === 'not-held'
                    ? 'font-medium text-red-600 dark:text-red-400'
                    : 'text-emerald-600 dark:text-emerald-400',
                )}
              >
                {existingSubmission.sessionStatus === 'not-held'
                  ? `Marked Not Held by ${existingSubmission.markedNotHeldBy ?? existingSubmission.submittedByName} · ${existingSubmission.notHeldReason ?? NOT_HELD_REASONS[0]}`
                  : `Saved by ${existingSubmission.submittedByName} · ${new Date(existingSubmission.submittedAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}`}
              </p>
            ) : null}
          </div>
        ) : (
        <div className="grid gap-4 rounded-2xl bg-muted/45 p-4 xl:grid-cols-[1.2fr_1fr] xl:items-center">
          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span className="font-semibold text-[#0077CC] uppercase dark:text-[#0095F6]">
                {activePeriod.label}
              </span>
              <span aria-hidden="true">•</span>
              <span className="tabular-nums">{activePeriod.time}</span>
              <span aria-hidden="true">•</span>
              <span className="font-medium text-foreground">{activePeriod.teacher}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h3 className="font-display text-lg font-bold text-foreground sm:text-xl">
                {activePeriod.subject}
              </h3>
              {isSessionNotHeld && (
                <span className="inline-flex items-center gap-1 rounded-full bg-red-500/15 px-2.5 py-0.5 text-xs font-bold text-red-600 dark:text-red-400">
                  <Ban className="size-3" aria-hidden="true" />
                  Class Not Held • Attendance Locked
                </span>
              )}
              {isPeriodLockedForUsthad && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-bold text-amber-700 dark:text-amber-300">
                  <Lock className="size-3" aria-hidden="true" />
                  Read-Only ({activePeriod.teacher})
                </span>
              )}
              {isLockedByUsthadForLeader && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-bold text-amber-700 dark:text-amber-300">
                  <Lock className="size-3" aria-hidden="true" />
                  Locked by Usthad
                </span>
              )}
            </div>
            {existingSubmission ? (
              <div className="mt-1 flex flex-col gap-1">
                <p
                  className={cn(
                    'text-xs tabular-nums',
                    existingSubmission.sessionStatus === 'not-held'
                      ? 'font-medium text-red-600 dark:text-red-400'
                      : 'text-emerald-600 dark:text-emerald-400',
                  )}
                >
                  {existingSubmission.sessionStatus === 'not-held'
                    ? `Marked as Class Not Held by ${existingSubmission.markedNotHeldBy ?? existingSubmission.submittedByName} • Reason: ${existingSubmission.notHeldReason ?? NOT_HELD_REASONS[0]}`
                    : `Submitted by: ${existingSubmission.submittedByName}${
                        existingSubmission.submittedByRole
                          ? ` (${existingSubmission.submittedByRole})`
                          : isStaffViewer || existingSubmission.submittedByLeaderId === leaderId
                            ? ` (${existingSubmission.submittedByLeaderId})`
                            : ''
                      } • ${new Date(existingSubmission.submittedAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}`}
                </p>

                {existingSubmission.lastEditedAt && existingSubmission.lastEditedByName ? (
                  <p className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-[#0077CC] dark:text-[#0095F6] tabular-nums">
                    <History className="size-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      Edited by:{' '}
                      <strong className="font-semibold">{existingSubmission.lastEditedByName}</strong>
                      {existingSubmission.lastEditedByRole
                        ? ` (${existingSubmission.lastEditedByRole})`
                        : ''}{' '}
                      •{' '}
                      {new Date(existingSubmission.lastEditedAt).toLocaleDateString([], {
                        day: '2-digit',
                        month: 'short',
                      })}{' '}
                      {new Date(existingSubmission.lastEditedAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                      {existingSubmission.editCount && existingSubmission.editCount > 1
                        ? ` • Edited ${existingSubmission.editCount} times`
                        : ''}
                    </span>
                  </p>
                ) : null}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                Attendance not yet submitted for {activePeriod.label} on {selectedDate}.
              </p>
            )}
          </div>

          <div className="grid grid-cols-4 gap-2 text-center">
            <div className="rounded-xl bg-card/85 px-2.5 py-2">
              <p className="text-[11px] font-medium text-muted-foreground">Total</p>
              <p className="mt-0.5 font-display text-lg font-bold text-foreground tabular-nums">
                {summaryCounts.total}
              </p>
            </div>
            <div className="rounded-xl bg-emerald-500/12 px-2.5 py-2">
              <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">Present</p>
              <p className="mt-0.5 font-display text-lg font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                {isSessionNotHeld ? '—' : summaryCounts.present}
              </p>
            </div>
            <div className="rounded-xl bg-red-500/12 px-2.5 py-2">
              <p className="text-[11px] font-medium text-red-600 dark:text-red-400">Absent</p>
              <p className="mt-0.5 font-display text-lg font-bold text-red-600 dark:text-red-400 tabular-nums">
                {isSessionNotHeld ? '—' : summaryCounts.absent}
              </p>
            </div>
            <div className="rounded-xl bg-amber-500/12 px-2.5 py-2">
              <p className="text-[11px] font-medium text-amber-600 dark:text-amber-400">Leave</p>
              <p className="mt-0.5 font-display text-lg font-bold text-amber-600 dark:text-amber-400 tabular-nums">
                {isSessionNotHeld ? '—' : summaryCounts.leave}
              </p>
            </div>
          </div>
        </div>
        )}

        {/* Search & Bulk Actions */}
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1 sm:max-w-xs">
            <Search
              className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                isStaffViewer
                  ? 'Search student name or admission no...'
                  : 'Search student name...'
              }
              className="h-10 rounded-full pl-10 text-sm"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={isSessionNotHeld || isEditingLocked || isAllDefaultPresent}
              onClick={handleMarkAllPresent}
              className="rounded-full text-xs font-semibold"
            >
              <Users className="mr-1.5 size-3.5" aria-hidden="true" />
              Mark All Present
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={
                isEditingLocked ||
                (existingSubmission
                  ? !hasUnsavedChanges
                  : draftSessionStatus === 'conducted' && isAllDefaultPresent)
              }
              onClick={() => setConfirmResetOpen(true)}
              className="rounded-full text-xs font-medium text-muted-foreground hover:text-foreground"
            >
              <RotateCcw className="mr-1.5 size-3.5" aria-hidden="true" />
              Restore
            </Button>
          </div>
        </div>

        {/* Student Roster List for Selected Period */}
        <div className="relative overflow-hidden rounded-2xl bg-muted/35">
          {isSessionNotHeld && (
            <div className="flex flex-wrap items-center justify-between gap-3 bg-red-500/15 px-4 py-3 text-xs text-red-700 dark:text-red-300">
              <div className="flex items-start gap-2 font-semibold">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-red-600 dark:text-red-400" aria-hidden="true" />
                <span>
                  {isAutoNotHeldByUsthadLeave && activePeriodUsthadLeave
                    ? activePeriodUsthadLeave.isReturned && activePeriodUsthadLeave.returnTime
                      ? `Auto Not Held: ${activePeriodUsthadLeave.usthadName} was on leave (${activePeriodUsthadLeave.reason}) from ${activePeriodUsthadLeave.sinceDate} ${activePeriodUsthadLeave.sinceTime} until ${activePeriodUsthadLeave.returnDate || activePeriodUsthadLeave.sinceDate} ${activePeriodUsthadLeave.returnTime}.`
                      : `Auto Not Held: ${activePeriodUsthadLeave.usthadName} is on leave (${activePeriodUsthadLeave.reason}) since ${activePeriodUsthadLeave.sinceDate} ${activePeriodUsthadLeave.sinceTime}. Only classes during this leave period are automatically marked Not Held.`
                    : `Student attendance is locked because ${activePeriod.label} (${activePeriod.subject}) was not held.`}
                </span>
              </div>
              {isAutoNotHeldByUsthadLeave && canUnlockActivePeriodLeave && (
                <Button
                  type="button"
                  size="sm"
                  onClick={handleUnlockSameDayLeavePeriod}
                  className="h-8 rounded-full bg-[#0095F6] px-3 text-[11px] font-semibold text-white hover:bg-[#0077CC] whitespace-nowrap shrink-0"
                >
                  <Unlock className="mr-1 size-3.5" aria-hidden="true" />
                  Unlock Period
                </Button>
              )}
            </div>
          )}

          <div className="hidden grid-cols-[2.5rem_1.5fr_1fr_1.4fr] items-center gap-4 bg-muted/60 px-4 py-2.5 text-xs font-semibold tracking-wider text-muted-foreground uppercase sm:grid">
            <span>#</span>
            <span>Student Name</span>
            <span>{isStaffViewer ? 'Admission No.' : 'Class'}</span>
            <span className="text-right">{activePeriod.label} Status</span>
          </div>

          <div
            className={cn(
              'divide-y divide-border/35',
              (isSessionNotHeld || isEditingLocked) && 'opacity-70',
            )}
          >
            {filteredStudents.map((student, index) => {
              const isLiveOnLeave = onLeaveStudentIds.has(student.id)
              const status: PeriodAttendanceStatus = isLiveOnLeave
                ? 'leave'
                : draftRecords[student.id] ?? 'present'
              const reasonOptions =
                !isSessionNotHeld && !isEditingLocked && !isLiveOnLeave && status === 'absent'
                  ? ABSENT_REASONS
                  : !isSessionNotHeld && !isEditingLocked && !isLiveOnLeave && status === 'leave'
                    ? ATTENDANCE_LEAVE_REASONS
                    : null
              const selectedReason =
                draftReasons[student.id] ??
                (status === 'absent'
                  ? ABSENT_REASONS[0]
                  : status === 'leave'
                    ? ATTENDANCE_LEAVE_REASONS[0]
                    : '')

              return (
                <div
                  key={student.id}
                  className={cn(
                    'flex flex-col gap-2.5 px-4 py-3 transition-colors',
                    isLiveOnLeave && !isSessionNotHeld
                      ? 'bg-red-500/12 ring-1 ring-inset ring-red-500/30'
                      : 'hover:bg-muted/35',
                    !isSessionNotHeld && !isLiveOnLeave && status === 'absent' && 'bg-red-500/[0.05]',
                    !isSessionNotHeld && !isLiveOnLeave && status === 'leave' && 'bg-red-500/10',
                  )}
                >
                  <div className="flex flex-col justify-between gap-3 sm:grid sm:grid-cols-[2.5rem_1.5fr_1fr_1.4fr] sm:items-center sm:gap-4">
                    <span className="hidden text-xs font-medium text-muted-foreground tabular-nums sm:inline">
                      {String(index + 1).padStart(2, '0')}
                    </span>

                    <div className="flex min-w-0 flex-col">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={cn(
                            'break-words font-medium',
                            isLiveOnLeave
                              ? 'font-bold text-red-700 dark:text-red-300'
                              : 'text-foreground',
                          )}
                        >
                          {student.name}
                        </span>
                        {(() => {
                          const clMatch = classLeaders.find((c) => c.studentId === student.id)
                          if (!clMatch) return null
                          const isCurrent = highlightLeaderBadge && student.id === leader.id
                          return (
                            <span className="rounded-full bg-[#0095F6]/15 px-2 py-0.5 text-[10px] font-bold text-[#0077CC] dark:text-[#0095F6]">
                              {clMatch.roleTitle}
                              {isCurrent ? ' • You' : ''}
                            </span>
                          )
                        })()}
                      </div>
                      {isLiveOnLeave && onLeaveStudentsMap[student.id]?.reason && (
                        <span className="mt-0.5 text-[11px] font-semibold text-red-600 dark:text-red-400">
                          On Leave · {onLeaveStudentsMap[student.id].reason}
                          {onLeaveStudentsMap[student.id]?.recordedByName
                            ? ` · Leave by: ${onLeaveStudentsMap[student.id].recordedByName}`
                            : ''}
                        </span>
                      )}
                      {(isStaffViewer || student.id === leader.id) && (
                        <span className="font-mono text-xs text-muted-foreground tabular-nums sm:hidden">
                          {student.admissionNo}
                        </span>
                      )}
                    </div>

                    <span className="hidden font-mono text-xs font-medium text-muted-foreground tabular-nums sm:inline">
                      {isStaffViewer || student.id === leader.id
                        ? student.admissionNo
                        : ''}
                    </span>

                    <div
                      role="radiogroup"
                      aria-label={`Attendance status for ${student.name} in ${activePeriod.label}`}
                      className="flex flex-wrap items-center justify-start gap-1.5 sm:justify-end"
                    >
                      {isSessionNotHeld ? (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-red-500/15 px-3 py-1.5 text-xs font-semibold text-red-600 dark:text-red-400">
                          <Lock className="size-3.5" aria-hidden="true" />
                          {isAutoNotHeldByUsthadLeave
                            ? 'Not Held (Usthad On Leave)'
                            : 'Class Not Held (Locked)'}
                        </span>
                      ) : isLiveOnLeave ? (
                        <span
                          aria-disabled="true"
                          className="inline-flex cursor-not-allowed select-none items-center gap-1.5 rounded-full bg-red-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-xs"
                        >
                          <Lock className="size-3" aria-hidden="true" />
                          On Leave
                        </span>
                      ) : isEditingLocked ? (
                        <span
                          className={cn(
                            'inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold uppercase',
                            status === 'present'
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                              : status === 'absent'
                                ? 'bg-red-500/15 text-red-600 dark:text-red-400'
                                : 'bg-amber-500/15 text-amber-700 dark:text-amber-400',
                          )}
                        >
                          <Lock className="size-3" aria-hidden="true" />
                          {status}
                        </span>
                      ) : (
                        <>
                          <button
                            type="button"
                            role="radio"
                            aria-checked={status === 'present'}
                            onClick={() => handleStatusChange(student.id, 'present')}
                            className={cn(
                              'inline-flex items-center justify-center gap-1 rounded-full px-2.5 py-1.5 text-[11px] font-semibold whitespace-nowrap transition-all active:scale-[0.97] sm:px-3 sm:text-xs',
                              status === 'present'
                                ? 'bg-emerald-500/18 text-emerald-700 dark:text-emerald-400'
                                : 'bg-card text-muted-foreground hover:bg-muted hover:text-foreground',
                            )}
                          >
                            <UserCheck className="size-3.5 shrink-0" aria-hidden="true" />
                            Present
                          </button>

                          <button
                            type="button"
                            role="radio"
                            aria-checked={status === 'absent'}
                            onClick={() => handleStatusChange(student.id, 'absent')}
                            className={cn(
                              'inline-flex items-center justify-center gap-1 rounded-full px-2.5 py-1.5 text-[11px] font-semibold whitespace-nowrap transition-all active:scale-[0.97] sm:px-3 sm:text-xs',
                              status === 'absent'
                                ? 'bg-red-500/18 text-red-600 dark:text-red-400'
                                : 'bg-card text-muted-foreground hover:bg-muted hover:text-foreground',
                            )}
                          >
                            <UserX className="size-3.5 shrink-0" aria-hidden="true" />
                            Absent
                          </button>

                          <button
                            type="button"
                            role="radio"
                            aria-checked={status === 'leave'}
                            disabled={isStaffViewer && !onRequestStudentLeaveRegistration}
                            title={
                              isStaffViewer
                                ? onRequestStudentLeaveRegistration
                                  ? `Open Leave Registration for ${student.name}`
                                  : 'Only the Class Usthad, Swadr, Staff Secretary, or Principal can register student leave'
                                : undefined
                            }
                            onClick={() => {
                              if (isStaffViewer) {
                                if (!onRequestStudentLeaveRegistration) return
                                try {
                                  window.sessionStorage.setItem(
                                    `ics_att_leave_jump_draft_${currentSubmissionKey}`,
                                    JSON.stringify({
                                      records: draftRecords,
                                      reasons: draftReasons,
                                    }),
                                  )
                                } catch {
                                  // Ignore storage error
                                }
                                onRequestStudentLeaveRegistration(student, activePeriod.index)
                                return
                              }
                              handleStatusChange(student.id, 'leave')
                            }}
                            className={cn(
                              'inline-flex items-center justify-center gap-1 rounded-full px-2.5 py-1.5 text-[11px] font-semibold whitespace-nowrap transition-all active:scale-[0.97] sm:px-3 sm:text-xs',
                              isStaffViewer && !onRequestStudentLeaveRegistration
                                ? 'cursor-not-allowed bg-card/60 text-muted-foreground/50 opacity-55'
                                : status === 'leave'
                                  ? 'bg-amber-500/18 text-amber-700 dark:text-amber-300'
                                  : 'bg-card text-muted-foreground hover:bg-muted hover:text-foreground',
                            )}
                          >
                            <UserMinus className="size-3.5 shrink-0" aria-hidden="true" />
                            Leave
                          </button>
                        </>
                      )}

                      {!isLiveOnLeave && (isStaffViewer || student.id === leader.id) && (
                        <button
                          type="button"
                          onClick={() => setReportStudent(student)}
                          title={`Generate Parent PDF Report for ${student.name}`}
                          className="inline-flex items-center justify-center gap-1 rounded-full bg-[#0095F6]/15 px-2.5 py-1.5 text-[11px] font-semibold text-[#0077CC] dark:text-[#0095F6] transition-all hover:bg-[#0095F6]/25 whitespace-nowrap shrink-0 sm:px-3 sm:text-xs"
                        >
                          <FileText className="size-3.5 shrink-0" aria-hidden="true" />
                          Parent PDF
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Collapsible Absent / Leave Reason Dropdown with "Other" Custom Typing */}
                  {reasonOptions ? (
                    (() => {
                      const isReasonListOpen = openReasonStudentId === student.id
                      const isCustomOtherReason =
                        status === 'absent' &&
                        (otherReasonStudentId === student.id ||
                          (Boolean(selectedReason) && !ABSENT_REASONS.includes(selectedReason)))
                      const otherTextValue =
                        otherReasonDraftByStudent[student.id] ??
                        (!ABSENT_REASONS.includes(selectedReason) && selectedReason !== 'Other'
                          ? selectedReason
                          : '')

                      return (
                        <div
                          className={cn(
                            'flex flex-col gap-2 rounded-2xl p-2.5 sm:ml-10',
                            status === 'absent' ? 'bg-red-500/8' : 'bg-amber-500/8',
                          )}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span
                              className={cn(
                                'text-[11px] font-semibold tracking-wider uppercase',
                                status === 'absent'
                                  ? 'text-red-600 dark:text-red-400'
                                  : 'text-amber-700 dark:text-amber-300',
                              )}
                            >
                              {status === 'absent' ? 'Absent Reason:' : 'Leave Reason:'}{' '}
                              <span className="normal-case font-bold text-foreground">
                                {selectedReason || (status === 'absent' ? ABSENT_REASONS[0] : ATTENDANCE_LEAVE_REASONS[0])}
                              </span>
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                if (isReasonListOpen) {
                                  setOpenReasonStudentId(null)
                                  if (otherReasonStudentId === student.id) {
                                    setOtherReasonStudentId(null)
                                  }
                                } else {
                                  setOpenReasonStudentId(student.id)
                                }
                              }}
                              className={cn(
                                'inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors',
                                status === 'absent'
                                  ? 'bg-red-500/15 text-red-700 hover:bg-red-500/25 dark:text-red-300'
                                  : 'bg-amber-500/15 text-amber-800 hover:bg-amber-500/25 dark:text-amber-200',
                              )}
                            >
                              <span>{isReasonListOpen ? 'Close' : 'Change Reason'}</span>
                              <ChevronDown
                                className={cn(
                                  'size-3.5 transition-transform duration-150',
                                  isReasonListOpen && 'rotate-180',
                                )}
                                aria-hidden="true"
                              />
                            </button>
                          </div>

                          {isReasonListOpen ? (
                            <div className="flex flex-col gap-2">
                              <div
                                role="radiogroup"
                                aria-label={`${status === 'absent' ? 'Absent' : 'Leave'} reason for ${student.name}`}
                                className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3"
                              >
                                {reasonOptions.map((reason) => {
                                  const isReasonSelected =
                                    selectedReason === reason && otherReasonStudentId !== student.id
                                  return (
                                    <button
                                      key={reason}
                                      type="button"
                                      role="radio"
                                      aria-checked={isReasonSelected}
                                      onClick={() => {
                                        handleReasonChange(student.id, reason)
                                        if (otherReasonStudentId === student.id) {
                                          setOtherReasonStudentId(null)
                                        }
                                        setOpenReasonStudentId(null)
                                      }}
                                      className={cn(
                                        'flex items-center justify-start gap-1.5 rounded-xl px-3 py-2 text-left text-xs font-medium transition-all active:scale-[0.98]',
                                        isReasonSelected
                                          ? status === 'absent'
                                            ? 'bg-red-500/20 font-semibold text-red-700 dark:text-red-300'
                                            : 'bg-amber-500/20 font-semibold text-amber-800 dark:text-amber-200'
                                          : 'bg-card/85 text-muted-foreground hover:bg-muted hover:text-foreground',
                                      )}
                                    >
                                      {isReasonSelected ? (
                                        <Check className="size-3.5 shrink-0" aria-hidden="true" />
                                      ) : null}
                                      <span className="truncate">{reason}</span>
                                    </button>
                                  )
                                })}

                                {status === 'absent' ? (
                                  <button
                                    type="button"
                                    role="radio"
                                    aria-checked={isCustomOtherReason}
                                    onClick={() => {
                                      setOtherReasonStudentId(student.id)
                                      const existingCustom =
                                        !ABSENT_REASONS.includes(selectedReason) &&
                                        selectedReason !== 'Other'
                                          ? selectedReason
                                          : otherReasonDraftByStudent[student.id] ?? ''
                                      setOtherReasonDraftByStudent((prev) => ({
                                        ...prev,
                                        [student.id]: existingCustom,
                                      }))
                                      handleReasonChange(
                                        student.id,
                                        existingCustom.trim() || 'Other',
                                      )
                                    }}
                                    className={cn(
                                      'flex items-center justify-start gap-1.5 rounded-xl px-3 py-2 text-left text-xs font-medium transition-all active:scale-[0.98]',
                                      isCustomOtherReason
                                        ? 'bg-red-500/20 font-semibold text-red-700 dark:text-red-300'
                                        : 'bg-card/85 text-muted-foreground hover:bg-muted hover:text-foreground',
                                    )}
                                  >
                                    {isCustomOtherReason ? (
                                      <Check className="size-3.5 shrink-0" aria-hidden="true" />
                                    ) : null}
                                    <span>Other (Type Reason)</span>
                                  </button>
                                ) : null}
                              </div>

                              {status === 'absent' && isCustomOtherReason ? (
                                <div className="flex items-center gap-2">
                                  <Input
                                    type="text"
                                    autoFocus
                                    value={otherTextValue}
                                    onChange={(e) => {
                                      const val = e.target.value
                                      setOtherReasonDraftByStudent((prev) => ({
                                        ...prev,
                                        [student.id]: val,
                                      }))
                                      handleReasonChange(student.id, val.trim() || 'Other')
                                    }}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault()
                                        handleReasonChange(
                                          student.id,
                                          otherTextValue.trim() || 'Other',
                                        )
                                        setOtherReasonStudentId(null)
                                        setOpenReasonStudentId(null)
                                      }
                                    }}
                                    placeholder="Type absent reason here..."
                                    className="h-9 flex-1 rounded-xl bg-background px-3 text-xs"
                                  />
                                  <Button
                                    type="button"
                                    size="sm"
                                    onClick={() => {
                                      handleReasonChange(
                                        student.id,
                                        otherTextValue.trim() || 'Other',
                                      )
                                      setOtherReasonStudentId(null)
                                      setOpenReasonStudentId(null)
                                    }}
                                    className="h-9 rounded-xl bg-red-600 px-3.5 text-xs font-semibold text-white hover:bg-red-700"
                                  >
                                    Done
                                  </Button>
                                </div>
                              ) : null}
                            </div>
                          ) : null}
                        </div>
                      )
                    })()
                  ) : null}
                </div>
              )
            })}
          </div>
        </div>

        {/* Submit Footer & Confirmation Message */}
        <div className="flex flex-col justify-between gap-4 border-t border-border/40 pt-4 sm:flex-row sm:items-center">
          <div role="status" aria-live="polite" className="text-sm">
            {justSubmittedMessage ? (
              <p className="flex items-center gap-2 font-medium text-emerald-600 dark:text-emerald-400">
                <Check className="size-4 shrink-0" aria-hidden="true" />
                {justSubmittedMessage}
              </p>
            ) : isLockedByUsthadForLeader ? (
              <p className="text-xs font-medium text-amber-700 dark:text-amber-400">
                Locked: Attendance for {activePeriod.label} was already marked by an Usthad and cannot be changed by Class Leaders.
              </p>
            ) : isPeriodLockedForUsthad ? (
              <p className="text-xs font-medium text-amber-700 dark:text-amber-400">
                Locked: Only {activePeriod.teacher} or the Class Leader can record/edit attendance for {activePeriod.label}.
              </p>
            ) : isAutoNotHeldByUsthadLeave ? (
              <p className="text-xs text-red-600 dark:text-red-400">
                {canUnlockActivePeriodLeave
                  ? `This period is Auto Not Held from your same-day leave. Click "Unlock ${activePeriod.label}" to record make-up attendance for this period only.`
                  : 'Locked as Auto Not Held due to registered Usthad leave.'}
              </p>
            ) : isSessionNotHeld ? (
              <p className="text-xs text-red-600 dark:text-red-400">
                Click &ldquo;Record Class Not Held&rdquo; if the Usthad did not conduct this period. Student attendance will be locked.
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">
                Submitting saves {activePeriod.label} ({activePeriod.subject}) attendance and selected Absent/Leave reasons.
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 sm:justify-end">
            {existingSubmission && !isEditingLocked ? (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setConfirmDeleteOpen(true)
                  setJustSubmittedMessage(null)
                }}
                className="h-11 rounded-full bg-red-500/12 px-4 text-xs font-semibold text-red-600 hover:bg-red-500/20 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300 whitespace-nowrap shrink-0"
              >
                <Trash2 className="mr-1.5 size-4" aria-hidden="true" />
                Delete Attendance
              </Button>
            ) : null}

            {isAutoNotHeldByUsthadLeave ? (
              canUnlockActivePeriodLeave ? (
                <Button
                  type="button"
                  onClick={handleUnlockSameDayLeavePeriod}
                  className="h-11 rounded-full bg-[#0095F6] px-6 text-sm font-semibold text-white hover:bg-[#0077CC] whitespace-nowrap shrink-0"
                >
                  <Unlock className="mr-2 size-4" aria-hidden="true" />
                  Unlock {activePeriod.label}
                </Button>
              ) : (
                <Button
                  type="button"
                  disabled
                  className="h-11 rounded-full bg-red-600 px-6 text-sm font-semibold text-white whitespace-nowrap shrink-0 disabled:opacity-55"
                >
                  <Lock className="mr-2 size-4" aria-hidden="true" />
                  Not Held (On Leave)
                </Button>
              )
            ) : (
              <Button
                type="button"
                disabled={isEditingLocked || Boolean(existingSubmission && !hasUnsavedChanges)}
                onClick={handleSubmitPeriodAttendance}
                className={cn(
                  'h-11 rounded-full px-6 text-sm font-semibold whitespace-nowrap shrink-0 disabled:opacity-55',
                  isSessionNotHeld
                    ? 'bg-red-600 text-white hover:bg-red-700'
                    : 'bg-[#0095F6] text-white hover:bg-[#0077CC]',
                )}
              >
                {isLockedByUsthadForLeader ? (
                  <>
                    <Lock className="mr-2 size-4" aria-hidden="true" />
                    Locked by Usthad
                  </>
                ) : isPeriodLockedForUsthad ? (
                  <>
                    <Lock className="mr-2 size-4" aria-hidden="true" />
                    {activePeriod.teacher} Only
                  </>
                ) : existingSubmission && !hasUnsavedChanges ? (
                  <>
                    <Check className="mr-2 size-4" aria-hidden="true" />
                    {activePeriod.label} Saved
                  </>
                ) : isSessionNotHeld ? (
                  <>
                    <Ban className="mr-2 size-4" aria-hidden="true" />
                    Record {activePeriod.label} Not Held
                  </>
                ) : (
                  <>
                    <Send className="mr-2 size-4" aria-hidden="true" />
                    {existingSubmission
                      ? `Update ${activePeriod.label} Attendance`
                      : `Submit ${activePeriod.label} Attendance`}
                  </>
                )}
              </Button>
            )}
          </div>
        </div>
          </>
        )}
    </div>
  )

  const dayHolidayCard = dayHolidayStatus.isHoliday ? (
    <div className="flex flex-col gap-3 rounded-2xl border border-amber-500/30 bg-card p-5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/20 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300">
          <Coffee className="size-3.5" aria-hidden="true" />
          {dayHolidayStatus.kind === 'friday'
            ? 'Friday Weekly Holiday'
            : dayHolidayStatus.kind === 'class-leave'
              ? 'Class Leave Notice'
              : 'Official Academy Leave'}
        </span>
        <span className="text-xs font-medium text-muted-foreground tabular-nums">
          {dayHolidayStatus.dateFormatted}
        </span>
      </div>
      <div className="space-y-1">
        <h4 className="font-display text-base font-bold text-foreground sm:text-lg">
          {dayHolidayStatus.title}
        </h4>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {dayHolidayStatus.subtitle}
        </p>
      </div>
      {dayHolidayStatus.scheduleLabel ? (
        <p className="rounded-xl bg-amber-500/10 px-3 py-2 text-xs font-medium text-foreground">
          Schedule: <span className="font-semibold">{dayHolidayStatus.scheduleLabel}</span>
          {dayHolidayStatus.notice?.holidayMeta?.announcedBy
            ? ` · ${dayHolidayStatus.notice.holidayMeta.announcedBy}`
            : ''}
        </p>
      ) : null}
      <p className="text-[11px] font-medium text-amber-800/90 dark:text-amber-300/90">
        Attendance marking is closed for this day. Select another date above to view or mark attendance.
      </p>
    </div>
  ) : null

  const activePeriodOfficialHolidayCard = activePeriodOfficialHoliday ? (
    <div className="flex flex-col gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/[0.08] p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/20 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300">
          <Lock className="size-3.5" aria-hidden="true" />
          Official Leave
        </span>
        <span className="text-xs font-medium text-muted-foreground tabular-nums">
          {activePeriod.label} · {activePeriod.time}
        </span>
      </div>
      <div className="space-y-1">
        <h4 className="font-display text-sm font-bold text-foreground sm:text-base">
          {activePeriodOfficialHoliday.title}
        </h4>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {activePeriodOfficialHoliday.deductionScope === 'working-days'
            ? 'Campus remains open without regular classes during this scheduled leave window. Attendance marking is automatically locked as Official Leave.'
            : 'This period falls inside the declared official holiday schedule. Attendance marking is automatically locked as Official Leave.'}
        </p>
      </div>
      <p className="rounded-xl bg-amber-500/12 px-3 py-2 text-xs font-medium text-foreground">
        Schedule: <span className="font-semibold">{activePeriodOfficialHoliday.scheduleLabel}</span>
      </p>
    </div>
  ) : null

  const contentBody = (
    <div className={cn('flex min-w-0 flex-col', inlineFocusedMode ? 'gap-3.5' : 'gap-4')}>
      {inlineFocusedMode ? (
        dayHolidayStatus.isHoliday
          ? dayHolidayCard
          : activePeriodOfficialHoliday
            ? activePeriodOfficialHolidayCard
            : activePeriodEditor
      ) : (
        <>
          {/* Compact Date Picker & Leader Bar */}
          <div className="flex min-w-0 flex-col justify-between gap-3 rounded-2xl bg-muted/45 p-3.5 sm:flex-row sm:items-center">
            <div className="min-w-0 flex flex-col gap-0.5">
              <p className="text-[11px] font-bold tracking-wider text-muted-foreground uppercase">
                {isStaffViewer ? `Class ${leader.className} · Sem ${activeSemester}` : `Daily Periods · Sem ${activeSemester}`}
              </p>
              {classLeaders.length > 0 && (
                <p className="truncate text-xs text-muted-foreground">
                  Leaders:{' '}
                  {classLeaders.map((cl, idx) => (
                    <span key={cl.leaderId}>
                      {idx > 0 ? ' · ' : ''}
                      <strong className="text-[#0077CC] dark:text-[#0095F6]">
                        {cl.studentName}
                      </strong>
                    </span>
                  ))}
                </p>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <label
                htmlFor="leader-attendance-date"
                className="text-[11px] font-bold tracking-wider text-muted-foreground uppercase whitespace-nowrap"
              >
                Date
              </label>
              <CalendarDatePicker
                id="leader-attendance-date"
                value={selectedDate}
                disallowFuture
                maxDate={todayIso}
                onChange={(nextIso) => setSelectedDate(nextIso || getTodayDateString())}
                ariaLabel="Select attendance date from calendar"
                title="Attendance Date"
                className="h-9 rounded-full border border-border/60 bg-background px-3 text-xs"
              />
            </div>
          </div>

          {dayHolidayStatus.isHoliday ? (
            dayHolidayCard
          ) : (
            <>
          {/* Instant confirmation banner shown when period auto-collapses after Save */}
          {justSubmittedMessage && expandedPeriodIndex === null && (
            <div className="flex items-center justify-between gap-2 rounded-2xl bg-emerald-500/12 px-3.5 py-2.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
              <div className="flex min-w-0 items-center gap-2">
                <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{justSubmittedMessage}</span>
              </div>
              <button
                type="button"
                onClick={() => setJustSubmittedMessage(null)}
                aria-label="Dismiss message"
                className="flex size-7 shrink-0 items-center justify-center rounded-full hover:bg-emerald-500/15"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {/* Tap-to-Expand Period Accordion (mirrors Usthad Dashboard My Periods — zero scrolling!) */}
          <div className="flex min-w-0 flex-col gap-2">
            <p className="text-[11px] font-semibold text-muted-foreground">
              Tap a period to mark attendance — closes automatically on submit.
            </p>
            {teachingPeriods.map((period) => {
              const periodKey = `${selectedDate}__${leader.className}__${period.index}`
              const sub = submissions[periodKey]
              const periodOfficialHoliday = getOfficialHolidayForPeriod(
                leader.className,
                selectedDate,
                period.time,
                customNotices,
              )
              const isSubmitted = Boolean(sub)
              const hasConductedRecords = Boolean(
                sub &&
                  sub.sessionStatus !== 'not-held' &&
                  sub.sessionStatus !== 'substituted' &&
                  Object.keys(sub.records ?? {}).length > 0,
              )
              const isPeriodSubstituted = Boolean(
                sub?.sessionStatus === 'substituted' || sub?.substituteUsthad,
              )
              const periodUsthadLeave =
                !periodOfficialHoliday && !isPeriodSubstituted && !hasConductedRecords
                  ? getUsthadRegisteredLeaveForPeriod(period.teacher, selectedDate, period.time)
                  : null
              const sessionState = periodOfficialHoliday
                ? 'official-leave'
                : isPeriodSubstituted
                  ? 'substituted'
                  : periodUsthadLeave
                    ? 'not-held'
                    : (sub?.sessionStatus ?? (isSubmitted ? 'conducted' : 'pending'))
              const isExpanded = !periodOfficialHoliday && expandedPeriodIndex === period.index
              const isOwnedByRestrictedUsthad = restrictedUsthad
                ? doesUsthadMatchTeacherName(restrictedUsthad, period.teacher)
                : true
              const isPeriodLockedByUsthad =
                !periodOfficialHoliday && !isStaffViewer && isSubmissionRecordedByStaff(sub)
              const periodTimeLock = getAttendancePeriodTimeLockStatus(selectedDate, period.time)
              const isFuturePeriodLocked = !periodOfficialHoliday && periodTimeLock.isLocked
              const isButtonDisabled = Boolean(periodOfficialHoliday) || isFuturePeriodLocked

              return (
                <div key={period.index} className="min-w-0 flex flex-col">
                  <button
                    type="button"
                    disabled={isButtonDisabled}
                    aria-expanded={isExpanded && !isButtonDisabled}
                    onClick={() => {
                      if (isButtonDisabled) return
                      if (isExpanded) {
                        setExpandedPeriodIndex(null)
                      } else {
                        setSelectedPeriodIndex(period.index)
                        setExpandedPeriodIndex(period.index)
                        setJustSubmittedMessage(null)
                      }
                    }}
                    className={cn(
                      'flex w-full min-w-0 items-center justify-between gap-3 rounded-2xl px-3.5 py-3 text-left transition-all duration-150',
                      periodOfficialHoliday
                        ? 'cursor-not-allowed border border-amber-500/30 bg-amber-500/[0.09] text-foreground'
                        : isFuturePeriodLocked
                          ? 'cursor-not-allowed bg-muted/25 text-muted-foreground opacity-65'
                          : isExpanded
                            ? sessionState === 'not-held'
                              ? 'bg-red-600 text-white shadow-sm active:scale-[0.99]'
                              : 'bg-[#0095F6] text-white shadow-sm active:scale-[0.99]'
                            : sessionState === 'not-held'
                              ? 'bg-red-500/[0.08] text-foreground hover:bg-red-500/14 active:scale-[0.99]'
                              : !isOwnedByRestrictedUsthad
                                ? 'bg-muted/30 text-foreground opacity-80 hover:opacity-100 active:scale-[0.99]'
                                : 'bg-muted/45 text-foreground hover:bg-muted/75 active:scale-[0.99]',
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={cn(
                            'rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider',
                            periodOfficialHoliday
                              ? 'bg-amber-500/20 text-amber-800 dark:text-amber-300'
                              : isExpanded && !isFuturePeriodLocked
                                ? 'bg-white/20 text-white'
                                : isFuturePeriodLocked
                                  ? 'bg-muted text-muted-foreground'
                                  : 'bg-[#0095F6]/14 text-[#0077CC] dark:text-[#0095F6]',
                          )}
                        >
                          {period.label}
                        </span>
                        <span
                          className={cn(
                            'text-[11px] font-medium tabular-nums',
                            isExpanded && !isButtonDisabled ? 'text-white/85' : 'text-muted-foreground',
                          )}
                        >
                          {period.time}
                        </span>
                        {periodOfficialHoliday ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                            <Lock className="size-2.5" aria-hidden="true" />
                            Official Leave
                          </span>
                        ) : isFuturePeriodLocked ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
                            <Lock className="size-2.5" aria-hidden="true" />
                            Starts at {periodTimeLock.startLabel || period.time}
                          </span>
                        ) : sessionState === 'not-held' ? (
                          <span
                            className={cn(
                              'inline-flex items-center gap-1 text-[11px] font-semibold',
                              isExpanded ? 'text-white' : 'text-red-600 dark:text-red-400',
                            )}
                          >
                            <Ban className="size-3" aria-hidden="true" />
                            {isStaffViewer &&
                            isOwnedByRestrictedUsthad &&
                            periodUsthadLeave?.canUnlockSameDayReturn
                              ? 'Not Held · Tap to Unlock'
                              : 'Not Held'}
                          </span>
                        ) : isSubmitted ? (
                          <span
                            className={cn(
                              'inline-flex items-center gap-1 text-[11px] font-semibold',
                              isExpanded ? 'text-white' : 'text-emerald-600 dark:text-emerald-400',
                            )}
                          >
                            <CheckCircle2 className="size-3" aria-hidden="true" />
                            Saved
                          </span>
                        ) : (
                          <span
                            className={cn(
                              'inline-flex items-center gap-1 text-[11px] font-medium',
                              isExpanded ? 'text-white/90' : 'text-amber-600 dark:text-amber-400',
                            )}
                          >
                            <Clock className="size-3" aria-hidden="true" />
                            Pending
                          </span>
                        )}
                        {isPeriodLockedByUsthad && (
                          <span
                            className={cn(
                              'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold',
                              isExpanded
                                ? 'bg-white/20 text-white'
                                : 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
                            )}
                          >
                            <Lock className="size-2.5" aria-hidden="true" />
                            Locked by Usthad
                          </span>
                        )}
                      </div>

                      <div
                        className="mt-1 flex min-w-0 items-baseline justify-between gap-2"
                        dir={/[\u0600-\u06FF]/.test(period.subject) ? 'rtl' : 'ltr'}
                      >
                        <p
                          className={cn(
                            'truncate font-semibold',
                            /[\u0600-\u06FF]/.test(period.subject) ? 'font-arabic text-base' : 'text-sm',
                            isExpanded ? 'text-white' : 'text-foreground',
                          )}
                        >
                          {normalizeArabicTimetableText(period.subject) || '—'}
                        </p>
                      </div>

                      {periodOfficialHoliday ? (
                        <p className="mt-0.5 truncate text-[11px] font-medium text-amber-800 dark:text-amber-300">
                          {periodOfficialHoliday.title} · {periodOfficialHoliday.scheduleLabel}
                        </p>
                      ) : period.teacher.trim() ? (
                        <p
                          className={cn(
                            'mt-0.5 truncate text-xs',
                            isExpanded ? 'text-white/85' : 'text-muted-foreground',
                          )}
                        >
                          {period.teacher}
                          {restrictedUsthad && !isOwnedByRestrictedUsthad ? ' · View Only' : ''}
                        </p>
                      ) : null}
                    </div>

                    {periodOfficialHoliday ? (
                      <Lock
                        className="size-4 shrink-0 text-amber-700 dark:text-amber-300"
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

                  {isExpanded && !periodOfficialHoliday && (
                    <div className="mt-2 min-w-0 rounded-2xl border border-[#0095F6]/25 bg-card p-3 shadow-xs sm:p-4">
                      {activePeriodEditor}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
            </>
          )}
        </>
      )}

      <ParentReportModal
        student={reportStudent}
        onClose={() => setReportStudent(null)}
        initialDate={selectedDate}
        preparedByRole={effectiveRoleLabel}
        preparedByName={submittedByNameOverride ?? leader.name}
        preparedById={leaderId}
        livePeriodDraft={
          reportStudent && !isSessionNotHeld
            ? {
                periodIndex: activePeriod.index,
                status: draftRecords[reportStudent.id] ?? 'present',
                reason: draftReasons[reportStudent.id],
              }
            : undefined
        }
      />
      <ConfirmActionDialog
        open={confirmDeleteOpen}
        variant="delete"
        title={`Delete ${activePeriod.label} Attendance?`}
        description={`This will remove the saved attendance record for Class ${leader.className} · ${activePeriod.label} (${selectedDate}).`}
        confirmLabel="Delete"
        onConfirm={handleDeletePeriodSubmission}
        onCancel={() => setConfirmDeleteOpen(false)}
      />

      <ConfirmActionDialog
        open={confirmResetOpen}
        variant="restore"
        title={`Restore ${activePeriod.label} Attendance?`}
        description="Unsaved changes in this period will be discarded and restored to the previous state."
        confirmLabel="Restore"
        onConfirm={() => {
          handleResetPeriod()
          setConfirmResetOpen(false)
        }}
        onCancel={() => setConfirmResetOpen(false)}
      />
    </div>
  )

  if (inlineFocusedMode) {
    return (
      <div className="mt-2 rounded-2xl border border-[#0095F6]/25 bg-card p-3.5 shadow-xs sm:p-4">
        {contentBody}
      </div>
    )
  }

  return (
    <Panel
      id="class-attendance"
      eyebrow={eyebrowLabel ?? (isStaffViewer ? leader.className : 'Daily Register')}
      title="Period Attendance"
      icon={UserCheck}
      action={
        dayHolidayStatus.isHoliday ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/18 px-3 py-1 text-xs font-semibold text-amber-800 dark:text-amber-300">
            <Coffee className="size-3.5" aria-hidden="true" />
            {dayHolidayStatus.kind === 'friday'
              ? 'Friday Holiday'
              : dayHolidayStatus.kind === 'class-leave'
                ? 'Class Leave'
                : 'Official Leave'}
          </span>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            {periodStatusCountsForDate.officialLeave > 0 && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/18 px-3 py-1 text-xs font-semibold text-amber-800 dark:text-amber-300 tabular-nums">
                <Lock className="size-3.5" aria-hidden="true" />
                {periodStatusCountsForDate.officialLeave} Official Leave
              </span>
            )}
            {periodStatusCountsForDate.notHeld > 0 && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-red-500/15 px-3 py-1 text-xs font-semibold text-red-600 dark:text-red-400 tabular-nums">
                <Ban className="size-3.5" aria-hidden="true" />
                {periodStatusCountsForDate.notHeld} Not Held
              </span>
            )}
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#0095F6]/15 px-3 py-1 text-xs font-semibold text-[#0077CC] dark:text-[#0095F6] tabular-nums">
              <UserCheck className="size-3.5" aria-hidden="true" />
              {periodStatusCountsForDate.totalSubmitted}/{teachingPeriodsCount} Periods
            </span>
          </div>
        )
      }
    >
      {contentBody}
    </Panel>
  )
}
