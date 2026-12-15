export type SupremeScholarProfile = {
  id: string
  name: string
  malayalamName: string
  honorificTitle: string
  designation: string
  valiyaBatches: string[]
  specialization: string
  description: string
  isClassUsthad: false
  hasLoginId: false
}

/**
 * Supreme Scholar & Patron above all Usthads at ICS Academy Manhappatta:
 * SHAIKHUNA HAMZA USTHAD (Shaikhuna Manhappatta Hamza Usthad)
 * - Never a Class Usthad and does NOT require a Login ID.
 * - Teaches classes in the two senior ("VALIYA") batches: BS 5 • Batch 05 & BS 4 • Batch 06 (appears in Timetables).
 */
export const SHAIKHUNA_HAMZA_USTHAD: SupremeScholarProfile = {
  id: 'shaikhuna-hamza-usthad',
  name: 'Shaikhuna Manhappatta Hamza Usthad',
  malayalamName: 'Shaikhuna Manhappatta Hamza Usthad',
  honorificTitle: 'SHAIKHUNA HAMZA USTHAD',
  designation: 'Supreme Scholar & Chief Mudarris',
  valiyaBatches: ['BS 5', 'BS 4'],
  specialization: 'Sahih al-Bukhari, Tuhfat al-Muhtaj & Senior Valiya Dars',
  description:
    'Supreme Scholar and Chief Mudarris above all Usthads. Teaches senior classes in the two senior classes (BS 5 & BS 4).',
  isClassUsthad: false,
  hasLoginId: false,
}

export type InstitutionManagerProfile = {
  id: string
  usthadId?: string
  staffId: string
  defaultPassword: string
  name: string
  arabicName: string
  designation: string
  roleSummary: string
  isClassUsthad: false
  takesClasses: true
  hasLoginId: true
  isAssistantManager?: boolean
}

/**
 * Institution Manager at ICS Academy Manhappatta:
 * الأستاذ نعيم الثقافي (Usthad Muhammed Naeem Saqafi — Manager)
 * - Runs and oversees the institution via the Institution Portal (oversight + Principal, Swadr & Staff Secretary appointment).
 * - Also appears in the Arabic Timetable Usthad dropdown as الأستاذ نعيم الثقافي.
 */
export const ACADEMY_MANAGER: InstitutionManagerProfile = {
  id: 'manager-naeem-saqafi',
  staffId: 'MGR-001',
  defaultPassword: 'ICS@Naeem2026',
  name: 'Usthad Naeem Saqafi',
  arabicName: 'الأستاذ نعيم الثقافي',
  designation: 'Manager • ICS Academy & Da’wa College Manhappatta',
  roleSummary:
    'Institution Manager overseeing administration, Principal & Staff Secretary governance at ICS Academy & Da’wa College Manhappatta.',
  isClassUsthad: false,
  takesClasses: true,
  hasLoginId: true,
}

/**
 * Assistant Institution Manager at ICS Academy Manhappatta:
 * الأستاذ علاء الدين الأحسني (Usthad Alavudheen Ahsani — Assistant Manager & Class Usthad BS 2)
 * - Full Institution Dashboard access & management authority alongside Usthad Naeem Saqafi.
 * - Can sign in directly via Institution Portal (UST-08 / AMGR-001) or switch 1-tap from Usthad Portal.
 */
export const ACADEMY_ASSISTANT_MANAGER: InstitutionManagerProfile = {
  id: 'manager-alavudheen-ahsani',
  usthadId: 'usthad-08',
  staffId: 'UST-08',
  defaultPassword: '',
  name: 'Usthad Alavudheen Ahsani',
  arabicName: 'الأستاذ علاء الدين الأحسني',
  designation: 'Assistant Manager • ICS Academy & Da’wa College Manhappatta',
  roleSummary:
    'Assistant Institution Manager & Class Usthad (BS 2) with full Institution Portal oversight, Principal, Swadr & Staff Secretary management.',
  isClassUsthad: false,
  takesClasses: true,
  hasLoginId: true,
  isAssistantManager: true,
}

export type ClassUsthad = {
  id: string
  staffId: string
  name: string
  shortName: string
  avatarUrl?: string
  designation: string
  institutionalRole?: 'Principal' | 'Swadr' | 'Class Usthad'
  isPrincipalRole?: boolean
  isAssistantManagerRole?: boolean
  teachingBatches?: string[]
  className: string
  fullClassLabel: string
  batch: string
  batchCode: string
  specialization: string
}

/**
 * The 10 Official Teaching & Class Usthads of ICS Academy Manhappatta
 * (Excludes SHAIKHUNA HAMZA USTHAD and Manager Usthad Muhammed Naeem Saqafi,
 * as neither of them are Class Usthads or have Login IDs).
 */
export const OFFICIAL_CLASS_USTHADS: ClassUsthad[] = [
  {
    id: 'usthad-07',
    staffId: 'UST-07',
    name: 'Usthad Yasir Ahsani',
    shortName: 'Usthad Yasir Ahsani',
    avatarUrl: '/images/yasir-usthad.jpg',
    designation: 'Principal & Class Usthad',
    institutionalRole: 'Principal',
    isPrincipalRole: true,
    teachingBatches: ['BS 3', 'BS 1'],
    className: 'BS 3',
    fullClassLabel: 'Class BS 3',
    batch: 'Batch 07',
    batchCode: '07',
    specialization: 'Principal • Shafi’i Jurisprudence & Jam’ al-Jawami’',
  },
  {
    id: 'usthad-05',
    staffId: 'UST-05',
    name: 'Usthad Hafiz Fazlul Abid Naeemi',
    shortName: 'Usthad Hafiz Fazlul Abid Naeemi',
    designation: 'Swadr & Class Usthad',
    institutionalRole: 'Swadr',
    teachingBatches: ['BS 5'],
    className: 'BS 5',
    fullClassLabel: 'Class BS 5',
    batch: 'Batch 05',
    batchCode: '05',
    specialization: 'Swadr • Qur’an Hifz, Tafsir & Usul al-Fiqh',
  },
  {
    id: 'usthad-06',
    staffId: 'UST-06',
    name: 'Usthad Razaq Saqafi',
    shortName: 'Usthad Razaq Saqafi',
    designation: 'Class Usthad',
    institutionalRole: 'Class Usthad',
    teachingBatches: ['BS 4', 'HS 2A', 'HS 2B'],
    className: 'BS 4',
    fullClassLabel: 'Class BS 4',
    batch: 'Batch 06',
    batchCode: '06',
    specialization: 'Qatr al-Nada, Tafsir & Arabic Literature',
  },
  {
    id: 'usthad-11',
    staffId: 'UST-11',
    name: 'Usthad Musthafa Saqafi',
    shortName: 'Usthad Musthafa Saqafi',
    designation: 'Class Usthad',
    institutionalRole: 'Class Usthad',
    teachingBatches: ['HS 1'],
    className: 'HS 1',
    fullClassLabel: 'Class HS 1',
    batch: 'Batch 11',
    batchCode: '11',
    specialization: 'Mahalli & Mishkat al-Masabih',
  },
  {
    id: 'usthad-12',
    staffId: 'UST-12',
    name: 'Usthad Favaz Saqafi',
    shortName: 'Usthad Favaz Saqafi',
    designation: 'Class Usthad',
    institutionalRole: 'Class Usthad',
    teachingBatches: ['10th'],
    className: '10th',
    fullClassLabel: 'Class 10th',
    batch: 'Batch 12',
    batchCode: '12',
    specialization: 'Alfiyyah Ibn Malik & Balaghah',
  },
  {
    id: 'usthad-13',
    staffId: 'UST-13',
    name: 'Usthad Midlaj Ahsani',
    shortName: 'Usthad Midlaj Ahsani',
    designation: 'Class Usthad',
    institutionalRole: 'Class Usthad',
    teachingBatches: ['9th'],
    className: '9th',
    fullClassLabel: 'Class 9th',
    batch: 'Batch 13',
    batchCode: '13',
    specialization: 'Tafsir al-Jalalayn & Islamic History',
  },
  {
    id: 'usthad-14',
    staffId: 'UST-14',
    name: 'Usthad Hashim Saqafi',
    shortName: 'Usthad Hashim Saqafi',
    designation: 'Class Usthad',
    institutionalRole: 'Class Usthad',
    teachingBatches: ['8th'],
    className: '8th',
    fullClassLabel: 'Class 8th',
    batch: 'Batch 14',
    batchCode: '14',
    specialization: 'Fiqh & Foundation Sarf',
  },
  {
    id: 'usthad-08',
    staffId: 'UST-08',
    name: 'Usthad Alavudheen Ahsani',
    shortName: 'Usthad Alavudheen Ahsani',
    designation: 'Assistant Manager & Class Usthad',
    institutionalRole: 'Class Usthad',
    isAssistantManagerRole: true,
    teachingBatches: ['BS 2'],
    className: 'BS 2',
    fullClassLabel: 'Class BS 2',
    batch: 'Batch 08',
    batchCode: '08',
    specialization: 'Assistant Manager • Nahw & Classical Sarf',
  },
  {
    id: 'usthad-09',
    staffId: 'UST-09',
    name: 'Usthad Asif Saqafi',
    shortName: 'Usthad Asif Saqafi',
    designation: 'Teaching Usthad',
    institutionalRole: 'Class Usthad',
    teachingBatches: [],
    className: '10th',
    fullClassLabel: 'Teaching Usthad',
    batch: 'High School',
    batchCode: '09',
    specialization: 'Fath al-Mu’in & Hadith Studies',
  },
  {
    id: 'usthad-15',
    staffId: 'UST-15',
    name: 'Usthad Abdul Haseeb Saqafi',
    shortName: 'Usthad Abdul Haseeb Saqafi',
    designation: 'Teaching Usthad',
    institutionalRole: 'Class Usthad',
    teachingBatches: [],
    className: 'BS 4',
    fullClassLabel: 'Teaching Usthad',
    batch: 'BS Degree',
    batchCode: '15',
    specialization: 'Al Bahs & Thuhfathul Ikhvan',
  },
]

/**
 * Per-class Class Usthad mapping across the 11 classes (using ONLY the Official Class Usthads;
 * neither SHAIKHUNA HAMZA USTHAD nor Manager Usthad Muhammed Naeem Saqafi is ever a Class Usthad).
 */
export const CLASS_USTHADS: ClassUsthad[] = [
  OFFICIAL_CLASS_USTHADS[1], // BS 5 (Batch 05) — Usthad Hafiz Fazlul Abid Naeemi (Swadr, UST-05)
  OFFICIAL_CLASS_USTHADS[2], // BS 4 (Batch 06) — Usthad Razaq Saqafi (UST-06)
  OFFICIAL_CLASS_USTHADS[0], // BS 3 (Batch 07) — Usthad Muhammed Yasir Ahsani (Principal & Class Usthad, UST-07)
  OFFICIAL_CLASS_USTHADS[7], // BS 2 (Batch 08) — Usthad Alavudheen Ahsani (UST-08)
  {
    id: 'usthad-07-bs1',
    staffId: 'UST-07',
    name: 'Usthad Yasir Ahsani',
    shortName: 'Usthad Yasir Ahsani',
    avatarUrl: '/images/yasir-usthad.jpg',
    designation: 'Principal & Class Usthad',
    institutionalRole: 'Principal',
    isPrincipalRole: true,
    teachingBatches: ['BS 3', 'BS 1'],
    className: 'BS 1',
    fullClassLabel: 'Class BS 1',
    batch: 'Batch 09',
    batchCode: '09',
    specialization: 'Principal • Shafi’i Jurisprudence & Jam’ al-Jawami’',
  }, // BS 1 (Batch 09) — Usthad Muhammed Yasir Ahsani (Principal & Class Usthad, UST-07)
  {
    id: 'usthad-06-hs2a',
    staffId: 'UST-06',
    name: 'Usthad Razaq Saqafi',
    shortName: 'Usthad Razaq Saqafi',
    designation: 'Class Usthad',
    institutionalRole: 'Class Usthad',
    teachingBatches: ['BS 4', 'HS 2A', 'HS 2B'],
    className: 'HS 2A',
    fullClassLabel: 'Class HS 2A',
    batch: 'Batch 10',
    batchCode: '10',
    specialization: 'Qatr al-Nada, Tafsir & Arabic Literature',
  },
  {
    id: 'usthad-06-hs2b',
    staffId: 'UST-06',
    name: 'Usthad Razaq Saqafi',
    shortName: 'Usthad Razaq Saqafi',
    designation: 'Class Usthad',
    institutionalRole: 'Class Usthad',
    teachingBatches: ['BS 4', 'HS 2A', 'HS 2B'],
    className: 'HS 2B',
    fullClassLabel: 'Class HS 2B',
    batch: 'Batch 10',
    batchCode: '10',
    specialization: 'Qatr al-Nada, Tafsir & Arabic Literature',
  },
  OFFICIAL_CLASS_USTHADS[3], // HS 1 (Batch 11) — Usthad Muhammed Musthafa Saqafi (UST-11)
  OFFICIAL_CLASS_USTHADS[4], // 10th (Batch 12) — Usthad Favaz Saqafi (UST-12)
  OFFICIAL_CLASS_USTHADS[5], // 9th (Batch 13) — Usthad Midlaj Ahsani (UST-13)
  OFFICIAL_CLASS_USTHADS[6], // 8th (Batch 14) — Usthad Muhammed Hashim Saqafi (UST-14) ONLY
]
