'use client'

import { useEffect, useMemo, useState } from 'react'
import {
  BookOpenCheck,
  CalendarCheck2,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileText,
  Printer,
  Trash2,
  UserCheck,
  UserX,
  Users,
} from 'lucide-react'
import {
  ACADEMY_MANAGER,
  ALL_ACADEMY_CLASS_NAMES,
  OFFICIAL_CLASS_USTHADS,
  buildMonthMetaForId,
  findUsthadForTeacherName,
  getActiveSemester,
  getClassSemesterTimetableByClassName,
  isNonTeachingTimetableSlot,
  normalizeArabicTimetableText,
  normalizeClassName,
  parseMonthId,
  publishCampusNotification,
  deleteStaffMeetingRecord,
  loadStaffMeetings,
  saveStaffMeetingRecord,
  subscribeStaffMeetings,
  type StaffMeetingAttendanceEntry,
  type StaffMeetingAttendanceStatus,
  type StaffMeetingRecord,
} from '@/components/dashboard/data'
import {
  loadCampusAcademicRecords,
  subscribeCampusAcademicRecords,
  upsertCampusAcademicRecord,
  type CampusAcademicRecord,
} from '@/components/dashboard/academic-hub-data'
import { CalendarDatePicker } from '@/components/ui/calendar-time-pickers'
import { ConfirmActionDialog } from '@/components/ui/confirm-action-dialog'
import {
  exportAllClassesSyllabusReportPdf,
  exportStaffMeetingAttendancePdf,
} from '@/components/dashboard/timetable-pdf'
import { Panel } from '@/components/dashboard/panel'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { MonthYearSelect } from '@/components/ui/month-year-select'
import { getSemesterForMonthId } from '@/lib/jamia-syllabus-utils'
import { cn } from '@/lib/utils'

const ARABIC_CHAR_REGEX = /[\u0600-\u06FF]/

function getTodayIsoDate(): string {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function formatTodayDisplay(): string {
  return new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })
}

function buildAllClassesSyllabusMap(
  monthId: string,
  allRecords: CampusAcademicRecord[],
): Array<{ className: string; rows: CampusAcademicRecord[] }> {
  const effectiveSemester = getSemesterForMonthId(monthId, getActiveSemester())

  return ALL_ACADEMY_CLASS_NAMES.map((className) => {
    const normClass = normalizeClassName(className)
    const slug = normClass.replace(/\s+/g, '_').toLowerCase()
    const schedule = getClassSemesterTimetableByClassName(normClass)
    const activeSlots = effectiveSemester === 1 ? schedule.semester1 : schedule.semester2

    const existingForMonth = allRecords.filter(
      (r) =>
        r.recordKind === 'monthly_syllabus' &&
        !r.isDeleted &&
        normalizeClassName(r.className) === normClass &&
        (r.month || '2026-11') === monthId,
    )

    const byId = new Map<string, CampusAcademicRecord>()
    for (const rec of existingForMonth) {
      byId.set(rec.id, rec)
    }

    activeSlots.forEach((slot, pIdx) => {
      if (isNonTeachingTimetableSlot(slot)) return
      const periodNumber = pIdx + 1
      const periodLabel = schedule.periods[pIdx]?.label || `Period ${periodNumber}`
      const deterministicId = `syl_${monthId}_${slug}_p${periodNumber}`
      const matched = existingForMonth.find(
        (r) => r.id === deterministicId || r.admissionNo === periodLabel,
      )
      if (matched) {
        const isJamiaImported = matched.answers?.jamiaImported === 'true'
        const preserveCustomTeacher =
          isJamiaImported && matched.answers?.jamiaCustomTeacher === 'true'
        byId.set(matched.id, {
          ...matched,
          title:
            isJamiaImported && matched.title
              ? matched.title
              : normalizeArabicTimetableText(slot.subject || matched.title),
          studentName:
            preserveCustomTeacher && matched.studentName
              ? matched.studentName
              : slot.teacher || matched.studentName,
        })
        return
      }

      const fallback = allRecords.find(
        (r) =>
          r.recordKind === 'monthly_syllabus' &&
          !r.isDeleted &&
          normalizeClassName(r.className) === normClass &&
          r.admissionNo === periodLabel,
      )
      const teacherMatch = findUsthadForTeacherName(slot.teacher)

      byId.set(deterministicId, {
        id: deterministicId,
        campusId: 'ics-academy',
        recordKind: 'monthly_syllabus',
        className: normClass,
        studentId: teacherMatch?.id || 'usthad-07',
        studentName: slot.teacher,
        admissionNo: periodLabel,
        month: monthId,
        title: normalizeArabicTimetableText(slot.subject),
        subjectOrCategory: fallback?.subjectOrCategory || 'Not recorded',
        answers: {
          fromChapter: fallback?.answers?.fromChapter || '',
          toChapter: fallback?.answers?.toChapter || '',
        },
        description: `Jamiathul Hind Monthly Syllabus target for Class ${normClass} (${slot.subject}).`,
        remarks: 'Monthly syllabus tracking active.',
        status: 'active',
        actorId: teacherMatch?.id || 'usthad-07',
        actorName: slot.teacher || 'Staff Secretary',
        dateString: formatTodayDisplay(),
        totalMarks: fallback?.totalMarks ?? 25,
        obtainedMarks: 0,
        isDeleted: false,
        updatedAtMs: 0,
      })
    })

    const rows = Array.from(byId.values()).sort((a, b) =>
      (a.admissionNo || '').localeCompare(b.admissionNo || '', undefined, { numeric: true }),
    )
    return { className: normClass, rows }
  })
}

function buildDefaultMeetingAttendance(): Record<string, StaffMeetingAttendanceEntry> {
  const map: Record<string, StaffMeetingAttendanceEntry> = {}
  for (const u of OFFICIAL_CLASS_USTHADS) {
    map[u.id] = {
      usthadId: u.id,
      usthadName: u.name,
      staffId: u.staffId,
      status: 'present',
      note: '',
    }
  }
  map[ACADEMY_MANAGER.id] = {
    usthadId: ACADEMY_MANAGER.id,
    usthadName: `${ACADEMY_MANAGER.name} (${ACADEMY_MANAGER.arabicName})`,
    staffId: ACADEMY_MANAGER.staffId,
    status: 'present',
    note: '',
  }
  return map
}

type SyllabusDraft = {
  fromChapter: string
  toChapter: string
  totalPages: number
  completedPages: number
  remarks: string
}

export function StaffSecretaryPanel({
  actorId,
  actorName,
  readOnly = false,
  initialSubTab = 'syllabus',
}: {
  actorId: string
  actorName: string
  readOnly?: boolean
  initialSubTab?: 'syllabus' | 'meetings'
}) {
  const [subTab, setSubTab] = useState<'syllabus' | 'meetings'>(initialSubTab)
  const [selectedMonth, setSelectedMonth] = useState<string>('2026-11')
  const [selectedClassFilter, setSelectedClassFilter] = useState<string>('ALL')
  const [records, setRecords] = useState<CampusAcademicRecord[]>([])
  const [drafts, setDrafts] = useState<Record<string, SyllabusDraft>>({})
  const [savingRowId, setSavingRowId] = useState<string | null>(null)
  const [pdfBusy, setPdfBusy] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)

  // Staff Meeting Attendance state
  const [meetings, setMeetings] = useState<StaffMeetingRecord[]>([])
  const [meetingDate, setMeetingDate] = useState<string>(getTodayIsoDate())
  const [meetingTitle, setMeetingTitle] = useState<string>('Monthly Jamiathul Hind Academic Review')
  const [meetingAgenda, setMeetingAgenda] = useState<string>('')
  const [attendanceDraft, setAttendanceDraft] = useState<Record<string, StaffMeetingAttendanceEntry>>(
    () => buildDefaultMeetingAttendance(),
  )
  const [selectedViewingMeetingId, setSelectedViewingMeetingId] = useState<string>('')
  const [meetingToDelete, setMeetingToDelete] = useState<StaffMeetingRecord | null>(null)

  useEffect(() => {
    setRecords(loadCampusAcademicRecords())
    const unsubAcademic = subscribeCampusAcademicRecords((next) => setRecords(next))
    setMeetings(loadStaffMeetings())
    const unsubMeetings = subscribeStaffMeetings((next) => setMeetings(next))
    return () => {
      unsubAcademic()
      unsubMeetings()
    }
  }, [])

  // When date changes in editable mode, load existing meeting for that date if present
  useEffect(() => {
    if (readOnly) return
    const existing = meetings.find((m) => m.date === meetingDate)
    if (existing) {
      setMeetingTitle(existing.title || 'Staff Meeting')
      setMeetingAgenda(existing.agenda || '')
      const base = buildDefaultMeetingAttendance()
      setAttendanceDraft({ ...base, ...(existing.attendance || {}) })
    } else {
      setAttendanceDraft(buildDefaultMeetingAttendance())
    }
  }, [meetingDate, meetings, readOnly])

  const monthMeta = useMemo(() => buildMonthMetaForId(selectedMonth), [selectedMonth])
  const monthLabel = `${monthMeta.month} ${monthMeta.year}`

  const rowsByClass = useMemo(
    () => buildAllClassesSyllabusMap(selectedMonth, records),
    [selectedMonth, records],
  )

  const filteredGroups = useMemo(() => {
    if (selectedClassFilter === 'ALL') return rowsByClass
    return rowsByClass.filter((g) => g.className === selectedClassFilter)
  }, [rowsByClass, selectedClassFilter])

  const overallStats = useMemo(() => {
    const all = rowsByClass.flatMap((g) => g.rows)
    const target = all.reduce((s, r) => s + Number(r.totalMarks || 0), 0)
    const done = all.reduce((s, r) => s + Number(r.obtainedMarks || 0), 0)
    const pct = target > 0 ? Math.min(100, Math.round((done / target) * 100)) : 0
    return { subjectsCount: all.length, target, done, pct }
  }, [rowsByClass])

  function getRowDraft(row: CampusAcademicRecord): SyllabusDraft {
    const existing = drafts[row.id]
    if (existing) return existing
    return {
      fromChapter: row.answers?.fromChapter || '',
      toChapter: row.answers?.toChapter || '',
      totalPages: Number(row.totalMarks ?? 0),
      completedPages: Number(row.obtainedMarks ?? 0),
      remarks: row.remarks || '',
    }
  }

  function updateRowDraft(row: CampusAcademicRecord, patch: Partial<SyllabusDraft>) {
    setDrafts((prev) => ({
      ...prev,
      [row.id]: {
        ...getRowDraft(row),
        ...patch,
      },
    }))
  }

  async function handleSaveSyllabusRow(row: CampusAcademicRecord) {
    if (readOnly) return
    setSavingRowId(row.id)
    try {
      const d = getRowDraft(row)
      const fromClean = d.fromChapter.trim()
      const toClean = d.toChapter.trim()
      const totalPages = Math.max(0, Math.min(1000, Math.round(Number(d.totalPages) || 0)))
      const completedPages = Math.max(0, Math.min(1000, Math.round(Number(d.completedPages) || 0)))
      const formattedRange =
        fromClean && toClean
          ? `${fromClean} to ${toClean}`.slice(0, 120)
          : fromClean || toClean || row.subjectOrCategory || 'Not recorded'
      const matchedTeacher = findUsthadForTeacherName(row.studentName || '')

      const updated: CampusAcademicRecord = {
        ...row,
        studentId: matchedTeacher?.id || row.studentId,
        month: selectedMonth,
        subjectOrCategory: formattedRange,
        answers: {
          ...(row.answers || {}),
          fromChapter: fromClean,
          toChapter: toClean,
        },
        totalMarks: totalPages,
        obtainedMarks: completedPages,
        remarks:
          d.remarks.trim() ||
          `Updated by ${actorName} (Staff Secretary): ${completedPages}/${totalPages} pages covered.`,
        status: completedPages >= totalPages && totalPages > 0 ? 'verified' : 'active',
        actorId,
        actorName: `${actorName} (Staff Secretary)`,
        dateString: formatTodayDisplay(),
        isDeleted: false,
        updatedAtMs: Date.now(),
      }

      await upsertCampusAcademicRecord(updated)

      setDrafts((prev) => {
        const next = { ...prev }
        delete next[row.id]
        return next
      })

      publishCampusNotification({
        type: 'notice',
        title: `Syllabus Updated · Class ${row.className}`,
        message: `${actorName} (Staff Secretary) updated "${row.title}" (${row.className}): ${completedPages}/${totalPages} pages covered.`,
        targetClass: row.className,
        actorId,
        actorName,
        href: '#academic-hub',
      })

      setToast(`Saved ${row.className} — ${row.title} (${completedPages}/${totalPages}p).`)
      setTimeout(() => setToast(null), 3500)
    } finally {
      setSavingRowId(null)
    }
  }

  async function handleExportSyllabusPdf(mode: 'download' | 'print') {
    const key = `syl_${mode}`
    setPdfBusy(key)
    try {
      await exportAllClassesSyllabusReportPdf({
        monthId: selectedMonth,
        monthLabel,
        rowsByClass,
        preparedByName: actorName,
        mode,
      })
    } finally {
      setPdfBusy(null)
    }
  }

  function handleSaveStaffMeeting() {
    if (readOnly || !meetingDate) return
    const record: StaffMeetingRecord = {
      id: `meeting_${meetingDate}`,
      date: meetingDate,
      title: meetingTitle.trim() || 'Faculty Staff Meeting',
      agenda: meetingAgenda.trim(),
      attendance: attendanceDraft,
      recordedById: actorId,
      recordedByName: actorName,
      updatedAtMs: Date.now(),
    }
    saveStaffMeetingRecord(record)
    publishCampusNotification({
      type: 'notice',
      title: `Staff Meeting Attendance Saved (${meetingDate})`,
      message: `${actorName} (Staff Secretary) recorded faculty attendance for "${record.title}".`,
      targetStaffOnly: true,
      actorId,
      actorName,
      href: '#staff-secretary-panel',
    })
    setToast(`Staff meeting attendance for ${meetingDate} saved & synced!`)
    setTimeout(() => setToast(null), 4000)
  }

  async function handleExportMeetingPdf(meeting: StaffMeetingRecord, mode: 'download' | 'print') {
    const key = `meet_${meeting.id}_${mode}`
    setPdfBusy(key)
    try {
      await exportStaffMeetingAttendancePdf({ meeting, mode })
    } finally {
      setPdfBusy(null)
    }
  }

  const activeReadOnlyMeeting = useMemo(() => {
    if (!meetings.length) return null
    return meetings.find((m) => m.id === selectedViewingMeetingId) || meetings[0]
  }, [meetings, selectedViewingMeetingId])

  const attendanceEntriesList = useMemo(
    () => Object.values(attendanceDraft),
    [attendanceDraft],
  )
  const presentDraftCount = attendanceEntriesList.filter((e) => e.status === 'present').length
  const absentDraftCount = attendanceEntriesList.filter((e) => e.status === 'absent').length

  return (
    <Panel
      id="staff-secretary-panel"
      eyebrow={readOnly ? 'Jamiathul Hind Syllabus & Staff Meetings (Read-Only)' : 'Staff Secretary Command Desk'}
      title={readOnly ? 'Syllabus & Staff Meeting Records' : 'All-Classes Syllabus & Staff Meeting Attendance'}
      icon={BookOpenCheck}
      action={
        <div className="inline-flex rounded-full bg-muted/70 p-1">
          <button
            type="button"
            onClick={() => setSubTab('syllabus')}
            className={cn(
              'rounded-full px-3.5 py-1.5 text-xs font-bold transition-all',
              subTab === 'syllabus'
                ? 'bg-[#0095F6] text-white'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            All-Class Syllabus
          </button>
          <button
            type="button"
            onClick={() => setSubTab('meetings')}
            className={cn(
              'rounded-full px-3.5 py-1.5 text-xs font-bold transition-all',
              subTab === 'meetings'
                ? 'bg-[#0095F6] text-white'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            Staff Meetings ({meetings.length})
          </button>
        </div>
      }
    >
      {toast && (
        <div className="mb-4 flex items-center justify-between gap-2 rounded-2xl bg-emerald-500/15 px-4 py-2.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
            {toast}
          </span>
          <button type="button" onClick={() => setToast(null)} className="text-[11px] underline">
            Dismiss
          </button>
        </div>
      )}

      {/* TAB 1: ALL-CLASSES JAMIATHUL HIND SYLLABUS */}
      {subTab === 'syllabus' && (
        <div className="space-y-5">
          {/* Controls & A4 Meeting PDF Export Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-muted/45 p-4">
            <div className="flex flex-wrap items-center gap-3">
              <MonthYearSelect
                idPrefix="staff-sec-syl"
                value={selectedMonth}
                year={parseMonthId(selectedMonth).year}
                onChange={(next) => setSelectedMonth(next)}
                selectClassName="h-9 rounded-xl border border-input bg-background px-2.5 text-xs font-semibold text-foreground outline-none"
              />
              <div className="flex items-center gap-2 text-xs tabular-nums">
                <span className="rounded-full bg-[#0095F6]/15 px-3 py-1 font-bold text-[#0077CC] dark:text-[#0095F6]">
                  {overallStats.pct}% Overall ({overallStats.done}/{overallStats.target}p)
                </span>
                <span className="text-muted-foreground">
                  {overallStats.subjectsCount} Subjects · Live Synced
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                disabled={pdfBusy !== null}
                onClick={() => void handleExportSyllabusPdf('download')}
                className="h-9 rounded-full bg-[#0095F6] px-4 text-xs font-semibold text-white hover:bg-[#0077CC]"
              >
                <Download className="mr-1.5 size-3.5" aria-hidden="true" />
                {pdfBusy === 'syl_download' ? 'Generating A4 PDF...' : 'Download A4 Meeting PDF'}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={pdfBusy !== null}
                onClick={() => void handleExportSyllabusPdf('print')}
                className="h-9 rounded-full px-3.5 text-xs font-semibold"
              >
                <Printer className="mr-1.5 size-3.5" aria-hidden="true" />
                {pdfBusy === 'syl_print' ? 'Preparing...' : 'Print A4'}
              </Button>
            </div>
          </div>

          {/* Class Filter Chips (BS 5 down to 8th) */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedClassFilter('ALL')}
              className={cn(
                'rounded-full px-3 py-1.5 text-xs font-bold transition-all',
                selectedClassFilter === 'ALL'
                  ? 'bg-[#0095F6] text-white'
                  : 'bg-muted/65 text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              All 11 Classes
            </button>
            {ALL_ACADEMY_CLASS_NAMES.map((cls) => (
              <button
                key={`sec_cls_${cls}`}
                type="button"
                onClick={() => setSelectedClassFilter(cls)}
                className={cn(
                  'rounded-full px-3 py-1.5 text-xs font-semibold transition-all',
                  selectedClassFilter === cls
                    ? 'bg-[#0095F6] text-white'
                    : 'bg-muted/65 text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                {cls}
              </button>
            ))}
          </div>

          {/* Per-Class Syllabus Tables */}
          <div className="space-y-5">
            {filteredGroups.map((group) => {
              const clsTarget = group.rows.reduce((s, r) => s + Number(r.totalMarks || 0), 0)
              const clsDone = group.rows.reduce((s, r) => s + Number(r.obtainedMarks || 0), 0)
              const clsPct = clsTarget > 0 ? Math.min(100, Math.round((clsDone / clsTarget) * 100)) : 0

              return (
                <div key={group.className} className="overflow-hidden rounded-2xl border border-border/50 bg-card">
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-muted/50 px-4 py-3">
                    <div className="flex items-center gap-2">
                      <span className="rounded-full bg-[#0095F6] px-2.5 py-0.5 text-xs font-bold text-white">
                        Class {group.className}
                      </span>
                      <span className="text-xs font-semibold text-muted-foreground">
                        {group.rows.length} Subjects · {monthLabel}
                      </span>
                    </div>
                    <span className="font-mono text-xs font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                      {clsDone} / {clsTarget} pages ({clsPct}%)
                    </span>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-border/40 bg-muted/25 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                        <tr>
                          <th className="px-3 py-2.5">Kitab / Subject</th>
                          <th className="px-3 py-2.5">Usthad</th>
                          <th className="px-3 py-2.5">From – To Portion</th>
                          <th className="px-3 py-2.5">Target (p)</th>
                          <th className="px-3 py-2.5">Covered (p)</th>
                          <th className="px-3 py-2.5">Left</th>
                          {!readOnly && <th className="px-3 py-2.5 text-right">Save</th>}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/40 tabular-nums">
                        {group.rows.map((row) => {
                          const d = getRowDraft(row)
                          const left = Math.max(0, d.totalPages - d.completedPages)
                          const isArabicTitle = ARABIC_CHAR_REGEX.test(row.title || '')
                          const isArabicTeacher = ARABIC_CHAR_REGEX.test(row.studentName || '')
                          const hasUnsaved = Boolean(drafts[row.id])

                          return (
                            <tr key={row.id} className="hover:bg-muted/25">
                              <td className="px-3 py-2.5">
                                <span className="font-mono text-[10px] font-bold text-[#0077CC] dark:text-[#0095F6]">
                                  {row.admissionNo}
                                </span>
                                <p
                                  dir={isArabicTitle ? 'rtl' : 'ltr'}
                                  className={cn(
                                    'font-semibold text-foreground',
                                    isArabicTitle && 'font-arabic text-right text-sm',
                                  )}
                                >
                                  {normalizeArabicTimetableText(row.title)}
                                </p>
                              </td>
                              <td className="px-3 py-2.5">
                                <span
                                  dir={isArabicTeacher ? 'rtl' : 'ltr'}
                                  className={cn(
                                    'block font-medium text-foreground',
                                    isArabicTeacher && 'font-arabic text-right text-sm',
                                  )}
                                >
                                  {row.studentName || '—'}
                                </span>
                                <span className="block text-[10px] text-muted-foreground">
                                  Last: {row.actorName}
                                </span>
                              </td>
                              <td className="px-3 py-2.5">
                                {readOnly ? (
                                  <span className="text-xs text-foreground">
                                    {d.fromChapter || d.toChapter
                                      ? `${d.fromChapter || '—'} → ${d.toChapter || '—'}`
                                      : row.subjectOrCategory || '—'}
                                  </span>
                                ) : (
                                  <div className="flex flex-col gap-1 min-w-[170px]">
                                    <Input
                                      value={d.fromChapter}
                                      onChange={(e) =>
                                        updateRowDraft(row, { fromChapter: e.target.value })
                                      }
                                      placeholder="From chapter / page"
                                      className="h-7 rounded-lg text-[11px]"
                                    />
                                    <Input
                                      value={d.toChapter}
                                      onChange={(e) =>
                                        updateRowDraft(row, { toChapter: e.target.value })
                                      }
                                      placeholder="To chapter / page"
                                      className="h-7 rounded-lg text-[11px]"
                                    />
                                  </div>
                                )}
                              </td>
                              <td className="px-3 py-2.5">
                                {readOnly ? (
                                  <span className="font-mono font-bold">{d.totalPages}p</span>
                                ) : (
                                  <Input
                                    type="number"
                                    min={0}
                                    max={1000}
                                    value={d.totalPages}
                                    onChange={(e) =>
                                      updateRowDraft(row, {
                                        totalPages: Math.max(0, Number(e.target.value) || 0),
                                      })
                                    }
                                    className="h-8 w-20 font-mono text-xs font-bold"
                                  />
                                )}
                              </td>
                              <td className="px-3 py-2.5">
                                {readOnly ? (
                                  <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                                    {d.completedPages}p
                                  </span>
                                ) : (
                                  <Input
                                    type="number"
                                    min={0}
                                    max={1000}
                                    value={d.completedPages}
                                    onChange={(e) =>
                                      updateRowDraft(row, {
                                        completedPages: Math.max(0, Number(e.target.value) || 0),
                                      })
                                    }
                                    className="h-8 w-20 font-mono text-xs font-bold"
                                  />
                                )}
                              </td>
                              <td className="px-3 py-2.5 font-mono font-bold text-amber-700 dark:text-amber-300">
                                {left}p
                              </td>
                              {!readOnly && (
                                <td className="px-3 py-2.5 text-right">
                                  <Button
                                    type="button"
                                    size="sm"
                                    disabled={savingRowId === row.id}
                                    onClick={() => void handleSaveSyllabusRow(row)}
                                    className={cn(
                                      'h-8 rounded-full px-3 text-xs font-semibold',
                                      hasUnsaved
                                        ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                                        : 'bg-[#0095F6] text-white hover:bg-[#0077CC]',
                                    )}
                                  >
                                    <Check className="mr-1 size-3.5" aria-hidden="true" />
                                    {savingRowId === row.id ? '...' : 'Save'}
                                  </Button>
                                </td>
                              )}
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* TAB 2: STAFF MEETING ATTENDANCE REGISTER */}
      {subTab === 'meetings' && (
        <div className="space-y-6">
          {!readOnly && (
            <div className="space-y-4 rounded-2xl border border-border/50 bg-muted/35 p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#0077CC] dark:text-[#0095F6]">
                    Staff Meeting Roll Call
                  </p>
                  <h4 className="font-display text-base font-bold text-foreground">
                    Mark Faculty Meeting Attendance
                  </h4>
                </div>
                <div className="flex items-center gap-2 text-xs tabular-nums">
                  <span className="rounded-full bg-emerald-500/15 px-3 py-1 font-bold text-emerald-700 dark:text-emerald-400">
                    Present: {presentDraftCount}
                  </span>
                  <span className="rounded-full bg-red-500/15 px-3 py-1 font-bold text-red-600 dark:text-red-400">
                    Absent: {absentDraftCount}
                  </span>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1">
                  <Label htmlFor="staff-meeting-date" className="text-xs font-semibold">
                    Meeting Date
                  </Label>
                  <CalendarDatePicker
                    id="staff-meeting-date"
                    value={meetingDate}
                    disallowFuture
                    maxDate={getTodayIsoDate()}
                    onChange={(nextIso) => {
                      const today = getTodayIsoDate()
                      const next = nextIso || today
                      setMeetingDate(next > today ? today : next)
                    }}
                    ariaLabel="Select staff meeting date from calendar"
                    title="Meeting Date"
                    className="h-10 w-full rounded-xl border border-input bg-background px-3 text-xs"
                  />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <Label htmlFor="staff-meeting-title" className="text-xs font-semibold">
                    Meeting Title
                  </Label>
                  <Input
                    id="staff-meeting-title"
                    value={meetingTitle}
                    onChange={(e) => setMeetingTitle(e.target.value)}
                    placeholder="e.g. Monthly Jamiathul Hind Syllabus & Faculty Review"
                    className="h-10 rounded-xl text-xs"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label htmlFor="staff-meeting-agenda" className="text-xs font-semibold">
                  Agenda / Discussion Notes (Optional)
                </Label>
                <Input
                  id="staff-meeting-agenda"
                  value={meetingAgenda}
                  onChange={(e) => setMeetingAgenda(e.target.value)}
                  placeholder="Key syllabus items or decisions discussed in the meeting..."
                  className="h-10 rounded-xl text-xs"
                />
              </div>

              <div className="overflow-x-auto rounded-2xl bg-card">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border/40 bg-muted/40 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    <tr>
                      <th className="px-3.5 py-2.5">ID</th>
                      <th className="px-3.5 py-2.5">Usthad</th>
                      <th className="px-3.5 py-2.5">Attendance Status</th>
                      <th className="px-3.5 py-2.5">Remarks / Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/40">
                    {attendanceEntriesList.map((entry) => (
                      <tr key={entry.usthadId} className="hover:bg-muted/20">
                        <td className="px-3.5 py-2.5 font-mono text-[11px] font-bold text-[#0077CC] dark:text-[#0095F6]">
                          {entry.staffId}
                        </td>
                        <td className="px-3.5 py-2.5 font-semibold text-foreground">
                          {entry.usthadName}
                        </td>
                        <td className="px-3.5 py-2.5">
                          <div className="inline-flex items-center gap-1 rounded-full bg-muted/60 p-0.5">
                            {(['present', 'absent', 'excused'] as StaffMeetingAttendanceStatus[]).map(
                              (st) => (
                                <button
                                  key={st}
                                  type="button"
                                  onClick={() =>
                                    setAttendanceDraft((prev) => ({
                                      ...prev,
                                      [entry.usthadId]: {
                                        ...entry,
                                        status: st,
                                      },
                                    }))
                                  }
                                  className={cn(
                                    'rounded-full px-2.5 py-1 text-[11px] font-bold capitalize transition-all',
                                    entry.status === st
                                      ? st === 'present'
                                        ? 'bg-emerald-600 text-white'
                                        : st === 'absent'
                                          ? 'bg-red-600 text-white'
                                          : 'bg-amber-500 text-white'
                                      : 'text-muted-foreground hover:text-foreground',
                                  )}
                                >
                                  {st}
                                </button>
                              ),
                            )}
                          </div>
                        </td>
                        <td className="px-3.5 py-2.5">
                          <Input
                            value={entry.note || ''}
                            onChange={(e) =>
                              setAttendanceDraft((prev) => ({
                                ...prev,
                                [entry.usthadId]: {
                                  ...entry,
                                  note: e.target.value,
                                },
                              }))
                            }
                            placeholder={entry.status === 'absent' ? 'Reason for absence...' : 'Optional note...'}
                            className="h-8 rounded-lg text-xs"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2">
                <Button
                  type="button"
                  onClick={handleSaveStaffMeeting}
                  className="h-10 rounded-full bg-[#0095F6] px-6 text-xs font-bold text-white hover:bg-[#0077CC]"
                >
                  <ClipboardCheck className="mr-1.5 size-4" aria-hidden="true" />
                  Save Staff Meeting Attendance ({meetingDate})
                </Button>
              </div>
            </div>
          )}

          {/* Recorded Staff Meetings History */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="font-display text-sm font-bold text-foreground sm:text-base">
                Recorded Staff Meetings ({meetings.length})
              </h4>
            </div>

            {meetings.length === 0 ? (
              <div className="rounded-2xl bg-muted/40 p-6 text-center text-xs text-muted-foreground">
                No staff meeting attendance has been recorded yet.
              </div>
            ) : (
              <div className="space-y-3">
                {meetings.map((m) => {
                  const list = Object.values(m.attendance || {})
                  const present = list.filter((e) => e.status === 'present').length
                  const absent = list.filter((e) => e.status === 'absent').length
                  const excused = list.filter((e) => e.status === 'excused').length
                  const isExpanded = readOnly
                    ? activeReadOnlyMeeting?.id === m.id
                    : selectedViewingMeetingId === m.id

                  return (
                    <div
                      key={m.id}
                      className="overflow-hidden rounded-2xl border border-border/50 bg-card"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3 p-4">
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedViewingMeetingId((prev) => (prev === m.id ? '' : m.id))
                          }
                          className="flex flex-col items-start gap-1 text-left"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#0095F6]/15 px-2.5 py-0.5 font-mono text-[11px] font-bold text-[#0077CC] dark:text-[#0095F6]">
                              <CalendarCheck2 className="size-3" aria-hidden="true" />
                              {m.date}
                            </span>
                            <span className="font-display text-sm font-bold text-foreground">
                              {m.title}
                            </span>
                          </div>
                          <p className="text-[11px] text-muted-foreground">
                            Recorded by {m.recordedByName} · Present: {present} · Absent: {absent}
                            {excused > 0 ? ` · Excused: ${excused}` : ''}
                          </p>
                        </button>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={pdfBusy !== null}
                            onClick={() => void handleExportMeetingPdf(m, 'download')}
                            className="h-8 rounded-full px-3 text-xs font-semibold"
                          >
                            <FileText className="mr-1 size-3.5" aria-hidden="true" />
                            A4 PDF
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={pdfBusy !== null}
                            onClick={() => void handleExportMeetingPdf(m, 'print')}
                            className="h-8 rounded-full px-3 text-xs font-semibold"
                          >
                            <Printer className="mr-1 size-3.5" aria-hidden="true" />
                            Print
                          </Button>
                          {!readOnly && (
                            <>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => setMeetingDate(m.date)}
                                className="h-8 rounded-full px-3 text-xs font-semibold"
                              >
                                Edit
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => setMeetingToDelete(m)}
                                className="h-8 rounded-full px-2.5 text-xs text-red-600 hover:bg-red-500/10"
                                aria-label={`Delete meeting ${m.date}`}
                              >
                                <Trash2 className="size-3.5" aria-hidden="true" />
                              </Button>
                            </>
                          )}
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="border-t border-border/40 bg-muted/25 p-4">
                          {m.agenda && (
                            <p className="mb-3 text-xs text-muted-foreground">
                              <strong className="text-foreground">Agenda:</strong> {m.agenda}
                            </p>
                          )}
                          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                            {list.map((entry) => (
                              <div
                                key={entry.usthadId}
                                className="flex items-center justify-between gap-2 rounded-xl bg-card px-3 py-2 text-xs"
                              >
                                <div className="min-w-0">
                                  <p className="truncate font-semibold text-foreground">
                                    {entry.usthadName}
                                  </p>
                                  {entry.note && (
                                    <p className="truncate text-[10px] text-muted-foreground">
                                      {entry.note}
                                    </p>
                                  )}
                                </div>
                                <span
                                  className={cn(
                                    'inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase',
                                    entry.status === 'present'
                                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                                      : entry.status === 'absent'
                                        ? 'bg-red-500/15 text-red-600 dark:text-red-400'
                                        : 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
                                  )}
                                >
                                  {entry.status === 'present' ? (
                                    <UserCheck className="size-3" aria-hidden="true" />
                                  ) : entry.status === 'absent' ? (
                                    <UserX className="size-3" aria-hidden="true" />
                                  ) : (
                                    <Users className="size-3" aria-hidden="true" />
                                  )}
                                  {entry.status}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      )}

      <ConfirmActionDialog
        open={Boolean(meetingToDelete)}
        variant="delete"
        title="Delete Meeting Record?"
        description={
          meetingToDelete
            ? `Delete "${meetingToDelete.title}" (${meetingToDelete.date}) and its staff attendance sheet?`
            : 'Delete this staff meeting record?'
        }
        confirmLabel="Delete"
        onCancel={() => setMeetingToDelete(null)}
        onConfirm={() => {
          if (!meetingToDelete) return
          const targetDate = meetingToDelete.date
          deleteStaffMeetingRecord(meetingToDelete.id)
          setMeetingToDelete(null)
          setToast(`Deleted meeting record for ${targetDate}.`)
          setTimeout(() => setToast(null), 3000)
        }}
      />
    </Panel>
  )
}
