import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {
  buildRecordedPeriodAlarmKey,
  getUnrecordedSlotsForDate,
  isPeriodAttendanceRecorded,
  normalizeClassName,
} from '../components/dashboard/period-attendance-helpers'
import {
  checkRateLimit,
  isAllowedCampusOrigin,
  isUsableGeminiApiKey,
  issuePortalSessionToken,
  isValidPortalActorId,
  sanitizeSafeAvatarUrl,
  verifyPortalSessionToken,
  wrapPcm24kToWavBuffer,
} from '../api/_shared-runtime.js'

let passed = 0

function test(name: string, fn: () => void) {
  fn()
  passed += 1
  console.log(`  PASS  ${name}`)
}

console.log('Running ICS Academy core logic & integrity tests...\n')

// 1. Period Attendance Normalization & Alarm Suppression
test('normalizeClassName strips Class prefix and batch suffix cleanly', () => {
  assert.equal(normalizeClassName('Class BS 1 • Batch 9'), 'BS 1')
  assert.equal(normalizeClassName('Class 8th'), '8th')
  assert.equal(normalizeClassName('HS 2A'), 'HS 2A')
  assert.equal(normalizeClassName('ALL'), 'ALL')
  assert.equal(normalizeClassName(''), '')
})

test('buildRecordedPeriodAlarmKey produces cross-platform Android/Server/Web keys', () => {
  assert.equal(buildRecordedPeriodAlarmKey('Class BS 1', 2), 'BS_1__2')
  assert.equal(buildRecordedPeriodAlarmKey('HS 2A • Batch 10', 4), 'HS_2A__4')
  assert.equal(buildRecordedPeriodAlarmKey('8th', 1), '8TH__1')
  assert.equal(buildRecordedPeriodAlarmKey('', 1), '')
  assert.equal(buildRecordedPeriodAlarmKey('BS 1', 0), '')
})

test('isPeriodAttendanceRecorded suppresses alarms when Usthad or Leader already submitted', () => {
  const submissions = {
    '2026-12-09__BS 1__1': { date: '2026-12-09', className: 'BS 1', periodIndex: 1 },
    '2026-12-09__Class HS 2A__3': { date: '2026-12-09', className: 'Class HS 2A', periodIndex: 3 },
  }
  assert.equal(isPeriodAttendanceRecorded(submissions, '2026-12-09', 'BS 1', 1), true)
  assert.equal(isPeriodAttendanceRecorded(submissions, '2026-12-09', 'Class BS 1', 1), true)
  assert.equal(isPeriodAttendanceRecorded(submissions, '2026-12-09', 'HS 2A', 3), true)
  assert.equal(isPeriodAttendanceRecorded(submissions, '2026-12-09', 'BS 1', 2), false)
  // Cross-platform RTDB recorded key match
  assert.equal(
    isPeriodAttendanceRecorded(submissions, '2026-12-09', 'BS 1', 2, ['BS_1__2']),
    true,
  )
})

test('5:00 PM Arabic check triggers ONLY when at least one period of the day is missing', () => {
  const todaySlots = [
    { className: 'BS 1', periodIndex: 1 },
    { className: 'BS 1', periodIndex: 2 },
    { className: 'HS 2A', periodIndex: 4 },
  ]
  const partialSubmissions = {
    '2026-12-09__BS 1__1': { date: '2026-12-09', className: 'BS 1', periodIndex: 1 },
    '2026-12-09__HS 2A__4': { date: '2026-12-09', className: 'HS 2A', periodIndex: 4 },
  }
  const pending = getUnrecordedSlotsForDate(todaySlots, partialSubmissions, '2026-12-09')
  assert.equal(pending.length, 1)
  assert.equal(pending[0].className, 'BS 1')
  assert.equal(pending[0].periodIndex, 2)

  // Once the last period is recorded via RTDB/Class Leader, 5 PM check has 0 pending slots -> NO alarm!
  const pendingAfterComplete = getUnrecordedSlotsForDate(
    todaySlots,
    partialSubmissions,
    '2026-12-09',
    ['BS_1__2'],
  )
  assert.equal(pendingAfterComplete.length, 0)
})

// 2. Backend Security, Origin Allowlist, Rate Limiting & Session Tokens
test('isAllowedCampusOrigin accepts official origins and rejects arbitrary third-party sites', () => {
  assert.equal(isAllowedCampusOrigin('https://ics-academy-manhappatta.vercel.app'), true)
  assert.equal(isAllowedCampusOrigin('capacitor://localhost'), true)
  assert.equal(isAllowedCampusOrigin('https://localhost'), true)
  assert.equal(isAllowedCampusOrigin('http://localhost:3000'), true)
  assert.equal(isAllowedCampusOrigin('https://ais-pre-demo.asia-east1.run.app'), true)
  assert.equal(isAllowedCampusOrigin('https://evil-phishing-site.example.com'), false)
  assert.equal(isAllowedCampusOrigin('https://ics-academy.evil.com'), false)
})

test('HMAC portal session tokens sign, verify, and reject tampering', () => {
  const issued = issuePortalSessionToken({
    actorId: 'usthad-07',
    role: 'principal',
    name: 'Principal Test',
  })
  const verified = verifyPortalSessionToken(`Bearer ${issued.token}`)
  assert.ok(verified)
  assert.equal(verified.sub, 'usthad-07')
  assert.equal(verified.role, 'principal')

  // Tampered payload must fail verification
  const parts = issued.token.split('.')
  const tampered = `${parts[0]}.${parts[1]}x.${parts[2]}`
  assert.equal(verifyPortalSessionToken(tampered), null)

  // Invalid actor ID must be rejected
  assert.equal(isValidPortalActorId('admin-hack'), false)
  assert.equal(isValidPortalActorId('usthad-09'), true)
  assert.equal(isValidPortalActorId('std-bs1-01'), true)
})

test('isUsableGeminiApiKey filters placeholder strings and short junk', () => {
  assert.equal(isUsableGeminiApiKey('MY_GEMINI_API_KEY'), false)
  assert.equal(isUsableGeminiApiKey('YOUR_API_KEY'), false)
  assert.equal(isUsableGeminiApiKey('short'), false)
  assert.equal(isUsableGeminiApiKey('AIzaSyFakeValidLengthTestKey123456'), true)
})

test('sanitizeSafeAvatarUrl blocks javascript: and data: XSS schemes', () => {
  assert.equal(sanitizeSafeAvatarUrl('javascript:alert(1)'), '')
  assert.equal(sanitizeSafeAvatarUrl('data:text/html,<script>alert(1)</script>'), '')
  assert.equal(sanitizeSafeAvatarUrl('/images/ics-mark-transparent.png'), '/images/ics-mark-transparent.png')
  assert.equal(sanitizeSafeAvatarUrl('https://example.com/avatar.png'), 'https://example.com/avatar.png')
})

test('checkRateLimit enforces per-IP request ceiling', () => {
  const fakeReq = { headers: { 'x-forwarded-for': '203.0.113.42' } }
  assert.equal(checkRateLimit(fakeReq, 'unit-test-bucket', 2, 60_000).allowed, true)
  assert.equal(checkRateLimit(fakeReq, 'unit-test-bucket', 2, 60_000).allowed, true)
  assert.equal(checkRateLimit(fakeReq, 'unit-test-bucket', 2, 60_000).allowed, false)
})

test('wrapPcm24kToWavBuffer produces valid RIFF/WAVE header', () => {
  const pcm = Buffer.alloc(4800)
  const wav = wrapPcm24kToWavBuffer(pcm)
  assert.equal(wav.subarray(0, 4).toString('ascii'), 'RIFF')
  assert.equal(wav.subarray(8, 12).toString('ascii'), 'WAVE')
  assert.equal(wav.length, 44 + pcm.length)
})

// 3. Static Integrity Checks (No unsafe innerHTML in notice-pdf, 11 Android Java files intact)
test('notice-pdf.ts has zero innerHTML or document.write calls', () => {
  const src = fs.readFileSync(path.resolve('components/dashboard/notice-pdf.ts'), 'utf8')
  assert.equal(/\.\s*innerHTML\s*=/.test(src), false)
  assert.equal(/doc\.write\s*\(/.test(src), false)
})

test('All 11 Android native Java classes exist under android-native/ with balanced delimiters', () => {
  const javaDir = path.resolve('android-native/java/com/icsacademy/manhappatta')
  const expectedFiles = [
    'CampusAlarmActionReceiver.java',
    'CampusBackgroundNotificationService.java',
    'CampusBootReceiver.java',
    'CampusCallActionReceiver.java',
    'CampusFirebaseMessagingService.java',
    'ClassAlarmActivity.java',
    'ClassAlarmReceiver.java',
    'ClassAlarmScheduler.java',
    'ClassAlarmService.java',
    'IncomingCallActivity.java',
    'MainActivity.java',
  ]

  const actualFiles = fs.readdirSync(javaDir).filter((f) => f.endsWith('.java')).sort()
  assert.deepEqual(actualFiles, expectedFiles)

  for (const file of expectedFiles) {
    const code = fs.readFileSync(path.join(javaDir, file), 'utf8')
    assert.ok(code.startsWith('package com.icsacademy.manhappatta;'), `${file} missing package header`)

    // Strip strings, char literals, and comments before counting braces/parens
    let braces = 0
    let parens = 0
    let inLineComment = false
    let inBlockComment = false
    let inString = false
    let inChar = false
    for (let i = 0; i < code.length; i++) {
      const ch = code[i]
      const next = code[i + 1]
      if (inLineComment) {
        if (ch === '\n') inLineComment = false
        continue
      }
      if (inBlockComment) {
        if (ch === '*' && next === '/') {
          inBlockComment = false
          i++
        }
        continue
      }
      if (inString) {
        if (ch === '\\') {
          i++
        } else if (ch === '"') {
          inString = false
        }
        continue
      }
      if (inChar) {
        if (ch === '\\') {
          i++
        } else if (ch === "'") {
          inChar = false
        }
        continue
      }
      if (ch === '/' && next === '/') {
        inLineComment = true
        i++
        continue
      }
      if (ch === '/' && next === '*') {
        inBlockComment = true
        i++
        continue
      }
      if (ch === '"') {
        inString = true
        continue
      }
      if (ch === "'") {
        inChar = true
        continue
      }
      if (ch === '{') braces++
      else if (ch === '}') braces--
      else if (ch === '(') parens++
      else if (ch === ')') parens--
    }
    assert.equal(braces, 0, `${file} has unbalanced curly braces (${braces})`)
    assert.equal(parens, 0, `${file} has unbalanced parentheses (${parens})`)
  }
})

console.log(`\nAll ${passed} core logic & integrity tests passed!`)
