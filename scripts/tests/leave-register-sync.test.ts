import assert from 'node:assert/strict'
import {
  canUsthadManageLeaveForClass,
  fetchStudentLeavesFromRtdbRest,
  getActiveLeaveSortTimestampMs,
  getLeaveReturnCooldownStatus,
  getStudentLeaveExecutiveRecipientIds,
  getStudentLeavePrincipalOnlyRecipientIds,
  getUsthadActiveLeaveForDate,
  getUsthadRegisteredLeaveForPeriod,
  isLeaveDateTimeInFuture,
  LEAVE_RECORDS_UPDATED_EVENT,
  loadActiveOnLeaveStudentsForClass,
  loadActiveOnLeaveUsthads,
  loadStudentLeaveRecordsLocal,
  loadUsthadLeaveRecordsLocal,
  MIN_LEAVE_RETURN_COOLDOWN_MS,
  OFFICIAL_CLASS_USTHADS,
  pairLeaveAndReturnCycles,
  parseLeaveDateTimeToMs,
  saveStudentLeaveRecordsLocalAndSync,
  saveUsthadLeaveRecordsLocalAndSync,
  students,
  type UsthadLeaveEntry,
} from '../../components/dashboard/data'
import { installIsolatedBrowserHarness, runTestSuite } from './test-env'

export async function runLeaveRegisterSyncTests(): Promise<number> {
  const harness = installIsolatedBrowserHarness()
  try {
    const bs3Students = students.filter((s) => s.className === 'BS 3')
    assert.ok(bs3Students.length >= 2, 'Expected at least 2 BS 3 students')
    const [stu1, stu2] = bs3Students

    const principal = OFFICIAL_CLASS_USTHADS.find((u) => u.id === 'usthad-07')!
    const swadr = OFFICIAL_CLASS_USTHADS.find((u) => u.id === 'usthad-05')!
    const classUsthad8th = OFFICIAL_CLASS_USTHADS.find((u) => u.id === 'usthad-14')!
    const teachingOnlyUsthad = OFFICIAL_CLASS_USTHADS.find((u) => u.id === 'usthad-09')!

    return await runTestSuite('Leave Register & Return Sync Flow', [
      {
        name: 'registers a student leave departure, marks student actively On Leave for today+, and respects historical dates',
        fn: () => {
          harness.reset()
          const departureMs = new Date(2026, 11, 9, 9, 30, 0).getTime()
          saveStudentLeaveRecordsLocalAndSync(stu1.id, [
            {
              id: 'lv-dep-1',
              recordType: 'application',
              dateString: '09 Dec 2026',
              timeString: '09:30 AM',
              reason: 'Medical / Hospital Visit',
              createdAtMs: departureMs,
            },
          ])

          // Local persistence + UI event emission
          const stored = loadStudentLeaveRecordsLocal(stu1.id)
          assert.equal(stored.length, 1)
          assert.equal(stored[0].id, 'lv-dep-1')
          assert.ok(harness.events.some((e) => e.type === LEAVE_RECORDS_UPDATED_EVENT))

          // On departure date & later dates -> actively On Leave
          const activeDec9 = loadActiveOnLeaveStudentsForClass('BS 3', '2026-12-09')
          assert.ok(activeDec9[stu1.id], 'Student must be marked On Leave on departure date')
          assert.equal(activeDec9[stu1.id].reason, 'Medical / Hospital Visit')

          const activeDec10 = loadActiveOnLeaveStudentsForClass('BS 3', '2026-12-10')
          assert.ok(activeDec10[stu1.id], 'Student must remain On Leave on subsequent date until return')

          // Strictly before departure date -> must NOT retroactively mark On Leave
          const activeDec8 = loadActiveOnLeaveStudentsForClass('BS 3', '2026-12-08')
          assert.equal(
            activeDec8[stu1.id],
            undefined,
            'Historical date before leave began must not be marked On Leave',
          )
        },
      },
      {
        name: 'clears student from active On Leave immediately when Campus Return is synced',
        fn: () => {
          harness.reset()
          const depMs = new Date(2026, 11, 9, 9, 0, 0).getTime()
          const retMs = new Date(2026, 11, 10, 8, 15, 0).getTime()

          saveStudentLeaveRecordsLocalAndSync(stu1.id, [
            {
              id: 'lv-ret-1',
              recordType: 'return',
              dateString: '10 Dec 2026',
              timeString: '08:15 AM',
              reason: 'Returned to Campus',
              createdAtMs: retMs,
            },
            {
              id: 'lv-dep-1',
              recordType: 'application',
              dateString: '09 Dec 2026',
              timeString: '09:00 AM',
              reason: 'Home Visit / Family Need',
              createdAtMs: depMs,
            },
          ])

          const activeNow = loadActiveOnLeaveStudentsForClass('BS 3', '2026-12-10')
          assert.equal(
            activeNow[stu1.id],
            undefined,
            'Student with newer return record must be cleared from active On Leave list',
          )
        },
      },
      {
        name: 'hydrates cross-device RTDB student leave snapshots (both Array and Firebase object-map formats)',
        fn: async () => {
          harness.reset()
          const dep1Ms = new Date(2026, 11, 9, 10, 0, 0).getTime()
          const dep2Ms = new Date(2026, 11, 9, 11, 0, 0).getTime()
          const ret2Ms = new Date(2026, 11, 9, 16, 30, 0).getTime()

          // Simulate Firebase RTDB returning one student as Array and another as object-map {"0":..., "1":...}
          harness.setFetchResponder(async (url) => {
            assert.ok(url.includes('__studentLeaves.json'), `Unexpected REST URL: ${url}`)
            return new Response(
              JSON.stringify({
                [stu1.id]: {
                  studentId: stu1.id,
                  updatedAtMs: dep1Ms,
                  entries: [
                    {
                      id: 'rtdb-dep-1',
                      recordType: 'application',
                      dateString: '2026-12-09',
                      timeString: '10:00 AM',
                      reason: 'Official Outpass / Emergency',
                      createdAtMs: dep1Ms,
                    },
                  ],
                },
                [stu2.id]: {
                  studentId: stu2.id,
                  updatedAtMs: ret2Ms,
                  entries: {
                    '0': {
                      id: 'rtdb-dep-2',
                      recordType: 'application',
                      dateString: '2026-12-09',
                      timeString: '11:00 AM',
                      reason: 'Medical / Hospital Visit',
                      createdAtMs: dep2Ms,
                    },
                    '1': {
                      id: 'rtdb-ret-2',
                      recordType: 'return',
                      dateString: '2026-12-09',
                      timeString: '04:30 PM',
                      reason: 'Returned',
                      createdAtMs: ret2Ms,
                    },
                  },
                },
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            )
          })

          const ok = await fetchStudentLeavesFromRtdbRest(true)
          assert.equal(ok, true)
          assert.ok(harness.events.some((e) => e.type === LEAVE_RECORDS_UPDATED_EVENT))

          const active = loadActiveOnLeaveStudentsForClass('BS 3', '2026-12-09')
          assert.ok(active[stu1.id], 'stu1 should be active On Leave after RTDB sync')
          assert.equal(active[stu1.id].reason, 'Official Outpass / Emergency')
          assert.equal(
            active[stu2.id],
            undefined,
            'stu2 with object-map return entry should NOT be marked On Leave',
          )
        },
      },
      {
        name: 'syncs Usthad leave departure & campus return and resolves active leave by ID, object, and Arabic teacher name',
        fn: () => {
          harness.reset()
          const depEntry: UsthadLeaveEntry = {
            id: 'ulv-1',
            usthadId: 'usthad-06',
            usthadName: 'Usthad Razaq Saqafi',
            staffId: 'UST-06',
            recordType: 'application',
            dateString: '09 Dec 2026',
            timeString: '08:00 AM',
            reason: 'Home Visit / Family Need',
            details: '',
            createdAtMs: new Date(2026, 11, 9, 8, 0, 0).getTime(),
          }

          saveUsthadLeaveRecordsLocalAndSync('usthad-06', [depEntry])
          assert.equal(loadUsthadLeaveRecordsLocal('usthad-06').length, 1)

          const activeMap = loadActiveOnLeaveUsthads('2026-12-09', [])
          assert.ok(activeMap['usthad-06'], 'usthad-06 must appear in active Usthad leave map')
          assert.equal(activeMap['usthad-06'].reason, 'Home Visit / Family Need')

          // Resolve by Arabic timetable teacher name as well as canonical ID
          const byArabicName = getUsthadActiveLeaveForDate('الأستاذ عبد الرزاق الثقافي', '2026-12-09')
          assert.ok(byArabicName, 'Expected Usthad leave to resolve via Arabic timetable name')
          assert.equal(byArabicName.usthadId, 'usthad-06')

          // Historical date before Usthad left must return null
          const beforeLeave = getUsthadActiveLeaveForDate('usthad-06', '2026-12-08')
          assert.equal(beforeLeave, null)

          // Now record Campus Return -> active leave clears immediately
          const retEntry: UsthadLeaveEntry = {
            id: 'ulv-2',
            usthadId: 'usthad-06',
            usthadName: 'Usthad Razaq Saqafi',
            staffId: 'UST-06',
            recordType: 'return',
            dateString: '10 Dec 2026',
            timeString: '07:00 AM',
            reason: 'Returned to Campus',
            details: '',
            createdAtMs: new Date(2026, 11, 10, 7, 0, 0).getTime(),
          }
          saveUsthadLeaveRecordsLocalAndSync('usthad-06', [retEntry, depEntry])
          assert.equal(getUsthadActiveLeaveForDate('usthad-06', '2026-12-10'), null)
        },
      },
      {
        name: 'pairs Leave Departure + Campus Return cycles per person into unified cards sorted newest-first',
        fn: () => {
          const entries = [
            { id: 'a-dep-1', person: 'stu-1', recordType: 'application' as const, createdAtMs: 1_000 },
            { id: 'b-dep-1', person: 'stu-2', recordType: 'application' as const, createdAtMs: 2_000 },
            { id: 'a-ret-1', person: 'stu-1', recordType: 'return' as const, createdAtMs: 5_000 },
            { id: 'a-dep-2', person: 'stu-1', recordType: 'application' as const, createdAtMs: 8_000 },
            { id: 'c-ret-orphan', person: 'stu-3', recordType: 'return' as const, createdAtMs: 3_000 },
          ]

          const cycles = pairLeaveAndReturnCycles(entries, (e) => e.person)
          assert.equal(cycles.length, 4)

          // Sorted newest-first by latestAtMs: a-dep-2 (8000), a-dep-1+a-ret-1 (5000), c-ret-orphan (3000), b-dep-1 (2000)
          assert.equal(cycles[0].cycleId, 'a-dep-2')
          assert.equal(cycles[0].isReturned, false)

          assert.equal(cycles[1].cycleId, 'a-dep-1')
          assert.equal(cycles[1].isReturned, true)
          assert.equal(cycles[1].returnEntry?.id, 'a-ret-1')
          assert.equal(cycles[1].latestAtMs, 5_000)

          assert.equal(cycles[2].cycleId, 'c-ret-orphan')
          assert.equal(cycles[2].isReturned, true)
          assert.equal(cycles[2].departure, undefined)

          assert.equal(cycles[3].cycleId, 'b-dep-1')
          assert.equal(cycles[3].isReturned, false)
        },
      },
      {
        name: 'enforces 1-hour return cooldown, blocks future leave timestamps, and sorts active leaves newest-departed first',
        fn: () => {
          const depMs = parseLeaveDateTimeToMs('09 Dec 2026', '09:00 AM')
          const expectedMs = new Date(2026, 11, 9, 9, 0, 0, 0).getTime()
          assert.equal(depMs, expectedMs)

          // Future time check: 30s ahead allowed (clock drift buffer), 5 min ahead blocked
          assert.equal(isLeaveDateTimeInFuture('09 Dec 2026', '09:00 AM', expectedMs - 30_000), false)
          assert.equal(isLeaveDateTimeInFuture('09 Dec 2026', '09:05 AM', expectedMs), true)

          // Cooldown check: 20 mins after departure -> blocked (40 mins remaining)
          const depRecord = {
            dateString: '09 Dec 2026',
            timeString: '09:00 AM',
            createdAtMs: expectedMs,
          }
          const tooSoon = getLeaveReturnCooldownStatus(depRecord, expectedMs + 20 * 60_000)
          assert.equal(tooSoon.blocked, true)
          assert.equal(tooSoon.canReturn, false)
          assert.equal(tooSoon.remainingMinutes, 40)

          // After full 1-hour cooldown -> unlocked
          const unlocked = getLeaveReturnCooldownStatus(depRecord, expectedMs + MIN_LEAVE_RETURN_COOLDOWN_MS)
          assert.equal(unlocked.blocked, false)
          assert.equal(unlocked.canReturn, true)
          assert.equal(unlocked.remainingMinutes, 0)

          // Newest-departed sorting timestamp comparison
          const earlier = getActiveLeaveSortTimestampMs({ dateString: '09 Dec 2026', timeString: '08:30 AM' })
          const later = getActiveLeaveSortTimestampMs({ dateString: '09 Dec 2026', timeString: '02:15 PM' })
          assert.ok(later > earlier)
        },
      },
      {
        name: 'enforces Principal/Swadr vs Class Usthad leave authority and executive notification recipients',
        fn: () => {
          assert.equal(canUsthadManageLeaveForClass(principal, '8th'), true)
          assert.equal(canUsthadManageLeaveForClass(swadr, '8th'), true)
          assert.equal(canUsthadManageLeaveForClass(classUsthad8th, '8th'), true)
          assert.equal(canUsthadManageLeaveForClass(classUsthad8th, 'BS 5'), false)
          assert.equal(canUsthadManageLeaveForClass(teachingOnlyUsthad, '10th'), false)

          const principalOnly = getStudentLeavePrincipalOnlyRecipientIds()
          assert.ok(principalOnly.includes('usthad-07'))

          const executives = getStudentLeaveExecutiveRecipientIds()
          assert.ok(executives.includes('usthad-07'))
          assert.ok(executives.includes('usthad-05'))

          // Excluding acting Usthad avoids self-notification
          const execExcludingPrincipal = getStudentLeaveExecutiveRecipientIds('usthad-07')
          assert.equal(execExcludingPrincipal.includes('usthad-07'), false)
        },
      },
      {
        name: 'allows selective per-period unlock ONLY on same-day Usthad return, never on next-day return or active leave',
        fn: () => {
          harness.reset()

          // Case 1: Same-day leave (08:00 AM -> 02:00 PM on 14 Dec 2026)
          const sameDayEntries: UsthadLeaveEntry[] = [
            {
              id: 'ulv-sd-dep',
              usthadId: classUsthad8th.id,
              usthadName: classUsthad8th.name,
              staffId: classUsthad8th.staffId,
              recordType: 'application',
              dateString: '14 Dec 2026',
              timeString: '08:00 AM',
              reason: 'Personal / Family Matter',
              details: '',
              createdAtMs: new Date(2026, 11, 14, 8, 0, 0).getTime(),
            },
            {
              id: 'ulv-sd-ret',
              usthadId: classUsthad8th.id,
              usthadName: classUsthad8th.name,
              staffId: classUsthad8th.staffId,
              recordType: 'return',
              dateString: '14 Dec 2026',
              timeString: '02:00 PM',
              reason: 'Returned to Campus',
              details: '',
              createdAtMs: new Date(2026, 11, 14, 14, 0, 0).getTime(),
            },
          ]
          saveUsthadLeaveRecordsLocalAndSync(classUsthad8th.id, sameDayEntries)

          // Before departure -> not marked Not Held
          assert.equal(
            getUsthadRegisteredLeaveForPeriod(classUsthad8th, '2026-12-14', '7:00 am – 7:45 am'),
            null,
          )
          // During leave window -> stays Auto Not Held by default, AND eligible for selective Unlock
          const sameDayMidPeriod = getUsthadRegisteredLeaveForPeriod(
            classUsthad8th,
            '2026-12-14',
            '10:00 am – 10:45 am',
          )
          assert.ok(sameDayMidPeriod, 'Expected leave match during 8 AM – 2 PM window')
          assert.equal(sameDayMidPeriod.isReturned, true)
          assert.equal(sameDayMidPeriod.canUnlockSameDayReturn, true)

          // At or after return -> not marked Not Held
          assert.equal(
            getUsthadRegisteredLeaveForPeriod(classUsthad8th, '2026-12-14', '2:00 pm – 2:45 pm'),
            null,
          )

          // Case 2: Next-day return (14 Dec 2026 08:00 AM -> 15 Dec 2026 10:00 AM) -> strictly NO unlock
          const nextDayEntries: UsthadLeaveEntry[] = [
            {
              id: 'ulv-nd-dep',
              usthadId: classUsthad8th.id,
              usthadName: classUsthad8th.name,
              staffId: classUsthad8th.staffId,
              recordType: 'application',
              dateString: '14 Dec 2026',
              timeString: '08:00 AM',
              reason: 'Weekly leave',
              details: '',
              createdAtMs: new Date(2026, 11, 14, 8, 0, 0).getTime(),
            },
            {
              id: 'ulv-nd-ret',
              usthadId: classUsthad8th.id,
              usthadName: classUsthad8th.name,
              staffId: classUsthad8th.staffId,
              recordType: 'return',
              dateString: '15 Dec 2026',
              timeString: '10:00 AM',
              reason: 'Returned to Campus',
              details: '',
              createdAtMs: new Date(2026, 11, 15, 10, 0, 0).getTime(),
            },
          ]
          saveUsthadLeaveRecordsLocalAndSync(classUsthad8th.id, nextDayEntries)

          const nextDayDay1Period = getUsthadRegisteredLeaveForPeriod(
            classUsthad8th,
            '2026-12-14',
            '10:00 am – 10:45 am',
          )
          assert.ok(nextDayDay1Period)
          assert.equal(nextDayDay1Period.isReturned, true)
          assert.equal(nextDayDay1Period.canUnlockSameDayReturn, false)

          const nextDayDay2Period = getUsthadRegisteredLeaveForPeriod(
            classUsthad8th,
            '2026-12-15',
            '8:30 am – 9:15 am',
          )
          assert.ok(nextDayDay2Period)
          assert.equal(nextDayDay2Period.isReturned, true)
          assert.equal(nextDayDay2Period.canUnlockSameDayReturn, false)

          // Case 3: Still on leave (not returned yet) -> strictly NO unlock
          saveUsthadLeaveRecordsLocalAndSync(classUsthad8th.id, [nextDayEntries[0]])
          const activeLeavePeriod = getUsthadRegisteredLeaveForPeriod(
            classUsthad8th,
            '2026-12-14',
            '10:00 am – 10:45 am',
          )
          assert.ok(activeLeavePeriod)
          assert.equal(activeLeavePeriod.isReturned, false)
          assert.equal(activeLeavePeriod.canUnlockSameDayReturn, false)
        },
      },
    ])
  } finally {
    harness.restore()
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runLeaveRegisterSyncTests()
    .then((count) => {
      console.log(`\nLeave Register & Return Sync Suite: ${count} passed`)
    })
    .catch((err) => {
      console.error(err)
      process.exit(1)
    })
}
