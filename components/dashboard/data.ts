import {
  arrayUnion,
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore'
import {
  onValue,
  ref as rtdbRef,
  remove as rtdbRemove,
  set as rtdbSet,
} from 'firebase/database'
import {
  db,
  handleFirestoreError,
  OperationType,
  rtdb,
  RTDB_DATABASE_URL,
  sanitizeRtdbKey,
} from '@/src/lib/firebase'
import { getPortalAuthHeaders } from '@/lib/portal-session-client'
import {
  hashPassword,
  isHashedPassword,
  purgeLegacyPlaintextPasswordStorage,
  verifyPasswordHash,
} from '@/lib/password-hash'
import {
  buildRecordedPeriodAlarmKey,
  getUnrecordedSlotsForDate,
  isPeriodAttendanceRecorded,
  normalizeClassName,
} from '@/components/dashboard/period-attendance-helpers'
import {
  getNativeAndroidDeliveredNotificationIds,
  isAndroidNativeApp,
  markNativeAndroidNotificationSeen,
} from '@/lib/mobile-pdf'

export {
  buildRecordedPeriodAlarmKey,
  getUnrecordedSlotsForDate,
  isPeriodAttendanceRecorded,
  normalizeClassName,
}

import {
  ACADEMY_CLASSES,
  ALL_MONTH_NAMES,
  ALL_MONTH_SHORT_NAMES,
  MONTHS_META,
  STUDENT_AVATAR_BY_ADMISSION_NO,
  buildMonthMetaForId,
  buildStudentMonthlyAttendance,
  findStudentByAdmissionNo,
  getAvailableYears,
  getYearMonthsMeta,
  normalizeAdmissionKey,
  parseMonthId,
  students,
  toMonthId,
  type AcademyClassInfo,
  type MonthMeta,
  type MonthlyAttendance,
  type Student,
} from '@/components/dashboard/campus-rosters'

export * from '@/components/dashboard/campus-rosters'
import {
  ALL_ACADEMY_CLASS_NAMES,
  ARABIC_JUNIOR_HS_PERIOD_TIMINGS,
  ARABIC_SENIOR_PERIOD_TIMINGS,
  BS_DEGREE_CLASS_NAMES,
  CLASS_SEMESTER_SCHEDULES,
  HIGH_SCHOOL_CLASS_NAMES,
  TIMETABLE_ARABIC_USTHADS,
  compareAcademyClassOrder,
  formatTargetClassesBadge,
  getClassSemesterTimetableByClassName,
  isHsMergedSchoolClass,
  isJuniorSecondaryFivePeriodClass,
  isNonTeachingTimetableSlot,
  normalizeArabicTimetableText,
  parseTimetableStartMinutes,
  sanitizeTimetableTeacher,
  type ClassSemesterTimetable,
  type PeriodTiming,
  type TimetableSlot,
  type UsthadScheduledPeriodSlot,
} from '@/components/dashboard/campus-timetable-data'
import {
  ACADEMY_ASSISTANT_MANAGER,
  ACADEMY_MANAGER,
  CLASS_USTHADS,
  OFFICIAL_CLASS_USTHADS,
  SHAIKHUNA_HAMZA_USTHAD,
  type ClassUsthad,
  type InstitutionManagerProfile,
  type SupremeScholarProfile,
} from '@/components/dashboard/campus-staff-data'

export * from '@/components/dashboard/campus-timetable-data'
export * from '@/components/dashboard/campus-staff-data'

export type HolidayDeductionScope = 'open-days' | 'working-days'

export type OfficialHolidayMeta = {
  isOfficialHoliday: boolean
  holidayType:
    | 'monthly-second-saturday'
    | 'festival-celebration'
    | 'festival-holiday'
    | 'class-leave'
    | 'program-leave'
    | 'study-leave'
    | 'custom-holiday'
  /**
   * 'open-days'    -> Campus/Hostel closed (students depart home). Reduces Open Days & locks periods as Official Leave.
   * 'working-days' -> Campus remains OPEN, regular classes suspended (e.g. Gulzar Program Leave, Study Leave).
   *                   Open Days stays unchanged; reduces Working Days & locks periods as Official Leave.
   */
  deductionScope?: HolidayDeductionScope
  monthId: string // e.g. '2026-11'
  departureDate: string // e.g. 'Friday, 13 Nov 2026'
  departureTime: string // e.g. '09:30 AM (Morning)' or '12:45 PM (After Jumu’ah)'
  returnDate: string // e.g. 'Monday, 16 Nov 2026'
  returnTime: string // e.g. '07:30 AM (Before Period 1)'
  holidayDaysDeducted: number
  announcedBy: string // e.g. 'Principal • ICS Academy' or Usthad name
  /** Optional list of target className strings (e.g. ['BS 3 • Batch 07']). Empty or ['ALL'] means all 11 batches. */
  targetClasses?: string[]
  /** Per-class return roll-call clearance keyed by canonical className (e.g. 'BS 1'). */
  returnRollCalls?: Record<string, HolidayClassReturnRollCall>
  /** Usthad return roll-call clearance for this notice (independent of per-class student roll-calls). */
  usthadReturnRollCall?: HolidayUsthadReturnRollCall
}

export interface HolidayClassReturnRollCall {
  recordedAtMs: number
  recordedById: string
  recordedByName: string
  recordedByRole: string
  unreturnedStudentIds: string[]
}

export interface HolidayUsthadReturnRollCall {
  recordedAtMs: number
  recordedById: string
  recordedByName: string
  recordedByRole: string
  unreturnedUsthadIds: string[]
}

export function resolveHolidayDeductionScope(
  meta?: OfficialHolidayMeta | null,
): HolidayDeductionScope {
  if (meta?.deductionScope === 'working-days' || meta?.deductionScope === 'open-days') {
    return meta.deductionScope
  }
  if (
    meta?.holidayType === 'program-leave' ||
    meta?.holidayType === 'study-leave' ||
    meta?.holidayType === 'class-leave'
  ) {
    return 'working-days'
  }
  return 'open-days'
}

export function getHolidayClassificationLabel(
  holidayType?: OfficialHolidayMeta['holidayType'],
): string {
  switch (holidayType) {
    case 'monthly-second-saturday':
      return 'Monthly 2nd Saturday Leave'
    case 'festival-celebration':
    case 'festival-holiday':
      return 'Festival / Special Holiday'
    case 'program-leave':
      return 'Program Leave (e.g. Gulzar / Campus Fest)'
    case 'study-leave':
      return 'Study Leave'
    case 'class-leave':
      return 'Class Leave Notice'
    case 'custom-holiday':
    default:
      return 'Official Campus Leave'
  }
}

export function calculateHolidaySpanDays(
  departureDateIso: string,
  departureTime24: string,
  returnDateIso: string,
  returnTime24: string,
  deductionScope: HolidayDeductionScope = 'open-days',
): number {
  const dep = parseHolidayDateString(departureDateIso)
  const ret = parseHolidayDateString(returnDateIso)
  if (!dep || !ret) return 1
  const depUtc = Date.UTC(dep.year, dep.month - 1, dep.day)
  const retUtc = Date.UTC(ret.year, ret.month - 1, ret.day)
  if (retUtc < depUtc) return 1
  const diffDays = Math.round((retUtc - depUtc) / (24 * 60 * 60 * 1000))
  if (diffDays === 0) return 1
  const retMins = parseHolidayTimeToMinutes(returnTime24, 17 * 60)
  if (deductionScope === 'working-days') {
    // Campus open program/study leave (e.g. 14 Dec 07:30 AM -> 15 Dec 05:00 PM = 2 days)
    return Math.max(1, Math.min(25, retMins >= 11 * 60 ? diffDays + 1 : diffDays))
  }
  // Campus closed departure -> return (e.g. 14 Dec 12:45 PM -> 17 Dec 07:30 AM = 3 days)
  const depMins = parseHolidayTimeToMinutes(departureTime24, 12 * 60 + 45)
  const extraFullDay = depMins <= 8 * 60 && retMins >= 16 * 60 ? 1 : 0
  return Math.max(1, Math.min(25, diffDays + extraFullDay))
}

export type Notice = {
  id: string
  date: string
  category: 'Exam' | 'Event' | 'Hostel' | 'Academic'
  pinned?: boolean
  title: string
  body: string
  holidayMeta?: OfficialHolidayMeta
  /** Optional list of target className strings. Empty/undefined or ['ALL'] means all 11 batches. */
  targetClasses?: string[]
}


export function getNoticeTargetClasses(notice: Notice): string[] {
  const raw = notice.targetClasses ?? notice.holidayMeta?.targetClasses
  if (!raw || !Array.isArray(raw) || raw.length === 0 || raw.includes('ALL')) {
    return []
  }
  return raw.map((c) => normalizeClassName(c))
}

export function isNoticeVisibleForClass(notice: Notice, studentClass?: string): boolean {
  if (!studentClass || studentClass === 'ALL') return true
  const targets = getNoticeTargetClasses(notice)
  if (targets.length === 0) return true
  return targets.includes(normalizeClassName(studentClass))
}


export const notices: Notice[] = []


export {
  libraryBooks,
  libraryKitabs,
  libraryGeneralBooks,
  KITAB_CATEGORIES,
  BOOK_CATEGORIES,
  KITABS_COUNT,
  BOOKS_COUNT,
  type LibraryBook,
  type LibraryItemType,
} from '@/components/dashboard/library-catalog-data'


/** Active semester configured by the Principal (1 or 2) */
export let CURRENT_SEMESTER: 1 | 2 = 2

export function getActiveSemester(): 1 | 2 {
  return CURRENT_SEMESTER
}


export function isAssistantManagerUsthad(usthadId?: string | null): boolean {
  if (!usthadId) return false
  const canonical = getCanonicalUsthadId(String(usthadId))
  return (
    canonical === (ACADEMY_ASSISTANT_MANAGER.usthadId || 'usthad-08') ||
    String(usthadId) === ACADEMY_ASSISTANT_MANAGER.id
  )
}

export function getLiveAssistantManagerProfile(): InstitutionManagerProfile {
  const liveUsthad = OFFICIAL_CLASS_USTHADS.find(
    (u) => getCanonicalUsthadId(u.id) === (ACADEMY_ASSISTANT_MANAGER.usthadId || 'usthad-08'),
  )
  return {
    ...ACADEMY_ASSISTANT_MANAGER,
    staffId: liveUsthad?.staffId || ACADEMY_ASSISTANT_MANAGER.staffId,
    name: liveUsthad?.name || ACADEMY_ASSISTANT_MANAGER.name,
  }
}

export function getActiveLoggedInManager(): InstitutionManagerProfile {
  if (typeof window !== 'undefined') {
    try {
      const storedManagerId = window.localStorage.getItem('loggedInManagerId') || ''
      if (
        storedManagerId === ACADEMY_ASSISTANT_MANAGER.id ||
        isAssistantManagerUsthad(storedManagerId)
      ) {
        return getLiveAssistantManagerProfile()
      }
    } catch {
      // Ignore storage access errors
    }
  }
  return ACADEMY_MANAGER
}

export async function authenticateInstitutionManager(
  identifier: string,
  password: string,
): Promise<InstitutionManagerProfile | undefined> {
  const cleanedId = normalizeAdmissionKey(identifier)
  const cleanPwd = String(password || '').trim()
  if (!cleanedId || !cleanPwd) return undefined

  // 1. Primary Institution Manager (Usthad Naeem Saqafi)
  const activeMgrKey = normalizeAdmissionKey(ACADEMY_MANAGER.staffId || 'MGR-001')
  const validMgrIds = new Set<string>([activeMgrKey])
  if (activeMgrKey === 'MGR001') {
    validMgrIds.add('MGR001')
    validMgrIds.add('MGR1')
    validMgrIds.add('INST001')
    validMgrIds.add('INST1')
    validMgrIds.add('MANAGER')
    validMgrIds.add('INSTITUTION')
  }
  if (validMgrIds.has(cleanedId)) {
    const ok = await verifyAccountPassword('manager', cleanPwd, ACADEMY_MANAGER.defaultPassword)
    if (ok) {
      return ACADEMY_MANAGER
    }
    return undefined
  }

  // 2. Assistant Manager (Usthad Alavudheen Ahsani — UST-08)
  const liveAssistant = getLiveAssistantManagerProfile()
  const assistantCanonicalId = liveAssistant.usthadId || 'usthad-08'
  const activeAssistantKey = normalizeAdmissionKey(liveAssistant.staffId || 'UST-08')
  const validAssistantIds = new Set<string>([
    activeAssistantKey,
    'UST08',
    'UST8',
    'AMGR001',
    'AMGR1',
    'MGR002',
    'MGR2',
    'ASSISTANTMANAGER',
    'ASSTMANAGER',
    'ALAVUDHEEN',
  ])
  const trimmedLower = String(identifier || '').trim().toLowerCase()
  const matchesAssistant =
    validAssistantIds.has(cleanedId) ||
    trimmedLower.includes('alavudheen')
  if (matchesAssistant) {
    const ok = await verifyAccountPassword(assistantCanonicalId, cleanPwd)
    if (ok) {
      return liveAssistant
    }
  }

  return undefined
}


function normalizeUsthadNameToken(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/\bmidhlaj\b/g, 'midlaj')
    .replace(/\b(usthad|ustad|muhammed|mohammed|hafiz|shaikhuna|shakhuna|manhappatta)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function extractPersonalUsthadTokens(raw: string): string[] {
  return String(raw || '')
    .toLowerCase()
    .replace(/\bmidhlaj\b/g, 'midlaj')
    .replace(
      /\b(usthad|ustad|muhammed|mohammed|hafiz|shaikhuna|shakhuna|manhappatta|abdu|abdul|saqafi|ahsani|naeemi|hudawi|faizy)\b/g,
      ' ',
    )
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((w) => w.length >= 3)
}

function normalizeArabicUsthadKey(raw: string): string {
  return String(raw || '')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/الاستاذ|استاذ/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

const ARABIC_USTHAD_TO_ID_MAP: Array<{ keywords: string[]; usthadId: string }> = [
  { keywords: ['ياسر'], usthadId: 'usthad-07' },
  { keywords: ['فضل العابد', 'فضل'], usthadId: 'usthad-05' },
  { keywords: ['مصطفي', 'مصطفى'], usthadId: 'usthad-11' },
  { keywords: ['مدلاج'], usthadId: 'usthad-13' },
  { keywords: ['عبد الرزاق', 'الرزاق', 'رزاق'], usthadId: 'usthad-06' },
  { keywords: ['فواز'], usthadId: 'usthad-12' },
  { keywords: ['عاصف'], usthadId: 'usthad-09' },
  { keywords: ['عبد الحسيب', 'الحسيب', 'حسيب'], usthadId: 'usthad-15' },
  { keywords: ['علاء الدين', 'علاء'], usthadId: 'usthad-08' },
  { keywords: ['هاشم'], usthadId: 'usthad-14' },
  { keywords: ['نعيم'], usthadId: 'manager-naeem-saqafi' },
]

export function matchArabicTeacherToUsthadId(teacherName: string): string | undefined {
  const normAr = normalizeArabicUsthadKey(teacherName)
  if (!normAr) return undefined
  if (normAr.includes('شيخنا')) return 'shaikhuna-hamza-usthad'
  for (const entry of ARABIC_USTHAD_TO_ID_MAP) {
    if (entry.keywords.some((kw) => normAr.includes(normalizeArabicUsthadKey(kw)))) {
      return entry.usthadId
    }
  }
  return undefined
}

export function doesUsthadMatchTeacherName(
  usthad: Pick<ClassUsthad, 'id' | 'staffId' | 'name' | 'shortName'>,
  teacherName: string,
): boolean {
  if (!usthad || !teacherName) return false
  const rawTrimmed = String(teacherName).trim()
  const rawLower = rawTrimmed.toLowerCase()
  if (
    !rawLower ||
    rawLower === 'no one' ||
    rawLower === 'refreshment' ||
    rawLower === 'break' ||
    rawLower === '—' ||
    rawLower.includes('shaikhuna') ||
    rawLower.includes('shakhuna') ||
    rawTrimmed.includes('شيخنا')
  ) {
    return false
  }

  // Arabic Usthad name match (used inside Arabic timetables)
  if (/[\u0600-\u06FF]/.test(rawTrimmed)) {
    const matchedArabicId = matchArabicTeacherToUsthadId(rawTrimmed)
    if (matchedArabicId) {
      const canonicalUsthadId = getCanonicalUsthadId(usthad.id)
      return canonicalUsthadId === matchedArabicId || usthad.id === matchedArabicId
    }
    return false
  }

  const tNorm = normalizeUsthadNameToken(teacherName)
  const uNorm = normalizeUsthadNameToken(usthad.name || usthad.shortName)
  if (!tNorm || !uNorm) return false
  if (tNorm === uNorm) return true
  if (tNorm.includes(uNorm) || uNorm.includes(tNorm)) return true

  const tTokens = extractPersonalUsthadTokens(teacherName)
  const uTokens = extractPersonalUsthadTokens(usthad.name || usthad.shortName)
  if (tTokens.length === 0 || uTokens.length === 0) return false

  return tTokens.some((tTok) =>
    uTokens.some(
      (uTok) =>
        tTok === uTok ||
        (Math.min(tTok.length, uTok.length) >= 4 &&
          (tTok.startsWith(uTok) || uTok.startsWith(tTok))),
    ),
  )
}

export function findUsthadForTeacherName(teacherName: string): ClassUsthad | undefined {
  if (!teacherName) return undefined
  return OFFICIAL_CLASS_USTHADS.find((u) => doesUsthadMatchTeacherName(u, teacherName))
}

export function getUsthadScheduledPeriodsAcrossClasses(
  usthad: Pick<ClassUsthad, 'id' | 'staffId' | 'name' | 'shortName'>,
  semester: 1 | 2 = CURRENT_SEMESTER,
): UsthadScheduledPeriodSlot[] {
  const result: UsthadScheduledPeriodSlot[] = []
  const allClassKeys = Array.from(
    new Set([...ALL_ACADEMY_CLASS_NAMES, ...Object.keys(CLASS_SEMESTER_SCHEDULES)]),
  )
  for (const className of allClassKeys) {
    const schedule = CLASS_SEMESTER_SCHEDULES[className]
    if (!schedule) continue
    const slots = semester === 1 ? schedule.semester1 : schedule.semester2
    schedule.periods.forEach((p, idx) => {
      const slot = slots[idx]
      if (!slot || isNonTeachingTimetableSlot(slot)) return
      if (doesUsthadMatchTeacherName(usthad, slot.teacher)) {
        result.push({
          className,
          periodIndex: idx + 1,
          periodLabel: p.label,
          time: p.time,
          subject: slot.subject,
          teacher: slot.teacher,
        })
      }
    })
  }
  return result.sort((a, b) => {
    const diff = parseTimetableStartMinutes(a.time) - parseTimetableStartMinutes(b.time)
    if (diff !== 0) return diff
    return compareAcademyClassOrder(a.className, b.className)
  })
}

export interface UsthadEffectivePeriodSlot extends UsthadScheduledPeriodSlot {
  isSubstituteSlot?: boolean
  assignedBy?: string
  substitutedToUsthad?: {
    usthadId: string
    usthadName: string
    assignedBy: string
  }
}

/**
 * Returns an Usthad's effective teaching periods for a specific YYYY-MM-DD date:
 * 1. All regular timetable periods (annotated with `substitutedToUsthad` if handed over to a substitute on `dateIso`).
 * 2. Any temporary Substitute periods assigned to this Usthad on `dateIso` (marked `isSubstituteSlot: true`).
 */
export function getUsthadEffectivePeriodsForDate(
  usthad: Pick<ClassUsthad, 'id' | 'staffId' | 'name' | 'shortName'>,
  dateIso: string,
  semester: 1 | 2 = CURRENT_SEMESTER,
  periodSubmissionsMap?: Record<string, PeriodAttendanceSubmission>,
): UsthadEffectivePeriodSlot[] {
  const canonicalSelfId = getCanonicalUsthadId(usthad.id)
  const submissions = periodSubmissionsMap ?? loadPeriodAttendanceSubmissions()
  const baseSlots = getUsthadScheduledPeriodsAcrossClasses(usthad, semester)
  const result: UsthadEffectivePeriodSlot[] = []
  const seenKeys = new Set<string>()

  for (const slot of baseSlots) {
    const subKey = `${dateIso}__${slot.className}__${slot.periodIndex}`
    const existingSub = submissions[subKey]
    const subUsthad = existingSub?.sessionStatus === 'substituted' ? existingSub.substituteUsthad : undefined
    const subCanonicalId = subUsthad?.usthadId ? getCanonicalUsthadId(subUsthad.usthadId) : ''
    const handedOver = Boolean(subUsthad && subCanonicalId && subCanonicalId !== canonicalSelfId)

    seenKeys.add(`${slot.className}__${slot.periodIndex}`)
    result.push({
      ...slot,
      isSubstituteSlot: false,
      ...(handedOver && subUsthad
        ? {
            substitutedToUsthad: {
              usthadId: subCanonicalId,
              usthadName: subUsthad.usthadName,
              assignedBy: subUsthad.assignedBy,
            },
          }
        : {}),
    })
  }

  for (const sub of Object.values(submissions)) {
    if (!sub || sub.date !== dateIso) continue
    if (sub.sessionStatus !== 'substituted' || !sub.substituteUsthad?.usthadId) continue
    const assignedCanonicalId = getCanonicalUsthadId(sub.substituteUsthad.usthadId)
    if (!assignedCanonicalId || assignedCanonicalId !== canonicalSelfId) continue

    const normClass = normalizeClassName(sub.className)
    const dedupKey = `${normClass}__${sub.periodIndex}`
    if (seenKeys.has(dedupKey)) continue
    seenKeys.add(dedupKey)

    const schedule = CLASS_SEMESTER_SCHEDULES[normClass]
    const periodDef = schedule?.periods[sub.periodIndex - 1]
    const slotDef = schedule
      ? (semester === 1 ? schedule.semester1 : schedule.semester2)[sub.periodIndex - 1]
      : undefined

    result.push({
      className: normClass,
      periodIndex: sub.periodIndex,
      periodLabel: sub.periodLabel || periodDef?.label || `Period ${sub.periodIndex}`,
      time: sub.periodTime || periodDef?.time || '',
      subject: sub.subject || slotDef?.subject || 'Scheduled Class',
      teacher: sub.teacher || slotDef?.teacher || '',
      isSubstituteSlot: true,
      assignedBy: sub.substituteUsthad.assignedBy || 'Academy Staff',
    })
  }

  return result.sort((a, b) => {
    const diff = parseTimetableStartMinutes(a.time) - parseTimetableStartMinutes(b.time)
    if (diff !== 0) return diff
    return compareAcademyClassOrder(a.className, b.className)
  })
}

export function getUsthadTeachingClasses(
  usthad: ClassUsthad,
  semester: 1 | 2 = CURRENT_SEMESTER,
): string[] {
  const seen = new Set<string>()
  const addClass = (c?: string) => {
    if (!c) return
    const norm = normalizeClassName(c)
    if (CLASS_SEMESTER_SCHEDULES[norm]) {
      seen.add(norm)
    }
  }
  if (usthad.teachingBatches && usthad.teachingBatches.length > 0) {
    usthad.teachingBatches.forEach(addClass)
  }
  addClass(usthad.className)
  const scheduled = getUsthadScheduledPeriodsAcrossClasses(usthad, semester)
  scheduled.forEach((slot) => addClass(slot.className))
  return Array.from(seen).sort(compareAcademyClassOrder)
}

export function getAssignedClassesForUsthad(
  usthad: Pick<ClassUsthad, 'id' | 'staffId' | 'name'>,
): string[] {
  if (!usthad) return []
  const targetStaffKey = normalizeAdmissionKey(usthad.staffId)
  const assignedSet = new Set<string>()
  for (const cu of CLASS_USTHADS) {
    if (!cu.staffId || cu.id.startsWith('unassigned-')) continue
    const cuStaffKey = normalizeAdmissionKey(cu.staffId)
    if (
      cu.id === usthad.id ||
      (targetStaffKey && cuStaffKey && targetStaffKey === cuStaffKey)
    ) {
      assignedSet.add(normalizeClassName(cu.className))
    }
  }
  return ALL_ACADEMY_CLASS_NAMES.filter((cls) => assignedSet.has(cls))
}

export function isUsthadAssignedClassUsthadOfBatch(
  usthad: Pick<ClassUsthad, 'id' | 'staffId' | 'name' | 'shortName'>,
  className: string,
): boolean {
  if (!usthad || !className) return false
  const norm = normalizeClassName(className)
  const classUsthadEntry = CLASS_USTHADS.find((c) => normalizeClassName(c.className) === norm)
  if (
    !classUsthadEntry ||
    !classUsthadEntry.staffId ||
    classUsthadEntry.id.startsWith('unassigned-')
  ) {
    return false
  }
  const uStaff = normalizeAdmissionKey(usthad.staffId)
  const cStaff = normalizeAdmissionKey(classUsthadEntry.staffId)
  if (uStaff && cStaff && uStaff === cStaff) return true
  return doesUsthadMatchTeacherName(usthad, classUsthadEntry.name)
}

/**
 * Strictly ONLY the Institution Manager-appointed Principal, Swadr, and Staff Secretary
 * hold authority to register student leave/return and grant student leave permissions
 * across all classes in ICS Academy Manhappatta.
 */
export function hasInstitutionWideLeaveAuthority(
  usthad?: Pick<
    ClassUsthad,
    'id' | 'staffId' | 'name' | 'institutionalRole' | 'isPrincipalRole'
  > | null,
): boolean {
  if (!usthad) return false
  if (usthad.isPrincipalRole || usthad.institutionalRole === 'Principal') return true
  const canonicalId = getCanonicalUsthadId(usthad.id)
  if (canonicalId && canonicalId === getCanonicalUsthadId(ACADEMY_PRINCIPAL.usthadId)) {
    return true
  }
  if (isUsthadSwadr(usthad)) return true
  if (isUsthadStaffSecretary(usthad)) return true
  return false
}

/**
 * Compatibility alias delegating to institution-wide leave authority
 * (Manager-appointed Principal, Swadr, and Staff Secretary).
 */
export function hasExtendedTeachingClassLeaveAuthority(
  usthad?: Pick<
    ClassUsthad,
    'id' | 'staffId' | 'name' | 'institutionalRole' | 'isPrincipalRole'
  > | null,
): boolean {
  return hasInstitutionWideLeaveAuthority(usthad)
}

export function getUsthadLeaveAuthorizedClasses(
  usthad: ClassUsthad | null | undefined,
  _semester: 1 | 2 = CURRENT_SEMESTER,
): string[] {
  if (!usthad) return []
  if (hasInstitutionWideLeaveAuthority(usthad)) {
    return [...ALL_ACADEMY_CLASS_NAMES]
  }
  // Class Usthads can register leave & return for their own assigned class(es);
  // subject-only Usthads (no assigned Class Usthad batch) return [].
  return getAssignedClassesForUsthad(usthad)
}

export function canUsthadManageLeaveForClass(
  usthad: ClassUsthad | null | undefined,
  className: string,
  _semester: 1 | 2 = CURRENT_SEMESTER,
): boolean {
  if (!usthad || !className) return false
  if (hasInstitutionWideLeaveAuthority(usthad)) return true
  return isUsthadAssignedClassUsthadOfBatch(usthad, className)
}

export function findUsthadByStaffId(identifier: string): ClassUsthad | undefined {
  const cleaned = normalizeAdmissionKey(identifier)
  if (!cleaned) return undefined

  // Explicitly block Manager (Naeem Usthad) and Shaikhuna Hamza Usthad from Class Usthad login,
  // as neither is a Class Usthad and neither has a login ID.
  if (
    cleaned.includes('NAEEM') ||
    cleaned === 'MANAGER' ||
    cleaned.includes('SHAIKHUNA') ||
    cleaned.includes('HAMZA')
  ) {
    return undefined
  }

  // 1. Direct match on staffId across official Usthads & class assignments (e.g. "UST-05", "UST-06", "UST-07", "UST-14")
  const exactOfficial = OFFICIAL_CLASS_USTHADS.find(
    (u) => normalizeAdmissionKey(u.staffId) === cleaned,
  )
  if (exactOfficial) return exactOfficial

  const exactClassUsthad = CLASS_USTHADS.find(
    (u) => normalizeAdmissionKey(u.staffId) === cleaned,
  )
  if (exactClassUsthad) return exactClassUsthad

  // 2. Support Principal ID / Name logging in as Class Usthad (since Principal is also a Class Usthad)
  if (
    cleaned === 'ADM001' ||
    cleaned === 'ADM1' ||
    cleaned === 'PRINCIPAL' ||
    cleaned === 'PRICIPAL' ||
    cleaned.includes('YASIR')
  ) {
    return OFFICIAL_CLASS_USTHADS.find((u) => u.isPrincipalRole)
  }

  // 3. Support matching by Class Usthad name or Swadr title
  if (
    cleaned.includes('ABID') ||
    cleaned.includes('FAZL') ||
    cleaned.includes('NAEEMI') ||
    cleaned === 'SWADR' ||
    cleaned === 'SADR'
  ) {
    return OFFICIAL_CLASS_USTHADS.find((u) => u.institutionalRole === 'Swadr')
  }
  const byName = OFFICIAL_CLASS_USTHADS.find((u) =>
    normalizeAdmissionKey(u.name).includes(cleaned),
  )
  if (byName && cleaned.length >= 4) return byName

  // 4. Match TCH-XX or batch number (e.g. "TCH07", "BATCH07", "07", "7")
  const digits = cleaned.replace(/[^0-9]/g, '')
  if (digits) {
    const padded = digits.padStart(2, '0')
    const byBatch =
      CLASS_USTHADS.find((u) => u.batchCode === padded || u.batchCode === digits) ??
      OFFICIAL_CLASS_USTHADS.find((u) => u.batchCode === padded || u.batchCode === digits)
    if (byBatch) return byBatch
  }

  // 5. Support default placeholder "TCH-0217" -> defaults to Principal/Class Usthad (BS 3 • Batch 07)
  if (cleaned === 'TCH0217' || cleaned === 'USTHAD' || cleaned === 'TEACHER') {
    return OFFICIAL_CLASS_USTHADS[0]
  }

  return undefined
}

export function getCanonicalUsthadId(rawId?: string): string {
  const cleaned = (rawId ?? '').trim()
  if (!cleaned) return ''
  if (cleaned === 'usthad-10' || cleaned === 'usthad-10b') {
    return 'usthad-06'
  }
  if (cleaned === 'usthad-07-bs1' || cleaned.startsWith('usthad-07-')) {
    return 'usthad-07'
  }
  const directOfficial = OFFICIAL_CLASS_USTHADS.find((u) => u.id === cleaned)
  if (directOfficial) return directOfficial.id
  const prefixOfficial = OFFICIAL_CLASS_USTHADS.find((u) =>
    cleaned.startsWith(`${u.id}-`),
  )
  if (prefixOfficial) return prefixOfficial.id
  const classSlot = CLASS_USTHADS.find((u) => u.id === cleaned)
  if (classSlot) {
    const matchedOfficial = OFFICIAL_CLASS_USTHADS.find(
      (u) =>
        normalizeAdmissionKey(u.staffId) === normalizeAdmissionKey(classSlot.staffId) ||
        u.name === classSlot.name,
    )
    if (matchedOfficial) return matchedOfficial.id
  }
  return cleaned
}

export const OFFICIAL_LAUNCH_TIMESTAMP_MS = 1793980600000
const OFFICIAL_LAUNCH_RESET_FLAG = 'ics_official_launch_clean_v1'

export function ensureCleanLaunchStorage(): void {
  if (typeof window === 'undefined') return
  try {
    if (window.localStorage.getItem(OFFICIAL_LAUNCH_RESET_FLAG) === 'true') return
    const keysToRemove: string[] = []
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i)
      if (!k) continue
      // Never delete live v2 Firebase-synced keys (e.g. ics_leave_records_v2_*, ics_period_attendance_v2, etc.)
      // because Firebase boot listeners may already have hydrated them on a fresh APK install.
      if (k.includes('_v2')) continue
      if (
        k.startsWith('ics_attendance_overrides') ||
        k.startsWith('ics_custom_notices') ||
        k.startsWith('ics_period_attendance') ||
        k.startsWith('ics_campus_notifications') ||
        k.startsWith('ics_campus_messenger') ||
        k.startsWith('ics_leave_records') ||
        k.startsWith('ics_leave_register') ||
        k.startsWith('ics_read_notification_ids') ||
        k.startsWith('ics_last_toasted_notif_id')
      ) {
        keysToRemove.push(k)
      }
    }
    for (const k of keysToRemove) {
      window.localStorage.removeItem(k)
    }
    window.localStorage.setItem(OFFICIAL_LAUNCH_RESET_FLAG, 'true')
  } catch {
    // Ignore storage errors
  }
}

export const ATTENDANCE_OVERRIDES_STORAGE_KEY = 'ics_attendance_overrides_v2'
export const CUSTOM_NOTICES_STORAGE_KEY = 'ics_custom_notices_v2'

export type MonthlyAttendanceOverride = {
  present: number
  absent: number
  leave: number
  workingDaysOverride?: number
  absentReason?: string
  leaveReason?: string
}

/** Keyed by `${studentId}__${monthId}` */
export type AttendanceOverrideMap = Record<string, MonthlyAttendanceOverride>

export function loadAttendanceOverrides(): AttendanceOverrideMap {
  if (typeof window === 'undefined') return {}
  ensureCleanLaunchStorage()
  try {
    const raw = window.localStorage.getItem(ATTENDANCE_OVERRIDES_STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as AttendanceOverrideMap
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

export function saveAttendanceOverrides(map: AttendanceOverrideMap): void {
  if (typeof window === 'undefined') return
  ensureCleanLaunchStorage()
  try {
    const prev = loadAttendanceOverrides()

    // Find changed or removed student+month entry
    let changedKey: string | null = null
    for (const k of Object.keys(map)) {
      const cur = map[k]
      const old = prev[k]
      if (
        !old ||
        old.present !== cur.present ||
        old.absent !== cur.absent ||
        old.leave !== cur.leave ||
        (old.absentReason ?? '') !== (cur.absentReason ?? '') ||
        (old.leaveReason ?? '') !== (cur.leaveReason ?? '')
      ) {
        changedKey = k
        break
      }
    }

    const removedKey = Object.keys(prev).find((k) => !(k in map)) ?? null
    if (!changedKey && !removedKey) {
      return
    }

    window.localStorage.setItem(ATTENDANCE_OVERRIDES_STORAGE_KEY, JSON.stringify(map))
    window.dispatchEvent(new CustomEvent('ics-attendance-updated'))

    let notif: CampusNotification | undefined
    if (changedKey) {
      const [stId, mId] = changedKey.split('__')
      const st = students.find((s) => s.id === stId)
      const mMeta = MONTHS_META.find((m) => m.id === mId) ?? (mId ? buildMonthMetaForId(mId) : undefined)
      const entry = map[changedKey]
      if (st && entry) {
        const monthText = mMeta ? `${mMeta.shortMonth} ${mMeta.year}` : mId
        notif = createAndStoreCampusNotification({
          type: 'attendance',
          title: `Attendance Updated • ${st.name}`,
          message: `${monthText} (${st.className}): Present ${entry.present}d, Absent ${entry.absent}d, Leave ${entry.leave}d.`,
          targetStudentId: st.id,
          targetClass: st.className,
          href: '#attendance',
        })
      }
    }

    void writeCampusLiveConfigToCloud(
      'attendance_overrides',
      { overrides: map },
      Date.now(),
    )

    pushCampusSyncToServer({
      attendanceOverrides: map,
      ...(notif ? { notification: notif } : {}),
    })
  } catch {
    // Ignore storage errors
  }
}

export function loadCustomNotices(): Notice[] {
  if (typeof window === 'undefined') return []
  ensureCleanLaunchStorage()
  try {
    const raw = window.localStorage.getItem(CUSTOM_NOTICES_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as Notice[]
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function saveCustomNotices(customList: Notice[]): void {
  if (typeof window === 'undefined') return
  ensureCleanLaunchStorage()
  try {
    const prev = loadCustomNotices()
    const prevIds = new Set(prev.map((n) => n.id))
    window.localStorage.setItem(CUSTOM_NOTICES_STORAGE_KEY, JSON.stringify(customList))
    window.dispatchEvent(new CustomEvent('ics-notices-updated'))
    window.dispatchEvent(new CustomEvent('ics-attendance-updated'))

    const newlyAdded = customList.find((n) => !prevIds.has(n.id))
    let notif: CampusNotification | undefined
    if (newlyAdded) {
      const isHoliday = Boolean(newlyAdded.holidayMeta?.isOfficialHoliday)
      const targets = getNoticeTargetClasses(newlyAdded)
      const badgeLabel = formatTargetClassesBadge(targets)
      const scopeSuffix = targets.length > 0 ? ` [${badgeLabel}]` : ''
      notif = createAndStoreCampusNotification({
        type: 'notice',
        title: isHoliday
          ? `Official Holiday${scopeSuffix}: ${newlyAdded.title}`
          : `Announcement${scopeSuffix}: ${newlyAdded.title}`,
        message: newlyAdded.body,
        category: newlyAdded.category,
        targetClass: targets.length === 1 ? targets[0] : undefined,
        targetClasses: targets.length > 0 ? targets : undefined,
        actorName: newlyAdded.holidayMeta?.announcedBy || 'Usthad / Principal',
        href: '#notices',
      })
    }

    void writeCampusLiveConfigToCloud(
      'custom_notices',
      { items: customList.slice(0, 100) },
      Date.now(),
    )

    pushCampusSyncToServer({
      customNotices: customList,
      ...(notif ? { notification: notif } : {}),
    })
  } catch {
    // Ignore storage errors
  }
}

const MONTH_LOOKUP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
}

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000

function parseHolidayDateString(raw?: string): { year: number; month: number; day: number } | null {
  if (!raw) return null
  const text = raw.trim()
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text)
  if (iso) {
    return { year: Number(iso[1]), month: Number(iso[2]), day: Number(iso[3]) }
  }
  const dmy = /(\d{1,2})\s+([A-Za-z]+),?\s+(\d{4})/.exec(text)
  if (dmy) {
    const m = MONTH_LOOKUP[dmy[2].toLowerCase()]
    if (m) return { year: Number(dmy[3]), month: m, day: Number(dmy[1]) }
  }
  const mdy = /([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})/.exec(text)
  if (mdy) {
    const m = MONTH_LOOKUP[mdy[1].toLowerCase()]
    if (m) return { year: Number(mdy[3]), month: m, day: Number(mdy[2]) }
  }
  return null
}

function parseHolidayTimeToMinutes(raw: string | undefined, fallbackMinutes: number): number {
  if (!raw) return fallbackMinutes
  const ampm = /(\d{1,2}):(\d{2})\s*(AM|PM)/i.exec(raw)
  if (ampm) {
    let hour = Number(ampm[1])
    const min = Number(ampm[2])
    const meridiem = ampm[3].toUpperCase()
    if (meridiem === 'PM' && hour < 12) hour += 12
    if (meridiem === 'AM' && hour === 12) hour = 0
    return hour * 60 + min
  }
  const hhmm = /(\d{1,2}):(\d{2})/.exec(raw)
  if (hhmm) {
    return Number(hhmm[1]) * 60 + Number(hhmm[2])
  }
  return fallbackMinutes
}

function istDateTimeToUtcMs(year: number, month: number, day: number, totalMinutes: number): number {
  const hours = Math.floor(totalMinutes / 60)
  const mins = totalMinutes % 60
  return Date.UTC(year, month - 1, day, hours, mins, 0, 0) - IST_OFFSET_MS
}

function formatDateKey(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

export type ParsedOfficialHolidayWindow = {
  departureMs: number
  returnMs: number
  departureDayKey: string
  returnDayKey: string
}

export function parseOfficialHolidayWindow(
  meta?: OfficialHolidayMeta,
): ParsedOfficialHolidayWindow | null {
  if (!meta?.isOfficialHoliday) return null
  const depDate = parseHolidayDateString(meta.departureDate)
  const retDate = parseHolidayDateString(meta.returnDate)
  if (!depDate || !retDate) return null

  const depMins = parseHolidayTimeToMinutes(meta.departureTime, 12 * 60)
  const retMins = parseHolidayTimeToMinutes(meta.returnTime, 18 * 60)

  const departureMs = istDateTimeToUtcMs(depDate.year, depDate.month, depDate.day, depMins)
  const returnMs = istDateTimeToUtcMs(retDate.year, retDate.month, retDate.day, retMins)

  if (!Number.isFinite(departureMs) || !Number.isFinite(returnMs) || returnMs < departureMs) {
    return null
  }

  return {
    departureMs,
    returnMs,
    departureDayKey: formatDateKey(depDate.year, depDate.month, depDate.day),
    returnDayKey: formatDateKey(retDate.year, retDate.month, retDate.day),
  }
}

/**
 * Returns every full closed calendar day strictly between departureDate and returnDate.
 * Departure day and return day remain Open Days (students are at campus part of those days).
 */
export function getFullClosedDateKeysForNotice(meta?: OfficialHolidayMeta): string[] {
  if (!meta?.isOfficialHoliday) return []
  const dep = parseHolidayDateString(meta.departureDate)
  const ret = parseHolidayDateString(meta.returnDate)
  if (!dep || !ret) return []

  const startUtc = Date.UTC(dep.year, dep.month - 1, dep.day)
  const endUtc = Date.UTC(ret.year, ret.month - 1, ret.day)
  if (endUtc <= startUtc) return []

  const keys: string[] = []
  const oneDayMs = 24 * 60 * 60 * 1000
  const maxSpan = 120
  let cursor = startUtc + oneDayMs
  let count = 0
  while (cursor < endUtc && count < maxSpan) {
    const d = new Date(cursor)
    keys.push(formatDateKey(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()))
    cursor += oneDayMs
    count++
  }
  return keys
}

function getAllSpannedDateKeysForNotice(meta?: OfficialHolidayMeta): string[] {
  if (!meta?.isOfficialHoliday) return []
  const dep = parseHolidayDateString(meta.departureDate)
  const ret = parseHolidayDateString(meta.returnDate)
  if (!dep || !ret) return []

  const startUtc = Date.UTC(dep.year, dep.month - 1, dep.day)
  const endUtc = Date.UTC(ret.year, ret.month - 1, ret.day)
  if (endUtc < startUtc) return []

  const keys: string[] = []
  const oneDayMs = 24 * 60 * 60 * 1000
  const maxSpan = 120
  let cursor = startUtc
  let count = 0
  while (cursor <= endUtc && count < maxSpan) {
    const d = new Date(cursor)
    keys.push(formatDateKey(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()))
    cursor += oneDayMs
    count++
  }
  return keys
}

function countFridaysInMonth(
  year: number,
  month1To12: number,
  excludedDateKeys?: Set<string>,
): number {
  const daysInMonth = new Date(Date.UTC(year, month1To12, 0)).getUTCDate()
  let count = 0
  for (let day = 1; day <= daysInMonth; day++) {
    const dt = new Date(Date.UTC(year, month1To12 - 1, day))
    if (dt.getUTCDay() === 5) {
      const key = formatDateKey(year, month1To12, day)
      if (!excludedDateKeys || !excludedDateKeys.has(key)) {
        count += 1
      }
    }
  }
  return count
}

function parsePeriodClockRangeToIstMs(
  dateIso: string,
  periodTimeRange: string,
): { startMs: number; endMs: number } | null {
  const cleanDate = String(dateIso || '').trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) return null
  const [y, m, d] = cleanDate.split('-').map((n) => Number.parseInt(n, 10))
  if (Number.isNaN(y) || Number.isNaN(m) || Number.isNaN(d)) return null

  const parts = String(periodTimeRange || '')
    .split(/[–—-]|to/i)
    .map((s) => s.trim())
    .filter(Boolean)
  if (parts.length === 0) return null

  const parsePart = (raw: string) => {
    const match = raw.match(/^(\d{1,2}):(\d{2})\s*(am|pm)?/i)
    if (!match) return null
    const hour = Number.parseInt(match[1], 10)
    const minute = Number.parseInt(match[2], 10)
    if (Number.isNaN(hour) || Number.isNaN(minute)) return null
    const mer = (match[3] || '').toLowerCase() as 'am' | 'pm' | ''
    return { hour, minute, mer }
  }

  const startParsed = parsePart(parts[0])
  if (!startParsed) return null
  const endParsed = parts[1] ? parsePart(parts[1]) : null

  let startHour = startParsed.hour
  let startMer = startParsed.mer
  if (!startMer && endParsed?.mer === 'pm' && startHour >= 1 && startHour <= 6) {
    startMer = 'pm'
  } else if (!startMer && !endParsed?.mer && startHour >= 1 && startHour <= 5) {
    startMer = 'pm'
  }
  if (startMer === 'pm' && startHour < 12) startHour += 12
  else if (startMer === 'am' && startHour === 12) startHour = 0

  const startMins = startHour * 60 + startParsed.minute
  let endMins = startMins + 45
  if (endParsed) {
    let endHour = endParsed.hour
    let endMer = endParsed.mer || startMer
    if (!endMer && endHour >= 1 && endHour <= 5) {
      endMer = 'pm'
    }
    if (endMer === 'pm' && endHour < 12) endHour += 12
    else if (endMer === 'am' && endHour === 12) endHour = 0
    endMins = endHour * 60 + endParsed.minute
    if (endMins <= startMins) {
      endMins = startMins + 45
    }
  }

  return {
    startMs: istDateTimeToUtcMs(y, m, d, startMins),
    endMs: istDateTimeToUtcMs(y, m, d, endMins),
  }
}

export type OfficialHolidayPeriodMatch = {
  notice: Notice
  title: string
  holidayType: OfficialHolidayMeta['holidayType']
  deductionScope: HolidayDeductionScope
  classificationLabel: string
  scheduleLabel: string
  announcedBy: string
  departureLabel: string
  returnLabel: string
}

/**
 * Checks whether a SPECIFIC class period (`dateIso` + `periodTimeRange`) falls inside
 * an announced Official Leave window `[departureDate+departureTime, returnDate+returnTime)`
 * for that class (either institution-wide OR class-specific).
 *
 * Periods before Departure Time on Departure Date or at/after Return Time on Return Date
 * return `null` so normal attendance remains markable outside the announced leave window.
 */
export function getOfficialHolidayForPeriod(
  className: string,
  dateIso: string,
  periodTimeRange: string,
  customNoticesList?: Notice[],
): OfficialHolidayPeriodMatch | null {
  if (!dateIso) return null
  const noticesSource = customNoticesList ?? loadCustomNotices()
  const periodRange = parsePeriodClockRangeToIstMs(dateIso, periodTimeRange)

  for (const nt of noticesSource) {
    if (className && !isNoticeVisibleForClass(nt, className)) continue
    const meta = nt.holidayMeta
    if (meta?.isOfficialHoliday) {
      const win = parseOfficialHolidayWindow(meta)
      let matches = false
      if (win && periodRange) {
        matches = periodRange.endMs > win.departureMs && periodRange.startMs < win.returnMs
      } else if (win) {
        matches = dateIso > win.departureDayKey && dateIso < win.returnDayKey
      } else {
        const dep = parseHolidayDateString(meta.departureDate)
        const depKey = dep ? formatDateKey(dep.year, dep.month, dep.day) : ''
        matches = depKey ? depKey === dateIso : nt.date === dateIso
      }
      if (!matches) continue

      const deductionScope = resolveHolidayDeductionScope(meta)
      const departureLabel = [meta.departureDate, meta.departureTime].filter(Boolean).join(' · ')
      const returnLabel = [meta.returnDate, meta.returnTime].filter(Boolean).join(' · ')
      const scheduleLabel =
        meta.departureDate && meta.returnDate
          ? meta.departureDate === meta.returnDate
            ? `${meta.departureDate}${meta.departureTime || meta.returnTime ? ` (${meta.departureTime || 'Start'} → ${meta.returnTime || 'End'})` : ''}`
            : `${meta.departureDate}${meta.departureTime ? ` (${meta.departureTime})` : ''} → ${meta.returnDate}${meta.returnTime ? ` (${meta.returnTime})` : ''}`
          : nt.date || dateIso

      return {
        notice: nt,
        title: nt.title || getHolidayClassificationLabel(meta.holidayType),
        holidayType: meta.holidayType,
        deductionScope,
        classificationLabel: getHolidayClassificationLabel(meta.holidayType),
        scheduleLabel,
        announcedBy: meta.announcedBy || 'Principal / Usthad',
        departureLabel,
        returnLabel,
      }
    }

    // Plain notice without holidayMeta explicitly declaring a full-day Class/Official Leave on dateIso
    if (nt.date === dateIso) {
      const titleLower = (nt.title || '').toLowerCase()
      if (
        /\b(class\s+leave|no\s+class(es)?|classes?\s+(closed|cancelled|suspended)|study\s+leave|program\s+leave)\b/.test(
          titleLower,
        )
      ) {
        return {
          notice: nt,
          title: nt.title || 'Official Leave',
          holidayType: 'class-leave',
          deductionScope: 'working-days',
          classificationLabel: 'Class / Program Leave',
          scheduleLabel: nt.date,
          announcedBy: 'Principal / Usthad',
          departureLabel: nt.date,
          returnLabel: nt.date,
        }
      }
      if (
        /\b(official\s+academy\s+leave|academy\s+leave|official\s+holiday|college\s+holiday)\b/.test(
          titleLower,
        )
      ) {
        return {
          notice: nt,
          title: nt.title || 'Official Academy Leave',
          holidayType: 'custom-holiday',
          deductionScope: 'open-days',
          classificationLabel: 'Official Campus Leave',
          scheduleLabel: nt.date,
          announcedBy: 'Principal / Usthad',
          departureLabel: nt.date,
          returnLabel: nt.date,
        }
      }
    }
  }

  return null
}

export type AcademyClosureStatus = {
  isClosed: boolean
  activeNotices: Notice[]
  primaryNotice: Notice | null
  affectedClasses: string[]
  isAllClasses: boolean
  returnLabel: string
}

export function getActiveAcademyClosure(
  customNoticesList?: Notice[],
  className?: string,
  nowMs: number = Date.now(),
  options?: { includeWorkingDaysOnly?: boolean },
): AcademyClosureStatus {
  const noticesSource = customNoticesList ?? loadCustomNotices()
  const includeWorkingOnly = Boolean(options?.includeWorkingDaysOnly)
  const normFilterClass = className ? normalizeClassName(className) : ''
  const activeNotices: Notice[] = []

  for (const nt of noticesSource) {
    if (!nt.holidayMeta?.isOfficialHoliday) continue
    // Program/Study Leave keeps the campus OPEN (students remain at the institution),
    // so only 'open-days' holidays represent campus departure unless explicitly requested.
    if (!includeWorkingOnly && resolveHolidayDeductionScope(nt.holidayMeta) === 'working-days') {
      continue
    }
    if (normFilterClass && !isNoticeVisibleForClass(nt, normFilterClass)) continue
    const win = parseOfficialHolidayWindow(nt.holidayMeta)
    if (!win) continue
    if (nowMs < win.departureMs || nowMs > win.returnMs) continue

    const rollCalls = nt.holidayMeta.returnRollCalls
    if (normFilterClass) {
      if (rollCalls?.[normFilterClass]?.recordedAtMs) continue
    } else if (rollCalls) {
      const targets = getNoticeTargetClasses(nt)
      const scopedClasses = targets.length === 0 ? ALL_ACADEMY_CLASS_NAMES : targets
      const remaining = scopedClasses.filter((cls) => !rollCalls[normalizeClassName(cls)]?.recordedAtMs)
      if (remaining.length === 0) continue
    }

    activeNotices.push(nt)
  }

  if (activeNotices.length === 0) {
    return {
      isClosed: false,
      activeNotices: [],
      primaryNotice: null,
      affectedClasses: [],
      isAllClasses: false,
      returnLabel: '',
    }
  }

  let isAllClasses = false
  const classSet = new Set<string>()
  for (const nt of activeNotices) {
    const targets = getNoticeTargetClasses(nt)
    const rollCalls = nt.holidayMeta?.returnRollCalls
    const scoped = targets.length === 0 ? ALL_ACADEMY_CLASS_NAMES : targets
    const activeForNotice = scoped.filter((cls) => !rollCalls?.[normalizeClassName(cls)]?.recordedAtMs)
    if (targets.length === 0 && activeForNotice.length === ALL_ACADEMY_CLASS_NAMES.length) {
      isAllClasses = true
    }
    for (const cls of activeForNotice) classSet.add(cls)
  }

  const primaryNotice = activeNotices[0]
  const meta = primaryNotice.holidayMeta
  const returnLabel = meta ? `${meta.returnDate} • ${meta.returnTime}` : ''

  return {
    isClosed: true,
    activeNotices,
    primaryNotice,
    affectedClasses: isAllClasses ? ALL_ACADEMY_CLASS_NAMES : Array.from(classSet),
    isAllClasses,
    returnLabel,
  }
}

export type AttendanceDayHolidayStatus = {
  isHoliday: boolean
  kind: 'none' | 'friday' | 'class-leave' | 'official-holiday'
  deductionScope?: HolidayDeductionScope
  title: string
  subtitle: string
  dateFormatted: string
  scheduleLabel: string
  notice: Notice | null
}

function formatDateIsoReadable(dateIso: string): string {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec((dateIso || '').trim())
  if (!m) return dateIso
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
  if (Number.isNaN(dt.getTime())) return dateIso
  return dt.toLocaleDateString('en-IN', {
    weekday: 'long',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

export function isDateIsoFriday(dateIso: string): boolean {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec((dateIso || '').trim())
  if (!m) return false
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
  return !Number.isNaN(dt.getTime()) && dt.getUTCDay() === 5
}

/**
 * Checks whether a notice covers the ENTIRE teaching day on `dateIso`.
 * Partial departure/return days (e.g. departing at 12:45 PM or returning at 10:00 AM)
 * return `null` here so periods outside the window remain open and periods INSIDE
 * `[departure, return)` are locked individually via `getOfficialHolidayForPeriod`.
 */
function doesNoticeCoverAttendanceDate(
  nt: Notice,
  dateIso: string,
): 'class-leave' | 'official-holiday' | null {
  if (!dateIso) return null
  const meta = nt.holidayMeta
  if (meta?.isOfficialHoliday) {
    const scope = resolveHolidayDeductionScope(meta)
    const kind: 'class-leave' | 'official-holiday' =
      scope === 'working-days' ? 'class-leave' : 'official-holiday'

    const win = parseOfficialHolidayWindow(meta)
    if (win) {
      if (dateIso > win.departureDayKey && dateIso < win.returnDayKey) {
        return kind
      }
      const dateMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(dateIso)
      if (dateMatch) {
        const y = Number(dateMatch[1])
        const m = Number(dateMatch[2])
        const d = Number(dateMatch[3])
        // Standard academy teaching span: 06:30 AM to 04:30 PM IST
        const teachingStartMs = istDateTimeToUtcMs(y, m, d, 6 * 60 + 30)
        const teachingEndMs = istDateTimeToUtcMs(y, m, d, 16 * 60 + 30)
        if (win.departureMs <= teachingStartMs && win.returnMs >= teachingEndMs) {
          return kind
        }
      }
      return null
    }

    const dep = parseHolidayDateString(meta.departureDate)
    const depKey = dep ? formatDateKey(dep.year, dep.month, dep.day) : ''
    if (depKey && dateIso === depKey) return kind
    if (!depKey && nt.date === dateIso) return kind
    return null
  }

  // Plain notices without holidayMeta that explicitly announce a Class Leave or Official Leave on dateIso
  if (nt.date === dateIso) {
    const titleLower = (nt.title || '').toLowerCase()
    if (
      /\b(class\s+leave|no\s+class(es)?|classes?\s+(closed|cancelled|suspended)|study\s+leave|program\s+leave)\b/.test(
        titleLower,
      )
    ) {
      return 'class-leave'
    }
    if (
      /\b(official\s+academy\s+leave|academy\s+leave|official\s+holiday|college\s+holiday)\b/.test(
        titleLower,
      )
    ) {
      return 'official-holiday'
    }
  }
  return null
}

/**
 * Checks whether a given date (YYYY-MM-DD) is a Friday, full-day Class/Program/Study Leave day,
 * or full-day Official Academy Leave day for the specified class (or academy-wide when className is omitted).
 */
export function getAttendanceDayHolidayStatus(
  dateIso: string,
  className?: string,
  customNoticesList?: Notice[],
): AttendanceDayHolidayStatus {
  const dateFormatted = formatDateIsoReadable(dateIso)
  if (isDateIsoFriday(dateIso)) {
    return {
      isHoliday: true,
      kind: 'friday',
      deductionScope: 'working-days',
      title: 'Friday — Weekly Holiday',
      subtitle:
        'Regular academy classes are closed on Fridays. Attendance marking is not required for this day.',
      dateFormatted,
      scheduleLabel: 'Weekly Holiday (Jumu’ah)',
      notice: null,
    }
  }

  const noticesSource = customNoticesList ?? loadCustomNotices()
  for (const nt of noticesSource) {
    if (className) {
      if (!isNoticeVisibleForClass(nt, className)) continue
    } else {
      // Academy-wide check: only match notices targeting ALL classes
      const targets = getNoticeTargetClasses(nt)
      if (targets.length > 0) continue
    }

    const matchKind = doesNoticeCoverAttendanceDate(nt, dateIso)
    if (!matchKind) continue

    const meta = nt.holidayMeta
    const deductionScope = meta
      ? resolveHolidayDeductionScope(meta)
      : matchKind === 'class-leave'
        ? 'working-days'
        : 'open-days'
    const scheduleLabel =
      meta?.departureDate && meta?.returnDate
        ? meta.departureDate === meta.returnDate
          ? `${meta.departureDate}${meta.departureTime || meta.returnTime ? ` (${meta.departureTime || 'Start'} → ${meta.returnTime || 'End'})` : ''}`
          : `${meta.departureDate} ${meta.departureTime ? `(${meta.departureTime})` : ''} → ${meta.returnDate} ${meta.returnTime ? `(${meta.returnTime})` : ''}`
        : nt.date || dateFormatted

    return {
      isHoliday: true,
      kind: matchKind,
      deductionScope,
      title:
        nt.title ||
        (matchKind === 'class-leave' ? 'Official Working-Days Leave' : 'Official Academy Leave'),
      subtitle:
        nt.body ||
        (matchKind === 'class-leave'
          ? 'Classes are suspended for this date while the campus remains open.'
          : 'The academy is on official leave for this date.'),
      dateFormatted,
      scheduleLabel,
      notice: nt,
    }
  }

  return {
    isHoliday: false,
    kind: 'none',
    title: '',
    subtitle: '',
    dateFormatted,
    scheduleLabel: '',
    notice: null,
  }
}

function distributeHolidayDaysByMonth(
  meta: OfficialHolidayMeta,
  scope: HolidayDeductionScope,
): {
  daysByMonth: Record<string, number>
  closedDateKeysByMonth: Record<string, Set<string>>
} {
  const daysByMonth: Record<string, number> = {}
  const closedDateKeysByMonth: Record<string, Set<string>> = {}

  const dep = parseHolidayDateString(meta.departureDate)
  const ret = parseHolidayDateString(meta.returnDate)
  const explicitDays = Math.max(0, Math.min(31, Number(meta.holidayDaysDeducted) || 0))

  if (dep && ret) {
    const depMonthId = formatDateKey(dep.year, dep.month, dep.day).slice(0, 7)
    const retMonthId = formatDateKey(ret.year, ret.month, ret.day).slice(0, 7)
    const interiorKeys = getFullClosedDateKeysForNotice(meta)
    const spannedKeys = getAllSpannedDateKeysForNotice(meta)

    for (const k of interiorKeys) {
      const mId = k.slice(0, 7)
      if (!closedDateKeysByMonth[mId]) closedDateKeysByMonth[mId] = new Set<string>()
      closedDateKeysByMonth[mId].add(k)
    }

    if (depMonthId === retMonthId) {
      // Single-month leave: honor Usthad's explicit day count if provided, else compute from date span
      const fallbackSpan =
        scope === 'working-days'
          ? Math.max(1, spannedKeys.length)
          : interiorKeys.length > 0
            ? interiorKeys.length
            : Math.max(1, spannedKeys.length)
      const count = explicitDays > 0 ? explicitDays : fallbackSpan
      daysByMonth[depMonthId] = (daysByMonth[depMonthId] ?? 0) + count
      return { daysByMonth, closedDateKeysByMonth }
    }

    // Multi-month leave: split accurately across each month touched
    const keysToCount =
      scope === 'working-days'
        ? spannedKeys
        : interiorKeys.length > 0
          ? interiorKeys
          : spannedKeys
    for (const k of keysToCount) {
      const mId = k.slice(0, 7)
      daysByMonth[mId] = (daysByMonth[mId] ?? 0) + 1
    }
    return { daysByMonth, closedDateKeysByMonth }
  }

  const fallbackMonthId = meta.monthId || ''
  if (fallbackMonthId && explicitDays > 0) {
    daysByMonth[fallbackMonthId] = (daysByMonth[fallbackMonthId] ?? 0) + explicitDays
  }
  return { daysByMonth, closedDateKeysByMonth }
}

function buildHolidayAnalyticsForClass(
  activeCustomNotices: Notice[],
  className: string,
): {
  closedDateKeysByMonth: Record<string, Set<string>>
  openDaysDeductedByMonth: Record<string, number>
  workingDaysExcludedByMonth: Record<string, number>
  openDaysNotesByMonth: Record<string, string[]>
  workingDaysNotesByMonth: Record<string, string[]>
} {
  const closedDateKeysByMonth: Record<string, Set<string>> = {}
  const openDaysDeductedByMonth: Record<string, number> = {}
  const workingDaysExcludedByMonth: Record<string, number> = {}
  const openDaysNotesByMonth: Record<string, string[]> = {}
  const workingDaysNotesByMonth: Record<string, string[]> = {}

  for (const nt of activeCustomNotices) {
    if (!nt.holidayMeta?.isOfficialHoliday) continue
    if (!isNoticeVisibleForClass(nt, className)) continue
    const meta = nt.holidayMeta
    const scope = resolveHolidayDeductionScope(meta)
    const noteLine = `${nt.title} (${meta.departureDate} ${meta.departureTime} → ${meta.returnDate} ${meta.returnTime})`
    const { daysByMonth, closedDateKeysByMonth: noticeClosedKeys } =
      distributeHolidayDaysByMonth(meta, scope)

    if (scope === 'open-days') {
      for (const [mId, keySet] of Object.entries(noticeClosedKeys)) {
        if (!closedDateKeysByMonth[mId]) closedDateKeysByMonth[mId] = new Set<string>()
        for (const k of keySet) closedDateKeysByMonth[mId].add(k)
      }
      for (const [mId, daysCount] of Object.entries(daysByMonth)) {
        openDaysDeductedByMonth[mId] = (openDaysDeductedByMonth[mId] ?? 0) + daysCount
        if (!openDaysNotesByMonth[mId]) openDaysNotesByMonth[mId] = []
        openDaysNotesByMonth[mId].push(noteLine)
      }
    } else {
      // Campus remains OPEN — do NOT deduct from Open Days; deduct from Working Days ONLY
      for (const [mId, daysCount] of Object.entries(daysByMonth)) {
        workingDaysExcludedByMonth[mId] = (workingDaysExcludedByMonth[mId] ?? 0) + daysCount
        if (!workingDaysNotesByMonth[mId]) workingDaysNotesByMonth[mId] = []
        workingDaysNotesByMonth[mId].push(noteLine)
      }
    }
  }

  return {
    closedDateKeysByMonth,
    openDaysDeductedByMonth,
    workingDaysExcludedByMonth,
    openDaysNotesByMonth,
    workingDaysNotesByMonth,
  }
}

function buildPeriodDaysByMonthForStudent(
  student: Student,
  activePeriodSubmissions: Record<string, PeriodAttendanceSubmission>,
  activeCustomNotices?: Notice[],
): Record<string, { present: number; absent: number; leave: number }> {
  const periodDaysByMonth: Record<string, { present: number; absent: number; leave: number }> = {}
  const dateStatusesByMonth: Record<string, Record<string, PeriodAttendanceStatus[]>> = {}

  for (const sub of Object.values(activePeriodSubmissions)) {
    if (normalizeClassName(sub.className) !== normalizeClassName(student.className)) continue
    if (sub.sessionStatus === 'not-held') continue
    // Never count a period that falls inside an Official Leave time window as a class attendance day
    if (
      activeCustomNotices &&
      activeCustomNotices.length > 0 &&
      getOfficialHolidayForPeriod(student.className, sub.date, sub.periodTime, activeCustomNotices)
    ) {
      continue
    }
    const stStatus = sub.records?.[student.id]
    if (!stStatus) continue
    const monthId = sub.date.slice(0, 7)
    if (!dateStatusesByMonth[monthId]) {
      dateStatusesByMonth[monthId] = {}
    }
    if (!dateStatusesByMonth[monthId][sub.date]) {
      dateStatusesByMonth[monthId][sub.date] = []
    }
    dateStatusesByMonth[monthId][sub.date].push(stStatus)
  }

  for (const [mId, datesMap] of Object.entries(dateStatusesByMonth)) {
    let pDays = 0
    let aDays = 0
    let lDays = 0
    for (const statuses of Object.values(datesMap)) {
      if (statuses.includes('leave')) {
        lDays += 1
      } else if (statuses.includes('absent')) {
        aDays += 1
      } else if (statuses.includes('present')) {
        pDays += 1
      }
    }
    periodDaysByMonth[mId] = { present: pDays, absent: aDays, leave: lDays }
  }

  return periodDaysByMonth
}

export function getEffectiveMonthAttendanceForId(
  student: Student,
  monthId: string,
  overrides: AttendanceOverrideMap,
  customNoticesList?: Notice[],
): MonthlyAttendance {
  const activeCustomNotices = customNoticesList ?? loadCustomNotices()
  const activePeriodSubmissions = loadPeriodAttendanceSubmissions()
  const periodDaysByMonth = buildPeriodDaysByMonthForStudent(
    student,
    activePeriodSubmissions,
    activeCustomNotices,
  )
  const {
    closedDateKeysByMonth,
    openDaysDeductedByMonth,
    workingDaysExcludedByMonth,
    openDaysNotesByMonth,
    workingDaysNotesByMonth,
  } = buildHolidayAnalyticsForClass(activeCustomNotices, student.className)

  const baseMeta = buildMonthMetaForId(monthId)
  const key = `${student.id}__${baseMeta.id}`
  const override = overrides[key]
  const periodDerived = periodDaysByMonth[baseMeta.id]

  const present = override
    ? Math.max(0, override.present)
    : periodDerived
      ? periodDerived.present
      : 0
  const absent = override
    ? Math.max(0, override.absent)
    : periodDerived
      ? periodDerived.absent
      : 0
  const leave = override
    ? Math.max(0, override.leave)
    : periodDerived
      ? periodDerived.leave
      : 0

  const workingDays = present + absent + leave
  const closedDays = Math.min(
    baseMeta.calendarDays,
    Math.max(0, openDaysDeductedByMonth[baseMeta.id] ?? 0),
  )
  const openDays = Math.max(0, baseMeta.calendarDays - closedDays)
  const officialHolidayDays = closedDays
  const parsedMonth = parseMonthId(baseMeta.id)
  const fridayDays = countFridaysInMonth(
    parsedMonth.year,
    parsedMonth.monthNumber,
    closedDateKeysByMonth[baseMeta.id],
  )
  const workingDaysExcluded = Math.min(
    Math.max(0, openDays - fridayDays),
    Math.max(0, workingDaysExcludedByMonth[baseMeta.id] ?? 0),
  )
  const scheduledWorkingDays = Math.max(0, openDays - fridayDays - workingDaysExcluded)

  const openNotes = openDaysNotesByMonth[baseMeta.id]
  const workingNotes = workingDaysNotesByMonth[baseMeta.id]
  const officialHolidayNote =
    openNotes && openNotes.length > 0 ? openNotes.join(' • ') : baseMeta.officialHolidayNote
  const workingDaysLeaveNote =
    workingNotes && workingNotes.length > 0 ? workingNotes.join(' • ') : ''

  return {
    id: baseMeta.id,
    month: baseMeta.month,
    shortMonth: baseMeta.shortMonth,
    year: baseMeta.year,
    calendarDays: baseMeta.calendarDays,
    openDays,
    closedDays,
    officialHolidayDays,
    officialHolidayNote,
    workingDays,
    workingDaysExcluded,
    scheduledWorkingDays,
    fridayDays,
    workingDaysLeaveNote,
    present,
    absent,
    leave,
  }
}

export function getEffectiveStudentAttendance(
  student: Student,
  overrides: AttendanceOverrideMap,
  customNoticesList?: Notice[],
  targetYear?: number,
): {
  monthlyAttendance: MonthlyAttendance[]
  attendance: {
    present: number
    absent: number
    leave: number
    workingDays: number
    workingDaysExcluded: number
    scheduledWorkingDays: number
    fridayDays: number
    openDays: number
    closedDays: number
    officialHolidayDays: number
    calendarDays: number
  }
} {
  let presentTotal = 0
  let absentTotal = 0
  let leaveTotal = 0
  let workingDaysTotal = 0
  let workingDaysExcludedTotal = 0
  let scheduledWorkingDaysTotal = 0
  let fridayDaysTotal = 0
  let openDaysTotal = 0
  let closedDaysTotal = 0
  let officialHolidaysTotal = 0
  let calendarDaysTotal = 0

  const activeCustomNotices = customNoticesList ?? loadCustomNotices()
  const activePeriodSubmissions = loadPeriodAttendanceSubmissions()
  const periodDaysByMonth = buildPeriodDaysByMonthForStudent(
    student,
    activePeriodSubmissions,
    activeCustomNotices,
  )
  const {
    closedDateKeysByMonth,
    openDaysDeductedByMonth,
    workingDaysExcludedByMonth,
    openDaysNotesByMonth,
    workingDaysNotesByMonth,
  } = buildHolidayAnalyticsForClass(activeCustomNotices, student.className)

  const baseMonths: MonthMeta[] =
    typeof targetYear === 'number'
      ? getYearMonthsMeta(targetYear)
      : student.monthlyAttendance.map((m) => ({
          id: m.id,
          month: m.month,
          shortMonth: m.shortMonth,
          year: m.year,
          calendarDays: m.calendarDays,
          officialHolidayDays: m.officialHolidayDays,
          officialHolidayNote: m.officialHolidayNote,
          baseDays: 0,
        }))

  const monthlyAttendance: MonthlyAttendance[] = baseMonths.map((m) => {
    const key = `${student.id}__${m.id}`
    const override = overrides[key]
    const periodDerived = periodDaysByMonth[m.id]

    const present = override
      ? Math.max(0, override.present)
      : periodDerived
        ? periodDerived.present
        : 0
    const absent = override
      ? Math.max(0, override.absent)
      : periodDerived
        ? periodDerived.absent
        : 0
    const leave = override
      ? Math.max(0, override.leave)
      : periodDerived
        ? periodDerived.leave
        : 0

    const workingDays = present + absent + leave
    const closedDays = Math.min(
      m.calendarDays,
      Math.max(0, openDaysDeductedByMonth[m.id] ?? 0),
    )
    const openDays = Math.max(0, m.calendarDays - closedDays)
    const officialHolidayDays = closedDays
    const parsedMonth = parseMonthId(m.id)
    const fridayDays = countFridaysInMonth(
      parsedMonth.year,
      parsedMonth.monthNumber,
      closedDateKeysByMonth[m.id],
    )
    const workingDaysExcluded = Math.min(
      Math.max(0, openDays - fridayDays),
      Math.max(0, workingDaysExcludedByMonth[m.id] ?? 0),
    )
    const scheduledWorkingDays = Math.max(0, openDays - fridayDays - workingDaysExcluded)

    const openNotes = openDaysNotesByMonth[m.id]
    const workingNotes = workingDaysNotesByMonth[m.id]
    const officialHolidayNote =
      openNotes && openNotes.length > 0 ? openNotes.join(' • ') : m.officialHolidayNote
    const workingDaysLeaveNote =
      workingNotes && workingNotes.length > 0 ? workingNotes.join(' • ') : ''

    presentTotal += present
    absentTotal += absent
    leaveTotal += leave
    workingDaysTotal += workingDays
    workingDaysExcludedTotal += workingDaysExcluded
    scheduledWorkingDaysTotal += scheduledWorkingDays
    fridayDaysTotal += fridayDays
    openDaysTotal += openDays
    closedDaysTotal += closedDays
    officialHolidaysTotal += officialHolidayDays
    calendarDaysTotal += m.calendarDays

    return {
      id: m.id,
      month: m.month,
      shortMonth: m.shortMonth,
      year: m.year,
      calendarDays: m.calendarDays,
      openDays,
      closedDays,
      officialHolidayDays,
      officialHolidayNote,
      workingDays,
      workingDaysExcluded,
      scheduledWorkingDays,
      fridayDays,
      workingDaysLeaveNote,
      present,
      absent,
      leave,
    }
  })

  return {
    monthlyAttendance,
    attendance: {
      present: presentTotal,
      absent: absentTotal,
      leave: leaveTotal,
      workingDays: workingDaysTotal,
      workingDaysExcluded: workingDaysExcludedTotal,
      scheduledWorkingDays: scheduledWorkingDaysTotal,
      fridayDays: fridayDaysTotal,
      openDays: openDaysTotal,
      closedDays: closedDaysTotal,
      officialHolidayDays: officialHolidaysTotal,
      calendarDays: calendarDaysTotal,
    },
  }
}

export type ClassLeaderInfo = {
  leaderId: string
  roleTitle: 'Main Class Leader' | 'Assistant Class Leader'
  className: string
  batchCode: string
  studentId: string
  admissionNo: string
  studentName: string
}

/**
 * Each class has TWO Class Leaders with identical role & permissions:
 * 1. Main Class Leader (CL-XX) — Roll #01 of the class
 * 2. Assistant Class Leader (ACL-XX) — Roll #02 of the class
 */
export const CLASS_LEADERS: ClassLeaderInfo[] = (() => {
  const batchMapping: {
    className: string
    batchCode: string
    mainAdmissionNo?: string
    assistantAdmissionNo?: string
  }[] = [
    {
      className: 'BS 5',
      batchCode: '05',
      mainAdmissionNo: 'ICS2K170505', // Muhammed Shabeer. MPT
      assistantAdmissionNo: 'ICS2K170504', // Muhammed Muslih. MV
    },
    {
      className: 'BS 4',
      batchCode: '06',
      mainAdmissionNo: 'ICS2K180609', // Muhammed Rafi. V
      assistantAdmissionNo: 'ICS2K180602', // Abdul Bais. V
    },
    {
      className: 'BS 3',
      batchCode: '07',
      mainAdmissionNo: 'ICS2K190706', // Muhammed Shahid. M
      assistantAdmissionNo: 'ICS2K190701', // Muhammed Junaid. P
    },
    {
      className: 'BS 2',
      batchCode: '08',
      mainAdmissionNo: 'ICS2K200801', // Muhammed Hibathullah. K
      assistantAdmissionNo: 'ICS2K230802', // Muhammed Muzammil. MK
    },
    {
      className: 'BS 1',
      batchCode: '09',
      mainAdmissionNo: 'ICS2K210901', // Muhammed Rabeeh. C
      assistantAdmissionNo: 'ICS2K210902', // Muhammed Sa'ad. KM
    },
    {
      className: 'HS 2A',
      batchCode: '10',
      mainAdmissionNo: 'ICS2K221011', // Muhammed Shamil. P
      assistantAdmissionNo: 'ICS2K221013', // Muhammed Mubeen. V
    },
    {
      className: 'HS 2B',
      batchCode: '10',
      mainAdmissionNo: 'ICS2K251001', // Sahd. PK
      assistantAdmissionNo: 'ICS2K251005', // Ahmed Arif Fawaz
    },
    {
      className: 'HS 1',
      batchCode: '11',
      mainAdmissionNo: 'ICS2K231102', // Ismaeel Faheem. MP
      assistantAdmissionNo: 'ICS2K231119', // Muhammed Bishal. P
    },
    {
      className: '10th',
      batchCode: '12',
      mainAdmissionNo: 'ICS2K241202', // Muhammed Fathah. EK
      assistantAdmissionNo: 'ICS2K241214', // Shamnad. C
    },
    {
      className: '9th',
      batchCode: '13',
      mainAdmissionNo: 'ICS2K251317', // Muhammed Shaheem. M
      assistantAdmissionNo: 'ICS2K251305', // Muhammed Saneeh. OK
    },
    {
      className: '8th',
      batchCode: '14',
      mainAdmissionNo: 'ICS2K261407', // Fuad Saneen M
      assistantAdmissionNo: 'ICS2K261410', // Muhammed Savad M
    },
  ]

  const leaders: ClassLeaderInfo[] = []
  for (const item of batchMapping) {
    const classRoster = students.filter((s) => s.className === item.className)
    const mainStudent =
      (item.mainAdmissionNo
        ? classRoster.find((s) => s.admissionNo === item.mainAdmissionNo)
        : undefined) ?? classRoster[0]
    const assistantStudent =
      (item.assistantAdmissionNo
        ? classRoster.find((s) => s.admissionNo === item.assistantAdmissionNo)
        : undefined) ??
      classRoster[1] ??
      classRoster[0]

    if (mainStudent) {
      leaders.push({
        leaderId: `CL-${item.batchCode}`,
        roleTitle: 'Main Class Leader',
        className: item.className,
        batchCode: item.batchCode,
        studentId: mainStudent.id,
        admissionNo: mainStudent.admissionNo,
        studentName: mainStudent.name,
      })
    }
    if (assistantStudent) {
      leaders.push({
        leaderId: `ACL-${item.batchCode}`,
        roleTitle: 'Assistant Class Leader',
        className: item.className,
        batchCode: item.batchCode,
        studentId: assistantStudent.id,
        admissionNo: assistantStudent.admissionNo,
        studentName: assistantStudent.name,
      })
    }
  }
  return leaders
})()

export function getClassLeadersForClass(className: string): ClassLeaderInfo[] {
  const norm = normalizeClassName(className)
  return CLASS_LEADERS.filter((item) => normalizeClassName(item.className) === norm)
}

export function getLeaderIdForClass(className: string, studentId?: string): string {
  const norm = normalizeClassName(className)
  if (studentId) {
    const byStudent = CLASS_LEADERS.find(
      (item) => normalizeClassName(item.className) === norm && item.studentId === studentId,
    )
    if (byStudent) return byStudent.leaderId
  }
  const found = CLASS_LEADERS.find((item) => normalizeClassName(item.className) === norm)
  return found?.leaderId ?? 'CL-14'
}

export function getLeaderInfoForStudent(student: Student): ClassLeaderInfo {
  const exact = CLASS_LEADERS.find((item) => item.studentId === student.id)
  if (exact) return exact
  const classMain = CLASS_LEADERS.find((item) => item.className === student.className)
  return (
    classMain ?? {
      leaderId: 'CL-14',
      roleTitle: 'Main Class Leader',
      className: student.className,
      batchCode: '14',
      studentId: student.id,
      admissionNo: student.admissionNo,
      studentName: student.name,
    }
  )
}

export function findClassLeaderByIdentifier(
  identifier: string,
): { student: Student; leaderId: string; roleTitle: 'Main Class Leader' | 'Assistant Class Leader' } | undefined {
  const cleaned = normalizeAdmissionKey(identifier)
  if (!cleaned) return undefined

  // 1. Direct match on Leader ID (e.g. CL-14, ACL-14, CL14, ACL14, CL-07, ACL-07)
  const directLeader = CLASS_LEADERS.find(
    (item) => normalizeAdmissionKey(item.leaderId) === cleaned,
  )
  if (directLeader) {
    const student =
      students.find((s) => s.id === directLeader.studentId) ??
      students.find((s) => s.className === directLeader.className) ??
      students[0]
    return {
      student,
      leaderId: directLeader.leaderId,
      roleTitle: directLeader.roleTitle,
    }
  }

  // 2. Support CL-14-A / CL14A / CL-14-2 format for Assistant Class Leader
  if (cleaned.startsWith('ACL') || cleaned.endsWith('A') || cleaned.endsWith('2')) {
    const digits = cleaned.replace(/[^0-9]/g, '').slice(0, 2)
    if (digits) {
      const padded = digits.padStart(2, '0')
      const assistant = CLASS_LEADERS.find(
        (item) =>
          item.roleTitle === 'Assistant Class Leader' &&
          (item.batchCode === padded || item.batchCode === digits),
      )
      if (assistant && (cleaned.startsWith('ACL') || cleaned.startsWith('CL'))) {
        const student =
          students.find((s) => s.id === assistant.studentId) ??
          students[1] ??
          students[0]
        return {
          student,
          leaderId: assistant.leaderId,
          roleTitle: assistant.roleTitle,
        }
      }
    }
  }

  // 3. Check if the user entered an authorized Class Leader's Student Admission Number
  const matchedByAdmission = findStudentByAdmissionNo(identifier)
  if (matchedByAdmission) {
    const matchingLeader = CLASS_LEADERS.find(
      (item) => item.studentId === matchedByAdmission.id,
    )
    if (matchingLeader) {
      return {
        student: matchedByAdmission,
        leaderId: matchingLeader.leaderId,
        roleTitle: matchingLeader.roleTitle,
      }
    }
    return undefined
  }

  // 4. Support legacy placeholder "CL-8B-03" or "LEADER" / "ASSISTANT"
  if (cleaned === 'CL8B03' || cleaned === 'LEADER' || cleaned === 'CLASSLEADER') {
    const fallback = CLASS_LEADERS[0]
    const student =
      students.find((s) => s.id === fallback.studentId) ?? students[0]
    return {
      student,
      leaderId: fallback.leaderId,
      roleTitle: fallback.roleTitle,
    }
  }
  if (cleaned === 'ACLEADER' || cleaned === 'ASSISTANTLEADER') {
    const fallback = CLASS_LEADERS[1] ?? CLASS_LEADERS[0]
    const student =
      students.find((s) => s.id === fallback.studentId) ?? students[1] ?? students[0]
    return {
      student,
      leaderId: fallback.leaderId,
      roleTitle: fallback.roleTitle,
    }
  }

  // 5. Match by batch digits in CL-XX or ACL-XX (e.g. CL-7 -> 07, ACL-7 -> 07)
  if (cleaned.startsWith('CL') || cleaned.startsWith('ACL')) {
    const isAssistant = cleaned.startsWith('ACL')
    const digits = cleaned.replace(/[^0-9]/g, '')
    if (digits) {
      const padded = digits.padStart(2, '0')
      const byBatch = CLASS_LEADERS.find(
        (item) =>
          (item.batchCode === padded || item.batchCode === digits) &&
          item.roleTitle ===
            (isAssistant ? 'Assistant Class Leader' : 'Main Class Leader'),
      )
      if (byBatch) {
        const student =
          students.find((s) => s.id === byBatch.studentId) ??
          students.find((s) => s.className === byBatch.className) ??
          students[0]
        return {
          student,
          leaderId: byBatch.leaderId,
          roleTitle: byBatch.roleTitle,
        }
      }
    }
  }

  return undefined
}

export type PeriodAttendanceStatus = 'present' | 'absent' | 'leave'

export type PeriodSessionStatus = 'conducted' | 'not-held' | 'substituted'

export const NOT_HELD_REASONS = [
  'Usthad on Personal / Medical Leave',
  'Official Academy / Jamiathul Hind Duty',
  'Combined Session / Special Lecture',
  'Internal Exam / Study Revision Hour',
  'Event outside the academy / Dikr',
] as const

export type SubstituteUsthadAssignment = {
  usthadId: string
  usthadName: string
  assignedBy: string
  assignedAt: string
}

export type PeriodAttendanceSubmission = {
  key: string // `${date}__${className}__${periodIndex}`
  date: string // YYYY-MM-DD
  className: string
  periodIndex: number // 1-based period number
  periodLabel: string
  periodTime: string
  subject: string
  teacher: string
  submittedByLeaderId: string
  submittedByName: string
  submittedByRole?: 'Class Leader' | 'Usthad' | 'Substitute Usthad' | 'Class Usthad' | 'Principal'
  submittedAt: string // ISO string
  lastEditedByName?: string
  lastEditedByRole?: 'Class Leader' | 'Usthad' | 'Substitute Usthad' | 'Class Usthad' | 'Principal'
  lastEditedById?: string
  lastEditedAt?: string // ISO string
  editCount?: number
  records: Record<string, PeriodAttendanceStatus> // studentId -> status
  reasons?: Record<string, string> // studentId -> selected reason for absent or leave
  sessionStatus?: PeriodSessionStatus // 'conducted' | 'not-held' | 'substituted'
  notHeldReason?: string // why the regular usthad did not take the class
  markedNotHeldBy?: string // role & name of who marked the period not held
  substituteUsthad?: SubstituteUsthadAssignment
}

export type PrincipalProfile = {
  id: string
  staffId: string
  usthadId: string
  usthadStaffId: string
  assignedClassName: string
  assignedClasses: string[]
  assignedClassesLabel: string
  assignedBatch: string
  avatarUrl?: string
  name: string
  shortName: string
  designation: string
  qualification: string
  email: string
  phone: string
}

export const ACADEMY_PRINCIPAL: PrincipalProfile = {
  id: 'principal-1',
  staffId: 'ADM-001',
  usthadId: 'usthad-07',
  usthadStaffId: 'UST-07',
  assignedClassName: 'BS 3',
  assignedClasses: ['BS 3', 'BS 1'],
  assignedClassesLabel: 'BS 3 & BS 1',
  assignedBatch: 'Batch 07 & Batch 09',
  avatarUrl: '/images/yasir-usthad.jpg',
  name: 'Usthad Yasir Ahsani',
  shortName: 'Usthad Yasir Ahsani',
  designation: "Principal • ICS Academy & Da'wa College Manhappatta",
  qualification: 'Ahsani Scholar in Islamic Jurisprudence & Educational Leadership (Jamiathul Hind)',
  email: 'principal@icsacademy.edu.in',
  phone: '+91 94470 00101',
}

export function findPrincipalByIdentifier(identifier: string): PrincipalProfile | undefined {
  const cleaned = normalizeAdmissionKey(identifier)
  if (!cleaned) return undefined
  const activePrincipalLoginKey = normalizeAdmissionKey(ACADEMY_PRINCIPAL.staffId || 'ADM-001')
  const activePrincipalStaffKey = normalizeAdmissionKey(ACADEMY_PRINCIPAL.usthadStaffId || 'UST-07')
  const isCustomPrincipalId = activePrincipalLoginKey !== 'ADM001'
  if (cleaned === activePrincipalLoginKey || cleaned === activePrincipalStaffKey) {
    return ACADEMY_PRINCIPAL
  }
  const activePrincipalTokens = extractPersonalUsthadTokens(ACADEMY_PRINCIPAL.name)
  const matchesActivePrincipalName = activePrincipalTokens.some(
    (tok) => tok.length >= 4 && cleaned.includes(tok.toUpperCase()),
  )
  if (
    matchesActivePrincipalName ||
    (!isCustomPrincipalId &&
      (cleaned === 'ADM001' ||
        cleaned === 'ADM1' ||
        cleaned === 'PRINCIPAL' ||
        cleaned === 'PRICIPAL' ||
        cleaned === 'ICSADMIN' ||
        cleaned === 'ADMIN' ||
        cleaned === 'PRN001' ||
        cleaned.startsWith('ADM') ||
        cleaned.startsWith('PRN')))
  ) {
    return ACADEMY_PRINCIPAL
  }
  return undefined
}

export const PERIOD_ATTENDANCE_STORAGE_KEY = 'ics_period_attendance_v2'
export const DELETED_PERIOD_KEYS_STORAGE_KEY = 'ics_deleted_period_keys_v2'

export function loadDeletedPeriodKeys(): Record<string, number> {
  if (typeof window === 'undefined') return {}
  try {
    const raw = window.localStorage.getItem(DELETED_PERIOD_KEYS_STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, number>
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function saveDeletedPeriodKeys(map: Record<string, number>): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(DELETED_PERIOD_KEYS_STORAGE_KEY, JSON.stringify(map))
  } catch {
    // Ignore storage errors
  }
}

export function loadPeriodAttendanceSubmissions(): Record<string, PeriodAttendanceSubmission> {
  if (typeof window === 'undefined') return {}
  ensureCleanLaunchStorage()
  try {
    const raw = window.localStorage.getItem(PERIOD_ATTENDANCE_STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, PeriodAttendanceSubmission>
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function isPeriodSubmissionDataIdentical(
  a?: PeriodAttendanceSubmission,
  b?: PeriodAttendanceSubmission,
): boolean {
  if (!a || !b) return false
  if ((a.sessionStatus ?? 'conducted') !== (b.sessionStatus ?? 'conducted')) return false
  if ((a.notHeldReason ?? '') !== (b.notHeldReason ?? '')) return false
  if ((a.substituteUsthad?.usthadId ?? '') !== (b.substituteUsthad?.usthadId ?? '')) return false
  if (JSON.stringify(a.records ?? {}) !== JSON.stringify(b.records ?? {})) return false
  if (JSON.stringify(a.reasons ?? {}) !== JSON.stringify(b.reasons ?? {})) return false
  return true
}

const RTDB_RECORDED_PERIODS_PATH = 'campusChatMeta/__recordedPeriods'


function isTestCloudSyncDisabled(): boolean {
  return Boolean(
    (globalThis as { __ICS_TEST_DISABLE_CLOUD_SYNC__?: boolean }).__ICS_TEST_DISABLE_CLOUD_SYNC__,
  )
}

function mirrorRecordedPeriodToRtdb(
  sub: Pick<PeriodAttendanceSubmission, 'date' | 'className' | 'periodIndex' | 'submittedByName' | 'sessionStatus'>,
  isDeleted: boolean,
): void {
  if (typeof window === 'undefined' || isTestCloudSyncDisabled()) return
  const dateKey = String(sub.date || '').trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return
  const periodKey = buildRecordedPeriodAlarmKey(sub.className, sub.periodIndex)
  if (!periodKey) return
  const path = `${RTDB_RECORDED_PERIODS_PATH}/${dateKey}/${periodKey}`
  const restUrl = `${RTDB_DATABASE_URL}/${RTDB_RECORDED_PERIODS_PATH}/${encodeURIComponent(dateKey)}/${encodeURIComponent(periodKey)}.json`

  try {
    if (isDeleted) {
      void rtdbRemove(rtdbRef(rtdb, path)).catch(() => {
        void fetch(restUrl, { method: 'DELETE' }).catch(() => {})
      })
    } else {
      const payload = {
        recordedAtMs: Date.now(),
        className: normalizeClassName(sub.className),
        periodIndex: Number(sub.periodIndex) || 0,
        sessionStatus: sub.sessionStatus || 'conducted',
        submittedBy: String(sub.submittedByName || '').slice(0, 80),
      }
      void rtdbSet(rtdbRef(rtdb, path), payload).catch(() => {
        void fetch(restUrl, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }).catch(() => {})
      })
    }
  } catch {
    // Ignore offline RTDB mirror errors
  }
}

export function savePeriodAttendanceSubmissions(
  map: Record<string, PeriodAttendanceSubmission>,
): void {
  if (typeof window === 'undefined') return
  ensureCleanLaunchStorage()
  try {
    const prev = loadPeriodAttendanceSubmissions()

    const changedSubs: PeriodAttendanceSubmission[] = []
    let isUpdate = false
    for (const k of Object.keys(map)) {
      const cur = map[k]
      const old = prev[k]
      if (!old || !isPeriodSubmissionDataIdentical(old, cur)) {
        if (changedSubs.length === 0) {
          isUpdate = Boolean(old)
        }
        changedSubs.push(cur)
      }
    }

    const changedSub = changedSubs[0] ?? null
    if (!changedSub) {
      return
    }

    const deletedMap = loadDeletedPeriodKeys()
    let deletedMapChanged = false
    for (const k of Object.keys(map)) {
      if (k in deletedMap) {
        delete deletedMap[k]
        deletedMapChanged = true
      }
    }
    if (deletedMapChanged) {
      saveDeletedPeriodKeys(deletedMap)
    }

    window.localStorage.setItem(PERIOD_ATTENDANCE_STORAGE_KEY, JSON.stringify(map))
    window.dispatchEvent(new CustomEvent('ics-period-attendance-updated'))
    window.dispatchEvent(new CustomEvent('ics-attendance-updated'))

    let notif: CampusNotification | undefined
    if (changedSub) {
      const actorDisplay = changedSub.lastEditedByName || changedSub.submittedByName
      const statusText =
        changedSub.sessionStatus === 'not-held'
          ? `Marked Not Held (${changedSub.notHeldReason || 'Usthad Leave'})`
          : changedSub.sessionStatus === 'substituted'
            ? `Substitute Assigned: ${changedSub.substituteUsthad?.usthadName || 'Usthad'}`
            : isUpdate
              ? `Attendance Corrected by ${actorDisplay}${changedSub.lastEditedByRole ? ` (${changedSub.lastEditedByRole})` : ''}`
              : `Attendance Marked by ${changedSub.submittedByName}`

      notif = createAndStoreCampusNotification({
        type: 'period-attendance',
        title: `${changedSub.periodLabel} • ${changedSub.className}`,
        message: `${changedSub.subject}: ${statusText} (${changedSub.date})`,
        targetClass: changedSub.className,
        actorName: actorDisplay,
        href: '#attendance',
      })
    }

    for (const subItem of changedSubs) {
      void writePeriodAttendanceToCloud(subItem, { isDeleted: false })
      mirrorRecordedPeriodToRtdb(subItem, false)
    }

    pushCampusSyncToServer({
      periodSubmissions: map,
      ...(notif ? { notification: notif } : {}),
    })

    // Directly notify any newly assigned Substitute Usthad (works logged in & logged out via Phone Owner push)
    for (const subItem of changedSubs) {
      if (subItem.sessionStatus !== 'substituted' || !subItem.substituteUsthad?.usthadId) {
        continue
      }
      const prevSub = prev[subItem.key]
      const prevSubId = prevSub?.sessionStatus === 'substituted'
        ? getCanonicalUsthadId(prevSub.substituteUsthad?.usthadId)
        : ''
      const nextSubId = getCanonicalUsthadId(subItem.substituteUsthad.usthadId)
      if (!nextSubId || nextSubId === prevSubId) continue

      const subHref = `#usthad-attendance?class=${encodeURIComponent(subItem.className)}&period=${subItem.periodIndex}`
      const directSubNotif = createAndStoreCampusNotification({
        type: 'period-attendance',
        title: `Substitute Class · Class ${subItem.className} (${subItem.periodLabel})`,
        message: `${subItem.subject} (${subItem.periodTime || 'Scheduled Period'}) on ${subItem.date} • Assigned by ${subItem.substituteUsthad.assignedBy || 'Usthad'}`,
        targetRecipientId: nextSubId,
        targetClass: subItem.className,
        actorName: subItem.substituteUsthad.assignedBy || subItem.lastEditedByName || subItem.submittedByName,
        href: subHref,
      })
      void pushCampusSyncToServer({ notification: directSubNotif })
    }
  } catch {
    // Ignore storage errors
  }
}

export function deletePeriodAttendanceSubmission(
  key: string,
  actorInfo?: { name: string; role: string },
): Record<string, PeriodAttendanceSubmission> {
  if (typeof window === 'undefined') return {}
  ensureCleanLaunchStorage()
  try {
    const currentMap = loadPeriodAttendanceSubmissions()
    const targetSub = currentMap[key]
    const nextMap = { ...currentMap }
    delete nextMap[key]

    const deletedAtMs = Date.now()
    const deletedMap = loadDeletedPeriodKeys()
    deletedMap[key] = deletedAtMs
    saveDeletedPeriodKeys(deletedMap)

    window.localStorage.setItem(PERIOD_ATTENDANCE_STORAGE_KEY, JSON.stringify(nextMap))
    window.dispatchEvent(new CustomEvent('ics-period-attendance-updated'))
    window.dispatchEvent(new CustomEvent('ics-attendance-updated'))

    let notif: CampusNotification | undefined
    if (targetSub) {
      const actorText = actorInfo
        ? `${actorInfo.name} (${actorInfo.role})`
        : targetSub.submittedByName
      notif = createAndStoreCampusNotification({
        type: 'period-attendance',
        title: `${targetSub.periodLabel} Reset • ${targetSub.className}`,
        message: `${targetSub.subject} (${targetSub.date}) attendance submission was cleared by ${actorText}.`,
        targetClass: targetSub.className,
        actorName: actorInfo?.name || targetSub.submittedByName,
        href: '#attendance',
      })
    }

    const keyParts = key.split('__')
    const tombstoneSub: PeriodAttendanceSubmission = targetSub ?? {
      key,
      date: keyParts[0] || new Date().toISOString().slice(0, 10),
      className: keyParts[1] || 'BS 3',
      periodIndex: Math.max(1, Math.min(15, Number(keyParts[2]) || 1)),
      periodLabel: `Period ${Math.max(1, Math.min(15, Number(keyParts[2]) || 1))}`,
      periodTime: '',
      subject: '',
      teacher: '',
      submittedByLeaderId: actorInfo?.role || 'ADM-001',
      submittedByName: actorInfo?.name || ACADEMY_PRINCIPAL.name,
      submittedAt: new Date(deletedAtMs).toISOString(),
      records: {},
      sessionStatus: 'conducted',
    }
    void writePeriodAttendanceToCloud(tombstoneSub, {
      isDeleted: true,
      deletedAtMs,
    })
    mirrorRecordedPeriodToRtdb(tombstoneSub, true)

    pushCampusSyncToServer({
      deletedPeriodKey: key,
      deletedAtMs,
      ...(notif ? { notification: notif } : {}),
    })
    return nextMap
  } catch {
    return loadPeriodAttendanceSubmissions()
  }
}

export type CampusNotificationType =
  | 'notice'
  | 'attendance'
  | 'period-attendance'
  | 'leave'
  | 'chat'

export type CampusNotification = {
  id: string
  type: CampusNotificationType
  title: string
  message: string
  category?: string
  targetClass?: string
  targetClasses?: string[]
  targetStudentId?: string
  targetRecipientId?: string
  targetRecipientIds?: string[]
  targetPrincipalAndManagerOnly?: boolean
  targetStaffOnly?: boolean
  actorId?: string
  actorName?: string
  actorAvatarUrl?: string
  href?: string
  createdAt: string
  createdAtMs: number
}

export const DEVICE_BOUND_IDENTITY_STORAGE_KEY = 'ics_device_bound_identity_v1'

export type DeviceBoundIdentity = {
  role: 'student' | 'class-leader' | 'usthad' | 'principal' | 'institution'
  actorId: string
  actorName: string
  className: string
  assignedClasses: string[]
  isStaff: boolean
  isPrincipal: boolean
  identifierHint?: string
  boundAtMs: number
}

export function bindDeviceNotificationIdentity(
  identity: Omit<DeviceBoundIdentity, 'boundAtMs'>,
  options?: { forceOverwritePrimaryOwner?: boolean },
): void {
  if (typeof window === 'undefined' || !identity.actorId) return
  try {
    const canonicalActorId = identity.actorId.startsWith('usthad-')
      ? getCanonicalUsthadId(identity.actorId)
      : identity.actorId
    const normalizedIdentity = {
      ...identity,
      actorId: canonicalActorId,
    }
    const existing = loadDeviceBoundIdentity()
    // If this phone already has a Primary Owner and a different person (e.g. a friend) logs in,
    // DO NOT overwrite the phone's Primary Owner unless forceOverwritePrimaryOwner is explicitly true!
    if (
      existing &&
      existing.actorId &&
      getCanonicalUsthadId(existing.actorId) !== canonicalActorId &&
      !options?.forceOverwritePrimaryOwner
    ) {
      return
    }
    const payload: DeviceBoundIdentity = {
      ...normalizedIdentity,
      identifierHint:
        normalizedIdentity.identifierHint ||
        (existing && getCanonicalUsthadId(existing.actorId) === canonicalActorId
          ? existing.identifierHint
          : undefined),
      boundAtMs: Date.now(),
    }
    window.localStorage.setItem(DEVICE_BOUND_IDENTITY_STORAGE_KEY, JSON.stringify(payload))
    if (
      options?.forceOverwritePrimaryOwner ||
      !existing ||
      getCanonicalUsthadId(existing.actorId) !== canonicalActorId ||
      existing.role !== payload.role
    ) {
      window.dispatchEvent(new CustomEvent('ics-device-owner-changed', { detail: payload }))
      window.dispatchEvent(new CustomEvent('ics-auth-updated'))
    }
  } catch {
    // Ignore storage errors
  }
}

export function clearDeviceNotificationIdentity(): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.removeItem(DEVICE_BOUND_IDENTITY_STORAGE_KEY)
    window.dispatchEvent(new CustomEvent('ics-device-owner-changed', { detail: null }))
    window.dispatchEvent(new CustomEvent('ics-auth-updated'))
  } catch {
    // Ignore storage errors
  }
}

export function getPrimaryDeviceOwnerIdentity(): DeviceBoundIdentity | null {
  return loadDeviceBoundIdentity()
}

export interface StrictPhoneOwnerNotificationProfile {
  role: 'student' | 'class-leader' | 'usthad' | 'principal' | 'institution'
  actorId: string
  actorName: string
  className: string
  assignedClasses: string[]
  isStaff: boolean
  isPrincipal: boolean
  identifierHint?: string
}

/**
 * Resolves the strictly registered Phone Owner profile for alarms & notifications.
 * Returns null when NO Phone Owner has been explicitly configured on this device.
 * Normal logins never override or substitute for the Phone Owner.
 */
export function getStrictPhoneOwnerNotificationProfile(): StrictPhoneOwnerNotificationProfile | null {
  const owner = loadDeviceBoundIdentity()
  if (!owner || !owner.actorId) return null

  if (owner.role === 'institution' || owner.actorId === ACADEMY_MANAGER.id) {
    const isAssistantOwner =
      owner.actorId === ACADEMY_ASSISTANT_MANAGER.id ||
      isAssistantManagerUsthad(owner.actorId)
    const activeMgr = isAssistantOwner ? getLiveAssistantManagerProfile() : ACADEMY_MANAGER
    return {
      role: 'institution',
      actorId: activeMgr.usthadId || activeMgr.id,
      actorName: activeMgr.name,
      className: 'Institution',
      assignedClasses: [...ALL_ACADEMY_CLASS_NAMES],
      isStaff: true,
      isPrincipal: true,
      identifierHint: activeMgr.staffId,
    }
  }

  if (owner.role === 'principal') {
    const canonicalPrinId = getCanonicalUsthadId(ACADEMY_PRINCIPAL.usthadId || 'usthad-07')
    return {
      role: 'principal',
      actorId: canonicalPrinId,
      actorName: ACADEMY_PRINCIPAL.name,
      className: ACADEMY_PRINCIPAL.assignedClassName || 'BS 3',
      assignedClasses: [...ALL_ACADEMY_CLASS_NAMES],
      isStaff: true,
      isPrincipal: true,
      identifierHint: ACADEMY_PRINCIPAL.staffId,
    }
  }

  if (owner.role === 'usthad') {
    const canonicalId = getCanonicalUsthadId(owner.actorId)
    const liveUsthad =
      OFFICIAL_CLASS_USTHADS.find((u) => getCanonicalUsthadId(u.id) === canonicalId) ??
      CLASS_USTHADS.find((u) => getCanonicalUsthadId(u.id) === canonicalId)
    const isPrin = canonicalId === getCanonicalUsthadId(ACADEMY_PRINCIPAL.usthadId)
    const liveAssigned = isPrin
      ? [...ALL_ACADEMY_CLASS_NAMES]
      : liveUsthad
        ? getUsthadLeaveAuthorizedClasses(liveUsthad, getActiveSemester())
        : Array.isArray(owner.assignedClasses)
          ? owner.assignedClasses
          : []
    return {
      role: 'usthad',
      actorId: canonicalId || owner.actorId,
      actorName: liveUsthad?.name || owner.actorName,
      className: liveUsthad?.className || owner.className,
      assignedClasses: liveAssigned,
      isStaff: true,
      isPrincipal: isPrin,
      identifierHint: liveUsthad?.staffId || owner.identifierHint,
    }
  }

  // Student or Class Leader Phone Owner
  const liveStudent = students.find((s) => s.id === owner.actorId)
  const resolvedClass = liveStudent?.className || owner.className || ''
  return {
    role: owner.role === 'class-leader' ? 'class-leader' : 'student',
    actorId: liveStudent?.id || owner.actorId,
    actorName: liveStudent?.name || owner.actorName,
    className: resolvedClass,
    assignedClasses: resolvedClass ? [resolvedClass] : [],
    isStaff: false,
    isPrincipal: false,
    identifierHint: owner.identifierHint || liveStudent?.admissionNo,
  }
}

/**
 * Strictly checks whether a notification should be delivered as a phone alert/popup
 * to this device's explicitly registered Phone Owner.
 * Returns false if NO Phone Owner is set on this phone.
 */
export function isNotificationVisibleForDeviceOwner(notif: CampusNotification): boolean {
  const owner = getStrictPhoneOwnerNotificationProfile()
  if (!owner || !owner.actorId) return false

  const myActorId = owner.actorId
  const myActorName = owner.actorName
  const normFilter = normalizeClassName(owner.className)
  const normAssignedClasses = owner.assignedClasses.map((c) => normalizeClassName(c))
  const normTargetClass = normalizeClassName(notif.targetClass)
  const normTargetClasses = (notif.targetClasses ?? []).map((c) => normalizeClassName(c))

  // 1. Self-Exclusion (also matches Principal acting via principal-01 vs canonical Principal Usthad ID)
  const canonicalPrincipalUsthadId = getCanonicalUsthadId(ACADEMY_PRINCIPAL.usthadId || 'usthad-07')
  const canonicalActorId =
    notif.actorId && notif.actorId.startsWith('usthad-')
      ? getCanonicalUsthadId(notif.actorId)
      : notif.actorId || ''
  const canonicalMyActorId = myActorId.startsWith('usthad-')
    ? getCanonicalUsthadId(myActorId)
    : myActorId
  const actorIsPrincipal =
    canonicalActorId === ACADEMY_PRINCIPAL.id ||
    canonicalActorId === 'principal-01' ||
    (Boolean(canonicalPrincipalUsthadId) && canonicalActorId === canonicalPrincipalUsthadId)
  const ownerIsPrincipal =
    owner.isPrincipal ||
    owner.role === 'principal' ||
    myActorId === ACADEMY_PRINCIPAL.id ||
    myActorId === 'principal-01' ||
    (Boolean(canonicalPrincipalUsthadId) && canonicalMyActorId === canonicalPrincipalUsthadId)

  if (
    (notif.actorId && myActorId && (notif.actorId === myActorId || canonicalActorId === canonicalMyActorId)) ||
    (actorIsPrincipal && ownerIsPrincipal)
  ) {
    return false
  }
  if (
    !notif.actorId &&
    notif.actorName &&
    myActorName &&
    notif.actorName.trim().toLowerCase() === myActorName.trim().toLowerCase()
  ) {
    return false
  }

  // 2. Direct Recipient
  if (notif.targetRecipientId) {
    const canonicalTarget = notif.targetRecipientId.startsWith('usthad-')
      ? getCanonicalUsthadId(notif.targetRecipientId)
      : notif.targetRecipientId
    return notif.targetRecipientId === myActorId || canonicalTarget === canonicalMyActorId
  }

  // 2b. Private Usthad Leave Alerts: Strictly Principal, Institution Manager & Assistant Manager ONLY
  if (notif.targetPrincipalAndManagerOnly || notif.category === 'usthad-leave-private') {
    const isManagerOwner =
      owner.role === 'institution' ||
      myActorId === ACADEMY_MANAGER.id ||
      isAssistantManagerUsthad(canonicalMyActorId) ||
      String(myActorId).startsWith('manager-')
    return ownerIsPrincipal || isManagerOwner
  }

  // 2c. Student Leave granted by Class Usthad: Strictly Principal ONLY
  if (notif.category === 'student-leave-principal-only') {
    return ownerIsPrincipal
  }

  // 2d. Student Leave / Return (Executive Leadership Alert): Strictly Principal, Swadr & Staff Secretary ONLY
  if (notif.category === 'student-leave-exec-only') {
    if (ownerIsPrincipal) return true
    const swadrId = getActiveSwadrUsthadId()
    const secretaryId = getActiveStaffSecretaryUsthadId()
    return Boolean(
      (swadrId && canonicalMyActorId === swadrId) ||
        (secretaryId && canonicalMyActorId === secretaryId),
    )
  }

  if (Array.isArray(notif.targetRecipientIds) && notif.targetRecipientIds.length > 0) {
    return notif.targetRecipientIds.some((rid) => {
      const canonicalTarget = rid.startsWith('usthad-') ? getCanonicalUsthadId(rid) : rid
      return rid === myActorId || canonicalTarget === canonicalMyActorId
    })
  }

  // 3. Staff Room / Staff-Only Targeting
  if (notif.targetStaffOnly) {
    if (!owner.isStaff) return false
    if (
      notif.type === 'leave' &&
      normTargetClass &&
      normTargetClass !== 'ALL' &&
      !owner.isPrincipal
    ) {
      const ownerUsthad = OFFICIAL_CLASS_USTHADS.find(
        (u) => getCanonicalUsthadId(u.id) === getCanonicalUsthadId(myActorId),
      )
      return (
        hasInstitutionWideLeaveAuthority(ownerUsthad) ||
        (ownerUsthad ? isUsthadAssignedClassUsthadOfBatch(ownerUsthad, normTargetClass) : false)
      )
    }
    return true
  }

  // 4. Batch Group Chat
  if (notif.type === 'chat') {
    if (normTargetClass && normTargetClass !== 'ALL') {
      if (!owner.isStaff) {
        return normFilter === normTargetClass
      }
      return (
        normFilter === normTargetClass ||
        normAssignedClasses.includes(normTargetClass)
      )
    }
    return false
  }

  // 5. Student / Class Leader Phone Owner
  if (!owner.isStaff) {
    if (notif.targetStudentId && notif.targetStudentId !== myActorId) {
      return false
    }
    if (notif.type === 'attendance' || notif.type === 'leave') {
      return Boolean(notif.targetStudentId && notif.targetStudentId === myActorId)
    }
    if (normTargetClasses.length > 0 && !normTargetClasses.includes('ALL')) {
      if (normFilter && !normTargetClasses.includes(normFilter)) {
        return false
      }
    }
    if (normTargetClass && normTargetClass !== 'ALL') {
      if (normFilter && normTargetClass !== normFilter) {
        return false
      }
    }
    return true
  }

  // 6. Staff (Usthad / Principal / Manager) Phone Owner
  if (!owner.isPrincipal) {
    if (normTargetClasses.length > 0 && !normTargetClasses.includes('ALL')) {
      const matchesAny =
        (normFilter && normTargetClasses.includes(normFilter)) ||
        normAssignedClasses.some((c) => normTargetClasses.includes(c))
      if (!matchesAny) return false
    }
    if (normTargetClass && normTargetClass !== 'ALL') {
      if (notif.type === 'leave') {
        if (!normAssignedClasses.includes(normTargetClass)) return false
      } else {
        const matchesSingle =
          normFilter === normTargetClass ||
          normAssignedClasses.includes(normTargetClass)
        if (!matchesSingle) return false
      }
    }
  }

  return true
}

function loadDeviceBoundIdentity(): DeviceBoundIdentity | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(DEVICE_BOUND_IDENTITY_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as DeviceBoundIdentity
    if (parsed && typeof parsed === 'object' && parsed.actorId) {
      return parsed
    }
    return null
  } catch {
    return null
  }
}

export function getCurrentSessionIdentity(): {
  isAuthenticated: boolean
  hasDeviceIdentity: boolean
  role: 'student' | 'class-leader' | 'usthad' | 'principal' | 'institution'
  actorId: string
  actorName: string
  className: string
  assignedClasses: string[]
  isStaff: boolean
  isPrincipal: boolean
  identifierHint?: string
} {
  if (typeof window === 'undefined') {
    return {
      isAuthenticated: false,
      hasDeviceIdentity: false,
      role: 'student',
      actorId: '',
      actorName: '',
      className: '',
      assignedClasses: [],
      isStaff: false,
      isPrincipal: false,
    }
  }
  try {
    const isAuthenticated = window.localStorage.getItem('isAuthenticated') === 'true'
    if (!isAuthenticated) {
      // Fall back to the remembered Primary Phone Owner Identity on this phone so notifications
      // strictly targeted to the phone owner's ID/class continue to arrive even while logged out!
      const bound = loadDeviceBoundIdentity()
      if (bound) {
        return {
          isAuthenticated: false,
          hasDeviceIdentity: true,
          role: bound.role,
          actorId: bound.actorId.startsWith('usthad-')
            ? getCanonicalUsthadId(bound.actorId)
            : bound.actorId,
          actorName: bound.actorName,
          className: bound.className,
          assignedClasses: Array.isArray(bound.assignedClasses) ? bound.assignedClasses : [],
          isStaff: Boolean(bound.isStaff),
          isPrincipal: Boolean(bound.isPrincipal),
          identifierHint: bound.identifierHint,
        }
      }
      return {
        isAuthenticated: false,
        hasDeviceIdentity: false,
        role: 'student',
        actorId: '',
        actorName: '',
        className: '',
        assignedClasses: [],
        isStaff: false,
        isPrincipal: false,
      }
    }

    const rawRole = window.localStorage.getItem('authRole') || 'student'
    if (rawRole === 'institution') {
      const activeMgr = getActiveLoggedInManager()
      const identity = {
        role: 'institution' as const,
        actorId: activeMgr.usthadId || activeMgr.id,
        actorName: activeMgr.name,
        className: 'Institution',
        assignedClasses: [...ALL_ACADEMY_CLASS_NAMES],
        isStaff: true,
        isPrincipal: true,
        identifierHint: activeMgr.staffId,
      }
      return {
        isAuthenticated: true,
        hasDeviceIdentity: true,
        ...identity,
      }
    }
    if (rawRole === 'principal') {
      const identity = {
        role: 'principal' as const,
        actorId: getCanonicalUsthadId(ACADEMY_PRINCIPAL.usthadId || 'usthad-07'),
        actorName: ACADEMY_PRINCIPAL.name,
        className: ACADEMY_PRINCIPAL.assignedClassName || 'BS 3',
        assignedClasses: ACADEMY_PRINCIPAL.assignedClasses || ['BS 3', 'BS 1'],
        isStaff: true,
        isPrincipal: true,
        identifierHint: ACADEMY_PRINCIPAL.staffId,
      }
      return {
        isAuthenticated: true,
        hasDeviceIdentity: true,
        ...identity,
      }
    }
    if (rawRole === 'usthad') {
      const savedUsthadId = window.localStorage.getItem('loggedInUsthadId') || ''
      const canonicalSavedId = getCanonicalUsthadId(savedUsthadId)
      const staffId = window.localStorage.getItem('usthadStaffId') || ''
      const usthad =
        OFFICIAL_CLASS_USTHADS.find((u) => u.id === canonicalSavedId) ??
        OFFICIAL_CLASS_USTHADS.find((u) => u.id === savedUsthadId) ??
        CLASS_USTHADS.find((u) => u.id === savedUsthadId) ??
        findUsthadByStaffId(staffId)
      const canonicalActorId = getCanonicalUsthadId(usthad?.id)
      const isPrin = canonicalActorId === getCanonicalUsthadId(ACADEMY_PRINCIPAL.usthadId)
      const identity = {
        role: 'usthad' as const,
        actorId: canonicalActorId,
        actorName: usthad?.name || '',
        className: usthad?.className || '',
        assignedClasses: isPrin
          ? ACADEMY_PRINCIPAL.assignedClasses || ['BS 3', 'BS 1']
          : usthad
            ? getUsthadLeaveAuthorizedClasses(usthad, getActiveSemester())
            : [],
        isStaff: true,
        isPrincipal: isPrin,
        identifierHint: usthad?.staffId || staffId || undefined,
      }
      return {
        isAuthenticated: true,
        hasDeviceIdentity: Boolean(identity.actorId),
        ...identity,
      }
    }
    if (rawRole === 'class-leader') {
      const leaderId =
        window.localStorage.getItem('loggedInLeaderId') ||
        window.localStorage.getItem('classLeaderId') ||
        ''
      const savedStudentId = window.localStorage.getItem('loggedInStudentId') || ''
      const leaderMatch =
        findClassLeaderByIdentifier(leaderId) ??
        (savedStudentId
          ? (() => {
              const st = students.find((s) => s.id === savedStudentId)
              return st ? { student: st, leaderId: 'CL', roleTitle: 'Main Class Leader' as const } : undefined
            })()
          : undefined)
      const identity = {
        role: 'class-leader' as const,
        actorId: leaderMatch?.student.id || '',
        actorName: leaderMatch?.student.name || '',
        className: leaderMatch?.student.className || '',
        assignedClasses: leaderMatch?.student.className ? [leaderMatch.student.className] : [],
        isStaff: false,
        isPrincipal: false,
        identifierHint: leaderId || leaderMatch?.student.admissionNo || undefined,
      }
      return {
        isAuthenticated: true,
        hasDeviceIdentity: Boolean(identity.actorId),
        ...identity,
      }
    }
    const loggedInStudentId = window.localStorage.getItem('loggedInStudentId') || ''
    const st = students.find((s) => s.id === loggedInStudentId)
    const identity = {
      role: 'student' as const,
      actorId: st?.id || '',
      actorName: st?.name || '',
      className: st?.className || '',
      assignedClasses: st?.className ? [st.className] : [],
      isStaff: false,
      isPrincipal: false,
      identifierHint: st?.admissionNo || undefined,
    }
    return {
      isAuthenticated: Boolean(st),
      hasDeviceIdentity: Boolean(st),
      ...identity,
    }
  } catch {
    return {
      isAuthenticated: false,
      hasDeviceIdentity: false,
      role: 'student',
      actorId: '',
      actorName: '',
      className: '',
      assignedClasses: [],
      isStaff: false,
      isPrincipal: false,
    }
  }
}

/**
 * Determines whether a notification should be shown to the current user/device session.
 * Strict Rules:
 * 0. Device Identity Gate: If the phone has neither an active login nor a remembered device ID (`!session.hasDeviceIdentity`), NO notification is shown.
 * 1. Self-Exclusion: The sender (`notif.actorId` or `notif.actorName`) NEVER receives their own notification.
 * 2. Direct Recipient (`notif.targetRecipientId`): Strictly shown ONLY to the user whose `actorId === notif.targetRecipientId`.
 * 3. Staff Room (`notif.targetStaffOnly`): Strictly shown ONLY to Usthads and Principal (excluding sender).
 * 4. Group Chat (`notif.type === 'chat'` with `targetClass`): Strictly shown ONLY to students of that class and the assigned Class Usthad (excluding sender).
 * 5. Personal Student Records (`attendance` / `leave` / `targetStudentId`): Strictly shown ONLY to that student or their Class Usthad / Principal (excluding sender).
 * 6. Class Notices (`targetClass` / `targetClasses`): Shown ONLY to members of those target classes (and Principal for official notices, excluding sender).
 */
export function isNotificationVisibleForStudent(
  notif: CampusNotification,
  studentId?: string,
  classNameFilter?: string,
): boolean {
  const session = getCurrentSessionIdentity()
  if (!session.hasDeviceIdentity && !studentId) {
    return false
  }
  const myActorId = studentId || session.actorId
  const myActorName = session.actorName
  const normFilter = normalizeClassName(classNameFilter || session.className)
  const normAssignedClasses = session.assignedClasses.map((c) => normalizeClassName(c))
  const normTargetClass = normalizeClassName(notif.targetClass)
  const normTargetClasses = (notif.targetClasses ?? []).map((c) => normalizeClassName(c))

  // 1. Self-Exclusion: Never notify the person who sent/created this notification
  const canonicalPrincipalUsthadId = getCanonicalUsthadId(ACADEMY_PRINCIPAL.usthadId || 'usthad-07')
  const canonicalActorId =
    notif.actorId && notif.actorId.startsWith('usthad-')
      ? getCanonicalUsthadId(notif.actorId)
      : notif.actorId || ''
  const canonicalMyActorId =
    myActorId && myActorId.startsWith('usthad-') ? getCanonicalUsthadId(myActorId) : myActorId || ''
  const actorIsPrincipal =
    canonicalActorId === ACADEMY_PRINCIPAL.id ||
    canonicalActorId === 'principal-01' ||
    (Boolean(canonicalPrincipalUsthadId) && canonicalActorId === canonicalPrincipalUsthadId)
  const viewerIsPrincipal =
    !studentId &&
    (session.isPrincipal ||
      session.role === 'principal' ||
      myActorId === ACADEMY_PRINCIPAL.id ||
      myActorId === 'principal-01' ||
      (Boolean(canonicalPrincipalUsthadId) && canonicalMyActorId === canonicalPrincipalUsthadId))

  if (
    (notif.actorId && myActorId && (notif.actorId === myActorId || canonicalActorId === canonicalMyActorId)) ||
    (actorIsPrincipal && viewerIsPrincipal)
  ) {
    return false
  }
  if (
    !notif.actorId &&
    notif.actorName &&
    myActorName &&
    notif.actorName.trim().toLowerCase() === myActorName.trim().toLowerCase()
  ) {
    return false
  }

  // 2. Direct 1-on-1 Chat or Specific Recipient Targeting
  if (notif.targetRecipientId) {
    return Boolean(myActorId && notif.targetRecipientId === myActorId)
  }

  // 2b. Private Usthad Leave Alerts: Strictly Principal, Institution Manager & Assistant Manager ONLY
  if (notif.targetPrincipalAndManagerOnly || notif.category === 'usthad-leave-private') {
    if (studentId) return false
    const isManagerViewer =
      session.role === 'institution' ||
      myActorId === ACADEMY_MANAGER.id ||
      isAssistantManagerUsthad(canonicalMyActorId) ||
      String(myActorId || '').startsWith('manager-')
    return viewerIsPrincipal || isManagerViewer
  }

  // 2c. Student Leave granted by Class Usthad: Strictly Principal ONLY
  if (notif.category === 'student-leave-principal-only') {
    return viewerIsPrincipal
  }

  // 2d. Student Leave / Return (Executive Leadership Alert): Strictly Principal, Swadr & Staff Secretary ONLY
  if (notif.category === 'student-leave-exec-only') {
    if (studentId) return false
    if (viewerIsPrincipal) return true
    const swadrId = getActiveSwadrUsthadId()
    const secretaryId = getActiveStaffSecretaryUsthadId()
    return Boolean(
      (swadrId && canonicalMyActorId === swadrId) ||
        (secretaryId && canonicalMyActorId === secretaryId),
    )
  }

  if (Array.isArray(notif.targetRecipientIds) && notif.targetRecipientIds.length > 0) {
    if (!myActorId) return false
    return notif.targetRecipientIds.some((rid) => {
      const canonicalTarget = rid.startsWith('usthad-') ? getCanonicalUsthadId(rid) : rid
      return rid === myActorId || canonicalTarget === canonicalMyActorId
    })
  }

  // 3. Staff Room Group Targeting (Usthads & Principal only)
  if (notif.targetStaffOnly) {
    if (studentId || !session.isStaff) return false
    // Leave/Return permission requests belong to Principal, Swadr, Staff Secretary,
    // and the assigned Class Usthad of that student's class (not subject-only Usthads).
    if (
      notif.type === 'leave' &&
      normTargetClass &&
      normTargetClass !== 'ALL' &&
      !session.isPrincipal
    ) {
      const sessionUsthad = OFFICIAL_CLASS_USTHADS.find(
        (u) => getCanonicalUsthadId(u.id) === getCanonicalUsthadId(myActorId),
      )
      return (
        hasInstitutionWideLeaveAuthority(sessionUsthad) ||
        (sessionUsthad ? isUsthadAssignedClassUsthadOfBatch(sessionUsthad, normTargetClass) : false)
      )
    }
    return true
  }

  // 4. Batch Group Chat Targeting (Strictly members of that class + assigned Class Usthad)
  if (notif.type === 'chat') {
    if (normTargetClass && normTargetClass !== 'ALL') {
      if (studentId || !session.isStaff) {
        return normFilter === normTargetClass
      }
      return (
        normFilter === normTargetClass ||
        normAssignedClasses.includes(normTargetClass)
      )
    }
    return false
  }

  // 5. Student / Class Leader session rules
  if (studentId || !session.isStaff) {
    const effectiveStudentId = studentId || session.actorId
    if (notif.targetStudentId && notif.targetStudentId !== effectiveStudentId) {
      return false
    }
    if (notif.type === 'attendance' || notif.type === 'leave') {
      return Boolean(effectiveStudentId && notif.targetStudentId === effectiveStudentId)
    }
    if (
      normTargetClasses.length > 0 &&
      !normTargetClasses.includes('ALL')
    ) {
      if (normFilter && !normTargetClasses.includes(normFilter)) {
        return false
      }
    }
    if (normTargetClass && normTargetClass !== 'ALL') {
      if (normFilter && normTargetClass !== normFilter) {
        return false
      }
    }
    return true
  }

  // 6. Staff (Usthad / Principal) session rules for Notices, Attendance & Leave
  if (!session.isPrincipal) {
    if (
      normTargetClasses.length > 0 &&
      !normTargetClasses.includes('ALL')
    ) {
      const matchesAny =
        (normFilter && normTargetClasses.includes(normFilter)) ||
        normAssignedClasses.some((c) => normTargetClasses.includes(c))
      if (!matchesAny) return false
    }
    if (normTargetClass && normTargetClass !== 'ALL') {
      if (notif.type === 'leave') {
        if (!normAssignedClasses.includes(normTargetClass)) return false
      } else {
        const matchesSingle =
          normFilter === normTargetClass ||
          normAssignedClasses.includes(normTargetClass)
        if (!matchesSingle) return false
      }
    }
  }

  return true
}

function isNotificationRelevantForCurrentBrowserSession(notif: CampusNotification): boolean {
  if (typeof window === 'undefined') return false
  return isNotificationVisibleForDeviceOwner(notif)
}

export const CAMPUS_NOTIFICATIONS_STORAGE_KEY = 'ics_campus_notifications_v2'

const CLOUD_SYNC_ENDPOINTS = [
  '/api/campus',
  'https://ais-pre-rhfqjrwneaewkmnanoof2j-896319436298.asia-east1.run.app/api/campus',
  'https://ais-dev-rhfqjrwneaewkmnanoof2j-896319436298.asia-east1.run.app/api/campus',
]

function getOrderedSyncBases(): string[] {
  if (typeof window === 'undefined') return ['/api/campus']
  const isCapacitorOrLocal =
    Boolean((window as unknown as { ICSNativeBridge?: unknown }).ICSNativeBridge) ||
    window.location.protocol === 'capacitor:' ||
    (window.location.hostname === 'localhost' && /Android/i.test(navigator.userAgent))

  if (isCapacitorOrLocal) {
    return [
      'https://ais-pre-rhfqjrwneaewkmnanoof2j-896319436298.asia-east1.run.app/api/campus',
      'https://ais-dev-rhfqjrwneaewkmnanoof2j-896319436298.asia-east1.run.app/api/campus',
      '/api/campus',
    ]
  }
  return CLOUD_SYNC_ENDPOINTS
}

export function loadCampusNotifications(): CampusNotification[] {
  if (typeof window === 'undefined') return []
  ensureCleanLaunchStorage()
  try {
    const raw = window.localStorage.getItem(CAMPUS_NOTIFICATIONS_STORAGE_KEY)
    if (!raw) return getInitialSeedNotifications()
    const parsed = JSON.parse(raw) as CampusNotification[]
    return Array.isArray(parsed)
      ? parsed
      : getInitialSeedNotifications()
  } catch {
    return getInitialSeedNotifications()
  }
}

function getInitialSeedNotifications(): CampusNotification[] {
  return []
}

export function createAndStoreCampusNotification(input: {
  id?: string
  type: CampusNotificationType
  title: string
  message: string
  category?: string
  targetClass?: string
  targetClasses?: string[]
  targetStudentId?: string
  targetRecipientId?: string
  targetRecipientIds?: string[]
  targetPrincipalAndManagerOnly?: boolean
  targetStaffOnly?: boolean
  actorId?: string
  actorName?: string
  actorAvatarUrl?: string
  href?: string
  createdAtMs?: number
}): CampusNotification {
  const eventMs =
    typeof input.createdAtMs === 'number' &&
    Number.isFinite(input.createdAtMs) &&
    input.createdAtMs > 0
      ? Math.floor(input.createdAtMs)
      : Date.now()
  const now = new Date(eventMs)
  const session = getCurrentSessionIdentity()
  const rawAvatar = typeof input.actorAvatarUrl === 'string' ? input.actorAvatarUrl.trim() : ''
  const safeShortAvatar =
    rawAvatar &&
    rawAvatar.length <= 240 &&
    (rawAvatar.startsWith('/images/') ||
      rawAvatar.startsWith('/icons/') ||
      rawAvatar.startsWith('https://'))
      ? rawAvatar
      : undefined
  const isPrivatePrincipalManager =
    Boolean(input.targetPrincipalAndManagerOnly) || input.category === 'usthad-leave-private'
  const notif: CampusNotification = {
    id: input.id || `notif_${eventMs}_${Math.random().toString(36).slice(2, 7)}`,
    type: input.type,
    title: input.title,
    message: input.message,
    category: isPrivatePrincipalManager ? 'usthad-leave-private' : input.category,
    targetClass: input.targetClass,
    targetClasses: input.targetClasses,
    targetStudentId: input.targetStudentId,
    targetRecipientId: input.targetRecipientId,
    targetRecipientIds: input.targetRecipientIds,
    targetPrincipalAndManagerOnly: isPrivatePrincipalManager || undefined,
    targetStaffOnly: isPrivatePrincipalManager ? true : input.targetStaffOnly,
    actorId: input.actorId || session.actorId || undefined,
    actorName: input.actorName || session.actorName || undefined,
    actorAvatarUrl: safeShortAvatar,
    href: input.href || '#notices',
    createdAt: now.toISOString(),
    createdAtMs: eventMs,
  }

  if (typeof window !== 'undefined') {
    try {
      const existing = loadCampusNotifications()
      if (!existing.some((n) => n.id === notif.id)) {
        const updated = [notif, ...existing].slice(0, 60)
        window.localStorage.setItem(
          CAMPUS_NOTIFICATIONS_STORAGE_KEY,
          JSON.stringify(updated),
        )
      }
      // Note: Do NOT trigger a pop-up/sound notification on the sender's own browser when creating it.
    } catch {
      // Ignore storage errors
    }
  }

  return notif
}

export function publishCampusNotification(input: {
  id?: string
  type: CampusNotificationType
  title: string
  message: string
  category?: string
  targetClass?: string
  targetClasses?: string[]
  targetStudentId?: string
  targetRecipientId?: string
  targetRecipientIds?: string[]
  targetPrincipalAndManagerOnly?: boolean
  targetStaffOnly?: boolean
  actorId?: string
  actorName?: string
  actorAvatarUrl?: string
  href?: string
  createdAtMs?: number
}): CampusNotification {
  const notif = createAndStoreCampusNotification(input)
  void pushCampusSyncToServer({ notification: notif })
  return notif
}

export type CustomStudentEntry = {
  id: string
  name: string
  admissionNo: string
  className: string
  batch: string
  avatarUrl?: string
}

export type UsthadProfileOverride = {
  id: string
  staffId: string
  name: string
  shortName: string
  designation: string
  institutionalRole?: 'Principal' | 'Swadr' | 'Class Usthad'
  isPrincipalRole?: boolean
  specialization: string
  avatarUrl?: string
  className: string
  batch: string
  batchCode: string
}

export type AcademyAdminConfig = {
  updatedAtMs: number
  activeSemester?: 1 | 2
  addedStudents?: CustomStudentEntry[]
  editedStudents?: Record<
    string,
    {
      name?: string
      admissionNo?: string
      className?: string
      batch?: string
      avatarUrl?: string
    }
  >
  removedStudentIds?: string[]
  addedUsthads?: UsthadProfileOverride[]
  editedUsthads?: Record<
    string,
    {
      name?: string
      staffId?: string
      designation?: string
      specialization?: string
      avatarUrl?: string
    }
  >
  /** Maps className (e.g. 'BS 3', '8th') -> Usthad staffId (e.g. 'UST-07') */
  classUsthadAssignments?: Record<string, string>
  /** Maps `${className}__Main Class Leader` or `${className}__Assistant Class Leader` -> studentId */
  classLeaderAssignments?: Record<string, string>
  /** Maps className -> ClassSemesterTimetable */
  timetableOverrides?: Record<string, ClassSemesterTimetable>
  bsTimetableVersion?: number
  arabicTimetableVersion?: number
  semesterSyncVersion?: number
  /** Appointed by Manager (Institution Portal): Usthad ID serving as active Principal */
  principalUsthadId?: string
  /** Appointed by Manager (Institution Portal): Usthad ID serving as active Swadr */
  swadrUsthadId?: string
  /** Appointed by Manager (Institution Portal): Usthad ID serving as Staff Secretary */
  staffSecretaryUsthadId?: string
  /** Self-service custom passwords keyed by studentId | canonicalUsthadId | 'principal' | 'manager' */
  customPasswords?: Record<string, string>
  /** Custom login ID for Principal (default: 'ADM-001') */
  principalLoginId?: string
  /** Custom login ID for Institution Manager (default: 'MGR-001') */
  managerLoginId?: string
  /** Per-section last-modified timestamps to allow non-destructive cross-device merges */
  sectionUpdatedAtMs?: {
    semester?: number
    timetables?: number
    students?: number
    usthads?: number
    classUsthads?: number
    leaders?: number
    governance?: number
    passwords?: number
    loginIds?: number
  }
  /** Per-class timetable last-modified timestamps (including explicit resets) */
  timetableUpdatedAtMs?: Record<string, number>
  /** Tombstones for Manager-reset custom passwords so stale devices never resurrect them */
  deletedPasswordKeys?: Record<string, number>
}

export type AcademyConfigSectionKey = keyof NonNullable<AcademyAdminConfig['sectionUpdatedAtMs']>

function getConfigSectionTs(
  cfg: AcademyAdminConfig | null | undefined,
  section: AcademyConfigSectionKey,
  hasData: boolean,
): number {
  if (!cfg) return 0
  const explicit = cfg.sectionUpdatedAtMs?.[section]
  if (typeof explicit === 'number' && explicit > 0) return explicit
  return hasData ? Math.max(0, Number(cfg.updatedAtMs) || 0) : 0
}

function hasArabicTimetableContent(tt?: ClassSemesterTimetable): boolean {
  if (!tt || !Array.isArray(tt.periods) || !Array.isArray(tt.semester1) || !Array.isArray(tt.semester2)) {
    return false
  }
  return [...tt.semester1, ...tt.semester2].some(
    (slot) =>
      /[\u0600-\u06FF]/.test(String(slot?.subject || '')) ||
      /[\u0600-\u06FF]/.test(String(slot?.teacher || '')),
  )
}

/**
 * Non-destructive per-section merge for AcademyAdminConfig.
 * Prevents a Student password change, Profile photo save, or Manager governance update
 * from ever overwriting Principal's Semester 2 timetable, student edits, or Usthad updates.
 */
export function mergeAcademyAdminConfigs(
  baseInput: AcademyAdminConfig | null | undefined,
  incomingInput: AcademyAdminConfig | null | undefined,
): AcademyAdminConfig {
  const a: AcademyAdminConfig = baseInput && typeof baseInput === 'object' ? baseInput : { updatedAtMs: 0 }
  const b: AcademyAdminConfig =
    incomingInput && typeof incomingInput === 'object' ? incomingInput : { updatedAtMs: 0 }

  const pickPair = <T,>(tsA: number, tsB: number, valA: T, valB: T): [T, T, number] =>
    tsB > tsA ? [valB, valA, tsB] : [valA, valB, tsA]

  // 1. Active Semester (default safely to Semester 2 unless explicitly set with semesterSyncVersion >= 2)
  const aHasModernSem = (a.semesterSyncVersion ?? 0) >= 2 && (a.activeSemester === 1 || a.activeSemester === 2)
  const bHasModernSem = (b.semesterSyncVersion ?? 0) >= 2 && (b.activeSemester === 1 || b.activeSemester === 2)
  const semTsA = getConfigSectionTs(a, 'semester', aHasModernSem)
  const semTsB = getConfigSectionTs(b, 'semester', bHasModernSem)
  let activeSemester: 1 | 2 = 2
  let semesterSyncVersion = Math.max(2, a.semesterSyncVersion ?? 0, b.semesterSyncVersion ?? 0)
  let mergedSemTs = Math.max(semTsA, semTsB)
  if (bHasModernSem && (!aHasModernSem || semTsB > semTsA)) {
    activeSemester = b.activeSemester === 1 ? 1 : 2
    mergedSemTs = semTsB
  } else if (aHasModernSem) {
    activeSemester = a.activeSemester === 1 ? 1 : 2
    mergedSemTs = semTsA
  } else {
    activeSemester = 2
    semesterSyncVersion = 2
  }

  // 2. Per-class Timetable Overrides
  const ttA = a.timetableOverrides ?? {}
  const ttB = b.timetableOverrides ?? {}
  const ttMapA = a.timetableUpdatedAtMs ?? {}
  const ttMapB = b.timetableUpdatedAtMs ?? {}
  const ttSecTsA = getConfigSectionTs(a, 'timetables', Object.keys(ttA).length > 0)
  const ttSecTsB = getConfigSectionTs(b, 'timetables', Object.keys(ttB).length > 0)
  const allTtClasses = new Set<string>([
    ...Object.keys(ttA),
    ...Object.keys(ttB),
    ...Object.keys(ttMapA),
    ...Object.keys(ttMapB),
  ])
  const mergedTimetableOverrides: Record<string, ClassSemesterTimetable> = {}
  const mergedTimetableUpdatedAtMs: Record<string, number> = {}
  let maxClassTtTs = Math.max(ttSecTsA, ttSecTsB)

  for (const clsName of allTtClasses) {
    // Only v5+ overrides (official 2026-27 Semester 2 baseline or newer Principal edits) are kept
    const aValid = Boolean(ttA[clsName] && (a.arabicTimetableVersion ?? 0) >= 5)
    const bValid = Boolean(ttB[clsName] && (b.arabicTimetableVersion ?? 0) >= 5)
    const clsTsA = ttMapA[clsName] ?? (aValid ? ttSecTsA : 0)
    const clsTsB = ttMapB[clsName] ?? (bValid ? ttSecTsB : 0)
    if (clsTsB > clsTsA) {
      if (bValid && ttB[clsName]) {
        mergedTimetableOverrides[clsName] = ttB[clsName]
      }
      if (clsTsB > 0) mergedTimetableUpdatedAtMs[clsName] = clsTsB
      maxClassTtTs = Math.max(maxClassTtTs, clsTsB)
    } else {
      if (aValid && ttA[clsName]) {
        mergedTimetableOverrides[clsName] = ttA[clsName]
      } else if (bValid && ttB[clsName] && clsTsA === 0) {
        mergedTimetableOverrides[clsName] = ttB[clsName]
      }
      const winTs = Math.max(clsTsA, clsTsB)
      if (winTs > 0) mergedTimetableUpdatedAtMs[clsName] = winTs
      maxClassTtTs = Math.max(maxClassTtTs, winTs)
    }
  }

  // 3. Students (added, edited, removed)
  const stuHasA = Boolean(
    (a.addedStudents?.length || 0) +
      Object.keys(a.editedStudents ?? {}).length +
      (a.removedStudentIds?.length || 0),
  )
  const stuHasB = Boolean(
    (b.addedStudents?.length || 0) +
      Object.keys(b.editedStudents ?? {}).length +
      (b.removedStudentIds?.length || 0),
  )
  const stuTsA = getConfigSectionTs(a, 'students', stuHasA)
  const stuTsB = getConfigSectionTs(b, 'students', stuHasB)
  const [stuNewer, stuOlder, mergedStuTs] = pickPair(stuTsA, stuTsB, a, b)

  const addedStudentsById = new Map<string, CustomStudentEntry>()
  for (const s of stuOlder.addedStudents ?? []) {
    if (s && s.id) addedStudentsById.set(s.id, s)
  }
  for (const s of stuNewer.addedStudents ?? []) {
    if (s && s.id) addedStudentsById.set(s.id, s)
  }
  const mergedAddedStudents = Array.from(addedStudentsById.values())

  const mergedEditedStudents: NonNullable<AcademyAdminConfig['editedStudents']> = {}
  const allEditedStudentIds = new Set<string>([
    ...Object.keys(stuOlder.editedStudents ?? {}),
    ...Object.keys(stuNewer.editedStudents ?? {}),
  ])
  for (const sid of allEditedStudentIds) {
    const oldEdit = stuOlder.editedStudents?.[sid]
    const newEdit = stuNewer.editedStudents?.[sid]
    mergedEditedStudents[sid] = {
      ...(oldEdit ?? {}),
      ...(newEdit ?? {}),
      ...(newEdit?.avatarUrl || oldEdit?.avatarUrl
        ? { avatarUrl: newEdit?.avatarUrl || oldEdit?.avatarUrl }
        : {}),
    }
  }

  const mergedRemovedStudentIds =
    typeof stuNewer.sectionUpdatedAtMs?.students === 'number' && stuNewer.sectionUpdatedAtMs.students > 0
      ? [...(stuNewer.removedStudentIds ?? [])]
      : Array.from(new Set([...(stuOlder.removedStudentIds ?? []), ...(stuNewer.removedStudentIds ?? [])]))

  // 4. Usthads (added & edited)
  const ustHasA = Boolean((a.addedUsthads?.length || 0) + Object.keys(a.editedUsthads ?? {}).length)
  const ustHasB = Boolean((b.addedUsthads?.length || 0) + Object.keys(b.editedUsthads ?? {}).length)
  const ustTsA = getConfigSectionTs(a, 'usthads', ustHasA)
  const ustTsB = getConfigSectionTs(b, 'usthads', ustHasB)
  const [ustNewer, ustOlder, mergedUstTs] = pickPair(ustTsA, ustTsB, a, b)

  const addedUsthadsById = new Map<string, UsthadProfileOverride>()
  for (const u of ustOlder.addedUsthads ?? []) {
    if (u && u.id) addedUsthadsById.set(u.id, u)
  }
  for (const u of ustNewer.addedUsthads ?? []) {
    if (u && u.id) addedUsthadsById.set(u.id, u)
  }
  const mergedAddedUsthads = Array.from(addedUsthadsById.values())

  const mergedEditedUsthads: NonNullable<AcademyAdminConfig['editedUsthads']> = {}
  const allEditedUsthadIds = new Set<string>([
    ...Object.keys(ustOlder.editedUsthads ?? {}),
    ...Object.keys(ustNewer.editedUsthads ?? {}),
  ])
  for (const uid of allEditedUsthadIds) {
    const oldEdit = ustOlder.editedUsthads?.[uid]
    const newEdit = ustNewer.editedUsthads?.[uid]
    mergedEditedUsthads[uid] = {
      ...(oldEdit ?? {}),
      ...(newEdit ?? {}),
      ...(newEdit?.avatarUrl || oldEdit?.avatarUrl
        ? { avatarUrl: newEdit?.avatarUrl || oldEdit?.avatarUrl }
        : {}),
    }
  }

  // 5. Class Usthad Assignments
  const cuTsA = getConfigSectionTs(a, 'classUsthads', Object.keys(a.classUsthadAssignments ?? {}).length > 0)
  const cuTsB = getConfigSectionTs(b, 'classUsthads', Object.keys(b.classUsthadAssignments ?? {}).length > 0)
  const [cuNewer, cuOlder, mergedCuTs] = pickPair(cuTsA, cuTsB, a, b)
  const mergedClassUsthadAssignments = {
    ...(cuOlder.classUsthadAssignments ?? {}),
    ...(cuNewer.classUsthadAssignments ?? {}),
  }

  // 6. Class Leader Assignments
  const ldTsA = getConfigSectionTs(a, 'leaders', Object.keys(a.classLeaderAssignments ?? {}).length > 0)
  const ldTsB = getConfigSectionTs(b, 'leaders', Object.keys(b.classLeaderAssignments ?? {}).length > 0)
  const [ldNewer, ldOlder, mergedLdTs] = pickPair(ldTsA, ldTsB, a, b)
  const mergedClassLeaderAssignments = {
    ...(ldOlder.classLeaderAssignments ?? {}),
    ...(ldNewer.classLeaderAssignments ?? {}),
  }

  // 7. Institution Governance (Principal, Swadr, Staff Secretary)
  const govHasA = Boolean(a.principalUsthadId || typeof a.swadrUsthadId === 'string' || typeof a.staffSecretaryUsthadId === 'string')
  const govHasB = Boolean(b.principalUsthadId || typeof b.swadrUsthadId === 'string' || typeof b.staffSecretaryUsthadId === 'string')
  const govTsA = getConfigSectionTs(a, 'governance', govHasA)
  const govTsB = getConfigSectionTs(b, 'governance', govHasB)
  const [govNewer, govOlder, mergedGovTs] = pickPair(govTsA, govTsB, a, b)

  // 8. Custom Passwords + Manager Reset Tombstones
  const pwdHasA = Boolean(
    Object.keys(a.customPasswords ?? {}).length > 0 ||
      Object.keys(a.deletedPasswordKeys ?? {}).length > 0,
  )
  const pwdHasB = Boolean(
    Object.keys(b.customPasswords ?? {}).length > 0 ||
      Object.keys(b.deletedPasswordKeys ?? {}).length > 0,
  )
  const pwdTsA = getConfigSectionTs(a, 'passwords', pwdHasA)
  const pwdTsB = getConfigSectionTs(b, 'passwords', pwdHasB)
  const [pwdNewer, pwdOlder, mergedPwdTs] = pickPair(pwdTsA, pwdTsB, a, b)
  const mergedDeletedPwdKeys: Record<string, number> = {
    ...(pwdOlder.deletedPasswordKeys ?? {}),
  }
  for (const [k, ts] of Object.entries(pwdNewer.deletedPasswordKeys ?? {})) {
    if (!mergedDeletedPwdKeys[k] || ts > mergedDeletedPwdKeys[k]) {
      mergedDeletedPwdKeys[k] = ts
    }
  }
  const mergedCustomPasswords: Record<string, string> = {
    ...(pwdOlder.customPasswords ?? {}),
    ...(pwdNewer.customPasswords ?? {}),
  }
  for (const [k, delTs] of Object.entries(mergedDeletedPwdKeys)) {
    const newerHasKey = Boolean(pwdNewer.customPasswords?.[k])
    if (!newerHasKey && delTs >= Math.min(pwdTsA, pwdTsB)) {
      delete mergedCustomPasswords[k]
    }
  }

  // 9. Custom Login IDs
  const idHasA = Boolean(a.principalLoginId || a.managerLoginId)
  const idHasB = Boolean(b.principalLoginId || b.managerLoginId)
  const idTsA = getConfigSectionTs(a, 'loginIds', idHasA)
  const idTsB = getConfigSectionTs(b, 'loginIds', idHasB)
  const [idNewer, idOlder, mergedIdTs] = pickPair(idTsA, idTsB, a, b)

  const mergedUpdatedAtMs = Math.max(
    a.updatedAtMs || 0,
    b.updatedAtMs || 0,
    mergedSemTs,
    maxClassTtTs,
    mergedStuTs,
    mergedUstTs,
    mergedCuTs,
    mergedLdTs,
    mergedGovTs,
    mergedPwdTs,
    mergedIdTs,
  )

  return {
    updatedAtMs: mergedUpdatedAtMs,
    activeSemester,
    semesterSyncVersion,
    bsTimetableVersion: Math.max(2, a.bsTimetableVersion ?? 0, b.bsTimetableVersion ?? 0),
    arabicTimetableVersion: Math.max(
      5,
      a.arabicTimetableVersion ?? 0,
      b.arabicTimetableVersion ?? 0,
    ),
    ...(mergedAddedStudents.length > 0 ? { addedStudents: mergedAddedStudents } : {}),
    ...(Object.keys(mergedEditedStudents).length > 0 ? { editedStudents: mergedEditedStudents } : {}),
    ...(mergedRemovedStudentIds.length > 0 ? { removedStudentIds: mergedRemovedStudentIds } : {}),
    ...(mergedAddedUsthads.length > 0 ? { addedUsthads: mergedAddedUsthads } : {}),
    ...(Object.keys(mergedEditedUsthads).length > 0 ? { editedUsthads: mergedEditedUsthads } : {}),
    ...(Object.keys(mergedClassUsthadAssignments).length > 0
      ? { classUsthadAssignments: mergedClassUsthadAssignments }
      : {}),
    ...(Object.keys(mergedClassLeaderAssignments).length > 0
      ? { classLeaderAssignments: mergedClassLeaderAssignments }
      : {}),
    ...(Object.keys(mergedTimetableOverrides).length > 0
      ? { timetableOverrides: mergedTimetableOverrides }
      : {}),
    ...(Object.keys(mergedTimetableUpdatedAtMs).length > 0
      ? { timetableUpdatedAtMs: mergedTimetableUpdatedAtMs }
      : {}),
    ...(govNewer.principalUsthadId ?? govOlder.principalUsthadId
      ? { principalUsthadId: govNewer.principalUsthadId ?? govOlder.principalUsthadId }
      : {}),
    ...(typeof govNewer.swadrUsthadId === 'string'
      ? { swadrUsthadId: govNewer.swadrUsthadId }
      : typeof govOlder.swadrUsthadId === 'string'
        ? { swadrUsthadId: govOlder.swadrUsthadId }
        : {}),
    ...(typeof govNewer.staffSecretaryUsthadId === 'string'
      ? { staffSecretaryUsthadId: govNewer.staffSecretaryUsthadId }
      : typeof govOlder.staffSecretaryUsthadId === 'string'
        ? { staffSecretaryUsthadId: govOlder.staffSecretaryUsthadId }
        : {}),
    ...(Object.keys(mergedCustomPasswords).length > 0
      ? { customPasswords: mergedCustomPasswords }
      : {}),
    ...(Object.keys(mergedDeletedPwdKeys).length > 0
      ? { deletedPasswordKeys: mergedDeletedPwdKeys }
      : {}),
    ...(idNewer.principalLoginId ?? idOlder.principalLoginId
      ? { principalLoginId: idNewer.principalLoginId ?? idOlder.principalLoginId }
      : {}),
    ...(idNewer.managerLoginId ?? idOlder.managerLoginId
      ? { managerLoginId: idNewer.managerLoginId ?? idOlder.managerLoginId }
      : {}),
    sectionUpdatedAtMs: {
      ...(mergedSemTs > 0 ? { semester: mergedSemTs } : {}),
      ...(maxClassTtTs > 0 ? { timetables: maxClassTtTs } : {}),
      ...(mergedStuTs > 0 ? { students: mergedStuTs } : {}),
      ...(mergedUstTs > 0 ? { usthads: mergedUstTs } : {}),
      ...(mergedCuTs > 0 ? { classUsthads: mergedCuTs } : {}),
      ...(mergedLdTs > 0 ? { leaders: mergedLdTs } : {}),
      ...(mergedGovTs > 0 ? { governance: mergedGovTs } : {}),
      ...(mergedPwdTs > 0 ? { passwords: mergedPwdTs } : {}),
      ...(mergedIdTs > 0 ? { loginIds: mergedIdTs } : {}),
    },
  }
}

export let ACTIVE_SWADR_USTHAD_ID = 'usthad-05'
export let ACTIVE_STAFF_SECRETARY_USTHAD_ID = ''

export const ACADEMY_ADMIN_CONFIG_STORAGE_KEY = 'ics_academy_admin_config_v1'

const BASE_STUDENTS_SNAPSHOT: Student[] = students.map((s) => ({
  ...s,
  attendance: { ...s.attendance },
  monthlyAttendance: s.monthlyAttendance.map((m) => ({ ...m })),
}))

const BASE_OFFICIAL_USTHADS_SNAPSHOT: ClassUsthad[] = OFFICIAL_CLASS_USTHADS.map((u) => ({
  ...u,
  teachingBatches: u.teachingBatches ? [...u.teachingBatches] : undefined,
}))

const BASE_CLASS_USTHADS_SNAPSHOT: ClassUsthad[] = CLASS_USTHADS.map((u) => ({
  ...u,
  teachingBatches: u.teachingBatches ? [...u.teachingBatches] : undefined,
}))

const BASE_CLASS_LEADERS_SNAPSHOT: ClassLeaderInfo[] = CLASS_LEADERS.map((l) => ({
  ...l,
}))

const BASE_TIMETABLES_SNAPSHOT: Record<string, ClassSemesterTimetable> = JSON.parse(
  JSON.stringify(CLASS_SEMESTER_SCHEDULES),
) as Record<string, ClassSemesterTimetable>

const CLASS_BATCH_META_BY_NAME: Record<string, { batch: string; batchCode: string }> = {
  '8th': { batch: 'Batch 14', batchCode: '14' },
  '9th': { batch: 'Batch 13', batchCode: '13' },
  '10th': { batch: 'Batch 12', batchCode: '12' },
  'HS 1': { batch: 'Batch 11', batchCode: '11' },
  'HS 2A': { batch: 'Batch 10', batchCode: '10' },
  'HS 2B': { batch: 'Batch 10', batchCode: '10' },
  'BS 1': { batch: 'Batch 09', batchCode: '09' },
  'BS 2': { batch: 'Batch 08', batchCode: '08' },
  'BS 3': { batch: 'Batch 07', batchCode: '07' },
  'BS 4': { batch: 'Batch 06', batchCode: '06' },
  'BS 5': { batch: 'Batch 05', batchCode: '05' },
}

export function getBatchLabelForClass(className: string): string {
  const norm = normalizeClassName(className)
  return CLASS_BATCH_META_BY_NAME[norm]?.batch ?? 'Batch 07'
}

export function getBatchCodeForClass(className: string): string {
  const norm = normalizeClassName(className)
  return CLASS_BATCH_META_BY_NAME[norm]?.batchCode ?? '07'
}

export function getNextSuggestedAdmissionNo(className: string): string {
  const norm = normalizeClassName(className)
  const classStudents = students.filter((s) => normalizeClassName(s.className) === norm)
  const batchCode = getBatchCodeForClass(norm)
  if (classStudents.length === 0) {
    return `ICS2K26${batchCode}01`
  }
  let detectedPrefix = ''
  let maxRoll = 0
  for (const st of classStudents) {
    const icsMatch = st.admissionNo.trim().match(/^(ICS2K\d{4})(\d{2,3})$/i)
    if (icsMatch) {
      if (!detectedPrefix) detectedPrefix = icsMatch[1].toUpperCase()
      const num = Number(icsMatch[2])
      if (Number.isFinite(num) && num > maxRoll) maxRoll = num
      continue
    }
    const tailMatch = st.admissionNo.trim().match(/^(.*?)(\d{2})$/)
    if (tailMatch) {
      if (!detectedPrefix && tailMatch[1]) detectedPrefix = tailMatch[1].toUpperCase()
      const num = Number(tailMatch[2])
      if (Number.isFinite(num) && num > maxRoll) maxRoll = num
    }
  }
  const nextRoll = String(Math.max(classStudents.length, maxRoll) + 1).padStart(2, '0')
  return `${detectedPrefix || `ICS2K26${batchCode}`}${nextRoll}`
}

export function getDefaultClassTimetable(className: string): ClassSemesterTimetable {
  const norm = normalizeClassName(className)
  const snap = BASE_TIMETABLES_SNAPSHOT[norm] ?? BASE_TIMETABLES_SNAPSHOT['BS 3']
  return JSON.parse(JSON.stringify(snap)) as ClassSemesterTimetable
}

export function loadAcademyAdminConfig(): AcademyAdminConfig {
  if (typeof window === 'undefined') return { updatedAtMs: 0 }
  try {
    const raw = window.localStorage.getItem(ACADEMY_ADMIN_CONFIG_STORAGE_KEY)
    if (!raw) return { updatedAtMs: 0 }
    const parsed = JSON.parse(raw) as AcademyAdminConfig
    return parsed && typeof parsed === 'object' ? parsed : { updatedAtMs: 0 }
  } catch {
    return { updatedAtMs: 0 }
  }
}

const SYNCED_PROFILE_PHOTOS: Record<string, string> = {}

export function getCanonicalProfilePhotoActorId(actorId: string): string {
  const clean = (actorId || '').trim()
  if (!clean) return ''
  if (clean === ACADEMY_PRINCIPAL.id || clean === ACADEMY_PRINCIPAL.usthadId) {
    return ACADEMY_PRINCIPAL.usthadId
  }
  const baseUsthadMatch = clean.match(/^(usthad-\d{2})(?:-.+)?$/i)
  if (baseUsthadMatch) {
    return baseUsthadMatch[1].toLowerCase()
  }
  return clean
}

export function getSyncedProfilePhoto(actorId: string): string | undefined {
  const canonical = getCanonicalProfilePhotoActorId(actorId)
  if (!canonical) return undefined
  return SYNCED_PROFILE_PHOTOS[canonical] || SYNCED_PROFILE_PHOTOS[actorId]
}

export function applySyncedProfilePhotos(photoMap: Record<string, string>): void {
  for (const key of Object.keys(SYNCED_PROFILE_PHOTOS)) {
    delete SYNCED_PROFILE_PHOTOS[key]
  }
  for (const [rawId, rawUrl] of Object.entries(photoMap)) {
    const canonical = getCanonicalProfilePhotoActorId(rawId)
    const cleanUrl = typeof rawUrl === 'string' ? rawUrl.trim() : ''
    if (canonical && cleanUrl) {
      SYNCED_PROFILE_PHOTOS[canonical] = cleanUrl
    }
  }

  for (const st of students) {
    const synced = SYNCED_PROFILE_PHOTOS[st.id]
    if (synced) {
      st.avatarUrl = synced
    }
  }

  for (const u of OFFICIAL_CLASS_USTHADS) {
    const synced = SYNCED_PROFILE_PHOTOS[getCanonicalProfilePhotoActorId(u.id)]
    if (synced) {
      u.avatarUrl = synced
    }
  }

  for (const cu of CLASS_USTHADS) {
    const synced = SYNCED_PROFILE_PHOTOS[getCanonicalProfilePhotoActorId(cu.id)]
    if (synced) {
      cu.avatarUrl = synced
    }
  }

  const principalPhoto =
    SYNCED_PROFILE_PHOTOS[ACADEMY_PRINCIPAL.usthadId] ||
    SYNCED_PROFILE_PHOTOS[ACADEMY_PRINCIPAL.id]
  if (principalPhoto) {
    ACADEMY_PRINCIPAL.avatarUrl = principalPhoto
  }
}

export function applyAcademyAdminConfig(config: AcademyAdminConfig): void {
  // 1. Active Semester (Semester 2 is current default; migrate legacy configs automatically)
  const hasModernSemesterSync = (config.semesterSyncVersion ?? 0) >= 2
  CURRENT_SEMESTER =
    config.activeSemester === 1 && hasModernSemesterSync ? 1 : 2

  // 2. Rebuild Students array in-place
  const removedSet = new Set(config.removedStudentIds ?? [])
  const editedMap = config.editedStudents ?? {}
  const nextStudents: Student[] = []

  for (const baseSt of BASE_STUDENTS_SNAPSHOT) {
    if (removedSet.has(baseSt.id)) continue
    const edit = editedMap[baseSt.id]
    const updatedClassName = edit?.className ? normalizeClassName(edit.className) : baseSt.className
    const updatedAdmissionNo = edit?.admissionNo?.trim() || baseSt.admissionNo
    const updatedName = edit?.name?.trim() || baseSt.name
    nextStudents.push({
      ...baseSt,
      name: updatedName,
      firstName: updatedName,
      admissionNo: updatedAdmissionNo,
      className: updatedClassName,
      batch: edit?.batch?.trim() || getBatchLabelForClass(updatedClassName),
      avatarUrl:
        SYNCED_PROFILE_PHOTOS[baseSt.id] ||
        edit?.avatarUrl ||
        baseSt.avatarUrl ||
        STUDENT_AVATAR_BY_ADMISSION_NO[updatedAdmissionNo],
      attendance: { ...baseSt.attendance },
      monthlyAttendance: baseSt.monthlyAttendance.map((m) => ({ ...m })),
    })
  }

  let customCounter = BASE_STUDENTS_SNAPSHOT.length + 1
  for (const added of config.addedStudents ?? []) {
    if (!added || !added.id || removedSet.has(added.id)) continue
    const edit = editedMap[added.id]
    const finalClassName = normalizeClassName(edit?.className || added.className || '8th')
    const finalName = (edit?.name || added.name || 'Student').trim()
    const finalAdmissionNo = (edit?.admissionNo || added.admissionNo || `ICS2K261499`).trim()
    const { monthlyAttendance, attendance } = buildStudentMonthlyAttendance(customCounter++)
    nextStudents.push({
      id: added.id,
      name: finalName,
      firstName: finalName,
      className: finalClassName,
      batch: edit?.batch || added.batch || getBatchLabelForClass(finalClassName),
      admissionNo: finalAdmissionNo,
      avatarUrl:
        SYNCED_PROFILE_PHOTOS[added.id] ||
        edit?.avatarUrl ||
        added.avatarUrl ||
        STUDENT_AVATAR_BY_ADMISSION_NO[finalAdmissionNo],
      attendance,
      monthlyAttendance,
    })
  }

  students.splice(0, students.length, ...nextStudents)

  const normalizeUsthadDisplayName = (rawName: string): string =>
    String(rawName || '')
      .trim()
      .replace(/^(Usthad\s+)Muhamm[ae]d\s+/i, '$1')
      .replace(/\bMidhlaj\b/gi, 'Midlaj')

  // 3. Rebuild OFFICIAL_CLASS_USTHADS and CLASS_USTHADS in-place
  const usthadEdits = config.editedUsthads ?? {}
  const basePlusAddedUsthads: ClassUsthad[] = [
    ...BASE_OFFICIAL_USTHADS_SNAPSHOT.map((u) => {
      const uEdit = usthadEdits[u.id]
      const updatedName = normalizeUsthadDisplayName(uEdit?.name?.trim() || u.name)
      const canonicalUsthadId = getCanonicalProfilePhotoActorId(u.id)
      return {
        ...u,
        name: updatedName,
        shortName: updatedName,
        staffId: uEdit?.staffId?.trim() || u.staffId,
        designation: uEdit?.designation?.trim() || u.designation,
        specialization: uEdit?.specialization?.trim() || u.specialization,
        avatarUrl:
          SYNCED_PROFILE_PHOTOS[canonicalUsthadId] ||
          uEdit?.avatarUrl ||
          u.avatarUrl,
        teachingBatches: u.teachingBatches ? [...u.teachingBatches] : [u.className],
      }
    }),
    ...(config.addedUsthads ?? []).map((u) => {
      const uEdit = usthadEdits[u.id]
      const updatedName = normalizeUsthadDisplayName(uEdit?.name || u.name)
      const canonicalUsthadId = getCanonicalProfilePhotoActorId(u.id)
      return {
        ...u,
        name: updatedName,
        shortName: updatedName,
        staffId: (uEdit?.staffId || u.staffId).trim(),
        designation: (uEdit?.designation || u.designation || 'Class Usthad').trim(),
        specialization: (uEdit?.specialization || u.specialization || 'Islamic & Academic Studies').trim(),
        avatarUrl:
          SYNCED_PROFILE_PHOTOS[canonicalUsthadId] ||
          uEdit?.avatarUrl ||
          u.avatarUrl,
        fullClassLabel: `Class ${u.className}`,
        teachingBatches: [u.className],
      }
    }),
  ]

  // Apply Manager-appointed Principal, Swadr & Staff Secretary dynamically
  const targetPrincipalId = getCanonicalUsthadId(config.principalUsthadId || 'usthad-07')
  ACTIVE_SWADR_USTHAD_ID =
    typeof config.swadrUsthadId === 'string'
      ? config.swadrUsthadId
        ? getCanonicalUsthadId(config.swadrUsthadId)
        : ''
      : 'usthad-05'
  ACTIVE_STAFF_SECRETARY_USTHAD_ID = config.staffSecretaryUsthadId
    ? getCanonicalUsthadId(config.staffSecretaryUsthadId)
    : ''

  for (const u of basePlusAddedUsthads) {
    const cid = getCanonicalUsthadId(u.id)
    const isNowPrincipal = cid === targetPrincipalId
    const isNowSwadr = Boolean(ACTIVE_SWADR_USTHAD_ID) && cid === ACTIVE_SWADR_USTHAD_ID
    u.isPrincipalRole = isNowPrincipal
    if (isNowPrincipal) {
      u.institutionalRole = 'Principal'
      if (!u.designation.toLowerCase().includes('principal')) {
        u.designation = 'Principal & Class Usthad'
      }
    } else if (isNowSwadr) {
      u.institutionalRole = 'Swadr'
      if (u.designation === 'Principal & Class Usthad') {
        u.designation = 'Swadr & Class Usthad'
      }
    } else if (u.institutionalRole === 'Principal' || u.institutionalRole === 'Swadr') {
      u.institutionalRole = 'Class Usthad'
      if (u.designation === 'Principal & Class Usthad' || u.designation === 'Swadr & Class Usthad') {
        u.designation = 'Class Usthad'
      }
    }
  }

  const appointedPrincipalUsthad =
    basePlusAddedUsthads.find((u) => getCanonicalUsthadId(u.id) === targetPrincipalId) ||
    basePlusAddedUsthads[0]

  if (appointedPrincipalUsthad) {
    const canonicalPrinId = getCanonicalUsthadId(appointedPrincipalUsthad.id)
    ACADEMY_PRINCIPAL.usthadId = canonicalPrinId
    ACADEMY_PRINCIPAL.usthadStaffId = appointedPrincipalUsthad.staffId
    ACADEMY_PRINCIPAL.name = appointedPrincipalUsthad.name
    ACADEMY_PRINCIPAL.shortName = appointedPrincipalUsthad.shortName
    const prinClasses =
      appointedPrincipalUsthad.teachingBatches && appointedPrincipalUsthad.teachingBatches.length > 0
        ? [...appointedPrincipalUsthad.teachingBatches]
        : [appointedPrincipalUsthad.className]
    ACADEMY_PRINCIPAL.assignedClassName = prinClasses[0] || appointedPrincipalUsthad.className
    ACADEMY_PRINCIPAL.assignedClasses = prinClasses
    ACADEMY_PRINCIPAL.assignedClassesLabel = prinClasses.join(' & ')
    ACADEMY_PRINCIPAL.assignedBatch = appointedPrincipalUsthad.batch
    const principalSyncedAvatar =
      SYNCED_PROFILE_PHOTOS[canonicalPrinId] ||
      SYNCED_PROFILE_PHOTOS[ACADEMY_PRINCIPAL.id] ||
      usthadEdits[canonicalPrinId]?.avatarUrl ||
      appointedPrincipalUsthad.avatarUrl
    ACADEMY_PRINCIPAL.avatarUrl = principalSyncedAvatar
  }

  // Apply custom Principal & Institution Manager Login IDs (customPasswords stores hashed credentials only)
  ACADEMY_PRINCIPAL.staffId = config.principalLoginId?.trim() || 'ADM-001'
  ACADEMY_MANAGER.staffId = config.managerLoginId?.trim() || 'MGR-001'

  const classAssignments = config.classUsthadAssignments ?? {}
  const nextClassUsthads: ClassUsthad[] = BASE_CLASS_USTHADS_SNAPSHOT.map((baseSlot) => {
    const clsName = baseSlot.className
    const assignedKey = classAssignments[clsName]

    if (assignedKey === '__UNASSIGNED__') {
      return {
        ...baseSlot,
        id: `unassigned-${clsName.toLowerCase().replace(/\s+/g, '')}`,
        staffId: '',
        name: 'Unassigned',
        shortName: 'Unassigned',
        designation: 'Unassigned',
        teachingBatches: [],
        className: clsName,
        fullClassLabel: `Class ${clsName}`,
        batch: getBatchLabelForClass(clsName),
        batchCode: getBatchCodeForClass(clsName),
      }
    }

    const matchedUsthad = assignedKey
      ? basePlusAddedUsthads.find(
          (u) =>
            u.id === assignedKey ||
            normalizeAdmissionKey(u.staffId) === normalizeAdmissionKey(assignedKey),
        )
      : basePlusAddedUsthads.find(
          (u) =>
            u.id === baseSlot.id ||
            normalizeAdmissionKey(u.staffId) === normalizeAdmissionKey(baseSlot.staffId) ||
            u.name === baseSlot.name,
        )

    if (!matchedUsthad) {
      return { ...baseSlot }
    }

    return {
      ...matchedUsthad,
      id:
        clsName === matchedUsthad.className
          ? matchedUsthad.id
          : `${matchedUsthad.id}-${clsName.toLowerCase().replace(/\s+/g, '')}`,
      className: clsName,
      fullClassLabel: `Class ${clsName}`,
      batch: getBatchLabelForClass(clsName),
      batchCode: getBatchCodeForClass(clsName),
    }
  })

  // Update teachingBatches on each official usthad strictly from their assigned classes
  for (const offUsthad of basePlusAddedUsthads) {
    const offStaffKey = normalizeAdmissionKey(offUsthad.staffId)
    const assignedClassesForUsthad = nextClassUsthads
      .filter(
        (cu) =>
          Boolean(cu.staffId) &&
          !cu.id.startsWith('unassigned-') &&
          normalizeAdmissionKey(cu.staffId) === offStaffKey,
      )
      .map((cu) => cu.className)

    offUsthad.teachingBatches = assignedClassesForUsthad
    if (assignedClassesForUsthad.length > 0) {
      offUsthad.className = assignedClassesForUsthad[0]
      offUsthad.fullClassLabel = `Class ${assignedClassesForUsthad.join(' & ')}`
      offUsthad.batch = getBatchLabelForClass(assignedClassesForUsthad[0])
      offUsthad.batchCode = getBatchCodeForClass(assignedClassesForUsthad[0])
    } else {
      offUsthad.fullClassLabel = 'Teaching Usthad'
    }
  }

  for (const cu of nextClassUsthads) {
    if (!cu.staffId || cu.id.startsWith('unassigned-')) continue
    const matchingOff = basePlusAddedUsthads.find(
      (u) => normalizeAdmissionKey(u.staffId) === normalizeAdmissionKey(cu.staffId),
    )
    if (matchingOff?.teachingBatches) {
      cu.teachingBatches = [...matchingOff.teachingBatches]
    }
  }

  OFFICIAL_CLASS_USTHADS.splice(0, OFFICIAL_CLASS_USTHADS.length, ...basePlusAddedUsthads)
  CLASS_USTHADS.splice(0, CLASS_USTHADS.length, ...nextClassUsthads)

  // 4. Rebuild CLASS_LEADERS in-place
  const leaderOverrides = config.classLeaderAssignments ?? {}
  const nextLeaders: ClassLeaderInfo[] = BASE_CLASS_LEADERS_SNAPSHOT.map((baseLeader) => {
    const overrideKey = `${baseLeader.className}__${baseLeader.roleTitle}`
    const overrideStudentId = leaderOverrides[overrideKey]
    const classRoster = students.filter(
      (s) => normalizeClassName(s.className) === normalizeClassName(baseLeader.className),
    )
    const targetStudent =
      (overrideStudentId
        ? classRoster.find((s) => s.id === overrideStudentId) ??
          students.find((s) => s.id === overrideStudentId)
        : undefined) ??
      classRoster.find((s) => s.id === baseLeader.studentId) ??
      classRoster.find((s) => s.admissionNo === baseLeader.admissionNo) ??
      (baseLeader.roleTitle === 'Main Class Leader'
        ? classRoster[0]
        : classRoster[1] ?? classRoster[0])

    if (!targetStudent) return { ...baseLeader }

    return {
      ...baseLeader,
      studentId: targetStudent.id,
      admissionNo: targetStudent.admissionNo,
      studentName: targetStudent.name,
    }
  })

  CLASS_LEADERS.splice(0, CLASS_LEADERS.length, ...nextLeaders)

  // 5. Rebuild CLASS_SEMESTER_SCHEDULES in-place (preserve v5+ Principal Semester 2 timetable edits)
  const ttOverrides = config.timetableOverrides ?? {}
  const ttVersion = config.arabicTimetableVersion ?? 0
  const isSem2OfficialBaseline = ttVersion >= 5
  for (const clsName of Object.keys(BASE_TIMETABLES_SNAPSHOT)) {
    const candidateTt = ttOverrides[clsName]
    const customTt = candidateTt && isSem2OfficialBaseline ? candidateTt : undefined
    if (
      customTt &&
      Array.isArray(customTt.periods) &&
      Array.isArray(customTt.semester1) &&
      Array.isArray(customTt.semester2)
    ) {
      const normalizedCustom: ClassSemesterTimetable = {
        periods: customTt.periods.map((p) => ({
          ...p,
          time: String(p.time || '').trim(),
        })),
        semester1: customTt.semester1.map((s) => ({
          subject: normalizeArabicTimetableText(s.subject),
          teacher: sanitizeTimetableTeacher(s.teacher),
        })),
        semester2: customTt.semester2.map((s) => ({
          subject: normalizeArabicTimetableText(s.subject),
          teacher: sanitizeTimetableTeacher(s.teacher),
        })),
      }
      CLASS_SEMESTER_SCHEDULES[clsName] = normalizedCustom
    } else {
      CLASS_SEMESTER_SCHEDULES[clsName] = JSON.parse(
        JSON.stringify(BASE_TIMETABLES_SNAPSHOT[clsName]),
      ) as ClassSemesterTimetable
    }
  }
}

function detectTouchedAcademyConfigSections(
  prev: AcademyAdminConfig,
  next: AcademyAdminConfig,
): AcademyConfigSectionKey[] {
  const touched: AcademyConfigSectionKey[] = []
  if (
    prev.activeSemester !== next.activeSemester ||
    prev.semesterSyncVersion !== next.semesterSyncVersion
  ) {
    touched.push('semester')
  }
  if (
    JSON.stringify(prev.timetableOverrides ?? {}) !== JSON.stringify(next.timetableOverrides ?? {})
  ) {
    touched.push('timetables')
  }
  if (
    JSON.stringify(prev.addedStudents ?? []) !== JSON.stringify(next.addedStudents ?? []) ||
    JSON.stringify(prev.editedStudents ?? {}) !== JSON.stringify(next.editedStudents ?? {}) ||
    JSON.stringify(prev.removedStudentIds ?? []) !== JSON.stringify(next.removedStudentIds ?? [])
  ) {
    touched.push('students')
  }
  if (
    JSON.stringify(prev.addedUsthads ?? []) !== JSON.stringify(next.addedUsthads ?? []) ||
    JSON.stringify(prev.editedUsthads ?? {}) !== JSON.stringify(next.editedUsthads ?? {})
  ) {
    touched.push('usthads')
  }
  if (
    JSON.stringify(prev.classUsthadAssignments ?? {}) !==
    JSON.stringify(next.classUsthadAssignments ?? {})
  ) {
    touched.push('classUsthads')
  }
  if (
    JSON.stringify(prev.classLeaderAssignments ?? {}) !==
    JSON.stringify(next.classLeaderAssignments ?? {})
  ) {
    touched.push('leaders')
  }
  if (
    prev.principalUsthadId !== next.principalUsthadId ||
    prev.swadrUsthadId !== next.swadrUsthadId ||
    prev.staffSecretaryUsthadId !== next.staffSecretaryUsthadId
  ) {
    touched.push('governance')
  }
  if (
    JSON.stringify(prev.customPasswords ?? {}) !== JSON.stringify(next.customPasswords ?? {}) ||
    JSON.stringify(prev.deletedPasswordKeys ?? {}) !==
      JSON.stringify(next.deletedPasswordKeys ?? {})
  ) {
    touched.push('passwords')
  }
  if (
    prev.principalLoginId !== next.principalLoginId ||
    prev.managerLoginId !== next.managerLoginId
  ) {
    touched.push('loginIds')
  }
  return touched
}

export function saveAcademyAdminConfig(
  nextConfig: AcademyAdminConfig,
  notificationInput?: {
    title: string
    message: string
    targetClass?: string
  },
  touchedSections?: AcademyConfigSectionKey[],
): AcademyAdminConfig {
  const now = Date.now()
  const prevLocal = loadAcademyAdminConfig()
  const detectedSections =
    touchedSections && touchedSections.length > 0
      ? touchedSections
      : detectTouchedAcademyConfigSections(prevLocal, nextConfig)

  const nextSectionTs: NonNullable<AcademyAdminConfig['sectionUpdatedAtMs']> = {
    ...(prevLocal.sectionUpdatedAtMs ?? {}),
    ...(nextConfig.sectionUpdatedAtMs ?? {}),
  }
  for (const sec of detectedSections) {
    nextSectionTs[sec] = now
  }

  const candidateStamped: AcademyAdminConfig = {
    ...nextConfig,
    sectionUpdatedAtMs: nextSectionTs,
    updatedAtMs: Math.max(now, (prevLocal.updatedAtMs || 0) + 1),
  }

  // Merge non-destructively with any latest cloud config already cached in memory
  const stamped: AcademyAdminConfig = latestRemoteAcademyConfigCache
    ? mergeAcademyAdminConfigs(latestRemoteAcademyConfigCache, candidateStamped)
    : candidateStamped

  // Ensure our exact new updatedAtMs is preserved so listeners broadcast cleanly
  stamped.updatedAtMs = Math.max(stamped.updatedAtMs, candidateStamped.updatedAtMs)

  applyAcademyAdminConfig(stamped)

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(ACADEMY_ADMIN_CONFIG_STORAGE_KEY, JSON.stringify(stamped))
      window.dispatchEvent(new CustomEvent('ics-academy-config-updated'))
      window.dispatchEvent(new CustomEvent('ics-attendance-updated'))
      window.dispatchEvent(new CustomEvent('ics-period-attendance-updated'))

      let notif: CampusNotification | undefined
      if (notificationInput) {
        notif = createAndStoreCampusNotification({
          type: 'notice',
          title: notificationInput.title,
          message: notificationInput.message,
          category: 'Academic',
          targetClass: notificationInput.targetClass,
          actorName: `${ACADEMY_PRINCIPAL.name} (Principal)`,
          href: '#timetable',
        })
      }

      void writeCampusLiveConfigToCloud(
        'academy_admin_config',
        stamped as unknown as Record<string, unknown>,
        stamped.updatedAtMs,
      )

      void pushCampusSyncToServer({
        academyAdminConfig: stamped,
        ...(notif ? { notification: notif } : {}),
      })
    } catch {
      // Ignore storage errors
    }
  }

  return stamped
}

export function getAccountCustomPassword(accountKey: string): string {
  const key = String(accountKey || '').trim()
  if (!key) return ''
  const config = loadAcademyAdminConfig()
  const saved = config.customPasswords?.[key]
  return typeof saved === 'string' ? saved.trim() : ''
}

export function hasAccountCustomPassword(accountKey: string): boolean {
  return Boolean(getAccountCustomPassword(accountKey))
}

export function isAccountPasswordHashed(accountKey: string): boolean {
  return isHashedPassword(getAccountCustomPassword(accountKey))
}

export async function verifyAccountPassword(
  accountKey: string,
  enteredPassword: string,
  fallbackDefaultPassword?: string,
): Promise<boolean> {
  const cleanKey = String(accountKey || '').trim()
  const cleanEntered = String(enteredPassword || '').trim()
  if (!cleanKey || !cleanEntered) return false

  const storedCustom = getAccountCustomPassword(cleanKey)
  if (storedCustom) {
    const result = await verifyPasswordHash(cleanEntered, storedCustom)
    if (result.matched && result.needsRehash) {
      // Automatically upgrade legacy plain-text passwords to salted PBKDF2-SHA256 hash on login
      try {
        const upgradedHash = await hashPassword(cleanEntered)
        const current = loadAcademyAdminConfig()
        saveAcademyAdminConfig({
          ...current,
          customPasswords: {
            ...(current.customPasswords ?? {}),
            [cleanKey]: upgradedHash,
          },
        })
      } catch {
        // Ignore background upgrade errors; login still succeeds
      }
    }
    return result.matched
  }

  if (fallbackDefaultPassword) {
    const fallbackResult = await verifyPasswordHash(cleanEntered, fallbackDefaultPassword)
    return fallbackResult.matched
  }
  return true
}

export async function updateStudentPasswordBySelf(
  studentId: string,
  newPassword: string,
): Promise<{ ok: boolean; error?: string }> {
  const cleanId = String(studentId || '').trim()
  const cleanPwd = String(newPassword || '').trim()
  if (!cleanId) {
    return { ok: false, error: 'Student account not found.' }
  }
  if (cleanPwd.length < 4 || cleanPwd.length > 40) {
    return { ok: false, error: 'Password must be between 4 and 40 characters.' }
  }
  const hashedPwd = await hashPassword(cleanPwd)
  const current = loadAcademyAdminConfig()
  saveAcademyAdminConfig({
    ...current,
    customPasswords: {
      ...(current.customPasswords ?? {}),
      [cleanId]: hashedPwd,
    },
  })
  purgeLegacyPlaintextPasswordStorage()
  return { ok: true }
}

/**
 * Institution Manager-only helper to clear a forgotten custom password for a Student,
 * Class Usthad, or Principal account, restoring default login so the user can sign in
 * and set a fresh password.
 */
export function resetAccountPasswordByManager(
  accountKey: string,
): { ok: boolean; hadCustomPassword: boolean; error?: string } {
  const cleanKey = String(accountKey || '').trim()
  if (!cleanKey) {
    return { ok: false, hadCustomPassword: false, error: 'Account not found.' }
  }
  if (cleanKey.toLowerCase() === 'manager') {
    return {
      ok: false,
      hadCustomPassword: false,
      error: 'Change the Manager password from the Manager profile menu.',
    }
  }
  const current = loadAcademyAdminConfig()
  const existingMap = { ...(current.customPasswords ?? {}) }
  const hadCustomPassword = Boolean(existingMap[cleanKey])
  if (!hadCustomPassword) {
    return { ok: true, hadCustomPassword: false }
  }
  delete existingMap[cleanKey]
  const nextDeletedPwdKeys = {
    ...(current.deletedPasswordKeys ?? {}),
    [cleanKey]: Date.now(),
  }
  saveAcademyAdminConfig(
    {
      ...current,
      customPasswords: existingMap,
      deletedPasswordKeys: nextDeletedPwdKeys,
    },
    undefined,
    ['passwords'],
  )
  purgeLegacyPlaintextPasswordStorage()
  return { ok: true, hadCustomPassword: true }
}

export async function updateNonStudentCredentialsBySelf(params: {
  kind: 'usthad' | 'principal' | 'manager'
  usthadId?: string
  newLoginId: string
  newPassword?: string
}): Promise<{ ok: boolean; error?: string; updatedLoginId?: string }> {
  const cleanLoginId = String(params.newLoginId || '').trim()
  const cleanPwd = typeof params.newPassword === 'string' ? params.newPassword.trim() : ''

  if (cleanLoginId.length < 3 || cleanLoginId.length > 24) {
    return { ok: false, error: 'Login ID must be between 3 and 24 characters.' }
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(cleanLoginId)) {
    return {
      ok: false,
      error: 'Login ID can only use letters, numbers, dashes (-), underscores (_), or dots (.).',
    }
  }
  if (cleanPwd && (cleanPwd.length < 4 || cleanPwd.length > 40)) {
    return { ok: false, error: 'Password must be between 4 and 40 characters.' }
  }

  const normalizedNextId = normalizeAdmissionKey(cleanLoginId)
  if (!normalizedNextId) {
    return { ok: false, error: 'Enter a valid Login ID.' }
  }

  // Prevent collisions with student admission IDs
  const studentCollision = students.find(
    (s) => normalizeAdmissionKey(s.admissionNo) === normalizedNextId,
  )
  if (studentCollision) {
    return { ok: false, error: 'This ID is already used by a student account.' }
  }

  const current = loadAcademyAdminConfig()

  if (params.kind === 'usthad') {
    const canonicalId = getCanonicalUsthadId(params.usthadId || '')
    const targetUsthad = OFFICIAL_CLASS_USTHADS.find(
      (u) => getCanonicalUsthadId(u.id) === canonicalId,
    )
    if (!targetUsthad) {
      return { ok: false, error: 'Usthad profile not found.' }
    }
    const otherUsthadCollision = OFFICIAL_CLASS_USTHADS.find(
      (u) =>
        getCanonicalUsthadId(u.id) !== canonicalId &&
        normalizeAdmissionKey(u.staffId) === normalizedNextId,
    )
    if (otherUsthadCollision) {
      return { ok: false, error: 'This Login ID is already used by another Usthad.' }
    }
    if (
      normalizeAdmissionKey(ACADEMY_MANAGER.staffId) === normalizedNextId ||
      (normalizeAdmissionKey(ACADEMY_PRINCIPAL.staffId) === normalizedNextId &&
        canonicalId !== getCanonicalUsthadId(ACADEMY_PRINCIPAL.usthadId))
    ) {
      return { ok: false, error: 'This Login ID is already assigned to another role.' }
    }

    const hashedPwd = cleanPwd ? await hashPassword(cleanPwd) : ''
    const prevEdit = current.editedUsthads?.[canonicalId] ?? {}
    const nextConfig: AcademyAdminConfig = {
      ...current,
      editedUsthads: {
        ...(current.editedUsthads ?? {}),
        [canonicalId]: {
          ...prevEdit,
          staffId: cleanLoginId,
        },
      },
      ...(hashedPwd
        ? {
            customPasswords: {
              ...(current.customPasswords ?? {}),
              [canonicalId]: hashedPwd,
            },
          }
        : {}),
    }
    saveAcademyAdminConfig(nextConfig)

    if (typeof window !== 'undefined') {
      try {
        const loggedInUsthadId = window.localStorage.getItem('loggedInUsthadId') || ''
        if (getCanonicalUsthadId(loggedInUsthadId) === canonicalId) {
          window.localStorage.setItem('usthadStaffId', cleanLoginId)
        }
        const owner = loadDeviceBoundIdentity()
        if (owner && owner.role === 'usthad' && getCanonicalUsthadId(owner.actorId) === canonicalId) {
          bindDeviceNotificationIdentity(
            { ...owner, identifierHint: cleanLoginId },
            { forceOverwritePrimaryOwner: true },
          )
        }
      } catch {
        // Ignore storage error
      }
    }
    return { ok: true, updatedLoginId: cleanLoginId }
  }

  if (params.kind === 'principal') {
    const principalCanonicalUsthadId = getCanonicalUsthadId(ACADEMY_PRINCIPAL.usthadId)
    const usthadCollision = OFFICIAL_CLASS_USTHADS.find(
      (u) =>
        getCanonicalUsthadId(u.id) !== principalCanonicalUsthadId &&
        normalizeAdmissionKey(u.staffId) === normalizedNextId,
    )
    if (usthadCollision || normalizeAdmissionKey(ACADEMY_MANAGER.staffId) === normalizedNextId) {
      return { ok: false, error: 'This Login ID is already assigned to another account.' }
    }
    const hashedPwd = cleanPwd ? await hashPassword(cleanPwd) : ''
    const nextConfig: AcademyAdminConfig = {
      ...current,
      principalLoginId: cleanLoginId,
      ...(hashedPwd
        ? {
            customPasswords: {
              ...(current.customPasswords ?? {}),
              principal: hashedPwd,
            },
          }
        : {}),
    }
    saveAcademyAdminConfig(nextConfig)
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem('loggedInPrincipalId', cleanLoginId)
        const owner = loadDeviceBoundIdentity()
        if (owner && owner.role === 'principal') {
          bindDeviceNotificationIdentity(
            { ...owner, identifierHint: cleanLoginId },
            { forceOverwritePrimaryOwner: true },
          )
        }
      } catch {
        // Ignore storage error
      }
    }
    return { ok: true, updatedLoginId: cleanLoginId }
  }

  // Institution Manager
  const staffCollision = OFFICIAL_CLASS_USTHADS.find(
    (u) => normalizeAdmissionKey(u.staffId) === normalizedNextId,
  )
  if (staffCollision || normalizeAdmissionKey(ACADEMY_PRINCIPAL.staffId) === normalizedNextId) {
    return { ok: false, error: 'This Login ID is already assigned to another account.' }
  }
  const hashedPwd = cleanPwd ? await hashPassword(cleanPwd) : ''
  const nextConfig: AcademyAdminConfig = {
    ...current,
    managerLoginId: cleanLoginId,
    ...(hashedPwd
      ? {
          customPasswords: {
            ...(current.customPasswords ?? {}),
            manager: hashedPwd,
          },
        }
      : {}),
  }
  saveAcademyAdminConfig(nextConfig)
  if (typeof window !== 'undefined') {
    try {
      const owner = loadDeviceBoundIdentity()
      if (owner && owner.role === 'institution') {
        bindDeviceNotificationIdentity(
          { ...owner, identifierHint: cleanLoginId },
          { forceOverwritePrimaryOwner: true },
        )
      }
    } catch {
      // Ignore storage error
    }
  }
  return { ok: true, updatedLoginId: cleanLoginId }
}

function formatRenumberedAdmissionNo(
  currentAdmissionNo: string,
  rollNumber1Based: number,
  fallbackPrefix: string,
): string {
  const rollStr = String(rollNumber1Based).padStart(2, '0')
  const trimmed = String(currentAdmissionNo || '').trim().toUpperCase()
  const icsMatch = trimmed.match(/^(ICS2K\d{4})(\d{2,3})$/)
  if (icsMatch) {
    return `${icsMatch[1]}${rollStr}`
  }
  const genericMatch = trimmed.match(/^(.*?)(\d{2})$/)
  if (genericMatch && genericMatch[1]) {
    return `${genericMatch[1]}${rollStr}`
  }
  return `${fallbackPrefix}${rollStr}`
}

function renumberClassStudentIdsInConfig(
  config: AcademyAdminConfig,
  targetClassName: string,
): {
  config: AcademyAdminConfig
  renumberedCount: number
  remainingCount: number
} {
  const normClass = normalizeClassName(targetClassName)
  if (!normClass) {
    return { config, renumberedCount: 0, remainingCount: 0 }
  }

  const removedSet = new Set(config.removedStudentIds ?? [])
  const nextEditedStudents: NonNullable<AcademyAdminConfig['editedStudents']> = {
    ...(config.editedStudents ?? {}),
  }
  const nextAddedStudents: CustomStudentEntry[] = (config.addedStudents ?? []).map((entry) => ({
    ...entry,
  }))

  // Determine class ID prefix (e.g. ICS2K1907 for BS 3) from base roster or batch code
  let fallbackPrefix = `ICS2K26${getBatchCodeForClass(normClass)}`
  for (const baseSt of BASE_STUDENTS_SNAPSHOT) {
    if (normalizeClassName(baseSt.className) !== normClass) continue
    const m = baseSt.admissionNo.trim().toUpperCase().match(/^(ICS2K\d{4})(\d{2,3})$/)
    if (m) {
      fallbackPrefix = m[1]
      break
    }
  }

  // Collect all active students in this class in exact roster order
  const activeClassMembers: Array<{
    id: string
    currentAdmissionNo: string
    isCustom: boolean
    addedIndex?: number
  }> = []

  for (const baseSt of BASE_STUDENTS_SNAPSHOT) {
    if (removedSet.has(baseSt.id)) continue
    const edit = nextEditedStudents[baseSt.id]
    const effClass = edit?.className ? normalizeClassName(edit.className) : baseSt.className
    if (normalizeClassName(effClass) !== normClass) continue
    const currentAdm = (edit?.admissionNo?.trim() || baseSt.admissionNo).toUpperCase()
    activeClassMembers.push({
      id: baseSt.id,
      currentAdmissionNo: currentAdm,
      isCustom: false,
    })
  }

  for (let i = 0; i < nextAddedStudents.length; i += 1) {
    const added = nextAddedStudents[i]
    if (!added || !added.id || removedSet.has(added.id)) continue
    const edit = nextEditedStudents[added.id]
    const effClass = normalizeClassName(edit?.className || added.className || '8th')
    if (effClass !== normClass) continue
    const currentAdm = (edit?.admissionNo?.trim() || added.admissionNo || '').toUpperCase()
    activeClassMembers.push({
      id: added.id,
      currentAdmissionNo: currentAdm,
      isCustom: true,
      addedIndex: i,
    })
  }

  let renumberedCount = 0
  activeClassMembers.forEach((member, idx) => {
    const nextAdm = formatRenumberedAdmissionNo(
      member.currentAdmissionNo,
      idx + 1,
      fallbackPrefix,
    )
    if (nextAdm !== member.currentAdmissionNo) {
      renumberedCount += 1
    }
    const prevEdit = nextEditedStudents[member.id] ?? {}
    if (nextAdm !== member.currentAdmissionNo || prevEdit.admissionNo !== nextAdm) {
      nextEditedStudents[member.id] = {
        ...prevEdit,
        admissionNo: nextAdm,
      }
    }
    if (member.isCustom && typeof member.addedIndex === 'number' && nextAddedStudents[member.addedIndex]) {
      nextAddedStudents[member.addedIndex] = {
        ...nextAddedStudents[member.addedIndex],
        admissionNo: nextAdm,
      }
    }
  })

  return {
    config: {
      ...config,
      editedStudents: nextEditedStudents,
      ...(nextAddedStudents.length > 0 ? { addedStudents: nextAddedStudents } : {}),
    },
    renumberedCount,
    remainingCount: activeClassMembers.length,
  }
}

export function addStudentByPrincipal(input: {
  name: string
  admissionNo: string
  className: string
}): Student {
  const current = loadAcademyAdminConfig()
  const cleanName = input.name.trim()
  const cleanAdmission = input.admissionNo.trim().toUpperCase()
  const cleanClass = normalizeClassName(input.className) || '8th'
  const newId = `std-custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
  const entry: CustomStudentEntry = {
    id: newId,
    name: cleanName,
    admissionNo: cleanAdmission,
    className: cleanClass,
    batch: getBatchLabelForClass(cleanClass),
  }
  const nextAdded = [...(current.addedStudents ?? []), entry]
  saveAcademyAdminConfig(
    {
      ...current,
      addedStudents: nextAdded,
    },
    {
      title: `New Student Enrolled • Class ${cleanClass}`,
      message: `${cleanName} (${cleanAdmission}) has been added to Class ${cleanClass}.`,
      targetClass: cleanClass,
    },
    ['students'],
  )
  return students.find((s) => s.id === newId) ?? students[students.length - 1]
}

export function updateStudentByPrincipal(
  studentId: string,
  updates: {
    name: string
    admissionNo: string
    className: string
  },
): void {
  const current = loadAcademyAdminConfig()
  const cleanName = updates.name.trim()
  const cleanAdmission = updates.admissionNo.trim().toUpperCase()
  const cleanClass = normalizeClassName(updates.className) || '8th'
  const existingSt = students.find((s) => s.id === studentId)
  if (
    existingSt &&
    existingSt.name === cleanName &&
    existingSt.admissionNo.toUpperCase() === cleanAdmission &&
    normalizeClassName(existingSt.className) === cleanClass
  ) {
    return
  }
  const nextEdited = {
    ...(current.editedStudents ?? {}),
    [studentId]: {
      ...(current.editedStudents?.[studentId] ?? {}),
      name: cleanName,
      admissionNo: cleanAdmission,
      className: cleanClass,
      batch: getBatchLabelForClass(cleanClass),
    },
  }
  const nextAdded = (current.addedStudents ?? []).map((entry) =>
    entry.id === studentId
      ? {
          ...entry,
          name: cleanName,
          admissionNo: cleanAdmission,
          className: cleanClass,
          batch: getBatchLabelForClass(cleanClass),
        }
      : entry,
  )
  saveAcademyAdminConfig(
    {
      ...current,
      editedStudents: nextEdited,
      ...(current.addedStudents ? { addedStudents: nextAdded } : {}),
    },
    undefined,
    ['students'],
  )
}

export function updateStudentProfilePhoto(studentId: string, avatarUrl: string): boolean {
  const cleanAvatar = typeof avatarUrl === 'string' ? avatarUrl.trim() : ''
  // Mandatory profile photo policy: never allow clearing or saving an empty photo
  if (
    !studentId ||
    !cleanAvatar ||
    (!cleanAvatar.startsWith('data:image/') &&
      !cleanAvatar.startsWith('/') &&
      !cleanAvatar.startsWith('https://') &&
      !cleanAvatar.startsWith('http://'))
  ) {
    return false
  }
  SYNCED_PROFILE_PHOTOS[studentId] = cleanAvatar
  const isCompactForConfig = !cleanAvatar.startsWith('data:image/') || cleanAvatar.length <= 180_000
  if (isCompactForConfig) {
    const current = loadAcademyAdminConfig()
    const existingEdit = current.editedStudents?.[studentId] ?? {}
    const nextEdited = {
      ...(current.editedStudents ?? {}),
      [studentId]: {
        ...existingEdit,
        avatarUrl: cleanAvatar,
      },
    }
    saveAcademyAdminConfig(
      {
        ...current,
        editedStudents: nextEdited,
      },
      undefined,
      ['students'],
    )
  } else {
    applySyncedProfilePhotos({ [studentId]: cleanAvatar })
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('ics-academy-config-updated'))
    }
  }
  return true
}

export function updateUsthadProfilePhoto(actorId: string, avatarUrl: string): boolean {
  const canonical = getCanonicalProfilePhotoActorId(actorId)
  const cleanAvatar = typeof avatarUrl === 'string' ? avatarUrl.trim() : ''
  if (
    !canonical ||
    !cleanAvatar ||
    (!cleanAvatar.startsWith('data:image/') &&
      !cleanAvatar.startsWith('/') &&
      !cleanAvatar.startsWith('https://') &&
      !cleanAvatar.startsWith('http://'))
  ) {
    return false
  }
  SYNCED_PROFILE_PHOTOS[canonical] = cleanAvatar
  const isCompactForConfig = !cleanAvatar.startsWith('data:image/') || cleanAvatar.length <= 180_000
  if (isCompactForConfig) {
    const current = loadAcademyAdminConfig()
    const existingEdit = current.editedUsthads?.[canonical] ?? {}
    const nextEditedUsthads = {
      ...(current.editedUsthads ?? {}),
      [canonical]: {
        ...existingEdit,
        avatarUrl: cleanAvatar,
      },
    }
    saveAcademyAdminConfig(
      {
        ...current,
        editedUsthads: nextEditedUsthads,
      },
      undefined,
      ['usthads'],
    )
  } else {
    applySyncedProfilePhotos({ [canonical]: cleanAvatar })
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('ics-academy-config-updated'))
    }
  }
  return true
}

export interface RemoveStudentResult {
  removedName: string
  removedAdmissionNo: string
  className: string
  renumberedCount: number
  remainingCount: number
}

export function removeStudentByPrincipal(studentId: string): RemoveStudentResult | null {
  const current = loadAcademyAdminConfig()
  const removed = new Set(current.removedStudentIds ?? [])
  if (removed.has(studentId)) return null

  const targetStudent = students.find((s) => s.id === studentId)
  const targetClassName = targetStudent?.className ?? ''
  const removedName = targetStudent?.name ?? 'Student'
  const removedAdmissionNo = targetStudent?.admissionNo ?? ''

  removed.add(studentId)
  const configWithRemoved: AcademyAdminConfig = {
    ...current,
    removedStudentIds: Array.from(removed),
  }

  const {
    config: renumberedConfig,
    renumberedCount,
    remainingCount,
  } = targetClassName
    ? renumberClassStudentIdsInConfig(configWithRemoved, targetClassName)
    : { config: configWithRemoved, renumberedCount: 0, remainingCount: 0 }

  saveAcademyAdminConfig(
    renumberedConfig,
    targetClassName
      ? {
          title: `Roster Updated • Class ${targetClassName}`,
          message:
            renumberedCount > 0
              ? `${removedName} removed and ${renumberedCount} student ID${renumberedCount === 1 ? '' : 's'} sequentially renumbered (01–${String(remainingCount).padStart(2, '0')}).`
              : `${removedName} (${removedAdmissionNo}) removed from Class ${targetClassName}.`,
          targetClass: targetClassName,
        }
      : undefined,
    ['students'],
  )

  return {
    removedName,
    removedAdmissionNo,
    className: targetClassName,
    renumberedCount,
    remainingCount,
  }
}

export function restoreAllRemovedStudentsByPrincipal(): void {
  const current = loadAcademyAdminConfig()
  if (!current.removedStudentIds || current.removedStudentIds.length === 0) return

  const restoredClasses = new Set<string>()
  for (const rid of current.removedStudentIds) {
    const baseMatch = BASE_STUDENTS_SNAPSHOT.find((s) => s.id === rid)
    if (baseMatch) {
      const effCls = current.editedStudents?.[rid]?.className || baseMatch.className
      restoredClasses.add(normalizeClassName(effCls))
      continue
    }
    const addedMatch = (current.addedStudents ?? []).find((s) => s.id === rid)
    if (addedMatch) {
      const effCls = current.editedStudents?.[rid]?.className || addedMatch.className
      restoredClasses.add(normalizeClassName(effCls))
    }
  }

  let nextConfig: AcademyAdminConfig = {
    ...current,
    removedStudentIds: [],
  }
  for (const cls of restoredClasses) {
    if (!cls) continue
    nextConfig = renumberClassStudentIdsInConfig(nextConfig, cls).config
  }

  saveAcademyAdminConfig(nextConfig, undefined, ['students'])
}

export function assignClassUsthadByPrincipal(className: string, usthadIdOrStaffId: string): void {
  const current = loadAcademyAdminConfig()
  const normClass = normalizeClassName(className)
  const currentSlot = CLASS_USTHADS.find((u) => normalizeClassName(u.className) === normClass)
  if (
    currentSlot &&
    (currentSlot.id === usthadIdOrStaffId ||
      normalizeAdmissionKey(currentSlot.staffId) === normalizeAdmissionKey(usthadIdOrStaffId))
  ) {
    return
  }
  const nextAssignments = {
    ...(current.classUsthadAssignments ?? {}),
    [normClass]: usthadIdOrStaffId,
  }
  const targetUsthad = OFFICIAL_CLASS_USTHADS.find(
    (u) =>
      u.id === usthadIdOrStaffId ||
      normalizeAdmissionKey(u.staffId) === normalizeAdmissionKey(usthadIdOrStaffId),
  )
  saveAcademyAdminConfig(
    {
      ...current,
      classUsthadAssignments: nextAssignments,
    },
    targetUsthad
      ? {
          title: `Class Usthad Updated • Class ${normClass}`,
          message: `${targetUsthad.name} (${targetUsthad.staffId}) is now assigned as Class Usthad for Class ${normClass}.`,
          targetClass: normClass,
        }
      : undefined,
  )
}

export function saveUsthadProfileByPrincipal(input: {
  usthadId?: string
  name: string
  staffId: string
  designation: string
  specialization: string
  assignedClassName?: string
  assignedClassNames?: string[]
}): void {
  const current = loadAcademyAdminConfig()
  const cleanName = input.name.trim()
  const cleanStaffId = input.staffId.trim().toUpperCase()
  const cleanDesignation = input.designation.trim() || 'Class Usthad'
  const cleanSpec = input.specialization.trim() || 'Islamic & Academic Studies'

  const hasExplicitMultiClasses = Array.isArray(input.assignedClassNames)
  const normalizedTargetClasses = hasExplicitMultiClasses
    ? Array.from(
        new Set(
          (input.assignedClassNames ?? [])
            .map((c) => normalizeClassName(c))
            .filter((c) => ALL_ACADEMY_CLASS_NAMES.includes(c)),
        ),
      )
    : input.assignedClassName
      ? [normalizeClassName(input.assignedClassName)]
      : null

  if (input.usthadId) {
    const existingUsthad = OFFICIAL_CLASS_USTHADS.find((u) => u.id === input.usthadId)
    const prevAssignedClasses = existingUsthad ? getAssignedClassesForUsthad(existingUsthad) : []
    const classesChanged =
      normalizedTargetClasses !== null &&
      (normalizedTargetClasses.length !== prevAssignedClasses.length ||
        normalizedTargetClasses.some((c) => !prevAssignedClasses.includes(c)))

    if (
      existingUsthad &&
      existingUsthad.name === cleanName &&
      existingUsthad.staffId.toUpperCase() === cleanStaffId &&
      existingUsthad.designation === cleanDesignation &&
      existingUsthad.specialization === cleanSpec &&
      !classesChanged
    ) {
      return
    }

    const nextEdited = {
      ...(current.editedUsthads ?? {}),
      [input.usthadId]: {
        name: cleanName,
        staffId: cleanStaffId,
        designation: cleanDesignation,
        specialization: cleanSpec,
      },
    }

    const nextAssignments = { ...(current.classUsthadAssignments ?? {}) }
    const oldStaffKey = existingUsthad ? normalizeAdmissionKey(existingUsthad.staffId) : ''

    // If staffId changed, migrate any existing class assignments pointing to old staffId
    if (oldStaffKey && oldStaffKey !== normalizeAdmissionKey(cleanStaffId)) {
      for (const cls of Object.keys(nextAssignments)) {
        if (
          nextAssignments[cls] === input.usthadId ||
          normalizeAdmissionKey(nextAssignments[cls]) === oldStaffKey
        ) {
          nextAssignments[cls] = cleanStaffId
        }
      }
    }

    if (normalizedTargetClasses !== null) {
      const selectedSet = new Set(normalizedTargetClasses)
      for (const prevCls of prevAssignedClasses) {
        if (!selectedSet.has(prevCls)) {
          nextAssignments[prevCls] = '__UNASSIGNED__'
        }
      }
      for (const nextCls of normalizedTargetClasses) {
        nextAssignments[nextCls] = cleanStaffId
      }
    }

    saveAcademyAdminConfig(
      {
        ...current,
        editedUsthads: nextEdited,
        classUsthadAssignments: nextAssignments,
      },
      classesChanged
        ? {
            title: `Class Usthad Updated • ${cleanName}`,
            message:
              normalizedTargetClasses && normalizedTargetClasses.length > 0
                ? `${cleanName} (${cleanStaffId}) is now Class Usthad for ${normalizedTargetClasses.join(', ')}.`
                : `${cleanName} (${cleanStaffId}) is now updated as Teaching Usthad (no assigned class).`,
          }
        : undefined,
    )
  } else {
    const initialClasses = normalizedTargetClasses ?? []
    const targetCls = initialClasses[0] || normalizeClassName(input.assignedClassName || '8th')
    const newId = `usthad-custom-${Date.now()}`
    const newUsthad: UsthadProfileOverride = {
      id: newId,
      staffId: cleanStaffId,
      name: cleanName,
      shortName: cleanName,
      designation:
        input.designation.trim() ||
        (initialClasses.length > 0 ? 'Class Usthad' : 'Teaching Usthad'),
      institutionalRole: 'Class Usthad',
      specialization: cleanSpec,
      className: targetCls,
      batch: getBatchLabelForClass(targetCls),
      batchCode: getBatchCodeForClass(targetCls),
    }
    const nextAdded = [...(current.addedUsthads ?? []), newUsthad]
    const nextAssignments = { ...(current.classUsthadAssignments ?? {}) }
    for (const cls of initialClasses) {
      nextAssignments[cls] = cleanStaffId
    }
    saveAcademyAdminConfig(
      {
        ...current,
        addedUsthads: nextAdded,
        classUsthadAssignments: nextAssignments,
      },
      {
        title: `New Usthad Added • ${cleanName}`,
        message:
          initialClasses.length > 0
            ? `${cleanName} (${cleanStaffId}) added as Class Usthad for ${initialClasses.join(', ')}.`
            : `${cleanName} (${cleanStaffId}) added to Academy Faculty.`,
      },
    )
  }
}

export function assignClassLeadersByPrincipal(input: {
  className: string
  mainStudentId: string
  assistantStudentId: string
}): void {
  const current = loadAcademyAdminConfig()
  const normClass = normalizeClassName(input.className)
  const currentLeaders = getClassLeadersForClass(normClass)
  if (
    currentLeaders[0]?.studentId === input.mainStudentId &&
    currentLeaders[1]?.studentId === input.assistantStudentId
  ) {
    return
  }
  const nextLeaders = {
    ...(current.classLeaderAssignments ?? {}),
    [`${normClass}__Main Class Leader`]: input.mainStudentId,
    [`${normClass}__Assistant Class Leader`]: input.assistantStudentId,
  }
  const mainSt = students.find((s) => s.id === input.mainStudentId)
  const asstSt = students.find((s) => s.id === input.assistantStudentId)
  saveAcademyAdminConfig(
    {
      ...current,
      classLeaderAssignments: nextLeaders,
    },
    {
      title: `Class Leaders Updated • Class ${normClass}`,
      message: `Main Leader: ${mainSt?.name || 'Updated'} • Assistant Leader: ${asstSt?.name || 'Updated'}.`,
      targetClass: normClass,
    },
  )
}

export function saveClassTimetableByPrincipal(
  className: string,
  timetable: ClassSemesterTimetable,
  activeSemester?: 1 | 2,
): void {
  const current = loadAcademyAdminConfig()
  const normClass = normalizeClassName(className)
  const sanitizedTimetable: ClassSemesterTimetable = {
    periods: timetable.periods.map((p, idx) => ({
      label: p.label?.trim() || `Period ${idx + 1}`,
      time: String(p.time || '').trim(),
    })),
    semester1: timetable.semester1.map((s) => ({
      subject: normalizeArabicTimetableText(s.subject),
      teacher: sanitizeTimetableTeacher(s.teacher),
    })),
    semester2: timetable.semester2.map((s) => ({
      subject: normalizeArabicTimetableText(s.subject),
      teacher: sanitizeTimetableTeacher(s.teacher),
    })),
  }
  const existingTt = getClassSemesterTimetableByClassName(normClass)
  if (
    JSON.stringify(existingTt) === JSON.stringify(sanitizedTimetable) &&
    (!activeSemester || activeSemester === getActiveSemester())
  ) {
    return
  }
  const now = Date.now()
  const preservedOverrides: Record<string, ClassSemesterTimetable> = {}
  for (const [clsKey, existingOverride] of Object.entries(current.timetableOverrides ?? {})) {
    if (existingOverride && (current.arabicTimetableVersion ?? 0) >= 5) {
      preservedOverrides[clsKey] = existingOverride
    }
  }
  const nextTimetables = {
    ...preservedOverrides,
    [normClass]: sanitizedTimetable,
  }
  const nextTimetableUpdatedAtMs = {
    ...(current.timetableUpdatedAtMs ?? {}),
    [normClass]: now,
  }
  const resolvedSemester: 1 | 2 = activeSemester ?? getActiveSemester()
  saveAcademyAdminConfig(
    {
      ...current,
      activeSemester: resolvedSemester,
      semesterSyncVersion: Math.max(2, current.semesterSyncVersion ?? 0),
      bsTimetableVersion: 2,
      arabicTimetableVersion: 5,
      timetableOverrides: nextTimetables,
      timetableUpdatedAtMs: nextTimetableUpdatedAtMs,
    },
    {
      title: `Timetable Updated • Class ${normClass} (Sem ${resolvedSemester})`,
      message: `Class ${normClass} Semester ${resolvedSemester} Arabic timetable has been updated by the Principal.`,
      targetClass: normClass,
    },
    activeSemester ? ['timetables', 'semester'] : ['timetables'],
  )
}

export function resetClassTimetableByPrincipal(className: string): ClassSemesterTimetable {
  const current = loadAcademyAdminConfig()
  const normClass = normalizeClassName(className)
  const nextTimetables: Record<string, ClassSemesterTimetable> = {}
  if ((current.arabicTimetableVersion ?? 0) >= 5) {
    for (const [clsKey, existingOverride] of Object.entries(current.timetableOverrides ?? {})) {
      if (clsKey !== normClass && existingOverride) {
        nextTimetables[clsKey] = existingOverride
      }
    }
  }
  const nextTimetableUpdatedAtMs = {
    ...(current.timetableUpdatedAtMs ?? {}),
    [normClass]: Date.now(),
  }
  saveAcademyAdminConfig(
    {
      ...current,
      arabicTimetableVersion: 5,
      timetableOverrides: nextTimetables,
      timetableUpdatedAtMs: nextTimetableUpdatedAtMs,
    },
    undefined,
    ['timetables'],
  )
  return getDefaultClassTimetable(normClass)
}

export function setActiveSemesterByPrincipal(semester: 1 | 2): void {
  if (getActiveSemester() === semester) return
  const current = loadAcademyAdminConfig()
  saveAcademyAdminConfig(
    {
      ...current,
      activeSemester: semester,
      semesterSyncVersion: 2,
    },
    {
      title: `Academic Schedule Switched to Semester ${semester}`,
      message: `All 11 classes are now following the Semester ${semester} timetable.`,
    },
    ['semester'],
  )
}

/**
 * Institution Governance Helpers (Manager: الأستاذ نعيم الثقافي)
 */
const RTDB_GOVERNANCE_PATH = 'campusChatMeta/__governance'
const RTDB_STAFF_MEETINGS_PATH = 'campusChatMeta/__staffMeetings'
const STAFF_MEETINGS_STORAGE_KEY = 'ics_staff_meetings_v1'

export function getActiveSwadrUsthadId(): string {
  return ACTIVE_SWADR_USTHAD_ID
}

export function getActiveSwadrUsthad(): ClassUsthad | undefined {
  if (!ACTIVE_SWADR_USTHAD_ID) return undefined
  return OFFICIAL_CLASS_USTHADS.find(
    (u) => getCanonicalUsthadId(u.id) === ACTIVE_SWADR_USTHAD_ID,
  )
}

export function isUsthadSwadr(
  usthad?: Pick<ClassUsthad, 'id' | 'staffId'> | string | null,
): boolean {
  if (!ACTIVE_SWADR_USTHAD_ID || !usthad) return false
  const id = typeof usthad === 'string' ? usthad : usthad.id
  return getCanonicalUsthadId(id) === ACTIVE_SWADR_USTHAD_ID
}

export function getActiveStaffSecretaryUsthadId(): string {
  return ACTIVE_STAFF_SECRETARY_USTHAD_ID
}

export function getActiveStaffSecretaryUsthad(): ClassUsthad | undefined {
  if (!ACTIVE_STAFF_SECRETARY_USTHAD_ID) return undefined
  return OFFICIAL_CLASS_USTHADS.find(
    (u) => getCanonicalUsthadId(u.id) === ACTIVE_STAFF_SECRETARY_USTHAD_ID,
  )
}

export function isUsthadStaffSecretary(
  usthad?: Pick<ClassUsthad, 'id' | 'staffId'> | string | null,
): boolean {
  if (!ACTIVE_STAFF_SECRETARY_USTHAD_ID || !usthad) return false
  const id = typeof usthad === 'string' ? usthad : usthad.id
  return getCanonicalUsthadId(id) === ACTIVE_STAFF_SECRETARY_USTHAD_ID
}

/**
 * Returns strict recipient IDs for Principal-only student leave alerts
 * (e.g., when a regular Class Usthad grants student leave).
 */
export function getStudentLeavePrincipalOnlyRecipientIds(excludeActorId?: string): string[] {
  const principalUsthadId = getCanonicalUsthadId(ACADEMY_PRINCIPAL.usthadId || 'usthad-07')
  const rawIds = [ACADEMY_PRINCIPAL.id || 'principal-01', 'principal-01', principalUsthadId].filter(
    Boolean,
  )
  const excludeCanon =
    excludeActorId && excludeActorId.startsWith('usthad-')
      ? getCanonicalUsthadId(excludeActorId)
      : excludeActorId || ''
  const excludeIsPrincipal =
    excludeCanon === ACADEMY_PRINCIPAL.id ||
    excludeCanon === 'principal-01' ||
    (Boolean(principalUsthadId) && excludeCanon === principalUsthadId)

  if (excludeIsPrincipal) return []
  return Array.from(new Set(rawIds))
}

/**
 * Returns strict recipient IDs for Principal, Swadr, and Staff Secretary ONLY
 * (never Institution Manager, never other Class Usthads, never students).
 */
export function getStudentLeaveExecutiveRecipientIds(excludeActorId?: string): string[] {
  const principalUsthadId = getCanonicalUsthadId(ACADEMY_PRINCIPAL.usthadId || 'usthad-07')
  const swadrId = getActiveSwadrUsthadId()
  const secretaryId = getActiveStaffSecretaryUsthadId()
  const excludeCanon =
    excludeActorId && excludeActorId.startsWith('usthad-')
      ? getCanonicalUsthadId(excludeActorId)
      : excludeActorId || ''
  const excludeIsPrincipal =
    excludeCanon === ACADEMY_PRINCIPAL.id ||
    excludeCanon === 'principal-01' ||
    (Boolean(principalUsthadId) && excludeCanon === principalUsthadId)

  const list: string[] = []
  if (!excludeIsPrincipal) {
    if (ACADEMY_PRINCIPAL.id) list.push(ACADEMY_PRINCIPAL.id)
    list.push('principal-01')
    if (principalUsthadId) list.push(principalUsthadId)
  }
  if (swadrId && swadrId !== excludeCanon) {
    list.push(swadrId)
  }
  if (secretaryId && secretaryId !== excludeCanon) {
    list.push(secretaryId)
  }
  return Array.from(new Set(list.filter(Boolean)))
}

function mirrorGovernanceToRtdb(payload: {
  principalUsthadId: string
  swadrUsthadId: string
  staffSecretaryUsthadId: string
  updatedAtMs: number
}) {
  if (typeof window === 'undefined') return
  void rtdbSet(rtdbRef(rtdb, RTDB_GOVERNANCE_PATH), payload).catch(() => {})
}

export function setPrincipalByManager(usthadId: string): ClassUsthad | undefined {
  const canonicalId = getCanonicalUsthadId(usthadId)
  const target = OFFICIAL_CLASS_USTHADS.find((u) => getCanonicalUsthadId(u.id) === canonicalId)
  if (!target) return undefined

  const actorMgr = getActiveLoggedInManager()
  const actorRoleLabel = actorMgr.isAssistantManager ? 'Assistant Manager' : 'Manager'
  const current = loadAcademyAdminConfig()
  const updated = saveAcademyAdminConfig(
    {
      ...current,
      principalUsthadId: canonicalId,
    },
    {
      title: `Principal Updated • ${target.name}`,
      message: `${actorMgr.arabicName} (${actorRoleLabel}) has appointed ${target.name} (${target.staffId}) as Principal of ICS Academy Manhappatta.`,
    },
  )
  mirrorGovernanceToRtdb({
    principalUsthadId: canonicalId,
    swadrUsthadId:
      typeof updated.swadrUsthadId === 'string' ? updated.swadrUsthadId : ACTIVE_SWADR_USTHAD_ID,
    staffSecretaryUsthadId: updated.staffSecretaryUsthadId || ACTIVE_STAFF_SECRETARY_USTHAD_ID || '',
    updatedAtMs: updated.updatedAtMs,
  })
  return target
}

export function setSwadrByManager(usthadId: string): ClassUsthad | undefined {
  const canonicalId = usthadId ? getCanonicalUsthadId(usthadId) : ''
  const target = canonicalId
    ? OFFICIAL_CLASS_USTHADS.find((u) => getCanonicalUsthadId(u.id) === canonicalId)
    : undefined

  const actorMgr = getActiveLoggedInManager()
  const actorRoleLabel = actorMgr.isAssistantManager ? 'Assistant Manager' : 'Manager'
  const current = loadAcademyAdminConfig()
  const updated = saveAcademyAdminConfig(
    {
      ...current,
      swadrUsthadId: target ? canonicalId : '',
    },
    {
      title: target
        ? `Swadr Appointed • ${target.name}`
        : 'Swadr Assignment Cleared',
      message: target
        ? `${actorMgr.arabicName} (${actorRoleLabel}) has appointed ${target.name} (${target.staffId}) as Swadr of ICS Academy Manhappatta.`
        : `${actorMgr.arabicName} (${actorRoleLabel}) cleared the active Swadr assignment.`,
    },
  )
  mirrorGovernanceToRtdb({
    principalUsthadId: updated.principalUsthadId || ACADEMY_PRINCIPAL.usthadId || 'usthad-07',
    swadrUsthadId: target ? canonicalId : '',
    staffSecretaryUsthadId: updated.staffSecretaryUsthadId || ACTIVE_STAFF_SECRETARY_USTHAD_ID || '',
    updatedAtMs: updated.updatedAtMs,
  })
  return target
}

export function setStaffSecretaryByManager(usthadId: string): ClassUsthad | undefined {
  const canonicalId = usthadId ? getCanonicalUsthadId(usthadId) : ''
  const target = canonicalId
    ? OFFICIAL_CLASS_USTHADS.find((u) => getCanonicalUsthadId(u.id) === canonicalId)
    : undefined

  const actorMgr = getActiveLoggedInManager()
  const actorRoleLabel = actorMgr.isAssistantManager ? 'Assistant Manager' : 'Manager'
  const current = loadAcademyAdminConfig()
  const updated = saveAcademyAdminConfig(
    {
      ...current,
      staffSecretaryUsthadId: target ? canonicalId : '',
    },
    {
      title: target
        ? `Staff Secretary Appointed • ${target.name}`
        : 'Staff Secretary Assignment Cleared',
      message: target
        ? `${actorMgr.arabicName} (${actorRoleLabel}) has appointed ${target.name} (${target.staffId}) as Staff Secretary for Jamiathul Hind Syllabus, Student Leave Authority & Staff Meetings.`
        : `${actorMgr.arabicName} (${actorRoleLabel}) cleared the active Staff Secretary assignment.`,
    },
  )
  mirrorGovernanceToRtdb({
    principalUsthadId: updated.principalUsthadId || ACADEMY_PRINCIPAL.usthadId || 'usthad-07',
    swadrUsthadId:
      typeof updated.swadrUsthadId === 'string' ? updated.swadrUsthadId : ACTIVE_SWADR_USTHAD_ID,
    staffSecretaryUsthadId: target ? canonicalId : '',
    updatedAtMs: updated.updatedAtMs,
  })
  return target
}

let governanceRtdbSubscribed = false
export function ensureGovernanceRtdbSync(): void {
  if (typeof window === 'undefined' || governanceRtdbSubscribed) return
  governanceRtdbSubscribed = true
  try {
    onValue(
      rtdbRef(rtdb, RTDB_GOVERNANCE_PATH),
      (snapshot) => {
        const val = snapshot.val() as {
          principalUsthadId?: string
          swadrUsthadId?: string
          staffSecretaryUsthadId?: string
          updatedAtMs?: number
        } | null
        if (!val || typeof val !== 'object') return
        const local = loadAcademyAdminConfig()
        const nextPrincipal = val.principalUsthadId
          ? getCanonicalUsthadId(val.principalUsthadId)
          : local.principalUsthadId
        const nextSwadr =
          typeof val.swadrUsthadId === 'string'
            ? val.swadrUsthadId
              ? getCanonicalUsthadId(val.swadrUsthadId)
              : ''
            : local.swadrUsthadId
        const nextSecretary =
          typeof val.staffSecretaryUsthadId === 'string'
            ? val.staffSecretaryUsthadId
              ? getCanonicalUsthadId(val.staffSecretaryUsthadId)
              : ''
            : local.staffSecretaryUsthadId
        const localGovTs = local.sectionUpdatedAtMs?.governance ?? 0
        const remoteGovTs = typeof val.updatedAtMs === 'number' ? val.updatedAtMs : 0
        const changed =
          nextPrincipal !== local.principalUsthadId ||
          nextSwadr !== local.swadrUsthadId ||
          nextSecretary !== local.staffSecretaryUsthadId
        if (changed && remoteGovTs > 0 && remoteGovTs >= localGovTs) {
          const merged: AcademyAdminConfig = {
            ...local,
            principalUsthadId: nextPrincipal,
            swadrUsthadId: nextSwadr,
            staffSecretaryUsthadId: nextSecretary,
            sectionUpdatedAtMs: {
              ...(local.sectionUpdatedAtMs ?? {}),
              governance: remoteGovTs,
            },
            updatedAtMs: Math.max(remoteGovTs, local.updatedAtMs || 0),
          }
          try {
            window.localStorage.setItem(ACADEMY_ADMIN_CONFIG_STORAGE_KEY, JSON.stringify(merged))
          } catch {
            // Ignore storage errors
          }
          applyAcademyAdminConfig(merged)
          window.dispatchEvent(new CustomEvent('ics-academy-config-updated'))
        }
      },
      () => {
        // Ignore transient RTDB errors
      },
    )
  } catch {
    // Ignore init errors
  }
}

export type StaffMeetingAttendanceStatus = 'present' | 'absent' | 'excused'

export type StaffMeetingAttendanceEntry = {
  usthadId: string
  usthadName: string
  staffId: string
  status: StaffMeetingAttendanceStatus
  note?: string
}

export type StaffMeetingRecord = {
  id: string // e.g. 'meeting_2026-11-30'
  date: string // YYYY-MM-DD
  title: string
  agenda?: string
  minutes?: string
  attendance: Record<string, StaffMeetingAttendanceEntry>
  recordedById: string
  recordedByName: string
  updatedAtMs: number
}

export function loadStaffMeetings(): StaffMeetingRecord[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(STAFF_MEETINGS_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as StaffMeetingRecord[]
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((r) => r && typeof r.date === 'string')
      .sort((a, b) => b.date.localeCompare(a.date))
  } catch {
    return []
  }
}

export function saveStaffMeetingRecord(record: StaffMeetingRecord): StaffMeetingRecord {
  const stamped: StaffMeetingRecord = {
    ...record,
    id: record.id || `meeting_${record.date}`,
    updatedAtMs: Date.now(),
  }
  if (typeof window !== 'undefined') {
    const current = loadStaffMeetings()
    const byId = new Map<string, StaffMeetingRecord>()
    for (const item of current) {
      byId.set(item.id, item)
    }
    byId.set(stamped.id, stamped)
    const sorted = Array.from(byId.values()).sort((a, b) => b.date.localeCompare(a.date))
    try {
      window.localStorage.setItem(STAFF_MEETINGS_STORAGE_KEY, JSON.stringify(sorted))
    } catch {
      // Ignore quota errors
    }
    window.dispatchEvent(new CustomEvent('ics-staff-meetings-updated'))
    void rtdbSet(
      rtdbRef(rtdb, `${RTDB_STAFF_MEETINGS_PATH}/${sanitizeRtdbKey(stamped.id)}`),
      stamped,
    ).catch(() => {})
    void writeCampusLiveConfigToCloud(
      'staff_meetings',
      { meetings: sorted.slice(0, 200) },
      stamped.updatedAtMs,
    )
  }
  return stamped
}

export function deleteStaffMeetingRecord(meetingId: string): void {
  if (typeof window === 'undefined' || !meetingId) return
  const remaining = loadStaffMeetings().filter((m) => m.id !== meetingId)
  try {
    window.localStorage.setItem(STAFF_MEETINGS_STORAGE_KEY, JSON.stringify(remaining))
  } catch {
    // Ignore storage errors
  }
  window.dispatchEvent(new CustomEvent('ics-staff-meetings-updated'))
  void rtdbRemove(
    rtdbRef(rtdb, `${RTDB_STAFF_MEETINGS_PATH}/${sanitizeRtdbKey(meetingId)}`),
  ).catch(() => {})
  void writeCampusLiveConfigToCloud(
    'staff_meetings',
    { meetings: remaining.slice(0, 200) },
    Date.now(),
  )
}

export function subscribeStaffMeetings(
  onUpdate: (meetings: StaffMeetingRecord[]) => void,
): () => void {
  if (typeof window === 'undefined') return () => {}
  const emitLocal = () => onUpdate(loadStaffMeetings())
  emitLocal()
  window.addEventListener('ics-staff-meetings-updated', emitLocal)

  let unsubRtdb: (() => void) | null = null
  try {
    unsubRtdb = onValue(
      rtdbRef(rtdb, RTDB_STAFF_MEETINGS_PATH),
      (snapshot) => {
        const rawVal = snapshot.val() as Record<string, StaffMeetingRecord> | null
        if (!rawVal || typeof rawVal !== 'object') return
        const local = loadStaffMeetings()
        const byId = new Map<string, StaffMeetingRecord>()
        for (const item of local) byId.set(item.id, item)
        let changed = false
        for (const item of Object.values(rawVal)) {
          if (!item || typeof item.id !== 'string' || typeof item.date !== 'string') continue
          const existing = byId.get(item.id)
          if (!existing || (item.updatedAtMs || 0) >= (existing.updatedAtMs || 0)) {
            byId.set(item.id, item)
            changed = true
          }
        }
        if (changed) {
          const sorted = Array.from(byId.values()).sort((a, b) => b.date.localeCompare(a.date))
          try {
            window.localStorage.setItem(STAFF_MEETINGS_STORAGE_KEY, JSON.stringify(sorted))
          } catch {
            // Ignore storage errors
          }
          onUpdate(sorted)
        }
      },
      () => {},
    )
  } catch {
    // Ignore listener errors
  }

  return () => {
    window.removeEventListener('ics-staff-meetings-updated', emitLocal)
    if (unsubRtdb) {
      try {
        unsubRtdb()
      } catch {
        // Ignore cleanup errors
      }
    }
  }
}

// Initialize stored Principal & Manager configuration immediately in browser
if (typeof window !== 'undefined') {
  try {
    const initialConfig = loadAcademyAdminConfig()
    if (initialConfig.updatedAtMs > 0) {
      applyAcademyAdminConfig(initialConfig)
    }
    ensureGovernanceRtdbSync()
    ensureLiveCampusRtdbSync()
  } catch {
    // Ignore init errors
  }
}

const DELIVERED_NOTIF_IDS_BY_ACTOR_PREFIX = 'ics_delivered_notifs_v3_'

let lastAndroidForegroundResumeMs = Date.now()
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      lastAndroidForegroundResumeMs = Date.now()
    }
  })
}

function shouldSuppressAsClosedAppNotificationOnAndroid(createdAtMs?: number): boolean {
  if (!isAndroidNativeApp()) return false
  if (!createdAtMs || createdAtMs <= 0) return false
  // Any notification created before the app became visible was already handled by native Android
  // FCM / BackgroundNotificationService while closed or backgrounded — never re-pop it on app open.
  return createdAtMs < lastAndroidForegroundResumeMs - 1500
}

function loadDeliveredNotifIdsForActor(actorId: string): Set<string> {
  const merged = new Set<string>()
  if (typeof window === 'undefined' || !actorId) return merged
  try {
    const raw = window.localStorage.getItem(`${DELIVERED_NOTIF_IDS_BY_ACTOR_PREFIX}${actorId}`)
    if (raw) {
      const parsed = JSON.parse(raw) as string[]
      if (Array.isArray(parsed)) {
        for (const id of parsed) {
          if (typeof id === 'string' && id.trim()) merged.add(id.trim())
        }
      }
    }
  } catch {
    // Ignore storage read errors
  }
  if (isAndroidNativeApp()) {
    const nativeSeen = getNativeAndroidDeliveredNotificationIds()
    for (const id of nativeSeen) {
      merged.add(id)
    }
  }
  return merged
}

function saveDeliveredNotifIdsForActor(actorId: string, ids: Set<string>): void {
  if (typeof window === 'undefined' || !actorId) return
  try {
    window.localStorage.setItem(
      `${DELIVERED_NOTIF_IDS_BY_ACTOR_PREFIX}${actorId}`,
      JSON.stringify(Array.from(ids).slice(-150)),
    )
  } catch {
    // Ignore storage errors
  }
}

function isValidPortalActorIdForFirestore(id?: string): id is string {
  if (!id || typeof id !== 'string') return false
  return /^(st[d]?|usthad|principal|manager)-[a-zA-Z0-9_\-]+$/.test(id)
}

export async function writeNotificationToFirestore(
  notif: CampusNotification,
): Promise<void> {
  if (typeof window === 'undefined' || !notif?.id) return
  const cleanId = notif.id.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128)
  if (!cleanId) return
  const payload: Record<string, unknown> = {
    id: cleanId,
    campusId: 'ics-academy',
    type: notif.type,
    title: (notif.title || 'ICS Academy Notification').slice(0, 240),
    message: (notif.message || 'Update').slice(0, 1500),
    href: (notif.href || '#notices').slice(0, 120),
    createdAt: serverTimestamp(),
    createdAtMs:
      typeof notif.createdAtMs === 'number' && notif.createdAtMs > 0
        ? Math.floor(notif.createdAtMs)
        : Date.now(),
  }
  if (notif.category) payload.category = String(notif.category).slice(0, 40)
  if (notif.targetClass) payload.targetClass = String(notif.targetClass).slice(0, 40)
  if (Array.isArray(notif.targetClasses) && notif.targetClasses.length > 0) {
    payload.targetClasses = notif.targetClasses
      .slice(0, 20)
      .map((c) => String(c).slice(0, 40))
  }
  if (isValidPortalActorIdForFirestore(notif.targetStudentId)) {
    payload.targetStudentId = notif.targetStudentId
  }
  if (isValidPortalActorIdForFirestore(notif.targetRecipientId)) {
    payload.targetRecipientId = notif.targetRecipientId
  }
  if (typeof notif.targetStaffOnly === 'boolean') {
    payload.targetStaffOnly = notif.targetStaffOnly
  }
  const canonicalActor = notif.actorId?.startsWith('usthad-')
    ? getCanonicalUsthadId(notif.actorId)
    : notif.actorId
  if (isValidPortalActorIdForFirestore(canonicalActor)) {
    payload.actorId = canonicalActor
  }
  if (notif.actorName) {
    payload.actorName = String(notif.actorName).slice(0, 120)
  }

  const firestorePath = `campusNotifications/${cleanId}`
  try {
    await setDoc(doc(db, 'campusNotifications', cleanId), payload)
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error)
    if (msg.includes('permission') || msg.includes('insufficient')) {
      try {
        handleFirestoreError(error, OperationType.CREATE, firestorePath)
      } catch {
        // Logged cleanly by handleFirestoreError
      }
    }
  }
}

export async function pushCampusSyncToServer(payload: {
  customNotices?: Notice[]
  attendanceOverrides?: AttendanceOverrideMap
  periodSubmissions?: Record<string, PeriodAttendanceSubmission>
  deletedPeriodKey?: string
  deletedAtMs?: number
  academyAdminConfig?: AcademyAdminConfig
  notification?: CampusNotification
}): Promise<void> {
  if (typeof window === 'undefined' || isTestCloudSyncDisabled()) return
  if (payload.notification) {
    void writeNotificationToFirestore(payload.notification)
    const dispatchUrls = Array.from(
      new Set([
        '/api/push/dispatch',
        ...(window.location.origin !== 'https://ics-academy-manhappatta.vercel.app'
          ? ['https://ics-academy-manhappatta.vercel.app/api/push/dispatch']
          : []),
      ]),
    )
    for (const url of dispatchUrls) {
      const isCrossOrigin = url.startsWith('https://') && !url.startsWith(window.location.origin)
      const headers: Record<string, string> = isCrossOrigin
        ? { 'Content-Type': 'application/json' }
        : { 'Content-Type': 'application/json', ...getPortalAuthHeaders() }
      const bodyStr = JSON.stringify({ notification: payload.notification })
      void fetch(url, {
        method: 'POST',
        headers,
        body: bodyStr,
      })
        .then((res) => {
          if (res.status === 401 && headers.Authorization) {
            return fetch(url, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: bodyStr,
            })
          }
          return res
        })
        .catch(() => {})
    }
  }
  const bases = Array.from(new Set(getOrderedSyncBases()))
  await Promise.allSettled(
    bases.map((base) =>
      fetch(`${base}/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }),
    ),
  )
}

export async function pullCampusStateFromServer(): Promise<void> {
  if (typeof window === 'undefined') return
  void fetchLiveCampusConfigFromRtdbRest()
  void fetchPeriodAttendanceFromRtdbRest()
  void fetchStudentLeavesFromRtdbRest()
  void fetchUsthadLeavesFromRtdbRest()
  const bases = Array.from(new Set(getOrderedSyncBases()))
  const session = getCurrentSessionIdentity()
  const queryParams = new URLSearchParams({
    t: String(Date.now()),
  })
  if (session.hasDeviceIdentity && session.actorId) {
    queryParams.set('actorId', session.actorId)
    if (session.className) queryParams.set('className', session.className)
    queryParams.set('isStaff', String(Boolean(session.isStaff)))
  }

  const results = await Promise.allSettled(
    bases.map(async (base) => {
      const res = await fetch(`${base}/state?${queryParams.toString()}`, {
        method: 'GET',
        cache: 'no-store',
      })
      if (!res.ok) throw new Error('Not OK')
      return (await res.json()) as {
        updatedAtMs?: number
        customNotices?: Notice[] | null
        attendanceOverrides?: AttendanceOverrideMap | null
        periodSubmissions?: Record<string, PeriodAttendanceSubmission> | null
        deletedPeriodKeys?: Record<string, number> | null
        academyAdminConfig?: AcademyAdminConfig | null
        notifications?: CampusNotification[]
      }
    }),
  )

  const validStates = results
    .filter((r): r is PromiseFulfilledResult<{
      updatedAtMs?: number
      customNotices?: Notice[] | null
      attendanceOverrides?: AttendanceOverrideMap | null
      periodSubmissions?: Record<string, PeriodAttendanceSubmission> | null
      deletedPeriodKeys?: Record<string, number> | null
      academyAdminConfig?: AcademyAdminConfig | null
      notifications?: CampusNotification[]
    }> => r.status === 'fulfilled' && Boolean(r.value))
    .map((r) => r.value)

  if (validStates.length === 0) return

  // Sort by updatedAtMs descending so primary/newest state is processed first while notifications merge across all
  validStates.sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0))
  const data = validStates[0]

  try {
    // 0. Merge Principal Academy Admin Config non-destructively (Students, Usthads, Leaders, Timetables, Governance)
    for (const st of validStates) {
      if (
        st.academyAdminConfig &&
        typeof st.academyAdminConfig === 'object' &&
        typeof st.academyAdminConfig.updatedAtMs === 'number'
      ) {
        applyIncomingAcademyAdminConfig(st.academyAdminConfig, st.academyAdminConfig.updatedAtMs, false)
      }
    }

    // 1. Merge custom notices
    if (Array.isArray(data.customNotices) && data.customNotices.length > 0) {
      const localNotices = loadCustomNotices()
      const localIds = new Set(localNotices.map((n) => n.id))
      const hasNewNotice = data.customNotices.some((n) => !localIds.has(n.id))
      if (hasNewNotice || data.customNotices.length !== localNotices.length) {
        window.localStorage.setItem(
          CUSTOM_NOTICES_STORAGE_KEY,
          JSON.stringify(data.customNotices),
        )
        window.dispatchEvent(new CustomEvent('ics-notices-updated'))
        window.dispatchEvent(new CustomEvent('ics-attendance-updated'))
      }
    }

    // 2. Merge attendance overrides across all reachable endpoints
    const localOverrides = loadAttendanceOverrides()
    let mergedOverrides = { ...localOverrides }
    for (const st of [...validStates].reverse()) {
      if (st.attendanceOverrides && typeof st.attendanceOverrides === 'object') {
        mergedOverrides = { ...mergedOverrides, ...st.attendanceOverrides }
      }
    }
    if (JSON.stringify(mergedOverrides) !== JSON.stringify(localOverrides)) {
      window.localStorage.setItem(
        ATTENDANCE_OVERRIDES_STORAGE_KEY,
        JSON.stringify(mergedOverrides),
      )
      window.dispatchEvent(new CustomEvent('ics-attendance-updated'))
    }

    // 3. Merge period attendance submissions & respect deleted keys
    const localDeleted = loadDeletedPeriodKeys()
    const mergedDeleted: Record<string, number> = { ...localDeleted }
    for (const st of validStates) {
      const serverDeleted =
        st.deletedPeriodKeys && typeof st.deletedPeriodKeys === 'object'
          ? st.deletedPeriodKeys
          : {}
      for (const [k, ts] of Object.entries(serverDeleted)) {
        if (!mergedDeleted[k] || ts > mergedDeleted[k]) {
          mergedDeleted[k] = ts
        }
      }
    }
    if (JSON.stringify(mergedDeleted) !== JSON.stringify(localDeleted)) {
      saveDeletedPeriodKeys(mergedDeleted)
    }

    const localSubs = loadPeriodAttendanceSubmissions()
    const mergedSubs: Record<string, PeriodAttendanceSubmission> = { ...localSubs }
    for (const st of validStates) {
      if (st.periodSubmissions && typeof st.periodSubmissions === 'object') {
        for (const [k, serverSub] of Object.entries(st.periodSubmissions)) {
          const localSub = mergedSubs[k]
          if (!localSub) {
            mergedSubs[k] = serverSub
          } else {
            const serverTouchMs = new Date(
              serverSub.lastEditedAt || serverSub.submittedAt || 0,
            ).getTime()
            const localTouchMs = new Date(
              localSub.lastEditedAt || localSub.submittedAt || 0,
            ).getTime()
            if (serverTouchMs >= localTouchMs) {
              mergedSubs[k] = serverSub
            }
          }
        }
      }
    }

    for (const [delKey, delTs] of Object.entries(mergedDeleted)) {
      const existing = mergedSubs[delKey]
      if (existing) {
        const subTouchMs = new Date(
          existing.lastEditedAt || existing.submittedAt || 0,
        ).getTime()
        if (delTs >= subTouchMs) {
          delete mergedSubs[delKey]
        }
      }
    }

    if (JSON.stringify(mergedSubs) !== JSON.stringify(localSubs)) {
      window.localStorage.setItem(
        PERIOD_ATTENDANCE_STORAGE_KEY,
        JSON.stringify(mergedSubs),
      )
      window.dispatchEvent(new CustomEvent('ics-period-attendance-updated'))
      window.dispatchEvent(new CustomEvent('ics-attendance-updated'))
    }

    // 4. Merge notifications across all endpoints and emit banner for any notification not yet delivered to this actorId
    const localNotifs = loadCampusNotifications()
    const byId = new Map<string, CampusNotification>()
    for (const n of localNotifs) {
      if (n && n.id) byId.set(n.id, n)
    }
    let hasNewStored = false
    for (const st of validStates) {
      if (Array.isArray(st.notifications)) {
        for (const sn of st.notifications) {
          if (sn && sn.id && !byId.has(sn.id)) {
            byId.set(sn.id, sn)
            hasNewStored = true
          }
        }
      }
    }

    const combined = Array.from(byId.values())
      .sort((a, b) => b.createdAtMs - a.createdAtMs)
      .slice(0, 80)

    if (hasNewStored || combined.length !== localNotifs.length) {
      window.localStorage.setItem(
        CAMPUS_NOTIFICATIONS_STORAGE_KEY,
        JSON.stringify(combined),
      )
    }

    if (session.hasDeviceIdentity && session.actorId && combined.length > 0) {
      const deliveredSet = loadDeliveredNotifIdsForActor(session.actorId)
      const nowMs = Date.now()
      // Only pop a foreground system tray alert for truly real-time arrivals (<= 90s old).
      // Notifications sent while the app was closed were already pushed via FCM/WebPush at their true time
      // and must not re-appear as "Now" when the user re-opens the app.
      const maxAgeMs = 90 * 1000
      let setModified = false
      let notifToFire: CampusNotification | null = null

      for (const n of combined) {
        if (deliveredSet.has(n.id)) continue
        if (
          nowMs - (n.createdAtMs || 0) > maxAgeMs ||
          shouldSuppressAsClosedAppNotificationOnAndroid(n.createdAtMs)
        ) {
          deliveredSet.add(n.id)
          setModified = true
          continue
        }
        if (isNotificationRelevantForCurrentBrowserSession(n)) {
          deliveredSet.add(n.id)
          setModified = true
          if (!notifToFire) {
            notifToFire = n
          }
        }
      }

      if (setModified) {
        saveDeliveredNotifIdsForActor(session.actorId, deliveredSet)
      }

      if (notifToFire) {
        window.dispatchEvent(
          new CustomEvent('ics-campus-notification', {
            detail: notifToFire,
          }),
        )
        markNativeAndroidNotificationSeen(notifToFire.id)
      }
    }
  } catch {
    // Ignore merge errors
  }
}

function isRoomTargetedToCurrentSession(
  roomId: string,
  session: ReturnType<typeof getCurrentSessionIdentity>,
): boolean {
  if (!roomId || !session.hasDeviceIdentity || !session.actorId) return false
  if (roomId.startsWith('direct__')) {
    return roomId.split('__').includes(session.actorId)
  }
  if (roomId === 'staff_group__usthads') {
    return Boolean(session.isStaff)
  }
  if (roomId.startsWith('batch_group__')) {
    const batch = roomId.slice('batch_group__'.length)
    if (session.isStaff) {
      return (
        normalizeClassName(session.className) === normalizeClassName(batch) ||
        session.assignedClasses.some((c) => normalizeClassName(c) === normalizeClassName(batch)) ||
        Boolean(session.isPrincipal)
      )
    }
    return normalizeClassName(session.className) === normalizeClassName(batch)
  }
  return false
}

type CampusLiveConfigId =
  | 'academy_admin_config'
  | 'custom_notices'
  | 'attendance_overrides'
  | 'staff_meetings'

const FS_LAST_APPLIED_CONFIG_MS_PREFIX = 'ics_fs_last_live_cfg_ms_'
const localLiveConfigWriteMs: Partial<Record<CampusLiveConfigId, number>> = {}

function stripUndefinedForFirestore<T>(input: T): T {
  if (input === null || input === undefined) return input
  if (Array.isArray(input)) {
    return input
      .filter((item) => item !== undefined)
      .map((item) => stripUndefinedForFirestore(item)) as unknown as T
  }
  if (typeof input === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, val] of Object.entries(input as Record<string, unknown>)) {
      if (val !== undefined) {
        out[key] = stripUndefinedForFirestore(val)
      }
    }
    return out as T
  }
  return input
}

function sanitizeFirestoreDocId(raw: string): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 128)
  return cleaned.length >= 4 ? cleaned : `doc_${Date.now()}`
}

function resolveStaffOrManagerActorForFirestore(): { actorId: string; actorName: string } {
  const session = getCurrentSessionIdentity()
  const rawId = session.actorId?.startsWith('usthad-')
    ? getCanonicalUsthadId(session.actorId)
    : session.actorId || ''
  if (/^(usthad|principal|manager)-[a-zA-Z0-9_-]+$/.test(rawId) && rawId.length <= 64) {
    return {
      actorId: rawId,
      actorName: (session.actorName || ACADEMY_PRINCIPAL.name).slice(0, 120),
    }
  }
  const fallbackPrincipalId = getCanonicalUsthadId(ACADEMY_PRINCIPAL.usthadId || 'usthad-07')
  return {
    actorId: /^(usthad|principal)-[a-zA-Z0-9_-]+$/.test(fallbackPrincipalId)
      ? fallbackPrincipalId
      : 'principal-1',
    actorName: (ACADEMY_PRINCIPAL.name || 'Principal').slice(0, 120),
  }
}

function resolvePortalActorForFirestore(fallbackId?: string): string {
  const session = getCurrentSessionIdentity()
  const candidate = session.actorId?.startsWith('usthad-')
    ? getCanonicalUsthadId(session.actorId)
    : session.actorId || ''
  if (/^(st[d]?|usthad|principal|manager)-[a-zA-Z0-9_-]+$/.test(candidate) && candidate.length <= 64) {
    return candidate
  }
  if (
    fallbackId &&
    /^(st[d]?|usthad|principal|manager)-[a-zA-Z0-9_-]+$/.test(fallbackId) &&
    fallbackId.length <= 64
  ) {
    return fallbackId
  }
  return resolveStaffOrManagerActorForFirestore().actorId
}

const RTDB_LIVE_CONFIG_PATH = 'campusChatMeta/__liveConfig'
const RTDB_PERIOD_ATTENDANCE_PATH = 'campusChatMeta/__periodAttendance'
let latestRemoteAcademyConfigCache: AcademyAdminConfig | null = null
let liveCampusRtdbSubscribed = false
let liveCampusRtdbHydrated = false
let liveCampusRtdbVisibilityHooked = false
let liveCampusConfigRestInFlight: Promise<boolean> | null = null
let lastLiveCampusConfigRestMs = 0
let periodAttendanceRtdbSubscribed = false
let periodAttendanceRtdbHydrated = false
let periodAttendanceRestInFlight: Promise<boolean> | null = null
let lastPeriodAttendanceRestMs = 0
let lastReconciledConfigDigest = ''

function compactConfigPayloadForFirestore(
  configId: CampusLiveConfigId,
  payload: Record<string, unknown>,
): Record<string, unknown> {
  const cleaned = stripUndefinedForFirestore(payload)
  if (configId !== 'academy_admin_config') return cleaned
  try {
    if (JSON.stringify(cleaned).length <= 820_000) return cleaned
    const cloned = JSON.parse(JSON.stringify(cleaned)) as AcademyAdminConfig
    if (cloned.editedStudents) {
      for (const edit of Object.values(cloned.editedStudents)) {
        if (edit && typeof edit.avatarUrl === 'string' && edit.avatarUrl.startsWith('data:image/')) {
          delete edit.avatarUrl
        }
      }
    }
    if (cloned.editedUsthads) {
      for (const edit of Object.values(cloned.editedUsthads)) {
        if (edit && typeof edit.avatarUrl === 'string' && edit.avatarUrl.startsWith('data:image/')) {
          delete edit.avatarUrl
        }
      }
    }
    return cloned as unknown as Record<string, unknown>
  } catch {
    return cleaned
  }
}

export interface CampusFirebaseSyncResult {
  synced: boolean
  rtdbOk: boolean
  firestoreOk: boolean
}

const PENDING_LIVE_CONFIG_SYNC_STORAGE_KEY = 'ics_pending_live_cfg_sync_v1'
let latestCampusConfigCloudSyncPromise: Promise<CampusFirebaseSyncResult> | null = null

function loadPendingLiveConfigSyncIds(): CampusLiveConfigId[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(PENDING_LIVE_CONFIG_SYNC_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (id): id is CampusLiveConfigId =>
        id === 'academy_admin_config' ||
        id === 'custom_notices' ||
        id === 'attendance_overrides' ||
        id === 'staff_meetings',
    )
  } catch {
    return []
  }
}

function savePendingLiveConfigSyncIds(ids: CampusLiveConfigId[]): void {
  if (typeof window === 'undefined') return
  try {
    if (ids.length === 0) {
      window.localStorage.removeItem(PENDING_LIVE_CONFIG_SYNC_STORAGE_KEY)
    } else {
      window.localStorage.setItem(PENDING_LIVE_CONFIG_SYNC_STORAGE_KEY, JSON.stringify(ids))
    }
  } catch {
    // Ignore storage errors
  }
}

function markPendingLiveConfigSync(configId: CampusLiveConfigId): void {
  const current = new Set<CampusLiveConfigId>(loadPendingLiveConfigSyncIds())
  current.add(configId)
  savePendingLiveConfigSyncIds(Array.from(current))
}

function clearPendingLiveConfigSync(configId: CampusLiveConfigId): void {
  const current = loadPendingLiveConfigSyncIds()
  if (!current.includes(configId)) return
  savePendingLiveConfigSyncIds(current.filter((id) => id !== configId))
}

export async function awaitLatestCampusConfigFirebaseSync(): Promise<CampusFirebaseSyncResult> {
  if (!latestCampusConfigCloudSyncPromise) {
    return { synced: true, rtdbOk: true, firestoreOk: true }
  }
  try {
    return await latestCampusConfigCloudSyncPromise
  } catch {
    return { synced: false, rtdbOk: false, firestoreOk: false }
  }
}

export async function flushPendingLiveConfigWritesToFirebase(): Promise<void> {
  if (typeof window === 'undefined' || isTestCloudSyncDisabled()) return
  const pending = loadPendingLiveConfigSyncIds()
  if (pending.length === 0) return

  for (const configId of pending) {
    if (configId === 'academy_admin_config') {
      const cfg = loadAcademyAdminConfig()
      if (cfg.updatedAtMs > 0) {
        await writeCampusLiveConfigToCloud(
          'academy_admin_config',
          cfg as unknown as Record<string, unknown>,
          cfg.updatedAtMs,
        )
      } else {
        clearPendingLiveConfigSync(configId)
      }
    } else if (configId === 'custom_notices') {
      const items = loadCustomNotices()
      await writeCampusLiveConfigToCloud(
        'custom_notices',
        { items: items.slice(0, 100) },
        Date.now(),
      )
    } else if (configId === 'attendance_overrides') {
      const overrides = loadAttendanceOverrides()
      await writeCampusLiveConfigToCloud(
        'attendance_overrides',
        { overrides },
        Date.now(),
      )
    } else if (configId === 'staff_meetings') {
      const meetings = loadStaffMeetings()
      await writeCampusLiveConfigToCloud(
        'staff_meetings',
        { meetings: meetings.slice(0, 200) },
        Date.now(),
      )
    }
  }
}

async function writeCampusLiveConfigToRtdb(
  configId: CampusLiveConfigId,
  payload: Record<string, unknown>,
  updatedAtMs: number,
): Promise<boolean> {
  if (typeof window === 'undefined' || isTestCloudSyncDisabled()) return false
  const safeUpdatedAtMs = Math.max(1, Math.floor(updatedAtMs || Date.now()))
  const actor = resolveStaffOrManagerActorForFirestore()
  try {
    const cleaned = stripUndefinedForFirestore(payload)
    const envelope = {
      id: configId,
      updatedAtMs: safeUpdatedAtMs,
      updatedByActorId: actor.actorId,
      updatedByName: actor.actorName,
      json: JSON.stringify(cleaned),
    }
    const path = `${RTDB_LIVE_CONFIG_PATH}/${sanitizeRtdbKey(configId)}`
    try {
      await rtdbSet(rtdbRef(rtdb, path), envelope)
      return true
    } catch {
      const restRes = await fetch(`${RTDB_DATABASE_URL}/${path}.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(envelope),
      })
      return Boolean(restRes?.ok)
    }
  } catch {
    return false
  }
}

async function writeCampusLiveConfigToCloud(
  configId: CampusLiveConfigId,
  payload: Record<string, unknown>,
  updatedAtMs: number,
): Promise<CampusFirebaseSyncResult> {
  if (typeof window === 'undefined' || isTestCloudSyncDisabled()) {
    return { synced: false, rtdbOk: false, firestoreOk: false }
  }
  const safeUpdatedAtMs = Math.max(1, Math.floor(updatedAtMs || Date.now()))
  localLiveConfigWriteMs[configId] = safeUpdatedAtMs
  try {
    window.localStorage.setItem(
      `${FS_LAST_APPLIED_CONFIG_MS_PREFIX}${configId}`,
      String(safeUpdatedAtMs),
    )
  } catch {
    // Ignore storage errors
  }
  if (configId === 'academy_admin_config') {
    latestRemoteAcademyConfigCache = payload as unknown as AcademyAdminConfig
  }

  const syncTask = (async (): Promise<CampusFirebaseSyncResult> => {
    const [rtdbRes, fsRes] = await Promise.allSettled([
      writeCampusLiveConfigToRtdb(configId, payload, safeUpdatedAtMs),
      writeCampusLiveConfigToFirestore(configId, payload, safeUpdatedAtMs),
    ])
    const rtdbOk = rtdbRes.status === 'fulfilled' && rtdbRes.value === true
    const firestoreOk = fsRes.status === 'fulfilled' && fsRes.value === true
    const synced = rtdbOk || firestoreOk
    if (synced) {
      clearPendingLiveConfigSync(configId)
    } else {
      markPendingLiveConfigSync(configId)
    }
    return { synced, rtdbOk, firestoreOk }
  })()

  if (configId === 'academy_admin_config') {
    latestCampusConfigCloudSyncPromise = syncTask
  }
  return syncTask
}

async function writeCampusLiveConfigToFirestore(
  configId: CampusLiveConfigId,
  payload: Record<string, unknown>,
  updatedAtMs: number,
): Promise<boolean> {
  if (typeof window === 'undefined' || isTestCloudSyncDisabled()) return false
  const safeUpdatedAtMs = Math.max(1, Math.floor(updatedAtMs || Date.now()))
  localLiveConfigWriteMs[configId] = safeUpdatedAtMs
  try {
    window.localStorage.setItem(
      `${FS_LAST_APPLIED_CONFIG_MS_PREFIX}${configId}`,
      String(safeUpdatedAtMs),
    )
  } catch {
    // Ignore storage errors
  }

  const actor = resolveStaffOrManagerActorForFirestore()
  const cleanedPayload = compactConfigPayloadForFirestore(configId, payload)
  const docRef = doc(db, 'campusLiveConfig', configId)
  const firestorePath = `campusLiveConfig/${configId}`

  const updateFields = {
    payload: cleanedPayload,
    updatedByActorId: actor.actorId,
    updatedByName: actor.actorName,
    updatedAtMs: safeUpdatedAtMs,
  }

  try {
    await updateDoc(docRef, updateFields)
    return true
  } catch {
    try {
      await setDoc(docRef, {
        id: configId,
        campusId: 'ics-academy',
        stateKind: configId,
        ...updateFields,
        createdAt: serverTimestamp(),
      })
      return true
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error)
      if (msg.includes('permission') || msg.includes('insufficient')) {
        try {
          handleFirestoreError(error, OperationType.WRITE, firestorePath)
        } catch {
          // Logged cleanly
        }
      }
      return false
    }
  }
}

async function writePeriodAttendanceToRtdb(
  sub: PeriodAttendanceSubmission,
  options?: { isDeleted?: boolean; deletedAtMs?: number },
): Promise<void> {
  if (typeof window === 'undefined' || isTestCloudSyncDisabled() || !sub || !sub.key) return
  const isDeleted = Boolean(options?.isDeleted)
  const updatedAtMs = Math.max(
    1,
    Math.floor(
      isDeleted
        ? options?.deletedAtMs || Date.now()
        : new Date(sub.lastEditedAt || sub.submittedAt || Date.now()).getTime() || Date.now(),
    ),
  )
  try {
    const rtdbKey = sanitizeRtdbKey(sub.key)
    const path = `${RTDB_PERIOD_ATTENDANCE_PATH}/${rtdbKey}`
    const envelope = {
      key: sub.key,
      isDeleted,
      deletedAtMs: isDeleted ? Math.max(0, Math.floor(options?.deletedAtMs || updatedAtMs)) : 0,
      updatedAtMs,
      json: JSON.stringify(stripUndefinedForFirestore(sub)),
    }
    try {
      await rtdbSet(rtdbRef(rtdb, path), envelope)
    } catch {
      await fetch(`${RTDB_DATABASE_URL}/${path}.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(envelope),
      })
    }
  } catch {
    // Ignore offline RTDB errors
  }
}

async function writePeriodAttendanceToCloud(
  sub: PeriodAttendanceSubmission,
  options?: { isDeleted?: boolean; deletedAtMs?: number },
): Promise<void> {
  if (typeof window === 'undefined' || isTestCloudSyncDisabled() || !sub || !sub.key) return
  await Promise.allSettled([
    writePeriodAttendanceToRtdb(sub, options),
    writePeriodAttendanceToFirestore(sub, options),
  ])
}

async function writePeriodAttendanceToFirestore(
  sub: PeriodAttendanceSubmission,
  options?: { isDeleted?: boolean; deletedAtMs?: number },
): Promise<void> {
  if (typeof window === 'undefined' || isTestCloudSyncDisabled() || !sub || !sub.key) return
  const docId = sanitizeFirestoreDocId(sub.key)
  const isDeleted = Boolean(options?.isDeleted)
  const updatedAtMs = Math.max(
    1,
    Math.floor(
      isDeleted
        ? options?.deletedAtMs || Date.now()
        : new Date(sub.lastEditedAt || sub.submittedAt || Date.now()).getTime() || Date.now(),
    ),
  )

  const sessionStatus: PeriodSessionStatus =
    sub.sessionStatus === 'not-held' || sub.sessionStatus === 'substituted'
      ? sub.sessionStatus
      : 'conducted'

  const baseFields: Record<string, unknown> = {
    date: String(sub.date || new Date().toISOString().slice(0, 10)).slice(0, 20),
    className: String(sub.className || 'BS 3').slice(0, 40),
    periodIndex: Math.max(1, Math.min(15, Math.floor(Number(sub.periodIndex) || 1))),
    periodLabel: String(sub.periodLabel || `Period ${sub.periodIndex || 1}`).slice(0, 40),
    periodTime: String(sub.periodTime || '').slice(0, 40),
    subject: String(sub.subject || '').slice(0, 200),
    teacher: String(sub.teacher || '').slice(0, 120),
    submittedByLeaderId: String(sub.submittedByLeaderId || 'ADM-001').slice(0, 64),
    submittedByName: String(sub.submittedByName || ACADEMY_PRINCIPAL.name).slice(0, 120),
    submittedAt: String(sub.submittedAt || new Date().toISOString()).slice(0, 40),
    records: stripUndefinedForFirestore(sub.records ?? {}),
    sessionStatus,
    updatedByActorId: resolvePortalActorForFirestore(sub.lastEditedById),
    isDeleted,
    updatedAtMs,
  }

  if (sub.submittedByRole) baseFields.submittedByRole = String(sub.submittedByRole).slice(0, 40)
  if (sub.lastEditedByName) baseFields.lastEditedByName = String(sub.lastEditedByName).slice(0, 120)
  if (sub.lastEditedByRole) baseFields.lastEditedByRole = String(sub.lastEditedByRole).slice(0, 40)
  if (sub.lastEditedById) baseFields.lastEditedById = String(sub.lastEditedById).slice(0, 64)
  if (sub.lastEditedAt) baseFields.lastEditedAt = String(sub.lastEditedAt).slice(0, 40)
  if (typeof sub.editCount === 'number' && sub.editCount >= 0) {
    baseFields.editCount = Math.min(1000, Math.floor(sub.editCount))
  }
  if (sub.reasons && Object.keys(sub.reasons).length > 0) {
    baseFields.reasons = stripUndefinedForFirestore(sub.reasons)
  }
  if (sub.notHeldReason) baseFields.notHeldReason = String(sub.notHeldReason).slice(0, 200)
  if (sub.markedNotHeldBy) baseFields.markedNotHeldBy = String(sub.markedNotHeldBy).slice(0, 120)
  if (sub.substituteUsthad) {
    baseFields.substituteUsthad = stripUndefinedForFirestore({
      usthadId: String(sub.substituteUsthad.usthadId || '').slice(0, 64),
      usthadName: String(sub.substituteUsthad.usthadName || '').slice(0, 120),
      assignedBy: String(sub.substituteUsthad.assignedBy || '').slice(0, 120),
      assignedAt: String(sub.substituteUsthad.assignedAt || '').slice(0, 40),
    })
  }
  if (isDeleted) {
    baseFields.deletedAtMs = Math.max(0, Math.floor(options?.deletedAtMs || updatedAtMs))
  }

  const docRef = doc(db, 'campusPeriodAttendance', docId)
  const firestorePath = `campusPeriodAttendance/${docId}`

  try {
    await updateDoc(docRef, baseFields)
  } catch {
    try {
      await setDoc(docRef, {
        id: docId,
        campusId: 'ics-academy',
        submissionKey: String(sub.key).slice(0, 128),
        ...baseFields,
        createdAt: serverTimestamp(),
      })
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error)
      if (msg.includes('permission') || msg.includes('insufficient')) {
        try {
          handleFirestoreError(error, OperationType.WRITE, firestorePath)
        } catch {
          // Logged cleanly
        }
      }
    }
  }
}

let liveCampusFirestoreSubscribed = false
let remoteConfigSnapshotReady = false
const latestRemoteConfigMs: Partial<Record<CampusLiveConfigId, number>> = {}
let remotePeriodSnapshotReady = false
const remotePeriodKeys = new Set<string>()
const remoteDeletedPeriodKeys = new Set<string>()
const backfilledPeriodKeys = new Set<string>()

function applyIncomingAcademyAdminConfig(
  incomingCfg: AcademyAdminConfig,
  remoteUpdatedAtMs: number,
  allowReconcilePush = true,
): void {
  if (typeof window === 'undefined' || !incomingCfg || typeof incomingCfg !== 'object') return
  const cfgUpdatedAtMs =
    typeof incomingCfg.updatedAtMs === 'number' && incomingCfg.updatedAtMs > 0
      ? incomingCfg.updatedAtMs
      : remoteUpdatedAtMs
  if (cfgUpdatedAtMs <= 0) return

  const stampedIncoming: AcademyAdminConfig = {
    ...incomingCfg,
    updatedAtMs: cfgUpdatedAtMs,
  }
  latestRemoteAcademyConfigCache = latestRemoteAcademyConfigCache
    ? mergeAcademyAdminConfigs(latestRemoteAcademyConfigCache, stampedIncoming)
    : stampedIncoming

  latestRemoteConfigMs.academy_admin_config = Math.max(
    latestRemoteConfigMs.academy_admin_config ?? 0,
    cfgUpdatedAtMs,
  )

  const localCfg = loadAcademyAdminConfig()
  const merged = mergeAcademyAdminConfigs(localCfg, stampedIncoming)
  const localJson = JSON.stringify(localCfg)
  const mergedJson = JSON.stringify(merged)
  const incomingJson = JSON.stringify(stampedIncoming)

  if (mergedJson !== localJson) {
    try {
      window.localStorage.setItem(ACADEMY_ADMIN_CONFIG_STORAGE_KEY, mergedJson)
      window.localStorage.setItem(
        `${FS_LAST_APPLIED_CONFIG_MS_PREFIX}academy_admin_config`,
        String(Math.max(remoteUpdatedAtMs, merged.updatedAtMs)),
      )
    } catch {
      // Ignore storage errors
    }
    applyAcademyAdminConfig(merged)
    window.dispatchEvent(new CustomEvent('ics-academy-config-updated'))
    window.dispatchEvent(new CustomEvent('ics-attendance-updated'))
    window.dispatchEvent(new CustomEvent('ics-period-attendance-updated'))
  }

  // If our local device held newer sections that were missing in remote (e.g. concurrent edits across devices),
  // publish the non-destructively merged state back once so every device converges.
  if (
    allowReconcilePush &&
    !isTestCloudSyncDisabled() &&
    localCfg.updatedAtMs > 0 &&
    mergedJson !== incomingJson &&
    mergedJson !== lastReconciledConfigDigest
  ) {
    const hasNewerLocalSection = Object.entries(merged.sectionUpdatedAtMs ?? {}).some(
      ([sec, ts]) => {
        const key = sec as AcademyConfigSectionKey
        const remoteSecTs = stampedIncoming.sectionUpdatedAtMs?.[key] ?? 0
        return typeof ts === 'number' && ts > remoteSecTs
      },
    )
    if (hasNewerLocalSection) {
      lastReconciledConfigDigest = mergedJson
      const bumped: AcademyAdminConfig = {
        ...merged,
        updatedAtMs: Math.max(Date.now(), merged.updatedAtMs + 1),
      }
      try {
        window.localStorage.setItem(ACADEMY_ADMIN_CONFIG_STORAGE_KEY, JSON.stringify(bumped))
      } catch {
        // Ignore storage errors
      }
      void writeCampusLiveConfigToCloud(
        'academy_admin_config',
        bumped as unknown as Record<string, unknown>,
        bumped.updatedAtMs,
      )
    }
  }
}

function applyIncomingLiveConfigPayload(
  kind: CampusLiveConfigId,
  payload: Record<string, unknown>,
  remoteUpdatedAtMs: number,
  allowReconcilePush = true,
): void {
  if (typeof window === 'undefined' || !payload || typeof payload !== 'object') return
  if (remoteUpdatedAtMs <= 0) return

  latestRemoteConfigMs[kind] = Math.max(latestRemoteConfigMs[kind] ?? 0, remoteUpdatedAtMs)
  if (localLiveConfigWriteMs[kind] === remoteUpdatedAtMs) return

  const lastAppliedKey = `${FS_LAST_APPLIED_CONFIG_MS_PREFIX}${kind}`
  const lastAppliedMs = Number(window.localStorage.getItem(lastAppliedKey) || '0')

  if (kind === 'academy_admin_config') {
    applyIncomingAcademyAdminConfig(
      payload as unknown as AcademyAdminConfig,
      remoteUpdatedAtMs,
      allowReconcilePush,
    )
  } else if (kind === 'custom_notices') {
    const items = payload.items
    if (Array.isArray(items) && remoteUpdatedAtMs > lastAppliedMs) {
      window.localStorage.setItem(CUSTOM_NOTICES_STORAGE_KEY, JSON.stringify(items.slice(0, 100)))
      window.localStorage.setItem(lastAppliedKey, String(remoteUpdatedAtMs))
      window.dispatchEvent(new CustomEvent('ics-notices-updated'))
      window.dispatchEvent(new CustomEvent('ics-attendance-updated'))
    }
  } else if (kind === 'attendance_overrides') {
    const overrides = payload.overrides
    if (overrides && typeof overrides === 'object' && remoteUpdatedAtMs > lastAppliedMs) {
      window.localStorage.setItem(ATTENDANCE_OVERRIDES_STORAGE_KEY, JSON.stringify(overrides))
      window.localStorage.setItem(lastAppliedKey, String(remoteUpdatedAtMs))
      window.dispatchEvent(new CustomEvent('ics-attendance-updated'))
    }
  } else if (kind === 'staff_meetings') {
    const meetings = payload.meetings
    if (Array.isArray(meetings) && remoteUpdatedAtMs > lastAppliedMs) {
      window.localStorage.setItem(STAFF_MEETINGS_STORAGE_KEY, JSON.stringify(meetings.slice(0, 200)))
      window.localStorage.setItem(lastAppliedKey, String(remoteUpdatedAtMs))
      window.dispatchEvent(new CustomEvent('ics-staff-meetings-updated'))
    }
  }
}

function applyRtdbLiveConfigSnapshot(
  rawMap: Record<
    string,
    { id?: string; updatedAtMs?: number; json?: string; payload?: Record<string, unknown> }
  > | null,
): void {
  if (typeof window === 'undefined' || !rawMap || typeof rawMap !== 'object') return
  liveCampusRtdbHydrated = true
  for (const [key, entry] of Object.entries(rawMap)) {
    if (!entry || typeof entry !== 'object') continue
    const kind = (entry.id || key) as CampusLiveConfigId
    if (
      kind !== 'academy_admin_config' &&
      kind !== 'custom_notices' &&
      kind !== 'attendance_overrides' &&
      kind !== 'staff_meetings'
    ) {
      continue
    }
    const ts = typeof entry.updatedAtMs === 'number' ? entry.updatedAtMs : 0
    if (ts <= 0) continue
    let parsedPayload: Record<string, unknown> | null = null
    if (typeof entry.json === 'string' && entry.json.trim()) {
      try {
        parsedPayload = JSON.parse(entry.json) as Record<string, unknown>
      } catch {
        parsedPayload = null
      }
    } else if (entry.payload && typeof entry.payload === 'object') {
      parsedPayload = entry.payload
    }
    if (parsedPayload) {
      applyIncomingLiveConfigPayload(kind, parsedPayload, ts, true)
    }
  }
  remoteConfigSnapshotReady = true
  maybeBackfillExistingLocalConfigToFirestore()
}

function applyRtdbPeriodAttendanceSnapshot(
  rawMap: Record<
    string,
    { key?: string; isDeleted?: boolean; deletedAtMs?: number; updatedAtMs?: number; json?: string }
  > | null,
): void {
  if (typeof window === 'undefined' || !rawMap || typeof rawMap !== 'object') return
  periodAttendanceRtdbHydrated = true
  try {
    const localSubs = loadPeriodAttendanceSubmissions()
    const mergedSubs: Record<string, PeriodAttendanceSubmission> = { ...localSubs }
    const localDeleted = loadDeletedPeriodKeys()
    const mergedDeleted: Record<string, number> = { ...localDeleted }

    let subsChanged = false
    let deletedChanged = false

    for (const entry of Object.values(rawMap)) {
      if (!entry || typeof entry !== 'object') continue
      const remoteUpdatedAtMs = typeof entry.updatedAtMs === 'number' ? entry.updatedAtMs : 0
      if (remoteUpdatedAtMs <= 0) continue

      let parsedSub: PeriodAttendanceSubmission | null = null
      if (typeof entry.json === 'string' && entry.json.trim()) {
        try {
          parsedSub = JSON.parse(entry.json) as PeriodAttendanceSubmission
        } catch {
          parsedSub = null
        }
      }
      const key = entry.key || parsedSub?.key
      if (!key) continue

      if (entry.isDeleted === true) {
        remoteDeletedPeriodKeys.add(key)
        const delTs =
          typeof entry.deletedAtMs === 'number' && entry.deletedAtMs > 0
            ? entry.deletedAtMs
            : remoteUpdatedAtMs
        if (!mergedDeleted[key] || delTs > mergedDeleted[key]) {
          mergedDeleted[key] = delTs
          deletedChanged = true
        }
        const existing = mergedSubs[key]
        if (existing) {
          const existingMs = new Date(existing.lastEditedAt || existing.submittedAt || 0).getTime()
          if (delTs >= existingMs) {
            delete mergedSubs[key]
            subsChanged = true
          }
        }
        continue
      }

      if (!parsedSub) continue
      remotePeriodKeys.add(key)
      const existingDelTs = mergedDeleted[key] || 0
      if (existingDelTs > remoteUpdatedAtMs) continue

      const existing = mergedSubs[key]
      const existingMs = existing
        ? new Date(existing.lastEditedAt || existing.submittedAt || 0).getTime()
        : 0
      if (
        !existing ||
        remoteUpdatedAtMs > existingMs ||
        (remoteUpdatedAtMs >= existingMs && !isPeriodSubmissionDataIdentical(existing, parsedSub))
      ) {
        mergedSubs[key] = parsedSub
        if (key in mergedDeleted && remoteUpdatedAtMs > mergedDeleted[key]) {
          delete mergedDeleted[key]
          deletedChanged = true
        }
        subsChanged = true
      }
    }

    if (deletedChanged) {
      saveDeletedPeriodKeys(mergedDeleted)
    }
    if (subsChanged) {
      window.localStorage.setItem(PERIOD_ATTENDANCE_STORAGE_KEY, JSON.stringify(mergedSubs))
      window.dispatchEvent(new CustomEvent('ics-period-attendance-updated'))
      window.dispatchEvent(new CustomEvent('ics-attendance-updated'))
    }
    remotePeriodSnapshotReady = true
    maybeBackfillExistingPeriodAttendanceToFirestore()
  } catch {
    // Ignore RTDB period snapshot errors
  }
}

export async function fetchLiveCampusConfigFromRtdbRest(force = false): Promise<boolean> {
  if (typeof window === 'undefined' || isTestCloudSyncDisabled()) return false
  const now = Date.now()
  if (!force && liveCampusRtdbHydrated && now - lastLiveCampusConfigRestMs < 60_000) return true
  if (liveCampusConfigRestInFlight) return liveCampusConfigRestInFlight
  lastLiveCampusConfigRestMs = now
  liveCampusConfigRestInFlight = (async () => {
    try {
      const res = await fetch(`${RTDB_DATABASE_URL}/${RTDB_LIVE_CONFIG_PATH}.json`, {
        method: 'GET',
        cache: 'no-store',
      })
      if (!res.ok) return false
      const data = (await res.json()) as Record<
        string,
        { id?: string; updatedAtMs?: number; json?: string; payload?: Record<string, unknown> }
      > | null
      if (data && typeof data === 'object') {
        applyRtdbLiveConfigSnapshot(data)
        return true
      }
      return false
    } catch {
      return false
    } finally {
      liveCampusConfigRestInFlight = null
    }
  })()
  return liveCampusConfigRestInFlight
}

export async function fetchPeriodAttendanceFromRtdbRest(force = false): Promise<boolean> {
  if (typeof window === 'undefined' || isTestCloudSyncDisabled()) return false
  const now = Date.now()
  if (!force && periodAttendanceRtdbHydrated && now - lastPeriodAttendanceRestMs < 60_000) return true
  if (periodAttendanceRestInFlight) return periodAttendanceRestInFlight
  lastPeriodAttendanceRestMs = now
  periodAttendanceRestInFlight = (async () => {
    try {
      const res = await fetch(`${RTDB_DATABASE_URL}/${RTDB_PERIOD_ATTENDANCE_PATH}.json`, {
        method: 'GET',
        cache: 'no-store',
      })
      if (!res.ok) return false
      const data = (await res.json()) as Record<
        string,
        { key?: string; isDeleted?: boolean; deletedAtMs?: number; updatedAtMs?: number; json?: string }
      > | null
      if (data && typeof data === 'object') {
        applyRtdbPeriodAttendanceSnapshot(data)
        return true
      }
      return false
    } catch {
      return false
    } finally {
      periodAttendanceRestInFlight = null
    }
  })()
  return periodAttendanceRestInFlight
}

/**
 * Real-time Firebase RTDB sync (<200ms, immune to Firestore daily read quotas) for:
 * - Timetables, Active Semester, Students, Usthads, Leaders, Governance, Passwords, Login IDs
 * - Custom Notices & Holidays, Monthly Attendance Overrides, Staff Meetings
 * - Daily Period Attendance Submissions, Substitutions, Not Held statuses & Resets
 */
export function ensureLiveCampusRtdbSync(): void {
  if (typeof window === 'undefined' || isTestCloudSyncDisabled()) return

  void flushPendingLiveConfigWritesToFirebase()

  if (!liveCampusRtdbVisibilityHooked) {
    liveCampusRtdbVisibilityHooked = true
    const rehydrateOnResume = () => {
      if (document.visibilityState === 'visible') {
        void flushPendingLiveConfigWritesToFirebase()
        if (!liveCampusRtdbSubscribed || !liveCampusRtdbHydrated) {
          void fetchLiveCampusConfigFromRtdbRest()
        }
        if (!periodAttendanceRtdbSubscribed || !periodAttendanceRtdbHydrated) {
          void fetchPeriodAttendanceFromRtdbRest()
        }
      }
    }
    window.addEventListener('online', () => {
      void flushPendingLiveConfigWritesToFirebase()
      if (!liveCampusRtdbSubscribed || !liveCampusRtdbHydrated) {
        void fetchLiveCampusConfigFromRtdbRest(true)
      }
      if (!periodAttendanceRtdbSubscribed || !periodAttendanceRtdbHydrated) {
        void fetchPeriodAttendanceFromRtdbRest(true)
      }
    })
    document.addEventListener('visibilitychange', rehydrateOnResume)
  }

  if (!liveCampusRtdbSubscribed) {
    liveCampusRtdbSubscribed = true
    try {
      onValue(
        rtdbRef(rtdb, RTDB_LIVE_CONFIG_PATH),
        (snapshot) => {
          const val = snapshot.val() as Record<
            string,
            { id?: string; updatedAtMs?: number; json?: string; payload?: Record<string, unknown> }
          > | null
          applyRtdbLiveConfigSnapshot(val)
        },
        () => {
          liveCampusRtdbSubscribed = false
          void fetchLiveCampusConfigFromRtdbRest(true)
        },
      )
      if (!liveCampusRtdbHydrated) {
        window.setTimeout(() => {
          if (!liveCampusRtdbHydrated) {
            void fetchLiveCampusConfigFromRtdbRest()
          }
        }, 3500)
      }
    } catch {
      liveCampusRtdbSubscribed = false
      void fetchLiveCampusConfigFromRtdbRest(true)
    }
  }

  if (!periodAttendanceRtdbSubscribed) {
    periodAttendanceRtdbSubscribed = true
    try {
      onValue(
        rtdbRef(rtdb, RTDB_PERIOD_ATTENDANCE_PATH),
        (snapshot) => {
          const val = snapshot.val() as Record<
            string,
            {
              key?: string
              isDeleted?: boolean
              deletedAtMs?: number
              updatedAtMs?: number
              json?: string
            }
          > | null
          applyRtdbPeriodAttendanceSnapshot(val)
        },
        () => {
          periodAttendanceRtdbSubscribed = false
          void fetchPeriodAttendanceFromRtdbRest(true)
        },
      )
      if (!periodAttendanceRtdbHydrated) {
        window.setTimeout(() => {
          if (!periodAttendanceRtdbHydrated) {
            void fetchPeriodAttendanceFromRtdbRest()
          }
        }, 3500)
      }
    } catch {
      periodAttendanceRtdbSubscribed = false
      void fetchPeriodAttendanceFromRtdbRest(true)
    }
  }
}

function maybeBackfillExistingLocalConfigToFirestore(): void {
  if (typeof window === 'undefined' || !remoteConfigSnapshotReady || isTestCloudSyncDisabled()) return
  try {
    const session = getCurrentSessionIdentity()
    if (!session.isPrincipal && !session.isStaff && session.role !== 'institution') return

    // 1. Backfill previously saved Principal academy_admin_config non-destructively (merged with remote)
    const rawLocalCfg = window.localStorage.getItem(ACADEMY_ADMIN_CONFIG_STORAGE_KEY)
    if (rawLocalCfg) {
      const localCfg = loadAcademyAdminConfig()
      const localTs = typeof localCfg.updatedAtMs === 'number' ? localCfg.updatedAtMs : 0
      const remoteTs = latestRemoteConfigMs.academy_admin_config ?? 0
      if (
        localTs > 0 &&
        localTs > remoteTs &&
        localLiveConfigWriteMs.academy_admin_config !== localTs
      ) {
        const safeMerged = latestRemoteAcademyConfigCache
          ? mergeAcademyAdminConfigs(latestRemoteAcademyConfigCache, localCfg)
          : localCfg
        void writeCampusLiveConfigToCloud(
          'academy_admin_config',
          safeMerged as unknown as Record<string, unknown>,
          Math.max(localTs, safeMerged.updatedAtMs),
        )
      }
    }

    // 2. Backfill previously saved custom notices & official holidays if cloud has none yet
    if (!latestRemoteConfigMs.custom_notices && !localLiveConfigWriteMs.custom_notices) {
      const localNotices = loadCustomNotices()
      if (localNotices.length > 0) {
        void writeCampusLiveConfigToCloud(
          'custom_notices',
          { items: localNotices.slice(0, 100) },
          Date.now(),
        )
      }
    }

    // 3. Backfill previously saved monthly attendance overrides if cloud has none yet
    if (!latestRemoteConfigMs.attendance_overrides && !localLiveConfigWriteMs.attendance_overrides) {
      const localOverrides = loadAttendanceOverrides()
      if (Object.keys(localOverrides).length > 0) {
        void writeCampusLiveConfigToCloud(
          'attendance_overrides',
          { overrides: localOverrides },
          Date.now(),
        )
      }
    }

    // 4. Backfill previously saved staff meetings if cloud has none yet
    if (!latestRemoteConfigMs.staff_meetings && !localLiveConfigWriteMs.staff_meetings) {
      const localMeetings = loadStaffMeetings()
      if (localMeetings.length > 0) {
        void writeCampusLiveConfigToCloud(
          'staff_meetings',
          { meetings: localMeetings.slice(0, 200) },
          Date.now(),
        )
      }
    }
  } catch {
    // Ignore local storage / backfill errors
  }
}

function maybeBackfillExistingPeriodAttendanceToFirestore(): void {
  if (typeof window === 'undefined' || !remotePeriodSnapshotReady || isTestCloudSyncDisabled()) return
  try {
    const session = getCurrentSessionIdentity()
    if (!session.isPrincipal && !session.isStaff && session.role !== 'class-leader') return
    const localSubs = loadPeriodAttendanceSubmissions()
    for (const [key, sub] of Object.entries(localSubs)) {
      if (
        !remotePeriodKeys.has(key) &&
        !remoteDeletedPeriodKeys.has(key) &&
        !backfilledPeriodKeys.has(key)
      ) {
        backfilledPeriodKeys.add(key)
        void writePeriodAttendanceToCloud(sub)
      }
    }
  } catch {
    // Ignore period backfill errors
  }
}

/**
 * Uploads any previously saved localStorage campus edits safely to RTDB + Firestore
 * when Principal, Usthad, Manager, or Class Leader opens their dashboard.
 */
export function syncExistingLocalCampusDataToFirestore(): void {
  if (typeof window === 'undefined') return
  ensureLiveCampusRtdbSync()
  ensureLiveCampusFirestoreSync()
  maybeBackfillExistingLocalConfigToFirestore()
  maybeBackfillExistingPeriodAttendanceToFirestore()
}

/**
 * Real-time RTDB + Firestore sync (<200ms) across every Student, Class Leader, Usthad, Principal, and Manager device:
 * 1. Live Config: Timetables, Active Semester, Student/Usthad/Leader Rosters, Announcements & Holidays,
 *    Monthly Attendance Overrides, Staff Meetings, and Manager Governance.
 * 2. Period Attendance: Daily Period-by-Period Attendance, Substitutions, Not Held status, and resets.
 */
export function ensureLiveCampusFirestoreSync(): void {
  if (typeof window === 'undefined') return
  ensureLiveCampusRtdbSync()
  if (liveCampusFirestoreSubscribed) return
  liveCampusFirestoreSubscribed = true

  // 1. Live campus config listener (4 documents total: academy_admin_config, custom_notices, attendance_overrides, staff_meetings)
  try {
    const liveConfigQuery = query(
      collection(db, 'campusLiveConfig'),
      where('campusId', '==', 'ics-academy'),
    )
    onSnapshot(
      liveConfigQuery,
      (snapshot) => {
        snapshot.forEach((docSnap) => {
          try {
            const raw = docSnap.data() as {
              id?: string
              stateKind?: CampusLiveConfigId
              payload?: Record<string, unknown>
              updatedAtMs?: number
            }
            if (!raw || !raw.payload || typeof raw.payload !== 'object') return
            const kind = (raw.stateKind || raw.id || docSnap.id) as CampusLiveConfigId
            const remoteUpdatedAtMs = typeof raw.updatedAtMs === 'number' ? raw.updatedAtMs : 0
            if (remoteUpdatedAtMs <= 0) return

            applyIncomingLiveConfigPayload(kind, raw.payload, remoteUpdatedAtMs, true)
          } catch {
            // Ignore malformed doc
          }
        })

        remoteConfigSnapshotReady = true
        maybeBackfillExistingLocalConfigToFirestore()
      },
      (error) => {
        const msg = error instanceof Error ? error.message : String(error)
        if (msg.includes('permission') || msg.includes('insufficient')) {
          try {
            handleFirestoreError(error, OperationType.LIST, 'campusLiveConfig')
          } catch {
            // Logged cleanly
          }
        }
      },
    )
  } catch {
    // Ignore listener attach error
  }

  // 2. Live daily period attendance listener
  try {
    const periodAttQuery = query(
      collection(db, 'campusPeriodAttendance'),
      where('updatedAtMs', '>', 0),
      orderBy('updatedAtMs', 'desc'),
      limit(250),
    )
    onSnapshot(
      periodAttQuery,
      (snapshot) => {
        try {
          if (!snapshot.empty) {
            const localSubs = loadPeriodAttendanceSubmissions()
            const mergedSubs: Record<string, PeriodAttendanceSubmission> = { ...localSubs }
            const localDeleted = loadDeletedPeriodKeys()
            const mergedDeleted: Record<string, number> = { ...localDeleted }

            let subsChanged = false
            let deletedChanged = false

            snapshot.forEach((docSnap) => {
              const raw = docSnap.data() as Record<string, unknown>
              if (!raw || typeof raw.submissionKey !== 'string') return
              const key = raw.submissionKey
              const remoteUpdatedAtMs = typeof raw.updatedAtMs === 'number' ? raw.updatedAtMs : 0
              if (remoteUpdatedAtMs <= 0) return

              if (raw.isDeleted === true) {
                remoteDeletedPeriodKeys.add(key)
                const delTs =
                  typeof raw.deletedAtMs === 'number' && raw.deletedAtMs > 0
                    ? raw.deletedAtMs
                    : remoteUpdatedAtMs
                if (!mergedDeleted[key] || delTs > mergedDeleted[key]) {
                  mergedDeleted[key] = delTs
                  deletedChanged = true
                }
                const existing = mergedSubs[key]
                if (existing) {
                  const existingMs = new Date(
                    existing.lastEditedAt || existing.submittedAt || 0,
                  ).getTime()
                  if (delTs >= existingMs) {
                    delete mergedSubs[key]
                    subsChanged = true
                  }
                }
                return
              }

              remotePeriodKeys.add(key)
              const existingDelTs = mergedDeleted[key] || 0
              if (existingDelTs > remoteUpdatedAtMs) {
                return
              }

              const existing = mergedSubs[key]
              const existingMs = existing
                ? new Date(existing.lastEditedAt || existing.submittedAt || 0).getTime()
                : 0

              const incomingSub: PeriodAttendanceSubmission = {
                key,
                date: String(raw.date || ''),
                className: String(raw.className || ''),
                periodIndex: Number(raw.periodIndex) || 1,
                periodLabel: String(raw.periodLabel || ''),
                periodTime: String(raw.periodTime || ''),
                subject: String(raw.subject || ''),
                teacher: String(raw.teacher || ''),
                submittedByLeaderId: String(raw.submittedByLeaderId || ''),
                submittedByName: String(raw.submittedByName || ''),
                submittedByRole:
                  raw.submittedByRole === 'Class Leader' ||
                  raw.submittedByRole === 'Class Usthad' ||
                  raw.submittedByRole === 'Principal'
                    ? raw.submittedByRole
                    : undefined,
                submittedAt: String(raw.submittedAt || new Date(remoteUpdatedAtMs).toISOString()),
                lastEditedByName:
                  typeof raw.lastEditedByName === 'string' ? raw.lastEditedByName : undefined,
                lastEditedByRole:
                  raw.lastEditedByRole === 'Class Leader' ||
                  raw.lastEditedByRole === 'Class Usthad' ||
                  raw.lastEditedByRole === 'Principal'
                    ? raw.lastEditedByRole
                    : undefined,
                lastEditedById:
                  typeof raw.lastEditedById === 'string' ? raw.lastEditedById : undefined,
                lastEditedAt: typeof raw.lastEditedAt === 'string' ? raw.lastEditedAt : undefined,
                editCount: typeof raw.editCount === 'number' ? raw.editCount : undefined,
                records:
                  raw.records && typeof raw.records === 'object'
                    ? (raw.records as Record<string, PeriodAttendanceStatus>)
                    : {},
                reasons:
                  raw.reasons && typeof raw.reasons === 'object'
                    ? (raw.reasons as Record<string, string>)
                    : undefined,
                sessionStatus:
                  raw.sessionStatus === 'not-held' || raw.sessionStatus === 'substituted'
                    ? raw.sessionStatus
                    : 'conducted',
                notHeldReason:
                  typeof raw.notHeldReason === 'string' ? raw.notHeldReason : undefined,
                markedNotHeldBy:
                  typeof raw.markedNotHeldBy === 'string' ? raw.markedNotHeldBy : undefined,
                substituteUsthad:
                  raw.substituteUsthad && typeof raw.substituteUsthad === 'object'
                    ? (raw.substituteUsthad as SubstituteUsthadAssignment)
                    : undefined,
              }

              if (
                !existing ||
                remoteUpdatedAtMs > existingMs ||
                (remoteUpdatedAtMs >= existingMs && !isPeriodSubmissionDataIdentical(existing, incomingSub))
              ) {
                mergedSubs[key] = incomingSub
                if (key in mergedDeleted && remoteUpdatedAtMs > mergedDeleted[key]) {
                  delete mergedDeleted[key]
                  deletedChanged = true
                }
                subsChanged = true
              }
            })

            if (deletedChanged) {
              saveDeletedPeriodKeys(mergedDeleted)
            }
            if (subsChanged) {
              window.localStorage.setItem(
                PERIOD_ATTENDANCE_STORAGE_KEY,
                JSON.stringify(mergedSubs),
              )
              window.dispatchEvent(new CustomEvent('ics-period-attendance-updated'))
              window.dispatchEvent(new CustomEvent('ics-attendance-updated'))
            }
          }

          remotePeriodSnapshotReady = true
          maybeBackfillExistingPeriodAttendanceToFirestore()
        } catch {
          // Ignore snapshot merge errors
        }
      },
      (error) => {
        const msg = error instanceof Error ? error.message : String(error)
        if (msg.includes('permission') || msg.includes('insufficient')) {
          try {
            handleFirestoreError(error, OperationType.LIST, 'campusPeriodAttendance')
          } catch {
            // Logged cleanly
          }
        }
      },
    )
  } catch {
    // Ignore listener attach error
  }
}

/**
 * Real-time Firestore listener (<200ms) across ais-dev, ais-pre, vercel.app, Android APK, and iOS PWA:
 * 1. Ensures live campus config & period attendance listeners are active.
 * 2. Receives incoming campusNotifications immediately and triggers popup + phone notification sound.
 */
export function subscribeRealtimeCampusNotificationsAndDelivery(
  overrideStudentId?: string,
  overrideClassName?: string,
): () => void {
  if (typeof window === 'undefined') return () => {}

  ensureLiveCampusFirestoreSync()

  const unsubscribes: Array<() => void> = []

  try {
    const notifQuery = query(
      collection(db, 'campusNotifications'),
      where('createdAtMs', '>', 0),
      orderBy('createdAtMs', 'desc'),
      limit(10),
    )

    const unsubNotif = onSnapshot(
      notifQuery,
      (snapshot) => {
        try {
          const session = getCurrentSessionIdentity()
          const localNotifs = loadCampusNotifications()
          const byId = new Map<string, CampusNotification>()
          for (const n of localNotifs) {
            if (n && n.id) byId.set(n.id, n)
          }

          let addedNewToStore = false
          const incomingNotifs: CampusNotification[] = []
          snapshot.forEach((docSnap) => {
            const raw = docSnap.data() as Record<string, unknown>
            if (!raw || typeof raw.id !== 'string' || typeof raw.title !== 'string') return
            const itemCategory = typeof raw.category === 'string' ? raw.category : undefined
            const item: CampusNotification = {
              id: raw.id,
              type: (raw.type as CampusNotificationType) || 'notice',
              title: String(raw.title),
              message: String(raw.message || ''),
              category: itemCategory,
              targetClass: typeof raw.targetClass === 'string' ? raw.targetClass : undefined,
              targetClasses: Array.isArray(raw.targetClasses)
                ? raw.targetClasses.map(String)
                : undefined,
              targetStudentId:
                typeof raw.targetStudentId === 'string' ? raw.targetStudentId : undefined,
              targetRecipientId:
                typeof raw.targetRecipientId === 'string' ? raw.targetRecipientId : undefined,
              targetRecipientIds:
                itemCategory === 'student-leave-principal-only'
                  ? getStudentLeavePrincipalOnlyRecipientIds(
                      typeof raw.actorId === 'string' ? raw.actorId : undefined,
                    )
                  : itemCategory === 'student-leave-exec-only'
                    ? getStudentLeaveExecutiveRecipientIds(
                        typeof raw.actorId === 'string' ? raw.actorId : undefined,
                      )
                    : undefined,
              targetPrincipalAndManagerOnly:
                itemCategory === 'usthad-leave-private' ? true : undefined,
              targetStaffOnly:
                typeof raw.targetStaffOnly === 'boolean' ? raw.targetStaffOnly : undefined,
              actorId: typeof raw.actorId === 'string' ? raw.actorId : undefined,
              actorName: typeof raw.actorName === 'string' ? raw.actorName : undefined,
              href: typeof raw.href === 'string' ? raw.href : '#notices',
              createdAt:
                typeof raw.createdAtMs === 'number'
                  ? new Date(raw.createdAtMs).toISOString()
                  : new Date().toISOString(),
              createdAtMs: typeof raw.createdAtMs === 'number' ? raw.createdAtMs : Date.now(),
            }
            incomingNotifs.push(item)
            if (!byId.has(item.id)) {
              byId.set(item.id, item)
              addedNewToStore = true
            }
          })

          const combined = Array.from(byId.values())
            .sort((a, b) => b.createdAtMs - a.createdAtMs)
            .slice(0, 80)

          if (addedNewToStore) {
            window.localStorage.setItem(
              CAMPUS_NOTIFICATIONS_STORAGE_KEY,
              JSON.stringify(combined),
            )
            window.dispatchEvent(new CustomEvent('ics-notices-updated'))
          }

          const effectiveActorId = overrideStudentId || session.actorId
          if ((session.hasDeviceIdentity || overrideStudentId) && effectiveActorId) {
            const deliveredSet = loadDeliveredNotifIdsForActor(effectiveActorId)
            const nowMs = Date.now()
            // Only pop a live foreground OS alert for real-time arrivals (<= 90s old)
            // so notifications received while the app was closed never re-fire as "Now" on app open.
            const maxAgeMs = 90 * 1000
            let modified = false
            const toFire: CampusNotification[] = []

            for (const n of incomingNotifs.sort((a, b) => a.createdAtMs - b.createdAtMs)) {
              if (deliveredSet.has(n.id)) continue
              if (
                nowMs - (n.createdAtMs || 0) > maxAgeMs ||
                shouldSuppressAsClosedAppNotificationOnAndroid(n.createdAtMs)
              ) {
                deliveredSet.add(n.id)
                modified = true
                continue
              }
              if (isNotificationVisibleForStudent(n, overrideStudentId, overrideClassName)) {
                deliveredSet.add(n.id)
                modified = true
                toFire.push(n)
              }
            }

            if (modified) {
              saveDeliveredNotifIdsForActor(effectiveActorId, deliveredSet)
            }

            const newestRelevant = toFire[toFire.length - 1]
            if (newestRelevant) {
              window.dispatchEvent(
                new CustomEvent('ics-campus-notification', {
                  detail: newestRelevant,
                }),
              )
              markNativeAndroidNotificationSeen(newestRelevant.id)
            }
          }
        } catch {
          // Ignore snapshot merge errors
        }
      },
      (error) => {
        const msg = error instanceof Error ? error.message : String(error)
        if (msg.includes('permission') || msg.includes('insufficient')) {
          try {
            handleFirestoreError(error, OperationType.LIST, 'campusNotifications')
          } catch {
            // Logged cleanly
          }
        }
      },
    )
    unsubscribes.push(unsubNotif)
  } catch {
    // Ignore listener attach errors
  }

  // Note: Chat notifications are already pushed via campusNotifications + /api/campus/sync Web Push,
  // and live chat messages are subscribed inside CampusMessenger only when chat is open — avoiding
  // an 80-doc duplicate campusChatMessages Firestore read on every page boot.

  return () => {
    for (const unsub of unsubscribes) {
      try {
        unsub()
      } catch {
        // Ignore cleanup errors
      }
    }
  }
}

// ── Cross-device Student Leave Register sync (localStorage + Firebase RTDB) ──
export const LEAVE_RECORDS_UPDATED_EVENT = 'ics-leave-records-updated'
const RTDB_STUDENT_LEAVES_PATH = 'campusChatMeta/__studentLeaves'

export type StudentLeaveRecordLite = {
  id: string
  recordType?: 'application' | 'return'
  type?: 'leave' | 'return'
  dateString?: string
  timeString?: string
  date?: string
  time?: string
  reason?: string
  details?: string
  recordedById?: string
  recordedByName?: string
  recordedByRole?: string
  createdAtMs?: number
  createdAt?: number
  [key: string]: unknown
}

let studentLeavesRtdbSyncStarted = false
let studentLeavesHydratedFromCloud = false
let studentLeavesRestFetchInFlight: Promise<boolean> | null = null
let lastStudentLeavesRestFetchMs = 0
let latestRemoteStudentLeavesRaw: Record<
  string,
  { studentId?: string; updatedAtMs?: number; entries?: unknown }
> | null = null
let studentLeavesVisibilityHooked = false

function normalizeRtdbEntriesList(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw.filter((item) => item && typeof item === 'object')
  if (raw && typeof raw === 'object') {
    return Object.values(raw as Record<string, unknown>).filter(
      (item) => item && typeof item === 'object',
    )
  }
  return []
}

function applyStudentLeavesSnapshotToLocal(
  raw: Record<string, { studentId?: string; updatedAtMs?: number; entries?: unknown }> | null,
): boolean {
  if (typeof window === 'undefined' || !raw || typeof raw !== 'object') return false
  ensureCleanLaunchStorage()
  latestRemoteStudentLeavesRaw = raw
  studentLeavesHydratedFromCloud = true
  let anyChanged = false
  for (const [key, payload] of Object.entries(raw)) {
    if (!payload || typeof payload !== 'object') continue
    const safeId = sanitizeLeaveStudentId(payload.studentId || key)
    if (!safeId) continue
    const remoteEntries = normalizeRtdbEntriesList(payload.entries)
    const storageKey = `ics_leave_records_v2_${safeId}`
    const serialized = JSON.stringify(remoteEntries)
    try {
      const prev = window.localStorage.getItem(storageKey)
      if (prev !== serialized) {
        window.localStorage.setItem(storageKey, serialized)
        anyChanged = true
      }
    } catch {
      // Ignore storage errors
    }
  }
  if (anyChanged) {
    window.dispatchEvent(new CustomEvent(LEAVE_RECORDS_UPDATED_EVENT))
  }
  return anyChanged
}

export async function fetchStudentLeavesFromRtdbRest(force = false): Promise<boolean> {
  if (typeof window === 'undefined') return false
  const now = Date.now()
  if (!force && studentLeavesHydratedFromCloud && now - lastStudentLeavesRestFetchMs < 60_000) {
    if (latestRemoteStudentLeavesRaw) {
      applyStudentLeavesSnapshotToLocal(latestRemoteStudentLeavesRaw)
    }
    return true
  }
  if (studentLeavesRestFetchInFlight) return studentLeavesRestFetchInFlight
  lastStudentLeavesRestFetchMs = now
  studentLeavesRestFetchInFlight = (async () => {
    try {
      const res = await fetch(`${RTDB_DATABASE_URL}/${RTDB_STUDENT_LEAVES_PATH}.json`, {
        method: 'GET',
        cache: 'no-store',
      })
      if (!res.ok) return false
      const data = (await res.json()) as Record<
        string,
        { studentId?: string; updatedAtMs?: number; entries?: unknown }
      > | null
      if (data && typeof data === 'object') {
        applyStudentLeavesSnapshotToLocal(data)
        return true
      }
      return false
    } catch {
      return false
    } finally {
      studentLeavesRestFetchInFlight = null
    }
  })()
  return studentLeavesRestFetchInFlight
}

export function sanitizeLeaveStudentId(studentId: string): string {
  return String(studentId || '').replace(/[^a-zA-Z0-9_-]/g, '')
}

export function loadStudentLeaveRecordsLocal<T = StudentLeaveRecordLite>(studentId: string): T[] {
  if (typeof window === 'undefined') return []
  const safeId = sanitizeLeaveStudentId(studentId)
  if (!safeId) return []
  try {
    const raw = window.localStorage.getItem(`ics_leave_records_v2_${safeId}`)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as T[]) : []
  } catch {
    return []
  }
}

export function saveStudentLeaveRecordsLocalAndSync(
  studentId: string,
  entries: unknown[],
): void {
  if (typeof window === 'undefined') return
  ensureCleanLaunchStorage()
  const safeId = sanitizeLeaveStudentId(studentId)
  if (!safeId) return
  const list = Array.isArray(entries) ? entries.slice(0, 50) : []
  try {
    window.localStorage.setItem(`ics_leave_records_v2_${safeId}`, JSON.stringify(list))
  } catch {
    // Ignore storage quota errors
  }
  window.dispatchEvent(
    new CustomEvent(LEAVE_RECORDS_UPDATED_EVENT, { detail: { studentId: safeId } }),
  )

  if (isTestCloudSyncDisabled()) return
  try {
    const cleanEntries = JSON.parse(JSON.stringify(list))
    const payload = {
      studentId: safeId,
      updatedAtMs: Date.now(),
      entries: cleanEntries,
    }
    const rtdbKey = sanitizeRtdbKey(safeId)
    void rtdbSet(rtdbRef(rtdb, `${RTDB_STUDENT_LEAVES_PATH}/${rtdbKey}`), payload).catch(() =>
      fetch(`${RTDB_DATABASE_URL}/${RTDB_STUDENT_LEAVES_PATH}/${encodeURIComponent(rtdbKey)}.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }).catch(() => {}),
    )
  } catch {
    // Ignore RTDB write errors when offline
  }
}

export function ensureStudentLeavesRtdbSync(): void {
  if (typeof window === 'undefined') return
  ensureCleanLaunchStorage()

  // Re-apply cached cloud snapshot immediately in case storage was cleared or component mounted after boot
  if (latestRemoteStudentLeavesRaw) {
    applyStudentLeavesSnapshotToLocal(latestRemoteStudentLeavesRaw)
  }

  if (!studentLeavesVisibilityHooked) {
    studentLeavesVisibilityHooked = true
    const rehydrateOnResume = () => {
      if (document.visibilityState === 'visible') {
        if (!studentLeavesRtdbSyncStarted || !studentLeavesHydratedFromCloud) {
          void fetchStudentLeavesFromRtdbRest()
        }
      }
    }
    window.addEventListener('online', () => {
      if (!studentLeavesRtdbSyncStarted || !studentLeavesHydratedFromCloud) {
        void fetchStudentLeavesFromRtdbRest(true)
      }
    })
    document.addEventListener('visibilitychange', rehydrateOnResume)
  }

  if (studentLeavesRtdbSyncStarted) return
  studentLeavesRtdbSyncStarted = true
  try {
    onValue(
      rtdbRef(rtdb, RTDB_STUDENT_LEAVES_PATH),
      (snapshot) => {
        const raw = snapshot.val() as Record<
          string,
          { studentId?: string; updatedAtMs?: number; entries?: unknown }
        > | null
        applyStudentLeavesSnapshotToLocal(raw)
      },
      () => {
        studentLeavesRtdbSyncStarted = false
        void fetchStudentLeavesFromRtdbRest(true)
      },
    )
    if (!studentLeavesHydratedFromCloud) {
      window.setTimeout(() => {
        if (!studentLeavesHydratedFromCloud) {
          void fetchStudentLeavesFromRtdbRest()
        }
      }, 3500)
    }
  } catch {
    studentLeavesRtdbSyncStarted = false
    void fetchStudentLeavesFromRtdbRest(true)
  }
}

export function loadActiveOnLeaveStudentsForClass(
  className: string,
  targetDateIso?: string,
): Record<
  string,
  {
    reason: string
    sinceDate: string
    sinceTime: string
    createdAtMs?: number
    recordedByName?: string
  }
> {
  const result: Record<
    string,
    {
      reason: string
      sinceDate: string
      sinceTime: string
      createdAtMs?: number
      recordedByName?: string
    }
  > = {}
  if (typeof window === 'undefined' || !className) return result
  const targetNorm = normalizeClassName(className)
  const roster = students.filter((s) => normalizeClassName(s.className) === targetNorm)
  for (const stu of roster) {
    const entries = loadStudentLeaveRecordsLocal<StudentLeaveRecordLite>(stu.id)
    if (entries.length === 0) continue
    const sorted = [...entries].sort(
      (a, b) =>
        (Number(b.createdAtMs ?? b.createdAt ?? 0) || 0) -
        (Number(a.createdAtMs ?? a.createdAt ?? 0) || 0),
    )
    const latest = sorted[0]
    if (!latest) continue
    const isCurrentlyOnLeave =
      latest.recordType === 'application' ||
      (!latest.recordType && latest.type === 'leave')
    if (!isCurrentlyOnLeave) continue

    const rawDate = String(latest.dateString ?? latest.date ?? '').trim()
    let leaveDateIso = ''
    if (/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
      leaveDateIso = rawDate
    } else if (rawDate) {
      const parsed = parseHolidayDateString(rawDate)
      if (parsed) {
        leaveDateIso = formatDateKey(parsed.year, parsed.month, parsed.day)
      }
    }

    // If checking a historical date strictly before the current leave began, do not mark On Leave for that earlier date
    if (targetDateIso && leaveDateIso && targetDateIso < leaveDateIso) {
      continue
    }

    const cleanReason = getCleanLeaveReason(
      typeof latest.reason === 'string' ? latest.reason : '',
    )
    const actorMeta = extractLeaveActorMeta(latest)

    result[stu.id] = {
      reason: cleanReason || 'On Leave',
      sinceDate: rawDate || leaveDateIso,
      sinceTime: String(latest.timeString ?? latest.time ?? ''),
      createdAtMs: Number(latest.createdAtMs ?? latest.createdAt ?? 0) || 0,
      recordedByName: actorMeta?.displayLabel || undefined,
    }
  }
  const notices = loadCustomNotices()
  const holidayCheck = isClassOnOfficialHolidayNowOrDate(targetNorm, targetDateIso, notices)
  if (holidayCheck.isHoliday) {
    for (const stu of roster) {
      if (!result[stu.id]) {
        result[stu.id] = {
          reason: holidayCheck.title || 'Official Holiday',
          sinceDate:
            holidayCheck.sinceDate ||
            targetDateIso ||
            formatDateKey(new Date().getFullYear(), new Date().getMonth() + 1, new Date().getDate()),
          sinceTime: holidayCheck.sinceTime || 'Official Notice',
          createdAtMs: 0,
        }
      }
    }
  }
  return result
}

/**
 * Computes a numeric timestamp (ms) for an active leave record based on its
 * departure date & time (falling back to createdAtMs). Used to sort all
 * "On Leave" lists strictly newest-departed first (earliest departed last).
 */
export function getActiveLeaveSortTimestampMs(
  input?: {
    dateString?: string
    timeString?: string
    sinceDate?: string
    sinceTime?: string
    createdAtMs?: number
  } | null,
): number {
  if (!input) return 0
  const dateStr = String(input.dateString ?? input.sinceDate ?? '').trim()
  const timeStr = String(input.timeString ?? input.sinceTime ?? '').trim()
  const parsedMs = parseLeaveDateTimeToMs(dateStr, timeStr)
  if (typeof parsedMs === 'number' && Number.isFinite(parsedMs) && parsedMs > 0) {
    return parsedMs
  }
  const created = Number(input.createdAtMs ?? 0)
  return Number.isFinite(created) && created > 0 ? created : 0
}

export const LEAVE_OTHER_OPTION = 'Other' as const

export const USTHAD_LEAVE_REASONS = [
  'Weekly Leave',
  'Medical / Hospital Visit',
  'Home Visit / Family Need',
  'Official Duty / Academic Program',
  'Personal / Emergency',
] as const

export interface UsthadLeaveEntry {
  id: string
  usthadId: string
  usthadName: string
  staffId: string
  recordType: 'application' | 'return'
  dateString: string
  timeString: string
  reason: string
  details: string
  recordedById?: string
  recordedByName?: string
  recordedByRole?: string
  createdAtMs: number
}

export interface ActiveUsthadLeaveInfo {
  usthadId: string
  usthadName: string
  staffId: string
  reason: string
  details: string
  sinceDate: string
  sinceTime: string
  recordedById?: string
  recordedByName?: string
  recordedByRole?: string
  createdAtMs?: number
  isHolidayAuto?: boolean
  entry: UsthadLeaveEntry
}

export const USTHAD_LEAVE_RECORDS_UPDATED_EVENT = 'ics-usthad-leave-records-updated'
const RTDB_USTHAD_LEAVES_PATH = 'campusChatMeta/__usthadLeaves'
let usthadLeavesRtdbSyncStarted = false
let usthadLeavesBackfillCompleted = false

function getUsthadLeaveStorageKey(usthadId: string): string {
  const canonical = getCanonicalUsthadId(usthadId)
  return `ics_usthad_leave_records_v1_${sanitizeLeaveStudentId(canonical)}`
}

export function loadUsthadLeaveRecordsLocal(usthadId: string): UsthadLeaveEntry[] {
  if (typeof window === 'undefined' || !usthadId) return []
  try {
    const raw = window.localStorage.getItem(getUsthadLeaveStorageKey(usthadId))
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return (parsed as UsthadLeaveEntry[]).sort(
      (a, b) => (Number(b.createdAtMs) || 0) - (Number(a.createdAtMs) || 0),
    )
  } catch {
    return []
  }
}

export function loadAllUsthadLeaveRecordsLocal(): UsthadLeaveEntry[] {
  if (typeof window === 'undefined') return []
  const seenIds = new Set<string>()
  const all: UsthadLeaveEntry[] = []
  for (const u of OFFICIAL_CLASS_USTHADS) {
    const cid = getCanonicalUsthadId(u.id)
    if (seenIds.has(cid)) continue
    seenIds.add(cid)
    all.push(...loadUsthadLeaveRecordsLocal(cid))
  }
  return all.sort((a, b) => (Number(b.createdAtMs) || 0) - (Number(a.createdAtMs) || 0))
}

let usthadLeavesHydratedFromCloud = false
let usthadLeavesRestFetchInFlight: Promise<boolean> | null = null
let lastUsthadLeavesRestFetchMs = 0
let latestRemoteUsthadLeavesRaw: Record<
  string,
  { usthadId?: string; updatedAtMs?: number; entries?: unknown }
> | null = null
let usthadLeavesVisibilityHooked = false

function backfillLocalOnlyUsthadLeavesToCloud(
  raw: Record<string, { usthadId?: string; updatedAtMs?: number; entries?: unknown }> | null,
): void {
  if (typeof window === 'undefined' || usthadLeavesBackfillCompleted || isTestCloudSyncDisabled()) {
    return
  }
  usthadLeavesBackfillCompleted = true
  const remoteCanonicalKeys = new Set<string>()
  if (raw && typeof raw === 'object') {
    for (const [key, payload] of Object.entries(raw)) {
      if (!payload || typeof payload !== 'object') continue
      const canonical = getCanonicalUsthadId(payload.usthadId || key)
      if (canonical) remoteCanonicalKeys.add(canonical)
    }
  }
  const checked = new Set<string>()
  const candidateIds: string[] = OFFICIAL_CLASS_USTHADS.map((u) => getCanonicalUsthadId(u.id))
  try {
    const prefix = 'ics_usthad_leave_records_v1_'
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i)
      if (k && k.startsWith(prefix)) {
        const rawId = k.slice(prefix.length)
        if (rawId) candidateIds.push(getCanonicalUsthadId(rawId))
      }
    }
  } catch {
    // Ignore localStorage enumeration errors
  }
  for (const cid of candidateIds) {
    if (!cid || checked.has(cid)) continue
    checked.add(cid)
    if (remoteCanonicalKeys.has(cid)) continue
    const localEntries = loadUsthadLeaveRecordsLocal(cid)
    if (localEntries.length > 0) {
      saveUsthadLeaveRecordsLocalAndSync(cid, localEntries)
    }
  }
}

function applyUsthadLeavesSnapshotToLocal(
  raw: Record<string, { usthadId?: string; updatedAtMs?: number; entries?: unknown }> | null,
): boolean {
  if (typeof window === 'undefined') return false
  ensureCleanLaunchStorage()
  usthadLeavesHydratedFromCloud = true
  if (!raw || typeof raw !== 'object') {
    backfillLocalOnlyUsthadLeavesToCloud(null)
    return false
  }
  latestRemoteUsthadLeavesRaw = raw
  let anyChanged = false
  for (const [key, payload] of Object.entries(raw)) {
    if (!payload || typeof payload !== 'object') continue
    const canonical = getCanonicalUsthadId(payload.usthadId || key)
    if (!canonical) continue
    const remoteEntries = normalizeRtdbEntriesList(payload.entries)
    const storageKey = getUsthadLeaveStorageKey(canonical)
    const serialized = JSON.stringify(remoteEntries)
    try {
      const prev = window.localStorage.getItem(storageKey)
      if (prev !== serialized) {
        window.localStorage.setItem(storageKey, serialized)
        anyChanged = true
      }
    } catch {
      // Ignore storage errors
    }
  }
  backfillLocalOnlyUsthadLeavesToCloud(raw)
  if (anyChanged) {
    window.dispatchEvent(new CustomEvent(USTHAD_LEAVE_RECORDS_UPDATED_EVENT))
  }
  return anyChanged
}

export async function fetchUsthadLeavesFromRtdbRest(force = false): Promise<boolean> {
  if (typeof window === 'undefined') return false
  const now = Date.now()
  if (!force && usthadLeavesHydratedFromCloud && now - lastUsthadLeavesRestFetchMs < 60_000) {
    if (latestRemoteUsthadLeavesRaw) {
      applyUsthadLeavesSnapshotToLocal(latestRemoteUsthadLeavesRaw)
    }
    return true
  }
  if (usthadLeavesRestFetchInFlight) return usthadLeavesRestFetchInFlight
  lastUsthadLeavesRestFetchMs = now
  usthadLeavesRestFetchInFlight = (async () => {
    try {
      const res = await fetch(`${RTDB_DATABASE_URL}/${RTDB_USTHAD_LEAVES_PATH}.json`, {
        method: 'GET',
        cache: 'no-store',
      })
      if (!res.ok) return false
      const data = (await res.json()) as Record<
        string,
        { usthadId?: string; updatedAtMs?: number; entries?: unknown }
      > | null
      applyUsthadLeavesSnapshotToLocal(data && typeof data === 'object' ? data : null)
      return true
    } catch {
      return false
    } finally {
      usthadLeavesRestFetchInFlight = null
    }
  })()
  return usthadLeavesRestFetchInFlight
}

export function saveUsthadLeaveRecordsLocalAndSync(
  usthadId: string,
  list: UsthadLeaveEntry[],
): void {
  if (typeof window === 'undefined' || !usthadId) return
  ensureCleanLaunchStorage()
  const canonical = getCanonicalUsthadId(usthadId)
  const safeKey = sanitizeLeaveStudentId(canonical)
  const sorted = [...list].sort(
    (a, b) => (Number(b.createdAtMs) || 0) - (Number(a.createdAtMs) || 0),
  )
  try {
    window.localStorage.setItem(getUsthadLeaveStorageKey(canonical), JSON.stringify(sorted))
  } catch {
    // Ignore storage quota errors
  }
  window.dispatchEvent(
    new CustomEvent(USTHAD_LEAVE_RECORDS_UPDATED_EVENT, { detail: { usthadId: canonical } }),
  )

  if (isTestCloudSyncDisabled()) return
  try {
    const cleanEntries = JSON.parse(JSON.stringify(sorted))
    const payload = {
      usthadId: canonical,
      updatedAtMs: Date.now(),
      entries: cleanEntries,
    }
    const rtdbKey = sanitizeRtdbKey(safeKey)
    void rtdbSet(rtdbRef(rtdb, `${RTDB_USTHAD_LEAVES_PATH}/${rtdbKey}`), payload).catch(() =>
      fetch(`${RTDB_DATABASE_URL}/${RTDB_USTHAD_LEAVES_PATH}/${encodeURIComponent(rtdbKey)}.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }).catch(() => {}),
    )
  } catch {
    // Ignore RTDB write errors when offline
  }
}

export function ensureUsthadLeavesRtdbSync(): void {
  if (typeof window === 'undefined') return
  ensureCleanLaunchStorage()

  if (latestRemoteUsthadLeavesRaw) {
    applyUsthadLeavesSnapshotToLocal(latestRemoteUsthadLeavesRaw)
  }

  if (!usthadLeavesVisibilityHooked) {
    usthadLeavesVisibilityHooked = true
    const rehydrateOnResume = () => {
      if (document.visibilityState === 'visible') {
        if (!usthadLeavesRtdbSyncStarted || !usthadLeavesHydratedFromCloud) {
          void fetchUsthadLeavesFromRtdbRest()
        }
      }
    }
    window.addEventListener('online', () => {
      if (!usthadLeavesRtdbSyncStarted || !usthadLeavesHydratedFromCloud) {
        void fetchUsthadLeavesFromRtdbRest(true)
      }
    })
    document.addEventListener('visibilitychange', rehydrateOnResume)
  }

  if (usthadLeavesRtdbSyncStarted) return
  usthadLeavesRtdbSyncStarted = true
  try {
    onValue(
      rtdbRef(rtdb, RTDB_USTHAD_LEAVES_PATH),
      (snapshot) => {
        const raw = snapshot.val() as Record<
          string,
          { usthadId?: string; updatedAtMs?: number; entries?: unknown }
        > | null
        applyUsthadLeavesSnapshotToLocal(raw)
      },
      () => {
        usthadLeavesRtdbSyncStarted = false
        void fetchUsthadLeavesFromRtdbRest(true)
      },
    )
    if (!usthadLeavesHydratedFromCloud) {
      window.setTimeout(() => {
        if (!usthadLeavesHydratedFromCloud) {
          void fetchUsthadLeavesFromRtdbRest()
        }
      }, 3500)
    }
  } catch {
    usthadLeavesRtdbSyncStarted = false
    void fetchUsthadLeavesFromRtdbRest(true)
  }
}

export const MIN_LEAVE_RETURN_COOLDOWN_MS = 60 * 60 * 1000 // 1 hour

const LEAVE_MONTH_NAMES_SHORT = [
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

export function parseLeaveDateTimeToMs(
  dateString: string,
  timeString: string,
  fallbackMs: number = Date.now(),
): number {
  const cleanDate = String(dateString || '').trim()
  const cleanTime = String(timeString || '').trim()
  let year = Number.NaN
  let monthIdx = -1
  let day = Number.NaN

  if (/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
    const [y, m, d] = cleanDate.split('-').map((n) => Number.parseInt(n, 10))
    year = y
    monthIdx = m - 1
    day = d
  } else {
    const parts = cleanDate.replace(/,/g, ' ').split(/\s+/).filter(Boolean)
    if (parts.length >= 3) {
      const firstNum = Number.parseInt(parts[0], 10)
      if (!Number.isNaN(firstNum)) {
        day = firstNum
        monthIdx = LEAVE_MONTH_NAMES_SHORT.findIndex(
          (m) => m.toLowerCase() === parts[1].slice(0, 3).toLowerCase(),
        )
        year = Number.parseInt(parts[2], 10)
      } else {
        monthIdx = LEAVE_MONTH_NAMES_SHORT.findIndex(
          (m) => m.toLowerCase() === parts[0].slice(0, 3).toLowerCase(),
        )
        day = Number.parseInt(parts[1], 10)
        year = Number.parseInt(parts[2], 10)
      }
    }
  }

  if (Number.isNaN(year) || monthIdx < 0 || Number.isNaN(day)) {
    return fallbackMs
  }

  let hour = 0
  let minute = 0
  const time12Match = cleanTime.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i)
  const time24Match = cleanTime.match(/^(\d{1,2}):(\d{2})$/)
  if (time12Match) {
    hour = Number.parseInt(time12Match[1], 10)
    minute = Number.parseInt(time12Match[2], 10)
    const mer = time12Match[3].toUpperCase()
    if (mer === 'PM' && hour < 12) hour += 12
    if (mer === 'AM' && hour === 12) hour = 0
  } else if (time24Match) {
    hour = Number.parseInt(time24Match[1], 10)
    minute = Number.parseInt(time24Match[2], 10)
  } else {
    const fb = new Date(fallbackMs)
    hour = fb.getHours()
    minute = fb.getMinutes()
  }

  return new Date(year, monthIdx, day, hour, minute, 0, 0).getTime()
}

export function isLeaveDateTimeInFuture(
  dateString: string,
  timeString: string,
  nowMs: number = Date.now(),
): boolean {
  const chosenMs = parseLeaveDateTimeToMs(dateString, timeString, nowMs)
  // Allow 60s clock drift buffer for "current minute"
  return chosenMs > nowMs + 60_000
}

export function getLeaveReturnCooldownStatus(
  departureEntry:
    | { dateString?: string; timeString?: string; createdAtMs?: number }
    | null
    | undefined,
  returnMs: number = Date.now(),
): {
  canReturn: boolean
  blocked: boolean
  remainingMinutes: number
  unlockAtMs: number
  unlockTimeLabel: string
  unlockAtFormatted: string
} {
  if (!departureEntry) {
    return {
      canReturn: true,
      blocked: false,
      remainingMinutes: 0,
      unlockAtMs: returnMs,
      unlockTimeLabel: '',
      unlockAtFormatted: '',
    }
  }
  const parsedDepMs =
    departureEntry.dateString && departureEntry.timeString
      ? parseLeaveDateTimeToMs(
          departureEntry.dateString,
          departureEntry.timeString,
          departureEntry.createdAtMs || Date.now(),
        )
      : departureEntry.createdAtMs || Date.now()
  // Use the effective departure timestamp (capped at createdAtMs if backdated or equal)
  const effectiveDepMs = Math.min(parsedDepMs, departureEntry.createdAtMs || parsedDepMs)
  const unlockAtMs = effectiveDepMs + MIN_LEAVE_RETURN_COOLDOWN_MS
  const diffMs = unlockAtMs - returnMs
  if (diffMs <= 0) {
    return {
      canReturn: true,
      blocked: false,
      remainingMinutes: 0,
      unlockAtMs,
      unlockTimeLabel: '',
      unlockAtFormatted: '',
    }
  }
  const remainingMinutes = Math.max(1, Math.ceil(diffMs / 60_000))
  const unlockDate = new Date(unlockAtMs)
  const h24 = unlockDate.getHours()
  const mer = h24 >= 12 ? 'PM' : 'AM'
  const h12 = h24 % 12 || 12
  const unlockTimeLabel = `${String(h12).padStart(2, '0')}:${String(unlockDate.getMinutes()).padStart(2, '0')} ${mer}`
  return {
    canReturn: false,
    blocked: true,
    remainingMinutes,
    unlockAtMs,
    unlockTimeLabel,
    unlockAtFormatted: unlockTimeLabel,
  }
}

export function isClassOnOfficialHolidayNowOrDate(
  className: string,
  targetDateIso?: string,
  noticesList?: Notice[],
  nowMs: number = Date.now(),
): {
  isHoliday: boolean
  title: string
  sinceDate: string
  sinceTime: string
  returnLabel: string
  scheduleLabel: string
  notice: Notice | null
} {
  const notices = noticesList ?? loadCustomNotices()
  const normClass = normalizeClassName(className)
  const istNow = new Date(nowMs + IST_OFFSET_MS)
  const todayIso = formatDateKey(
    istNow.getUTCFullYear(),
    istNow.getUTCMonth() + 1,
    istNow.getUTCDate(),
  )
  const effectiveDate = targetDateIso || todayIso
  const isLiveNowQuery = !targetDateIso || effectiveDate === todayIso

  if (isLiveNowQuery) {
    const closure = getActiveAcademyClosure(notices, normClass, nowMs)
    if (closure.isClosed) {
      const sinceDate = closure.primaryNotice?.holidayMeta?.departureDate || effectiveDate
      const sinceTime = closure.primaryNotice?.holidayMeta?.departureTime || 'Official Notice'
      const returnLabel = closure.returnLabel || closure.primaryNotice?.holidayMeta?.returnDate || ''
      const scheduleLabel = returnLabel ? `${sinceDate} → ${returnLabel}` : sinceDate
      return {
        isHoliday: true,
        title: closure.primaryNotice?.title || 'Official Holiday',
        sinceDate,
        sinceTime,
        returnLabel,
        scheduleLabel,
        notice: closure.primaryNotice,
      }
    }
  }

  const dayStatus = getAttendanceDayHolidayStatus(effectiveDate, normClass, notices)
  if (
    dayStatus.isHoliday &&
    dayStatus.kind !== 'friday' &&
    dayStatus.deductionScope !== 'working-days'
  ) {
    const matchedMeta = dayStatus.notice?.holidayMeta
    // For live "now" status checks, any notice that defines a Departure->Return time window MUST
    // strictly follow [departureMs, returnMs] via getActiveAcademyClosure (never bleed outside hours).
    const hasExactTimeWindow = Boolean(matchedMeta && parseOfficialHolidayWindow(matchedMeta))
    const clearedByRollCall = Boolean(matchedMeta?.returnRollCalls?.[normClass]?.recordedAtMs)
    if (!(isLiveNowQuery && (hasExactTimeWindow || clearedByRollCall))) {
      const sinceDate = matchedMeta?.departureDate || effectiveDate
      const sinceTime = matchedMeta?.departureTime || 'Official Notice'
      const returnLabel = matchedMeta?.returnDate || ''
      return {
        isHoliday: true,
        title: dayStatus.title || 'Official Holiday',
        sinceDate,
        sinceTime,
        returnLabel,
        scheduleLabel: dayStatus.scheduleLabel || (returnLabel ? `${sinceDate} → ${returnLabel}` : sinceDate),
        notice: dayStatus.notice,
      }
    }
  }

  return {
    isHoliday: false,
    title: '',
    sinceDate: '',
    sinceTime: '',
    returnLabel: '',
    scheduleLabel: '',
    notice: null,
  }
}

function getUsthadTeachingClassesSet(usthad: ClassUsthad): Set<string> {
  const teachingClassesSet = new Set<string>()
  const scheduledSlots = getUsthadScheduledPeriodsAcrossClasses(usthad, getActiveSemester())
  for (const s of scheduledSlots) {
    if (s.className) teachingClassesSet.add(normalizeClassName(s.className))
  }
  for (const assigned of getAssignedClassesForUsthad(usthad)) {
    if (assigned) teachingClassesSet.add(normalizeClassName(assigned))
  }
  if (teachingClassesSet.size === 0 && usthad.className) {
    teachingClassesSet.add(normalizeClassName(usthad.className))
  }
  return teachingClassesSet
}

/**
 * Inspects whether an Usthad is covered by an active Open-Days Official Holiday.
 * Strictly obeys [departureMs, returnMs] (same as students) and clears immediately once
 * Principal, Swadr, or Staff Secretary submits Usthad Return Roll-Call on the notice.
 */
export function getUsthadOfficialHolidayStatus(
  usthad: ClassUsthad,
  targetDateIso?: string,
  noticesList?: Notice[],
  nowMs: number = Date.now(),
): {
  isOnHolidayLeave: boolean
  holidayTitle: string
  sinceDate: string
  sinceTime: string
  closedClasses: string[]
  openClasses: string[]
  notice: Notice | null
} {
  const notices = noticesList ?? loadCustomNotices()
  const istNow = new Date(nowMs + IST_OFFSET_MS)
  const todayIso = formatDateKey(
    istNow.getUTCFullYear(),
    istNow.getUTCMonth() + 1,
    istNow.getUTCDate(),
  )
  const effectiveDate = targetDateIso || todayIso
  const isLiveNowQuery = !targetDateIso || effectiveDate === todayIso

  const teachingClassesSet = getUsthadTeachingClassesSet(usthad)
  const closedClasses: string[] = []
  const openClasses: string[] = []
  let firstHolidayTitle = ''
  let firstSinceDate = ''
  let firstSinceTime = ''
  let firstNotice: Notice | null = null

  if (isLiveNowQuery) {
    const activeUsthadNotices = notices.filter((nt) => {
      if (!nt.holidayMeta?.isOfficialHoliday) return false
      if (resolveHolidayDeductionScope(nt.holidayMeta) !== 'open-days') return false
      if (nt.holidayMeta.usthadReturnRollCall?.recordedAtMs) return false
      const win = parseOfficialHolidayWindow(nt.holidayMeta)
      if (!win) return false
      return nowMs >= win.departureMs && nowMs <= win.returnMs
    })

    for (const cls of teachingClassesSet) {
      const matchedNotice = activeUsthadNotices.find((nt) => isNoticeVisibleForClass(nt, cls)) ?? null
      if (matchedNotice) {
        closedClasses.push(cls)
        if (!firstHolidayTitle) {
          firstHolidayTitle = matchedNotice.title || 'Official Holiday'
          firstSinceDate = matchedNotice.holidayMeta?.departureDate || effectiveDate
          firstSinceTime = matchedNotice.holidayMeta?.departureTime || 'Official Notice'
          firstNotice = matchedNotice
        }
      } else {
        openClasses.push(cls)
      }
    }
  } else {
    for (const cls of teachingClassesSet) {
      const dayStatus = getAttendanceDayHolidayStatus(effectiveDate, cls, notices)
      const matchedMeta = dayStatus.notice?.holidayMeta
      const hasExactWindow = Boolean(matchedMeta && parseOfficialHolidayWindow(matchedMeta))
      const clearedByUsthadRollCall = Boolean(matchedMeta?.usthadReturnRollCall?.recordedAtMs)
      if (
        dayStatus.isHoliday &&
        dayStatus.kind !== 'friday' &&
        dayStatus.deductionScope !== 'working-days' &&
        !clearedByUsthadRollCall &&
        (!hasExactWindow ||
          effectiveDate === parseOfficialHolidayWindow(matchedMeta!)?.departureDayKey ||
          effectiveDate === parseOfficialHolidayWindow(matchedMeta!)?.returnDayKey ||
          getFullClosedDateKeysForNotice(matchedMeta).includes(effectiveDate))
      ) {
        closedClasses.push(cls)
        if (!firstHolidayTitle) {
          firstHolidayTitle = dayStatus.title || 'Official Holiday'
          firstSinceDate = matchedMeta?.departureDate || effectiveDate
          firstSinceTime = matchedMeta?.departureTime || 'Official Notice'
          firstNotice = dayStatus.notice
        }
      } else {
        openClasses.push(cls)
      }
    }
  }

  const isOnHolidayLeave = closedClasses.length > 0 && openClasses.length === 0

  return {
    isOnHolidayLeave,
    holidayTitle: firstHolidayTitle || 'Official Holiday',
    sinceDate: firstSinceDate || effectiveDate,
    sinceTime: firstSinceTime || 'Official Notice',
    closedClasses,
    openClasses,
    notice: firstNotice,
  }
}

export function formatDurationCompact(totalMinutes: number): string {
  const safeMins = Math.max(0, Math.round(totalMinutes))
  const days = Math.floor(safeMins / (24 * 60))
  const hours = Math.floor((safeMins % (24 * 60)) / 60)
  const mins = safeMins % 60
  if (days > 0) {
    return hours > 0 ? `${days}d ${hours}h` : `${days}d`
  }
  if (hours > 0) {
    return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`
  }
  return `${mins}m`
}

export interface UsthadTimeStats {
  usthadId: string
  leaveMinutes: number
  inCampusMinutes: number
  leaveCount: number
  isCurrentlyOnLeave: boolean
  formattedLeaveDuration: string
  formattedInCampusDuration: string
  inCampusLabel: string
  leaveLabel: string
  inCampusPercent: number
  leavePercent: number
  monthLabel: string
}

export function computeUsthadTimeStats(
  usthadId: string,
  nowMs: number = Date.now(),
): UsthadTimeStats {
  const canonical = getCanonicalUsthadId(usthadId)
  const entries = loadUsthadLeaveRecordsLocal(canonical)
  const nowDate = new Date(nowMs)
  const monthStartMs = new Date(nowDate.getFullYear(), nowDate.getMonth(), 1, 0, 0, 0, 0).getTime()
  const totalElapsedMonthMs = Math.max(60_000, nowMs - monthStartMs)

  // Sort oldest -> newest to pair departure & return intervals cleanly
  const chronological = [...entries].sort((a, b) => {
    const aMs = parseLeaveDateTimeToMs(a.dateString, a.timeString, a.createdAtMs || 0)
    const bMs = parseLeaveDateTimeToMs(b.dateString, b.timeString, b.createdAtMs || 0)
    return aMs - bMs
  })

  let leaveMsInMonth = 0
  let leaveCount = 0
  let openDepartureMs: number | null = null

  for (const entry of chronological) {
    const entryMs = parseLeaveDateTimeToMs(
      entry.dateString,
      entry.timeString,
      entry.createdAtMs || nowMs,
    )
    if (entry.recordType === 'application') {
      leaveCount += 1
      if (openDepartureMs === null) {
        openDepartureMs = entryMs
      }
    } else if (entry.recordType === 'return' && openDepartureMs !== null) {
      const start = Math.max(openDepartureMs, monthStartMs)
      const end = Math.min(Math.max(entryMs, openDepartureMs), nowMs)
      if (end > start) {
        leaveMsInMonth += end - start
      }
      openDepartureMs = null
    }
  }

  const isCurrentlyOnLeave = openDepartureMs !== null
  if (openDepartureMs !== null) {
    const start = Math.max(openDepartureMs, monthStartMs)
    const end = Math.max(nowMs, start)
    leaveMsInMonth += end - start
  }

  const clampedLeaveMs = Math.min(leaveMsInMonth, totalElapsedMonthMs)
  const inCampusMs = Math.max(0, totalElapsedMonthMs - clampedLeaveMs)
  const leaveMinutes = Math.round(clampedLeaveMs / 60_000)
  const inCampusMinutes = Math.round(inCampusMs / 60_000)
  const inCampusPercent =
    totalElapsedMonthMs > 0
      ? Math.round((inCampusMs / totalElapsedMonthMs) * 1000) / 10
      : 100
  const leavePercent = Math.max(0, Math.round((100 - inCampusPercent) * 10) / 10)
  const formattedLeaveDuration = formatDurationCompact(leaveMinutes)
  const formattedInCampusDuration = formatDurationCompact(inCampusMinutes)
  const monthLabel = nowDate.toLocaleDateString('en-US', { month: 'short' })

  return {
    usthadId: canonical,
    leaveMinutes,
    inCampusMinutes,
    leaveCount,
    isCurrentlyOnLeave,
    formattedLeaveDuration,
    formattedInCampusDuration,
    inCampusLabel: formattedInCampusDuration,
    leaveLabel: formattedLeaveDuration,
    inCampusPercent,
    leavePercent,
    monthLabel,
  }
}

export function formatNotificationElapsedTime(
  createdAtMs: number,
  nowMs: number = Date.now(),
): string {
  if (!Number.isFinite(createdAtMs) || createdAtMs <= 0) return ''
  const diffMs = Math.max(0, nowMs - createdAtMs)
  const totalMins = Math.floor(diffMs / 60_000)
  if (totalMins < 1) return 'Just now'

  const created = new Date(createdAtMs)
  const now = new Date(nowMs)
  const isSameDay =
    created.getFullYear() === now.getFullYear() &&
    created.getMonth() === now.getMonth() &&
    created.getDate() === now.getDate()

  const h24 = created.getHours()
  const mer = h24 >= 12 ? 'PM' : 'AM'
  const h12 = h24 % 12 || 12
  const timeStr = `${String(h12).padStart(2, '0')}:${String(created.getMinutes()).padStart(2, '0')} ${mer}`

  if (totalMins < 60) {
    return `${totalMins}min ago`
  }
  if (isSameDay) {
    const hrs = Math.floor(totalMins / 60)
    const mins = totalMins % 60
    return mins > 0 ? `${hrs}hr ${mins}min ago` : `${hrs}hr ago`
  }

  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
  const isYesterday =
    created.getFullYear() === yesterday.getFullYear() &&
    created.getMonth() === yesterday.getMonth() &&
    created.getDate() === yesterday.getDate()
  if (isYesterday) {
    return `Yesterday · ${timeStr}`
  }

  const mon = LEAVE_MONTH_NAMES_SHORT[created.getMonth()] ?? 'Jan'
  const dd = String(created.getDate()).padStart(2, '0')
  return `${dd} ${mon} · ${timeStr}`
}

export function loadActiveOnLeaveUsthads(
  targetDateIso?: string,
  noticesList?: Notice[],
  nowMs: number = Date.now(),
): Record<string, ActiveUsthadLeaveInfo> {
  const result: Record<string, ActiveUsthadLeaveInfo> = {}
  if (typeof window === 'undefined') return result
  const notices = noticesList ?? loadCustomNotices()
  const seen = new Set<string>()
  for (const u of OFFICIAL_CLASS_USTHADS) {
    const cid = getCanonicalUsthadId(u.id)
    if (seen.has(cid)) continue
    seen.add(cid)

    const entries = loadUsthadLeaveRecordsLocal(cid)
    const latest = entries[0]
    if (latest && latest.recordType === 'application') {
      const rawDate = String(latest.dateString ?? '').trim()
      let leaveDateIso = ''
      if (/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
        leaveDateIso = rawDate
      } else if (rawDate) {
        const parsed = parseHolidayDateString(rawDate)
        if (parsed) {
          leaveDateIso = formatDateKey(parsed.year, parsed.month, parsed.day)
        }
      }

      if (!targetDateIso || !leaveDateIso || targetDateIso >= leaveDateIso) {
        const actorMeta = extractLeaveActorMeta(latest)
        const cleanReason = getCleanLeaveReason(latest.reason)
        result[cid] = {
          usthadId: cid,
          usthadName: latest.usthadName || u.name,
          staffId: latest.staffId || u.staffId,
          reason: cleanReason || 'On Leave',
          details: latest.details?.trim() || '',
          sinceDate: rawDate || leaveDateIso,
          sinceTime: String(latest.timeString ?? ''),
          recordedById: actorMeta?.id || latest.recordedById,
          recordedByName: actorMeta?.displayLabel || latest.recordedByName,
          recordedByRole: latest.recordedByRole,
          createdAtMs: latest.createdAtMs,
          isHolidayAuto: false,
          entry: latest,
        }
        continue
      }
    }

    const holidayStatus = getUsthadOfficialHolidayStatus(u, targetDateIso, notices, nowMs)
    if (holidayStatus.isOnHolidayLeave) {
      const win = parseOfficialHolidayWindow(holidayStatus.notice?.holidayMeta)
      const detailsText =
        holidayStatus.closedClasses.length > 0
          ? `Official Open-Days Holiday (${holidayStatus.closedClasses.join(', ')})`
          : 'Official Open-Days Holiday'
      const reasonText = holidayStatus.holidayTitle || 'Official Holiday'
      const depMs = win?.departureMs ?? nowMs
      result[cid] = {
        usthadId: cid,
        usthadName: u.name,
        staffId: u.staffId,
        reason: reasonText,
        details: detailsText,
        sinceDate: holidayStatus.sinceDate,
        sinceTime: holidayStatus.sinceTime,
        createdAtMs: depMs,
        isHolidayAuto: true,
        entry: {
          id: `usthad_holiday_auto_${cid}_${holidayStatus.notice?.id || 'notice'}`,
          usthadId: cid,
          usthadName: u.name,
          staffId: u.staffId,
          recordType: 'application',
          dateString: holidayStatus.sinceDate,
          timeString: holidayStatus.sinceTime,
          reason: reasonText,
          details: detailsText,
          createdAtMs: depMs,
        },
      }
    }
  }
  return result
}

export function resolveUsthadProfileByTeacherName(
  teacherName: string,
): ClassUsthad | undefined {
  const clean = teacherName.trim()
  if (!clean) return undefined
  const byId = OFFICIAL_CLASS_USTHADS.find(
    (u) =>
      getCanonicalUsthadId(u.id) === getCanonicalUsthadId(clean) ||
      u.staffId.toLowerCase() === clean.toLowerCase(),
  )
  if (byId) return byId
  return OFFICIAL_CLASS_USTHADS.find((u) => doesUsthadMatchTeacherName(u, clean))
}

export function getUsthadActiveLeaveForDate(
  usthadOrName: ClassUsthad | string | null | undefined,
  targetDateIso?: string,
  noticesList?: Notice[],
  nowMs?: number,
): ActiveUsthadLeaveInfo | null {
  if (!usthadOrName) return null
  const activeMap = loadActiveOnLeaveUsthads(targetDateIso, noticesList, nowMs)
  if (Object.keys(activeMap).length === 0) return null

  if (typeof usthadOrName === 'string') {
    const directCanonical = getCanonicalUsthadId(usthadOrName)
    if (activeMap[directCanonical]) return activeMap[directCanonical]
    const matched = resolveUsthadProfileByTeacherName(usthadOrName)
    if (matched) {
      const matchedId = getCanonicalUsthadId(matched.id)
      if (activeMap[matchedId]) return activeMap[matchedId]
    }
    return null
  }

  const cid = getCanonicalUsthadId(usthadOrName.id)
  return activeMap[cid] ?? null
}

export interface UsthadRegisteredLeaveInterval {
  startMs: number
  endMs: number
  isReturned: boolean
  departureEntry: UsthadLeaveEntry
  returnEntry?: UsthadLeaveEntry
}

export interface UsthadPeriodLeaveMatch extends ActiveUsthadLeaveInfo {
  isReturned: boolean
  returnDate?: string
  returnTime?: string
  /**
   * True ONLY when the Usthad registered a campus return on the EXACT SAME calendar
   * date as the leave departure (e.g. left 08:00 AM and returned 02:00 PM same day).
   * Allows the Usthad to selectively unlock individual Not Held periods to record
   * make-up attendance without auto-unlocking all periods.
   * Always false if still on leave or if returned on the next day / a later date.
   */
  canUnlockSameDayReturn: boolean
}

function formatEpochMsToLocalIsoDate(ms: number): string {
  if (!Number.isFinite(ms)) return ''
  const d = new Date(ms)
  if (Number.isNaN(d.getTime())) return ''
  const yyyy = d.getFullYear()
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}

function parseSinglePeriodClockPart(rawPart: string): {
  hour: number
  minute: number
  mer: 'am' | 'pm' | ''
} | null {
  const match = String(rawPart || '')
    .trim()
    .match(/^(\d{1,2}):(\d{2})\s*(am|pm)?/i)
  if (!match) return null
  const hour = Number.parseInt(match[1], 10)
  const minute = Number.parseInt(match[2], 10)
  if (Number.isNaN(hour) || Number.isNaN(minute)) return null
  const mer = (match[3] || '').toLowerCase() as 'am' | 'pm' | ''
  return { hour, minute, mer }
}

/**
 * Parses a timetable date (`YYYY-MM-DD`) + period time range (e.g. `6:30 am – 7:15 am`, `14:00 – 15:15`)
 * into local epoch millisecond boundaries `{ startMs, endMs }`.
 */
export function parseTimetablePeriodTimeRangeToMs(
  dateIso: string,
  periodTimeRange: string,
): { startMs: number; endMs: number } | null {
  const cleanDate = String(dateIso || '').trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) return null
  const [y, m, d] = cleanDate.split('-').map((n) => Number.parseInt(n, 10))
  if (Number.isNaN(y) || Number.isNaN(m) || Number.isNaN(d)) return null

  const parts = String(periodTimeRange || '')
    .split(/[–—-]|to/i)
    .map((s) => s.trim())
    .filter(Boolean)
  if (parts.length === 0) return null

  const startParsed = parseSinglePeriodClockPart(parts[0])
  if (!startParsed) return null
  const endParsed = parts[1] ? parseSinglePeriodClockPart(parts[1]) : null

  let startHour = startParsed.hour
  let startMer = startParsed.mer
  if (!startMer && endParsed?.mer === 'pm' && startHour >= 1 && startHour <= 6) {
    startMer = 'pm'
  }
  if (startMer === 'pm' && startHour < 12) startHour += 12
  else if (startMer === 'am' && startHour === 12) startHour = 0

  const startMs = new Date(y, m - 1, d, startHour, startParsed.minute, 0, 0).getTime()
  if (!Number.isFinite(startMs)) return null

  let endMs = startMs + 45 * 60_000
  if (endParsed) {
    let endHour = endParsed.hour
    const endMer = endParsed.mer || startMer
    if (endMer === 'pm' && endHour < 12) endHour += 12
    else if (endMer === 'am' && endHour === 12) endHour = 0
    const candidateEndMs = new Date(y, m - 1, d, endHour, endParsed.minute, 0, 0).getTime()
    if (Number.isFinite(candidateEndMs) && candidateEndMs > startMs) {
      endMs = candidateEndMs
    }
  }

  return { startMs, endMs }
}

/**
 * Pairs an Usthad's registered leave departure (`application`) and campus return (`return`)
 * records chronologically into exact `[startMs, endMs]` intervals.
 * Strictly ignores Official Holiday auto-leave notices.
 */
export function getUsthadRegisteredLeaveIntervals(
  usthadId: string,
): UsthadRegisteredLeaveInterval[] {
  if (typeof window === 'undefined' || !usthadId) return []
  const canonical = getCanonicalUsthadId(usthadId)
  if (!canonical) return []

  const entries = loadUsthadLeaveRecordsLocal(canonical)
  if (entries.length === 0) return []

  const chronological = [...entries].sort((a, b) => {
    const aMs = parseLeaveDateTimeToMs(a.dateString, a.timeString, a.createdAtMs || 0)
    const bMs = parseLeaveDateTimeToMs(b.dateString, b.timeString, b.createdAtMs || 0)
    if (aMs !== bMs) return aMs - bMs
    if (a.recordType !== b.recordType) {
      return a.recordType === 'application' ? -1 : 1
    }
    return (a.createdAtMs || 0) - (b.createdAtMs || 0)
  })

  const intervals: UsthadRegisteredLeaveInterval[] = []
  let openDeparture: { entry: UsthadLeaveEntry; startMs: number } | null = null

  for (const entry of chronological) {
    const entryMs = parseLeaveDateTimeToMs(
      entry.dateString,
      entry.timeString,
      entry.createdAtMs || 0,
    )
    if (entry.recordType === 'application') {
      if (openDeparture !== null) {
        if (entryMs > openDeparture.startMs) {
          intervals.push({
            startMs: openDeparture.startMs,
            endMs: entryMs,
            isReturned: false,
            departureEntry: openDeparture.entry,
          })
        }
      }
      openDeparture = { entry, startMs: entryMs }
    } else if (entry.recordType === 'return' && openDeparture !== null) {
      const endMs = Math.max(openDeparture.startMs, entryMs)
      intervals.push({
        startMs: openDeparture.startMs,
        endMs,
        isReturned: true,
        departureEntry: openDeparture.entry,
        returnEntry: entry,
      })
      openDeparture = null
    }
  }

  if (openDeparture !== null) {
    intervals.push({
      startMs: openDeparture.startMs,
      endMs: Number.POSITIVE_INFINITY,
      isReturned: false,
      departureEntry: openDeparture.entry,
    })
  }

  return intervals
}

/**
 * Returns registered leave info ONLY when a specific scheduled period (`dateIso` + `periodTimeRange`)
 * falls strictly between the Usthad's registered leave departure time (inclusive) and
 * campus return time (exclusive).
 *
 * - Periods before leave registration time return `null`.
 * - Periods at or after campus return time return `null`.
 * - Periods without an actual registered leave (e.g. Official Holidays or no leave) return `null`.
 */
export function getUsthadRegisteredLeaveForPeriod(
  usthadOrName: ClassUsthad | string | null | undefined,
  dateIso: string,
  periodTimeRange: string,
): UsthadPeriodLeaveMatch | null {
  if (typeof window === 'undefined' || !usthadOrName) return null

  const periodRange = parseTimetablePeriodTimeRangeToMs(dateIso, periodTimeRange)
  if (!periodRange) return null

  let canonicalId = ''
  let matchedProfile: ClassUsthad | undefined

  if (typeof usthadOrName === 'string') {
    matchedProfile = resolveUsthadProfileByTeacherName(usthadOrName)
    canonicalId = matchedProfile
      ? getCanonicalUsthadId(matchedProfile.id)
      : getCanonicalUsthadId(usthadOrName)
  } else {
    matchedProfile = usthadOrName
    canonicalId = getCanonicalUsthadId(usthadOrName.id)
  }

  if (!canonicalId) return null

  const intervals = getUsthadRegisteredLeaveIntervals(canonicalId)
  if (intervals.length === 0) return null

  const matchedInterval = intervals.find(
    (interval) =>
      periodRange.startMs >= interval.startMs && periodRange.startMs < interval.endMs,
  )
  if (!matchedInterval) return null

  const dep = matchedInterval.departureEntry
  const ret = matchedInterval.returnEntry
  const actorMeta = extractLeaveActorMeta(dep)
  const cleanReason = getCleanLeaveReason(dep.reason)
  const depDateIso = formatEpochMsToLocalIsoDate(matchedInterval.startMs)
  const retDateIso = matchedInterval.isReturned
    ? formatEpochMsToLocalIsoDate(matchedInterval.endMs)
    : ''
  const cleanTargetDateIso = String(dateIso || '').trim()
  const canUnlockSameDayReturn = Boolean(
    matchedInterval.isReturned &&
      depDateIso &&
      retDateIso &&
      depDateIso === retDateIso &&
      depDateIso === cleanTargetDateIso,
  )

  return {
    usthadId: canonicalId,
    usthadName: dep.usthadName || matchedProfile?.name || 'Usthad',
    staffId: dep.staffId || matchedProfile?.staffId || '',
    reason: cleanReason || 'On Leave',
    details: dep.details?.trim() || '',
    sinceDate: String(dep.dateString ?? ''),
    sinceTime: String(dep.timeString ?? ''),
    recordedById: actorMeta?.id || dep.recordedById,
    recordedByName: actorMeta?.displayLabel || dep.recordedByName,
    recordedByRole: dep.recordedByRole,
    createdAtMs: dep.createdAtMs,
    isHolidayAuto: false,
    entry: dep,
    isReturned: matchedInterval.isReturned,
    returnDate: ret ? String(ret.dateString ?? '') : undefined,
    returnTime: ret ? String(ret.timeString ?? '') : undefined,
    canUnlockSameDayReturn,
  }
}

export function getUsthadWeekendExemptionStatus(
  usthad: Pick<ClassUsthad, 'id' | 'isPrincipalRole'>,
  _nowInput?: Date,
): {
  isPrincipal: boolean
  isExemptNow: boolean
  shortBadge: string
  scheduleNote: string
} {
  const cid = getCanonicalUsthadId(usthad.id)
  const isPrincipal = Boolean(usthad.isPrincipalRole) || cid === getCanonicalUsthadId(ACADEMY_PRINCIPAL.usthadId)

  return {
    isPrincipal,
    isExemptNow: false,
    shortBadge: isPrincipal ? 'Principal Leave' : 'Usthad Leave',
    scheduleNote:
      'Every Usthad (including Principal) must register leave whenever going home or leaving campus, and confirm return upon arriving back. Notifications are sent strictly to the Principal and Institution Manager only.',
  }
}

export interface PairedLeaveCycle<
  T extends { id: string; recordType: 'application' | 'return'; createdAtMs: number },
> {
  cycleId: string
  personKey: string
  departure?: T
  returnEntry?: T
  latestAtMs: number
  isReturned: boolean
}

/**
 * Pairs each Leave Departure (`recordType === 'application'`) with its corresponding
 * Campus Return (`recordType === 'return'`) for the same person into ONE unified log card,
 * sorted newest-first by latest activity timestamp.
 */
export function pairLeaveAndReturnCycles<
  T extends { id: string; recordType: 'application' | 'return'; createdAtMs: number },
>(entries: T[], getPersonKey: (entry: T) => string): PairedLeaveCycle<T>[] {
  const ascending = [...entries].sort((a, b) => (a.createdAtMs || 0) - (b.createdAtMs || 0))
  const openByPerson = new Map<string, PairedLeaveCycle<T>>()
  const cycles: PairedLeaveCycle<T>[] = []

  for (const entry of ascending) {
    const key = getPersonKey(entry) || entry.id
    if (entry.recordType === 'application') {
      const cycle: PairedLeaveCycle<T> = {
        cycleId: entry.id,
        personKey: key,
        departure: entry,
        latestAtMs: entry.createdAtMs || 0,
        isReturned: false,
      }
      cycles.push(cycle)
      openByPerson.set(key, cycle)
    } else {
      const open = openByPerson.get(key)
      if (open && !open.returnEntry) {
        open.returnEntry = entry
        open.isReturned = true
        open.latestAtMs = Math.max(open.latestAtMs, entry.createdAtMs || 0)
        openByPerson.delete(key)
      } else {
        cycles.push({
          cycleId: entry.id,
          personKey: key,
          returnEntry: entry,
          latestAtMs: entry.createdAtMs || 0,
          isReturned: true,
        })
      }
    }
  }

  return cycles.sort((a, b) => b.latestAtMs - a.latestAtMs)
}

export interface LeaveActorMeta {
  id: string
  name: string
  displayLabel: string
}

export interface LeaveActorLikeEntry {
  recordedById?: string
  recordedByName?: string
  recordedByRole?: string
  reason?: string
  details?: string
  usthadId?: string
  usthadName?: string
}

/**
 * Strips legacy "(Approved by ...)" / "(Verified by ...)" / "(Recorded by ...)"
 * parenthetical suffixes from leave reason strings so reason and attribution render cleanly.
 */
export function getCleanLeaveReason(rawReason?: string | null): string {
  const text = String(rawReason ?? '').trim()
  if (!text) return ''
  return text
    .replace(/\s*\((?:Approved|Verified|Recorded|Granted|Marked)\s+by\s+[^)]+\)\s*/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function canonicalizeLeaveActorId(rawId?: string | null, rawName?: string | null): string {
  const principalCanonicalId = getCanonicalUsthadId(ACADEMY_PRINCIPAL.usthadId || 'usthad-07')
  const trimmedId = String(rawId ?? '').trim()
  if (trimmedId) {
    if (
      trimmedId === ACADEMY_PRINCIPAL.id ||
      trimmedId === 'principal-01' ||
      trimmedId.toLowerCase() === 'principal'
    ) {
      return principalCanonicalId
    }
    if (trimmedId.startsWith('usthad-')) {
      return getCanonicalUsthadId(trimmedId)
    }
    return trimmedId
  }

  const cleanName = String(rawName ?? '').trim()
  if (!cleanName) return ''
  const lower = cleanName.toLowerCase()
  const principalNameLower = ACADEMY_PRINCIPAL.name.toLowerCase()
  if (
    lower === 'principal' ||
    lower.includes('principal') ||
    lower.includes(principalNameLower) ||
    lower.includes('yasir ahsani')
  ) {
    return principalCanonicalId
  }
  const matched = resolveUsthadProfileByTeacherName(
    cleanName.replace(/^(?:class\s+usthad|swadr|staff\s+secretary|principal)\s+/i, '').trim(),
  )
  return matched ? getCanonicalUsthadId(matched.id) : ''
}

function normalizeLeaveActorComparisonName(rawName?: string | null): string {
  return String(rawName ?? '')
    .toLowerCase()
    .replace(/\b(?:principal|class\s+usthad|swadr|staff\s+secretary|usthad|leave\s+control|portal)\b/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function formatLeaveActorDisplayLabel(name: string, role?: string | null): string {
  const cleanName = name.trim()
  if (!cleanName) return ''
  const cleanRole = String(role ?? '').trim()
  if (/^principal$/i.test(cleanRole) && !/^principal\b/i.test(cleanName)) {
    return `Principal ${cleanName}`
  }
  return cleanName
}

/**
 * Extracts who registered/recorded a student or Usthad leave/return entry,
 * supporting both structured `recordedBy*` fields and legacy text records.
 */
export function extractLeaveActorMeta(
  entry?: LeaveActorLikeEntry | null,
): LeaveActorMeta | null {
  if (!entry) return null

  const structuredName = String(entry.recordedByName ?? '').trim()
  if (structuredName) {
    const id = canonicalizeLeaveActorId(entry.recordedById, structuredName)
    return {
      id,
      name: structuredName,
      displayLabel: formatLeaveActorDisplayLabel(structuredName, entry.recordedByRole),
    }
  }

  const reasonStr = String(entry.reason ?? '').trim()
  const detailsStr = String(entry.details ?? '').trim()

  // Ignore student self-recorded campus returns
  if (/self-recorded\s+campus\s+return/i.test(detailsStr)) {
    return null
  }

  const reasonMatch = reasonStr.match(
    /\((?:Approved|Verified|Recorded|Granted|Marked)\s+by\s+([^)]+)\)/i,
  )
  let extractedName = reasonMatch?.[1]?.trim() || ''

  if (!extractedName && detailsStr) {
    const detailsMatch = detailsStr.match(
      /(?:Campus\s+Return\s+confirmed|Registered|Approved|Verified|Recorded|Granted|Confirmed|Marked)\s+by\s+([^•—()\n.]+(?:\.[A-Za-z]+)?)/i,
    )
    if (detailsMatch?.[1]) {
      extractedName = detailsMatch[1]
        .replace(/\b(?:via|in|from|on)\b.*$/i, '')
        .replace(/\b(?:Leave\s+Control|Portal|Direct\s+Portal)\b/gi, '')
        .trim()
    }
  }

  // Legacy Usthad self-registered entries (e.g. "Registered from Usthad Dashboard" without another Usthad)
  if (!extractedName && entry.usthadName && /usthad\s+dashboard|self/i.test(detailsStr)) {
    extractedName = entry.usthadName.trim()
  }

  if (!extractedName) return null
  if (/^principal$/i.test(extractedName)) {
    const label = formatLeaveActorDisplayLabel(ACADEMY_PRINCIPAL.name, 'Principal')
    return {
      id: canonicalizeLeaveActorId(ACADEMY_PRINCIPAL.usthadId, label),
      name: ACADEMY_PRINCIPAL.name,
      displayLabel: label,
    }
  }

  const canonicalId = canonicalizeLeaveActorId(undefined, extractedName)
  return {
    id: canonicalId,
    name: extractedName,
    displayLabel: extractedName,
  }
}

/**
 * Returns leave-granting Usthad label and, ONLY if a different Usthad/person marked the return,
 * the return-marking Usthad label.
 */
export function getLeaveCycleActorAttribution(
  departure?: LeaveActorLikeEntry | null,
  returnEntry?: LeaveActorLikeEntry | null,
): {
  grantedByLabel: string | null
  differentReturnByLabel: string | null
} {
  const depActor = extractLeaveActorMeta(departure)
  const retActor = extractLeaveActorMeta(returnEntry)
  const grantedByLabel = depActor?.displayLabel || null

  if (!returnEntry || !retActor) {
    return { grantedByLabel, differentReturnByLabel: null }
  }

  if (!depActor) {
    return { grantedByLabel: null, differentReturnByLabel: retActor.displayLabel }
  }

  const sameById = Boolean(depActor.id && retActor.id && depActor.id === retActor.id)
  const depNorm = normalizeLeaveActorComparisonName(depActor.name)
  const retNorm = normalizeLeaveActorComparisonName(retActor.name)
  const sameByName = Boolean(depNorm && retNorm && depNorm === retNorm)

  if (sameById || sameByName) {
    return { grantedByLabel, differentReturnByLabel: null }
  }

  return {
    grantedByLabel,
    differentReturnByLabel: retActor.displayLabel,
  }
}

export function getLocalTodayIsoDate(nowInput?: Date): string {
  const now = nowInput ?? new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function isAttendanceDateInFuture(dateIso: string, nowInput?: Date): boolean {
  const clean = String(dateIso || '').trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return false
  return clean > getLocalTodayIsoDate(nowInput)
}

export function clampAttendanceDateToToday(dateIso: string, nowInput?: Date): string {
  const todayIso = getLocalTodayIsoDate(nowInput)
  const clean = String(dateIso || '').trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return todayIso
  return clean > todayIso ? todayIso : clean
}

export interface AttendancePeriodTimeLockStatus {
  isLocked: boolean
  reason: 'future-date' | 'future-period' | null
  startLabel: string
  message: string
}

/**
 * Attendance may be marked anytime during today (full 24 hours: 12:00 AM to 11:59 PM)
 * and on any past date. Only tomorrow and future dates are blocked.
 */
export function getAttendancePeriodTimeLockStatus(
  dateIso: string,
  _periodTimeRange: string,
  nowInput?: Date,
): AttendancePeriodTimeLockStatus {
  const now = nowInput ?? new Date()
  const todayIso = getLocalTodayIsoDate(now)
  const cleanDate = String(dateIso || '').trim() || todayIso

  if (cleanDate > todayIso) {
    return {
      isLocked: true,
      reason: 'future-date',
      startLabel: '',
      message: 'Future dates cannot be selected for attendance. Only today and earlier dates are allowed.',
    }
  }

  return {
    isLocked: false,
    reason: null,
    startLabel: '',
    message: '',
  }
}

export interface OpenDaysHolidayRollCallCandidate {
  notice: Notice
  title: string
  departureLabel: string
  returnLabel: string
  departureMs: number
  returnMs: number
  isActiveWindow: boolean
  hasEnded: boolean
  targetClasses: string[]
  returnRollCalls: Record<string, HolidayClassReturnRollCall>
}

export function getOpenDaysHolidayRollCallCandidates(
  noticesList?: Notice[],
  nowMs: number = Date.now(),
): OpenDaysHolidayRollCallCandidate[] {
  const source = noticesList ?? loadCustomNotices()
  const maxPostReturnWindowMs = 7 * 24 * 60 * 60 * 1000
  const candidates: OpenDaysHolidayRollCallCandidate[] = []

  for (const nt of source) {
    if (!nt.holidayMeta?.isOfficialHoliday) continue
    if (resolveHolidayDeductionScope(nt.holidayMeta) !== 'open-days') continue
    const win = parseOfficialHolidayWindow(nt.holidayMeta)
    if (!win) continue
    if (nowMs < win.departureMs) continue
    if (nowMs - win.returnMs > maxPostReturnWindowMs) continue

    const rawTargets = getNoticeTargetClasses(nt)
    const targetClasses = rawTargets.length > 0 ? rawTargets : [...ALL_ACADEMY_CLASS_NAMES]
    const meta = nt.holidayMeta
    candidates.push({
      notice: nt,
      title: nt.title || 'Official Holiday',
      departureLabel: `${meta.departureDate} · ${meta.departureTime}`,
      returnLabel: `${meta.returnDate} · ${meta.returnTime}`,
      departureMs: win.departureMs,
      returnMs: win.returnMs,
      isActiveWindow: nowMs >= win.departureMs && nowMs <= win.returnMs,
      hasEnded: nowMs > win.returnMs,
      targetClasses,
      returnRollCalls: meta.returnRollCalls ?? {},
    })
  }

  return candidates.sort((a, b) => b.returnMs - a.returnMs)
}

export function applyOpenDaysHolidayReturnRollCall(input: {
  noticeId: string
  className: string
  unreturnedStudentIds: string[]
  actorId: string
  actorName: string
  actorRole: string
  customReason?: string
  nowMs?: number
}): {
  ok: boolean
  noticeTitle: string
  className: string
  unreturnedCount: number
  returnedCount: number
  newlyMarkedOnLeaveCount: number
  newlyMarkedAtAcademyCount: number
  error?: string
} {
  const normClass = normalizeClassName(input.className)
  const noticesList = loadCustomNotices()
  const targetIdx = noticesList.findIndex((n) => n.id === input.noticeId)
  if (targetIdx < 0) {
    return {
      ok: false,
      noticeTitle: '',
      className: normClass,
      unreturnedCount: 0,
      returnedCount: 0,
      newlyMarkedOnLeaveCount: 0,
      newlyMarkedAtAcademyCount: 0,
      error: 'Selected Open-Days holiday notice was not found.',
    }
  }

  const targetNotice = noticesList[targetIdx]
  if (
    !targetNotice.holidayMeta?.isOfficialHoliday ||
    resolveHolidayDeductionScope(targetNotice.holidayMeta) !== 'open-days'
  ) {
    return {
      ok: false,
      noticeTitle: targetNotice.title || '',
      className: normClass,
      unreturnedCount: 0,
      returnedCount: 0,
      newlyMarkedOnLeaveCount: 0,
      newlyMarkedAtAcademyCount: 0,
      error: 'Holiday Return Roll-Call is available only for Open-Days reducing holiday notices.',
    }
  }

  const roster = students.filter((s) => normalizeClassName(s.className) === normClass)
  const unreturnedSet = new Set(input.unreturnedStudentIds.map((id) => sanitizeLeaveStudentId(id)))
  const nowMs = typeof input.nowMs === 'number' && Number.isFinite(input.nowMs) ? input.nowMs : Date.now()
  const d = new Date(nowMs)
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  const dateString = `${String(d.getDate()).padStart(2, '0')} ${months[d.getMonth()]} ${d.getFullYear()}`
  const h24 = d.getHours()
  const mer = h24 >= 12 ? 'PM' : 'AM'
  const h12 = String(h24 % 12 || 12).padStart(2, '0')
  const timeString = `${h12}:${String(d.getMinutes()).padStart(2, '0')} ${mer}`

  const cleanActorId = getCanonicalUsthadId(input.actorId || 'staff')
  const cleanActorName = (input.actorName || 'Usthad').trim()
  const cleanActorRole = (input.actorRole || 'Class Usthad').trim()
  const cleanReason =
    (input.customReason || '').trim() || `Late Return — ${targetNotice.title || 'Official Holiday'}`

  let newlyMarkedOnLeaveCount = 0
  let newlyMarkedAtAcademyCount = 0
  let unreturnedCount = 0
  let returnedCount = 0

  roster.forEach((stu, idx) => {
    const safeStuId = sanitizeLeaveStudentId(stu.id)
    const existing = loadStudentLeaveRecordsLocal<StudentLeaveRecordLite & Record<string, unknown>>(safeStuId)
    const sorted = [...existing].sort(
      (a, b) => (Number(b.createdAtMs ?? 0) || 0) - (Number(a.createdAtMs ?? 0) || 0),
    )
    const latest = sorted[0] ?? null
    const currentlyOnManualLeave = Boolean(
      latest && (latest.recordType === 'application' || (!latest.recordType && latest.type === 'leave')),
    )

    if (unreturnedSet.has(safeStuId)) {
      unreturnedCount += 1
      if (!currentlyOnManualLeave) {
        const entryCreatedMs = nowMs + idx
        const newEntry = {
          id: sanitizeLeaveStudentId(`leave_rollcall_${safeStuId}_${entryCreatedMs}`),
          uid: `portal_${safeStuId}`,
          studentId: safeStuId,
          studentName: stu.name,
          admissionNo: stu.admissionNo,
          recordType: 'application',
          dateString,
          timeString,
          reason: cleanReason,
          details: `Holiday Return Roll-Call (${targetNotice.title}) — Marked On Leave by ${cleanActorName} (${cleanActorRole}).`,
          recordedById: cleanActorId,
          recordedByName: cleanActorName,
          recordedByRole: cleanActorRole,
          holidayNoticeId: targetNotice.id,
          status: 'recorded',
          createdAtMs: entryCreatedMs,
          syncedToCloud: true,
        }
        saveStudentLeaveRecordsLocalAndSync(safeStuId, [newEntry, ...sorted])
        newlyMarkedOnLeaveCount += 1
      }
    } else {
      returnedCount += 1
      if (currentlyOnManualLeave && latest) {
        const entryCreatedMs = Math.max(nowMs + idx, (Number(latest.createdAtMs ?? 0) || 0) + 1)
        const returnEntry = {
          id: sanitizeLeaveStudentId(`return_rollcall_${safeStuId}_${entryCreatedMs}`),
          uid: `portal_${safeStuId}`,
          studentId: safeStuId,
          studentName: stu.name,
          admissionNo: stu.admissionNo,
          recordType: 'return',
          dateString,
          timeString,
          reason: 'Returned to Academy Campus',
          details: `Confirmed At Academy via Holiday Return Roll-Call (${targetNotice.title}) by ${cleanActorName} (${cleanActorRole}).`,
          recordedById: cleanActorId,
          recordedByName: cleanActorName,
          recordedByRole: cleanActorRole,
          holidayNoticeId: targetNotice.id,
          status: 'recorded',
          createdAtMs: entryCreatedMs,
          syncedToCloud: true,
        }
        saveStudentLeaveRecordsLocalAndSync(safeStuId, [returnEntry, ...sorted])
        newlyMarkedAtAcademyCount += 1
      }
    }
  })

  const updatedNotice: Notice = {
    ...targetNotice,
    holidayMeta: {
      ...targetNotice.holidayMeta,
      returnRollCalls: {
        ...(targetNotice.holidayMeta.returnRollCalls ?? {}),
        [normClass]: {
          recordedAtMs: nowMs,
          recordedById: cleanActorId,
          recordedByName: cleanActorName,
          recordedByRole: cleanActorRole,
          unreturnedStudentIds: Array.from(unreturnedSet),
        },
      },
    },
  }

  const nextNotices = noticesList.map((n, i) => (i === targetIdx ? updatedNotice : n))
  saveCustomNotices(nextNotices)

  publishCampusNotification({
    type: 'leave',
    category: 'student-leave-exec-only',
    targetRecipientIds: getStudentLeaveExecutiveRecipientIds(cleanActorId),
    targetStaffOnly: true,
    title: `Holiday Return Roll-Call • ${normClass}`,
    message: `${normClass} (${targetNotice.title}): ${unreturnedCount} student${unreturnedCount === 1 ? '' : 's'} marked On Leave, ${returnedCount} confirmed At Academy — Recorded by ${cleanActorName}.`,
    actorId: cleanActorId,
    actorName: cleanActorName,
    href: '#leave',
  })

  return {
    ok: true,
    noticeTitle: targetNotice.title || 'Official Holiday',
    className: normClass,
    unreturnedCount,
    returnedCount,
    newlyMarkedOnLeaveCount,
    newlyMarkedAtAcademyCount,
  }
}

export interface OpenDaysUsthadRollCallCandidate {
  notice: Notice
  title: string
  departureLabel: string
  returnLabel: string
  departureMs: number
  returnMs: number
  isActiveWindow: boolean
  hasEnded: boolean
  eligibleUsthads: ClassUsthad[]
  usthadReturnRollCall?: HolidayUsthadReturnRollCall
}

function getUsthadsCoveredByOpenDaysNotice(nt: Notice): ClassUsthad[] {
  const rawTargets = getNoticeTargetClasses(nt)
  const isAllClassesNotice = rawTargets.length === 0
  const seen = new Set<string>()
  const covered: ClassUsthad[] = []

  for (const u of OFFICIAL_CLASS_USTHADS) {
    if (!u.id || u.id.startsWith('manager-')) continue
    const cid = getCanonicalUsthadId(u.id)
    if (seen.has(cid)) continue
    seen.add(cid)

    if (isAllClassesNotice) {
      covered.push(u)
      continue
    }

    const teachingSet = getUsthadTeachingClassesSet(u)
    if (teachingSet.size === 0) continue
    let allCovered = true
    for (const cls of teachingSet) {
      if (!isNoticeVisibleForClass(nt, cls)) {
        allCovered = false
        break
      }
    }
    if (allCovered) {
      covered.push(u)
    }
  }

  return covered
}

export function getOpenDaysUsthadHolidayRollCallCandidates(
  noticesList?: Notice[],
  nowMs: number = Date.now(),
): OpenDaysUsthadRollCallCandidate[] {
  const source = noticesList ?? loadCustomNotices()
  const maxPostReturnWindowMs = 7 * 24 * 60 * 60 * 1000
  const candidates: OpenDaysUsthadRollCallCandidate[] = []

  for (const nt of source) {
    if (!nt.holidayMeta?.isOfficialHoliday) continue
    if (resolveHolidayDeductionScope(nt.holidayMeta) !== 'open-days') continue
    const win = parseOfficialHolidayWindow(nt.holidayMeta)
    if (!win) continue
    if (nowMs < win.departureMs) continue
    if (nowMs - win.returnMs > maxPostReturnWindowMs) continue

    const eligibleUsthads = getUsthadsCoveredByOpenDaysNotice(nt)
    if (eligibleUsthads.length === 0) continue

    const meta = nt.holidayMeta
    candidates.push({
      notice: nt,
      title: nt.title || 'Official Holiday',
      departureLabel: `${meta.departureDate} · ${meta.departureTime}`,
      returnLabel: `${meta.returnDate} · ${meta.returnTime}`,
      departureMs: win.departureMs,
      returnMs: win.returnMs,
      isActiveWindow: nowMs >= win.departureMs && nowMs <= win.returnMs,
      hasEnded: nowMs > win.returnMs,
      eligibleUsthads,
      usthadReturnRollCall: meta.usthadReturnRollCall,
    })
  }

  return candidates.sort((a, b) => b.returnMs - a.returnMs)
}

export function applyOpenDaysUsthadHolidayReturnRollCall(input: {
  noticeId: string
  unreturnedUsthadIds: string[]
  actorId: string
  actorName: string
  actorRole: string
  customReason?: string
  nowMs?: number
}): {
  ok: boolean
  noticeTitle: string
  unreturnedCount: number
  returnedCount: number
  newlyMarkedOnLeaveCount: number
  newlyMarkedInAcademyCount: number
  error?: string
} {
  const noticesList = loadCustomNotices()
  const targetIdx = noticesList.findIndex((n) => n.id === input.noticeId)
  if (targetIdx < 0) {
    return {
      ok: false,
      noticeTitle: '',
      unreturnedCount: 0,
      returnedCount: 0,
      newlyMarkedOnLeaveCount: 0,
      newlyMarkedInAcademyCount: 0,
      error: 'Selected Open-Days holiday notice was not found.',
    }
  }

  const targetNotice = noticesList[targetIdx]
  if (
    !targetNotice.holidayMeta?.isOfficialHoliday ||
    resolveHolidayDeductionScope(targetNotice.holidayMeta) !== 'open-days'
  ) {
    return {
      ok: false,
      noticeTitle: targetNotice.title || '',
      unreturnedCount: 0,
      returnedCount: 0,
      newlyMarkedOnLeaveCount: 0,
      newlyMarkedInAcademyCount: 0,
      error: 'Usthad Return Roll-Call is available only for Open-Days reducing holiday notices.',
    }
  }

  const eligibleUsthads = getUsthadsCoveredByOpenDaysNotice(targetNotice)
  const unreturnedSet = new Set(input.unreturnedUsthadIds.map((id) => getCanonicalUsthadId(id)))
  const nowMs = typeof input.nowMs === 'number' && Number.isFinite(input.nowMs) ? input.nowMs : Date.now()
  const d = new Date(nowMs)
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  const dateString = `${String(d.getDate()).padStart(2, '0')} ${months[d.getMonth()]} ${d.getFullYear()}`
  const h24 = d.getHours()
  const mer = h24 >= 12 ? 'PM' : 'AM'
  const h12 = String(h24 % 12 || 12).padStart(2, '0')
  const timeString = `${h12}:${String(d.getMinutes()).padStart(2, '0')} ${mer}`

  const cleanActorId = getCanonicalUsthadId(input.actorId || 'staff')
  const cleanActorName = (input.actorName || 'Principal').trim()
  const cleanActorRole = (input.actorRole || 'Principal').trim()
  const cleanReason =
    (input.customReason || '').trim() || `Late Return — ${targetNotice.title || 'Official Holiday'}`

  let newlyMarkedOnLeaveCount = 0
  let newlyMarkedInAcademyCount = 0
  let unreturnedCount = 0
  let returnedCount = 0

  eligibleUsthads.forEach((usthad, idx) => {
    const cid = getCanonicalUsthadId(usthad.id)
    const existing = loadUsthadLeaveRecordsLocal(cid)
    const sorted = [...existing].sort(
      (a, b) => (Number(b.createdAtMs ?? 0) || 0) - (Number(a.createdAtMs ?? 0) || 0),
    )
    const latest = sorted[0] ?? null
    const currentlyOnManualLeave = Boolean(latest && latest.recordType === 'application')

    if (unreturnedSet.has(cid)) {
      unreturnedCount += 1
      if (!currentlyOnManualLeave) {
        const entryCreatedMs = nowMs + idx
        const newEntry: UsthadLeaveEntry = {
          id: `usthad_leave_rollcall_${cid}_${entryCreatedMs}`,
          usthadId: cid,
          usthadName: usthad.name,
          staffId: usthad.staffId,
          recordType: 'application',
          dateString,
          timeString,
          reason: cleanReason,
          details: `Usthad Holiday Return Roll-Call (${targetNotice.title}) — Marked On Leave by ${cleanActorName} (${cleanActorRole}).`,
          recordedById: cleanActorId,
          recordedByName: cleanActorName,
          recordedByRole: cleanActorRole,
          createdAtMs: entryCreatedMs,
        }
        saveUsthadLeaveRecordsLocalAndSync(cid, [newEntry, ...sorted])
        newlyMarkedOnLeaveCount += 1
      }
    } else {
      returnedCount += 1
      if (currentlyOnManualLeave && latest) {
        const entryCreatedMs = Math.max(nowMs + idx, (Number(latest.createdAtMs ?? 0) || 0) + 1)
        const returnEntry: UsthadLeaveEntry = {
          id: `usthad_return_rollcall_${cid}_${entryCreatedMs}`,
          usthadId: cid,
          usthadName: usthad.name,
          staffId: usthad.staffId,
          recordType: 'return',
          dateString,
          timeString,
          reason: 'Returned to Academy Campus',
          details: `Confirmed In Academy via Usthad Holiday Return Roll-Call (${targetNotice.title}) by ${cleanActorName} (${cleanActorRole}).`,
          recordedById: cleanActorId,
          recordedByName: cleanActorName,
          recordedByRole: cleanActorRole,
          createdAtMs: entryCreatedMs,
        }
        saveUsthadLeaveRecordsLocalAndSync(cid, [returnEntry, ...sorted])
        newlyMarkedInAcademyCount += 1
      }
    }
  })

  const updatedNotice: Notice = {
    ...targetNotice,
    holidayMeta: {
      ...targetNotice.holidayMeta,
      usthadReturnRollCall: {
        recordedAtMs: nowMs,
        recordedById: cleanActorId,
        recordedByName: cleanActorName,
        recordedByRole: cleanActorRole,
        unreturnedUsthadIds: Array.from(unreturnedSet),
      },
    },
  }

  const nextNotices = noticesList.map((n, i) => (i === targetIdx ? updatedNotice : n))
  saveCustomNotices(nextNotices)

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
    title: 'Usthad Holiday Return Roll-Call',
    message: `${targetNotice.title}: ${unreturnedCount} Usthad${unreturnedCount === 1 ? '' : 's'} marked On Leave, ${returnedCount} confirmed In Academy — Recorded by ${cleanActorName}.`,
    actorId: cleanActorId,
    actorName: cleanActorName,
    href: '#usthad-leave',
  })

  return {
    ok: true,
    noticeTitle: targetNotice.title || 'Official Holiday',
    unreturnedCount,
    returnedCount,
    newlyMarkedOnLeaveCount,
    newlyMarkedInAcademyCount,
  }
}

// Start real-time Firebase Firestore campus config & period attendance listeners on browser boot
if (typeof window !== 'undefined') {
  try {
    ensureCleanLaunchStorage()
    purgeLegacyPlaintextPasswordStorage()
    ensureLiveCampusFirestoreSync()
    ensureStudentLeavesRtdbSync()
    ensureUsthadLeavesRtdbSync()
  } catch {
    // Ignore init errors
  }
}





