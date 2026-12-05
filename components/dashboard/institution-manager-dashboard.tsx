'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import {
  BookOpenCheck,
  Building2,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Crown,
  Download,
  Eye,
  GraduationCap,
  LogOut,
  Megaphone,
  Printer,
  School,
  Search,
  ShieldCheck,
  Users,
} from 'lucide-react'
import { AppUpdateButton } from '@/components/app-update-manager'
import { BrandLogoMark, BrandWordmark } from '@/components/brand-wordmark'
import { CampusNotificationBar, CampusNotificationBell } from '@/components/campus-notifications'
import {
  ACADEMY_MANAGER,
  ACADEMY_PRINCIPAL,
  ALL_ACADEMY_CLASS_NAMES,
  CLASS_LEADERS,
  CLASS_USTHADS,
  OFFICIAL_CLASS_USTHADS,
  SHAIKHUNA_HAMZA_USTHAD,
  ensureGovernanceRtdbSync,
  getActiveSemester,
  getActiveStaffSecretaryUsthad,
  getActiveStaffSecretaryUsthadId,
  getCanonicalUsthadId,
  getClassLeadersForClass,
  getClassSemesterTimetableByClassName,
  getEffectiveStudentAttendance,
  isHsMergedSchoolClass,
  isNonTeachingTimetableSlot,
  loadAttendanceOverrides,
  loadCustomNotices,
  loadPeriodAttendanceSubmissions,
  normalizeArabicTimetableText,
  normalizeClassName,
  notices as defaultNotices,
  pullCampusStateFromServer,
  sanitizeTimetableTeacher,
  setPrincipalByManager,
  setStaffSecretaryByManager,
  students,
  type AttendanceOverrideMap,
  type Notice,
  type PeriodAttendanceSubmission,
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
  const [, setConfigTick] = useState(0)
  const [overrides, setOverrides] = useState<AttendanceOverrideMap>({})
  const [customNotices, setCustomNotices] = useState<Notice[]>([])
  const [periodSubs, setPeriodSubs] = useState<Record<string, PeriodAttendanceSubmission>>({})
  const [selectedDate, setSelectedDate] = useState<string>(getTodayIsoDate())
  const [selectedTtClass, setSelectedTtClass] = useState<string>('BS 5')
  const [studentQuery, setStudentQuery] = useState<string>('')
  const [directoryClassFilter, setDirectoryClassFilter] = useState<string>('ALL')
  const [pdfBusy, setPdfBusy] = useState<string | null>(null)
  const [govToast, setGovToast] = useState<string | null>(null)
  const scrollAreaRef = useRef<HTMLDivElement>(null)

  // Governance selection state (the ONLY editable controls for the Manager)
  const [selectedPrincipalId, setSelectedPrincipalId] = useState<string>(() =>
    getCanonicalUsthadId(ACADEMY_PRINCIPAL.usthadId || 'usthad-07'),
  )
  const [selectedSecretaryId, setSelectedSecretaryId] = useState<string>(() =>
    getActiveStaffSecretaryUsthadId(),
  )

  useEffect(() => {
    ensureGovernanceRtdbSync()
    function syncAll() {
      setOverrides(loadAttendanceOverrides())
      setCustomNotices(loadCustomNotices())
      setPeriodSubs(loadPeriodAttendanceSubmissions())
      setSelectedPrincipalId(getCanonicalUsthadId(ACADEMY_PRINCIPAL.usthadId || 'usthad-07'))
      setSelectedSecretaryId(getActiveStaffSecretaryUsthadId())
      setConfigTick((t) => t + 1)
    }
    syncAll()
    void pullCampusStateFromServer()

    window.addEventListener('ics-academy-config-updated', syncAll)
    window.addEventListener('ics-attendance-updated', syncAll)
    window.addEventListener('ics-period-attendance-updated', syncAll)
    window.addEventListener('ics-notices-updated', syncAll)
    window.addEventListener('storage', syncAll)
    return () => {
      window.removeEventListener('ics-academy-config-updated', syncAll)
      window.removeEventListener('ics-attendance-updated', syncAll)
      window.removeEventListener('ics-period-attendance-updated', syncAll)
      window.removeEventListener('ics-notices-updated', syncAll)
      window.removeEventListener('storage', syncAll)
    }
  }, [])

  const activeSemester = getActiveSemester()
  const activeSecretary = getActiveStaffSecretaryUsthad()

  const allNotices = useMemo(() => {
    const byId = new Map<string, Notice>()
    for (const n of defaultNotices) byId.set(n.id, n)
    for (const n of customNotices) byId.set(n.id, n)
    return Array.from(byId.values())
  }, [customNotices])

  const classOverviewRows = useMemo(() => {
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
        const leaveKey = `ics_leave_records_v2_${st.id.replace(/[^a-zA-Z0-9_-]/g, '')}`
        if (typeof window !== 'undefined') {
          try {
            const raw = window.localStorage.getItem(leaveKey)
            if (raw) {
              const parsed = JSON.parse(raw) as Array<{ status?: string }>
              if (Array.isArray(parsed) && parsed.some((e) => e.status === 'Out')) {
                onLeave += 1
              }
            }
          } catch {
            // Ignore
          }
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
  }, [activeSemester, overrides, allNotices, periodSubs, selectedDate])

  const totalOnLeave = classOverviewRows.reduce((s, r) => s + r.onLeave, 0)
  const totalConductedToday = classOverviewRows.reduce((s, r) => s + r.conductedToday, 0)
  const totalTeachingToday = classOverviewRows.reduce((s, r) => s + r.teachingPeriods, 0)

  const filteredStudents = useMemo(() => {
    const q = studentQuery.trim().toLowerCase()
    return students.filter((st) => {
      if (
        directoryClassFilter !== 'ALL' &&
        normalizeClassName(st.className) !== normalizeClassName(directoryClassFilter)
      ) {
        return false
      }
      if (!q) return true
      return (
        st.name.toLowerCase().includes(q) ||
        st.admissionNo.toLowerCase().includes(q) ||
        st.className.toLowerCase().includes(q)
      )
    })
  }, [studentQuery, directoryClassFilter])

  function handleSavePrincipalChange() {
    const updated = setPrincipalByManager(selectedPrincipalId)
    if (updated) {
      setConfigTick((t) => t + 1)
      setGovToast(`Principal successfully updated to ${updated.name} (${updated.staffId}).`)
      setTimeout(() => setGovToast(null), 5000)
    }
  }

  function handleSaveStaffSecretaryChange() {
    const updated = setStaffSecretaryByManager(selectedSecretaryId)
    setConfigTick((t) => t + 1)
    setGovToast(
      updated
        ? `Staff Secretary appointed: ${updated.name} (${updated.staffId}). All-Class Jamiathul Hind Syllabus & Staff Meeting Attendance are now enabled on their Usthad dashboard.`
        : 'Staff Secretary assignment cleared.',
    )
    setTimeout(() => setGovToast(null), 5000)
  }

  async function handleMasterTimetablePdf(mode: 'download' | 'print') {
    setPdfBusy(mode)
    try {
      await exportAllClassesMasterTimetablePdf({
        semester: activeSemester,
        preparedByName: `${ACADEMY_MANAGER.name} (Manager)`,
        mode,
      })
    } finally {
      setPdfBusy(null)
    }
  }

  const selectedTimetable = getClassSemesterTimetableByClassName(selectedTtClass)
  const selectedTimetableSlots =
    activeSemester === 1 ? selectedTimetable.semester1 : selectedTimetable.semester2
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
              Institution Portal · Manager Oversight
            </p>
            <p className="truncate text-sm font-semibold text-foreground">
              {ACADEMY_MANAGER.name}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
            <AppUpdateButton />
            <CampusNotificationBell className="text-foreground/85 hover:text-foreground dark:text-white/90 dark:hover:text-white" />
            <ThemeToggle className="text-foreground/85 hover:text-foreground dark:text-white/90 dark:hover:text-white" />
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleSignOut}
              aria-label="Sign Out"
              className="h-9 rounded-full px-2.5 text-xs font-semibold sm:px-3.5"
            >
              <LogOut className="size-3.5 sm:mr-1.5" aria-hidden="true" />
              <span className="hidden sm:inline">Sign Out</span>
            </Button>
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
          {/* Welcome Banner — English Manager Name */}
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
                  Institution Manager
                </span>
                <span aria-hidden="true" className="text-muted-foreground/60">
                  ·
                </span>
                <span className="text-muted-foreground">
                  Campus Oversight &amp; Leadership Appointments
                </span>
              </div>
              <h1 className="font-display text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
                {ACADEMY_MANAGER.name}
              </h1>
              <p className="text-xs font-medium text-muted-foreground sm:text-sm">
                {ACADEMY_MANAGER.designation}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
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

          {/* 4-Column Executive KPI Strip */}
          <div
            className={cn(
              'grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4',
              activeTab !== 'governance' && activeTab !== 'overview' && 'hidden lg:grid',
            )}
          >
            <div className="min-w-0 rounded-2xl bg-card p-3.5 sm:p-4">
              <p className="text-[11px] font-medium text-muted-foreground sm:text-xs">
                Active Principal
              </p>
              <p className="mt-1 truncate font-display text-sm font-bold text-foreground sm:text-lg">
                {ACADEMY_PRINCIPAL.name}
              </p>
              <p className="mt-0.5 truncate font-mono text-[10.5px] font-semibold text-[#0077CC] dark:text-[#0095F6] sm:text-[11px]">
                {ACADEMY_PRINCIPAL.usthadStaffId} · {ACADEMY_PRINCIPAL.assignedClassesLabel}
              </p>
            </div>

            <div className="min-w-0 rounded-2xl bg-card p-3.5 sm:p-4">
              <p className="text-[11px] font-medium text-muted-foreground sm:text-xs">
                Staff Secretary
              </p>
              <p className="mt-1 truncate font-display text-sm font-bold text-foreground sm:text-lg">
                {activeSecretary ? activeSecretary.name : 'Not Appointed'}
              </p>
              <p className="mt-0.5 truncate font-mono text-[10.5px] font-semibold text-emerald-600 dark:text-emerald-400 sm:text-[11px]">
                {activeSecretary ? `${activeSecretary.staffId} · Syllabus` : 'Select in Lead tab'}
              </p>
            </div>

            <div className="min-w-0 rounded-2xl bg-card p-3.5 sm:p-4">
              <p className="text-[11px] font-medium text-muted-foreground sm:text-xs">
                Total Students
              </p>
              <p className="mt-1 font-display text-xl font-bold tabular-nums text-foreground sm:text-2xl">
                {students.length}
              </p>
              <p className="mt-0.5 truncate text-[10.5px] text-muted-foreground sm:text-[11px]">
                11 Classes · {totalOnLeave} On Leave
              </p>
            </div>

            <div className="min-w-0 rounded-2xl bg-card p-3.5 sm:p-4">
              <p className="text-[11px] font-medium text-muted-foreground sm:text-xs">
                Today’s Periods
              </p>
              <p className="mt-1 font-display text-xl font-bold tabular-nums text-[#0077CC] dark:text-[#0095F6] sm:text-2xl">
                {totalConductedToday} / {totalTeachingToday}
              </p>
              <p className="mt-0.5 truncate text-[10.5px] text-muted-foreground sm:text-[11px]">
                Sem {activeSemester} · {selectedDate}
              </p>
            </div>
          </div>

        {/* TAB 1: GOVERNANCE — ONLY EDITABLE SECTION (PRINCIPAL & STAFF SECRETARY) */}
        {activeTab === 'governance' && (
          <div className="grid gap-6 lg:grid-cols-2">
            {govToast && (
              <div className="flex items-center justify-between gap-2 rounded-2xl bg-emerald-500/15 px-4 py-3 text-xs font-semibold text-emerald-700 dark:text-emerald-300 lg:col-span-2">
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
                  Select which Usthad serves as the Principal of ICS Academy &amp; Da’wa College Manhappatta. Changing the Principal immediately updates Principal Portal access, official badges, and PDF signatories across all devices.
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

            {/* Appoint / Change Staff Secretary */}
            <Panel
              id="manager-staff-secretary-appointment"
              eyebrow="Manager Authority"
              title="Appoint / Change Staff Secretary"
              icon={BookOpenCheck}
            >
              <div className="space-y-4">
                <p className="text-xs leading-relaxed text-muted-foreground">
                  The Usthad appointed as Staff Secretary receives dedicated authority on their Usthad Dashboard to edit Jamiathul Hind monthly syllabus pages across all 11 classes, generate A4 staff meeting discussion PDFs, and mark faculty attendance during staff meetings.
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
                      ? `Staff ID: ${activeSecretary.staffId} · Full Jamiathul Hind Syllabus & Staff Meeting Control`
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

        {/* TAB 2: ALL 11 CLASSES LIVE OVERVIEW (READ-ONLY) */}
        {activeTab === 'overview' && (
          <Panel
            id="manager-live-overview"
            eyebrow="Read-Only Campus Monitor"
            title="All 11 Classes Live Status (BS 5 – 8th)"
            icon={Eye}
            action={
              <Input
                type="date"
                max={getTodayIsoDate()}
                value={selectedDate}
                onChange={(e) => {
                  const today = getTodayIsoDate()
                  const next = e.target.value || today
                  setSelectedDate(next > today ? today : next)
                }}
                className="h-9 w-40 rounded-xl font-mono text-xs"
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
                    <div>
                      <p className="text-muted-foreground">Students</p>
                      <p className="font-mono text-xs font-bold text-foreground">
                        {row.studentCount}
                      </p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">On Leave</p>
                      <p className="font-mono text-xs font-bold text-red-500">{row.onLeave}</p>
                    </div>
                    <div>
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
                        {row.studentCount}
                      </td>
                      <td className="px-3.5 py-3 text-center font-mono font-bold text-red-500">
                        {row.onLeave}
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
        )}

        {/* TAB 3: ARABIC TIMETABLES (READ-ONLY) */}
        {activeTab === 'timetable' && (
          <Panel
            id="manager-arabic-timetable"
            eyebrow="Read-Only Schedule"
            title={`Arabic Timetable · Class ${selectedTtClass}`}
            icon={CalendarClock}
            action={
              <div className="flex flex-wrap items-center gap-1.5">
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
            actorId={ACADEMY_MANAGER.id}
            actorName={ACADEMY_MANAGER.name}
            readOnly
          />
        )}

        {/* TAB 5: FACULTY, LEADERS & STUDENTS DIRECTORY (READ-ONLY) */}
        {activeTab === 'directory' && (
          <div className="space-y-6">
            <Panel
              id="manager-faculty-directory"
              eyebrow="Read-Only Directory"
              title="Academy Leadership & Usthads"
              icon={GraduationCap}
            >
              <div className="mb-4 rounded-2xl bg-muted/45 p-4">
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

              <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                {OFFICIAL_CLASS_USTHADS.map((u) => {
                  const isSec = getCanonicalUsthadId(u.id) === getActiveStaffSecretaryUsthadId()
                  return (
                    <div
                      key={u.id}
                      className="flex items-center gap-3 rounded-2xl bg-muted/40 p-3.5"
                    >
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
                          {isSec && (
                            <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white">
                              Staff Secretary
                            </span>
                          )}
                        </div>
                        <p className="truncate text-sm font-bold text-foreground">{u.name}</p>
                        <p className="truncate text-[11px] text-muted-foreground">
                          {u.fullClassLabel} · {u.designation}
                        </p>
                      </div>
                    </div>
                  )
                })}
              </div>
            </Panel>

            <Panel
              id="manager-students-directory"
              eyebrow="Read-Only Student Roster"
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
                  return (
                    <div
                      key={`mob_st_${st.id}`}
                      className="flex items-center justify-between gap-3 rounded-2xl bg-muted/35 px-3.5 py-3"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-bold text-foreground">{st.name}</p>
                        <p className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">
                          {st.admissionNo} · {st.className}
                          {leader ? ` · ${leader.roleTitle}` : ''}
                        </p>
                      </div>
                      <span className="shrink-0 font-mono text-xs font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                        {rate}%
                      </span>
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
                      <th className="px-3.5 py-2.5">Role</th>
                      <th className="px-3.5 py-2.5 text-right">Attendance</th>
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
                      return (
                        <tr key={st.id} className="hover:bg-muted/25">
                          <td className="px-3.5 py-2.5 font-mono font-semibold text-[#0077CC] dark:text-[#0095F6]">
                            {st.admissionNo}
                          </td>
                          <td className="px-3.5 py-2.5 font-semibold text-foreground">{st.name}</td>
                          <td className="px-3.5 py-2.5">{st.className}</td>
                          <td className="px-3.5 py-2.5 text-muted-foreground">
                            {leader ? leader.roleTitle : 'Student'}
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400">
                            {rate}%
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
