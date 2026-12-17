import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {
  applyOpenDaysHolidayReturnRollCall,
  getActiveAcademyClosure,
  getOpenDaysHolidayRollCallCandidates,
  getUsthadLeaveAuthorizedClasses,
  getUsthadOfficialHolidayStatus,
  hasInstitutionWideLeaveAuthority,
  isClassOnOfficialHolidayNowOrDate,
  loadActiveOnLeaveUsthads,
  loadCustomNotices,
  loadStudentLeaveRecordsLocal,
  OFFICIAL_CLASS_USTHADS,
  parseOfficialHolidayWindow,
  saveCustomNotices,
  students,
  type Notice,
} from '../../components/dashboard/data'
import { installIsolatedBrowserHarness, runTestSuite } from './test-env'

function buildOpenDaysNotice(overrides?: Partial<Notice>): Notice {
  return {
    id: 'notice-open-days-test-1',
    title: 'Monthly Home Leave (BS 4 & BS 5)',
    date: '2026-12-17',
    body: 'Scheduled monthly home leave for BS 4 and BS 5.',
    category: 'Academic',
    targetClasses: ['BS 4', 'BS 5'],
    holidayMeta: {
      isOfficialHoliday: true,
      holidayType: 'monthly-second-saturday',
      deductionScope: 'open-days',
      monthId: '2026-12',
      holidayDaysDeducted: 2,
      departureDate: '2026-12-17',
      departureTime: '12:45',
      returnDate: '2026-12-19',
      returnTime: '07:30',
      announcedBy: 'Principal',
    },
    ...overrides,
  }
}

export async function runOpenDaysLeaveRollCallTests(): Promise<number> {
  const harness = installIsolatedBrowserHarness()
  try {
    return await runTestSuite('Open-Days Notice Leave & Return Roll-Call', [
      {
        name: 'marks students On Leave strictly inside [departureMs, returnMs] and reverts cleanly outside hours',
        fn: () => {
          harness.reset()
          const nt = buildOpenDaysNotice()
          saveCustomNotices([nt])
          const win = parseOfficialHolidayWindow(nt.holidayMeta)!
          assert.ok(win, 'Expected valid parsed holiday window')

          // 1. 1 minute BEFORE departure -> At Academy (not closed / not holiday)
          const beforeMs = win.departureMs - 60_000
          assert.equal(getActiveAcademyClosure([nt], 'BS 4', beforeMs).isClosed, false)
          assert.equal(
            isClassOnOfficialHolidayNowOrDate('BS 4', undefined, [nt], beforeMs).isHoliday,
            false,
          )

          // 2. Exact departure -> active On Leave ONLY for target classes (BS 4, BS 5)
          const atDepMs = win.departureMs
          assert.equal(getActiveAcademyClosure([nt], 'BS 4', atDepMs).isClosed, true)
          assert.equal(
            isClassOnOfficialHolidayNowOrDate('BS 4', undefined, [nt], atDepMs).isHoliday,
            true,
          )
          assert.equal(
            isClassOnOfficialHolidayNowOrDate('BS 5', undefined, [nt], atDepMs).isHoliday,
            true,
          )
          assert.equal(
            isClassOnOfficialHolidayNowOrDate('BS 3', undefined, [nt], atDepMs).isHoliday,
            false,
            'Non-target class BS 3 must remain At Academy',
          )

          // 3. Exact return -> still inside inclusive boundary
          assert.equal(
            isClassOnOfficialHolidayNowOrDate('BS 4', undefined, [nt], win.returnMs).isHoliday,
            true,
          )

          // 4. 1 minute AFTER return (same calendar day 2026-12-19!) -> auto-reverts to At Academy
          const afterMs = win.returnMs + 60_000
          assert.equal(getActiveAcademyClosure([nt], 'BS 4', afterMs).isClosed, false)
          assert.equal(
            isClassOnOfficialHolidayNowOrDate('BS 4', undefined, [nt], afterMs).isHoliday,
            false,
            'Students must automatically revert after exact returnMs',
          )
        },
      },
      {
        name: 'keeps Campus-Open working-days study leaves off student On Leave dashboard closures',
        fn: () => {
          harness.reset()
          const studyNotice = buildOpenDaysNotice({
            id: 'notice-working-days-study',
            title: 'Annual Exam Study Leave',
            holidayMeta: {
              isOfficialHoliday: true,
              holidayType: 'study-leave',
              deductionScope: 'working-days',
              monthId: '2026-12',
              holidayDaysDeducted: 3,
              departureDate: '2026-12-17',
              departureTime: '08:00',
              returnDate: '2026-12-19',
              returnTime: '17:00',
              announcedBy: 'Principal',
            },
          })
          saveCustomNotices([studyNotice])
          const win = parseOfficialHolidayWindow(studyNotice.holidayMeta)!
          const midMs = Math.floor((win.departureMs + win.returnMs) / 2)

          assert.equal(getActiveAcademyClosure([studyNotice], 'BS 4', midMs).isClosed, false)
          assert.equal(
            isClassOnOfficialHolidayNowOrDate('BS 4', undefined, [studyNotice], midMs).isHoliday,
            false,
          )
          assert.equal(
            getOpenDaysHolidayRollCallCandidates([studyNotice], midMs).length,
            0,
            'working-days notices must NOT appear in Open-Days Roll-Call',
          )
        },
      },
      {
        name: 'keeps all Usthads In Academy even when their assigned classes are on Open-Days leave',
        fn: () => {
          harness.reset()
          const allClassesNotice = buildOpenDaysNotice({
            id: 'notice-all-open-days',
            targetClasses: [],
          })
          saveCustomNotices([allClassesNotice])
          const win = parseOfficialHolidayWindow(allClassesNotice.holidayMeta)!
          const midMs = Math.floor((win.departureMs + win.returnMs) / 2)

          const anyUsthad = OFFICIAL_CLASS_USTHADS.find((u) => u.className === 'BS 4')!
          const usthadHoliday = getUsthadOfficialHolidayStatus(
            anyUsthad,
            undefined,
            [allClassesNotice],
            midMs,
          )
          assert.equal(
            usthadHoliday.isOnHolidayLeave,
            false,
            'Usthads must never be auto-marked On Leave by notice board holidays',
          )
          assert.ok(usthadHoliday.closedClasses.length > 0)

          const activeUsthadsMap = loadActiveOnLeaveUsthads(undefined, [allClassesNotice])
          assert.equal(
            Object.keys(activeUsthadsMap).length,
            0,
            'No Usthad should appear On Leave unless they have personal Usthad leave',
          )
        },
      },
      {
        name: 'applies one-click Return Roll-Call: marks selected unreturned students On Leave, puts others At Academy, and supports re-apply',
        fn: () => {
          harness.reset()
          const nt = buildOpenDaysNotice()
          saveCustomNotices([nt])
          const win = parseOfficialHolidayWindow(nt.holidayMeta)!
          const bs4Roster = students.filter((s) => s.className === 'BS 4')
          assert.ok(bs4Roster.length >= 3, 'Expected at least 3 BS 4 students')

          const [lateStu1, lateStu2, returnedStu] = bs4Roster
          const rollCallMs = win.returnMs - 15 * 60_000

          const candidatesBefore = getOpenDaysHolidayRollCallCandidates(undefined, rollCallMs)
          assert.equal(candidatesBefore.length, 1)
          assert.deepEqual(candidatesBefore[0].targetClasses, ['BS 4', 'BS 5'])

          const res = applyOpenDaysHolidayReturnRollCall({
            noticeId: nt.id,
            className: 'BS 4',
            unreturnedStudentIds: [lateStu1.id, lateStu2.id],
            actorId: 'UST-07',
            actorName: 'Principal Test',
            actorRole: 'Principal',
            nowMs: rollCallMs,
          })

          assert.equal(res.ok, true)
          assert.equal(res.unreturnedCount, 2)
          assert.equal(res.returnedCount, bs4Roster.length - 2)
          assert.equal(res.newlyMarkedOnLeaveCount, 2)

          // Selected students now have an official 'application' leave record
          assert.equal(loadStudentLeaveRecordsLocal(lateStu1.id)[0]?.recordType, 'application')
          assert.equal(loadStudentLeaveRecordsLocal(lateStu2.id)[0]?.recordType, 'application')
          assert.equal(loadStudentLeaveRecordsLocal(returnedStu.id).length, 0)

          // BS 4 holiday lock clears immediately after Roll-Call, while BS 5 remains on holiday until rolled back
          const updatedNotices = loadCustomNotices()
          assert.equal(getActiveAcademyClosure(updatedNotices, 'BS 4', rollCallMs).isClosed, false)
          assert.equal(
            isClassOnOfficialHolidayNowOrDate('BS 4', undefined, updatedNotices, rollCallMs).isHoliday,
            false,
          )
          assert.equal(
            isClassOnOfficialHolidayNowOrDate('BS 5', undefined, updatedNotices, rollCallMs).isHoliday,
            true,
          )

          // Re-apply when lateStu2 finally returns: uncheck lateStu2 -> auto-creates 'return' (At Academy)
          const res2 = applyOpenDaysHolidayReturnRollCall({
            noticeId: nt.id,
            className: 'BS 4',
            unreturnedStudentIds: [lateStu1.id],
            actorId: 'UST-07',
            actorName: 'Principal Test',
            actorRole: 'Principal',
            nowMs: rollCallMs + 30 * 60_000,
          })
          assert.equal(res2.ok, true)
          assert.equal(res2.unreturnedCount, 1)
          assert.equal(res2.newlyMarkedAtAcademyCount, 1)
          assert.equal(loadStudentLeaveRecordsLocal(lateStu2.id)[0]?.recordType, 'return')
          assert.equal(loadStudentLeaveRecordsLocal(lateStu1.id)[0]?.recordType, 'application')
        },
      },
      {
        name: 'enforces strict leave authority scoping and zero Malayalam characters in OpenDaysReturnRollCallCard UI',
        fn: () => {
          const principal = OFFICIAL_CLASS_USTHADS.find((u) => u.id === 'usthad-07')!
          const swadr = OFFICIAL_CLASS_USTHADS.find((u) => u.id === 'usthad-05')!
          const bs3ClassUsthad = OFFICIAL_CLASS_USTHADS.find((u) => u.className === 'BS 3')!
          const subjectOnlyUsthad = OFFICIAL_CLASS_USTHADS.find(
            (u) => !hasInstitutionWideLeaveAuthority(u) && getUsthadLeaveAuthorizedClasses(u, 1).length === 0,
          )!

          assert.equal(hasInstitutionWideLeaveAuthority(principal), true)
          assert.equal(hasInstitutionWideLeaveAuthority(swadr), true)
          assert.ok(getUsthadLeaveAuthorizedClasses(bs3ClassUsthad, 1).includes('BS 3'))
          assert.equal(getUsthadLeaveAuthorizedClasses(subjectOnlyUsthad, 1).length, 0)

          const cardPath = path.join(
            process.cwd(),
            'components/dashboard/open-days-return-rollcall-card.tsx',
          )
          const cardSrc = fs.readFileSync(cardPath, 'utf8')
          assert.equal(
            /[\u0D00-\u0D7F]/.test(cardSrc),
            false,
            'App UI must contain zero Malayalam characters',
          )
        },
      },
    ])
  } finally {
    harness.restore()
  }
}
