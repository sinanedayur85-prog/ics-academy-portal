import { normalizeClassName } from '@/components/dashboard/period-attendance-helpers'
import type { Student } from '@/components/dashboard/campus-rosters'

export const ALL_ACADEMY_CLASS_NAMES: string[] = [
  'BS 5',
  'BS 4',
  'BS 3',
  'BS 2',
  'BS 1',
  'HS 2A',
  'HS 2B',
  'HS 1',
  '10th',
  '9th',
  '8th',
]

export const BS_DEGREE_CLASS_NAMES: string[] = [
  'BS 5',
  'BS 4',
  'BS 3',
  'BS 2',
  'BS 1',
]

export const HIGH_SCHOOL_CLASS_NAMES: string[] = [
  'HS 2A',
  'HS 2B',
  'HS 1',
  '10th',
  '9th',
  '8th',
]

export function compareAcademyClassOrder(a?: string, b?: string): number {
  const normA = normalizeClassName(a)
  const normB = normalizeClassName(b)
  const idxA = ALL_ACADEMY_CLASS_NAMES.indexOf(normA)
  const idxB = ALL_ACADEMY_CLASS_NAMES.indexOf(normB)
  if (idxA !== -1 && idxB !== -1) return idxA - idxB
  if (idxA !== -1) return -1
  if (idxB !== -1) return 1
  return normA.localeCompare(normB)
}

export function formatTargetClassesBadge(targetClasses?: string[]): string {
  const normalized = (targetClasses ?? [])
    .map((c) => normalizeClassName(c))
    .filter(Boolean)
    .sort(compareAcademyClassOrder)
  if (
    normalized.length === 0 ||
    normalized.includes('ALL') ||
    normalized.length >= ALL_ACADEMY_CLASS_NAMES.length
  ) {
    return 'All 11 Classes'
  }
  if (normalized.length === 1) {
    return `Class ${normalized[0]} Only`
  }
  const isExactBsDegree =
    normalized.length === BS_DEGREE_CLASS_NAMES.length &&
    BS_DEGREE_CLASS_NAMES.every((c) => normalized.includes(c))
  if (isExactBsDegree) {
    return 'BS Degree Classes (BS 5–BS 1)'
  }
  const isExactHighSchool =
    normalized.length === HIGH_SCHOOL_CLASS_NAMES.length &&
    HIGH_SCHOOL_CLASS_NAMES.every((c) => normalized.includes(c))
  if (isExactHighSchool) {
    return 'High School Classes (HS 2A–8th)'
  }
  return `${normalized.length} Classes (${normalized.join(', ')})`
}

export const ABSENT_REASONS: string[] = [
  'Sick / Rest in Hostel',
  'Uninformed Absence',
  'Late to Class',
  'Special Duty / Office Call',
]

export const ATTENDANCE_LEAVE_REASONS: string[] = [
  'Medical / Hospital Visit',
  'Home Visit / Family Need',
  'Academic Program / Exam',
  'Official Outpass / Emergency',
]

export const leaveReasons: string[] = [
  'Medical / Hospital Visit',
  'Home Visit / Family Need',
  'Academic Program / Exam',
  'Official Outpass / Emergency',
]

export type PeriodTiming = {
  label: string
  time: string
}

export const periods: PeriodTiming[] = [
  { label: 'Period 1', time: '07:00 – 08:00' },
  { label: 'Period 2', time: '08:30 – 09:30' },
  { label: 'Period 3', time: '09:45 – 10:45' },
  { label: 'Period 4', time: '11:00 – 12:00' },
  { label: 'Period 5', time: '14:00 – 15:15' },
]

export type TimetableSlot = {
  subject: string
  teacher: string
}

export type ClassSemesterTimetable = {
  periods: PeriodTiming[]
  semester1: TimetableSlot[]
  semester2: TimetableSlot[]
}

/**
 * Automatically normalizes Arabic timetable routine/break labels so hamza under Alif (إ)
 * is consistently enforced whenever typed or displayed (with or without hamza).
 */
export function normalizeArabicTimetableText(raw?: string | null): string {
  const trimmed = String(raw || '').trim()
  if (!trimmed) return ''
  return trimmed
    .replace(/الاستحمام/g, 'الإستحمام')
    .replace(/والاستحمام/g, 'والإستحمام')
    .replace(/\bوقت\s+الإستحمام\s+والغسيل\b/g, 'وقت الإستحمام والغسيل')
    .replace(/\bوقت\s+الإستحمام\b/g, 'وقت الإستحمام')
    .replace(/\bالرياضة\s+والإستحمام\b/g, 'الرياضة والإستحمام')
}

/**
 * Ensures "No Usthad" / "بدون أستاذ" placeholder selections are always stored and rendered
 * as an empty string so nothing prints in the teacher slot of timetable PDFs or cards.
 */
export function sanitizeTimetableTeacher(raw?: string | null): string {
  const cleaned = String(raw || '').trim()
  if (!cleaned) return ''
  const lowered = cleaned.toLowerCase()
  if (
    lowered === '__none__' ||
    lowered === 'none' ||
    lowered === 'no usthad' ||
    lowered === 'no teacher' ||
    lowered === '-' ||
    lowered === '—' ||
    cleaned.includes('بدون أستاذ') ||
    cleaned.includes('بدون استاذ')
  ) {
    return ''
  }
  return cleaned
}

export type TimetableArabicUsthadOption = {
  arabicName: string
  englishName: string
  usthadId: string
  isManager?: boolean
  isSupremeScholar?: boolean
}

/**
 * Arabic Usthad names used EXCLUSIVELY in the Timetable & Timetable Editor Usthad dropdown.
 * English Usthad names elsewhere in the app remain untouched.
 */
export const TIMETABLE_ARABIC_USTHADS: TimetableArabicUsthadOption[] = [
  {
    arabicName: 'الأستاذ ياسر الأحسني',
    englishName: 'Usthad Yasir Ahsani',
    usthadId: 'usthad-07',
  },
  {
    arabicName: 'الأستاذ الحافظ فضل العابد النعيمي',
    englishName: 'Usthad Hafiz Fazlul Abid Naeemi',
    usthadId: 'usthad-05',
  },
  {
    arabicName: 'الأستاذ مصطفى الثقافي',
    englishName: 'Usthad Musthafa Saqafi',
    usthadId: 'usthad-11',
  },
  {
    arabicName: 'الأستاذ مدلاج الأحسني',
    englishName: 'Usthad Midlaj Ahsani',
    usthadId: 'usthad-13',
  },
  {
    arabicName: 'الأستاذ عبد الرزاق الثقافي',
    englishName: 'Usthad Razaq Saqafi',
    usthadId: 'usthad-06',
  },
  {
    arabicName: 'الأستاذ فواز الثقافي',
    englishName: 'Usthad Favaz Saqafi',
    usthadId: 'usthad-12',
  },
  {
    arabicName: 'الأستاذ عاصف الثقافي',
    englishName: 'Usthad Asif Saqafi',
    usthadId: 'usthad-09',
  },
  {
    arabicName: 'الأستاذ عبد الحسيب الثقافي',
    englishName: 'Usthad Abdul Haseeb Saqafi',
    usthadId: 'usthad-15',
  },
  {
    arabicName: 'الأستاذ علاء الدين الأحسني',
    englishName: 'Usthad Alavudheen Ahsani',
    usthadId: 'usthad-08',
  },
  {
    arabicName: 'الأستاذ نعيم الثقافي',
    englishName: 'Usthad Naeem Saqafi',
    usthadId: 'manager-naeem-saqafi',
    isManager: true,
  },
  {
    arabicName: 'الأستاذ هاشم الثقافي',
    englishName: 'Usthad Hashim Saqafi',
    usthadId: 'usthad-14',
  },
  {
    arabicName: 'الأستاذ شيخنا',
    englishName: 'Shaikhuna Manhappatta Hamza Usthad',
    usthadId: 'shaikhuna-hamza-usthad',
    isSupremeScholar: true,
  },
]

export const ARABIC_SENIOR_PERIOD_TIMINGS: PeriodTiming[] = [
  { label: 'Period 1', time: '6:30 am – 7:15 am' },
  { label: 'Period 2', time: '7:15 am – 8:00 am' },
  { label: 'Period 3', time: '8:00 am – 8:45 am' },
  { label: 'Period 4', time: '9:15 am – 10:00 am' },
  { label: 'Period 5', time: '10:00 am – 10:45 am' },
  { label: 'Period 6', time: '11:00 am – 11:45 am' },
  { label: 'Period 7', time: '11:45 am – 12:30 pm' },
  { label: 'Period 8', time: '1:15 pm – 2:00 pm' },
  { label: 'Period 9', time: '2:30 pm – 3:15 pm' },
  { label: 'Period 10', time: '3:15 pm – 4:00 pm' },
]

export const ARABIC_JUNIOR_HS_PERIOD_TIMINGS: PeriodTiming[] = [
  { label: 'Period 1', time: '6:30 am – 7:15 am' },
  { label: 'Period 2', time: '7:15 am – 8:00 am' },
  { label: 'Period 3', time: '8:00 am – 8:30 am' },
  { label: 'Period 4', time: '8:30 am – 9:10 am' },
  { label: 'Period 5', time: '3:15 pm – 4:00 pm' },
]

export function isHsMergedSchoolClass(className: string): boolean {
  const norm = normalizeClassName(className)
  return norm === 'HS 2A' || norm === 'HS 2B' || norm === 'HS 1'
}

export function isJuniorSecondaryFivePeriodClass(className: string): boolean {
  const norm = normalizeClassName(className)
  return norm === '10th' || norm === '9th' || norm === '8th'
}

function buildDualSemesterSchedule(
  periodTimings: PeriodTiming[],
  semester1Slots: TimetableSlot[],
  semester2Slots: TimetableSlot[],
): ClassSemesterTimetable {
  const clonedPeriods = periodTimings.map((p) => ({ ...p }))
  const normalizeSlots = (slots: TimetableSlot[]) =>
    slots.map((s) => ({
      subject: normalizeArabicTimetableText(s.subject),
      teacher: String(s.teacher || '').trim(),
    }))
  return {
    periods: clonedPeriods,
    semester1: normalizeSlots(semester1Slots),
    semester2: normalizeSlots(semester2Slots),
  }
}

const BS5_PERIOD_TIMINGS: PeriodTiming[] = ARABIC_SENIOR_PERIOD_TIMINGS.map((p, idx) =>
  idx === 7 ? { ...p, time: '1:45 pm – 2:30 pm' } : { ...p },
)

const TENTH_PERIOD_TIMINGS: PeriodTiming[] = [
  { label: 'Period 1', time: '6:15 am – 6:40 am' },
  { label: 'Period 2', time: '6:40 am – 7:10 am' },
  { label: 'Period 3', time: '7:10 am – 7:50 am' },
  { label: 'Period 4', time: '8:30 am – 9:10 am' },
  { label: 'Period 5', time: '3:15 pm – 4:00 pm' },
]

const NINTH_PERIOD_TIMINGS: PeriodTiming[] = [
  { label: 'Period 1', time: '6:00 am – 7:00 am' },
  { label: 'Period 2', time: '7:15 am – 8:00 am' },
  { label: 'Period 3', time: '8:00 am – 8:30 am' },
  { label: 'Period 4', time: '8:30 am – 9:10 am' },
  { label: 'Period 5', time: '3:15 pm – 4:00 pm' },
]

export const CLASS_SEMESTER_SCHEDULES: Record<string, ClassSemesterTimetable> = {
  'BS 5': buildDualSemesterSchedule(
    BS5_PERIOD_TIMINGS,
    // Semester 1 (2026-27)
    [
      { subject: 'البخاري', teacher: 'الأستاذ شيخنا' },
      { subject: '', teacher: '' },
      { subject: 'الأبواب المختارة من المحلي', teacher: 'الأستاذ مدلاج الأحسني' },
      { subject: 'شرح العقائد', teacher: 'الأستاذ شيخنا' },
      { subject: 'البخاري', teacher: 'الأستاذ الحافظ فضل العابد النعيمي' },
      { subject: 'أوقليدس', teacher: 'الأستاذ مدلاج الأحسني' },
      { subject: '', teacher: '' },
      { subject: 'جمع الجوامع', teacher: 'الأستاذ الحافظ فضل العابد النعيمي' },
      { subject: 'المحلي', teacher: 'الأستاذ مصطفى الثقافي' },
      { subject: 'البيضاوي', teacher: 'الأستاذ الحافظ فضل العابد النعيمي' },
    ],
    // Official Semester 2 (Dec 2026 – May 2027)
    [
      { subject: 'صحيح البخاري', teacher: 'الأستاذ شيخنا' },
      { subject: '', teacher: '' },
      { subject: 'جمع الجوامع', teacher: 'الأستاذ عبد الرزاق الثقافي' },
      { subject: 'شرح العقائد', teacher: 'الأستاذ شيخنا' },
      { subject: 'ملا حسن', teacher: 'الأستاذ الحافظ فضل العابد النعيمي' },
      { subject: 'وقت الإستحمام والغسيل', teacher: '' },
      { subject: 'المحلي', teacher: 'الأستاذ مصطفى الثقافي' },
      { subject: 'المحلي', teacher: 'الأستاذ مدلاج الأحسني' },
      { subject: 'تفسير البيضاوي', teacher: 'الأستاذ شيخنا' },
      { subject: 'جمع الجوامع', teacher: 'الأستاذ مصطفى الثقافي' },
    ],
  ),
  'BS 4': buildDualSemesterSchedule(
    ARABIC_SENIOR_PERIOD_TIMINGS,
    // Semester 1 (2026-27)
    [
      { subject: 'المحلي', teacher: 'الأستاذ مدلاج الأحسني' },
      { subject: 'جمع الجوامع', teacher: 'الأستاذ شيخنا' },
      { subject: 'مختصر المعاني', teacher: 'الأستاذ ياسر الأحسني' },
      { subject: 'مشكاة المصابيح', teacher: 'الأستاذ مصطفى الثقافي' },
      { subject: 'الخلافة الراشدة', teacher: 'الأستاذ عبد الرزاق الثقافي' },
      { subject: 'اللغة الأردية', teacher: 'الأستاذ إسماعيل العدني' },
      { subject: 'تفسير الجلالين', teacher: 'الأستاذ الحافظ فضل العابد النعيمي' },
      { subject: 'الرشيدية', teacher: 'الأستاذ مدلاج الأحسني' },
      { subject: '', teacher: '' },
      { subject: '', teacher: '' },
    ],
    // Official Semester 2 (Dec 2026 – May 2027)
    [
      { subject: 'البحث', teacher: 'الأستاذ عبد الحسيب الثقافي' },
      { subject: 'مشكاة المصابيح', teacher: 'الأستاذ مصطفى الثقافي' },
      { subject: 'المحلي', teacher: 'الأستاذ مدلاج الأحسني' },
      { subject: 'تفسير الجلالين', teacher: 'الأستاذ الحافظ فضل العابد النعيمي' },
      { subject: 'الخلافة الأموية', teacher: 'الأستاذ عبد الرزاق الثقافي' },
      { subject: 'جمع الجوامع', teacher: 'الأستاذ شيخنا' },
      { subject: 'وقت الإستحمام والغسيل', teacher: '' },
      { subject: 'اللغة الأردوية', teacher: 'الأستاذ عبد الحسيب الثقافي' },
      { subject: '', teacher: '' },
      { subject: 'منهاج الصغير', teacher: 'الأستاذ ياسر الأحسني' },
    ],
  ),
  'BS 3': buildDualSemesterSchedule(
    ARABIC_SENIOR_PERIOD_TIMINGS,
    // Semester 1 (2026-27)
    [
      { subject: 'المنهاج الصغير', teacher: 'الأستاذ ياسر الأحسني' },
      { subject: 'مشكاة المصابيح', teacher: 'الأستاذ عبد الرزاق الثقافي' },
      { subject: 'المحلي', teacher: 'الأستاذ مصطفى الثقافي' },
      { subject: 'وقت الإستحمام والغسيل', teacher: '' },
      { subject: 'مختصر المعاني', teacher: 'الأستاذ مصطفى الثقافي' },
      { subject: 'اللغة الأردية', teacher: 'الأستاذ إسماعيل العدني' },
      { subject: 'تفسير الجلالين', teacher: 'الأستاذ الحافظ فضل العابد النعيمي' },
      { subject: 'فتح المعين', teacher: 'الأستاذ ياسر الأحسني' },
      { subject: '', teacher: '' },
      { subject: '', teacher: '' },
    ],
    // Official Semester 2 (Dec 2026 – May 2027)
    [
      { subject: 'ورقات / تحفة الإخوان', teacher: 'الأستاذ عبد الرزاق الثقافي' },
      { subject: 'جمع الجوامع', teacher: 'الأستاذ مدلاج الأحسني' },
      { subject: 'المحلي', teacher: 'الأستاذ مصطفى الثقافي' },
      { subject: 'تفسير الجلالين', teacher: 'الأستاذ الحافظ فضل العابد النعيمي' },
      { subject: 'مختصر المعاني', teacher: 'الأستاذ مصطفى الثقافي' },
      { subject: 'وقت الإستحمام والغسيل', teacher: '' },
      { subject: 'مشكاة المصابيح', teacher: 'الأستاذ عبد الحسيب الثقافي' },
      { subject: 'اللغة الأردوية', teacher: 'الأستاذ عبد الحسيب الثقافي' },
      { subject: 'فتح المعين', teacher: 'الأستاذ ياسر الأحسني' },
      { subject: '', teacher: '' },
    ],
  ),
  'BS 2': buildDualSemesterSchedule(
    ARABIC_SENIOR_PERIOD_TIMINGS,
    // Semester 1 (2026-27)
    [
      { subject: 'المنهاج الصغير', teacher: 'الأستاذ ياسر الأحسني' },
      { subject: 'مشكاة المصابيح', teacher: 'الأستاذ عبد الرزاق الثقافي' },
      { subject: 'ألفية ابن مالك', teacher: 'الأستاذ عبد الرزاق الثقافي' },
      { subject: 'تفسير الجلالين', teacher: 'الأستاذ إسماعيل العدني' },
      { subject: 'مختصر المعاني', teacher: 'الأستاذ مصطفى الثقافي' },
      { subject: 'فتح المعين', teacher: 'الأستاذ ياسر الأحسني' },
      { subject: 'وقت الإستحمام والغسيل', teacher: '' },
      { subject: 'شرح التهذيب', teacher: 'الأستاذ الحافظ فضل العابد النعيمي' },
      { subject: '', teacher: '' },
      { subject: '', teacher: '' },
    ],
    // Official Semester 2 (Dec 2026 – May 2027)
    [
      { subject: 'ورقات / تحفة الإخوان', teacher: 'الأستاذ عبد الرزاق الثقافي' },
      { subject: 'جمع الجوامع', teacher: 'الأستاذ مدلاج الأحسني' },
      { subject: 'فتح المعين', teacher: 'الأستاذ ياسر الأحسني' },
      { subject: 'تفسير الجلالين', teacher: 'الأستاذ ياسر الأحسني' },
      { subject: 'مختصر المعاني', teacher: 'الأستاذ مصطفى الثقافي' },
      { subject: 'ألفية ابن مالك', teacher: 'الأستاذ عبد الرزاق الثقافي' },
      { subject: 'مشكاة المصابيح', teacher: 'الأستاذ عبد الحسيب الثقافي' },
      { subject: 'شرح التهذيب', teacher: 'الأستاذ الحافظ فضل العابد النعيمي' },
      { subject: '', teacher: '' },
      { subject: '', teacher: '' },
    ],
  ),
  'BS 1': buildDualSemesterSchedule(
    ARABIC_SENIOR_PERIOD_TIMINGS,
    // Semester 1 (2026-27)
    [
      { subject: 'مشكاة المصابيح', teacher: 'الأستاذ مصطفى الثقافي' },
      { subject: 'الإنشاء', teacher: 'الأستاذ ياسر الأحسني' },
      { subject: 'المدخل', teacher: 'الأستاذ إسماعيل العدني' },
      { subject: 'فتح المعين', teacher: 'الأستاذ الحافظ فضل العابد النعيمي' },
      { subject: 'ألفية ابن مالك', teacher: 'الأستاذ مدلاج الأحسني' },
      { subject: 'وقت الإستحمام والغسيل', teacher: '' },
      { subject: 'اللغة الأردية', teacher: 'الأستاذ إسماعيل العدني' },
      { subject: '', teacher: '' },
      { subject: '', teacher: '' },
      { subject: '', teacher: '' },
    ],
    // Official Semester 2 (Dec 2026 – May 2027)
    [
      { subject: 'مشكاة المصابيح', teacher: 'الأستاذ مصطفى الثقافي' },
      { subject: 'الإنشاء', teacher: 'الأستاذ ياسر الأحسني' },
      { subject: 'فتح المعين', teacher: 'الأستاذ الحافظ فضل العابد النعيمي' },
      { subject: 'اللغة الأردوية', teacher: 'الأستاذ عبد الحسيب الثقافي' },
      { subject: 'ألفية ابن مالك', teacher: 'الأستاذ مدلاج الأحسني' },
      { subject: 'جوهرة التوحيد / تصريح المنطق', teacher: 'الأستاذ ياسر الأحسني' },
      { subject: '', teacher: '' },
      { subject: '', teacher: '' },
      { subject: '', teacher: '' },
      { subject: '', teacher: '' },
    ],
  ),
  'HS 2A': buildDualSemesterSchedule(
    ARABIC_SENIOR_PERIOD_TIMINGS,
    // Semester 1 (2026-27)
    [
      { subject: 'SCHOOL CLASSES', teacher: '' },
      { subject: 'SCHOOL CLASSES', teacher: '' },
      { subject: 'SCHOOL CLASSES', teacher: '' },
      { subject: 'SCHOOL CLASSES', teacher: '' },
      { subject: 'SCHOOL CLASSES', teacher: '' },
      { subject: 'ألفية ابن مالك', teacher: 'الأستاذ الحافظ فضل العابد النعيمي' },
      { subject: 'المدخل', teacher: 'الأستاذ علاء الدين الأحسني' },
      { subject: 'فتح المعين', teacher: 'الأستاذ مصطفى الثقافي' },
      { subject: 'مشكاة المصابيح', teacher: 'الأستاذ عبد الرزاق الثقافي' },
      { subject: 'وقت الإستحمام أو قواعد الإملاء', teacher: 'الأستاذ مدلاج الأحسني' },
    ],
    // Official Semester 2 (Dec 2026 – May 2027)
    [
      { subject: 'SCHOOL CLASSES', teacher: '' },
      { subject: 'SCHOOL CLASSES', teacher: '' },
      { subject: 'SCHOOL CLASSES', teacher: '' },
      { subject: 'SCHOOL CLASSES', teacher: '' },
      { subject: 'SCHOOL CLASSES', teacher: '' },
      { subject: 'جوهرة التوحيد / تصريح المنطق', teacher: 'الأستاذ مدلاج الأحسني' },
      { subject: 'ألفية ابن مالك', teacher: 'الأستاذ الحافظ فضل العابد النعيمي' },
      { subject: 'فتح المعين', teacher: 'الأستاذ مصطفى الثقافي' },
      { subject: 'مشكاة المصابيح', teacher: 'الأستاذ عبد الرزاق الثقافي' },
      { subject: 'وقت الإستحمام والغسيل', teacher: '' },
    ],
  ),
  'HS 2B': buildDualSemesterSchedule(
    ARABIC_SENIOR_PERIOD_TIMINGS,
    // Semester 1 (2026-27)
    [
      { subject: 'SCHOOL CLASSES', teacher: '' },
      { subject: 'SCHOOL CLASSES', teacher: '' },
      { subject: 'SCHOOL CLASSES', teacher: '' },
      { subject: 'SCHOOL CLASSES', teacher: '' },
      { subject: 'SCHOOL CLASSES', teacher: '' },
      { subject: 'وقت الإستحمام والغسيل', teacher: '' },
      { subject: 'قطر الندى', teacher: 'الأستاذ مصطفى الثقافي' },
      { subject: 'خلاصة الفقه الإسلامية', teacher: 'الأستاذ عبد الرزاق الثقافي' },
      { subject: 'رياض الصالحين', teacher: 'الأستاذ مصطفى الثقافي' },
      { subject: 'اقرأ', teacher: 'الأستاذ ياسر الأحسني' },
    ],
    // Official Semester 2 (Dec 2026 – May 2027)
    [
      { subject: 'SCHOOL CLASSES', teacher: '' },
      { subject: 'SCHOOL CLASSES', teacher: '' },
      { subject: 'SCHOOL CLASSES', teacher: '' },
      { subject: 'SCHOOL CLASSES', teacher: '' },
      { subject: 'SCHOOL CLASSES', teacher: '' },
      { subject: 'قطر الندى', teacher: 'الأستاذ عبد الحسيب الثقافي' },
      { subject: 'اقرأ', teacher: 'الأستاذ عبد الرزاق الثقافي' },
      { subject: 'خلاصة الفقه الإسلامية', teacher: 'الأستاذ ياسر الأحسني' },
      { subject: 'رياض الصالحين', teacher: 'الأستاذ الحافظ فضل العابد النعيمي' },
      { subject: 'وقت الإستحمام والغسيل', teacher: '' },
    ],
  ),
  'HS 1': buildDualSemesterSchedule(
    ARABIC_SENIOR_PERIOD_TIMINGS,
    // Semester 1 (2026-27)
    [
      { subject: 'SCHOOL CLASSES', teacher: '' },
      { subject: 'SCHOOL CLASSES', teacher: '' },
      { subject: 'SCHOOL CLASSES', teacher: '' },
      { subject: 'SCHOOL CLASSES', teacher: '' },
      { subject: 'SCHOOL CLASSES', teacher: '' },
      { subject: 'قطر الندى', teacher: 'الأستاذ مصطفى الثقافي' },
      { subject: 'خلاصة الفقه', teacher: 'الأستاذ عبد الرزاق الثقافي' },
      { subject: 'سلسلة اللغة العربية', teacher: 'الأستاذ إسماعيل العدني' },
      { subject: 'رياض الصالحين', teacher: 'الأستاذ مصطفى الثقافي' },
      { subject: 'وقت الإستحمام والغسيل', teacher: '' },
    ],
    // Official Semester 2 (Dec 2026 – May 2027)
    [
      { subject: 'SCHOOL CLASSES', teacher: '' },
      { subject: 'SCHOOL CLASSES', teacher: '' },
      { subject: 'SCHOOL CLASSES', teacher: '' },
      { subject: 'SCHOOL CLASSES', teacher: '' },
      { subject: 'SCHOOL CLASSES', teacher: '' },
      { subject: 'قطر الندى', teacher: 'الأستاذ مصطفى الثقافي' },
      { subject: 'وقت الإستحمام والغسيل', teacher: '' },
      { subject: 'خلاصة الفقه الإسلامي', teacher: 'الأستاذ عبد الرزاق الثقافي' },
      { subject: 'رياض الصالحين', teacher: 'الأستاذ الحافظ فضل العابد النعيمي' },
      { subject: 'سلسلة', teacher: 'الأستاذ عبد الحسيب الثقافي' },
    ],
  ),
  '10th': buildDualSemesterSchedule(
    TENTH_PERIOD_TIMINGS,
    // Semester 1 (2026-27)
    [
      { subject: 'كتاب النحو', teacher: 'الأستاذ عبد الرزاق الثقافي' },
      { subject: 'خلاصة الفقه الإسلامية', teacher: 'الأستاذ فواز الثقافي' },
      { subject: 'الرياضة', teacher: '' },
      { subject: 'الإستحمام والغسيل والفطور', teacher: '' },
      { subject: 'الصرف', teacher: 'الأستاذ الحافظ فضل العابد النعيمي' },
    ],
    // Official Semester 2 (Dec 2026 – May 2027)
    [
      { subject: 'خلاصة الفقه الإسلامي', teacher: 'الأستاذ فواز الثقافي' },
      { subject: 'قطر الندى', teacher: 'الأستاذ مدلاج الأحسني' },
      { subject: 'الإستحمام', teacher: '' },
      { subject: '', teacher: '' },
      { subject: '', teacher: '' },
    ],
  ),
  '9th': buildDualSemesterSchedule(
    NINTH_PERIOD_TIMINGS,
    // Semester 1 (2026-27)
    [
      { subject: 'خلاصة الفقه الإسلامية', teacher: 'الأستاذ فواز الثقافي' },
      { subject: 'الرياضة', teacher: '' },
      { subject: 'الإستحمام والغسيل والفطور', teacher: '' },
      { subject: 'الصرف', teacher: 'الأستاذ الحافظ فضل العابد النعيمي' },
      { subject: 'كتاب النحو', teacher: 'الأستاذ مدلاج الأحسني' },
    ],
    // Official Semester 2 (Dec 2026 – May 2027)
    [
      { subject: 'خلاصة الفقه الإسلامية', teacher: 'الأستاذ عاصف الثقافي' },
      { subject: 'الرياضة والإستحمام', teacher: '' },
      { subject: 'الفطور وصلاة الضحى', teacher: '' },
      { subject: 'سلسلة / تدريب قطر الندى', teacher: 'الأستاذ عبد الحسيب الثقافي' },
      { subject: 'قطر الندى', teacher: 'الأستاذ مدلاج الأحسني' },
    ],
  ),
  '8th': buildDualSemesterSchedule(
    ARABIC_JUNIOR_HS_PERIOD_TIMINGS,
    // Semester 1 (2026-27)
    [
      { subject: 'الرياضة والإستحمام', teacher: '' },
      { subject: 'الصرف', teacher: 'الأستاذ الحافظ فضل العابد النعيمي' },
      { subject: 'الفطور', teacher: '' },
      { subject: 'خلاصة الفقه الإسلامية', teacher: 'الأستاذ هاشم الثقافي' },
      { subject: 'كتاب النحو', teacher: 'الأستاذ عبد الرزاق الثقافي' },
    ],
    // Official Semester 2 (Dec 2026 – May 2027)
    [
      { subject: 'الرياضة والإستحمام', teacher: '' },
      { subject: 'الصرف', teacher: 'الأستاذ الحافظ فضل العابد النعيمي' },
      { subject: 'الفطور وصلاة الضحى', teacher: '' },
      { subject: 'خلاصة الفقه الإسلامية', teacher: 'الأستاذ هاشم الثقافي' },
      { subject: 'كتاب النحو', teacher: 'الأستاذ عبد الرزاق الثقافي' },
    ],
  ),
}

export function getClassSemesterTimetableByClassName(className: string): ClassSemesterTimetable {
  const key = normalizeClassName(className)
  return CLASS_SEMESTER_SCHEDULES[key] ?? CLASS_SEMESTER_SCHEDULES['BS 3']
}

export function getClassSemesterTimetable(student: Student): ClassSemesterTimetable {
  return getClassSemesterTimetableByClassName(student.className)
}

export const EXAM_RESULTS_URL = 'https://jamiathulhind.com/index.php'

export type UsthadScheduledPeriodSlot = {
  className: string
  periodIndex: number
  periodLabel: string
  time: string
  subject: string
  teacher: string
}

export function isNonTeachingTimetableSlot(
  slot?: { subject?: string; teacher?: string } | null,
): boolean {
  if (!slot) return true
  const subjRaw = normalizeArabicTimetableText(slot.subject)
  const teachRaw = String(slot.teacher || '').trim()
  const subj = subjRaw.toLowerCase()
  const teach = teachRaw.toLowerCase()
  if (!subj) return true
  if (subj === 'school classes' || subj.startsWith('school classes')) return true

  const nonTeachingKeywords = ['refreshment', 'no one', 'break', 'free period']
  if (
    nonTeachingKeywords.some(
      (kw) => subj === kw || teach === kw || subj.startsWith(`${kw} `) || teach.startsWith(`${kw} `),
    )
  ) {
    return true
  }

  // Arabic routine / break periods (no teacher assigned)
  const arabicRoutineExact = [
    'الإستحمام',
    'وقت الإستحمام',
    'وقت الإستحمام والغسيل',
    'الرياضة والإستحمام',
    'الإستحمام والغسيل والفطور',
    'الرياضة',
    'الفطور',
    'الفطور وصلاة الضحى',
  ]
  const subjStrippedDiacritics = subjRaw.replace(/[\u064B-\u065F\u0670]/g, '').trim()
  if (!teachRaw && arabicRoutineExact.includes(subjStrippedDiacritics)) {
    return true
  }
  if (!teachRaw && (subjStrippedDiacritics.includes('الإستحمام') || subjStrippedDiacritics.includes('الفطور'))) {
    return true
  }
  return false
}

export function parseTimetableStartMinutes(timeRange: string): number {
  const startPart = String(timeRange || '').split(/[–—-]|to/i)[0]?.trim() || ''
  const match = startPart.match(/^(\d{1,2}):(\d{2})\s*(am|pm)?/i)
  if (!match) return 9999
  let hour = Number.parseInt(match[1], 10)
  const minute = Number.parseInt(match[2], 10) || 0
  const mer = (match[3] || '').toLowerCase()
  if (mer === 'pm' && hour < 12) hour += 12
  else if (mer === 'am' && hour === 12) hour = 0
  return hour * 60 + minute
}
