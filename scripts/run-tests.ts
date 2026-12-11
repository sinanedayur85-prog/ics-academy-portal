import { runAttendanceRecordingTests } from './tests/attendance-recording.test'
import { runLeaveRegisterSyncTests } from './tests/leave-register-sync.test'
import { runFivePmAlarmSuppressionTests } from './tests/five-pm-alarm-suppression.test'

async function main() {
  const startedAt = Date.now()
  console.log('============================================================')
  console.log('  ICS Academy Manhappatta — Automated Regression Test Suite')
  console.log('============================================================\n')

  // 1. Existing core logic, security, Android Java, & modular integrity suite
  await import('./verify-core-logic')

  // 2. Core domain flow test suites
  const attendancePassed = await runAttendanceRecordingTests()
  const leavePassed = await runLeaveRegisterSyncTests()
  const alarmPassed = await runFivePmAlarmSuppressionTests()

  const flowTotal = attendancePassed + leavePassed + alarmPassed
  const elapsedMs = Date.now() - startedAt

  console.log('\n============================================================')
  console.log(
    `  ALL AUTOMATED SUITES PASSED (${flowTotal} flow tests + core integrity suite in ${elapsedMs}ms)`,
  )
  console.log('============================================================')
  process.exit(0)
}

main().catch((err) => {
  console.error('\nAutomated test suite FAILED:', err)
  process.exit(1)
})
