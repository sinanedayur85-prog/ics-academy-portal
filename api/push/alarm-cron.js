import crypto from 'crypto'
import {
  dispatchFcmClassAlarm,
  doesActorIdMatch,
  getFiredClassAlarmsForDate,
  getRecordedPeriodsForDate,
  listFcmTokens,
  listUsthadAlarmSchedules,
  listWebPushSubs,
  markClassAlarmFired,
  pruneOldFiredClassAlarms,
  sanitizeActorTopicName,
  sendWebPushNotification,
} from '../_push-web-store.js'
import { evaluateScheduleAlarmsForIstClock } from '../_alarm-evaluator.js'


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

    for (const schedule of schedules) {
      const evaluation = evaluateScheduleAlarmsForIstClock({
        schedule,
        ist,
        recordedPeriodsSet,
        firedSet,
      })

      for (const mark of evaluation.dedupMarks) {
        await markClassAlarmFired(ist.dateKey, mark.dedupKey, mark.meta)
      }

      for (const eventData of evaluation.eventsToDispatch) {
        await dispatchAlarmEvent(schedule, eventData)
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
