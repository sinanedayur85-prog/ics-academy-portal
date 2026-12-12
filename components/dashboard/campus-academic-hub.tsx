'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Award,
  BookOpen,
  Calendar,
  Camera,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Crown,
  Download,
  Eye,
  EyeOff,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  HeartHandshake,
  Image as ImageIcon,
  Lock,
  Minus,
  Pencil,
  Plus,
  Printer,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  Star,
  Trophy,
  Upload,
  UserCheck,
  X,
} from 'lucide-react'
import {
  HOLIDAY_ACTIVITY_CATEGORIES,
  calculateClassStarOfTheMonth,
  compressImageFileToDataUrl,
  computeStudentZadulKhairSummary,
  exportClassZadulKhairReportPdf,
  exportStudentZadulKhairReceiptPdf,
  loadCampusAcademicRecords,
  subscribeCampusAcademicRecords,
  upsertCampusAcademicRecord,
  type AcademicRecordStatus,
  type CampusAcademicRecord,
  type UnitTestQuestion,
  type UnitTestQuestionType,
} from '@/components/dashboard/academic-hub-data'
import {
  estimateQuestionPaperPageCount,
  exportUnitTestQuestionPaperPdf,
  getRecommendedAnswerLinesForMarks,
  resolveQuestionAnswerLines,
  type PaperDirectionMode,
} from '@/components/dashboard/unit-test-paper-pdf'
import {
  CLASS_USTHADS,
  OFFICIAL_CLASS_USTHADS,
  buildMonthMetaForId,
  compareAcademyClassOrder,
  doesUsthadMatchTeacherName,
  findUsthadForTeacherName,
  getActiveSemester,
  getClassSemesterTimetableByClassName,
  getUsthadScheduledPeriodsAcrossClasses,
  isNonTeachingTimetableSlot,
  isUsthadAssignedClassUsthadOfBatch,
  normalizeArabicTimetableText,
  normalizeClassName,
  parseMonthId,
  publishCampusNotification,
  students,
  toMonthId,
  type ClassUsthad,
  type Student,
} from '@/components/dashboard/data'
import { Panel } from '@/components/dashboard/panel'
import { ProfileInitialsAvatar } from '@/components/dashboard/student-switcher'
import { Button } from '@/components/ui/button'
import { DeleteActionMenu } from '@/components/ui/delete-action-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { MonthYearSelect } from '@/components/ui/month-year-select'
import { ThemeSelect } from '@/components/ui/theme-select'
import {
  canUsthadViewFullClassSyllabus,
  computeCompletedPagesFromRemaining,
  getSemesterForMonthId,
  isSyllabusDraftChanged,
} from '@/lib/jamia-syllabus-utils'
import { cn } from '@/lib/utils'

function formatTodayDateDisplay(): string {
  return new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })
}

function getDefaultActiveAcademicMonthId(): string {
  const now = new Date()
  return toMonthId(now.getFullYear(), now.getMonth() + 1)
}

const ARABIC_SCRIPT_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/
const ARABIC_DIACRITICS_RE = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g
const URDU_SPECIFIC_RE = /[ٹڈڑںےگچپژک]/
const MALAYALAM_SCRIPT_RE = /[\u0D00-\u0D7F]/
const EASTERN_ARABIC_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'] as const

function toEasternArabicNumerals(input: string | number): string {
  return String(input).replace(/[0-9]/g, (d) => EASTERN_ARABIC_DIGITS[Number(d)] ?? d)
}

function getMultilingualTextProps(
  text?: string,
  fallbackText?: string,
): {
  dir: 'rtl' | 'ltr'
  lang: 'ar' | 'ur' | 'ml' | 'en'
  isRtl: boolean
  fontClass: string
  alignClass: string
} {
  const sample = (text && text.trim() ? text : fallbackText || '').trim()
  if (!sample) {
    return {
      dir: 'ltr',
      lang: 'en',
      isRtl: false,
      fontClass: 'font-poppins',
      alignClass: 'text-left',
    }
  }

  const stripped = sample.replace(ARABIC_DIACRITICS_RE, '')
  // Strip parenthetical/bracketed/quoted segments first so a single Arabic term in brackets
  // like "Raf' (رفع)" or "Dammah (ضمة)" does not flip an English/Malayalam sentence to RTL.
  const outsideParens = stripped
    .replace(/\([^)]*\)|\[[^\]]*\]|"[^"]*"|“[^”]*”|«[^»]*»/g, ' ')
    .trim()

  const countScripts = (str: string) => {
    const ar = (
      str.match(/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/g) || []
    ).length
    const ml = (str.match(/[\u0D00-\u0D7F]/g) || []).length
    const lat = (str.match(/[A-Za-z\u00C0-\u024F]/g) || []).length
    return { ar, ml, lat, ltr: ml + lat }
  }

  const mainCounts = countScripts(outsideParens)
  const activeCounts =
    mainCounts.ar + mainCounts.ltr > 0 ? mainCounts : countScripts(stripped)

  if (activeCounts.ar > 0 && activeCounts.ar > activeCounts.ltr && activeCounts.ml < 2) {
    const isUr = URDU_SPECIFIC_RE.test(sample)
    return {
      dir: 'rtl',
      lang: isUr ? 'ur' : 'ar',
      isRtl: true,
      fontClass: isUr
        ? 'font-urdu text-base leading-loose'
        : 'font-arabic text-base leading-relaxed',
      alignClass: 'text-right',
    }
  }

  if (activeCounts.ml > 0 || MALAYALAM_SCRIPT_RE.test(sample)) {
    return {
      dir: 'ltr',
      lang: 'ml',
      isRtl: false,
      fontClass: 'font-malayalam leading-relaxed',
      alignClass: 'text-left',
    }
  }

  return {
    dir: 'ltr',
    lang: 'en',
    isRtl: false,
    fontClass: 'font-poppins',
    alignClass: 'text-left',
  }
}

function getSyllabusFieldRtlProps(text?: string): {
  dir: 'rtl' | 'ltr' | 'auto'
  lang?: 'ar' | 'ur' | 'ml' | 'en'
  isRtl: boolean
  inputClass: string
  displayClass: string
} {
  const raw = (text ?? '').trim()
  if (!raw) {
    return {
      dir: 'auto',
      lang: undefined,
      isRtl: false,
      inputClass: 'text-xs',
      displayClass: 'text-xs text-left',
    }
  }
  const hasAr = ARABIC_SCRIPT_RE.test(raw)
  const startsWithAr = /^[\s"'«»()[\]0-9\u0660-\u0669-]*[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(
    raw,
  )
  const mlProps = getMultilingualTextProps(raw)
  if (mlProps.isRtl || (hasAr && startsWithAr)) {
    const isUr = URDU_SPECIFIC_RE.test(raw)
    return {
      dir: 'rtl',
      lang: isUr ? 'ur' : 'ar',
      isRtl: true,
      inputClass: isUr
        ? 'font-urdu text-right text-sm leading-loose'
        : 'font-arabic text-right text-sm leading-relaxed',
      displayClass: isUr
        ? 'font-urdu text-right text-sm leading-loose'
        : 'font-arabic text-right text-sm leading-relaxed',
    }
  }
  if (mlProps.lang === 'ml') {
    return {
      dir: 'ltr',
      lang: 'ml',
      isRtl: false,
      inputClass: 'font-malayalam text-left text-xs',
      displayClass: 'font-malayalam text-left text-xs leading-relaxed',
    }
  }
  return {
    dir: 'ltr',
    lang: 'en',
    isRtl: false,
    inputClass: 'text-left text-xs',
    displayClass: 'text-left text-xs',
  }
}

function renderMultilingualInline(text?: string, isParentRtl = false): React.ReactNode {
  if (!text) return text
  const normalizedText = text.replace(/ദാ?അ്\s*വാ?/g, 'ദഅ്\u200cവ')
  if (!ARABIC_SCRIPT_RE.test(normalizedText) && !MALAYALAM_SCRIPT_RE.test(normalizedText)) {
    return normalizedText
  }

  if (isParentRtl) {
    const isUr = URDU_SPECIFIC_RE.test(normalizedText)
    return isUr ? normalizedText : toEasternArabicNumerals(normalizedText)
  }

  const scriptRunRegex =
    /([\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]+(?:[\s،؛؟«»ـ\-/:,.0-9\u0660-\u0669\u06F0-\u06F9]+[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]+)*[،؛؟.!0-9\u0660-\u0669]*|[\u0D00-\u0D7F\u200C\u200D]+(?:\s+[\u0D00-\u0D7F\u200C\u200D]+)*)/g
  const parts = normalizedText.split(scriptRunRegex)
  if (parts.length <= 1) return normalizedText

  return parts.map((part, idx) => {
    if (!part) return null
    if (ARABIC_SCRIPT_RE.test(part)) {
      const isUr = URDU_SPECIFIC_RE.test(part)
      const displayPart = isUr ? part : toEasternArabicNumerals(part)
      return (
        <bdi
          key={`ar-${idx}`}
          dir="rtl"
          className={cn(
            isUr ? 'font-urdu' : 'font-arabic',
            'inline-block px-0.5 text-[1.08em] leading-normal font-normal',
          )}
        >
          {displayPart}
        </bdi>
      )
    }
    if (MALAYALAM_SCRIPT_RE.test(part)) {
      return (
        <span key={`ml-${idx}`} className="font-malayalam">
          {part}
        </span>
      )
    }
    return <span key={`tx-${idx}`}>{part}</span>
  })
}

type StudentHubTab = 'tests' | 'syllabus' | 'holiday' | 'zadul_khair' | 'discipline'
type UsthadHubTab = 'syllabus' | 'tests' | 'holiday' | 'discipline' | 'zadul_khair'

export function StarOfTheMonthSpotlight({
  className,
  monthId,
  records,
  onSelectMonth,
}: {
  className: string
  monthId: string
  records: CampusAcademicRecord[]
  onSelectMonth?: (monthId: string) => void
}) {
  const summary = useMemo(
    () => calculateClassStarOfTheMonth(className, monthId, records),
    [className, monthId, records],
  )

  const winner = summary.winner

  return (
    <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-card via-[#EFF6FF] to-[#E6F1FE] p-5 text-foreground transition-colors duration-300 sm:p-6 dark:from-[#0B1014] dark:via-[#0E151B] dark:to-[#0B1014] dark:text-white">
      <div className="flex flex-col justify-between gap-4 border-b border-border/40 pb-4 sm:flex-row sm:items-center dark:border-white/10">
        <div>
          <p className="flex items-center gap-2 text-[11px] font-bold tracking-[0.18em] text-[#0077CC] uppercase dark:text-[#0095F6]">
            <Trophy className="size-3.5 text-[#0077CC] dark:text-[#0095F6]" aria-hidden="true" />
            Star of the Month · Class {summary.className}
          </p>
          <h3 className="mt-1 font-display text-xl font-bold tracking-tight text-foreground sm:text-2xl dark:text-white">
            {summary.monthLabel} Top Performer
          </h3>
        </div>

        {onSelectMonth && (
          <MonthYearSelect
            idPrefix="star-month-period"
            value={monthId}
            year={parseMonthId(monthId).year}
            onChange={(nextMonthId) => onSelectMonth(nextMonthId)}
            selectClassName="h-9 rounded-xl border-0 bg-background/90 px-2.5 text-xs font-semibold text-foreground dark:bg-white/10 dark:text-white"
          />
        )}
      </div>

      {winner ? (
        <div className="mt-5 grid gap-5 lg:grid-cols-12 lg:items-center">
          <div className="flex items-center gap-4 lg:col-span-7">
            <div className="relative shrink-0">
              <ProfileInitialsAvatar
                name={winner.student.name}
                avatarUrl={winner.student.avatarUrl}
                className="size-16 sm:size-20"
              />
              <span className="absolute -bottom-1.5 -right-1.5 flex size-7 items-center justify-center rounded-full bg-[#0095F6] text-white shadow">
                <Crown className="size-4" aria-hidden="true" />
              </span>
            </div>

            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#0077CC] dark:text-[#0095F6]">
                #1 Ranked Performer · <span className="font-mono tabular-nums">{winner.student.admissionNo}</span>
              </p>
              <h4 className="truncate font-display text-xl font-bold text-foreground sm:text-2xl dark:text-white">
                {winner.student.name}
              </h4>
              <p className="mt-1 text-xs text-muted-foreground tabular-nums dark:text-slate-300">
                Composite Score:{' '}
                <strong className="text-emerald-600 dark:text-emerald-400">
                  {winner.compositeScore}%
                </strong>{' '}
                · Unit Tests:{' '}
                <strong className="text-foreground dark:text-white">
                  {winner.testPercentage}%
                </strong>{' '}
                ({winner.totalObtainedMarks}/{winner.totalMaxMarks || 20} marks) · Attendance:{' '}
                <strong className="text-foreground dark:text-white">
                  {winner.attendancePercentage}%
                </strong>
              </p>
            </div>
          </div>

          <div className="border-t border-border/40 pt-4 lg:col-span-5 lg:border-t-0 lg:border-l lg:pl-5 lg:pt-0 dark:border-white/10">
            <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase dark:text-slate-300">
              Class Top Performers ({summary.className})
            </p>
            <div className="mt-2.5 divide-y divide-border/40 dark:divide-white/10">
              {summary.allRankings.slice(0, 3).map((item) => (
                <div
                  key={item.student.id}
                  className="flex items-center justify-between gap-2 py-1.5 text-xs"
                >
                  <span className="truncate font-medium text-foreground dark:text-white">
                    <span className="mr-2 font-mono font-bold text-[#0077CC] tabular-nums dark:text-[#0095F6]">
                      #{item.rank}
                    </span>
                    {item.student.name}
                  </span>
                  <span className="shrink-0 font-mono text-muted-foreground tabular-nums dark:text-slate-300">
                    Test {item.testPercentage}% · Att {item.attendancePercentage}% ·{' '}
                    <strong className="text-emerald-600 dark:text-emerald-400">
                      {item.compositeScore}%
                    </strong>
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <p className="mt-4 text-sm text-muted-foreground dark:text-slate-300">
          No graded monthly test records available for this class yet.
        </p>
      )}
    </div>
  )
}

export function extractSyllabusChapterRange(row: CampusAcademicRecord): {
  fromChapter: string
  toChapter: string
  formattedRange: string
} {
  const ansFrom = row.answers?.fromChapter?.trim()
  const ansTo = row.answers?.toChapter?.trim()
  if (ansFrom || ansTo) {
    const f = ansFrom || ''
    const t = ansTo || ''
    return {
      fromChapter: f,
      toChapter: t,
      formattedRange: f && t ? `${f} to ${t}` : f || t || 'Not recorded',
    }
  }

  const raw = (row.subjectOrCategory || '').trim()
  if (raw.includes(' to ')) {
    const [left, ...rest] = raw.split(' to ')
    const right = rest.join(' to ').trim()
    return {
      fromChapter: left.trim(),
      toChapter: right,
      formattedRange: raw,
    }
  }

  if (raw.includes(' \u0D2E\u0D41\u0D24\u0D7D ')) {
    const [left, rightRaw] = raw.split(' \u0D2E\u0D41\u0D24\u0D7D ')
    const right = (rightRaw || '').replace(/\s*\u0D35\u0D30\u0D46$/, '').trim()
    const cleanLeft = left.trim()
    const cleanRight = right
    return {
      fromChapter: cleanLeft,
      toChapter: cleanRight,
      formattedRange: cleanLeft && cleanRight ? `${cleanLeft} to ${cleanRight}` : cleanLeft || cleanRight || 'Not recorded',
    }
  }

  return {
    fromChapter: raw,
    toChapter: '',
    formattedRange: raw || 'Not recorded',
  }
}

export function formatSyllabusChapterRange(fromChapter: string, toChapter: string): string {
  const f = fromChapter.trim()
  const t = toChapter.trim()
  if (f && t) return `${f} to ${t}`.slice(0, 120)
  return (f || t || 'Not recorded').slice(0, 120)
}

function normalizeSyllabusSubjectKey(raw: string | undefined): string {
  return normalizeArabicTimetableText(String(raw || ''))
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

export function buildClassSyllabusRows(
  className: string,
  monthId: string,
  allRecords: CampusAcademicRecord[],
): CampusAcademicRecord[] {
  const normClass = normalizeClassName(className)
  const cleanBatchSlug = normClass.replace(/\s+/g, '_').toLowerCase()
  const semTimetable = getClassSemesterTimetableByClassName(normClass)

  const existingForMonth = allRecords.filter(
    (r) =>
      r.recordKind === 'monthly_syllabus' &&
      !r.isDeleted &&
      normalizeClassName(r.className) === normClass &&
      (r.month || '2026-12') === monthId,
  )

  const byId = new Map<string, CampusAcademicRecord>()
  const claimedExistingIds = new Set<string>()

  // Always drive syllabus subjects & assigned Usthad strictly from the live active Timetable
  const effectiveSemester = getSemesterForMonthId(monthId, getActiveSemester())
  const activeSlots =
    effectiveSemester === 1 ? semTimetable.semester1 : semTimetable.semester2

  activeSlots.forEach((slot, pIdx) => {
    if (isNonTeachingTimetableSlot(slot)) return
    const periodNumber = pIdx + 1
    const periodLabel = semTimetable.periods[pIdx]?.label || `Period ${periodNumber}`
    const deterministicId = `syl_${monthId}_${cleanBatchSlug}_p${periodNumber}`
    const assignedTeacher = findUsthadForTeacherName(slot.teacher)
    const slotSubjectKey = normalizeSyllabusSubjectKey(slot.subject)

    // 1. Prefer an existing saved record on this exact period whose subject still matches the live timetable
    let matchedSaved = existingForMonth.find(
      (r) =>
        !claimedExistingIds.has(r.id) &&
        (r.id === deterministicId || r.admissionNo === periodLabel) &&
        normalizeSyllabusSubjectKey(r.title) === slotSubjectKey,
    )

    // 2. If Principal moved this subject to a different period, preserve the Class Leader's saved progress for it
    if (!matchedSaved) {
      matchedSaved = existingForMonth.find(
        (r) =>
          !claimedExistingIds.has(r.id) &&
          !r.id.includes('_extra_') &&
          normalizeSyllabusSubjectKey(r.title) === slotSubjectKey,
      )
    }

    if (matchedSaved) {
      claimedExistingIds.add(matchedSaved.id)
      byId.set(deterministicId, {
        ...matchedSaved,
        id: deterministicId,
        className: normClass,
        admissionNo: periodLabel,
        month: monthId,
        title: slot.subject,
        studentName: slot.teacher,
        studentId: assignedTeacher?.id || matchedSaved.studentId || 'usthad-bs3',
      })
      return
    }

    // 3. Fallback template from an earlier month ONLY if the subject name matches
    const priorSameSubject = allRecords.find(
      (r) =>
        r.recordKind === 'monthly_syllabus' &&
        !r.isDeleted &&
        normalizeClassName(r.className) === normClass &&
        normalizeSyllabusSubjectKey(r.title) === slotSubjectKey &&
        Number(r.updatedAtMs || 0) > 0,
    )

    byId.set(deterministicId, {
      id: deterministicId,
      campusId: 'ics-academy',
      recordKind: 'monthly_syllabus',
      className: normClass,
      studentId: assignedTeacher?.id || 'usthad-bs3',
      studentName: slot.teacher,
      admissionNo: periodLabel,
      month: monthId,
      title: slot.subject,
      subjectOrCategory: 'Not recorded',
      answers: {
        fromChapter: '',
        toChapter: '',
      },
      description: `Monthly syllabus tracker for Class ${normClass} (${slot.subject}).`,
      remarks: 'Ready for Class Leader monthly update.',
      status: 'active',
      actorId: assignedTeacher?.id || 'usthad-bs3',
      actorName: slot.teacher,
      dateString: '',
      totalMarks: priorSameSubject?.totalMarks ?? 25,
      obtainedMarks: 0,
      isDeleted: false,
      updatedAtMs: 0,
    })
  })

  // Keep any extra Kitab explicitly added by the Class Leader (never stale old-timetable or old PDF rows)
  for (const rec of existingForMonth) {
    if (rec.id.includes('_extra_') && !byId.has(rec.id)) {
      byId.set(rec.id, rec)
    }
  }

  return Array.from(byId.values()).sort((a, b) =>
    (a.admissionNo || '').localeCompare(b.admissionNo || '', undefined, { numeric: true }),
  )
}

export function buildUsthadTeachingSyllabusRows(
  usthad: ClassUsthad,
  monthId: string,
  allRecords: CampusAcademicRecord[],
): CampusAcademicRecord[] {
  const effectiveSemester = getSemesterForMonthId(monthId, getActiveSemester())
  const scheduledSlots = getUsthadScheduledPeriodsAcrossClasses(usthad, effectiveSemester)
  const resultMap = new Map<string, CampusAcademicRecord>()

  for (const slot of scheduledSlots) {
    const classRows = buildClassSyllabusRows(slot.className, monthId, allRecords)
    const matched =
      classRows.find((r) => r.admissionNo === slot.periodLabel) ??
      classRows.find(
        (r) =>
          normalizeSyllabusSubjectKey(r.title) === normalizeSyllabusSubjectKey(slot.subject) &&
          (r.studentId === usthad.id || doesUsthadMatchTeacherName(usthad, r.studentName || '')),
      )
    if (matched) {
      resultMap.set(matched.id, matched)
    }
  }

  // Also include Class Leader-added Extra Kitabs explicitly assigned to this Usthad
  for (const r of allRecords) {
    if (
      r.recordKind === 'monthly_syllabus' &&
      !r.isDeleted &&
      r.id.includes('_extra_') &&
      (r.month || '2026-12') === monthId &&
      (r.studentId === usthad.id || doesUsthadMatchTeacherName(usthad, r.studentName || ''))
    ) {
      resultMap.set(r.id, r)
    }
  }

  return Array.from(resultMap.values()).sort((a, b) =>
    compareAcademyClassOrder(a.className, b.className),
  )
}

function ClassZadulKhairManager({
  className,
  selectedMonth,
  onSelectMonth,
  records,
  actorId,
  actorName,
  actorRoleLabel,
  onNotify,
}: {
  className: string
  selectedMonth: string
  onSelectMonth: (monthId: string) => void
  records: CampusAcademicRecord[]
  actorId: string
  actorName: string
  actorRoleLabel: 'Class Leader' | 'Usthad' | 'Principal'
  onNotify?: (message: string) => void
}) {
  const normClass = normalizeClassName(className)
  const classStudents = useMemo(
    () => students.filter((s) => normalizeClassName(s.className) === normClass),
    [normClass],
  )

  const [zkEdits, setZkEdits] = useState<
    Record<
      string,
      {
        paidAmount: string
        receiptNo: string
      }
    >
  >({})
  const [savingStudentId, setSavingStudentId] = useState<string | null>(null)
  const [pdfBusyKey, setPdfBusyKey] = useState<string | null>(null)

  useEffect(() => {
    setZkEdits({})
  }, [normClass, selectedMonth])

  const selectedMonthMeta = buildMonthMetaForId(selectedMonth)
  const selectedMonthLabel = `${selectedMonthMeta.month} ${selectedMonthMeta.year}`

  const studentRows = useMemo(() => {
    return classStudents.map((stu) => {
      const summary = computeStudentZadulKhairSummary(stu.id, selectedMonth, records)
      const saved = summary.currentMonthRecord
      const draft = zkEdits[stu.id]
      const rawAmountStr =
        draft !== undefined
          ? draft.paidAmount
          : summary.currentMonthlyContribution > 0
            ? String(summary.currentMonthlyContribution)
            : ''
      const parsedAmount = Math.max(0, Math.round(Number(rawAmountStr) || 0))
      const isRecorded = parsedAmount > 0
      const receiptNo =
        draft?.receiptNo ??
        saved?.receiptNo ??
        `ZK-${selectedMonth.replace('-', '')}-${stu.admissionNo.slice(-4)}`

      return {
        student: stu,
        saved,
        summary,
        rawAmountStr,
        previousAmount: summary.previousContribution,
        currentAmount: parsedAmount,
        totalAmount: summary.previousContribution + parsedAmount,
        isRecorded,
        receiptNo,
      }
    })
  }, [classStudents, selectedMonth, records, zkEdits])

  const classTotals = useMemo(() => {
    let previous = 0
    let current = 0
    let total = 0
    let recordedCount = 0
    for (const row of studentRows) {
      previous += row.previousAmount
      current += row.currentAmount
      total += row.totalAmount
      if (row.isRecorded) recordedCount += 1
    }
    return { previous, current, total, recordedCount }
  }, [studentRows])

  async function handleSaveStudentContribution(row: (typeof studentRows)[number]) {
    setSavingStudentId(row.student.id)
    try {
      const paidAmount = row.currentAmount
      const status: AcademicRecordStatus = paidAmount > 0 ? 'received' : 'not_recorded'
      const receiptNo =
        paidAmount > 0
          ? row.receiptNo.trim() ||
            `ZK-${selectedMonth.replace('-', '')}-${row.student.admissionNo.slice(-4)}`
          : ''
      const record: CampusAcademicRecord = {
        id: `zk_${selectedMonth}_${row.student.id}`,
        campusId: 'ics-academy',
        recordKind: 'zadul_khair',
        className: normClass,
        studentId: row.student.id,
        studentName: row.student.name,
        admissionNo: row.student.admissionNo,
        month: selectedMonth,
        title: 'Zadul Khair Voluntary Household Contribution',
        subjectOrCategory: selectedMonthLabel,
        remarks: '',
        status,
        actorId,
        actorName,
        dateString: paidAmount > 0 ? formatTodayDateDisplay() : '',
        receiptNo,
        paidAmount,
        isDeleted: false,
        updatedAtMs: Date.now(),
      }

      await upsertCampusAcademicRecord(record)

      if (paidAmount > 0) {
        publishCampusNotification({
          type: 'notice',
          title: `Zadul Khair Receipt Updated (${selectedMonthMeta?.shortMonth || selectedMonth})`,
          message: `${actorName} recorded your voluntary Zadul Khair contribution of ₹${paidAmount.toLocaleString('en-IN')} for ${selectedMonthLabel}. Official Receipt PDF is ready.`,
          targetClass: normClass,
          targetStudentId: row.student.id,
          actorId,
          actorName,
          href: '#academic-hub',
        })
      }

      setZkEdits((prev) => {
        const next = { ...prev }
        delete next[row.student.id]
        return next
      })

      onNotify?.(
        paidAmount > 0
          ? `Saved voluntary Zadul Khair contribution of ₹${paidAmount.toLocaleString('en-IN')} for ${row.student.name} (${selectedMonthLabel}).`
          : `Marked ${row.student.name} as Not Recorded for ${selectedMonthLabel}.`,
      )
    } finally {
      setSavingStudentId(null)
    }
  }

  async function handleExportClassPdf(mode: 'download' | 'print') {
    setPdfBusyKey(`class_${mode}`)
    try {
      await exportClassZadulKhairReportPdf({
        className: normClass,
        monthId: selectedMonth,
        rows: studentRows.map((row) => ({
          student: row.student,
          previousAmount: row.previousAmount,
          currentAmount: row.currentAmount,
          totalAmount: row.totalAmount,
          isRecorded: row.isRecorded,
          receiptNo: row.receiptNo,
          dateString: row.saved?.dateString || (row.isRecorded ? formatTodayDateDisplay() : '—'),
          remarks: '',
        })),
        preparedByName: actorName,
        preparedByRole: actorRoleLabel,
        mode,
      })
    } finally {
      setPdfBusyKey(null)
    }
  }

  async function handleExportSingleStudentReceipt(
    row: (typeof studentRows)[number],
    mode: 'download' | 'jpg' | 'print',
  ) {
    setPdfBusyKey(`${row.student.id}_${mode}`)
    try {
      const record: CampusAcademicRecord = {
        id: `zk_${selectedMonth}_${row.student.id}`,
        campusId: 'ics-academy',
        recordKind: 'zadul_khair',
        className: normClass,
        studentId: row.student.id,
        studentName: row.student.name,
        admissionNo: row.student.admissionNo,
        month: selectedMonth,
        title: 'Zadul Khair Voluntary Household Contribution',
        subjectOrCategory: selectedMonthLabel,
        remarks: '',
        status: row.isRecorded ? 'received' : 'not_recorded',
        actorId: row.saved?.actorId || actorId,
        actorName: row.saved?.actorName || actorName,
        dateString: row.saved?.dateString || (row.isRecorded ? formatTodayDateDisplay() : ''),
        receiptNo: row.isRecorded ? row.receiptNo : '',
        paidAmount: row.currentAmount,
        isDeleted: false,
        updatedAtMs: Date.now(),
      }
      const otherRecords = records.filter(
        (r) =>
          r.recordKind === 'zadul_khair' &&
          !r.isDeleted &&
          r.studentId === row.student.id &&
          r.month !== selectedMonth,
      )
      await exportStudentZadulKhairReceiptPdf({
        student: row.student,
        selectedMonth,
        record,
        historyRecords: [...otherRecords, record],
        mode,
      })
    } finally {
      setPdfBusyKey(null)
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-4 rounded-2xl bg-muted/45 p-4 sm:flex-row sm:items-center sm:p-5">
        <div>
          <p className="text-xs font-semibold tracking-wider text-[#0077CC] uppercase dark:text-[#0095F6]">
            Zadul Khair · {actorRoleLabel}
          </p>
          <h4 className="mt-1 font-display text-lg font-bold text-foreground">
            Class {normClass} Ledger ({selectedMonthLabel})
          </h4>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <MonthYearSelect
            idPrefix="zk-staff-period"
            value={selectedMonth}
            year={parseMonthId(selectedMonth).year}
            onChange={(nextMonthId) => onSelectMonth(nextMonthId)}
            selectClassName="h-9 rounded-xl border border-input bg-background px-2.5 text-xs font-semibold text-foreground outline-none"
          />
          <Button
            type="button"
            size="sm"
            disabled={pdfBusyKey !== null}
            onClick={() => handleExportClassPdf('download')}
            className="rounded-full bg-[#0095F6] text-xs font-semibold text-white hover:bg-[#0077CC]"
          >
            <Download className="mr-1.5 size-3.5" aria-hidden="true" />
            {pdfBusyKey === 'class_download' ? 'Generating PDF...' : 'Class Statement PDF'}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={pdfBusyKey !== null}
            onClick={() => handleExportClassPdf('print')}
            className="rounded-full text-xs"
          >
            <Printer className="mr-1.5 size-3.5" aria-hidden="true" />
            Print Class List
          </Button>
        </div>
      </div>

      {/* 3 Class Voluntary Summary Cards */}
      <div className="grid gap-3.5 sm:grid-cols-3">
        <div className="rounded-2xl bg-muted/45 p-4">
          <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
            Previous Contribution
          </p>
          <p className="mt-1 font-display text-2xl font-bold text-foreground tabular-nums">
            ₹{classTotals.previous.toLocaleString('en-IN')}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Prior months cumulative · Class {normClass}
          </p>
        </div>

        <div className="rounded-2xl bg-emerald-500/12 p-4">
          <p className="text-[11px] font-semibold tracking-wider text-emerald-700 uppercase dark:text-emerald-400">
            Current Monthly Contribution
          </p>
          <p className="mt-1 font-display text-2xl font-bold text-emerald-700 tabular-nums dark:text-emerald-400">
            ₹{classTotals.current.toLocaleString('en-IN')}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {selectedMonthLabel} · {classTotals.recordedCount} of {studentRows.length} recorded
          </p>
        </div>

        <div className="rounded-2xl bg-[#0095F6]/10 p-4">
          <p className="text-[11px] font-semibold tracking-wider text-[#0077CC] uppercase dark:text-[#0095F6]">
            Total Contribution
          </p>
          <p className="mt-1 font-display text-2xl font-bold text-foreground tabular-nums">
            ₹{classTotals.total.toLocaleString('en-IN')}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Previous + Current cumulative total
          </p>
        </div>
      </div>

      <div className="overflow-x-auto rounded-2xl bg-muted/35">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-border/40 bg-muted/50 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
            <tr>
              <th className="px-3 py-3">Student</th>
              <th className="px-3 py-3">Receipt No.</th>
              <th className="px-3 py-3">Previous (₹)</th>
              <th className="px-3 py-3">Current Month (₹)</th>
              <th className="px-3 py-3">Total (₹)</th>
              <th className="px-3 py-3">Status</th>
              <th className="px-3 py-3 text-right">Save &amp; Receipt</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/40 tabular-nums">
            {studentRows.map((row) => (
              <tr key={row.student.id} className="hover:bg-muted/30">
                <td className="px-3 py-2.5">
                  <p className="font-semibold text-foreground">{row.student.name}</p>
                  <p className="font-mono text-[11px] text-muted-foreground">
                    {row.student.admissionNo}
                  </p>
                </td>
                <td className="px-3 py-2.5">
                  <Input
                    value={row.receiptNo}
                    onChange={(e) =>
                      setZkEdits((prev) => ({
                        ...prev,
                        [row.student.id]: {
                          paidAmount: row.rawAmountStr,
                          receiptNo: e.target.value,
                        },
                      }))
                    }
                    className="h-8 w-32 font-mono text-xs"
                  />
                </td>
                <td className="px-3 py-2.5 font-mono text-muted-foreground">
                  ₹{row.previousAmount.toLocaleString('en-IN')}
                </td>
                <td className="px-3 py-2.5">
                  <Input
                    type="number"
                    min={0}
                    inputMode="numeric"
                    placeholder="0"
                    value={row.rawAmountStr}
                    onChange={(e) =>
                      setZkEdits((prev) => ({
                        ...prev,
                        [row.student.id]: {
                          paidAmount: e.target.value,
                          receiptNo: row.receiptNo,
                        },
                      }))
                    }
                    className="h-8 w-24 font-mono text-xs font-bold"
                  />
                </td>
                <td className="px-3 py-2.5 font-mono font-bold text-foreground">
                  ₹{row.totalAmount.toLocaleString('en-IN')}
                </td>
                <td className="px-3 py-2.5">
                  <span
                    className={cn(
                      'inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold',
                      row.isRecorded
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                        : 'bg-muted text-muted-foreground',
                    )}
                  >
                    {row.isRecorded ? 'Received' : 'Not Recorded'}
                  </span>
                </td>
                <td className="px-3 py-2.5 text-right">
                  <div className="flex items-center justify-end gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      disabled={savingStudentId === row.student.id}
                      onClick={() => handleSaveStudentContribution(row)}
                      className="h-8 rounded-full bg-[#0095F6] px-3 text-xs font-semibold text-white hover:bg-[#0077CC]"
                    >
                      {savingStudentId === row.student.id ? 'Saving...' : 'Save'}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={pdfBusyKey !== null}
                      onClick={() => handleExportSingleStudentReceipt(row, 'download')}
                      className="h-8 rounded-full px-2.5 text-[11px] font-semibold"
                      title="Download Receipt PDF"
                    >
                      <Download className="mr-1 size-3" aria-hidden="true" />
                      {pdfBusyKey === `${row.student.id}_download` ? '...' : 'PDF'}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={pdfBusyKey !== null}
                      onClick={() => handleExportSingleStudentReceipt(row, 'jpg')}
                      className="h-8 rounded-full px-2.5 text-[11px] font-semibold"
                      title="Download Receipt JPG"
                    >
                      <ImageIcon className="mr-1 size-3" aria-hidden="true" />
                      {pdfBusyKey === `${row.student.id}_jpg` ? '...' : 'JPG'}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={pdfBusyKey !== null}
                      onClick={() => handleExportSingleStudentReceipt(row, 'print')}
                      className="h-8 rounded-full px-2 text-xs"
                      title="Print Receipt"
                    >
                      <Printer className="size-3.5" aria-hidden="true" />
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

export function StudentAcademicHub({
  student,
  isClassLeader = false,
}: {
  student: Student
  isClassLeader?: boolean
}) {
  const [records, setRecords] = useState<CampusAcademicRecord[]>([])
  const [activeTab, setActiveTab] = useState<StudentHubTab>(isClassLeader ? 'syllabus' : 'tests')
  const [selectedMonth, setSelectedMonth] = useState<string>(getDefaultActiveAcademicMonthId)
  const [timetableSyncVersion, setTimetableSyncVersion] = useState(0)
  const [statusBanner, setStatusBanner] = useState<string | null>(null)

  // Post-exam Question Paper PDF Download State
  const [downloadingPaperTestId, setDownloadingPaperTestId] = useState<string | null>(null)

  // Jamiathul Hind Monthly Syllabus Draft Edits (for Class Leader)
  const [syllabusEdits, setSyllabusEdits] = useState<
    Record<
      string,
      {
        fromChapter: string
        toChapter: string
        totalPages: number
        completedPages: number
        remarks: string
      }
    >
  >({})
  const [savingSyllabusId, setSavingSyllabusId] = useState<string | null>(null)
  const [editingSyllabusIds, setEditingSyllabusIds] = useState<Record<string, boolean>>({})
  const [showAddKitabForm, setShowAddKitabForm] = useState(false)
  const [newKitabName, setNewKitabName] = useState('')
  const [newKitabPeriodLabel, setNewKitabPeriodLabel] = useState('Extra Kitab')
  const [newKitabUsthadId, setNewKitabUsthadId] = useState<string>(
    OFFICIAL_CLASS_USTHADS[0]?.id || 'usthad-09',
  )
  const [newKitabFromChapter, setNewKitabFromChapter] = useState('')
  const [newKitabToChapter, setNewKitabToChapter] = useState('')
  const [newKitabTotalPages, setNewKitabTotalPages] = useState('25')
  const [newKitabCompletedPages, setNewKitabCompletedPages] = useState('0')

  // Holiday & SSF Da'wa Log Form State
  const [holidayCategory, setHolidayCategory] = useState<string>(HOLIDAY_ACTIVITY_CATEGORIES[0])
  const [holidayTitle, setHolidayTitle] = useState<string>('')
  const [holidayDate, setHolidayDate] = useState<string>(formatTodayDateDisplay)
  const [holidayDescription, setHolidayDescription] = useState<string>('')
  const [holidayPhotoUrl, setHolidayPhotoUrl] = useState<string>('')
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false)
  const [isSavingHoliday, setIsSavingHoliday] = useState(false)
  const photoInputRef = useRef<HTMLInputElement | null>(null)

  // PDF Export & Class Leader Zadul Khair view state
  const [pdfBusyId, setPdfBusyId] = useState<string | null>(null)
  const [zkLeaderView, setZkLeaderView] = useState<'personal' | 'class'>('personal')

  useEffect(() => {
    setRecords(loadCampusAcademicRecords())
    const unsub = subscribeCampusAcademicRecords((updated) => {
      setRecords(updated)
    })
    const handleTimetableOrConfigUpdate = () => {
      setTimetableSyncVersion((v) => v + 1)
    }
    window.addEventListener('ics-academy-config-updated', handleTimetableOrConfigUpdate)
    window.addEventListener('storage', handleTimetableOrConfigUpdate)
    return () => {
      unsub()
      window.removeEventListener('ics-academy-config-updated', handleTimetableOrConfigUpdate)
      window.removeEventListener('storage', handleTimetableOrConfigUpdate)
    }
  }, [])

  const normClass = normalizeClassName(student.className)

  const classSyllabusRows = useMemo(() => {
    void timetableSyncVersion
    return buildClassSyllabusRows(normClass, selectedMonth, records)
  }, [normClass, selectedMonth, records, timetableSyncVersion])

  const classSyllabusTotals = useMemo(() => {
    let totalTarget = 0
    let totalCompleted = 0
    for (const r of classSyllabusRows) {
      const draft = syllabusEdits[r.id]
      const t = Number(draft?.totalPages ?? r.totalMarks ?? 0)
      const c = Number(draft?.completedPages ?? r.obtainedMarks ?? 0)
      totalTarget += t
      totalCompleted += c
    }
    return {
      totalTarget,
      totalCompleted,
      totalRemaining: Math.max(0, totalTarget - totalCompleted),
    }
  }, [classSyllabusRows, syllabusEdits])

  async function handleClassLeaderSaveSyllabusRow(row: CampusAcademicRecord) {
    if (!isClassLeader) return
    const existingRange = extractSyllabusChapterRange(row)
    const draft = syllabusEdits[row.id]
    const hasBeenSaved = Number(row.updatedAtMs || 0) > 0
    const isChanged = isSyllabusDraftChanged(
      {
        fromChapter: existingRange.fromChapter,
        toChapter: existingRange.toChapter,
        totalPages: Number(row.totalMarks ?? 0),
        completedPages: Number(row.obtainedMarks ?? 0),
        remarks: row.remarks || '',
        hasBeenSaved,
      },
      draft,
    )
    if (!isChanged) {
      setEditingSyllabusIds((prev) => ({ ...prev, [row.id]: false }))
      return
    }

    setSavingSyllabusId(row.id)
    try {
      const fromChapter = (draft?.fromChapter ?? existingRange.fromChapter).trim()
      const toChapter = (draft?.toChapter ?? existingRange.toChapter).trim()
      const formattedChapterRange = formatSyllabusChapterRange(fromChapter, toChapter)
      const totalPages = Math.max(0, Math.min(1000, Number(draft?.totalPages ?? row.totalMarks ?? 0)))
      const completedPages = Math.max(
        0,
        Math.min(1000, Number(draft?.completedPages ?? row.obtainedMarks ?? 0)),
      )
      const remainingPages = Math.max(0, totalPages - completedPages)
      const remarks =
        (draft?.remarks ?? row.remarks ?? '').trim() ||
        `Updated by Class Leader ${student.name}: ${completedPages}/${totalPages} pages (${remainingPages} remaining).`

      const matchedTeacher =
        findUsthadForTeacherName(row.studentName || '') ||
        OFFICIAL_CLASS_USTHADS.find((u) => u.id === row.studentId)
      const classUsthad = OFFICIAL_CLASS_USTHADS.find((u) =>
        isUsthadAssignedClassUsthadOfBatch(u, normClass),
      )

      const updatedRecord: CampusAcademicRecord = {
        ...row,
        className: normClass,
        studentId: matchedTeacher?.id || row.studentId,
        month: selectedMonth,
        subjectOrCategory: formattedChapterRange,
        answers: {
          ...(row.answers || {}),
          fromChapter,
          toChapter,
        },
        totalMarks: totalPages,
        obtainedMarks: completedPages,
        remarks,
        status: completedPages >= totalPages && totalPages > 0 ? 'verified' : 'active',
        actorId: student.id,
        actorName: `${student.name} (Class Leader)`,
        dateString: formatTodayDateDisplay(),
        isDeleted: false,
        updatedAtMs: Date.now(),
      }

      await upsertCampusAcademicRecord(updatedRecord)

      setSyllabusEdits((prev) => {
        if (!(row.id in prev)) return prev
        const next = { ...prev }
        delete next[row.id]
        return next
      })
      setEditingSyllabusIds((prev) => ({ ...prev, [row.id]: false }))

      const targetRecipientIds = Array.from(
        new Set(
          [matchedTeacher?.id || row.studentId, classUsthad?.id].filter(
            (id): id is string => Boolean(id && id.trim()),
          ),
        ),
      )

      publishCampusNotification({
        type: 'notice',
        title: `Syllabus Update · Class ${normClass} (${row.title})`,
        message: `${student.name} (Class Leader) updated "${row.title}" (${row.studentName}): ${formattedChapterRange} — Target: ${totalPages}p, Done: ${completedPages}p, Left: ${remainingPages}p.`,
        targetClass: normClass,
        targetRecipientIds: targetRecipientIds.length > 0 ? targetRecipientIds : undefined,
        actorId: student.id,
        actorName: `${student.name} (Class Leader)`,
        href: '#academic-hub',
      })

      setStatusBanner(
        `Saved "${row.title}" and updated ${row.studentName}'s dashboard (${remainingPages} pages remaining).`,
      )
    } finally {
      setSavingSyllabusId(null)
    }
  }

  async function handleClassLeaderAddCustomKitab(e: React.FormEvent) {
    e.preventDefault()
    if (
      !isClassLeader ||
      !newKitabName.trim() ||
      !newKitabFromChapter.trim() ||
      !newKitabToChapter.trim()
    )
      return
    const matchedUsthad =
      OFFICIAL_CLASS_USTHADS.find((u) => u.id === newKitabUsthadId) ||
      CLASS_USTHADS.find((u) => u.id === newKitabUsthadId) ||
      OFFICIAL_CLASS_USTHADS[0]
    const fromChapter = newKitabFromChapter.trim()
    const toChapter = newKitabToChapter.trim()
    const formattedRange = formatSyllabusChapterRange(fromChapter, toChapter)
    const totalPages = Math.max(1, Math.min(1000, Number(newKitabTotalPages) || 25))
    const completedPages = Math.max(0, Math.min(1000, Number(newKitabCompletedPages) || 0))
    const remainingPages = Math.max(0, totalPages - completedPages)
    const cleanSlug = normClass.replace(/\s+/g, '_').toLowerCase()

    const customRecord: CampusAcademicRecord = {
      id: `syl_${selectedMonth}_${cleanSlug}_extra_${Date.now()}`,
      campusId: 'ics-academy',
      recordKind: 'monthly_syllabus',
      className: normClass,
      studentId: matchedUsthad.id,
      studentName: matchedUsthad.name,
      admissionNo: newKitabPeriodLabel.trim() || 'Extra Kitab',
      month: selectedMonth,
      title: newKitabName.trim(),
      subjectOrCategory: formattedRange,
      answers: {
        fromChapter,
        toChapter,
      },
      description: `Monthly syllabus target for Class ${normClass}.`,
      remarks: `Added by Class Leader ${student.name}.`,
      status: completedPages >= totalPages ? 'verified' : 'active',
      actorId: student.id,
      actorName: `${student.name} (Class Leader)`,
      dateString: formatTodayDateDisplay(),
      totalMarks: totalPages,
      obtainedMarks: completedPages,
      isDeleted: false,
      updatedAtMs: Date.now(),
    }

    await upsertCampusAcademicRecord(customRecord)

    publishCampusNotification({
      type: 'notice',
      title: `New Kitab Syllabus · Class ${normClass}`,
      message: `${student.name} (Class Leader) added "${customRecord.title}" for ${matchedUsthad.name}: ${fromChapter} to ${toChapter} (${totalPages} pages, ${remainingPages} remaining).`,
      targetClass: normClass,
      targetStaffOnly: true,
      actorId: student.id,
      actorName: `${student.name} (Class Leader)`,
      href: '#academic-hub',
    })

    setNewKitabName('')
    setNewKitabFromChapter('')
    setNewKitabToChapter('')
    setShowAddKitabForm(false)
    setStatusBanner(
      `Added "${customRecord.title}" (${fromChapter} to ${toChapter}) and notified ${matchedUsthad.name}.`,
    )
  }

  const classUnitTests = useMemo(
    () =>
      records
        .filter(
          (r) =>
            r.recordKind === 'unit_test' &&
            !r.isDeleted &&
            normalizeClassName(r.className) === normClass,
        )
        .sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0)),
    [records, normClass],
  )

  const mySubmissionsByTestId = useMemo(() => {
    const map = new Map<string, CampusAcademicRecord>()
    for (const r of records) {
      if (
        r.recordKind === 'test_submission' &&
        !r.isDeleted &&
        r.studentId === student.id &&
        r.subjectOrCategory
      ) {
        map.set(r.subjectOrCategory, r)
      }
    }
    return map
  }, [records, student.id])

  const studentTestPerformanceSummary = useMemo(() => {
    let gradedCount = 0
    let totalObtained = 0
    let totalMax = 0
    for (const test of classUnitTests) {
      const sub = mySubmissionsByTestId.get(test.id)
      if (sub && sub.status === 'graded') {
        gradedCount += 1
        totalObtained += Number(sub.obtainedMarks ?? 0)
        totalMax += Number(sub.totalMarks ?? test.totalMarks ?? 20)
      }
    }
    const averagePercentage =
      totalMax > 0 ? Math.round((totalObtained / totalMax) * 1000) / 10 : 0
    return {
      totalTests: classUnitTests.length,
      gradedCount,
      totalObtained,
      totalMax,
      averagePercentage,
    }
  }, [classUnitTests, mySubmissionsByTestId])

  // Student's Holiday / SSF Da'wa / Ziyarat logs
  const myHolidayLogs = useMemo(
    () =>
      records.filter(
        (r) => r.recordKind === 'holiday_log' && !r.isDeleted && r.studentId === student.id,
      ),
    [records, student.id],
  )

  // Strictly private Discipline Notes for THIS student ONLY
  const myDisciplineNotes = useMemo(
    () =>
      records.filter(
        (r) => r.recordKind === 'discipline_note' && !r.isDeleted && r.studentId === student.id,
      ),
    [records, student.id],
  )

  const unacknowledgedDisciplineCount = useMemo(
    () => myDisciplineNotes.filter((n) => !n.acknowledged).length,
    [myDisciplineNotes],
  )

  // Strictly personal Zadul Khair records for THIS student ONLY
  const myZadulKhairRecords = useMemo(
    () =>
      records.filter(
        (r) => r.recordKind === 'zadul_khair' && !r.isDeleted && r.studentId === student.id,
      ),
    [records, student.id],
  )

  const myZadulKhairSummary = useMemo(
    () => computeStudentZadulKhairSummary(student.id, selectedMonth, myZadulKhairRecords),
    [student.id, selectedMonth, myZadulKhairRecords],
  )

  const currentMonthZadulKhair: CampusAcademicRecord = useMemo(() => {
    if (myZadulKhairSummary.currentMonthRecord) return myZadulKhairSummary.currentMonthRecord
    return {
      id: `zk_${selectedMonth}_${student.id}`,
      campusId: 'ics-academy',
      recordKind: 'zadul_khair',
      className: student.className,
      studentId: student.id,
      studentName: student.name,
      admissionNo: student.admissionNo,
      month: selectedMonth,
      title: 'Zadul Khair (زاد الخير) Voluntary Household Contribution',
      subjectOrCategory: myZadulKhairSummary.selectedMonthLabel,
      status: 'not_recorded',
      actorId: student.id,
      actorName: 'Class Usthad / Leader',
      dateString: '',
      receiptNo: '',
      paidAmount: 0,
      isDeleted: false,
      updatedAtMs: Date.now(),
    }
  }, [myZadulKhairSummary, selectedMonth, student])

  async function handleDownloadStudentQuestionPaper(test: CampusAcademicRecord) {
    if (!test.questions || test.questions.length === 0) return
    setDownloadingPaperTestId(test.id)
    try {
      await exportUnitTestQuestionPaperPdf({ test, mode: 'download' })
      setStatusBanner(`Downloaded Vector A4 Question Paper PDF for "${test.title}".`)
    } catch {
      setStatusBanner('Could not generate the Question Paper PDF. Please try again.')
    } finally {
      setDownloadingPaperTestId(null)
    }
  }

  async function handleHolidayPhotoChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    setIsUploadingPhoto(true)
    try {
      const compressed = await compressImageFileToDataUrl(file, 900, 0.7)
      setHolidayPhotoUrl(compressed)
    } catch {
      setStatusBanner('Could not process the selected photo. Please try another image.')
    } finally {
      setIsUploadingPhoto(false)
    }
  }

  async function handleUploadHolidayActivity(e: React.FormEvent) {
    e.preventDefault()
    if (!holidayTitle.trim() || !holidayDescription.trim()) return
    setIsSavingHoliday(true)
    try {
      const newRecord: CampusAcademicRecord = {
        id: `hol_${student.id}_${Date.now()}`,
        campusId: 'ics-academy',
        recordKind: 'holiday_log',
        className: student.className,
        studentId: student.id,
        studentName: student.name,
        admissionNo: student.admissionNo,
        month: selectedMonth,
        title: holidayTitle.trim(),
        subjectOrCategory: holidayCategory,
        description: holidayDescription.trim(),
        photoUrl: holidayPhotoUrl || undefined,
        status: 'pending',
        actorId: student.id,
        actorName: student.name,
        dateString: holidayDate.trim() || formatTodayDateDisplay(),
        isDeleted: false,
        updatedAtMs: Date.now(),
      }

      await upsertCampusAcademicRecord(newRecord)

      publishCampusNotification({
        type: 'notice',
        title: `Holiday / SSF Da'wa Log: ${student.name}`,
        message: `${student.name} (${student.className}) uploaded "${holidayTitle.trim()}" (${holidayCategory}).`,
        targetClass: student.className,
        targetStaffOnly: true,
        actorId: student.id,
        actorName: student.name,
        href: '#academic-hub',
      })

      setHolidayTitle('')
      setHolidayDescription('')
      setHolidayPhotoUrl('')
      setStatusBanner('Your Holiday Academic / SSF Da’wa / Ziyarat activity has been uploaded for Usthad verification.')
    } finally {
      setIsSavingHoliday(false)
    }
  }

  async function handleAcknowledgeDisciplineNote(note: CampusAcademicRecord) {
    await upsertCampusAcademicRecord({
      ...note,
      acknowledged: true,
      actorId: student.id,
      updatedAtMs: Date.now(),
    })
    setStatusBanner('You have acknowledged the Usthad’s confidential guidance note.')
  }

  async function handleExportMyZadulKhairPdf(mode: 'download' | 'jpg' | 'print') {
    setPdfBusyId(`${currentMonthZadulKhair.id}_${mode}`)
    try {
      await exportStudentZadulKhairReceiptPdf({
        student,
        selectedMonth,
        record: currentMonthZadulKhair,
        historyRecords: myZadulKhairRecords,
        mode,
      })
    } finally {
      setPdfBusyId(null)
    }
  }

  return (
    <section id="academic-hub" className="scroll-mt-24 space-y-6">
      {/* 1. Star of the Month Spotlight Banner (Visible to all students in the class) */}
      <StarOfTheMonthSpotlight
        className={student.className}
        monthId={selectedMonth}
        records={records}
        onSelectMonth={setSelectedMonth}
      />

      {/* 2. Main Student Academic, Syllabus, Da'wa, Conduct & Zadul Khair Panel */}
      <Panel
        id="student-academic-hub-panel"
        title="Academic Hub"
        eyebrow={`Class ${student.className} · ${student.name}${isClassLeader ? ' (Class Leader)' : ''}`}
        icon={Trophy}
      >
        {/* Tab Bar */}
        <div className="flex flex-wrap items-center gap-2 border-b border-border/40 pb-4">
          <button
            type="button"
            onClick={() => {
              setActiveTab('syllabus')
              setStatusBanner(null)
            }}
            className={cn(
              'flex items-center gap-2 rounded-full px-3.5 py-2 text-xs font-semibold transition-all active:scale-[0.98]',
              activeTab === 'syllabus'
                ? 'bg-[#0095F6] text-white'
                : 'bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground',
            )}
          >
            <BookOpen className="size-3.5" aria-hidden="true" />
            <span>Syllabus ({classSyllabusRows.length})</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('tests')
              setStatusBanner(null)
            }}
            className={cn(
              'flex items-center gap-2 rounded-full px-3.5 py-2 text-xs font-semibold transition-all active:scale-[0.98]',
              activeTab === 'tests'
                ? 'bg-[#0095F6] text-white'
                : 'bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground',
            )}
          >
            <ClipboardCheck className="size-3.5" aria-hidden="true" />
            <span>Unit Tests ({classUnitTests.length})</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('holiday')
              setStatusBanner(null)
            }}
            className={cn(
              'flex items-center gap-2 rounded-full px-3.5 py-2 text-xs font-semibold transition-all active:scale-[0.98]',
              activeTab === 'holiday'
                ? 'bg-[#0095F6] text-white'
                : 'bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground',
            )}
          >
            <Sparkles className="size-3.5" aria-hidden="true" />
            <span>Da&apos;wa Logs ({myHolidayLogs.length})</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('zadul_khair')
              setStatusBanner(null)
            }}
            className={cn(
              'flex items-center gap-2 rounded-full px-3.5 py-2 text-xs font-semibold transition-all active:scale-[0.98]',
              activeTab === 'zadul_khair'
                ? 'bg-[#0095F6] text-white'
                : 'bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground',
            )}
          >
            <HeartHandshake className="size-3.5" aria-hidden="true" />
            <span>Zadul Khair</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('discipline')
              setStatusBanner(null)
            }}
            className={cn(
              'flex items-center gap-2 rounded-full px-3.5 py-2 text-xs font-semibold transition-all active:scale-[0.98]',
              activeTab === 'discipline'
                ? 'bg-[#0095F6] text-white'
                : 'bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground',
            )}
          >
            <Lock className="size-3.5" aria-hidden="true" />
            <span>Advisory</span>
            {unacknowledgedDisciplineCount > 0 && (
              <span className="rounded-full bg-red-500 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white tabular-nums">
                {unacknowledgedDisciplineCount}
              </span>
            )}
          </button>
        </div>

        {statusBanner && (
          <div className="mt-4 flex items-center justify-between gap-3 rounded-2xl bg-emerald-500/12 px-4 py-3 text-xs font-medium text-foreground">
            <span>{statusBanner}</span>
            <button
              type="button"
              onClick={() => setStatusBanner(null)}
              className="text-xs font-bold text-muted-foreground hover:text-foreground"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* TAB 0: JAMIATHUL HIND MONTHLY SYLLABUS UPDATION & KITAB PAGE TRACKER */}
        {activeTab === 'syllabus' && (
          <div className="mt-5 space-y-5">
            <div className="flex flex-col justify-between gap-4 rounded-2xl bg-[#0095F6]/10 p-4 sm:flex-row sm:items-center sm:p-5">
              <div>
                <p className="text-xs font-bold tracking-wider text-[#0077CC] uppercase dark:text-[#0095F6]">
                  Monthly Syllabus
                </p>
                <h4 className="mt-1 font-display text-lg font-bold text-foreground sm:text-xl">
                  Class {normClass} Syllabus
                </h4>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <MonthYearSelect
                  idPrefix="student-syllabus-period"
                  value={selectedMonth}
                  year={parseMonthId(selectedMonth).year}
                  onChange={(nextMonthId) => setSelectedMonth(nextMonthId)}
                  selectClassName="h-9 rounded-xl border border-input bg-background px-2.5 text-xs font-semibold text-foreground outline-none"
                />
                {isClassLeader && (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => setShowAddKitabForm((v) => !v)}
                    className="rounded-full bg-[#0095F6] text-xs font-semibold text-white hover:bg-[#0077CC]"
                  >
                    <Plus className="mr-1.5 size-3.5" aria-hidden="true" />
                    {showAddKitabForm ? 'Close' : 'Add Kitab'}
                  </Button>
                )}
              </div>
            </div>

            {/* 3-Box Summary KPI Strip */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-2xl bg-muted/45 p-4">
                <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                  Target Pages
                </p>
                <p className="mt-1 font-display text-2xl font-bold text-foreground tabular-nums">
                  {classSyllabusTotals.totalTarget}{' '}
                  <span className="text-xs font-normal text-muted-foreground">Pages</span>
                </p>
              </div>

              <div className="rounded-2xl bg-emerald-500/12 p-4">
                <p className="text-[11px] font-semibold tracking-wider text-emerald-700 uppercase dark:text-emerald-400">
                  Completed
                </p>
                <p className="mt-1 font-display text-2xl font-bold text-emerald-700 tabular-nums dark:text-emerald-400">
                  {classSyllabusTotals.totalCompleted}{' '}
                  <span className="text-xs font-normal opacity-80">Pages</span>
                </p>
              </div>

              <div className="rounded-2xl bg-amber-500/12 p-4">
                <p className="text-[11px] font-semibold tracking-wider text-amber-800 uppercase dark:text-amber-300">
                  Remaining
                </p>
                <p className="mt-1 font-display text-2xl font-bold text-amber-700 tabular-nums dark:text-amber-300">
                  {classSyllabusTotals.totalRemaining}{' '}
                  <span className="text-xs font-normal opacity-80">Pages</span>
                </p>
              </div>
            </div>

            {/* Class Leader Add Custom Kitab Form */}
            {isClassLeader && showAddKitabForm && (
              <form
                onSubmit={handleClassLeaderAddCustomKitab}
                className="space-y-4 rounded-2xl bg-muted/45 p-4 sm:p-5"
              >
                <h5 className="font-display text-sm font-bold text-foreground">
                  Add Kitab · Class {normClass}
                </h5>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="space-y-1">
                    <Label className="text-xs">Kitab / Subject *</Label>
                    {(() => {
                      const titleRtl = getSyllabusFieldRtlProps(newKitabName)
                      return (
                        <Input
                          dir={titleRtl.dir}
                          lang={titleRtl.lang}
                          value={newKitabName}
                          onChange={(e) => setNewKitabName(e.target.value)}
                          placeholder="e.g., Fath al-Mu'in / فتح المعين"
                          required
                          className={titleRtl.inputClass}
                        />
                      )
                    })()}
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Usthad *</Label>
                    <ThemeSelect
                      value={newKitabUsthadId}
                      onChange={(e) => setNewKitabUsthadId(e.target.value)}
                      aria-label="Select Teaching Usthad"
                    >
                      {OFFICIAL_CLASS_USTHADS.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name} ({u.staffId})
                        </option>
                      ))}
                    </ThemeSelect>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Period</Label>
                    <Input
                      value={newKitabPeriodLabel}
                      onChange={(e) => setNewKitabPeriodLabel(e.target.value)}
                      placeholder="e.g., Period 6"
                    />
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="space-y-1">
                    <Label className="text-xs font-semibold text-[#0077CC] dark:text-[#0095F6]">
                      From *
                    </Label>
                    {(() => {
                      const fromRtl = getSyllabusFieldRtlProps(newKitabFromChapter)
                      return (
                        <Input
                          dir={fromRtl.dir}
                          lang={fromRtl.lang}
                          value={newKitabFromChapter}
                          onChange={(e) => setNewKitabFromChapter(e.target.value)}
                          placeholder="Start line / من قوله..."
                          required
                          className={fromRtl.inputClass}
                        />
                      )
                    })()}
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs font-semibold text-[#0077CC] dark:text-[#0095F6]">
                      To *
                    </Label>
                    {(() => {
                      const toRtl = getSyllabusFieldRtlProps(newKitabToChapter)
                      return (
                        <Input
                          dir={toRtl.dir}
                          lang={toRtl.lang}
                          value={newKitabToChapter}
                          onChange={(e) => setNewKitabToChapter(e.target.value)}
                          placeholder="End line / إلى قوله..."
                          required
                          className={toRtl.inputClass}
                        />
                      )
                    })()}
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Target Pages</Label>
                    <Input
                      type="number"
                      min={1}
                      max={1000}
                      value={newKitabTotalPages}
                      onChange={(e) => setNewKitabTotalPages(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Completed Pages</Label>
                    <Input
                      type="number"
                      min={0}
                      max={1000}
                      value={newKitabCompletedPages}
                      onChange={(e) => setNewKitabCompletedPages(e.target.value)}
                    />
                  </div>
                </div>

                <div className="flex justify-end">
                  <Button
                    type="submit"
                    className="rounded-full bg-[#0095F6] text-xs font-semibold text-white hover:bg-[#0077CC]"
                  >
                    <Send className="mr-1.5 size-3.5" aria-hidden="true" />
                    Save & Notify
                  </Button>
                </div>
              </form>
            )}

            {/* Kitab Syllabus Cards / Rows */}
            <div className="space-y-3.5">
              {classSyllabusRows.map((row) => {
                const parsedRange = extractSyllabusChapterRange(row)
                const draft = syllabusEdits[row.id]
                const fromChapterVal = draft?.fromChapter ?? parsedRange.fromChapter
                const toChapterVal = draft?.toChapter ?? parsedRange.toChapter
                const remarksVal = draft?.remarks ?? (row.remarks === 'Monthly syllabus tracking active.' ? '' : row.remarks || '')
                const totalPagesVal = Number(draft?.totalPages ?? row.totalMarks ?? 0)
                const completedPagesVal = Number(draft?.completedPages ?? row.obtainedMarks ?? 0)
                const remainingPagesVal = Math.max(0, totalPagesVal - completedPagesVal)
                const progressPct =
                  totalPagesVal > 0
                    ? Math.min(100, Math.round((completedPagesVal / totalPagesVal) * 100))
                    : 0

                const fromRtl = getSyllabusFieldRtlProps(fromChapterVal)
                const toRtl = getSyllabusFieldRtlProps(toChapterVal)
                const titleRtl = getSyllabusFieldRtlProps(row.title)
                const remarksRtl = getSyllabusFieldRtlProps(remarksVal)

                return (
                  <div
                    key={row.id}
                    className="rounded-2xl bg-muted/40 p-4 sm:p-5"
                  >
                    <div className="flex flex-col justify-between gap-3 border-b border-border/40 pb-3.5 sm:flex-row sm:items-center">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-full bg-[#0095F6]/12 px-2.5 py-0.5 font-mono text-[11px] font-bold text-[#0077CC] dark:text-[#0095F6]">
                            {row.admissionNo || 'Period'}
                          </span>
                          <span className="rounded-full bg-card px-2.5 py-0.5 font-mono text-[10px] font-semibold text-muted-foreground">
                            الشهر · {selectedMonth}
                          </span>
                          <span className="text-xs font-semibold text-muted-foreground">
                            Usthad: <strong className="text-foreground">{row.studentName}</strong>
                          </span>
                        </div>
                        <h5
                          dir={titleRtl.dir}
                          lang={titleRtl.lang}
                          className={cn(
                            'mt-1.5 text-base font-bold text-foreground sm:text-lg',
                            titleRtl.isRtl ? 'font-arabic text-right' : 'font-display',
                          )}
                        >
                          {row.title}
                        </h5>
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5 text-xs tabular-nums">
                        <div className="rounded-xl bg-card px-3 py-1.5">
                          <span className="text-muted-foreground">Target: </span>
                          <strong className="font-mono text-sm text-foreground">
                            {totalPagesVal}p
                          </strong>
                        </div>
                        <div className="rounded-xl bg-emerald-500/12 px-3 py-1.5">
                          <span className="text-emerald-700 dark:text-emerald-400">Done: </span>
                          <strong className="font-mono text-sm text-emerald-700 dark:text-emerald-400">
                            {completedPagesVal}p
                          </strong>
                        </div>
                        <div className="rounded-xl bg-amber-500/12 px-3 py-1.5">
                          <span className="text-amber-800 dark:text-amber-300">Left: </span>
                          <strong className="font-mono text-sm text-amber-700 dark:text-amber-300">
                            {remainingPagesVal}p
                          </strong>
                        </div>
                      </div>
                    </div>

                    {/* Arabic Kitab Monthly Progress Box: أين وصلنا & أين يجب أن نصل */}
                    <div className="mt-3 grid gap-2.5 rounded-xl bg-card/85 p-3 sm:grid-cols-2">
                      <div className="min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-bold tracking-wider text-[#0077CC] uppercase dark:text-[#0095F6]">
                            Where Reached
                          </span>
                          <span dir="rtl" lang="ar" className="font-arabic text-xs font-bold text-[#0077CC] dark:text-[#38BDF8]">
                            أين وصلنا
                          </span>
                        </div>
                        <p
                          dir={fromChapterVal ? fromRtl.dir : 'rtl'}
                          lang={fromChapterVal ? fromRtl.lang : 'ar'}
                          className={cn(
                            'mt-1 break-words font-semibold text-foreground',
                            fromChapterVal ? fromRtl.displayClass : 'font-arabic text-right text-sm text-muted-foreground',
                          )}
                        >
                          {fromChapterVal
                            ? renderMultilingualInline(fromChapterVal, fromRtl.isRtl)
                            : 'لم يُسجّل بعد'}
                        </p>
                      </div>
                      <div className="min-w-0 border-t border-border/40 pt-2 sm:border-t-0 sm:border-l sm:pl-3 sm:pt-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-bold tracking-wider text-emerald-700 uppercase dark:text-emerald-400">
                            Monthly Target
                          </span>
                          <span dir="rtl" lang="ar" className="font-arabic text-xs font-bold text-emerald-700 dark:text-emerald-400">
                            أين يجب أن نصل
                          </span>
                        </div>
                        <p
                          dir={toChapterVal ? toRtl.dir : 'rtl'}
                          lang={toChapterVal ? toRtl.lang : 'ar'}
                          className={cn(
                            'mt-1 break-words font-semibold text-foreground',
                            toChapterVal ? toRtl.displayClass : 'font-arabic text-right text-sm text-muted-foreground',
                          )}
                        >
                          {toChapterVal
                            ? renderMultilingualInline(toChapterVal, toRtl.isRtl)
                            : 'لم يُسجّل بعد'}
                        </p>
                      </div>
                    </div>

                    {remarksVal ? (
                      <div className="mt-2 rounded-xl bg-card/60 px-3 py-2 text-xs">
                        <span dir="rtl" lang="ar" className="font-arabic block text-right text-[11px] font-bold text-muted-foreground">
                          ملاحظات
                        </span>
                        <p
                          dir={remarksRtl.dir}
                          lang={remarksRtl.lang}
                          className={cn(
                            'mt-0.5 break-words text-foreground/90',
                            remarksRtl.isRtl ? 'font-arabic text-right text-sm' : 'text-xs',
                          )}
                        >
                          {remarksVal}
                        </p>
                      </div>
                    ) : null}

                    {/* Progress bar */}
                    <div className="mt-3">
                      <div className="flex items-center justify-between text-[11px] text-muted-foreground tabular-nums">
                        <span>Page Progress</span>
                        <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                          {progressPct}% ({completedPagesVal}/{totalPagesVal} Pages)
                        </span>
                      </div>
                      <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full bg-[#0095F6] transition-all duration-300"
                          style={{ width: `${progressPct}%` }}
                        />
                      </div>
                    </div>

                    {isClassLeader ? (() => {
                      const hasBeenSaved = Number(row.updatedAtMs || 0) > 0
                      const isJamiaOfficial = row.answers?.jamiaImported === 'true'
                      const isEditing = !hasBeenSaved || Boolean(editingSyllabusIds[row.id])
                      const isDirty = isSyllabusDraftChanged(
                        {
                          fromChapter: parsedRange.fromChapter,
                          toChapter: parsedRange.toChapter,
                          totalPages: Number(row.totalMarks ?? 0),
                          completedPages: Number(row.obtainedMarks ?? 0),
                          remarks: row.remarks || '',
                          hasBeenSaved,
                        },
                        draft,
                      )

                      if (!isEditing) {
                        return (
                          <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2.5 border-t border-border/40 pt-3">
                            <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-2.5 py-0.5 font-semibold text-emerald-700 dark:text-emerald-400">
                                <CheckCircle2 className="size-3" aria-hidden="true" />
                                Saved
                              </span>
                              {isJamiaOfficial && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-[#0095F6]/12 px-2.5 py-0.5 font-semibold text-[#0077CC] dark:text-[#38BDF8]">
                                  Jamia Plan
                                </span>
                              )}
                              <span>
                                Updated by {row.actorName} ({row.dateString || selectedMonth})
                              </span>
                            </div>

                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() =>
                                setEditingSyllabusIds((prev) => ({
                                  ...prev,
                                  [row.id]: true,
                                }))
                              }
                              className="h-8 rounded-full border-[#0095F6]/40 px-3.5 text-xs font-semibold text-[#0077CC] hover:bg-[#0095F6]/10 dark:text-[#38BDF8]"
                            >
                              <Pencil className="mr-1.5 size-3.5" aria-hidden="true" />
                              Edit / Update Pages
                            </Button>
                          </div>
                        )
                      }

                      return (
                        <div className="mt-4 space-y-3 border-t border-border/40 pt-3.5">
                          {isJamiaOfficial && (
                            <div className="flex items-center justify-between rounded-xl bg-[#0095F6]/10 px-3 py-2 text-[11px] font-medium text-[#0077CC] dark:text-[#38BDF8]">
                              <span>
                                Jamia Official Plan pre-filled by Principal. Update{' '}
                                <strong>Remaining Pages</strong> below and save.
                              </span>
                            </div>
                          )}

                          <div className="grid gap-3 sm:grid-cols-2">
                            <div className="space-y-1">
                              <Label className="flex items-center justify-between text-[11px] font-semibold text-[#0077CC] dark:text-[#0095F6]">
                                <span>Where Reached</span>
                                <span dir="rtl" lang="ar" className="font-arabic text-xs font-bold">
                                  أين وصلنا (الموضع الحالي)
                                </span>
                              </Label>
                              <Input
                                dir="rtl"
                                lang="ar"
                                value={fromChapterVal}
                                onChange={(e) =>
                                  setSyllabusEdits((prev) => ({
                                    ...prev,
                                    [row.id]: {
                                      fromChapter: e.target.value,
                                      toChapter: toChapterVal,
                                      totalPages: totalPagesVal,
                                      completedPages: completedPagesVal,
                                      remarks: remarksVal,
                                    },
                                  }))
                                }
                                placeholder="مثال: باب الوضوء — ص ٢٤"
                                className="h-10 font-arabic text-right text-sm"
                              />
                            </div>

                            <div className="space-y-1">
                              <Label className="flex items-center justify-between text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                                <span>Target To Reach</span>
                                <span dir="rtl" lang="ar" className="font-arabic text-xs font-bold">
                                  أين يجب أن نصل (المطلوب)
                                </span>
                              </Label>
                              <Input
                                dir="rtl"
                                lang="ar"
                                value={toChapterVal}
                                onChange={(e) =>
                                  setSyllabusEdits((prev) => ({
                                    ...prev,
                                    [row.id]: {
                                      fromChapter: fromChapterVal,
                                      toChapter: e.target.value,
                                      totalPages: totalPagesVal,
                                      completedPages: completedPagesVal,
                                      remarks: remarksVal,
                                    },
                                  }))
                                }
                                placeholder="مثال: إلى نهاية كتاب الصلاة — ص ٥٠"
                                className="h-10 font-arabic text-right text-sm"
                              />
                            </div>
                          </div>

                          <div className="space-y-1">
                            <Label className="flex items-center justify-between text-[11px] text-muted-foreground">
                              <span>Notes (Optional)</span>
                              <span dir="rtl" lang="ar" className="font-arabic text-xs font-semibold">
                                ملاحظات الكتاب
                              </span>
                            </Label>
                            <Input
                              dir="rtl"
                              lang="ar"
                              value={remarksVal}
                              onChange={(e) =>
                                setSyllabusEdits((prev) => ({
                                  ...prev,
                                  [row.id]: {
                                    fromChapter: fromChapterVal,
                                    toChapter: toChapterVal,
                                    totalPages: totalPagesVal,
                                    completedPages: completedPagesVal,
                                    remarks: e.target.value,
                                  },
                                }))
                              }
                              placeholder="مثال: تم المراجعة مع الأستاذ..."
                              className="h-9 font-arabic text-right text-xs"
                            />
                          </div>

                          <div className="grid gap-3 sm:grid-cols-12 sm:items-end">
                            <div className="space-y-1 sm:col-span-3">
                              <Label className="text-[11px] text-muted-foreground">
                                Target Pages
                              </Label>
                              <Input
                                type="number"
                                min={0}
                                max={1000}
                                value={totalPagesVal}
                                onChange={(e) =>
                                  setSyllabusEdits((prev) => ({
                                    ...prev,
                                    [row.id]: {
                                      fromChapter: fromChapterVal,
                                      toChapter: toChapterVal,
                                      totalPages: Math.max(0, Number(e.target.value) || 0),
                                      completedPages: completedPagesVal,
                                      remarks: remarksVal,
                                    },
                                  }))
                                }
                                className="h-9 font-mono text-xs font-bold tabular-nums"
                              />
                            </div>

                            <div className="space-y-1 sm:col-span-3">
                              <Label className="text-[11px] text-amber-700 dark:text-amber-300">
                                Remaining Pages (Left)
                              </Label>
                              <Input
                                type="number"
                                min={0}
                                max={1000}
                                value={remainingPagesVal}
                                onChange={(e) => {
                                  const nextRemaining = Math.max(0, Number(e.target.value) || 0)
                                  const nextCompleted = computeCompletedPagesFromRemaining(
                                    totalPagesVal,
                                    nextRemaining,
                                  )
                                  setSyllabusEdits((prev) => ({
                                    ...prev,
                                    [row.id]: {
                                      fromChapter: fromChapterVal,
                                      toChapter: toChapterVal,
                                      totalPages: totalPagesVal,
                                      completedPages: nextCompleted,
                                      remarks: remarksVal,
                                    },
                                  }))
                                }}
                                className="h-9 border-amber-500/40 font-mono text-xs font-bold tabular-nums"
                              />
                            </div>

                            <div className="space-y-1 sm:col-span-2">
                              <Label className="text-[11px] text-emerald-700 dark:text-emerald-400">
                                Done Pages
                              </Label>
                              <Input
                                type="number"
                                min={0}
                                max={1000}
                                value={completedPagesVal}
                                onChange={(e) =>
                                  setSyllabusEdits((prev) => ({
                                    ...prev,
                                    [row.id]: {
                                      fromChapter: fromChapterVal,
                                      toChapter: toChapterVal,
                                      totalPages: totalPagesVal,
                                      completedPages: Math.max(0, Number(e.target.value) || 0),
                                      remarks: remarksVal,
                                    },
                                  }))
                                }
                                className="h-9 font-mono text-xs font-bold tabular-nums"
                              />
                            </div>

                            <div className="flex items-center gap-2 sm:col-span-4">
                              {hasBeenSaved && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => {
                                    setSyllabusEdits((prev) => {
                                      const next = { ...prev }
                                      delete next[row.id]
                                      return next
                                    })
                                    setEditingSyllabusIds((prev) => ({
                                      ...prev,
                                      [row.id]: false,
                                    }))
                                  }}
                                  className="h-9 rounded-full px-3 text-xs text-muted-foreground"
                                >
                                  <X className="size-3.5" aria-hidden="true" />
                                </Button>
                              )}
                              <Button
                                type="button"
                                size="sm"
                                disabled={savingSyllabusId === row.id || !isDirty}
                                onClick={() => handleClassLeaderSaveSyllabusRow(row)}
                                className="h-9 flex-1 rounded-full bg-[#0095F6] text-xs font-semibold text-white hover:bg-[#0077CC] disabled:opacity-50"
                              >
                                <Send className="mr-1.5 size-3.5" aria-hidden="true" />
                                {savingSyllabusId === row.id
                                  ? 'Saving...'
                                  : isDirty
                                    ? 'Save & Update Usthad'
                                    : 'No Changes'}
                              </Button>
                            </div>
                          </div>
                        </div>
                      )
                    })() : (
                      <p className="mt-2.5 text-[11px] text-muted-foreground">
                        Last updated by {row.actorName} on {row.dateString || selectedMonth}
                      </p>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {/* TAB 1: STUDENT UNIT TEST MARKS & POST-EXAM QUESTION PAPER PDFs */}
        {activeTab === 'tests' && (
          <div className="mt-5 space-y-5">
            {classUnitTests.length === 0 ? (
              <div className="rounded-2xl bg-muted/40 p-6 text-center text-sm text-muted-foreground">
                No Monthly or Unit Tests have been recorded for Class {student.className} yet.
              </div>
            ) : (
              <>
                {/* Summary Strip */}
                <div className="flex flex-col justify-between gap-4 rounded-2xl bg-muted/40 p-4 sm:flex-row sm:items-center sm:p-5">
                  <div>
                    <h4 className="font-display text-base font-bold text-foreground">
                      My Unit Test Marks &amp; Question Papers
                    </h4>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      View your marks published by Usthads and download completed A4 question paper PDFs.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-border/40 pt-3 text-xs sm:border-t-0 sm:pt-0">
                    <div>
                      <span className="text-muted-foreground">Tests Graded: </span>
                      <strong className="font-mono font-bold text-foreground tabular-nums">
                        {studentTestPerformanceSummary.gradedCount}/{studentTestPerformanceSummary.totalTests}
                      </strong>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Total Marks: </span>
                      <strong className="font-mono font-bold text-foreground tabular-nums">
                        {studentTestPerformanceSummary.totalObtained}/{studentTestPerformanceSummary.totalMax || 0}
                      </strong>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Average: </span>
                      <strong className="font-mono font-bold text-emerald-600 tabular-nums dark:text-emerald-400">
                        {studentTestPerformanceSummary.averagePercentage}%
                      </strong>
                    </div>
                  </div>
                </div>

                {/* Test Results List */}
                <div className="space-y-3">
                  {classUnitTests.map((test) => {
                    const sub = mySubmissionsByTestId.get(test.id)
                    const isGraded = sub?.status === 'graded'
                    const isAbsent = sub?.answers?.attendanceStatus === 'absent'
                    const maxMarks = Number(sub?.totalMarks ?? test.totalMarks ?? 20)
                    const obtained = Number(sub?.obtainedMarks ?? 0)
                    const pct =
                      maxMarks > 0 ? Math.round((obtained / maxMarks) * 1000) / 10 : 0
                    const isPaperAvailable = Boolean(test.acknowledged || isGraded)
                    const hasQuestions = (test.questions?.length || 0) > 0
                    const titleLang = getMultilingualTextProps(test.title)
                    const subjectLang = getMultilingualTextProps(test.subjectOrCategory, test.title)
                    const remarksLang = getMultilingualTextProps(sub?.remarks)
                    const duration = test.answers?.duration?.trim()

                    return (
                      <div
                        key={test.id}
                        className="rounded-2xl bg-muted/40 p-4 transition-colors sm:p-5"
                      >
                        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                              <span
                                dir={subjectLang.dir}
                                className={cn('font-medium text-foreground/80', subjectLang.fontClass)}
                              >
                                {renderMultilingualInline(
                                  test.subjectOrCategory || 'Unit Test',
                                  subjectLang.isRtl,
                                )}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="tabular-nums">{test.dateString || test.month}</span>
                              <span aria-hidden="true">·</span>
                              <span>{test.actorName}</span>
                              {duration && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="tabular-nums">{duration}</span>
                                </>
                              )}
                            </div>

                            <h5
                              dir={titleLang.dir}
                              lang={titleLang.lang}
                              className={cn(
                                'text-base font-bold text-foreground sm:text-lg',
                                titleLang.isRtl ? titleLang.fontClass : 'font-display',
                                titleLang.alignClass,
                              )}
                            >
                              {renderMultilingualInline(test.title, titleLang.isRtl)}
                            </h5>

                            <p className="text-xs text-muted-foreground tabular-nums">
                              {test.questions?.length || 0} Questions · Maximum {maxMarks} Marks
                            </p>
                          </div>

                          <div className="flex shrink-0 flex-row items-center justify-between gap-3 border-t border-border/40 pt-3 sm:flex-col sm:items-end sm:border-t-0 sm:pt-0">
                            <div className="text-left sm:text-right">
                              {isGraded ? (
                                isAbsent ? (
                                  <>
                                    <p className="font-mono text-lg font-bold text-amber-600 tabular-nums dark:text-amber-400">
                                      Absent
                                    </p>
                                    <p className="text-[11px] font-medium text-muted-foreground">
                                      Marked Absent · 0/{maxMarks}
                                    </p>
                                  </>
                                ) : (
                                  <>
                                    <p className="font-display text-2xl font-bold text-foreground tabular-nums">
                                      <span className="text-emerald-600 dark:text-emerald-400">
                                        {obtained}
                                      </span>
                                      <span className="text-muted-foreground">/{maxMarks}</span>
                                    </p>
                                    <p className="text-xs font-semibold text-emerald-700 tabular-nums dark:text-emerald-400">
                                      Graded · {pct}%
                                    </p>
                                  </>
                                )
                              ) : (
                                <>
                                  <p className="font-mono text-base font-bold text-muted-foreground tabular-nums">
                                    — / {maxMarks}
                                  </p>
                                  <p className="text-xs font-medium text-amber-600 dark:text-amber-400">
                                    Marks Pending
                                  </p>
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        {sub?.remarks && (
                          <div className="mt-3 border-t border-border/40 pt-3 text-xs">
                            <span className="font-semibold text-foreground">Usthad Remarks: </span>
                            <span
                              dir={remarksLang.dir}
                              lang={remarksLang.lang}
                              className={cn(
                                'text-muted-foreground',
                                remarksLang.fontClass,
                                remarksLang.alignClass,
                              )}
                            >
                              {renderMultilingualInline(sub.remarks, remarksLang.isRtl)}
                            </span>
                          </div>
                        )}

                        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3 border-t border-border/40 pt-3">
                          {isPaperAvailable && hasQuestions ? (
                            <>
                              <p className="text-xs text-muted-foreground">
                                Exam completed · Vector A4 question paper is available for revision.
                              </p>
                              <Button
                                type="button"
                                size="sm"
                                disabled={downloadingPaperTestId === test.id}
                                onClick={() => void handleDownloadStudentQuestionPaper(test)}
                                className="min-h-[40px] shrink-0 whitespace-nowrap rounded-full bg-[#0095F6] px-4 text-xs font-semibold text-white hover:bg-[#0077CC]"
                              >
                                <Download className="mr-1.5 size-3.5" aria-hidden="true" />
                                {downloadingPaperTestId === test.id
                                  ? 'Preparing PDF...'
                                  : 'Download Question Paper PDF'}
                              </Button>
                            </>
                          ) : (
                            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                              <Lock className="size-3.5 shrink-0" aria-hidden="true" />
                              <span>
                                Question Paper PDF will be available after the exam is completed.
                              </span>
                            </p>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </>
            )}
          </div>
        )}

        {/* TAB 2: HOLIDAY ACADEMIC & SSF DA'WA / ZIYARAT LOG */}
        {activeTab === 'holiday' && (
          <div className="mt-5 grid gap-6 lg:grid-cols-12">
            <form
              onSubmit={handleUploadHolidayActivity}
              className="space-y-4 rounded-2xl bg-muted/40 p-4 sm:p-5 lg:col-span-5"
            >
              <div>
                <h4 className="font-display text-base font-bold text-foreground">
                  Upload Holiday Academic / SSF Da&apos;wa / Ziyarat Activity
                </h4>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Record your holiday Kitab study, SSF Da&apos;wa work, or Maqbara Ziyarat visits for your Class Usthad to inspect and verify.
                </p>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs">Activity Category</Label>
                <ThemeSelect
                  value={holidayCategory}
                  onChange={(e) => setHolidayCategory(e.target.value)}
                  aria-label="Select Holiday Activity Category"
                >
                  {HOLIDAY_ACTIVITY_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </ThemeSelect>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="holiday-title" className="text-xs">
                  Activity Title / Kitab / Maqbara Name
                </Label>
                <Input
                  id="holiday-title"
                  value={holidayTitle}
                  onChange={(e) => setHolidayTitle(e.target.value)}
                  placeholder="e.g., SSF Unit Da'wa Circle & Mamburam Maqbara Ziyarat"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="holiday-date" className="text-xs">
                  Date of Activity
                </Label>
                <Input
                  id="holiday-date"
                  value={holidayDate}
                  onChange={(e) => setHolidayDate(e.target.value)}
                  placeholder="e.g., 15 Nov 2026"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="holiday-desc" className="text-xs">
                  Detailed Summary & Reflection
                </Label>
                <textarea
                  id="holiday-desc"
                  rows={4}
                  value={holidayDescription}
                  onChange={(e) => setHolidayDescription(e.target.value)}
                  placeholder="Describe the chapters studied, SSF Da'wa activities conducted, or Ziyarat performed..."
                  required
                  className="w-full rounded-2xl border-0 bg-popover px-3.5 py-2.5 text-xs text-foreground outline-none"
                />
              </div>

              <div className="space-y-2">
                <Label className="text-xs">Optional Photo Proof (Notes / Event / Ziyarat)</Label>
                <input
                  ref={photoInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleHolidayPhotoChange}
                  className="hidden"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={isUploadingPhoto}
                    onClick={() => photoInputRef.current?.click()}
                    className="rounded-full text-xs"
                  >
                    <Camera className="mr-1.5 size-3.5" aria-hidden="true" />
                    {isUploadingPhoto
                      ? 'Compressing Photo...'
                      : holidayPhotoUrl
                        ? 'Change Photo Proof'
                        : 'Attach Photo Proof'}
                  </Button>
                  {holidayPhotoUrl && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setHolidayPhotoUrl('')}
                      className="rounded-full text-xs text-red-500"
                    >
                      Remove Photo
                    </Button>
                  )}
                </div>
                {holidayPhotoUrl && (
                  <div className="overflow-hidden rounded-2xl bg-card">
                    <img
                      src={holidayPhotoUrl}
                      alt="Uploaded activity proof"
                      className="max-h-44 w-full object-cover"
                    />
                  </div>
                )}
              </div>

              <Button
                type="submit"
                disabled={isSavingHoliday}
                className="w-full rounded-full bg-[#0095F6] font-semibold text-white hover:bg-[#0077CC]"
              >
                <Upload className="mr-2 size-4" aria-hidden="true" />
                {isSavingHoliday ? 'Uploading Activity...' : 'Submit Activity to Class Usthad'}
              </Button>
            </form>

            <div className="space-y-3 lg:col-span-7">
              <h4 className="font-display text-base font-bold text-foreground">
                My Submitted Holiday & SSF Da&apos;wa Logs ({myHolidayLogs.length})
              </h4>

              {myHolidayLogs.length === 0 ? (
                <div className="rounded-2xl bg-muted/40 p-6 text-center text-xs text-muted-foreground">
                  You have not uploaded any holiday Academic, SSF Da&apos;wa, or Ziyarat logs yet.
                </div>
              ) : (
                <div className="space-y-3">
                  {myHolidayLogs.map((log) => (
                    <div
                      key={log.id}
                      className="rounded-2xl bg-muted/40 p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-medium text-muted-foreground tabular-nums">
                          {log.subjectOrCategory} · {log.dateString}
                        </p>
                        <span
                          className={cn(
                            'text-xs font-bold',
                            log.status === 'verified'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-amber-700 dark:text-amber-400',
                          )}
                        >
                          {log.status === 'verified'
                            ? '✓ Verified by Class Usthad'
                            : '⏳ Pending Usthad Review'}
                        </span>
                      </div>
                      <h5 className="mt-1 font-display text-base font-bold text-foreground">
                        {log.title}
                      </h5>
                      <p className="mt-1.5 whitespace-pre-line text-xs text-muted-foreground">
                        {log.description}
                      </p>

                      {log.photoUrl && (
                        <div className="mt-3 overflow-hidden rounded-2xl bg-card">
                          <img
                            src={log.photoUrl}
                            alt={log.title || 'Holiday proof'}
                            className="max-h-56 w-full object-cover"
                          />
                        </div>
                      )}

                      {log.remarks && (
                        <p className="mt-3 border-t border-border/40 pt-2.5 text-xs text-foreground">
                          <strong className="text-[#0077CC] dark:text-[#0095F6]">Usthad Note:</strong>{' '}
                          {log.remarks}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 3: ZADUL KHAIR (زاد الخير) VOLUNTARY HOUSEHOLD LEDGER & CLASS LEADER ENTRY */}
        {activeTab === 'zadul_khair' && (
          <div className="mt-5 space-y-5">
            {isClassLeader && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#0095F6]/10 px-4 py-3">
                <div className="flex items-center gap-2 text-xs text-foreground">
                  <Crown className="size-4 shrink-0 text-[#0077CC] dark:text-[#0095F6]" aria-hidden="true" />
                  <span>
                    <strong>Class Leader Access ({normClass}):</strong> Switch to Class Entry to record voluntary monthly Zadul Khair contributions directly for your class.
                  </span>
                </div>
                <div className="inline-flex rounded-full bg-card p-1">
                  <button
                    type="button"
                    onClick={() => setZkLeaderView('personal')}
                    className={cn(
                      'rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all active:scale-[0.98]',
                      zkLeaderView === 'personal'
                        ? 'bg-[#0095F6] text-white'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    My Contribution
                  </button>
                  <button
                    type="button"
                    onClick={() => setZkLeaderView('class')}
                    className={cn(
                      'rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all active:scale-[0.98]',
                      zkLeaderView === 'class'
                        ? 'bg-[#0095F6] text-white'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    Class Entry ({normClass})
                  </button>
                </div>
              </div>
            )}

            {isClassLeader && zkLeaderView === 'class' ? (
              <ClassZadulKhairManager
                className={normClass}
                selectedMonth={selectedMonth}
                onSelectMonth={setSelectedMonth}
                records={records}
                actorId={student.id}
                actorName={`${student.name} (Class Leader)`}
                actorRoleLabel="Class Leader"
                onNotify={setStatusBanner}
              />
            ) : (
              <>
                <div className="flex flex-col justify-between gap-4 rounded-2xl bg-muted/45 p-4 sm:flex-row sm:items-center sm:p-5">
                  <div>
                    <p className="text-xs font-semibold tracking-wider text-[#0077CC] uppercase dark:text-[#0095F6]">
                      Zadul Khair Receipt
                    </p>
                    <h4 className="mt-1 font-display text-lg font-bold text-foreground sm:text-xl">
                      {student.name} ({student.admissionNo})
                    </h4>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <MonthYearSelect
                      idPrefix="student-zk-period"
                      value={selectedMonth}
                      year={parseMonthId(selectedMonth).year}
                      onChange={(nextMonthId) => setSelectedMonth(nextMonthId)}
                      selectClassName="h-9 rounded-xl border border-input bg-background px-2.5 text-xs font-semibold text-foreground outline-none"
                    />
                    <Button
                      type="button"
                      size="sm"
                      disabled={pdfBusyId !== null}
                      onClick={() => handleExportMyZadulKhairPdf('download')}
                      className="rounded-full bg-[#0095F6] text-xs font-semibold text-white hover:bg-[#0077CC]"
                    >
                      <Download className="mr-1.5 size-3.5" aria-hidden="true" />
                      {pdfBusyId?.endsWith('_download') ? 'Preparing PDF...' : 'Download PDF'}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={pdfBusyId !== null}
                      onClick={() => handleExportMyZadulKhairPdf('jpg')}
                      className="rounded-full text-xs font-semibold"
                    >
                      <ImageIcon className="mr-1.5 size-3.5" aria-hidden="true" />
                      {pdfBusyId?.endsWith('_jpg') ? 'Saving JPG...' : 'Download JPG'}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={pdfBusyId !== null}
                      onClick={() => handleExportMyZadulKhairPdf('print')}
                      className="rounded-full text-xs"
                    >
                      <Printer className="mr-1.5 size-3.5" aria-hidden="true" />
                      Print
                    </Button>
                  </div>
                </div>

                {/* 3 Voluntary Contribution KPI Shapes: PREVIOUS / CURRENT MONTHLY / TOTAL */}
                <div className="grid gap-3.5 sm:grid-cols-3">
                  <div className="rounded-2xl bg-muted/45 p-4">
                    <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                      Previous Contribution
                    </p>
                    <p className="mt-1 font-display text-2xl font-bold text-foreground tabular-nums">
                      ₹{myZadulKhairSummary.previousContribution.toLocaleString('en-IN')}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Prior months before {myZadulKhairSummary.selectedMonthLabel}
                    </p>
                  </div>

                  <div
                    className={cn(
                      'rounded-2xl p-4',
                      myZadulKhairSummary.currentMonthlyContribution > 0
                        ? 'bg-emerald-500/12'
                        : 'bg-muted/45',
                    )}
                  >
                    <p
                      className={cn(
                        'text-[11px] font-semibold tracking-wider uppercase',
                        myZadulKhairSummary.currentMonthlyContribution > 0
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-muted-foreground',
                      )}
                    >
                      Current Monthly Contribution
                    </p>
                    <p
                      className={cn(
                        'mt-1 font-display text-2xl font-bold tabular-nums',
                        myZadulKhairSummary.currentMonthlyContribution > 0
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-foreground',
                      )}
                    >
                      ₹{myZadulKhairSummary.currentMonthlyContribution.toLocaleString('en-IN')}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {myZadulKhairSummary.selectedMonthLabel} ·{' '}
                      <strong>
                        {myZadulKhairSummary.currentMonthlyContribution > 0
                          ? 'Received'
                          : 'Not Recorded'}
                      </strong>
                      {currentMonthZadulKhair.dateString ? ` · ${currentMonthZadulKhair.dateString}` : ''}
                    </p>
                  </div>

                  <div className="rounded-2xl bg-[#0095F6]/10 p-4">
                    <p className="text-[11px] font-semibold tracking-wider text-[#0077CC] uppercase dark:text-[#0095F6]">
                      Total Contribution
                    </p>
                    <p className="mt-1 font-display text-2xl font-bold text-foreground tabular-nums">
                      ₹{myZadulKhairSummary.totalContribution.toLocaleString('en-IN')}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Previous + Current Total
                      {myZadulKhairSummary.currentMonthRecord?.actorName
                        ? ` · Recorded by ${myZadulKhairSummary.currentMonthRecord.actorName}`
                        : ''}
                    </p>
                  </div>
                </div>

                {/* Full Academic-Year Monthly Contribution Ledger Table */}
                <div className="overflow-x-auto rounded-2xl bg-muted/35">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-border/40 bg-muted/50 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                      <tr>
                        <th className="px-4 py-3">Month</th>
                        <th className="px-4 py-3">Receipt No.</th>
                        <th className="px-4 py-3">Date</th>
                        <th className="px-4 py-3">Contribution (₹)</th>
                        <th className="px-4 py-3">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/40 tabular-nums">
                      {myZadulKhairSummary.monthlyRows.map((row) => (
                        <tr
                          key={row.monthId}
                          onClick={() => setSelectedMonth(row.monthId)}
                          className={cn(
                            'cursor-pointer transition-colors hover:bg-muted/30',
                            row.isSelectedMonth && 'bg-[#0095F6]/10',
                          )}
                        >
                          <td className="px-4 py-3 font-semibold text-foreground">
                            {row.monthLabel}
                          </td>
                          <td className="px-4 py-3 font-mono text-muted-foreground">
                            {row.receiptNo}
                          </td>
                          <td className="px-4 py-3 text-muted-foreground">{row.dateString}</td>
                          <td className="px-4 py-3 font-mono font-bold text-foreground">
                            {row.isRecorded ? `₹${row.amount.toLocaleString('en-IN')}` : '—'}
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={cn(
                                'inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold',
                                row.isRecorded
                                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                                  : 'bg-muted text-muted-foreground',
                              )}
                            >
                              {row.statusLabel}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="border-t border-border/40 bg-emerald-500/10 font-semibold tabular-nums">
                      <tr>
                        <td className="px-4 py-3 text-foreground" colSpan={3}>
                          Total Contribution (2026–27)
                        </td>
                        <td className="px-4 py-3 font-mono font-bold text-emerald-700 dark:text-emerald-400">
                          ₹{myZadulKhairSummary.fullAcademicYearTotal.toLocaleString('en-IN')}
                        </td>
                        <td className="px-4 py-3 text-xs text-emerald-700 dark:text-emerald-400">
                          {myZadulKhairSummary.recordedMonthsCount}{' '}
                          {myZadulKhairSummary.recordedMonthsCount === 1 ? 'Month' : 'Months'} Recorded
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </>
            )}
          </div>
        )}

        {/* TAB 4: STRICTLY PRIVATE DISCIPLINE / CONDUCT ADVISORY FOR THIS STUDENT ONLY */}
        {activeTab === 'discipline' && (
          <div className="mt-5 space-y-4">
            <div className="flex items-center gap-2.5 rounded-2xl bg-muted/45 px-4 py-3 text-xs text-muted-foreground">
              <Lock className="size-4 shrink-0 text-[#0077CC] dark:text-[#0095F6]" aria-hidden="true" />
              <span>
                <strong>Confidentiality Guarantee:</strong> Notes in this section are strictly private between you ({student.name}) and your Class Usthad / Principal. No other student can view this record.
              </span>
            </div>

            {myDisciplineNotes.length === 0 ? (
              <div className="rounded-2xl bg-emerald-500/12 p-6 text-center">
                <CheckCircle2 className="mx-auto size-8 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <h4 className="mt-2 font-display text-base font-bold text-foreground">
                  Exemplary Institutional Conduct — No Disciplinary Notes
                </h4>
                <p className="mt-1 text-xs text-muted-foreground">
                  Alhamdulillah! No institutional discipline violations or warnings have been recorded for your profile.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {myDisciplineNotes.map((note) => (
                  <div
                    key={note.id}
                    className="rounded-2xl bg-amber-500/12 p-4 sm:p-5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-amber-800 uppercase tabular-nums dark:text-amber-300">
                        {note.status} Note · {note.dateString} · Logged by {note.actorName}
                      </p>
                      <span className="text-xs font-semibold text-muted-foreground">
                        {note.acknowledged ? '✓ Acknowledged by Student' : 'Action Required'}
                      </span>
                    </div>
                    <h5 className="mt-1.5 font-display text-base font-bold text-foreground">
                      {note.title}
                    </h5>
                    <p className="mt-1 text-xs text-foreground/90">{note.description}</p>
                    {note.remarks && (
                      <p className="mt-2 text-xs text-muted-foreground">
                        <strong className="text-foreground">Usthad Corrective Advice:</strong>{' '}
                        {note.remarks}
                      </p>
                    )}

                    {!note.acknowledged && (
                      <div className="mt-3 pt-2">
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => handleAcknowledgeDisciplineNote(note)}
                          className="rounded-full bg-[#0095F6] text-xs font-semibold text-white hover:bg-[#0077CC]"
                        >
                          <Check className="mr-1.5 size-3.5" aria-hidden="true" />
                          I Have Read & Acknowledged This Guidance
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </Panel>
    </section>
  )
}

export function UsthadAcademicHub({
  actorId,
  actorName,
  role,
  activeClassName,
  usthad,
}: {
  actorId: string
  actorName: string
  role: 'usthad' | 'principal'
  activeClassName: string
  usthad?: ClassUsthad
}) {
  const [records, setRecords] = useState<CampusAcademicRecord[]>([])
  const [activeTab, setActiveTab] = useState<UsthadHubTab>('syllabus')
  const [selectedMonth, setSelectedMonth] = useState<string>(getDefaultActiveAcademicMonthId)
  const [timetableSyncVersion, setTimetableSyncVersion] = useState(0)
  const [toastMessage, setToastMessage] = useState<string | null>(null)

  const resolvedUsthad = useMemo<ClassUsthad | undefined>(() => {
    void timetableSyncVersion
    if (usthad) return usthad
    return (
      OFFICIAL_CLASS_USTHADS.find((u) => u.id === actorId || u.name === actorName) ??
      CLASS_USTHADS.find((u) => u.id === actorId || u.name === actorName) ??
      OFFICIAL_CLASS_USTHADS.find((u) => doesUsthadMatchTeacherName(u, actorName))
    )
  }, [usthad, actorId, actorName, timetableSyncVersion])

  const normClass = normalizeClassName(activeClassName || 'BS 3')
  const classStudents = useMemo(() => {
    void timetableSyncVersion
    return students.filter((s) => normalizeClassName(s.className) === normClass)
  }, [normClass, timetableSyncVersion])

  useEffect(() => {
    setRecords(loadCampusAcademicRecords())
    const unsub = subscribeCampusAcademicRecords((updated) => {
      setRecords(updated)
    })
    const handleTimetableOrConfigUpdate = () => {
      setTimetableSyncVersion((v) => v + 1)
    }
    window.addEventListener('ics-academy-config-updated', handleTimetableOrConfigUpdate)
    window.addEventListener('storage', handleTimetableOrConfigUpdate)
    return () => {
      unsub()
      window.removeEventListener('ics-academy-config-updated', handleTimetableOrConfigUpdate)
      window.removeEventListener('storage', handleTimetableOrConfigUpdate)
    }
  }, [])

  // --- 0. Jamiathul Hind Monthly Syllabus & Kitab Page Tracker State ---
  const [usthadSyllabusEdits, setUsthadSyllabusEdits] = useState<
    Record<
      string,
      {
        chapter: string
        totalPages: number
        completedPages: number
        remarks: string
      }
    >
  >({})
  const [savingSyllabusId, setSavingSyllabusId] = useState<string | null>(null)

  const myTeachingSyllabusRows = useMemo(() => {
    void timetableSyncVersion
    return resolvedUsthad
      ? buildUsthadTeachingSyllabusRows(resolvedUsthad, selectedMonth, records)
      : []
  }, [resolvedUsthad, selectedMonth, records, timetableSyncVersion])

  const activeClassSyllabusRows = useMemo(() => {
    void timetableSyncVersion
    return buildClassSyllabusRows(normClass, selectedMonth, records)
  }, [normClass, selectedMonth, records, timetableSyncVersion])

  const canViewFullClassSyllabus = useMemo(
    () => canUsthadViewFullClassSyllabus({ role, usthad: resolvedUsthad, normClass }),
    [role, resolvedUsthad, normClass],
  )

  async function handleUsthadUpdateSyllabusPages(
    row: CampusAcademicRecord,
    allowFullEdit: boolean,
  ) {
    setSavingSyllabusId(row.id)
    try {
      const draft = usthadSyllabusEdits[row.id]
      const chapter = allowFullEdit
        ? (draft?.chapter ?? row.subjectOrCategory ?? '').trim() || 'Not recorded'
        : row.subjectOrCategory || 'Not recorded'
      const totalPages = allowFullEdit
        ? Math.max(0, Math.min(1000, Number(draft?.totalPages ?? row.totalMarks ?? 0)))
        : Math.max(0, Math.min(1000, Number(row.totalMarks ?? 0)))
      const completedPages = Math.max(
        0,
        Math.min(1000, Number(draft?.completedPages ?? row.obtainedMarks ?? 0)),
      )
      const remainingPages = Math.max(0, totalPages - completedPages)
      const remarks =
        (draft?.remarks ?? row.remarks ?? '').trim() ||
        `Updated by ${actorName}: ${completedPages}/${totalPages} pages completed (${remainingPages} pages remaining).`

      const matchedTeacher = findUsthadForTeacherName(row.studentName || '')
      const updatedRecord: CampusAcademicRecord = {
        ...row,
        studentId: matchedTeacher?.id || row.studentId,
        month: selectedMonth,
        subjectOrCategory: chapter,
        totalMarks: totalPages,
        obtainedMarks: completedPages,
        remarks,
        status: completedPages >= totalPages && totalPages > 0 ? 'verified' : 'active',
        actorId,
        actorName,
        dateString: formatTodayDateDisplay(),
        isDeleted: false,
        updatedAtMs: Date.now(),
      }

      await upsertCampusAcademicRecord(updatedRecord)

      setUsthadSyllabusEdits((prev) => {
        if (!(row.id in prev)) return prev
        const next = { ...prev }
        delete next[row.id]
        return next
      })

      publishCampusNotification({
        type: 'notice',
        title: `Syllabus Update · Class ${row.className}`,
        message: `${actorName} updated "${row.title}" (Class ${row.className}): ${completedPages}/${totalPages} pages completed (${remainingPages} remaining).`,
        targetClass: row.className,
        actorId,
        actorName,
        href: '#academic-hub',
      })

      setToastMessage(
        `Updated "${row.title}" (Class ${row.className}): ${completedPages}/${totalPages} pages completed.`,
      )
    } finally {
      setSavingSyllabusId(null)
    }
  }

  // --- 1. Monthly / Unit Test Vector A4 Question Paper Builder & Direct Class Mark Sheet ---
  const [showCreateTestForm, setShowCreateTestForm] = useState(false)
  const [editingTestId, setEditingTestId] = useState<string | null>(null)
  const [newTestTitle, setNewTestTitle] = useState('')
  const [newTestSubject, setNewTestSubject] = useState('')
  const [newTestDuration, setNewTestDuration] = useState('45 Minutes')
  const [newTestDirection, setNewTestDirection] = useState<PaperDirectionMode>('auto')
  const [newTestDescription, setNewTestDescription] = useState('')
  const [newTestQuestions, setNewTestQuestions] = useState<UnitTestQuestion[]>([
    {
      id: 'q1',
      type: 'objective',
      prompt: '',
      marks: 2,
    },
    {
      id: 'q2',
      type: 'objective',
      prompt: '',
      marks: 5,
    },
  ])
  const [selectedTestIdForGrading, setSelectedTestIdForGrading] = useState<string>('')
  const [showPaperPreview, setShowPaperPreview] = useState(false)
  const [exportingPaperMode, setExportingPaperMode] = useState<'download' | 'print' | null>(null)
  const [markSheetSearch, setMarkSheetSearch] = useState('')
  const [directMarksDraft, setDirectMarksDraft] = useState<
    Record<string, { marksStr: string; remarks: string; absent: boolean }>
  >({})
  const [savingStudentMarkId, setSavingStudentMarkId] = useState<string | null>(null)
  const [isBulkSavingMarks, setIsBulkSavingMarks] = useState(false)

  const classTests = useMemo(
    () =>
      records
        .filter(
          (r) =>
            r.recordKind === 'unit_test' &&
            !r.isDeleted &&
            normalizeClassName(r.className) === normClass,
        )
        .sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0)),
    [records, normClass],
  )

  useEffect(() => {
    if (classTests.length > 0 && !classTests.some((t) => t.id === selectedTestIdForGrading)) {
      setSelectedTestIdForGrading(classTests[0].id)
    } else if (classTests.length === 0 && selectedTestIdForGrading) {
      setSelectedTestIdForGrading('')
    }
  }, [classTests, selectedTestIdForGrading])

  const activeGradingTest = useMemo(
    () => classTests.find((t) => t.id === selectedTestIdForGrading) || classTests[0] || null,
    [classTests, selectedTestIdForGrading],
  )

  const submissionsByStudentForActiveTest = useMemo(() => {
    const map = new Map<string, CampusAcademicRecord>()
    if (!activeGradingTest) return map
    for (const r of records) {
      if (
        r.recordKind === 'test_submission' &&
        !r.isDeleted &&
        r.subjectOrCategory === activeGradingTest.id &&
        r.studentId
      ) {
        map.set(r.studentId, r)
      }
    }
    return map
  }, [records, activeGradingTest])

  // Clear local mark drafts whenever the selected test or class switches
  useEffect(() => {
    setDirectMarksDraft({})
    setMarkSheetSearch('')
  }, [activeGradingTest?.id, normClass])

  const filteredClassStudentsForMarks = useMemo(() => {
    const q = markSheetSearch.trim().toLowerCase()
    if (!q) return classStudents
    return classStudents.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.admissionNo.toLowerCase().includes(q),
    )
  }, [classStudents, markSheetSearch])

  const activeTestMarkSummary = useMemo(() => {
    if (!activeGradingTest) {
      return { gradedCount: 0, averagePercentage: 0, topScorer: null as { name: string; marks: number } | null }
    }
    const maxMarks = activeGradingTest.totalMarks || 20
    let gradedCount = 0
    let sumMarks = 0
    let topScorer: { name: string; marks: number } | null = null

    for (const stu of classStudents) {
      const sub = submissionsByStudentForActiveTest.get(stu.id)
      if (sub && sub.status === 'graded') {
        gradedCount += 1
        const m = Number(sub.obtainedMarks ?? 0)
        sumMarks += m
        if (!topScorer || m > topScorer.marks) {
          topScorer = { name: stu.name, marks: m }
        }
      }
    }

    const averagePercentage =
      gradedCount > 0 && maxMarks > 0
        ? Math.round((sumMarks / (gradedCount * maxMarks)) * 1000) / 10
        : 0

    return { gradedCount, averagePercentage, topScorer }
  }, [activeGradingTest, classStudents, submissionsByStudentForActiveTest])

  const liveBuilderTotalMarks = useMemo(
    () => newTestQuestions.reduce((acc, q) => acc + Math.max(1, Number(q.marks) || 1), 0),
    [newTestQuestions],
  )

  const liveBuilderEstimatedPages = useMemo(
    () =>
      estimateQuestionPaperPageCount(
        newTestQuestions,
        newTestDescription.trim().length > 0,
      ),
    [newTestQuestions, newTestDescription],
  )

  // --- 2. Holiday & SSF Da'wa Verification State ---
  const classHolidayLogs = useMemo(
    () =>
      records.filter(
        (r) =>
          r.recordKind === 'holiday_log' &&
          !r.isDeleted &&
          normalizeClassName(r.className) === normClass,
      ),
    [records, normClass],
  )
  const [holidayRemarksDraft, setHolidayRemarksDraft] = useState<Record<string, string>>({})

  // --- 3. Confidential Student Discipline State ---
  const [disciplineStudentId, setDisciplineStudentId] = useState<string>('')
  const [disciplineSeverity, setDisciplineSeverity] = useState<'advisory' | 'warning' | 'serious'>(
    'advisory',
  )
  const [disciplineTitle, setDisciplineTitle] = useState<string>('')
  const [disciplineDesc, setDisciplineDesc] = useState<string>('')
  const [disciplineAdvice, setDisciplineAdvice] = useState<string>('')

  useEffect(() => {
    if (classStudents.length > 0 && !classStudents.some((s) => s.id === disciplineStudentId)) {
      setDisciplineStudentId(classStudents[0].id)
    }
  }, [classStudents, disciplineStudentId])

  const classDisciplineNotes = useMemo(
    () =>
      records.filter(
        (r) =>
          r.recordKind === 'discipline_note' &&
          !r.isDeleted &&
          normalizeClassName(r.className) === normClass,
      ),
    [records, normClass],
  )

  // --- 4. Zadul Khair handled by shared voluntary ClassZadulKhairManager ---

  function resetQuestionPaperBuilder() {
    setEditingTestId(null)
    setNewTestTitle('')
    setNewTestSubject('')
    setNewTestDuration('45 Minutes')
    setNewTestDirection('auto')
    setNewTestDescription('')
    setNewTestQuestions([
      {
        id: `q1_${Date.now().toString().slice(-3)}`,
        type: 'objective',
        prompt: '',
        marks: 2,
      },
      {
        id: `q2_${Date.now().toString().slice(-3)}`,
        type: 'objective',
        prompt: '',
        marks: 5,
      },
    ])
  }

  function openEditQuestionPaper(test: CampusAcademicRecord) {
    setEditingTestId(test.id)
    setNewTestTitle(test.title || '')
    setNewTestSubject(test.subjectOrCategory || '')
    setNewTestDuration(test.answers?.duration || '45 Minutes')
    setNewTestDirection((test.answers?.paperDirection as PaperDirectionMode | undefined) || 'auto')
    setNewTestDescription(test.description || '')
    setNewTestQuestions(
      test.questions && test.questions.length > 0
        ? test.questions.map((q) => ({
            ...q,
            options: q.type === 'mcq' ? [...(q.options || ['', '', '', ''])] : undefined,
          }))
        : [{ id: 'q1', type: 'objective', prompt: '', marks: 5 }],
    )
    setShowCreateTestForm(true)
  }

  function addQuestionRow(type: UnitTestQuestionType) {
    setNewTestQuestions((prev) => [
      ...prev,
      {
        id: `q${prev.length + 1}_${Date.now().toString().slice(-3)}`,
        type,
        prompt: '',
        options: type === 'mcq' ? ['', '', '', ''] : undefined,
        correctOptionIndex: type === 'mcq' ? 0 : undefined,
        marks: type === 'mcq' ? 1 : 5,
      },
    ])
  }

  function moveQuestionRow(index: number, delta: -1 | 1) {
    setNewTestQuestions((prev) => {
      const target = index + delta
      if (target < 0 || target >= prev.length) return prev
      const next = [...prev]
      const [moved] = next.splice(index, 1)
      next.splice(target, 0, moved)
      return next
    })
  }

  async function handlePublishNewUnitTest(e: React.FormEvent) {
    e.preventDefault()
    if (!newTestTitle.trim() || newTestQuestions.length === 0) return

    const validQuestions: UnitTestQuestion[] = newTestQuestions
      .filter((q) => q.prompt.trim().length > 0)
      .map((q) => ({
        ...q,
        prompt: q.prompt.trim(),
        marks: Math.max(1, Math.min(100, Math.round(Number(q.marks) || 1))),
        options:
          q.type === 'mcq'
            ? (q.options || ['', '', '', '']).map((o) => o.trim())
            : undefined,
        answerLines:
          q.type === 'objective' && typeof q.answerLines === 'number'
            ? Math.max(1, Math.min(24, Math.round(q.answerLines)))
            : undefined,
      }))

    if (validQuestions.length === 0) return

    const totalMarks = validQuestions.reduce((acc, q) => acc + q.marks, 0)
    const existingTest = editingTestId
      ? classTests.find((t) => t.id === editingTestId) || null
      : null
    const testId =
      existingTest?.id || `test_${normClass.replace(/\s+/g, '_').toLowerCase()}_${Date.now()}`

    const record: CampusAcademicRecord = {
      id: testId,
      campusId: 'ics-academy',
      recordKind: 'unit_test',
      className: normClass,
      month: existingTest?.month || selectedMonth,
      title: newTestTitle.trim(),
      subjectOrCategory: newTestSubject.trim() || 'Monthly Kitab Evaluation',
      description: newTestDescription.trim(),
      status: 'active',
      actorId,
      actorName,
      dateString: existingTest?.dateString || formatTodayDateDisplay(),
      totalMarks,
      acknowledged: existingTest?.acknowledged ?? false,
      answers: {
        ...(existingTest?.answers || {}),
        duration: newTestDuration.trim() || '45 Minutes',
        paperDirection: newTestDirection,
      },
      questions: validQuestions,
      isDeleted: false,
      updatedAtMs: Date.now(),
    }

    await upsertCampusAcademicRecord(record)

    setShowCreateTestForm(false)
    setEditingTestId(null)
    setSelectedTestIdForGrading(testId)
    resetQuestionPaperBuilder()
    setToastMessage(
      existingTest
        ? `Updated question paper "${record.title}" (${totalMarks} marks). Ready to download Vector A4 PDF.`
        : `Saved question paper "${record.title}" (${totalMarks} marks). Download or print the Vector A4 PDF below.`,
    )
  }

  async function handleExportQuestionPaper(
    test: CampusAcademicRecord,
    mode: 'download' | 'print',
  ) {
    if (!test.questions || test.questions.length === 0) {
      setToastMessage('Add at least one question before exporting the A4 PDF.')
      return
    }
    setExportingPaperMode(mode)
    try {
      await exportUnitTestQuestionPaperPdf({ test, mode })
      setToastMessage(
        mode === 'print'
          ? `Opened Vector A4 print dialog for "${test.title}".`
          : `Downloaded Vector A4 Question Paper PDF for "${test.title}".`,
      )
    } catch {
      setToastMessage('Could not generate the Vector A4 PDF. Please try again.')
    } finally {
      setExportingPaperMode(null)
    }
  }

  async function handleTogglePaperReleaseToStudents(test: CampusAcademicRecord) {
    const nextReleased = !Boolean(test.acknowledged)
    await upsertCampusAcademicRecord({
      ...test,
      acknowledged: nextReleased,
      updatedAtMs: Date.now(),
    })

    if (nextReleased) {
      publishCampusNotification({
        type: 'notice',
        title: `Question Paper PDF Available: ${test.title}`,
        message: `${actorName} shared the completed "${test.title}" question paper PDF for Class ${normClass}.`,
        targetClass: normClass,
        actorId,
        actorName,
        href: '#academic-hub',
      })
    }

    setToastMessage(
      nextReleased
        ? `Released "${test.title}" question paper PDF to Class ${normClass} students.`
        : `Hidden "${test.title}" question paper PDF from students (confidential before exam).`,
    )
  }

  async function handleDeleteUnitTest(test: CampusAcademicRecord) {
    await upsertCampusAcademicRecord({
      ...test,
      isDeleted: true,
      status: 'deleted',
      updatedAtMs: Date.now(),
    })
    setToastMessage(`Deleted "${test.title}" from Class ${normClass}.`)
  }

  async function handleSaveDirectStudentMark(
    stu: Student,
    options?: { silentToast?: boolean },
  ): Promise<boolean> {
    if (!activeGradingTest) return false
    const maxMarks = activeGradingTest.totalMarks || 20
    const existingSub = submissionsByStudentForActiveTest.get(stu.id)
    const draft = directMarksDraft[stu.id]

    const isAbsent = draft ? draft.absent : existingSub?.answers?.attendanceStatus === 'absent'
    const rawMarksStr =
      draft !== undefined
        ? draft.marksStr
        : existingSub?.status === 'graded'
          ? String(existingSub.obtainedMarks ?? '')
          : ''

    if (!isAbsent && rawMarksStr.trim() === '') {
      if (!options?.silentToast) {
        setToastMessage(`Enter marks (0–${maxMarks}) or mark Absent for ${stu.name}.`)
      }
      return false
    }

    const parsed = isAbsent ? 0 : Number(rawMarksStr)
    const clampedMarks = Number.isFinite(parsed)
      ? Math.max(0, Math.min(maxMarks, Math.round(parsed)))
      : 0
    const remarksText = (draft?.remarks ?? existingSub?.remarks ?? '').trim()

    setSavingStudentMarkId(stu.id)
    try {
      const record: CampusAcademicRecord = {
        id: existingSub?.id || `sub_${activeGradingTest.id}_${stu.id}`,
        campusId: 'ics-academy',
        recordKind: 'test_submission',
        className: normClass,
        studentId: stu.id,
        studentName: stu.name,
        admissionNo: stu.admissionNo,
        month: activeGradingTest.month || selectedMonth,
        title: activeGradingTest.title || 'Monthly Unit Test',
        subjectOrCategory: activeGradingTest.id,
        description: activeGradingTest.subjectOrCategory || 'Monthly Evaluation',
        remarks: remarksText || (isAbsent ? 'Absent for test.' : ''),
        status: 'graded',
        actorId,
        actorName,
        dateString: formatTodayDateDisplay(),
        totalMarks: maxMarks,
        obtainedMarks: clampedMarks,
        answers: {
          ...(existingSub?.answers || {}),
          attendanceStatus: isAbsent ? 'absent' : 'present',
        },
        acknowledged: false,
        isDeleted: false,
        updatedAtMs: Date.now(),
      }

      await upsertCampusAcademicRecord(record)

      publishCampusNotification({
        type: 'notice',
        title: `Test Marks Published: ${activeGradingTest.title}`,
        message: isAbsent
          ? `You were marked Absent for "${activeGradingTest.title}".`
          : `You scored ${clampedMarks}/${maxMarks} in "${activeGradingTest.title}".`,
        targetClass: normClass,
        targetStudentId: stu.id,
        actorId,
        actorName,
        href: '#academic-hub',
      })

      setDirectMarksDraft((prev) => {
        const next = { ...prev }
        delete next[stu.id]
        return next
      })

      if (!options?.silentToast) {
        setToastMessage(
          isAbsent
            ? `Marked ${stu.name} as Absent. Star of the Month updated.`
            : `Saved ${clampedMarks}/${maxMarks} for ${stu.name}. Star of the Month updated!`,
        )
      }
      return true
    } finally {
      setSavingStudentMarkId(null)
    }
  }

  async function handleSaveAllUnsavedMarks() {
    if (!activeGradingTest) return
    const dirtyStudentIds = Object.keys(directMarksDraft)
    if (dirtyStudentIds.length === 0) return

    setIsBulkSavingMarks(true)
    let savedCount = 0
    try {
      for (const stuId of dirtyStudentIds) {
        const stu = classStudents.find((s) => s.id === stuId)
        if (!stu) continue
        const ok = await handleSaveDirectStudentMark(stu, { silentToast: true })
        if (ok) savedCount += 1
      }
      if (savedCount > 0) {
        setToastMessage(
          `Saved marks for ${savedCount} student${savedCount === 1 ? '' : 's'} to Firebase. Star of the Month updated!`,
        )
      }
    } finally {
      setIsBulkSavingMarks(false)
    }
  }

  async function handleVerifyHolidayLog(log: CampusAcademicRecord) {
    const remark =
      (holidayRemarksDraft[log.id] ?? log.remarks ?? '').trim() ||
      `Verified and appreciated by ${actorName}. Barakallahu Feekum.`
    await upsertCampusAcademicRecord({
      ...log,
      status: 'verified',
      remarks: remark,
      actorId,
      updatedAtMs: Date.now(),
    })

    if (log.studentId) {
      publishCampusNotification({
        type: 'notice',
        title: `Holiday / SSF Da'wa Activity Verified`,
        message: `${actorName} verified your activity "${log.title}": ${remark}`,
        targetClass: normClass,
        targetStudentId: log.studentId,
        actorId,
        actorName,
        href: '#academic-hub',
      })
    }

    setToastMessage(`Verified holiday activity for ${log.studentName}.`)
  }

  async function handleCreateDisciplineNote(e: React.FormEvent) {
    e.preventDefault()
    const targetStu = classStudents.find((s) => s.id === disciplineStudentId)
    if (!targetStu || !disciplineTitle.trim() || !disciplineDesc.trim()) return

    const noteRecord: CampusAcademicRecord = {
      id: `disc_${targetStu.id}_${Date.now()}`,
      campusId: 'ics-academy',
      recordKind: 'discipline_note',
      className: normClass,
      studentId: targetStu.id,
      studentName: targetStu.name,
      admissionNo: targetStu.admissionNo,
      month: selectedMonth,
      title: disciplineTitle.trim(),
      description: disciplineDesc.trim(),
      remarks: disciplineAdvice.trim() || undefined,
      status: disciplineSeverity,
      actorId,
      actorName,
      dateString: formatTodayDateDisplay(),
      acknowledged: false,
      isDeleted: false,
      updatedAtMs: Date.now(),
    }

    await upsertCampusAcademicRecord(noteRecord)

    publishCampusNotification({
      type: 'notice',
      title: `Private Advisory from ${actorName}`,
      message: `A confidential conduct advisory "${noteRecord.title}" has been recorded for your profile.`,
      targetClass: normClass,
      targetStudentId: targetStu.id,
      actorId,
      actorName,
      href: '#academic-hub',
    })

    setDisciplineTitle('')
    setDisciplineDesc('')
    setDisciplineAdvice('')
    setToastMessage(
      `Recorded private conduct note for ${targetStu.name} (visible only to ${targetStu.name} & staff).`,
    )
  }

  async function handleDeleteDisciplineNote(note: CampusAcademicRecord) {
    await upsertCampusAcademicRecord({
      ...note,
      status: 'deleted',
      isDeleted: true,
      actorId,
      updatedAtMs: Date.now(),
    })
    setToastMessage(`Removed discipline note for ${note.studentName}.`)
  }

  // Zadul Khair save & PDF export actions are encapsulated in ClassZadulKhairManager.

  return (
    <section id="academic-hub" className="scroll-mt-24 space-y-6">
      {/* 1. Automatic Star of the Month Banner for this Class */}
      <StarOfTheMonthSpotlight
        className={normClass}
        monthId={selectedMonth}
        records={records}
        onSelectMonth={setSelectedMonth}
      />

      {/* 2. Usthad / Principal Control Hub */}
      <Panel
        id="usthad-academic-hub-panel"
        title={`Class ${normClass} Hub`}
        eyebrow={`${actorName} · ${role === 'principal' ? 'Principal' : 'Usthad'}`}
        icon={Trophy}
      >
        <div className="flex flex-wrap items-center gap-2 border-b border-border/40 pb-4">
          <button
            type="button"
            onClick={() => setActiveTab('syllabus')}
            className={cn(
              'flex items-center gap-2 rounded-full px-3.5 py-2 text-xs font-semibold transition-all active:scale-[0.98]',
              activeTab === 'syllabus'
                ? 'bg-[#0095F6] text-white'
                : 'bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground',
            )}
          >
            <BookOpen className="size-3.5" aria-hidden="true" />
            <span>
              Syllabus ({myTeachingSyllabusRows.length || activeClassSyllabusRows.length})
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('tests')}
            className={cn(
              'flex items-center gap-2 rounded-full px-3.5 py-2 text-xs font-semibold transition-all active:scale-[0.98]',
              activeTab === 'tests'
                ? 'bg-[#0095F6] text-white'
                : 'bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground',
            )}
          >
            <ClipboardCheck className="size-3.5" aria-hidden="true" />
            <span>Unit Tests ({classTests.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('holiday')}
            className={cn(
              'flex items-center gap-2 rounded-full px-3.5 py-2 text-xs font-semibold transition-all active:scale-[0.98]',
              activeTab === 'holiday'
                ? 'bg-[#0095F6] text-white'
                : 'bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground',
            )}
          >
            <Sparkles className="size-3.5" aria-hidden="true" />
            <span>Da&apos;wa Logs ({classHolidayLogs.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('discipline')}
            className={cn(
              'flex items-center gap-2 rounded-full px-3.5 py-2 text-xs font-semibold transition-all active:scale-[0.98]',
              activeTab === 'discipline'
                ? 'bg-[#0095F6] text-white'
                : 'bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground',
            )}
          >
            <ShieldAlert className="size-3.5" aria-hidden="true" />
            <span>Conduct ({classDisciplineNotes.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('zadul_khair')}
            className={cn(
              'flex items-center gap-2 rounded-full px-3.5 py-2 text-xs font-semibold transition-all active:scale-[0.98]',
              activeTab === 'zadul_khair'
                ? 'bg-[#0095F6] text-white'
                : 'bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground',
            )}
          >
            <HeartHandshake className="size-3.5" aria-hidden="true" />
            <span>Zadul Khair</span>
          </button>
        </div>

        {toastMessage && (
          <div className="mt-4 flex items-center justify-between gap-3 rounded-2xl bg-emerald-500/12 px-4 py-3 text-xs font-medium text-foreground">
            <span>{toastMessage}</span>
            <button
              type="button"
              onClick={() => setToastMessage(null)}
              className="text-xs font-bold text-muted-foreground hover:text-foreground"
            >
              Close
            </button>
          </div>
        )}

        {/* USTHAD TAB 0: MONTHLY SYLLABUS & MY TEACHING SUBJECTS */}
        {activeTab === 'syllabus' && (
          <div className="mt-5 space-y-6">
            {/* Section A: My Teaching Subjects Across All Classes */}
            {myTeachingSyllabusRows.length > 0 && (
              <div className="space-y-4 rounded-2xl bg-[#0095F6]/10 p-4 sm:p-5">
                <div className="flex flex-col justify-between gap-3 border-b border-border/40 pb-3.5 sm:flex-row sm:items-center">
                  <div>
                    <p className="text-xs font-bold tracking-wider text-[#0077CC] uppercase dark:text-[#0095F6]">
                      My Subjects
                    </p>
                    <h4 className="mt-1 font-display text-base font-bold text-foreground sm:text-lg">
                      Monthly Syllabus ({myTeachingSyllabusRows.length})
                    </h4>
                  </div>

                  <MonthYearSelect
                    idPrefix="usthad-syllabus-period"
                    value={selectedMonth}
                    year={parseMonthId(selectedMonth).year}
                    onChange={(nextMonthId) => setSelectedMonth(nextMonthId)}
                    selectClassName="h-9 rounded-xl border border-input bg-background px-2.5 text-xs font-semibold text-foreground outline-none"
                  />
                </div>

                <div className="grid gap-3.5 md:grid-cols-2">
                  {myTeachingSyllabusRows.map((row) => {
                    const parsedRange = extractSyllabusChapterRange(row)
                    const draft = usthadSyllabusEdits[row.id]
                    const totalPagesVal = Number(draft?.totalPages ?? row.totalMarks ?? 0)
                    const completedPagesVal = Number(
                      draft?.completedPages ?? row.obtainedMarks ?? 0,
                    )
                    const remainingPagesVal = Math.max(0, totalPagesVal - completedPagesVal)
                    const progressPct =
                      totalPagesVal > 0
                        ? Math.min(100, Math.round((completedPagesVal / totalPagesVal) * 100))
                        : 0

                    const fromRtl = getSyllabusFieldRtlProps(parsedRange.fromChapter)
                    const toRtl = getSyllabusFieldRtlProps(parsedRange.toChapter)
                    const titleRtl = getSyllabusFieldRtlProps(row.title)

                    return (
                      <div
                        key={row.id}
                        className="flex flex-col justify-between rounded-2xl bg-card p-4"
                      >
                        <div>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#0095F6]/12 px-2.5 py-0.5 font-mono text-xs font-bold text-[#0077CC] dark:text-[#0095F6]">
                              Class {row.className} · {row.admissionNo}
                            </span>
                            <span className="font-mono text-xs font-bold text-emerald-600 tabular-nums dark:text-emerald-400">
                              {progressPct}% Done
                            </span>
                          </div>

                          <h5
                            dir={titleRtl.dir}
                            lang={titleRtl.lang}
                            className={cn(
                              'mt-2 text-base font-bold text-foreground',
                              titleRtl.isRtl ? 'font-arabic text-right' : 'font-display',
                            )}
                          >
                            {row.title}
                          </h5>

                          <div className="mt-2 grid gap-2 rounded-xl bg-muted/45 p-2.5 sm:grid-cols-2">
                            <div className="min-w-0">
                              <div className="flex items-center justify-between gap-1.5">
                                <span className="text-[10px] font-bold tracking-wider text-[#0077CC] uppercase dark:text-[#0095F6]">
                                  Reached
                                </span>
                                <span dir="rtl" lang="ar" className="font-arabic text-[11px] font-bold text-[#0077CC] dark:text-[#38BDF8]">
                                  أين وصلنا
                                </span>
                              </div>
                              <p
                                dir={parsedRange.fromChapter ? fromRtl.dir : 'rtl'}
                                lang={parsedRange.fromChapter ? fromRtl.lang : 'ar'}
                                className={cn(
                                  'mt-0.5 break-words font-semibold text-foreground',
                                  parsedRange.fromChapter ? fromRtl.displayClass : 'font-arabic text-right text-xs text-muted-foreground',
                                )}
                              >
                                {parsedRange.fromChapter
                                  ? renderMultilingualInline(parsedRange.fromChapter, fromRtl.isRtl)
                                  : 'لم يُسجّل بعد'}
                              </p>
                            </div>
                            <div className="min-w-0 border-t border-border/40 pt-1.5 sm:border-t-0 sm:border-l sm:pl-2.5 sm:pt-0">
                              <div className="flex items-center justify-between gap-1.5">
                                <span className="text-[10px] font-bold tracking-wider text-emerald-700 uppercase dark:text-emerald-400">
                                  Target
                                </span>
                                <span dir="rtl" lang="ar" className="font-arabic text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                                  أين يجب أن نصل
                                </span>
                              </div>
                              <p
                                dir={parsedRange.toChapter ? toRtl.dir : 'rtl'}
                                lang={parsedRange.toChapter ? toRtl.lang : 'ar'}
                                className={cn(
                                  'mt-0.5 break-words font-semibold text-foreground',
                                  parsedRange.toChapter ? toRtl.displayClass : 'font-arabic text-right text-xs text-muted-foreground',
                                )}
                              >
                                {parsedRange.toChapter
                                  ? renderMultilingualInline(parsedRange.toChapter, toRtl.isRtl)
                                  : 'لم يُسجّل بعد'}
                              </p>
                            </div>
                          </div>
                          {row.remarks && row.remarks !== 'Monthly syllabus tracking active.' ? (
                            <p
                              dir={getSyllabusFieldRtlProps(row.remarks).dir}
                              lang={getSyllabusFieldRtlProps(row.remarks).lang}
                              className={cn(
                                'mt-1.5 rounded-lg bg-muted/35 px-2.5 py-1.5 text-[11px] text-muted-foreground',
                                getSyllabusFieldRtlProps(row.remarks).isRtl && 'font-arabic text-right text-xs',
                              )}
                            >
                              {row.remarks}
                            </p>
                          ) : null}

                          <div className="mt-3 grid grid-cols-3 gap-2 text-center text-xs tabular-nums">
                            <div className="rounded-xl bg-muted/45 p-2">
                              <span className="block text-[10px] text-muted-foreground">
                                Target
                              </span>
                              <strong className="font-mono text-sm text-foreground">
                                {totalPagesVal}p
                              </strong>
                            </div>
                            <div className="rounded-xl bg-emerald-500/12 p-2">
                              <span className="block text-[10px] text-emerald-700 dark:text-emerald-400">
                                Done
                              </span>
                              <strong className="font-mono text-sm text-emerald-700 dark:text-emerald-400">
                                {completedPagesVal}p
                              </strong>
                            </div>
                            <div className="rounded-xl bg-amber-500/12 p-2">
                              <span className="block text-[10px] text-amber-800 dark:text-amber-300">
                                Left
                              </span>
                              <strong className="font-mono text-sm text-amber-700 dark:text-amber-300">
                                {remainingPagesVal}p
                              </strong>
                            </div>
                          </div>
                        </div>

                        <div className="mt-3.5 flex items-end gap-2 border-t border-border/40 pt-3">
                          <div className="flex-1 space-y-1">
                            <Label className="text-[11px] font-semibold text-foreground">
                              Completed Pages
                            </Label>
                            <Input
                              type="number"
                              min={0}
                              max={1000}
                              value={completedPagesVal}
                              onChange={(e) =>
                                setUsthadSyllabusEdits((prev) => ({
                                  ...prev,
                                  [row.id]: {
                                    chapter: row.subjectOrCategory || '',
                                    totalPages: totalPagesVal,
                                    completedPages: Math.max(0, Number(e.target.value) || 0),
                                    remarks: draft?.remarks ?? row.remarks ?? '',
                                  },
                                }))
                              }
                              className="h-9 font-mono text-xs font-bold tabular-nums"
                            />
                          </div>
                          <Button
                            type="button"
                            size="sm"
                            disabled={savingSyllabusId === row.id}
                            onClick={() =>
                              handleUsthadUpdateSyllabusPages(row, role === 'principal')
                            }
                            className="h-9 rounded-full bg-[#0095F6] px-4 text-xs font-semibold text-white hover:bg-[#0077CC]"
                          >
                            <Check className="mr-1.5 size-3.5" aria-hidden="true" />
                            {savingSyllabusId === row.id ? 'Saving...' : 'Save'}
                          </Button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            {/* Section B: Full Class Syllabus Table — Strictly for Assigned Class Usthad, Principal, or Staff Secretary */}
            {canViewFullClassSyllabus ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="font-display text-base font-bold text-foreground">
                      Class {normClass} — All Usthads&apos; Subjects ({`${buildMonthMetaForId(selectedMonth).shortMonth} ${buildMonthMetaForId(selectedMonth).year}`})
                    </h4>
                    <p className="text-xs text-muted-foreground">
                      {role === 'principal'
                        ? `Full syllabus overview across all Usthads in Class ${normClass}.`
                        : `Class Usthad View: review all subjects taught by every Usthad in Class ${normClass}. Your own teaching subjects are highlighted.`}
                    </p>
                  </div>
                  {myTeachingSyllabusRows.length === 0 && (
                    <MonthYearSelect
                      idPrefix="usthad-class-syllabus-period"
                      value={selectedMonth}
                      year={parseMonthId(selectedMonth).year}
                      onChange={(nextMonthId) => setSelectedMonth(nextMonthId)}
                      selectClassName="h-9 rounded-xl border border-input bg-background px-2.5 text-xs font-semibold text-foreground outline-none"
                    />
                  )}
                </div>

                <div className="overflow-x-auto rounded-2xl bg-muted/35">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-border/40 bg-muted/50 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                      <tr>
                        <th className="px-3.5 py-3">Kitab</th>
                        <th className="px-3.5 py-3">Usthad</th>
                        <th className="px-3.5 py-3">أين وصلنا / أين يجب أن نصل</th>
                        <th className="px-3.5 py-3">Target</th>
                        <th className="px-3.5 py-3">Done</th>
                        <th className="px-3.5 py-3">Left</th>
                        <th className="px-3.5 py-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/40 tabular-nums">
                      {activeClassSyllabusRows.map((row) => {
                        const parsedRange = extractSyllabusChapterRange(row)
                        const fromRtl = getSyllabusFieldRtlProps(parsedRange.fromChapter)
                        const toRtl = getSyllabusFieldRtlProps(parsedRange.toChapter)
                        const titleRtl = getSyllabusFieldRtlProps(row.title)
                        const isMyOwnSubject =
                          row.studentId === actorId ||
                          (resolvedUsthad
                            ? row.studentId === resolvedUsthad.id ||
                              doesUsthadMatchTeacherName(resolvedUsthad, row.studentName || '')
                            : false)
                        const canEditThisSubject = role === 'principal' || isMyOwnSubject
                        const draft = usthadSyllabusEdits[row.id]
                        const totalVal = Number(draft?.totalPages ?? row.totalMarks ?? 0)
                        const completedVal = Number(draft?.completedPages ?? row.obtainedMarks ?? 0)
                        const remainingVal = Math.max(0, totalVal - completedVal)

                        return (
                          <tr
                            key={row.id}
                            className={cn(
                              'hover:bg-muted/30',
                              isMyOwnSubject && 'bg-[#0095F6]/5',
                            )}
                          >
                            <td className="px-3.5 py-3">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono text-[11px] font-bold text-[#0077CC] dark:text-[#0095F6]">
                                  {row.admissionNo}
                                </span>
                                {isMyOwnSubject && (
                                  <span className="rounded-full bg-[#0095F6]/15 px-2 py-0.5 text-[10px] font-bold text-[#0077CC] dark:text-[#38BDF8]">
                                    My Subject
                                  </span>
                                )}
                                {row.answers?.jamiaImported === 'true' && (
                                  <span className="rounded-full bg-emerald-500/12 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                                    Jamia
                                  </span>
                                )}
                              </div>
                              <p
                                dir={titleRtl.dir}
                                lang={titleRtl.lang}
                                className={cn(
                                  'font-semibold text-foreground',
                                  titleRtl.isRtl && 'font-arabic text-right text-sm',
                                )}
                              >
                                {row.title}
                              </p>
                            </td>
                            <td className="px-3.5 py-3 font-medium text-foreground">
                              {row.studentName}
                            </td>
                            <td className="px-3.5 py-3 text-foreground">
                              <div className="space-y-1.5 text-xs">
                                <div>
                                  <span dir="rtl" lang="ar" className="font-arabic block text-right text-[11px] font-bold text-[#0077CC] dark:text-[#38BDF8]">
                                    أين وصلنا
                                  </span>
                                  <p
                                    dir={parsedRange.fromChapter ? fromRtl.dir : 'rtl'}
                                    lang={parsedRange.fromChapter ? fromRtl.lang : 'ar'}
                                    className={cn(
                                      'font-medium text-foreground',
                                      parsedRange.fromChapter ? fromRtl.displayClass : 'font-arabic text-right text-muted-foreground',
                                    )}
                                  >
                                    {parsedRange.fromChapter
                                      ? renderMultilingualInline(parsedRange.fromChapter, fromRtl.isRtl)
                                      : 'لم يُسجّل بعد'}
                                  </p>
                                </div>
                                <div>
                                  <span dir="rtl" lang="ar" className="font-arabic block text-right text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                                    أين يجب أن نصل
                                  </span>
                                  <p
                                    dir={parsedRange.toChapter ? toRtl.dir : 'rtl'}
                                    lang={parsedRange.toChapter ? toRtl.lang : 'ar'}
                                    className={cn(
                                      'font-medium text-foreground',
                                      parsedRange.toChapter ? toRtl.displayClass : 'font-arabic text-right text-muted-foreground',
                                    )}
                                  >
                                    {parsedRange.toChapter
                                      ? renderMultilingualInline(parsedRange.toChapter, toRtl.isRtl)
                                      : 'لم يُسجّل بعد'}
                                  </p>
                                </div>
                              </div>
                            </td>
                            <td className="px-3.5 py-3 font-mono font-bold text-foreground">
                              {totalVal}p
                            </td>
                            <td className="px-3.5 py-3">
                              {canEditThisSubject ? (
                                <Input
                                  type="number"
                                  min={0}
                                  max={1000}
                                  value={completedVal}
                                  onChange={(e) =>
                                    setUsthadSyllabusEdits((prev) => ({
                                      ...prev,
                                      [row.id]: {
                                        chapter: row.subjectOrCategory || '',
                                        totalPages: totalVal,
                                        completedPages: Math.max(0, Number(e.target.value) || 0),
                                        remarks: draft?.remarks ?? row.remarks ?? '',
                                      },
                                    }))
                                  }
                                  className="h-8 w-24 font-mono text-xs font-bold tabular-nums"
                                />
                              ) : (
                                <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                                  {completedVal}p
                                </span>
                              )}
                            </td>
                            <td className="px-3.5 py-3 font-mono font-bold text-amber-700 dark:text-amber-300">
                              {remainingVal}p
                            </td>
                            <td className="px-3.5 py-3 text-right">
                              {canEditThisSubject ? (
                                <Button
                                  type="button"
                                  size="sm"
                                  disabled={savingSyllabusId === row.id}
                                  onClick={() =>
                                    handleUsthadUpdateSyllabusPages(row, role === 'principal')
                                  }
                                  className="h-8 rounded-full bg-[#0095F6] px-3.5 text-xs font-semibold text-white hover:bg-[#0077CC]"
                                >
                                  Save
                                </Button>
                              ) : (
                                <span className="text-[11px] text-muted-foreground">View Only</span>
                              )}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : myTeachingSyllabusRows.length === 0 ? (
              <div className="rounded-2xl border border-border/50 bg-muted/25 p-5 text-center">
                <p className="text-sm font-semibold text-foreground">
                  No teaching subjects assigned for {`${buildMonthMetaForId(selectedMonth).shortMonth} ${buildMonthMetaForId(selectedMonth).year}`}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Select another month above or contact the Principal to verify your timetable subjects.
                </p>
                <div className="mt-3 flex justify-center">
                  <MonthYearSelect
                    idPrefix="usthad-empty-syllabus-period"
                    value={selectedMonth}
                    year={parseMonthId(selectedMonth).year}
                    onChange={(nextMonthId) => setSelectedMonth(nextMonthId)}
                    selectClassName="h-9 rounded-xl border border-input bg-background px-2.5 text-xs font-semibold text-foreground outline-none"
                  />
                </div>
              </div>
            ) : null}
          </div>
        )}

        {/* USTHAD TAB 1: VECTOR A4 QUESTION PAPER BUILDER & DIRECT CLASS MARK SHEET */}
        {activeTab === 'tests' && (
          <div className="mt-5 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h4 className="font-display text-base font-bold text-foreground">
                  Class {normClass} Unit Tests — Question Papers &amp; Marks
                </h4>
                <p className="text-xs text-muted-foreground">
                  Type questions in Arabic, Malayalam, or English to generate Vector A4 PDF papers with mark-scaled answer lines, and enter class marks to update Star of the Month.
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  if (showCreateTestForm) {
                    setShowCreateTestForm(false)
                    setEditingTestId(null)
                  } else {
                    resetQuestionPaperBuilder()
                    setShowCreateTestForm(true)
                  }
                }}
                className="min-h-[40px] shrink-0 whitespace-nowrap rounded-full bg-[#0095F6] px-4 text-xs font-semibold text-white hover:bg-[#0077CC]"
              >
                <Plus className="mr-1.5 size-4" aria-hidden="true" />
                {showCreateTestForm ? 'Close Paper Builder' : 'Create Question Paper'}
              </Button>
            </div>

            {showCreateTestForm && (
              <form
                onSubmit={handlePublishNewUnitTest}
                className="space-y-5 rounded-2xl bg-muted/45 p-4 sm:p-6"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/40 pb-3">
                  <div>
                    <h5 className="font-display text-base font-bold text-foreground">
                      {editingTestId
                        ? `Edit Question Paper · Class ${normClass}`
                        : `New Vector A4 Question Paper · Class ${normClass}`}
                    </h5>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      {newTestQuestions.length} Question{newTestQuestions.length === 1 ? '' : 's'} ·{' '}
                      {liveBuilderTotalMarks} Total Marks · Est. ~{liveBuilderEstimatedPages} A4 Page
                      {liveBuilderEstimatedPages === 1 ? '' : 's'}
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setShowCreateTestForm(false)
                      setEditingTestId(null)
                    }}
                    className="h-8 rounded-full px-3 text-xs text-muted-foreground"
                  >
                    <X className="mr-1 size-3.5" aria-hidden="true" />
                    Cancel
                  </Button>
                </div>

                {/* Paper Metadata */}
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label className="text-xs">Exam / Unit Test Title</Label>
                    <Input
                      dir={getMultilingualTextProps(newTestTitle).dir}
                      lang={getMultilingualTextProps(newTestTitle).lang}
                      value={newTestTitle}
                      onChange={(e) => setNewTestTitle(e.target.value)}
                      placeholder="e.g., الاختبار الشهري / Unit Test — I"
                      required
                      className={cn(
                        getMultilingualTextProps(newTestTitle).fontClass,
                        getMultilingualTextProps(newTestTitle).alignClass,
                      )}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Subject / Kitab</Label>
                    <Input
                      dir={getMultilingualTextProps(newTestSubject, newTestTitle).dir}
                      lang={getMultilingualTextProps(newTestSubject, newTestTitle).lang}
                      value={newTestSubject}
                      onChange={(e) => setNewTestSubject(e.target.value)}
                      placeholder="e.g., فتح المعين / Fath al-Mu'in"
                      required
                      className={cn(
                        getMultilingualTextProps(newTestSubject, newTestTitle).fontClass,
                        getMultilingualTextProps(newTestSubject, newTestTitle).alignClass,
                      )}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Time Allowed</Label>
                    <Input
                      value={newTestDuration}
                      onChange={(e) => setNewTestDuration(e.target.value)}
                      placeholder="e.g., 45 Minutes"
                      className="text-xs"
                    />
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs">PDF Language &amp; Alignment</Label>
                    <ThemeSelect
                      value={newTestDirection}
                      onChange={(e) => setNewTestDirection(e.target.value as PaperDirectionMode)}
                      aria-label="Select question paper language direction"
                    >
                      <option value="auto">Auto (Mixed Arabic / ML / EN)</option>
                      <option value="rtl">Arabic (RTL Right-to-Left)</option>
                      <option value="ltr">English / Malayalam (LTR)</option>
                    </ThemeSelect>
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label className="text-xs">General Instructions (Optional)</Label>
                    <Input
                      dir={getMultilingualTextProps(newTestDescription, newTestTitle).dir}
                      lang={getMultilingualTextProps(newTestDescription, newTestTitle).lang}
                      value={newTestDescription}
                      onChange={(e) => setNewTestDescription(e.target.value)}
                      placeholder="e.g., Answer all questions neatly in the space provided below each question."
                      className={cn(
                        getMultilingualTextProps(newTestDescription, newTestTitle).fontClass,
                        getMultilingualTextProps(newTestDescription, newTestTitle).alignClass,
                      )}
                    />
                  </div>
                </div>

                {/* Question Rows */}
                <div className="space-y-3.5">
                  {newTestQuestions.map((q, idx) => {
                    const qPromptLang = getMultilingualTextProps(q.prompt, newTestTitle)
                    const recommendedLines = getRecommendedAnswerLinesForMarks(q.marks)
                    const effectiveLines = resolveQuestionAnswerLines(q)
                    const isCustomLines =
                      q.type === 'objective' &&
                      typeof q.answerLines === 'number' &&
                      q.answerLines !== recommendedLines

                    return (
                      <div
                        key={q.id}
                        className="space-y-3 rounded-2xl bg-card p-4"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-xs">
                            <span className="font-mono font-bold text-[#0077CC] tabular-nums dark:text-[#0095F6]">
                              Q{idx + 1}
                            </span>
                            <span aria-hidden="true" className="text-muted-foreground">·</span>
                            <span className="font-medium text-muted-foreground">
                              {q.type === 'mcq' ? 'Multiple Choice (MCQ)' : 'Written (Answer Lines)'}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              disabled={idx === 0}
                              onClick={() => moveQuestionRow(idx, -1)}
                              className="size-8 p-0 text-muted-foreground"
                              aria-label={`Move question ${idx + 1} up`}
                            >
                              <ArrowUp className="size-3.5" aria-hidden="true" />
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              disabled={idx === newTestQuestions.length - 1}
                              onClick={() => moveQuestionRow(idx, 1)}
                              className="size-8 p-0 text-muted-foreground"
                              aria-label={`Move question ${idx + 1} down`}
                            >
                              <ArrowDown className="size-3.5" aria-hidden="true" />
                            </Button>
                            <Label className="ml-1 text-xs text-muted-foreground">Marks:</Label>
                            <Input
                              type="number"
                              min={1}
                              max={100}
                              value={q.marks}
                              onChange={(e) => {
                                const val = Math.max(1, Math.min(100, Number(e.target.value) || 1))
                                setNewTestQuestions((prev) =>
                                  prev.map((item, i) => (i === idx ? { ...item, marks: val } : item)),
                                )
                              }}
                              className="h-8 w-16 font-mono text-xs font-bold tabular-nums"
                            />
                            {newTestQuestions.length > 1 && (
                              <DeleteActionMenu
                                ariaLabel={`Options for Question ${idx + 1}`}
                                onConfirmDelete={() =>
                                  setNewTestQuestions((prev) => prev.filter((_, i) => i !== idx))
                                }
                              />
                            )}
                          </div>
                        </div>

                        <textarea
                          rows={2}
                          dir={qPromptLang.dir}
                          lang={qPromptLang.lang}
                          value={q.prompt}
                          onChange={(e) => {
                            const val = e.target.value
                            setNewTestQuestions((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, prompt: val } : item)),
                            )
                          }}
                          placeholder="اكتب السؤال هنا / ചോദ്യം ഇവിടെ ടൈപ്പ് ചെയ്യുക / Type the question here..."
                          required
                          className={cn(
                            'w-full rounded-xl border border-border/60 bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-[#0095F6]',
                            qPromptLang.fontClass,
                            qPromptLang.alignClass,
                          )}
                        />

                        {q.type === 'mcq' && Array.isArray(q.options) ? (
                          <div className="space-y-2">
                            <p className="text-[11px] text-muted-foreground">
                              Options printed with tick bubbles on A4 PDF (selected radio is teacher key only, never shown to students).
                            </p>
                            <div
                              dir={qPromptLang.dir}
                              className="grid gap-2.5 sm:grid-cols-2"
                            >
                              {q.options.map((opt, optIdx) => {
                                const optLang = getMultilingualTextProps(
                                  opt,
                                  q.prompt || newTestTitle,
                                )
                                return (
                                  <div
                                    key={optIdx}
                                    dir={optLang.dir}
                                    className="flex items-center gap-2"
                                  >
                                    <input
                                      type="radio"
                                      name={`correct_${q.id}`}
                                      checked={(q.correctOptionIndex ?? 0) === optIdx}
                                      onChange={() =>
                                        setNewTestQuestions((prev) =>
                                          prev.map((item, i) =>
                                            i === idx
                                              ? { ...item, correctOptionIndex: optIdx }
                                              : item,
                                          ),
                                        )
                                      }
                                      title="Reference answer key (Usthad only)"
                                    />
                                    <Input
                                      dir={optLang.dir}
                                      lang={optLang.lang}
                                      value={opt}
                                      onChange={(e) => {
                                        const val = e.target.value
                                        setNewTestQuestions((prev) =>
                                          prev.map((item, i) => {
                                            if (i !== idx) return item
                                            const nextOpts = [...(item.options || ['', '', '', ''])]
                                            nextOpts[optIdx] = val
                                            return { ...item, options: nextOpts }
                                          }),
                                        )
                                      }}
                                      placeholder={`Option ${String.fromCharCode(65 + optIdx)}`}
                                      required
                                      className={cn(
                                        'h-9 text-xs',
                                        optLang.fontClass,
                                        optLang.alignClass,
                                      )}
                                    />
                                  </div>
                                )
                              })}
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-2 rounded-xl bg-muted/45 px-3 py-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                              <span className="text-muted-foreground tabular-nums">
                                Answer Space on A4 Paper:{' '}
                                <strong className="font-mono text-foreground">
                                  {effectiveLines} {effectiveLines === 1 ? 'line' : 'lines'}
                                </strong>{' '}
                                {!isCustomLines && (
                                  <span className="text-[11px] text-muted-foreground">
                                    (Auto for {q.marks}M)
                                  </span>
                                )}
                              </span>
                              <div className="flex items-center gap-1.5">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  onClick={() =>
                                    setNewTestQuestions((prev) =>
                                      prev.map((item, i) =>
                                        i === idx
                                          ? {
                                              ...item,
                                              answerLines: Math.max(1, effectiveLines - 1),
                                            }
                                          : item,
                                      ),
                                    )
                                  }
                                  className="size-7 rounded-lg p-0"
                                  aria-label="Decrease answer lines"
                                >
                                  <Minus className="size-3" aria-hidden="true" />
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  onClick={() =>
                                    setNewTestQuestions((prev) =>
                                      prev.map((item, i) =>
                                        i === idx
                                          ? {
                                              ...item,
                                              answerLines: Math.min(24, effectiveLines + 1),
                                            }
                                          : item,
                                      ),
                                    )
                                  }
                                  className="size-7 rounded-lg p-0"
                                  aria-label="Increase answer lines"
                                >
                                  <Plus className="size-3" aria-hidden="true" />
                                </Button>
                                {isCustomLines && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setNewTestQuestions((prev) =>
                                        prev.map((item, i) =>
                                          i === idx ? { ...item, answerLines: undefined } : item,
                                        ),
                                      )
                                    }
                                    className="ml-1 text-[11px] font-semibold text-[#0077CC] hover:underline dark:text-[#0095F6]"
                                  >
                                    Auto ({recommendedLines})
                                  </button>
                                )}
                              </div>
                            </div>
                            {/* Compact visual hairline preview of ruled answer lines */}
                            <div className="space-y-2 pt-1" aria-hidden="true">
                              {Array.from({ length: Math.min(4, effectiveLines) }).map((_, lIdx) => (
                                <div
                                  key={lIdx}
                                  className="h-px w-full bg-border/80"
                                />
                              ))}
                              {effectiveLines > 4 && (
                                <p className="text-[10px] text-muted-foreground tabular-nums">
                                  + {effectiveLines - 4} more ruled lines on printed A4 sheet
                                </p>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => addQuestionRow('objective')}
                      className="min-h-[38px] whitespace-nowrap rounded-full text-xs"
                    >
                      <Plus className="mr-1.5 size-3.5" aria-hidden="true" />
                      Add Written Question
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => addQuestionRow('mcq')}
                      className="min-h-[38px] whitespace-nowrap rounded-full text-xs"
                    >
                      <Plus className="mr-1.5 size-3.5" aria-hidden="true" />
                      Add Optional MCQ
                    </Button>
                  </div>

                  <Button
                    type="submit"
                    className="min-h-[40px] whitespace-nowrap rounded-full bg-[#0095F6] px-5 font-semibold text-white hover:bg-[#0077CC]"
                  >
                    <FileText className="mr-1.5 size-4" aria-hidden="true" />
                    {editingTestId ? 'Update Question Paper' : 'Save Question Paper'}
                  </Button>
                </div>
              </form>
            )}

            {/* Selected Unit Test Workspace: Vector A4 PDF Actions + Direct Class Mark Sheet */}
            {classTests.length === 0 && !showCreateTestForm ? (
              <div className="rounded-2xl bg-muted/40 p-6 text-center text-sm text-muted-foreground">
                No Unit Tests created for Class {normClass} yet. Click{' '}
                <strong className="text-foreground">Create Question Paper</strong> above to type questions and export a Vector A4 PDF.
              </div>
            ) : activeGradingTest ? (
              <div className="space-y-5 rounded-2xl bg-muted/40 p-4 sm:p-5">
                {/* Test Selector & Metadata */}
                <div className="flex flex-col justify-between gap-3 border-b border-border/40 pb-4 sm:flex-row sm:items-center">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-muted-foreground tabular-nums">
                      {activeGradingTest.subjectOrCategory} · {activeGradingTest.dateString} ·{' '}
                      {activeGradingTest.answers?.duration || '45 Minutes'} ·{' '}
                      {activeGradingTest.questions?.length || 0} Questions ·{' '}
                      {activeGradingTest.totalMarks || 20} Marks
                    </p>
                    <h5
                      dir={getMultilingualTextProps(activeGradingTest.title).dir}
                      className={cn(
                        'mt-0.5 text-lg font-bold text-foreground',
                        getMultilingualTextProps(activeGradingTest.title).isRtl
                          ? getMultilingualTextProps(activeGradingTest.title).fontClass
                          : 'font-display',
                      )}
                    >
                      {activeGradingTest.title}
                    </h5>
                  </div>
                  <div className="flex w-full items-center gap-2 sm:w-80">
                    <div className="min-w-0 flex-1">
                      <ThemeSelect
                        value={activeGradingTest.id}
                        onChange={(e) => setSelectedTestIdForGrading(e.target.value)}
                        aria-label="Select unit test"
                      >
                        {classTests.map((t) => {
                          const gradedInTest = records.filter(
                            (r) =>
                              r.recordKind === 'test_submission' &&
                              !r.isDeleted &&
                              r.status === 'graded' &&
                              r.subjectOrCategory === t.id,
                          ).length
                          return (
                            <option key={t.id} value={t.id}>
                              {t.title} ({t.totalMarks || 20}M · {gradedInTest}/{classStudents.length})
                            </option>
                          )
                        })}
                      </ThemeSelect>
                    </div>
                    <DeleteActionMenu
                      ariaLabel={`Delete ${activeGradingTest.title}`}
                      onConfirmDelete={() => void handleDeleteUnitTest(activeGradingTest)}
                    />
                  </div>
                </div>

                {/* Vector A4 PDF Export & Paper Controls */}
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      disabled={exportingPaperMode !== null}
                      onClick={() => void handleExportQuestionPaper(activeGradingTest, 'download')}
                      className="min-h-[40px] whitespace-nowrap rounded-full bg-[#0095F6] px-4 text-xs font-semibold text-white hover:bg-[#0077CC]"
                    >
                      <Download className="mr-1.5 size-3.5" aria-hidden="true" />
                      {exportingPaperMode === 'download' ? 'Generating A4 PDF...' : 'Download A4 PDF'}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={exportingPaperMode !== null}
                      onClick={() => void handleExportQuestionPaper(activeGradingTest, 'print')}
                      className="min-h-[40px] whitespace-nowrap rounded-full px-3.5 text-xs font-semibold"
                    >
                      <Printer className="mr-1.5 size-3.5" aria-hidden="true" />
                      {exportingPaperMode === 'print' ? 'Preparing...' : 'Print A4'}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => openEditQuestionPaper(activeGradingTest)}
                      className="min-h-[40px] whitespace-nowrap rounded-full px-3.5 text-xs font-semibold"
                    >
                      <Pencil className="mr-1.5 size-3.5" aria-hidden="true" />
                      Edit Paper
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setShowPaperPreview((v) => !v)}
                      className="min-h-[40px] whitespace-nowrap rounded-full px-3.5 text-xs font-semibold"
                    >
                      <FileText className="mr-1.5 size-3.5" aria-hidden="true" />
                      {showPaperPreview ? 'Hide Questions' : `Questions (${activeGradingTest.questions?.length || 0})`}
                    </Button>
                  </div>

                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void handleTogglePaperReleaseToStudents(activeGradingTest)}
                    className={cn(
                      'min-h-[40px] whitespace-nowrap rounded-full px-3.5 text-xs font-semibold',
                      activeGradingTest.acknowledged
                        ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-400'
                        : 'border-amber-500/40 bg-amber-500/10 text-amber-700 hover:bg-amber-500/20 dark:text-amber-300',
                    )}
                  >
                    {activeGradingTest.acknowledged ? (
                      <>
                        <Eye className="mr-1.5 size-3.5" aria-hidden="true" />
                        Paper PDF Released to Students
                      </>
                    ) : (
                      <>
                        <EyeOff className="mr-1.5 size-3.5" aria-hidden="true" />
                        Release Paper PDF to Students
                      </>
                    )}
                  </Button>
                </div>

                {/* Collapsible Question Paper Preview */}
                {showPaperPreview && (
                  <div className="space-y-2.5 rounded-2xl bg-card p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/40 pb-2 text-xs text-muted-foreground">
                      <span className="font-semibold text-foreground">
                        Question Paper Outline (Vector A4 Layout)
                      </span>
                      <span className="tabular-nums">
                        Est. ~
                        {estimateQuestionPaperPageCount(
                          activeGradingTest.questions || [],
                          Boolean(activeGradingTest.description?.trim()),
                        )}{' '}
                        A4 Page(s)
                      </span>
                    </div>
                    {(activeGradingTest.questions || []).map((q, qIdx) => {
                      const qLang = getMultilingualTextProps(q.prompt, activeGradingTest.title)
                      const lines = resolveQuestionAnswerLines(q)
                      return (
                        <div
                          key={q.id}
                          className="border-b border-border/30 py-2 last:border-b-0"
                        >
                          <div
                            className={cn(
                              'flex items-start justify-between gap-3 text-xs',
                              qLang.isRtl && 'flex-row-reverse',
                            )}
                          >
                            <p
                              dir={qLang.dir}
                              lang={qLang.lang}
                              className={cn(
                                'min-w-0 flex-1 font-semibold text-foreground',
                                qLang.fontClass,
                                qLang.alignClass,
                              )}
                            >
                              <span dir="ltr" className="mr-1.5 font-mono text-[#0077CC] dark:text-[#0095F6]">
                                Q{qIdx + 1}.
                              </span>
                              {renderMultilingualInline(q.prompt, qLang.isRtl)}
                            </p>
                            <span className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">
                              {q.marks}M · {q.type === 'mcq' ? 'MCQ' : `${lines} lines`}
                            </span>
                          </div>
                          {q.type === 'mcq' && Array.isArray(q.options) && (
                            <div
                              dir={qLang.dir}
                              className="mt-1.5 grid gap-1 pl-4 text-[11px] text-muted-foreground sm:grid-cols-2"
                            >
                              {q.options.map((opt, optIdx) => (
                                <span key={optIdx}>
                                  {String.fromCharCode(65 + optIdx)}) {opt}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}

                {/* Direct Class Mark Sheet — Feeds Star of the Month Live */}
                <div className="space-y-3 border-t border-border/40 pt-4">
                  <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                    <div>
                      <h6 className="font-display text-sm font-bold text-foreground">
                        Class {normClass} Mark Entry Sheet
                      </h6>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        {activeTestMarkSummary.gradedCount}/{classStudents.length} Graded · Class Avg:{' '}
                        <strong className="text-foreground">
                          {activeTestMarkSummary.averagePercentage}%
                        </strong>
                        {activeTestMarkSummary.topScorer && (
                          <>
                            {' '}· Highest:{' '}
                            <strong className="text-emerald-600 dark:text-emerald-400">
                              {activeTestMarkSummary.topScorer.name} ({activeTestMarkSummary.topScorer.marks}/{activeGradingTest.totalMarks || 20})
                            </strong>
                          </>
                        )}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <div className="relative w-full sm:w-52">
                        <Search
                          className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground"
                          aria-hidden="true"
                        />
                        <Input
                          value={markSheetSearch}
                          onChange={(e) => setMarkSheetSearch(e.target.value)}
                          placeholder="Search student..."
                          className="h-9 rounded-full pl-8 text-xs"
                        />
                      </div>

                      {Object.keys(directMarksDraft).length > 0 && (
                        <Button
                          type="button"
                          size="sm"
                          disabled={isBulkSavingMarks}
                          onClick={() => void handleSaveAllUnsavedMarks()}
                          className="min-h-[38px] whitespace-nowrap rounded-full bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700"
                        >
                          <Check className="mr-1.5 size-3.5" aria-hidden="true" />
                          {isBulkSavingMarks
                            ? 'Saving All...'
                            : `Save All (${Object.keys(directMarksDraft).length})`}
                        </Button>
                      )}
                    </div>
                  </div>

                  <div className="divide-y divide-border/40 rounded-2xl bg-card">
                    {filteredClassStudentsForMarks.map((stu, stuIdx) => {
                      const existingSub = submissionsByStudentForActiveTest.get(stu.id)
                      const draft = directMarksDraft[stu.id]
                      const isDirty = Boolean(draft)
                      const maxMarks = activeGradingTest.totalMarks || 20
                      const isAbsent = draft
                        ? draft.absent
                        : existingSub?.answers?.attendanceStatus === 'absent'
                      const marksStr =
                        draft !== undefined
                          ? draft.marksStr
                          : existingSub?.status === 'graded'
                            ? String(existingSub.obtainedMarks ?? '')
                            : ''
                      const remarksVal = draft?.remarks ?? existingSub?.remarks ?? ''
                      const numericMark = Number(marksStr)
                      const pct =
                        !isAbsent && marksStr.trim() !== '' && Number.isFinite(numericMark) && maxMarks > 0
                          ? Math.round((Math.max(0, Math.min(maxMarks, numericMark)) / maxMarks) * 1000) / 10
                          : null

                      return (
                        <div
                          key={stu.id}
                          className="flex flex-col gap-3 p-3.5 lg:flex-row lg:items-center lg:justify-between"
                        >
                          <div className="flex min-w-0 items-center gap-3 lg:w-64">
                            <span className="w-5 shrink-0 font-mono text-xs text-muted-foreground tabular-nums">
                              {String(stuIdx + 1).padStart(2, '0')}
                            </span>
                            <ProfileInitialsAvatar
                              name={stu.name}
                              avatarUrl={stu.avatarUrl}
                              className="size-9 shrink-0"
                            />
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold text-foreground">
                                {stu.name}
                              </p>
                              <p className="text-[11px] text-muted-foreground tabular-nums">
                                <span className="font-mono">{stu.admissionNo}</span>
                                {' · '}
                                {isDirty ? (
                                  <span className="font-semibold text-[#0077CC] dark:text-[#0095F6]">
                                    Unsaved
                                  </span>
                                ) : existingSub?.status === 'graded' ? (
                                  isAbsent ? (
                                    <span className="font-semibold text-amber-600 dark:text-amber-400">
                                      Absent
                                    </span>
                                  ) : (
                                    <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                                      Graded{pct !== null ? ` (${pct}%)` : ''}
                                    </span>
                                  )
                                ) : (
                                  <span>Pending</span>
                                )}
                              </p>
                            </div>
                          </div>

                          <div className="flex flex-1 flex-wrap items-center gap-2 lg:justify-end">
                            <div className="flex items-center gap-1.5">
                              <Input
                                type="number"
                                inputMode="numeric"
                                min={0}
                                max={maxMarks}
                                disabled={isAbsent}
                                value={isAbsent ? '0' : marksStr}
                                placeholder="—"
                                onChange={(e) => {
                                  const raw = e.target.value
                                  setDirectMarksDraft((prev) => ({
                                    ...prev,
                                    [stu.id]: {
                                      marksStr: raw,
                                      remarks: prev[stu.id]?.remarks ?? existingSub?.remarks ?? '',
                                      absent: false,
                                    },
                                  }))
                                }}
                                aria-label={`Marks for ${stu.name}`}
                                className="h-9 w-20 font-mono text-xs font-bold tabular-nums"
                              />
                              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                                /{maxMarks}
                              </span>
                            </div>

                            <button
                              type="button"
                              onClick={() =>
                                setDirectMarksDraft((prev) => ({
                                  ...prev,
                                  [stu.id]: {
                                    marksStr: !isAbsent ? '0' : (existingSub?.obtainedMarks !== undefined ? String(existingSub.obtainedMarks) : ''),
                                    remarks: prev[stu.id]?.remarks ?? existingSub?.remarks ?? '',
                                    absent: !isAbsent,
                                  },
                                }))
                              }
                              className={cn(
                                'h-9 whitespace-nowrap rounded-lg px-2.5 text-xs font-semibold transition-colors',
                                isAbsent
                                  ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                  : 'bg-muted/60 text-muted-foreground hover:text-foreground',
                              )}
                            >
                              Absent
                            </button>

                            <Input
                              value={remarksVal}
                              onChange={(e) => {
                                const val = e.target.value
                                setDirectMarksDraft((prev) => ({
                                  ...prev,
                                  [stu.id]: {
                                    marksStr:
                                      prev[stu.id]?.marksStr ??
                                      (existingSub?.status === 'graded'
                                        ? String(existingSub.obtainedMarks ?? '')
                                        : ''),
                                    remarks: val,
                                    absent: isAbsent,
                                  },
                                }))
                              }}
                              placeholder="Optional remark..."
                              aria-label={`Remarks for ${stu.name}`}
                              className="h-9 min-w-[140px] flex-1 text-xs lg:max-w-[220px]"
                            />

                            <Button
                              type="button"
                              size="sm"
                              disabled={savingStudentMarkId === stu.id}
                              onClick={() => void handleSaveDirectStudentMark(stu)}
                              className={cn(
                                'h-9 shrink-0 whitespace-nowrap rounded-full px-3.5 text-xs font-semibold',
                                isDirty
                                  ? 'bg-[#0095F6] text-white hover:bg-[#0077CC]'
                                  : 'bg-muted text-foreground hover:bg-muted/80',
                              )}
                            >
                              {savingStudentMarkId === stu.id
                                ? 'Saving...'
                                : existingSub?.status === 'graded' && !isDirty
                                  ? 'Update'
                                  : 'Save'}
                            </Button>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        )}

        {/* USTHAD TAB 2: HOLIDAY ACADEMIC & SSF DA'WA / ZIYARAT VERIFICATION */}
        {activeTab === 'holiday' && (
          <div className="mt-5 space-y-4">
            <div>
              <h4 className="font-display text-base font-bold text-foreground">
                Class {normClass} — Student Holiday Academic & SSF Da&apos;wa / Ziyarat Uploads
              </h4>
              <p className="text-xs text-muted-foreground">
                Inspect student holiday study reports, SSF Da&apos;wa activities, and Maqbara Ziyarat logs and verify them.
              </p>
            </div>

            {classHolidayLogs.length === 0 ? (
              <div className="rounded-2xl bg-muted/40 p-6 text-center text-xs text-muted-foreground">
                No holiday Academic or SSF Da&apos;wa logs uploaded by Class {normClass} students yet.
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {classHolidayLogs.map((log) => (
                  <div
                    key={log.id}
                    className="flex flex-col justify-between rounded-2xl bg-muted/40 p-4"
                  >
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-foreground">
                          {log.studentName}{' '}
                          <span className="font-mono font-normal text-muted-foreground">
                            ({log.admissionNo})
                          </span>
                        </span>
                        <span
                          className={cn(
                            'text-xs font-bold',
                            log.status === 'verified'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-amber-700 dark:text-amber-400',
                          )}
                        >
                          {log.status === 'verified' ? '✓ Verified' : '⏳ Pending Review'}
                        </span>
                      </div>

                      <p className="mt-1 text-[11px] font-medium text-muted-foreground tabular-nums">
                        {log.subjectOrCategory} · {log.dateString}
                      </p>
                      <h5 className="mt-1 font-display text-base font-bold text-foreground">
                        {log.title}
                      </h5>
                      <p className="mt-1 whitespace-pre-line text-xs text-muted-foreground">
                        {log.description}
                      </p>

                      {log.photoUrl && (
                        <div className="mt-3 overflow-hidden rounded-2xl bg-card">
                          <img
                            src={log.photoUrl}
                            alt={log.title || 'Student activity proof'}
                            className="max-h-52 w-full object-cover"
                          />
                        </div>
                      )}
                    </div>

                    <div className="mt-4 flex flex-col gap-2 border-t border-border/40 pt-3 sm:flex-row">
                      <Input
                        value={holidayRemarksDraft[log.id] ?? log.remarks ?? ''}
                        onChange={(e) =>
                          setHolidayRemarksDraft((prev) => ({
                            ...prev,
                            [log.id]: e.target.value,
                          }))
                        }
                        placeholder="Add Usthad appreciation / verification note..."
                        className="h-8 flex-1 text-xs"
                      />
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => handleVerifyHolidayLog(log)}
                        className="h-8 rounded-full bg-[#0095F6] px-3.5 text-xs font-semibold text-white hover:bg-[#0077CC]"
                      >
                        <CheckCircle2 className="mr-1.5 size-3.5" aria-hidden="true" />
                        {log.status === 'verified' ? 'Update Note' : 'Verify Activity'}
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* USTHAD TAB 3: CONFIDENTIAL STUDENT DISCIPLINE NOTES */}
        {activeTab === 'discipline' && (
          <div className="mt-5 grid gap-6 lg:grid-cols-12">
            <form
              onSubmit={handleCreateDisciplineNote}
              className="space-y-4 rounded-2xl bg-muted/40 p-4 sm:p-5 lg:col-span-5"
            >
              <div>
                <p className="flex items-center gap-1.5 text-[11px] font-bold tracking-wider text-amber-700 uppercase dark:text-amber-400">
                  <Lock className="size-3.5" aria-hidden="true" />
                  Strictly Confidential Student Note
                </p>
                <h4 className="mt-1 font-display text-base font-bold text-foreground">
                  Record Institutional Discipline Violation / Guidance
                </h4>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Visible <strong>ONLY</strong> to the selected student and Usthads/Principal. Other students can never see this note.
                </p>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs">Target Student (Class {normClass})</Label>
                <ThemeSelect
                  value={disciplineStudentId}
                  onChange={(e) => setDisciplineStudentId(e.target.value)}
                  aria-label="Select target student for confidential discipline note"
                >
                  {classStudents.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.admissionNo})
                    </option>
                  ))}
                </ThemeSelect>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs">Severity Level</Label>
                <ThemeSelect
                  value={disciplineSeverity}
                  onChange={(e) =>
                    setDisciplineSeverity(
                      e.target.value as 'advisory' | 'warning' | 'serious',
                    )
                  }
                  aria-label="Select discipline severity level"
                >
                  <option value="advisory">Advisory / Gentle Reminder</option>
                  <option value="warning">Formal Warning</option>
                  <option value="serious">Serious Institutional Violation</option>
                </ThemeSelect>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="disc-title" className="text-xs">
                  Incident / Discipline Subject
                </Label>
                <Input
                  id="disc-title"
                  value={disciplineTitle}
                  onChange={(e) => setDisciplineTitle(e.target.value)}
                  placeholder="e.g., Late arrival to Fajr Jama'ah / Dress code reminder"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="disc-desc" className="text-xs">
                  Details of Observation
                </Label>
                <textarea
                  id="disc-desc"
                  rows={3}
                  value={disciplineDesc}
                  onChange={(e) => setDisciplineDesc(e.target.value)}
                  placeholder="Describe the disciplinary observation privately..."
                  required
                  className="w-full rounded-2xl border-0 bg-popover px-3.5 py-2.5 text-xs text-foreground outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="disc-advice" className="text-xs">
                  Corrective Advice from Usthad
                </Label>
                <Input
                  id="disc-advice"
                  value={disciplineAdvice}
                  onChange={(e) => setDisciplineAdvice(e.target.value)}
                  placeholder="e.g., Maintain punctuality and report to Class Usthad tomorrow."
                />
              </div>

              <Button
                type="submit"
                className="w-full rounded-full bg-amber-500 font-semibold text-white hover:bg-amber-600"
              >
                <Lock className="mr-2 size-4" aria-hidden="true" />
                Save Private Note for Selected Student Only
              </Button>
            </form>

            <div className="space-y-3 lg:col-span-7">
              <h4 className="font-display text-base font-bold text-foreground">
                Confidential Discipline Log — Class {normClass} ({classDisciplineNotes.length})
              </h4>

              {classDisciplineNotes.length === 0 ? (
                <div className="rounded-2xl bg-muted/40 p-6 text-center text-xs text-muted-foreground">
                  No confidential discipline notes recorded for Class {normClass}.
                </div>
              ) : (
                <div className="space-y-3">
                  {classDisciplineNotes.map((note) => (
                    <div
                      key={note.id}
                      className="rounded-2xl bg-muted/40 p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-display text-sm font-bold text-foreground">
                            {note.studentName}{' '}
                            <span className="font-mono text-xs font-normal text-muted-foreground">
                              ({note.admissionNo})
                            </span>
                          </span>
                          <p className="text-[11px] text-muted-foreground tabular-nums">
                            {note.status.toUpperCase()} · {note.dateString} · By {note.actorName}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span
                            className={cn(
                              'text-xs font-semibold',
                              note.acknowledged
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-amber-700 dark:text-amber-400',
                            )}
                          >
                            {note.acknowledged ? '✓ Acknowledged by Student' : 'Unread by Student'}
                          </span>
                          <DeleteActionMenu
                            ariaLabel={`Options for ${note.title}`}
                            onConfirmDelete={() => handleDeleteDisciplineNote(note)}
                          />
                        </div>
                      </div>
                      <h5 className="mt-2 font-display text-sm font-bold text-foreground">
                        {note.title}
                      </h5>
                      <p className="mt-1 text-xs text-muted-foreground">{note.description}</p>
                      {note.remarks && (
                        <p className="mt-1.5 text-xs text-foreground">
                          <strong className="text-[#0077CC] dark:text-[#0095F6]">
                            Corrective Advice:
                          </strong>{' '}
                          {note.remarks}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* USTHAD / PRINCIPAL TAB 4: ZADUL KHAIR (زاد الخير) VOLUNTARY CLASS LEDGER & PDF GENERATOR */}
        {activeTab === 'zadul_khair' && (
          <div className="mt-5">
            <ClassZadulKhairManager
              className={normClass}
              selectedMonth={selectedMonth}
              onSelectMonth={setSelectedMonth}
              records={records}
              actorId={actorId}
              actorName={actorName}
              actorRoleLabel={role === 'principal' ? 'Principal' : 'Usthad'}
              onNotify={setToastMessage}
            />
          </div>
        )}
      </Panel>
    </section>
  )
}
