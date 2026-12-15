import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {
  buildRecordedPeriodAlarmKey,
  getUnrecordedSlotsForDate,
  isPeriodAttendanceRecorded,
} from '../../components/dashboard/period-attendance-helpers'
import {
  buildRecordedPeriodKey,
  sanitizeAlarmSchedulePayload,
} from '../../api/_push-web-store.js'
import { evaluateScheduleAlarmsForIstClock } from '../../api/_alarm-evaluator.js'
import { runTestSuite } from './test-env'

function makeSampleSchedule(overrides: Record<string, unknown> = {}) {
  return {
    actorId: 'usthad-07',
    originalActorId: 'usthad-07',
    actorName: 'Usthad Yasir Ahsani',
    slots: [
      {
        startMinutes: 6 * 60 + 30, // 06:30 AM
        timeRange: '6:30 am – 7:15 am',
        classes: [
          {
            className: 'BS 3',
            periodIndex: 1,
            periodLabel: 'Period 1',
            subject: 'المنهاج الصغير',
          },
        ],
      },
      {
        startMinutes: 8 * 60, // 08:00 AM
        timeRange: '8:00 am – 8:45 am',
        classes: [
          {
            className: 'BS 1',
            periodIndex: 2,
            periodLabel: 'Period 2',
            subject: 'الإنشاء',
          },
        ],
      },
    ],
    holidays: [],
    settings: {
      classAlarmEnabled: true,
      tenMinOrbitVoiceEnabled: true,
      fivePmArabicCheckEnabled: true,
      durationSeconds: 30,
      onLeaveDateKey: '',
    },
    recordedTodayDateKey: '',
    recordedTodayKeys: [],
    ...overrides,
  }
}

function makeIstClock(hour: number, minute: number, dateKey = '2026-12-09') {
  const [y, m, d] = dateKey.split('-').map((n) => Number.parseInt(n, 10))
  // Construct matching UTC ms for IST (+05:30)
  const utcMs = Date.UTC(y, m - 1, d, hour, minute) - 5.5 * 60 * 60 * 1000
  return {
    dateKey,
    weekday: 'Wed',
    hour,
    minute,
    minuteOfDay: hour * 60 + minute,
    nowMs: utcMs,
  }
}

export async function runFivePmAlarmSuppressionTests(): Promise<number> {
  return await runTestSuite('5:00 PM Alarm & Cross-Platform Suppression Flow', [
    {
      name: 'STRICT SUPPRESSION: suppresses 5:00 PM Arabic check when all periods are recorded in RTDB',
      fn: () => {
        const schedule = makeSampleSchedule()
        const ist = makeIstClock(17, 5) // 5:05 PM IST
        const recordedPeriodsSet = new Set(['BS_3__1', 'BS_1__2'])

        const result = evaluateScheduleAlarmsForIstClock({
          schedule,
          ist,
          recordedPeriodsSet,
          firedSet: new Set(),
        })

        assert.equal(result.pendingDayClasses.length, 0)
        assert.equal(result.eventsToDispatch.length, 0)
        assert.equal(result.dedupMarks.length, 0)
      },
    },
    {
      name: 'FIRES ONLY FOR MISSED CLASSES: triggers 5:00 PM Arabic check listing strictly unrecorded period(s)',
      fn: () => {
        const schedule = makeSampleSchedule()
        const ist = makeIstClock(17, 2) // 5:02 PM IST
        // Period 1 (BS 3) was recorded by Class Leader; Period 2 (BS 1) was missed
        const recordedPeriodsSet = new Set(['BS_3__1'])

        const result = evaluateScheduleAlarmsForIstClock({
          schedule,
          ist,
          recordedPeriodsSet,
          firedSet: new Set(),
        })

        assert.equal(result.pendingDayClasses.length, 1)
        assert.equal(result.pendingDayClasses[0].className, 'BS 1')
        assert.equal(result.eventsToDispatch.length, 1)

        const ev = result.eventsToDispatch[0]
        assert.equal(ev.alarmKind, 'five-pm-arabic')
        assert.equal(ev.title, 'هل أخذت الدرس اليوم؟')
        assert.equal(ev.classLabel, 'BS 1')
        assert.ok(ev.hrefYes.includes('class=BS%201') && ev.hrefYes.includes('period=2'))
        assert.ok(ev.hrefNo.includes('action=not_held'))
      },
    },
    {
      name: 'merges same-day device-synced recordedTodayKeys, while ignoring stale previous-day recordedTodayKeys',
      fn: () => {
        const ist = makeIstClock(17, 10, '2026-12-09')

        // Same-day device sync completes the remaining period -> 5 PM suppressed
        const sameDaySchedule = makeSampleSchedule({
          recordedTodayDateKey: '2026-12-09',
          recordedTodayKeys: ['BS_1__2'],
        })
        const resSameDay = evaluateScheduleAlarmsForIstClock({
          schedule: sameDaySchedule,
          ist,
          recordedPeriodsSet: new Set(['BS_3__1']),
          firedSet: new Set(),
        })
        assert.equal(resSameDay.eventsToDispatch.length, 0, 'Same-day device sync must suppress 5 PM check')

        // Stale yesterday recordedTodayDateKey must NOT suppress today's 5 PM check
        const staleDaySchedule = makeSampleSchedule({
          recordedTodayDateKey: '2026-12-08',
          recordedTodayKeys: ['BS_3__1', 'BS_1__2'],
        })
        const resStale = evaluateScheduleAlarmsForIstClock({
          schedule: staleDaySchedule,
          ist,
          recordedPeriodsSet: new Set(['BS_3__1']),
          firedSet: new Set(),
        })
        assert.equal(resStale.eventsToDispatch.length, 1, 'Stale yesterday keys must not suppress today')
        assert.equal(resStale.eventsToDispatch[0].alarmKind, 'five-pm-arabic')
      },
    },
    {
      name: 'suppresses ALL alarms (class-start, +10m, and 5:00 PM) when Usthad is on registered Leave today',
      fn: () => {
        const schedule = makeSampleSchedule({
          settings: {
            classAlarmEnabled: true,
            tenMinOrbitVoiceEnabled: true,
            fivePmArabicCheckEnabled: true,
            durationSeconds: 30,
            onLeaveDateKey: '2026-12-09',
          },
        })

        const atClassStart = evaluateScheduleAlarmsForIstClock({
          schedule,
          ist: makeIstClock(6, 30, '2026-12-09'),
          recordedPeriodsSet: new Set(),
          firedSet: new Set(),
        })
        assert.equal(atClassStart.skippedReason, 'usthad-on-leave')
        assert.equal(atClassStart.eventsToDispatch.length, 0)

        const atFivePm = evaluateScheduleAlarmsForIstClock({
          schedule,
          ist: makeIstClock(17, 0, '2026-12-09'),
          recordedPeriodsSet: new Set(),
          firedSet: new Set(),
        })
        assert.equal(atFivePm.skippedReason, 'usthad-on-leave')
        assert.equal(atFivePm.eventsToDispatch.length, 0)
      },
    },
    {
      name: 'suppresses 5:00 PM alarm when all classes are covered by an Official Holiday, and scopes partial holidays properly',
      fn: () => {
        const ist = makeIstClock(17, 5, '2026-12-09')
        const fullHoliday = {
          departureMs: ist.nowMs - 6 * 60 * 60 * 1000,
          returnMs: ist.nowMs + 24 * 60 * 60 * 1000,
          targetClasses: ['ALL'],
        }

        const allHolidayRes = evaluateScheduleAlarmsForIstClock({
          schedule: makeSampleSchedule({ holidays: [fullHoliday] }),
          ist,
          recordedPeriodsSet: new Set(),
          firedSet: new Set(),
        })
        assert.equal(allHolidayRes.pendingDayClasses.length, 0)
        assert.equal(allHolidayRes.eventsToDispatch.length, 0)

        // Holiday ONLY for BS 3 -> BS 1 is still open and unrecorded, so 5 PM fires ONLY for BS 1
        const bs3OnlyHoliday = {
          departureMs: ist.nowMs - 6 * 60 * 60 * 1000,
          returnMs: ist.nowMs + 24 * 60 * 60 * 1000,
          targetClasses: ['BS 3'],
        }
        const partialHolidayRes = evaluateScheduleAlarmsForIstClock({
          schedule: makeSampleSchedule({ holidays: [bs3OnlyHoliday] }),
          ist,
          recordedPeriodsSet: new Set(),
          firedSet: new Set(),
        })
        assert.equal(partialHolidayRes.eventsToDispatch.length, 1)
        assert.equal(partialHolidayRes.eventsToDispatch[0].classLabel, 'BS 1')
      },
    },
    {
      name: 'respects fivePmArabicCheckEnabled=false setting and deduplicates repeated cron ticks in 5:00–5:45 PM window',
      fn: () => {
        const disabledSchedule = makeSampleSchedule({
          settings: {
            classAlarmEnabled: true,
            tenMinOrbitVoiceEnabled: true,
            fivePmArabicCheckEnabled: false,
            durationSeconds: 30,
          },
        })
        const disabledRes = evaluateScheduleAlarmsForIstClock({
          schedule: disabledSchedule,
          ist: makeIstClock(17, 0),
          recordedPeriodsSet: new Set(),
          firedSet: new Set(),
        })
        assert.equal(disabledRes.eventsToDispatch.length, 0)

        // Enabled schedule: first tick at 5:00 PM fires, second tick at 5:15 PM is deduplicated
        const enabledSchedule = makeSampleSchedule()
        const sharedFiredSet = new Set<string>()
        const firstTick = evaluateScheduleAlarmsForIstClock({
          schedule: enabledSchedule,
          ist: makeIstClock(17, 0),
          recordedPeriodsSet: new Set(),
          firedSet: sharedFiredSet,
        })
        assert.equal(firstTick.eventsToDispatch.length, 1)

        const secondTick = evaluateScheduleAlarmsForIstClock({
          schedule: enabledSchedule,
          ist: makeIstClock(17, 15),
          recordedPeriodsSet: new Set(),
          firedSet: sharedFiredSet,
        })
        assert.equal(secondTick.eventsToDispatch.length, 0, 'Dedup set must prevent duplicate 5 PM alarm')

        // Outside window (4:59 PM and 5:46 PM) -> must not fire 5 PM alarm
        const beforeWindow = evaluateScheduleAlarmsForIstClock({
          schedule: enabledSchedule,
          ist: makeIstClock(16, 59),
          recordedPeriodsSet: new Set(),
          firedSet: new Set(),
        })
        assert.equal(beforeWindow.eventsToDispatch.length, 0)

        const afterWindow = evaluateScheduleAlarmsForIstClock({
          schedule: enabledSchedule,
          ist: makeIstClock(17, 46),
          recordedPeriodsSet: new Set(),
          firedSet: new Set(),
        })
        assert.equal(afterWindow.eventsToDispatch.length, 0)
      },
    },
    {
      name: 'suppresses Class-Start and +10m Attendance Reminder when period is already recorded',
      fn: () => {
        const schedule = makeSampleSchedule()
        // At 6:42 AM (within both 6:30 start catchup AND 6:40 +10m catchup), BS 3 Period 1 is already recorded
        const res = evaluateScheduleAlarmsForIstClock({
          schedule,
          ist: makeIstClock(6, 42),
          recordedPeriodsSet: new Set(['BS_3__1']),
          firedSet: new Set(),
        })
        assert.equal(res.eventsToDispatch.length, 0, 'Already-recorded period must suppress start & +10m alarms')

        // Without recording, both class-start and +10m fire at 6:42 AM
        const resUnrecorded = evaluateScheduleAlarmsForIstClock({
          schedule,
          ist: makeIstClock(6, 42),
          recordedPeriodsSet: new Set(),
          firedSet: new Set(),
        })
        const kinds = resUnrecorded.eventsToDispatch.map((e) => e.alarmKind)
        assert.deepEqual(kinds, ['class-start', 'ten-min-reminder'])
      },
    },
    {
      name: 'maintains exact cross-platform key parity between Client TS, Server JS, and Android Java',
      fn: () => {
        const samples: Array<[string, number, string]> = [
          ['BS 1', 2, 'BS_1__2'],
          ['Class BS 3 • Batch 07', 1, 'BS_3__1'],
          ['Class HS 2A', 4, 'HS_2A__4'],
          ['8th', 5, '8TH__5'],
        ]
        for (const [cls, period, expected] of samples) {
          assert.equal(buildRecordedPeriodAlarmKey(cls, period), expected)
          // Server strips "Class " prefix; normalize batch suffix the same way client sync sends it
          const baseClass = cls.split('•')[0].trim()
          assert.equal(buildRecordedPeriodKey(baseClass, period), expected)
        }

        // Client pending-slot filter parity
        const slots = [
          { className: 'BS 3', periodIndex: 1 },
          { className: 'BS 1', periodIndex: 2 },
        ]
        assert.equal(isPeriodAttendanceRecorded({}, '2026-12-09', 'BS 3', 1, ['BS_3__1']), true)
        assert.equal(getUnrecordedSlotsForDate(slots, {}, '2026-12-09', ['BS_3__1', 'BS_1__2']).length, 0)

        // Android native ClassAlarmScheduler verifies RTDB __recordedPeriods before ringing alarms
        const schedulerJava = fs.readFileSync(
          path.resolve('android-native/java/com/icsacademy/manhappatta/ClassAlarmScheduler.java'),
          'utf8',
        )
        assert.ok(
          schedulerJava.includes('__recordedPeriods'),
          'Android ClassAlarmScheduler must check RTDB __recordedPeriods before ringing',
        )
      },
    },
    {
      name: 'sanitizes synced Usthad alarm schedule payloads and rejects non-staff actor IDs',
      fn: () => {
        assert.equal(sanitizeAlarmSchedulePayload({ actorId: 'std-bs1-01', slots: [] }), null)
        assert.equal(sanitizeAlarmSchedulePayload({ actorId: 'hack', slots: [] }), null)

        const clean = sanitizeAlarmSchedulePayload({
          actorId: 'principal-01',
          actorName: 'Principal Yasir',
          slots: [
            {
              startMinutes: 390,
              timeRange: '6:30 am – 7:15 am',
              classes: [{ className: 'BS 3', periodIndex: 1, periodLabel: 'Period 1', subject: 'Fiqh' }],
            },
          ],
          settings: {
            fivePmArabicCheckEnabled: false,
            onLeaveDateKey: '2026-12-09',
            durationSeconds: 45,
          },
          recordedTodayDateKey: '2026-12-09',
          recordedTodayKeys: ['bs_3__1', 'BS_3__1'],
        })
        assert.ok(clean)
        assert.equal(clean.actorId, 'usthad-07')
        assert.equal(clean.settings.fivePmArabicCheckEnabled, false)
        assert.equal(clean.settings.onLeaveDateKey, '2026-12-09')
        assert.equal(clean.settings.durationSeconds, 45)
        assert.deepEqual(clean.recordedTodayKeys, ['BS_3__1'])
      },
    },
    {
      name: 'enforces Uthman Taha Arabic font, pure black transparent ICS logo, and unified Android alarms without re-firing',
      fn: () => {
        const alarmActivityJava = fs.readFileSync(
          path.resolve('android-native/java/com/icsacademy/manhappatta/ClassAlarmActivity.java'),
          'utf8',
        )
        const incomingCallJava = fs.readFileSync(
          path.resolve('android-native/java/com/icsacademy/manhappatta/IncomingCallActivity.java'),
          'utf8',
        )
        const schedulerJava = fs.readFileSync(
          path.resolve('android-native/java/com/icsacademy/manhappatta/ClassAlarmScheduler.java'),
          'utf8',
        )
        const receiverJava = fs.readFileSync(
          path.resolve('android-native/java/com/icsacademy/manhappatta/ClassAlarmReceiver.java'),
          'utf8',
        )
        const mainActivityJava = fs.readFileSync(
          path.resolve('android-native/java/com/icsacademy/manhappatta/MainActivity.java'),
          'utf8',
        )
        const workflowYml = fs.readFileSync(
          path.resolve('.github/workflows/build-apk.yml'),
          'utf8',
        )
        const alarmTsx = fs.readFileSync(
          path.resolve('components/usthad-class-alarm.tsx'),
          'utf8',
        )

        // All native popups use KFGQPC Uthman Taha Naskh (never ElMessiri) and transparent ICS logo on black circle
        assert.ok(alarmActivityJava.includes('fonts/UthmanTN1-Bold.ttf'))
        assert.ok(alarmActivityJava.includes('fonts/UthmanTN1-Regular.ttf'))
        assert.ok(!alarmActivityJava.includes('ElMessiri'))
        assert.ok(alarmActivityJava.includes('R.drawable.ics_logo_transparent'))
        assert.ok(alarmActivityJava.includes('Color.BLACK'))

        assert.ok(incomingCallJava.includes('fonts/UthmanTN1-Bold.ttf'))
        assert.ok(incomingCallJava.includes('fonts/UthmanTN1-Regular.ttf'))
        assert.ok(incomingCallJava.includes('R.drawable.ics_logo_transparent'))
        assert.ok(incomingCallJava.includes('Color.BLACK'))

        // APK build workflow bundles Uthman Taha fonts, transparent logo drawable, and translucent overlay theme
        assert.ok(workflowYml.includes('UthmanTN1-Regular.ttf'))
        assert.ok(workflowYml.includes('UthmanTN1-Bold.ttf'))
        assert.ok(workflowYml.includes('ics_logo_transparent.png'))
        assert.ok(workflowYml.includes('AppTheme.AlarmOverlay'))

        // Native alarm hrefs must NEVER include alarmPopup=1 so opening from an alarm never re-opens a duplicate popup
        assert.ok(!schedulerJava.includes('alarmPopup=1'))
        assert.ok(!receiverJava.includes('alarmPopup=1'))

        // MainActivity bridge exposes shared native deduplication store to WebView
        assert.ok(mainActivityJava.includes('getNativeDeliveredNotificationIdsJson'))
        assert.ok(mainActivityJava.includes('markNativeNotificationSeen'))

        // WebView alarm evaluator yields to native Android AlarmManager + ClassAlarmActivity & never shows in-app top Orbit banner
        assert.ok(alarmTsx.includes('if (hasNativeAndroidScheduler) return'))
        assert.ok(alarmTsx.includes('if (onAndroidApk && !isManualPreview)'))
        assert.ok(!alarmTsx.includes('tenMinNotice'))

        // Native Android +10m reminder fetches/caches & plays the real Gemini Orbit Arabic voice (not just chime/system TTS)
        const alarmServiceJava = fs.readFileSync(
          path.resolve('android-native/java/com/icsacademy/manhappatta/ClassAlarmService.java'),
          'utf8',
        )
        assert.ok(alarmServiceJava.includes('https://ics-academy-manhappatta.vercel.app/api/ai/tts'))
        assert.ok(!alarmServiceJava.includes('icsacademymanhappatta.vercel.app'))
        assert.ok(alarmServiceJava.includes('"Orbit"'))
        assert.ok(alarmServiceJava.includes('fetchOrLoadCachedOrbitVoiceFile'))
        assert.ok(alarmServiceJava.includes('prefetchOrbitVoiceForScheduleAsync'))
        assert.ok(alarmActivityJava.includes('fetchOrLoadCachedOrbitVoiceFile'))
        assert.ok(schedulerJava.includes('prefetchOrbitVoiceForScheduleAsync'))
      },
    },
  ])
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runFivePmAlarmSuppressionTests()
    .then((count) => {
      console.log(`\n5:00 PM Alarm Suppression Suite: ${count} passed`)
    })
    .catch((err) => {
      console.error(err)
      process.exit(1)
    })
}
