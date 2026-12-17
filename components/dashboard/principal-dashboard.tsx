'use client'

import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import {
  AlertTriangle,
  Award,
  Ban,
  BookMarked,
  BookOpen,
  Building2,
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  ClipboardList,
  Clock,
  Crown,
  Download,
  FileText,
  FileUp,
  Globe,
  GraduationCap,
  Library,
  Loader2,
  Lock,
  LogOut,
  Megaphone,
  MessageCircle,
  Pencil,
  Pin,
  Plus,
  Printer,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  UserCog,
  UserMinus,
  UserX,
  Users,
  X,
} from 'lucide-react'
import {
  User,
  onAuthStateChanged,
  signInAnonymously,
} from 'firebase/auth'
import {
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
import { AppUpdateButton } from '@/components/app-update-manager'
import { BrandLogoMark, BrandWordmark } from '@/components/brand-wordmark'
import {
  ConfirmActionDialog,
  type ConfirmActionDialogDetail,
} from '@/components/ui/confirm-action-dialog'
import { DeleteActionMenu } from '@/components/ui/delete-action-menu'
import { MonthYearSelect } from '@/components/ui/month-year-select'
import { ThemeSelect } from '@/components/ui/theme-select'
import {
  CalendarDatePicker,
  CalendarMonthYearPicker,
  ClockTimePicker,
} from '@/components/ui/calendar-time-pickers'
import {
  CampusNotificationBar,
  CampusNotificationBell,
} from '@/components/campus-notifications'
import { UsthadAlarmSettingsButton } from '@/components/usthad-class-alarm'
import { ClassLeaderAttendanceCard } from '@/components/dashboard/class-leader-attendance-card'
import { UsthadMyPeriodsAttendancePanel } from '@/components/dashboard/usthad-my-periods-attendance-panel'
import {
  exportPrincipalDailyAttendanceVectorPdf,
  exportPrincipalMonthlyAttendanceVectorPdf,
  exportPrincipalYearlyAttendanceVectorPdf,
} from '@/components/dashboard/daily-attendance-pdf'
import { exportNoticeAsPdf, printOfficialNotice } from '@/components/dashboard/notice-pdf'
import {
  ABSENT_REASONS,
  ACADEMY_MANAGER,
  ACADEMY_PRINCIPAL,
  ALL_ACADEMY_CLASS_NAMES,
  ATTENDANCE_LEAVE_REASONS,
  BS_DEGREE_CLASS_NAMES,
  CLASS_LEADERS,
  CLASS_USTHADS,
  HIGH_SCHOOL_CLASS_NAMES,
  LEAVE_OTHER_OPTION,
  LEAVE_RECORDS_UPDATED_EVENT,
  NOT_HELD_REASONS,
  OFFICIAL_CLASS_USTHADS,
  SHAIKHUNA_HAMZA_USTHAD,
  TIMETABLE_ARABIC_USTHADS,
  USTHAD_LEAVE_RECORDS_UPDATED_EVENT,
  addStudentByPrincipal,
  assignClassLeadersByPrincipal,
  assignClassUsthadByPrincipal,
  awaitLatestCampusConfigFirebaseSync,
  calculateHolidaySpanDays,
  compareAcademyClassOrder,
  computeUsthadTimeStats,
  ensureCleanLaunchStorage,
  ensureStudentLeavesRtdbSync,
  ensureUsthadLeavesRtdbSync,
  extractLeaveActorMeta,
  formatTargetClassesBadge,
  getActiveAcademyClosure,
  getActiveSemester,
  clampAttendanceDateToToday,
  getActiveStaffSecretaryUsthadId,
  getAssignedClassesForUsthad,
  getAttendancePeriodTimeLockStatus,
  getAvailableYears,
  getCanonicalUsthadId,
  getClassLeadersForClass,
  getClassSemesterTimetable,
  getClassSemesterTimetableByClassName,
  getCleanLeaveReason,
  getDefaultClassTimetable,
  getEffectiveStudentAttendance,
  getLeaveReturnCooldownStatus,
  getLocalTodayIsoDate,
  getNextSuggestedAdmissionNo,
  getNoticeTargetClasses,
  getOfficialHolidayForPeriod,
  getStudentLeaveExecutiveRecipientIds,
  getUsthadRegisteredLeaveForPeriod,
  isClassOnOfficialHolidayNowOrDate,
  isLeaveDateTimeInFuture,
  isNonTeachingTimetableSlot,
  leaveReasons,
  loadAcademyAdminConfig,
  getActiveLeaveSortTimestampMs,
  loadActiveOnLeaveUsthads,
  loadAttendanceOverrides,
  loadCustomNotices,
  loadPeriodAttendanceSubmissions,
  normalizeArabicTimetableText,
  parseLeaveDateTimeToMs,
  parseMonthId,
  publishCampusNotification,
  removeStudentByPrincipal,
  resetClassTimetableByPrincipal,
  resolveHolidayDeductionScope,
  restoreAllRemovedStudentsByPrincipal,
  saveAttendanceOverrides,
  saveClassTimetableByPrincipal,
  saveCustomNotices,
  savePeriodAttendanceSubmissions,
  saveStudentLeaveRecordsLocalAndSync,
  saveUsthadProfileByPrincipal,
  sanitizeTimetableTeacher,
  setActiveSemesterByPrincipal,
  students,
  syncExistingLocalCampusDataToFirestore,
  toMonthId,
  updateStudentByPrincipal,
  type AttendanceOverrideMap,
  type ClassSemesterTimetable,
  type ClassUsthad,
  type HolidayDeductionScope,
  type Notice,
  type OfficialHolidayMeta,
  type PeriodAttendanceSubmission,
  type Student,
} from '@/components/dashboard/data'
import { StaffSecretaryPanel } from '@/components/dashboard/staff-secretary-panel'
import { LeavePermissionControls } from '@/components/dashboard/leave-permission-controls'
import { parseNotificationHref, type ParsedNotificationTarget } from '@/lib/mobile-pdf'
import {
  DigitalLibrary,
  addKitabIdToBookmarksStorage,
  buildKitabPdfBlob,
  deleteKitabPdfBlobLocally,
  notifyDigitalLibraryUpdated,
  saveKitabPdfBlobLocally,
  withCloudTimeout,
  type DigitalKitabItem,
  type KitabCategory,
} from '@/components/dashboard/digital-library'
import { getPdfBlobPageCount } from '@/components/dashboard/kitab-pdf-viewer'
import { ExamResultCard } from '@/components/dashboard/exam-result-card'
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
import { LibraryBooks } from '@/components/dashboard/library-books'
import { NoticeBoard } from '@/components/dashboard/notice-board'
import { Panel } from '@/components/dashboard/panel'
import { PrincipalSwitcher, ProfileInitialsAvatar } from '@/components/dashboard/student-switcher'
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
import { Timetable } from '@/components/dashboard/timetable'
import {
  exportAllClassesMasterTimetablePdf,
  exportClassTimetablePdf,
} from '@/components/dashboard/timetable-pdf'
import { ThemeToggle } from '@/components/theme-toggle'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  OperationType,
  auth,
  db,
  handleFirestoreError,
  storage,
} from '@/src/lib/firebase'
import { cn } from '@/lib/utils'
import { BACK_PRIORITY, useBackHandler } from '@/lib/app-back-navigation'
import {
  LOCAL_UPLOADS_STORAGE_KEY,
  formatNowParts,
  getTodayDateString,
  loadStudentLeaveEntriesFromStorage,
  sanitizeDashboardId as sanitizeId,
  saveStudentLeaveEntriesToStorage as saveStudentLeaveEntriesShared,
} from '@/components/dashboard/shared-dashboard-helpers'
import {
  PrincipalLibraryHub,
  type PrincipalLibrarySubTab,
} from '@/components/dashboard/principal-library-hub'
import { type LeaveCycleEditPatch } from '@/components/dashboard/edit-leave-modal'
import { PrincipalLeaveHub } from '@/components/dashboard/principal-leave-hub'
import {
  INSTAGRAM_VIOLET_ACTIVE_PILL_CLASS,
  INSTAGRAM_VIOLET_ACTIVE_SIDEBAR_CLASS,
  INSTAGRAM_VIOLET_ACTIVE_TEXT_CLASS,
  INSTAGRAM_VIOLET_BADGE_CLASS,
  formatBadgeCount,
  useNavBadges,
} from '@/components/dashboard/use-nav-badges'

function saveStudentLeaveEntriesToStorage(studentId: string, entries: SavedLeaveEntry[]) {
  saveStudentLeaveEntriesShared(studentId, entries, 50)
}

type ExecutiveTab = 'monitor' | 'people' | 'leave' | 'chat' | 'notices' | 'library'
type PeopleSubTab = 'usthads' | 'leaders' | 'students' | 'timetable'

export function PrincipalDashboard() {
  const principal = ACADEMY_PRINCIPAL

  const [activeTab, setActiveTab] = useState<ExecutiveTab>('monitor')
  const [peopleSubTab, setPeopleSubTab] = useState<PeopleSubTab>('usthads')
  const [librarySubTab, setLibrarySubTab] = useState<PrincipalLibrarySubTab>('library')
  const [selectedDate, setSelectedDate] = useState<string>(getTodayDateString)
  const [configVersion, setConfigVersion] = useState<number>(0)
  const [clockTick, setClockTick] = useState<number>(() => Date.now())

  const { badges: navBadges, markSectionSeen } = useNavBadges({
    actorId: getCanonicalUsthadId(principal.usthadId || 'usthad-07'),
    role: 'principal',
    isChatOpen: activeTab === 'chat',
  })
  const markSectionSeenRef = useRef(markSectionSeen)
  markSectionSeenRef.current = markSectionSeen

  const selectExecutiveTab = (tab: ExecutiveTab) => {
    setActiveTab(tab)
    if (tab === 'notices') markSectionSeen('notices')
    else if (tab === 'monitor') markSectionSeen(['attendance', 'academic'])
    else if (tab === 'leave') markSectionSeen('leave')
    else if (tab === 'chat') markSectionSeen('chat')
  }

  useBackHandler(BACK_PRIORITY.SUB_VIEW, true, () => {
    if (activeTab === 'people' && peopleSubTab !== 'usthads') {
      setPeopleSubTab('usthads')
      return true
    }
    if (activeTab === 'library' && librarySubTab !== 'library') {
      setLibrarySubTab('library')
      return true
    }
    return false
  })

  useBackHandler(BACK_PRIORITY.TAB_HOME, activeTab !== 'monitor', () => {
    selectExecutiveTab('monitor')
    return true
  })

  // Deep-link already-logged-in Principal directly to the exact tab/section when tapping a notification
  useEffect(() => {
    const applyTargetHash = (rawHref?: string | null) => {
      if (typeof window === 'undefined') return
      const parsed = parseNotificationHref(rawHref || window.location.hash)
      const hash = parsed?.baseHash || window.location.hash.replace('#', '').split('?')[0]
      if (!hash) return
      if (hash === 'campus-chat') {
        setActiveTab('chat')
        markSectionSeenRef.current('chat')
      } else if (hash === 'notices' || hash === 'usthad-notices') {
        setActiveTab('notices')
        markSectionSeenRef.current('notices')
      } else if (hash === 'leave' || hash === 'usthad-leave' || hash === 'principal-leave') {
        setActiveTab('leave')
        markSectionSeenRef.current('leave')
      } else if (
        hash === 'attendance' ||
        hash === 'class-attendance' ||
        hash === 'usthad-attendance' ||
        hash === 'academic-hub'
      ) {
        setActiveTab('monitor')
        markSectionSeenRef.current(['attendance', 'academic'])
      } else if (hash === 'timetable' || hash === 'usthad-timetable') {
        setActiveTab('library')
        setLibrarySubTab('timetable')
      } else if (hash === 'library' || hash === 'usthad-library') {
        setActiveTab('library')
        setLibrarySubTab('library')
      } else if (hash === 'digital-library' || hash === 'usthad-kitabs') {
        setActiveTab('library')
        setLibrarySubTab('digital-library')
      } else if (hash === 'university-portal') {
        setActiveTab('library')
        setLibrarySubTab('exam-results')
      }

      window.setTimeout(() => {
        const el = document.getElementById(hash)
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

  // Selected class for deep inspection & period control (defaults to Principal's own assigned class)
  const [selectedClassName, setSelectedClassName] = useState<string>(
    () => principal.assignedClassName || CLASS_USTHADS[0]?.className || 'BS 3',
  )

  // Quick Mark Not Held / Substitute form state
  const [quickClassName, setQuickClassName] = useState<string>(
    () => principal.assignedClassName || CLASS_USTHADS[0]?.className || 'BS 3',
  )
  const [quickPeriodIndex, setQuickPeriodIndex] = useState<number>(1)
  const [quickNotHeldReason, setQuickNotHeldReason] = useState<string>(NOT_HELD_REASONS[0])
  const [quickNotHeldCustomReason, setQuickNotHeldCustomReason] = useState<string>('')
  const resolvedQuickNotHeldReason =
    quickNotHeldReason === 'Other' ? quickNotHeldCustomReason.trim() : quickNotHeldReason
  const [quickSubstituteUsthadId, setQuickSubstituteUsthadId] = useState<string>('')
  const [sessionActionToast, setSessionActionToast] = useState<string | null>(null)

  // Substitute Usthad selection per unheld submission key
  const [substituteSelectionMap, setSubstituteSelectionMap] = useState<Record<string, string>>({})

  // Firebase Auth User
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null)

  // Shared Data State
  const [periodSubmissions, setPeriodSubmissions] = useState<
    Record<string, PeriodAttendanceSubmission>
  >({})
  const [attendanceOverrides, setAttendanceOverrides] = useState<AttendanceOverrideMap>({})
  const [customNotices, setCustomNotices] = useState<Notice[]>([])
  const [campusLeaveMap, setCampusLeaveMap] = useState<Record<string, SavedLeaveEntry[]>>({})

  // Student Directory Filters & Leave / Monthly Attendance Editor
  const [directoryClassFilter, setDirectoryClassFilter] = useState<string>('ALL')
  const [directoryStatusFilter, setDirectoryStatusFilter] = useState<'all' | 'academy' | 'leave'>('all')
  const [directorySearch, setDirectorySearch] = useState<string>('')

  const [selectedStudentId, setSelectedStudentId] = useState<string>(() => students[0]?.id ?? 'std-1')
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
  const [attendanceSavedToast, setAttendanceSavedToast] = useState<string | null>(null)
  const [timetablePdfBusy, setTimetablePdfBusy] = useState<string | null>(null)

  async function handlePrincipalTimetableExport(
    scope: 'all' | 'class',
    mode: 'download' | 'print',
  ) {
    const busyKey = `${scope}_${mode}`
    setTimetablePdfBusy(busyKey)
    try {
      if (scope === 'all') {
        await exportAllClassesMasterTimetablePdf({
          semester: getActiveSemester(),
          preparedByName: principal.name,
          mode,
        })
      } else {
        await exportClassTimetablePdf({
          className: selectedClassName,
          semester: getActiveSemester(),
          preparedByName: principal.name,
          preparedByRole: 'Principal',
          mode,
        })
      }
    } finally {
      setTimetablePdfBusy(null)
    }
  }

  // Leave Action Form (Campus-wide)
  const [leaveStudentId, setLeaveStudentId] = useState<string>('')
  const [leaveActionType, setLeaveActionType] = useState<'application' | 'return'>('application')
  const [leaveDate, setLeaveDate] = useState<DateValue>(() => getCurrentDateTime().date)
  const [leaveTime, setLeaveTime] = useState<Time12Value>(() => getCurrentDateTime().time)
  const [isManualLeaveDateTime, setIsManualLeaveDateTime] = useState(false)
  const [leaveReason, setLeaveReason] = useState<string>(leaveReasons[0])
  const [leaveDetails, setLeaveDetails] = useState<string>('')
  const [leaveSavedToast, setLeaveSavedToast] = useState<string | null>(null)
  const [returnToAttendanceContext, setReturnToAttendanceContext] = useState<{
    className: string
    periodIndex: number
    studentName: string
  } | null>(null)
  const [restoreExpandedPeriodIndex, setRestoreExpandedPeriodIndex] = useState<number | null>(null)

  const syncPrincipalLeaveDateTime = useCallback(() => {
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

  function resetPrincipalLeaveDateTimeToLive() {
    setIsManualLeaveDateTime(false)
    const { date, time } = getCurrentDateTime()
    setLeaveDate(date)
    setLeaveTime(time)
  }

  useEffect(() => {
    if (isManualLeaveDateTime) return
    syncPrincipalLeaveDateTime()
    const timer = window.setInterval(syncPrincipalLeaveDateTime, 1000)
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        syncPrincipalLeaveDateTime()
      }
    }
    window.addEventListener('focus', handleVisibilityOrFocus)
    document.addEventListener('visibilitychange', handleVisibilityOrFocus)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', handleVisibilityOrFocus)
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus)
    }
  }, [isManualLeaveDateTime, syncPrincipalLeaveDateTime])

  // Parent Report Modal State
  const [pdfReportStudent, setPdfReportStudent] = useState<Student | null>(null)

  // Official Holiday & Notice Publisher State
  const [noticeTitle, setNoticeTitle] = useState('')
  const [noticeCategory, setNoticeCategory] = useState<Notice['category']>('Academic')
  const [noticePinned, setNoticePinned] = useState(true)
  const [noticeBody, setNoticeBody] = useState('')
  const [noticeTargetScope, setNoticeTargetScope] = useState<
    'all' | 'high-school' | 'bs-degree' | 'custom'
  >('all')
  const [noticeCustomBatches, setNoticeCustomBatches] = useState<string[]>(() => [
    ALL_ACADEMY_CLASS_NAMES[0],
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
  const [holidayAnnouncedBy, setHolidayAnnouncedBy] = useState(
    `${principal.name} • Principal`,
  )
  const [noticeToast, setNoticeToast] = useState<string | null>(null)
  const [noticeActionBusyKey, setNoticeActionBusyKey] = useState<string | null>(null)

  // Digital Library Uploader State
  const [localKitabUploads, setLocalKitabUploads] = useState<DigitalKitabItem[]>([])
  const [kitabTitle, setKitabTitle] = useState('')
  const [kitabArabicTitle, setKitabArabicTitle] = useState('')
  const [kitabAuthor, setKitabAuthor] = useState('')
  const [kitabCategory, setKitabCategory] = useState<KitabCategory>('fiqh')
  const [kitabBatchLabel, setKitabBatchLabel] = useState(
    CLASS_USTHADS[0]?.fullClassLabel ?? 'Class 8th',
  )
  const [kitabPages, setKitabPages] = useState('180')
  const [kitabLanguage, setKitabLanguage] = useState('Arabic & Malayalam')
  const [kitabSummary, setKitabSummary] = useState('')
  const [selectedPdfFile, setSelectedPdfFile] = useState<File | null>(null)
  const [uploadingKitab, setUploadingKitab] = useState(false)
  const [kitabStatusMsg, setKitabStatusMsg] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  // ==================== PRINCIPAL ADMIN MANAGEMENT STATES ====================
  // 1. Student Add / Edit / Remove State
  const [editingStudentId, setEditingStudentId] = useState<string | null>(null)
  const [studentFormClass, setStudentFormClass] = useState<string>('BS 5')
  const [studentFormName, setStudentFormName] = useState<string>('')
  const [studentFormAdmissionNo, setStudentFormAdmissionNo] = useState<string>(() =>
    getNextSuggestedAdmissionNo('BS 5'),
  )
  const [activeSemesterToast, setActiveSemesterToast] = useState<string | null>(null)
  const [studentAdminToast, setStudentAdminToast] = useState<string | null>(null)

  // 2. Class Usthad Assignment & Usthad Profile Editor State
  const [assignUsthadClass, setAssignUsthadClass] = useState<string>('BS 3')
  const [assignUsthadStaffId, setAssignUsthadStaffId] = useState<string>(() => {
    const found = CLASS_USTHADS.find((u) => u.className === 'BS 3')
    return found?.staffId ?? 'UST-07'
  })
  const [usthadAssignToast, setUsthadAssignToast] = useState<string | null>(null)

  const [editingUsthadId, setEditingUsthadId] = useState<string>(() => OFFICIAL_CLASS_USTHADS[0]?.id ?? 'usthad-07')
  const [usthadFormName, setUsthadFormName] = useState<string>(() => OFFICIAL_CLASS_USTHADS[0]?.name ?? '')
  const [usthadFormStaffId, setUsthadFormStaffId] = useState<string>(() => OFFICIAL_CLASS_USTHADS[0]?.staffId ?? 'UST-07')
  const [usthadFormDesignation, setUsthadFormDesignation] = useState<string>(() => OFFICIAL_CLASS_USTHADS[0]?.designation ?? 'Class Usthad')
  const [usthadFormSpec, setUsthadFormSpec] = useState<string>(() => OFFICIAL_CLASS_USTHADS[0]?.specialization ?? '')
  const [usthadFormClasses, setUsthadFormClasses] = useState<string[]>(() =>
    OFFICIAL_CLASS_USTHADS[0] ? getAssignedClassesForUsthad(OFFICIAL_CLASS_USTHADS[0]) : [],
  )
  const [usthadProfileToast, setUsthadProfileToast] = useState<string | null>(null)

  // 3. Class Leader Assignment State
  const [leaderEditClass, setLeaderEditClass] = useState<string>('BS 5')
  const [leaderMainStudentId, setLeaderMainStudentId] = useState<string>(() => {
    const leaders = getClassLeadersForClass('BS 5')
    return leaders[0]?.studentId ?? students[0]?.id ?? 'std-1'
  })
  const [leaderAssistantStudentId, setLeaderAssistantStudentId] = useState<string>(() => {
    const leaders = getClassLeadersForClass('BS 5')
    return leaders[1]?.studentId ?? leaders[0]?.studentId ?? students[1]?.id ?? 'std-2'
  })
  const [leaderAdminToast, setLeaderAdminToast] = useState<string | null>(null)

  // 4. Timetable & Subjects Editor State
  const [ttEditClass, setTtEditClass] = useState<string>('BS 3')
  const [ttEditSemesterTab, setTtEditSemesterTab] = useState<1 | 2>(() => getActiveSemester())
  const [ttDraft, setTtDraft] = useState<ClassSemesterTimetable>(() =>
    JSON.parse(JSON.stringify(getClassSemesterTimetableByClassName('BS 3'))),
  )
  const [ttAdminToast, setTtAdminToast] = useState<string | null>(null)

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      if (user) {
        setFirebaseUser(user)
      } else {
        signInAnonymously(auth).catch(() => {
          // Fallback to local state
        })
      }
    })
    return () => unsubscribe()
  }, [])

  const refreshAllCampusData = useCallback(() => {
    setPeriodSubmissions(loadPeriodAttendanceSubmissions())
    setAttendanceOverrides(loadAttendanceOverrides())
    setCustomNotices(loadCustomNotices())
    setConfigVersion((v) => v + 1)

    const nextLeaveMap: Record<string, SavedLeaveEntry[]> = {}
    for (const st of students) {
      const entries = loadStudentLeaveEntriesFromStorage(st.id)
      nextLeaveMap[st.id] = entries.sort((a, b) => b.createdAtMs - a.createdAtMs)
    }
    setCampusLeaveMap(nextLeaveMap)

    try {
      const savedKitabs = window.localStorage.getItem(LOCAL_UPLOADS_STORAGE_KEY)
      if (savedKitabs) {
        const parsed = JSON.parse(savedKitabs) as DigitalKitabItem[]
        if (Array.isArray(parsed)) setLocalKitabUploads(parsed)
      }
    } catch {
      // Ignore storage errors
    }
  }, [])

  useEffect(() => {
    ensureStudentLeavesRtdbSync()
    ensureUsthadLeavesRtdbSync()
    refreshAllCampusData()
    syncExistingLocalCampusDataToFirestore()
    const timer = window.setInterval(() => setClockTick(Date.now()), 60_000)
    window.addEventListener('ics-period-attendance-updated', refreshAllCampusData)
    window.addEventListener('ics-attendance-updated', refreshAllCampusData)
    window.addEventListener('ics-notices-updated', refreshAllCampusData)
    window.addEventListener('ics-academy-config-updated', refreshAllCampusData)
    window.addEventListener(LEAVE_RECORDS_UPDATED_EVENT, refreshAllCampusData)
    window.addEventListener(USTHAD_LEAVE_RECORDS_UPDATED_EVENT, refreshAllCampusData)
    window.addEventListener('storage', refreshAllCampusData)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('ics-period-attendance-updated', refreshAllCampusData)
      window.removeEventListener('ics-attendance-updated', refreshAllCampusData)
      window.removeEventListener('ics-notices-updated', refreshAllCampusData)
      window.removeEventListener('ics-academy-config-updated', refreshAllCampusData)
      window.removeEventListener(LEAVE_RECORDS_UPDATED_EVENT, refreshAllCampusData)
      window.removeEventListener(USTHAD_LEAVE_RECORDS_UPDATED_EVENT, refreshAllCampusData)
      window.removeEventListener('storage', refreshAllCampusData)
    }
  }, [refreshAllCampusData])

  // Sync Class Leader form selectors when leaderEditClass changes
  useEffect(() => {
    const clsLeaders = getClassLeadersForClass(leaderEditClass)
    const clsStudents = students.filter((s) => s.className === leaderEditClass)
    setLeaderMainStudentId(clsLeaders[0]?.studentId ?? clsStudents[0]?.id ?? '')
    setLeaderAssistantStudentId(
      clsLeaders[1]?.studentId ?? clsStudents[1]?.id ?? clsStudents[0]?.id ?? '',
    )
  }, [leaderEditClass, configVersion])

  // Sync Class Usthad selector when assignUsthadClass changes
  useEffect(() => {
    const cu = CLASS_USTHADS.find((u) => u.className === assignUsthadClass)
    if (cu) setAssignUsthadStaffId(cu.staffId)
  }, [assignUsthadClass, configVersion])

  // Sync Usthad Profile Editor fields when editingUsthadId changes
  useEffect(() => {
    if (editingUsthadId === 'NEW') {
      setUsthadFormName('')
      setUsthadFormStaffId(`UST-${String(OFFICIAL_CLASS_USTHADS.length + 15).padStart(2, '0')}`)
      setUsthadFormDesignation('Class Usthad')
      setUsthadFormSpec('')
      setUsthadFormClasses([])
      return
    }
    const found = OFFICIAL_CLASS_USTHADS.find((u) => u.id === editingUsthadId)
    if (found) {
      setUsthadFormName(found.name)
      setUsthadFormStaffId(found.staffId)
      setUsthadFormDesignation(found.designation)
      setUsthadFormSpec(found.specialization)
      setUsthadFormClasses(getAssignedClassesForUsthad(found))
    }
  }, [editingUsthadId, configVersion])

  const lastTtEditClassRef = useRef<string>(ttEditClass)
  const isTimetableDirtyRef = useRef<boolean>(false)
  const lastActiveSemesterRef = useRef<1 | 2>(getActiveSemester())

  // Keep Timetable Editor semester tab synced if active semester changes externally
  useEffect(() => {
    const liveSem = getActiveSemester()
    if (liveSem !== lastActiveSemesterRef.current) {
      lastActiveSemesterRef.current = liveSem
      setTtEditSemesterTab(liveSem)
    }
  }, [configVersion])

  // Sync Timetable draft when ttEditClass changes, without clobbering unsaved edits during background sync
  useEffect(() => {
    const classChanged = ttEditClass !== lastTtEditClassRef.current
    if (classChanged || !isTimetableDirtyRef.current) {
      lastTtEditClassRef.current = ttEditClass
      setTtDraft(
        JSON.parse(JSON.stringify(getClassSemesterTimetableByClassName(ttEditClass))),
      )
    }
  }, [ttEditClass, configVersion])

  const [dailyPdfBusy, setDailyPdfBusy] = useState(false)
  const [pdfExportBusy, setPdfExportBusy] = useState<null | 'daily' | 'monthly' | 'yearly'>(null)
  const [pdfExportClass, setPdfExportClass] = useState<string>('ALL')
  const [pdfExportYear, setPdfExportYear] = useState<number>(() => new Date().getFullYear())
  const [pdfExportMonthIdx, setPdfExportMonthIdx] = useState<number>(() => new Date().getMonth())
  const [monitorView, setMonitorView] = useState<'classes' | 'attendance' | 'unheld'>('classes')
  const [showPeriodOverrideForm, setShowPeriodOverrideForm] = useState(false)
  const [expandedUsthadId, setExpandedUsthadId] = useState<string | null>(null)
  const [openPeriodsUsthadId, setOpenPeriodsUsthadId] = useState<string | null>(null)
  const [usthadToolPanel, setUsthadToolPanel] = useState<null | 'assign' | 'edit'>(null)
  const [showLeaderEditor, setShowLeaderEditor] = useState(false)
  const [studentToolPanel, setStudentToolPanel] = useState<null | 'add' | 'monthly' | 'leave'>(null)
  const [confirmRestoreDialog, setConfirmRestoreDialog] = useState<{
    variant?: 'delete' | 'restore' | 'confirm'
    title: string
    description: string
    confirmLabel?: string
    busyLabel?: string
    details?: ConfirmActionDialogDetail[]
    onConfirm: () => void | Promise<void>
  } | null>(null)
  const [confirmDialogBusy, setConfirmDialogBusy] = useState(false)

  const availablePdfYears = useMemo(
    () => getAvailableYears([pdfExportYear, new Date().getFullYear()]),
    [pdfExportYear],
  )

  const handleExportAttendanceVectorPdf = async (
    kind: 'daily' | 'monthly' | 'yearly',
    classOverride?: string,
  ) => {
    if (dailyPdfBusy || pdfExportBusy) return
    const targetClass = classOverride ?? pdfExportClass
    setDailyPdfBusy(true)
    setPdfExportBusy(kind)
    try {
      if (kind === 'daily') {
        await exportPrincipalDailyAttendanceVectorPdf({
          principalName: principal.name,
          dateIso: selectedDate,
          semester: getActiveSemester(),
          periodSubmissionsMap: periodSubmissions,
          filterClassName: targetClass === 'ALL' ? undefined : targetClass,
        })
      } else if (kind === 'monthly') {
        await exportPrincipalMonthlyAttendanceVectorPdf({
          principalName: principal.name,
          className: targetClass === 'ALL' ? 'ALL' : targetClass,
          year: pdfExportYear,
          monthIndex: pdfExportMonthIdx,
          overrides: attendanceOverrides,
          customNotices,
        })
      } else {
        await exportPrincipalYearlyAttendanceVectorPdf({
          principalName: principal.name,
          className: targetClass === 'ALL' ? 'ALL' : targetClass,
          year: pdfExportYear,
          overrides: attendanceOverrides,
          customNotices,
        })
      }
    } finally {
      setDailyPdfBusy(false)
      setPdfExportBusy(null)
    }
  }

  const handleExportCampusDailyAttendancePdf = async () => {
    await handleExportAttendanceVectorPdf('daily', 'ALL')
  }

  // Enrich all students across all 11 batches
  const enrichedCampusStudents = useMemo(() => {
    return students.map((st) => {
      const effective = getEffectiveStudentAttendance(st, attendanceOverrides, customNotices)
      const totalDays = effective.attendance.workingDays
      const overallRate =
        totalDays > 0 ? Math.round((effective.attendance.present / totalDays) * 1000) / 10 : 0
      const leaveEntries = campusLeaveMap[st.id] ?? []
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
        holidayTitle: holidayStatus.notice?.title ?? '',
        activeLeaveEntry: manualOnLeave ? latestEntry : null,
      }
    })
  }, [attendanceOverrides, customNotices, campusLeaveMap, configVersion, clockTick])

  // Selected class students & representative leader for ClassLeaderAttendanceCard
  const selectedClassUsthad = useMemo(
    () =>
      CLASS_USTHADS.find((u) => u.className === selectedClassName) ?? CLASS_USTHADS[0],
    [selectedClassName, configVersion],
  )

  const selectedClassStudents = useMemo(
    () => students.filter((s) => s.className === selectedClassName),
    [selectedClassName, configVersion],
  )

  const selectedClassRepresentativeStudent = useMemo(
    () => selectedClassStudents[0] ?? students[0],
    [selectedClassStudents, configVersion],
  )

  // Selected student for Monthly Attendance Editor
  const selectedStudent = useMemo(
    () => students.find((s) => s.id === selectedStudentId) ?? selectedClassStudents[0] ?? students[0],
    [selectedStudentId, selectedClassStudents, configVersion],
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

  const campusClosureStatus = useMemo(
    () => getActiveAcademyClosure(customNotices, undefined, clockTick),
    [customNotices, clockTick],
  )

  useEffect(() => {
    if (selectedMonthRecord && selectedStudent) {
      setEditPresent(selectedMonthRecord.present)
      setEditAbsent(selectedMonthRecord.absent)
      setEditLeave(selectedMonthRecord.leave)
      const existingOverride =
        attendanceOverrides[`${selectedStudent.id}__${selectedMonthRecord.id}`]
      setEditAbsentReason(existingOverride?.absentReason ?? ABSENT_REASONS[0])
      setEditLeaveReason(existingOverride?.leaveReason ?? ATTENDANCE_LEAVE_REASONS[0])
    }
  }, [selectedMonthRecord, selectedStudent, attendanceOverrides])

  const activeOnLeaveUsthads = useMemo(() => {
    void configVersion
    void periodSubmissions
    return loadActiveOnLeaveUsthads(undefined, customNotices, clockTick)
  }, [configVersion, periodSubmissions, customNotices, clockTick])

  // Build 11-Class Matrix for `selectedDate`
  const classMatrixRows = useMemo(() => {
    const activeSemester = getActiveSemester()
    return CLASS_USTHADS.map((usthad) => {
      const batchStudents = enrichedCampusStudents.filter(
        (item) => item.student.className === usthad.className,
      )
      const repStudent = batchStudents[0]?.student ?? students[0]
      const timetable = getClassSemesterTimetable(repStudent)
      const semesterSlots =
        activeSemester === 1 ? timetable.semester1 : timetable.semester2
      const leaders = getClassLeadersForClass(usthad.className)

      const avgAttendance =
        batchStudents.length > 0
          ? Math.round(
              (batchStudents.reduce((acc, s) => acc + s.overallRate, 0) /
                batchStudents.length) *
                10,
            ) / 10
          : 0

      const onLeaveCount = batchStudents.filter((s) => s.isOnLeave).length
      const inCampusCount = batchStudents.length - onLeaveCount

      const periodCells = timetable.periods.map((p, idx) => {
        const periodIndex = idx + 1
        const slot = semesterSlots[idx] ?? {
          subject: 'General Study',
          teacher: usthad.shortName,
        }
        const isNonTeaching = isNonTeachingTimetableSlot(slot)
        const subKey = `${selectedDate}__${usthad.className}__${periodIndex}`
        const officialLeaveMatch = !isNonTeaching
          ? getOfficialHolidayForPeriod(usthad.className, selectedDate, p.time, customNotices)
          : null
        const sub = !isNonTeaching ? periodSubmissions[subKey] : undefined
        const usthadLeave =
          !isNonTeaching && !officialLeaveMatch
            ? getUsthadRegisteredLeaveForPeriod(slot.teacher, selectedDate, p.time)
            : null
        const isSubstituted = Boolean(
          !officialLeaveMatch &&
            (sub?.sessionStatus === 'substituted' || sub?.substituteUsthad),
        )
        const isAlreadyConducted = Boolean(
          !officialLeaveMatch &&
            sub &&
            sub.sessionStatus !== 'not-held' &&
            sub.sessionStatus !== 'substituted' &&
            Object.keys(sub.records ?? {}).length > 0,
        )
        const autoNotHeldByLeave = Boolean(
          !officialLeaveMatch && usthadLeave && !isSubstituted && !isAlreadyConducted,
        )
        const state:
          | 'conducted'
          | 'not-held'
          | 'substituted'
          | 'official-leave'
          | 'pending'
          | 'break' = isNonTeaching
          ? 'break'
          : officialLeaveMatch
            ? 'official-leave'
            : isSubstituted
              ? 'substituted'
              : autoNotHeldByLeave
                ? 'not-held'
                : sub
                  ? (sub.sessionStatus ?? 'conducted')
                  : 'pending'

        return {
          periodIndex,
          label: p.label,
          time: p.time,
          subject: slot.subject,
          regularTeacher: slot.teacher,
          isNonTeaching,
          submission: sub,
          usthadLeave,
          officialLeaveMatch,
          autoNotHeldByLeave,
          state,
        }
      })

      const conductedCount = periodCells.filter((c) => c.state === 'conducted').length
      const notHeldCount = periodCells.filter((c) => c.state === 'not-held').length
      const substitutedCount = periodCells.filter((c) => c.state === 'substituted').length
      const teachingPeriodsCount = periodCells.filter((c) => !c.isNonTeaching).length

      return {
        usthad,
        className: usthad.className,
        fullClassLabel: usthad.fullClassLabel,
        leaders,
        totalStudents: batchStudents.length,
        inCampusCount,
        onLeaveCount,
        avgAttendance,
        periodCells,
        teachingPeriodsCount,
        conductedCount,
        notHeldCount,
        substitutedCount,
      }
    })
  }, [enrichedCampusStudents, selectedDate, periodSubmissions, configVersion])

  // Campus-Wide Telemetry KPIs
  const campusMetrics = useMemo(() => {
    const totalStudents = enrichedCampusStudents.length
    const onLeaveNow = enrichedCampusStudents.filter((s) => s.isOnLeave).length
    const avgRate =
      totalStudents > 0
        ? Math.round(
            (enrichedCampusStudents.reduce((acc, s) => acc + s.overallRate, 0) /
              totalStudents) *
              10,
          ) / 10
        : 0

    let periodsConducted = 0
    let periodsNotHeld = 0
    let periodsSubstituted = 0
    let totalDailyPeriods = 0

    for (const row of classMatrixRows) {
      periodsConducted += row.conductedCount
      periodsNotHeld += row.notHeldCount
      periodsSubstituted += row.substitutedCount
      totalDailyPeriods += row.teachingPeriodsCount
    }

    return {
      totalBatches: CLASS_USTHADS.length,
      totalStudents,
      inCampusNow: totalStudents - onLeaveNow,
      onLeaveNow,
      avgRate,
      periodsConducted,
      periodsNotHeld,
      periodsSubstituted,
      totalDailyPeriods,
    }
  }, [enrichedCampusStudents, classMatrixRows])

  // All Unheld & Substituted Periods across the campus on `selectedDate`
  const unheldAndSubstitutedPeriods = useMemo(() => {
    const items: {
      row: (typeof classMatrixRows)[number]
      cell: (typeof classMatrixRows)[number]['periodCells'][number]
    }[] = []
    for (const row of classMatrixRows) {
      for (const cell of row.periodCells) {
        if (!cell.isNonTeaching && (cell.state === 'not-held' || cell.state === 'substituted')) {
          items.push({ row, cell })
        }
      }
    }
    return items
  }, [classMatrixRows])

  // Filtered students for Campus Directory
  const filteredDirectoryStudents = useMemo(() => {
    const q = directorySearch.trim().toLowerCase()
    return enrichedCampusStudents
      .filter((item) => {
        if (directoryClassFilter !== 'ALL' && item.student.className !== directoryClassFilter) {
          return false
        }
        if (directoryStatusFilter === 'academy' && item.isOnLeave) return false
        if (directoryStatusFilter === 'leave' && !item.isOnLeave) return false
        if (!q) return true
        return (
          item.student.name.toLowerCase().includes(q) ||
          item.student.admissionNo.toLowerCase().includes(q) ||
          item.student.className.toLowerCase().includes(q)
        )
      })
      .sort((a, b) => {
        if (directoryStatusFilter === 'leave') {
          const aMs = getActiveLeaveSortTimestampMs(a.activeLeaveEntry)
          const bMs = getActiveLeaveSortTimestampMs(b.activeLeaveEntry)
          if (bMs !== aMs) return bMs - aMs
          const createdDiff =
            (b.activeLeaveEntry?.createdAtMs ?? 0) - (a.activeLeaveEntry?.createdAtMs ?? 0)
          if (createdDiff !== 0) return createdDiff
        }
        return compareAcademyClassOrder(a.student.className, b.student.className)
      })
  }, [
    enrichedCampusStudents,
    directoryClassFilter,
    directoryStatusFilter,
    directorySearch,
  ])

  // Dirty-state checks for Principal Save buttons (prevent duplicate saves & sounds)
  const quickOverrideStatus = useMemo(() => {
    const subKey = `${selectedDate}__${quickClassName}__${quickPeriodIndex}`
    const existing = periodSubmissions[subKey]
    const isNotHeldUnchanged =
      existing?.sessionStatus === 'not-held' &&
      (existing.notHeldReason ?? NOT_HELD_REASONS[0]) === resolvedQuickNotHeldReason
    const resolvedSubUsthad =
      OFFICIAL_CLASS_USTHADS.find((u) => u.id === quickSubstituteUsthadId) ??
      OFFICIAL_CLASS_USTHADS.find((u) => u.className !== quickClassName) ??
      OFFICIAL_CLASS_USTHADS[0]
    const isSubstitutedUnchanged =
      existing?.sessionStatus === 'substituted' &&
      existing.substituteUsthad?.usthadId === resolvedSubUsthad?.id &&
      (existing.notHeldReason ?? NOT_HELD_REASONS[0]) === resolvedQuickNotHeldReason
    return { isNotHeldUnchanged, isSubstitutedUnchanged }
  }, [
    selectedDate,
    quickClassName,
    quickPeriodIndex,
    resolvedQuickNotHeldReason,
    quickSubstituteUsthadId,
    periodSubmissions,
    configVersion,
  ])

  const isClassUsthadChanged = useMemo(() => {
    const currentSlot = CLASS_USTHADS.find((u) => u.className === assignUsthadClass)
    if (!currentSlot) return true
    return currentSlot.staffId.toUpperCase() !== assignUsthadStaffId.trim().toUpperCase()
  }, [assignUsthadClass, assignUsthadStaffId, configVersion])

  const isUsthadProfileChanged = useMemo(() => {
    const cleanName = usthadFormName.trim()
    const cleanStaff = usthadFormStaffId.trim().toUpperCase()
    const cleanDesig = usthadFormDesignation.trim() || 'Class Usthad'
    const cleanSpec = usthadFormSpec.trim() || 'Islamic & Academic Studies'
    if (!cleanName || !cleanStaff) return false
    if (editingUsthadId === 'NEW') return true
    const current = OFFICIAL_CLASS_USTHADS.find((u) => u.id === editingUsthadId)
    if (!current) return true
    const currentAssigned = getAssignedClassesForUsthad(current)
    const assignedClassesChanged =
      usthadFormClasses.length !== currentAssigned.length ||
      usthadFormClasses.some((c) => !currentAssigned.includes(c))
    return (
      current.name !== cleanName ||
      current.staffId.toUpperCase() !== cleanStaff ||
      current.designation !== cleanDesig ||
      current.specialization !== cleanSpec ||
      assignedClassesChanged
    )
  }, [
    editingUsthadId,
    usthadFormName,
    usthadFormStaffId,
    usthadFormDesignation,
    usthadFormSpec,
    usthadFormClasses,
    configVersion,
  ])

  const isClassLeadersChanged = useMemo(() => {
    if (!leaderMainStudentId || !leaderAssistantStudentId) return false
    const currentLeaders = getClassLeadersForClass(leaderEditClass)
    return (
      currentLeaders[0]?.studentId !== leaderMainStudentId ||
      currentLeaders[1]?.studentId !== leaderAssistantStudentId
    )
  }, [leaderEditClass, leaderMainStudentId, leaderAssistantStudentId, configVersion])

  const isStudentFormValidAndChanged = useMemo(() => {
    const cleanName = studentFormName.trim()
    const cleanAdm = studentFormAdmissionNo.trim().toUpperCase()
    if (!cleanName || !cleanAdm) return false
    if (!editingStudentId) return true
    const existing = students.find((s) => s.id === editingStudentId)
    if (!existing) return true
    return (
      existing.name !== cleanName ||
      existing.admissionNo.toUpperCase() !== cleanAdm ||
      existing.className !== studentFormClass
    )
  }, [
    editingStudentId,
    studentFormName,
    studentFormAdmissionNo,
    studentFormClass,
    configVersion,
  ])

  const isPrincipalMonthAttendanceDirty = useMemo(() => {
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

  const isPrincipalLeaveActionDuplicate = useMemo(() => {
    const targetItem = enrichedCampusStudents.find(
      (item) => item.student.id === leaveStudentId,
    )
    if (!targetItem) return true
    if (leaveActionType === 'return') {
      return !targetItem.isOnLeave
    }
    return Boolean(targetItem.isOnLeave && !targetItem.isOfficialHoliday)
  }, [enrichedCampusStudents, leaveStudentId, leaveActionType])

  const isTimetableDirty = useMemo(() => {
    const saved = getClassSemesterTimetableByClassName(ttEditClass)
    return JSON.stringify(ttDraft) !== JSON.stringify(saved)
  }, [ttDraft, ttEditClass, configVersion])
  isTimetableDirtyRef.current = isTimetableDirty

  const isTimetableAtDefault = useMemo(() => {
    const def = getDefaultClassTimetable(ttEditClass)
    return JSON.stringify(ttDraft) === JSON.stringify(def)
  }, [ttDraft, ttEditClass])

  // Quick Mark Period as Not Held or Substituted from Principal Command Bar
  function handlePrincipalQuickPeriodAction(mode: 'not-held' | 'substituted' | 'conducted') {
    const targetRow =
      classMatrixRows.find((r) => r.className === quickClassName) ?? classMatrixRows[0]
    if (!targetRow) return
    const targetCell =
      targetRow.periodCells.find((p) => p.periodIndex === quickPeriodIndex) ??
      targetRow.periodCells[0]
    if (!targetCell) return

    const timeLock = getAttendancePeriodTimeLockStatus(selectedDate, targetCell.time)
    if (timeLock.isLocked) {
      setSessionActionToast(timeLock.message)
      window.setTimeout(() => setSessionActionToast(null), 5000)
      return
    }

    const subKey = `${selectedDate}__${targetRow.className}__${targetCell.periodIndex}`
    const existing = periodSubmissions[subKey]
    const nowIso = new Date().toISOString()
    const batchStudents = students.filter((s) => s.className === targetRow.className)

    if (mode === 'not-held') {
      if (!resolvedQuickNotHeldReason) {
        setSessionActionToast('Please enter a reason for Class Not Held.')
        window.setTimeout(() => setSessionActionToast(null), 4000)
        return
      }
      const newSub: PeriodAttendanceSubmission = {
        key: subKey,
        date: selectedDate,
        className: targetRow.className,
        periodIndex: targetCell.periodIndex,
        periodLabel: targetCell.label,
        periodTime: targetCell.time,
        subject: targetCell.subject,
        teacher: targetCell.regularTeacher,
        submittedByLeaderId: existing?.submittedByLeaderId ?? principal.staffId,
        submittedByName: existing?.submittedByName ?? principal.name,
        submittedByRole: existing?.submittedByRole ?? 'Principal',
        submittedAt: existing?.submittedAt ?? nowIso,
        ...(existing
          ? {
              lastEditedByName: principal.name,
              lastEditedByRole: 'Principal',
              lastEditedById: principal.staffId,
              lastEditedAt: nowIso,
              editCount: (existing.editCount ?? 0) + 1,
            }
          : { editCount: 0 }),
        records: {},
        reasons: {},
        sessionStatus: 'not-held',
        notHeldReason: resolvedQuickNotHeldReason,
        markedNotHeldBy: `Principal • ${principal.shortName}`,
      }
      const nextMap = { ...periodSubmissions, [subKey]: newSub }
      setPeriodSubmissions(nextMap)
      savePeriodAttendanceSubmissions(nextMap)
      setSessionActionToast(
        `${targetRow.className} • ${targetCell.label} (${targetCell.subject}) marked as "Class Not Held". Student attendance is locked.`,
      )
      setShowPeriodOverrideForm(false)
      window.setTimeout(() => setSessionActionToast(null), 5000)
      return
    }

    if (mode === 'substituted') {
      const subUsthad =
        OFFICIAL_CLASS_USTHADS.find((u) => u.id === quickSubstituteUsthadId) ??
        OFFICIAL_CLASS_USTHADS.find((u) => u.className !== targetRow.className) ??
        OFFICIAL_CLASS_USTHADS[0]

      const defaultRecords: Record<string, 'present' | 'absent' | 'leave'> = {}
      for (const st of batchStudents) {
        const leaveEntries = campusLeaveMap[st.id] ?? []
        const isLeave = leaveEntries[0]?.recordType === 'application'
        defaultRecords[st.id] = isLeave ? 'leave' : 'present'
      }

      const newSub: PeriodAttendanceSubmission = {
        key: subKey,
        date: selectedDate,
        className: targetRow.className,
        periodIndex: targetCell.periodIndex,
        periodLabel: targetCell.label,
        periodTime: targetCell.time,
        subject: targetCell.subject,
        teacher: `${subUsthad.shortName} (Substitute for ${targetCell.regularTeacher})`,
        submittedByLeaderId: existing?.submittedByLeaderId ?? principal.staffId,
        submittedByName: existing?.submittedByName ?? principal.name,
        submittedByRole: existing?.submittedByRole ?? 'Principal',
        submittedAt: existing?.submittedAt ?? nowIso,
        ...(existing
          ? {
              lastEditedByName: principal.name,
              lastEditedByRole: 'Principal',
              lastEditedById: principal.staffId,
              lastEditedAt: nowIso,
              editCount: (existing.editCount ?? 0) + 1,
            }
          : { editCount: 0 }),
        records:
          existing?.records && Object.keys(existing.records).length > 0
            ? existing.records
            : defaultRecords,
        reasons: existing?.reasons ?? {},
        sessionStatus: 'substituted',
        notHeldReason: resolvedQuickNotHeldReason || NOT_HELD_REASONS[0],
        markedNotHeldBy:
          existing?.markedNotHeldBy ?? `Principal • ${principal.shortName}`,
        substituteUsthad: {
          usthadId: subUsthad.id,
          usthadName: subUsthad.name,
          assignedBy: `Principal (${principal.shortName})`,
          assignedAt: nowIso,
        },
      }
      const nextMap = { ...periodSubmissions, [subKey]: newSub }
      setPeriodSubmissions(nextMap)
      savePeriodAttendanceSubmissions(nextMap)
      setSessionActionToast(
        `Assigned ${subUsthad.name} as Substitute Usthad for ${targetRow.className} • ${targetCell.label}. Attendance unlocked.`,
      )
      setShowPeriodOverrideForm(false)
      window.setTimeout(() => setSessionActionToast(null), 5000)
      return
    }
  }

  function handleAssignSubstituteToUnheldPeriod(
    className: string,
    periodIndex: number,
    usthadId: string,
  ) {
    const targetRow = classMatrixRows.find((r) => r.className === className)
    const targetCell = targetRow?.periodCells.find((c) => c.periodIndex === periodIndex)
    if (!targetRow || !targetCell) return

    const subKey = `${selectedDate}__${className}__${periodIndex}`
    const existing = periodSubmissions[subKey]
    const subUsthad =
      OFFICIAL_CLASS_USTHADS.find((u) => u.id === usthadId) ??
      OFFICIAL_CLASS_USTHADS.find((u) => u.className !== className) ??
      OFFICIAL_CLASS_USTHADS[0]

    const batchStudents = students.filter((s) => s.className === className)
    const defaultRecords: Record<string, 'present' | 'absent' | 'leave'> = {}
    for (const st of batchStudents) {
      const leaveEntries = campusLeaveMap[st.id] ?? []
      const isLeave = leaveEntries[0]?.recordType === 'application'
      defaultRecords[st.id] = isLeave ? 'leave' : 'present'
    }

    const nowIso = new Date().toISOString()
    const updatedSub: PeriodAttendanceSubmission = {
      key: subKey,
      date: selectedDate,
      className,
      periodIndex,
      periodLabel: targetCell.label,
      periodTime: targetCell.time,
      subject: targetCell.subject,
      teacher: `${subUsthad.shortName} (Substitute for ${targetCell.regularTeacher})`,
      submittedByLeaderId: existing?.submittedByLeaderId ?? principal.staffId,
      submittedByName: existing?.submittedByName ?? principal.name,
      submittedByRole: existing?.submittedByRole ?? 'Principal',
      submittedAt: existing?.submittedAt ?? nowIso,
      ...(existing
        ? {
            lastEditedByName: principal.name,
            lastEditedByRole: 'Principal',
            lastEditedById: principal.staffId,
            lastEditedAt: nowIso,
            editCount: (existing.editCount ?? 0) + 1,
          }
        : { editCount: 0 }),
      records:
        existing?.records && Object.keys(existing.records).length > 0
          ? existing.records
          : defaultRecords,
      reasons: existing?.reasons ?? {},
      sessionStatus: 'substituted',
      notHeldReason: existing?.notHeldReason ?? NOT_HELD_REASONS[0],
      markedNotHeldBy: existing?.markedNotHeldBy ?? `Principal • ${principal.shortName}`,
      substituteUsthad: {
        usthadId: subUsthad.id,
        usthadName: subUsthad.name,
        assignedBy: `Principal (${principal.shortName})`,
        assignedAt: nowIso,
      },
    }

    const nextMap = { ...periodSubmissions, [subKey]: updatedSub }
    setPeriodSubmissions(nextMap)
    savePeriodAttendanceSubmissions(nextMap)
    setSessionActionToast(
      `Assigned ${subUsthad.name} as Substitute Usthad for ${className} • ${targetCell.label}. Student attendance unlocked.`,
    )
    window.setTimeout(() => setSessionActionToast(null), 5000)
  }

  function handleRestoreNormalPeriod(className: string, periodIndex: number) {
    const targetRow = classMatrixRows.find((r) => r.className === className)
    const targetCell = targetRow?.periodCells.find((c) => c.periodIndex === periodIndex)
    if (!targetRow || !targetCell) return

    const subKey = `${selectedDate}__${className}__${periodIndex}`
    const existing = periodSubmissions[subKey]
    const batchStudents = students.filter((s) => s.className === className)
    const defaultRecords: Record<string, 'present' | 'absent' | 'leave'> = {}
    for (const st of batchStudents) {
      const leaveEntries = campusLeaveMap[st.id] ?? []
      const isLeave = leaveEntries[0]?.recordType === 'application'
      defaultRecords[st.id] = isLeave ? 'leave' : 'present'
    }

    const nowIso = new Date().toISOString()
    const updatedSub: PeriodAttendanceSubmission = {
      key: subKey,
      date: selectedDate,
      className,
      periodIndex,
      periodLabel: targetCell.label,
      periodTime: targetCell.time,
      subject: targetCell.subject,
      teacher: targetCell.regularTeacher,
      submittedByLeaderId: existing?.submittedByLeaderId ?? principal.staffId,
      submittedByName: existing?.submittedByName ?? principal.name,
      submittedByRole: existing?.submittedByRole ?? 'Principal',
      submittedAt: existing?.submittedAt ?? nowIso,
      ...(existing
        ? {
            lastEditedByName: principal.name,
            lastEditedByRole: 'Principal',
            lastEditedById: principal.staffId,
            lastEditedAt: nowIso,
            editCount: (existing.editCount ?? 0) + 1,
          }
        : { editCount: 0 }),
      records: defaultRecords,
      reasons: {},
      sessionStatus: 'conducted',
    }

    const nextMap = { ...periodSubmissions, [subKey]: updatedSub }
    setPeriodSubmissions(nextMap)
    savePeriodAttendanceSubmissions(nextMap)
    setSessionActionToast(
      `${className} • ${targetCell.label} restored to normal status (Conducted).`,
    )
    window.setTimeout(() => setSessionActionToast(null), 4000)
  }

  function handleSaveMonthAttendance(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selectedStudent || !selectedMonthRecord || !isPrincipalMonthAttendanceDirty) return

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
    setAttendanceSavedToast(
      `Updated ${selectedMonthRecord.month} ${selectedMonthRecord.year} attendance for ${selectedStudent.name} (${selectedStudent.className}).`,
    )
    setStudentToolPanel(null)
    window.setTimeout(() => setAttendanceSavedToast(null), 4000)
  }

  async function recordPrincipalLeaveOrReturn(
    targetStudent: Student,
    recordType: 'application' | 'return',
    reasonText: string,
    detailsText: string,
    overrideDateTime?: { dateString: string; timeString: string },
  ): Promise<boolean> {
    const classHoliday = isClassOnOfficialHolidayNowOrDate(
      targetStudent.className,
      undefined,
      customNotices,
    )
    if (classHoliday.isHoliday) {
      setLeaveSavedToast(
        `Official Holiday active for Class ${targetStudent.className} (${classHoliday.notice?.title || 'Academy Leave'}). Leave registration is locked.`,
      )
      window.setTimeout(() => setLeaveSavedToast(null), 5000)
      return false
    }

    const safeStudentId = sanitizeId(targetStudent.id)
    const activeUid = firebaseUser ? firebaseUser.uid : `portal_${safeStudentId}`
    const { dateString, timeString } = overrideDateTime ?? formatNowParts()

    if (overrideDateTime && isLeaveDateTimeInFuture(dateString, timeString)) {
      setLeaveSavedToast('Future date or time cannot be selected for leave or return.')
      window.setTimeout(() => setLeaveSavedToast(null), 4500)
      return false
    }

    const existingBefore = loadStudentLeaveEntriesFromStorage(targetStudent.id)
    if (recordType === 'return' && existingBefore[0]?.recordType === 'application') {
      const returnMs = parseLeaveDateTimeToMs(dateString, timeString) ?? Date.now()
      const cooldown = getLeaveReturnCooldownStatus(existingBefore[0], returnMs)
      if (cooldown.blocked) {
        setLeaveSavedToast(
          `Campus return unlocks 1 hour after leave departure (${cooldown.remainingMinutes} min left, after ${cooldown.unlockAtFormatted}).`,
        )
        window.setTimeout(() => setLeaveSavedToast(null), 5000)
        return false
      }
    }

    const recordId = sanitizeId(`leave_${safeStudentId}_${Date.now()}`)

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
      recordedById: getCanonicalUsthadId(principal.usthadId || principal.id),
      recordedByName: principal.name,
      recordedByRole: 'Principal',
      status: 'recorded',
      createdAtMs: Date.now(),
      syncedToCloud: true,
    }

    const existing = loadStudentLeaveEntriesFromStorage(targetStudent.id)
    const updated = [newEntry, ...existing]
    saveStudentLeaveEntriesToStorage(targetStudent.id, updated)
    refreshAllCampusData()

    publishCampusNotification({
      type: 'leave',
      category: 'student-leave-exec-only',
      targetRecipientIds: getStudentLeaveExecutiveRecipientIds(principal.id),
      targetStaffOnly: true,
      title:
        recordType === 'return'
          ? `Campus Return • ${targetStudent.name}`
          : `Student Leave • ${targetStudent.name}`,
      message:
        recordType === 'return'
          ? `${targetStudent.name} (${targetStudent.className}) returned to campus on ${dateString} at ${timeString} — Returned by Principal ${principal.name}.`
          : `${targetStudent.name} (${targetStudent.className}) leave (${reasonText}) on ${dateString} at ${timeString} — Leave granted by Principal ${principal.name}.`,
      actorId: principal.id,
      actorName: principal.name,
      href: '#leave',
    })

    setLeaveSavedToast(
      recordType === 'return'
        ? `Recorded return for ${targetStudent.name} (${dateString} at ${timeString}).`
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
    return true
  }

  function handleRequestStudentLeaveFromAttendance(
    targetStu: Student,
    periodIndex: number,
  ) {
    setReturnToAttendanceContext({
      className: targetStu.className,
      periodIndex,
      studentName: targetStu.name,
    })
    setLeaveStudentId(targetStu.id)
    setLeaveActionType('application')
    resetPrincipalLeaveDateTimeToLive()
    setActiveTab('leave')
    window.setTimeout(() => {
      document.getElementById('principal-leave-form')?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      })
    }, 80)
  }

  function handleReturnBackToAttendance(ctx: {
    className: string
    periodIndex: number
  }) {
    setReturnToAttendanceContext(null)
    setLeaveStudentId('')
    setSelectedClassName(ctx.className)
    setRestoreExpandedPeriodIndex(ctx.periodIndex)
    setMonitorView('attendance')
    setActiveTab('monitor')
  }

  async function handleSubmitLeaveForm(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isPrincipalLeaveActionDuplicate) return
    const st = students.find((s) => s.id === leaveStudentId)
    if (!st) return
    const classHoliday = isClassOnOfficialHolidayNowOrDate(st.className, undefined, customNotices)
    if (classHoliday.isHoliday) {
      setLeaveSavedToast(
        `Official Holiday active for Class ${st.className}. Leave registration is locked.`,
      )
      window.setTimeout(() => setLeaveSavedToast(null), 4500)
      return
    }
    if (
      leaveActionType === 'application' &&
      leaveReason === LEAVE_OTHER_OPTION &&
      !leaveDetails.trim()
    ) {
      return
    }
    const dateString = `${leaveDate.day} ${leaveDate.month} ${leaveDate.year}`
    const timeString = `${leaveTime.hour}:${leaveTime.minute} ${leaveTime.period}`
    if (isLeaveDateTimeInFuture(dateString, timeString)) {
      setLeaveSavedToast('Future date or time is not allowed. Select current time or earlier.')
      window.setTimeout(() => setLeaveSavedToast(null), 4500)
      return
    }
    const latestEntry = (campusLeaveMap[st.id] ?? [])[0] ?? null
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
    const resolvedReason =
      leaveActionType === 'application' && leaveReason === LEAVE_OTHER_OPTION
        ? leaveDetails.trim()
        : leaveReason
    const resolvedDetails =
      leaveActionType === 'application' && leaveReason === LEAVE_OTHER_OPTION
        ? ''
        : leaveDetails.trim()
    const pendingReturnCtx = returnToAttendanceContext
    const saved = await recordPrincipalLeaveOrReturn(
      st,
      leaveActionType,
      resolvedReason,
      resolvedDetails,
      {
        dateString,
        timeString,
      },
    )
    if (!saved) return
    setLeaveStudentId('')
    setLeaveDetails('')
    setLeaveReason(leaveReasons[0])
    resetPrincipalLeaveDateTimeToLive()
    setStudentToolPanel(null)
    if (pendingReturnCtx) {
      handleReturnBackToAttendance(pendingReturnCtx)
    }
  }

  async function handleDeletePrincipalLeaveLog(entry: SavedLeaveEntry) {
    const existing = loadStudentLeaveEntriesFromStorage(entry.studentId)
    const updated = existing.filter((item) => item.id !== entry.id)
    saveStudentLeaveEntriesToStorage(entry.studentId, updated)
    refreshAllCampusData()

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

  async function handleUpdatePrincipalLeaveCycle(
    studentId: string,
    patch: LeaveCycleEditPatch,
  ) {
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
    refreshAllCampusData()
    setLeaveSavedToast('Leave record updated & synced to Firebase.')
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
    if (noticeTargetScope === 'high-school') return [...HIGH_SCHOOL_CLASS_NAMES]
    if (noticeTargetScope === 'bs-degree') return [...BS_DEGREE_CLASS_NAMES]
    return noticeCustomBatches.length > 0
      ? [...noticeCustomBatches]
      : [ALL_ACADEMY_CLASS_NAMES[0]]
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
    const parsedDeduct = Math.max(
      0,
      Math.min(25, Number.parseInt(holidayDaysDeducted, 10) || 0),
    )
    const resolvedTargets = getResolvedTargetClasses()
    const targetSummary = formatTargetClassesBadge(resolvedTargets)

    const newNotice: Notice = {
      id: `nt-principal-${Date.now()}`,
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
                return raw || '12:45 PM'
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
              announcedBy:
                holidayAnnouncedBy.trim() || `${principal.name} (Principal • ADM-001)`,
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
          ? `Published "${cleanTitle}" for ${targetSummary} — Campus stays Open; deducted ${parsedDeduct} days from Working Days & locked periods in the announced time window as Official Leave.`
          : `Published "${cleanTitle}" for ${targetSummary} — deducted ${parsedDeduct} days from Open Days & locked periods in the announced time window as Official Leave.`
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

    const primaryStudentId = sanitizeId(students[0]?.id ?? 'std-1')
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
      classBatch: kitabBatchLabel,
      language: kitabLanguage.trim() || 'Arabic & Malayalam',
      pages: parsedPages,
      storagePath: objectPath,
      pdfUrl: '',
      summary: cleanSummary,
      createdAtMs: Date.now(),
      isCustomUpload: true,
      syncedToCloud: Boolean(firebaseUser),
    }

    const pdfBlobToStore = attachedFile ?? buildKitabPdfBlob(newItem)
    void saveKitabPdfBlobLocally(kitabId, pdfBlobToStore)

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
    if (firebaseUser) {
      void withCloudTimeout(deleteDoc(doc(db, 'digitalKitabs', kitabId)), 3000).catch(() => {})
    }
  }

  function handleSignOut() {
    window.localStorage.removeItem('isAuthenticated')
    window.localStorage.removeItem('authRole')
    window.dispatchEvent(new Event('ics-logout'))
  }

  const principalNavItems: {
    id: ExecutiveTab
    label: string
    shortLabel: string
    icon: typeof Building2
  }[] = [
    {
      id: 'monitor',
      label: 'Monitor',
      shortLabel: 'Monitor',
      icon: Building2,
    },
    {
      id: 'people',
      label: 'Directory',
      shortLabel: 'Directory',
      icon: Users,
    },
    {
      id: 'leave',
      label: 'Leave',
      shortLabel: 'Leave',
      icon: ClipboardList,
    },
    {
      id: 'chat',
      label: 'Chat',
      shortLabel: 'Chat',
      icon: MessageCircle,
    },
    {
      id: 'notices',
      label: 'Notices',
      shortLabel: 'Notices',
      icon: Megaphone,
    },
    {
      id: 'library',
      label: 'Library',
      shortLabel: 'Library',
      icon: Library,
    },
  ]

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

        <nav aria-label="Principal Dashboard" className="flex flex-1 flex-col gap-1 p-4">
          <p className="px-3 pb-2 text-[0.7rem] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
            Principal Command
          </p>
          {principalNavItems.map((item) => {
            const isActive = activeTab === item.id
            const isChatItem = item.id === 'chat'
            const monitorNewUpdates = navBadges.attendance + navBadges.academic
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectExecutiveTab(item.id)}
                className={cn(
                  'group flex items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-left text-sm transition-all duration-150 active:scale-[0.98]',
                  isActive
                    ? isChatItem
                      ? INSTAGRAM_VIOLET_ACTIVE_SIDEBAR_CLASS
                      : 'bg-[#0095F6]/15 font-semibold text-foreground dark:bg-[#141A1F]'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                <span className="flex items-center gap-3">
                  <item.icon
                    className={cn(
                      'size-4.5 transition-colors',
                      isActive
                        ? isChatItem
                          ? 'text-white'
                          : 'text-[#0077CC] dark:text-[#0095F6]'
                        : isChatItem
                          ? 'group-hover:text-[#8B5CF6]'
                          : 'group-hover:text-[#0095F6]',
                    )}
                    strokeWidth={isActive ? 2.3 : 1.85}
                    aria-hidden="true"
                  />
                  <span>{item.label}</span>
                </span>
                {item.id === 'monitor' && campusMetrics.periodsNotHeld > 0 ? (
                  <span className="rounded-full bg-red-500/20 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-red-500">
                    {campusMetrics.periodsNotHeld}
                  </span>
                ) : item.id === 'monitor' && monitorNewUpdates > 0 ? (
                  <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-emerald-500 px-1.5 font-mono text-[11px] font-bold leading-none text-white tabular-nums shadow-xs">
                    {formatBadgeCount(monitorNewUpdates)}
                  </span>
                ) : null}
                {item.id === 'leave' && campusMetrics.onLeaveNow > 0 ? (
                  <span className="rounded-full bg-red-600 px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums text-white">
                    {campusMetrics.onLeaveNow}
                  </span>
                ) : item.id === 'leave' && navBadges.leave > 0 ? (
                  <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-emerald-500 px-1.5 font-mono text-[11px] font-bold leading-none text-white tabular-nums shadow-xs">
                    {formatBadgeCount(navBadges.leave)}
                  </span>
                ) : null}
                {item.id === 'chat' && navBadges.chat > 0 ? (
                  <span
                    className={cn(
                      'flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1.5 font-mono text-[11px] font-bold leading-none tabular-nums',
                      isActive
                        ? 'bg-white/25 text-white ring-1 ring-white/40'
                        : INSTAGRAM_VIOLET_BADGE_CLASS,
                    )}
                  >
                    {formatBadgeCount(navBadges.chat)}
                  </span>
                ) : null}
                {item.id === 'notices' && navBadges.notices > 0 ? (
                  <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-emerald-500 px-1.5 font-mono text-[11px] font-bold leading-none text-white tabular-nums shadow-xs">
                    {formatBadgeCount(navBadges.notices)}
                  </span>
                ) : null}
              </button>
            )
          })}
        </nav>

        <div className="p-4">
          <Link
            href="/"
            onClick={(event) => {
              event.preventDefault()
              handleSignOut()
            }}
            className="flex items-center gap-3 rounded-2xl px-3.5 py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-red-500/12 hover:text-red-500"
          >
            <LogOut className="size-4" aria-hidden="true" />
            Log out
          </Link>
        </div>
      </aside>

      {/* Top Sticky Header (Matches Student & Usthad Header with Profile Switcher) */}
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
            <div className="flex items-center gap-2">
              <p className="text-[0.7rem] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                Principal Dashboard
              </p>
              {campusClosureStatus.isClosed ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-red-500/15 px-2 py-0.5 text-[10px] font-bold text-red-600 dark:bg-red-500/20 dark:text-red-400">
                  <span className="size-1.5 rounded-full bg-red-500 animate-pulse" aria-hidden="true" />
                  {campusClosureStatus.isAllClasses
                    ? 'All Classes On Leave'
                    : `On Leave (${campusClosureStatus.affectedClasses.join(', ')})`}
                </span>
              ) : null}
            </div>
            <p className="text-sm font-medium text-foreground">
              Academic Year {new Date().getFullYear()} · All 11 Classes
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
            <AppUpdateButton />
            <CampusNotificationBell className="text-foreground/85 hover:text-foreground dark:text-white/90 dark:hover:text-white" />
            <UsthadAlarmSettingsButton
              usthadId={principal.usthadId}
              usthadName={principal.name}
              className="text-foreground/85 hover:text-foreground dark:text-white/90 dark:hover:text-white"
            />
            <ThemeToggle className="text-foreground/85 hover:text-foreground dark:text-white/90 dark:hover:text-white" />
            <PrincipalSwitcher principal={principal} />
          </div>
        </div>

        {/* Executive Section Switcher Bar (Desktop Only — Replaced by Bottom Navigation Bar on Phone/Tablet) */}
        <nav aria-label="Principal control sections" className="hidden border-t border-border/40 lg:block">
          <ul className="flex gap-1.5 overflow-x-auto px-3 py-2 md:px-8 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
            {principalNavItems.map((item) => (
              <li key={item.id} className="shrink-0">
                <button
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={cn(
                    'flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-medium transition-all whitespace-nowrap shrink-0 active:scale-95',
                    activeTab === item.id
                      ? 'bg-[#0095F6] text-white font-semibold'
                      : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                  )}
                >
                  <item.icon className="size-3.5" aria-hidden="true" />
                  <span>{item.shortLabel}</span>
                  {item.id === 'monitor' && campusMetrics.periodsNotHeld > 0 && (
                    <span
                      className={cn(
                        'rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums',
                        activeTab === 'monitor'
                          ? 'bg-red-600 text-white'
                          : 'bg-red-500/20 text-red-500',
                      )}
                    >
                      {campusMetrics.periodsNotHeld} Not Held
                    </span>
                  )}
                  {item.id === 'leave' && campusMetrics.onLeaveNow > 0 && (
                    <span
                      className={cn(
                        'rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums',
                        activeTab === 'leave'
                          ? 'bg-white text-[#0095F6]'
                          : 'bg-red-600 text-white',
                      )}
                    >
                      {campusMetrics.onLeaveNow}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </nav>
      </header>

      <div
        className={cn(
          'max-lg:flex-1 max-lg:min-h-0 max-lg:w-full',
          activeTab === 'chat'
            ? 'max-lg:flex max-lg:flex-col max-lg:overflow-hidden'
            : 'max-lg:overflow-y-auto max-lg:overflow-x-hidden max-lg:overscroll-y-contain',
        )}
      >
        <CampusNotificationBar />

        <main
          className={cn(
            'mx-auto flex w-full min-w-0 max-w-7xl flex-col lg:gap-6 lg:px-8 lg:py-8',
            activeTab === 'chat'
              ? 'max-lg:flex-1 max-lg:min-h-0 max-lg:w-full max-lg:max-w-none max-lg:gap-0 max-lg:p-0 max-lg:overflow-hidden'
              : 'gap-4 px-3.5 py-4 sm:gap-5 sm:px-5 sm:py-6 md:px-8 md:py-8',
          )}
        >
        {/* Compact Executive Header & Tap-to-Jump KPIs */}
        <section
          className={cn(
            'relative w-full min-w-0 overflow-hidden rounded-2xl bg-card p-4 sm:p-5',
            activeTab === 'chat'
              ? 'hidden'
              : activeTab !== 'monitor' && 'hidden lg:block',
          )}
        >
          <div className="flex flex-col justify-between gap-3 border-b border-border/40 pb-4 lg:flex-row lg:items-center">
            <div className="flex min-w-0 items-center gap-3">
              {principal.avatarUrl && (
                <ProfileInitialsAvatar
                  name={principal.name}
                  avatarUrl={principal.avatarUrl}
                  className="size-12 shrink-0 sm:size-14 shadow-sm"
                />
              )}
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#0095F6]/15 px-2.5 py-0.5 text-[10px] font-bold tracking-wider text-[#0077CC] uppercase dark:text-[#0095F6]">
                    <Award className="size-3" aria-hidden="true" />
                    Principal
                  </span>
                  <span className="text-[11px] font-medium text-muted-foreground tabular-nums">
                    {principal.assignedClassesLabel}
                  </span>
                  {activeOnLeaveUsthads[getCanonicalUsthadId(principal.usthadId)] ? (
                    <span className="inline-flex items-center rounded-full bg-red-600 px-2.5 py-0.5 text-[10px] font-bold tracking-wider text-white uppercase">
                      On Leave
                    </span>
                  ) : null}
                </div>
                <h1 className="mt-0.5 truncate font-display text-lg font-bold tracking-tight text-foreground sm:text-2xl">
                  {principal.name}
                </h1>
              </div>
            </div>

            {/* Compact Icon Quick Actions */}
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <CalendarDatePicker
                id="principal-global-date"
                value={clampAttendanceDateToToday(selectedDate)}
                disallowFuture
                maxDate={getLocalTodayIsoDate()}
                onChange={(nextIso) =>
                  setSelectedDate(clampAttendanceDateToToday(nextIso || getTodayDateString()))
                }
                ariaLabel="Select monitor date from calendar"
                title="Monitor Date"
                compact
                className="h-9 rounded-full border-0 bg-muted/70 px-3 text-xs"
              />
              <Button
                type="button"
                size="sm"
                disabled={dailyPdfBusy}
                onClick={() => void handleExportCampusDailyAttendancePdf()}
                className="h-9 rounded-full bg-foreground px-3 text-xs font-semibold text-background hover:bg-foreground/90"
                title="Download daily campus-wide attendance Vector PDF for all 11 classes"
              >
                {dailyPdfBusy ? (
                  <Loader2 className="mr-1 size-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Download className="mr-1 size-3.5" aria-hidden="true" />
                )}
                PDF
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  window.dispatchEvent(
                    new CustomEvent('ics-switch-role', {
                      detail: { role: 'usthad', usthadId: principal.usthadId },
                    }),
                  )
                }}
                className="h-9 rounded-full bg-[#0095F6] px-3 text-xs font-semibold text-white hover:bg-[#0077CC]"
              >
                <BookOpen className="mr-1 size-3.5" aria-hidden="true" />
                My Classes
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setActiveTab('notices')
                  setIsHolidayNotice(true)
                }}
                className="h-9 rounded-full px-3 text-xs font-semibold"
              >
                <CalendarClock className="mr-1 size-3.5" aria-hidden="true" />
                Holiday
              </Button>
            </div>
          </div>

          {/* Compact 6-KPI Grid (3x2 on phone, 6x1 on desktop) — Tap any KPI to jump */}
          <div className="mt-3.5 grid grid-cols-3 gap-2 sm:gap-2.5 lg:grid-cols-6">
            <button
              type="button"
              onClick={() => {
                setPeopleSubTab('students')
                setDirectoryClassFilter('ALL')
                setDirectoryStatusFilter('all')
                setStudentToolPanel(null)
                setActiveTab('people')
                window.setTimeout(() => {
                  document
                    .getElementById('principal-student-directory')
                    ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                }, 80)
              }}
              className="min-w-0 rounded-2xl bg-muted/45 p-2.5 text-left transition-colors hover:bg-muted/70 active:scale-[0.98] sm:p-3"
            >
              <p className="truncate text-[10px] font-bold tracking-wider text-muted-foreground uppercase">
                Students
              </p>
              <p className="mt-0.5 font-display text-xl font-bold text-foreground tabular-nums sm:text-2xl">
                {campusMetrics.totalStudents}
              </p>
              <p className="truncate text-[10px] text-muted-foreground tabular-nums">
                {campusMetrics.totalBatches} Classes
              </p>
            </button>

            <button
              type="button"
              onClick={() => {
                setPeopleSubTab('students')
                setDirectoryClassFilter('ALL')
                setDirectoryStatusFilter('academy')
                setStudentToolPanel(null)
                setActiveTab('people')
                window.setTimeout(() => {
                  document
                    .getElementById('principal-student-directory')
                    ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                }, 80)
              }}
              className="min-w-0 rounded-2xl bg-emerald-500/12 p-2.5 text-left transition-colors hover:bg-emerald-500/18 active:scale-[0.98] sm:p-3"
            >
              <p className="truncate text-[10px] font-bold tracking-wider text-emerald-700 uppercase dark:text-emerald-400">
                Present
              </p>
              <p className="mt-0.5 font-display text-xl font-bold text-emerald-700 tabular-nums dark:text-emerald-400 sm:text-2xl">
                {campusMetrics.avgRate}%
              </p>
              <p className="truncate text-[10px] text-muted-foreground tabular-nums">
                {campusMetrics.inCampusNow} In
              </p>
            </button>

            <button
              type="button"
              onClick={() => {
                setPeopleSubTab('students')
                setDirectoryClassFilter('ALL')
                setDirectoryStatusFilter('leave')
                setStudentToolPanel(null)
                setActiveTab('people')
                window.setTimeout(() => {
                  document
                    .getElementById('principal-student-directory')
                    ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                }, 80)
              }}
              className="min-w-0 rounded-2xl bg-red-500/12 p-2.5 text-left transition-colors hover:bg-red-500/20 active:scale-[0.98] sm:p-3"
            >
              <p className="truncate text-[10px] font-bold tracking-wider text-red-600 uppercase dark:text-red-400">
                On Leave
              </p>
              <p className="mt-0.5 font-display text-xl font-bold text-red-600 tabular-nums dark:text-red-400 sm:text-2xl">
                {campusMetrics.onLeaveNow}
              </p>
              <p className="truncate text-[10px] text-muted-foreground">
                Tap to Filter
              </p>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab('monitor')
                setMonitorView('attendance')
              }}
              className="min-w-0 rounded-2xl bg-muted/45 p-2.5 text-left transition-colors hover:bg-muted/70 active:scale-[0.98] sm:p-3"
            >
              <p className="truncate text-[10px] font-bold tracking-wider text-muted-foreground uppercase">
                Periods
              </p>
              <p className="mt-0.5 font-display text-xl font-bold text-foreground tabular-nums sm:text-2xl">
                {campusMetrics.periodsConducted}/{campusMetrics.totalDailyPeriods}
              </p>
              <p className="truncate text-[10px] text-muted-foreground">
                Done
              </p>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab('monitor')
                setMonitorView('unheld')
              }}
              className={cn(
                'min-w-0 rounded-2xl p-2.5 text-left transition-colors active:scale-[0.98] sm:p-3',
                campusMetrics.periodsNotHeld > 0
                  ? 'bg-red-500/15 hover:bg-red-500/22'
                  : 'bg-muted/45 hover:bg-muted/70',
              )}
            >
              <p
                className={cn(
                  'truncate text-[10px] font-bold tracking-wider uppercase',
                  campusMetrics.periodsNotHeld > 0
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-muted-foreground',
                )}
              >
                Not Held
              </p>
              <p
                className={cn(
                  'mt-0.5 font-display text-xl font-bold tabular-nums sm:text-2xl',
                  campusMetrics.periodsNotHeld > 0
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-foreground',
                )}
              >
                {campusMetrics.periodsNotHeld}
              </p>
              <p className="truncate text-[10px] text-muted-foreground">
                Missed
              </p>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab('monitor')
                setMonitorView('unheld')
              }}
              className="min-w-0 rounded-2xl bg-[#0095F6]/12 p-2.5 text-left transition-colors hover:bg-[#0095F6]/18 active:scale-[0.98] sm:p-3"
            >
              <p className="truncate text-[10px] font-bold tracking-wider text-[#0077CC] uppercase dark:text-[#0095F6]">
                Subbed
              </p>
              <p className="mt-0.5 font-display text-xl font-bold text-[#0077CC] tabular-nums dark:text-[#0095F6] sm:text-2xl">
                {campusMetrics.periodsSubstituted}
              </p>
              <p className="truncate text-[10px] text-muted-foreground">
                Covered
              </p>
            </button>
          </div>
        </section>

        {/* ==================== TAB 1: ICON-DRIVEN CAMPUS LIVE MONITOR ==================== */}
        {activeTab === 'monitor' && (
          <div className="flex w-full min-w-0 flex-col gap-4">
            {/* 3-Icon Quick View Switcher (Eliminates Endless Vertical Scrolling!) */}
            <div className="grid w-full min-w-0 grid-cols-3 gap-2 rounded-2xl bg-card p-2">
              <button
                type="button"
                onClick={() => setMonitorView('classes')}
                className={cn(
                  'flex min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-2 py-2.5 text-center transition-all active:scale-[0.97]',
                  monitorView === 'classes'
                    ? 'bg-[#0095F6] text-white shadow-xs'
                    : 'bg-muted/45 text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                <Building2 className="size-4.5 shrink-0" aria-hidden="true" />
                <span className="truncate text-[11px] font-bold">Classes (11)</span>
              </button>

              <button
                type="button"
                onClick={() => setMonitorView('attendance')}
                className={cn(
                  'flex min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-2 py-2.5 text-center transition-all active:scale-[0.97]',
                  monitorView === 'attendance'
                    ? 'bg-[#0095F6] text-white shadow-xs'
                    : 'bg-muted/45 text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                <ClipboardCheck className="size-4.5 shrink-0" aria-hidden="true" />
                <span className="truncate text-[11px] font-bold">
                  Attend · {selectedClassName}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setMonitorView('unheld')}
                className={cn(
                  'relative flex min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-2 py-2.5 text-center transition-all active:scale-[0.97]',
                  monitorView === 'unheld'
                    ? 'bg-[#0095F6] text-white shadow-xs'
                    : campusMetrics.periodsNotHeld > 0
                      ? 'bg-red-500/12 text-red-600 hover:bg-red-500/18 dark:text-red-400'
                      : 'bg-muted/45 text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                <ShieldAlert className="size-4.5 shrink-0" aria-hidden="true" />
                <span className="truncate text-[11px] font-bold">
                  Unheld {campusMetrics.periodsNotHeld > 0 ? `(${campusMetrics.periodsNotHeld})` : ''}
                </span>
              </button>
            </div>

            {/* CLASS-WISE ATTENDANCE VECTOR PDF DOWNLOADS (DAILY / MONTHLY / YEARLY) */}
            <div className="flex w-full min-w-0 flex-col gap-3 rounded-2xl bg-card p-3.5 sm:p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-[#0095F6]/12 text-[#0077CC] dark:text-[#0095F6]">
                    <FileText className="size-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[10px] font-bold tracking-wider text-[#0077CC] uppercase dark:text-[#0095F6]">
                      Vector PDF Reports
                    </p>
                    <h2 className="truncate font-display text-sm font-bold text-foreground">
                      Class Attendance Downloads (Daily · Monthly · Yearly)
                    </h2>
                  </div>
                </div>
                <span className="font-mono text-[11px] font-semibold text-muted-foreground tabular-nums">
                  {pdfExportClass === 'ALL' ? 'All 11 Classes' : `Class ${pdfExportClass}`}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <ThemeSelect
                  id="principal-pdf-class"
                  aria-label="Select Class for Attendance PDF"
                  value={pdfExportClass}
                  onChange={(e) => setPdfExportClass(e.target.value)}
                  className="h-9 w-full rounded-xl bg-muted/65 px-3 text-xs font-semibold text-foreground outline-none"
                >
                  <option value="ALL">All 11 Classes</option>
                  {ALL_ACADEMY_CLASS_NAMES.map((cls) => (
                    <option key={cls} value={cls}>
                      Class {cls}
                    </option>
                  ))}
                </ThemeSelect>

                <CalendarDatePicker
                  id="principal-pdf-daily-date"
                  value={clampAttendanceDateToToday(selectedDate)}
                  disallowFuture
                  maxDate={getLocalTodayIsoDate()}
                  onChange={(nextIso) =>
                    setSelectedDate(clampAttendanceDateToToday(nextIso || getTodayDateString()))
                  }
                  ariaLabel="Select Daily Date for Attendance PDF"
                  title="Daily Attendance PDF Date"
                  className="h-9 w-full rounded-xl border-0 bg-muted/65 px-3 text-xs"
                />

                <CalendarMonthYearPicker
                  id="principal-pdf-month-year"
                  value={`${pdfExportYear}-${String(pdfExportMonthIdx + 1).padStart(2, '0')}`}
                  year={pdfExportYear}
                  availableYears={availablePdfYears}
                  onChange={(nextVal, nextYear) => {
                    setPdfExportYear(nextYear)
                    const mPart = Number(nextVal.split('-')[1])
                    if (!Number.isNaN(mPart) && mPart >= 1 && mPart <= 12) {
                      setPdfExportMonthIdx(mPart - 1)
                    }
                  }}
                  ariaLabel="Select Month and Year for Monthly and Yearly Attendance PDF"
                  title="Monthly & Yearly PDF Period"
                  className="h-9 w-full rounded-xl border-0 bg-muted/65 px-3 text-xs"
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={Boolean(pdfExportBusy)}
                  onClick={() => void handleExportAttendanceVectorPdf('daily')}
                  className="h-9 w-full rounded-xl bg-foreground px-2.5 text-xs font-semibold text-background hover:bg-foreground/90"
                  title={`Download Daily Attendance Vector PDF for ${pdfExportClass === 'ALL' ? 'All 11 Classes' : `Class ${pdfExportClass}`} (${selectedDate})`}
                >
                  {pdfExportBusy === 'daily' ? (
                    <Loader2 className="mr-1.5 size-3.5 shrink-0 animate-spin" aria-hidden="true" />
                  ) : (
                    <Download className="mr-1.5 size-3.5 shrink-0" aria-hidden="true" />
                  )}
                  <span className="truncate">Daily PDF</span>
                </Button>

                <Button
                  type="button"
                  size="sm"
                  disabled={Boolean(pdfExportBusy)}
                  onClick={() => void handleExportAttendanceVectorPdf('monthly')}
                  className="h-9 w-full rounded-xl bg-[#0095F6] px-2.5 text-xs font-semibold text-white hover:bg-[#0077CC]"
                  title={`Download Monthly Attendance Vector PDF for ${pdfExportClass === 'ALL' ? 'All 11 Classes' : `Class ${pdfExportClass}`}`}
                >
                  {pdfExportBusy === 'monthly' ? (
                    <Loader2 className="mr-1.5 size-3.5 shrink-0 animate-spin" aria-hidden="true" />
                  ) : (
                    <CalendarDays className="mr-1.5 size-3.5 shrink-0" aria-hidden="true" />
                  )}
                  <span className="truncate">Monthly PDF</span>
                </Button>

                <Button
                  type="button"
                  size="sm"
                  disabled={Boolean(pdfExportBusy)}
                  onClick={() => void handleExportAttendanceVectorPdf('yearly')}
                  className="h-9 w-full rounded-xl bg-emerald-600 px-2.5 text-xs font-semibold text-white hover:bg-emerald-700"
                  title={`Download Yearly Attendance Vector PDF for ${pdfExportClass === 'ALL' ? 'All 11 Classes' : `Class ${pdfExportClass}`} (${pdfExportYear})`}
                >
                  {pdfExportBusy === 'yearly' ? (
                    <Loader2 className="mr-1.5 size-3.5 shrink-0 animate-spin" aria-hidden="true" />
                  ) : (
                    <CalendarCheck className="mr-1.5 size-3.5 shrink-0" aria-hidden="true" />
                  )}
                  <span className="truncate">Yearly PDF</span>
                </Button>
              </div>
            </div>

            {/* VIEW A: 11-CLASS COMPACT TAP GRID (Mobile) + MATRIX TABLE (Desktop) */}
            {monitorView === 'classes' && (
              <Panel
                id="campus-class-matrix"
                eyebrow="Classes"
                title="All 11 Classes"
                icon={Building2}
                action={
                  <Button
                    type="button"
                    size="sm"
                    disabled={dailyPdfBusy}
                    onClick={() => void handleExportCampusDailyAttendancePdf()}
                    className="h-8 rounded-full bg-foreground px-3 text-xs font-semibold text-background hover:bg-foreground/90"
                  >
                    {dailyPdfBusy ? (
                      <Loader2 className="mr-1.5 size-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Download className="mr-1.5 size-3.5" aria-hidden="true" />
                    )}
                    Daily PDF
                  </Button>
                }
              >
                {/* Mobile-First Zero-Overflow Compact Tap Cards */}
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:hidden">
                  {classMatrixRows.map((row) => {
                    const isSelected = row.className === selectedClassName
                    return (
                      <button
                        key={row.className}
                        type="button"
                        onClick={() => {
                          setSelectedClassName(row.className)
                          const firstSt = students.find((s) => s.className === row.className)
                          if (firstSt) setSelectedStudentId(firstSt.id)
                          setMonitorView('attendance')
                        }}
                        className={cn(
                          'flex w-full min-w-0 items-center justify-between gap-3 rounded-2xl px-3.5 py-3 text-left transition-all active:scale-[0.99]',
                          isSelected
                            ? 'bg-[#0095F6]/14 ring-1 ring-[#0095F6]/40'
                            : 'bg-muted/45 hover:bg-muted/70',
                        )}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span
                              className={cn(
                                'size-2 shrink-0 rounded-full',
                                row.notHeldCount > 0
                                  ? 'bg-red-500'
                                  : isSelected
                                    ? 'bg-[#0095F6]'
                                    : 'bg-emerald-500',
                              )}
                            />
                            <span className="font-display text-sm font-bold text-foreground">
                              {row.className}
                            </span>
                            <span className="text-[11px] font-medium text-muted-foreground tabular-nums">
                              · {row.totalStudents} std
                            </span>
                            {row.onLeaveCount > 0 && (
                              <span className="rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums">
                                {row.onLeaveCount} L
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 truncate text-xs text-muted-foreground">
                            {row.usthad.name}
                          </p>
                        </div>
                        <div className="flex shrink-0 flex-col items-end gap-0.5">
                          <span className="font-mono text-xs font-bold text-emerald-600 tabular-nums dark:text-emerald-400">
                            {row.avgAttendance}%
                          </span>
                          <span className="rounded-full bg-card px-2 py-0.5 text-[10px] font-bold text-foreground tabular-nums">
                            {row.conductedCount}/{row.teachingPeriodsCount} P
                          </span>
                        </div>
                      </button>
                    )
                  })}
                </div>

                {/* Desktop Full Matrix Table */}
                <div className="hidden w-full min-w-0 overflow-x-auto rounded-2xl bg-muted/40 lg:block">
                  <table className="w-full min-w-[920px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-border/40 bg-muted/50 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase whitespace-nowrap">
                        <th className="px-3.5 py-3 whitespace-nowrap">Class</th>
                        <th className="px-3.5 py-3 whitespace-nowrap">Class Usthad</th>
                        <th className="px-3.5 py-3 whitespace-nowrap">Class Leaders (CL &amp; ACL)</th>
                        <th className="px-3 py-3 text-right whitespace-nowrap">Students</th>
                        <th className="px-3 py-3 text-right whitespace-nowrap">Avg Rate</th>
                        <th className="px-3.5 py-3 text-center whitespace-nowrap">
                          Periods Status ({selectedDate})
                        </th>
                        <th className="px-3.5 py-3 text-right whitespace-nowrap">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/35">
                      {classMatrixRows.map((row) => {
                        const isSelected = row.className === selectedClassName
                        return (
                          <tr
                            key={row.className}
                            onClick={() => {
                              setSelectedClassName(row.className)
                              const firstSt = students.find((s) => s.className === row.className)
                              if (firstSt) setSelectedStudentId(firstSt.id)
                              setMonitorView('attendance')
                            }}
                            className={cn(
                              'cursor-pointer transition-colors hover:bg-muted/40',
                              isSelected && 'bg-[#0095F6]/[0.09]',
                            )}
                          >
                            <td className="px-3.5 py-3 whitespace-nowrap">
                              <div className="flex items-center gap-2">
                                <span
                                  className={cn(
                                    'size-2 shrink-0 rounded-full',
                                    row.notHeldCount > 0
                                      ? 'bg-red-500'
                                      : isSelected
                                        ? 'bg-[#0095F6]'
                                        : 'bg-emerald-500',
                                  )}
                                />
                                <div>
                                  <p className="font-display text-sm font-bold text-foreground whitespace-nowrap">
                                    {row.className}
                                  </p>
                                  <p className="text-[11px] text-muted-foreground tabular-nums whitespace-nowrap">
                                    {row.inCampusCount} In Campus • {row.onLeaveCount} Leave
                                  </p>
                                </div>
                              </div>
                            </td>

                            <td className="px-3.5 py-3 whitespace-nowrap">
                              <p className="font-semibold text-foreground whitespace-nowrap">{row.usthad.name}</p>
                              <p className="text-[11px] text-[#0077CC] dark:text-[#0095F6] tabular-nums whitespace-nowrap">
                                <span className="font-mono font-semibold">{row.usthad.staffId}</span> • {row.usthad.specialization.split('&')[0]}
                              </p>
                            </td>

                            <td className="px-3.5 py-3 whitespace-nowrap">
                              <div className="flex flex-col gap-0.5">
                                {row.leaders.map((cl) => (
                                  <span
                                    key={cl.leaderId}
                                    className="text-[11px] text-muted-foreground whitespace-nowrap"
                                  >
                                    <strong className="font-mono text-[#0077CC] dark:text-[#0095F6]">{cl.leaderId}:</strong>{' '}
                                    {cl.studentName}
                                  </span>
                                ))}
                              </div>
                            </td>

                            <td className="px-3 py-3 text-right font-mono font-semibold text-foreground tabular-nums">
                              {row.totalStudents}
                            </td>

                            <td className="px-3 py-3 text-right font-mono font-bold text-emerald-600 tabular-nums dark:text-emerald-400">
                              {row.avgAttendance}%
                            </td>

                            <td className="px-3.5 py-3">
                              <div className="flex flex-wrap items-center justify-center gap-1.5">
                                {row.periodCells.map((cell) => (
                                  <span
                                    key={cell.periodIndex}
                                    title={
                                      cell.state === 'official-leave' && cell.officialLeaveMatch
                                        ? `${cell.label}: Official Leave — ${cell.officialLeaveMatch.title} (${cell.officialLeaveMatch.scheduleLabel})`
                                        : `${cell.label}: ${cell.subject} (${cell.regularTeacher}) — ${cell.state.toUpperCase()}`
                                    }
                                    className={cn(
                                      'inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold tabular-nums',
                                      cell.state === 'break'
                                        ? 'bg-muted/60 text-muted-foreground/80'
                                        : cell.state === 'official-leave'
                                          ? 'bg-amber-500/20 text-amber-800 dark:text-amber-300'
                                          : cell.state === 'conducted'
                                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                                            : cell.state === 'not-held'
                                              ? 'bg-red-500/20 text-red-600 dark:text-red-400'
                                              : cell.state === 'substituted'
                                                ? 'bg-[#0095F6]/20 text-[#0077CC] dark:text-[#0095F6]'
                                                : 'bg-popover text-muted-foreground',
                                    )}
                                  >
                                    P{cell.periodIndex}
                                    {cell.state === 'break' &&
                                      (cell.subject.toLowerCase().includes('refreshment')
                                        ? ' Break'
                                        : ' Free')}
                                    {cell.state === 'official-leave' && ' Official'}
                                    {cell.state === 'conducted' && ' ✓'}
                                    {cell.state === 'not-held' && ' ✕'}
                                    {cell.state === 'substituted' && ' ⇄'}
                                  </span>
                                ))}
                              </div>
                            </td>

                            <td className="px-3.5 py-3 text-right">
                              <Button
                                type="button"
                                size="sm"
                                variant={isSelected ? 'default' : 'outline'}
                                onClick={(e) => {
                                  e.stopPropagation()
                                  setSelectedClassName(row.className)
                                  const firstSt = students.find((s) => s.className === row.className)
                                  if (firstSt) setSelectedStudentId(firstSt.id)
                                  setMonitorView('attendance')
                                }}
                                className="h-8 rounded-full px-3 text-xs font-semibold whitespace-nowrap"
                              >
                                Attendance
                              </Button>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </Panel>
            )}

            {/* VIEW B: CLASS PERIOD ATTENDANCE (Tap-to-Expand & Auto-Close) */}
            {monitorView === 'attendance' && (
              <div className="flex w-full min-w-0 flex-col gap-3">
                <div className="flex w-full min-w-0 flex-wrap items-center justify-between gap-2.5 rounded-2xl bg-card p-3.5">
                  <div className="min-w-0">
                    <p className="text-[10px] font-bold tracking-wider text-[#0077CC] uppercase dark:text-[#0095F6]">
                      Class Attendance
                    </p>
                    <h2 className="truncate font-display text-base font-bold text-foreground">
                      {selectedClassName} · {selectedClassUsthad.shortName}
                    </h2>
                  </div>

                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <ThemeSelect
                      id="switch-inspect-class"
                      aria-label="Switch Class"
                      value={selectedClassName}
                      onChange={(e) => {
                        setSelectedClassName(e.target.value)
                        const firstSt = students.find((s) => s.className === e.target.value)
                        if (firstSt) setSelectedStudentId(firstSt.id)
                      }}
                      className="h-9 rounded-full bg-muted px-3 text-xs font-semibold text-foreground outline-none"
                    >
                      {CLASS_USTHADS.map((u) => (
                        <option key={u.className} value={u.className}>
                          {u.className} ({u.shortName})
                        </option>
                      ))}
                    </ThemeSelect>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={Boolean(pdfExportBusy)}
                      onClick={() => void handleExportAttendanceVectorPdf('daily', selectedClassName)}
                      className="h-9 rounded-full px-3 text-xs font-semibold"
                      title={`Download Class ${selectedClassName} Daily Attendance Vector PDF`}
                    >
                      {pdfExportBusy === 'daily' ? (
                        <Loader2 className="mr-1 size-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Download className="mr-1 size-3.5" aria-hidden="true" />
                      )}
                      Daily
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={Boolean(pdfExportBusy)}
                      onClick={() => void handleExportAttendanceVectorPdf('monthly', selectedClassName)}
                      className="h-9 rounded-full px-3 text-xs font-semibold"
                      title={`Download Class ${selectedClassName} Monthly Attendance Vector PDF`}
                    >
                      {pdfExportBusy === 'monthly' ? (
                        <Loader2 className="mr-1 size-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <CalendarDays className="mr-1 size-3.5" aria-hidden="true" />
                      )}
                      Monthly
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={Boolean(pdfExportBusy)}
                      onClick={() => void handleExportAttendanceVectorPdf('yearly', selectedClassName)}
                      className="h-9 rounded-full px-3 text-xs font-semibold"
                      title={`Download Class ${selectedClassName} Yearly Attendance Vector PDF`}
                    >
                      {pdfExportBusy === 'yearly' ? (
                        <Loader2 className="mr-1 size-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <CalendarCheck className="mr-1 size-3.5" aria-hidden="true" />
                      )}
                      Yearly
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setTtEditClass(selectedClassName)
                        setPeopleSubTab('timetable')
                        setActiveTab('people')
                      }}
                      className="h-9 rounded-full px-3 text-xs font-semibold"
                    >
                      <CalendarClock className="mr-1.5 size-3.5" aria-hidden="true" />
                      Timetable
                    </Button>
                  </div>
                </div>

                <ClassLeaderAttendanceCard
                  leader={selectedClassRepresentativeStudent}
                  leaderId={principal.staffId}
                  eyebrowLabel={selectedClassName}
                  submittedByNameOverride={`${principal.name} (Principal)`}
                  highlightLeaderBadge={false}
                  actorRoleLabel="Principal"
                  controlledDate={clampAttendanceDateToToday(selectedDate)}
                  onControlledDateChange={(d) => setSelectedDate(clampAttendanceDateToToday(d))}
                  initialExpandedPeriodIndex={restoreExpandedPeriodIndex}
                  onRequestStudentLeaveRegistration={handleRequestStudentLeaveFromAttendance}
                />
              </div>
            )}

            {/* VIEW C: UNHELD PERIODS & SUBSTITUTE CONTROL */}
            {monitorView === 'unheld' && (
              <Panel
                id="unheld-periods-monitor"
                eyebrow="Periods"
                title="Unheld & Substitute"
                icon={ShieldAlert}
                action={
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => setShowPeriodOverrideForm((prev) => !prev)}
                    className={cn(
                      'h-8 rounded-full px-3 text-xs font-semibold',
                      showPeriodOverrideForm
                        ? 'bg-muted text-foreground hover:bg-muted/80'
                        : 'bg-[#0095F6] text-white hover:bg-[#0077CC]',
                    )}
                  >
                    {showPeriodOverrideForm ? (
                      <>
                        <X className="mr-1 size-3.5" aria-hidden="true" />
                        Close
                      </>
                    ) : (
                      <>
                        <Plus className="mr-1 size-3.5" aria-hidden="true" />
                        Override
                      </>
                    )}
                  </Button>
                }
              >
                <div className="flex min-w-0 flex-col gap-4">
                  {sessionActionToast && (
                    <p className="flex items-center gap-1.5 rounded-xl bg-emerald-500/12 px-3 py-2 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                      <Check className="size-4 shrink-0" aria-hidden="true" />
                      {sessionActionToast}
                    </p>
                  )}

                  {/* Collapsible Period Override Form (auto-closes on submit!) */}
                  {showPeriodOverrideForm && (
                    <div className="rounded-2xl bg-muted/45 p-3.5 sm:p-4">
                      <div className="mb-3 flex items-center justify-between gap-2">
                        <h3 className="text-xs font-bold tracking-wider text-foreground uppercase">
                          Period Override ({selectedDate})
                        </h3>
                        <button
                          type="button"
                          onClick={() => setShowPeriodOverrideForm(false)}
                          aria-label="Close Override Form"
                          className="flex size-7 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
                        >
                          <X className="size-4" aria-hidden="true" />
                        </button>
                      </div>

                      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                        <div className="flex min-w-0 flex-col gap-1.5">
                          <Label htmlFor="quick-class-select" className="text-xs">
                            Select Class
                          </Label>
                          <ThemeSelect
                            id="quick-class-select"
                            value={quickClassName}
                            onChange={(e) => setQuickClassName(e.target.value)}
                            className="h-10 rounded-xl bg-popover px-3 text-xs font-semibold text-foreground outline-none"
                          >
                            {CLASS_USTHADS.map((u) => (
                              <option key={u.className} value={u.className}>
                                {u.className} ({u.shortName})
                              </option>
                            ))}
                          </ThemeSelect>
                        </div>

                        <div className="flex min-w-0 flex-col gap-1.5">
                          <Label htmlFor="quick-period-select" className="text-xs">
                            Select Period
                          </Label>
                          <ThemeSelect
                            id="quick-period-select"
                            value={quickPeriodIndex}
                            onChange={(e) => setQuickPeriodIndex(Number(e.target.value))}
                            className="h-10 rounded-xl bg-popover px-3 text-xs font-semibold text-foreground outline-none"
                          >
                            {getClassSemesterTimetableByClassName(quickClassName).periods.map(
                              (pObj, idx) => {
                                const pIdx = idx + 1
                                const lock = getAttendancePeriodTimeLockStatus(selectedDate, pObj.time)
                                return (
                                  <option key={pIdx} value={pIdx} disabled={lock.isLocked}>
                                    {pObj.label} ({pObj.time})
                                    {lock.isLocked ? ` · Locked until ${lock.startLabel || pObj.time}` : ''}
                                  </option>
                                )
                              },
                            )}
                          </ThemeSelect>
                        </div>

                        <div className="flex min-w-0 flex-col gap-1.5">
                          <Label htmlFor="quick-reason-select" className="text-xs">
                            Reason
                          </Label>
                          <ThemeSelect
                            id="quick-reason-select"
                            value={quickNotHeldReason}
                            onChange={(e) => {
                              setQuickNotHeldReason(e.target.value)
                              if (e.target.value !== 'Other') {
                                setQuickNotHeldCustomReason('')
                              }
                            }}
                            className="h-10 rounded-xl bg-popover px-3 text-xs font-semibold text-foreground outline-none"
                          >
                            {NOT_HELD_REASONS.map((r) => (
                              <option key={r} value={r}>
                                {r}
                              </option>
                            ))}
                            <option value="Other">Other</option>
                          </ThemeSelect>
                          {quickNotHeldReason === 'Other' && (
                            <Input
                              type="text"
                              value={quickNotHeldCustomReason}
                              onChange={(e) => setQuickNotHeldCustomReason(e.target.value)}
                              placeholder="Enter reason for Class Not Held..."
                              className="h-9 rounded-xl text-xs"
                            />
                          )}
                        </div>

                        <div className="flex min-w-0 flex-col gap-1.5">
                          <Label htmlFor="quick-sub-select" className="text-xs">
                            Substitute Usthad
                          </Label>
                          <ThemeSelect
                            id="quick-sub-select"
                            value={quickSubstituteUsthadId}
                            onChange={(e) => setQuickSubstituteUsthadId(e.target.value)}
                            className="h-10 rounded-xl bg-popover px-3 text-xs font-semibold text-foreground outline-none"
                          >
                            <option value="">-- Select Substitute --</option>
                            {OFFICIAL_CLASS_USTHADS.map((u) => (
                              <option key={u.id} value={u.id}>
                                {u.name} ({u.staffId})
                              </option>
                            ))}
                          </ThemeSelect>
                        </div>
                      </div>

                      {(() => {
                        const selectedQuickPeriodObj =
                          getClassSemesterTimetableByClassName(quickClassName).periods[
                            quickPeriodIndex - 1
                          ]
                        const quickTimeLock = selectedQuickPeriodObj
                          ? getAttendancePeriodTimeLockStatus(
                              selectedDate,
                              selectedQuickPeriodObj.time,
                            )
                          : { isLocked: false, message: '' }
                        return (
                          <div className="mt-3.5 flex flex-col gap-2">
                            {quickTimeLock.isLocked && (
                              <p className="flex items-center gap-1.5 rounded-xl bg-amber-500/12 px-3 py-2 text-xs font-medium text-amber-800 dark:text-amber-300">
                                <Lock className="size-3.5 shrink-0" aria-hidden="true" />
                                {quickTimeLock.message}
                              </p>
                            )}
                            <div className="flex flex-wrap items-center justify-end gap-2">
                              <Button
                                type="button"
                                size="sm"
                                disabled={
                                  quickOverrideStatus.isNotHeldUnchanged ||
                                  quickTimeLock.isLocked ||
                                  !resolvedQuickNotHeldReason
                                }
                                onClick={() => handlePrincipalQuickPeriodAction('not-held')}
                                className="rounded-full bg-red-600 px-3.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                              >
                                <Ban className="mr-1.5 size-3.5" aria-hidden="true" />
                                {quickOverrideStatus.isNotHeldUnchanged
                                  ? 'Marked Not Held ✓'
                                  : 'Mark Not Held'}
                              </Button>

                              <Button
                                type="button"
                                size="sm"
                                disabled={
                                  quickOverrideStatus.isSubstitutedUnchanged ||
                                  quickTimeLock.isLocked
                                }
                                onClick={() => handlePrincipalQuickPeriodAction('substituted')}
                                className="rounded-full bg-[#0095F6] px-3.5 text-xs font-semibold text-white hover:bg-[#0077CC] disabled:opacity-50"
                              >
                                <UserCog className="mr-1.5 size-3.5" aria-hidden="true" />
                                {quickOverrideStatus.isSubstitutedUnchanged
                                  ? 'Sub Assigned ✓'
                                  : 'Assign Substitute'}
                              </Button>
                            </div>
                          </div>
                        )
                      })()}
                    </div>
                  )}

                  {/* Live Feed of Unheld & Substituted Periods */}
                  {unheldAndSubstitutedPeriods.length === 0 ? (
                    <div className="flex flex-col items-center justify-center gap-2 rounded-2xl bg-muted/40 px-4 py-7 text-center">
                      <CheckCircle2 className="size-7 text-emerald-500 dark:text-emerald-400" aria-hidden="true" />
                      <p className="text-sm font-semibold text-foreground">
                        No unheld periods for {selectedDate}.
                      </p>
                      <p className="max-w-md text-xs text-muted-foreground">
                        Tap Override above to mark a period not held or assign a Substitute Usthad.
                      </p>
                    </div>
                  ) : (
                    <div className="grid gap-3 md:grid-cols-2">
                      {unheldAndSubstitutedPeriods.map(({ row, cell }) => {
                        const subKey = `${selectedDate}__${row.className}__${cell.periodIndex}`
                        const isNotHeld = cell.state === 'not-held'
                        const defaultSubUsthadId =
                          substituteSelectionMap[subKey] ||
                          cell.submission?.substituteUsthad?.usthadId ||
                          (CLASS_USTHADS.find((u) => u.className !== row.className)?.id ??
                            CLASS_USTHADS[0].id)

                        return (
                          <div
                            key={subKey}
                            className={cn(
                              'flex min-w-0 flex-col justify-between gap-3 overflow-hidden rounded-2xl p-3.5',
                              isNotHeld ? 'bg-red-500/10' : 'bg-[#0095F6]/10',
                            )}
                          >
                            <div className="flex min-w-0 flex-col gap-1">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5">
                                  <span className="rounded-full bg-foreground/10 px-2.5 py-0.5 text-xs font-bold text-foreground">
                                    {row.className}
                                  </span>
                                  <span className="text-xs font-bold text-[#0077CC] uppercase dark:text-[#0095F6]">
                                    {cell.label}
                                  </span>
                                </div>
                                {isNotHeld ? (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-red-500/20 px-2 py-0.5 text-[10px] font-bold text-red-600 dark:text-red-300">
                                    <Lock className="size-3" aria-hidden="true" />
                                    Not Held
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-[#0095F6]/20 px-2 py-0.5 text-[10px] font-bold text-[#0077CC] dark:text-[#0095F6]">
                                    <UserCog className="size-3" aria-hidden="true" />
                                    Substituted
                                  </span>
                                )}
                              </div>

                              <h4 className="break-words font-display text-sm font-bold text-foreground">
                                {cell.subject}
                              </h4>
                              <p className="break-words text-xs text-muted-foreground">
                                {cell.regularTeacher} ·{' '}
                                {cell.autoNotHeldByLeave && cell.usthadLeave
                                  ? `Auto Not Held · Usthad On Leave (${cell.usthadLeave.reason})`
                                  : (cell.submission?.notHeldReason ?? NOT_HELD_REASONS[0])}
                              </p>
                              {cell.submission?.substituteUsthad && (
                                <p className="truncate text-xs font-semibold text-[#0077CC] dark:text-[#0095F6]">
                                  Sub: {cell.submission.substituteUsthad.usthadName}
                                </p>
                              )}
                            </div>

                            <div className="flex min-w-0 flex-col gap-2 border-t border-border/35 pt-2.5 sm:flex-row sm:items-center">
                              <ThemeSelect
                                aria-label={`Assign substitute Usthad for ${row.className} ${cell.label}`}
                                value={defaultSubUsthadId}
                                onChange={(e) =>
                                  setSubstituteSelectionMap((prev) => ({
                                    ...prev,
                                    [subKey]: e.target.value,
                                  }))
                                }
                                className="h-9 flex-1 rounded-xl bg-popover px-2.5 text-xs font-semibold text-foreground outline-none"
                              >
                                {OFFICIAL_CLASS_USTHADS.map((u) => (
                                  <option key={u.id} value={u.id}>
                                    Sub: {u.name}
                                  </option>
                                ))}
                              </ThemeSelect>

                              <div className="flex items-center gap-1.5">
                                <Button
                                  type="button"
                                  size="sm"
                                  disabled={
                                    cell.state === 'substituted' &&
                                    cell.submission?.substituteUsthad?.usthadId === defaultSubUsthadId
                                  }
                                  onClick={() =>
                                    handleAssignSubstituteToUnheldPeriod(
                                      row.className,
                                      cell.periodIndex,
                                      defaultSubUsthadId,
                                    )
                                  }
                                  className="h-9 flex-1 rounded-full bg-[#0095F6] px-3 text-xs font-semibold text-white hover:bg-[#0077CC] disabled:opacity-50 whitespace-nowrap sm:flex-none"
                                >
                                  {cell.state === 'substituted' &&
                                  cell.submission?.substituteUsthad?.usthadId === defaultSubUsthadId
                                    ? 'Assigned ✓'
                                    : 'Assign'}
                                </Button>

                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  onClick={() =>
                                    setConfirmRestoreDialog({
                                      title: `Restore ${row.className} · Period ${cell.periodIndex}?`,
                                      description: `This will clear the Not Held / Substitute override for ${row.className} Period ${cell.periodIndex} on ${selectedDate} and restore it to normal status.`,
                                      confirmLabel: 'Restore',
                                      onConfirm: () =>
                                        handleRestoreNormalPeriod(row.className, cell.periodIndex),
                                    })
                                  }
                                  className="h-9 rounded-full px-3 text-xs font-medium whitespace-nowrap"
                                >
                                  Restore
                                </Button>
                              </div>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              </Panel>
            )}
          </div>
        )}

        {/* ==================== TAB 2: USTHADS, LEADERS, STUDENTS & TIMETABLES ==================== */}
        {activeTab === 'people' && (
          <div className="flex w-full min-w-0 flex-col gap-4">
            {/* Compact 4-Icon Directory Switcher (Zero Overflow / Zero Wrap) */}
            <div className="grid w-full min-w-0 grid-cols-4 gap-1.5 rounded-2xl bg-card p-1.5 sm:gap-2 sm:p-2">
              <button
                type="button"
                onClick={() => setPeopleSubTab('usthads')}
                className={cn(
                  'flex min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-1.5 py-2.5 text-center transition-all active:scale-[0.97]',
                  peopleSubTab === 'usthads'
                    ? 'bg-[#0095F6] text-white shadow-xs'
                    : 'bg-muted/45 text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                <GraduationCap className="size-4.5 shrink-0" aria-hidden="true" />
                <span className="truncate text-[10px] font-bold sm:text-xs">Usthads</span>
              </button>

              <button
                type="button"
                onClick={() => setPeopleSubTab('leaders')}
                className={cn(
                  'flex min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-1.5 py-2.5 text-center transition-all active:scale-[0.97]',
                  peopleSubTab === 'leaders'
                    ? 'bg-[#0095F6] text-white shadow-xs'
                    : 'bg-muted/45 text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                <UserCheck className="size-4.5 shrink-0" aria-hidden="true" />
                <span className="truncate text-[10px] font-bold sm:text-xs">Leaders</span>
              </button>

              <button
                type="button"
                onClick={() => setPeopleSubTab('students')}
                className={cn(
                  'flex min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-1.5 py-2.5 text-center transition-all active:scale-[0.97]',
                  peopleSubTab === 'students'
                    ? 'bg-[#0095F6] text-white shadow-xs'
                    : 'bg-muted/45 text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                <Users className="size-4.5 shrink-0" aria-hidden="true" />
                <span className="truncate text-[10px] font-bold sm:text-xs">Students</span>
              </button>

              <button
                type="button"
                onClick={() => setPeopleSubTab('timetable')}
                className={cn(
                  'flex min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-1.5 py-2.5 text-center transition-all active:scale-[0.97]',
                  peopleSubTab === 'timetable'
                    ? 'bg-[#0095F6] text-white shadow-xs'
                    : 'bg-muted/45 text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                <CalendarClock className="size-4.5 shrink-0" aria-hidden="true" />
                <span className="truncate text-[10px] font-bold sm:text-xs">Timetable</span>
              </button>
            </div>

            {/* SUB-TAB 1: SUPREME SCHOLAR, MANAGER & COMPACT TAP-TO-EXPAND CLASS USTHADS */}
            {peopleSubTab === 'usthads' && (
              <div className="flex w-full min-w-0 flex-col gap-4">
                {/* Compact Top Leadership Row */}
                <div className="grid w-full min-w-0 gap-3 lg:grid-cols-2">
                  <div className="flex min-w-0 flex-col gap-2 overflow-hidden rounded-2xl bg-gradient-to-br from-[#0095F6]/14 via-card to-[#4F46E5]/8 p-3.5 sm:p-4">
                    <div className="flex min-w-0 items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#0095F6] px-2.5 py-0.5 text-[10px] font-bold tracking-wider text-white uppercase">
                        <Crown className="size-3" aria-hidden="true" />
                        {SHAIKHUNA_HAMZA_USTHAD.honorificTitle}
                      </span>
                      <span className="truncate text-[11px] font-medium text-muted-foreground">
                        Chief Mudarris
                      </span>
                    </div>
                    <h2 className="truncate font-display text-base font-bold text-foreground sm:text-lg">
                      {SHAIKHUNA_HAMZA_USTHAD.name}
                    </h2>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {SHAIKHUNA_HAMZA_USTHAD.valiyaBatches.map((batchName) => (
                        <button
                          key={batchName}
                          type="button"
                          onClick={() => {
                            setSelectedClassName(batchName)
                            setMonitorView('attendance')
                            setActiveTab('monitor')
                          }}
                          className="inline-flex items-center gap-1 rounded-full bg-[#0095F6]/15 px-2.5 py-1 text-[11px] font-bold text-[#0077CC] transition-all hover:bg-[#0095F6] hover:text-white active:scale-[0.97] dark:text-[#0095F6] dark:hover:text-white"
                        >
                          <BookOpen className="size-3" aria-hidden="true" />
                          {batchName}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex min-w-0 flex-col justify-between gap-2 overflow-hidden rounded-2xl bg-gradient-to-br from-amber-500/14 via-card to-card p-3.5 sm:p-4">
                    <div className="flex min-w-0 items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-500 px-2.5 py-0.5 text-[10px] font-bold tracking-wider text-white uppercase">
                        <Building2 className="size-3" aria-hidden="true" />
                        Manager
                      </span>
                      <span className="truncate text-[11px] font-medium text-muted-foreground">
                        Administration
                      </span>
                    </div>
                    <h2 className="truncate font-display text-base font-bold text-foreground sm:text-lg">
                      {ACADEMY_MANAGER.name}
                    </h2>
                    <p className="truncate text-xs text-muted-foreground">
                      {ACADEMY_MANAGER.designation}
                    </p>
                  </div>
                </div>

                {/* Toast notifications for Usthad actions */}
                {(usthadAssignToast || usthadProfileToast) && (
                  <div className="flex items-center justify-between gap-2 rounded-2xl bg-emerald-500/12 px-3.5 py-2.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    <span className="flex items-center gap-1.5 truncate">
                      <Check className="size-4 shrink-0" aria-hidden="true" />
                      {usthadAssignToast || usthadProfileToast}
                    </span>
                  </div>
                )}

                {/* Collapsible Tool Panels (Only shown when clicked, auto-close on Save!) */}
                {usthadToolPanel === 'assign' && (
                  <Panel
                    id="principal-assign-usthad-panel"
                    eyebrow="Faculty"
                    title="Assign Class Usthad"
                    icon={UserCog}
                    action={
                      <button
                        type="button"
                        onClick={() => setUsthadToolPanel(null)}
                        aria-label="Close"
                        className="flex size-8 items-center justify-center rounded-full bg-muted text-muted-foreground hover:text-foreground"
                      >
                        <X className="size-4" aria-hidden="true" />
                      </button>
                    }
                  >
                    <form
                      onSubmit={(e) => {
                        e.preventDefault()
                        if (!isClassUsthadChanged) return
                        assignClassUsthadByPrincipal(assignUsthadClass, assignUsthadStaffId)
                        refreshAllCampusData()
                        setUsthadAssignToast(`Class ${assignUsthadClass} Usthad updated!`)
                        setUsthadToolPanel(null)
                        setTimeout(() => setUsthadAssignToast(null), 4000)
                      }}
                      className="flex flex-col gap-3.5"
                    >
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="flex min-w-0 flex-col gap-1.5">
                          <Label htmlFor="pr-assign-usthad-class" className="text-xs">
                            Class
                          </Label>
                          <ThemeSelect
                            id="pr-assign-usthad-class"
                            value={assignUsthadClass}
                            onChange={(e) => setAssignUsthadClass(e.target.value)}
                            className="h-10 rounded-xl border border-input bg-background px-3 text-xs font-semibold text-foreground outline-none"
                          >
                            {ALL_ACADEMY_CLASS_NAMES.map((cls) => {
                              const currentCu = CLASS_USTHADS.find((u) => u.className === cls)
                              return (
                                <option key={cls} value={cls}>
                                  Class {cls} ({currentCu?.shortName ?? 'Usthad'})
                                </option>
                              )
                            })}
                          </ThemeSelect>
                        </div>

                        <div className="flex min-w-0 flex-col gap-1.5">
                          <Label htmlFor="pr-assign-usthad-staff" className="text-xs">
                            Usthad
                          </Label>
                          <ThemeSelect
                            id="pr-assign-usthad-staff"
                            value={assignUsthadStaffId}
                            onChange={(e) => setAssignUsthadStaffId(e.target.value)}
                            className="h-10 rounded-xl border border-input bg-background px-3 text-xs font-semibold text-foreground outline-none"
                          >
                            {OFFICIAL_CLASS_USTHADS.map((u) => (
                              <option key={u.id} value={u.staffId}>
                                {u.name} ({u.staffId})
                              </option>
                            ))}
                          </ThemeSelect>
                        </div>
                      </div>

                      <div className="flex items-center justify-end gap-2 pt-1">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setUsthadToolPanel(null)}
                          className="rounded-xl text-xs font-semibold"
                        >
                          Cancel
                        </Button>
                        <Button
                          type="submit"
                          size="sm"
                          disabled={!isClassUsthadChanged}
                          className="rounded-xl text-xs font-semibold disabled:opacity-50"
                        >
                          {isClassUsthadChanged ? 'Save' : 'Saved'}
                        </Button>
                      </div>
                    </form>
                  </Panel>
                )}

                {usthadToolPanel === 'edit' && (
                  <Panel
                    id="principal-edit-usthad-panel"
                    eyebrow="Faculty"
                    title={editingUsthadId === 'NEW' ? 'Add Usthad' : 'Edit Usthad'}
                    icon={GraduationCap}
                    action={
                      <button
                        type="button"
                        onClick={() => setUsthadToolPanel(null)}
                        aria-label="Close"
                        className="flex size-8 items-center justify-center rounded-full bg-muted text-muted-foreground hover:text-foreground"
                      >
                        <X className="size-4" aria-hidden="true" />
                      </button>
                    }
                  >
                    <form
                      onSubmit={(e) => {
                        e.preventDefault()
                        if (!isUsthadProfileChanged) return
                        saveUsthadProfileByPrincipal({
                          usthadId: editingUsthadId === 'NEW' ? undefined : editingUsthadId,
                          name: usthadFormName,
                          staffId: usthadFormStaffId,
                          designation: usthadFormDesignation,
                          specialization: usthadFormSpec,
                          assignedClassNames: usthadFormClasses,
                        })
                        refreshAllCampusData()
                        setUsthadProfileToast(
                          editingUsthadId === 'NEW'
                            ? `Added ${usthadFormName.trim()} (${usthadFormStaffId.trim()})!`
                            : `Updated ${usthadFormName.trim()}!`,
                        )
                        setUsthadToolPanel(null)
                        setTimeout(() => setUsthadProfileToast(null), 4000)
                      }}
                      className="flex flex-col gap-3.5"
                    >
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="flex min-w-0 flex-col gap-1.5">
                          <Label htmlFor="pr-edit-usthad-select" className="text-xs">
                            Usthad
                          </Label>
                          <ThemeSelect
                            id="pr-edit-usthad-select"
                            value={editingUsthadId}
                            onChange={(e) => setEditingUsthadId(e.target.value)}
                            className="h-10 rounded-xl border border-input bg-background px-3 text-xs font-semibold text-foreground outline-none"
                          >
                            {OFFICIAL_CLASS_USTHADS.map((u) => (
                              <option key={u.id} value={u.id}>
                                {u.name} ({u.staffId})
                              </option>
                            ))}
                            <option value="NEW">+ Add Usthad</option>
                          </ThemeSelect>
                        </div>

                        <div className="flex min-w-0 flex-col gap-1.5">
                          <Label htmlFor="pr-usthad-staff-id" className="text-xs">
                            Staff ID
                          </Label>
                          <Input
                            id="pr-usthad-staff-id"
                            required
                            value={usthadFormStaffId}
                            onChange={(e) => setUsthadFormStaffId(e.target.value)}
                            placeholder="e.g. UST-15"
                            className="h-10 rounded-xl font-mono text-xs"
                          />
                        </div>
                      </div>

                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="flex min-w-0 flex-col gap-1.5">
                          <Label htmlFor="pr-usthad-name" className="text-xs">
                            Full Name
                          </Label>
                          <Input
                            id="pr-usthad-name"
                            required
                            value={usthadFormName}
                            onChange={(e) => setUsthadFormName(e.target.value)}
                            placeholder="e.g. Usthad Yasir..."
                            className="h-10 rounded-xl text-xs"
                          />
                        </div>

                        <div className="flex min-w-0 flex-col gap-1.5">
                          <Label htmlFor="pr-usthad-designation" className="text-xs">
                            Designation
                          </Label>
                          <Input
                            id="pr-usthad-designation"
                            value={usthadFormDesignation}
                            onChange={(e) => setUsthadFormDesignation(e.target.value)}
                            placeholder="Class Usthad"
                            className="h-10 rounded-xl text-xs"
                          />
                        </div>
                      </div>

                      {/* Multi-Select Assigned Classes */}
                      <div className="flex flex-col gap-2">
                        <div className="flex items-center justify-between gap-2">
                          <Label className="text-xs">Assigned Classes (Multiple)</Label>
                          <div className="flex items-center gap-2">
                            <span className="text-[11px] font-semibold text-[#0077CC] dark:text-[#0095F6] tabular-nums">
                              {usthadFormClasses.length > 0
                                ? `${usthadFormClasses.length} selected`
                                : 'None'}
                            </span>
                            {usthadFormClasses.length > 0 && (
                              <button
                                type="button"
                                onClick={() => setUsthadFormClasses([])}
                                className="text-[11px] font-semibold text-muted-foreground hover:text-destructive"
                              >
                                Clear
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
                          {ALL_ACADEMY_CLASS_NAMES.map((cls) => {
                            const selected = usthadFormClasses.includes(cls)
                            return (
                              <button
                                key={`edit_u_cls_${cls}`}
                                type="button"
                                onClick={() =>
                                  setUsthadFormClasses((prev) =>
                                    prev.includes(cls)
                                      ? prev.filter((item) => item !== cls)
                                      : ALL_ACADEMY_CLASS_NAMES.filter(
                                          (name) => name === cls || prev.includes(name),
                                        ),
                                  )
                                }
                                className={cn(
                                  'flex items-center justify-center gap-1 rounded-xl px-2 py-2 text-xs font-semibold transition-all active:scale-[0.97]',
                                  selected
                                    ? 'bg-[#0095F6] text-white'
                                    : 'bg-muted/70 text-foreground hover:bg-muted',
                                )}
                              >
                                {selected ? <Check className="size-3.5 shrink-0" aria-hidden="true" /> : null}
                                <span>{cls}</span>
                              </button>
                            )
                          })}
                        </div>
                      </div>

                      <div className="flex min-w-0 flex-col gap-1.5">
                        <Label htmlFor="pr-usthad-spec" className="text-xs">
                          Subjects
                        </Label>
                        <Input
                          id="pr-usthad-spec"
                          value={usthadFormSpec}
                          onChange={(e) => setUsthadFormSpec(e.target.value)}
                          placeholder="e.g. Fath al-Mu’in, Nahw & Tafsir"
                          className="h-10 rounded-xl text-xs"
                        />
                      </div>

                      <div className="flex items-center justify-end gap-2 pt-1">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setUsthadToolPanel(null)}
                          className="rounded-xl text-xs font-semibold"
                        >
                          Cancel
                        </Button>
                        <Button
                          type="submit"
                          size="sm"
                          disabled={!isUsthadProfileChanged}
                          className="rounded-xl text-xs font-semibold disabled:opacity-50"
                        >
                          {editingUsthadId === 'NEW'
                            ? 'Add Usthad'
                            : isUsthadProfileChanged
                              ? 'Save'
                              : 'Saved'}
                        </Button>
                      </div>
                    </form>
                  </Panel>
                )}

                {/* Compact Tap-to-Expand Class Usthads List (Zero Right-Edge Clipping!) */}
                <Panel
                  id="principal-usthads-panel"
                  eyebrow="Faculty"
                  title={`Class Usthads (${OFFICIAL_CLASS_USTHADS.length})`}
                  icon={GraduationCap}
                  action={
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant={usthadToolPanel === 'assign' ? 'default' : 'outline'}
                        onClick={() =>
                          setUsthadToolPanel((prev) => (prev === 'assign' ? null : 'assign'))
                        }
                        className="h-8 rounded-full px-2.5 text-xs font-semibold"
                      >
                        <UserCog className="mr-1 size-3.5" aria-hidden="true" />
                        Assign
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant={usthadToolPanel === 'edit' ? 'default' : 'outline'}
                        onClick={() => {
                          if (usthadToolPanel === 'edit') {
                            setUsthadToolPanel(null)
                          } else {
                            setEditingUsthadId('NEW')
                            setUsthadToolPanel('edit')
                          }
                        }}
                        className="h-8 rounded-full px-2.5 text-xs font-semibold"
                      >
                        <Plus className="mr-1 size-3.5" aria-hidden="true" />
                        Add
                      </Button>
                    </div>
                  }
                >
                  <div className="grid w-full min-w-0 grid-cols-1 gap-2 md:grid-cols-2">
                    {OFFICIAL_CLASS_USTHADS.map((u) => {
                      const assignedClasses = getAssignedClassesForUsthad(u)
                      const primaryClass = assignedClasses[0] || u.className
                      const row =
                        classMatrixRows.find((r) => r.className === primaryClass) ??
                        classMatrixRows[0]
                      const isExpanded = expandedUsthadId === u.id
                      const isPeriodsOpen = isExpanded && openPeriodsUsthadId === u.id
                      const usthadActiveLeave = activeOnLeaveUsthads[getCanonicalUsthadId(u.id)]
                      const timeStats = computeUsthadTimeStats(u.id)

                      return (
                        <div
                          key={u.id}
                          className={cn(
                            'flex w-full min-w-0 flex-col overflow-hidden rounded-2xl transition-colors',
                            isPeriodsOpen && 'md:col-span-2',
                            isExpanded
                              ? 'bg-[#0095F6]/[0.08] ring-1 ring-[#0095F6]/30'
                              : u.isPrincipalRole
                                ? 'bg-[#0095F6]/[0.06]'
                                : 'bg-muted/45',
                          )}
                        >
                          <button
                            type="button"
                            aria-expanded={isExpanded}
                            onClick={() => {
                              setExpandedUsthadId((prev) => {
                                const next = prev === u.id ? null : u.id
                                if (next !== openPeriodsUsthadId) {
                                  setOpenPeriodsUsthadId(null)
                                }
                                return next
                              })
                            }}
                            className="flex w-full min-w-0 items-center justify-between gap-2.5 px-3 py-2.5 text-left active:scale-[0.99]"
                          >
                            <div className="flex min-w-0 flex-1 items-center gap-2.5">
                              <ProfileInitialsAvatar
                                name={u.name}
                                avatarUrl={u.avatarUrl}
                                className="size-10 shrink-0 text-xs"
                              />
                              <div className="min-w-0 flex-1">
                                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                                  <h3 className="break-words font-display text-sm font-bold leading-snug text-foreground">
                                    {u.name}
                                  </h3>
                                  {usthadActiveLeave && (
                                    <span className="shrink-0 rounded-full bg-red-600 px-2 py-0.5 text-[9px] font-bold text-white uppercase">
                                      On Leave
                                    </span>
                                  )}
                                  {u.institutionalRole && (
                                    <span className="shrink-0 rounded-full bg-[#0095F6]/15 px-1.5 py-0.5 text-[9px] font-bold text-[#0077CC] dark:text-[#0095F6]">
                                      {u.institutionalRole}
                                    </span>
                                  )}
                                </div>
                                <p className="mt-0.5 break-words text-[11px] text-muted-foreground tabular-nums">
                                  {u.staffId} ·{' '}
                                  {assignedClasses.length > 0
                                    ? assignedClasses.join(' & ')
                                    : 'Teaching Only'}
                                  {getCanonicalUsthadId(u.id) === getActiveStaffSecretaryUsthadId()
                                    ? ' · Secretary'
                                    : ''}
                                  {usthadActiveLeave
                                    ? ` · ${usthadActiveLeave.reason}`
                                    : ''}
                                </p>
                                <p className="mt-0.5 font-mono text-[10px] text-muted-foreground tabular-nums">
                                  <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                                    In Campus: {timeStats.inCampusLabel} ({timeStats.inCampusPercent}%)
                                  </span>
                                  {' · '}
                                  <span>Leave: {timeStats.leaveLabel}</span>
                                </p>
                              </div>
                            </div>

                            <div className="flex shrink-0 items-center gap-2">
                              <div className="text-right">
                                <span className="block font-mono text-xs font-bold text-emerald-600 tabular-nums dark:text-emerald-400">
                                  {row.conductedCount}/{row.teachingPeriodsCount}
                                </span>
                                <span className="block text-[10px] font-medium text-muted-foreground tabular-nums">
                                  {row.avgAttendance}%
                                </span>
                              </div>
                              <ChevronDown
                                className={cn(
                                  'size-4 shrink-0 text-muted-foreground transition-transform duration-150',
                                  isExpanded && 'rotate-180 text-[#0095F6]',
                                )}
                                aria-hidden="true"
                              />
                            </div>
                          </button>

                          {isExpanded && (
                            <div className="flex min-w-0 flex-col gap-2.5 border-t border-border/35 px-3 py-2.5">
                              <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-background/70 p-2 text-center">
                                <div>
                                  <p className="text-[10px] text-muted-foreground">In Campus</p>
                                  <p className="font-mono text-xs font-bold text-emerald-600 tabular-nums dark:text-emerald-400">
                                    {timeStats.inCampusLabel}
                                  </p>
                                </div>
                                <div>
                                  <p className="text-[10px] text-muted-foreground">Leave Time</p>
                                  <p className="font-mono text-xs font-bold text-foreground tabular-nums">
                                    {timeStats.leaveLabel}
                                  </p>
                                </div>
                                <div>
                                  <p className="text-[10px] text-muted-foreground">Leaves ({timeStats.monthLabel})</p>
                                  <p className="font-mono text-xs font-bold text-[#0077CC] tabular-nums dark:text-[#38BDF8]">
                                    {timeStats.leaveCount}
                                  </p>
                                </div>
                              </div>
                              <p className="truncate text-[11px] text-muted-foreground">
                                Subjects: <span className="font-medium text-foreground">{u.specialization}</span>
                              </p>

                              <div className="grid grid-cols-3 gap-1.5">
                                <button
                                  type="button"
                                  aria-expanded={isPeriodsOpen}
                                  onClick={() => {
                                    setOpenPeriodsUsthadId((prev) => (prev === u.id ? null : u.id))
                                  }}
                                  className={cn(
                                    'flex items-center justify-center gap-1 rounded-xl px-2 py-2 text-[11px] font-semibold active:scale-[0.97]',
                                    isPeriodsOpen
                                      ? 'bg-[#0077CC] text-white ring-2 ring-[#0095F6]/40'
                                      : 'bg-[#0095F6] text-white',
                                  )}
                                >
                                  <ClipboardCheck className="size-3.5 shrink-0" aria-hidden="true" />
                                  Periods
                                  <ChevronDown
                                    className={cn(
                                      'size-3 shrink-0 transition-transform duration-150',
                                      isPeriodsOpen && 'rotate-180',
                                    )}
                                    aria-hidden="true"
                                  />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDirectoryClassFilter(primaryClass)
                                    setPeopleSubTab('students')
                                    setOpenPeriodsUsthadId(null)
                                    setExpandedUsthadId(null)
                                  }}
                                  className="flex items-center justify-center gap-1 rounded-xl bg-card px-2 py-2 text-[11px] font-semibold text-foreground active:scale-[0.97]"
                                >
                                  <Users className="size-3.5 shrink-0" aria-hidden="true" />
                                  Students
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingUsthadId(u.id)
                                    setUsthadToolPanel('edit')
                                    setOpenPeriodsUsthadId(null)
                                    setExpandedUsthadId(null)
                                  }}
                                  className="flex items-center justify-center gap-1 rounded-xl bg-card px-2 py-2 text-[11px] font-semibold text-foreground active:scale-[0.97]"
                                >
                                  <Pencil className="size-3.5 shrink-0" aria-hidden="true" />
                                  Edit
                                </button>
                              </div>

                              {isPeriodsOpen && (
                                <UsthadMyPeriodsAttendancePanel
                                  usthad={u}
                                  initialDateIso={selectedDate}
                                  actorStaffId={principal.staffId}
                                  actorName={principal.name}
                                  actorShortName={principal.shortName}
                                  actorRoleLabel="Principal"
                                  periodSubmissionsMap={periodSubmissions}
                                  customNotices={customNotices}
                                  configVersion={configVersion}
                                  onSubmissionsUpdated={(nextMap) => setPeriodSubmissions(nextMap)}
                                  onClose={() => setOpenPeriodsUsthadId(null)}
                                />
                              )}

                              {u.isPrincipalRole && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    window.dispatchEvent(
                                      new CustomEvent('ics-switch-role', {
                                        detail: { role: 'usthad', usthadId: u.id },
                                      }),
                                    )
                                  }}
                                  className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#0095F6]/14 py-2 text-xs font-semibold text-[#0077CC] dark:text-[#0095F6]"
                                >
                                  <BookOpen className="size-3.5" aria-hidden="true" />
                                  Switch to Usthad View
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </Panel>
              </div>
            )}

            {/* SUB-TAB 2: 22 CLASS LEADERS */}
            {peopleSubTab === 'leaders' && (
              <div className="flex w-full min-w-0 flex-col gap-4">
                {leaderAdminToast && (
                  <div className="flex items-center gap-1.5 rounded-2xl bg-emerald-500/12 px-3.5 py-2.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    <Check className="size-4 shrink-0" aria-hidden="true" />
                    {leaderAdminToast}
                  </div>
                )}

                {/* Collapsible Class Leader Assignment Panel (auto-closes on Save!) */}
                {showLeaderEditor && (
                  <Panel
                    id="principal-leader-editor"
                    eyebrow="Leaders"
                    title="Change Class Leaders"
                    icon={UserCheck}
                    action={
                      <button
                        type="button"
                        onClick={() => setShowLeaderEditor(false)}
                        aria-label="Close"
                        className="flex size-8 items-center justify-center rounded-full bg-muted text-muted-foreground hover:text-foreground"
                      >
                        <X className="size-4" aria-hidden="true" />
                      </button>
                    }
                  >
                    <form
                      onSubmit={(e) => {
                        e.preventDefault()
                        if (!isClassLeadersChanged) return
                        assignClassLeadersByPrincipal({
                          className: leaderEditClass,
                          mainStudentId: leaderMainStudentId,
                          assistantStudentId: leaderAssistantStudentId,
                        })
                        refreshAllCampusData()
                        setLeaderAdminToast(`Class ${leaderEditClass} leaders updated!`)
                        setShowLeaderEditor(false)
                        setTimeout(() => setLeaderAdminToast(null), 4000)
                      }}
                      className="flex flex-col gap-3.5"
                    >
                      <div className="grid gap-3 sm:grid-cols-3">
                        <div className="flex min-w-0 flex-col gap-1.5">
                          <Label htmlFor="pr-leader-class" className="text-xs">
                            Class
                          </Label>
                          <ThemeSelect
                            id="pr-leader-class"
                            value={leaderEditClass}
                            onChange={(e) => setLeaderEditClass(e.target.value)}
                            className="h-10 rounded-xl border border-input bg-background px-3 text-xs font-semibold text-foreground outline-none"
                          >
                            {ALL_ACADEMY_CLASS_NAMES.map((cls) => (
                              <option key={cls} value={cls}>
                                Class {cls}
                              </option>
                            ))}
                          </ThemeSelect>
                        </div>

                        <div className="flex min-w-0 flex-col gap-1.5">
                          <Label htmlFor="pr-leader-main" className="text-xs text-lime">
                            Main Leader
                          </Label>
                          <ThemeSelect
                            id="pr-leader-main"
                            value={leaderMainStudentId}
                            onChange={(e) => setLeaderMainStudentId(e.target.value)}
                            className="h-10 rounded-xl border border-input bg-background px-3 text-xs font-semibold text-foreground outline-none"
                          >
                            {students
                              .filter((s) => s.className === leaderEditClass)
                              .map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.name} ({s.admissionNo})
                                </option>
                              ))}
                          </ThemeSelect>
                        </div>

                        <div className="flex min-w-0 flex-col gap-1.5">
                          <Label htmlFor="pr-leader-assistant" className="text-xs text-cyan">
                            Assistant Leader
                          </Label>
                          <ThemeSelect
                            id="pr-leader-assistant"
                            value={leaderAssistantStudentId}
                            onChange={(e) => setLeaderAssistantStudentId(e.target.value)}
                            className="h-10 rounded-xl border border-input bg-background px-3 text-xs font-semibold text-foreground outline-none"
                          >
                            {students
                              .filter((s) => s.className === leaderEditClass)
                              .map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.name} ({s.admissionNo})
                                </option>
                              ))}
                          </ThemeSelect>
                        </div>
                      </div>

                      <div className="flex items-center justify-end gap-2 pt-1">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setShowLeaderEditor(false)}
                          className="rounded-xl text-xs font-semibold"
                        >
                          Cancel
                        </Button>
                        <Button
                          type="submit"
                          size="sm"
                          disabled={!isClassLeadersChanged}
                          className="rounded-xl text-xs font-semibold disabled:opacity-50"
                        >
                          {isClassLeadersChanged ? 'Save' : 'Saved'}
                        </Button>
                      </div>
                    </form>
                  </Panel>
                )}

                <Panel
                  id="principal-leaders-panel"
                  eyebrow="Leaders"
                  title={`Class Leaders (${CLASS_LEADERS.length})`}
                  icon={UserCheck}
                  action={
                    <Button
                      type="button"
                      size="sm"
                      variant={showLeaderEditor ? 'default' : 'outline'}
                      onClick={() => setShowLeaderEditor((prev) => !prev)}
                      className="h-8 rounded-full px-3 text-xs font-semibold"
                    >
                      <UserCog className="mr-1 size-3.5" aria-hidden="true" />
                      Change
                    </Button>
                  }
                >
                  {/* Zero-Overflow Mobile Compact Cards */}
                  <div className="grid w-full min-w-0 grid-cols-1 gap-2 sm:grid-cols-2 lg:hidden">
                    {CLASS_LEADERS.map((cl) => {
                      const studentObj =
                        students.find((s) => s.id === cl.studentId) ?? students[0]
                      return (
                        <div
                          key={cl.leaderId}
                          className="flex w-full min-w-0 items-center justify-between gap-2.5 overflow-hidden rounded-2xl bg-muted/45 px-3 py-2.5"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-[11px] font-bold text-[#0077CC] dark:text-[#0095F6] tabular-nums">
                                {cl.leaderId}
                              </span>
                              <span
                                className={cn(
                                  'rounded-full px-1.5 py-0.5 text-[9px] font-bold',
                                  cl.roleTitle === 'Main Class Leader'
                                    ? 'bg-[#0095F6]/15 text-[#0077CC] dark:text-[#0095F6]'
                                    : 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400',
                                )}
                              >
                                {cl.roleTitle === 'Main Class Leader' ? 'Main' : 'Asst'}
                              </span>
                              <span className="text-[11px] font-bold text-foreground">
                                {cl.className}
                              </span>
                            </div>
                            <p className="mt-1 break-words text-xs font-semibold leading-snug text-foreground">
                              {cl.studentName}
                            </p>
                          </div>

                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              title="Change Leader"
                              aria-label={`Change leader for ${cl.className}`}
                              onClick={() => {
                                setLeaderEditClass(cl.className)
                                setShowLeaderEditor(true)
                              }}
                              className="flex size-8 items-center justify-center rounded-xl bg-card text-foreground active:scale-95"
                            >
                              <Pencil className="size-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              title="Parent PDF"
                              aria-label={`Parent PDF for ${cl.studentName}`}
                              onClick={() => setPdfReportStudent(studentObj)}
                              className="flex size-8 items-center justify-center rounded-xl bg-[#0095F6]/14 text-[#0077CC] dark:text-[#0095F6] active:scale-95"
                            >
                              <FileText className="size-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              title="Class Attendance"
                              aria-label={`Inspect ${cl.className}`}
                              onClick={() => {
                                setSelectedClassName(cl.className)
                                setMonitorView('attendance')
                                setActiveTab('monitor')
                              }}
                              className="flex size-8 items-center justify-center rounded-xl bg-[#0095F6] text-white active:scale-95"
                            >
                              <ClipboardCheck className="size-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      )
                    })}
                  </div>

                  {/* Desktop Table */}
                  <div className="hidden w-full min-w-0 overflow-x-auto rounded-2xl bg-muted/35 lg:block">
                    <table className="w-full min-w-[780px] border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-border/40 bg-muted/50 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                          <th className="px-4 py-3">Leader ID</th>
                          <th className="px-4 py-3">Role Title</th>
                          <th className="px-4 py-3">Student Name</th>
                          <th className="px-4 py-3">Admission No.</th>
                          <th className="px-4 py-3">Class</th>
                          <th className="px-4 py-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/40">
                        {CLASS_LEADERS.map((cl) => {
                          const studentObj =
                            students.find((s) => s.id === cl.studentId) ?? students[0]
                          return (
                            <tr key={cl.leaderId} className="hover:bg-muted/30">
                              <td className="px-4 py-3 font-mono font-bold text-[#0077CC] tabular-nums dark:text-[#0095F6]">
                                {cl.leaderId}
                              </td>
                              <td className="px-4 py-3">
                                <span
                                  className={cn(
                                    'rounded-full px-2.5 py-0.5 text-[11px] font-semibold',
                                    cl.roleTitle === 'Main Class Leader'
                                      ? 'bg-[#0095F6]/15 text-[#0077CC] dark:text-[#0095F6]'
                                      : 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400',
                                  )}
                                >
                                  {cl.roleTitle}
                                </span>
                              </td>
                              <td className="px-4 py-3 font-semibold text-foreground">
                                {cl.studentName}
                              </td>
                              <td className="px-4 py-3 font-mono text-muted-foreground tabular-nums">
                                {cl.admissionNo}
                              </td>
                              <td className="px-4 py-3 font-medium text-foreground">
                                {cl.className}
                              </td>
                              <td className="px-4 py-3 text-right">
                                <div className="flex items-center justify-end gap-2">
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    onClick={() => {
                                      setLeaderEditClass(cl.className)
                                      setShowLeaderEditor(true)
                                    }}
                                    className="h-8 rounded-full px-3 text-xs font-semibold"
                                  >
                                    Change
                                  </Button>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    onClick={() => setPdfReportStudent(studentObj)}
                                    className="h-8 rounded-full bg-[#0095F6]/12 px-3 text-xs font-semibold text-[#0077CC] hover:bg-[#0095F6]/20 dark:text-[#0095F6]"
                                  >
                                    <FileText className="mr-1 size-3.5" aria-hidden="true" />
                                    PDF
                                  </Button>
                                  <Button
                                    type="button"
                                    size="sm"
                                    onClick={() => {
                                      setSelectedClassName(cl.className)
                                      setMonitorView('attendance')
                                      setActiveTab('monitor')
                                    }}
                                    className="h-8 rounded-xl px-3 text-xs font-semibold"
                                  >
                                    Attendance
                                  </Button>
                                </div>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </Panel>
              </div>
            )}

            {/* SUB-TAB 3: ICON-DRIVEN STUDENTS DIRECTORY & COLLAPSIBLE TOOLS */}
            {peopleSubTab === 'students' && (
              <div className="flex w-full min-w-0 flex-col gap-4">
                {/* 3-Icon Student Tools Bar (Opens 1 tool at a time & auto-closes on Save!) */}
                <div className="grid w-full min-w-0 grid-cols-3 gap-2 rounded-2xl bg-card p-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (studentToolPanel === 'add' && !editingStudentId) {
                        setStudentToolPanel(null)
                      } else {
                        setEditingStudentId(null)
                        setStudentFormName('')
                        setStudentFormAdmissionNo(getNextSuggestedAdmissionNo(studentFormClass))
                        setStudentToolPanel('add')
                      }
                    }}
                    className={cn(
                      'flex min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-2 py-2.5 text-center transition-all active:scale-[0.97]',
                      studentToolPanel === 'add'
                        ? 'bg-[#0095F6] text-white shadow-xs'
                        : 'bg-muted/45 text-muted-foreground hover:bg-muted hover:text-foreground',
                    )}
                  >
                    <Plus className="size-4.5 shrink-0" aria-hidden="true" />
                    <span className="truncate text-[11px] font-bold">
                      {editingStudentId ? 'Edit Student' : 'Add Student'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setStudentToolPanel((prev) => (prev === 'monthly' ? null : 'monthly'))
                    }
                    className={cn(
                      'flex min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-2 py-2.5 text-center transition-all active:scale-[0.97]',
                      studentToolPanel === 'monthly'
                        ? 'bg-[#0095F6] text-white shadow-xs'
                        : 'bg-muted/45 text-muted-foreground hover:bg-muted hover:text-foreground',
                    )}
                  >
                    <CalendarCheck className="size-4.5 shrink-0" aria-hidden="true" />
                    <span className="truncate text-[11px] font-bold">Monthly Att.</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setStudentToolPanel((prev) => (prev === 'leave' ? null : 'leave'))
                    }
                    className={cn(
                      'flex min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-2 py-2.5 text-center transition-all active:scale-[0.97]',
                      studentToolPanel === 'leave'
                        ? 'bg-[#0095F6] text-white shadow-xs'
                        : 'bg-muted/45 text-muted-foreground hover:bg-muted hover:text-foreground',
                    )}
                  >
                    <ClipboardCheck className="size-4.5 shrink-0" aria-hidden="true" />
                    <span className="truncate text-[11px] font-bold">
                      Leave ({campusMetrics.onLeaveNow})
                    </span>
                  </button>
                </div>

                {/* Toast banner when any student tool saves & auto-closes */}
                {(studentAdminToast || attendanceSavedToast || leaveSavedToast) && (
                  <div className="flex items-center gap-1.5 rounded-2xl bg-emerald-500/12 px-3.5 py-2.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    <Check className="size-4 shrink-0" aria-hidden="true" />
                    <span className="truncate">
                      {studentAdminToast || attendanceSavedToast || leaveSavedToast}
                    </span>
                  </div>
                )}

                {/* Collapsible Tool 1: Add / Edit Student */}
                {studentToolPanel === 'add' && (
                  <Panel
                    id="principal-student-admission-editor"
                    eyebrow="Students"
                    title={editingStudentId ? 'Edit Student' : 'Add Student'}
                    icon={Plus}
                    action={
                      <button
                        type="button"
                        onClick={() => {
                          setEditingStudentId(null)
                          setStudentToolPanel(null)
                        }}
                        aria-label="Close"
                        className="flex size-8 items-center justify-center rounded-full bg-muted text-muted-foreground hover:text-foreground"
                      >
                        <X className="size-4" aria-hidden="true" />
                      </button>
                    }
                  >
                    <form
                      onSubmit={(e) => {
                        e.preventDefault()
                        if (!isStudentFormValidAndChanged) return
                        const cleanName = studentFormName.trim()
                        const cleanAdm = studentFormAdmissionNo.trim().toUpperCase()
                        const targetCls = studentFormClass
                        if (editingStudentId) {
                          const targetId = editingStudentId
                          const existingSt = students.find((s) => s.id === targetId)
                          const details: ConfirmActionDialogDetail[] = [
                            {
                              label: 'Student Name',
                              value:
                                existingSt && existingSt.name !== cleanName
                                  ? `${existingSt.name} → ${cleanName}`
                                  : cleanName,
                            },
                            {
                              label: 'Admission ID',
                              value:
                                existingSt && existingSt.admissionNo.toUpperCase() !== cleanAdm
                                  ? `${existingSt.admissionNo} → ${cleanAdm}`
                                  : cleanAdm,
                            },
                            {
                              label: 'Class',
                              value:
                                existingSt && existingSt.className !== targetCls
                                  ? `${existingSt.className} → ${targetCls}`
                                  : targetCls,
                            },
                          ]
                          setConfirmRestoreDialog({
                            variant: 'confirm',
                            title: 'Confirm Student Update?',
                            description:
                              'Please confirm these updated student details. Changes will be saved directly to Firebase and updated across all dashboards.',
                            confirmLabel: 'Confirm & Update',
                            busyLabel: 'Updating Firebase...',
                            details,
                            onConfirm: async () => {
                              updateStudentByPrincipal(targetId, {
                                name: cleanName,
                                admissionNo: cleanAdm,
                                className: targetCls,
                              })
                              const syncRes = await awaitLatestCampusConfigFirebaseSync()
                              refreshAllCampusData()
                              setEditingStudentId(null)
                              setStudentFormName('')
                              setStudentFormAdmissionNo(getNextSuggestedAdmissionNo(targetCls))
                              setStudentToolPanel(null)
                              setStudentAdminToast(
                                syncRes.synced
                                  ? `Updated ${cleanName} (${cleanAdm} • Class ${targetCls}) & synced to Firebase!`
                                  : `Updated ${cleanName} (${cleanAdm} • Class ${targetCls}). Will auto-sync to Firebase once online.`,
                              )
                              setTimeout(() => setStudentAdminToast(null), 4500)
                            },
                          })
                        } else {
                          setConfirmRestoreDialog({
                            variant: 'confirm',
                            title: 'Confirm New Student?',
                            description:
                              'Please confirm adding this student to the academy roster. This record will be saved directly to Firebase and shown across all dashboards.',
                            confirmLabel: 'Confirm & Add',
                            busyLabel: 'Saving to Firebase...',
                            details: [
                              { label: 'Student Name', value: cleanName },
                              { label: 'Admission ID', value: cleanAdm },
                              { label: 'Class', value: targetCls },
                            ],
                            onConfirm: async () => {
                              const created = addStudentByPrincipal({
                                name: cleanName,
                                admissionNo: cleanAdm,
                                className: targetCls,
                              })
                              const syncRes = await awaitLatestCampusConfigFirebaseSync()
                              refreshAllCampusData()
                              setStudentFormName('')
                              setStudentFormAdmissionNo(getNextSuggestedAdmissionNo(targetCls))
                              setStudentToolPanel(null)
                              setStudentAdminToast(
                                syncRes.synced
                                  ? `Added ${created.name} (${created.admissionNo}) to Class ${created.className} & synced to Firebase!`
                                  : `Added ${created.name} (${created.admissionNo}) to Class ${created.className}. Will auto-sync to Firebase once online.`,
                              )
                              setTimeout(() => setStudentAdminToast(null), 4500)
                            },
                          })
                        }
                      }}
                      className="flex flex-col gap-3.5"
                    >
                      <div className="grid gap-3 sm:grid-cols-3">
                        <div className="flex min-w-0 flex-col gap-1.5">
                          <Label htmlFor="pr-st-form-class" className="text-xs">
                            Class
                          </Label>
                          <ThemeSelect
                            id="pr-st-form-class"
                            value={studentFormClass}
                            onChange={(e) => {
                              const nextCls = e.target.value
                              setStudentFormClass(nextCls)
                              if (!editingStudentId) {
                                setStudentFormAdmissionNo(getNextSuggestedAdmissionNo(nextCls))
                              }
                            }}
                            className="h-10 rounded-xl border border-input bg-background px-3 text-xs font-semibold text-foreground outline-none"
                          >
                            {ALL_ACADEMY_CLASS_NAMES.map((cls) => (
                              <option key={cls} value={cls}>
                                Class {cls}
                              </option>
                            ))}
                          </ThemeSelect>
                        </div>

                        <div className="flex min-w-0 flex-col gap-1.5">
                          <Label htmlFor="pr-st-form-name" className="text-xs">
                            Full Name
                          </Label>
                          <Input
                            id="pr-st-form-name"
                            required
                            value={studentFormName}
                            onChange={(e) => setStudentFormName(e.target.value)}
                            placeholder="e.g. Muhammed Ameen. K"
                            className="h-10 rounded-xl text-xs"
                          />
                        </div>

                        <div className="flex min-w-0 flex-col gap-1.5">
                          <Label htmlFor="pr-st-form-adm" className="text-xs">
                            Admission No.
                          </Label>
                          <div className="flex items-center gap-1.5">
                            <Input
                              id="pr-st-form-adm"
                              required
                              value={studentFormAdmissionNo}
                              onChange={(e) => setStudentFormAdmissionNo(e.target.value)}
                              placeholder="e.g. ICS2K261427"
                              className="h-10 rounded-xl font-mono text-xs uppercase"
                            />
                            {!editingStudentId && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() =>
                                  setStudentFormAdmissionNo(
                                    getNextSuggestedAdmissionNo(studentFormClass),
                                  )
                                }
                                className="h-10 shrink-0 rounded-xl px-2.5 text-[11px] font-semibold"
                              >
                                Auto ID
                              </Button>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-end gap-2 pt-1">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setEditingStudentId(null)
                            setStudentFormName('')
                            setStudentFormAdmissionNo(
                              getNextSuggestedAdmissionNo(studentFormClass),
                            )
                            setStudentToolPanel(null)
                          }}
                          className="rounded-xl text-xs font-semibold"
                        >
                          Cancel
                        </Button>
                        <Button
                          type="submit"
                          size="sm"
                          disabled={!isStudentFormValidAndChanged}
                          className="rounded-xl text-xs font-semibold disabled:opacity-50"
                        >
                          <Plus className="mr-1 size-3.5" aria-hidden="true" />
                          {editingStudentId
                            ? isStudentFormValidAndChanged
                              ? 'Save'
                              : 'Saved'
                            : 'Add Student'}
                        </Button>
                      </div>
                    </form>
                  </Panel>
                )}

                {/* Collapsible Tool 2: Monthly Attendance Editor */}
                {studentToolPanel === 'monthly' && (
                  <Panel
                    id="principal-monthly-editor"
                    eyebrow="Attendance"
                    title="Monthly Attendance"
                    icon={CalendarCheck}
                    action={
                      <button
                        type="button"
                        onClick={() => setStudentToolPanel(null)}
                        aria-label="Close"
                        className="flex size-8 items-center justify-center rounded-full bg-muted text-muted-foreground hover:text-foreground"
                      >
                        <X className="size-4" aria-hidden="true" />
                      </button>
                    }
                  >
                    <form onSubmit={handleSaveMonthAttendance} className="flex flex-col gap-3.5">
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="flex min-w-0 flex-col gap-1.5">
                          <Label htmlFor="pr-edit-student" className="text-xs">
                            Select Student
                          </Label>
                          <ThemeSelect
                            id="pr-edit-student"
                            value={selectedStudentId}
                            onChange={(e) => setSelectedStudentId(e.target.value)}
                            className="h-10 rounded-xl border border-input bg-background px-3 text-xs font-semibold text-foreground outline-none"
                          >
                            {students.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name} ({s.admissionNo} · {s.className})
                              </option>
                            ))}
                          </ThemeSelect>
                        </div>

                        <div className="flex min-w-0 flex-col gap-1.5">
                          <span className="text-xs font-medium text-foreground">
                            Month &amp; Year
                          </span>
                          <MonthYearSelect
                            idPrefix="pr-edit-period"
                            disallowFuture
                            value={selectedMonthId}
                            year={selectedAttendanceYear}
                            onChange={(nextMonthId, nextYear) => {
                              setSelectedAttendanceYear(nextYear)
                              setSelectedMonthId(nextMonthId)
                            }}
                            selectClassName="h-10 rounded-xl border border-input bg-background px-2.5 text-xs font-semibold text-foreground outline-none"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-2 rounded-2xl bg-muted/50 p-3 text-xs">
                        <div className="flex flex-col">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                            Open Days
                          </span>
                          <span className="mt-0.5 font-display text-base font-bold text-foreground tabular-nums">
                            {selectedMonthRecord?.openDays ?? 30}
                          </span>
                          <span className="text-[10px] text-muted-foreground">
                            Campus Open
                          </span>
                        </div>
                        <div className="flex flex-col border-l border-border/40 pl-2.5">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                            Working
                          </span>
                          <span className="mt-0.5 font-display text-base font-bold text-foreground tabular-nums">
                            {editPresent + editAbsent + editLeave}
                          </span>
                          <span className="text-[10px] text-muted-foreground tabular-nums">
                            {selectedMonthRecord?.scheduledWorkingDays !== undefined
                              ? `Max ${selectedMonthRecord.scheduledWorkingDays}d`
                              : 'Class Days'}
                            {(selectedMonthRecord?.workingDaysExcluded ?? 0) > 0
                              ? ` (−${selectedMonthRecord?.workingDaysExcluded}d Leave)`
                              : ''}
                          </span>
                        </div>
                        <div className="flex flex-col border-l border-border/40 pl-2.5">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300">
                            Closed
                          </span>
                          <span className="mt-0.5 font-display text-base font-bold text-amber-700 tabular-nums dark:text-amber-300">
                            {selectedMonthRecord?.closedDays ?? 0}
                          </span>
                          <span className="text-[10px] text-muted-foreground">
                            Campus Leave
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-3">
                        <div className="flex min-w-0 flex-col gap-1.5">
                          <Label htmlFor="pr-present-days" className="text-xs text-emerald-600 dark:text-lime">
                            Present
                          </Label>
                          <Input
                            id="pr-present-days"
                            type="number"
                            min={0}
                            max={31}
                            value={editPresent}
                            onChange={(e) => setEditPresent(Number(e.target.value))}
                            className="h-10 rounded-xl font-mono tabular-nums"
                          />
                        </div>
                        <div className="flex min-w-0 flex-col gap-1.5">
                          <Label htmlFor="pr-absent-days" className="text-xs text-red-500">
                            Absent
                          </Label>
                          <Input
                            id="pr-absent-days"
                            type="number"
                            min={0}
                            max={31}
                            value={editAbsent}
                            onChange={(e) => setEditAbsent(Number(e.target.value))}
                            className="h-10 rounded-xl font-mono tabular-nums"
                          />
                        </div>
                        <div className="flex min-w-0 flex-col gap-1.5">
                          <Label htmlFor="pr-leave-days" className="text-xs text-amber-500">
                            Leave
                          </Label>
                          <Input
                            id="pr-leave-days"
                            type="number"
                            min={0}
                            max={31}
                            value={editLeave}
                            onChange={(e) => setEditLeave(Number(e.target.value))}
                            className="h-10 rounded-xl font-mono tabular-nums"
                          />
                        </div>
                      </div>

                      {editAbsent > 0 && (
                        <div className="flex min-w-0 flex-col gap-1.5">
                          <Label htmlFor="pr-absent-reason" className="text-xs text-red-500">
                            Absent Reason
                          </Label>
                          <ThemeSelect
                            id="pr-absent-reason"
                            value={editAbsentReason}
                            onChange={(e) => setEditAbsentReason(e.target.value)}
                            className="h-9 rounded-xl border border-input bg-background px-3 text-xs font-medium text-foreground"
                          >
                            {ABSENT_REASONS.map((r) => (
                              <option key={r} value={r}>
                                {r}
                              </option>
                            ))}
                          </ThemeSelect>
                        </div>
                      )}

                      {editLeave > 0 && (
                        <div className="flex min-w-0 flex-col gap-1.5">
                          <Label htmlFor="pr-leave-reason" className="text-xs text-amber-500">
                            Leave Reason
                          </Label>
                          <ThemeSelect
                            id="pr-leave-reason"
                            value={editLeaveReason}
                            onChange={(e) => setEditLeaveReason(e.target.value)}
                            className="h-9 rounded-xl border border-input bg-background px-3 text-xs font-medium text-foreground"
                          >
                            {ATTENDANCE_LEAVE_REASONS.map((r) => (
                              <option key={r} value={r}>
                                {r}
                              </option>
                            ))}
                          </ThemeSelect>
                        </div>
                      )}

                      <div className="flex items-center justify-end gap-2 pt-1">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setStudentToolPanel(null)}
                          className="rounded-xl text-xs font-semibold"
                        >
                          Cancel
                        </Button>
                        <Button
                          type="submit"
                          size="sm"
                          disabled={!isPrincipalMonthAttendanceDirty}
                          className="rounded-xl text-xs font-semibold disabled:opacity-50"
                        >
                          {isPrincipalMonthAttendanceDirty ? 'Save' : 'Saved ✓'}
                        </Button>
                      </div>
                    </form>
                  </Panel>
                )}

                {/* Collapsible Tool 3: Campus Leave Register Action */}
                {studentToolPanel === 'leave' && (
                  <Panel
                    id="principal-leave-control"
                    eyebrow="Leave"
                    title="Student Leave"
                    icon={ClipboardCheck}
                    action={
                      <button
                        type="button"
                        onClick={() => setStudentToolPanel(null)}
                        aria-label="Close"
                        className="flex size-8 items-center justify-center rounded-full bg-muted text-muted-foreground hover:text-foreground"
                      >
                        <X className="size-4" aria-hidden="true" />
                      </button>
                    }
                  >
                    <LeavePermissionControls
                      eligibleStudents={students}
                      actorId={principal.staffId}
                      actorName={principal.name}
                      actorRole="principal"
                      classFilterOptions={ALL_ACADEMY_CLASS_NAMES}
                    />
                    {(() => {
                      const targetStudent = leaveStudentId
                        ? students.find((s) => s.id === leaveStudentId) ?? null
                        : null
                      const targetHoliday = targetStudent
                        ? isClassOnOfficialHolidayNowOrDate(targetStudent.className, undefined, customNotices)
                        : { isHoliday: false, notice: null }
                      const selectedDateStr = `${leaveDate.day} ${leaveDate.month} ${leaveDate.year}`
                      const selectedTimeStr = `${leaveTime.hour}:${leaveTime.minute} ${leaveTime.period}`
                      const isSelectedFuture = isLeaveDateTimeInFuture(selectedDateStr, selectedTimeStr)
                      const targetLatestLeave = targetStudent
                        ? (campusLeaveMap[targetStudent.id] ?? [])[0] ?? null
                        : null
                      const selectedReturnMs = parseLeaveDateTimeToMs(selectedDateStr, selectedTimeStr) ?? Date.now()
                      const targetReturnCooldown =
                        leaveActionType === 'return' && targetLatestLeave?.recordType === 'application'
                          ? getLeaveReturnCooldownStatus(targetLatestLeave, selectedReturnMs)
                          : { blocked: false, remainingMinutes: 0, unlockAtFormatted: '' }

                      return (
                    <form onSubmit={handleSubmitLeaveForm} className="mt-3 flex flex-col gap-3.5">
                      <div className="flex min-w-0 flex-col gap-1.5">
                        <Label htmlFor="pr-leave-student" className="text-xs">
                          Select Student
                        </Label>
                        <ThemeSelect
                          id="pr-leave-student"
                          value={leaveStudentId}
                          onChange={(e) => {
                            const nextId = e.target.value
                            setLeaveStudentId(nextId)
                            if (nextId) {
                              const latestForNext = (campusLeaveMap[nextId] ?? [])[0] ?? null
                              setLeaveActionType(
                                latestForNext?.recordType === 'application' ? 'return' : 'application',
                              )
                            }
                          }}
                          className="h-10 rounded-xl border border-input bg-background px-3 text-xs font-semibold text-foreground outline-none"
                        >
                          <option value="">— Select a Student —</option>
                          {students.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name} ({s.admissionNo} · {s.className})
                            </option>
                          ))}
                        </ThemeSelect>
                      </div>

                      {!targetStudent ? (
                        <div className="rounded-2xl bg-card/70 px-3.5 py-3 text-xs text-muted-foreground ring-1 ring-inset ring-border/50">
                          Select a student above to open Leave / Return options.
                        </div>
                      ) : targetHoliday.isHoliday ? (
                        <div className="rounded-2xl bg-amber-500/12 p-3.5 text-xs text-foreground ring-1 ring-inset ring-amber-500/25">
                          <p className="font-semibold text-amber-800 dark:text-amber-300">
                            Official Holiday Active — Leave Registration Locked
                          </p>
                          <p className="mt-1 text-muted-foreground">
                            Class <strong className="text-foreground">{targetStudent?.className}</strong> is on Official Holiday ({targetHoliday.notice?.title || 'Academy Leave'}). Students are automatically marked On Leave and manual leave/return cannot be recorded during this holiday.
                          </p>
                        </div>
                      ) : (
                        <>
                          <div className="flex min-w-0 flex-col gap-1.5">
                            <Label htmlFor="pr-leave-action" className="text-xs">
                              Action
                            </Label>
                            <ThemeSelect
                              id="pr-leave-action"
                              value={leaveActionType}
                              onChange={(e) =>
                                setLeaveActionType(e.target.value as 'application' | 'return')
                              }
                              className="h-10 rounded-xl border border-input bg-background px-3 text-xs font-semibold text-foreground outline-none"
                            >
                              <option value="application">Grant Leave</option>
                              <option value="return">Mark Returned</option>
                            </ThemeSelect>
                          </div>
                          <div className="grid gap-3.5 sm:grid-cols-2">
                            <DateSelectGroup
                              idPrefix="pr-leave-date"
                              label={leaveActionType === 'application' ? 'Departure date' : 'Return date'}
                              value={leaveDate}
                              disallowFuture
                              onChange={(nextDate) => {
                                setIsManualLeaveDateTime(true)
                                setLeaveDate(nextDate)
                              }}
                            />
                            <TimeSelectGroup
                              idPrefix="pr-leave-time"
                              label={leaveActionType === 'application' ? 'Departure time' : 'Return time'}
                              value={leaveTime}
                              selectedDate={leaveDate}
                              disallowFuture
                              isManual={isManualLeaveDateTime}
                              onResetToLive={resetPrincipalLeaveDateTimeToLive}
                              onChange={(nextTime) => {
                                setIsManualLeaveDateTime(true)
                                setLeaveTime(nextTime)
                              }}
                            />
                          </div>

                          {isSelectedFuture ? (
                            <p className="rounded-xl bg-amber-500/12 px-3 py-2 text-xs font-medium text-amber-800 dark:text-amber-300">
                              Future date or time is not allowed. Select current time or earlier.
                            </p>
                          ) : null}

                          {targetReturnCooldown.blocked ? (
                            <p className="rounded-xl bg-amber-500/12 px-3 py-2 text-xs font-medium text-amber-800 dark:text-amber-300">
                              Campus return unlocks 1 hour after leave departure — wait <strong>{targetReturnCooldown.remainingMinutes} min</strong> (after {targetReturnCooldown.unlockAtFormatted}).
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
                                        setLeaveReason(option)
                                        if (option !== LEAVE_OTHER_OPTION) {
                                          setLeaveDetails('')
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
                                        {isSelected && <Check className="size-2.5 stroke-[3]" aria-hidden="true" />}
                                      </span>
                                      <span className="min-w-0 break-words leading-snug">{option}</span>
                                    </button>
                                  )
                                })}
                              </div>

                              {leaveReason === LEAVE_OTHER_OPTION && (
                                <div className="mt-1 flex min-w-0 flex-col gap-1.5">
                                  <Label htmlFor="pr-leave-notes" className="text-xs">
                                    Specify Reason
                                  </Label>
                                  <Input
                                    id="pr-leave-notes"
                                    required
                                    value={leaveDetails}
                                    onChange={(e) => setLeaveDetails(e.target.value)}
                                    placeholder="Type the specific reason for leave..."
                                    className="h-10 rounded-xl text-xs"
                                  />
                                </div>
                              )}
                            </div>
                          )}

                          <div className="flex items-center justify-end gap-2 pt-1">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => setStudentToolPanel(null)}
                              className="rounded-xl text-xs font-semibold"
                            >
                              Cancel
                            </Button>
                            <Button
                              type="submit"
                              size="sm"
                              disabled={
                                isPrincipalLeaveActionDuplicate ||
                                isSelectedFuture ||
                                targetReturnCooldown.blocked ||
                                (leaveActionType === 'application' &&
                                  leaveReason === LEAVE_OTHER_OPTION &&
                                  !leaveDetails.trim())
                              }
                              className="rounded-xl text-xs font-semibold disabled:opacity-50"
                            >
                              {targetReturnCooldown.blocked
                                ? `Unlocks in ${targetReturnCooldown.remainingMinutes} min`
                                : isPrincipalLeaveActionDuplicate
                                  ? 'Already Recorded ✓'
                                  : leaveActionType === 'return'
                                    ? 'Confirm Student Return'
                                    : 'Submit Leave Outpass'}
                            </Button>
                          </div>
                        </>
                      )}
                    </form>
                      )
                    })()}
                  </Panel>
                )}

                {/* Student Directory (Immediately Visible, Zero Overflow!) */}
                <Panel
                  id="principal-student-directory"
                  eyebrow="Students"
                  title={`Students (${filteredDirectoryStudents.length})`}
                  icon={Users}
                  action={
                    (loadAcademyAdminConfig().removedStudentIds?.length ?? 0) > 0 ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          const removedCount = loadAcademyAdminConfig().removedStudentIds?.length ?? 0
                          setConfirmRestoreDialog({
                            variant: 'restore',
                            title: `Restore ${removedCount} Removed Student${removedCount === 1 ? '' : 's'}?`,
                            description:
                              'All previously removed students will be restored back into their classes, IDs (01, 02...) will be re-sequenced cleanly, and Firebase will be updated.',
                            confirmLabel: 'Confirm Restore',
                            busyLabel: 'Syncing to Firebase...',
                            onConfirm: async () => {
                              restoreAllRemovedStudentsByPrincipal()
                              const syncRes = await awaitLatestCampusConfigFirebaseSync()
                              refreshAllCampusData()
                              setStudentAdminToast(
                                syncRes.synced
                                  ? 'Restored removed students & synced to Firebase!'
                                  : 'Restored removed students. Will auto-sync to Firebase once online.',
                              )
                              setTimeout(() => setStudentAdminToast(null), 4500)
                            },
                          })
                        }}
                        className="h-8 rounded-full border-amber-500/40 bg-amber-500/10 px-2.5 text-xs font-semibold text-amber-600 hover:bg-amber-500/20 dark:text-amber-400"
                      >
                        <RotateCcw className="mr-1 size-3.5" aria-hidden="true" />
                        Restore ({loadAcademyAdminConfig().removedStudentIds?.length ?? 0})
                      </Button>
                    ) : undefined
                  }
                >
                  <div className="flex w-full min-w-0 flex-col gap-3">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <div className="relative flex-1 sm:max-w-xs">
                        <Search
                          className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground"
                          aria-hidden="true"
                        />
                        <Input
                          type="search"
                          value={directorySearch}
                          onChange={(e) => setDirectorySearch(e.target.value)}
                          placeholder="Search name, adm no, or class..."
                          className="h-10 rounded-xl pl-10 text-xs"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
                        <ThemeSelect
                          aria-label="Filter by Class"
                          value={directoryClassFilter}
                          onChange={(e) => setDirectoryClassFilter(e.target.value)}
                          className="h-10 rounded-xl border border-input bg-background px-3 text-xs font-semibold text-foreground outline-none"
                        >
                          <option value="ALL">All Classes ({students.length})</option>
                          {CLASS_USTHADS.map((u) => (
                            <option key={u.className} value={u.className}>
                              {u.className}
                            </option>
                          ))}
                        </ThemeSelect>

                        <ThemeSelect
                          aria-label="Filter by Campus Status"
                          value={directoryStatusFilter}
                          onChange={(e) =>
                            setDirectoryStatusFilter(
                              e.target.value as 'all' | 'academy' | 'leave',
                            )
                          }
                          className="h-10 rounded-xl border border-input bg-background px-3 text-xs font-semibold text-foreground outline-none"
                        >
                          <option value="all">All Status</option>
                          <option value="academy">In Academy</option>
                          <option value="leave">On Leave</option>
                        </ThemeSelect>
                      </div>
                    </div>

                    {/* Mobile Zero-Overflow Aligned Student Cards */}
                    <div className="flex max-h-[540px] w-full min-w-0 flex-col gap-2 overflow-y-auto lg:hidden">
                      {filteredDirectoryStudents.map((item) => (
                        <div
                          key={item.student.id}
                          className="flex w-full min-w-0 shrink-0 flex-col gap-2 rounded-2xl bg-muted/45 px-3.5 py-3"
                        >
                          <div className="flex w-full min-w-0 items-start justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <p className="break-words text-sm font-bold leading-snug text-foreground">
                                  {item.student.name}
                                </p>
                              </div>
                              <p className="mt-0.5 font-mono text-[11px] text-muted-foreground tabular-nums">
                                {item.student.className} · {item.student.admissionNo}
                              </p>
                              {item.isOfficialHoliday ? (
                                <p className="mt-0.5 break-words text-[11px] font-medium text-amber-700 dark:text-amber-300">
                                  Official Holiday · {item.holidayTitle}
                                </p>
                              ) : item.isOnLeave && item.activeLeaveEntry?.reason ? (
                                <p className="mt-0.5 break-words text-[11px] font-medium text-muted-foreground">
                                  {item.activeLeaveEntry.reason}
                                </p>
                              ) : null}
                            </div>

                            <span
                              className={cn(
                                'shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums',
                                item.isOnLeave
                                  ? 'bg-red-600 text-white'
                                  : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400',
                              )}
                            >
                              {item.isOnLeave ? 'On Leave' : `${item.overallRate}%`}
                            </span>
                          </div>

                          <div className="flex items-center justify-end gap-1.5 border-t border-border/35 pt-2">
                            <button
                              type="button"
                              title="Edit Student"
                              aria-label={`Edit ${item.student.name}`}
                              onClick={() => {
                                setEditingStudentId(item.student.id)
                                setStudentFormClass(item.student.className)
                                setStudentFormName(item.student.name)
                                setStudentFormAdmissionNo(item.student.admissionNo)
                                setStudentToolPanel('add')
                              }}
                              className="flex h-8 items-center gap-1 rounded-xl bg-card px-2.5 text-[11px] font-semibold text-foreground active:scale-95"
                            >
                              <Pencil className="size-3.5" aria-hidden="true" />
                              Edit
                            </button>
                            <button
                              type="button"
                              title={item.isOnLeave ? 'Mark Returned (Select Date & Time)' : 'Grant Leave'}
                              aria-label={`${item.isOnLeave ? 'Mark Returned' : 'Leave'} for ${item.student.name}`}
                              onClick={() => {
                                setSelectedStudentId(item.student.id)
                                setLeaveStudentId(item.student.id)
                                setLeaveActionType(item.isOnLeave ? 'return' : 'application')
                                resetPrincipalLeaveDateTimeToLive()
                                setStudentToolPanel('leave')
                                window.setTimeout(() => {
                                  document
                                    .getElementById('principal-leave-control')
                                    ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                                }, 80)
                              }}
                              className="flex h-8 items-center gap-1 rounded-xl bg-card px-2.5 text-[11px] font-semibold text-foreground active:scale-95"
                            >
                              <ClipboardCheck className="size-3.5" aria-hidden="true" />
                              {item.isOnLeave ? 'Return' : 'Leave'}
                            </button>
                            <button
                              type="button"
                              title="Parent PDF"
                              aria-label={`Parent PDF for ${item.student.name}`}
                              onClick={() => setPdfReportStudent(item.student)}
                              className="flex h-8 items-center gap-1 rounded-xl bg-[#0095F6] px-2.5 text-[11px] font-semibold text-white active:scale-95"
                            >
                              <FileText className="size-3.5" aria-hidden="true" />
                              PDF
                            </button>
                            <button
                              type="button"
                              title={`Remove ${item.student.name}`}
                              aria-label={`Remove ${item.student.name}`}
                              onClick={() => {
                                const targetStudent = item.student
                                setConfirmRestoreDialog({
                                  variant: 'delete',
                                  title: 'Remove Student from Roster?',
                                  description: `Confirm removing this student from Class ${targetStudent.className}. Remaining students in Class ${targetStudent.className} will automatically have their last two ID digits (01, 02, 03...) renumbered and updated in Firebase.`,
                                  confirmLabel: 'Confirm Remove',
                                  busyLabel: 'Updating Firebase...',
                                  details: [
                                    { label: 'Student Name', value: targetStudent.name },
                                    { label: 'Admission ID', value: targetStudent.admissionNo },
                                    { label: 'Class', value: targetStudent.className },
                                  ],
                                  onConfirm: async () => {
                                    const res = removeStudentByPrincipal(targetStudent.id)
                                    const syncRes = await awaitLatestCampusConfigFirebaseSync()
                                    refreshAllCampusData()
                                    const renumNote =
                                      res && res.renumberedCount > 0
                                        ? ` Re-numbered ${res.renumberedCount} student ID${res.renumberedCount === 1 ? '' : 's'} (01–${String(res.remainingCount).padStart(2, '0')}).`
                                        : ''
                                    setStudentAdminToast(
                                      `Removed ${targetStudent.name} (${targetStudent.admissionNo}).${renumNote} ${syncRes.synced ? 'Synced to Firebase!' : 'Queued for Firebase sync.'}`,
                                    )
                                    setTimeout(() => setStudentAdminToast(null), 5000)
                                  },
                                })
                              }}
                              className="flex h-8 items-center gap-1 rounded-xl bg-red-500/12 px-2.5 text-[11px] font-semibold text-red-600 transition-colors hover:bg-red-500/20 active:scale-95 dark:text-red-400"
                            >
                              <Trash2 className="size-3.5" aria-hidden="true" />
                              Remove
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Desktop Master Directory Table */}
                    <div className="hidden max-h-[540px] w-full min-w-0 overflow-auto rounded-2xl bg-muted/40 lg:block">
                      <table className="w-full min-w-[820px] border-collapse text-left text-xs">
                        <thead className="sticky top-0 z-10 border-b border-border/40 bg-card">
                          <tr className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase whitespace-nowrap">
                            <th className="px-3.5 py-3 whitespace-nowrap">Student Name</th>
                            <th className="px-3.5 py-3 whitespace-nowrap">Admission No.</th>
                            <th className="px-3.5 py-3 whitespace-nowrap">Class</th>
                            <th className="px-3 py-3 text-right whitespace-nowrap">Attendance</th>
                            <th className="px-3.5 py-3 whitespace-nowrap">Campus Status</th>
                            <th className="px-3.5 py-3 text-right whitespace-nowrap">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          {filteredDirectoryStudents.map((item) => (
                            <tr
                              key={item.student.id}
                              className={cn(
                                item.isOnLeave
                                  ? 'bg-red-500/10 hover:bg-red-500/15'
                                  : 'hover:bg-muted/25',
                              )}
                            >
                              <td
                                className={cn(
                                  'px-3.5 py-2.5 font-semibold whitespace-nowrap',
                                  item.isOnLeave
                                    ? 'text-red-700 dark:text-red-300'
                                    : 'text-foreground',
                                )}
                              >
                                {item.student.name}
                              </td>
                              <td className="px-3.5 py-2.5 font-mono text-muted-foreground tabular-nums whitespace-nowrap">
                                {item.student.admissionNo}
                              </td>
                              <td className="px-3.5 py-2.5 text-foreground whitespace-nowrap">
                                {item.student.className}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono font-bold text-emerald-600 tabular-nums dark:text-lime whitespace-nowrap">
                                {item.overallRate}%
                              </td>
                              <td className="px-3.5 py-2.5 whitespace-nowrap">
                                {item.isOnLeave ? (() => {
                                  const leaveActor = extractLeaveActorMeta(item.activeLeaveEntry)
                                  const cleanReason =
                                    getCleanLeaveReason(item.activeLeaveEntry?.reason) ||
                                    item.activeLeaveEntry?.reason
                                  return (
                                    <div className="flex flex-col gap-0.5">
                                      <span className="inline-flex w-fit items-center gap-1 rounded-full bg-red-600 px-2.5 py-0.5 text-[11px] font-bold text-white whitespace-nowrap">
                                        On Leave{cleanReason ? ` (${cleanReason})` : ''}
                                      </span>
                                      {leaveActor ? (
                                        <span className="text-[10.5px] font-medium text-muted-foreground">
                                          Leave by: {leaveActor.displayLabel}
                                        </span>
                                      ) : null}
                                    </div>
                                  )
                                })() : (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-lime whitespace-nowrap">
                                    In Academy
                                  </span>
                                )}
                              </td>
                              <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                                <div className="flex items-center justify-end gap-1.5">
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    onClick={() => {
                                      setEditingStudentId(item.student.id)
                                      setStudentFormClass(item.student.className)
                                      setStudentFormName(item.student.name)
                                      setStudentFormAdmissionNo(item.student.admissionNo)
                                      setStudentToolPanel('add')
                                    }}
                                    className="h-7 rounded-lg px-2 text-[11px] font-semibold"
                                  >
                                    Edit
                                  </Button>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    onClick={() => {
                                      setSelectedStudentId(item.student.id)
                                      setLeaveStudentId(item.student.id)
                                      setStudentToolPanel('monthly')
                                    }}
                                    className="h-7 rounded-lg px-2.5 text-[11px] font-semibold"
                                  >
                                    Attendance
                                  </Button>
                                  <Button
                                    type="button"
                                    size="sm"
                                    onClick={() => setPdfReportStudent(item.student)}
                                    className="h-7 rounded-full bg-[#0095F6] px-3 text-[11px] font-semibold text-white hover:bg-[#0077CC]"
                                  >
                                    <FileText className="mr-1 size-3" aria-hidden="true" />
                                    PDF
                                  </Button>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    title={`Remove ${item.student.name}`}
                                    aria-label={`Remove ${item.student.name}`}
                                    onClick={() => {
                                      const targetStudent = item.student
                                      setConfirmRestoreDialog({
                                        variant: 'delete',
                                        title: 'Remove Student from Roster?',
                                        description: `Confirm removing this student from Class ${targetStudent.className}. Remaining students in Class ${targetStudent.className} will automatically have their last two ID digits (01, 02, 03...) renumbered and updated in Firebase.`,
                                        confirmLabel: 'Confirm Remove',
                                        busyLabel: 'Updating Firebase...',
                                        details: [
                                          { label: 'Student Name', value: targetStudent.name },
                                          { label: 'Admission ID', value: targetStudent.admissionNo },
                                          { label: 'Class', value: targetStudent.className },
                                        ],
                                        onConfirm: async () => {
                                          const res = removeStudentByPrincipal(targetStudent.id)
                                          const syncRes = await awaitLatestCampusConfigFirebaseSync()
                                          refreshAllCampusData()
                                          const renumNote =
                                            res && res.renumberedCount > 0
                                              ? ` Re-numbered ${res.renumberedCount} student ID${res.renumberedCount === 1 ? '' : 's'} (01–${String(res.remainingCount).padStart(2, '0')}).`
                                              : ''
                                          setStudentAdminToast(
                                            `Removed ${targetStudent.name} (${targetStudent.admissionNo}).${renumNote} ${syncRes.synced ? 'Synced to Firebase!' : 'Queued for Firebase sync.'}`,
                                          )
                                          setTimeout(() => setStudentAdminToast(null), 5000)
                                        },
                                      })
                                    }}
                                    className="h-7 rounded-lg border-red-500/35 px-2 text-[11px] font-semibold text-red-600 hover:bg-red-500/12 hover:text-red-700 dark:text-red-400"
                                  >
                                    <Trash2 className="mr-1 size-3" aria-hidden="true" />
                                    Remove
                                  </Button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </Panel>
              </div>
            )}

            {/* SUB-TAB 4: TIMETABLE & SUBJECTS EDITOR */}
            {peopleSubTab === 'timetable' && (
              <div className="flex flex-col gap-6">
                <Panel
                  id="principal-timetable-editor"
                  eyebrow="Schedule"
                  title="Timetable Editor"
                  icon={CalendarClock}
                  action={
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-muted-foreground">
                        Semester:
                      </span>
                      <div className="inline-flex rounded-full bg-muted/70 p-0.5">
                        {([1, 2] as const).map((sem) => {
                          const isEditing = ttEditSemesterTab === sem
                          const isCampusActive = getActiveSemester() === sem
                          return (
                            <button
                              key={sem}
                              type="button"
                              onClick={() => setTtEditSemesterTab(sem)}
                              className={cn(
                                'rounded-full px-3 py-1 text-xs font-bold transition-all',
                                isEditing
                                  ? 'bg-[#0095F6] text-white'
                                  : 'text-muted-foreground hover:text-foreground',
                              )}
                            >
                              Sem {sem}
                              {isCampusActive ? ' · Active' : ''}
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  }
                >
                  <form
                    onSubmit={(e) => {
                      e.preventDefault()
                      if (!isTimetableDirty) return
                      const normalizedDraft: ClassSemesterTimetable = {
                        periods: ttDraft.periods.map((p) => ({
                          label: p.label.trim(),
                          time: p.time.trim(),
                        })),
                        semester1: ttDraft.semester1.map((s) => ({
                          subject: normalizeArabicTimetableText(s.subject),
                          teacher: sanitizeTimetableTeacher(s.teacher),
                        })),
                        semester2: ttDraft.semester2.map((s) => ({
                          subject: normalizeArabicTimetableText(s.subject),
                          teacher: sanitizeTimetableTeacher(s.teacher),
                        })),
                      }
                      saveClassTimetableByPrincipal(ttEditClass, normalizedDraft)
                      isTimetableDirtyRef.current = false
                      setTtDraft(normalizedDraft)
                      refreshAllCampusData()
                      setTtAdminToast(
                        `Saved Class ${ttEditClass} Semester ${ttEditSemesterTab} Arabic timetable — synced live across Usthad, Student & Manager dashboards!`,
                      )
                      setTimeout(() => setTtAdminToast(null), 5000)
                    }}
                    className="flex flex-col gap-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-muted/45 p-3.5">
                      <div className="flex flex-wrap items-center gap-3">
                        <div className="flex items-center gap-2">
                          <Label htmlFor="pr-tt-class" className="text-xs font-bold">
                            Class:
                          </Label>
                          <ThemeSelect
                            id="pr-tt-class"
                            value={ttEditClass}
                            onChange={(e) => setTtEditClass(e.target.value)}
                            className="h-9 rounded-full bg-popover px-3.5 text-xs font-semibold text-foreground outline-none"
                          >
                            {ALL_ACADEMY_CLASS_NAMES.map((cls) => (
                              <option key={cls} value={cls}>
                                Class {cls} ({getClassSemesterTimetableByClassName(cls).periods.length} Periods)
                              </option>
                            ))}
                          </ThemeSelect>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          disabled={ttDraft.periods.length >= 14}
                          onClick={() => {
                            const nextNum = ttDraft.periods.length + 1
                            if (nextNum > 14) return
                            setTtDraft({
                              periods: [
                                ...ttDraft.periods,
                                { label: `Period ${nextNum}`, time: '3:15 pm – 4:00 pm' },
                              ],
                              semester1: [
                                ...ttDraft.semester1,
                                { subject: '', teacher: '' },
                              ],
                              semester2: [
                                ...ttDraft.semester2,
                                { subject: '', teacher: '' },
                              ],
                            })
                          }}
                          className="h-8 rounded-full bg-[#0095F6]/15 px-3 text-xs font-semibold text-[#0077CC] hover:bg-[#0095F6] hover:text-white dark:text-[#0095F6] dark:hover:text-white"
                        >
                          <Plus className="mr-1 size-3.5" aria-hidden="true" />
                          Add Period ({ttDraft.periods.length}/14)
                        </Button>

                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isTimetableAtDefault}
                          onClick={() => {
                            if (isTimetableAtDefault) return
                            const targetClass = ttEditClass
                            setConfirmRestoreDialog({
                              title: `Reset Class ${targetClass} Timetable?`,
                              description: `All custom subject, teacher, and period timing edits for Class ${targetClass} will be restored to default.`,
                              confirmLabel: 'Restore',
                              onConfirm: () => {
                                const resetTt = resetClassTimetableByPrincipal(targetClass)
                                setTtDraft(resetTt)
                                refreshAllCampusData()
                                setTtAdminToast(`Reset Class ${targetClass} timetable to default!`)
                                setTimeout(() => setTtAdminToast(null), 4000)
                              },
                            })
                          }}
                          className="h-8 rounded-full text-xs font-semibold disabled:opacity-50"
                        >
                          <RotateCcw className="mr-1.5 size-3.5" aria-hidden="true" />
                          Reset Class Default
                        </Button>
                      </div>
                    </div>

                    <div className="flex flex-col gap-3">
                      {(() => {
                        const defaultClassTt = getDefaultClassTimetable(ttEditClass)
                        const parsePartTo24h = (part: string): string => {
                          const match = String(part || '')
                            .trim()
                            .match(/^(\d{1,2}):(\d{2})\s*(am|pm)?$/i)
                          if (!match) return ''
                          let h = parseInt(match[1], 10)
                          const m = match[2]
                          const mer = (match[3] || '').toLowerCase()
                          if (mer === 'pm' && h < 12) h += 12
                          if (mer === 'am' && h === 12) h = 0
                          if (h < 0 || h > 23) return ''
                          return `${String(h).padStart(2, '0')}:${m}`
                        }
                        const format24hTo12h = (hhmm: string): string => {
                          const match = hhmm.match(/^(\d{2}):(\d{2})$/)
                          if (!match) return ''
                          const h24 = parseInt(match[1], 10)
                          const min = match[2]
                          const mer = h24 >= 12 ? 'pm' : 'am'
                          const h12 = h24 % 12 === 0 ? 12 : h24 % 12
                          return `${h12}:${min} ${mer}`
                        }
                        const arabicUsthadNames = TIMETABLE_ARABIC_USTHADS.map((o) => o.arabicName)

                        return ttDraft.periods.map((period, idx) => {
                          const semKey = ttEditSemesterTab === 1 ? 'semester1' : 'semester2'
                          const slot = ttDraft[semKey][idx] ?? { subject: '', teacher: '' }
                          const cleanTeacher = sanitizeTimetableTeacher(slot.teacher)
                          const subjectHasArabic = /[\u0600-\u06FF]/.test(slot.subject)
                          const teacherHasArabic = /[\u0600-\u06FF]/.test(cleanTeacher)
                          const defaultTime = defaultClassTt.periods[idx]?.time || ''
                          const isCustomTime = Boolean(
                            defaultTime &&
                              period.time.trim() &&
                              period.time.trim().toLowerCase() !== defaultTime.trim().toLowerCase(),
                          )
                          const [rawStart = '', rawEnd = ''] = period.time.split(/[–-]/).map((p) => p.trim())
                          const start24 = parsePartTo24h(rawStart)
                          const end24 = parsePartTo24h(rawEnd)

                          const isTeacherInDropdown =
                            !cleanTeacher || arabicUsthadNames.includes(cleanTeacher)
                          const dropdownValue = !cleanTeacher
                            ? '__NONE__'
                            : isTeacherInDropdown
                              ? cleanTeacher
                              : '__CUSTOM__'

                          return (
                            <div
                              key={`${idx}-${period.label}`}
                              className="grid gap-3 rounded-2xl bg-muted/40 p-3.5 sm:grid-cols-12 sm:items-start"
                            >
                              {/* Column 1: Per-Class, Per-Period Custom Timing */}
                              <div className="flex flex-col gap-1.5 sm:col-span-4">
                                <div className="flex flex-wrap items-center justify-between gap-1.5">
                                  <Label className="text-[11px] font-bold text-[#0077CC] uppercase dark:text-[#0095F6]">
                                    {period.label} Timing
                                  </Label>
                                  <div className="flex items-center gap-1.5">
                                    {isCustomTime ? (
                                      <>
                                        <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                                          Custom Time
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setConfirmRestoreDialog({
                                              title: `Reset ${period.label} Timing?`,
                                              description: `Restore ${period.label} timing for Class ${ttEditClass} back to default (${defaultTime})?`,
                                              confirmLabel: 'Restore',
                                              onConfirm: () => {
                                                setTtDraft((prev) => ({
                                                  ...prev,
                                                  periods: prev.periods.map((p, pIdx) =>
                                                    pIdx === idx ? { ...p, time: defaultTime } : p,
                                                  ),
                                                }))
                                              },
                                            })
                                          }}
                                          className="inline-flex items-center gap-0.5 rounded-full bg-card px-2 py-0.5 text-[10px] font-semibold text-muted-foreground hover:text-foreground"
                                          title={`Reset to default (${defaultTime})`}
                                        >
                                          <RotateCcw className="size-2.5" aria-hidden="true" />
                                          Reset
                                        </button>
                                      </>
                                    ) : (
                                      <span className="text-[10px] font-medium text-muted-foreground">
                                        Per-class editable
                                      </span>
                                    )}
                                  </div>
                                </div>
                                <Input
                                  value={period.time}
                                  onChange={(e) => {
                                    const nextPeriods = ttDraft.periods.map((p, pIdx) =>
                                      pIdx === idx ? { ...p, time: e.target.value } : p,
                                    )
                                    setTtDraft({ ...ttDraft, periods: nextPeriods })
                                  }}
                                  placeholder="6:30 am – 7:30 am"
                                  className={cn(
                                    'h-10 rounded-xl font-mono text-xs font-semibold',
                                    isCustomTime && 'border-amber-500/50 bg-amber-500/[0.06]',
                                  )}
                                />
                                <div className="grid grid-cols-2 gap-1.5">
                                  <div className="flex flex-col gap-0.5">
                                    <span className="text-[10px] font-medium text-muted-foreground">
                                      Start
                                    </span>
                                    <ClockTimePicker
                                      ariaLabel={`${period.label} start time`}
                                      title={`${period.label} Start Time`}
                                      value={start24}
                                      compact
                                      onChange={(next24) => {
                                        const formattedStart = format24hTo12h(next24)
                                        if (!formattedStart) return
                                        const existingEnd = rawEnd || formattedStart
                                        const nextTime = `${formattedStart} – ${existingEnd}`
                                        const nextPeriods = ttDraft.periods.map((p, pIdx) =>
                                          pIdx === idx ? { ...p, time: nextTime } : p,
                                        )
                                        setTtDraft({ ...ttDraft, periods: nextPeriods })
                                      }}
                                      className="h-8 w-full rounded-lg border border-border/60 bg-card px-2 text-[11px]"
                                    />
                                  </div>
                                  <div className="flex flex-col gap-0.5">
                                    <span className="text-[10px] font-medium text-muted-foreground">
                                      End
                                    </span>
                                    <ClockTimePicker
                                      ariaLabel={`${period.label} end time`}
                                      title={`${period.label} End Time`}
                                      value={end24}
                                      compact
                                      onChange={(next24) => {
                                        const formattedEnd = format24hTo12h(next24)
                                        if (!formattedEnd) return
                                        const existingStart = rawStart || formattedEnd
                                        const nextTime = `${existingStart} – ${formattedEnd}`
                                        const nextPeriods = ttDraft.periods.map((p, pIdx) =>
                                          pIdx === idx ? { ...p, time: nextTime } : p,
                                        )
                                        setTtDraft({ ...ttDraft, periods: nextPeriods })
                                      }}
                                      className="h-8 w-full rounded-lg border border-border/60 bg-card px-2 text-[11px]"
                                    />
                                  </div>
                                </div>
                              </div>

                              {/* Column 2: Arabic Subject / Kitab */}
                              <div className="flex flex-col gap-1.5 sm:col-span-4">
                                <Label className="text-[11px] font-semibold text-foreground">
                                  Semester {ttEditSemesterTab} Subject / Kitab (Arabic)
                                </Label>
                                <Input
                                  value={slot.subject}
                                  dir={subjectHasArabic ? 'rtl' : 'ltr'}
                                  lang={subjectHasArabic ? 'ar' : 'en'}
                                  onChange={(e) => {
                                    const nextSlots = ttDraft[semKey].map((s, sIdx) =>
                                      sIdx === idx ? { ...s, subject: e.target.value } : s,
                                    )
                                    setTtDraft({ ...ttDraft, [semKey]: nextSlots })
                                  }}
                                  onBlur={(e) => {
                                    const normalized = normalizeArabicTimetableText(e.target.value)
                                    if (normalized !== slot.subject) {
                                      const nextSlots = ttDraft[semKey].map((s, sIdx) =>
                                        sIdx === idx ? { ...s, subject: normalized } : s,
                                      )
                                      setTtDraft({ ...ttDraft, [semKey]: nextSlots })
                                    }
                                  }}
                                  placeholder="مثال: فتح المعين / وقت الإستحمام والغسيل"
                                  className={cn(
                                    'h-10 rounded-xl font-semibold text-foreground',
                                    subjectHasArabic
                                      ? 'font-arabic text-right text-base font-bold'
                                      : 'text-xs',
                                  )}
                                />
                              </div>

                              {/* Column 3: Crystal-Clear Full-Width Arabic Usthad Selector */}
                              <div className="flex flex-col gap-1.5 sm:col-span-4">
                                <Label className="text-[11px] font-semibold text-cyan">
                                  Teaching Usthad (Arabic — optional)
                                </Label>
                                <div className="flex items-center gap-1.5">
                                  <ThemeSelect
                                    aria-label={`Select Arabic Usthad for ${period.label}`}
                                    value={dropdownValue}
                                    onChange={(e) => {
                                      const val = e.target.value
                                      if (val === '__NONE__') {
                                        const nextSlots = ttDraft[semKey].map((s, sIdx) =>
                                          sIdx === idx ? { ...s, teacher: '' } : s,
                                        )
                                        setTtDraft({ ...ttDraft, [semKey]: nextSlots })
                                      } else if (val === '__CUSTOM__') {
                                        const nextSlots = ttDraft[semKey].map((s, sIdx) =>
                                          sIdx === idx
                                            ? {
                                                ...s,
                                                teacher:
                                                  cleanTeacher && !isTeacherInDropdown
                                                    ? cleanTeacher
                                                    : 'الأستاذ ',
                                              }
                                            : s,
                                        )
                                        setTtDraft({ ...ttDraft, [semKey]: nextSlots })
                                      } else {
                                        const nextSlots = ttDraft[semKey].map((s, sIdx) =>
                                          sIdx === idx ? { ...s, teacher: val } : s,
                                        )
                                        setTtDraft({ ...ttDraft, [semKey]: nextSlots })
                                      }
                                    }}
                                    className="h-10 flex-1 min-w-0 rounded-xl border border-border/70 bg-card px-3 font-arabic text-base font-bold text-foreground outline-none"
                                  >
                                    <option value="__NONE__">
                                      بدون أستاذ (Blank in PDF)
                                    </option>
                                    {TIMETABLE_ARABIC_USTHADS.map((opt) => (
                                      <option key={opt.arabicName} value={opt.arabicName}>
                                        {opt.arabicName}
                                      </option>
                                    ))}
                                    <option value="__CUSTOM__">
                                      Other / Custom Usthad Name...
                                    </option>
                                  </ThemeSelect>
                                  {ttDraft.periods.length > 1 && (
                                    <DeleteActionMenu
                                      ariaLabel={`Options for ${period.label}`}
                                      buttonClassName="h-10 w-10 shrink-0 rounded-xl"
                                      onConfirmDelete={() => {
                                        const nextPeriods = ttDraft.periods
                                          .filter((_, pIdx) => pIdx !== idx)
                                          .map((p, newIdx) => ({
                                            ...p,
                                            label: `Period ${newIdx + 1}`,
                                          }))
                                        const nextSem1 = ttDraft.semester1.filter(
                                          (_, sIdx) => sIdx !== idx,
                                        )
                                        const nextSem2 = ttDraft.semester2.filter(
                                          (_, sIdx) => sIdx !== idx,
                                        )
                                        setTtDraft({
                                          periods: nextPeriods,
                                          semester1: nextSem1,
                                          semester2: nextSem2,
                                        })
                                      }}
                                    />
                                  )}
                                </div>
                                {dropdownValue === '__CUSTOM__' && (
                                  <Input
                                    value={slot.teacher}
                                    dir={teacherHasArabic ? 'rtl' : 'ltr'}
                                    lang={teacherHasArabic ? 'ar' : 'en'}
                                    onChange={(e) => {
                                      const nextSlots = ttDraft[semKey].map((s, sIdx) =>
                                        sIdx === idx ? { ...s, teacher: e.target.value } : s,
                                      )
                                      setTtDraft({ ...ttDraft, [semKey]: nextSlots })
                                    }}
                                    onBlur={(e) => {
                                      const sanitized = sanitizeTimetableTeacher(e.target.value)
                                      if (sanitized !== slot.teacher) {
                                        const nextSlots = ttDraft[semKey].map((s, sIdx) =>
                                          sIdx === idx ? { ...s, teacher: sanitized } : s,
                                        )
                                        setTtDraft({ ...ttDraft, [semKey]: nextSlots })
                                      }
                                    }}
                                    placeholder="Type Usthad name in Arabic (or leave blank)"
                                    className="h-9 rounded-xl font-arabic text-right text-base font-bold text-foreground"
                                  />
                                )}
                              </div>
                            </div>
                          )
                        })
                      })()}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      {ttAdminToast ? (
                        <span className="text-xs font-semibold text-emerald-600 dark:text-lime">
                          {ttAdminToast}
                        </span>
                      ) : (
                        <span className="text-xs text-muted-foreground">
                          Total {ttDraft.periods.length} Periods • Custom period timings show directly on the Master PDF • “بدون أستاذ” leaves the Usthad line completely blank in PDF
                        </span>
                      )}
                      <Button
                        type="submit"
                        disabled={!isTimetableDirty}
                        className="rounded-xl px-6 text-xs font-semibold disabled:opacity-50"
                      >
                        {isTimetableDirty
                          ? `Save Class ${ttEditClass} Timetable (${ttDraft.periods.length} Periods)`
                          : `Class ${ttEditClass} Timetable Saved ✓`}
                      </Button>
                    </div>
                  </form>
                </Panel>
              </div>
            )}
          </div>
        )}

        {/* ==================== TAB 2.5: DEDICATED CAMPUS LEAVE HUB ==================== */}
        {activeTab === 'leave' && (
          <PrincipalLeaveHub
            principal={principal}
            enrichedCampusStudents={enrichedCampusStudents}
            campusLeaveMap={campusLeaveMap}
            customNotices={customNotices}
            configVersion={configVersion}
            leaveStudentId={leaveStudentId}
            leaveActionType={leaveActionType}
            leaveReason={leaveReason}
            leaveDetails={leaveDetails}
            leaveDate={leaveDate}
            leaveTime={leaveTime}
            isManualLeaveDateTime={isManualLeaveDateTime}
            leaveSavedToast={leaveSavedToast}
            isPrincipalLeaveActionDuplicate={isPrincipalLeaveActionDuplicate}
            onLeaveStudentIdChange={setLeaveStudentId}
            onLeaveActionTypeChange={setLeaveActionType}
            onLeaveReasonChange={setLeaveReason}
            onLeaveDetailsChange={setLeaveDetails}
            onLeaveDateChange={(nextDate) => {
              setIsManualLeaveDateTime(true)
              setLeaveDate(nextDate)
            }}
            onLeaveTimeChange={(nextTime) => {
              setIsManualLeaveDateTime(true)
              setLeaveTime(nextTime)
            }}
            onResetLeaveDateTimeToLive={resetPrincipalLeaveDateTimeToLive}
            onSubmitLeaveForm={handleSubmitLeaveForm}
            onDeleteLeaveLog={(entry) => void handleDeletePrincipalLeaveLog(entry)}
            onUpdateLeaveCycle={(studentId, patch) =>
              handleUpdatePrincipalLeaveCycle(studentId, patch)
            }
            returnToAttendanceNotice={
              returnToAttendanceContext
                ? { studentName: returnToAttendanceContext.studentName }
                : null
            }
            onCancelReturnToAttendance={
              returnToAttendanceContext
                ? () => handleReturnBackToAttendance(returnToAttendanceContext)
                : undefined
            }
          />
        )}

        {/* ==================== TAB 3: OFFICIAL HOLIDAYS & NOTICES ==================== */}
        {activeTab === 'notices' && (
          <div className="flex flex-col gap-6">
            <Panel
              id="principal-notice-publisher"
              eyebrow="Notices"
              title="New Notice"
              icon={Megaphone}
            >
              <form onSubmit={handlePublishNotice} className="flex flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#0095F6]/10 p-3.5">
                  <div className="flex flex-col gap-0.5">
                    <span className="text-xs font-bold text-foreground">
                      Declare Official Academy Holiday (Monthly 2nd Saturday / Festival Holiday)
                    </span>
                    <span className="text-xs text-muted-foreground">
                      When enabled, periods between Departure/Start and Return/End are automatically locked as Official Leave, and days are deducted from either Open Days (Campus Closed) or Working Days Only (Campus Open — e.g. Gulzar Program / Study Leave) for the targeted classes.
                    </span>
                  </div>
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-bold text-[#0077CC] dark:text-[#0095F6]">
                    <input
                      type="checkbox"
                      checked={isHolidayNotice}
                      onChange={(e) => {
                        const checked = e.target.checked
                        setIsHolidayNotice(checked)
                        if (checked && !noticeTitle) {
                          setNoticeTitle(
                            'Official Monthly 2nd Saturday Holiday — Departure & Return Schedule',
                          )
                          setNoticeBody(
                            'In observance of the monthly Second Saturday holiday at ICS Academy Manhappatta, students may depart for home on Friday at 12:45 PM after Jumu\'ah prayers and must return to campus before 07:30 AM on Monday.',
                          )
                        }
                      }}
                      className="size-4 accent-[#0095F6]"
                    />
                    Official Holiday Mode
                  </label>
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="flex flex-col gap-1.5 sm:col-span-2">
                    <Label htmlFor="pr-notice-title" className="text-xs">
                      Notice / Holiday Title
                    </Label>
                    <Input
                      id="pr-notice-title"
                      required
                      value={noticeTitle}
                      onChange={(e) => setNoticeTitle(e.target.value)}
                      placeholder="e.g. Official Monthly 2nd Saturday Holiday or Gulzar Program Leave..."
                      className="h-10 rounded-xl text-xs"
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="pr-notice-category" className="text-xs">
                      Category
                    </Label>
                    <ThemeSelect
                      id="pr-notice-category"
                      value={noticeCategory}
                      onChange={(e) =>
                        setNoticeCategory(e.target.value as Notice['category'])
                      }
                      className="h-10 rounded-xl bg-popover px-3 text-xs font-semibold text-foreground outline-none"
                    >
                      <option value="Academic">Academic</option>
                      <option value="Hostel">Hostel</option>
                      <option value="Exam">Exam</option>
                      <option value="Event">Event</option>
                    </ThemeSelect>
                  </div>
                </div>

                {isHolidayNotice && (
                  <div className="grid gap-3 rounded-2xl bg-muted/45 p-4 sm:grid-cols-3">
                    {/* Deduction Mode Selector: Open Days (Campus Closed) vs Working Days Only (Campus Open) */}
                    <div className="flex flex-col gap-2 sm:col-span-3">
                      <span className="text-xs font-bold text-foreground">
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
                            'flex flex-col items-start gap-0.5 rounded-xl border px-3.5 py-2.5 text-left transition-all',
                            holidayDeductionScope === 'open-days'
                              ? 'border-[#0095F6] bg-[#0095F6]/15 text-foreground'
                              : 'border-border/60 bg-popover text-muted-foreground hover:text-foreground',
                          )}
                        >
                          <span className="text-xs font-bold">
                            Campus Holiday — Deduct from Open Days
                          </span>
                          <span className="text-[11px] leading-snug text-muted-foreground">
                            Students depart home (e.g. 2nd Saturday, Eid, Vacation). Reduces Open Days & locks periods as Official Leave.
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
                            'flex flex-col items-start gap-0.5 rounded-xl border px-3.5 py-2.5 text-left transition-all',
                            holidayDeductionScope === 'working-days'
                              ? 'border-amber-500 bg-amber-500/15 text-foreground'
                              : 'border-border/60 bg-popover text-muted-foreground hover:text-foreground',
                          )}
                        >
                          <span className="text-xs font-bold">
                            Program / Study Leave — Deduct Working Days Only
                          </span>
                          <span className="text-[11px] leading-snug text-muted-foreground">
                            Campus stays OPEN (e.g. Gulzar Program, Study Leave). Open Days unchanged; reduces Working Days & locks classes as Official Leave.
                          </span>
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <span className="text-xs font-medium text-foreground">
                        Target Month & Year
                      </span>
                      <MonthYearSelect
                        idPrefix="pr-holiday-period"
                        value={holidayMonthId}
                        year={parseMonthId(holidayMonthId).year}
                        onChange={(nextMonthId) => setHolidayMonthId(nextMonthId)}
                        selectClassName="h-9 rounded-xl bg-popover px-2.5 text-xs font-semibold text-foreground outline-none"
                      />
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="pr-holiday-deduct" className="text-xs">
                        {holidayDeductionScope === 'working-days'
                          ? 'No-Class Days Deducted from Working Days'
                          : 'Holiday Days Deducted from Open Days'}
                      </Label>
                      <Input
                        id="pr-holiday-deduct"
                        type="number"
                        min={1}
                        max={25}
                        value={holidayDaysDeducted}
                        onChange={(e) => setHolidayDaysDeducted(e.target.value)}
                        className="h-9 rounded-xl font-mono text-xs tabular-nums"
                      />
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="pr-holiday-type" className="text-xs">
                        Holiday Classification
                      </Label>
                      <ThemeSelect
                        id="pr-holiday-type"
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
                        className="h-9 rounded-xl bg-popover px-3 text-xs font-semibold text-foreground outline-none"
                      >
                        <option value="monthly-second-saturday">
                          Monthly 2nd Saturday Leave (Open Days)
                        </option>
                        <option value="festival-holiday">
                          Festival / Special Holiday (Open Days)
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

                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="pr-dep-date" className="text-xs">
                        {holidayDeductionScope === 'working-days'
                          ? 'Leave Start Date (Calendar)'
                          : 'Departure Date (Calendar)'}
                      </Label>
                      <CalendarDatePicker
                        id="pr-dep-date"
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
                        className="h-9 w-full rounded-xl border-0 bg-popover px-3 text-xs"
                      />
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="pr-dep-time" className="text-xs">
                        {holidayDeductionScope === 'working-days'
                          ? 'Start Time (Clock)'
                          : 'Departure Time (Clock)'}
                      </Label>
                      <ClockTimePicker
                        id="pr-dep-time"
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
                        className="h-9 w-full rounded-xl border-0 bg-popover px-3 text-xs"
                      />
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="pr-ret-date" className="text-xs">
                        {holidayDeductionScope === 'working-days'
                          ? 'Leave End Date (Calendar)'
                          : 'Return Date (Calendar)'}
                      </Label>
                      <CalendarDatePicker
                        id="pr-ret-date"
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
                        className="h-9 w-full rounded-xl border-0 bg-popover px-3 text-xs"
                      />
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="pr-ret-time" className="text-xs">
                        {holidayDeductionScope === 'working-days'
                          ? 'End Time (Clock)'
                          : 'Return Time (Clock)'}
                      </Label>
                      <ClockTimePicker
                        id="pr-ret-time"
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
                        className="h-9 w-full rounded-xl border-0 bg-popover px-3 text-xs"
                      />
                    </div>
                  </div>
                )}

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="pr-notice-body" className="text-xs">
                    Announcement Details
                  </Label>
                  <textarea
                    id="pr-notice-body"
                    required
                    rows={3}
                    value={noticeBody}
                    onChange={(e) => setNoticeBody(e.target.value)}
                    placeholder="Write official principal announcement for all students, leaders, and usthads..."
                    className="rounded-xl bg-popover p-3 text-xs text-foreground outline-none"
                  />
                </div>

                {/* Target Classes Selector */}
                <div className="flex flex-col gap-2.5 rounded-2xl bg-[#0095F6]/[0.08] p-3.5">
                  <div className="flex flex-col gap-0.5">
                    <Label className="text-xs font-bold text-foreground">
                      Target Classes
                    </Label>
                    <p className="text-[11px] text-muted-foreground">
                      Choose whether this notice or official holiday applies to all 11 classes or only selected classes.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-4">
                    {(
                      [
                        {
                          id: 'all',
                          label: 'All 11 Classes',
                        },
                        {
                          id: 'bs-degree',
                          label: 'BS Degree (BS 5 – BS 1)',
                        },
                        {
                          id: 'high-school',
                          label: 'High School (HS 2A – 8th)',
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
                            'flex items-center justify-start gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold transition-all active:scale-[0.98]',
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
                    <div className="mt-1 flex flex-col gap-2 rounded-xl bg-popover p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-foreground">
                          Select Classes ({noticeCustomBatches.length} selected):
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setNoticeCustomBatches([...ALL_ACADEMY_CLASS_NAMES])}
                            className="text-[11px] font-semibold text-[#0077CC] hover:underline dark:text-[#0095F6]"
                          >
                            Select All 11
                          </button>
                          <span className="text-muted-foreground">·</span>
                          <button
                            type="button"
                            onClick={() => setNoticeCustomBatches([ALL_ACADEMY_CLASS_NAMES[0]])}
                            className="text-[11px] font-semibold text-muted-foreground hover:text-foreground"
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
                                'inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold transition-all active:scale-[0.97]',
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

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label className="inline-flex items-center gap-2 text-xs text-muted-foreground">
                    <input
                      type="checkbox"
                      checked={noticePinned}
                      onChange={(e) => setNoticePinned(e.target.checked)}
                      className="size-4 accent-[#0095F6]"
                    />
                    Pin to top of Campus Notice Board
                  </label>

                  <Button
                    type="submit"
                    disabled={!noticeTitle.trim() || !noticeBody.trim()}
                    className="rounded-full px-6 text-xs font-semibold disabled:opacity-50"
                  >
                    <Megaphone className="mr-1.5 size-3.5" aria-hidden="true" />
                    Publish Official Notice
                  </Button>
                </div>

                {noticeToast && (
                  <p className="rounded-xl bg-emerald-500/15 px-3.5 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    {noticeToast}
                  </p>
                )}
              </form>

              {customNotices.length > 0 && (
                <div className="mt-6 border-t border-border/40 pt-4">
                  <h4 className="mb-2.5 text-xs font-bold tracking-wider text-muted-foreground uppercase">
                    Manage Published Custom Notices ({customNotices.length})
                  </h4>
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {customNotices.map((n) => {
                      const nTargets = getNoticeTargetClasses(n)
                      const nTargetBadge = formatTargetClassesBadge(nTargets)
                      const isPdfBusy = noticeActionBusyKey === `pdf:${n.id}`
                      const isPrintBusy = noticeActionBusyKey === `print:${n.id}`
                      return (
                        <div
                          key={n.id}
                          className="flex flex-col justify-between gap-2.5 rounded-2xl bg-muted/45 p-3 text-xs sm:flex-row sm:items-center"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-foreground">{n.title}</p>
                            <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                              <span>{n.category}</span>
                              <span>•</span>
                              <span>{n.date}</span>
                              <span>•</span>
                              <span className="font-semibold text-[#0077CC] dark:text-[#0095F6]">{nTargetBadge}</span>
                              {n.holidayMeta?.isOfficialHoliday ? (
                                <>
                                  <span>•</span>
                                  <span
                                    className={cn(
                                      'font-semibold',
                                      resolveHolidayDeductionScope(n.holidayMeta) === 'working-days'
                                        ? 'text-amber-700 dark:text-amber-300'
                                        : 'text-emerald-700 dark:text-emerald-400',
                                    )}
                                  >
                                    {resolveHolidayDeductionScope(n.holidayMeta) === 'working-days'
                                      ? `−${n.holidayMeta.holidayDaysDeducted}d Working Days (Campus Open)`
                                      : `−${n.holidayMeta.holidayDaysDeducted}d Open Days`}
                                  </span>
                                </>
                              ) : null}
                            </p>
                          </div>
                          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={Boolean(noticeActionBusyKey)}
                              onClick={async () => {
                                setNoticeActionBusyKey(`pdf:${n.id}`)
                                try {
                                  await exportNoticeAsPdf(n, `${principal.name} • Principal`)
                                } finally {
                                  setNoticeActionBusyKey(null)
                                }
                              }}
                              className="h-7 rounded-lg px-2 text-[11px]"
                            >
                              {isPdfBusy ? (
                                <Loader2 className="mr-1 size-3 animate-spin" aria-hidden="true" />
                              ) : (
                                <Download className="mr-1 size-3 text-[#0077CC] dark:text-[#0095F6]" aria-hidden="true" />
                              )}
                              PDF
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={Boolean(noticeActionBusyKey)}
                              onClick={async () => {
                                setNoticeActionBusyKey(`print:${n.id}`)
                                try {
                                  await printOfficialNotice(n, `${principal.name} • Principal`)
                                } finally {
                                  setNoticeActionBusyKey(null)
                                }
                              }}
                              className="h-7 rounded-lg px-2 text-[11px]"
                            >
                              {isPrintBusy ? (
                                <Loader2 className="mr-1 size-3 animate-spin" aria-hidden="true" />
                              ) : (
                                <Printer className="mr-1 size-3 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                              )}
                              Print
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => handleToggleNoticePin(n.id)}
                              className="h-7 rounded-lg px-2 text-[11px]"
                            >
                              <Pin className="mr-1 size-3" aria-hidden="true" />
                              {n.pinned ? 'Unpin' : 'Pin'}
                            </Button>
                            <DeleteActionMenu
                              ariaLabel={`Options for ${n.title}`}
                              onConfirmDelete={() => handleDeleteCustomNotice(n.id)}
                            />
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}
            </Panel>

            <NoticeBoard allowExport issuerLabel={`${principal.name} • Principal`} />
          </div>
        )}

        {/* ==================== TAB 4: LIBRARY, DIGITAL KITABS, TIMETABLE & EXAM RESULTS ==================== */}
        {activeTab === 'library' && (
          <PrincipalLibraryHub
            principal={principal}
            librarySubTab={librarySubTab}
            onSelectLibrarySubTab={setLibrarySubTab}
            selectedClassName={selectedClassName}
            onSelectClassName={setSelectedClassName}
            selectedClassRepresentativeStudent={selectedClassRepresentativeStudent}
            localKitabUploads={localKitabUploads}
            kitabTitle={kitabTitle}
            kitabArabicTitle={kitabArabicTitle}
            kitabAuthor={kitabAuthor}
            kitabCategory={kitabCategory}
            kitabBatchLabel={kitabBatchLabel}
            kitabPages={kitabPages}
            kitabSummary={kitabSummary}
            uploadingKitab={uploadingKitab}
            kitabStatusMsg={kitabStatusMsg}
            fileInputRef={fileInputRef}
            activeSemesterToast={activeSemesterToast}
            timetablePdfBusy={timetablePdfBusy}
            onKitabTitleChange={setKitabTitle}
            onKitabArabicTitleChange={setKitabArabicTitle}
            onKitabAuthorChange={setKitabAuthor}
            onKitabCategoryChange={setKitabCategory}
            onKitabBatchLabelChange={setKitabBatchLabel}
            onKitabPagesChange={setKitabPages}
            onKitabSummaryChange={setKitabSummary}
            onSelectedPdfFileChange={setSelectedPdfFile}
            onUploadKitabPdf={handleUploadKitabPdf}
            onDeleteUploadedKitab={handleDeleteUploadedKitab}
            onSwitchActiveSemester={(sem) => {
              setActiveSemesterByPrincipal(sem)
              setTtEditSemesterTab(sem)
              refreshAllCampusData()
              setActiveSemesterToast(
                `Active Semester updated to Semester ${sem} across all portals.`,
              )
              setTimeout(() => setActiveSemesterToast(null), 4000)
            }}
            onOpenTimetableEditor={() => {
              setActiveTab('people')
              setPeopleSubTab('timetable')
            }}
            onTimetableExport={(scope, mode) => void handlePrincipalTimetableExport(scope, mode)}
          />
        )}

        {/* MONTHLY TESTS, STAR OF THE MONTH, HOLIDAY & SSF DA'WA LOGS, PRIVATE CONDUCT & ZADUL KHAIR PDF HUB (PRINCIPAL VIEW) */}
        {activeTab === 'monitor' && (
          <div className="flex flex-col gap-6">
            <Suspense fallback={null}>
              <UsthadAcademicHub
                actorId={`principal-${principal.usthadId || 'principal'}`}
                actorName={principal.name}
                role="principal"
                activeClassName={selectedClassName}
              />
            </Suspense>
            <StaffSecretaryPanel
              actorId={`principal-${principal.usthadId || 'principal'}`}
              actorName={principal.name}
              readOnly
            />
          </div>
        )}

        {/* TAB 3: WHATSAPP-STYLE CAMPUS MESSENGER & STAFF ROOM (Kept mounted for live delivery & presence sync) */}
        <div
          className={cn(
            activeTab === 'chat'
              ? 'max-lg:flex max-lg:flex-1 max-lg:min-h-0 max-lg:w-full max-lg:flex-col max-lg:overflow-hidden animate-in fade-in-0 duration-300'
              : 'hidden',
          )}
        >
          <Suspense fallback={null}>
            <CampusMessenger
              role="principal"
              principal={principal}
              activeClassName={selectedClassName}
              mobileFullScreen
              isMessengerVisible={activeTab === 'chat'}
            />
          </Suspense>
        </div>
        </main>
      </div>

      {/* PHONE & TABLET INSTAGRAM-STYLE BOTTOM NAVIGATION MENU BAR FOR PRINCIPAL (Hidden on Desktop lg:) */}
      <nav
        aria-label="Principal Mobile & Tablet Bottom Navigation"
        className="z-50 shrink-0 border-t border-border/50 bg-background/95 pb-[var(--safe-bottom)] backdrop-blur-xl lg:hidden"
      >
        <div className="mx-auto grid h-[60px] max-w-xl grid-cols-6 items-center px-1">
          {(() => {
            const monitorNewUpdates = navBadges.attendance + navBadges.academic
            const tabs: ReadonlyArray<{
              id: ExecutiveTab
              label: string
              icon: typeof Building2
              badge: number
              tone: 'violet' | 'red' | 'emerald'
            }> = [
              {
                id: 'monitor',
                label: 'Monitor',
                icon: Building2,
                badge: campusMetrics.periodsNotHeld > 0 ? campusMetrics.periodsNotHeld : monitorNewUpdates,
                tone: campusMetrics.periodsNotHeld > 0 ? 'red' : 'emerald',
              },
              { id: 'people', label: 'Directory', icon: Users, badge: 0, tone: 'emerald' },
              {
                id: 'leave',
                label: 'Leave',
                icon: ClipboardList,
                badge: campusMetrics.onLeaveNow > 0 ? campusMetrics.onLeaveNow : navBadges.leave,
                tone: campusMetrics.onLeaveNow > 0 ? 'red' : 'emerald',
              },
              { id: 'chat', label: 'Chat', icon: MessageCircle, badge: navBadges.chat, tone: 'violet' },
              { id: 'notices', label: 'Notices', icon: Megaphone, badge: navBadges.notices, tone: 'emerald' },
              { id: 'library', label: 'Library', icon: Library, badge: 0, tone: 'emerald' },
            ]
            return tabs.map((tab) => {
              const active = activeTab === tab.id
              const isChatTab = tab.id === 'chat'
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    selectExecutiveTab(tab.id)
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
            initialDate={selectedDate}
            preparedByRole="Principal"
            preparedByName={principal.name}
            preparedById={principal.staffId}
          />
        </Suspense>
      ) : null}

      <ConfirmActionDialog
        open={Boolean(confirmRestoreDialog)}
        variant={confirmRestoreDialog?.variant ?? 'restore'}
        title={confirmRestoreDialog?.title ?? 'Confirm Action?'}
        description={confirmRestoreDialog?.description ?? ''}
        details={confirmRestoreDialog?.details}
        confirmLabel={confirmRestoreDialog?.confirmLabel}
        busyLabel={confirmRestoreDialog?.busyLabel ?? 'Syncing to Firebase...'}
        busy={confirmDialogBusy}
        onCancel={() => {
          if (!confirmDialogBusy) setConfirmRestoreDialog(null)
        }}
        onConfirm={async () => {
          const action = confirmRestoreDialog?.onConfirm
          if (!action || confirmDialogBusy) return
          setConfirmDialogBusy(true)
          try {
            await action()
          } finally {
            setConfirmDialogBusy(false)
            setConfirmRestoreDialog(null)
          }
        }}
      />
    </div>
  )
}
