import { runAttendanceRecordingTests } from './tests/attendance-recording.test'
import { runLeaveRegisterSyncTests } from './tests/leave-register-sync.test'
import { runFivePmAlarmSuppressionTests } from './tests/five-pm-alarm-suppression.test'
import { runPasswordSecurityTests } from './tests/password-security.test'
import { runTurathIntegrationTests } from './tests/turath-integration.test'
import { runSyllabusWorkflowTests } from './tests/syllabus-workflow.test'
import { runMessengerHybridStorageTests } from './tests/messenger-hybrid-storage.test'
import { runNotificationTimestampTests } from './tests/notification-timestamps.test'
import { runOpenDaysLeaveRollCallTests } from './tests/open-days-leave-rollcall.test'
import { runOrbitTenMinAlarmTests } from './tests/orbit-ten-min-alarm.test'

async function main() {
  const startedAt = Date.now()
  console.log('============================================================')
  console.log('  ICS Academy Manhappatta — Automated Regression Test Suite')
  console.log('============================================================\n')

  // 1. Existing core logic, security, Android Java, & modular integrity suite
  await import('./verify-core-logic')

  // 2. Core domain flow & security test suites
  const attendancePassed = await runAttendanceRecordingTests()
  const leavePassed = await runLeaveRegisterSyncTests()
  const alarmPassed = await runFivePmAlarmSuppressionTests()
  const passwordSecurityPassed = await runPasswordSecurityTests()
  const turathPassed = await runTurathIntegrationTests()
  const syllabusPassed = await runSyllabusWorkflowTests()
  const messengerHybridPassed = await runMessengerHybridStorageTests()
  const notifTimestampPassed = await runNotificationTimestampTests()
  const openDaysRollCallPassed = await runOpenDaysLeaveRollCallTests()
  const orbitAlarmPassed = await runOrbitTenMinAlarmTests()

  const flowTotal =
    attendancePassed +
    leavePassed +
    alarmPassed +
    passwordSecurityPassed +
    turathPassed +
    syllabusPassed +
    messengerHybridPassed +
    notifTimestampPassed +
    openDaysRollCallPassed +
    orbitAlarmPassed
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
