'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import {
  BookOpen,
  BookOpenCheck,
  Building2,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Crown,
  Download,
  Eye,
  FileText,
  GraduationCap,
  KeyRound,
  LogOut,
  Megaphone,
  Printer,
  RotateCcw,
  School,
  Search,
  ShieldCheck,
  Users,
} from 'lucide-react'
import { AppUpdateButton } from '@/components/app-update-manager'
import { BrandLogoMark, BrandWordmark } from '@/components/brand-wordmark'
import { CampusNotificationBar, CampusNotificationBell } from '@/components/campus-notifications'
import { InstitutionManagerSwitcher } from '@/components/dashboard/student-switcher'
import { CalendarDatePicker } from '@/components/ui/calendar-time-pickers'
import { BACK_PRIORITY, useBackHandler } from '@/lib/app-back-navigation'
import {
  ACADEMY_PRINCIPAL,
  ALL_ACADEMY_CLASS_NAMES,
  CLASS_LEADERS,
  CLASS_USTHADS,
  LEAVE_RECORDS_UPDATED_EVENT,
  OFFICIAL_CLASS_USTHADS,
  SHAIKHUNA_HAMZA_USTHAD,
  USTHAD_LEAVE_RECORDS_UPDATED_EVENT,
  ensureGovernanceRtdbSync,
  ensureLiveCampusFirestoreSync,
  ensureStudentLeavesRtdbSync,
  ensureUsthadLeavesRtdbSync,
  getActiveLoggedInManager,
  getActiveSemester,
  getActiveStaffSecretaryUsthad,
  getActiveStaffSecretaryUsthadId,
  getActiveSwadrUsthad,
  getActiveSwadrUsthadId,
  getCanonicalUsthadId,
  getClassLeadersForClass,
  getClassSemesterTimetableByClassName,
  getCleanLeaveReason,
  getEffectiveStudentAttendance,
  getLeaveCycleActorAttribution,
  extractLeaveActorMeta,
  hasAccountCustomPassword,
  isHsMergedSchoolClass,
  isNonTeachingTimetableSlot,
  getActiveLeaveSortTimestampMs,
  loadActiveOnLeaveStudentsForClass,
  loadActiveOnLeaveUsthads,
  loadAllUsthadLeaveRecordsLocal,
  loadAttendanceOverrides,
  loadCustomNotices,
  loadPeriodAttendanceSubmissions,
  normalizeArabicTimetableText,
  normalizeClassName,
  notices as defaultNotices,
  pairLeaveAndReturnCycles,
  pullCampusStateFromServer,
  resetAccountPasswordByManager,
  sanitizeTimetableTeacher,
  setPrincipalByManager,
  setStaffSecretaryByManager,
  setSwadrByManager,
  students,
  type ActiveUsthadLeaveInfo,
  type AttendanceOverrideMap,
  type Notice,
  type PeriodAttendanceSubmission,
  type UsthadLeaveEntry,
} from '@/components/dashboard/data'
import { Panel } from '@/components/dashboard/panel'
import { StaffSecretaryPanel } from '@/components/dashboard/staff-secretary-panel'
import { ProfileInitialsAvatar } from '@/components/dashboard/student-switcher'
import { exportAllClassesMasterTimetablePdf } from '@/components/dashboard/timetable-pdf'
import { ThemeToggle } from '@/components/theme-toggle'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ThemeSelect } from '@/components/ui/theme-select'
import { downloadBlobOnDevice } from '@/lib/mobile-pdf'
import { cn } from '@/lib/utils'

const ARABIC_CHAR_REGEX = /[\u0600-\u06FF]/

type InstitutionTab =
  | 'governance'
  | 'overview'
  | 'timetable'
  | 'directory'
  | 'syllabus'
  | 'notices'

function getTodayIsoDate(): string {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function InstitutionManagerDashboard() {
  const [activeTab, setActiveTab] = useState<InstitutionTab>('governance')
  const [configTick, setConfigTick] = useState(0)
  const [overrides, setOverrides] = useState<AttendanceOverrideMap>({})
  const [customNotices, setCustomNotices] = useState<Notice[]>([])
  const [periodSubs, setPeriodSubs] = useState<Record<string, PeriodAttendanceSubmission>>({})
  const [selectedDate, setSelectedDate] = useState<string>(getTodayIsoDate())
  const [selectedTtClass, setSelectedTtClass] = useState<string>('BS 5')
  const [selectedTtSemester, setSelectedTtSemester] = useState<1 | 2>(() => getActiveSemester())
  const [studentQuery, setStudentQuery] = useState<string>('')
  const [directoryClassFilter, setDirectoryClassFilter] = useState<string>('ALL')
  const [directoryStatusFilter, setDirectoryStatusFilter] = useState<
    'all' | 'academy' | 'leave' | 'custom-password'
  >('all')
  const [activeOnLeaveUsthads, setActiveOnLeaveUsthads] = useState<Record<string, ActiveUsthadLeaveInfo>>({})
  const [usthadLeaveLog, setUsthadLeaveLog] = useState<UsthadLeaveEntry[]>([])
  const [leaveTick, setLeaveTick] = useState(0)
  const [pdfBusy, setPdfBusy] = useState<string | null>(null)
  const [govToast, setGovToast] = useState<string | null>(null)
  const [pendingResetKey, setPendingResetKey] = useState<string | null>(null)
  const [passwordResetToast, setPasswordResetToast] = useState<string | null>(null)
  const scrollAreaRef = useRef<HTMLDivElement>(null)

  useBackHandler(BACK_PRIORITY.MODAL, Boolean(pendingResetKey), () => {
    setPendingResetKey(null)
    return true
  })

  useBackHandler(BACK_PRIORITY.TAB_HOME, activeTab !== 'governance', () => {
    setActiveTab('governance')
    scrollAreaRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
    return true
  })

  // Governance selection state (the ONLY editable controls for the Manager)
  const [selectedPrincipalId, setSelectedPrincipalId] = useState<string>(() =>
    getCanonicalUsthadId(ACADEMY_PRINCIPAL.usthadId || 'usthad-07'),
  )
  const [selectedSwadrId, setSelectedSwadrId] = useState<string>(() =>
    getActiveSwadrUsthadId(),
  )
  const [selectedSecretaryId, setSelectedSecretaryId] = useState<string>(() =>
    getActiveStaffSecretaryUsthadId(),
  )

  useEffect(() => {
    ensureGovernanceRtdbSync()
    ensureLiveCampusFirestoreSync()
    ensureStudentLeavesRtdbSync()
    ensureUsthadLeavesRtdbSync()
    function syncAll() {
      setOverrides(loadAttendanceOverrides())
      setCustomNotices(loadCustomNotices())
      setPeriodSubs(loadPeriodAttendanceSubmissions())
      setSelectedPrincipalId(getCanonicalUsthadId(ACADEMY_PRINCIPAL.usthadId || 'usthad-07'))
      setSelectedSwadrId(getActiveSwadrUsthadId())
      setSelectedSecretaryId(getActiveStaffSecretaryUsthadId())
      setActiveOnLeaveUsthads(loadActiveOnLeaveUsthads())
      setUsthadLeaveLog(loadAllUsthadLeaveRecordsLocal())
      setLeaveTick((t) => t + 1)
      setConfigTick((t) => t + 1)
    }
    syncAll()
    void pullCampusStateFromServer()

    window.addEventListener('ics-academy-config-updated', syncAll)
    window.addEventListener('ics-attendance-updated', syncAll)
    window.addEventListener('ics-period-attendance-updated', syncAll)
    window.addEventListener('ics-notices-updated', syncAll)
    window.addEventListener(LEAVE_RECORDS_UPDATED_EVENT, syncAll)
    window.addEventListener(USTHAD_LEAVE_RECORDS_UPDATED_EVENT, syncAll)
    window.addEventListener('storage', syncAll)
    return () => {
      window.removeEventListener('ics-academy-config-updated', syncAll)
      window.removeEventListener('ics-attendance-updated', syncAll)
      window.removeEventListener('ics-period-attendance-updated', syncAll)
      window.removeEventListener('ics-notices-updated', syncAll)
      window.removeEventListener(LEAVE_RECORDS_UPDATED_EVENT, syncAll)
      window.removeEventListener(USTHAD_LEAVE_RECORDS_UPDATED_EVENT, syncAll)
      window.removeEventListener('storage', syncAll)
    }
  }, [])

  const activeManager = useMemo(() => {
    void configTick
    return getActiveLoggedInManager()
  }, [configTick])
  const activeSemester = getActiveSemester()
  const lastActiveSemesterRef = useRef<1 | 2>(activeSemester)
  useEffect(() => {
    if (activeSemester !== lastActiveSemesterRef.current) {
      lastActiveSemesterRef.current = activeSemester
      setSelectedTtSemester(activeSemester)
    }
  }, [activeSemester])
  const activeSwadr = getActiveSwadrUsthad()
  const activeSecretary = getActiveStaffSecretaryUsthad()

  const allNotices = useMemo(() => {
    const byId = new Map<string, Notice>()
    for (const n of defaultNotices) byId.set(n.id, n)
    for (const n of customNotices) byId.set(n.id, n)
    return Array.from(byId.values())
  }, [customNotices])

  const studentOnLeaveMap = useMemo(() => {
    void leaveTick
    void configTick
    const combined: Record<
      string,
      { reason: string; sinceDate: string; sinceTime: string; createdAtMs?: number }
    > = {}
    for (const cls of ALL_ACADEMY_CLASS_NAMES) {
      const clsMap = loadActiveOnLeaveStudentsForClass(cls, selectedDate)
      for (const [sid, info] of Object.entries(clsMap)) {
        combined[sid] = info
      }
    }
    return combined
  }, [leaveTick, configTick, selectedDate, allNotices])

  const classOverviewRows = useMemo(() => {
    void configTick
    return ALL_ACADEMY_CLASS_NAMES.map((className) => {
      const norm = normalizeClassName(className)
      const batchStudents = students.filter((s) => normalizeClassName(s.className) === norm)
      const classUsthad = CLASS_USTHADS.find((u) => normalizeClassName(u.className) === norm)
      const leaders = getClassLeadersForClass(norm)
      const schedule = getClassSemesterTimetableByClassName(norm)
      const slots = activeSemester === 1 ? schedule.semester1 : schedule.semester2

      let totalPct = 0
      let onLeave = 0
      for (const st of batchStudents) {
        const eff = getEffectiveStudentAttendance(st, overrides, allNotices)
        const tracked = eff.attendance.present + eff.attendance.absent + eff.attendance.leave
        const pct = tracked > 0 ? Math.round((eff.attendance.present / tracked) * 100) : 100
        totalPct += pct
        if (studentOnLeaveMap[st.id]) {
          onLeave += 1
        }
      }
      const avgAttendance =
        batchStudents.length > 0 ? Math.round((totalPct / batchStudents.length) * 10) / 10 : 0

      let teachingPeriods = 0
      let conductedToday = 0
      let notHeldToday = 0
      schedule.periods.forEach((_, pIdx) => {
        const slot = slots[pIdx]
        if (!slot || isNonTeachingTimetableSlot(slot)) return
        teachingPeriods += 1
        const sub = periodSubs[`${selectedDate}__${norm}__${pIdx + 1}`]
        if (sub) {
          if (sub.sessionStatus === 'not-held') notHeldToday += 1
          else conductedToday += 1
        }
      })

      return {
        className: norm,
        classUsthad,
        leaders,
        studentCount: batchStudents.length,
        onLeave,
        avgAttendance,
        teachingPeriods,
        conductedToday,
        notHeldToday,
      }
    })
  }, [activeSemester, configTick, overrides, allNotices, periodSubs, selectedDate, studentOnLeaveMap])

  const totalOnLeave = classOverviewRows.reduce((s, r) => s + r.onLeave, 0)
  const totalInCampus = Math.max(0, students.length - totalOnLeave)
  const totalConductedToday = classOverviewRows.reduce((s, r) => s + r.conductedToday, 0)
  const totalTeachingToday = classOverviewRows.reduce((s, r) => s + r.teachingPeriods, 0)
  const activeOnLeaveUsthadsList = useMemo(
    () =>
      Object.values(activeOnLeaveUsthads).sort((a, b) => {
        const aMs = a.isHolidayAuto ? 0 : getActiveLeaveSortTimestampMs(a)
        const bMs = b.isHolidayAuto ? 0 : getActiveLeaveSortTimestampMs(b)
        if (bMs !== aMs) return bMs - aMs
        return (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0)
      }),
    [activeOnLeaveUsthads],
  )
  const pairedUsthadLeaveLog = useMemo(
    () => pairLeaveAndReturnCycles(usthadLeaveLog, (e) => getCanonicalUsthadId(e.usthadId)),
    [usthadLeaveLog],
  )

  const totalStudentsWithCustomPassword = students.filter((st) =>
    hasAccountCustomPassword(st.id),
  ).length

  const filteredStudents = useMemo(() => {
    void configTick
    const q = studentQuery.trim().toLowerCase()
    const filtered = students.filter((st) => {
      if (
        directoryClassFilter !== 'ALL' &&
        normalizeClassName(st.className) !== normalizeClassName(directoryClassFilter)
      ) {
        return false
      }
      const isLeave = Boolean(studentOnLeaveMap[st.id])
      if (directoryStatusFilter === 'leave' && !isLeave) return false
      if (directoryStatusFilter === 'academy' && isLeave) return false
      if (directoryStatusFilter === 'custom-password' && !hasAccountCustomPassword(st.id)) {
        return false
      }
      if (!q) return true
      return (
        st.name.toLowerCase().includes(q) ||
        st.admissionNo.toLowerCase().includes(q) ||
        st.className.toLowerCase().includes(q)
      )
    })
    if (directoryStatusFilter === 'leave') {
      return [...filtered].sort((a, b) => {
        const aInfo = studentOnLeaveMap[a.id]
        const bInfo = studentOnLeaveMap[b.id]
        const aMs = getActiveLeaveSortTimestampMs(aInfo)
        const bMs = getActiveLeaveSortTimestampMs(bInfo)
        if (bMs !== aMs) return bMs - aMs
        return (bInfo?.createdAtMs ?? 0) - (aInfo?.createdAtMs ?? 0)
      })
    }
    return filtered
  }, [
    configTick,
    studentQuery,
    directoryClassFilter,
    directoryStatusFilter,
    studentOnLeaveMap,
    totalStudentsWithCustomPassword,
  ])

  function handleResetUserPassword(accountKey: string, displayLabel: string) {
    const res = resetAccountPasswordByManager(accountKey)
    setPendingResetKey(null)
    if (!res.ok) {
      setPasswordResetToast(res.error || 'Could not reset password.')
      setTimeout(() => setPasswordResetToast(null), 5000)
      return
    }
    setConfigTick((t) => t + 1)
    setPasswordResetToast(
      res.hadCustomPassword
        ? `Password reset for ${displayLabel}. They can now log in with default credentials and set a new password.`
        : `${displayLabel} is already using default login credentials.`,
    )
    setTimeout(() => setPasswordResetToast(null), 6000)
  }

  function handleSavePrincipalChange() {
    const updated = setPrincipalByManager(selectedPrincipalId)
    if (updated) {
      setConfigTick((t) => t + 1)
      setGovToast(`Principal successfully updated to ${updated.name} (${updated.staffId}).`)
      setTimeout(() => setGovToast(null), 5000)
    }
  }

  function handleSaveSwadrChange() {
    const updated = setSwadrByManager(selectedSwadrId)
    setConfigTick((t) => t + 1)
    setGovToast(
      updated
        ? `Swadr appointed: ${updated.name} (${updated.staffId}). All-Class Student Leave & Return Registration authority is now active on their dashboard.`
        : 'Swadr assignment cleared.',
    )
    setTimeout(() => setGovToast(null), 5000)
  }

  function handleSaveStaffSecretaryChange() {
    const updated = setStaffSecretaryByManager(selectedSecretaryId)
    setConfigTick((t) => t + 1)
    setGovToast(
      updated
        ? `Staff Secretary appointed: ${updated.name} (${updated.staffId}). All-Class Student Leave Registration, Jamiathul Hind Syllabus & Staff Meeting Attendance are now enabled on their Usthad dashboard.`
        : 'Staff Secretary assignment cleared.',
    )
    setTimeout(() => setGovToast(null), 5000)
  }

  function jumpToSection(tab: InstitutionTab, sectionId?: string) {
    setActiveTab(tab)
    if (sectionId) {
      window.setTimeout(() => {
        const el = document.getElementById(sectionId)
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' })
        }
      }, 90)
    } else {
      handleSelectTab(tab)
    }
  }

  async function handleMasterTimetablePdf(mode: 'download' | 'print') {
    setPdfBusy(mode)
    try {
      await exportAllClassesMasterTimetablePdf({
        semester: selectedTtSemester,
        preparedByName: `${activeManager.name} (${activeManager.isAssistantManager ? 'Assistant Manager' : 'Manager'})`,
        mode,
      })
    } finally {
      setPdfBusy(null)
    }
  }

  const selectedTimetable = getClassSemesterTimetableByClassName(selectedTtClass)
  const selectedTimetableSlots =
    selectedTtSemester === 1 ? selectedTimetable.semester1 : selectedTimetable.semester2
  const hasSelectedMergedHs =
    isHsMergedSchoolClass(selectedTtClass) &&
    selectedTimetable.periods.length >= 5 &&
    selectedTimetableSlots
      .slice(0, 5)
      .every((s) => String(s?.subject || '').trim().toUpperCase() === 'SCHOOL CLASSES')

  const tabs: Array<{
    id: InstitutionTab
    label: string
    shortLabel: string
    icon: typeof Building2
  }> = [
    { id: 'governance', label: 'Leadership & Appointments', shortLabel: 'Lead', icon: ShieldCheck },
    { id: 'overview', label: 'All Classes Live', shortLabel: 'Live', icon: Eye },
    { id: 'timetable', label: 'Arabic Timetables', shortLabel: 'Schedule', icon: CalendarClock },
    { id: 'syllabus', label: 'Syllabus & Meetings', shortLabel: 'Syllabus', icon: BookOpenCheck },
    { id: 'directory', label: 'Faculty & Students', shortLabel: 'People', icon: Users },
    { id: 'notices', label: 'Notices & Holidays', shortLabel: 'Notices', icon: Megaphone },
  ]

  function handleSelectTab(nextTab: InstitutionTab) {
    setActiveTab(nextTab)
    if (scrollAreaRef.current) {
      scrollAreaRef.current.scrollTo({ top: 0, behavior: 'smooth' })
    }
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' })
    }
  }

  async function handleDownloadManagerBriefingPdf() {
    if (pdfBusy !== null) return
    setPdfBusy('briefing')
    try {
      const res = await fetch('/ICS-Academy-Manager-Briefing.pdf', { cache: 'no-cache' })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const blob = await res.blob()
      await downloadBlobOnDevice(blob, 'ICS-Academy-Manager-Briefing.pdf', 'application/pdf')
    } catch {
      setGovToast('Could not download Manager Briefing PDF. Please try again.')
    } finally {
      setPdfBusy(null)
    }
  }

  function handleSignOut() {
    window.dispatchEvent(new CustomEvent('ics-logout'))
  }

  return (
    <div className="lg:min-h-svh bg-background text-foreground transition-colors duration-300 max-lg:fixed max-lg:inset-0 max-lg:flex max-lg:flex-col max-lg:overflow-hidden lg:pl-64">
      {/* Desktop Sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-border/50 bg-background pt-[var(--safe-top)] transition-colors duration-300 lg:flex">
        <Link
          href="/"
          className="flex h-20 items-center gap-3 px-6"
          aria-label="ICS Academy Manhappatta home"
        >
          <BrandLogoMark className="h-10 w-auto shrink-0" />
          <BrandWordmark
            className="pt-[2px]"
            gapClassName="gap-[1px]"
            topClassName="translate-y-[1px] text-lg font-bold text-[#009245] dark:text-[#89C53F] leading-none"
            bottomClassName="text-[10px] font-semibold text-[#0077CC] dark:text-[#0095F6] leading-none"
          />
        </Link>

        <nav aria-label="Institution Manager Portal" className="flex flex-1 flex-col gap-1 p-4">
          <p className="px-3 pb-2 text-[0.7rem] font-semibold uppercase tracking-[0.18em] text-amber-600 dark:text-amber-400">
            Institution Portal
          </p>
          {tabs.map((t) => {
            const Icon = t.icon
            const active = activeTab === t.id
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => handleSelectTab(t.id)}
                className={cn(
                  'group flex items-center gap-3 rounded-2xl px-3.5 py-2.5 text-left text-sm font-medium transition-all duration-150 active:scale-[0.98]',
                  active
                    ? 'bg-[#0095F6]/14 font-semibold text-[#0077CC] dark:text-[#0095F6]'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                <Icon
                  className={cn(
                    'size-4.5 shrink-0 transition-colors',
                    active ? 'text-[#0095F6]' : 'group-hover:text-[#0095F6]',
                  )}
                  strokeWidth={active ? 2.15 : 1.85}
                  aria-hidden="true"
                />
                <span className="truncate">{t.label}</span>
              </button>
            )
          })}
        </nav>

        <div className="p-4">
          <button
            type="button"
            onClick={handleSignOut}
            className="flex w-full items-center gap-3 rounded-2xl px-3.5 py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-red-500/12 hover:text-red-500"
          >
            <LogOut className="size-4" aria-hidden="true" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Top Sticky Header with Phone Safe-Area Inset */}
      <header className="z-40 shrink-0 border-b border-border/50 bg-background/95 pt-[var(--safe-top)] backdrop-blur-md transition-colors duration-300 lg:sticky lg:top-0">
        <div className="flex h-16 items-center justify-between gap-2 px-3 sm:h-20 sm:gap-4 sm:px-5 md:px-8">
          <Link
            href="/"
            className="flex min-w-0 shrink-0 items-center gap-2 sm:gap-3 lg:hidden"
            aria-label="ICS Academy Manhappatta home"
          >
            <BrandLogoMark className="h-8 w-auto shrink-0 sm:h-10" />
            <BrandWordmark
              className="pt-[2px]"
              gapClassName="gap-[1px]"
              topClassName="translate-y-[1px] text-[14px] sm:text-lg font-bold text-[#009245] dark:text-[#89C53F] leading-none"
              bottomClassName="text-[8px] sm:text-[10px] font-semibold text-[#0077CC] dark:text-[#0095F6] leading-none"
            />
          </Link>

          <div className="hidden min-w-0 lg:block">
            <p className="text-[0.7rem] font-semibold uppercase tracking-[0.18em] text-amber-600 dark:text-amber-400">
              {activeManager.isAssistantManager
                ? 'Institution Portal · Assistant Manager'
                : 'Institution Portal · Manager Oversight'}
            </p>
            <p className="truncate text-sm font-semibold text-foreground">
              {activeManager.name}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
            <AppUpdateButton />
            <CampusNotificationBell className="text-foreground/85 hover:text-foreground dark:text-white/90 dark:hover:text-white" />
            <ThemeToggle className="text-foreground/85 hover:text-foreground dark:text-white/90 dark:hover:text-white" />
            <InstitutionManagerSwitcher onSignOut={handleSignOut} />
          </div>
        </div>
      </header>

      {/* Main Scroll Viewport */}
      <div
        ref={scrollAreaRef}
        className="max-lg:flex-1 max-lg:min-h-0 max-lg:w-full max-lg:overflow-y-auto max-lg:overflow-x-hidden max-lg:overscroll-y-contain"
      >
        <CampusNotificationBar />

        <main className="mx-auto flex w-full max-w-7xl flex-col gap-5 px-3.5 py-5 sm:gap-6 sm:px-5 sm:py-7 md:px-8 lg:py-9">
          {/* Welcome Banner — English Manager / Assistant Manager Name */}
          <div
            className={cn(
              'flex flex-col justify-between gap-4 rounded-3xl bg-gradient-to-br from-amber-500/14 via-card to-card p-4 sm:p-6 md:flex-row md:items-center',
              activeTab !== 'governance' && activeTab !== 'overview' && 'hidden lg:flex',
            )}
          >
            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-amber-700 dark:text-amber-400">
                  <Building2 className="size-3.5 shrink-0" aria-hidden="true" />
                  {activeManager.isAssistantManager ? 'Assistant Manager' : 'Institution Manager'}
                </span>
                <span aria-hidden="true" className="text-muted-foreground/60">
                  ·
                </span>
                <span className="text-muted-foreground">
                  Campus Oversight &amp; Leadership Appointments
                </span>
              </div>
              <h1 className="font-display text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
                {activeManager.name}
              </h1>
              <p className="text-xs font-medium text-muted-foreground sm:text-sm">
                {activeManager.designation}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {activeManager.usthadId ? (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    window.dispatchEvent(
                      new CustomEvent('ics-switch-role', {
                        detail: { role: 'usthad', usthadId: activeManager.usthadId },
                      }),
                    )
                  }}
                  className="h-10 rounded-full bg-amber-600 px-4 text-xs font-semibold text-white hover:bg-amber-700"
                >
                  <BookOpen className="mr-1.5 size-3.5" aria-hidden="true" />
                  My Class Usthad Workspace
                </Button>
              ) : null}
              <Button
                type="button"
                size="sm"
                disabled={pdfBusy !== null}
                onClick={() => void handleDownloadManagerBriefingPdf()}
                className="h-10 rounded-full bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                <FileText className="mr-1.5 size-3.5" aria-hidden="true" />
                {pdfBusy === 'briefing' ? 'Downloading...' : 'App Briefing PDF'}
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={pdfBusy !== null}
                onClick={() => void handleMasterTimetablePdf('download')}
                className="h-10 rounded-full bg-[#0095F6] px-4 text-xs font-semibold text-white hover:bg-[#0077CC]"
              >
                <Download className="mr-1.5 size-3.5" aria-hidden="true" />
                {pdfBusy === 'download' ? 'Generating PDF...' : 'Master Timetable PDF'}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={pdfBusy !== null}
                onClick={() => void handleMasterTimetablePdf('print')}
                className="h-10 rounded-full px-3.5 text-xs font-semibold"
              >
                <Printer className="mr-1.5 size-3.5" aria-hidden="true" />
                Print
              </Button>
            </div>
          </div>

          {/* Executive KPI Strip (All Cards Clickable -> Filtered Lists) */}
          <div
            className={cn(
              'grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3 lg:grid-cols-6',
              activeTab !== 'governance' && activeTab !== 'overview' && 'hidden lg:grid',
            )}
          >
            <button
              type="button"
              onClick={() => jumpToSection('governance', 'manager-principal-appointment')}
              className="min-w-0 rounded-2xl bg-card p-3.5 text-left transition-all hover:bg-card/80 hover:ring-1 hover:ring-[#0095F6]/40 active:scale-[0.98] sm:p-4"
            >
              <p className="text-[11px] font-medium text-muted-foreground sm:text-xs">
                Principal
              </p>
              <p className="mt-1 truncate font-display text-sm font-bold text-foreground sm:text-base">
                {ACADEMY_PRINCIPAL.name}
              </p>
              <p className="mt-0.5 truncate font-mono text-[10.5px] font-semibold text-[#0077CC] dark:text-[#0095F6]">
                {ACADEMY_PRINCIPAL.usthadStaffId} · Tap to edit
              </p>
            </button>

            <button
              type="button"
              onClick={() => jumpToSection('governance', 'manager-swadr-appointment')}
              className="min-w-0 rounded-2xl bg-card p-3.5 text-left transition-all hover:bg-card/80 hover:ring-1 hover:ring-amber-500/40 active:scale-[0.98] sm:p-4"
            >
              <p className="text-[11px] font-medium text-muted-foreground sm:text-xs">
                Swadr
              </p>
              <p className="mt-1 truncate font-display text-sm font-bold text-foreground sm:text-base">
                {activeSwadr ? activeSwadr.name : 'Not Appointed'}
              </p>
              <p className="mt-0.5 truncate font-mono text-[10.5px] font-semibold text-amber-600 dark:text-amber-400">
                {activeSwadr ? `${activeSwadr.staffId} · Leave Auth` : 'Select in Lead tab'}
              </p>
            </button>

            <button
              type="button"
              onClick={() => jumpToSection('governance', 'manager-staff-secretary-appointment')}
              className="min-w-0 rounded-2xl bg-card p-3.5 text-left transition-all hover:bg-card/80 hover:ring-1 hover:ring-emerald-500/40 active:scale-[0.98] sm:p-4"
            >
              <p className="text-[11px] font-medium text-muted-foreground sm:text-xs">
                Staff Secretary
              </p>
              <p className="mt-1 truncate font-display text-sm font-bold text-foreground sm:text-base">
                {activeSecretary ? activeSecretary.name : 'Not Appointed'}
              </p>
              <p className="mt-0.5 truncate font-mono text-[10.5px] font-semibold text-emerald-600 dark:text-emerald-400">
                {activeSecretary ? `${activeSecretary.staffId} · Leave & Syllabus` : 'Select in Lead tab'}
              </p>
            </button>

            <button
              type="button"
              onClick={() => {
                setDirectoryClassFilter('ALL')
                setDirectoryStatusFilter('academy')
                jumpToSection('directory', 'manager-students-directory')
              }}
              className="min-w-0 rounded-2xl bg-card p-3.5 text-left transition-all hover:bg-card/80 hover:ring-1 hover:ring-emerald-500/40 active:scale-[0.98] sm:p-4"
            >
              <p className="text-[11px] font-medium text-muted-foreground sm:text-xs">
                In Campus
              </p>
              <p className="mt-1 font-display text-xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400 sm:text-2xl">
                {totalInCampus}
              </p>
              <p className="mt-0.5 truncate text-[10.5px] text-muted-foreground">
                of {students.length} Students
              </p>
            </button>

            <button
              type="button"
              onClick={() => {
                setDirectoryClassFilter('ALL')
                setDirectoryStatusFilter('leave')
                jumpToSection('directory', 'manager-students-directory')
              }}
              className="min-w-0 rounded-2xl bg-card p-3.5 text-left transition-all hover:bg-card/80 hover:ring-1 hover:ring-red-500/40 active:scale-[0.98] sm:p-4"
            >
              <p className="text-[11px] font-medium text-muted-foreground sm:text-xs">
                Students On Leave
              </p>
              <p className="mt-1 font-display text-xl font-bold tabular-nums text-red-500 sm:text-2xl">
                {totalOnLeave}
              </p>
              <p className="mt-0.5 truncate text-[10.5px] text-muted-foreground">
                Tap to view list
              </p>
            </button>

            <button
              type="button"
              onClick={() => jumpToSection('overview', 'manager-staff-leave-log')}
              className="min-w-0 rounded-2xl bg-card p-3.5 text-left transition-all hover:bg-card/80 hover:ring-1 hover:ring-[#0095F6]/40 active:scale-[0.98] sm:p-4"
            >
              <p className="text-[11px] font-medium text-muted-foreground sm:text-xs">
                Staff On Leave
              </p>
              <p className="mt-1 font-display text-xl font-bold tabular-nums text-[#0077CC] dark:text-[#0095F6] sm:text-2xl">
                {activeOnLeaveUsthadsList.length}
              </p>
              <p className="mt-0.5 truncate text-[10.5px] text-muted-foreground">
                {totalConductedToday}/{totalTeachingToday} Periods · Sem {activeSemester}
              </p>
            </button>
          </div>

        {/* TAB 1: GOVERNANCE — PRINCIPAL, SWADR & STAFF SECRETARY */}
        {activeTab === 'governance' && (
          <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
            {govToast && (
              <div className="flex items-center justify-between gap-2 rounded-2xl bg-emerald-500/15 px-4 py-3 text-xs font-semibold text-emerald-700 dark:text-emerald-300 md:col-span-2 xl:col-span-3">
                <span className="inline-flex items-center gap-2">
                  <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
                  {govToast}
                </span>
                <button type="button" onClick={() => setGovToast(null)} className="underline">
                  Close
                </button>
              </div>
            )}

            {/* Appoint / Change Principal */}
            <Panel
              id="manager-principal-appointment"
              eyebrow="Manager Authority"
              title="Appoint / Change Principal"
              icon={Crown}
            >
              <div className="space-y-4">
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Select which Usthad serves as the Principal of ICS Academy &amp; Da’wa College Manhappatta. The Principal holds full Principal Portal access, institution-wide student leave/return registration authority, and private Usthad leave oversight.
                </p>

                <div className="rounded-2xl bg-[#0095F6]/10 p-4">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#0077CC] dark:text-[#0095F6]">
                    Current Principal
                  </p>
                  <p className="mt-1 font-display text-lg font-bold text-foreground">
                    {ACADEMY_PRINCIPAL.name}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Staff ID: {ACADEMY_PRINCIPAL.usthadStaffId} · Classes: {ACADEMY_PRINCIPAL.assignedClassesLabel}
                  </p>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="mgr-select-principal" className="text-xs font-semibold">
                    Select Usthad for Principal Position
                  </Label>
                  <ThemeSelect
                    id="mgr-select-principal"
                    value={selectedPrincipalId}
                    onChange={(e) => setSelectedPrincipalId(e.target.value)}
                    className="h-11 w-full rounded-2xl bg-muted/60 px-3.5 text-xs font-semibold text-foreground outline-none"
                  >
                    {OFFICIAL_CLASS_USTHADS.map((u) => (
                      <option key={u.id} value={getCanonicalUsthadId(u.id)}>
                        {u.name} ({u.staffId}) — {u.fullClassLabel}
                      </option>
                    ))}
                  </ThemeSelect>
                </div>

                <Button
                  type="button"
                  onClick={handleSavePrincipalChange}
                  disabled={
                    selectedPrincipalId === getCanonicalUsthadId(ACADEMY_PRINCIPAL.usthadId || 'usthad-07')
                  }
                  className="h-11 w-full rounded-full bg-[#0095F6] text-xs font-bold text-white hover:bg-[#0077CC] disabled:opacity-50"
                >
                  <Crown className="mr-1.5 size-4" aria-hidden="true" />
                  Confirm Principal Appointment
                </Button>
              </div>
            </Panel>

            {/* Appoint / Change Swadr */}
            <Panel
              id="manager-swadr-appointment"
              eyebrow="Manager Authority"
              title="Appoint / Change Swadr"
              icon={ShieldCheck}
            >
              <div className="space-y-4">
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Appoint the Usthad serving as Swadr. Together with the Principal and Staff Secretary, only these 3 Manager-appointed leaders are authorized to register student leave, mark campus returns, and approve student leave permissions across all 11 classes.
                </p>

                <div className="rounded-2xl bg-amber-500/10 p-4">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                    Current Swadr
                  </p>
                  <p className="mt-1 font-display text-lg font-bold text-foreground">
                    {activeSwadr ? activeSwadr.name : 'Not Assigned Yet'}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {activeSwadr
                      ? `Staff ID: ${activeSwadr.staffId} · All-Class Student Leave & Return Authority`
                      : 'Choose any Usthad below to appoint as Swadr.'}
                  </p>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="mgr-select-swadr" className="text-xs font-semibold">
                    Select Usthad for Swadr Position
                  </Label>
                  <ThemeSelect
                    id="mgr-select-swadr"
                    value={selectedSwadrId}
                    onChange={(e) => setSelectedSwadrId(e.target.value)}
                    className="h-11 w-full rounded-2xl bg-muted/60 px-3.5 text-xs font-semibold text-foreground outline-none"
                  >
                    <option value="">— No Swadr Assigned —</option>
                    {OFFICIAL_CLASS_USTHADS.map((u) => (
                      <option key={u.id} value={getCanonicalUsthadId(u.id)}>
                        {u.name} ({u.staffId}) — {u.fullClassLabel}
                      </option>
                    ))}
                  </ThemeSelect>
                </div>

                <Button
                  type="button"
                  onClick={handleSaveSwadrChange}
                  disabled={selectedSwadrId === getActiveSwadrUsthadId()}
                  className="h-11 w-full rounded-full bg-amber-600 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-50"
                >
                  <ShieldCheck className="mr-1.5 size-4" aria-hidden="true" />
                  Confirm Swadr Appointment
                </Button>
              </div>
            </Panel>

            {/* Appoint / Change Staff Secretary */}
            <Panel
              id="manager-staff-secretary-appointment"
              eyebrow="Manager Authority"
              title="Appoint / Change Staff Secretary"
              icon={BookOpenCheck}
            >
              <div className="space-y-4">
                <p className="text-xs leading-relaxed text-muted-foreground">
                  The Usthad appointed as Staff Secretary receives all-class student leave/return registration authority, Jamiathul Hind monthly syllabus editing across all 11 classes, A4 staff meeting PDFs, and faculty meeting attendance.
                </p>

                <div className="rounded-2xl bg-emerald-500/10 p-4">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                    Current Staff Secretary
                  </p>
                  <p className="mt-1 font-display text-lg font-bold text-foreground">
                    {activeSecretary ? activeSecretary.name : 'Not Assigned Yet'}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {activeSecretary
                      ? `Staff ID: ${activeSecretary.staffId} · Student Leave Authority, Syllabus & Meetings`
                      : 'Choose any Usthad below to activate Staff Secretary tools.'}
                  </p>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="mgr-select-secretary" className="text-xs font-semibold">
                    Select Usthad for Staff Secretary Position
                  </Label>
                  <ThemeSelect
                    id="mgr-select-secretary"
                    value={selectedSecretaryId}
                    onChange={(e) => setSelectedSecretaryId(e.target.value)}
                    className="h-11 w-full rounded-2xl bg-muted/60 px-3.5 text-xs font-semibold text-foreground outline-none"
                  >
                    <option value="">— No Staff Secretary Assigned —</option>
                    {OFFICIAL_CLASS_USTHADS.map((u) => (
                      <option key={u.id} value={getCanonicalUsthadId(u.id)}>
                        {u.name} ({u.staffId}) — {u.fullClassLabel}
                      </option>
                    ))}
                  </ThemeSelect>
                </div>

                <Button
                  type="button"
                  onClick={handleSaveStaffSecretaryChange}
                  disabled={selectedSecretaryId === getActiveStaffSecretaryUsthadId()}
                  className="h-11 w-full rounded-full bg-emerald-600 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  <BookOpenCheck className="mr-1.5 size-4" aria-hidden="true" />
                  Confirm Staff Secretary Appointment
                </Button>
              </div>
            </Panel>
          </div>
        )}

        {/* TAB 2: ALL 11 CLASSES LIVE OVERVIEW + PRIVATE STAFF LEAVE LOG (READ-ONLY) */}
        {activeTab === 'overview' && (
          <div className="space-y-6">
          <Panel
            id="manager-live-overview"
            eyebrow="Read-Only Campus Monitor"
            title="All 11 Classes Live Status (BS 5 – 8th)"
            icon={Eye}
            action={
              <CalendarDatePicker
                value={selectedDate}
                disallowFuture
                maxDate={getTodayIsoDate()}
                onChange={(nextIso) => {
                  const today = getTodayIsoDate()
                  const next = nextIso || today
                  setSelectedDate(next > today ? today : next)
                }}
                ariaLabel="Select campus monitor date from calendar"
                title="Campus Monitor Date"
                className="h-9 rounded-xl border-0 bg-muted/70 px-3 text-xs"
              />
            }
          >
            {/* Mobile Card List (Zero Horizontal Overflow) */}
            <div className="flex flex-col gap-2.5 md:hidden">
              {classOverviewRows.map((row) => (
                <div
                  key={`mob_${row.className}`}
                  className="rounded-2xl border border-border/50 bg-muted/30 p-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display text-sm font-bold text-[#0077CC] dark:text-[#0095F6]">
                      Class {row.className}
                    </span>
                    <span className="font-mono text-xs font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                      {row.avgAttendance}% Avg
                    </span>
                  </div>
                  <p className="mt-1 truncate text-xs font-semibold text-foreground">
                    {row.classUsthad?.name || 'Unassigned'}
                  </p>
                  {row.leaders.length > 0 && (
                    <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                      Leaders: {row.leaders.map((l) => l.studentName).join(' · ')}
                    </p>
                  )}
                  <div className="mt-2.5 grid grid-cols-3 gap-2 border-t border-border/40 pt-2.5 text-center text-[11px] tabular-nums">
                    <button
                      type="button"
                      onClick={() => {
                        setDirectoryClassFilter(row.className)
                        setDirectoryStatusFilter('all')
                        jumpToSection('directory', 'manager-students-directory')
                      }}
                      className="rounded-xl py-1 hover:bg-muted/60"
                    >
                      <p className="text-muted-foreground">Students</p>
                      <p className="font-mono text-xs font-bold text-foreground">
                        {row.studentCount}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDirectoryClassFilter(row.className)
                        setDirectoryStatusFilter('leave')
                        jumpToSection('directory', 'manager-students-directory')
                      }}
                      className="rounded-xl py-1 hover:bg-muted/60"
                    >
                      <p className="text-muted-foreground">On Leave</p>
                      <p className="font-mono text-xs font-bold text-red-500">{row.onLeave}</p>
                    </button>
                    <div className="py-1">
                      <p className="text-muted-foreground">Periods</p>
                      <p className="font-mono text-xs font-bold text-foreground">
                        {row.conductedToday}/{row.teachingPeriods}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Full Table */}
            <div className="hidden overflow-x-auto rounded-2xl border border-border/50 md:block">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border/40 bg-muted/45 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="px-3.5 py-3">Class</th>
                    <th className="px-3.5 py-3">Class Usthad</th>
                    <th className="px-3.5 py-3">Class Leaders</th>
                    <th className="px-3.5 py-3 text-center">Students</th>
                    <th className="px-3.5 py-3 text-center">On Leave</th>
                    <th className="px-3.5 py-3 text-center">Avg Attendance</th>
                    <th className="px-3.5 py-3 text-right">Today’s Periods</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/40 tabular-nums">
                  {classOverviewRows.map((row) => (
                    <tr key={row.className} className="hover:bg-muted/25">
                      <td className="px-3.5 py-3 font-bold text-[#0077CC] dark:text-[#0095F6]">
                        {row.className}
                      </td>
                      <td className="px-3.5 py-3 font-semibold text-foreground">
                        {row.classUsthad?.name || 'Unassigned'}
                      </td>
                      <td className="px-3.5 py-3 text-muted-foreground">
                        {row.leaders.map((l) => l.studentName).join(' · ') || '—'}
                      </td>
                      <td className="px-3.5 py-3 text-center font-mono font-bold text-foreground">
                        <button
                          type="button"
                          onClick={() => {
                            setDirectoryClassFilter(row.className)
                            setDirectoryStatusFilter('all')
                            jumpToSection('directory', 'manager-students-directory')
                          }}
                          className="rounded-lg px-2 py-0.5 hover:bg-muted"
                        >
                          {row.studentCount}
                        </button>
                      </td>
                      <td className="px-3.5 py-3 text-center font-mono font-bold text-red-500">
                        <button
                          type="button"
                          onClick={() => {
                            setDirectoryClassFilter(row.className)
                            setDirectoryStatusFilter('leave')
                            jumpToSection('directory', 'manager-students-directory')
                          }}
                          className="rounded-lg px-2 py-0.5 hover:bg-red-500/10"
                        >
                          {row.onLeave}
                        </button>
                      </td>
                      <td className="px-3.5 py-3 text-center font-mono font-bold text-emerald-600 dark:text-emerald-400">
                        {row.avgAttendance}%
                      </td>
                      <td className="px-3.5 py-3 text-right">
                        <span className="font-mono font-bold text-foreground">
                          {row.conductedToday}/{row.teachingPeriods}
                        </span>
                        {row.notHeldToday > 0 && (
                          <span className="ml-1.5 text-[10px] font-semibold text-red-500">
                            ({row.notHeldToday} not held)
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>

          {/* Private Principal & Institution Manager Staff Leave & Return Log */}
          <Panel
            id="manager-staff-leave-log"
            eyebrow="Confidential · Principal & Manager Only"
            title={`Staff Leave & Return Log (${pairedUsthadLeaveLog.length})`}
            icon={ClipboardList}
          >
            {activeOnLeaveUsthadsList.length > 0 && (
              <div className="mb-4 space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-red-600 dark:text-red-400">
                  Usthads Currently On Leave ({activeOnLeaveUsthadsList.length})
                </p>
                <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {activeOnLeaveUsthadsList.map((info) => {
                    const leaveActorLabel =
                      info.recordedByName || extractLeaveActorMeta(info.entry)?.displayLabel
                    return (
                      <div
                        key={`mgr_active_usthad_${info.usthadId}`}
                        className="rounded-2xl border border-red-500/25 bg-red-500/8 p-3.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate text-xs font-bold text-foreground">
                            {info.usthadName}
                          </p>
                          <span className="shrink-0 rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-bold text-white">
                            On Leave
                          </span>
                        </div>
                        <p className="mt-1 text-[11px] text-muted-foreground">
                          <span className="font-mono">{info.staffId}</span> ·{' '}
                          {getCleanLeaveReason(info.reason) || info.reason}
                        </p>
                        <p className="mt-0.5 font-mono text-[10.5px] text-muted-foreground">
                          Departed {info.sinceDate} {info.sinceTime ? `at ${info.sinceTime}` : ''}
                        </p>
                        {!info.isHolidayAuto && leaveActorLabel ? (
                          <p className="mt-1 text-[11px] font-medium text-muted-foreground">
                            Leave by:{' '}
                            <span className="font-semibold text-foreground">{leaveActorLabel}</span>
                          </p>
                        ) : null}
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            {pairedUsthadLeaveLog.length === 0 ? (
              <p className="rounded-2xl bg-muted/40 p-4 text-center text-xs text-muted-foreground">
                No Usthad leave records registered yet.
              </p>
            ) : (
              <div className="flex max-h-80 flex-col gap-2.5 overflow-y-auto pr-1">
                {pairedUsthadLeaveLog.map((cycle) => {
                  const primary = cycle.departure ?? cycle.returnEntry
                  if (!primary) return null
                  const { grantedByLabel, differentReturnByLabel } =
                    getLeaveCycleActorAttribution(cycle.departure, cycle.returnEntry)
                  const depReason = getCleanLeaveReason(cycle.departure?.reason)
                  return (
                    <div
                      key={`mgr_ul_${cycle.cycleId}`}
                      className="rounded-2xl bg-muted/45 p-3.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-bold text-foreground">{primary.usthadName}</span>
                          <span className="font-mono text-[11px] text-muted-foreground">
                            ({primary.staffId})
                          </span>
                        </div>
                        <span
                          className={cn(
                            'rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase',
                            cycle.isReturned
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                              : 'bg-red-500/15 text-red-600 dark:text-red-400',
                          )}
                        >
                          {cycle.isReturned ? 'Returned' : 'On Leave'}
                        </span>
                      </div>
                      <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
                        {cycle.departure && (
                          <div className="rounded-xl bg-background/70 px-3 py-2">
                            <p className="text-[10px] font-bold uppercase text-red-600 dark:text-red-400">
                              Leave Departure
                            </p>
                            <p className="mt-0.5 font-mono text-[11px] font-semibold text-foreground">
                              {cycle.departure.dateString} · {cycle.departure.timeString}
                            </p>
                            {depReason ? (
                              <p className="mt-0.5 text-[11px] text-muted-foreground">
                                {depReason}
                              </p>
                            ) : null}
                            {grantedByLabel ? (
                              <p className="mt-0.5 text-[11px] text-muted-foreground">
                                Leave by:{' '}
                                <span className="font-semibold text-foreground">
                                  {grantedByLabel}
                                </span>
                              </p>
                            ) : null}
                          </div>
                        )}
                        {cycle.returnEntry && (
                          <div className="rounded-xl bg-background/70 px-3 py-2">
                            <p className="text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-400">
                              Campus Return
                            </p>
                            <p className="mt-0.5 font-mono text-[11px] font-semibold text-foreground">
                              {cycle.returnEntry.dateString} · {cycle.returnEntry.timeString}
                            </p>
                            {differentReturnByLabel ? (
                              <p className="mt-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                                Return by:{' '}
                                <span className="font-semibold">{differentReturnByLabel}</span>
                              </p>
                            ) : null}
                          </div>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </Panel>
          </div>
        )}

        {/* TAB 3: ARABIC TIMETABLES (READ-ONLY) */}
        {activeTab === 'timetable' && (
          <Panel
            id="manager-arabic-timetable"
            eyebrow={`Read-Only Schedule · Semester ${selectedTtSemester}${selectedTtSemester === activeSemester ? ' (Active)' : ''}`}
            title={`Arabic Timetable · Class ${selectedTtClass}`}
            icon={CalendarClock}
            action={
              <div className="flex flex-wrap items-center gap-1.5">
                <div className="inline-flex rounded-full bg-muted/70 p-0.5">
                  {([1, 2] as const).map((sem) => {
                    const isViewing = selectedTtSemester === sem
                    const isLiveSem = activeSemester === sem
                    return (
                      <button
                        key={`mgr_sem_${sem}`}
                        type="button"
                        onClick={() => setSelectedTtSemester(sem)}
                        className={cn(
                          'rounded-full px-2.5 py-1 text-xs font-bold transition-all',
                          isViewing
                            ? 'bg-[#0095F6] text-white'
                            : 'text-muted-foreground hover:text-foreground',
                        )}
                      >
                        Sem {sem}
                        {isLiveSem ? ' · Active' : ''}
                      </button>
                    )
                  })}
                </div>
                <Button
                  type="button"
                  size="sm"
                  disabled={pdfBusy !== null}
                  onClick={() => void handleMasterTimetablePdf('download')}
                  className="h-8 rounded-full bg-[#0095F6] px-3 text-xs font-semibold text-white hover:bg-[#0077CC]"
                >
                  <Download className="mr-1.5 size-3.5" aria-hidden="true" />
                  3-Page Master PDF
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={pdfBusy !== null}
                  onClick={() => void handleMasterTimetablePdf('print')}
                  className="h-8 rounded-full px-3 text-xs font-semibold"
                >
                  <Printer className="mr-1.5 size-3.5" aria-hidden="true" />
                  Print
                </Button>
              </div>
            }
          >
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {ALL_ACADEMY_CLASS_NAMES.map((cls) => (
                    <button
                      key={`mgr_tt_${cls}`}
                      type="button"
                      onClick={() => setSelectedTtClass(cls)}
                      className={cn(
                        'rounded-full px-3 py-1.5 text-xs font-semibold transition-all',
                        selectedTtClass === cls
                          ? 'bg-[#0095F6] text-white'
                          : 'bg-muted/65 text-muted-foreground hover:bg-muted hover:text-foreground',
                      )}
                    >
                      {cls}
                    </button>
                  ))}
                </div>
                <span className="inline-flex items-center rounded-full bg-emerald-500/12 px-3 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                  Live Campus Schedule: Semester {activeSemester}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5">
                {hasSelectedMergedHs && (
                  <div className="flex flex-col justify-between rounded-2xl border border-[#0095F6]/20 bg-[#0095F6]/10 p-4 sm:col-span-2 lg:col-span-4 xl:col-span-5">
                    <div className="flex items-center justify-between gap-2 border-b border-[#0095F6]/15 pb-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase text-[#0077CC] dark:text-[#0095F6]">
                        <School className="size-3.5" aria-hidden="true" />
                        Periods 1 – 5
                      </span>
                      <span className="text-xs tabular-nums text-muted-foreground">
                        6:30 am – 10:45 am
                      </span>
                    </div>
                    <p className="mt-2.5 font-display text-base font-bold tracking-wider text-foreground uppercase">
                      SCHOOL CLASSES
                    </p>
                  </div>
                )}

                {selectedTimetable.periods.map((period, idx) => {
                  if (hasSelectedMergedHs && idx < 5) return null
                  const slot = selectedTimetableSlots[idx]
                  if (!slot) return null
                  const subj = normalizeArabicTimetableText(slot.subject)
                  const teach = sanitizeTimetableTeacher(slot.teacher)
                  if (!subj && !teach) return null
                  const isArSubj = ARABIC_CHAR_REGEX.test(subj)
                  const isArTeach = ARABIC_CHAR_REGEX.test(teach)
                  const isNonTeach = isNonTeachingTimetableSlot(slot)
                  return (
                    <div
                      key={`mgr_slot_${selectedTtClass}_${idx}`}
                      className={cn(
                        'flex flex-col justify-between rounded-2xl p-3.5',
                        isNonTeach ? 'bg-muted/35' : 'bg-muted/60',
                      )}
                    >
                      <div className="flex items-center justify-between gap-2 border-b border-border/35 pb-1.5">
                        <span className="text-xs font-bold uppercase text-[#0077CC] dark:text-[#0095F6]">
                          {period.label}
                        </span>
                        <span className="text-[11px] tabular-nums text-muted-foreground">
                          {period.time}
                        </span>
                      </div>
                      <div className="mt-2.5 space-y-1">
                        <p
                          dir={isArSubj ? 'rtl' : 'ltr'}
                          className={cn(
                            'font-semibold text-foreground',
                            isArSubj ? 'font-arabic text-right text-base' : 'text-sm',
                          )}
                        >
                          {subj}
                        </p>
                        {teach && (
                          <p
                            dir={isArTeach ? 'rtl' : 'ltr'}
                            className={cn(
                              'text-muted-foreground',
                              isArTeach ? 'font-arabic text-right text-sm' : 'text-xs',
                            )}
                          >
                            {teach}
                          </p>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          </Panel>
        )}

        {/* TAB 4: JAMIATHUL HIND SYLLABUS & STAFF MEETINGS (READ-ONLY) */}
        {activeTab === 'syllabus' && (
          <StaffSecretaryPanel
            actorId={activeManager.usthadId || activeManager.id}
            actorName={activeManager.name}
            readOnly
          />
        )}

        {/* TAB 5: FACULTY, LEADERS & STUDENTS DIRECTORY + PASSWORD RESET */}
        {activeTab === 'directory' && (
          <div className="space-y-6">
            {passwordResetToast && (
              <div
                role="status"
                className="flex items-center justify-between gap-2 rounded-2xl bg-emerald-500/15 px-4 py-3 text-xs font-semibold text-emerald-700 dark:text-emerald-300"
              >
                <span className="inline-flex items-center gap-2">
                  <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
                  {passwordResetToast}
                </span>
                <button
                  type="button"
                  onClick={() => setPasswordResetToast(null)}
                  className="shrink-0 underline"
                >
                  Close
                </button>
              </div>
            )}

            <Panel
              id="manager-faculty-directory"
              eyebrow="Directory & Password Reset"
              title="Academy Leadership & Usthads"
              icon={GraduationCap}
            >
              <div className="mb-4 grid gap-3 md:grid-cols-2">
                <div className="rounded-2xl bg-muted/45 p-4">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#0077CC] dark:text-[#0095F6]">
                    Chief Mudarris &amp; Patron
                  </p>
                  <p className="mt-1 font-display text-lg font-bold text-foreground">
                    {SHAIKHUNA_HAMZA_USTHAD.name}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {SHAIKHUNA_HAMZA_USTHAD.designation} · Senior Batches: {SHAIKHUNA_HAMZA_USTHAD.valiyaBatches.join(', ')}
                  </p>
                </div>

                {/* Principal Portal Account Password Reset */}
                {(() => {
                  const principalHasCustomPwd = hasAccountCustomPassword('principal')
                  const confirmingPrincipal = pendingResetKey === 'principal'
                  return (
                    <div className="flex flex-col justify-between gap-3 rounded-2xl bg-[#0095F6]/8 p-4">
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-[11px] font-bold uppercase tracking-wider text-[#0077CC] dark:text-[#0095F6]">
                            Principal Portal Login
                          </p>
                          <span className="font-mono text-[11px] font-semibold text-muted-foreground">
                            ID: {ACADEMY_PRINCIPAL.staffId}
                          </span>
                        </div>
                        <p className="mt-1 font-display text-base font-bold text-foreground">
                          {ACADEMY_PRINCIPAL.name}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/40 pt-2.5">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                          <KeyRound className="size-3.5 text-[#0077CC] dark:text-[#0095F6]" aria-hidden="true" />
                          {principalHasCustomPwd ? 'Custom password active' : 'Default login active'}
                        </span>
                        {principalHasCustomPwd ? (
                          confirmingPrincipal ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setPendingResetKey(null)}
                                className="rounded-lg bg-background px-2.5 py-1 text-[11px] font-medium text-muted-foreground hover:text-foreground"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  handleResetUserPassword(
                                    'principal',
                                    `Principal (${ACADEMY_PRINCIPAL.name})`,
                                  )
                                }
                                className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-red-700"
                              >
                                <RotateCcw className="size-3" aria-hidden="true" />
                                Confirm Reset
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setPendingResetKey('principal')}
                              className="inline-flex items-center gap-1 rounded-lg bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-700 transition-colors hover:bg-amber-500/25 dark:text-amber-400"
                            >
                              <RotateCcw className="size-3" aria-hidden="true" />
                              Reset Password
                            </button>
                          )
                        ) : null}
                      </div>
                    </div>
                  )
                })()}
              </div>

              <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                {OFFICIAL_CLASS_USTHADS.map((u) => {
                  const cid = getCanonicalUsthadId(u.id)
                  const isSec = cid === getActiveStaffSecretaryUsthadId()
                  const isSwd = cid === getActiveSwadrUsthadId()
                  const isStaffOnLeave = Boolean(activeOnLeaveUsthads[cid])
                  const hasCustomPwd = hasAccountCustomPassword(cid)
                  const isConfirming = pendingResetKey === cid
                  return (
                    <div
                      key={u.id}
                      className="flex flex-col justify-between gap-2.5 rounded-2xl bg-muted/40 p-3.5"
                    >
                      <div className="flex items-center gap-3">
                        <ProfileInitialsAvatar
                          name={u.name}
                          avatarUrl={u.avatarUrl}
                          className="size-11 shrink-0 text-xs"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-[10px] font-bold text-[#0077CC] dark:text-[#0095F6]">
                              {u.staffId}
                            </span>
                            {u.isPrincipalRole && (
                              <span className="rounded-full bg-[#0095F6] px-2 py-0.5 text-[10px] font-bold text-white">
                                Principal
                              </span>
                            )}
                            {isSwd && (
                              <span className="rounded-full bg-amber-600 px-2 py-0.5 text-[10px] font-bold text-white">
                                Swadr
                              </span>
                            )}
                            {isSec && (
                              <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white">
                                Staff Secretary
                              </span>
                            )}
                            {isStaffOnLeave && (
                              <span className="rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-bold text-white">
                                On Leave
                              </span>
                            )}
                          </div>
                          <p className="truncate text-sm font-bold text-foreground">{u.name}</p>
                          <p className="truncate text-[11px] text-muted-foreground">
                            {u.fullClassLabel} · {u.designation}
                          </p>
                        </div>
                      </div>

                      {hasCustomPwd ? (
                        <div className="flex items-center justify-between gap-2 border-t border-border/40 pt-2">
                          <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-emerald-700 dark:text-emerald-400">
                            <KeyRound className="size-3" aria-hidden="true" />
                            Password Set
                          </span>
                          {isConfirming ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => setPendingResetKey(null)}
                                className="rounded-lg bg-background px-2 py-0.5 text-[10.5px] font-medium text-muted-foreground hover:text-foreground"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  handleResetUserPassword(cid, `${u.name} (${u.staffId})`)
                                }
                                className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-2 py-0.5 text-[10.5px] font-semibold text-white hover:bg-red-700"
                              >
                                <RotateCcw className="size-2.5" aria-hidden="true" />
                                Confirm
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setPendingResetKey(cid)}
                              className="inline-flex items-center gap-1 rounded-lg bg-amber-500/15 px-2 py-0.5 text-[10.5px] font-semibold text-amber-700 transition-colors hover:bg-amber-500/25 dark:text-amber-400"
                            >
                              <RotateCcw className="size-2.5" aria-hidden="true" />
                              Reset Password
                            </button>
                          )}
                        </div>
                      ) : null}
                    </div>
                  )
                })}
              </div>
            </Panel>

            <Panel
              id="manager-students-directory"
              eyebrow="Student Roster & Password Reset"
              title={`All Students (${filteredStudents.length})`}
              icon={ClipboardList}
            >
              <div className="mb-4 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="relative min-w-0 flex-1">
                  <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={studentQuery}
                    onChange={(e) => setStudentQuery(e.target.value)}
                    placeholder="Search student name, ID, or class..."
                    className="h-10 w-full rounded-full pl-9 text-xs"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <ThemeSelect
                    value={directoryClassFilter}
                    onChange={(e) => setDirectoryClassFilter(e.target.value)}
                    className="h-10 w-full rounded-full bg-muted/60 px-4 text-xs font-semibold text-foreground outline-none sm:w-auto"
                  >
                    <option value="ALL">All 11 Classes ({students.length})</option>
                    {ALL_ACADEMY_CLASS_NAMES.map((cls) => (
                      <option key={cls} value={cls}>
                        Class {cls}
                      </option>
                    ))}
                  </ThemeSelect>
                  <ThemeSelect
                    value={directoryStatusFilter}
                    onChange={(e) =>
                      setDirectoryStatusFilter(
                        e.target.value as 'all' | 'academy' | 'leave' | 'custom-password',
                      )
                    }
                    className="h-10 w-full rounded-full bg-muted/60 px-4 text-xs font-semibold text-foreground outline-none sm:w-auto"
                  >
                    <option value="all">All Status ({students.length})</option>
                    <option value="academy">In Campus ({totalInCampus})</option>
                    <option value="leave">On Leave ({totalOnLeave})</option>
                    <option value="custom-password">
                      Custom Password Set ({totalStudentsWithCustomPassword})
                    </option>
                  </ThemeSelect>
                </div>
              </div>

              {/* Mobile Student Cards */}
              <div className="flex max-h-[460px] flex-col gap-2 overflow-y-auto md:hidden">
                {filteredStudents.map((st) => {
                  const eff = getEffectiveStudentAttendance(st, overrides, allNotices)
                  const total =
                    eff.attendance.present + eff.attendance.absent + eff.attendance.leave
                  const rate =
                    total > 0 ? Math.round((eff.attendance.present / total) * 100) : 100
                  const leader = CLASS_LEADERS.find((l) => l.studentId === st.id)
                  const leaveInfo = studentOnLeaveMap[st.id]
                  const hasCustomPwd = hasAccountCustomPassword(st.id)
                  const isConfirming = pendingResetKey === st.id
                  return (
                    <div
                      key={`mob_st_${st.id}`}
                      className="flex flex-col gap-2 rounded-2xl bg-muted/35 px-3.5 py-3"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-bold text-foreground">{st.name}</p>
                          <p className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">
                            {st.admissionNo} · {st.className}
                            {leader ? ` · ${leader.roleTitle}` : ''}
                          </p>
                          {leaveInfo ? (
                            <p className="mt-0.5 truncate text-[10.5px] text-muted-foreground">
                              {leaveInfo.reason}
                            </p>
                          ) : null}
                        </div>
                        {leaveInfo ? (
                          <span className="shrink-0 rounded-full bg-red-600 px-2.5 py-0.5 text-[10.5px] font-bold text-white">
                            On Leave
                          </span>
                        ) : (
                          <span className="shrink-0 font-mono text-xs font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                            {rate}%
                          </span>
                        )}
                      </div>

                      {hasCustomPwd ? (
                        <div className="flex items-center justify-between gap-2 border-t border-border/40 pt-2">
                          <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-emerald-700 dark:text-emerald-400">
                            <KeyRound className="size-3" aria-hidden="true" />
                            Custom Password
                          </span>
                          {isConfirming ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => setPendingResetKey(null)}
                                className="rounded-lg bg-background px-2 py-0.5 text-[10.5px] font-medium text-muted-foreground hover:text-foreground"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  handleResetUserPassword(
                                    st.id,
                                    `${st.name} (${st.admissionNo})`,
                                  )
                                }
                                className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-2 py-0.5 text-[10.5px] font-semibold text-white hover:bg-red-700"
                              >
                                <RotateCcw className="size-2.5" aria-hidden="true" />
                                Confirm
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setPendingResetKey(st.id)}
                              className="inline-flex items-center gap-1 rounded-lg bg-amber-500/15 px-2 py-0.5 text-[10.5px] font-semibold text-amber-700 transition-colors hover:bg-amber-500/25 dark:text-amber-400"
                            >
                              <RotateCcw className="size-2.5" aria-hidden="true" />
                              Reset Pass
                            </button>
                          )}
                        </div>
                      ) : null}
                    </div>
                  )
                })}
              </div>

              {/* Desktop Student Table */}
              <div className="hidden max-h-[420px] overflow-auto rounded-2xl border border-border/50 md:block">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 border-b border-border/40 bg-muted/70 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground backdrop-blur">
                    <tr>
                      <th className="px-3.5 py-2.5">Admission No</th>
                      <th className="px-3.5 py-2.5">Student Name</th>
                      <th className="px-3.5 py-2.5">Class</th>
                      <th className="px-3.5 py-2.5">Status / Role</th>
                      <th className="px-3.5 py-2.5 text-right">Attendance</th>
                      <th className="px-3.5 py-2.5 text-right">Password</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/40 tabular-nums">
                    {filteredStudents.map((st) => {
                      const eff = getEffectiveStudentAttendance(st, overrides, allNotices)
                      const total =
                        eff.attendance.present + eff.attendance.absent + eff.attendance.leave
                      const rate =
                        total > 0 ? Math.round((eff.attendance.present / total) * 100) : 100
                      const leader = CLASS_LEADERS.find((l) => l.studentId === st.id)
                      const leaveInfo = studentOnLeaveMap[st.id]
                      const hasCustomPwd = hasAccountCustomPassword(st.id)
                      const isConfirming = pendingResetKey === st.id
                      return (
                        <tr key={st.id} className="hover:bg-muted/25">
                          <td className="px-3.5 py-2.5 font-mono font-semibold text-[#0077CC] dark:text-[#0095F6]">
                            {st.admissionNo}
                          </td>
                          <td className="px-3.5 py-2.5 font-semibold text-foreground">{st.name}</td>
                          <td className="px-3.5 py-2.5">{st.className}</td>
                          <td className="px-3.5 py-2.5 text-muted-foreground">
                            {leaveInfo ? (
                              <span className="inline-flex items-center rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-bold text-white">
                                On Leave
                              </span>
                            ) : (
                              leader ? leader.roleTitle : 'In Campus'
                            )}
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400">
                            {rate}%
                          </td>
                          <td className="px-3.5 py-2.5 text-right">
                            {hasCustomPwd ? (
                              isConfirming ? (
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => setPendingResetKey(null)}
                                    className="rounded-lg bg-muted px-2 py-1 text-[10.5px] font-medium text-muted-foreground hover:text-foreground"
                                  >
                                    Cancel
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleResetUserPassword(
                                        st.id,
                                        `${st.name} (${st.admissionNo})`,
                                      )
                                    }
                                    className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-2 py-1 text-[10.5px] font-semibold text-white hover:bg-red-700"
                                  >
                                    <RotateCcw className="size-3" aria-hidden="true" />
                                    Confirm
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setPendingResetKey(st.id)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-amber-500/15 px-2.5 py-1 text-[10.5px] font-semibold text-amber-700 transition-colors hover:bg-amber-500/25 dark:text-amber-400"
                                >
                                  <RotateCcw className="size-3" aria-hidden="true" />
                                  Reset Pass
                                </button>
                              )
                            ) : (
                              <span className="text-[11px] text-muted-foreground">Default</span>
                            )}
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

        {/* TAB 6: NOTICES & HOLIDAYS (READ-ONLY) */}
        {activeTab === 'notices' && (
          <Panel
            id="manager-notices-readonly"
            eyebrow="Read-Only Campus Circulars"
            title={`Academy Notices & Holidays (${allNotices.length})`}
            icon={Megaphone}
          >
            <div className="space-y-3">
              {allNotices.map((n) => (
                <div key={n.id} className="rounded-2xl bg-muted/40 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className="font-bold text-[#0077CC] dark:text-[#0095F6]">
                      {n.category}
                    </span>
                    <span className="font-mono tabular-nums text-muted-foreground">{n.date}</span>
                  </div>
                  <h4 className="mt-1.5 font-display text-sm font-bold text-foreground sm:text-base">
                    {n.title}
                  </h4>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{n.body}</p>
                </div>
              ))}
            </div>
          </Panel>
        )}
        </main>
      </div>

      {/* PHONE & TABLET BOTTOM NAVIGATION MENU BAR FOR INSTITUTION MANAGER (Hidden on Desktop lg:) */}
      <nav
        aria-label="Institution Manager Bottom Navigation"
        className="z-50 shrink-0 border-t border-border/50 bg-background/95 pb-[var(--safe-bottom)] backdrop-blur-xl lg:hidden"
      >
        <div className="mx-auto grid h-[60px] max-w-xl grid-cols-6 items-center px-1">
          {tabs.map((tab) => {
            const Icon = tab.icon
            const active = activeTab === tab.id
            return (
              <button
                key={`mob_nav_${tab.id}`}
                type="button"
                onClick={() => handleSelectTab(tab.id)}
                className={cn(
                  'flex flex-col items-center justify-center gap-1 py-1 transition-all duration-150 active:scale-95',
                  active ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <span
                  className={cn(
                    'relative flex h-8 w-11 items-center justify-center rounded-full transition-all duration-150',
                    active && 'bg-foreground/10 dark:bg-white/12',
                  )}
                >
                  <Icon
                    className="size-[20px]"
                    strokeWidth={active ? 2.4 : 1.75}
                    aria-hidden="true"
                  />
                </span>
                <span
                  className={cn(
                    'text-[10px] leading-none',
                    active ? 'font-bold text-foreground' : 'font-medium',
                  )}
                >
                  {tab.shortLabel}
                </span>
              </button>
            )
          })}
        </div>
      </nav>
    </div>
  )
}
