import {
  getActiveStaffSecretaryUsthadId,
  isUsthadAssignedClassUsthadOfBatch,
  type ClassUsthad,
} from '@/components/dashboard/data'

export interface SyllabusRowDraftComparable {
  fromChapter: string
  toChapter: string
  totalPages: number
  completedPages: number
  remarks: string
}

export function getSemesterForMonthId(monthId: string, fallbackSemester: 1 | 2): 1 | 2 {
  const match = /^\d{4}-(\d{2})$/.exec(String(monthId || '').trim())
  if (!match) return fallbackSemester
  const m = Number(match[1])
  if (m >= 6 && m <= 11) return 1
  if (m === 12 || (m >= 1 && m <= 5)) return 2
  return fallbackSemester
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
