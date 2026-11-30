'use client'

import { useEffect, useMemo, useState } from 'react'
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

  const tabs: Array<{ id: InstitutionTab; label: string; icon: typeof Building2 }> = [
    { id: 'governance', label: 'Leadership & Appointments', icon: ShieldCheck },
    { id: 'overview', label: 'All Classes Live', icon: Eye },
    { id: 'timetable', label: 'Arabic Timetables', icon: CalendarClock },
    { id: 'syllabus', label: 'Syllabus & Staff Meetings', icon: BookOpenCheck },
    { id: 'directory', label: 'Faculty & Students', icon: Users },
    { id: 'notices', label: 'Notices & Holidays', icon: Megaphone },
  ]

  return (
    <div className="min-h-svh bg-background text-foreground">
      {/* Top Institutional Header */}
      <header className="sticky top-0 z-40 border-b border-border/50 bg-background/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
          <Link href="/" className="flex items-center gap-2.5">
            <BrandLogoMark className="h-8 w-auto shrink-0 sm:h-10" />
            <BrandWordmark
              className="pt-[2px]"
              gapClassName="gap-[1px]"
              topClassName="translate-y-[1px] text-[15px] sm:text-lg font-bold text-[#009245] dark:text-[#89C53F] leading-none"
              bottomClassName="text-[8.5px] sm:text-[10px] font-semibold text-[#0077CC] dark:text-[#0095F6] leading-none"
            />
          </Link>

          <div className="hidden lg:block">
            <p className="text-[0.7rem] font-semibold uppercase tracking-[0.18em] text-amber-600 dark:text-amber-400">
              Institution Portal · Manager Oversight
            </p>
            <p className="text-sm font-semibold text-foreground">
              {ACADEMY_MANAGER.name}{' '}
              <span className="font-arabic text-base font-bold text-[#0077CC] dark:text-[#0095F6]">
                ({ACADEMY_MANAGER.arabicName})
              </span>
            </p>
          </div>

          <div className="flex items-center gap-2">
            <AppUpdateButton />
            <CampusNotificationBell className="text-foreground/85 hover:text-foreground dark:text-white/90 dark:hover:text-white" />
            <ThemeToggle className="text-foreground/85 hover:text-foreground dark:text-white/90 dark:hover:text-white" />
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => window.dispatchEvent(new CustomEvent('ics-logout'))}
              className="h-9 rounded-full px-3.5 text-xs font-semibold"
            >
              <LogOut className="mr-1.5 size-3.5" aria-hidden="true" />
              Sign Out
            </Button>
          </div>
        </div>
      </header>

      <CampusNotificationBar />

      <main className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-6 sm:px-6 md:py-8 lg:px-8">
        {/* Welcome Banner */}
        <div className="flex flex-col justify-between gap-4 rounded-3xl bg-gradient-to-br from-amber-500/14 via-card to-card p-5 sm:p-6 md:flex-row md:items-center">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500 px-3 py-0.5 text-[11px] font-extrabold uppercase tracking-wider text-white">
                <Building2 className="size-3.5" aria-hidden="true" />
                Institution Manager
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-0.5 text-[11px] font-semibold text-muted-foreground">
                <Eye className="size-3" aria-hidden="true" />
                Read-Only Campus Monitor + Leadership Appointments
              </span>
            </div>
            <h1 className="font-display text-2xl font-bold text-foreground sm:text-3xl">
              <span className="font-arabic text-3xl text-foreground sm:text-4xl">
                {ACADEMY_MANAGER.arabicName}
              </span>
            </h1>
            <p className="text-xs font-medium text-muted-foreground sm:text-sm">
              {ACADEMY_MANAGER.name} · {ACADEMY_MANAGER.designation}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              disabled={pdfBusy !== null}
              onClick={() => void handleMasterTimetablePdf('download')}
              className="h-9 rounded-full bg-[#0095F6] px-4 text-xs font-semibold text-white hover:bg-[#0077CC]"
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
              className="h-9 rounded-full px-3.5 text-xs font-semibold"
            >
              <Printer className="mr-1.5 size-3.5" aria-hidden="true" />
              Print
            </Button>
          </div>
        </div>

        {/* 4-Column Executive KPI Strip */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-2xl bg-card p-4">
            <p className="text-xs font-medium text-muted-foreground">Active Principal</p>
            <p className="mt-1.5 truncate font-display text-base font-bold text-foreground sm:text-lg">
              {ACADEMY_PRINCIPAL.name}
            </p>
            <p className="mt-0.5 font-mono text-[11px] font-semibold text-[#0077CC] dark:text-[#0095F6]">
              {ACADEMY_PRINCIPAL.usthadStaffId} · {ACADEMY_PRINCIPAL.assignedClassesLabel}
            </p>
          </div>

          <div className="rounded-2xl bg-card p-4">
            <p className="text-xs font-medium text-muted-foreground">Active Staff Secretary</p>
            <p className="mt-1.5 truncate font-display text-base font-bold text-foreground sm:text-lg">
              {activeSecretary ? activeSecretary.name : 'Not Appointed'}
            </p>
            <p className="mt-0.5 font-mono text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
              {activeSecretary
                ? `${activeSecretary.staffId} · Jamiathul Hind Syllabus`
                : 'Select in Leadership tab'}
            </p>
          </div>

          <div className="rounded-2xl bg-card p-4">
            <p className="text-xs font-medium text-muted-foreground">Total Da’wa Students</p>
            <p className="mt-1.5 font-display text-2xl font-bold tabular-nums text-foreground">
              {students.length}
            </p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              11 Classes · {totalOnLeave} On Leave
            </p>
          </div>

          <div className="rounded-2xl bg-card p-4">
            <p className="text-xs font-medium text-muted-foreground">Today’s Periods ({selectedDate})</p>
            <p className="mt-1.5 font-display text-2xl font-bold tabular-nums text-[#0077CC] dark:text-[#0095F6]">
              {totalConductedToday} / {totalTeachingToday}
            </p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              Semester {activeSemester} Conducted
            </p>
          </div>
        </div>

        {/* Navigation Tab Bar */}
        <div className="flex flex-wrap items-center gap-1.5 rounded-2xl bg-card p-1.5">
          {tabs.map((t) => {
            const Icon = t.icon
            const active = activeTab === t.id
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={cn(
                  'inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all',
                  active
                    ? 'bg-[#0095F6] text-white'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                <Icon className="size-3.5 shrink-0" aria-hidden="true" />
                {t.label}
              </button>
            )
          })}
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
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="h-9 w-40 rounded-xl font-mono text-xs"
              />
            }
          >
            <div className="overflow-x-auto rounded-2xl border border-border/50">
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
                      <td className="px-3.5 py-3">
                        <span className="rounded-full bg-[#0095F6]/15 px-2.5 py-0.5 font-bold text-[#0077CC] dark:text-[#0095F6]">
                          {row.className}
                        </span>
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
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div className="relative flex-1 min-w-[220px]">
                  <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={studentQuery}
                    onChange={(e) => setStudentQuery(e.target.value)}
                    placeholder="Search student name, admission ID, or class..."
                    className="h-10 rounded-full pl-9 text-xs"
                  />
                </div>
                <ThemeSelect
                  value={directoryClassFilter}
                  onChange={(e) => setDirectoryClassFilter(e.target.value)}
                  className="h-10 rounded-full bg-muted/60 px-4 text-xs font-semibold text-foreground outline-none"
                >
                  <option value="ALL">All 11 Classes ({students.length})</option>
                  {ALL_ACADEMY_CLASS_NAMES.map((cls) => (
                    <option key={cls} value={cls}>
                      Class {cls}
                    </option>
                  ))}
                </ThemeSelect>
              </div>

              <div className="max-h-[420px] overflow-auto rounded-2xl border border-border/50">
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
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="rounded-full bg-[#0095F6]/15 px-2.5 py-0.5 text-[11px] font-bold text-[#0077CC] dark:text-[#0095F6]">
                      {n.category}
                    </span>
                    <span className="font-mono text-[11px] text-muted-foreground">{n.date}</span>
                  </div>
                  <h4 className="mt-2 font-display text-sm font-bold text-foreground sm:text-base">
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
  )
}
