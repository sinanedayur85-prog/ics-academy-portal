import type { CampusAcademicRecord } from '@/components/dashboard/academic-hub-data'
import {
  findUsthadForTeacherName,
  getActiveStaffSecretaryUsthadId,
  getClassSemesterTimetableByClassName,
  isNonTeachingTimetableSlot,
  isUsthadAssignedClassUsthadOfBatch,
  normalizeArabicTimetableText,
  normalizeClassName,
  type ClassUsthad,
} from '@/components/dashboard/data'

export interface JamiaMonthlyPlanCell {
  monthNumber: number
  monthNameArabic: string
  monthId: string
  fromChapter: string
  toChapter: string
  totalPages: number
  isRevisionOrExam: boolean
  rawText?: string
}

export interface JamiaSubjectExtraction {
  subjectName: string
  kitabName: string
  monthlyPlans: JamiaMonthlyPlanCell[]
}

export interface JamiaSyllabusExtractionResponse {
  modelUsed: string
  detectedHeader: string
  detectedSemester: 1 | 2
  months: Array<{
    monthNumber: number
    monthNameArabic: string
    monthId: string
  }>
  subjects: JamiaSubjectExtraction[]
}

export interface EditableJamiaSubjectAssignment extends JamiaSubjectExtraction {
  localKey: string
  matchedPeriodNumber: number | null
  matchedPeriodLabel: string
  assignedUsthadId: string
  assignedUsthadName: string
  includeInPublish: boolean
}

export interface SyllabusRowDraftComparable {
  fromChapter: string
  toChapter: string
  totalPages: number
  completedPages: number
  remarks: string
}

const ARABIC_MONTH_NAMES: Array<{ num: number; ar: string; patterns: string[] }> = [
  { num: 1, ar: 'يناير', patterns: ['يناير', 'كانون الثاني', 'january', 'jan'] },
  { num: 2, ar: 'فبراير', patterns: ['فبراير', 'شباط', 'february', 'feb'] },
  { num: 3, ar: 'مارس', patterns: ['مارس', 'اذار', 'آذار', 'march', 'mar'] },
  { num: 4, ar: 'أبريل', patterns: ['ابريل', 'أبريل', 'نيسان', 'april', 'apr'] },
  { num: 5, ar: 'مايو', patterns: ['مايو', 'ايار', 'أيار', 'may'] },
  { num: 6, ar: 'يونيو', patterns: ['يونيو', 'حزيران', 'june', 'jun'] },
  { num: 7, ar: 'يوليو', patterns: ['يوليو', 'تموز', 'july', 'jul'] },
  { num: 8, ar: 'أغسطس', patterns: ['اغسطس', 'أغسطس', 'اب', 'آب', 'august', 'aug'] },
  { num: 9, ar: 'سبتمبر', patterns: ['سبتمبر', 'ايلول', 'أيلول', 'september', 'sep', 'sept'] },
  { num: 10, ar: 'أكتوبر', patterns: ['اكتوبر', 'أكتوبر', 'تشرين الاول', 'october', 'oct'] },
  { num: 11, ar: 'نوفمبر', patterns: ['نوفمبر', 'تشرين الثاني', 'november', 'nov'] },
  { num: 12, ar: 'ديسمبر', patterns: ['ديسمبر', 'كانون الاول', 'december', 'dec'] },
]

// Classical Kitab Arabic <-> English alias tokens to match Arabic Jamia tables to English/Arabic timetable slots
const KITAB_ALIAS_GROUPS: string[][] = [
  ['جمع الجوامع', 'اصول الفقه', 'jamul jawami', 'jam al jawami', 'usul', 'usool'],
  ['محلي', 'المحلي', 'كنز الراغبين', 'الفقه', 'mahalli', 'mahally', 'fiqh', 'fathul mueen', 'فتح المعين', 'عمدة'],
  ['تفسير الجلالين', 'الجلالين', 'التفسير', 'تفسير', 'jalalain', 'jalalayn', 'tafseer', 'tafsir'],
  ['مشكاة المصابيح', 'مشكاة', 'مشكاه', 'الحديث', 'حديث', 'mishkath', 'mishkat', 'hadith', 'hadees', 'bukhari', 'بخاري', 'مسلم', 'رياض الصالحين'],
  ['نخبة الفكر', 'مصطلح الحديث', 'مصطلح', 'nukhba', 'nukhbat', 'mustalah', 'musthalah'],
  ['العروة الوثقى', 'العقائد', 'عقائد', 'عقيدة', 'تفتازاني', 'جوهرة', 'aqeedah', 'aqaid', 'aqida', 'urwa', 'urwathul', 'taftazani'],
  ['الخلافة الاموية', 'التاريخ', 'تاريخ', 'سيرة', 'tareekh', 'tarikh', 'history', 'khilafa', 'seerah'],
  ['الهداية متن الميبدي', 'الميبدي', 'ميبدي', 'المنحة شرح الميبدي', 'الحكمة', 'حكمة', 'maibadi', 'maibazi', 'hikma', 'hikmah', 'minha'],
  ['رشيدية', 'الرشيدية', 'المناظرة', 'مناظرة', 'rasheediya', 'rashidiya', 'munazara'],
  ['خلاصة الحساب', 'الحساب', 'حساب', 'khulasathul hisab', 'hisab', 'maths', 'mathematics'],
  ['النحو', 'نحو', 'الفية', 'ابن عقيل', 'قطر الندى', 'اجرومية', 'nahw', 'nahv', 'alfiyya', 'ibn aqeel', 'qatr'],
  ['الصرف', 'صرف', 'زنجاني', 'شافية', 'sarf', 'swarf', 'zanjani'],
  ['البلاغة', 'بلاغة', 'مختصر المعاني', 'جواهر البلاغة', 'دروس البلاغة', 'balagha', 'balaghah', 'mukhtasar'],
  ['المنطق', 'منطق', 'سلم', 'تهذيب', 'قطبي', 'mantiq', 'manthiq', 'sullam', 'qutbi', 'tahzeeb'],
  ['التصوف', 'تصوف', 'احياء', 'بداية الهداية', 'منهاج العابدين', 'tasawwuf', 'tasawuf', 'ihya'],
  ['الفرائض', 'فرائض', 'رحبية', 'faraid', 'faraiz', 'rahbiya'],
  ['التجويد', 'تجويد', 'جزرية', 'tajweed', 'thajweed', 'jazariyya'],
]

export function normalizeKitabMatchText(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function detectJamiaMonthNumber(rawMonth: string | number): number | null {
  const s = normalizeKitabMatchText(String(rawMonth || ''))
  if (!s) return null
  const asNum = Number(s)
  if (Number.isInteger(asNum) && asNum >= 1 && asNum <= 12) return asNum
  for (const m of ARABIC_MONTH_NAMES) {
    if (m.patterns.some((p) => s.includes(normalizeKitabMatchText(p)))) {
      return m.num
    }
  }
  return null
}

export function resolveJamiaMonthId(
  monthNumber: number,
  semester: 1 | 2,
  startYear: number,
): string {
  const baseYear = Number.isFinite(startYear) ? startYear : new Date().getFullYear()
  if (!Number.isInteger(monthNumber) || monthNumber < 1 || monthNumber > 12) {
    return `${baseYear}-${String(semester === 2 ? 12 : 6).padStart(2, '0')}`
  }
  if (semester === 2) {
    const year = monthNumber >= 10 ? baseYear : baseYear + 1
    return `${year}-${String(monthNumber).padStart(2, '0')}`
  }
  const year = monthNumber <= 5 ? baseYear + 1 : baseYear
  return `${year}-${String(monthNumber).padStart(2, '0')}`
}

export function getSemesterForMonthId(monthId: string, fallbackSemester: 1 | 2): 1 | 2 {
  const match = /^\d{4}-(\d{2})$/.exec(String(monthId || '').trim())
  if (!match) return fallbackSemester
  const m = Number(match[1])
  if (m >= 6 && m <= 11) return 1
  if (m === 12 || (m >= 1 && m <= 5)) return 2
  return fallbackSemester
}

function getAliasGroupIndex(normalizedText: string): number {
  if (!normalizedText) return -1
  for (let i = 0; i < KITAB_ALIAS_GROUPS.length; i++) {
    for (const token of KITAB_ALIAS_GROUPS[i]) {
      const normToken = normalizeKitabMatchText(token)
      if (normToken && (normalizedText.includes(normToken) || normToken.includes(normalizedText))) {
        return i
      }
    }
  }
  return -1
}

export function scoreKitabSimilarity(
  jamiaSubject: string,
  jamiaKitab: string,
  slotSubject: string,
): number {
  const normSlot = normalizeKitabMatchText(slotSubject)
  if (!normSlot) return 0
  const normKitab = normalizeKitabMatchText(jamiaKitab)
  const normSubj = normalizeKitabMatchText(jamiaSubject)

  if (normKitab && normKitab === normSlot) return 100
  if (normSubj && normSubj === normSlot) return 90
  if (normKitab && (normSlot.includes(normKitab) || normKitab.includes(normSlot))) return 85
  if (normSubj && (normSlot.includes(normSubj) || normSubj.includes(normSlot))) return 70

  // Token overlap score
  const slotTokens = new Set(normSlot.split(' ').filter((w) => w.length >= 2))
  const jamiaTokens = new Set(
    `${normKitab} ${normSubj}`.split(' ').filter((w) => w.length >= 2),
  )
  let shared = 0
  for (const t of jamiaTokens) {
    if (slotTokens.has(t)) shared += 1
  }
  if (shared > 0) return Math.min(80, 45 + shared * 15)

  // Classical Arabic <-> English alias group match
  const slotGroup = getAliasGroupIndex(normSlot)
  if (slotGroup !== -1) {
    const kitabGroup = getAliasGroupIndex(normKitab)
    if (kitabGroup === slotGroup) return 75
    const subjGroup = getAliasGroupIndex(normSubj)
    if (subjGroup === slotGroup) return 60
  }

  return 0
}

export function autoAssignJamiaSubjectsToClassTimetable(params: {
  className: string
  semester: 1 | 2
  subjects: JamiaSubjectExtraction[]
  fallbackUsthad: { id: string; name: string }
}): EditableJamiaSubjectAssignment[] {
  const normClass = normalizeClassName(params.className)
  const timetable = getClassSemesterTimetableByClassName(normClass)
  const slots = params.semester === 1 ? timetable.semester1 : timetable.semester2
  const usedPeriodIndices = new Set<number>()

  return params.subjects.map((item, idx) => {
    let bestScore = 0
    let bestPeriodIdx = -1

    slots.forEach((slot, pIdx) => {
      if (isNonTeachingTimetableSlot(slot)) return
      const score = scoreKitabSimilarity(item.subjectName, item.kitabName, slot.subject)
      // Prefer an unused period if scores tie
      const effectiveScore = usedPeriodIndices.has(pIdx) ? score - 8 : score
      if (score >= 55 && effectiveScore > bestScore) {
        bestScore = effectiveScore
        bestPeriodIdx = pIdx
      }
    })

    if (bestPeriodIdx >= 0) {
      usedPeriodIndices.add(bestPeriodIdx)
      const matchedSlot = slots[bestPeriodIdx]
      const matchedTeacher = findUsthadForTeacherName(matchedSlot.teacher)
      const periodLabel =
        timetable.periods[bestPeriodIdx]?.label || `Period ${bestPeriodIdx + 1}`

      return {
        ...item,
        localKey: `jamia_row_${idx}_${Date.now()}`,
        matchedPeriodNumber: bestPeriodIdx + 1,
        matchedPeriodLabel: periodLabel,
        assignedUsthadId: matchedTeacher?.id || params.fallbackUsthad.id,
        assignedUsthadName: matchedTeacher?.name || matchedSlot.teacher || params.fallbackUsthad.name,
        includeInPublish: true,
      }
    }

    return {
      ...item,
      localKey: `jamia_row_${idx}_${Date.now()}`,
      matchedPeriodNumber: null,
      matchedPeriodLabel: `Jamia Kitab ${idx + 1}`,
      assignedUsthadId: params.fallbackUsthad.id,
      assignedUsthadName: params.fallbackUsthad.name,
      includeInPublish: true,
    }
  })
}

export function buildSyllabusRecordsFromJamiaAssignments(params: {
  className: string
  semester: 1 | 2
  assignments: EditableJamiaSubjectAssignment[]
  existingRecords: CampusAcademicRecord[]
  actorId: string
  actorName: string
  detectedHeader?: string
}): CampusAcademicRecord[] {
  const normClass = normalizeClassName(params.className)
  const cleanSlug = normClass.replace(/\s+/g, '_').toLowerCase()
  const nowMs = Date.now()
  const todayDisplay = new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })

  const output: CampusAcademicRecord[] = []

  params.assignments.forEach((assignment, subjectIdx) => {
    if (!assignment.includeInPublish) return
    const displayTitle = normalizeArabicTimetableText(
      assignment.kitabName &&
        assignment.subjectName &&
        normalizeKitabMatchText(assignment.kitabName) !==
          normalizeKitabMatchText(assignment.subjectName)
        ? `${assignment.kitabName} (${assignment.subjectName})`
        : assignment.kitabName || assignment.subjectName,
    )

    assignment.monthlyPlans.forEach((cell) => {
      const monthId = String(cell.monthId || '').trim()
      if (!monthId) return
      const fromClean = String(cell.fromChapter || '').trim()
      const toClean = String(cell.toChapter || '').trim()
      const totalPages = Math.max(0, Math.min(1000, Math.round(Number(cell.totalPages) || 0)))
      if (!fromClean && !toClean && totalPages === 0 && !cell.isRevisionOrExam) return

      const recordId =
        assignment.matchedPeriodNumber != null
          ? `syl_${monthId}_${cleanSlug}_p${assignment.matchedPeriodNumber}`
          : `syl_${monthId}_${cleanSlug}_jamia_${subjectIdx + 1}`

      const existing = params.existingRecords.find(
        (r) =>
          !r.isDeleted &&
          r.recordKind === 'monthly_syllabus' &&
          r.id === recordId,
      )

      const preservedCompletedPages = existing ? Number(existing.obtainedMarks ?? 0) : 0
      const formattedRange =
        fromClean && toClean && fromClean !== toClean
          ? `${fromClean} إلى ${toClean}`.slice(0, 140)
          : (fromClean || toClean || 'التكرار والامتحان').slice(0, 140)

      output.push({
        id: recordId,
        campusId: 'ics-academy',
        recordKind: 'monthly_syllabus',
        className: normClass,
        studentId: assignment.assignedUsthadId,
        studentName: assignment.assignedUsthadName,
        admissionNo: assignment.matchedPeriodLabel,
        month: monthId,
        title: displayTitle,
        subjectOrCategory: formattedRange,
        answers: {
          fromChapter: fromClean,
          toChapter: toClean,
          jamiaImported: 'true',
          jamiaSubject: assignment.subjectName,
          jamiaKitab: assignment.kitabName,
          jamiaSemester: String(params.semester),
          jamiaCustomTeacher: 'true',
          isRevisionOrExam: cell.isRevisionOrExam ? 'true' : 'false',
        },
        description:
          params.detectedHeader ||
          `Jamiathul Hind Semester ${params.semester} Monthly Plan (${normClass})`,
        remarks: cell.isRevisionOrExam
          ? 'التكرار والامتحان — Revision & Examination Month'
          : existing?.remarks || `Jamia Official Plan: ${totalPages} pages target.`,
        status:
          totalPages > 0 && preservedCompletedPages >= totalPages ? 'verified' : 'active',
        actorId: params.actorId,
        actorName: `${params.actorName} (Principal)`,
        dateString: todayDisplay,
        totalMarks: totalPages,
        obtainedMarks: preservedCompletedPages,
        isDeleted: false,
        updatedAtMs: nowMs,
      })
    })
  })

  return output
}

export function computeCompletedPagesFromRemaining(
  targetPages: number,
  remainingPages: number,
): number {
  const safeTarget = Math.max(0, Math.min(1000, Math.round(Number(targetPages) || 0)))
  const safeRemaining = Math.max(0, Math.min(1000, Math.round(Number(remainingPages) || 0)))
  return Math.max(0, safeTarget - safeRemaining)
}

export function isSyllabusDraftChanged(
  savedRow: {
    fromChapter: string
    toChapter: string
    totalPages: number
    completedPages: number
    remarks: string
    hasBeenSaved: boolean
  },
  draft: SyllabusRowDraftComparable | undefined,
): boolean {
  if (!draft) {
    // If never saved yet and row has meaningful pre-filled values, allow initial save only if draft was explicitly created or never saved
    return !savedRow.hasBeenSaved
  }
  if (!savedRow.hasBeenSaved) return true
  return (
    draft.fromChapter.trim() !== savedRow.fromChapter.trim() ||
    draft.toChapter.trim() !== savedRow.toChapter.trim() ||
    Math.round(Number(draft.totalPages) || 0) !== Math.round(Number(savedRow.totalPages) || 0) ||
    Math.round(Number(draft.completedPages) || 0) !==
      Math.round(Number(savedRow.completedPages) || 0) ||
    draft.remarks.trim() !== savedRow.remarks.trim()
  )
}

export function canUsthadViewFullClassSyllabus(params: {
  role: 'usthad' | 'principal'
  usthad?: ClassUsthad
  normClass: string
}): boolean {
  if (params.role === 'principal') return true
  if (!params.usthad) return false
  const secretaryId = getActiveStaffSecretaryUsthadId()
  if (secretaryId && params.usthad.id === secretaryId) return true
  return isUsthadAssignedClassUsthadOfBatch(params.usthad, params.normClass)
}
