/**
 * Pure, framework-independent domain helpers for class name normalization,
 * period attendance key encoding, alarm suppression, and 5:00 PM pending-period checks.
 */

export type PeriodSubmissionLike = {
  date: string
  className: string
  periodIndex: number
  sessionStatus?: string
}

export type ClassAlarmSlotLike = {
  className: string
  periodIndex: number
  dayOfWeek?: number
}

export function normalizeClassName(raw?: string): string {
  if (!raw) return ''
  if (raw === 'ALL') return 'ALL'
  return raw
    .split('•')[0]
    .replace(/^Class\s+/i, '')
    .trim()
}

export function buildRecordedPeriodAlarmKey(className: string, periodIndex: number): string {
  const normClass = normalizeClassName(className)
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
  const pIdx = Number(periodIndex) || 0
  if (!normClass || pIdx <= 0) return ''
  return `${normClass}__${pIdx}`
}

export function isPeriodAttendanceRecorded(
  submissions: Record<string, PeriodSubmissionLike | undefined> | null | undefined,
  dateKey: string,
  className: string,
  periodIndex: number,
  extraRecordedAlarmKeys?: Iterable<string>,
): boolean {
  if (!dateKey || !className || !periodIndex) return false
  const targetPIdx = Number(periodIndex) || 0
  const alarmKey = buildRecordedPeriodAlarmKey(className, targetPIdx)

  if (extraRecordedAlarmKeys && alarmKey) {
    for (const k of extraRecordedAlarmKeys) {
      if (k === alarmKey) return true
    }
  }

  if (!submissions) return false
  const exactKey = `${dateKey}__${className}__${targetPIdx}`
  if (submissions[exactKey]) return true

  const normTarget = normalizeClassName(className)
  for (const sub of Object.values(submissions)) {
    if (!sub) continue
    if (
      sub.date === dateKey &&
      Number(sub.periodIndex) === targetPIdx &&
      normalizeClassName(sub.className) === normTarget
    ) {
      return true
    }
  }
  return false
}

export function getUnrecordedSlotsForDate<T extends ClassAlarmSlotLike>(
  slots: readonly T[],
  submissions: Record<string, PeriodSubmissionLike | undefined> | null | undefined,
  dateKey: string,
  extraRecordedAlarmKeys?: Iterable<string>,
): T[] {
  const extraSet = extraRecordedAlarmKeys ? new Set(extraRecordedAlarmKeys) : undefined
  return slots.filter(
    (slot) => !isPeriodAttendanceRecorded(submissions, dateKey, slot.className, slot.periodIndex, extraSet),
  )
}
