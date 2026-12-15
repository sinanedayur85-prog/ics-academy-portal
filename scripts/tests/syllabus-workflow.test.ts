import assert from 'node:assert/strict'
import { installIsolatedBrowserHarness } from './test-env'
import {
  canUsthadViewFullClassSyllabus,
  computeCompletedPagesFromRemaining,
  getSemesterForMonthId,
  isSyllabusDraftChanged,
} from '../../lib/jamia-syllabus-utils'
import { OFFICIAL_CLASS_USTHADS, normalizeClassName } from '../../components/dashboard/data'

export async function runSyllabusWorkflowTests(): Promise<number> {
  installIsolatedBrowserHarness()

  let passed = 0
  const check = (name: string, fn: () => void) => {
    fn()
    passed += 1
    console.log(`  ✓ ${name}`)
  }

  console.log('\n[Suite 6] Syllabus Smart Save/Edit & Usthad Scoping Tests')

  check('Resolves semester 1 (Jun-Nov) vs semester 2 (Dec-May) cleanly from month IDs', () => {
    assert.equal(getSemesterForMonthId('2026-12', 1), 2)
    assert.equal(getSemesterForMonthId('2027-04', 1), 2)
    assert.equal(getSemesterForMonthId('2026-09', 2), 1)
    assert.equal(getSemesterForMonthId('2026-11', 2), 1)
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

    const newCompleted = computeCompletedPagesFromRemaining(21, 5)
    assert.equal(newCompleted, 16)
    assert.equal(
      isSyllabusDraftChanged(savedSnapshot, {
        ...savedSnapshot,
        completedPages: newCompleted,
      }),
      true,
    )

    assert.equal(
      isSyllabusDraftChanged({ ...savedSnapshot, hasBeenSaved: false }, undefined),
      true,
    )
  })

  check('Enforces Class Usthad full-class syllabus view vs subject-only Usthad scoping', () => {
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
