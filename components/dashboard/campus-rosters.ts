/**
 * Static ICS Academy student rosters, class metadata, academic month calendars,
 * and admission-number lookup helpers.
 */

export type MonthlyAttendance = {
  id: string
  month: string
  shortMonth: string
  year: number
  calendarDays: number
  openDays: number
  closedDays: number
  officialHolidayDays: number
  officialHolidayNote: string
  workingDays: number
  workingDaysExcluded?: number
  scheduledWorkingDays?: number
  fridayDays?: number
  workingDaysLeaveNote?: string
  present: number
  absent: number
  leave: number
}

export type Student = {
  id: string
  name: string
  firstName: string
  className: string
  batch: string
  admissionNo: string
  avatarUrl?: string
  attendance: {
    present: number
    absent: number
    leave: number
  }
  monthlyAttendance: MonthlyAttendance[]
}

export const STUDENT_AVATAR_BY_ADMISSION_NO: Record<string, string> = {
  ICS2K220601: '/images/muhammed-sinan-nt.jpg',
}

export type AcademyClassInfo = {
  id: string
  className: string
  fullLabel: string
  batch: string
}

export const ACADEMY_CLASSES: AcademyClassInfo[] = [
  { id: 'batch-05', className: 'BS 5', fullLabel: 'Class BS 5', batch: 'Batch 05' },
  { id: 'batch-06', className: 'BS 4', fullLabel: 'Class BS 4', batch: 'Batch 06' },
  { id: 'batch-07', className: 'BS 3', fullLabel: 'Class BS 3', batch: 'Batch 07' },
  { id: 'batch-08', className: 'BS 2', fullLabel: 'Class BS 2', batch: 'Batch 08' },
  { id: 'batch-09', className: 'BS 1', fullLabel: 'Class BS 1', batch: 'Batch 09' },
  { id: 'batch-10', className: 'HS 2A', fullLabel: 'Class HS 2A', batch: 'Batch 10' },
  { id: 'batch-10b', className: 'HS 2B', fullLabel: 'Class HS 2B', batch: 'Batch 10' },
  { id: 'batch-11', className: 'HS 1', fullLabel: 'Class HS 1', batch: 'Batch 11' },
  { id: 'batch-12', className: '10th', fullLabel: 'Class 10th', batch: 'Batch 12' },
  { id: 'batch-13', className: '9th', fullLabel: 'Class 9th', batch: 'Batch 13' },
  { id: 'batch-14', className: '8th', fullLabel: 'Class 8th', batch: 'Batch 14' },
]


const RAW_CLASS_ROSTERS: {
  className: string
  batch: string
  entries: [admissionNo: string, name: string][]
}[] = [
  {
    className: '8th',
    batch: 'Batch 14',
    entries: [
      ['ICS2K261401', 'Muhammed Hassan C'],
      ['ICS2K261402', 'Swalahudeen CK'],
      ['ICS2K261403', 'Muhammed Rifin K'],
      ['ICS2K261404', 'Muhammed Ajwad K'],
      ['ICS2K261405', 'Muhammed Jishan VV'],
      ['ICS2K261406', 'Muhammed Bishr TP'],
      ['ICS2K261407', 'Fuad Saneen M'],
      ['ICS2K261408', 'Muhammed Jeelani V'],
      ['ICS2K261409', 'Muhammed Swabeeh K'],
      ['ICS2K261410', 'Muhammed Savad M'],
      ['ICS2K261411', 'Ayman KM'],
      ['ICS2K261412', 'Muhammed Hisham MK'],
      ['ICS2K261413', 'Rayid Rasheed N'],
      ['ICS2K261414', 'Ashmil Musthafa T'],
      ['ICS2K261415', 'Ashmil Nasar T'],
      ['ICS2K261416', 'Swalahudeen P'],
      ['ICS2K261417', 'Muhammed Zayyan C'],
      ['ICS2K261418', 'Muhammed Twalha K'],
      ['ICS2K261419', 'Muhammed Sabiq K'],
      ['ICS2K261420', 'Muhammed Ashiq Ali M'],
      ['ICS2K261421', 'Bishr Muhammed CP'],
      ['ICS2K261422', 'Muhammed Swabeeh CK'],
      ['ICS2K261423', 'Muhammed Razeen MP'],
      ['ICS2K261424', 'Sirajuddeen Hadi C'],
      ['ICS2K261425', 'Muhammed Bishr E'],
      ['ICS2K261426', 'Muhammed Sinan A'],
    ],
  },
  {
    className: '9th',
    batch: 'Batch 13',
    entries: [
      ['ICS2K251301', 'Muhammed Ziyad. K T'],
      ['ICS2K251302', 'Muhammed Mirshad'],
      ['ICS2K251303', 'Muhammed Hamdan'],
      ['ICS2K251304', 'Muhammed Shibil. TM'],
      ['ICS2K251305', 'Muhammed Saneeh. OK'],
      ['ICS2K251306', 'Muhammed Sabith'],
      ['ICS2K251307', 'Muhammed Raihan M'],
      ['ICS2K251308', 'Muhammed Jasir C P'],
      ['ICS2K251309', 'Muhammed Moonis'],
      ['ICS2K251310', 'Muhammed Shaheem.K'],
      ['ICS2K251311', 'Muhammed Sirajudheen.P'],
      ['ICS2K251312', 'Yaseen Mahsood. NT'],
      ['ICS2K251313', 'Muhammed Mubarak. AP'],
      ['ICS2K251314', 'Muhammed Shamveel. CP'],
      ['ICS2K251315', 'Shuhaib'],
      ['ICS2K251316', 'Muhammed Rilsh. KT'],
      ['ICS2K251317', 'Muhammed Shaheem. M'],
      ['ICS2K251318', 'Muhammed Adnan. E'],
      ['ICS2K251319', 'Abdul Hadi.K'],
      ['ICS2K251320', 'Muhammed Sahl. TH'],
      ['ICS2K251321', 'Muhammed Adil'],
      ['ICS2K251322', 'Saadudheen. K'],
      ['ICS2K251323', 'Safwan'],
      ['ICS2K251324', 'Muhammed Hashim. T'],
      ['ICS2K251325', "Muhammed Mis'hab"],
    ],
  },
  {
    className: '10th',
    batch: 'Batch 12',
    entries: [
      ['ICS2K241201', 'Ahmed Shammas. K'],
      ['ICS2K241202', 'Muhammed Fathah. EK'],
      ['ICS2K241203', 'Muhammed Shammas. M'],
      ['ICS2K241204', 'Muhammed Sahl. P'],
      ['ICS2K241205', 'Faris Aboobacker. KK'],
      ['ICS2K241206', 'Muhammed Anshif Ali. P'],
      ['ICS2K241207', 'Muhammed Rashad. K'],
      ['ICS2K241208', 'Muhammed Nabhan. P'],
      ['ICS2K241209', 'Muhammed Nihal. PK'],
      ['ICS2K241210', 'Muhammed Shahid. AP'],
      ['ICS2K241211', 'Muhammed Rajl. K'],
      ['ICS2K241212', 'Ruwais Ahmed. MP'],
      ['ICS2K241213', 'Muhammed Saeed. V'],
      ['ICS2K241214', 'Shamnad. C'],
      ['ICS2K241215', 'Ahmed Yasir. PV'],
      ['ICS2K241216', 'Muhammed Sinan. KP'],
      ['ICS2K241217', 'Muhammed Dilshad. NP'],
      ['ICS2K241218', 'Muhammed Abdul Vajid. K'],
      ['ICS2K241219', 'Jan Fishan. KP'],
      ['ICS2K241220', 'Muhammed Swalih. EK'],
      ['ICS2K241221', 'Muhammed Razi. TK'],
      ['ICS2K241222', 'Fadi Hassan. KM'],
      ['ICS2K241223', 'Muhammed Faheem. M'],
      ['ICS2K241224', 'Muhammed Ashmil. MP'],
      ['ICS2K241225', 'Sayyid Jazeel. P'],
      ['ICS2K241226', 'Muhammed Nashmil. PK'],
      ['ICS2K241227', 'Muhammed Saleeth. K'],
      ['ICS2K241228', 'Hamid Saeed. P'],
    ],
  },
  {
    className: 'HS 1',
    batch: 'Batch 11',
    entries: [
      ['ICS2K231101', 'Ahmed Ziyad. K'],
      ['ICS2K231102', 'Ismaeel Faheem. MP'],
      ['ICS2K231103', 'Muhammed Aslam. NM'],
      ['ICS2K231104', 'Muhammed Farhan. V'],
      ['ICS2K231105', 'Muhammed Saeed. P'],
      ['ICS2K231106', 'Muhammed Sinan. P'],
      ['ICS2K231107', 'Muhammed Hibathullah. P'],
      ['ICS2K231108', 'Muhammed Shammas. P'],
      ['ICS2K231109', 'Sayyid Muhammed Mihdhar. KP'],
      ['ICS2K231110', 'Muhammed Shibil. P'],
      ['ICS2K231111', 'Muhammed Althaf. P'],
      ['ICS2K231112', 'Afnan Faris. M'],
      ['ICS2K231113', 'Muhammed Mubeen. T'],
      ['ICS2K231114', 'Muhammed Shamil. KK'],
      ['ICS2K231115', 'Muhammed Afham. P'],
      ['ICS2K231116', 'Muhammed Ihsan. TK'],
      ['ICS2K231117', 'Muhammed Minhaj. KM'],
      ['ICS2K231118', 'Muhammed Swabeeh. T'],
      ['ICS2K231119', 'Muhammed Bishal. P'],
      ['ICS2K231120', 'Muhammed Hashir'],
    ],
  },
  {
    className: 'HS 2A',
    batch: 'Batch 10',
    entries: [
      ['ICS2K221001', 'Mihraz. VP'],
      ['ICS2K221002', 'Muhammed Sinan. P'],
      ['ICS2K221003', 'Muhammed Jawad. KT'],
      ['ICS2K221004', 'Ahmed Haseeb. K'],
      ['ICS2K221005', 'Muhammed Mashir. T'],
      ['ICS2K221006', 'Minhaj. AK'],
      ['ICS2K221007', 'Muhammed Sinan. K'],
      ['ICS2K221008', 'Ziyad. K'],
      ['ICS2K221009', 'Muhammed Shafi. V'],
      ['ICS2K221010', 'Ali Haider. TM'],
      ['ICS2K221011', 'Muhammed Shamil. P'],
      ['ICS2K221012', 'Muhammed Sajeed. C'],
      ['ICS2K221013', 'Muhammed Mubeen. V'],
      ['ICS2K221014', 'Muhammed Hafnas. M'],
      ['ICS2K221015', 'Muhammed Asim Aboobacker. NM'],
      ['ICS2K221016', 'Muhammed Midlaj. P'],
      ['ICS2K221017', 'Midlaj. AK'],
      ['ICS2K221018', 'Muhammed Jawad. CP'],
      ['ICS2K221019', 'Muhammed Sinan. K'],
      ['ICS2K221020', 'Muhammed Farhan. PC'],
      ['ICS2K221021', 'Arshad KK'],
      ['ICS2K221022', 'Muhammed Swalih'],
    ],
  },
  {
    className: 'HS 2B',
    batch: 'Batch 10',
    entries: [
      ['ICS2K251001', 'Sahd. PK'],
      ['ICS2K251002', 'Shibil Yashid. K'],
      ['ICS2K251003', "Muhammed Sa'ad"],
      ['ICS2K251004', 'Jaseem. P'],
      ['ICS2K251005', 'Ahmed Arif Fawaz'],
    ],
  },
  {
    className: 'BS 1',
    batch: 'Batch 09',
    entries: [
      ['ICS2K210901', 'Muhammed Rabeeh. C'],
      ['ICS2K210902', "Muhammed Sa'ad. KM"],
      ['ICS2K210903', 'Saeed Ahmed. KM'],
      ['ICS2K240904', 'Muhammed Rafeeh. KA'],
      ['ICS2K210905', 'Muhammed Mulaffar. NM'],
      ['ICS2K210906', 'Muhammed Shamil. AP'],
      ['ICS2K210907', 'Muhammed Shiyas. TM'],
      ['ICS2K210908', 'Muhammed Sahl. E'],
      ['ICS2K210909', 'Muhammed Musthafa. T'],
      ['ICS2K210910', 'Nooh. P'],
      ['ICS2K210911', 'Muhammed Shammas. P'],
      ['ICS2K210912', 'Muhammed Muhsin. V'],
      ['ICS2K210913', 'Mueenudheen. PK'],
      ['ICS2K210914', 'Muhammed Faiz. P'],
      ['ICS2K210915', 'Muhammed Sinan. K'],
      ['ICS2K210916', 'Fazlul Haq. K'],
      ['ICS2K240917', 'Muhammed Haseeb. A'],
      ['ICS2K210918', 'Muhammed Faiz. K'],
      ['ICS2K210919', 'Bishrul Hafi. PP'],
      ['ICS2K240920', 'Muhammed Jazeel. T'],
      ['ICS2K250921', 'Muhammed Ashiq. A'],
      ['ICS2K250922', 'Ahmed Yaseen'],
    ],
  },
  {
    className: 'BS 2',
    batch: 'Batch 08',
    entries: [
      ['ICS2K200801', 'Muhammed Hibathullah. K'],
      ['ICS2K230802', 'Muhammed Muzammil. MK'],
      ['ICS2K200803', 'Muhammed Shabeeb. P'],
      ['ICS2K200804', 'Jabir Hussain. M'],
      ['ICS2K200805', 'Muhammed Uvais. AK'],
      ['ICS2K200806', 'Muhammed Mubashir. V'],
      ['ICS2K230807', 'Sayyid Fazlu Rahman. VP'],
    ],
  },
  {
    className: 'BS 3',
    batch: 'Batch 07',
    entries: [
      ['ICS2K190701', 'Muhammed Junaid. P'],
      ['ICS2K190702', 'Muhammed Saeed. M'],
      ['ICS2K190703', 'Muhammed Ajmal. PK'],
      ['ICS2K190704', 'Muhammed Hisan. K'],
      ['ICS2K190705', 'Muhammed Juraij. BP'],
      ['ICS2K190706', 'Muhammed Shahid. M'],
    ],
  },
  {
    className: 'BS 4',
    batch: 'Batch 06',
    entries: [
      ['ICS2K220601', 'Muhammed Sinan. NT'],
      ['ICS2K180602', 'Abdul Bais. V'],
      ['ICS2K180603', 'Muhammed Jawad. TP'],
      ['ICS2K180604', 'Muhammed Faiz. M'],
      ['ICS2K180605', 'Muhammed Saadullah. K'],
      ['ICS2K180606', 'Muhammed Midhlaj. V'],
      ['ICS2K180607', 'Muhammed Bishr. MK'],
      ['ICS2K180608', 'Muhammed Dilshad. K'],
      ['ICS2K180609', 'Muhammed Rafi. V'],
      ['ICS2K180610', 'Muhammed Shafaf. T'],
      ['ICS2K180611', 'Muhammed Rizwan. K'],
      ['ICS2K180612', 'Muhammed Nizam. TA'],
      ['ICS2K180613', 'Shahid Ahmed. P'],
      ['ICS2K180614', 'Muhammed Salman. TM'],
      ['ICS2K180615', 'Muhammed Sabith. PK'],
    ],
  },
  {
    className: 'BS 5',
    batch: 'Batch 05',
    entries: [
      ['ICS2K170501', 'Ahmed Swalih. N'],
      ['ICS2K170502', 'Muhammed Jalaludheen. MP'],
      ['ICS2K170503', 'Muhammed Jouhar Saheel. TK'],
      ['ICS2K170504', 'Muhammed Muslih. MV'],
      ['ICS2K170505', 'Muhammed Shabeer. MPT'],
    ],
  },
]

export const ALL_MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const

export const ALL_MONTH_SHORT_NAMES = [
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

export type MonthMeta = {
  id: string
  month: string
  shortMonth: string
  year: number
  calendarDays: number
  officialHolidayDays: number
  officialHolidayNote: string
  baseDays: number
}

export function getDaysInMonth(year: number, monthIndex0: number): number {
  return new Date(year, monthIndex0 + 1, 0).getDate()
}

export function toMonthId(year: number, monthNumber: number): string {
  const safeMonth = Math.max(1, Math.min(12, Math.floor(monthNumber)))
  return `${year}-${String(safeMonth).padStart(2, '0')}`
}

export function parseMonthId(monthId: string): { year: number; monthNumber: number } {
  const match = /^(\d{4})-(\d{1,2})$/.exec((monthId || '').trim())
  if (match) {
    const year = Number(match[1])
    const monthNumber = Math.max(1, Math.min(12, Number(match[2])))
    if (Number.isFinite(year) && year >= 2000 && year <= 2100) {
      return { year, monthNumber }
    }
  }
  const now = new Date()
  return { year: now.getFullYear(), monthNumber: now.getMonth() + 1 }
}

export function getAvailableYears(extraYears: number[] = []): number[] {
  const currentYear = new Date().getFullYear()
  const startYear = Math.min(2020, currentYear - 5)
  const endYear = Math.max(2050, currentYear + 25)
  const set = new Set<number>()
  for (let y = startYear; y <= endYear; y++) {
    set.add(y)
  }
  for (const extra of extraYears) {
    if (Number.isFinite(extra) && extra >= 1900 && extra <= 2199) {
      set.add(Math.floor(extra))
    }
  }
  return Array.from(set).sort((a, b) => a - b)
}

export function buildMonthMetaForId(monthId: string): MonthMeta {
  const { year, monthNumber } = parseMonthId(monthId)
  const idx = monthNumber - 1
  return {
    id: toMonthId(year, monthNumber),
    month: ALL_MONTH_NAMES[idx],
    shortMonth: ALL_MONTH_SHORT_NAMES[idx],
    year,
    calendarDays: getDaysInMonth(year, idx),
    officialHolidayDays: 0,
    officialHolidayNote: 'No official holidays announced yet',
    baseDays: 0,
  }
}

export function getYearMonthsMeta(year: number): MonthMeta[] {
  return Array.from({ length: 12 }, (_, idx) => buildMonthMetaForId(toMonthId(year, idx + 1)))
}

export const MONTHS_META: MonthMeta[] = [
  {
    id: '2026-06',
    month: 'June',
    shortMonth: 'Jun',
    year: 2026,
    calendarDays: 30,
    officialHolidayDays: 0,
    officialHolidayNote: 'No official holidays announced yet',
    baseDays: 0,
  },
  {
    id: '2026-07',
    month: 'July',
    shortMonth: 'Jul',
    year: 2026,
    calendarDays: 31,
    officialHolidayDays: 0,
    officialHolidayNote: 'No official holidays announced yet',
    baseDays: 0,
  },
  {
    id: '2026-08',
    month: 'August',
    shortMonth: 'Aug',
    year: 2026,
    calendarDays: 31,
    officialHolidayDays: 0,
    officialHolidayNote: 'No official holidays announced yet',
    baseDays: 0,
  },
  {
    id: '2026-09',
    month: 'September',
    shortMonth: 'Sep',
    year: 2026,
    calendarDays: 30,
    officialHolidayDays: 0,
    officialHolidayNote: 'No official holidays announced yet',
    baseDays: 0,
  },
  {
    id: '2026-10',
    month: 'October',
    shortMonth: 'Oct',
    year: 2026,
    calendarDays: 31,
    officialHolidayDays: 0,
    officialHolidayNote: 'No official holidays announced yet',
    baseDays: 0,
  },
  {
    id: '2026-11',
    month: 'November',
    shortMonth: 'Nov',
    year: 2026,
    calendarDays: 30,
    officialHolidayDays: 0,
    officialHolidayNote: 'No official holidays announced yet',
    baseDays: 0,
  },
  {
    id: '2026-12',
    month: 'December',
    shortMonth: 'Dec',
    year: 2026,
    calendarDays: 31,
    officialHolidayDays: 0,
    officialHolidayNote: 'No official holidays announced yet',
    baseDays: 0,
  },
  {
    id: '2027-01',
    month: 'January',
    shortMonth: 'Jan',
    year: 2027,
    calendarDays: 31,
    officialHolidayDays: 0,
    officialHolidayNote: 'No official holidays announced yet',
    baseDays: 0,
  },
  {
    id: '2027-02',
    month: 'February',
    shortMonth: 'Feb',
    year: 2027,
    calendarDays: 28,
    officialHolidayDays: 0,
    officialHolidayNote: 'No official holidays announced yet',
    baseDays: 0,
  },
  {
    id: '2027-03',
    month: 'March',
    shortMonth: 'Mar',
    year: 2027,
    calendarDays: 31,
    officialHolidayDays: 0,
    officialHolidayNote: 'No official holidays announced yet',
    baseDays: 0,
  },
  {
    id: '2027-04',
    month: 'April',
    shortMonth: 'Apr',
    year: 2027,
    calendarDays: 30,
    officialHolidayDays: 0,
    officialHolidayNote: 'No official holidays announced yet',
    baseDays: 0,
  },
  {
    id: '2027-05',
    month: 'May',
    shortMonth: 'May',
    year: 2027,
    calendarDays: 31,
    officialHolidayDays: 0,
    officialHolidayNote: 'No official holidays announced yet',
    baseDays: 0,
  },
]

export function buildStudentMonthlyAttendance(_seedIndex: number): {
  monthlyAttendance: MonthlyAttendance[]
  attendance: { present: number; absent: number; leave: number }
} {
  const monthlyAttendance: MonthlyAttendance[] = MONTHS_META.map((m) => ({
    id: m.id,
    month: m.month,
    shortMonth: m.shortMonth,
    year: m.year,
    calendarDays: m.calendarDays,
    openDays: m.calendarDays,
    closedDays: 0,
    officialHolidayDays: 0,
    officialHolidayNote: m.officialHolidayNote,
    workingDays: 0,
    workingDaysExcluded: 0,
    scheduledWorkingDays: 0,
    fridayDays: 0,
    workingDaysLeaveNote: '',
    present: 0,
    absent: 0,
    leave: 0,
  }))

  return {
    monthlyAttendance,
    attendance: {
      present: 0,
      absent: 0,
      leave: 0,
    },
  }
}

export const students: Student[] = (() => {
  const list: Student[] = []
  let counter = 1
  for (const group of RAW_CLASS_ROSTERS) {
    for (const [admissionNo, name] of group.entries) {
      const { monthlyAttendance, attendance } = buildStudentMonthlyAttendance(counter)
      list.push({
        id: `std-${counter}`,
        name,
        firstName: name,
        className: group.className,
        batch: group.batch,
        admissionNo,
        avatarUrl: STUDENT_AVATAR_BY_ADMISSION_NO[admissionNo],
        attendance,
        monthlyAttendance,
      })
      counter++
    }
  }
  return list
})()

export function normalizeAdmissionKey(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
}

export function findStudentByAdmissionNo(identifier: string): Student | undefined {
  const rawCleaned = normalizeAdmissionKey(identifier)
  if (!rawCleaned) return undefined

  // Support legacy HS 2B "01" batch code in IDs (e.g. ICS2K250101 -> ICS2K251001)
  const cleaned = rawCleaned
    .replace(/2K2501(\d{2})$/, '2K2510$1')
    .replace(/^2501(\d{2})$/, '2510$1')

  // 1. Exact alphanumeric match without dots (e.g., "ICS2K261401")
  const exactMatch = students.find((s) => normalizeAdmissionKey(s.admissionNo) === cleaned)
  if (exactMatch) return exactMatch

  // 2. Match without "ICS" prefix (e.g., "2K261401")
  const withoutIcs = students.find(
    (s) => normalizeAdmissionKey(s.admissionNo).replace(/^ICS/, '') === cleaned,
  )
  if (withoutIcs) return withoutIcs

  // 3. Match digits only (e.g., "2261401" or "261401")
  const digitsOnlyMatch = students.find((s) => {
    const allDigits = s.admissionNo.replace(/[^0-9]/g, '') // e.g. "2261401"
    const yearBatchRollDigits = allDigits.replace(/^2/, '') // e.g. "261401"
    return cleaned === allDigits || cleaned === yearBatchRollDigits
  })
  return digitsOnlyMatch
}
