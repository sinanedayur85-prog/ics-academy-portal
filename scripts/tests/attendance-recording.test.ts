import assert from 'node:assert/strict'
import {
  clampAttendanceDateToToday,
  deletePeriodAttendanceSubmission,
  ensureCleanLaunchStorage,
  getAttendancePeriodTimeLockStatus,
  getEffectiveMonthAttendanceForId,
  getEffectiveStudentAttendance,
  isAttendanceDateInFuture,
  loadCampusNotifications,
  loadDeletedPeriodKeys,
  loadPeriodAttendanceSubmissions,
  PERIOD_ATTENDANCE_STORAGE_KEY,
  savePeriodAttendanceSubmissions,
  students,
  type PeriodAttendanceSubmission,
} from '../../components/dashboard/data'
import { installIsolatedBrowserHarness, runTestSuite } from './test-env'

function makeSampleSubmission(
  overrides: Partial<PeriodAttendanceSubmission> = {},
): PeriodAttendanceSubmission {
  const date = overrides.date ?? '2026-12-09'
  const className = overrides.className ?? 'BS 3'
  const periodIndex = overrides.periodIndex ?? 1
  return {
    key: `${date}__${className}__${periodIndex}`,
    date,
    className,
    periodIndex,
    periodLabel: `Period ${periodIndex}`,
    periodTime: '6:30 am – 7:15 am',
    subject: 'المنهاج الصغير',
    teacher: 'الأستاذ ياسر الأحسني',
    submittedByLeaderId: 'usthad-07',
    submittedByName: 'Usthad Yasir Ahsani',
    submittedByRole: 'Usthad',
    submittedAt: '2026-12-09T01:35:00.000Z',
    records: {},
    reasons: {},
    sessionStatus: 'conducted',
    ...overrides,
  }
}

export async function runAttendanceRecordingTests(): Promise<number> {
  const harness = installIsolatedBrowserHarness()
  try {
    const bs3Students = students.filter((s) => s.className === 'BS 3')
    assert.ok(bs3Students.length >= 3, 'Expected at least 3 BS 3 students in campus roster')
    const [stuA, stuB, stuC] = bs3Students

    return await runTestSuite('Attendance Recording Flow', [
      {
        name: 'saves a new period attendance submission, emits UI sync events, and creates a campus notification',
        fn: () => {
          harness.reset()
          const sub = makeSampleSubmission({
            records: {
              [stuA.id]: 'present',
              [stuB.id]: 'absent',
              [stuC.id]: 'leave',
            },
            reasons: {
              [stuB.id]: 'Sick / Rest in Hostel',
              [stuC.id]: 'Home Visit / Family Need',
            },
          })

          savePeriodAttendanceSubmissions({ [sub.key]: sub })

          const loaded = loadPeriodAttendanceSubmissions()
          assert.ok(loaded[sub.key], 'Expected saved submission in localStorage')
          assert.equal(loaded[sub.key].records[stuA.id], 'present')
          assert.equal(loaded[sub.key].records[stuB.id], 'absent')
          assert.equal(loaded[sub.key].records[stuC.id], 'leave')
          assert.equal(loaded[sub.key].reasons?.[stuB.id], 'Sick / Rest in Hostel')

          const eventTypes = harness.events.map((e) => e.type)
          assert.ok(eventTypes.includes('ics-period-attendance-updated'))
          assert.ok(eventTypes.includes('ics-attendance-updated'))

          const notifications = loadCampusNotifications()
          assert.ok(
            notifications.some(
              (n) => n.type === 'period-attendance' && n.title.includes('Period 1') && n.title.includes('BS 3'),
            ),
            'Expected period-attendance notification to be stored',
          )
        },
      },
      {
        name: 'is idempotent when re-saving identical period attendance data (no duplicate events or notifications)',
        fn: () => {
          harness.reset()
          const sub = makeSampleSubmission({
            records: { [stuA.id]: 'present', [stuB.id]: 'present' },
          })
          savePeriodAttendanceSubmissions({ [sub.key]: sub })
          const notifCountAfterFirst = loadCampusNotifications().length
          harness.events.length = 0

          // Save identical clone again
          savePeriodAttendanceSubmissions({ [sub.key]: { ...sub, records: { ...sub.records } } })
          assert.equal(harness.events.length, 0, 'Identical re-save must not emit duplicate events')
          assert.equal(loadCampusNotifications().length, notifCountAfterFirst)
        },
      },
      {
        name: 'handles attendance corrections, Not Held status, and Substitute Usthad direct notifications',
        fn: () => {
          harness.reset()
          const initial = makeSampleSubmission({
            records: { [stuA.id]: 'absent', [stuB.id]: 'present' },
          })
          savePeriodAttendanceSubmissions({ [initial.key]: initial })

          // Correct student A from absent -> present and assign a substitute Usthad
          const updated = makeSampleSubmission({
            records: { [stuA.id]: 'present', [stuB.id]: 'present' },
            sessionStatus: 'substituted',
            lastEditedByName: 'Usthad Yasir Ahsani',
            lastEditedByRole: 'Principal',
            substituteUsthad: {
              usthadId: 'usthad-06',
              usthadName: 'Usthad Razaq Saqafi',
              assignedBy: 'Usthad Yasir Ahsani',
              assignedAt: '2026-12-09T02:00:00.000Z',
            },
          })
          savePeriodAttendanceSubmissions({ [updated.key]: updated })

          const loaded = loadPeriodAttendanceSubmissions()
          assert.equal(loaded[updated.key].records[stuA.id], 'present')
          assert.equal(loaded[updated.key].sessionStatus, 'substituted')
          assert.equal(loaded[updated.key].substituteUsthad?.usthadId, 'usthad-06')

          const notifications = loadCampusNotifications()
          assert.ok(
            notifications.some(
              (n) =>
                n.targetRecipientId === 'usthad-06' &&
                n.title.includes('Substitute Class') &&
                n.title.includes('BS 3'),
            ),
            'Expected direct substitute notification targeted to usthad-06',
          )
        },
      },
      {
        name: 'deletes period attendance with a tombstone key and clears tombstone if re-recorded later',
        fn: () => {
          harness.reset()
          const sub = makeSampleSubmission({
            records: { [stuA.id]: 'present' },
          })
          savePeriodAttendanceSubmissions({ [sub.key]: sub })
          assert.ok(loadPeriodAttendanceSubmissions()[sub.key])

          // Delete submission
          const afterDelete = deletePeriodAttendanceSubmission(sub.key, {
            name: 'Usthad Yasir Ahsani',
            role: 'Principal',
          })
          assert.equal(afterDelete[sub.key], undefined)
          assert.equal(loadPeriodAttendanceSubmissions()[sub.key], undefined)
          assert.ok(
            typeof loadDeletedPeriodKeys()[sub.key] === 'number',
            'Expected deletion tombstone timestamp to be stored',
          )

          // Re-record same period later -> tombstone must be cleared
          savePeriodAttendanceSubmissions({ [sub.key]: sub })
          assert.ok(loadPeriodAttendanceSubmissions()[sub.key])
          assert.equal(
            loadDeletedPeriodKeys()[sub.key],
            undefined,
            'Re-saving a deleted period must clear its tombstone',
          )
        },
      },
      {
        name: 'rolls up period submissions into monthly effective attendance and respects manual overrides',
        fn: () => {
          harness.reset()
          // Day 1: stuA present in 2 periods, stuB absent in Period 1 & present in Period 2, stuC on leave
          const day1p1 = makeSampleSubmission({
            date: '2026-12-08',
            periodIndex: 1,
            records: {
              [stuA.id]: 'present',
              [stuB.id]: 'absent',
              [stuC.id]: 'leave',
            },
          })
          const day1p2 = makeSampleSubmission({
            date: '2026-12-08',
            periodIndex: 2,
            records: {
              [stuA.id]: 'present',
              [stuB.id]: 'absent',
              [stuC.id]: 'leave',
            },
          })
          // Day 2: stuA present, stuB present, stuC present
          const day2p1 = makeSampleSubmission({
            date: '2026-12-09',
            periodIndex: 1,
            records: {
              [stuA.id]: 'present',
              [stuB.id]: 'present',
              [stuC.id]: 'present',
            },
          })

          savePeriodAttendanceSubmissions({
            [day1p1.key]: day1p1,
            [day1p2.key]: day1p2,
            [day2p1.key]: day2p1,
          })

          const decA = getEffectiveMonthAttendanceForId(stuA, '2026-12', {}, [])
          assert.equal(decA.present, 2)
          assert.equal(decA.absent, 0)
          assert.equal(decA.leave, 0)
          assert.equal(decA.workingDays, 2)

          const decB = getEffectiveMonthAttendanceForId(stuB, '2026-12', {}, [])
          assert.equal(decB.present, 1)
          assert.equal(decB.absent, 1)
          assert.equal(decB.workingDays, 2)

          const decC = getEffectiveMonthAttendanceForId(stuC, '2026-12', {}, [])
          assert.equal(decC.present, 1)
          assert.equal(decC.leave, 1)
          assert.equal(decC.workingDays, 2)

          // Manual override supersedes period rollup for that student-month
          const overrides = {
            [`${stuA.id}__2026-12`]: { present: 10, absent: 1, leave: 2 },
          }
          const summaryA = getEffectiveStudentAttendance(stuA, overrides, [], 2026)
          const decEntry = summaryA.monthlyAttendance.find((m) => m.id === '2026-12')
          assert.ok(decEntry)
          assert.equal(decEntry.present, 10)
          assert.equal(decEntry.absent, 1)
          assert.equal(decEntry.leave, 2)
        },
      },
      {
        name: 'enforces attendance date guards: allows today (24h) and past dates, blocks tomorrow & future dates',
        fn: () => {
          const fakeNow = new Date(2026, 11, 10, 6, 0, 0) // Dec 10, 2026 06:00 AM local
          assert.equal(isAttendanceDateInFuture('2026-12-09', fakeNow), false)
          assert.equal(isAttendanceDateInFuture('2026-12-10', fakeNow), false)
          assert.equal(isAttendanceDateInFuture('2026-12-11', fakeNow), true)

          assert.equal(clampAttendanceDateToToday('2026-12-15', fakeNow), '2026-12-10')
          assert.equal(clampAttendanceDateToToday('2026-12-08', fakeNow), '2026-12-08')

          // Even before a period's start time on TODAY, attendance must stay unlocked
          const todayLock = getAttendancePeriodTimeLockStatus('2026-12-10', '3:15 pm – 4:00 pm', fakeNow)
          assert.equal(todayLock.isLocked, false)
          assert.equal(todayLock.reason, null)

          // Tomorrow must be strictly locked
          const tomorrowLock = getAttendancePeriodTimeLockStatus('2026-12-11', '6:30 am – 7:15 am', fakeNow)
          assert.equal(tomorrowLock.isLocked, true)
          assert.equal(tomorrowLock.reason, 'future-date')
        },
      },
      {
        name: 'ensureCleanLaunchStorage preserves live v2 Firebase-synced attendance & leave keys on fresh install',
        fn: () => {
          harness.reset()
          harness.storage.delete('ics_official_launch_clean_v1')
          harness.storage.set(PERIOD_ATTENDANCE_STORAGE_KEY, JSON.stringify({ kept: true }))
          harness.storage.set('ics_leave_records_v2_std-bs3-01', JSON.stringify([{ id: 'lv1' }]))
          harness.storage.set('ics_leave_records_legacy_old', JSON.stringify([{ id: 'old' }]))

          ensureCleanLaunchStorage()

          assert.ok(harness.storage.get(PERIOD_ATTENDANCE_STORAGE_KEY), 'v2 attendance key must be preserved')
          assert.ok(harness.storage.get('ics_leave_records_v2_std-bs3-01'), 'v2 leave key must be preserved')
          assert.equal(
            harness.storage.get('ics_leave_records_legacy_old'),
            undefined,
            'legacy non-v2 key should be cleaned',
          )
        },
      },
    ])
  } finally {
    harness.restore()
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runAttendanceRecordingTests()
    .then((count) => {
      console.log(`\nAttendance Recording Suite: ${count} passed`)
    })
    .catch((err) => {
      console.error(err)
      process.exit(1)
    })
}
