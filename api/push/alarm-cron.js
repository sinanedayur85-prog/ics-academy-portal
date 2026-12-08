import crypto from 'crypto'
import {
  buildRecordedPeriodKey,
  dispatchFcmClassAlarm,
  doesActorIdMatch,
  getFiredClassAlarmsForDate,
  getRecordedPeriodsForDate,
  listFcmTokens,
  listUsthadAlarmSchedules,
  listWebPushSubs,
  markClassAlarmFired,
  normalizeClassLabel,
  pruneOldFiredClassAlarms,
  sanitizeActorTopicName,
  sendWebPushNotification,
} from '../_push-web-store.js'

// Catch-up window in minutes so both 1-minute crons (cron-job.org) and 5-minute crons (GitHub Actions,
// which can experience 10-20 min queue jitter) reliably fire every class alarm without ever firing twice.
const ALARM_CATCHUP_WINDOW_MINUTES = 25

function timingSafeEqualStr(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8')
  const bufB = Buffer.from(String(b || ''), 'utf8')
  if (bufA.length !== bufB.length || bufA.length === 0) return false
  return crypto.timingSafeEqual(bufA, bufB)
}

function isAuthorizedCronRequest(req) {
  const configuredSecret = (process.env.CRON_SECRET || '').trim()
  if (!configuredSecret) {
    // If no CRON_SECRET is configured yet, endpoint remains safe because it is strictly time-gated
    // to active IST class periods and idempotently deduplicated per (date, usthad, slot) in RTDB.
    return true
  }

  const authHeader = typeof req.headers?.authorization === 'string' ? req.headers.authorization.trim() : ''
  const bearerToken = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : ''
  const headerSecret = typeof req.headers?.['x-cron-secret'] === 'string' ? req.headers['x-cron-secret'].trim() : ''

  return (
    (bearerToken && timingSafeEqualStr(bearerToken, configuredSecret)) ||
    (headerSecret && timingSafeEqualStr(headerSecret, configuredSecret))
  )
}

function getCurrentIstClockParts() {
  const now = new Date()
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now)

  const map = {}
  for (const p of parts) {
    map[p.type] = p.value
  }
  const hour = Number.parseInt(map.hour || '0', 10) % 24
  const minute = Number.parseInt(map.minute || '0', 10)
  return {
    dateKey: `${map.year}-${map.month}-${map.day}`,
    weekday: map.weekday || '',
    hour,
    minute,
    minuteOfDay: hour * 60 + minute,
    nowMs: now.getTime(),
  }
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Content-Type', 'application/json')

  if (req.method !== 'GET' && req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method not allowed' })
    return
  }

  if (!isAuthorizedCronRequest(req)) {
    res.status(401).json({ ok: false, error: 'Unauthorized cron trigger.' })
    return
  }

  try {
    const ist = getCurrentIstClockParts()

    // Weekly academy holiday: Friday
    if (ist.weekday === 'Fri') {
      res.status(200).json({
        ok: true,
        skipped: 'friday',
        istDate: ist.dateKey,
        istTime: `${String(ist.hour).padStart(2, '0')}:${String(ist.minute).padStart(2, '0')}`,
      })
      return
    }

    const [schedules, firedSet, recordedPeriodsSet, allWebSubs, allFcmTokens] = await Promise.all([
      listUsthadAlarmSchedules(),
      getFiredClassAlarmsForDate(ist.dateKey),
      getRecordedPeriodsForDate(ist.dateKey),
      listWebPushSubs(),
      listFcmTokens(),
    ])

    let alarmsTriggered = 0
    let fcmSentTotal = 0
    let webPushSentTotal = 0
    const triggeredDetails = []

    async function dispatchAlarmEvent(schedule, eventData) {
      const matchingWebSubs = allWebSubs.filter((sub) =>
        doesActorIdMatch(sub.actorId, schedule.actorId),
      )

      const tokenSet = new Set()
      for (const rec of allFcmTokens) {
        if (doesActorIdMatch(rec.actorId, schedule.actorId)) {
          tokenSet.add(rec.token)
        }
      }
      const topicSet = new Set()
      const canonicalTopic = sanitizeActorTopicName(schedule.actorId)
      if (canonicalTopic) topicSet.add(canonicalTopic)
      const originalTopic = sanitizeActorTopicName(schedule.originalActorId)
      if (originalTopic) topicSet.add(originalTopic)
      if (schedule.actorId === 'usthad-07') {
        topicSet.add('ics_actor_principal-01')
      }

      const fcmTargets = [
        ...Array.from(tokenSet).map((tok) => ({ token: tok })),
        ...Array.from(topicSet).map((topic) => ({ topic })),
      ]

      const [webResults, fcmResult] = await Promise.all([
        Promise.allSettled(
          matchingWebSubs.map((sub) =>
            sendWebPushNotification(
              sub,
              {
                title: eventData.title,
                body: eventData.body,
                href: eventData.href,
                hrefYes: eventData.hrefYes || eventData.href,
                hrefNo: eventData.hrefNo || '',
                tag: eventData.notifId,
                notificationId: eventData.notifId,
                type: 'class-alarm',
                alarmKind: eventData.alarmKind,
                classLabel: eventData.classLabel,
                periodLabel: eventData.periodLabel,
                subject: eventData.subject,
                timeRange: eventData.timeRange,
                durationSeconds: eventData.durationSeconds,
                requireInteraction: true,
              },
              'high',
              180,
            ),
          ),
        ),
        dispatchFcmClassAlarm(
          fcmTargets,
          {
            title: eventData.title,
            body: eventData.body,
            href: eventData.href,
            hrefYes: eventData.hrefYes || eventData.href,
            hrefNo: eventData.hrefNo || '',
            tag: eventData.notifId,
            notificationId: eventData.notifId,
            alarmKind: eventData.alarmKind,
            classLabel: eventData.classLabel,
            periodLabel: eventData.periodLabel,
            subject: eventData.subject,
            timeRange: eventData.timeRange,
            durationSeconds: eventData.durationSeconds,
            recipientId: schedule.actorId,
          },
          180,
        ),
      ])

      const webSent = webResults.filter((r) => r.status === 'fulfilled' && r.value === true).length
      webPushSentTotal += webSent
      fcmSentTotal += fcmResult.sent
      alarmsTriggered += 1
      triggeredDetails.push({
        actorId: schedule.actorId,
        alarmKind: eventData.alarmKind,
        classLabel: eventData.classLabel,
        fcmSent: fcmResult.sent,
        webPushSent: webSent,
      })
    }

    function filterActiveClassesForToday(rawClasses, holidays) {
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

    for (const schedule of schedules) {
      const settings = schedule.settings || {
        classAlarmEnabled: true,
        tenMinOrbitVoiceEnabled: true,
        fivePmArabicCheckEnabled: true,
        durationSeconds: 30,
        onLeaveDateKey: '',
      }
      // Skip all alarms if Usthad is on registered leave today
      if (settings.onLeaveDateKey && settings.onLeaveDateKey === ist.dateKey) {
        continue
      }

      // Merge live RTDB recorded periods with any same-day recorded keys synced by the device
      const effectiveRecordedSet = new Set(recordedPeriodsSet)
      if (schedule.recordedTodayDateKey === ist.dateKey && Array.isArray(schedule.recordedTodayKeys)) {
        for (const rk of schedule.recordedTodayKeys) {
          if (typeof rk === 'string' && rk.trim()) {
            effectiveRecordedSet.add(rk.trim().toUpperCase())
          }
        }
      }
      const isClassPeriodRecorded = (cls) =>
        effectiveRecordedSet.has(buildRecordedPeriodKey(cls?.className, cls?.periodIndex))

      const pendingDayClasses = []

      for (const slot of schedule.slots) {
        const startMin = Number(slot?.startMinutes)
        if (!Number.isFinite(startMin)) continue

        const activeClasses = filterActiveClassesForToday(slot.classes, schedule.holidays)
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
            await markClassAlarmFired(ist.dateKey, dedupKey, {
              actorId: schedule.actorId,
              alarmKind: 'class-start',
              startMinutes: startMin,
              activeClassCount: unrecordedClasses.length,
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
              await dispatchAlarmEvent(schedule, {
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
            await markClassAlarmFired(ist.dateKey, dedupTenKey, {
              actorId: schedule.actorId,
              alarmKind: 'ten-min-reminder',
              startMinutes: startMin + 10,
              activeClassCount: unrecordedClasses.length,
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
              await dispatchAlarmEvent(schedule, {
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
        diffFivePm <= 45 &&
        pendingDayClasses.length > 0
      ) {
        const dedupFivePmKey = `${ist.dateKey}__${schedule.actorId}__fivepm`
        if (!firedSet.has(dedupFivePmKey)) {
          firedSet.add(dedupFivePmKey)
          await markClassAlarmFired(ist.dateKey, dedupFivePmKey, {
            actorId: schedule.actorId,
            alarmKind: 'five-pm-arabic',
            startMinutes: 17 * 60,
            activeClassCount: pendingDayClasses.length,
          })

          const primary = pendingDayClasses[0]
          const classLabel = Array.from(new Set(pendingDayClasses.map((c) => c.className))).join(' · ')
          const notifId = `fivepm_alarm_${schedule.actorId}_${ist.dateKey}`
          const hrefYes = `#usthad-attendance?class=${encodeURIComponent(primary.className)}&period=${primary.periodIndex}&action=mark&alarmPopup=1&alarmKind=five-pm-arabic`
          const hrefNo = `#usthad-attendance?class=${encodeURIComponent(primary.className)}&period=${primary.periodIndex}&action=not_held&alarmPopup=1&alarmKind=five-pm-arabic`
          await dispatchAlarmEvent(schedule, {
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
    }

    // Best-effort daily cleanup of fired dedup records older than 2 days
    if (ist.minute < 10) {
      await pruneOldFiredClassAlarms(ist.dateKey)
    }

    res.status(200).json({
      ok: true,
      istDate: ist.dateKey,
      istTime: `${String(ist.hour).padStart(2, '0')}:${String(ist.minute).padStart(2, '0')}`,
      checkedSchedules: schedules.length,
      alarmsTriggered,
      fcmSent: fcmSentTotal,
      webPushSent: webPushSentTotal,
      triggered: triggeredDetails,
    })
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Alarm cron dispatch failed.',
    })
  }
}
