import assert from 'node:assert/strict'
import { installIsolatedBrowserHarness, runTestSuite } from './test-env'

export async function runPasswordSecurityTests(): Promise<number> {
  const harness = installIsolatedBrowserHarness()

  try {
    const {
      PASSWORD_HASH_PREFIX,
      hashPassword,
      isHashedPassword,
      purgeLegacyPlaintextPasswordStorage,
      verifyPasswordHash,
    } = await import('../../lib/password-hash')

    const {
      ACADEMY_MANAGER,
      OFFICIAL_CLASS_USTHADS,
      authenticateInstitutionManager,
      getAccountCustomPassword,
      hasAccountCustomPassword,
      isAccountPasswordHashed,
      loadAcademyAdminConfig,
      resetAccountPasswordByManager,
      saveAcademyAdminConfig,
      students,
      updateNonStudentCredentialsBySelf,
      updateStudentPasswordBySelf,
      verifyAccountPassword,
    } = await import('../../components/dashboard/data')

    return await runTestSuite('Password Hashing & Privacy Safeguards', [
      {
        name: 'hashPassword creates salted PBKDF2 hashes with unique salts per call',
        async fn() {
          harness.reset()
          const h1 = await hashPassword('MySecret2026!')
          const h2 = await hashPassword('MySecret2026!')

          assert.equal(isHashedPassword(h1), true, 'First hash should be valid PBKDF2 format')
          assert.equal(isHashedPassword(h2), true, 'Second hash should be valid PBKDF2 format')
          assert.ok(h1.startsWith(PASSWORD_HASH_PREFIX), 'Hash must carry versioned prefix')
          assert.notEqual(h1, h2, 'Identical passwords must produce distinct salted hashes')
          assert.equal(h1.includes('MySecret2026!'), false, 'Hash must never contain plain text')
          assert.equal(isHashedPassword('MySecret2026!'), false, 'Plain text must not be treated as hash')
        },
      },
      {
        name: 'verifyPasswordHash accepts valid password, rejects wrong password, and flags legacy plain text',
        async fn() {
          harness.reset()
          const hashed = await hashPassword('Campus#99')

          const good = await verifyPasswordHash('Campus#99', hashed)
          assert.equal(good.matched, true)
          assert.equal(good.needsRehash, false)

          const bad = await verifyPasswordHash('WrongPass', hashed)
          assert.equal(bad.matched, false)
          assert.equal(bad.needsRehash, false)

          const legacyGood = await verifyPasswordHash('OldPlain123', 'OldPlain123')
          assert.equal(legacyGood.matched, true)
          assert.equal(legacyGood.needsRehash, true, 'Legacy plain-text match must trigger automatic upgrade')

          const legacyBad = await verifyPasswordHash('NotRight', 'OldPlain123')
          assert.equal(legacyBad.matched, false)
          assert.equal(legacyBad.needsRehash, false)
        },
      },
      {
        name: 'Student self password update stores only salted hash and purges legacy localStorage copies',
        async fn() {
          harness.reset()
          const targetStudent = students[0]
          assert.ok(targetStudent, 'At least one student must exist')

          // Seed a legacy plain-text localStorage key to confirm it gets purged
          window.localStorage.setItem(`ics_own_password_${targetStudent.id}`, 'OldLeak123')

          const res = await updateStudentPasswordBySelf(targetStudent.id, 'SafePass#2026')
          assert.equal(res.ok, true)

          const stored = getAccountCustomPassword(targetStudent.id)
          assert.equal(hasAccountCustomPassword(targetStudent.id), true)
          assert.equal(isAccountPasswordHashed(targetStudent.id), true)
          assert.notEqual(stored, 'SafePass#2026', 'Stored credential must never be plain text')
          assert.equal(stored.includes('SafePass#2026'), false)
          assert.equal(
            window.localStorage.getItem(`ics_own_password_${targetStudent.id}`),
            null,
            'Legacy plain-text localStorage key must be purged',
          )

          assert.equal(await verifyAccountPassword(targetStudent.id, 'SafePass#2026'), true)
          assert.equal(await verifyAccountPassword(targetStudent.id, 'WrongPass'), false)
        },
      },
      {
        name: 'Legacy plain-text password in config automatically upgrades to salted hash on next login',
        async fn() {
          harness.reset()
          const targetStudent = students[1]
          assert.ok(targetStudent)

          // Simulate a pre-existing plain-text password saved before hashing upgrade
          const current = loadAcademyAdminConfig()
          saveAcademyAdminConfig({
            ...current,
            customPasswords: {
              ...(current.customPasswords ?? {}),
              [targetStudent.id]: 'LegacyPlain77',
            },
          })

          assert.equal(isAccountPasswordHashed(targetStudent.id), false)

          // Wrong password must fail and NOT overwrite
          assert.equal(await verifyAccountPassword(targetStudent.id, 'Wrong77'), false)
          assert.equal(getAccountCustomPassword(targetStudent.id), 'LegacyPlain77')

          // Correct login succeeds AND upgrades stored entry to salted PBKDF2 hash
          assert.equal(await verifyAccountPassword(targetStudent.id, 'LegacyPlain77'), true)
          const upgraded = getAccountCustomPassword(targetStudent.id)
          assert.equal(isHashedPassword(upgraded), true, 'Stored entry must be upgraded to hash after login')
          assert.notEqual(upgraded, 'LegacyPlain77')

          // Subsequent logins continue working against the upgraded hash
          assert.equal(await verifyAccountPassword(targetStudent.id, 'LegacyPlain77'), true)
          assert.equal(await verifyAccountPassword(targetStudent.id, 'Wrong77'), false)
        },
      },
      {
        name: 'Usthad, Principal, and Manager credential updates hash passwords and protect Manager defaultPassword',
        async fn() {
          harness.reset()
          const originalManagerDefault = ACADEMY_MANAGER.defaultPassword
          const usthad = OFFICIAL_CLASS_USTHADS[0]
          assert.ok(usthad)

          // 1. Usthad password update
          const uRes = await updateNonStudentCredentialsBySelf({
            kind: 'usthad',
            usthadId: usthad.id,
            newLoginId: usthad.staffId,
            newPassword: 'UsthadSecret#1',
          })
          assert.equal(uRes.ok, true)
          assert.equal(isAccountPasswordHashed(usthad.id), true)
          assert.equal(await verifyAccountPassword(usthad.id, 'UsthadSecret#1'), true)
          assert.equal(await verifyAccountPassword(usthad.id, 'WrongUsthad'), false)

          // 2. Principal password update
          const pRes = await updateNonStudentCredentialsBySelf({
            kind: 'principal',
            newLoginId: 'ADM-001',
            newPassword: 'PrincipalSecret#2',
          })
          assert.equal(pRes.ok, true)
          assert.equal(isAccountPasswordHashed('principal'), true)
          assert.equal(await verifyAccountPassword('principal', 'PrincipalSecret#2'), true)
          assert.equal(await verifyAccountPassword('principal', 'WrongPrincipal'), false)

          // 3. Manager default fallback works before custom password is set
          const defaultMgr = await authenticateInstitutionManager(
            ACADEMY_MANAGER.staffId,
            originalManagerDefault,
          )
          assert.ok(defaultMgr, 'Default manager credentials should work before custom password is set')

          // 4. Manager custom password update stores hash without mutating ACADEMY_MANAGER.defaultPassword
          const mRes = await updateNonStudentCredentialsBySelf({
            kind: 'manager',
            newLoginId: 'MGR-001',
            newPassword: 'ManagerSecret#3',
          })
          assert.equal(mRes.ok, true)
          assert.equal(isAccountPasswordHashed('manager'), true)
          assert.equal(
            ACADEMY_MANAGER.defaultPassword,
            originalManagerDefault,
            'ACADEMY_MANAGER.defaultPassword must never be overwritten with hash',
          )

          assert.ok(
            await authenticateInstitutionManager('MGR-001', 'ManagerSecret#3'),
            'Manager login should succeed with new hashed custom password',
          )
          assert.equal(
            await authenticateInstitutionManager('MGR-001', originalManagerDefault),
            undefined,
            'Old default manager password must be rejected once custom password is set',
          )
        },
      },
      {
        name: 'purgeLegacyPlaintextPasswordStorage removes all ics_own_password_* keys without touching other keys',
        async fn() {
          harness.reset()
          window.localStorage.setItem('ics_own_password_std-01', 'plain1')
          window.localStorage.setItem('ics_own_password_std-02', 'plain2')
          window.localStorage.setItem('authRole', 'student')

          purgeLegacyPlaintextPasswordStorage()

          assert.equal(window.localStorage.getItem('ics_own_password_std-01'), null)
          assert.equal(window.localStorage.getItem('ics_own_password_std-02'), null)
          assert.equal(window.localStorage.getItem('authRole'), 'student')
        },
      },
      {
        name: 'resetAccountPasswordByManager clears forgotten passwords for student, usthad, and principal, and blocks manager self-reset',
        async fn() {
          harness.reset()
          const targetStudent = students[0]
          const targetUsthad = OFFICIAL_CLASS_USTHADS[0]
          assert.ok(targetStudent && targetUsthad)

          await updateStudentPasswordBySelf(targetStudent.id, 'ForgotMe#1')
          await updateNonStudentCredentialsBySelf({
            kind: 'usthad',
            usthadId: targetUsthad.id,
            newLoginId: targetUsthad.staffId,
            newPassword: 'ForgotUsthad#2',
          })
          await updateNonStudentCredentialsBySelf({
            kind: 'principal',
            newLoginId: 'ADM-001',
            newPassword: 'ForgotPrincipal#3',
          })

          assert.equal(hasAccountCustomPassword(targetStudent.id), true)
          assert.equal(hasAccountCustomPassword(targetUsthad.id), true)
          assert.equal(hasAccountCustomPassword('principal'), true)

          // Reset student password
          const sReset = resetAccountPasswordByManager(targetStudent.id)
          assert.equal(sReset.ok, true)
          assert.equal(sReset.hadCustomPassword, true)
          assert.equal(hasAccountCustomPassword(targetStudent.id), false)
          assert.equal(await verifyAccountPassword(targetStudent.id, targetStudent.admissionNo), true)

          // Reset usthad & principal passwords
          const uReset = resetAccountPasswordByManager(targetUsthad.id)
          const pReset = resetAccountPasswordByManager('principal')
          assert.equal(uReset.ok, true)
          assert.equal(pReset.ok, true)
          assert.equal(hasAccountCustomPassword(targetUsthad.id), false)
          assert.equal(hasAccountCustomPassword('principal'), false)

          // Manager account cannot be reset via this helper
          const mReset = resetAccountPasswordByManager('manager')
          assert.equal(mReset.ok, false)
        },
      },
    ])
  } finally {
    harness.restore()
  }
}
