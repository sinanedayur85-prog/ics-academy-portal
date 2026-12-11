export interface ParsedJamiaMonthMeta {
  monthNumber: number
  monthNameArabic: string
  monthId: string
}

export interface ParsedJamiaMonthlyPlanCell {
  monthNumber: number
  monthNameArabic: string
  monthId: string
  fromChapter: string
  toChapter: string
  totalPages: number
  isRevisionOrExam: boolean
  rawText?: string
}

export interface ParsedJamiaSubjectRow {
  subjectName: string
  kitabName: string
  monthlyPlans: ParsedJamiaMonthlyPlanCell[]
}

export interface ParsedJamiaSyllabusResult {
  modelUsed: string
  detectedHeader: string
  detectedSemester: 1 | 2
  months: ParsedJamiaMonthMeta[]
  subjects: ParsedJamiaSubjectRow[]
}

export function detectArabicMonthNumber(rawMonth: string | number): number | null
export function resolveMonthIdForSemester(
  monthNumber: number,
  semester: number,
  startYear: number,
): string
export function parseJamiaSyllabusDocument(params: {
  fileBase64: string
  mimeType: string
  className?: string
  semester?: number
  startYear?: number
}): Promise<ParsedJamiaSyllabusResult>
