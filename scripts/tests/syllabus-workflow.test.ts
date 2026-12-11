import assert from 'node:assert/strict'
import { installIsolatedBrowserHarness } from './test-env'
import {
  detectArabicMonthNumber,
  resolveMonthIdForSemester,
} from '../../api/_jamia-syllabus-parser.js'
import {
  autoAssignJamiaSubjectsToClassTimetable,
  buildSyllabusRecordsFromJamiaAssignments,
  canUsthadViewFullClassSyllabus,
  computeCompletedPagesFromRemaining,
  detectJamiaMonthNumber,
  getSemesterForMonthId,
  isSyllabusDraftChanged,
  resolveJamiaMonthId,
  scoreKitabSimilarity,
} from '../../lib/jamia-syllabus-utils'
import { OFFICIAL_CLASS_USTHADS, normalizeClassName } from '../../components/dashboard/data'
import type { CampusAcademicRecord } from '../../components/dashboard/academic-hub-data'

export async function runSyllabusWorkflowTests(): Promise<number> {
  installIsolatedBrowserHarness()

  let passed = 0
  const check = (name: string, fn: () => void) => {
    fn()
    passed += 1
    console.log(`  ✓ ${name}`)
  }

  console.log('\n[Suite 6] Jamia Syllabus Import, Smart Save/Edit & Usthad Scoping Tests')

  check('Resolves Arabic Jamia Semester 2 months (Dec -> May) across year boundary', () => {
    assert.equal(detectArabicMonthNumber('ديسمبر'), 12)
    assert.equal(detectArabicMonthNumber('يناير'), 1)
    assert.equal(detectArabicMonthNumber('فبراير'), 2)
    assert.equal(detectArabicMonthNumber('مارس'), 3)
    assert.equal(detectArabicMonthNumber('أبريل'), 4)
    assert.equal(detectArabicMonthNumber('مايو'), 5)

    assert.equal(resolveMonthIdForSemester(12, 2, 2026), '2026-12')
    assert.equal(resolveMonthIdForSemester(1, 2, 2026), '2027-01')
    assert.equal(resolveMonthIdForSemester(5, 2, 2026), '2027-05')

    assert.equal(detectJamiaMonthNumber('يونيو'), 6)
    assert.equal(resolveJamiaMonthId(6, 1, 2026), '2026-06')
    assert.equal(resolveJamiaMonthId(11, 1, 2026), '2026-11')
    assert.equal(getSemesterForMonthId('2026-12', 1), 2)
    assert.equal(getSemesterForMonthId('2027-04', 1), 2)
    assert.equal(getSemesterForMonthId('2026-09', 2), 1)
  })

  check('Matches Arabic Jamia Kitab names to Arabic/English timetable subjects', () => {
    assert.ok(scoreKitabSimilarity('الفقه', 'محلي', 'Mahalli') >= 70)
    assert.ok(scoreKitabSimilarity('أصول الفقه', 'جمع الجوامع', 'Jamul Jawami') >= 70)
    assert.ok(scoreKitabSimilarity('التفسير', 'تفسير الجلالين', 'Jalalain') >= 70)
    assert.ok(scoreKitabSimilarity('الحديث', 'مشكاة المصابيح', 'Mishkath') >= 70)
    assert.equal(scoreKitabSimilarity('الحساب', 'خلاصة الحساب', 'Jalalain'), 0)
  })

  check('Builds monthly syllabus records from Jamia import and preserves prior completed pages', () => {
    const fallbackUsthad = OFFICIAL_CLASS_USTHADS[0]
    const assignments = autoAssignJamiaSubjectsToClassTimetable({
      className: 'BS 4',
      semester: 2,
      fallbackUsthad: { id: fallbackUsthad.id, name: fallbackUsthad.name },
      subjects: [
        {
          subjectName: 'الفقه',
          kitabName: 'محلي',
          monthlyPlans: [
            {
              monthNumber: 12,
              monthNameArabic: 'ديسمبر',
              monthId: '2026-12',
              fromChapter: 'من كتاب الزكاة',
              toChapter: 'باب زكاة النقد',
              totalPages: 21,
              isRevisionOrExam: false,
            },
            {
              monthNumber: 5,
              monthNameArabic: 'مايو',
              monthId: '2027-05',
              fromChapter: 'التكرار والامتحان',
              toChapter: 'التكرار والامتحان',
              totalPages: 0,
              isRevisionOrExam: true,
            },
          ],
        },
      ],
    })

    assert.equal(assignments.length, 1)
    const firstAssigned = assignments[0]
    const expectedId =
      firstAssigned.matchedPeriodNumber != null
        ? `syl_2026-12_bs_4_p${firstAssigned.matchedPeriodNumber}`
        : 'syl_2026-12_bs_4_jamia_1'

    const existingRecords: CampusAcademicRecord[] = [
      {
        id: expectedId,
        campusId: 'ics-academy',
        recordKind: 'monthly_syllabus',
        className: 'BS 4',
        studentId: firstAssigned.assignedUsthadId,
        studentName: firstAssigned.assignedUsthadName,
        admissionNo: firstAssigned.matchedPeriodLabel,
        month: '2026-12',
        title: 'محلي',
        subjectOrCategory: 'من كتاب الزكاة',
        description: '',
        remarks: 'Leader tracked 12 pages already.',
        status: 'active',
        actorId: 'leader-1',
        actorName: 'Leader',
        dateString: '11 Dec 2026',
        totalMarks: 21,
        obtainedMarks: 12,
        isDeleted: false,
        updatedAtMs: 1700000000000,
      },
    ]

    const built = buildSyllabusRecordsFromJamiaAssignments({
      className: 'BS 4',
      semester: 2,
      assignments,
      existingRecords,
      actorId: 'principal-01',
      actorName: 'Principal',
      detectedHeader: 'الخطة الشهرية للفصل الدراسي الثاني',
    })

    assert.equal(built.length, 2)
    const decRec = built.find((r) => r.month === '2026-12')
    assert.ok(decRec)
    assert.equal(decRec.totalMarks, 21)
    assert.equal(decRec.obtainedMarks, 12)
    assert.equal(decRec.answers?.jamiaImported, 'true')
    assert.equal(decRec.answers?.fromChapter, 'من كتاب الزكاة')
    assert.equal(decRec.answers?.toChapter, 'باب زكاة النقد')
  })

  check('Class Leader dirty-check blocks redundant saves and syncs Remaining -> Completed pages', () => {
    const savedSnapshot = {
      fromChapter: 'من كتاب الزكاة',
      toChapter: 'باب زكاة النقد',
      totalPages: 21,
      completedPages: 10,
      remarks: 'Good progress',
      hasBeenSaved: true,
    }

    assert.equal(isSyllabusDraftChanged(savedSnapshot, undefined), false)
    assert.equal(
      isSyllabusDraftChanged(savedSnapshot, {
        fromChapter: 'من كتاب الزكاة ',
        toChapter: ' باب زكاة النقد',
        totalPages: 21,
        completedPages: 10,
        remarks: 'Good progress',
      }),
      false,
    )

    // Changing Remaining Pages from 11 left -> 5 left => 16 completed
    const newCompleted = computeCompletedPagesFromRemaining(21, 5)
    assert.equal(newCompleted, 16)
    assert.equal(
      isSyllabusDraftChanged(savedSnapshot, {
        ...savedSnapshot,
        completedPages: newCompleted,
      }),
      true,
    )

    // Never-saved row is eligible for initial save
    assert.equal(
      isSyllabusDraftChanged({ ...savedSnapshot, hasBeenSaved: false }, undefined),
      true,
    )
  })

  check('Enforces Class Usthad full-class syllabus view vs subject-only Usthad scoping', () => {
    // Pick an Usthad who is NOT the Staff Secretary and is assigned to a specific class
    const sampleUsthad = OFFICIAL_CLASS_USTHADS.find(
      (u) => Boolean(u.className) && u.id !== 'usthad-07' && u.id !== 'usthad-05',
    )
    assert.ok(sampleUsthad)
    const ownClass = normalizeClassName(sampleUsthad.className)
    const otherClass = ownClass === 'BS 5' ? '8th' : 'BS 5'

    assert.equal(
      canUsthadViewFullClassSyllabus({
        role: 'usthad',
        usthad: sampleUsthad,
        normClass: ownClass,
      }),
      true,
    )
    assert.equal(
      canUsthadViewFullClassSyllabus({
        role: 'usthad',
        usthad: sampleUsthad,
        normClass: otherClass,
      }),
      false,
    )
    assert.equal(
      canUsthadViewFullClassSyllabus({
        role: 'principal',
        usthad: undefined,
        normClass: otherClass,
      }),
      true,
    )
  })

  return passed
}
