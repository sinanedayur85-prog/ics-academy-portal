import { buildRecordedPeriodKey, normalizeClassLabel } from './_push-web-store.js'

// Catch-up window in minutes so both 1-minute crons (cron-job.org) and 5-minute crons (GitHub Actions,
// which can experience 10-20 min queue jitter) reliably fire every class alarm without ever firing twice.
export const ALARM_CATCHUP_WINDOW_MINUTES = 25
export const FIVE_PM_CHECK_WINDOW_MINUTES = 45

/**
 * Filters a slot's classes to only those scheduled for today that are NOT covered by an active holiday.
 */
export function filterActiveClassesForToday(rawClasses, holidays, ist) {
  return (Array.isArray(rawClasses) ? rawClasses : []).filter((cls) => {
    if (cls?.onlyForDateKey && cls.onlyForDateKey !== ist.dateKey) {
      return false
    }
    const normCls = normalizeClassLabel(cls?.className || '')
    if (!normCls) return false
    return !(holidays || []).some(
      (h) =>
        ist.nowMs >= Number(h.departureMs) &&
        ist.nowMs <= Number(h.returnMs) &&
        (!Array.isArray(h.targetClasses) ||
          h.targetClasses.length === 0 ||
          h.targetClasses.includes('ALL') ||
          h.targetClasses.includes(normCls)),
    )
  })
}

/**
 * Pure, deterministic evaluator for a single Usthad's alarm schedule at a given IST clock instant.
 * Computes:
 *  - Which dedup keys should be marked as evaluated/fired
 *  - Which alarm push events (class-start, ten-min-reminder, five-pm-arabic) should be dispatched
 *  - Enforces strict suppression when Usthad is on leave, all classes are on holiday,
 *    attendance is already recorded (via RTDB or same-day device sync), or setting is disabled.
 */
export function evaluateScheduleAlarmsForIstClock({
  schedule,
  ist,
  recordedPeriodsSet = new Set(),
  firedSet = new Set(),
}) {
  const settings = schedule?.settings || {
    classAlarmEnabled: true,
    tenMinOrbitVoiceEnabled: true,
    fivePmArabicCheckEnabled: true,
    durationSeconds: 30,
    onLeaveDateKey: '',
  }

  const dedupMarks = []
  const eventsToDispatch = []
  const pendingDayClasses = []

  // Skip all alarms if Usthad is on registered leave today
  if (settings.onLeaveDateKey && settings.onLeaveDateKey === ist.dateKey) {
    return {
      skippedReason: 'usthad-on-leave',
      pendingDayClasses,
      dedupMarks,
      eventsToDispatch,
    }
  }

  // Merge live RTDB recorded periods with any same-day recorded keys synced by the device
  const effectiveRecordedSet = new Set(recordedPeriodsSet)
  if (schedule?.recordedTodayDateKey === ist.dateKey && Array.isArray(schedule?.recordedTodayKeys)) {
    for (const rk of schedule.recordedTodayKeys) {
      if (typeof rk === 'string' && rk.trim()) {
        effectiveRecordedSet.add(rk.trim().toUpperCase())
      }
    }
  }

  const isClassPeriodRecorded = (cls) =>
    effectiveRecordedSet.has(buildRecordedPeriodKey(cls?.className, cls?.periodIndex))

  const slots = Array.isArray(schedule?.slots) ? schedule.slots : []

  for (const slot of slots) {
    const startMin = Number(slot?.startMinutes)
    if (!Number.isFinite(startMin)) continue

    const activeClasses = filterActiveClassesForToday(slot.classes, schedule?.holidays, ist)
    const unrecordedClasses = activeClasses.filter((cls) => !isClassPeriodRecorded(cls))
    if (unrecordedClasses.length > 0) {
      for (const c of unrecordedClasses) {
        pendingDayClasses.push({ ...c, timeRange: slot.timeRange || '' })
      }
    }

    // 1) Exact Class Start Alarm — skip completely if attendance was already recorded by Usthad or Leader
    const diffStart = ist.minuteOfDay - startMin
    if (
      settings.classAlarmEnabled !== false &&
      diffStart >= 0 &&
      diffStart <= ALARM_CATCHUP_WINDOW_MINUTES
    ) {
      const dedupKey = `${ist.dateKey}__${schedule.actorId}__${startMin}`
      if (!firedSet.has(dedupKey)) {
        firedSet.add(dedupKey)
        dedupMarks.push({
          dedupKey,
          meta: {
            actorId: schedule.actorId,
            alarmKind: 'class-start',
            startMinutes: startMin,
            activeClassCount: unrecordedClasses.length,
          },
        })

        if (unrecordedClasses.length > 0) {
          const primary = unrecordedClasses[0]
          const classLabel =
            unrecordedClasses.length > 1
              ? unrecordedClasses.map((c) => c.className).join(' & ')
              : primary.className
          const notifId = `class_alarm_${schedule.actorId}_${ist.dateKey}_${startMin}`
          const href = `#usthad-attendance?class=${encodeURIComponent(primary.className)}&period=${primary.periodIndex}&action=mark&alarmPopup=1&alarmKind=class-start`
          const hrefNo = `#usthad-attendance?class=${encodeURIComponent(primary.className)}&period=${primary.periodIndex}&action=not_held`
          eventsToDispatch.push({
            alarmKind: 'class-start',
            notifId,
            title: `Class Time • ${classLabel} (${primary.periodLabel})`,
            body: `${primary.subject} • ${slot.timeRange || ''}`.trim(),
            href,
            hrefYes: href,
            hrefNo,
            classLabel,
            periodLabel: primary.periodLabel || 'Period',
            subject: primary.subject || 'Class',
            timeRange: slot.timeRange || '',
            durationSeconds: settings.durationSeconds || 30,
          })
        }
      }
    }

    // 2) +10 Min Attendance Reminder / Arabic Orbit Voice — skip if attendance was already recorded
    const diffTenMin = ist.minuteOfDay - (startMin + 10)
    if (
      settings.tenMinOrbitVoiceEnabled !== false &&
      diffTenMin >= 0 &&
      diffTenMin <= ALARM_CATCHUP_WINDOW_MINUTES
    ) {
      const dedupTenKey = `${ist.dateKey}__${schedule.actorId}__tenmin_${startMin}`
      if (!firedSet.has(dedupTenKey)) {
        firedSet.add(dedupTenKey)
        dedupMarks.push({
          dedupKey: dedupTenKey,
          meta: {
            actorId: schedule.actorId,
            alarmKind: 'ten-min-reminder',
            startMinutes: startMin + 10,
            activeClassCount: unrecordedClasses.length,
          },
        })

        if (unrecordedClasses.length > 0) {
          const primary = unrecordedClasses[0]
          const classLabel =
            unrecordedClasses.length > 1
              ? unrecordedClasses.map((c) => c.className).join(' & ')
              : primary.className
          const notifId = `tenmin_alarm_${schedule.actorId}_${ist.dateKey}_${startMin}`
          const href = `#usthad-attendance?class=${encodeURIComponent(primary.className)}&period=${primary.periodIndex}&action=mark&alarmPopup=1&alarmKind=ten-min-reminder`
          const hrefNo = `#usthad-attendance?class=${encodeURIComponent(primary.className)}&period=${primary.periodIndex}&action=not_held`
          eventsToDispatch.push({
            alarmKind: 'ten-min-reminder',
            notifId,
            title: `تذكير الحضور • ${classLabel} (${primary.periodLabel})`,
            body: `هل سجّلت حضور الطلاب؟ • ${primary.subject} (${slot.timeRange || ''})`,
            href,
            hrefYes: href,
            hrefNo,
            classLabel,
            periodLabel: primary.periodLabel || 'Period',
            subject: primary.subject || 'Class',
            timeRange: slot.timeRange || '',
            durationSeconds: 15,
          })
        }
      }
    }
  }

  // 3) 5:00 PM Daily Arabic Attendance Check — ONLY trigger if at least one scheduled period today was missed
  const diffFivePm = ist.minuteOfDay - 17 * 60
  if (
    settings.fivePmArabicCheckEnabled !== false &&
    diffFivePm >= 0 &&
    diffFivePm <= FIVE_PM_CHECK_WINDOW_MINUTES &&
    pendingDayClasses.length > 0
  ) {
    const dedupFivePmKey = `${ist.dateKey}__${schedule.actorId}__fivepm`
    if (!firedSet.has(dedupFivePmKey)) {
      firedSet.add(dedupFivePmKey)
      dedupMarks.push({
        dedupKey: dedupFivePmKey,
        meta: {
          actorId: schedule.actorId,
          alarmKind: 'five-pm-arabic',
          startMinutes: 17 * 60,
          activeClassCount: pendingDayClasses.length,
        },
      })

      const primary = pendingDayClasses[0]
      const classLabel = Array.from(new Set(pendingDayClasses.map((c) => c.className))).join(' · ')
      const notifId = `fivepm_alarm_${schedule.actorId}_${ist.dateKey}`
      const hrefYes = `#usthad-attendance?class=${encodeURIComponent(primary.className)}&period=${primary.periodIndex}&action=mark&alarmPopup=1&alarmKind=five-pm-arabic`
      const hrefNo = `#usthad-attendance?class=${encodeURIComponent(primary.className)}&period=${primary.periodIndex}&action=not_held&alarmPopup=1&alarmKind=five-pm-arabic`
      eventsToDispatch.push({
        alarmKind: 'five-pm-arabic',
        notifId,
        title: 'هل أخذت الدرس اليوم؟',
        body: `${classLabel} — ${primary.subject} • اضغط نعم لتسجيل الحضور أو لا لتحديد (Not Held)`,
        href: hrefYes,
        hrefYes,
        hrefNo,
        classLabel,
        periodLabel: primary.periodLabel || 'Today',
        subject: primary.subject || 'Daily Attendance Check',
        timeRange: '5:00 PM Daily Check',
        durationSeconds: 30,
      })
    }
  }

  return {
    skippedReason: null,
    pendingDayClasses,
    dedupMarks,
    eventsToDispatch,
  }
}
