'use client'

import { useEffect, useMemo, useState } from 'react'
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth'
import {
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
  type Timestamp,
} from 'firebase/firestore'
import {
  AlertCircle,
  CalendarClock,
  Check,
  CheckCircle2,
  ClipboardList,
  Clock,
  Filter,
  Lock,
  LogIn,
  LogOut,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
} from 'lucide-react'
import { ThemeSelect } from '@/components/ui/theme-select'
import {
  CalendarDatePicker,
  CalendarMonthYearPicker,
  ClockTimePicker,
} from '@/components/ui/calendar-time-pickers'
import {
  ABSENT_REASONS,
  ATTENDANCE_LEAVE_REASONS,
  LEAVE_RECORDS_UPDATED_EVENT,
  OFFICIAL_CLASS_USTHADS,
  OFFICIAL_LAUNCH_TIMESTAMP_MS,
  ensureCleanLaunchStorage,
  ensureStudentLeavesRtdbSync,
  getActiveAcademyClosure,
  getAvailableYears,
  getCanonicalUsthadId,
  getCleanLeaveReason,
  getEffectiveStudentAttendance,
  getLeaveCycleActorAttribution,
  getLeaveReturnCooldownStatus,
  getStudentLeaveExecutiveRecipientIds,
  getStudentLeavePrincipalOnlyRecipientIds,
  hasInstitutionWideLeaveAuthority,
  isClassOnOfficialHolidayNowOrDate,
  isLeaveDateTimeInFuture,
  leaveReasons,
  loadAttendanceOverrides,
  loadCustomNotices,
  loadPeriodAttendanceSubmissions,
  pairLeaveAndReturnCycles,
  publishCampusNotification,
  saveStudentLeaveRecordsLocalAndSync,
  type AttendanceOverrideMap,
  type Notice,
  type PeriodAttendanceSubmission,
  type Student,
} from '@/components/dashboard/data'
import {
  lockStudentLeavePermission,
  requestStudentLeavePermission,
  useStudentLeavePermission,
} from '@/components/dashboard/leave-permission-store'
import { Panel, fieldClassName } from '@/components/dashboard/panel'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
} from '@/src/lib/firebase'
import { cn } from '@/lib/utils'

const MAX_WORDS = 1000
const MIN_RETURN_HOURS = 12
const MIN_RETURN_DELAY_MS = MIN_RETURN_HOURS * 60 * 60 * 1000

const MONTHS = [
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
type MonthShort = (typeof MONTHS)[number]

const PERIODS = ['AM', 'PM'] as const
type Meridiem = (typeof PERIODS)[number]

export type DateValue = {
  day: string
  month: MonthShort
  year: string
}

export type Time12Value = {
  hour: string
  minute: string
  period: Meridiem
}

type Tab = 'application' | 'return'

export interface SavedLeaveEntry {
  id: string
  uid: string
  studentId: string
  studentName: string
  admissionNo: string
  recordType: Tab
  dateString: string
  timeString: string
  reason: string
  details: string
  recordedById?: string
  recordedByName?: string
  recordedByRole?: string
  status: 'pending' | 'recorded'
  createdAtMs: number
  syncedToCloud: boolean
}

const tabs: { id: Tab; label: string; icon: typeof LogOut }[] = [
  { id: 'application', label: 'Leave Registration', icon: LogOut },
  { id: 'return', label: 'Return Registry', icon: LogIn },
]

function countWords(text: string) {
  const trimmed = text.trim()
  return trimmed ? trimmed.split(/\s+/).length : 0
}

function sanitizeId(raw: string) {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 120) || `leave_${Date.now()}`
}

function pad(value: number) {
  return String(value).padStart(2, '0')
}

function formatTimestampToParts(ms: number): {
  date: DateValue
  time: Time12Value
  dateString: string
  timeString: string
} {
  const d = new Date(ms)
  const hours24 = d.getHours()
  const period: Meridiem = hours24 >= 12 ? 'PM' : 'AM'
  const hours12 = hours24 % 12 || 12
  const date: DateValue = {
    day: pad(d.getDate()),
    month: MONTHS[d.getMonth()],
    year: String(d.getFullYear()),
  }
  const time: Time12Value = {
    hour: pad(hours12),
    minute: pad(d.getMinutes()),
    period,
  }
  return {
    date,
    time,
    dateString: `${date.day} ${date.month} ${date.year}`,
    timeString: `${time.hour}:${time.minute} ${time.period}`,
  }
}

export function getCurrentDateTime(): { date: DateValue; time: Time12Value } {
  const { date, time } = formatTimestampToParts(Date.now())
  return { date, time }
}

function parseDateTimeToMs(dateString: string, timeString: string, fallbackMs: number): number {
  const dateParts = dateString.trim().split(/\s+/)
  const timeParts = timeString.trim().split(/[:\s]+/)
  if (dateParts.length === 3 && timeParts.length === 3) {
    const day = Number.parseInt(dateParts[0], 10)
    const monthIdx = MONTHS.indexOf(dateParts[1] as MonthShort)
    const year = Number.parseInt(dateParts[2], 10)
    let hour = Number.parseInt(timeParts[0], 10)
    const minute = Number.parseInt(timeParts[1], 10)
    const period = timeParts[2]?.toUpperCase()
    if (
      !Number.isNaN(day) &&
      monthIdx >= 0 &&
      !Number.isNaN(year) &&
      !Number.isNaN(hour) &&
      !Number.isNaN(minute)
    ) {
      if (period === 'PM' && hour < 12) hour += 12
      if (period === 'AM' && hour === 12) hour = 0
      return new Date(year, monthIdx, day, hour, minute, 0, 0).getTime()
    }
  }
  return fallbackMs
}

function parseDateOnlyToDayStartMs(dateString: string, fallbackMs: number): number {
  const dateParts = dateString.trim().split(/\s+/)
  if (dateParts.length === 3) {
    const day = Number.parseInt(dateParts[0], 10)
    const monthIdx = MONTHS.indexOf(dateParts[1] as MonthShort)
    const year = Number.parseInt(dateParts[2], 10)
    if (!Number.isNaN(day) && monthIdx >= 0 && !Number.isNaN(year)) {
      return new Date(year, monthIdx, day, 0, 0, 0, 0).getTime()
    }
  }
  const fallback = new Date(fallbackMs)
  return new Date(
    fallback.getFullYear(),
    fallback.getMonth(),
    fallback.getDate(),
    0,
    0,
    0,
    0,
  ).getTime()
}

function getNextCalendarDayStartMs(dayStartMs: number): number {
  const d = new Date(dayStartMs)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 0, 0, 0, 0).getTime()
}

export function LeaveRegister({
  student,
  onLeaveStatusChange,
}: {
  student: Student
  onLeaveStatusChange?: (isOnLeave: boolean) => void
}) {
  const [activeTab, setActiveTab] = useState<Tab>('application')
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null)
  const [authReady, setAuthReady] = useState(false)
  const [cloudEntries, setCloudEntries] = useState<SavedLeaveEntry[]>([])
  const [localEntries, setLocalEntries] = useState<SavedLeaveEntry[]>([])
  const [customNotices, setCustomNotices] = useState<Notice[]>([])
  const [clockTick, setClockTick] = useState(() => Date.now())
  const [requestSending, setRequestSending] = useState(false)
  const [justSubmittedNotice, setJustSubmittedNotice] = useState<string | null>(null)

  const permission = useStudentLeavePermission(student)
  const closureStatus = useMemo(
    () => getActiveAcademyClosure(customNotices, student.className, clockTick),
    [customNotices, student.className, clockTick],
  )
  const holidayStatus = useMemo(
    () => isClassOnOfficialHolidayNowOrDate(student.className, undefined, customNotices, clockTick),
    [student.className, customNotices, clockTick],
  )
  const isAcademyClosed = closureStatus.isClosed || holidayStatus.isHoliday

  const safeStudentId = sanitizeId(student.id)
  const activeUid = firebaseUser ? firebaseUser.uid : `portal_${safeStudentId}`
  const storageKey = `ics_leave_records_v2_${safeStudentId}`

  useEffect(() => {
    const syncNotices = () => setCustomNotices(loadCustomNotices())
    syncNotices()
    const timer = window.setInterval(() => setClockTick(Date.now()), 60_000)
    window.addEventListener('ics-notices-updated', syncNotices)
    window.addEventListener('storage', syncNotices)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('ics-notices-updated', syncNotices)
      window.removeEventListener('storage', syncNotices)
    }
  }, [])

  useEffect(() => {
    ensureStudentLeavesRtdbSync()
    const syncLocalLeaves = () => {
      try {
        ensureCleanLaunchStorage()
        const saved = window.localStorage.getItem(storageKey)
        if (saved) {
          const parsed = JSON.parse(saved) as SavedLeaveEntry[]
          if (Array.isArray(parsed)) {
            setLocalEntries(parsed)
            return
          }
        }
        setLocalEntries([])
      } catch {
        // Ignore storage read errors
      }
    }
    syncLocalLeaves()
    window.addEventListener(LEAVE_RECORDS_UPDATED_EVENT, syncLocalLeaves)
    window.addEventListener('storage', syncLocalLeaves)
    return () => {
      window.removeEventListener(LEAVE_RECORDS_UPDATED_EVENT, syncLocalLeaves)
      window.removeEventListener('storage', syncLocalLeaves)
    }
  }, [storageKey])

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user)
      setAuthReady(true)
    })
    return () => unsubscribe()
  }, [])

  useEffect(() => {
    if (!authReady || !firebaseUser) return

    const path = 'leaveRecords'
    const q = query(
      collection(db, path),
      where('uid', '==', activeUid),
      where('studentId', '==', safeStudentId),
    )
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const items: SavedLeaveEntry[] = snapshot.docs
          .map((docSnap): SavedLeaveEntry => {
            const data = docSnap.data()
            const createdAt = data.createdAt as Timestamp | undefined
            return {
              id: docSnap.id,
              uid: String(data.uid ?? activeUid),
              studentId: String(data.studentId ?? safeStudentId),
              studentName: String(data.studentName ?? student.name),
              admissionNo: String(data.admissionNo ?? student.admissionNo),
              recordType: data.recordType === 'return' ? 'return' : 'application',
              dateString: String(data.dateString ?? ''),
              timeString: String(data.timeString ?? ''),
              reason: String(data.reason ?? ''),
              details: String(data.details ?? ''),
              status: data.status === 'recorded' ? 'recorded' : 'pending',
              createdAtMs: createdAt?.toMillis ? createdAt.toMillis() : Date.now(),
              syncedToCloud: true,
            }
          })
          .filter((entry) => entry.createdAtMs >= OFFICIAL_LAUNCH_TIMESTAMP_MS)
        items.sort((a, b) => b.createdAtMs - a.createdAtMs)
        setCloudEntries(items)
      },
      (error) => {
        const msg = error instanceof Error ? error.message : String(error)
        if (msg.includes('permission') || msg.includes('insufficient')) {
          try {
            handleFirestoreError(error, OperationType.LIST, path)
          } catch {
            // Logged by handleFirestoreError
          }
        }
      },
    )

    return () => unsubscribe()
  }, [authReady, firebaseUser, activeUid, safeStudentId, student.admissionNo, student.name])

  async function recordLeaveEntry(
    entry: Omit<SavedLeaveEntry, 'id' | 'uid' | 'createdAtMs' | 'syncedToCloud'>,
  ) {
    const grantedByName = permission?.grantedByName?.trim() || ''
    const grantedById = permission?.grantedById?.trim() || ''
    const grantedByUsthad = grantedById
      ? OFFICIAL_CLASS_USTHADS.find(
          (u) => getCanonicalUsthadId(u.id) === getCanonicalUsthadId(grantedById),
        )
      : undefined
    const grantedByRole =
      permission?.grantedByRole === 'principal'
        ? 'Principal'
        : grantedByName
          ? 'Usthad'
          : undefined

    const recordId = sanitizeId(`leave_${safeStudentId}_${Date.now()}`)
    const nextItem: SavedLeaveEntry = {
      ...entry,
      id: recordId,
      uid: activeUid,
      recordedById: grantedById || undefined,
      recordedByName: grantedByName || undefined,
      recordedByRole: grantedByRole,
      createdAtMs: Date.now(),
      syncedToCloud: Boolean(firebaseUser),
    }

    setLocalEntries((prev) => {
      const updated = [nextItem, ...prev]
      saveStudentLeaveRecordsLocalAndSync(student.id, updated)
      return updated
    })

    const grantedByIsExec =
      permission?.grantedByRole === 'principal' ||
      hasInstitutionWideLeaveAuthority(grantedByUsthad)
    const isClassUsthadApprovedLeave =
      entry.recordType === 'application' && Boolean(grantedById) && !grantedByIsExec
    const grantedSuffix = grantedByName
      ? entry.recordType === 'return'
        ? ` — Approved by ${grantedByName}`
        : ` — Leave granted by ${grantedByName}`
      : ''

    publishCampusNotification({
      type: 'leave',
      category: isClassUsthadApprovedLeave
        ? 'student-leave-principal-only'
        : 'student-leave-exec-only',
      targetRecipientIds: isClassUsthadApprovedLeave
        ? getStudentLeavePrincipalOnlyRecipientIds()
        : getStudentLeaveExecutiveRecipientIds(),
      targetStaffOnly: true,
      title:
        entry.recordType === 'return'
          ? `Campus Return • ${student.name}`
          : `Student Leave • ${student.name}`,
      message:
        entry.recordType === 'return'
          ? `${student.name} (${student.className}) registered return on ${entry.dateString} at ${entry.timeString}${grantedSuffix}.`
          : `${student.name} (${student.className}) registered leave (${entry.reason}) on ${entry.dateString} at ${entry.timeString}${grantedSuffix}.`,
      actorId: student.id,
      actorName: student.name,
      href: '#leave',
    })

    if (!firebaseUser) {
      await lockStudentLeavePermission({ student, consumed: true })
      setJustSubmittedNotice(
        entry.recordType === 'return'
          ? 'Return registered. Access locked automatically.'
          : 'Leave registered. Access locked automatically.',
      )
      return
    }

    const path = `leaveRecords/${recordId}`
    try {
      await setDoc(doc(db, 'leaveRecords', recordId), {
        uid: activeUid,
        studentId: safeStudentId,
        studentName: entry.studentName.slice(0, 120),
        admissionNo: entry.admissionNo.slice(0, 40),
        recordType: entry.recordType,
        dateString: entry.dateString.slice(0, 40),
        timeString: entry.timeString.slice(0, 20),
        reason: entry.reason.slice(0, 120),
        details: entry.details.slice(0, 6000),
        status: entry.status,
        createdAt: serverTimestamp(),
      })
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error)
      if (msg.includes('permission') || msg.includes('insufficient')) {
        try {
          handleFirestoreError(error, OperationType.CREATE, path)
        } catch {
          // Logged by handleFirestoreError; local entry remains visible
        }
      }
    } finally {
      await lockStudentLeavePermission({ student, consumed: true })
      setJustSubmittedNotice(
        entry.recordType === 'return'
          ? 'Return registered. Access locked automatically.'
          : 'Leave registered. Access locked automatically.',
      )
    }
  }

  // Sync Period Attendance & Monthly Attendance Overrides for unified Leave & Absent Search
  const [periodSubmissions, setPeriodSubmissions] = useState<
    Record<string, PeriodAttendanceSubmission>
  >({})
  const [attendanceOverrides, setAttendanceOverrides] = useState<AttendanceOverrideMap>({})

  // Search & Filter State for Leave & Absent History
  const [searchQuery, setSearchQuery] = useState('')
  const [filterMonth, setFilterMonth] = useState<string>('all')
  const [filterYear, setFilterYear] = useState<string>('all')
  const [filterDay, setFilterDay] = useState<string>('all')
  const [filterPeriodTime, setFilterPeriodTime] = useState<string>('all')
  const [filterRecordCategory, setFilterRecordCategory] = useState<
    'all' | 'leave-departure' | 'campus-return' | 'period-absent-leave' | 'monthly-absent-leave'
  >('all')
  const [showAllMatchingRecords, setShowAllMatchingRecords] = useState(false)

  useEffect(() => {
    function syncAttendanceRecords() {
      setPeriodSubmissions(loadPeriodAttendanceSubmissions())
      setAttendanceOverrides(loadAttendanceOverrides())
    }
    syncAttendanceRecords()
    window.addEventListener('ics-period-attendance-updated', syncAttendanceRecords)
    window.addEventListener('ics-attendance-updated', syncAttendanceRecords)
    window.addEventListener('storage', syncAttendanceRecords)
    return () => {
      window.removeEventListener('ics-period-attendance-updated', syncAttendanceRecords)
      window.removeEventListener('ics-attendance-updated', syncAttendanceRecords)
      window.removeEventListener('storage', syncAttendanceRecords)
    }
  }, [])

  const displayedEntries = useMemo(() => {
    const combined =
      cloudEntries.length > 0
        ? [
            ...cloudEntries,
            ...localEntries.filter((le) => !cloudEntries.some((ce) => ce.id === le.id)),
          ]
        : localEntries
    return [...combined].sort((a, b) => b.createdAtMs - a.createdAtMs)
  }, [cloudEntries, localEntries])

  const latestEntry = displayedEntries[0] ?? null
  const isOnLeave = latestEntry?.recordType === 'application'
  const activeLeaveEntry = isOnLeave ? latestEntry : null
  const latestApplicationEntry =
    displayedEntries.find((item) => item.recordType === 'application') ?? null
  const latestReturnEntry =
    displayedEntries.find((item) => item.recordType === 'return') ?? null

  useEffect(() => {
    onLeaveStatusChange?.(isOnLeave)
  }, [isOnLeave, onLeaveStatusChange])

  const isPermissionAllowed = permission.status === 'allowed' && permission.allowedAction !== 'none'
  const isReRegisterMode = isPermissionAllowed && permission.allowedAction === 'reregister'
  const allowedTab: Tab | null = !isPermissionAllowed
    ? null
    : permission.allowedAction === 'leave'
      ? 'application'
      : permission.allowedAction === 'return'
        ? 'return'
        : permission.reregisterType === 'return'
          ? 'return'
          : 'application'

  useEffect(() => {
    if (allowedTab) {
      setActiveTab(allowedTab)
      setJustSubmittedNotice(null)
    }
  }, [allowedTab])

  async function handleRequestPermission(requestType: 'leave' | 'return') {
    setRequestSending(true)
    setJustSubmittedNotice(null)
    try {
      await requestStudentLeavePermission({ student, action: requestType })
    } finally {
      setRequestSending(false)
    }
  }

  // Build unified searchable items across Leave Register, Period Absents/Leaves, and Monthly Absents/Leaves
  const unifiedHistoryItems = useMemo(() => {
    type UnifiedRecordItem = {
      id: string
      category: 'leave-departure' | 'campus-return' | 'period-absent-leave' | 'monthly-absent-leave'
      badgeLabel: string
      badgeTone: 'red' | 'emerald' | 'amber' | 'cyan'
      title: string
      reason: string
      details: string
      grantedByLabel?: string | null
      differentReturnByLabel?: string | null
      dateLabel: string
      timeLabel: string
      returnDateLabel?: string
      returnTimeLabel?: string
      dayStr: string
      monthShort: string
      yearStr: string
      sortMs: number
    }

    const items: UnifiedRecordItem[] = []

    // 1. Leave Register Entries — paired Leave Departure + matching Campus Return in ONE unified card
    const pairedLeaveCycles = pairLeaveAndReturnCycles(displayedEntries, (e) => e.studentId)
    for (const cycle of pairedLeaveCycles) {
      const dep = cycle.departure
      const ret = cycle.returnEntry
      const primary = dep ?? ret
      if (!primary) continue
      const parts = primary.dateString.trim().split(/\s+/)
      const dayStr = (parts[0] ?? '').padStart(2, '0')
      const monthShort = parts[1] ?? ''
      const yearStr = parts[2] ?? '2026'
      const depReason = getCleanLeaveReason(dep?.reason) || 'Leave'
      const retReason = getCleanLeaveReason(ret?.reason) || 'Returned'
      const { grantedByLabel, differentReturnByLabel } = getLeaveCycleActorAttribution(dep, ret)

      if (dep && ret) {
        items.push({
          id: `lr-${cycle.cycleId}`,
          category: 'campus-return',
          badgeLabel: 'Leave & Returned',
          badgeTone: 'emerald',
          title: `Personal Leave — ${depReason}`,
          reason: `Departed ${dep.dateString} · ${dep.timeString} → Returned ${ret.dateString} · ${ret.timeString}`,
          details:
            [dep.details, ret.details].filter(Boolean).join(' • ') ||
            'Outpass departure & verified campus return',
          grantedByLabel,
          differentReturnByLabel,
          dateLabel: dep.dateString,
          timeLabel: dep.timeString,
          returnDateLabel: ret.dateString,
          returnTimeLabel: ret.timeString,
          dayStr,
          monthShort,
          yearStr,
          sortMs: cycle.latestAtMs,
        })
      } else if (dep) {
        items.push({
          id: `lr-${cycle.cycleId}`,
          category: 'leave-departure',
          badgeLabel: 'On Leave',
          badgeTone: 'red',
          title: `Personal Leave — ${depReason}`,
          reason: depReason,
          details: dep.details || 'Outpass registered in Leave Register (Not yet returned)',
          grantedByLabel,
          differentReturnByLabel: null,
          dateLabel: dep.dateString,
          timeLabel: dep.timeString,
          dayStr,
          monthShort,
          yearStr,
          sortMs: cycle.latestAtMs,
        })
      } else if (ret) {
        items.push({
          id: `lr-${cycle.cycleId}`,
          category: 'campus-return',
          badgeLabel: 'Campus Return',
          badgeTone: 'emerald',
          title: 'Returned to Academy Campus',
          reason: retReason,
          details: ret.details || 'Verified return to campus',
          grantedByLabel: null,
          differentReturnByLabel,
          dateLabel: ret.dateString,
          timeLabel: ret.timeString,
          dayStr,
          monthShort,
          yearStr,
          sortMs: cycle.latestAtMs,
        })
      }
    }

    // 2. Period-by-Period Absent & Leave Records for this student
    for (const sub of Object.values(periodSubmissions)) {
      if (sub.className !== student.className) continue
      const stStatus = sub.records?.[student.id]
      if (stStatus !== 'absent' && stStatus !== 'leave') continue

      const reason =
        sub.reasons?.[student.id] ??
        (stStatus === 'absent' ? ABSENT_REASONS[0] : ATTENDANCE_LEAVE_REASONS[0])
      const [yStr, mNumStr, dStr] = sub.date.split('-')
      const mIdx = Math.max(0, Math.min(11, (Number(mNumStr) || 1) - 1))
      const monthShort = MONTHS[mIdx] ?? 'Oct'
      const dayFormatted = `${(dStr ?? '01').padStart(2, '0')} ${monthShort} ${yStr ?? '2026'}`

      items.push({
        id: `prd-${sub.key}-${student.id}`,
        category: 'period-absent-leave',
        badgeLabel: stStatus === 'absent' ? `Period Absent (${sub.periodLabel})` : `Period Leave (${sub.periodLabel})`,
        badgeTone: stStatus === 'absent' ? 'red' : 'amber',
        title: `${sub.subject} • ${sub.periodLabel}`,
        reason,
        details: `Usthad: ${sub.teacher} • Marked by ${sub.submittedByName} (${sub.submittedByLeaderId})`,
        dateLabel: dayFormatted,
        timeLabel: sub.periodTime,
        dayStr: (dStr ?? '01').padStart(2, '0'),
        monthShort,
        yearStr: yStr ?? '2026',
        sortMs: new Date(sub.submittedAt || sub.date).getTime() || Date.now(),
      })
    }

    // 3. Monthly Attendance Absent & Student Personal Leave Records
    const effective = getEffectiveStudentAttendance(student, attendanceOverrides)
    for (const m of effective.monthlyAttendance) {
      if (m.absent === 0 && m.leave === 0) continue
      const ov = attendanceOverrides[`${student.id}__${m.id}`]
      const absReason = m.absent > 0 ? (ov?.absentReason ?? ABSENT_REASONS[0]) : null
      const lvReason = m.leave > 0 ? (ov?.leaveReason ?? ATTENDANCE_LEAVE_REASONS[0]) : null
      const combinedReason = [
        absReason ? `Absent (${m.absent}d): ${absReason}` : null,
        lvReason ? `Personal Leave (${m.leave}d): ${lvReason}` : null,
      ]
        .filter(Boolean)
        .join(' • ')

      items.push({
        id: `mth-${student.id}-${m.id}`,
        category: 'monthly-absent-leave',
        badgeLabel: `Monthly Record (${m.shortMonth} ${m.year})`,
        badgeTone: 'cyan',
        title: `${m.month} ${m.year} — ${m.absent}d Absent, ${m.leave}d Personal Leave`,
        reason: combinedReason,
        details: `${m.workingDays} Working Days (${m.present}d Present • ${m.officialHolidayDays}d Official Holiday Excluded)`,
        dateLabel: `${m.month} ${m.year}`,
        timeLabel: 'Monthly Summary',
        dayStr: 'all',
        monthShort: m.shortMonth,
        yearStr: String(m.year),
        sortMs: new Date(`${m.id}-15T12:00:00`).getTime(),
      })
    }

    return items.sort((a, b) => b.sortMs - a.sortMs)
  }, [displayedEntries, periodSubmissions, student, attendanceOverrides])

  const hasActiveSearchOrFilter =
    searchQuery.trim().length > 0 ||
    filterMonth !== 'all' ||
    filterYear !== 'all' ||
    filterDay !== 'all' ||
    filterPeriodTime !== 'all' ||
    filterRecordCategory !== 'all'

  const filteredHistoryItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return unifiedHistoryItems.filter((item) => {
      if (filterRecordCategory !== 'all' && item.category !== filterRecordCategory) return false
      if (filterMonth !== 'all' && item.monthShort !== filterMonth) return false
      if (filterYear !== 'all' && item.yearStr !== filterYear) return false
      if (filterDay !== 'all' && item.dayStr !== filterDay) return false
      if (filterPeriodTime !== 'all') {
        const tUpper = item.timeLabel.toUpperCase()
        if (!tUpper.includes(filterPeriodTime.toUpperCase())) return false
      }
      if (!q) return true
      return (
        item.title.toLowerCase().includes(q) ||
        item.reason.toLowerCase().includes(q) ||
        item.details.toLowerCase().includes(q) ||
        item.dateLabel.toLowerCase().includes(q) ||
        item.timeLabel.toLowerCase().includes(q) ||
        item.badgeLabel.toLowerCase().includes(q)
      )
    })
  }, [
    unifiedHistoryItems,
    searchQuery,
    filterRecordCategory,
    filterMonth,
    filterYear,
    filterDay,
    filterPeriodTime,
  ])

  return (
    <Panel
      id="leave"
      eyebrow="Movement"
      title="Leave"
      icon={ClipboardList}
      action={
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold tracking-wide',
              isAcademyClosed
                ? 'bg-amber-500/15 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300'
                : isOnLeave
                  ? 'bg-red-500/15 text-red-600 dark:bg-red-500/20 dark:text-red-400'
                  : 'bg-emerald-500/15 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-400',
            )}
          >
            <span
              className={cn(
                'size-2 rounded-full',
                isAcademyClosed
                  ? 'bg-amber-500 animate-pulse'
                  : isOnLeave
                    ? 'bg-red-500 animate-pulse'
                    : 'bg-emerald-500',
              )}
              aria-hidden="true"
            />
            {isAcademyClosed ? 'Academy Closed' : isOnLeave ? 'On Leave' : 'At Academy'}
          </span>
        </div>
      }
    >
      {/* 1. CURRENT ACTIVE LEAVE STATUS & REASON BANNER */}
      <div
        className={cn(
          'mb-5 flex flex-col justify-between gap-3 rounded-2xl p-4 sm:flex-row sm:items-center',
          isOnLeave && activeLeaveEntry
            ? 'bg-red-500/10'
            : 'bg-emerald-500/10',
        )}
      >
        <div className="flex items-start gap-3">
          <span
            className={cn(
              'mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl',
              isOnLeave
                ? 'bg-red-500/20 text-red-600 dark:text-red-400'
                : 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-400',
            )}
          >
            <CalendarClock className="size-5" aria-hidden="true" />
          </span>
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-bold tracking-wider uppercase text-muted-foreground">
                Current Campus Status
              </span>
              <span
                className={cn(
                  'rounded-full px-2 py-0.5 text-[11px] font-bold',
                  isOnLeave
                    ? 'bg-red-500/20 text-red-700 dark:text-red-300'
                    : 'bg-emerald-500/20 text-emerald-800 dark:text-emerald-400',
                )}
              >
                {isOnLeave ? 'Currently On Leave' : 'Present At Academy'}
              </span>
            </div>

            {isOnLeave && activeLeaveEntry ? (
              <div className="text-xs leading-relaxed text-foreground">
                <p className="text-sm font-semibold text-red-700 dark:text-red-300">
                  Active Leave Reason: <span className="underline decoration-red-500/40 underline-offset-4">{activeLeaveEntry.reason}</span>
                </p>
                <p className="mt-0.5 text-muted-foreground">
                  Departed on{' '}
                  <strong className="font-mono text-foreground">{activeLeaveEntry.dateString}</strong> at{' '}
                  <strong className="font-mono text-foreground">{activeLeaveEntry.timeString}</strong>
                  {activeLeaveEntry.details ? ` • Note: ${activeLeaveEntry.details}` : ''}
                </p>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                {student.name} is currently at the academy campus.
                {latestReturnEntry
                  ? ` Last returned on ${latestReturnEntry.dateString} at ${latestReturnEntry.timeString}.`
                  : ' No active personal leave outpass is currently open.'}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* 1.5 OFFICIAL ACADEMY HOLIDAY LOCKOUT BANNER (WHEN LIVE) */}
      {isAcademyClosed ? (
        <div className="mb-5 flex items-start gap-3 rounded-2xl border border-red-500/25 bg-muted/50 p-4 text-xs">
          <Lock className="mt-0.5 size-4 shrink-0 text-red-600 dark:text-red-400" aria-hidden="true" />
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-bold text-foreground">
                Official Academy Holiday — Leave Registration Disabled
              </p>
              <span className="rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-bold text-white uppercase">
                On Leave
              </span>
            </div>
            <p className="text-muted-foreground">
              {closureStatus.primaryNotice?.title || holidayStatus.title || 'Official Holiday'}
              {closureStatus.returnLabel || holidayStatus.returnLabel
                ? ` · Return: ${closureStatus.returnLabel || holidayStatus.returnLabel}`
                : ''}
              . Leave registration and attendance marking are locked for {student.className} during official holidays.
            </p>
          </div>
        </div>
      ) : null}

      {/* 2. USTHAD / PRINCIPAL PERMISSION GATE */}
      {isAcademyClosed ? null : !isPermissionAllowed ? (
        <div className="mb-5 rounded-2xl border border-border/60 bg-muted/45 p-5">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div className="flex items-start gap-3">
              <span
                className={cn(
                  'mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-xl',
                  permission.status === 'requested'
                    ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300'
                    : 'bg-muted text-muted-foreground',
                )}
              >
                {permission.status === 'requested' ? (
                  <Clock className="size-5" aria-hidden="true" />
                ) : (
                  <Lock className="size-5" aria-hidden="true" />
                )}
              </span>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-bold text-foreground">Permission Required</h3>
                  <span
                    className={cn(
                      'rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide',
                      permission.status === 'requested'
                        ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                        : 'bg-muted text-muted-foreground',
                    )}
                  >
                    {permission.status === 'requested' ? 'Requested' : 'Locked'}
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {permission.status === 'requested'
                    ? 'Request sent to Principal, Swadr & Staff Secretary. Registration will unlock as soon as approved.'
                    : 'Only the Principal, Swadr, or Staff Secretary can approve student leave & return permissions. Send a request below to unlock your form.'}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <Button
                type="button"
                disabled={requestSending}
                onClick={() => handleRequestPermission(isOnLeave ? 'return' : 'leave')}
                className="h-10 rounded-full px-5 text-xs font-semibold"
              >
                <Send className="mr-1.5 size-3.5" aria-hidden="true" />
                {permission.status === 'requested'
                  ? 'Requested'
                  : isOnLeave
                    ? 'Request Return'
                    : 'Request Leave'}
              </Button>
            </div>
          </div>

          {justSubmittedNotice ? (
            <div className="mt-4">
              <SuccessMessage message={justSubmittedNotice} />
            </div>
          ) : null}
        </div>
      ) : (
        <>
          {/* Active One-Time Permission Banner */}
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-emerald-500/12 px-4 py-3 text-xs">
            <div className="flex items-center gap-2.5">
              {isReRegisterMode ? (
                <RotateCcw className="size-4 shrink-0 text-[#0077CC] dark:text-[#0095F6]" aria-hidden="true" />
              ) : (
                <ShieldCheck className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              )}
              <div>
                <span className="font-bold text-foreground">
                  {isReRegisterMode
                    ? 'Re-Register Unlocked'
                    : allowedTab === 'return'
                      ? 'Return Unlocked'
                      : 'Leave Unlocked'}
                </span>
                <span className="ml-2 text-muted-foreground">
                  Allowed by {permission.grantedByName || 'Class Usthad'} • One-time access
                </span>
              </div>
            </div>
            <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-300">
              {isReRegisterMode ? 'Re-Register' : 'Allowed'}
            </span>
          </div>

          {/* Tabs */}
          <div
            role="tablist"
            aria-label="Leave register"
            className="mb-5 grid grid-cols-2 gap-1.5 rounded-2xl bg-muted p-1"
          >
            {tabs.map((tab) => {
              const selected = activeTab === tab.id
              const disabledTab = !isReRegisterMode && allowedTab !== tab.id
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  disabled={disabledTab}
                  id={`leave-tab-${tab.id}`}
                  aria-selected={selected}
                  aria-controls={`leave-panel-${tab.id}`}
                  onClick={() => {
                    if (!disabledTab) setActiveTab(tab.id)
                  }}
                  className={cn(
                    'flex h-10 min-w-0 items-center justify-center gap-1.5 sm:gap-2 rounded-xl px-2 sm:px-3 text-xs sm:text-sm font-semibold transition-all duration-150 outline-none active:scale-[0.98]',
                    selected
                      ? 'bg-[#0095F6] text-white'
                      : disabledTab
                        ? 'cursor-not-allowed opacity-40 text-muted-foreground'
                        : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  <tab.icon className="size-3.5 sm:size-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{tab.label}</span>
                </button>
              )
            })}
          </div>

          <div
            role="tabpanel"
            id={`leave-panel-${activeTab}`}
            aria-labelledby={`leave-tab-${activeTab}`}
            className="animate-in fade-in-0 slide-in-from-bottom-1 duration-300"
            key={`${activeTab}-${student.id}`}
          >
            {activeTab === 'application' ? (
              <LeaveApplicationForm
                student={student}
                isOnLeave={isOnLeave}
                isReRegister={isReRegisterMode}
                latestApplicationEntry={latestApplicationEntry}
                onRecord={recordLeaveEntry}
              />
            ) : (
              <ReturnRegistryForm
                student={student}
                activeLeaveEntry={activeLeaveEntry}
                isReRegister={isReRegisterMode}
                onRecord={recordLeaveEntry}
              />
            )}
          </div>
        </>
      )}

      {/* 3. SEARCH & FILTER LEAVE, RETURN & ABSENT HISTORY (No Delete Buttons) */}
      <div className="mt-6 border-t border-border/50 pt-5">
        <div className="mb-3 flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
          <div>
            <h3 className="flex items-center gap-1.5 text-xs font-bold tracking-wider text-foreground uppercase">
              <Filter className="size-3.5 text-[#0095F6]" aria-hidden="true" />
              Search & Filter Leave / Absent Records
            </h3>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              Search by Month, Year, Date/Day, Time, or Reason to view when you took leave or were marked absent.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowAllMatchingRecords((prev) => !prev)}
            className="self-start rounded-full bg-muted px-3.5 py-1.5 text-xs font-semibold text-foreground transition-colors hover:bg-[#0095F6] hover:text-white active:scale-95 sm:self-auto"
          >
            {showAllMatchingRecords || hasActiveSearchOrFilter
              ? `Showing ${filteredHistoryItems.length} Record${filteredHistoryItems.length === 1 ? '' : 's'}`
              : `View All History (${unifiedHistoryItems.length})`}
          </button>
        </div>

        {/* Search Input + Month / Year / Day / Time / Category Filters */}
        <div className="grid gap-2.5 rounded-2xl bg-muted/60 p-3.5 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-6">
          <div className="relative sm:col-span-2 md:col-span-3 xl:col-span-2">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value)
                setShowAllMatchingRecords(true)
              }}
              placeholder="Search reason, subject, date, or time..."
              className="h-10 w-full rounded-xl border-0 bg-background pr-3 pl-8 text-xs text-foreground placeholder:text-muted-foreground outline-none dark:bg-[#0B1014]"
            />
          </div>

          <div>
            <label htmlFor="leave-search-category" className="sr-only">
              Record Category
            </label>
            <ThemeSelect
              id="leave-search-category"
              value={filterRecordCategory}
              onChange={(e) => {
                setFilterRecordCategory(
                  e.target.value as
                    | 'all'
                    | 'leave-departure'
                    | 'campus-return'
                    | 'period-absent-leave'
                    | 'monthly-absent-leave',
                )
                setShowAllMatchingRecords(true)
              }}
              className="h-10 w-full rounded-xl border-0 bg-background px-2.5 text-xs text-foreground outline-none dark:bg-[#0B1014]"
            >
              <option value="all">All Record Types</option>
              <option value="leave-departure">Leave Departures</option>
              <option value="campus-return">Campus Returns</option>
              <option value="period-absent-leave">Period Absent / Leave</option>
              <option value="monthly-absent-leave">Monthly Absent / Leave</option>
            </ThemeSelect>
          </div>

          <div className="flex items-center gap-1">
            {(() => {
              const monthIdx =
                filterMonth !== 'all' ? MONTHS.indexOf(filterMonth as MonthShort) : -1
              const activeYr =
                filterYear !== 'all' ? Number(filterYear) : new Date().getFullYear()
              const monthYearVal =
                monthIdx >= 0
                  ? `${activeYr}-${String(monthIdx + 1).padStart(2, '0')}`
                  : 'overall'
              const isFiltered = filterMonth !== 'all' || filterYear !== 'all'
              return (
                <>
                  <CalendarMonthYearPicker
                    id="leave-search-month-year"
                    value={monthYearVal}
                    year={activeYr}
                    allowAllMonths
                    allMonthsLabel={filterYear === 'all' ? 'All Months' : 'All Months'}
                    availableYears={getAvailableYears()}
                    ariaLabel="Filter records by month and year from calendar"
                    title="Filter Month & Year"
                    onChange={(nextVal, nextYear) => {
                      setFilterYear(String(nextYear))
                      if (nextVal === 'overall') {
                        setFilterMonth('all')
                      } else {
                        const mm = Number(nextVal.split('-')[1])
                        const mShort = MONTHS[mm - 1]
                        setFilterMonth(mShort ?? 'all')
                      }
                      setShowAllMatchingRecords(true)
                    }}
                    className="h-10 w-full flex-1 rounded-xl border-0 bg-background px-2.5 text-xs dark:bg-[#0B1014]"
                  />
                  {isFiltered && (
                    <button
                      type="button"
                      onClick={() => {
                        setFilterMonth('all')
                        setFilterYear('all')
                        setFilterDay('all')
                      }}
                      title="Reset month & year filter"
                      aria-label="Reset month and year filter"
                      className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-background text-muted-foreground transition-colors hover:bg-muted hover:text-foreground dark:bg-[#0B1014]"
                    >
                      <RotateCcw className="size-3.5" aria-hidden="true" />
                    </button>
                  )}
                </>
              )
            })()}
          </div>

          <div>
            {(() => {
              const mIdx =
                filterMonth !== 'all' ? MONTHS.indexOf(filterMonth as MonthShort) : -1
              const exactDateIso =
                filterDay !== 'all' && mIdx >= 0 && filterYear !== 'all'
                  ? `${filterYear}-${String(mIdx + 1).padStart(2, '0')}-${filterDay.padStart(2, '0')}`
                  : ''
              return (
                <CalendarDatePicker
                  id="leave-search-exact-date"
                  value={exactDateIso}
                  allowClear
                  clearLabel="Any Date"
                  placeholder="Exact Date"
                  ariaLabel="Filter records by exact calendar date"
                  title="Filter by Date"
                  onChange={(nextIso) => {
                    if (!nextIso) {
                      setFilterDay('all')
                      return
                    }
                    const [yr, mm, dd] = nextIso.split('-')
                    const mShort = MONTHS[Number(mm) - 1]
                    if (yr) setFilterYear(yr)
                    if (mShort) setFilterMonth(mShort)
                    if (dd) setFilterDay(dd)
                    setShowAllMatchingRecords(true)
                  }}
                  className="h-10 w-full rounded-xl border-0 bg-background px-2.5 text-xs dark:bg-[#0B1014]"
                />
              )
            })()}
          </div>

          <div
            role="group"
            aria-label="Filter by time of day"
            className="grid h-10 grid-cols-3 gap-1 rounded-xl bg-background p-1 dark:bg-[#0B1014]"
          >
            {(
              [
                { value: 'all', label: 'Any' },
                { value: 'AM', label: 'AM' },
                { value: 'PM', label: 'PM' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  setFilterPeriodTime(opt.value)
                  setShowAllMatchingRecords(true)
                }}
                className={cn(
                  'rounded-lg font-mono text-[11px] font-bold transition-all',
                  filterPeriodTime === opt.value
                    ? 'bg-[#0095F6] text-white shadow-xs'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Search Results Display */}
        {showAllMatchingRecords || hasActiveSearchOrFilter ? (
          <div className="mt-3">
            {filteredHistoryItems.length === 0 ? (
              <p className="rounded-2xl bg-muted/50 p-4 text-center text-xs text-muted-foreground">
                No leave or absent records found matching your search filters.
              </p>
            ) : (
              <ul className="flex max-h-64 flex-col gap-2 overflow-y-auto pr-1">
                {filteredHistoryItems.map((item) => (
                  <li
                    key={item.id}
                    className="flex shrink-0 flex-col justify-between gap-2 rounded-2xl bg-muted/60 px-3.5 py-3 text-xs sm:flex-row sm:items-center"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={cn(
                            'rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase',
                            item.badgeTone === 'red' &&
                              'bg-red-500/15 text-red-600 dark:text-red-400',
                            item.badgeTone === 'emerald' &&
                              'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400',
                            item.badgeTone === 'amber' &&
                              'bg-amber-500/15 text-amber-700 dark:text-amber-400',
                            item.badgeTone === 'cyan' &&
                              'bg-[#0095F6]/15 text-[#0077CC] dark:text-[#38BDF8]',
                          )}
                        >
                          {item.badgeLabel}
                        </span>
                        <span className="font-semibold text-foreground">{item.title}</span>
                      </div>
                      <p className="text-xs font-medium text-[#0077CC] dark:text-[#0095F6]">{item.reason}</p>
                      {item.grantedByLabel ? (
                        <p className="text-[11px] font-medium text-foreground/85">
                          Leave by: <span className="font-semibold text-foreground">{item.grantedByLabel}</span>
                        </p>
                      ) : null}
                      {item.differentReturnByLabel ? (
                        <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                          Return by: <span className="font-semibold">{item.differentReturnByLabel}</span>
                        </p>
                      ) : null}
                      <p className="text-[11px] text-muted-foreground">{item.details}</p>
                    </div>
                    <div className="shrink-0 text-left font-mono text-[11px] tabular-nums text-muted-foreground sm:text-right">
                      <p className="font-semibold text-foreground">{item.dateLabel}</p>
                      <p>{item.timeLabel}</p>
                      {item.returnDateLabel ? (
                        <p className="mt-0.5 text-[10.5px] font-semibold text-emerald-700 dark:text-emerald-400">
                          Ret: {item.returnDateLabel} · {item.returnTimeLabel}
                        </p>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : null}
      </div>
    </Panel>
  )
}

function SuccessMessage({ message }: { message: string }) {
  return (
    <p
      role="status"
      className="flex items-center gap-2 rounded-2xl bg-[#0095F6]/15 px-3.5 py-2.5 text-sm font-medium text-[#0077CC] dark:text-[#0095F6] animate-in fade-in-0 duration-300"
    >
      <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
      {message}
    </p>
  )
}

export function dateValueToIso(val: DateValue): string {
  const mIdx = MONTHS.indexOf(val.month)
  const monthNum = String((mIdx >= 0 ? mIdx : 0) + 1).padStart(2, '0')
  const dayNum = String(Number.parseInt(val.day, 10) || 1).padStart(2, '0')
  const yearNum = String(val.year || new Date().getFullYear()).padStart(4, '0')
  return `${yearNum}-${monthNum}-${dayNum}`
}

export function isoToDateValue(iso: string): DateValue | null {
  const match = String(iso || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!match) return null
  const year = match[1]
  const monthIdx = Math.max(0, Math.min(11, Number.parseInt(match[2], 10) - 1))
  const day = match[3]
  return {
    day,
    month: MONTHS[monthIdx],
    year,
  }
}

export function time12To24(val: Time12Value): string {
  let h = Number.parseInt(val.hour, 10)
  if (Number.isNaN(h)) h = 12
  if (val.period === 'PM' && h < 12) h += 12
  if (val.period === 'AM' && h === 12) h = 0
  const m = String(Number.parseInt(val.minute, 10) || 0).padStart(2, '0')
  return `${String(h).padStart(2, '0')}:${m}`
}

export function time24To12(time24: string): Time12Value | null {
  const match = String(time24 || '').trim().match(/^(\d{1,2}):(\d{2})/)
  if (!match) return null
  const h24 = Number.parseInt(match[1], 10)
  const min = match[2]
  if (Number.isNaN(h24) || h24 < 0 || h24 > 23) return null
  const period: Meridiem = h24 >= 12 ? 'PM' : 'AM'
  const h12 = h24 % 12 || 12
  return {
    hour: String(h12).padStart(2, '0'),
    minute: min,
    period,
  }
}

function getTodayIsoLocal(): string {
  const now = new Date()
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

function getNowTime24Local(): string {
  const now = new Date()
  return `${pad(now.getHours())}:${pad(now.getMinutes())}`
}

type DateSelectGroupProps = {
  idPrefix: string
  label: string
  value: DateValue
  onChange: (next: DateValue) => void
  disallowFuture?: boolean
}

export function DateSelectGroup({
  idPrefix,
  label,
  value,
  onChange,
  disallowFuture = true,
}: DateSelectGroupProps) {
  const isoValue = dateValueToIso(value)
  const todayIso = getTodayIsoLocal()

  const handleDateChange = (rawIso: string) => {
    if (!rawIso) return
    const clampedIso = disallowFuture && rawIso > todayIso ? todayIso : rawIso
    const converted = isoToDateValue(clampedIso)
    if (converted) {
      onChange(converted)
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-1.5" role="group" aria-labelledby={`${idPrefix}-label`}>
      <div className="flex items-center justify-between gap-2">
        <Label id={`${idPrefix}-label`} htmlFor={`${idPrefix}-calendar`} className="text-xs">
          {label}
        </Label>
        <span className="truncate font-mono text-[11px] font-semibold text-muted-foreground tabular-nums">
          {value.day} {value.month} {value.year}
        </span>
      </div>
      <CalendarDatePicker
        id={`${idPrefix}-calendar`}
        value={isoValue}
        disallowFuture={disallowFuture}
        maxDate={disallowFuture ? todayIso : undefined}
        onChange={handleDateChange}
        ariaLabel={label}
        title={label}
        className="h-11 w-full rounded-xl border border-border/60 bg-muted/60 px-3 text-xs sm:text-sm"
      />
    </div>
  )
}

type TimeSelectGroupProps = {
  idPrefix: string
  label: string
  value: Time12Value
  onChange: (next: Time12Value) => void
  isManual?: boolean
  onResetToLive?: () => void
  selectedDate?: DateValue
  disallowFuture?: boolean
}

export function TimeSelectGroup({
  idPrefix,
  label,
  value,
  onChange,
  isManual,
  onResetToLive,
  selectedDate,
  disallowFuture = true,
}: TimeSelectGroupProps) {
  const time24Value = time12To24(value)
  const todayIso = getTodayIsoLocal()
  const nowTime24 = getNowTime24Local()
  const isTodaySelected = !selectedDate || dateValueToIso(selectedDate) >= todayIso

  const handleTimeChange = (rawTime: string) => {
    if (!rawTime) return
    const clamped =
      disallowFuture && isTodaySelected && rawTime > nowTime24 ? nowTime24 : rawTime
    const converted = time24To12(clamped)
    if (converted) {
      onChange(converted)
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-1.5" role="group" aria-labelledby={`${idPrefix}-label`}>
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <Label id={`${idPrefix}-label`} htmlFor={`${idPrefix}-clock`} className="text-xs">
          {label}
        </Label>
        {onResetToLive ? (
          <button
            type="button"
            onClick={onResetToLive}
            className={cn(
              'inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold whitespace-nowrap transition-colors',
              isManual
                ? 'text-[#0077CC] hover:underline dark:text-[#0095F6]'
                : 'text-muted-foreground/80 hover:text-foreground',
            )}
            title="Sync with current phone time"
          >
            <Clock className="size-3 shrink-0" aria-hidden="true" />
            <span>{isManual ? 'Use Current Time' : 'Live Clock'}</span>
          </button>
        ) : (
          <span className="truncate font-mono text-[11px] font-semibold text-muted-foreground tabular-nums">
            {value.hour}:{value.minute} {value.period}
          </span>
        )}
      </div>
      <ClockTimePicker
        id={`${idPrefix}-clock`}
        value={time24Value}
        disallowFuture={disallowFuture && isTodaySelected}
        maxTime={disallowFuture && isTodaySelected ? nowTime24 : undefined}
        onResetToLive={onResetToLive}
        isManual={isManual}
        onChange={handleTimeChange}
        ariaLabel={label}
        title={label}
        className="h-11 w-full rounded-xl border border-border/60 bg-muted/60 px-3 text-xs sm:text-sm"
      />
    </div>
  )
}

function LeaveApplicationForm({
  student,
  isOnLeave,
  isReRegister = false,
  latestApplicationEntry,
  onRecord,
}: {
  student: Student
  isOnLeave: boolean
  isReRegister?: boolean
  latestApplicationEntry: SavedLeaveEntry | null
  onRecord: (entry: Omit<SavedLeaveEntry, 'id' | 'uid' | 'createdAtMs' | 'syncedToCloud'>) => Promise<void>
}) {
  const [departureDate, setDepartureDate] = useState<DateValue>(() => getCurrentDateTime().date)
  const [departureTime, setDepartureTime] = useState<Time12Value>(() => getCurrentDateTime().time)
  const [isManualDateTime, setIsManualDateTime] = useState(false)
  const [reason, setReason] = useState('')
  const [details, setDetails] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const showDetails = reason === 'Other'
  const words = countWords(details)
  const overLimit = showDetails && words > MAX_WORDS

  function syncToPhoneDateTime() {
    const { date, time } = getCurrentDateTime()
    setDepartureDate((prev) =>
      prev.day === date.day && prev.month === date.month && prev.year === date.year ? prev : date,
    )
    setDepartureTime((prev) =>
      prev.hour === time.hour && prev.minute === time.minute && prev.period === time.period
        ? prev
        : time,
    )
  }

  function resetToLiveDateTime() {
    setIsManualDateTime(false)
    const { date, time } = getCurrentDateTime()
    setDepartureDate(date)
    setDepartureTime(time)
  }

  useEffect(() => {
    if (isManualDateTime) return
    syncToPhoneDateTime()
    const timer = window.setInterval(syncToPhoneDateTime, 1000)
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        syncToPhoneDateTime()
      }
    }
    window.addEventListener('focus', handleVisibilityOrFocus)
    document.addEventListener('visibilitychange', handleVisibilityOrFocus)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', handleVisibilityOrFocus)
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus)
    }
  }, [isManualDateTime])

  const selectedDateString = `${departureDate.day} ${departureDate.month} ${departureDate.year}`
  const selectedTimeString = `${departureTime.hour}:${departureTime.minute} ${departureTime.period}`
  const isFutureSelected = isLeaveDateTimeInFuture(selectedDateString, selectedTimeString)
  const isLeaveBlocked = !isReRegister && isOnLeave
  const isOtherInvalid = showDetails && details.trim().length === 0

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (overLimit || !reason || isLeaveBlocked || isOtherInvalid || isFutureSelected) return

    const finalReason = showDetails ? details.trim() : reason

    void onRecord({
      studentId: student.id,
      studentName: student.name,
      admissionNo: student.admissionNo,
      recordType: 'application',
      dateString: selectedDateString,
      timeString: selectedTimeString,
      reason: finalReason,
      details: showDetails ? details.trim() : '',
      status: 'pending',
    })

    setSubmitted(true)
    setReason('')
    setDetails('')
    resetToLiveDateTime()
  }

  const singleSelectOptions = [...leaveReasons, 'Other'] as const

  return (
    <form onSubmit={handleSubmit} onChange={() => setSubmitted(false)} className="flex min-w-0 flex-col gap-5">
      {latestApplicationEntry && isLeaveBlocked ? (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-border/60 bg-muted/45 p-3.5 text-xs leading-relaxed text-foreground"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0 text-red-600 dark:text-red-400" aria-hidden="true" />
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-semibold text-foreground">
                Register Return First
              </p>
              <span className="rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-bold text-white uppercase">
                On Leave
              </span>
            </div>
            <p className="text-muted-foreground">
              Active leave registered for{' '}
              <span className="font-semibold text-foreground">{latestApplicationEntry.dateString}</span> at{' '}
              <span className="font-semibold text-foreground">{latestApplicationEntry.timeString}</span>. Register your
              return to the academy before submitting a new leave.
            </p>
          </div>
        </div>
      ) : null}

      <div className="grid min-w-0 gap-3.5 sm:grid-cols-2 sm:gap-5">
        <DateSelectGroup
          idPrefix="departure-date"
          label="Departure date"
          value={departureDate}
          disallowFuture
          onChange={(nextDate) => {
            setIsManualDateTime(true)
            setDepartureDate(nextDate)
          }}
        />
        <TimeSelectGroup
          idPrefix="departure-time"
          label="Departure time"
          value={departureTime}
          selectedDate={departureDate}
          disallowFuture
          isManual={isManualDateTime}
          onResetToLive={resetToLiveDateTime}
          onChange={(nextTime) => {
            setIsManualDateTime(true)
            setDepartureTime(nextTime)
          }}
        />
      </div>

      {isFutureSelected ? (
        <p className="rounded-xl bg-amber-500/12 px-3 py-2 text-xs font-semibold text-amber-700 dark:text-amber-300">
          Future date or time cannot be selected for leave registration. Please select the current time or earlier.
        </p>
      ) : null}

      <div className="flex min-w-0 flex-col gap-2">
        <Label id="student-leave-reason-label">Select Leave Reason (Choose 1)</Label>
        <div
          role="radiogroup"
          aria-labelledby="student-leave-reason-label"
          className="grid grid-cols-1 gap-1.5"
        >
          {singleSelectOptions.map((opt) => {
            const isSelected = reason === opt
            return (
              <button
                key={opt}
                type="button"
                role="radio"
                aria-checked={isSelected}
                onClick={() => {
                  setReason(opt)
                  if (opt !== 'Other') setDetails('')
                }}
                className={cn(
                  'flex min-w-0 items-center justify-start gap-2.5 rounded-xl px-3.5 py-2.5 text-left text-xs font-medium transition-all active:scale-[0.99]',
                  isSelected
                    ? 'bg-[#0095F6]/15 font-semibold text-[#0077CC] ring-1 ring-[#0095F6]/40 dark:text-[#38BDF8]'
                    : 'bg-muted/50 text-foreground/85 hover:bg-muted',
                )}
              >
                <span
                  className={cn(
                    'flex size-4 shrink-0 items-center justify-center rounded-full border transition-colors',
                    isSelected
                      ? 'border-[#0095F6] bg-[#0095F6] text-white'
                      : 'border-muted-foreground/40 bg-background',
                  )}
                >
                  {isSelected ? <Check className="size-2.5" aria-hidden="true" /> : null}
                </span>
                <span className="min-w-0 break-words">{opt}</span>
              </button>
            )
          })}
        </div>
      </div>

      {showDetails ? (
        <div className="flex min-w-0 flex-col gap-2 animate-in fade-in-0 slide-in-from-top-1 duration-200">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="leave-details">Specify Custom Leave Reason</Label>
            <span
              id="leave-details-count"
              className={cn('text-xs tabular-nums', overLimit ? 'text-destructive' : 'text-muted-foreground')}
            >
              {words} / {MAX_WORDS} words
            </span>
          </div>
          <textarea
            id="leave-details"
            name="details"
            rows={3}
            required
            autoFocus
            value={details}
            onChange={(event) => setDetails(event.target.value)}
            placeholder="Type your specific reason for leave..."
            aria-describedby="leave-details-count"
            aria-invalid={overLimit || undefined}
            className={cn(fieldClassName, 'h-auto min-h-24 resize-y py-2.5 leading-relaxed')}
          />
        </div>
      ) : null}

      {submitted ? <SuccessMessage message="Leave registration submitted. Status updated to On Leave." /> : null}

      <Button
        type="submit"
        disabled={!reason || isOtherInvalid || overLimit || isLeaveBlocked || isFutureSelected}
        className="h-11 w-full rounded-full font-semibold sm:w-auto sm:self-end sm:px-8"
      >
        Submit Registration
      </Button>
    </form>
  )
}

function ReturnRegistryForm({
  student,
  activeLeaveEntry,
  isReRegister = false,
  onRecord,
}: {
  student: Student
  activeLeaveEntry: SavedLeaveEntry | null
  isReRegister?: boolean
  onRecord: (entry: Omit<SavedLeaveEntry, 'id' | 'uid' | 'createdAtMs' | 'syncedToCloud'>) => Promise<void>
}) {
  const [returnDate, setReturnDate] = useState<DateValue>(() => getCurrentDateTime().date)
  const [returnTime, setReturnTime] = useState<Time12Value>(() => getCurrentDateTime().time)
  const [isManualDateTime, setIsManualDateTime] = useState(false)
  const [submitted, setSubmitted] = useState(false)

  function syncToPhoneDateTime() {
    const { date, time } = getCurrentDateTime()
    setReturnDate((prev) =>
      prev.day === date.day && prev.month === date.month && prev.year === date.year ? prev : date,
    )
    setReturnTime((prev) =>
      prev.hour === time.hour && prev.minute === time.minute && prev.period === time.period
        ? prev
        : time,
    )
  }

  function resetToLiveDateTime() {
    setIsManualDateTime(false)
    const { date, time } = getCurrentDateTime()
    setReturnDate(date)
    setReturnTime(time)
  }

  useEffect(() => {
    if (isManualDateTime) return
    syncToPhoneDateTime()
    const timer = window.setInterval(syncToPhoneDateTime, 1000)
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        syncToPhoneDateTime()
      }
    }
    window.addEventListener('focus', handleVisibilityOrFocus)
    document.addEventListener('visibilitychange', handleVisibilityOrFocus)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', handleVisibilityOrFocus)
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus)
    }
  }, [isManualDateTime])

  const selectedReturnDateString = `${returnDate.day} ${returnDate.month} ${returnDate.year}`
  const selectedReturnTimeString = `${returnTime.hour}:${returnTime.minute} ${returnTime.period}`
  const selectedReturnMs = parseDateTimeToMs(
    selectedReturnDateString,
    selectedReturnTimeString,
    Date.now(),
  )
  const isFutureReturnSelected = isLeaveDateTimeInFuture(
    selectedReturnDateString,
    selectedReturnTimeString,
  )

  const returnCooldown = getLeaveReturnCooldownStatus(activeLeaveEntry, selectedReturnMs)
  const canSubmitReturn =
    !isFutureReturnSelected &&
    (isReRegister || (Boolean(activeLeaveEntry) && returnCooldown.canReturn))

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canSubmitReturn) return

    void onRecord({
      studentId: student.id,
      studentName: student.name,
      admissionNo: student.admissionNo,
      recordType: 'return',
      dateString: selectedReturnDateString,
      timeString: selectedReturnTimeString,
      reason: 'Campus Return',
      details: '',
      status: 'recorded',
    })
    setSubmitted(true)
    resetToLiveDateTime()
  }

  return (
    <form onSubmit={handleSubmit} onChange={() => setSubmitted(false)} className="flex flex-col gap-5">
      {!activeLeaveEntry ? (
        <div
          role="status"
          className="flex items-start gap-3 rounded-2xl bg-emerald-500/12 p-3.5 text-xs leading-relaxed text-emerald-700 dark:text-emerald-400"
        >
          <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-semibold">Student is Currently At Academy</p>
            <p className="mt-0.5 text-muted-foreground">
              There is no active leave to return from. Return registration is enabled only when a
              student is on leave.
            </p>
          </div>
        </div>
      ) : (
        <div
          role="status"
          className={cn(
            'flex items-start gap-3 rounded-2xl p-3.5 text-xs leading-relaxed',
            returnCooldown.canReturn
              ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400'
              : 'bg-amber-500/12 text-amber-800 dark:text-amber-300',
          )}
        >
          <Clock className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <div className="space-y-1">
            <p className="font-semibold">
              {returnCooldown.canReturn
                ? 'Ready to Register Campus Return'
                : `Return unlocks in ${returnCooldown.remainingMinutes} min (after ${returnCooldown.unlockTimeLabel})`}
            </p>
            <p className="text-muted-foreground">
              Leave started on{' '}
              <span className="font-semibold text-foreground">
                {activeLeaveEntry.dateString} at {activeLeaveEntry.timeString}
              </span>
              . Return can be registered starting 1 hour after leave departure.
            </p>
          </div>
        </div>
      )}

      <div className="grid gap-3.5 sm:grid-cols-2 sm:gap-5">
        <DateSelectGroup
          idPrefix="return-date"
          label="Return date"
          value={returnDate}
          disallowFuture
          onChange={(nextDate) => {
            setIsManualDateTime(true)
            setReturnDate(nextDate)
          }}
        />
        <TimeSelectGroup
          idPrefix="return-time"
          label="Return time"
          value={returnTime}
          selectedDate={returnDate}
          disallowFuture
          isManual={isManualDateTime}
          onResetToLive={resetToLiveDateTime}
          onChange={(nextTime) => {
            setIsManualDateTime(true)
            setReturnTime(nextTime)
          }}
        />
      </div>

      {isFutureReturnSelected ? (
        <p className="rounded-xl bg-amber-500/12 px-3 py-2 text-xs font-semibold text-amber-700 dark:text-amber-300">
          Future date or time cannot be selected for return registration.
        </p>
      ) : null}

      {submitted ? <SuccessMessage message="Return registered. Welcome back to campus (At Academy)." /> : null}

      <Button
        type="submit"
        disabled={!canSubmitReturn}
        className="h-11 w-full rounded-full font-semibold sm:w-auto sm:self-end sm:px-8"
      >
        {!returnCooldown.canReturn && activeLeaveEntry && !isReRegister
          ? `Unlocks in ${returnCooldown.remainingMinutes} min`
          : isReRegister
            ? 'Re-Register Return'
            : 'Register Return'}
      </Button>
    </form>
  )
}
