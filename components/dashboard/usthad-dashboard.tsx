'use client'

import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth'
import {
  collection,
  deleteDoc,
  doc,
   serverTimestamp,
  setDoc,
} from 'firebase/firestore'
import {
  getDownloadURL,
  ref as storageRef,
  uploadBytes,
} from 'firebase/storage'
import {
  Ban,
  BookMarked,
  BookOpen,
  CalendarCheck,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  ClipboardList,
  Clock,
  CloudUpload,
  Coffee,
  Download,
  FileText,
  Globe,
  GraduationCap,
  Library,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  Megaphone,
  MessageCircle,
  Minus,
  Pin,
  Plus,
  Printer,
  RotateCcw,
  Search,
  ShieldCheck,
  Trophy,
  UserCheck,
  UserX,
  Users,
  X,
} from 'lucide-react'
import { ConfirmActionDialog } from '@/components/ui/confirm-action-dialog'
import { DeleteActionMenu } from '@/components/ui/delete-action-menu'
import { MonthYearSelect } from '@/components/ui/month-year-select'
import { ThemeSelect } from '@/components/ui/theme-select'
import { BACK_PRIORITY, useBackHandler } from '@/lib/app-back-navigation'
import { CalendarDatePicker, ClockTimePicker } from '@/components/ui/calendar-time-pickers'
import { AppUpdateButton } from '@/components/app-update-manager'
import { BrandLogoMark, BrandWordmark } from '@/components/brand-wordmark'
import {
  CampusNotificationBar,
  CampusNotificationBell,
} from '@/components/campus-notifications'
import { exportUsthadDailyAttendanceVectorPdf } from '@/components/dashboard/daily-attendance-pdf'
import {
  EditLeaveRecordModal,
  type LeaveCycleEditPatch,
} from '@/components/dashboard/edit-leave-modal'
import { exportNoticeAsPdf, printOfficialNotice } from '@/components/dashboard/notice-pdf'
import {
  ABSENT_REASONS,
  ACADEMY_ASSISTANT_MANAGER,
  ACADEMY_MANAGER,
  ACADEMY_PRINCIPAL,
  ALL_ACADEMY_CLASS_NAMES,
  ATTENDANCE_LEAVE_REASONS,
  BS_DEGREE_CLASS_NAMES,
  CLASS_USTHADS,
  HIGH_SCHOOL_CLASS_NAMES,
  LEAVE_OTHER_OPTION,
  LEAVE_RECORDS_UPDATED_EVENT,
  OFFICIAL_CLASS_USTHADS,
  USTHAD_LEAVE_REASONS,
  USTHAD_LEAVE_RECORDS_UPDATED_EVENT,
  canUsthadManageLeaveForClass,
  clampAttendanceDateToToday,
  computeUsthadTimeStats,
  deletePeriodAttendanceSubmission,
  doesUsthadMatchTeacherName,
  ensureCleanLaunchStorage,
  ensureLiveCampusFirestoreSync,
  calculateHolidaySpanDays,
  ensureStudentLeavesRtdbSync,
  ensureUsthadLeavesRtdbSync,
  extractLeaveActorMeta,
  formatTargetClassesBadge,
  getActiveAcademyClosure,
  getActiveSemester,
  getAssignedClassesForUsthad,
  getAttendanceDayHolidayStatus,
  getAttendancePeriodTimeLockStatus,
  getCanonicalUsthadId,
  getClassSemesterTimetableByClassName,
  getCleanLeaveReason,
  getEffectiveStudentAttendance,
  getLeaveCycleActorAttribution,
  getLeaveReturnCooldownStatus,
  getLocalTodayIsoDate,
  getNoticeTargetClasses,
  getOfficialHolidayForPeriod,
  getStudentLeaveExecutiveRecipientIds,
  getStudentLeavePrincipalOnlyRecipientIds,
  getUsthadActiveLeaveForDate,
  getUsthadEffectivePeriodsForDate,
  getUsthadLeaveAuthorizedClasses,
  getUsthadOfficialHolidayStatus,
  getUsthadRegisteredLeaveForPeriod,
  isAssistantManagerUsthad,
  getUsthadScheduledPeriodsAcrossClasses,
  getUsthadTeachingClasses,
  getUsthadWeekendExemptionStatus,
  hasInstitutionWideLeaveAuthority,
  isClassOnOfficialHolidayNowOrDate,
  isHsMergedSchoolClass,
  isLeaveDateTimeInFuture,
  isNonTeachingTimetableSlot,
  isUsthadAssignedClassUsthadOfBatch,
  isUsthadStaffSecretary,
  isUsthadSwadr,
  leaveReasons,
  getActiveLeaveSortTimestampMs,
  loadActiveOnLeaveUsthads,
  loadAllUsthadLeaveRecordsLocal,
  loadAttendanceOverrides,
  loadCustomNotices,
  loadPeriodAttendanceSubmissions,
  loadUsthadLeaveRecordsLocal,
  normalizeArabicTimetableText,
  notices as defaultNotices,
  pairLeaveAndReturnCycles,
  parseLeaveDateTimeToMs,
  parseMonthId,
  publishCampusNotification,
  resolveHolidayDeductionScope,
  sanitizeTimetableTeacher,
  saveAttendanceOverrides,
  saveCustomNotices,
  savePeriodAttendanceSubmissions,
  saveStudentLeaveRecordsLocalAndSync,
  saveUsthadLeaveRecordsLocalAndSync,
  students,
  syncExistingLocalCampusDataToFirestore,
  toMonthId,
  type AttendanceOverrideMap,
  type ClassUsthad,
  type HolidayDeductionScope,
  type Notice,
  type OfficialHolidayMeta,
  type PeriodAttendanceSubmission,
  type Student,
  type UsthadLeaveEntry,
  type UsthadEffectivePeriodSlot,
} from '@/components/dashboard/data'
import { LeavePermissionControls } from '@/components/dashboard/leave-permission-controls'
import { OpenDaysReturnRollCallCard } from '@/components/dashboard/open-days-return-rollcall-card'
import { OpenDaysUsthadReturnRollCallCard } from '@/components/dashboard/open-days-usthad-return-rollcall-card'
import { ClassLeaderAttendanceCard } from '@/components/dashboard/class-leader-attendance-card'
import { StaffSecretaryPanel } from '@/components/dashboard/staff-secretary-panel'
import {
  CURATED_KITABS,
  DigitalLibrary,
  addKitabIdToBookmarksStorage,
  deleteKitabPdfBlobLocally,
  notifyDigitalLibraryUpdated,
  saveKitabPdfBlobLocally,
  withCloudTimeout,
  type DigitalKitabItem,
  type KitabCategory,
} from '@/components/dashboard/digital-library'
import {
  consumePendingClassAttendanceTarget,
  parseNotificationHref,
  type ParsedNotificationTarget,
} from '@/lib/mobile-pdf'
import { ExamResultCard } from '@/components/dashboard/exam-result-card'
import { LibraryBooks } from '@/components/dashboard/library-books'
import {
  DateSelectGroup,
  TimeSelectGroup,
  getCurrentDateTime,
  isoToDateValue,
  time24To12,
  type DateValue,
  type SavedLeaveEntry,
  type Time12Value,
} from '@/components/dashboard/leave-register'
import { Panel, fieldClassName } from '@/components/dashboard/panel'
import { ProfileInitialsAvatar, UsthadSwitcher } from '@/components/dashboard/student-switcher'
import { lazyWithRetry } from '@/lib/lazy-retry'

const UsthadAcademicHub = lazyWithRetry(() =>
  import('@/components/dashboard/campus-academic-hub').then((m) => ({
    default: m.UsthadAcademicHub,
  })),
)
const CampusMessenger = lazyWithRetry(() =>
  import('@/components/dashboard/campus-messenger').then((m) => ({
    default: m.CampusMessenger,
  })),
)
const ParentReportModal = lazyWithRetry(() =>
  import('@/components/dashboard/parent-report-modal').then((m) => ({
    default: m.ParentReportModal,
  })),
)
import {
  exportClassTimetablePdf,
  exportUsthadPersonalTimetablePdf,
} from '@/components/dashboard/timetable-pdf'
import { ThemeToggle } from '@/components/theme-toggle'
import { UsthadAlarmSettingsButton } from '@/components/usthad-class-alarm'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  storage,
} from '@/src/lib/firebase'
import { cn } from '@/lib/utils'
import {
  LOCAL_UPLOADS_STORAGE_KEY,
  formatNowParts,
  loadStudentLeaveEntriesFromStorage,
  sanitizeDashboardId as sanitizeId,
  saveStudentLeaveEntriesToStorage,
} from '@/components/dashboard/shared-dashboard-helpers'
import { UsthadLibraryHub } from '@/components/dashboard/usthad-library-hub'
import {
  INSTAGRAM_VIOLET_ACTIVE_PILL_CLASS,
  INSTAGRAM_VIOLET_ACTIVE_SIDEBAR_CLASS,
  INSTAGRAM_VIOLET_ACTIVE_TEXT_CLASS,
  INSTAGRAM_VIOLET_BADGE_CLASS,
  formatBadgeCount,
  useNavBadges,
  type NavBadgeSection,
} from '@/components/dashboard/use-nav-badges'

const RADIUS = 48
const CIRCUMFERENCE = 2 * Math.PI * RADIUS

const usthadNavItems = [
  { label: 'Class Students', href: '#class-roster', icon: Users },
  { label: 'Timetable', href: '#usthad-timetable', icon: CalendarDays },
  { label: 'Syllabus, Tests & Zadul Khair', href: '#academic-hub', icon: Trophy },
  { label: 'My Periods & Attendance', href: '#usthad-attendance', icon: CalendarCheck },
  { label: 'Leave Register', href: '#usthad-leave', icon: ClipboardList },
  { label: 'Campus Messenger', href: '#campus-chat', icon: MessageCircle },
  { label: 'Notice Board', href: '#usthad-notices', icon: Megaphone },
  { label: 'Digital Library PDF', href: '#usthad-kitabs', icon: Library },
  { label: 'University Portal', href: '#university-portal', icon: Globe },
]

export function UsthadDashboard() {
  const [loggedInUsthadId] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      const savedId = window.localStorage.getItem('loggedInUsthadId')
      if (savedId) return savedId
    }
    return (CLASS_USTHADS.find((u) => u.batchCode === '07') ?? CLASS_USTHADS[0]).id
  })

  const [configVersion, setConfigVersion] = useState(0)
  const [clockTick, setClockTick] = useState(() => Date.now())
  const [customNotices, setCustomNotices] = useState<Notice[]>(() => loadCustomNotices())

  const liveBaseUsthad = useMemo<ClassUsthad>(() => {
    void configVersion
    const canonical = getCanonicalUsthadId(loggedInUsthadId)
    return (
      OFFICIAL_CLASS_USTHADS.find((u) => u.id === loggedInUsthadId || u.id === canonical) ??
      CLASS_USTHADS.find((u) => u.id === loggedInUsthadId || u.id === canonical) ??
      CLASS_USTHADS.find((u) => u.batchCode === '07') ??
      CLASS_USTHADS[0]
    )
  }, [loggedInUsthadId, configVersion])
  const baseUsthad = liveBaseUsthad

  const [activeClassName, setActiveClassName] = useState<string>(() => liveBaseUsthad.className)
  const lastSyncedUsthadClassRef = useRef<string>(liveBaseUsthad.className)

  useEffect(() => {
    if (liveBaseUsthad.className !== lastSyncedUsthadClassRef.current) {
      const prevDefault = lastSyncedUsthadClassRef.current
      lastSyncedUsthadClassRef.current = liveBaseUsthad.className
      setActiveClassName((curr) => (curr === prevDefault ? liveBaseUsthad.className : curr))
    }
  }, [liveBaseUsthad.className])

  useEffect(() => {
    ensureLiveCampusFirestoreSync()
    syncExistingLocalCampusDataToFirestore()
    const syncConfig = () => setConfigVersion((v) => v + 1)
    const timer = window.setInterval(() => setClockTick(Date.now()), 60_000)
    window.addEventListener('ics-academy-config-updated', syncConfig)
    window.addEventListener('storage', syncConfig)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('ics-academy-config-updated', syncConfig)
      window.removeEventListener('storage', syncConfig)
    }
  }, [])

  const activeSemester = getActiveSemester()

  const allScheduledPeriods = useMemo(
    () => getUsthadScheduledPeriodsAcrossClasses(liveBaseUsthad, activeSemester),
    [liveBaseUsthad, activeSemester, configVersion],
  )

  const allTeachingClasses = useMemo(
    () => getUsthadTeachingClasses(liveBaseUsthad, activeSemester),
    [liveBaseUsthad, activeSemester, configVersion],
  )

  const activeClassTimetable = useMemo(
    () => getClassSemesterTimetableByClassName(activeClassName),
    [activeClassName, configVersion],
  )

  const isAssignedClassUsthadForActiveClass = useMemo(
    () => isUsthadAssignedClassUsthadOfBatch(liveBaseUsthad, activeClassName),
    [liveBaseUsthad, activeClassName, configVersion],
  )

  const assignedClassUsthadBatches = useMemo(
    () => getAssignedClassesForUsthad(liveBaseUsthad),
    [liveBaseUsthad, configVersion],
  )

  // Leave Register, Return Entry & Student Leave Permission authority:
  // 1) Principal, Swadr (Usthad Hafiz Fazlul Abid Naeemi), & Manager-appointed Staff Secretary
  //    can directly register Leave/Return & approve requests for ANY student in the entire institution.
  // 2) Other Class Usthads can directly register Leave/Return & approve requests ONLY for their own Class Usthad class(es).
  const hasInstitutionWideLeave = useMemo(() => {
    void configVersion
    return hasInstitutionWideLeaveAuthority(liveBaseUsthad)
  }, [liveBaseUsthad, configVersion])

  const canManageLeaveForActiveClass = useMemo(
    () => canUsthadManageLeaveForClass(liveBaseUsthad, activeClassName, activeSemester),
    [liveBaseUsthad, activeClassName, activeSemester, configVersion],
  )

  const leaveAuthorizedClasses = useMemo(() => {
    void configVersion
    return hasInstitutionWideLeave ? [...ALL_ACADEMY_CLASS_NAMES] : assignedClassUsthadBatches
  }, [hasInstitutionWideLeave, assignedClassUsthadBatches, configVersion])

  // True for Principal, Swadr, Staff Secretary, AND any Usthad assigned as Class Usthad of >=1 class.
  // False for Subject-only Usthads (no assigned Class Usthad class).
  const hasStudentLeaveAuthority = hasInstitutionWideLeave || assignedClassUsthadBatches.length > 0

  const isSwadr = useMemo(() => {
    void configVersion
    return isUsthadSwadr(liveBaseUsthad)
  }, [liveBaseUsthad, configVersion])

  const isStaffSecretary = useMemo(() => {
    void configVersion
    return isUsthadStaffSecretary(liveBaseUsthad)
  }, [liveBaseUsthad, configVersion])

  // Principal, Swadr, and Staff Secretary can register Leave & Return for ALL Usthads
  const canManageAllUsthadLeaves = hasInstitutionWideLeave

  const myLeaveAuthorityRoleLabel = liveBaseUsthad.isPrincipalRole
    ? 'Principal'
    : isSwadr
      ? 'Swadr'
      : isStaffSecretary
        ? 'Staff Secretary'
        : 'Usthad'

  // All non-Manager Usthads in ICS Academy (Principal, Swadr, Class & Subject Usthads)
  const eligibleFacultyUsthads = useMemo(() => {
    void configVersion
    return OFFICIAL_CLASS_USTHADS.filter(
      (u) => Boolean(u.id) && !u.id.startsWith('manager-'),
    )
  }, [configVersion])

  const [selectedAttendancePeriodIndex, setSelectedAttendancePeriodIndex] = useState<number>(() => {
    const initialSlots = getUsthadScheduledPeriodsAcrossClasses(baseUsthad, getActiveSemester())
    const matchInOwnClass = initialSlots.find((s) => s.className === baseUsthad.className)
    return matchInOwnClass?.periodIndex ?? initialSlots[0]?.periodIndex ?? 1
  })

  const usthad = useMemo<ClassUsthad>(() => {
    void configVersion
    const classMatch = CLASS_USTHADS.find((u) => u.className === activeClassName)
    if (
      classMatch &&
      ((liveBaseUsthad.staffId && classMatch.staffId === liveBaseUsthad.staffId) ||
        classMatch.name === liveBaseUsthad.name)
    ) {
      return {
        ...classMatch,
        id: liveBaseUsthad.id,
        avatarUrl: liveBaseUsthad.avatarUrl ?? classMatch.avatarUrl,
        teachingBatches: liveBaseUsthad.teachingBatches ?? classMatch.teachingBatches,
      }
    }
    return {
      ...liveBaseUsthad,
      className: activeClassName,
      fullClassLabel: `Class ${activeClassName}`,
    }
  }, [liveBaseUsthad, activeClassName, configVersion])

  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null)
  const [mobileTab, setMobileTab] = useState<
    'roster' | 'attendance' | 'leave' | 'chat' | 'notices' | 'library'
  >('roster')
  const [activeSidebarHref, setActiveSidebarHref] = useState<string>('#class-roster')
  const { badges: navBadges, markSectionSeen } = useNavBadges({
    actorId: liveBaseUsthad.id,
    role: 'usthad',
    className: activeClassName,
    assignedClasses: allTeachingClasses,
    isChatOpen: mobileTab === 'chat',
  })
  const markSectionSeenRef = useRef(markSectionSeen)
  markSectionSeenRef.current = markSectionSeen
  const [leaveSubTab, setLeaveSubTab] = useState<'grant' | 'permissions' | 'on-leave' | 'my-leave'>(
    () =>
      hasInstitutionWideLeaveAuthority(baseUsthad) || getAssignedClassesForUsthad(baseUsthad).length > 0
        ? 'grant'
        : 'my-leave',
  )
  const [deepLinkPeriodAction, setDeepLinkPeriodAction] = useState<'mark' | 'not_held' | null>(null)
  const [deepLinkActionNonce, setDeepLinkActionNonce] = useState(0)

  const [mobileRosterSubTab, setMobileRosterSubTab] = useState<'students' | 'academic-hub'>(
    'students',
  )
  const [attendanceSubTab, setAttendanceSubTab] = useState<'periods' | 'monthly'>('periods')
  const [expandedPeriodKey, setExpandedPeriodKey] = useState<string | null>(null)
  const [periodAttendanceDate, setPeriodAttendanceDate] = useState<string>(() =>
    getLocalTodayIsoDate(),
  )
  const [attendanceClockTick, setAttendanceClockTick] = useState<number>(0)
  useEffect(() => {
    const id = window.setInterval(() => setAttendanceClockTick((t) => t + 1), 30_000)
    return () => window.clearInterval(id)
  }, [])
  const attendanceTodayIso = useMemo(() => getLocalTodayIsoDate(), [attendanceClockTick])
  const [periodSubmissionsMap, setPeriodSubmissionsMap] = useState<
    Record<string, PeriodAttendanceSubmission>
  >(() => loadPeriodAttendanceSubmissions())
  const [substituteDraftBySlotKey, setSubstituteDraftBySlotKey] = useState<Record<string, string>>({})
  const [substituteToast, setSubstituteToast] = useState<string | null>(null)
  const [periodSubmittedToast, setPeriodSubmittedToast] = useState<string | null>(null)
  const [dailyPdfBusy, setDailyPdfBusy] = useState(false)
  const [confirmResetMonthOpen, setConfirmResetMonthOpen] = useState(false)

  const effectivePeriodsForDate = useMemo<UsthadEffectivePeriodSlot[]>(
    () =>
      getUsthadEffectivePeriodsForDate(
        liveBaseUsthad,
        periodAttendanceDate,
        activeSemester,
        periodSubmissionsMap,
      ),
    [liveBaseUsthad, periodAttendanceDate, activeSemester, periodSubmissionsMap, configVersion],
  )

  const availableSubstituteUsthads = useMemo(() => {
    const selfCanonical = getCanonicalUsthadId(liveBaseUsthad.id)
    return OFFICIAL_CLASS_USTHADS.filter(
      (u) => getCanonicalUsthadId(u.id) !== selfCanonical,
    )
  }, [liveBaseUsthad.id, configVersion])

  function handleAssignSubstituteForMyPeriod(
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
      teacher: `${subUsthad.shortName} (Substitute for ${liveBaseUsthad.shortName})`,
      submittedByLeaderId: existing?.submittedByLeaderId ?? liveBaseUsthad.staffId,
      submittedByName: existing?.submittedByName ?? liveBaseUsthad.name,
      submittedByRole: existing?.submittedByRole ?? 'Usthad',
      submittedAt: existing?.submittedAt ?? nowIso,
      ...(existing
        ? {
            lastEditedByName: liveBaseUsthad.name,
            lastEditedByRole: 'Usthad',
            lastEditedById: liveBaseUsthad.staffId,
            lastEditedAt: nowIso,
            editCount: (existing.editCount ?? 0) + 1,
          }
        : { editCount: 0 }),
      records: existing?.records ?? {},
      reasons: existing?.reasons ?? {},
      sessionStatus: 'substituted',
      notHeldReason: existing?.notHeldReason ?? 'Substitute Arranged',
      markedNotHeldBy: liveBaseUsthad.name,
      substituteUsthad: {
        usthadId: getCanonicalUsthadId(subUsthad.id),
        usthadName: subUsthad.name,
        assignedBy: liveBaseUsthad.name,
        assignedAt: nowIso,
      },
    }

    const nextMap = { ...periodSubmissionsMap, [subKey]: updatedSub }
    setPeriodSubmissionsMap(nextMap)
    savePeriodAttendanceSubmissions(nextMap)
    setExpandedPeriodKey(null)
    setSubstituteToast(
      `${subUsthad.name} assigned as Substitute for Class ${slot.className} · ${slot.periodLabel} (${periodAttendanceDate}). Notification & alarm synced.`,
    )
    window.setTimeout(() => setSubstituteToast(null), 5000)
  }

  function handleCancelSubstituteForMyPeriod(slot: UsthadEffectivePeriodSlot) {
    const subKey = `${periodAttendanceDate}__${slot.className}__${slot.periodIndex}`
    const nextMap = deletePeriodAttendanceSubmission(subKey, {
      name: liveBaseUsthad.name,
      role: 'Usthad',
    })
    setPeriodSubmissionsMap(nextMap)
    setExpandedPeriodKey(null)
    setSubstituteToast(
      `Substitute cancelled for Class ${slot.className} · ${slot.periodLabel}. Returned to your periods.`,
    )
    window.setTimeout(() => setSubstituteToast(null), 4000)
  }
  const [librarySubTab, setLibrarySubTab] = useState<
    'library' | 'digital-library' | 'timetable' | 'exam-results'
  >('library')
  const [timetablePdfBusy, setTimetablePdfBusy] = useState<string | null>(null)

  useBackHandler(BACK_PRIORITY.MODAL, confirmResetMonthOpen, () => {
    setConfirmResetMonthOpen(false)
    return true
  })

  useBackHandler(BACK_PRIORITY.SUB_VIEW, true, () => {
    if (expandedPeriodKey) {
      setExpandedPeriodKey(null)
      return true
    }
    if (mobileTab === 'roster' && mobileRosterSubTab !== 'students') {
      setMobileRosterSubTab('students')
      return true
    }
    if (mobileTab === 'attendance' && attendanceSubTab !== 'periods') {
      setAttendanceSubTab('periods')
      return true
    }
    if (mobileTab === 'library' && librarySubTab !== 'library') {
      setLibrarySubTab('library')
      return true
    }
    return false
  })

  useBackHandler(BACK_PRIORITY.TAB_HOME, mobileTab !== 'roster', () => {
    setMobileTab('roster')
    setMobileRosterSubTab('students')
    setActiveSidebarHref('#class-roster')
    return true
  })

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => setFirebaseUser(u))
    return () => unsub()
  }, [])

  useEffect(() => {
    const openSpecificPeriodAttendance = (
      targetClass?: string,
      periodIndex?: number,
      action?: 'mark' | 'not_held',
    ) => {
      setMobileTab('attendance')
      setAttendanceSubTab('periods')
      const now = new Date()
      const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
      setPeriodAttendanceDate(todayIso)
      if (targetClass && periodIndex && periodIndex >= 1) {
        const slotKey = `${targetClass}_p${periodIndex}`
        setActiveClassName(targetClass)
        setSelectedAttendancePeriodIndex(periodIndex)
        setExpandedPeriodKey(slotKey)
        setDeepLinkPeriodAction(action ?? null)
        setDeepLinkActionNonce((n) => n + 1)
        const slotClassLeader = students.find((s) => s.className === targetClass)
        if (slotClassLeader) {
          setSelectedStudentId(slotClassLeader.id)
        }
        window.setTimeout(() => {
          const cardEl =
            document.getElementById(`usthad-period-card-${slotKey}`) ||
            document.getElementById('usthad-attendance-top')
          if (cardEl) {
            cardEl.scrollIntoView({ behavior: 'smooth', block: 'start' })
          }
        }, 160)
        return true
      }
      return false
    }

    const applyTargetHash = (rawHref?: string | null) => {
      if (typeof window === 'undefined') return
      const pendingAttendance = consumePendingClassAttendanceTarget()
      if (pendingAttendance) {
        openSpecificPeriodAttendance(
          pendingAttendance.className,
          pendingAttendance.periodIndex,
          pendingAttendance.attendanceAction,
        )
        return
      }
      const parsed = parseNotificationHref(rawHref || window.location.hash)
      const hash = parsed?.baseHash || window.location.hash.replace('#', '').split('?')[0]
      if (!hash) return
      let scrollTargetId = hash
      if (hash === 'class-roster') {
        setMobileTab('roster')
        setMobileRosterSubTab('students')
      } else if (hash === 'usthad-timetable' || hash === 'timetable') {
        setMobileTab('library')
        setLibrarySubTab('timetable')
        scrollTargetId = 'usthad-timetable'
      } else if (hash === 'academic-hub') {
        setMobileTab('roster')
        setMobileRosterSubTab('academic-hub')
        markSectionSeenRef.current('academic')
      } else if (hash === 'usthad-attendance' || hash === 'class-attendance' || hash === 'attendance') {
        markSectionSeenRef.current('attendance')
        if (parsed?.targetClass && parsed?.periodIndex) {
          openSpecificPeriodAttendance(
            parsed.targetClass,
            parsed.periodIndex,
            parsed.attendanceAction,
          )
          return
        }
        setMobileTab('attendance')
        if (hash === 'class-attendance') {
          setAttendanceSubTab('periods')
        }
        scrollTargetId = 'usthad-attendance-top'
      } else if (hash === 'usthad-leave' || hash === 'leave') {
        markSectionSeenRef.current('leave')
        const sem = getActiveSemester()
        const liveBatches = getUsthadLeaveAuthorizedClasses(baseUsthad, sem)
        if (liveBatches.length > 0) {
          setActiveClassName((currentCls) =>
            canUsthadManageLeaveForClass(baseUsthad, currentCls, sem)
              ? currentCls
              : liveBatches[0],
          )
        } else {
          setLeaveSubTab('my-leave')
        }
        setMobileTab('leave')
        scrollTargetId = 'usthad-leave'
      } else if (hash === 'campus-chat') {
        setMobileTab('chat')
        setActiveSidebarHref('#campus-chat')
        markSectionSeenRef.current('chat')
      } else if (hash === 'usthad-notices' || hash === 'notices') {
        markSectionSeenRef.current('notices')
        setMobileTab('notices')
        setActiveSidebarHref('#usthad-notices')
        scrollTargetId = 'usthad-notices'
      } else if (hash === 'usthad-library' || hash === 'library') {
        setMobileTab('library')
        setLibrarySubTab('library')
        scrollTargetId = 'usthad-library'
      } else if (hash === 'usthad-kitabs' || hash === 'digital-library') {
        setMobileTab('library')
        setLibrarySubTab('digital-library')
        scrollTargetId = 'usthad-kitabs'
      } else if (hash === 'university-portal') {
        setMobileTab('library')
        setLibrarySubTab('exam-results')
      }

      window.setTimeout(() => {
        const el = document.getElementById(scrollTargetId)
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' })
        }
      }, 120)
    }

    const syncHash = () => applyTargetHash(window.location.hash)
    const handleNotifNavigate = (e: Event) => {
      const custom = e as CustomEvent<ParsedNotificationTarget>
      applyTargetHash(custom.detail?.href)
    }

    syncHash()
    window.addEventListener('hashchange', syncHash)
    window.addEventListener('ics-notification-navigate', handleNotifNavigate)
    return () => {
      window.removeEventListener('hashchange', syncHash)
      window.removeEventListener('ics-notification-navigate', handleNotifNavigate)
    }
  }, [])

  async function handleUsthadTimetableExport(
    scope: 'personal' | 'class',
    mode: 'download' | 'print',
  ) {
    const busyKey = `${scope}_${mode}`
    setTimetablePdfBusy(busyKey)
    try {
      if (scope === 'personal') {
        await exportUsthadPersonalTimetablePdf({
          usthad: baseUsthad,
          semester: activeSemester,
          mode,
        })
      } else {
        await exportClassTimetablePdf({
          className: activeClassName,
          semester: activeSemester,
          preparedByName: baseUsthad.name,
          preparedByRole: isAssignedClassUsthadForActiveClass ? 'Class Usthad' : 'Usthad',
          highlightUsthad: baseUsthad,
          mode,
        })
      }
    } finally {
      setTimetablePdfBusy(null)
    }
  }

  // Strictly filter students to the logged-in Class Usthad's active assigned class
  const classStudents = useMemo(() => {
    void configVersion
    return students.filter((s) => s.className === activeClassName)
  }, [activeClassName, configVersion])

  // Shared Attendance Overrides
  const [attendanceOverrides, setAttendanceOverrides] = useState<AttendanceOverrideMap>(() =>
    loadAttendanceOverrides(),
  )

  // Selected Student & Month for Attendance Editor
  const [selectedStudentId, setSelectedStudentId] = useState<string>(
    () => classStudents[0]?.id ?? students[0].id,
  )
  const [selectedAttendanceYear, setSelectedAttendanceYear] = useState<number>(() =>
    new Date().getFullYear(),
  )
  const [selectedMonthId, setSelectedMonthId] = useState<string>(() => {
    const now = new Date()
    return toMonthId(now.getFullYear(), now.getMonth() + 1)
  })
  const [editPresent, setEditPresent] = useState<number>(0)
  const [editAbsent, setEditAbsent] = useState<number>(0)
  const [editLeave, setEditLeave] = useState<number>(0)
  const [editAbsentReason, setEditAbsentReason] = useState<string>(ABSENT_REASONS[0])
  const [editLeaveReason, setEditLeaveReason] = useState<string>(ATTENDANCE_LEAVE_REASONS[0])
  const [focusedReasonField, setFocusedReasonField] = useState<'absent' | 'leave' | null>(null)
  const [attendanceSavedToast, setAttendanceSavedToast] = useState<string | null>(null)
  const [pdfReportStudent, setPdfReportStudent] = useState<Student | null>(null)

  // Roster Search & Status Filter
  const [rosterSearch, setRosterSearch] = useState('')
  const [rosterFilter, setRosterFilter] = useState<'all' | 'academy' | 'leave'>('all')

  // Class Leave Entries Map (studentId -> entries[])
  const [classLeaveMap, setClassLeaveMap] = useState<Record<string, SavedLeaveEntry[]>>({})
  const [leaveClassFilter, setLeaveClassFilter] = useState<string>('ALL')
  const [leaveStudentId, setLeaveStudentId] = useState<string>('')
  const [leaveActionType, setLeaveActionType] = useState<'application' | 'return'>('application')
  const [leaveDate, setLeaveDate] = useState<DateValue>(() => getCurrentDateTime().date)
  const [leaveTime, setLeaveTime] = useState<Time12Value>(() => getCurrentDateTime().time)
  const [isManualLeaveDateTime, setIsManualLeaveDateTime] = useState(false)
  const [leaveReason, setLeaveReason] = useState<string>(leaveReasons[0])
  const [leaveDetails, setLeaveDetails] = useState<string>('')
  const [leaveSavedToast, setLeaveSavedToast] = useState<string | null>(null)
  const [returnToAttendanceContext, setReturnToAttendanceContext] = useState<{
    periodKey: string | null
    scrollId: string
    studentName: string
  } | null>(null)

  // Usthad Self-Leave Registration State
  const [usthadLeaveEntries, setUsthadLeaveEntries] = useState<UsthadLeaveEntry[]>([])
  const [allUsthadLeaveEntries, setAllUsthadLeaveEntries] = useState<UsthadLeaveEntry[]>([])
  const [usthadLeaveVersion, setUsthadLeaveVersion] = useState(0)
  const [myLeaveTargetUsthadId, setMyLeaveTargetUsthadId] = useState<string>('')
  const [myLeaveActionType, setMyLeaveActionType] = useState<'application' | 'return'>('application')
  const [myLeaveDate, setMyLeaveDate] = useState<DateValue>(() => getCurrentDateTime().date)
  const [myLeaveTime, setMyLeaveTime] = useState<Time12Value>(() => getCurrentDateTime().time)
  const [isManualMyLeaveDateTime, setIsManualMyLeaveDateTime] = useState(false)
  const [myLeaveReason, setMyLeaveReason] = useState<string>(USTHAD_LEAVE_REASONS[0])
  const [myLeaveOtherReason, setMyLeaveOtherReason] = useState<string>('')
  const [myLeaveToast, setMyLeaveToast] = useState<string | null>(null)

  const refreshUsthadLeaves = useCallback(() => {
    setUsthadLeaveEntries(loadUsthadLeaveRecordsLocal(liveBaseUsthad.id))
    setAllUsthadLeaveEntries(loadAllUsthadLeaveRecordsLocal())
    setUsthadLeaveVersion((v) => v + 1)
  }, [liveBaseUsthad.id])

  useEffect(() => {
    ensureUsthadLeavesRtdbSync()
    refreshUsthadLeaves()
    window.addEventListener(USTHAD_LEAVE_RECORDS_UPDATED_EVENT, refreshUsthadLeaves)
    window.addEventListener('storage', refreshUsthadLeaves)
    return () => {
      window.removeEventListener(USTHAD_LEAVE_RECORDS_UPDATED_EVENT, refreshUsthadLeaves)
      window.removeEventListener('storage', refreshUsthadLeaves)
    }
  }, [refreshUsthadLeaves])

  const myActiveUsthadLeaveToday = useMemo(() => {
    void usthadLeaveVersion
    return getUsthadActiveLeaveForDate(liveBaseUsthad, undefined, customNotices, clockTick)
  }, [liveBaseUsthad, usthadLeaveVersion, customNotices, clockTick])

  const myTimeStats = useMemo(() => {
    void usthadLeaveVersion
    return computeUsthadTimeStats(liveBaseUsthad.id)
  }, [liveBaseUsthad.id, usthadLeaveVersion])

  const myWeekendExemption = useMemo(
    () => getUsthadWeekendExemptionStatus(liveBaseUsthad),
    [liveBaseUsthad],
  )

  const myReturnCooldown = useMemo(() => {
    void usthadLeaveVersion
    if (!myActiveUsthadLeaveToday || myActiveUsthadLeaveToday.isHolidayAuto) {
      return { blocked: false, remainingMinutes: 0, unlockAtFormatted: '' }
    }
    return getLeaveReturnCooldownStatus({
      dateString: myActiveUsthadLeaveToday.sinceDate,
      timeString: myActiveUsthadLeaveToday.sinceTime,
      createdAtMs: myActiveUsthadLeaveToday.createdAtMs,
    })
  }, [myActiveUsthadLeaveToday, usthadLeaveVersion])

  async function recordMyUsthadLeaveOrReturn(
    targetUsthad: Pick<ClassUsthad, 'id' | 'name' | 'staffId'>,
    recordType: 'application' | 'return',
    reasonText: string,
    detailsText: string,
    overrideDateTime?: { dateString: string; timeString: string },
  ): Promise<boolean> {
    const canonicalId = getCanonicalUsthadId(targetUsthad.id)
    const { dateString, timeString } = overrideDateTime ?? formatNowParts()

    if (overrideDateTime && isLeaveDateTimeInFuture(dateString, timeString)) {
      setMyLeaveToast('Future dates or times are not allowed for leave or return registration.')
      window.setTimeout(() => setMyLeaveToast(null), 4500)
      return false
    }

    const existing = loadUsthadLeaveRecordsLocal(canonicalId)
    if (recordType === 'return') {
      const latestApp = existing.find((e) => e.recordType === 'application')
      if (latestApp && existing[0]?.recordType === 'application') {
        const returnMs = parseLeaveDateTimeToMs(dateString, timeString) ?? Date.now()
        const cooldown = getLeaveReturnCooldownStatus(latestApp, returnMs)
        if (cooldown.blocked) {
          setMyLeaveToast(
            `Campus return unlocks 1 hour after leave departure (wait ${cooldown.remainingMinutes} min, after ${cooldown.unlockAtFormatted}).`,
          )
          window.setTimeout(() => setMyLeaveToast(null), 5000)
          return false
        }
      }
    }

    const actorCanonicalId = getCanonicalUsthadId(liveBaseUsthad.id)
    const isForOtherUsthad = canonicalId !== actorCanonicalId
    const newEntry: UsthadLeaveEntry = {
      id: `usthad_leave_${canonicalId}_${Date.now()}`,
      usthadId: canonicalId,
      usthadName: targetUsthad.name,
      staffId: targetUsthad.staffId,
      recordType,
      dateString,
      timeString,
      reason:
        recordType === 'return'
          ? 'Returned to Academy Campus'
          : reasonText,
      details: detailsText,
      recordedById: actorCanonicalId,
      recordedByName: liveBaseUsthad.name,
      recordedByRole: liveBaseUsthad.isPrincipalRole
        ? 'Principal'
        : isForOtherUsthad
          ? myLeaveAuthorityRoleLabel
          : 'Usthad',
      createdAtMs: Date.now(),
    }
    saveUsthadLeaveRecordsLocalAndSync(canonicalId, [newEntry, ...existing])
    refreshUsthadLeaves()

    const activePrincipalCanonicalId = getCanonicalUsthadId(
      ACADEMY_PRINCIPAL.usthadId || 'usthad-07',
    )
    publishCampusNotification({
      type: 'leave',
      category: 'usthad-leave-private',
      targetPrincipalAndManagerOnly: true,
      targetRecipientIds: [
        activePrincipalCanonicalId,
        'principal-01',
        ACADEMY_MANAGER.id,
      ],
      title:
        recordType === 'return'
          ? `Usthad Returned • ${targetUsthad.name}`
          : `Usthad On Leave • ${targetUsthad.name}`,
      message: isForOtherUsthad
        ? recordType === 'return'
          ? `${myLeaveAuthorityRoleLabel} ${liveBaseUsthad.name} marked ${targetUsthad.name} Returned to Academy on ${dateString} at ${timeString}. Regular classes resumed.`
          : `${myLeaveAuthorityRoleLabel} ${liveBaseUsthad.name} registered ${targetUsthad.name} On Leave (${reasonText}) on ${dateString} at ${timeString}. Scheduled classes auto-marked Not Held until return.`
        : recordType === 'return'
          ? `${targetUsthad.name} returned to academy on ${dateString} at ${timeString}. Regular classes resumed.`
          : `${targetUsthad.name} registered leave (${reasonText}) on ${dateString} at ${timeString}. Scheduled classes auto-marked Not Held until return.`,
      actorId: getCanonicalUsthadId(liveBaseUsthad.id),
      actorName: isForOtherUsthad
        ? `${liveBaseUsthad.name} (${myLeaveAuthorityRoleLabel})`
        : liveBaseUsthad.name,
      href: '#usthad-leave',
    })

    setMyLeaveToast(
      recordType === 'return'
        ? `Marked ${targetUsthad.name} Returned to Academy (${dateString} at ${timeString}) & synced to Firebase!`
        : `Registered ${targetUsthad.name} On Leave & synced to Firebase! Scheduled classes auto-marked Not Held until return.`,
    )
    window.setTimeout(() => setMyLeaveToast(null), 4500)
    return true
  }

  function openSafeStudentReturnForm(studentTarget: Student) {
    setReturnToAttendanceContext(null)
    if (hasInstitutionWideLeave && leaveClassFilter !== 'ALL' && leaveClassFilter !== studentTarget.className) {
      setLeaveClassFilter('ALL')
    }
    setLeaveStudentId(studentTarget.id)
    setLeaveActionType('return')
    resetUsthadLeaveDateTimeToLive()
    setLeaveSubTab('grant')
    window.setTimeout(() => {
      document.getElementById('usthad-leave-form')?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      })
    }, 80)
  }

  function handleRequestStudentLeaveFromAttendance(
    studentTarget: Student,
    periodKey: string | null,
    scrollId: string,
  ) {
    if (!canUsthadManageLeaveForClass(liveBaseUsthad, studentTarget.className, activeSemester)) {
      return
    }
    if (leaveClassFilter !== 'ALL' && leaveClassFilter !== studentTarget.className) {
      setLeaveClassFilter('ALL')
    }
    setReturnToAttendanceContext({
      periodKey,
      scrollId,
      studentName: studentTarget.name,
    })
    setLeaveStudentId(studentTarget.id)
    setLeaveActionType('application')
    resetUsthadLeaveDateTimeToLive()
    setLeaveSubTab('grant')
    setMobileTab('leave')
    window.setTimeout(() => {
      document.getElementById('usthad-leave-form')?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      })
    }, 80)
  }

  function handleReturnBackToAttendance(ctx: {
    periodKey: string | null
    scrollId: string
  }) {
    setReturnToAttendanceContext(null)
    setLeaveStudentId('')
    setAttendanceSubTab('periods')
    if (ctx.periodKey) {
      setExpandedPeriodKey(ctx.periodKey)
    }
    setMobileTab('attendance')
    window.setTimeout(() => {
      const targetEl =
        document.getElementById(ctx.scrollId) ||
        document.getElementById('usthad-attendance-top')
      targetEl?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 100)
  }

  function openSafeUsthadReturnForm(targetUsthadId?: string) {
    const canonicalTarget = targetUsthadId ? getCanonicalUsthadId(targetUsthadId) : ''
    const selfCid = getCanonicalUsthadId(liveBaseUsthad.id)
    setMyLeaveTargetUsthadId(
      canManageAllUsthadLeaves
        ? canonicalTarget || selfCid
        : '',
    )
    setMyLeaveActionType('return')
    setIsManualMyLeaveDateTime(false)
    const live = getCurrentDateTime()
    setMyLeaveDate(live.date)
    setMyLeaveTime(live.time)
    setLeaveSubTab('my-leave')
    window.setTimeout(() => {
      document.getElementById('my-usthad-leave-form')?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      })
    }, 80)
  }

  const selectedFacultyUsthad = useMemo(() => {
    void configVersion
    if (!canManageAllUsthadLeaves) return liveBaseUsthad
    if (!myLeaveTargetUsthadId) return null
    return (
      eligibleFacultyUsthads.find(
        (u) => getCanonicalUsthadId(u.id) === getCanonicalUsthadId(myLeaveTargetUsthadId),
      ) ?? null
    )
  }, [canManageAllUsthadLeaves, eligibleFacultyUsthads, liveBaseUsthad, myLeaveTargetUsthadId, configVersion])

  const effectiveMyLeaveTarget = selectedFacultyUsthad ?? liveBaseUsthad

  const effectiveMyLeaveTargetCanonicalId = selectedFacultyUsthad
    ? getCanonicalUsthadId(selectedFacultyUsthad.id)
    : ''

  const isManagingOtherUsthad =
    canManageAllUsthadLeaves &&
    Boolean(selectedFacultyUsthad) &&
    effectiveMyLeaveTargetCanonicalId !== getCanonicalUsthadId(liveBaseUsthad.id)

  const targetFormUsthadActiveLeave = useMemo(() => {
    void usthadLeaveVersion
    if (canManageAllUsthadLeaves && !selectedFacultyUsthad) return null
    if (!isManagingOtherUsthad) return myActiveUsthadLeaveToday
    return getUsthadActiveLeaveForDate(effectiveMyLeaveTarget, undefined, customNotices, clockTick)
  }, [
    canManageAllUsthadLeaves,
    selectedFacultyUsthad,
    isManagingOtherUsthad,
    myActiveUsthadLeaveToday,
    effectiveMyLeaveTarget,
    usthadLeaveVersion,
    customNotices,
    clockTick,
  ])

  const isTargetFormUsthadOnManualLeave = Boolean(
    targetFormUsthadActiveLeave && !targetFormUsthadActiveLeave.isHolidayAuto,
  )

  async function handleSubmitMyUsthadLeave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (canManageAllUsthadLeaves && !selectedFacultyUsthad) return
    const targetHoliday = isManagingOtherUsthad
      ? getUsthadOfficialHolidayStatus(effectiveMyLeaveTarget, undefined, customNotices, clockTick)
      : myHolidayStatus
    if (targetHoliday.isOnHolidayLeave && !isTargetFormUsthadOnManualLeave) return
    if (myLeaveActionType === 'application' && isTargetFormUsthadOnManualLeave) return
    if (myLeaveActionType === 'return' && !isTargetFormUsthadOnManualLeave) return
    if (
      myLeaveActionType === 'application' &&
      myLeaveReason === LEAVE_OTHER_OPTION &&
      !myLeaveOtherReason.trim()
    ) {
      return
    }
    const dateString = `${myLeaveDate.day} ${myLeaveDate.month} ${myLeaveDate.year}`
    const timeString = `${myLeaveTime.hour}:${myLeaveTime.minute} ${myLeaveTime.period}`
    if (isLeaveDateTimeInFuture(dateString, timeString)) {
      setMyLeaveToast('Future dates or times are not allowed. Select current or past time.')
      window.setTimeout(() => setMyLeaveToast(null), 4500)
      return
    }
    if (myLeaveActionType === 'return' && targetFormUsthadActiveLeave) {
      const returnMs = parseLeaveDateTimeToMs(dateString, timeString) ?? Date.now()
      const cooldown = getLeaveReturnCooldownStatus(
        {
          dateString: targetFormUsthadActiveLeave.sinceDate,
          timeString: targetFormUsthadActiveLeave.sinceTime,
          createdAtMs: targetFormUsthadActiveLeave.createdAtMs,
        },
        returnMs,
      )
      if (cooldown.blocked) {
        setMyLeaveToast(
          `Return unlocks 1 hour after departure (${cooldown.remainingMinutes} min remaining, after ${cooldown.unlockAtFormatted}).`,
        )
        window.setTimeout(() => setMyLeaveToast(null), 5000)
        return
      }
    }
    const finalReason =
      myLeaveActionType === 'return'
        ? 'Returned to Academy Campus'
        : myLeaveReason === LEAVE_OTHER_OPTION
          ? myLeaveOtherReason.trim()
          : myLeaveReason
    const finalDetails =
      myLeaveActionType === 'return'
        ? isManagingOtherUsthad
          ? `Campus Return confirmed by ${myLeaveAuthorityRoleLabel} ${liveBaseUsthad.name}`
          : 'Self-recorded campus return'
        : isManagingOtherUsthad
          ? `Registered by ${myLeaveAuthorityRoleLabel} ${liveBaseUsthad.name}`
          : myLeaveReason === LEAVE_OTHER_OPTION
            ? myLeaveOtherReason.trim()
            : ''
    const saved = await recordMyUsthadLeaveOrReturn(
      effectiveMyLeaveTarget,
      myLeaveActionType,
      finalReason,
      finalDetails,
      { dateString, timeString },
    )
    if (!saved) return
    setMyLeaveTargetUsthadId('')
    setMyLeaveOtherReason('')
    setIsManualMyLeaveDateTime(false)
    const live = getCurrentDateTime()
    setMyLeaveDate(live.date)
    setMyLeaveTime(live.time)
  }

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

  function handleDeleteMyUsthadLeaveEntry(entry: UsthadLeaveEntry) {
    const existing = loadUsthadLeaveRecordsLocal(entry.usthadId)
    saveUsthadLeaveRecordsLocalAndSync(
      entry.usthadId,
      existing.filter((item) => item.id !== entry.id),
    )
    refreshUsthadLeaves()
  }

  function handleUpdateMyUsthadLeaveCycle(usthadId: string, patch: LeaveCycleEditPatch) {
    const existing = loadUsthadLeaveRecordsLocal(usthadId)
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
    saveUsthadLeaveRecordsLocalAndSync(usthadId, updated)
    refreshUsthadLeaves()
    setMyLeaveToast('Leave record updated & synced to Firebase.')
    window.setTimeout(() => setMyLeaveToast(null), 4000)
  }

  // Students eligible for direct Leave / Return registration in the Leave tab:
  // 1) Principal / Swadr / Staff Secretary -> ALL academy students (filterable by class)
  // 2) Assigned Class Usthad -> students of their assigned Class Usthad class(es)
  // 3) Subject-only Usthad -> [] (no student leave/return registration)
  const leaveAuthorizedStudents = useMemo(() => {
    void configVersion
    if (hasInstitutionWideLeave) {
      return students
    }
    if (assignedClassUsthadBatches.length > 0) {
      return students.filter((s) => assignedClassUsthadBatches.includes(s.className))
    }
    return []
  }, [hasInstitutionWideLeave, assignedClassUsthadBatches, configVersion])

  const filteredLeaveScopeStudents = useMemo(() => {
    if (leaveAuthorizedClasses.length <= 1 || leaveClassFilter === 'ALL') {
      return leaveAuthorizedStudents
    }
    return leaveAuthorizedStudents.filter((s) => s.className === leaveClassFilter)
  }, [leaveAuthorizedClasses, leaveClassFilter, leaveAuthorizedStudents])

  useEffect(() => {
    if (
      leaveStudentId &&
      !filteredLeaveScopeStudents.some((s) => s.id === leaveStudentId)
    ) {
      setLeaveStudentId('')
    }
  }, [filteredLeaveScopeStudents, leaveStudentId])

  const syncUsthadLeaveDateTime = useCallback(() => {
    const { date, time } = getCurrentDateTime()
    setLeaveDate((prev) =>
      prev.day === date.day && prev.month === date.month && prev.year === date.year ? prev : date,
    )
    setLeaveTime((prev) =>
      prev.hour === time.hour && prev.minute === time.minute && prev.period === time.period
        ? prev
        : time,
    )
  }, [])

  function resetUsthadLeaveDateTimeToLive() {
    setIsManualLeaveDateTime(false)
    const { date, time } = getCurrentDateTime()
    setLeaveDate(date)
    setLeaveTime(time)
  }

  useEffect(() => {
    if (isManualLeaveDateTime) return
    syncUsthadLeaveDateTime()
    const timer = window.setInterval(syncUsthadLeaveDateTime, 1000)
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        syncUsthadLeaveDateTime()
      }
    }
    window.addEventListener('focus', handleVisibilityOrFocus)
    document.addEventListener('visibilitychange', handleVisibilityOrFocus)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', handleVisibilityOrFocus)
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus)
    }
  }, [isManualLeaveDateTime, syncUsthadLeaveDateTime])

  useEffect(() => {
    if (isManualMyLeaveDateTime) return
    const syncMyClock = () => {
      const { date, time } = getCurrentDateTime()
      setMyLeaveDate((prev) =>
        prev.day === date.day && prev.month === date.month && prev.year === date.year ? prev : date,
      )
      setMyLeaveTime((prev) =>
        prev.hour === time.hour && prev.minute === time.minute && prev.period === time.period
          ? prev
          : time,
      )
    }
    syncMyClock()
    const timer = window.setInterval(syncMyClock, 1000)
    return () => window.clearInterval(timer)
  }, [isManualMyLeaveDateTime])

  // Notice Board Publisher State
  const [noticeTitle, setNoticeTitle] = useState('')

  useEffect(() => {
    const syncAttendance = () => {
      setAttendanceOverrides(loadAttendanceOverrides())
      setPeriodSubmissionsMap(loadPeriodAttendanceSubmissions())
    }
    const syncNotices = () => setCustomNotices(loadCustomNotices())
    const syncAll = () => {
      setAttendanceOverrides(loadAttendanceOverrides())
      setPeriodSubmissionsMap(loadPeriodAttendanceSubmissions())
      setCustomNotices(loadCustomNotices())
    }
    window.addEventListener('ics-attendance-updated', syncAttendance)
    window.addEventListener('ics-period-attendance-updated', syncAttendance)
    window.addEventListener('ics-notices-updated', syncNotices)
    window.addEventListener('ics-academy-config-updated', syncAll)
    window.addEventListener('storage', syncAll)
    return () => {
      window.removeEventListener('ics-attendance-updated', syncAttendance)
      window.removeEventListener('ics-period-attendance-updated', syncAttendance)
      window.removeEventListener('ics-notices-updated', syncNotices)
      window.removeEventListener('ics-academy-config-updated', syncAll)
      window.removeEventListener('storage', syncAll)
    }
  }, [])
  const [noticeCategory, setNoticeCategory] = useState<Notice['category']>('Hostel')
  const [noticePinned, setNoticePinned] = useState(true)
  const [noticeBody, setNoticeBody] = useState('')
  const [noticeTargetScope, setNoticeTargetScope] = useState<
    'all' | 'my-class' | 'high-school' | 'bs-degree' | 'custom'
  >('all')
  const [noticeCustomBatches, setNoticeCustomBatches] = useState<string[]>(() => [
    usthad.className,
  ])
  const [isHolidayNotice, setIsHolidayNotice] = useState(false)
  const [holidayType, setHolidayType] = useState<OfficialHolidayMeta['holidayType']>(
    'monthly-second-saturday',
  )
  const [holidayDeductionScope, setHolidayDeductionScope] =
    useState<HolidayDeductionScope>('open-days')
  const [holidayMonthId, setHolidayMonthId] = useState<string>(() => {
    const now = new Date()
    return toMonthId(now.getFullYear(), now.getMonth() + 1)
  })
  const [holidayDepartureDate, setHolidayDepartureDate] = useState(() => {
    const now = new Date()
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  })
  const [holidayDepartureTime, setHolidayDepartureTime] = useState('12:45')
  const [holidayReturnDate, setHolidayReturnDate] = useState(() => {
    const next = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000)
    return `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-${String(next.getDate()).padStart(2, '0')}`
  })
  const [holidayReturnTime, setHolidayReturnTime] = useState('07:30')
  const [holidayDaysDeducted, setHolidayDaysDeducted] = useState('3')
  const [holidayAnnouncedBy, setHolidayAnnouncedBy] = useState('Principal')
  const [noticeToast, setNoticeToast] = useState<string | null>(null)
  const [noticeActionBusyKey, setNoticeActionBusyKey] = useState<string | null>(null)

  const myHolidayStatus = useMemo(
    () => getUsthadOfficialHolidayStatus(liveBaseUsthad, undefined, customNotices, clockTick),
    [liveBaseUsthad, customNotices, clockTick],
  )

  const activeOnLeaveUsthadsMap = useMemo(() => {
    void configVersion
    void usthadLeaveVersion
    return loadActiveOnLeaveUsthads(undefined, customNotices, clockTick)
  }, [configVersion, usthadLeaveVersion, customNotices, clockTick])

  const allActiveOnLeaveUsthads = useMemo(() => {
    return Object.values(activeOnLeaveUsthadsMap).sort((a, b) => {
      const aMs = a.isHolidayAuto ? 0 : getActiveLeaveSortTimestampMs(a)
      const bMs = b.isHolidayAuto ? 0 : getActiveLeaveSortTimestampMs(b)
      if (bMs !== aMs) return bMs - aMs
      return (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0)
    })
  }, [activeOnLeaveUsthadsMap])

  // Digital Library Kitab Uploader State
  const [localKitabUploads, setLocalKitabUploads] = useState<DigitalKitabItem[]>([])
  const [kitabTitle, setKitabTitle] = useState('')
  const [kitabArabicTitle, setKitabArabicTitle] = useState('')
  const [kitabAuthor, setKitabAuthor] = useState('')
  const [kitabCategory, setKitabCategory] = useState<KitabCategory>('fiqh')
  const [kitabPages, setKitabPages] = useState('180')
  const [kitabLanguage, setKitabLanguage] = useState('Arabic & Malayalam')
  const [kitabSummary, setKitabSummary] = useState('')
  const [selectedPdfFile, setSelectedPdfFile] = useState<File | null>(null)
  const [uploadingKitab, setUploadingKitab] = useState(false)
  const [kitabStatusMsg, setKitabStatusMsg] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const refreshClassLeaves = useCallback(() => {
    const nextMap: Record<string, SavedLeaveEntry[]> = {}
    const targets = hasInstitutionWideLeave
      ? students
      : Array.from(
          new Map([...classStudents, ...leaveAuthorizedStudents].map((s) => [s.id, s])).values(),
        )
    for (const st of targets) {
      const entries = loadStudentLeaveEntriesFromStorage(st.id)
      nextMap[st.id] = entries.sort((a, b) => b.createdAtMs - a.createdAtMs)
    }
    setClassLeaveMap(nextMap)
  }, [classStudents, leaveAuthorizedStudents, hasInstitutionWideLeave])

  useEffect(() => {
    ensureStudentLeavesRtdbSync()
    refreshClassLeaves()
    window.addEventListener(LEAVE_RECORDS_UPDATED_EVENT, refreshClassLeaves)
    window.addEventListener('storage', refreshClassLeaves)
    try {
      const savedKitabs = window.localStorage.getItem(LOCAL_UPLOADS_STORAGE_KEY)
      if (savedKitabs) {
        const parsed = JSON.parse(savedKitabs) as DigitalKitabItem[]
        if (Array.isArray(parsed)) setLocalKitabUploads(parsed)
      }
    } catch {
      // Ignore storage errors
    }
    return () => {
      window.removeEventListener(LEAVE_RECORDS_UPDATED_EVENT, refreshClassLeaves)
      window.removeEventListener('storage', refreshClassLeaves)
    }
  }, [refreshClassLeaves])

  const selectedStudent = useMemo(
    () => classStudents.find((s) => s.id === selectedStudentId) ?? classStudents[0],
    [classStudents, selectedStudentId],
  )

  const selectedStudentEffective = useMemo(
    () =>
      selectedStudent
        ? getEffectiveStudentAttendance(
            selectedStudent,
            attendanceOverrides,
            customNotices,
            selectedAttendanceYear,
          )
        : null,
    [selectedStudent, attendanceOverrides, customNotices, selectedAttendanceYear],
  )

  const selectedMonthRecord = useMemo(
    () =>
      selectedStudentEffective?.monthlyAttendance.find((m) => m.id === selectedMonthId) ??
      selectedStudentEffective?.monthlyAttendance[0],
    [selectedStudentEffective, selectedMonthId],
  )

  const classClosureStatus = useMemo(
    () => getActiveAcademyClosure(customNotices, activeClassName, clockTick),
    [customNotices, activeClassName, clockTick],
  )

  // Keep the editor numeric inputs synced with the currently selected student & month
  useEffect(() => {
    if (selectedMonthRecord && selectedStudent) {
      setEditPresent(selectedMonthRecord.present)
      setEditAbsent(selectedMonthRecord.absent)
      setEditLeave(selectedMonthRecord.leave)
      const existingOverride = attendanceOverrides[`${selectedStudent.id}__${selectedMonthRecord.id}`]
      setEditAbsentReason(existingOverride?.absentReason ?? ABSENT_REASONS[0])
      setEditLeaveReason(existingOverride?.leaveReason ?? ATTENDANCE_LEAVE_REASONS[0])
      setFocusedReasonField(null)
    }
  }, [selectedMonthRecord, selectedStudent, attendanceOverrides])

  // Enrich class students with live effective attendance & leave status (including Official Holiday auto-On-Leave)
  const enrichedClassStudents = useMemo(() => {
    return classStudents.map((st) => {
      const effective = getEffectiveStudentAttendance(st, attendanceOverrides, customNotices)
      const totalDays = effective.attendance.workingDays
      const overallRate =
        totalDays > 0 ? Math.round((effective.attendance.present / totalDays) * 1000) / 10 : 0
      const leaveEntries = classLeaveMap[st.id] ?? []
      const latestEntry = leaveEntries[0] ?? null
      const manualOnLeave = latestEntry?.recordType === 'application'
      const holidayStatus = isClassOnOfficialHolidayNowOrDate(st.className, undefined, customNotices, clockTick)
      const isOnLeave = manualOnLeave || holidayStatus.isHoliday
      return {
        student: st,
        effective,
        overallRate,
        isOnLeave,
        isOfficialHoliday: holidayStatus.isHoliday && !manualOnLeave,
        holidayNoticeTitle: holidayStatus.notice?.title ?? '',
        activeLeaveEntry: manualOnLeave ? latestEntry : null,
      }
    })
  }, [classStudents, attendanceOverrides, customNotices, classLeaveMap, clockTick])

  const studentsCurrentlyOnLeave = useMemo(
    () =>
      enrichedClassStudents
        .filter((item) => item.isOnLeave)
        .sort((a, b) => {
          const aMs = getActiveLeaveSortTimestampMs(a.activeLeaveEntry)
          const bMs = getActiveLeaveSortTimestampMs(b.activeLeaveEntry)
          if (bMs !== aMs) return bMs - aMs
          return (b.activeLeaveEntry?.createdAtMs ?? 0) - (a.activeLeaveEntry?.createdAtMs ?? 0)
        }),
    [enrichedClassStudents],
  )

  const classAverageAttendance = useMemo(() => {
    if (enrichedClassStudents.length === 0) return 0
    const sum = enrichedClassStudents.reduce((acc, item) => acc + item.overallRate, 0)
    return Math.round((sum / enrichedClassStudents.length) * 10) / 10
  }, [enrichedClassStudents])

  const filteredRoster = useMemo(() => {
    const q = rosterSearch.trim().toLowerCase()
    const filtered = enrichedClassStudents.filter((item) => {
      if (rosterFilter === 'academy' && item.isOnLeave) return false
      if (rosterFilter === 'leave' && !item.isOnLeave) return false
      if (!q) return true
      return (
        item.student.name.toLowerCase().includes(q) ||
        item.student.admissionNo.toLowerCase().includes(q)
      )
    })
    if (rosterFilter === 'leave') {
      return [...filtered].sort((a, b) => {
        const aMs = getActiveLeaveSortTimestampMs(a.activeLeaveEntry)
        const bMs = getActiveLeaveSortTimestampMs(b.activeLeaveEntry)
        if (bMs !== aMs) return bMs - aMs
        return (b.activeLeaveEntry?.createdAtMs ?? 0) - (a.activeLeaveEntry?.createdAtMs ?? 0)
      })
    }
    return filtered
  }, [enrichedClassStudents, rosterFilter, rosterSearch])

  const leaveScopeOnLeave = useMemo(() => {
    return filteredLeaveScopeStudents
      .map((st) => {
        const leaveEntries = classLeaveMap[st.id] ?? []
        const latestEntry = leaveEntries[0] ?? null
        const manualOnLeave = latestEntry?.recordType === 'application'
        const holidayStatus = isClassOnOfficialHolidayNowOrDate(st.className, undefined, customNotices, clockTick)
        const isOnLeave = manualOnLeave || holidayStatus.isHoliday
        return {
          student: st,
          isOnLeave,
          isOfficialHoliday: holidayStatus.isHoliday && !manualOnLeave,
          holidayTitle: holidayStatus.notice?.title ?? 'Official Academy Holiday',
          holidaySchedule: holidayStatus.scheduleLabel ?? '',
          activeLeaveEntry: manualOnLeave ? latestEntry : null,
        }
      })
      .filter((item) => item.isOnLeave)
      .sort((a, b) => {
        const aMs = getActiveLeaveSortTimestampMs(a.activeLeaveEntry)
        const bMs = getActiveLeaveSortTimestampMs(b.activeLeaveEntry)
        if (bMs !== aMs) return bMs - aMs
        return (b.activeLeaveEntry?.createdAtMs ?? 0) - (a.activeLeaveEntry?.createdAtMs ?? 0)
      })
  }, [filteredLeaveScopeStudents, classLeaveMap, customNotices, clockTick])

  const allClassLeaveLogs = useMemo(() => {
    const all: SavedLeaveEntry[] = []
    for (const st of filteredLeaveScopeStudents) {
      const entries = classLeaveMap[st.id] ?? []
      all.push(...entries)
    }
    return all.sort((a, b) => b.createdAtMs - a.createdAtMs)
  }, [filteredLeaveScopeStudents, classLeaveMap])

  const isUsthadMonthAttendanceDirty = useMemo(() => {
    if (!selectedStudent || !selectedMonthRecord) return false
    const cleanP = Math.max(0, Math.min(31, Number(editPresent) || 0))
    const cleanA = Math.max(0, Math.min(31, Number(editAbsent) || 0))
    const cleanL = Math.max(0, Math.min(31, Number(editLeave) || 0))
    const existingOv = attendanceOverrides[`${selectedStudent.id}__${selectedMonthRecord.id}`]
    const savedAbsReason = existingOv?.absentReason ?? ABSENT_REASONS[0]
    const savedLvReason = existingOv?.leaveReason ?? ATTENDANCE_LEAVE_REASONS[0]
    if (cleanP !== selectedMonthRecord.present) return true
    if (cleanA !== selectedMonthRecord.absent) return true
    if (cleanL !== selectedMonthRecord.leave) return true
    if (cleanA > 0 && editAbsentReason !== savedAbsReason) return true
    if (cleanL > 0 && editLeaveReason !== savedLvReason) return true
    return false
  }, [
    selectedStudent,
    selectedMonthRecord,
    editPresent,
    editAbsent,
    editLeave,
    editAbsentReason,
    editLeaveReason,
    attendanceOverrides,
  ])

  const hasCurrentMonthOverride = useMemo(() => {
    if (!selectedStudent || !selectedMonthRecord) return false
    return Boolean(attendanceOverrides[`${selectedStudent.id}__${selectedMonthRecord.id}`])
  }, [selectedStudent, selectedMonthRecord, attendanceOverrides])

  const isUsthadLeaveActionDuplicate = useMemo(() => {
    const targetStudent = leaveAuthorizedStudents.find((s) => s.id === leaveStudentId)
    if (!targetStudent) return true
    const leaveEntries = classLeaveMap[targetStudent.id] ?? []
    const latestEntry = leaveEntries[0] ?? null
    const targetIsOnLeave = latestEntry?.recordType === 'application'
    if (leaveActionType === 'return') {
      return !targetIsOnLeave
    }
    return targetIsOnLeave
  }, [leaveAuthorizedStudents, classLeaveMap, leaveStudentId, leaveActionType])

  function handleSaveMonthAttendance(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selectedStudent || !selectedMonthRecord || !isUsthadMonthAttendanceDirty) return

    const cleanAbsent = Math.max(0, Math.min(31, Number(editAbsent) || 0))
    const cleanLeave = Math.max(0, Math.min(31, Number(editLeave) || 0))
    const key = `${selectedStudent.id}__${selectedMonthRecord.id}`
    const nextOverrides: AttendanceOverrideMap = {
      ...attendanceOverrides,
      [key]: {
        present: Math.max(0, Math.min(31, Number(editPresent) || 0)),
        absent: cleanAbsent,
        leave: cleanLeave,
        ...(cleanAbsent > 0 ? { absentReason: editAbsentReason } : {}),
        ...(cleanLeave > 0 ? { leaveReason: editLeaveReason } : {}),
      },
    }
    setAttendanceOverrides(nextOverrides)
    saveAttendanceOverrides(nextOverrides)
    const reasonSummaryParts: string[] = []
    if (cleanAbsent > 0) reasonSummaryParts.push(`Absent: ${editAbsentReason}`)
    if (cleanLeave > 0) reasonSummaryParts.push(`Leave: ${editLeaveReason}`)
    setAttendanceSavedToast(
      `Updated ${selectedMonthRecord.month} ${selectedMonthRecord.year} attendance for ${selectedStudent.name}${reasonSummaryParts.length > 0 ? ` (${reasonSummaryParts.join(' · ')})` : ''}.`,
    )
    window.setTimeout(() => setAttendanceSavedToast(null), 4000)
  }

  function handleResetMonthAttendance() {
    if (!selectedStudent || !selectedMonthRecord) return
    if (!hasCurrentMonthOverride && !isUsthadMonthAttendanceDirty) return
    const key = `${selectedStudent.id}__${selectedMonthRecord.id}`
    const nextOverrides = { ...attendanceOverrides }
    delete nextOverrides[key]
    setAttendanceOverrides(nextOverrides)
    saveAttendanceOverrides(nextOverrides)
    setAttendanceSavedToast(
      `Reset ${selectedMonthRecord.month} ${selectedMonthRecord.year} attendance to default for ${selectedStudent.name}.`,
    )
    window.setTimeout(() => setAttendanceSavedToast(null), 4000)
  }

  async function recordUsthadLeaveOrReturn(
    targetStudent: Student,
    recordType: 'application' | 'return',
    reasonText: string,
    detailsText: string,
    overrideDateTime?: { dateString: string; timeString: string },
  ) {
    const canManageTargetStudent = canUsthadManageLeaveForClass(
      liveBaseUsthad,
      targetStudent.className,
      activeSemester,
    )
    if (!canManageTargetStudent) return

    const classHoliday = isClassOnOfficialHolidayNowOrDate(
      targetStudent.className,
      undefined,
      customNotices,
    )
    if (classHoliday.isHoliday) {
      setLeaveSavedToast(
        `Leave registration is locked during Official Holiday (${classHoliday.notice?.title || 'Academy Leave'}) for Class ${targetStudent.className}.`,
      )
      window.setTimeout(() => setLeaveSavedToast(null), 5000)
      return
    }

    const safeStudentId = sanitizeId(targetStudent.id)
    const activeUid = firebaseUser ? firebaseUser.uid : `portal_${safeStudentId}`
    const { dateString, timeString } = overrideDateTime ?? formatNowParts()

    if (overrideDateTime && isLeaveDateTimeInFuture(dateString, timeString)) {
      setLeaveSavedToast('Future date or time is not allowed for leave registration.')
      window.setTimeout(() => setLeaveSavedToast(null), 4500)
      return
    }

    const existingBefore = loadStudentLeaveEntriesFromStorage(targetStudent.id)
    if (recordType === 'return' && existingBefore[0]?.recordType === 'application') {
      const returnMs = parseLeaveDateTimeToMs(dateString, timeString) ?? Date.now()
      const cooldown = getLeaveReturnCooldownStatus(existingBefore[0], returnMs)
      if (cooldown.blocked) {
        setLeaveSavedToast(
          `Return unlocks 1 hour after leave departure (${cooldown.remainingMinutes} min left, after ${cooldown.unlockAtFormatted}).`,
        )
        window.setTimeout(() => setLeaveSavedToast(null), 5000)
        return
      }
    }

    const recordId = sanitizeId(`leave_${safeStudentId}_${Date.now()}`)
    const actorCanonicalId = getCanonicalUsthadId(liveBaseUsthad.id)

    const newEntry: SavedLeaveEntry = {
      id: recordId,
      uid: activeUid,
      studentId: safeStudentId,
      studentName: targetStudent.name,
      admissionNo: targetStudent.admissionNo,
      recordType,
      dateString,
      timeString,
      reason:
        recordType === 'return'
          ? 'Returned to Academy Campus'
          : reasonText,
      details: detailsText,
      recordedById: actorCanonicalId,
      recordedByName: liveBaseUsthad.name,
      recordedByRole: liveBaseUsthad.isPrincipalRole
        ? 'Principal'
        : hasInstitutionWideLeave
          ? myLeaveAuthorityRoleLabel
          : 'Usthad',
      status: 'recorded',
      createdAtMs: Date.now(),
      syncedToCloud: true,
    }

    const existing = loadStudentLeaveEntriesFromStorage(targetStudent.id)
    const updated = [newEntry, ...existing]
    saveStudentLeaveEntriesToStorage(targetStudent.id, updated)
    refreshClassLeaves()

    const isExecUsthad = hasInstitutionWideLeaveAuthority(liveBaseUsthad)
    const isClassUsthadGrantingLeave = !isExecUsthad && recordType === 'application'
    const recipientIds = isClassUsthadGrantingLeave
      ? getStudentLeavePrincipalOnlyRecipientIds(actorCanonicalId)
      : getStudentLeaveExecutiveRecipientIds(actorCanonicalId)

    publishCampusNotification({
      type: 'leave',
      category: isClassUsthadGrantingLeave
        ? 'student-leave-principal-only'
        : 'student-leave-exec-only',
      targetRecipientIds: recipientIds,
      targetStaffOnly: true,
      title:
        recordType === 'return'
          ? `Campus Return • ${targetStudent.name}`
          : `Student Leave • ${targetStudent.name}`,
      message:
        recordType === 'return'
          ? `${targetStudent.name} (${targetStudent.className}) returned to campus on ${dateString} at ${timeString} — Returned by ${liveBaseUsthad.name}.`
          : `${targetStudent.name} (${targetStudent.className}) leave (${reasonText}) on ${dateString} at ${timeString} — Leave granted by ${liveBaseUsthad.name}.`,
      actorId: actorCanonicalId,
      actorName: liveBaseUsthad.name,
      href: '#leave',
    })

    setLeaveSavedToast(
      recordType === 'return'
        ? `Marked ${targetStudent.name} as Returned (${dateString} at ${timeString}).`
        : `Recorded leave for ${targetStudent.name} (${dateString} at ${timeString}).`,
    )
    window.setTimeout(() => setLeaveSavedToast(null), 4000)

    const path = `leaveRecords/${recordId}`
    try {
      await setDoc(doc(db, 'leaveRecords', recordId), {
        uid: activeUid,
        studentId: safeStudentId,
        studentName: newEntry.studentName.slice(0, 120),
        admissionNo: newEntry.admissionNo.slice(0, 40),
        recordType: newEntry.recordType,
        dateString: newEntry.dateString.slice(0, 40),
        timeString: newEntry.timeString.slice(0, 20),
        reason: newEntry.reason.slice(0, 120),
        details: newEntry.details.slice(0, 6000),
        status: newEntry.status,
        createdAt: serverTimestamp(),
      })
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.CREATE, path)
      } catch {
        // Local storage already updated
      }
    }
  }

  function handleSubmitLeaveForm(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!hasStudentLeaveAuthority || isUsthadLeaveActionDuplicate) return
    if (
      leaveActionType === 'application' &&
      leaveReason === LEAVE_OTHER_OPTION &&
      !leaveDetails.trim()
    ) {
      return
    }
    const st =
      filteredLeaveScopeStudents.find((s) => s.id === leaveStudentId) ??
      leaveAuthorizedStudents.find((s) => s.id === leaveStudentId)
    if (!st) return
    const classHoliday = isClassOnOfficialHolidayNowOrDate(st.className, undefined, customNotices)
    if (classHoliday.isHoliday) {
      setLeaveSavedToast(
        `Official Holiday active for Class ${st.className}. Leave registration is locked.`,
      )
      window.setTimeout(() => setLeaveSavedToast(null), 4500)
      return
    }
    const dateString = `${leaveDate.day} ${leaveDate.month} ${leaveDate.year}`
    const timeString = `${leaveTime.hour}:${leaveTime.minute} ${leaveTime.period}`
    if (isLeaveDateTimeInFuture(dateString, timeString)) {
      setLeaveSavedToast('Future date or time cannot be selected. Choose current or past time.')
      window.setTimeout(() => setLeaveSavedToast(null), 4500)
      return
    }
    const latestEntry = (classLeaveMap[st.id] ?? [])[0] ?? null
    if (leaveActionType === 'return' && latestEntry?.recordType === 'application') {
      const returnMs = parseLeaveDateTimeToMs(dateString, timeString) ?? Date.now()
      const cooldown = getLeaveReturnCooldownStatus(latestEntry, returnMs)
      if (cooldown.blocked) {
        setLeaveSavedToast(
          `Return unlocks 1 hour after departure (${cooldown.remainingMinutes} min remaining, after ${cooldown.unlockAtFormatted}).`,
        )
        window.setTimeout(() => setLeaveSavedToast(null), 5000)
        return
      }
    }
    const finalReason =
      leaveReason === LEAVE_OTHER_OPTION ? leaveDetails.trim() : leaveReason
    const pendingReturnCtx = returnToAttendanceContext
    void recordUsthadLeaveOrReturn(
      st,
      leaveActionType,
      finalReason,
      leaveReason === LEAVE_OTHER_OPTION ? leaveDetails.trim() : '',
      {
        dateString,
        timeString,
      },
    )
    setLeaveStudentId('')
    setLeaveDetails('')
    resetUsthadLeaveDateTimeToLive()
    if (pendingReturnCtx) {
      handleReturnBackToAttendance(pendingReturnCtx)
    }
  }

  async function handleDeleteLeaveLog(entry: SavedLeaveEntry) {
    const targetStudentClass = students.find((s) => s.id === entry.studentId)?.className
    const canManageTarget = targetStudentClass
      ? canUsthadManageLeaveForClass(liveBaseUsthad, targetStudentClass, activeSemester)
      : canManageLeaveForActiveClass
    if (!canManageTarget) return

    const existing = loadStudentLeaveEntriesFromStorage(entry.studentId)
    const updated = existing.filter((item) => item.id !== entry.id)
    saveStudentLeaveEntriesToStorage(entry.studentId, updated)
    refreshClassLeaves()

    if (entry.syncedToCloud) {
      const path = `leaveRecords/${entry.id}`
      try {
        await deleteDoc(doc(db, 'leaveRecords', entry.id))
      } catch (error) {
        try {
          handleFirestoreError(error, OperationType.DELETE, path)
        } catch {
          // Handled
        }
      }
    }
  }

  async function handleUpdateStudentLeaveCycle(studentId: string, patch: LeaveCycleEditPatch) {
    const targetStudentClass = students.find((s) => s.id === studentId)?.className
    const canManageTarget = targetStudentClass
      ? canUsthadManageLeaveForClass(liveBaseUsthad, targetStudentClass, activeSemester)
      : canManageLeaveForActiveClass
    if (!canManageTarget) return

    const existing = loadStudentLeaveEntriesFromStorage(studentId)
    const cloudUpdates: SavedLeaveEntry[] = []
    const updated = existing.map((item) => {
      if (patch.departure && item.id === patch.departure.id) {
        const next: SavedLeaveEntry = {
          ...item,
          dateString: patch.departure.dateString,
          timeString: patch.departure.timeString,
          reason: patch.departure.reason,
          details: patch.departure.details,
          createdAtMs: patch.departure.createdAtMs,
        }
        cloudUpdates.push(next)
        return next
      }
      if (patch.returnEntry && item.id === patch.returnEntry.id) {
        const next: SavedLeaveEntry = {
          ...item,
          dateString: patch.returnEntry.dateString,
          timeString: patch.returnEntry.timeString,
          details: patch.returnEntry.details || item.details,
          createdAtMs: patch.returnEntry.createdAtMs,
        }
        cloudUpdates.push(next)
        return next
      }
      return item
    })
    saveStudentLeaveEntriesToStorage(studentId, updated)
    refreshClassLeaves()
    setLeaveSavedToast('Student leave record updated & synced to Firebase.')
    window.setTimeout(() => setLeaveSavedToast(null), 4000)

    for (const entry of cloudUpdates) {
      if (!entry.syncedToCloud) continue
      const path = `leaveRecords/${entry.id}`
      try {
        await setDoc(
          doc(db, 'leaveRecords', entry.id),
          {
            dateString: entry.dateString,
            timeString: entry.timeString,
            reason: entry.reason,
            details: entry.details,
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        )
      } catch (error) {
        try {
          handleFirestoreError(error, OperationType.UPDATE, path)
        } catch {
          // Handled
        }
      }
    }
  }

  function getResolvedTargetClasses(): string[] | undefined {
    if (noticeTargetScope === 'all') return undefined
    if (noticeTargetScope === 'my-class') return [usthad.className]
    if (noticeTargetScope === 'high-school') return [...HIGH_SCHOOL_CLASS_NAMES]
    if (noticeTargetScope === 'bs-degree') return [...BS_DEGREE_CLASS_NAMES]
    return noticeCustomBatches.length > 0 ? [...noticeCustomBatches] : [usthad.className]
  }

  function toggleNoticeCustomBatch(batchName: string) {
    setNoticeCustomBatches((prev) =>
      prev.includes(batchName)
        ? prev.filter((b) => b !== batchName)
        : [...prev, batchName],
    )
  }

  function handlePublishNotice(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const cleanTitle = noticeTitle.trim()
    const cleanBody = noticeBody.trim()
    if (!cleanTitle || !cleanBody) return

    const todayIso = new Date().toISOString().slice(0, 10)
    const parsedDeduct = Math.max(0, Math.min(25, Number.parseInt(holidayDaysDeducted, 10) || 0))
    const resolvedTargets = getResolvedTargetClasses()
    const targetSummary = formatTargetClassesBadge(resolvedTargets)

    const newNotice: Notice = {
      id: `nt-usthad-${Date.now()}`,
      date: todayIso,
      category: noticeCategory,
      pinned: noticePinned,
      title: cleanTitle,
      body: cleanBody,
      ...(resolvedTargets ? { targetClasses: resolvedTargets } : {}),
      ...(isHolidayNotice
        ? {
            holidayMeta: {
              isOfficialHoliday: true,
              holidayType,
              deductionScope: holidayDeductionScope,
              monthId: holidayMonthId,
              departureDate: (() => {
                const raw = holidayDepartureDate.trim()
                if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
                  const dv = isoToDateValue(raw)
                  return dv ? `${dv.day} ${dv.month} ${dv.year}` : raw
                }
                return raw || 'Official Holiday Start'
              })(),
              departureTime: (() => {
                const raw = holidayDepartureTime.trim()
                if (/^\d{2}:\d{2}$/.test(raw)) {
                  const t12 = time24To12(raw)
                  return `${t12.hour}:${t12.minute} ${t12.period}`
                }
                return raw || '12:30 PM'
              })(),
              returnDate: (() => {
                const raw = holidayReturnDate.trim()
                if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
                  const dv = isoToDateValue(raw)
                  return dv ? `${dv.day} ${dv.month} ${dv.year}` : raw
                }
                return raw || 'Official Holiday End'
              })(),
              returnTime: (() => {
                const raw = holidayReturnTime.trim()
                if (/^\d{2}:\d{2}$/.test(raw)) {
                  const t12 = time24To12(raw)
                  return `${t12.hour}:${t12.minute} ${t12.period}`
                }
                return raw || '07:30 AM'
              })(),
              holidayDaysDeducted: parsedDeduct,
              announcedBy: holidayAnnouncedBy.trim() || `${usthad.name} (Class Usthad)`,
              ...(resolvedTargets ? { targetClasses: resolvedTargets } : {}),
            },
          }
        : {}),
    }

    const updated = [newNotice, ...customNotices]
    setCustomNotices(updated)
    saveCustomNotices(updated)
    setNoticeTitle('')
    setNoticeBody('')
    setNoticeToast(
      isHolidayNotice
        ? holidayDeductionScope === 'working-days'
          ? `Published "${cleanTitle}" for ${targetSummary} — Campus stays Open; Working Days reduced by ${parsedDeduct} days & periods in the time window locked as Official Leave.`
          : `Published "${cleanTitle}" for ${targetSummary} — Open Days reduced by ${parsedDeduct} days & periods in the time window locked as Official Leave.`
        : `Published notice "${cleanTitle}" for ${targetSummary}.`,
    )
    window.setTimeout(() => setNoticeToast(null), 5000)
  }

  function handleToggleNoticePin(noticeId: string) {
    const updated = customNotices.map((n) =>
      n.id === noticeId ? { ...n, pinned: !n.pinned } : n,
    )
    setCustomNotices(updated)
    saveCustomNotices(updated)
  }

  function handleDeleteCustomNotice(noticeId: string) {
    const updated = customNotices.filter((n) => n.id !== noticeId)
    setCustomNotices(updated)
    saveCustomNotices(updated)
  }

  async function handleUploadKitabPdf(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const cleanTitle = kitabTitle.trim()
    const cleanAuthor = kitabAuthor.trim()
    const cleanSummary = kitabSummary.trim()
    if (!cleanTitle || !cleanAuthor || !cleanSummary) return

    setUploadingKitab(true)
    setKitabStatusMsg(null)

    const primaryStudentId = sanitizeId(classStudents[0]?.id ?? 'std-1')
    const activeUid = firebaseUser ? firebaseUser.uid : `portal_${primaryStudentId}`
    const slug =
      cleanTitle
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 48) || `kitab-${Date.now()}`

    const objectPath = `kitabs/${kitabCategory}/${slug}.pdf`
    const kitabId = sanitizeId(`kitab_${primaryStudentId}_${Date.now()}`)
    const parsedPages = Math.max(1, Math.min(5000, Number.parseInt(kitabPages, 10) || 180))
    const attachedFile = selectedPdfFile

    const newItem: DigitalKitabItem = {
      id: kitabId,
      uid: activeUid,
      studentId: primaryStudentId,
      title: cleanTitle,
      arabicTitle: kitabArabicTitle.trim(),
      author: cleanAuthor,
      category: kitabCategory,
      classBatch: usthad.fullClassLabel,
      language: kitabLanguage.trim() || 'Arabic & Malayalam',
      pages: parsedPages,
      storagePath: objectPath,
      pdfUrl: '',
      summary: cleanSummary,
      createdAtMs: Date.now(),
      isCustomUpload: true,
      syncedToCloud: Boolean(firebaseUser),
    }

    if (attachedFile) {
      void saveKitabPdfBlobLocally(kitabId, attachedFile)
    }

    setLocalKitabUploads((prev) => {
      const next = [newItem, ...prev]
      try {
        window.localStorage.setItem(LOCAL_UPLOADS_STORAGE_KEY, JSON.stringify(next))
      } catch {
        // Ignore
      }
      return next
    })
    addKitabIdToBookmarksStorage(kitabId)
    notifyDigitalLibraryUpdated()

    setUploadingKitab(false)
    setKitabStatusMsg(`✅ "${newItem.title}" added to Digital Library!`)
    setKitabTitle('')
    setKitabArabicTitle('')
    setKitabAuthor('')
    setKitabSummary('')
    setSelectedPdfFile(null)
    if (fileInputRef.current) fileInputRef.current.value = ''

    if (!firebaseUser) return

    void (async () => {
      let downloadUrl = ''
      try {
        if (attachedFile) {
          const targetRef = storageRef(storage, objectPath)
          await withCloudTimeout(
            uploadBytes(targetRef, attachedFile, {
              contentType: 'application/pdf',
            }),
            3500,
          )
          downloadUrl = await withCloudTimeout(getDownloadURL(targetRef), 2500)
        }
      } catch {
        // Storage fallback
      }

      const firestorePath = `digitalKitabs/${kitabId}`
      try {
        await withCloudTimeout(
          setDoc(doc(db, 'digitalKitabs', kitabId), {
            uid: activeUid,
            studentId: primaryStudentId,
            title: newItem.title.slice(0, 160),
            arabicTitle: newItem.arabicTitle.slice(0, 160),
            author: newItem.author.slice(0, 120),
            category: newItem.category,
            classBatch: newItem.classBatch.slice(0, 40),
            language: newItem.language.slice(0, 40),
            pages: newItem.pages,
            storagePath: newItem.storagePath.slice(0, 240),
            pdfUrl: downloadUrl.slice(0, 1500),
            summary: newItem.summary.slice(0, 1200),
            createdAt: serverTimestamp(),
          }),
          3500,
        )
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error)
        if (msg.includes('permission') || msg.includes('insufficient')) {
          try {
            handleFirestoreError(error, OperationType.CREATE, firestorePath)
          } catch {
            // Handled
          }
        }
      }
    })()
  }

  function handleDeleteUploadedKitab(kitabId: string) {
    void deleteKitabPdfBlobLocally(kitabId)
    setLocalKitabUploads((prev) => {
      const next = prev.filter((k) => k.id !== kitabId)
      try {
        window.localStorage.setItem(LOCAL_UPLOADS_STORAGE_KEY, JSON.stringify(next))
      } catch {
        // Ignore
      }
      return next
    })
    notifyDigitalLibraryUpdated()
  }

  const allNoticesCombined = useMemo(
    () => [...customNotices, ...defaultNotices],
    [customNotices],
  )

  const monthTotal = selectedMonthRecord
    ? selectedMonthRecord.present + selectedMonthRecord.absent + selectedMonthRecord.leave
    : 0
  const monthRate =
    selectedMonthRecord && monthTotal > 0
      ? Math.round((selectedMonthRecord.present / monthTotal) * 1000) / 10
      : 0

  return (
    <div className="lg:min-h-svh bg-background text-foreground transition-colors duration-300 max-lg:fixed max-lg:inset-0 max-lg:flex max-lg:flex-col max-lg:overflow-hidden lg:pl-64">
      {/* Desktop Sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-border/50 bg-background pt-[var(--safe-top)] transition-colors duration-300 lg:flex">
        <Link
          href="/"
          className="flex h-20 items-center gap-3 px-6"
          aria-label="ICS Academy Manhappatta home"
        >
          <BrandLogoMark className="h-10 w-auto" />
          <BrandWordmark
            className="pt-[2px]"
            gapClassName="gap-[1px]"
            topClassName="translate-y-[1px] text-lg font-bold text-[#009245] dark:text-[#89C53F] leading-none"
            bottomClassName="text-[10px] font-semibold text-[#0077CC] dark:text-[#0095F6] leading-none"
          />
        </Link>

        <nav aria-label="Usthad Dashboard" className="flex flex-1 flex-col gap-1 p-4">
          <p className="px-3 pb-2 text-[0.7rem] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
            Usthad Portal
          </p>
          {usthadNavItems.map((item) => {
            const isChatItem = item.href === '#campus-chat'
            const isActive = isChatItem && activeSidebarHref === item.href
            const leaveAlertCount = canManageLeaveForActiveClass
              ? leaveScopeOnLeave.length
              : myActiveUsthadLeaveToday
                ? 1
                : 0
            let badgeCount = 0
            let badgeTone: 'violet' | 'red' | 'emerald' = 'emerald'
            if (item.href === '#campus-chat') {
              badgeCount = navBadges.chat
              badgeTone = 'violet'
            } else if (item.href === '#usthad-notices') {
              badgeCount = navBadges.notices
            } else if (item.href === '#academic-hub') {
              badgeCount = navBadges.academic
            } else if (item.href === '#usthad-attendance') {
              badgeCount = navBadges.attendance
            } else if (item.href === '#usthad-leave') {
              if (leaveAlertCount > 0) {
                badgeCount = leaveAlertCount
                badgeTone = 'red'
              } else {
                badgeCount = navBadges.leave
              }
            }
            const seenSectionMap: Record<string, NavBadgeSection> = {
              '#academic-hub': 'academic',
              '#usthad-attendance': 'attendance',
              '#usthad-leave': 'leave',
              '#usthad-notices': 'notices',
              '#campus-chat': 'chat',
            }
            return (
              <a
                key={item.href}
                href={item.href}
                onClick={() => {
                  setActiveSidebarHref(item.href)
                  const section = seenSectionMap[item.href]
                  if (section) markSectionSeen(section)
                }}
                className={cn(
                  'group flex items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-sm transition-all duration-150 active:scale-[0.98]',
                  isActive
                    ? INSTAGRAM_VIOLET_ACTIVE_SIDEBAR_CLASS
                    : 'font-medium text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                <span className="flex min-w-0 items-center gap-3">
                  <item.icon
                    className={cn(
                      'size-4.5 shrink-0 transition-colors',
                      isActive
                        ? 'text-white'
                        : isChatItem
                          ? 'group-hover:text-[#8B5CF6]'
                          : 'group-hover:text-[#0095F6]',
                    )}
                    strokeWidth={isActive ? 2.25 : 1.85}
                    aria-hidden="true"
                  />
                  <span className="truncate">{item.label}</span>
                </span>
                {badgeCount > 0 ? (
                  <span
                    className={cn(
                      'flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1.5 font-mono text-[11px] font-bold leading-none tabular-nums',
                      isActive
                        ? 'bg-white/25 text-white ring-1 ring-white/40'
                        : badgeTone === 'violet'
                          ? INSTAGRAM_VIOLET_BADGE_CLASS
                          : badgeTone === 'red'
                            ? 'bg-red-600 text-white shadow-xs'
                            : 'bg-emerald-500 text-white shadow-xs',
                    )}
                  >
                    {formatBadgeCount(badgeCount)}
                  </span>
                ) : null}
              </a>
            )
          })}
        </nav>

        <div className="p-4">
          <Link
            href="/"
            onClick={(event) => {
              event.preventDefault()
              window.localStorage.removeItem('isAuthenticated')
              window.localStorage.removeItem('authRole')
              window.localStorage.removeItem('loggedInUsthadId')
              window.dispatchEvent(new CustomEvent('ics-logout'))
            }}
            className="flex items-center gap-3 rounded-2xl px-3.5 py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-red-500/12 hover:text-red-500"
          >
            <LogOut className="size-4" aria-hidden="true" />
            Log out
          </Link>
        </div>
      </aside>

      {/* Top Sticky Header */}
      <header className="z-40 shrink-0 border-b border-border/50 bg-background/95 pt-[var(--safe-top)] backdrop-blur-md transition-colors duration-300 lg:sticky lg:top-0">
        <div className="flex h-16 sm:h-20 items-center justify-between gap-2 px-3 sm:gap-4 sm:px-5 md:px-8">
          <Link
            href="/"
            className="flex shrink-0 items-center gap-2 sm:gap-3 lg:hidden"
            aria-label="ICS Academy Manhappatta home"
          >
            <BrandLogoMark className="h-8 sm:h-10 w-auto shrink-0" />
            <BrandWordmark
              className="pt-[2px]"
              gapClassName="gap-[1px]"
              topClassName="translate-y-[1px] text-[15px] sm:text-lg font-bold text-[#009245] dark:text-[#89C53F] leading-none"
              bottomClassName="text-[8.5px] sm:text-[10px] font-semibold text-[#0077CC] dark:text-[#0095F6] leading-none"
            />
          </Link>

          <div className="hidden lg:block">
            <p className="text-[0.7rem] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
              Usthad Dashboard
            </p>
            <p className="text-sm font-medium text-foreground">
              {usthad.fullClassLabel} ·{' '}
              {isAssignedClassUsthadForActiveClass
                ? 'Class Usthad & Period Attendance'
                : 'Subject Usthad (My Scheduled Periods)'}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
            <AppUpdateButton />
            <CampusNotificationBell
              classNameFilter={usthad.className}
              className="text-foreground/85 hover:text-foreground dark:text-white/90 dark:hover:text-white"
            />
            <UsthadAlarmSettingsButton
              usthadId={usthad.id}
              usthadName={usthad.name}
              className="text-foreground/85 hover:text-foreground dark:text-white/90 dark:hover:text-white"
            />
            <ThemeToggle className="text-foreground/85 hover:text-foreground dark:text-white/90 dark:hover:text-white" />
            <UsthadSwitcher usthad={usthad} />
          </div>
        </div>
      </header>

      <div
        className={cn(
          'max-lg:flex-1 max-lg:min-h-0 max-lg:w-full',
          mobileTab === 'chat'
            ? 'max-lg:flex max-lg:flex-col max-lg:overflow-hidden'
            : 'max-lg:overflow-y-auto max-lg:overflow-x-hidden max-lg:overscroll-y-contain',
        )}
      >
        <CampusNotificationBar classNameFilter={usthad.className} />

        <main
          className={cn(
            'mx-auto flex w-full min-w-0 max-w-7xl flex-col lg:gap-6 lg:px-8 lg:py-10',
            mobileTab === 'chat'
              ? 'max-lg:flex-1 max-lg:min-h-0 max-lg:w-full max-lg:max-w-none max-lg:gap-0 max-lg:p-0 max-lg:overflow-hidden'
              : 'gap-5 px-3.5 py-5 sm:gap-6 sm:px-5 sm:py-7 md:px-8 md:py-10',
          )}
        >
        {/* Usthad Welcome & Class Summary Header — Shown on Roster Tab on Phone/Tablet, Always Shown on Desktop */}
        <div
          className={cn(
            'flex min-w-0 flex-col justify-between gap-4 md:flex-row md:items-end',
            mobileTab !== 'roster' && 'hidden lg:flex',
          )}
        >
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-[0.7rem] font-semibold uppercase tracking-[0.18em] text-[#0077CC] dark:text-[#0095F6]">
                Usthad ·{' '}
                {isAssignedClassUsthadForActiveClass
                  ? `Class Usthad (${activeClassName})`
                  : `Subject Usthad (${activeClassName})`}
              </p>
              {usthad.isPrincipalRole && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#0095F6]/15 px-2.5 py-0.5 text-[10px] font-bold tracking-wider text-[#0077CC] dark:text-[#38BDF8] uppercase">
                  Principal
                </span>
              )}
              {isStaffSecretary && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold tracking-wider text-emerald-700 dark:text-emerald-400 uppercase">
                  Staff Secretary
                </span>
              )}
              {myActiveUsthadLeaveToday && (
                <span className="inline-flex items-center gap-1 rounded-full bg-red-600 px-2.5 py-0.5 text-[10px] font-bold tracking-wider text-white uppercase">
                  On Leave
                </span>
              )}
            </div>
            <div className="mt-2 flex min-w-0 items-center gap-3">
              {usthad.avatarUrl && (
                <ProfileInitialsAvatar
                  name={usthad.name}
                  avatarUrl={usthad.avatarUrl}
                  className="size-12 shrink-0 sm:size-16"
                />
              )}
              <h1 className="flex min-w-0 flex-1 flex-col font-display leading-tight text-foreground">
                <span className="text-lg font-normal text-muted-foreground sm:text-xl md:text-2xl">
                   السَّلَامُ عَلَيْكُمْ,
                </span>
                <span className="mt-0.5 break-words text-xl font-semibold tracking-tight text-foreground sm:text-3xl md:text-4xl">
                  {usthad.name}
                </span>
              </h1>
            </div>
          </div>

          <div className="flex flex-col items-start gap-2.5 md:items-end">
            {usthad.isPrincipalRole && (
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  window.dispatchEvent(
                    new CustomEvent('ics-switch-role', {
                      detail: { role: 'principal', usthadId: usthad.id },
                    }),
                  )
                }}
                className="rounded-full bg-[#0095F6] px-4 text-xs font-bold text-white hover:bg-[#0084DC]"
              >
                Switch to Principal Command Center (All 11 Classes)
              </Button>
            )}

            {isAssistantManagerUsthad(usthad.id) && (
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  window.dispatchEvent(
                    new CustomEvent('ics-switch-role', {
                      detail: {
                        role: 'institution',
                        usthadId: getCanonicalUsthadId(usthad.id),
                        managerId: ACADEMY_ASSISTANT_MANAGER.id,
                      },
                    }),
                  )
                }}
                className="rounded-full bg-amber-600 px-4 text-xs font-bold text-white hover:bg-amber-700"
              >
                Switch to Institution Manager Dashboard (Assistant Manager)
              </Button>
            )}

            {allTeachingClasses.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5 rounded-2xl bg-card p-1.5">
                <span className="px-2 text-[11px] font-bold text-[#0077CC] uppercase dark:text-[#0095F6]">
                  My Classes ({allTeachingClasses.length}):
                </span>
                {allTeachingClasses.map((batch) => {
                  const isOwnClass = isUsthadAssignedClassUsthadOfBatch(liveBaseUsthad, batch)
                  return (
                    <button
                      key={batch}
                      type="button"
                      onClick={() => {
                        setActiveClassName(batch)
                        const mySlotInBatch = allScheduledPeriods.find(
                          (s) => s.className === batch,
                        )
                        if (mySlotInBatch) {
                          setSelectedAttendancePeriodIndex(mySlotInBatch.periodIndex)
                        }
                        const firstSt = students.find((s) => s.className === batch)
                        if (firstSt) {
                          setSelectedStudentId(firstSt.id)
                        }
                      }}
                      className={cn(
                        'rounded-xl px-2.5 py-1 text-xs font-semibold transition-all active:scale-95',
                        activeClassName === batch
                          ? 'bg-[#0095F6] text-white'
                          : 'bg-muted/70 text-foreground hover:bg-muted',
                      )}
                      title={
                        isOwnClass
                          ? `Class ${batch} (Your Assigned Class)`
                          : `Class ${batch} (Scheduled Teaching Periods)`
                      }
                    >
                      {batch}
                      {isOwnClass ? ' ★' : ''}
                    </button>
                  )
                })}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-sans text-xs text-muted-foreground sm:text-sm">
              <p>
                Class <span className="font-semibold text-foreground">{activeClassName}</span>
              </p>
              <p>
                ID <span className="font-mono font-medium tabular-nums text-foreground">{usthad.staffId}</span>
              </p>
              {classClosureStatus.isClosed ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-red-500/15 px-2.5 py-0.5 text-xs font-bold text-red-600 dark:bg-red-500/20 dark:text-red-400">
                  <span className="size-2 rounded-full bg-red-500 animate-pulse" aria-hidden="true" />
                  Class On Leave
                </span>
              ) : null}
            </div>
          </div>
        </div>

        {/* 4-Column Class KPI Strip — Clickable Filters for Roster & Attendance */}
        <div
          className={cn(
            'grid grid-cols-2 gap-3 sm:grid-cols-4',
            mobileTab !== 'roster' && 'hidden lg:grid',
          )}
        >
          <button
            type="button"
            onClick={() => {
              setMobileTab('roster')
              setMobileRosterSubTab('students')
              setRosterFilter('all')
              window.setTimeout(() => {
                document.getElementById('class-roster')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
              }, 60)
            }}
            className={cn(
              'rounded-2xl bg-card p-4 text-left transition-all hover:bg-muted/60 active:scale-[0.98]',
              rosterFilter === 'all' && mobileTab === 'roster' ? 'ring-1 ring-[#0095F6]/40' : '',
            )}
          >
            <p className="text-xs font-medium text-muted-foreground">Students</p>
            <p className="mt-1.5 font-display text-2xl font-bold tabular-nums text-foreground md:text-3xl">
              {classStudents.length}
            </p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">{usthad.fullClassLabel}</p>
          </button>

          <button
            type="button"
            onClick={() => {
              setMobileTab('roster')
              setMobileRosterSubTab('students')
              setRosterFilter('academy')
              window.setTimeout(() => {
                document.getElementById('class-roster')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
              }, 60)
            }}
            className={cn(
              'rounded-2xl bg-card p-4 text-left transition-all hover:bg-muted/60 active:scale-[0.98]',
              rosterFilter === 'academy' && mobileTab === 'roster' ? 'ring-1 ring-emerald-500/45' : '',
            )}
          >
            <p className="text-xs font-medium text-muted-foreground">Present</p>
            <p className="mt-1.5 font-display text-2xl font-bold tabular-nums text-emerald-600 dark:text-lime md:text-3xl">
              {classStudents.length - studentsCurrentlyOnLeave.length}
            </p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">In Campus</p>
          </button>

          <button
            type="button"
            onClick={() => {
              setMobileTab('roster')
              setMobileRosterSubTab('students')
              setRosterFilter('leave')
              window.setTimeout(() => {
                document.getElementById('class-roster')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
              }, 60)
            }}
            className={cn(
              'rounded-2xl bg-card p-4 text-left transition-all hover:bg-muted/60 active:scale-[0.98]',
              rosterFilter === 'leave' && mobileTab === 'roster' ? 'ring-1 ring-red-500/45' : '',
            )}
          >
            <p className="text-xs font-medium text-muted-foreground">On Leave</p>
            <p className="mt-1.5 font-display text-2xl font-bold tabular-nums text-red-500 md:text-3xl">
              {studentsCurrentlyOnLeave.length}
            </p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">Tap to Filter</p>
          </button>

          <button
            type="button"
            onClick={() => {
              setMobileTab('attendance')
              window.setTimeout(() => {
                document.getElementById('usthad-attendance-top')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
              }, 60)
            }}
            className={cn(
              'rounded-2xl bg-card p-4 text-left transition-all hover:bg-muted/60 active:scale-[0.98]',
              mobileTab === 'attendance' ? 'ring-1 ring-[#0095F6]/40' : '',
            )}
          >
            <p className="text-xs font-medium text-muted-foreground">Attendance</p>
            <p className="mt-1.5 font-display text-2xl font-bold tabular-nums text-[#0077CC] dark:text-[#0095F6] md:text-3xl">
              {classAverageAttendance}%
            </p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">View Periods</p>
          </button>
        </div>

        {/* Mobile Sub-Switcher on Students Tab: Class Roster vs Tests & Hub */}
        {mobileTab === 'roster' ? (
          <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-card p-1.5 lg:hidden">
            <button
              type="button"
              onClick={() => setMobileRosterSubTab('students')}
              className={cn(
                'flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-semibold transition-all active:scale-[0.98]',
                mobileRosterSubTab === 'students'
                  ? 'bg-[#0095F6] text-white shadow-xs'
                  : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
              )}
            >
              <Users className="size-3.5 shrink-0" aria-hidden="true" />
              <span>Students ({classStudents.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setMobileRosterSubTab('academic-hub')}
              className={cn(
                'flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-semibold transition-all active:scale-[0.98]',
                mobileRosterSubTab === 'academic-hub'
                  ? 'bg-[#0095F6] text-white shadow-xs'
                  : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
              )}
            >
              <Trophy className="size-3.5 shrink-0" aria-hidden="true" />
              <span>Tests &amp; Hub</span>
            </button>
          </div>
        ) : null}

        {/* 1. CLASS STUDENT ROSTER & INDIVIDUAL DETAILS */}
        <div
          className={cn(
            mobileTab === 'roster' && mobileRosterSubTab === 'students'
              ? 'block'
              : 'hidden lg:block',
          )}
        >
          <Panel
            id="class-roster"
            eyebrow={usthad.fullClassLabel}
            title="Students"
            icon={Users}
          action={
            <span className="text-xs font-medium tabular-nums text-muted-foreground">
              {filteredRoster.length} / {classStudents.length}
            </span>
          }
        >
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative flex-1">
                <label htmlFor="usthad-roster-search" className="sr-only">
                  Search student in {usthad.className} by name or admission number
                </label>
                <Search
                  className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <input
                  id="usthad-roster-search"
                  type="search"
                  value={rosterSearch}
                  onChange={(e) => setRosterSearch(e.target.value)}
                  placeholder={`Search ${usthad.className} students by name or admission no...`}
                  className={cn(fieldClassName, 'pl-10 pr-9 [&::-webkit-search-cancel-button]:hidden')}
                />
                {rosterSearch ? (
                  <button
                    type="button"
                    onClick={() => setRosterSearch('')}
                    className="absolute top-1/2 right-2.5 flex size-7 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <X className="size-4" aria-hidden="true" />
                    <span className="sr-only">Clear search</span>
                  </button>
                ) : null}
              </div>

              <div className="inline-flex items-center gap-1 rounded-full bg-muted/60 p-1">
                {(
                  [
                    { id: 'all', label: `All (${classStudents.length})` },
                    {
                      id: 'academy',
                      label: `At Academy (${classStudents.length - studentsCurrentlyOnLeave.length})`,
                    },
                    { id: 'leave', label: `On Leave (${studentsCurrentlyOnLeave.length})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setRosterFilter(tab.id)}
                    className={cn(
                      'rounded-full px-3 py-1.5 text-xs font-semibold transition-all active:scale-[0.98] whitespace-nowrap shrink-0',
                      rosterFilter === tab.id
                        ? 'bg-[#0095F6] text-white shadow-xs'
                        : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                    )}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Mobile Zero-Overflow Student Cards */}
            <div className="flex w-full min-w-0 flex-col gap-2 lg:hidden">
              {filteredRoster.map(({ student: st, effective, overallRate, isOnLeave, activeLeaveEntry }) => {
                const isSelected = st.id === selectedStudent?.id
                return (
                  <div
                    key={st.id}
                    className={cn(
                      'flex w-full min-w-0 flex-col gap-2.5 overflow-hidden rounded-2xl p-3 transition-colors',
                      isOnLeave
                        ? 'bg-red-500/10 ring-1 ring-inset ring-red-500/25'
                        : isSelected
                          ? 'bg-[#0095F6]/[0.08] ring-1 ring-inset ring-[#0095F6]/25'
                          : 'bg-muted/45',
                    )}
                  >
                    <div className="flex min-w-0 items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="break-words text-sm font-bold text-foreground">
                            {st.name}
                          </span>
                          <span
                            className={cn(
                              'shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold',
                              isOnLeave
                                ? 'bg-red-600 text-white'
                                : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400',
                            )}
                          >
                            {isOnLeave ? 'On Leave' : 'At Academy'}
                          </span>
                        </div>
                        <p className="mt-0.5 font-mono text-[11px] text-muted-foreground tabular-nums">
                          {st.admissionNo} · {effective.attendance.present}P · {effective.attendance.absent}A · {effective.attendance.leave}L
                        </p>
                        {isOnLeave && activeLeaveEntry ? (() => {
                          const leaveActor = extractLeaveActorMeta(activeLeaveEntry)
                          return (
                            <p className="mt-0.5 break-words text-[11px] font-medium text-red-600 dark:text-red-400">
                              {getCleanLeaveReason(activeLeaveEntry.reason) || activeLeaveEntry.reason} ({activeLeaveEntry.dateString})
                              {leaveActor ? ` · Leave by: ${leaveActor.displayLabel}` : ''}
                            </p>
                          )
                        })() : null}
                      </div>
                      <span className="shrink-0 font-display text-sm font-bold tabular-nums text-foreground">
                        {overallRate}%
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <a
                        href="#usthad-attendance-top"
                        onClick={() => {
                          setSelectedStudentId(st.id)
                          setAttendanceSubTab('monthly')
                          setMobileTab('attendance')
                        }}
                        className="inline-flex h-8 flex-1 items-center justify-center rounded-xl bg-card px-2.5 text-xs font-semibold text-foreground active:scale-[0.98]"
                      >
                        Attendance
                      </a>
                      {canManageLeaveForActiveClass ? (
                        <a
                          href="#usthad-leave"
                          onClick={() => {
                            setLeaveStudentId(st.id)
                            setLeaveActionType(isOnLeave ? 'return' : 'application')
                            setLeaveSubTab('grant')
                            setMobileTab('leave')
                          }}
                          className="inline-flex h-8 flex-1 items-center justify-center rounded-xl bg-card px-2.5 text-xs font-semibold text-foreground active:scale-[0.98]"
                        >
                          {isOnLeave ? 'Mark Return' : 'Log Leave'}
                        </a>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => setPdfReportStudent(st)}
                        className="inline-flex h-8 items-center justify-center gap-1 rounded-xl bg-[#0095F6] px-3 text-xs font-semibold text-white active:scale-[0.98]"
                      >
                        <FileText className="size-3.5" aria-hidden="true" />
                        PDF
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>

            {/* Desktop Full Roster Table */}
            <div className="hidden -mx-5 overflow-x-auto px-5 md:-mx-6 md:px-6 lg:block">
              <table className="w-full min-w-[680px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-border/40 text-xs font-semibold uppercase tracking-wider text-muted-foreground whitespace-nowrap">
                    <th scope="col" className="py-3 pr-3 whitespace-nowrap">Admission No.</th>
                    <th scope="col" className="px-3 py-3 whitespace-nowrap">Student Name</th>
                    <th scope="col" className="px-3 py-3 whitespace-nowrap">Campus Status</th>
                    <th scope="col" className="px-3 py-3 text-right whitespace-nowrap">Present / Absent / Leave</th>
                    <th scope="col" className="px-3 py-3 text-right whitespace-nowrap">Overall %</th>
                    <th scope="col" className="py-3 pl-3 text-right whitespace-nowrap">Quick Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/35">
                  {filteredRoster.map(({ student: st, effective, overallRate, isOnLeave, activeLeaveEntry }) => {
                    const isSelected = st.id === selectedStudent?.id
                    return (
                      <tr
                        key={st.id}
                        className={cn(
                          'transition-colors hover:bg-muted/40',
                          isOnLeave && 'bg-red-500/[0.06]',
                          isSelected && !isOnLeave && 'bg-[#0095F6]/[0.07]',
                        )}
                      >
                        <td className="py-3 pr-3 font-mono text-xs font-medium tabular-nums text-muted-foreground whitespace-nowrap">
                          {st.admissionNo}
                        </td>
                        <td className="px-3 py-3 font-medium text-foreground whitespace-nowrap">
                          <div className="flex items-center gap-2 whitespace-nowrap">
                            <GraduationCap className="size-4 shrink-0 text-[#0095F6]" aria-hidden="true" />
                            <span className="whitespace-nowrap">{st.name}</span>
                          </div>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <span
                            className={cn(
                              'inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-bold',
                              isOnLeave
                                ? 'bg-red-600 text-white'
                                : 'text-emerald-600 dark:text-emerald-400',
                            )}
                          >
                            {isOnLeave ? 'On Leave' : 'At Academy'}
                          </span>
                          {isOnLeave && activeLeaveEntry ? (() => {
                            const leaveActor = extractLeaveActorMeta(activeLeaveEntry)
                            return (
                              <p className="mt-0.5 text-[11px] font-medium text-red-600 dark:text-red-400">
                                {getCleanLeaveReason(activeLeaveEntry.reason) || activeLeaveEntry.reason} ({activeLeaveEntry.dateString})
                                {leaveActor ? ` · Leave by: ${leaveActor.displayLabel}` : ''}
                              </p>
                            )
                          })() : null}
                        </td>
                        <td className="px-3 py-3 text-right font-mono text-xs tabular-nums text-muted-foreground whitespace-nowrap">
                          <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                            {effective.attendance.present}P
                          </span>
                          {' · '}
                          <span className="font-semibold text-destructive">
                            {effective.attendance.absent}A
                          </span>
                          {' · '}
                          <span className="font-semibold text-[#0077CC] dark:text-[#0095F6]">
                            {effective.attendance.leave}L
                          </span>
                        </td>
                        <td className="px-3 py-3 text-right font-display text-sm font-semibold tabular-nums text-foreground whitespace-nowrap">
                          {overallRate}%
                        </td>
                        <td className="py-3 pl-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <a
                              href="#usthad-attendance-top"
                              onClick={() => {
                                setSelectedStudentId(st.id)
                                setAttendanceSubTab('monthly')
                                setMobileTab('attendance')
                              }}
                              className="inline-flex h-8 items-center rounded-full bg-muted/70 px-3 text-xs font-medium text-foreground transition-all hover:bg-muted active:scale-[0.98] whitespace-nowrap shrink-0"
                            >
                              Attendance
                            </a>
                            {canManageLeaveForActiveClass ? (
                              <a
                                href="#usthad-leave"
                                onClick={() => {
                                  setLeaveStudentId(st.id)
                                  setLeaveActionType(isOnLeave ? 'return' : 'application')
                                  setLeaveSubTab('grant')
                                  setMobileTab('leave')
                                }}
                                className="inline-flex h-8 items-center rounded-full bg-muted/60 px-3 text-xs font-medium text-muted-foreground transition-all hover:bg-muted hover:text-foreground active:scale-[0.98] whitespace-nowrap shrink-0"
                              >
                                {isOnLeave ? 'Mark Return' : 'Log Leave'}
                              </a>
                            ) : null}
                            <button
                              type="button"
                              onClick={() => setPdfReportStudent(st)}
                              className="inline-flex h-8 items-center gap-1 rounded-full bg-[#0095F6]/15 px-3 text-xs font-semibold text-[#0077CC] transition-all hover:bg-[#0095F6]/25 active:scale-[0.98] dark:text-[#0095F6] whitespace-nowrap shrink-0"
                            >
                              <FileText className="size-3.5" aria-hidden="true" />
                              Parent PDF
                            </button>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </Panel>
        </div>

        {/* 2. ATTENDANCE — TWO QUICK-SWITCH TOP ICONS (MY PERIODS vs MONTHLY ATTENDANCE) */}
        <div
          id="usthad-attendance-top"
          className={cn(
            'flex flex-col gap-4 sm:gap-5',
            mobileTab === 'attendance' ? 'flex' : 'hidden lg:flex',
          )}
        >
        <div
          role="tablist"
          aria-label="Attendance views"
          className="grid grid-cols-2 gap-1.5 rounded-2xl bg-card p-1.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={attendanceSubTab === 'periods'}
            onClick={() => setAttendanceSubTab('periods')}
            className={cn(
              'flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-xs font-semibold transition-all active:scale-[0.98] whitespace-nowrap',
              attendanceSubTab === 'periods'
                ? 'bg-[#0095F6] text-white shadow-xs'
                : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
            )}
          >
            <UserCheck className="size-4 shrink-0" aria-hidden="true" />
            <span>My Periods ({effectivePeriodsForDate.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={attendanceSubTab === 'monthly'}
            onClick={() => setAttendanceSubTab('monthly')}
            className={cn(
              'flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-xs font-semibold transition-all active:scale-[0.98] whitespace-nowrap',
              attendanceSubTab === 'monthly'
                ? 'bg-[#0095F6] text-white shadow-xs'
                : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
            )}
          >
            <CalendarCheck className="size-4 shrink-0" aria-hidden="true" />
            <span>Monthly Attendance</span>
          </button>
        </div>

        {/* 2A. MY SCHEDULED & SUBSTITUTE TEACHING PERIODS — TAP ANY SUBJECT TO OPEN ATTENDANCE & ASSIGN SUBSTITUTE */}
        {attendanceSubTab === 'periods' && (
          effectivePeriodsForDate.length > 0 ? (
            <div className="rounded-2xl bg-[#0095F6]/10 p-3.5 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-[11px] font-bold tracking-wider text-[#0077CC] uppercase dark:text-[#0095F6]">
                    My Periods
                  </p>
                  <h3 className="mt-0.5 font-display text-base font-bold text-foreground sm:text-lg">
                    Teaching Periods ({effectivePeriodsForDate.length})
                  </h3>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label htmlFor="usthad-periods-date" className="sr-only">
                    Attendance Date
                  </label>
                  <CalendarDatePicker
                    id="usthad-periods-date"
                    value={clampAttendanceDateToToday(periodAttendanceDate)}
                    disallowFuture
                    maxDate={attendanceTodayIso}
                    onChange={(nextIso) => {
                      if (nextIso) {
                        setPeriodAttendanceDate(clampAttendanceDateToToday(nextIso))
                        setExpandedPeriodKey(null)
                      }
                    }}
                    ariaLabel="Select period attendance date from calendar"
                    title="Attendance Date"
                    className="h-10 rounded-full border-0 bg-card px-3.5 text-xs"
                  />
                  <Button
                    type="button"
                    size="sm"
                    disabled={dailyPdfBusy}
                    onClick={async () => {
                      if (dailyPdfBusy) return
                      setDailyPdfBusy(true)
                      try {
                        await exportUsthadDailyAttendanceVectorPdf({
                          usthad: liveBaseUsthad,
                          dateIso: periodAttendanceDate,
                          semester: activeSemester,
                          periodSubmissionsMap,
                        })
                      } finally {
                        setDailyPdfBusy(false)
                      }
                    }}
                    className="h-10 rounded-full bg-foreground px-3.5 text-xs font-semibold text-background hover:bg-foreground/90"
                    title="Export your daily period attendance as a Vector PDF"
                  >
                    {dailyPdfBusy ? (
                      <Loader2 className="mr-1.5 size-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Download className="mr-1.5 size-3.5" aria-hidden="true" />
                    )}
                    Daily PDF
                  </Button>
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

              {(() => {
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
                    <div className="mt-4 flex flex-col gap-3 rounded-2xl border border-amber-500/30 bg-card p-5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/20 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300">
                          <Coffee className="size-3.5" aria-hidden="true" />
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
                        <h4 className="font-display text-base font-bold text-foreground sm:text-lg">
                          {wholeDayHoliday.title}
                        </h4>
                        <p className="text-xs leading-relaxed text-muted-foreground">
                          {wholeDayHoliday.subtitle}
                        </p>
                      </div>
                      {wholeDayHoliday.scheduleLabel ? (
                        <p className="rounded-xl bg-amber-500/10 px-3 py-2 text-xs font-medium text-foreground">
                          Schedule: <span className="font-semibold">{wholeDayHoliday.scheduleLabel}</span>
                          {wholeDayHoliday.notice?.holidayMeta?.announcedBy
                            ? ` · ${wholeDayHoliday.notice.holidayMeta.announcedBy}`
                            : ''}
                        </p>
                      ) : null}
                      <p className="text-[11px] font-medium text-amber-800/90 dark:text-amber-300/90">
                        Attendance marking is closed for this day. Select another date above to mark attendance.
                      </p>
                    </div>
                  )
                }

                return (
              <div className="mt-3.5 flex flex-col gap-2.5">
                {slotHolidays.map(({ slot, holiday: slotHoliday }) => {
                  const slotKey = `${slot.className}_p${slot.periodIndex}`
                  if (slotHoliday.isHoliday) {
                    return (
                      <div
                        key={slotKey}
                        className="flex flex-col gap-1.5 rounded-2xl border border-amber-500/25 bg-amber-500/10 px-4 py-3.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono text-xs font-bold uppercase text-amber-900 dark:text-amber-200">
                            Class {slot.className} · {slot.periodLabel} · {slot.time}
                          </span>
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2.5 py-0.5 text-[10px] font-bold uppercase text-amber-800 dark:text-amber-300">
                            <Lock className="size-3" aria-hidden="true" />
                            Official Leave
                            {slotHoliday.deductionScope === 'working-days'
                              ? ' · Working Days'
                              : ''}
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
                    ? getUsthadRegisteredLeaveForPeriod(
                        liveBaseUsthad,
                        periodAttendanceDate,
                        slot.time,
                      )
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
                    <div
                      key={slotKey}
                      id={`usthad-period-card-${slotKey}`}
                      className="flex flex-col scroll-mt-20"
                    >
                      <button
                        type="button"
                        disabled={isFuturePeriodLocked}
                        aria-expanded={isExpanded}
                        onClick={() => {
                          if (isFuturePeriodLocked) return
                          const willOpen = !isExpanded
                          setExpandedPeriodKey(willOpen ? slotKey : null)
                          setActiveClassName(slot.className)
                          setSelectedAttendancePeriodIndex(slot.periodIndex)
                          if (slotClassLeader) {
                            setSelectedStudentId(slotClassLeader.id)
                          }
                        }}
                        className={cn(
                          'flex min-h-[64px] w-full items-center justify-between gap-3 rounded-2xl px-4 py-3.5 text-left transition-all',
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
                            <span aria-hidden="true" className={isExpanded ? 'text-white/60' : 'text-muted-foreground/60'}>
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
                            <span aria-hidden="true" className={isExpanded ? 'text-white/60' : 'text-muted-foreground/60'}>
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
                                  ? 'Assigned to You'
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
                        <div className="mt-2 rounded-2xl bg-card p-3.5 sm:p-4">
                          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                            <div className="min-w-0">
                              <p className="text-[11px] font-bold tracking-wider text-[#0077CC] uppercase dark:text-[#0095F6]">
                                Substitute Usthad ({periodAttendanceDate})
                              </p>
                              <p className="mt-0.5 text-xs text-muted-foreground">
                                {slot.substitutedToUsthad
                                  ? `Assigned to ${slot.substitutedToUsthad.usthadName} — appears in their My Periods & 30s alarm.`
                                  : 'Assign another Usthad for this period. They will get a notification, 30s alarm & attendance access.'}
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
                                className="h-10 w-full sm:w-auto sm:min-w-[180px] rounded-xl bg-background px-3 text-xs font-medium text-foreground ring-1 ring-border"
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
                                onClick={() => handleAssignSubstituteForMyPeriod(slot, draftSubId)}
                                className="h-10 rounded-xl px-4 text-xs font-semibold"
                              >
                                {slot.substitutedToUsthad ? 'Update Substitute' : 'Assign Substitute'}
                              </Button>
                              {slot.substitutedToUsthad && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  onClick={() => handleCancelSubstituteForMyPeriod(slot)}
                                  className="h-10 rounded-xl px-3.5 text-xs font-semibold"
                                >
                                  Cancel
                                </Button>
                              )}
                            </div>
                          </div>
                        </div>
                      )}

                      {isExpanded && slotClassLeader ? (
                        <ClassLeaderAttendanceCard
                          key={`${slot.className}_p${slot.periodIndex}`}
                          leader={slotClassLeader}
                          leaderId={liveBaseUsthad.staffId}
                          eyebrowLabel={
                            slot.isSubstituteSlot
                              ? `Class ${slot.className} · ${slot.periodLabel} · Substitute`
                              : `Class ${slot.className} · ${slot.periodLabel}`
                          }
                          submittedByNameOverride={liveBaseUsthad.shortName}
                          highlightLeaderBadge={false}
                          actorRoleLabel={slot.isSubstituteSlot ? 'Substitute Usthad' : 'Usthad'}
                          restrictedUsthad={liveBaseUsthad}
                          controlledDate={clampAttendanceDateToToday(periodAttendanceDate)}
                          onControlledDateChange={(d) =>
                            setPeriodAttendanceDate(clampAttendanceDateToToday(d))
                          }
                          controlledPeriodIndex={slot.periodIndex}
                          onControlledPeriodIndexChange={setSelectedAttendancePeriodIndex}
                          inlineFocusedMode
                          initialAction={expandedPeriodKey === slotKey ? deepLinkPeriodAction : null}
                          actionNonce={deepLinkActionNonce}
                          onRequestStudentLeaveRegistration={
                            canUsthadManageLeaveForClass(
                              liveBaseUsthad,
                              slot.className,
                              activeSemester,
                            )
                              ? (targetStu) =>
                                  handleRequestStudentLeaveFromAttendance(
                                    targetStu,
                                    slotKey,
                                    `usthad-period-card-${slotKey}`,
                                  )
                              : undefined
                          }
                          onAttendanceSubmitted={(summaryMessage) => {
                            setExpandedPeriodKey(null)
                            setDeepLinkPeriodAction(null)
                            setPeriodSubmittedToast(summaryMessage)
                            window.setTimeout(() => setPeriodSubmittedToast(null), 5000)
                            window.requestAnimationFrame(() => {
                              document
                                .getElementById('usthad-attendance-top')
                                ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                            })
                          }}
                        />
                      ) : null}
                    </div>
                  )
                })}
              </div>
                )
              })()}
            </div>
          ) : classStudents[0] ? (
            <ClassLeaderAttendanceCard
              leader={classStudents[0]}
              leaderId={liveBaseUsthad.staffId}
              eyebrowLabel={`${usthad.fullClassLabel} · Period Attendance`}
              submittedByNameOverride={liveBaseUsthad.shortName}
              highlightLeaderBadge={false}
              actorRoleLabel="Usthad"
              restrictedUsthad={liveBaseUsthad}
              controlledDate={clampAttendanceDateToToday(periodAttendanceDate)}
              onControlledDateChange={(d) =>
                setPeriodAttendanceDate(clampAttendanceDateToToday(d))
              }
              controlledPeriodIndex={selectedAttendancePeriodIndex}
              onControlledPeriodIndexChange={setSelectedAttendancePeriodIndex}
              onRequestStudentLeaveRegistration={
                canUsthadManageLeaveForClass(
                  liveBaseUsthad,
                  classStudents[0].className,
                  activeSemester,
                )
                  ? (targetStu) =>
                      handleRequestStudentLeaveFromAttendance(
                        targetStu,
                        null,
                        'usthad-attendance-top',
                      )
                  : undefined
              }
            />
          ) : null
        )}

        {/* 2B. MONTHLY ATTENDANCE EDITOR */}
        {attendanceSubTab === 'monthly' && (
        <Panel
          id="usthad-attendance"
          eyebrow={usthad.fullClassLabel}
          title="Attendance"
          icon={CalendarCheck}
          action={
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <label htmlFor="usthad-att-student" className="sr-only">
                  Select student
                </label>
                <ThemeSelect
                  id="usthad-att-student"
                  value={selectedStudent?.id ?? ''}
                  onChange={(e) => setSelectedStudentId(e.target.value)}
                  className="h-9 rounded-full bg-muted/70 px-3.5 text-xs font-semibold text-foreground outline-none hover:bg-muted"
                >
                  {classStudents.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.name} ({st.admissionNo})
                    </option>
                  ))}
                </ThemeSelect>
              </div>

              <MonthYearSelect
                idPrefix="usthad-att-period"
                disallowFuture
                value={selectedMonthId}
                year={selectedAttendanceYear}
                onChange={(nextMonthId, nextYear) => {
                  setSelectedAttendanceYear(nextYear)
                  setSelectedMonthId(nextMonthId)
                }}
                selectClassName="h-9 rounded-full bg-muted/70 px-3 text-xs font-semibold text-foreground outline-none hover:bg-muted"
              />

              {selectedStudent ? (
                <button
                  type="button"
                  onClick={() => setPdfReportStudent(selectedStudent)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#0095F6] px-3.5 text-xs font-semibold text-white transition-all hover:bg-[#0077CC] active:scale-[0.98] whitespace-nowrap shrink-0"
                >
                  <FileText className="size-3.5" aria-hidden="true" />
                  Parent PDF Report
                </button>
              ) : null}
            </div>
          }
        >
          {selectedStudent && selectedStudentEffective && selectedMonthRecord ? (
            <div className="grid gap-6 xl:grid-cols-12">
              {/* Left Column: Selected Student Monthly Gauge + Editor Form */}
              <div className="flex flex-col gap-5 xl:col-span-7">
                <div className="flex flex-col items-center gap-5 rounded-2xl bg-muted/50 p-4 sm:flex-row">
                  <div className="relative size-28 shrink-0">
                    <svg viewBox="0 0 120 120" className="size-full -rotate-90" aria-hidden="true">
                      <circle cx="60" cy="60" r={RADIUS} fill="none" strokeWidth="10" className="stroke-muted" />
                      <circle
                        cx="60"
                        cy="60"
                        r={RADIUS}
                        fill="none"
                        strokeWidth="10"
                        strokeLinecap="round"
                        className="stroke-[#0095F6] transition-[stroke-dashoffset] duration-500 ease-out"
                        strokeDasharray={CIRCUMFERENCE}
                        strokeDashoffset={CIRCUMFERENCE * (1 - monthRate / 100)}
                      />
                    </svg>
                    <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                      <span className="font-display text-2xl font-semibold leading-none tabular-nums text-foreground">
                        {monthRate}%
                      </span>
                      <span className="mt-1 text-[10px] font-medium text-muted-foreground">
                        {selectedMonthRecord.shortMonth} {selectedMonthRecord.year}
                      </span>
                    </div>
                  </div>

                  <div className="min-w-0 flex-1 text-center sm:text-left">
                    <p className="text-xs font-medium text-[#0077CC] dark:text-[#0095F6]">
                      <span className="font-mono tabular-nums">{selectedStudent.admissionNo}</span> · {usthad.className}
                    </p>
                    <h3 className="mt-0.5 font-display text-lg font-semibold text-foreground">
                      {selectedStudent.name}
                    </h3>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {selectedMonthRecord.month} {selectedMonthRecord.year}:{' '}
                      <span className="font-semibold text-foreground">{selectedMonthRecord.present} Present</span>
                      {' · '}
                      <span className="font-semibold text-destructive">{selectedMonthRecord.absent} Absent</span>
                      {' · '}
                      <span className="font-semibold text-[#0077CC] dark:text-[#0095F6]">{selectedMonthRecord.leave} Leave</span>
                    </p>
                  </div>
                </div>

                {/* Monthly Attendance Update Form */}
                <form
                  onSubmit={handleSaveMonthAttendance}
                  className="flex flex-col gap-4 rounded-2xl bg-muted/45 p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Update {selectedMonthRecord.month} {selectedMonthRecord.year} Attendance
                    </h4>
                    <button
                      type="button"
                      disabled={!hasCurrentMonthOverride && !isUsthadMonthAttendanceDirty}
                      onClick={() => setConfirmResetMonthOpen(true)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground disabled:opacity-45"
                    >
                      <RotateCcw className="size-3" aria-hidden="true" />
                      Reset Month
                    </button>
                  </div>

                  {/* Open Days vs Working Days vs Closed Days */}
                  <div className="grid grid-cols-3 gap-2.5 rounded-2xl bg-[#0095F6]/10 p-3.5 text-xs">
                    <div className="flex flex-col">
                      <span className="text-[10px] font-bold tracking-wider text-emerald-700 uppercase dark:text-emerald-400">
                        Open Days
                      </span>
                      <span className="mt-0.5 font-display text-base font-bold text-foreground tabular-nums">
                        {selectedMonthRecord?.openDays ?? 30}
                      </span>
                      <span className="text-[10px] text-muted-foreground">Hostel Open</span>
                    </div>
                    <div className="flex flex-col border-l border-border/40 pl-2.5">
                      <span className="text-[10px] font-bold tracking-wider text-muted-foreground uppercase">
                        Working Days
                      </span>
                      <span className="mt-0.5 font-display text-base font-bold text-foreground tabular-nums">
                        {editPresent + editAbsent + editLeave}
                      </span>
                      <span className="text-[10px] text-muted-foreground tabular-nums">
                        P {editPresent} · A {editAbsent} · L {editLeave}
                        {(selectedMonthRecord?.workingDaysExcluded ?? 0) > 0
                          ? ` · −${selectedMonthRecord?.workingDaysExcluded}d Leave`
                          : ''}
                      </span>
                    </div>
                    <div className="flex flex-col border-l border-border/40 pl-2.5">
                      <span className="text-[10px] font-bold tracking-wider text-amber-700 uppercase dark:text-amber-300">
                        Closed Days
                      </span>
                      <span className="mt-0.5 font-display text-base font-bold text-amber-700 tabular-nums dark:text-amber-300">
                        {selectedMonthRecord?.closedDays ?? 0}
                      </span>
                      <span className="text-[10px] text-muted-foreground">Campus Leave</span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    {/* Present Stepper */}
                    <div className="flex flex-col gap-1.5 rounded-2xl bg-card p-3">
                      <Label htmlFor="edit-present" className="text-xs text-emerald-600 dark:text-lime">
                        Present Days
                      </Label>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setEditPresent((v) => Math.max(0, v - 1))}
                          className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-muted text-foreground transition-colors hover:bg-muted/80"
                          aria-label="Decrease present days"
                        >
                          <Minus className="size-3.5" aria-hidden="true" />
                        </button>
                        <input
                          id="edit-present"
                          type="number"
                          min={0}
                          max={31}
                          value={editPresent}
                          onChange={(e) => setEditPresent(Math.max(0, Number.parseInt(e.target.value, 10) || 0))}
                          className="h-9 w-full rounded-xl border-0 bg-muted text-center font-mono text-sm font-semibold tabular-nums text-foreground focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setEditPresent((v) => Math.min(31, v + 1))}
                          className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-muted text-foreground transition-colors hover:bg-muted/80"
                          aria-label="Increase present days"
                        >
                          <Plus className="size-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    {/* Absent Stepper */}
                    <div
                      onClick={() => setFocusedReasonField('absent')}
                      className={cn(
                        'flex cursor-pointer flex-col gap-1.5 rounded-2xl p-3 transition-colors',
                        focusedReasonField === 'absent' || editAbsent > 0
                          ? 'bg-red-500/12'
                          : 'bg-card',
                      )}
                    >
                      <Label htmlFor="edit-absent" className="text-xs text-destructive">
                        Absent Days
                      </Label>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setFocusedReasonField('absent')
                            setEditAbsent((v) => Math.max(0, v - 1))
                          }}
                          className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-muted text-foreground transition-colors hover:bg-muted/80"
                          aria-label="Decrease absent days"
                        >
                          <Minus className="size-3.5" aria-hidden="true" />
                        </button>
                        <input
                          id="edit-absent"
                          type="number"
                          min={0}
                          max={31}
                          value={editAbsent}
                          onFocus={() => setFocusedReasonField('absent')}
                          onChange={(e) => {
                            setFocusedReasonField('absent')
                            setEditAbsent(Math.max(0, Number.parseInt(e.target.value, 10) || 0))
                          }}
                          className="h-9 w-full rounded-xl border-0 bg-muted text-center font-mono text-sm font-semibold tabular-nums text-foreground focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            setFocusedReasonField('absent')
                            setEditAbsent((v) => Math.min(31, v + 1))
                          }}
                          className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-muted text-foreground transition-colors hover:bg-muted/80"
                          aria-label="Increase absent days"
                        >
                          <Plus className="size-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    {/* Leave Stepper */}
                    <div
                      onClick={() => setFocusedReasonField('leave')}
                      className={cn(
                        'flex cursor-pointer flex-col gap-1.5 rounded-2xl p-3 transition-colors',
                        focusedReasonField === 'leave' || editLeave > 0
                          ? 'bg-[#0095F6]/12'
                          : 'bg-muted/45',
                      )}
                    >
                      <Label htmlFor="edit-leave" className="text-xs text-[#0077CC] dark:text-[#0095F6]">
                        Leave Days
                      </Label>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setFocusedReasonField('leave')
                            setEditLeave((v) => Math.max(0, v - 1))
                          }}
                          className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-popover text-foreground hover:bg-muted"
                          aria-label="Decrease leave days"
                        >
                          <Minus className="size-3.5" aria-hidden="true" />
                        </button>
                        <input
                          id="edit-leave"
                          type="number"
                          min={0}
                          max={31}
                          value={editLeave}
                          onFocus={() => setFocusedReasonField('leave')}
                          onChange={(e) => {
                            setFocusedReasonField('leave')
                            setEditLeave(Math.max(0, Number.parseInt(e.target.value, 10) || 0))
                          }}
                          className="h-9 w-full rounded-xl border-0 bg-popover text-center font-mono text-sm font-semibold tabular-nums text-foreground outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            setFocusedReasonField('leave')
                            setEditLeave((v) => Math.min(31, v + 1))
                          }}
                          className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-popover text-foreground hover:bg-muted"
                          aria-label="Increase leave days"
                        >
                          <Plus className="size-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* 4 Absent Reasons Selector when Absent is touched or > 0 */}
                  {(focusedReasonField === 'absent' || editAbsent > 0) && (
                    <div className="flex flex-col gap-2 rounded-2xl bg-red-500/10 p-3">
                      <span className="text-[11px] font-semibold tracking-wider text-red-600 uppercase dark:text-red-400">
                        Select Absent Reason (4 Options):
                      </span>
                      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                        {ABSENT_REASONS.map((reason) => {
                          const isSelected = editAbsentReason === reason
                          return (
                            <button
                              key={reason}
                              type="button"
                              onClick={() => setEditAbsentReason(reason)}
                              className={cn(
                                'flex items-center justify-start gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium transition-all active:scale-[0.98]',
                                isSelected
                                  ? 'bg-red-500/20 font-semibold text-red-700 dark:text-red-300'
                                  : 'bg-card text-muted-foreground hover:text-foreground',
                              )}
                            >
                              {isSelected ? (
                                <Check className="size-3.5 shrink-0" aria-hidden="true" />
                              ) : null}
                              <span>{reason}</span>
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  )}

                  {/* 4 Leave Reasons Selector when Leave is touched or > 0 */}
                  {(focusedReasonField === 'leave' || editLeave > 0) && (
                    <div className="flex flex-col gap-2 rounded-2xl bg-[#0095F6]/10 p-3">
                      <span className="text-[11px] font-semibold tracking-wider text-[#0077CC] uppercase dark:text-[#0095F6]">
                        Select Leave Reason (4 Options):
                      </span>
                      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                        {ATTENDANCE_LEAVE_REASONS.map((reason) => {
                          const isSelected = editLeaveReason === reason
                          return (
                            <button
                              key={reason}
                              type="button"
                              onClick={() => setEditLeaveReason(reason)}
                              className={cn(
                                'flex items-center justify-start gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium transition-all active:scale-[0.98]',
                                isSelected
                                  ? 'bg-[#0095F6] font-semibold text-white'
                                  : 'bg-card text-muted-foreground hover:text-foreground',
                              )}
                            >
                              {isSelected ? (
                                <Check className="size-3.5 shrink-0" aria-hidden="true" />
                              ) : null}
                              <span>{reason}</span>
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  )}

                  {attendanceSavedToast ? (
                    <p
                      role="status"
                      className="flex items-center gap-2 rounded-2xl bg-emerald-500/12 px-3 py-2 text-xs font-medium text-emerald-700 dark:text-emerald-400"
                    >
                      <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
                      {attendanceSavedToast}
                    </p>
                  ) : null}

                  <div className="flex justify-end">
                    <Button
                      type="submit"
                      disabled={!isUsthadMonthAttendanceDirty}
                      className="h-9 rounded-full px-4 text-xs font-semibold disabled:opacity-50"
                    >
                      <Check className="mr-1.5 size-3.5" aria-hidden="true" />
                      {isUsthadMonthAttendanceDirty ? 'Save Attendance Update' : 'Attendance Saved ✓'}
                    </Button>
                  </div>
                </form>
              </div>

              {/* Right Column: All 12 Months Breakdown for Selected Student */}
              <div className="flex flex-col xl:col-span-5">
                <p className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  {selectedStudent.firstName}&apos;s Monthly Breakdown (June – May)
                </p>
                <div className="flex max-h-80 flex-col gap-1.5 overflow-y-auto pr-1">
                  {selectedStudentEffective.monthlyAttendance.map((m) => {
                    const tot = m.present + m.absent + m.leave
                    const rt = tot > 0 ? Math.round((m.present / tot) * 1000) / 10 : 0
                    const isActive = m.id === selectedMonthId
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setSelectedMonthId(m.id)}
                        className={cn(
                          'flex w-full shrink-0 items-center justify-between rounded-xl px-3 py-2 text-left text-xs transition-all active:scale-[0.98]',
                          isActive
                            ? 'bg-[#0095F6]/15 text-foreground'
                            : 'bg-muted/40 hover:bg-muted/70',
                        )}
                      >
                        <span className="font-semibold">
                          {m.month} {m.year}
                        </span>
                        <span className="font-mono tabular-nums text-muted-foreground">
                          <span className="text-emerald-600 dark:text-emerald-400">{m.present}P</span>
                          {' · '}
                          <span className="text-destructive">{m.absent}A</span>
                          {' · '}
                          <span className="text-[#0077CC] dark:text-[#0095F6]">{m.leave}L</span>
                          {' · '}
                          <span className="font-bold text-foreground">{rt}%</span>
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>
          ) : null}
        </Panel>
        )}
        </div>

        {/* 3. LEAVE HUB — 4 COMPACT TOP ICON TABS (Grant Leave · Requests · On Leave · My Leave) */}
        <div className={cn('min-w-0', mobileTab === 'leave' ? 'block' : 'hidden lg:block')}>
        <Panel
          id="usthad-leave"
          eyebrow={
            leaveSubTab === 'my-leave'
              ? canManageAllUsthadLeaves
                ? 'Faculty Leaves · Institution-Wide'
                : `Usthad Leave · ${liveBaseUsthad.staffId}`
              : hasInstitutionWideLeave
                ? leaveClassFilter === 'ALL'
                  ? 'All Classes · Institution-Wide'
                  : `Class ${leaveClassFilter} · Institution-Wide`
                : assignedClassUsthadBatches.length > 0
                  ? leaveClassFilter !== 'ALL' && assignedClassUsthadBatches.length > 1
                    ? `Class ${leaveClassFilter} · Class Usthad`
                    : `Class ${assignedClassUsthadBatches.join(' & ')} · Class Usthad`
                  : 'Subject Usthad · My Leave Only'
          }
          title="Leave"
          icon={ClipboardList}
          action={
            <div className="flex flex-wrap items-center gap-2">
              {leaveSubTab !== 'my-leave' && leaveAuthorizedClasses.length > 1 ? (
                <ThemeSelect
                  aria-label="Filter Leave Class"
                  value={leaveClassFilter}
                  onChange={(e) => setLeaveClassFilter(e.target.value)}
                  className="h-8 rounded-full bg-muted px-3 text-xs font-semibold text-foreground outline-none"
                >
                  <option value="ALL">
                    {hasInstitutionWideLeave
                      ? `All Classes (${students.length})`
                      : `My Classes (${leaveAuthorizedStudents.length})`}
                  </option>
                  {leaveAuthorizedClasses.map((cls) => (
                    <option key={cls} value={cls}>
                      Class {cls}
                    </option>
                  ))}
                </ThemeSelect>
              ) : null}
              <span className="text-xs font-semibold tabular-nums text-muted-foreground">
                {leaveSubTab === 'my-leave'
                  ? canManageAllUsthadLeaves
                    ? `${allActiveOnLeaveUsthads.length} on leave`
                    : myActiveUsthadLeaveToday
                      ? 'On Leave'
                      : 'In Academy'
                  : hasStudentLeaveAuthority
                    ? `${leaveScopeOnLeave.length} on leave`
                    : 'Staff Only'}
              </span>
            </div>
          }
        >
          {/* 4 Top Quick-Switch Icons for Leave Hub */}
          <div
            role="tablist"
            aria-label="Leave section tabs"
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
                  badge: leaveScopeOnLeave.length,
                  redDot: false,
                },
                {
                  id: 'my-leave' as const,
                  label: canManageAllUsthadLeaves ? 'Usthads' : 'My Leave',
                  icon: ClipboardCheck,
                  badge: canManageAllUsthadLeaves ? allActiveOnLeaveUsthads.length : 0,
                  redDot: Boolean(myActiveUsthadLeaveToday),
                },
              ]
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

          {/* TAB 1: DIRECT STUDENT LEAVE / RETURN FORM */}
          {leaveSubTab === 'grant' && (() => {
            const targetGrantStudent = leaveStudentId
              ? filteredLeaveScopeStudents.find((s) => s.id === leaveStudentId) ??
                leaveAuthorizedStudents.find((s) => s.id === leaveStudentId) ??
                null
              : null
            const targetStudentHoliday = targetGrantStudent
              ? isClassOnOfficialHolidayNowOrDate(targetGrantStudent.className, undefined, customNotices, clockTick)
              : { isHoliday: false, notice: null }
            const selectedDateStr = `${leaveDate.day} ${leaveDate.month} ${leaveDate.year}`
            const selectedTimeStr = `${leaveTime.hour}:${leaveTime.minute} ${leaveTime.period}`
            const isSelectedFuture = isLeaveDateTimeInFuture(selectedDateStr, selectedTimeStr)
            const targetLatestLeave = targetGrantStudent
              ? (classLeaveMap[targetGrantStudent.id] ?? [])[0] ?? null
              : null
            const selectedReturnMs = parseLeaveDateTimeToMs(selectedDateStr, selectedTimeStr) ?? Date.now()
            const targetReturnCooldown =
              leaveActionType === 'return' && targetLatestLeave?.recordType === 'application'
                ? getLeaveReturnCooldownStatus(targetLatestLeave, selectedReturnMs)
                : { blocked: false, remainingMinutes: 0, unlockAtFormatted: '' }

            return (
            <div className="flex min-w-0 flex-col gap-5">
              {hasStudentLeaveAuthority ? (
                <OpenDaysReturnRollCallCard
                  eligibleClasses={leaveAuthorizedClasses}
                  actorId={baseUsthad.staffId}
                  actorName={baseUsthad.name}
                  actorRole={
                    liveBaseUsthad.isPrincipalRole
                      ? 'Principal'
                      : isStaffSecretary
                        ? 'Staff Secretary'
                        : isUsthadSwadr(liveBaseUsthad)
                          ? 'Swadr Usthad'
                          : 'Class Usthad'
                  }
                  customNotices={customNotices}
                  defaultClassFilter={leaveClassFilter}
                  onApplied={() => refreshClassLeaves()}
                />
              ) : null}
              {hasStudentLeaveAuthority ? (
                <form
                  id="usthad-leave-form"
                  onSubmit={handleSubmitLeaveForm}
                  className="flex min-w-0 flex-col gap-4 rounded-2xl bg-muted/40 p-4"
                >
                  {returnToAttendanceContext ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#0095F6]/12 px-3.5 py-2.5 text-xs ring-1 ring-inset ring-[#0095F6]/25">
                      <p className="min-w-0 flex-1 font-medium text-foreground">
                        Registering leave for{' '}
                        <strong>{returnToAttendanceContext.studentName}</strong> from Period Attendance — you will return to Attendance automatically after submitting.
                      </p>
                      <button
                        type="button"
                        onClick={() => handleReturnBackToAttendance(returnToAttendanceContext)}
                        className="inline-flex h-8 shrink-0 items-center rounded-full bg-card px-3 text-[11px] font-semibold text-foreground ring-1 ring-border/70 transition-all hover:bg-muted active:scale-[0.98]"
                      >
                        Cancel &amp; Back
                      </button>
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
                    <Label htmlFor="usthad-leave-student" className="text-xs">
                      {hasInstitutionWideLeave
                        ? leaveClassFilter === 'ALL'
                          ? 'Student (All Academy Classes)'
                          : `Student (Class ${leaveClassFilter})`
                        : leaveAuthorizedClasses.length > 1 && leaveClassFilter !== 'ALL'
                          ? `Student (Class ${leaveClassFilter})`
                          : `Student (Class ${assignedClassUsthadBatches.join(' & ')})`}
                    </Label>
                    <ThemeSelect
                      id="usthad-leave-student"
                      value={leaveStudentId}
                      onChange={(e) => {
                        const nextId = e.target.value
                        setLeaveStudentId(nextId)
                        if (nextId) {
                          const latestForNext = (classLeaveMap[nextId] ?? [])[0] ?? null
                          setLeaveActionType(
                            latestForNext?.recordType === 'application' ? 'return' : 'application',
                          )
                        }
                      }}
                      className={fieldClassName}
                    >
                      <option value="">— Select a Student —</option>
                      {filteredLeaveScopeStudents.map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.name} ({st.admissionNo}
                          {leaveAuthorizedClasses.length > 1 ? ` · ${st.className}` : ''})
                        </option>
                      ))}
                    </ThemeSelect>
                  </div>

                  {leaveSavedToast ? (
                    <p
                      role="status"
                      className="flex items-center gap-2 rounded-xl bg-emerald-500/15 px-3 py-2 text-xs font-medium text-emerald-700 dark:text-emerald-400"
                    >
                      <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
                      <span className="min-w-0 break-words">{leaveSavedToast}</span>
                    </p>
                  ) : null}

                  {!targetGrantStudent ? (
                    <div className="rounded-2xl bg-card/70 px-3.5 py-3 text-xs text-muted-foreground ring-1 ring-inset ring-border/50">
                      Select a student from the dropdown above to open Leave / Return options.
                    </div>
                  ) : targetStudentHoliday.isHoliday ? (
                    <div className="rounded-2xl bg-amber-500/12 p-4 text-xs text-foreground ring-1 ring-inset ring-amber-500/25">
                      <p className="font-semibold text-amber-800 dark:text-amber-300">
                        Official Holiday Active — Leave Registration Locked
                      </p>
                      <p className="mt-1 leading-relaxed text-muted-foreground">
                        Class <strong className="text-foreground">{targetGrantStudent?.className}</strong> is on Official Holiday ({targetStudentHoliday.notice?.title || 'Academy Leave'}). All students of this class are automatically marked <strong className="text-red-600 dark:text-red-400">On Leave</strong>; manual leave or attendance registration is disabled during this period.
                      </p>
                    </div>
                  ) : (
                    <>
                      <div className="grid grid-cols-2 gap-1.5 rounded-full bg-popover p-1">
                        <button
                          type="button"
                          onClick={() => setLeaveActionType('application')}
                          className={cn(
                            'flex h-9 items-center justify-center gap-1.5 rounded-full text-xs font-semibold transition-all active:scale-[0.98]',
                            leaveActionType === 'application'
                              ? 'bg-[#0095F6] text-white'
                              : 'text-muted-foreground hover:text-foreground',
                          )}
                        >
                          <LogOut className="size-3.5" aria-hidden="true" />
                          Grant Leave
                        </button>
                        <button
                          type="button"
                          onClick={() => setLeaveActionType('return')}
                          className={cn(
                            'flex h-9 items-center justify-center gap-1.5 rounded-full text-xs font-semibold transition-all active:scale-[0.98]',
                            leaveActionType === 'return'
                              ? 'bg-[#0095F6] text-white'
                              : 'text-muted-foreground hover:text-foreground',
                          )}
                        >
                          <LogIn className="size-3.5" aria-hidden="true" />
                          Record Return
                        </button>
                      </div>

                      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
                        <DateSelectGroup
                          idPrefix="usthad-leave-date"
                          label={leaveActionType === 'application' ? 'Departure date' : 'Return date'}
                          value={leaveDate}
                          disallowFuture
                          onChange={(nextDate) => {
                            setIsManualLeaveDateTime(true)
                            setLeaveDate(nextDate)
                          }}
                        />
                        <TimeSelectGroup
                          idPrefix="usthad-leave-time"
                          label={leaveActionType === 'application' ? 'Departure time' : 'Return time'}
                          value={leaveTime}
                          selectedDate={leaveDate}
                          disallowFuture
                          isManual={isManualLeaveDateTime}
                          onResetToLive={resetUsthadLeaveDateTimeToLive}
                          onChange={(nextTime) => {
                            setIsManualLeaveDateTime(true)
                            setLeaveTime(nextTime)
                          }}
                        />
                      </div>

                      {isSelectedFuture ? (
                        <p className="rounded-xl bg-amber-500/12 px-3 py-2 text-xs font-medium text-amber-800 dark:text-amber-300">
                          Future date or time is not allowed. Choose current time or earlier.
                        </p>
                      ) : null}

                      {targetReturnCooldown.blocked ? (
                        <p className="rounded-xl bg-amber-500/12 px-3 py-2 text-xs font-medium text-amber-800 dark:text-amber-300">
                          Return unlocks 1 hour after leave departure — wait <strong>{targetReturnCooldown.remainingMinutes} min</strong> (after {targetReturnCooldown.unlockAtFormatted}).
                        </p>
                      ) : null}

                      {leaveActionType === 'application' ? (
                        <>
                          <div className="flex min-w-0 flex-col gap-2">
                            <Label className="text-xs">
                              Select Leave Reason (Choose 1)
                            </Label>
                            <div role="radiogroup" className="grid grid-cols-1 gap-1.5">
                              {[...leaveReasons, LEAVE_OTHER_OPTION].map((r) => {
                                const isSelected = leaveReason === r
                                return (
                                  <button
                                    key={r}
                                    type="button"
                                    role="radio"
                                    aria-checked={isSelected}
                                    onClick={() => {
                                      setLeaveReason(r)
                                      if (r !== LEAVE_OTHER_OPTION) setLeaveDetails('')
                                    }}
                                    className={cn(
                                      'flex min-w-0 items-center justify-start gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs font-medium transition-all active:scale-[0.99]',
                                      isSelected
                                        ? 'bg-[#0095F6]/15 font-semibold text-[#0077CC] ring-1 ring-[#0095F6]/35 dark:text-[#38BDF8]'
                                        : 'bg-popover text-muted-foreground hover:text-foreground',
                                    )}
                                  >
                                    <span
                                      className={cn(
                                        'flex size-4 shrink-0 items-center justify-center rounded-full border',
                                        isSelected
                                          ? 'border-[#0095F6] bg-[#0095F6] text-white'
                                          : 'border-muted-foreground/40 bg-background',
                                      )}
                                    >
                                      {isSelected ? <Check className="size-2.5" aria-hidden="true" /> : null}
                                    </span>
                                    <span className="min-w-0 break-words">{r}</span>
                                  </button>
                                )
                              })}
                            </div>
                          </div>

                          {leaveReason === LEAVE_OTHER_OPTION ? (
                            <div className="flex min-w-0 flex-col gap-1.5 animate-in fade-in-0 slide-in-from-top-1 duration-200">
                              <Label htmlFor="usthad-leave-details" className="text-xs">
                                Type Specific Leave Reason
                              </Label>
                              <input
                                id="usthad-leave-details"
                                type="text"
                                required
                                autoFocus
                                value={leaveDetails}
                                onChange={(e) => setLeaveDetails(e.target.value)}
                                placeholder="Enter custom leave reason..."
                                className={fieldClassName}
                              />
                            </div>
                          ) : null}
                        </>
                      ) : null}

                      <Button
                        type="submit"
                        disabled={
                          isUsthadLeaveActionDuplicate ||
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
                          : isUsthadLeaveActionDuplicate
                            ? leaveActionType === 'return'
                              ? 'Already At Academy ✓'
                              : 'Leave Already Recorded ✓'
                            : leaveActionType === 'application'
                              ? returnToAttendanceContext
                                ? 'Submit Leave & Return to Attendance'
                                : 'Submit Leave Outpass'
                              : 'Confirm Student Return'}
                      </Button>
                    </>
                  )}
                </form>
              ) : (
                <div className="rounded-2xl bg-muted/40 px-4 py-4 text-xs text-muted-foreground">
                  Student leave and return registration is available to the <strong className="text-foreground">Principal, Swadr, Staff Secretary</strong>, and each class&apos;s assigned <strong className="text-foreground">Class Usthad</strong> (not subject-only Usthads). Use the <strong className="text-foreground">My Leave</strong> tab above to register your own Usthad leave.
                </div>
              )}

              {/* Swadr-style On Leave & Paired Leave/Return Log right below the form for Class Usthads & Authority Holders */}
              {hasStudentLeaveAuthority ? (
                <div className="flex min-w-0 flex-col gap-5 border-t border-border/40 pt-4">
                  <div className="min-w-0">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Currently On Leave ({leaveScopeOnLeave.length})
                    </h3>
                    {leaveScopeOnLeave.length === 0 ? (
                      <div className="mt-2.5 flex items-center gap-2.5 rounded-2xl bg-emerald-500/12 p-3.5 text-xs text-emerald-700 dark:text-emerald-400">
                        <UserCheck className="size-4 shrink-0" aria-hidden="true" />
                        <span className="min-w-0 break-words">
                          All {filteredLeaveScopeStudents.length} students
                          {hasInstitutionWideLeave
                            ? leaveClassFilter === 'ALL'
                              ? ' across ICS Academy'
                              : ` of Class ${leaveClassFilter}`
                            : ` of Class ${leaveClassFilter !== 'ALL' && leaveAuthorizedClasses.length > 1 ? leaveClassFilter : assignedClassUsthadBatches.join(' & ')}`}{' '}
                          are currently present at the academy.
                        </span>
                      </div>
                    ) : (
                      <ul className="mt-2.5 flex min-w-0 flex-col gap-2.5">
                        {leaveScopeOnLeave.map(({ student: st, activeLeaveEntry, isOfficialHoliday, holidayTitle, holidaySchedule }) => {
                          const rowCooldown =
                            activeLeaveEntry && !isOfficialHoliday
                              ? getLeaveReturnCooldownStatus(activeLeaveEntry)
                              : { blocked: false, remainingMinutes: 0, unlockAtFormatted: '' }
                          return (
                            <li
                              key={`grant-onleave-${st.id}`}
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
                                  {st.admissionNo}
                                  {leaveAuthorizedClasses.length > 1 ? ` · Class ${st.className}` : ''}
                                </p>
                                {isOfficialHoliday ? (
                                  <p className="break-words text-xs text-muted-foreground">
                                    Official Holiday: <span className="font-medium text-foreground">{holidayTitle}</span>
                                    {holidaySchedule ? ` · ${holidaySchedule}` : ''}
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
                                        {' · '}Departed {activeLeaveEntry.dateString} at {activeLeaveEntry.timeString}
                                      </p>
                                      {leaveActor ? (
                                        <p className="break-words text-[11px] font-medium text-muted-foreground">
                                          Leave by: <span className="font-semibold text-foreground">{leaveActor.displayLabel}</span>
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
                        })}
                      </ul>
                    )}
                  </div>

                  {(() => {
                    const pairedCycles = pairLeaveAndReturnCycles(
                      allClassLeaveLogs,
                      (e) => e.studentId,
                    )
                    return (
                      <div className="min-w-0 border-t border-border/40 pt-4">
                        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                            {hasInstitutionWideLeave && leaveClassFilter === 'ALL'
                              ? 'Academy Leave & Return Log'
                              : 'Class Leave & Return Log'}
                          </h3>
                          <span className="shrink-0 font-mono text-xs tabular-nums text-muted-foreground">
                            {pairedCycles.length} {pairedCycles.length === 1 ? 'record' : 'records'}
                          </span>
                        </div>
                        {pairedCycles.length === 0 ? (
                          <p className="rounded-2xl bg-muted/40 p-4 text-center text-xs text-muted-foreground">
                            No leave or return entries logged yet.
                          </p>
                        ) : (
                          <ul className="flex max-h-96 min-w-0 flex-col gap-2.5 overflow-y-auto pr-0.5">
                            {pairedCycles.map((cycle) => {
                              const primary = cycle.departure ?? cycle.returnEntry!
                              const entryStudent = students.find((s) => s.id === primary.studentId)
                              return (
                                <li
                                  key={`grant-log-${cycle.cycleId}`}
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
                                                <span className="font-semibold text-red-700 dark:text-red-400">Leave:</span>{' '}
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
                                                <span className="font-semibold text-emerald-700 dark:text-emerald-400">Return:</span>{' '}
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
                                    onEdit={() =>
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
                                    }
                                    onConfirmDelete={() => {
                                      if (cycle.returnEntry) void handleDeleteLeaveLog(cycle.returnEntry)
                                      if (cycle.departure) void handleDeleteLeaveLog(cycle.departure)
                                    }}
                                  />
                                </li>
                              )
                            })}
                          </ul>
                        )}
                      </div>
                    )
                  })()}
                </div>
              ) : null}
            </div>
            )
          })()}

          {/* TAB 2: STUDENT LEAVE PERMISSION REQUESTS */}
          {leaveSubTab === 'permissions' && (
            <div className="min-w-0">
              {hasStudentLeaveAuthority ? (
                <LeavePermissionControls
                  eligibleStudents={leaveAuthorizedStudents}
                  actorId={baseUsthad.staffId}
                  actorName={baseUsthad.name}
                  actorRole={liveBaseUsthad.isPrincipalRole ? 'principal' : 'usthad'}
                  classFilterOptions={leaveAuthorizedClasses.length > 1 ? leaveAuthorizedClasses : undefined}
                />
              ) : (
                <div className="rounded-2xl bg-muted/40 px-4 py-4 text-xs text-muted-foreground">
                  Student leave permission approvals are available to the <strong className="text-foreground">Principal, Swadr, Staff Secretary</strong>, and each class&apos;s assigned <strong className="text-foreground">Class Usthad</strong> (not subject-only Usthads).
                </div>
              )}
            </div>
          )}

          {/* TAB 3: CURRENTLY ON LEAVE STUDENTS & LEAVE LOG */}
          {leaveSubTab === 'on-leave' && (
            !hasStudentLeaveAuthority ? (
              <div className="rounded-2xl bg-muted/40 px-4 py-4 text-xs text-muted-foreground">
                Student leave logs are available to the <strong className="text-foreground">Principal, Swadr, Staff Secretary</strong>, and each class&apos;s assigned <strong className="text-foreground">Class Usthad</strong>. Use the <strong className="text-foreground">My Leave</strong> tab for your own leave records.
              </div>
            ) : (
            <div className="flex min-w-0 flex-col gap-5">
              <div className="min-w-0">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  On Leave ({leaveScopeOnLeave.length})
                </h3>
                {leaveScopeOnLeave.length === 0 ? (
                  <div className="mt-2.5 flex items-center gap-2.5 rounded-2xl bg-emerald-500/12 p-4 text-xs text-emerald-700 dark:text-emerald-400">
                    <UserCheck className="size-4 shrink-0" aria-hidden="true" />
                    <span className="min-w-0 break-words">
                      All {filteredLeaveScopeStudents.length} students
                      {hasInstitutionWideLeave
                        ? leaveClassFilter === 'ALL'
                          ? ' across ICS Academy'
                          : ` of Class ${leaveClassFilter}`
                        : ` of ${usthad.fullClassLabel}`}{' '}
                      are currently present at the academy.
                    </span>
                  </div>
                ) : (
                  <ul className="mt-2.5 flex min-w-0 flex-col gap-2.5">
                    {leaveScopeOnLeave.map(({ student: st, activeLeaveEntry, isOfficialHoliday, holidayTitle, holidaySchedule }) => {
                      const rowCooldown =
                        activeLeaveEntry && !isOfficialHoliday
                          ? getLeaveReturnCooldownStatus(activeLeaveEntry)
                          : { blocked: false, remainingMinutes: 0, unlockAtFormatted: '' }
                      return (
                        <li
                          key={st.id}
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
                              {st.admissionNo}
                              {hasInstitutionWideLeave ? ` · Class ${st.className}` : ''}
                            </p>
                            {isOfficialHoliday ? (
                              <p className="break-words text-xs text-muted-foreground">
                                Official Holiday: <span className="font-medium text-foreground">{holidayTitle}</span>
                                {holidaySchedule ? ` · ${holidaySchedule}` : ''}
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
                                    {' · '}Departed {activeLeaveEntry.dateString} at {activeLeaveEntry.timeString}
                                  </p>
                                  {leaveActor ? (
                                    <p className="break-words text-[11px] font-medium text-muted-foreground">
                                      Leave by: <span className="font-semibold text-foreground">{leaveActor.displayLabel}</span>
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
                            ) : hasStudentLeaveAuthority ? (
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
                            ) : null}
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </div>

                {(() => {
                  const pairedStudentCycles = pairLeaveAndReturnCycles(
                    allClassLeaveLogs,
                    (e) => e.studentId,
                  )
                  return (
                    <div className="min-w-0 border-t border-border/40 pt-4">
                      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                          {hasInstitutionWideLeave && leaveClassFilter === 'ALL'
                            ? 'Academy Leave & Return Log'
                            : 'Class Leave & Return Log'}
                        </h3>
                        <span className="shrink-0 font-mono text-xs tabular-nums text-muted-foreground">
                          {pairedStudentCycles.length} {pairedStudentCycles.length === 1 ? 'record' : 'records'}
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
                                key={cycle.cycleId}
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
                                              <span className="font-semibold text-red-700 dark:text-red-400">Leave:</span>{' '}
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
                                              <span className="font-semibold text-emerald-700 dark:text-emerald-400">Return:</span>{' '}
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
                                {hasStudentLeaveAuthority ? (
                                  <DeleteActionMenu
                                    ariaLabel="Options for leave record"
                                    onEdit={() =>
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
                                    }
                                    onConfirmDelete={() => {
                                      if (cycle.returnEntry) void handleDeleteLeaveLog(cycle.returnEntry)
                                      if (cycle.departure) void handleDeleteLeaveLog(cycle.departure)
                                    }}
                                  />
                                ) : null}
                              </li>
                            )
                          })}
                        </ul>
                      )}
                    </div>
                  )
                })()}
              </div>
            )
          )}

          {/* TAB 4: USTHAD SELF-LEAVE & FACULTY LEAVE HUB (Principal, Swadr & Staff Secretary manage ALL Usthads) */}
          {leaveSubTab === 'my-leave' && (() => {
            const myDateStr = `${myLeaveDate.day} ${myLeaveDate.month} ${myLeaveDate.year}`
            const myTimeStr = `${myLeaveTime.hour}:${myLeaveTime.minute} ${myLeaveTime.period}`
            const isMySelectedFuture = isLeaveDateTimeInFuture(myDateStr, myTimeStr)
            const myFormReturnMs = parseLeaveDateTimeToMs(myDateStr, myTimeStr) ?? Date.now()
            const myFormReturnCooldown =
              myLeaveActionType === 'return' &&
              targetFormUsthadActiveLeave &&
              !targetFormUsthadActiveLeave.isHolidayAuto
                ? getLeaveReturnCooldownStatus(
                    {
                      dateString: targetFormUsthadActiveLeave.sinceDate,
                      timeString: targetFormUsthadActiveLeave.sinceTime,
                      createdAtMs: targetFormUsthadActiveLeave.createdAtMs,
                    },
                    myFormReturnMs,
                  )
                : { blocked: false, remainingMinutes: 0, unlockAtFormatted: '' }
            const isUsthadOnLeaveNow = Boolean(myActiveUsthadLeaveToday || myHolidayStatus.isOnHolidayLeave)
            const canViewAllStaffLeaves = canManageAllUsthadLeaves
            const targetFormUsthadHoliday = isManagingOtherUsthad
              ? getUsthadOfficialHolidayStatus(effectiveMyLeaveTarget, undefined, customNotices, clockTick)
              : myHolidayStatus
            const selfCanonicalId = getCanonicalUsthadId(liveBaseUsthad.id)
            const visibleUsthadLeaveLogEntries = canViewAllStaffLeaves
              ? allUsthadLeaveEntries
              : usthadLeaveEntries
            const pairedUsthadCycles = pairLeaveAndReturnCycles(
              visibleUsthadLeaveLogEntries,
              (e) => getCanonicalUsthadId(e.usthadId),
            )

            return (
            <div className="flex min-w-0 flex-col gap-5">
              {/* My Campus Time vs Leave Time Summary */}
              <div className="grid grid-cols-3 gap-2.5">
                <div className="rounded-2xl bg-muted/45 p-3">
                  <p className="text-[11px] font-medium text-muted-foreground">In Campus</p>
                  <p className="mt-1 font-display text-base font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                    {myTimeStats.inCampusLabel}
                  </p>
                  <p className="mt-0.5 font-mono text-[10px] text-muted-foreground tabular-nums">
                    {myTimeStats.inCampusPercent}% this month
                  </p>
                </div>
                <div className="rounded-2xl bg-muted/45 p-3">
                  <p className="text-[11px] font-medium text-muted-foreground">Leave Time</p>
                  <p className="mt-1 font-display text-base font-bold tabular-nums text-foreground">
                    {myTimeStats.leaveLabel}
                  </p>
                  <p className="mt-0.5 font-mono text-[10px] text-muted-foreground tabular-nums">
                    {myTimeStats.leavePercent}% this month
                  </p>
                </div>
                <div className="rounded-2xl bg-muted/45 p-3">
                  <p className="text-[11px] font-medium text-muted-foreground">Leaves</p>
                  <p className="mt-1 font-display text-base font-bold tabular-nums text-[#0077CC] dark:text-[#38BDF8]">
                    {myTimeStats.leaveCount}
                  </p>
                  <p className="mt-0.5 text-[10px] text-muted-foreground">
                    {myTimeStats.monthLabel}
                  </p>
                </div>
              </div>

              {/* Mandatory Usthad Leave Policy Notice */}
              <div className="rounded-2xl bg-muted/45 p-3.5 text-xs leading-relaxed text-foreground ring-1 ring-inset ring-border/60">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold">{myWeekendExemption.shortBadge}</span>
                  <span
                    className={cn(
                      'rounded-full px-2.5 py-0.5 text-[10px] font-bold',
                      isUsthadOnLeaveNow
                        ? 'bg-red-600 text-white'
                        : 'bg-emerald-600 text-white',
                    )}
                  >
                    {isUsthadOnLeaveNow ? 'On Leave' : 'In Academy'}
                  </span>
                </div>
                <p className="mt-1.5 text-muted-foreground dark:text-foreground/80">
                  {myWeekendExemption.scheduleNote}
                </p>
                {myHolidayStatus.closedClasses.length > 0 && myHolidayStatus.openClasses.length > 0 ? (
                  <p className="mt-1.5 rounded-xl bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-medium text-amber-800 dark:text-amber-300">
                    Open-Days notice covers {myHolidayStatus.closedClasses.join(', ')}; you remain In Academy for {myHolidayStatus.openClasses.join(', ')}.
                  </p>
                ) : null}
              </div>

              {/* Official Holiday Auto On Leave Banner */}
              {myHolidayStatus.isOnHolidayLeave && (
                <div className="rounded-2xl bg-red-500/10 p-4 text-xs ring-1 ring-inset ring-red-500/25">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center rounded-full bg-red-600 px-2.5 py-0.5 text-[10px] font-bold text-white">
                      On Leave
                    </span>
                    <span className="font-semibold text-foreground">
                      Official Holiday Leave ({myHolidayStatus.notice?.title || 'Academy Leave'})
                    </span>
                  </div>
                  <p className="mt-1.5 leading-relaxed text-muted-foreground">
                    Your scheduled classes ({myHolidayStatus.closedClasses.join(', ')}) are within an Open-Days official holiday window. You automatically revert to <strong className="text-foreground">In Academy</strong> after return time unless marked On Leave in Usthad Return Roll-Call.
                  </p>
                </div>
              )}

              {/* Active Manual Usthad Leave Banner — Safely Scrolls to Date/Time Return Form */}
              {myActiveUsthadLeaveToday && !myActiveUsthadLeaveToday.isHolidayAuto && (
                <div className="flex flex-col justify-between gap-3 rounded-2xl bg-muted/45 p-4 ring-1 ring-inset ring-border/60 sm:flex-row sm:items-center">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center rounded-full bg-red-600 px-2.5 py-0.5 text-[10px] font-bold text-white">
                        On Leave
                      </span>
                      <p className="text-sm font-bold text-foreground">
                        Registered On Leave
                      </p>
                    </div>
                    <p className="break-words text-xs text-muted-foreground">
                      Reason: <strong className="text-foreground">{myActiveUsthadLeaveToday.reason}</strong> · Departed{' '}
                      {myActiveUsthadLeaveToday.sinceDate} at {myActiveUsthadLeaveToday.sinceTime}
                      {myActiveUsthadLeaveToday.details &&
                      myActiveUsthadLeaveToday.details !== myActiveUsthadLeaveToday.reason
                        ? ` (${myActiveUsthadLeaveToday.details})`
                        : ''}
                      . Scheduled classes are automatically marked <strong className="text-foreground">Not Held</strong> until you return.
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    disabled={myReturnCooldown.blocked}
                    onClick={() => openSafeUsthadReturnForm(liveBaseUsthad.id)}
                    className="h-9 w-full shrink-0 rounded-full bg-emerald-600 px-4 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50 sm:w-auto"
                  >
                    <LogIn className="mr-1.5 size-3.5" aria-hidden="true" />
                    {myReturnCooldown.blocked
                      ? `Unlocks in ${myReturnCooldown.remainingMinutes} min`
                      : 'Mark Returned to Academy'}
                  </Button>
                </div>
              )}

              {canManageAllUsthadLeaves ? (
                <OpenDaysUsthadReturnRollCallCard
                  actorId={baseUsthad.staffId}
                  actorName={baseUsthad.name}
                  actorRole={myLeaveAuthorityRoleLabel}
                  customNotices={customNotices}
                  onApplied={() => refreshUsthadLeaves()}
                />
              ) : null}

              {/* Usthad Leave / Return Registration Form (Full Faculty Access for Principal, Swadr & Staff Secretary) */}
              {(canManageAllUsthadLeaves || !myHolidayStatus.isOnHolidayLeave) && (
                <form
                  id="my-usthad-leave-form"
                  onSubmit={handleSubmitMyUsthadLeave}
                  className="flex min-w-0 flex-col gap-4 rounded-2xl bg-muted/40 p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-foreground">
                        {canManageAllUsthadLeaves
                          ? 'Record Usthad Leave / Return'
                          : 'Register My Leave / Campus Return'}
                      </h3>
                      {canManageAllUsthadLeaves ? (
                        <p className="mt-0.5 text-[11px] text-muted-foreground">
                          Register leave or return for yourself or any Usthad (excludes Manager). Syncs live to their dashboard &amp; Firebase.
                        </p>
                      ) : null}
                    </div>
                    {canManageAllUsthadLeaves && selectedFacultyUsthad ? (
                      targetFormUsthadHoliday.isOnHolidayLeave ? (
                        <span className="inline-flex items-center rounded-full bg-red-600 px-2.5 py-0.5 text-[10px] font-bold text-white">
                          On Leave · Official Holiday
                        </span>
                      ) : isTargetFormUsthadOnManualLeave ? (
                        <span className="inline-flex items-center rounded-full bg-red-600 px-2.5 py-0.5 text-[10px] font-bold text-white">
                          Currently On Leave
                        </span>
                      ) : null
                    ) : null}
                  </div>

                  {canManageAllUsthadLeaves ? (
                    <div className="flex min-w-0 flex-col gap-1.5">
                      <Label htmlFor="usthad-hub-faculty-select" className="text-xs">
                        Usthad (All Faculty · {eligibleFacultyUsthads.length})
                      </Label>
                      <ThemeSelect
                        id="usthad-hub-faculty-select"
                        value={effectiveMyLeaveTargetCanonicalId}
                        onChange={(e) => {
                          const raw = e.target.value
                          if (!raw) {
                            setMyLeaveTargetUsthadId('')
                            return
                          }
                          const nextId = getCanonicalUsthadId(raw)
                          setMyLeaveTargetUsthadId(nextId)
                          const nextActive = activeOnLeaveUsthadsMap[nextId]
                          setMyLeaveActionType(
                            nextActive && !nextActive.isHolidayAuto ? 'return' : 'application',
                          )
                        }}
                        className={fieldClassName}
                      >
                        <option value="">— Select an Usthad —</option>
                        {eligibleFacultyUsthads.map((u) => {
                          const cid = getCanonicalUsthadId(u.id)
                          const isSelfOption = cid === selfCanonicalId
                          const isOut = Boolean(activeOnLeaveUsthadsMap[cid])
                          const clsLabel =
                            u.teachingBatches && u.teachingBatches.length > 0
                              ? u.teachingBatches.join(', ')
                              : u.className || 'Faculty'
                          return (
                            <option key={cid} value={cid}>
                              {u.name}
                              {isSelfOption ? ' (You)' : ''} ({u.staffId} · {clsLabel}
                              {isOut ? ' · On Leave' : ''})
                            </option>
                          )
                        })}
                      </ThemeSelect>
                    </div>
                  ) : null}

                  {myLeaveToast ? (
                    <p
                      role="status"
                      className="flex items-center gap-2 rounded-xl bg-emerald-500/15 px-3 py-2 text-xs font-medium text-emerald-700 dark:text-emerald-400"
                    >
                      <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
                      <span className="min-w-0 break-words">{myLeaveToast}</span>
                    </p>
                  ) : null}

                  {canManageAllUsthadLeaves && !selectedFacultyUsthad ? (
                    <div className="rounded-2xl bg-card/70 px-3.5 py-3 text-xs text-muted-foreground ring-1 ring-inset ring-border/50">
                      Select an Usthad from the dropdown above to open Leave / Return options.
                    </div>
                  ) : (
                    <>
                      {canManageAllUsthadLeaves ? (
                        <div className="flex min-w-0 flex-col gap-1.5">
                          <Label htmlFor="usthad-hub-faculty-action" className="text-xs">
                            Action
                          </Label>
                          <ThemeSelect
                            id="usthad-hub-faculty-action"
                            value={myLeaveActionType}
                            onChange={(e) =>
                              setMyLeaveActionType(e.target.value as 'application' | 'return')
                            }
                            className={fieldClassName}
                          >
                            <option value="application">Register Usthad Leave Outpass</option>
                            <option value="return">Mark Usthad Returned to Academy</option>
                          </ThemeSelect>
                        </div>
                      ) : (
                        <div className="grid grid-cols-2 gap-1.5 rounded-full bg-popover p-1">
                          <button
                            type="button"
                            onClick={() => setMyLeaveActionType('application')}
                            className={cn(
                              'flex h-9 items-center justify-center gap-1.5 rounded-full text-xs font-semibold transition-all active:scale-[0.98]',
                              myLeaveActionType === 'application'
                                ? 'bg-[#0095F6] text-white'
                                : 'text-muted-foreground hover:text-foreground',
                            )}
                          >
                            <LogOut className="size-3.5" aria-hidden="true" />
                            Register Leave
                          </button>
                          <button
                            type="button"
                            onClick={() => setMyLeaveActionType('return')}
                            className={cn(
                              'flex h-9 items-center justify-center gap-1.5 rounded-full text-xs font-semibold transition-all active:scale-[0.98]',
                              myLeaveActionType === 'return'
                                ? 'bg-emerald-600 text-white'
                                : 'text-muted-foreground hover:text-foreground',
                            )}
                          >
                            <LogIn className="size-3.5" aria-hidden="true" />
                            Register Return
                          </button>
                        </div>
                      )}

                      {targetFormUsthadHoliday.isOnHolidayLeave && !isTargetFormUsthadOnManualLeave ? (
                        <div className="rounded-2xl bg-amber-500/12 p-3.5 text-xs text-foreground ring-1 ring-inset ring-amber-500/25">
                          <p className="font-semibold text-amber-800 dark:text-amber-300">
                            Official Holiday Active — All Assigned Classes Closed
                          </p>
                          <p className="mt-1 text-muted-foreground">
                            {effectiveMyLeaveTarget.name}&apos;s scheduled classes are currently on Official Holiday (
                            {targetFormUsthadHoliday.notice?.title || 'Academy Holiday'}).
                          </p>
                        </div>
                      ) : (
                        <>
                          <div className="grid min-w-0 gap-3 sm:grid-cols-2">
                            <DateSelectGroup
                              idPrefix="my-usthad-leave-date"
                              label={myLeaveActionType === 'application' ? 'Departure date' : 'Return date'}
                              value={myLeaveDate}
                              disallowFuture
                              onChange={(nextDate) => {
                                setIsManualMyLeaveDateTime(true)
                                setMyLeaveDate(nextDate)
                              }}
                            />
                            <TimeSelectGroup
                              idPrefix="my-usthad-leave-time"
                              label={myLeaveActionType === 'application' ? 'Departure time' : 'Return time'}
                              value={myLeaveTime}
                              selectedDate={myLeaveDate}
                              disallowFuture
                              isManual={isManualMyLeaveDateTime}
                              onResetToLive={() => {
                                setIsManualMyLeaveDateTime(false)
                                const live = getCurrentDateTime()
                                setMyLeaveDate(live.date)
                                setMyLeaveTime(live.time)
                              }}
                              onChange={(nextTime) => {
                                setIsManualMyLeaveDateTime(true)
                                setMyLeaveTime(nextTime)
                              }}
                            />
                          </div>

                          {isMySelectedFuture ? (
                            <p className="rounded-xl bg-amber-500/12 px-3 py-2 text-xs font-medium text-amber-800 dark:text-amber-300">
                              Future date or time is not allowed. Select current time or earlier.
                            </p>
                          ) : null}

                          {myFormReturnCooldown.blocked ? (
                            <p className="rounded-xl bg-amber-500/12 px-3 py-2 text-xs font-medium text-amber-800 dark:text-amber-300">
                              Return unlocks 1 hour after leave departure — wait <strong>{myFormReturnCooldown.remainingMinutes} min</strong> (after {myFormReturnCooldown.unlockAtFormatted}).
                            </p>
                          ) : null}

                          {myLeaveActionType === 'application' ? (
                            <>
                              <div className="flex min-w-0 flex-col gap-2">
                                <Label className="text-xs">Select Leave Reason (Choose 1)</Label>
                                <div role="radiogroup" className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                                  {[...USTHAD_LEAVE_REASONS, LEAVE_OTHER_OPTION].map((r) => {
                                    const isSelected = myLeaveReason === r
                                    return (
                                      <button
                                        key={r}
                                        type="button"
                                        role="radio"
                                        aria-checked={isSelected}
                                        onClick={() => {
                                          setMyLeaveReason(r)
                                          if (r !== LEAVE_OTHER_OPTION) setMyLeaveOtherReason('')
                                        }}
                                        className={cn(
                                          'flex min-w-0 items-center justify-start gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs font-medium transition-all active:scale-[0.99]',
                                          isSelected
                                            ? 'bg-[#0095F6]/15 font-semibold text-[#0077CC] ring-1 ring-[#0095F6]/35 dark:text-[#38BDF8]'
                                            : 'bg-popover text-muted-foreground hover:text-foreground',
                                        )}
                                      >
                                        <span
                                          className={cn(
                                            'flex size-4 shrink-0 items-center justify-center rounded-full border',
                                            isSelected
                                              ? 'border-[#0095F6] bg-[#0095F6] text-white'
                                              : 'border-muted-foreground/40 bg-background',
                                          )}
                                        >
                                          {isSelected ? <Check className="size-2.5" aria-hidden="true" /> : null}
                                        </span>
                                        <span className="min-w-0 break-words">{r}</span>
                                      </button>
                                    )
                                  })}
                                </div>
                              </div>

                              {myLeaveReason === LEAVE_OTHER_OPTION ? (
                                <div className="flex min-w-0 flex-col gap-1.5 animate-in fade-in-0 slide-in-from-top-1 duration-200">
                                  <Label htmlFor="my-usthad-leave-other" className="text-xs">
                                    Type Specific Leave Reason
                                  </Label>
                                  <input
                                    id="my-usthad-leave-other"
                                    type="text"
                                    required
                                    autoFocus
                                    value={myLeaveOtherReason}
                                    onChange={(e) => setMyLeaveOtherReason(e.target.value)}
                                    placeholder="Enter specific reason for leave..."
                                    className={fieldClassName}
                                  />
                                </div>
                              ) : null}
                            </>
                          ) : null}

                          <Button
                            type="submit"
                            disabled={
                              isMySelectedFuture ||
                              myFormReturnCooldown.blocked ||
                              (myLeaveActionType === 'application' && isTargetFormUsthadOnManualLeave) ||
                              (myLeaveActionType === 'return' && !isTargetFormUsthadOnManualLeave) ||
                              (myLeaveActionType === 'application' &&
                                myLeaveReason === LEAVE_OTHER_OPTION &&
                                !myLeaveOtherReason.trim())
                            }
                            className={cn(
                              'h-10 w-full rounded-full text-xs font-semibold disabled:opacity-50',
                              myLeaveActionType === 'application'
                                ? 'bg-[#0095F6] text-white hover:bg-[#0077CC]'
                                : 'bg-emerald-600 text-white hover:bg-emerald-700',
                            )}
                          >
                            {myFormReturnCooldown.blocked
                              ? `Return Unlocks in ${myFormReturnCooldown.remainingMinutes} min`
                              : myLeaveActionType === 'application'
                                ? isTargetFormUsthadOnManualLeave
                                  ? isManagingOtherUsthad
                                    ? 'Usthad Already On Leave ✓'
                                    : 'Currently On Leave — Mark Return First'
                                  : isManagingOtherUsthad
                                    ? `Register Leave for ${effectiveMyLeaveTarget.shortName}`
                                    : 'Submit My Leave (Auto-Mark Classes Not Held)'
                                : !isTargetFormUsthadOnManualLeave
                                  ? 'Already At Academy ✓'
                                  : isManagingOtherUsthad
                                    ? `Confirm Return for ${effectiveMyLeaveTarget.shortName}`
                                    : 'Confirm My Return to Academy'}
                          </Button>
                        </>
                      )}
                    </>
                  )}
                </form>
              )}

              {/* Academy Usthads Currently On Leave — Principal, Swadr & Staff Secretary */}
              {canViewAllStaffLeaves && (
                <div className="min-w-0 border-t border-border/40 pt-4">
                  <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Usthads Currently On Leave ({allActiveOnLeaveUsthads.length})
                  </h4>
                  {allActiveOnLeaveUsthads.length === 0 ? (
                    <div className="flex items-center gap-2.5 rounded-2xl bg-emerald-500/12 p-3.5 text-xs text-emerald-700 dark:text-emerald-400">
                      <UserCheck className="size-4 shrink-0" aria-hidden="true" />
                      <span>All faculty Usthads are currently present at the academy.</span>
                    </div>
                  ) : (
                    <ul className="flex min-w-0 flex-col gap-2.5">
                      {allActiveOnLeaveUsthads.map((info) => {
                        const infoCooldown = !info.isHolidayAuto
                          ? getLeaveReturnCooldownStatus({
                              dateString: info.sinceDate,
                              timeString: info.sinceTime,
                              createdAtMs: info.createdAtMs,
                            })
                          : { blocked: false, remainingMinutes: 0, unlockAtFormatted: '' }
                        return (
                          <li
                            key={info.usthadId}
                            className="flex min-w-0 shrink-0 flex-col justify-between gap-2.5 rounded-2xl bg-muted/45 p-3.5 ring-1 ring-inset ring-border/60 sm:flex-row sm:items-center"
                          >
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="break-words text-sm font-bold text-foreground">
                                  {info.usthadName}
                                </p>
                                <span className="inline-flex shrink-0 items-center rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-bold text-white">
                                  On Leave
                                </span>
                              </div>
                              <p className="font-mono text-[11px] text-muted-foreground">
                                {info.staffId}
                              </p>
                              <p className="break-words text-xs text-muted-foreground">
                                {getCleanLeaveReason(info.reason) || info.reason} · Since {info.sinceDate} at {info.sinceTime}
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
                                disabled={infoCooldown.blocked}
                                onClick={() => openSafeUsthadReturnForm(info.usthadId)}
                                className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-full bg-[#0095F6] px-3.5 text-xs font-semibold text-white transition-all hover:bg-[#0077CC] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto sm:shrink-0"
                              >
                                <LogIn className="size-3.5" aria-hidden="true" />
                                {infoCooldown.blocked
                                  ? `Unlocks in ${infoCooldown.remainingMinutes}m`
                                  : 'Mark Returned'}
                              </button>
                            )}
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </div>
              )}

              {/* Unified Paired Usthad Leave & Return Log (Principal, Swadr & Staff Secretary see all staff; others see ONLY their own) */}
              <div className="min-w-0 border-t border-border/40 pt-4">
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {canViewAllStaffLeaves ? 'Faculty Leave & Return Log' : 'My Leave & Return Log'}
                  </h4>
                  <span className="font-mono text-xs tabular-nums text-muted-foreground">
                    {pairedUsthadCycles.length} {pairedUsthadCycles.length === 1 ? 'record' : 'records'}
                  </span>
                </div>
                {pairedUsthadCycles.length === 0 ? (
                  <p className="rounded-2xl bg-muted/40 p-4 text-center text-xs text-muted-foreground">
                    No Usthad leave entries recorded yet.
                  </p>
                ) : (
                  <ul className="flex max-h-80 min-w-0 flex-col gap-2.5 overflow-y-auto pr-0.5">
                    {pairedUsthadCycles.map((cycle) => {
                      const primary = cycle.departure ?? cycle.returnEntry!
                      return (
                        <li
                          key={cycle.cycleId}
                          className="flex min-w-0 shrink-0 items-start justify-between gap-2.5 rounded-2xl bg-muted/45 px-3.5 py-3 text-xs"
                        >
                          <div className="min-w-0 flex-1 space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="break-words text-sm font-semibold leading-snug text-foreground">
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
                            <p className="font-mono text-[11px] text-muted-foreground">
                              {primary.staffId}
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
                                        <span className="font-semibold text-red-700 dark:text-red-400">Leave:</span>{' '}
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
                                        <span className="font-semibold text-emerald-700 dark:text-emerald-400">Return:</span>{' '}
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
                            ariaLabel="Options for Usthad leave record"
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
                              if (cycle.returnEntry) handleDeleteMyUsthadLeaveEntry(cycle.returnEntry)
                              if (cycle.departure) handleDeleteMyUsthadLeaveEntry(cycle.departure)
                            }}
                          />
                        </li>
                      )
                    })}
                  </ul>
                )}
              </div>
            </div>
            )
          })()}
        </Panel>
        </div>

        {/* 4. NOTICE BOARD — PUBLISH & MANAGE ANNOUNCEMENTS */}
        <div className={cn(mobileTab === 'notices' ? 'block' : 'hidden lg:block')}>
        <Panel
          id="usthad-notices"
          eyebrow="Notices"
          title="Notice Board"
          icon={Megaphone}
          action={
            <span className="text-xs font-medium tabular-nums text-muted-foreground">
              {allNoticesCombined.length} notices
            </span>
          }
        >
          <div className="grid gap-6 xl:grid-cols-12">
            {/* Publish New Notice Form */}
            <form
              onSubmit={handlePublishNotice}
              className="flex flex-col gap-4 rounded-2xl bg-muted/40 p-4 xl:col-span-5"
            >
              <h3 className="text-sm font-semibold text-foreground">
                New Notice
              </h3>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="notice-title-input" className="text-xs">
                  Title *
                </Label>
                <input
                  id="notice-title-input"
                  type="text"
                  required
                  value={noticeTitle}
                  onChange={(e) => setNoticeTitle(e.target.value)}
                  placeholder="e.g. Special Fiqh Mudhakarah Session Tonight"
                  className={fieldClassName}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="notice-category-select" className="text-xs">
                    Category
                  </Label>
                  <ThemeSelect
                    id="notice-category-select"
                    value={noticeCategory}
                    onChange={(e) => setNoticeCategory(e.target.value as Notice['category'])}
                    className={fieldClassName}
                  >
                    <option value="Academic">Academic</option>
                    <option value="Exam">Exam</option>
                    <option value="Event">Event</option>
                    <option value="Hostel">Hostel</option>
                  </ThemeSelect>
                </div>

                <div className="flex flex-col justify-end">
                  <label className="flex h-11 cursor-pointer items-center gap-2 rounded-xl bg-popover px-3 text-xs font-medium text-foreground">
                    <input
                      type="checkbox"
                      checked={noticePinned}
                      onChange={(e) => setNoticePinned(e.target.checked)}
                      className="size-4 accent-[#0095F6]"
                    />
                    <span>Pin to top</span>
                  </label>
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="notice-body-input" className="text-xs">
                  Announcement Details *
                </Label>
                <textarea
                  id="notice-body-input"
                  rows={3}
                  required
                  value={noticeBody}
                  onChange={(e) => setNoticeBody(e.target.value)}
                  placeholder="Write the announcement details for students..."
                  className={cn(fieldClassName, 'h-auto min-h-24 resize-y py-2.5 leading-relaxed')}
                />
              </div>

              {/* Target Classes Selector */}
              <div className="flex flex-col gap-2.5 rounded-2xl bg-[#0095F6]/[0.08] p-3">
                <div className="flex flex-col gap-0.5">
                  <Label className="text-xs font-bold text-foreground">
                    Target Classes
                  </Label>
                  <p className="text-[11px] text-muted-foreground">
                    Select whether this notice or holiday applies to all 11 classes or only selected classes.
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {(
                    [
                      {
                        id: 'all',
                        label: 'All 11 Classes',
                      },
                      {
                        id: 'my-class',
                        label: `My Class Only (${usthad.className})`,
                      },
                      {
                        id: 'bs-degree',
                        label: 'BS Degree Classes (BS 5 – BS 1)',
                      },
                      {
                        id: 'high-school',
                        label: 'High School Classes (HS 2A – 8th)',
                      },
                      {
                        id: 'custom',
                        label: 'Select Specific Classes',
                      },
                    ] as const
                  ).map((opt) => {
                    const active = noticeTargetScope === opt.id
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setNoticeTargetScope(opt.id)}
                        className={cn(
                          'flex items-center justify-start gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-semibold transition-all active:scale-[0.98]',
                          opt.id === 'custom' && 'sm:col-span-2',
                          active
                            ? 'bg-[#0095F6]/20 text-foreground'
                            : 'bg-popover text-muted-foreground hover:text-foreground',
                        )}
                      >
                        <span
                          className={cn(
                            'flex size-4 shrink-0 items-center justify-center rounded-full',
                            active ? 'bg-[#0095F6] text-white' : 'bg-muted text-transparent',
                          )}
                        >
                          {active ? <Check className="size-2.5 stroke-[3]" /> : null}
                        </span>
                        <span className="truncate">{opt.label}</span>
                      </button>
                    )
                  })}
                </div>

                {noticeTargetScope === 'custom' ? (
                  <div className="mt-1 flex flex-col gap-2 rounded-xl bg-popover p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-foreground">
                        Select Classes ({noticeCustomBatches.length} selected):
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setNoticeCustomBatches([...ALL_ACADEMY_CLASS_NAMES])}
                          className="text-[10px] font-semibold text-[#0077CC] hover:underline dark:text-[#0095F6]"
                        >
                          Select All
                        </button>
                        <span className="text-muted-foreground">·</span>
                        <button
                          type="button"
                          onClick={() => setNoticeCustomBatches([usthad.className])}
                          className="text-[10px] font-semibold text-muted-foreground hover:text-foreground"
                        >
                          Reset
                        </button>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {ALL_ACADEMY_CLASS_NAMES.map((cls) => {
                        const checked = noticeCustomBatches.includes(cls)
                        return (
                          <button
                            key={cls}
                            type="button"
                            onClick={() => toggleNoticeCustomBatch(cls)}
                            className={cn(
                              'inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-all active:scale-[0.97]',
                              checked
                                ? 'bg-[#0095F6] text-white'
                                : 'bg-muted/70 text-muted-foreground hover:text-foreground',
                            )}
                          >
                            {checked ? <Check className="size-3" /> : null}
                            <span>{cls}</span>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                ) : null}
              </div>

              {/* Official Academy Holiday Schedule & Open/Working Days Deduction Toggle */}
              <div className="flex flex-col gap-3 rounded-2xl bg-[#0095F6]/[0.08] p-3">
                <label className="flex cursor-pointer items-center justify-between gap-2 text-xs font-semibold text-foreground">
                  <span>
                    Official Leave / Holiday Mode (Open Days or Working Days)
                  </span>
                  <input
                    type="checkbox"
                    checked={isHolidayNotice}
                    onChange={(e) => {
                      const checked = e.target.checked
                      setIsHolidayNotice(checked)
                      if (checked && !noticeTitle) {
                        setNoticeTitle(
                          'Official Monthly Second-Saturday Holiday — Departure & Return Schedule',
                        )
                        setNoticeBody(
                          'Official academy holiday is declared as per the schedule below. Periods inside this schedule are automatically locked as Official Leave.',
                        )
                      }
                    }}
                    className="size-4 accent-[#0095F6]"
                  />
                </label>

                {isHolidayNotice ? (
                  <div className="grid gap-2.5 border-t border-border/40 pt-2.5 sm:grid-cols-2">
                    {/* Open Days vs Working Days Only Toggle */}
                    <div className="flex flex-col gap-1.5 sm:col-span-2">
                      <span className="text-[11px] font-bold text-foreground">
                        Deduction Mode (Open Days vs Working Days)
                      </span>
                      <div className="grid gap-2 sm:grid-cols-2">
                        <button
                          type="button"
                          onClick={() => {
                            setHolidayDeductionScope('open-days')
                            if (
                              holidayType === 'program-leave' ||
                              holidayType === 'study-leave' ||
                              holidayType === 'class-leave'
                            ) {
                              setHolidayType('monthly-second-saturday')
                            }
                            setHolidayDaysDeducted(
                              String(
                                calculateHolidaySpanDays(
                                  holidayDepartureDate,
                                  holidayDepartureTime,
                                  holidayReturnDate,
                                  holidayReturnTime,
                                  'open-days',
                                ),
                              ),
                            )
                          }}
                          className={cn(
                            'flex flex-col items-start gap-0.5 rounded-xl border px-3 py-2 text-left transition-all',
                            holidayDeductionScope === 'open-days'
                              ? 'border-[#0095F6] bg-[#0095F6]/15 text-foreground'
                              : 'border-border/60 bg-popover text-muted-foreground hover:text-foreground',
                          )}
                        >
                          <span className="text-[11px] font-bold">
                            Campus Holiday (Deduct Open Days)
                          </span>
                          <span className="text-[10px] leading-snug text-muted-foreground">
                            Students depart campus (2nd Sat, Eid, Vacation). Deducts Open Days & locks periods as Official Leave.
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setHolidayDeductionScope('working-days')
                            if (
                              holidayType !== 'program-leave' &&
                              holidayType !== 'study-leave' &&
                              holidayType !== 'class-leave'
                            ) {
                              setHolidayType('program-leave')
                            }
                            setHolidayDaysDeducted(
                              String(
                                calculateHolidaySpanDays(
                                  holidayDepartureDate,
                                  holidayDepartureTime,
                                  holidayReturnDate,
                                  holidayReturnTime,
                                  'working-days',
                                ),
                              ),
                            )
                          }}
                          className={cn(
                            'flex flex-col items-start gap-0.5 rounded-xl border px-3 py-2 text-left transition-all',
                            holidayDeductionScope === 'working-days'
                              ? 'border-amber-500 bg-amber-500/15 text-foreground'
                              : 'border-border/60 bg-popover text-muted-foreground hover:text-foreground',
                          )}
                        >
                          <span className="text-[11px] font-bold">
                            Program / Study Leave (Working Days Only)
                          </span>
                          <span className="text-[10px] leading-snug text-muted-foreground">
                            Campus stays OPEN (e.g. Gulzar Program, Study Leave). Open Days unchanged; reduces Working Days only.
                          </span>
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-col gap-1">
                      <Label htmlFor="holiday-type-select" className="text-[11px]">
                        Holiday / Leave Classification
                      </Label>
                      <ThemeSelect
                        id="holiday-type-select"
                        value={holidayType}
                        onChange={(e) => {
                          const val = e.target.value as OfficialHolidayMeta['holidayType']
                          setHolidayType(val)
                          const nextScope: HolidayDeductionScope =
                            val === 'program-leave' ||
                            val === 'study-leave' ||
                            val === 'class-leave'
                              ? 'working-days'
                              : 'open-days'
                          setHolidayDeductionScope(nextScope)
                          setHolidayDaysDeducted(
                            String(
                              calculateHolidaySpanDays(
                                holidayDepartureDate,
                                holidayDepartureTime,
                                holidayReturnDate,
                                holidayReturnTime,
                                nextScope,
                              ),
                            ),
                          )
                          if (val === 'program-leave') {
                            setNoticeCategory('Event')
                            setNoticeTitle('Official Program Leave (Gulzar / Campus Event)')
                            setNoticeBody(
                              'Regular classes are suspended during the campus program. The institution remains open (Open Days unchanged); these days are deducted from Working Days only.',
                            )
                          } else if (val === 'study-leave') {
                            setNoticeCategory('Exam')
                            setNoticeTitle('Official Study Leave — Exam Preparation')
                            setNoticeBody(
                              'Regular classes are suspended for Study Leave. The campus remains open (Open Days unchanged); these days are deducted from Working Days only.',
                            )
                          }
                        }}
                        className="h-9 rounded-xl bg-popover px-2.5 text-xs text-foreground outline-none"
                      >
                        <option value="monthly-second-saturday">
                          Monthly 2nd Saturday Leave (Open Days)
                        </option>
                        <option value="festival-celebration">
                          Festival / Celebration Leave (Open Days)
                        </option>
                        <option value="custom-holiday">
                          Custom Campus Holiday (Open Days)
                        </option>
                        <option value="program-leave">
                          Program Leave — e.g. Gulzar (Working Days Only)
                        </option>
                        <option value="study-leave">
                          Study Leave (Working Days Only)
                        </option>
                        <option value="class-leave">
                          Class Leave — No Classes (Working Days Only)
                        </option>
                      </ThemeSelect>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div className="flex flex-col gap-1">
                        <span className="text-[11px] font-medium text-foreground">
                          Target Month & Year
                        </span>
                        <MonthYearSelect
                          idPrefix="usthad-holiday-period"
                          value={holidayMonthId}
                          year={parseMonthId(holidayMonthId).year}
                          onChange={(nextMonthId) => setHolidayMonthId(nextMonthId)}
                          selectClassName="h-9 rounded-xl bg-popover px-2 text-xs text-foreground outline-none"
                        />
                      </div>

                      <div className="flex flex-col gap-1">
                        <Label htmlFor="holiday-days-deduct" className="text-[11px]">
                          {holidayDeductionScope === 'working-days'
                            ? 'Deduct Working Days'
                            : 'Deduct Open Days'}
                        </Label>
                        <input
                          id="holiday-days-deduct"
                          type="number"
                          min={1}
                          max={25}
                          value={holidayDaysDeducted}
                          onChange={(e) => setHolidayDaysDeducted(e.target.value)}
                          className="h-9 rounded-xl bg-popover px-2.5 font-mono text-xs font-bold text-[#0077CC] dark:text-[#0095F6] tabular-nums outline-none"
                        />
                      </div>
                    </div>

                    <div className="flex flex-col gap-1">
                      <Label htmlFor="holiday-dep-date" className="text-[11px]">
                        {holidayDeductionScope === 'working-days'
                          ? 'Leave Start Date (Calendar)'
                          : 'Departure Date (Calendar)'}
                      </Label>
                      <CalendarDatePicker
                        id="holiday-dep-date"
                        value={/^\d{4}-\d{2}-\d{2}$/.test(holidayDepartureDate) ? holidayDepartureDate : ''}
                        onChange={(nextIso) => {
                          setHolidayDepartureDate(nextIso)
                          if (/^\d{4}-\d{2}-\d{2}$/.test(nextIso)) {
                            setHolidayMonthId(nextIso.slice(0, 7))
                            setHolidayDaysDeducted(
                              String(
                                calculateHolidaySpanDays(
                                  nextIso,
                                  holidayDepartureTime,
                                  holidayReturnDate,
                                  holidayReturnTime,
                                  holidayDeductionScope,
                                ),
                              ),
                            )
                          }
                        }}
                        ariaLabel="Select holiday start date"
                        title={holidayDeductionScope === 'working-days' ? 'Leave Start Date' : 'Departure Date'}
                        className="h-9 w-full rounded-xl border-0 bg-popover px-2.5 text-xs"
                      />
                    </div>

                    <div className="flex flex-col gap-1">
                      <Label htmlFor="holiday-dep-time" className="text-[11px]">
                        {holidayDeductionScope === 'working-days'
                          ? 'Start Time (Clock)'
                          : 'Departure Time (Clock)'}
                      </Label>
                      <ClockTimePicker
                        id="holiday-dep-time"
                        value={/^\d{2}:\d{2}$/.test(holidayDepartureTime) ? holidayDepartureTime : '12:45'}
                        onChange={(next24) => {
                          setHolidayDepartureTime(next24)
                          setHolidayDaysDeducted(
                            String(
                              calculateHolidaySpanDays(
                                holidayDepartureDate,
                                next24,
                                holidayReturnDate,
                                holidayReturnTime,
                                holidayDeductionScope,
                              ),
                            ),
                          )
                        }}
                        ariaLabel="Select holiday start time"
                        title={holidayDeductionScope === 'working-days' ? 'Start Time' : 'Departure Time'}
                        className="h-9 w-full rounded-xl border-0 bg-popover px-2.5 text-xs"
                      />
                    </div>

                    <div className="flex flex-col gap-1">
                      <Label htmlFor="holiday-ret-date" className="text-[11px]">
                        {holidayDeductionScope === 'working-days'
                          ? 'Leave End Date (Calendar)'
                          : 'Return Date (Calendar)'}
                      </Label>
                      <CalendarDatePicker
                        id="holiday-ret-date"
                        value={/^\d{4}-\d{2}-\d{2}$/.test(holidayReturnDate) ? holidayReturnDate : ''}
                        onChange={(nextIso) => {
                          setHolidayReturnDate(nextIso)
                          if (/^\d{4}-\d{2}-\d{2}$/.test(nextIso)) {
                            setHolidayDaysDeducted(
                              String(
                                calculateHolidaySpanDays(
                                  holidayDepartureDate,
                                  holidayDepartureTime,
                                  nextIso,
                                  holidayReturnTime,
                                  holidayDeductionScope,
                                ),
                              ),
                            )
                          }
                        }}
                        ariaLabel="Select holiday end date"
                        title={holidayDeductionScope === 'working-days' ? 'Leave End Date' : 'Return Date'}
                        className="h-9 w-full rounded-xl border-0 bg-popover px-2.5 text-xs"
                      />
                    </div>

                    <div className="flex flex-col gap-1">
                      <Label htmlFor="holiday-ret-time" className="text-[11px]">
                        {holidayDeductionScope === 'working-days'
                          ? 'End Time (Clock)'
                          : 'Return Time (Clock)'}
                      </Label>
                      <ClockTimePicker
                        id="holiday-ret-time"
                        value={/^\d{2}:\d{2}$/.test(holidayReturnTime) ? holidayReturnTime : '07:30'}
                        onChange={(next24) => {
                          setHolidayReturnTime(next24)
                          setHolidayDaysDeducted(
                            String(
                              calculateHolidaySpanDays(
                                holidayDepartureDate,
                                holidayDepartureTime,
                                holidayReturnDate,
                                next24,
                                holidayDeductionScope,
                              ),
                            ),
                          )
                        }}
                        ariaLabel="Select holiday end time"
                        title={holidayDeductionScope === 'working-days' ? 'End Time' : 'Return Time'}
                        className="h-9 w-full rounded-xl border-0 bg-popover px-2.5 text-xs"
                      />
                    </div>

                    <div className="flex flex-col gap-1 sm:col-span-2">
                      <Label htmlFor="holiday-announced-by" className="text-[11px]">
                        Announced By (Principal / Class Usthad)
                      </Label>
                      <input
                        id="holiday-announced-by"
                        type="text"
                        value={holidayAnnouncedBy}
                        onChange={(e) => setHolidayAnnouncedBy(e.target.value)}
                        placeholder="e.g. Principal • ICS Academy Manhappatta"
                        className="h-9 rounded-xl bg-popover px-2.5 text-xs text-foreground outline-none"
                      />
                    </div>
                  </div>
                ) : null}
              </div>

              {noticeToast ? (
                <p
                  role="status"
                  className="flex items-center gap-2 rounded-xl bg-emerald-500/15 px-3 py-2 text-xs font-medium text-emerald-700 dark:text-emerald-400"
                >
                  <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
                  {noticeToast}
                </p>
              ) : null}

              <Button
                type="submit"
                disabled={!noticeTitle.trim() || !noticeBody.trim()}
                className="h-10 w-full rounded-full text-xs font-semibold disabled:opacity-50"
              >
                <Plus className="mr-1.5 size-3.5" aria-hidden="true" />
                {isHolidayNotice
                  ? holidayDeductionScope === 'working-days'
                    ? 'Publish Official Leave (Deduct Working Days Only)'
                    : 'Publish Official Holiday (Deduct Open Days)'
                  : 'Publish to Notice Board'}
              </Button>
            </form>

            {/* Existing Notices List */}
            <div className="flex flex-col gap-2.5 xl:col-span-7">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Published Notices (Synced with Student Dashboard)
              </h3>
              {allNoticesCombined.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-2xl bg-muted/40 px-4 py-10 text-center">
                  <Megaphone className="size-6 text-[#0095F6]" aria-hidden="true" />
                  <p className="mt-2 text-xs font-semibold text-foreground">
                    No Announcements Published Yet
                  </p>
                  <p className="mt-1 max-w-sm text-[11px] text-muted-foreground">
                    Publish an announcement or official holiday schedule on the left to display it on the Student Notice Board.
                  </p>
                </div>
              ) : (
                <ul className="flex max-h-96 flex-col divide-y divide-border/35 overflow-y-auto rounded-2xl bg-muted/40 px-4">
                  {allNoticesCombined.map((item) => {
                    const isCustom =
                      item.id.startsWith('nt-usthad-') || item.id.startsWith('nt-principal-')
                    const itemTargets = getNoticeTargetClasses(item)
                    const itemTargetLabel = formatTargetClassesBadge(itemTargets)
                    const isPdfBusy = noticeActionBusyKey === `pdf:${item.id}`
                    const isPrintBusy = noticeActionBusyKey === `print:${item.id}`
                    return (
                      <li key={item.id} className="flex shrink-0 flex-col gap-2.5 py-3.5 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-semibold text-[#0077CC] dark:text-[#0095F6]">{item.category}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums text-muted-foreground">{item.date}</span>
                            <span
                              className={cn(
                                'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-semibold',
                                itemTargets.length > 0
                                  ? 'bg-[#0095F6]/15 text-[#0077CC] dark:text-[#0095F6]'
                                  : 'bg-muted/70 text-muted-foreground',
                              )}
                            >
                              <Users className="size-2.5" aria-hidden="true" />
                              {itemTargetLabel}
                            </span>
                            {item.holidayMeta?.isOfficialHoliday ? (
                              <span
                                className={cn(
                                  'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold',
                                  resolveHolidayDeductionScope(item.holidayMeta) === 'working-days'
                                    ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                                    : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400',
                                )}
                              >
                                {resolveHolidayDeductionScope(item.holidayMeta) === 'working-days'
                                  ? `−${item.holidayMeta.holidayDaysDeducted}d Working Days (Campus Open)`
                                  : `−${item.holidayMeta.holidayDaysDeducted}d Open Days`}
                              </span>
                            ) : null}
                            {item.pinned ? (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="inline-flex items-center gap-1 font-medium text-[#0077CC] dark:text-[#0095F6]">
                                  <Pin className="size-3" aria-hidden="true" /> Pinned
                                </span>
                              </>
                            ) : null}
                          </div>
                          <p className="mt-1 text-sm font-semibold text-foreground">{item.title}</p>
                          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{item.body}</p>
                        </div>

                        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            disabled={Boolean(noticeActionBusyKey)}
                            onClick={async () => {
                              setNoticeActionBusyKey(`pdf:${item.id}`)
                              try {
                                await exportNoticeAsPdf(item, `${usthad.name} (${usthad.className})`)
                              } finally {
                                setNoticeActionBusyKey(null)
                              }
                            }}
                            title="Save Official Notice as PDF"
                            className="inline-flex h-7 items-center gap-1 rounded-lg border border-border/60 bg-background px-2 text-[11px] font-semibold text-foreground transition-colors hover:bg-muted disabled:opacity-50"
                          >
                            {isPdfBusy ? (
                              <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                            ) : (
                              <Download className="size-3 text-[#0077CC] dark:text-[#0095F6]" aria-hidden="true" />
                            )}
                            PDF
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(noticeActionBusyKey)}
                            onClick={async () => {
                              setNoticeActionBusyKey(`print:${item.id}`)
                              try {
                                await printOfficialNotice(item, `${usthad.name} (${usthad.className})`)
                              } finally {
                                setNoticeActionBusyKey(null)
                              }
                            }}
                            title="Print Official Notice"
                            className="inline-flex h-7 items-center gap-1 rounded-lg border border-border/60 bg-background px-2 text-[11px] font-semibold text-foreground transition-colors hover:bg-muted disabled:opacity-50"
                          >
                            {isPrintBusy ? (
                              <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                            ) : (
                              <Printer className="size-3 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                            )}
                            Print
                          </button>
                          {isCustom ? (
                            <>
                              <button
                                type="button"
                                onClick={() => handleToggleNoticePin(item.id)}
                                title={item.pinned ? 'Unpin notice' : 'Pin notice'}
                                className="rounded-full p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                              >
                                <Pin className="size-3.5" aria-hidden="true" />
                              </button>
                              <DeleteActionMenu
                                ariaLabel={`Options for ${item.title}`}
                                onConfirmDelete={() => handleDeleteCustomNotice(item.id)}
                              />
                            </>
                          ) : null}
                        </div>
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>
          </div>
        </Panel>
        </div>

        {/* 5. LIBRARY HUB — 4 TOP ICONS MATCHING PRINCIPAL & STUDENT LAYOUT (Library, Digital Kitabs, Time Table, Exam Results) */}
        <UsthadLibraryHub
          visibleOnMobile={mobileTab === 'library'}
          librarySubTab={librarySubTab}
          onSelectLibrarySubTab={setLibrarySubTab}
          baseUsthad={baseUsthad}
          activeSemester={activeSemester}
          activeClassName={activeClassName}
          selectedAttendancePeriodIndex={selectedAttendancePeriodIndex}
          allScheduledPeriods={allScheduledPeriods}
          activeClassTimetable={activeClassTimetable}
          classStudents={classStudents}
          localKitabUploads={localKitabUploads}
          kitabTitle={kitabTitle}
          kitabArabicTitle={kitabArabicTitle}
          kitabAuthor={kitabAuthor}
          kitabCategory={kitabCategory}
          kitabPages={kitabPages}
          kitabLanguage={kitabLanguage}
          kitabSummary={kitabSummary}
          uploadingKitab={uploadingKitab}
          kitabStatusMsg={kitabStatusMsg}
          fileInputRef={fileInputRef}
          timetablePdfBusy={timetablePdfBusy}
          onKitabTitleChange={setKitabTitle}
          onKitabArabicTitleChange={setKitabArabicTitle}
          onKitabAuthorChange={setKitabAuthor}
          onKitabCategoryChange={setKitabCategory}
          onKitabPagesChange={setKitabPages}
          onKitabLanguageChange={setKitabLanguage}
          onKitabSummaryChange={setKitabSummary}
          onSelectedPdfFileChange={setSelectedPdfFile}
          onUploadKitabPdf={handleUploadKitabPdf}
          onDeleteUploadedKitab={handleDeleteUploadedKitab}
          onTimetableExport={(scope, mode) => void handleUsthadTimetableExport(scope, mode)}
          onMarkPeriodAttendance={(slot) => {
            setActiveClassName(slot.className)
            setSelectedAttendancePeriodIndex(slot.periodIndex)
            setAttendanceSubTab('periods')
            setExpandedPeriodKey(`${slot.className}_p${slot.periodIndex}`)
            const firstSt = students.find((s) => s.className === slot.className)
            if (firstSt) {
              setSelectedStudentId(firstSt.id)
            }
            setMobileTab('attendance')
          }}
          onSelectClass={(clsName) => {
            setActiveClassName(clsName)
            const firstSt = students.find((s) => s.className === clsName)
            if (firstSt) {
              setSelectedStudentId(firstSt.id)
            }
          }}
        />

        {/* MONTHLY TESTS, STAR OF THE MONTH, JAMIATHUL HIND SYLLABUS, HOLIDAY & SSF DA'WA LOGS, PRIVATE CONDUCT & ZADUL KHAIR PDF HUB */}
        <div
          className={cn(
            'flex flex-col gap-6',
            mobileTab === 'roster' && mobileRosterSubTab === 'academic-hub'
              ? 'flex'
              : 'hidden lg:flex',
          )}
        >
          {isStaffSecretary && (
            <StaffSecretaryPanel
              actorId={liveBaseUsthad.id}
              actorName={liveBaseUsthad.name}
            />
          )}
          <Suspense fallback={null}>
            <UsthadAcademicHub
              actorId={baseUsthad.id}
              actorName={baseUsthad.name}
              role="usthad"
              activeClassName={activeClassName}
              usthad={baseUsthad}
            />
          </Suspense>
        </div>

        {/* WHATSAPP-STYLE CAMPUS MESSENGER FOR USTHAD (Class Group, Staff Room & Direct Chats) */}
        <div
          className={cn(
            mobileTab === 'chat'
              ? 'max-lg:flex max-lg:flex-1 max-lg:min-h-0 max-lg:w-full max-lg:flex-col max-lg:overflow-hidden block'
              : 'hidden lg:block',
          )}
        >
          <Suspense fallback={null}>
            <CampusMessenger
              role="usthad"
              usthad={usthad}
              activeClassName={activeClassName}
              mobileFullScreen
              mobileTabActive={mobileTab === 'chat'}
            />
          </Suspense>
        </div>
        </main>
      </div>

      {/* PHONE & TABLET INSTAGRAM-STYLE BOTTOM NAVIGATION MENU BAR FOR CLASS USTHAD (Hidden on Desktop lg:) */}
      <nav
        aria-label="Usthad Mobile & Tablet Bottom Navigation"
        className="z-50 shrink-0 border-t border-border/50 bg-background/95 pb-[var(--safe-bottom)] backdrop-blur-xl lg:hidden"
      >
        <div className="mx-auto grid h-[60px] max-w-xl grid-cols-6 items-center px-1">
          {(() => {
            const leaveAlertCount = canManageLeaveForActiveClass
              ? leaveScopeOnLeave.length
              : myActiveUsthadLeaveToday
                ? 1
                : 0
            const tabs: ReadonlyArray<{
              id: 'roster' | 'attendance' | 'leave' | 'chat' | 'notices' | 'library'
              label: string
              icon: typeof Users
              badge: number
              tone: 'violet' | 'red' | 'emerald'
            }> = [
              { id: 'roster', label: 'Students', icon: Users, badge: navBadges.academic, tone: 'emerald' },
              { id: 'attendance', label: 'Attend', icon: CalendarCheck, badge: navBadges.attendance, tone: 'emerald' },
              {
                id: 'leave',
                label: 'Leave',
                icon: ClipboardList,
                badge: leaveAlertCount > 0 ? leaveAlertCount : navBadges.leave,
                tone: leaveAlertCount > 0 ? 'red' : 'emerald',
              },
              { id: 'chat', label: 'Chat', icon: MessageCircle, badge: navBadges.chat, tone: 'violet' },
              { id: 'notices', label: 'Notices', icon: Megaphone, badge: navBadges.notices, tone: 'emerald' },
              { id: 'library', label: 'Library', icon: Library, badge: 0, tone: 'emerald' },
            ]
            return tabs.map((tab) => {
              const active = mobileTab === tab.id
              const isChatTab = tab.id === 'chat'
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setMobileTab(tab.id)
                    if (tab.id === 'roster') markSectionSeen('academic')
                    else if (tab.id === 'attendance') markSectionSeen('attendance')
                    else if (tab.id === 'leave') markSectionSeen('leave')
                    else if (tab.id === 'notices') markSectionSeen('notices')
                    else if (tab.id === 'chat') markSectionSeen('chat')
                    if (typeof window !== 'undefined') {
                      window.scrollTo({ top: 0, behavior: 'smooth' })
                    }
                  }}
                  className={cn(
                    'flex flex-col items-center justify-center gap-1 py-1 transition-all duration-150 active:scale-95',
                    active ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  <span
                    className={cn(
                      'relative flex h-8 w-11 items-center justify-center rounded-full transition-all duration-150',
                      active &&
                        (isChatTab
                          ? INSTAGRAM_VIOLET_ACTIVE_PILL_CLASS
                          : 'bg-foreground/10 dark:bg-white/12'),
                    )}
                  >
                    <tab.icon
                      className="size-[20px]"
                      strokeWidth={active ? 2.4 : 1.75}
                      aria-hidden="true"
                    />
                    {tab.badge > 0 ? (
                      <span
                        className={cn(
                          'absolute -top-0.5 right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 font-mono text-[9.5px] font-bold leading-none tabular-nums',
                          tab.tone === 'violet'
                            ? cn(INSTAGRAM_VIOLET_BADGE_CLASS, 'ring-2 ring-background dark:ring-black')
                            : tab.tone === 'red'
                              ? 'bg-red-500 text-white'
                              : 'bg-emerald-500 text-white shadow-xs',
                        )}
                      >
                        {formatBadgeCount(tab.badge)}
                      </span>
                    ) : null}
                  </span>
                  <span
                    className={cn(
                      'text-[10px] leading-none',
                      active
                        ? isChatTab
                          ? INSTAGRAM_VIOLET_ACTIVE_TEXT_CLASS
                          : 'font-bold text-foreground'
                        : 'font-medium',
                    )}
                  >
                    {tab.label}
                  </span>
                </button>
              )
            })
          })()}
        </div>
      </nav>

      {pdfReportStudent ? (
        <Suspense fallback={null}>
          <ParentReportModal
            student={pdfReportStudent}
            onClose={() => setPdfReportStudent(null)}
            preparedByRole="Class Usthad"
            preparedByName={usthad.name}
            preparedById={usthad.staffId}
          />
        </Suspense>
      ) : null}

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
            handleUpdateMyUsthadLeaveCycle(editingLeaveTarget.usthadId, patch)
          } else {
            await handleUpdateStudentLeaveCycle(editingLeaveTarget.studentId, patch)
          }
        }}
      />

      <ConfirmActionDialog
        open={confirmResetMonthOpen}
        variant="restore"
        title="Reset Month Attendance?"
        description={
          selectedStudent && selectedMonthRecord
            ? `Restore ${selectedMonthRecord.month} ${selectedMonthRecord.year} attendance for ${selectedStudent.name} back to default values?`
            : 'Restore this month attendance back to default values?'
        }
        confirmLabel="Restore"
        onCancel={() => setConfirmResetMonthOpen(false)}
        onConfirm={() => {
          setConfirmResetMonthOpen(false)
          handleResetMonthAttendance()
        }}
      />
    </div>
  )
}
