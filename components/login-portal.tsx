'use client'

import { useCallback, useEffect, useState, type FormEvent } from 'react'
import {
  AlarmClock,
  ArrowRight,
  Bell,
  BellRing,
  BookOpen,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  Crown,
  GraduationCap,
  Smartphone,
  Trash2,
  Users,
  type LucideIcon,
} from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { AnimatedWords } from '@/components/campus-motion'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  ACADEMY_MANAGER,
  ACADEMY_PRINCIPAL,
  ALL_ACADEMY_CLASS_NAMES,
  CLASS_USTHADS,
  authenticateInstitutionManager,
  bindDeviceNotificationIdentity,
  clearDeviceNotificationIdentity,
  findClassLeaderByIdentifier,
  findPrincipalByIdentifier,
  findStudentByAdmissionNo,
  findUsthadByStaffId,
  getCanonicalUsthadId,
  getPrimaryDeviceOwnerIdentity,
  students,
  type ClassUsthad,
  type DeviceBoundIdentity,
} from '@/components/dashboard/data'
import {
  isAndroidNativeApp,
  peekPendingClassAttendanceTarget,
  type PendingClassAttendanceTarget,
} from '@/lib/mobile-pdf'
import {
  disableWebPushSubscription,
  getActiveWebPushState,
  prefetchVapidPublicKey,
  syncWebPushSubscription,
  type PushSupportState,
} from '@/lib/web-push-client'
import { cn } from '@/lib/utils'

type Role = {
  id: string
  tier: string
  title: string
  description: string
  idLabel: string
  idPlaceholder: string
  icon: LucideIcon
  tone: 'lime' | 'cyan'
}

const studentRole: Role = {
  id: 'student',
  tier: 'Student',
  title: 'Student',
  description: 'Attendance, Leave, Kitabs & Messenger.',
  idLabel: 'Student ID',
  idPlaceholder: 'e.g. ICS2K261401',
  icon: GraduationCap,
  tone: 'lime',
}

const classLeaderRole: Role = {
  id: 'class-leader',
  tier: 'Leader',
  title: 'Class Leader',
  description: 'Submit daily class attendance.',
  idLabel: 'Leader ID or Student ID',
  idPlaceholder: 'e.g. CL-14-01 or ICS2K261401',
  icon: Users,
  tone: 'cyan',
}

const teacherRole: Role = {
  id: 'teacher',
  tier: 'Usthad',
  title: 'Usthad',
  description: 'Mark period attendance, syllabus & class duties.',
  idLabel: 'Staff ID or Name',
  idPlaceholder: 'e.g. UST-14 or UST-09',
  icon: BookOpen,
  tone: 'lime',
}

const englishTeacherRole: Role = {
  id: 'teacher',
  tier: 'Teacher',
  title: 'Class Teacher',
  description: 'Manage class attendance, leave & notices.',
  idLabel: 'Staff ID or Name',
  idPlaceholder: 'e.g. UST-09',
  icon: BookOpen,
  tone: 'cyan',
}

const principalRole: Role = {
  id: 'principal',
  tier: 'Admin',
  title: 'Principal',
  description: 'Manage all classes, teachers & holidays.',
  idLabel: 'Principal ID',
  idPlaceholder: 'e.g. ADM-001',
  icon: Crown,
  tone: 'cyan',
}

const institutionRole: Role = {
  id: 'institution',
  tier: 'Manager',
  title: 'Institution',
  description: 'Read-only institutional oversight & leadership appointments.',
  idLabel: 'Manager ID',
  idPlaceholder: 'e.g. MGR-001',
  icon: Building2,
  tone: 'lime',
}

export const dawaCollegeRoles: Role[] = [
  studentRole,
  classLeaderRole,
  teacherRole,
  principalRole,
  institutionRole,
]

export const englishSchoolRoles: Role[] = [
  studentRole,
  englishTeacherRole,
  {
    ...principalRole,
    tier: 'Admin',
    tone: 'lime',
    description: 'Manage all classes, teachers & holidays.',
  },
]

type LoginPortalProps = {
  id: string
  eyebrow: string
  description: string
  roles: Role[]
  gridClassName: string
  className?: string
  portalScope?: 'dawa-college' | 'english-school'
  onStudentLogin?: () => void
  onClassLeaderLogin?: () => void
  onUsthadLogin?: (usthad: ClassUsthad) => void
  onPrincipalLogin?: () => void
  onInstitutionLogin?: () => void
}

const DEMO_STUDENT = { identifier: 'ICS-2026-0142', password: 'password123' }

export function LoginPortal({
  id,
  eyebrow,
  description,
  roles,
  gridClassName,
  className,
  portalScope = 'dawa-college',
  onStudentLogin,
  onClassLeaderLogin,
  onUsthadLogin,
  onPrincipalLogin,
  onInstitutionLogin,
}: LoginPortalProps) {
  // Null by default so the login form only appears directly below the card the user clicks
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [invalidRoleId, setInvalidRoleId] = useState<string | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [setAsPrimaryOwner, setSetAsPrimaryOwner] = useState(false)
  const [primaryOwner, setPrimaryOwner] = useState<DeviceBoundIdentity | null>(() =>
    typeof window !== 'undefined' ? getPrimaryDeviceOwnerIdentity() : null,
  )
  const [ownerEditorOpen, setOwnerEditorOpen] = useState(false)
  const [ownerRoleInput, setOwnerRoleInput] = useState<
    'usthad' | 'student' | 'class-leader' | 'principal' | 'institution'
  >('usthad')
  const [ownerIdInput, setOwnerIdInput] = useState('')
  const [ownerFeedback, setOwnerFeedback] = useState<{
    kind: 'success' | 'error'
    text: string
  } | null>(null)
  const [pushState, setPushState] = useState<PushSupportState>('ready')
  const [isNativeApk, setIsNativeApk] = useState(false)
  const [pushBusy, setPushBusy] = useState(false)
  const [prefilledIdentifier, setPrefilledIdentifier] = useState('')
  const [pendingAttendanceNotice, setPendingAttendanceNotice] =
    useState<PendingClassAttendanceTarget | null>(null)

  const refreshOwnerAndPush = useCallback(async () => {
    setPrimaryOwner(getPrimaryDeviceOwnerIdentity())
    if (isAndroidNativeApp()) {
      setIsNativeApk(true)
      return
    }
    const info = await getActiveWebPushState()
    setPushState(info.state)
  }, [])

  useEffect(() => {
    if (portalScope !== 'dawa-college') return
    void refreshOwnerAndPush()
    void prefetchVapidPublicKey()

    const onOwnerOrPushChange = () => {
      void refreshOwnerAndPush()
    }

    const applyPendingAttendanceHandoff = (detail?: Partial<PendingClassAttendanceTarget>) => {
      const target =
        detail && detail.className && detail.periodIndex
          ? {
              className: detail.className,
              periodIndex: detail.periodIndex,
              subject: detail.subject,
              timeRange: detail.timeRange,
              usthadStaffId: detail.usthadStaffId,
              roleHint: detail.roleHint,
              createdAtMs: Date.now(),
            }
          : peekPendingClassAttendanceTarget()
      if (!target) return
      const owner = getPrimaryDeviceOwnerIdentity()
      setPendingAttendanceNotice(target)
      setSelectedId('teacher')
      setPrefilledIdentifier(target.usthadStaffId || owner?.identifierHint || '')
      setInvalidRoleId(null)
      setErrorMessage(null)
      window.setTimeout(() => {
        const portalEl = document.getElementById(id)
        if (portalEl) {
          portalEl.scrollIntoView({ behavior: 'smooth', block: 'start' })
        }
      }, 100)
    }

    const onOpenUsthadLogin = (e: Event) => {
      const custom = e as CustomEvent<Partial<PendingClassAttendanceTarget>>
      applyPendingAttendanceHandoff(custom.detail)
    }

    // Check if user opened app from a closed-app Class Attendance notification while logged out
    if (peekPendingClassAttendanceTarget()) {
      applyPendingAttendanceHandoff()
    }

    window.addEventListener('ics-device-owner-changed', onOwnerOrPushChange)
    window.addEventListener('ics-push-status-changed', onOwnerOrPushChange)
    window.addEventListener('ics-open-usthad-login-for-attendance', onOpenUsthadLogin)
    return () => {
      window.removeEventListener('ics-device-owner-changed', onOwnerOrPushChange)
      window.removeEventListener('ics-push-status-changed', onOwnerOrPushChange)
      window.removeEventListener('ics-open-usthad-login-for-attendance', onOpenUsthadLogin)
    }
  }, [id, portalScope, refreshOwnerAndPush])

  function handleSavePhoneOwner(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const cleanId = ownerIdInput.trim()
    if (!cleanId) {
      setOwnerFeedback({ kind: 'error', text: 'Please enter a valid Academy ID.' })
      return
    }

    if (ownerRoleInput === 'usthad') {
      const matched =
        findUsthadByStaffId(cleanId) ??
        (cleanId.toUpperCase() === 'TCH-0217' ? CLASS_USTHADS[0] : undefined)
      if (!matched) {
        setOwnerFeedback({
          kind: 'error',
          text: 'Usthad not found. Enter a valid Staff ID (e.g. UST-09, UST-14) or name.',
        })
        return
      }
      const canonicalUsthadId = getCanonicalUsthadId(matched.id)
      const isPrin = canonicalUsthadId === getCanonicalUsthadId(ACADEMY_PRINCIPAL.usthadId)
      bindDeviceNotificationIdentity(
        {
          role: 'usthad',
          actorId: canonicalUsthadId,
          actorName: matched.name,
          className: matched.className,
          assignedClasses: isPrin
            ? ACADEMY_PRINCIPAL.assignedClasses || ['BS 3', 'BS 1']
            : matched.teachingBatches && matched.teachingBatches.length > 0
              ? [...matched.teachingBatches]
              : [matched.className],
          isStaff: true,
          isPrincipal: isPrin,
          identifierHint: matched.staffId,
        },
        { forceOverwritePrimaryOwner: true },
      )
      setPrimaryOwner(getPrimaryDeviceOwnerIdentity())
      setOwnerEditorOpen(false)
      setOwnerIdInput('')
      setOwnerFeedback({
        kind: 'success',
        text: `${matched.name} is now set as this phone's Owner. All notifications & 30s class alarms will arrive even while logged out.`,
      })
      return
    }

    if (ownerRoleInput === 'principal') {
      const matched = findPrincipalByIdentifier(cleanId)
      if (!matched) {
        setOwnerFeedback({
          kind: 'error',
          text: 'Principal ID not recognized. Use your official Principal ID (e.g. ADM-001).',
        })
        return
      }
      bindDeviceNotificationIdentity(
        {
          role: 'principal',
          actorId: getCanonicalUsthadId(ACADEMY_PRINCIPAL.usthadId),
          actorName: ACADEMY_PRINCIPAL.name,
          className: ACADEMY_PRINCIPAL.assignedClassName || 'BS 3',
          assignedClasses: ACADEMY_PRINCIPAL.assignedClasses || ['BS 3', 'BS 1'],
          isStaff: true,
          isPrincipal: true,
          identifierHint: ACADEMY_PRINCIPAL.staffId,
        },
        { forceOverwritePrimaryOwner: true },
      )
      setPrimaryOwner(getPrimaryDeviceOwnerIdentity())
      setOwnerEditorOpen(false)
      setOwnerIdInput('')
      setOwnerFeedback({
        kind: 'success',
        text: `${ACADEMY_PRINCIPAL.name} (Principal) is now set as this phone's Owner.`,
      })
      return
    }

    if (ownerRoleInput === 'institution') {
      const cleanUpper = cleanId.toUpperCase()
      const matchesManager =
        cleanUpper === ACADEMY_MANAGER.staffId.toUpperCase() ||
        cleanId.toLowerCase().includes('naeem')
      if (!matchesManager) {
        setOwnerFeedback({
          kind: 'error',
          text: 'Manager ID not recognized. Enter the official Manager ID (e.g. MGR-001).',
        })
        return
      }
      bindDeviceNotificationIdentity(
        {
          role: 'institution',
          actorId: ACADEMY_MANAGER.id,
          actorName: ACADEMY_MANAGER.name,
          className: 'Institution',
          assignedClasses: [...ALL_ACADEMY_CLASS_NAMES],
          isStaff: true,
          isPrincipal: true,
          identifierHint: ACADEMY_MANAGER.staffId,
        },
        { forceOverwritePrimaryOwner: true },
      )
      setPrimaryOwner(getPrimaryDeviceOwnerIdentity())
      setOwnerEditorOpen(false)
      setOwnerIdInput('')
      setOwnerFeedback({
        kind: 'success',
        text: `${ACADEMY_MANAGER.name} (Institution Manager) is now set as this phone's Owner.`,
      })
      return
    }

    if (ownerRoleInput === 'class-leader') {
      const matched = findClassLeaderByIdentifier(cleanId)
      if (!matched) {
        setOwnerFeedback({
          kind: 'error',
          text: 'Class Leader ID not found. Enter a valid Leader ID (e.g. CL-14-01) or Student ID.',
        })
        return
      }
      bindDeviceNotificationIdentity(
        {
          role: 'class-leader',
          actorId: matched.student.id,
          actorName: matched.student.name,
          className: matched.student.className,
          assignedClasses: [matched.student.className],
          isStaff: false,
          isPrincipal: false,
          identifierHint: matched.leaderId,
        },
        { forceOverwritePrimaryOwner: true },
      )
      setPrimaryOwner(getPrimaryDeviceOwnerIdentity())
      setOwnerEditorOpen(false)
      setOwnerIdInput('')
      setOwnerFeedback({
        kind: 'success',
        text: `${matched.student.name} (${matched.student.className}) is now set as this phone's Owner.`,
      })
      return
    }

    // Student
    const matchedStudent =
      findStudentByAdmissionNo(cleanId) ??
      (cleanId.toUpperCase() === DEMO_STUDENT.identifier ? students[0] : undefined)
    if (!matchedStudent) {
      setOwnerFeedback({
        kind: 'error',
        text: 'Student not found. Enter a valid Admission ID (e.g. ICS2K261401).',
      })
      return
    }
    bindDeviceNotificationIdentity(
      {
        role: 'student',
        actorId: matchedStudent.id,
        actorName: matchedStudent.name,
        className: matchedStudent.className,
        assignedClasses: [matchedStudent.className],
        isStaff: false,
        isPrincipal: false,
        identifierHint: matchedStudent.admissionNo,
      },
      { forceOverwritePrimaryOwner: true },
    )
    setPrimaryOwner(getPrimaryDeviceOwnerIdentity())
    setOwnerEditorOpen(false)
    setOwnerIdInput('')
    setOwnerFeedback({
      kind: 'success',
      text: `${matchedStudent.name} (${matchedStudent.className}) is now set as this phone's Owner.`,
    })
  }

  async function handleEnableOwnerNotifications() {
    setPushBusy(true)
    setOwnerFeedback(null)
    try {
      const result = await syncWebPushSubscription({ requestPermission: true })
      setPushState(result.state)
      if (result.ok) {
        setOwnerFeedback({
          kind: 'success',
          text: 'Phone notifications are now enabled! Alerts will arrive even when logged out.',
        })
      } else {
        setOwnerFeedback({
          kind: 'error',
          text:
            result.state === 'ios-needs-home-screen'
              ? 'On iPhone, tap Share → Add to Home Screen first, then open the installed app to enable alerts.'
              : result.error || 'Could not enable notifications on this device.',
        })
      }
    } finally {
      setPushBusy(false)
    }
  }

  async function handleClearPhoneOwner() {
    clearDeviceNotificationIdentity()
    if (!isAndroidNativeApp()) {
      await disableWebPushSubscription()
    }
    setPrimaryOwner(null)
    setOwnerEditorOpen(false)
    setOwnerFeedback({
      kind: 'success',
      text: 'Phone Owner cleared. This device will not receive logged-out notifications.',
    })
  }

  function handleRoleSubmit(role: Role, event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const identifier = String(data.get('identifier') ?? '').trim()
    const password = String(data.get('password') ?? '').trim()
    const forceOverwritePrimaryOwner = setAsPrimaryOwner

    // Strictly block Da'wa College IDs and logins inside the ICS English School portal
    if (portalScope === 'english-school') {
      setInvalidRoleId(role.id)
      setErrorMessage(
        "ICS English School portal is separate and currently unavailable. Da'wa College Student, Usthad, Principal & Manager IDs cannot be used here — please sign in under the Da'wa College portal above.",
      )
      return
    }

    if (role.id === 'student' && password.length > 0) {
      const matchedStudent = findStudentByAdmissionNo(identifier)
      if (matchedStudent && onStudentLogin) {
        setInvalidRoleId(null)
        window.localStorage.setItem('loggedInStudentId', matchedStudent.id)
        window.localStorage.setItem(`ics_own_password_${matchedStudent.id}`, password)
        window.localStorage.setItem('authRole', 'student')
        bindDeviceNotificationIdentity(
          {
            role: 'student',
            actorId: matchedStudent.id,
            actorName: matchedStudent.name,
            className: matchedStudent.className,
            assignedClasses: [matchedStudent.className],
            isStaff: false,
            isPrincipal: false,
            identifierHint: matchedStudent.admissionNo,
          },
          { forceOverwritePrimaryOwner },
        )
        onStudentLogin()
        return
      }
      if (
        identifier.toUpperCase() === DEMO_STUDENT.identifier &&
        password === DEMO_STUDENT.password &&
        onStudentLogin
      ) {
        setInvalidRoleId(null)
        window.localStorage.setItem('loggedInStudentId', students[0].id)
        window.localStorage.setItem(`ics_own_password_${students[0].id}`, password)
        window.localStorage.setItem('authRole', 'student')
        bindDeviceNotificationIdentity(
          {
            role: 'student',
            actorId: students[0].id,
            actorName: students[0].name,
            className: students[0].className,
            assignedClasses: [students[0].className],
            isStaff: false,
            isPrincipal: false,
            identifierHint: students[0].admissionNo,
          },
          { forceOverwritePrimaryOwner },
        )
        onStudentLogin()
        return
      }
    }

    if (role.id === 'class-leader' && password.length > 0) {
      const matchedLeader = findClassLeaderByIdentifier(identifier)
      if (matchedLeader && (onClassLeaderLogin || onStudentLogin)) {
        setInvalidRoleId(null)
        window.localStorage.setItem('loggedInStudentId', matchedLeader.student.id)
        window.localStorage.setItem(`ics_own_password_${matchedLeader.student.id}`, password)
        window.localStorage.setItem('loggedInLeaderId', matchedLeader.leaderId)
        window.localStorage.setItem(
          'loggedInLeaderRoleTitle',
          matchedLeader.roleTitle,
        )
        window.localStorage.setItem('authRole', 'class-leader')
        bindDeviceNotificationIdentity(
          {
            role: 'class-leader',
            actorId: matchedLeader.student.id,
            actorName: matchedLeader.student.name,
            className: matchedLeader.student.className,
            assignedClasses: [matchedLeader.student.className],
            isStaff: false,
            isPrincipal: false,
            identifierHint: matchedLeader.leaderId,
          },
          { forceOverwritePrimaryOwner },
        )
        if (onClassLeaderLogin) {
          onClassLeaderLogin()
        } else {
          onStudentLogin?.()
        }
        return
      }
    }

    if (role.id === 'teacher' && password.length > 0) {
      const matchedUsthad =
        findUsthadByStaffId(identifier) ??
        (identifier.toUpperCase() === 'TCH-0217' ? CLASS_USTHADS[0] : undefined)
      if (matchedUsthad && onUsthadLogin) {
        setInvalidRoleId(null)
        window.localStorage.setItem('loggedInUsthadId', matchedUsthad.id)
        window.localStorage.setItem('usthadStaffId', matchedUsthad.staffId)
        window.localStorage.setItem('authRole', 'usthad')
        const canonicalUsthadId = getCanonicalUsthadId(matchedUsthad.id)
        const isPrin = canonicalUsthadId === getCanonicalUsthadId(ACADEMY_PRINCIPAL.usthadId)
        bindDeviceNotificationIdentity(
          {
            role: 'usthad',
            actorId: canonicalUsthadId,
            actorName: matchedUsthad.name,
            className: matchedUsthad.className,
            assignedClasses: isPrin
              ? ACADEMY_PRINCIPAL.assignedClasses || ['BS 3', 'BS 1']
              : matchedUsthad.teachingBatches && matchedUsthad.teachingBatches.length > 0
                ? [...matchedUsthad.teachingBatches]
                : [matchedUsthad.className],
            isStaff: true,
            isPrincipal: isPrin,
            identifierHint: matchedUsthad.staffId,
          },
          { forceOverwritePrimaryOwner },
        )
        onUsthadLogin(matchedUsthad)
        return
      }
    }

    if (role.id === 'principal' && password.length > 0) {
      const matchedPrincipal = findPrincipalByIdentifier(identifier)
      if (matchedPrincipal && onPrincipalLogin) {
        setInvalidRoleId(null)
        window.localStorage.setItem(
          'loggedInPrincipalId',
          ACADEMY_PRINCIPAL.staffId,
        )
        window.localStorage.setItem(
          'loggedInUsthadId',
          ACADEMY_PRINCIPAL.usthadId,
        )
        window.localStorage.setItem('authRole', 'principal')
        bindDeviceNotificationIdentity(
          {
            role: 'principal',
            actorId: ACADEMY_PRINCIPAL.usthadId,
            actorName: ACADEMY_PRINCIPAL.name,
            className: ACADEMY_PRINCIPAL.assignedClassName || 'BS 3',
            assignedClasses: ACADEMY_PRINCIPAL.assignedClasses || ['BS 3', 'BS 1'],
            isStaff: true,
            isPrincipal: true,
            identifierHint: ACADEMY_PRINCIPAL.staffId,
          },
          { forceOverwritePrimaryOwner },
        )
        onPrincipalLogin()
        return
      }
    }

    if (role.id === 'institution' && password.length > 0) {
      const matchedManager = authenticateInstitutionManager(identifier, password)
      if (matchedManager && onInstitutionLogin) {
        setInvalidRoleId(null)
        setErrorMessage(null)
        window.localStorage.setItem('loggedInManagerId', ACADEMY_MANAGER.id)
        window.localStorage.setItem('authRole', 'institution')
        bindDeviceNotificationIdentity(
          {
            role: 'institution',
            actorId: ACADEMY_MANAGER.id,
            actorName: ACADEMY_MANAGER.name,
            className: 'Institution',
            assignedClasses: [...ALL_ACADEMY_CLASS_NAMES],
            isStaff: true,
            isPrincipal: true,
            identifierHint: ACADEMY_MANAGER.staffId,
          },
          { forceOverwritePrimaryOwner },
        )
        onInstitutionLogin()
        return
      }
      setInvalidRoleId(role.id)
      setErrorMessage(
        'Invalid Institution Manager credentials. Please verify Manager ID and Password.',
      )
      return
    }

    setInvalidRoleId(role.id)
    setErrorMessage('Invalid credentials. Please check your ID and password.')
  }

  return (
    <section
      id={id}
      className={cn(
        'relative overflow-hidden bg-background transition-colors duration-200',
        className,
      )}
    >
      <div className="relative z-10 mx-auto flex max-w-7xl flex-col gap-10 px-6 py-20 md:py-28">
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: false, amount: 0.2 }}
          transition={{ duration: 1.2, ease: [0.22, 1, 0.36, 1] }}
          className="flex max-w-2xl flex-col gap-3"
        >
          <p className="text-xs font-semibold tracking-[0.2em] text-[#0077CC] dark:text-[#0095F6] uppercase">
            {eyebrow}
          </p>
          <h2 className="text-balance font-display text-4xl font-bold md:text-5xl">
            <AnimatedWords text="Choose Your Role" stagger={0.08} />
          </h2>
          <p className="text-pretty font-normal tracking-wide text-base leading-relaxed text-muted-foreground md:text-lg">
            {description}
          </p>
        </motion.div>

        {/* Dedicated Login-Screen Phone Owner Selector (for Logged-Out Notifications & Usthad 30s Class Alarms) */}
        {portalScope === 'dawa-college' && (
          <div className="rounded-3xl bg-card p-5 sm:p-6">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3.5">
                <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-[#0095F6]/12 text-[#0077CC] dark:text-[#0095F6]">
                  <Smartphone className="size-5" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="text-[11px] font-bold tracking-[0.16em] text-[#0077CC] uppercase dark:text-[#0095F6]">
                    Phone Owner &amp; Logged-Out Alerts
                  </p>
                  {primaryOwner ? (
                    <>
                      <h3 className="mt-0.5 text-base font-bold text-foreground">
                        {primaryOwner.actorName}{' '}
                        <span className="font-medium text-muted-foreground">
                          ·{' '}
                          {primaryOwner.role === 'usthad'
                            ? 'Usthad'
                            : primaryOwner.role === 'principal'
                              ? 'Principal'
                              : primaryOwner.role === 'institution'
                                ? 'Institution Manager'
                                : primaryOwner.role === 'class-leader'
                                  ? `Class Leader (${primaryOwner.className})`
                                  : `Student (${primaryOwner.className})`}
                        </span>
                      </h3>
                      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                        All campus notifications
                        {primaryOwner.role === 'usthad' || primaryOwner.role === 'principal'
                          ? ' and automatic 30s class-time alarms'
                          : ''}{' '}
                        stay active on this phone even while logged out.
                      </p>
                    </>
                  ) : (
                    <>
                      <h3 className="mt-0.5 text-base font-bold text-foreground">
                        No Phone Owner Set Yet
                      </h3>
                      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                        Set this phone&apos;s owner once to receive all academy notifications
                        (and Usthad 30s class alarms) even when logged out.
                      </p>
                    </>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {primaryOwner && !isNativeApk && pushState !== 'subscribed' && (
                  <button
                    type="button"
                    disabled={pushBusy}
                    onClick={() => void handleEnableOwnerNotifications()}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-2xl bg-[#0095F6] px-4 text-xs font-semibold text-white transition-colors active:scale-[0.98] hover:bg-[#0086E0] disabled:opacity-60"
                  >
                    <BellRing className="size-4 shrink-0" aria-hidden="true" />
                    <span>{pushBusy ? 'Enabling...' : 'Enable Phone Notifications'}</span>
                  </button>
                )}

                {primaryOwner && (isNativeApk || pushState === 'subscribed') && (
                  <span className="inline-flex min-h-[40px] items-center gap-1.5 rounded-2xl bg-emerald-500/12 px-3.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
                    <span>Alerts Active</span>
                  </span>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setOwnerEditorOpen((prev) => !prev)
                    setOwnerFeedback(null)
                    if (primaryOwner) {
                      setOwnerRoleInput(primaryOwner.role)
                    }
                  }}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-2xl bg-background px-4 text-xs font-semibold text-foreground transition-colors active:scale-[0.98] hover:bg-muted dark:bg-white/8"
                >
                  <Bell className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    {ownerEditorOpen
                      ? 'Close'
                      : primaryOwner
                        ? 'Change Owner'
                        : 'Set Phone Owner'}
                  </span>
                </button>

                {primaryOwner && (
                  <button
                    type="button"
                    onClick={() => void handleClearPhoneOwner()}
                    aria-label="Remove Phone Owner"
                    title="Remove Phone Owner"
                    className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-2xl bg-background text-muted-foreground transition-colors hover:bg-red-500/10 hover:text-red-500 dark:bg-white/8"
                  >
                    <Trash2 className="size-4" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>

            {ownerFeedback && (
              <p
                role="status"
                className={cn(
                  'mt-3 rounded-2xl px-3.5 py-2.5 text-xs font-medium',
                  ownerFeedback.kind === 'success'
                    ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                    : 'bg-red-500/12 text-red-600 dark:text-red-400',
                )}
              >
                {ownerFeedback.text}
              </p>
            )}

            <AnimatePresence initial={false}>
              {ownerEditorOpen && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
                  className="overflow-hidden"
                >
                  <form
                    onSubmit={handleSavePhoneOwner}
                    className="mt-4 flex flex-col gap-3.5 border-t border-border/60 pt-4"
                  >
                    <div className="flex flex-wrap gap-2">
                      {(
                        [
                          { id: 'usthad', label: 'Usthad' },
                          { id: 'student', label: 'Student' },
                          { id: 'class-leader', label: 'Class Leader' },
                          { id: 'principal', label: 'Principal' },
                          { id: 'institution', label: 'Institution' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            setOwnerRoleInput(opt.id)
                            setOwnerFeedback(null)
                          }}
                          className={cn(
                            'min-h-[40px] rounded-xl px-3.5 text-xs font-semibold transition-colors',
                            ownerRoleInput === opt.id
                              ? 'bg-[#0095F6] text-white'
                              : 'bg-background text-muted-foreground hover:text-foreground dark:bg-white/8',
                          )}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-col gap-2.5 sm:flex-row">
                      <Input
                        value={ownerIdInput}
                        onChange={(e) => setOwnerIdInput(e.target.value)}
                        placeholder={
                          ownerRoleInput === 'usthad'
                            ? 'Enter Staff ID (e.g. UST-09 or UST-14)'
                            : ownerRoleInput === 'principal'
                              ? 'Enter Principal ID (e.g. ADM-001)'
                              : ownerRoleInput === 'institution'
                                ? 'Enter Manager ID (e.g. MGR-001)'
                                : ownerRoleInput === 'class-leader'
                                  ? 'Enter Leader ID (e.g. CL-14-01)'
                                  : 'Enter Student Admission ID (e.g. ICS2K261401)'
                        }
                        className="h-11 flex-1 rounded-2xl bg-background dark:bg-black"
                      />
                      <Button
                        type="submit"
                        className="h-11 shrink-0 rounded-2xl px-6 text-xs font-semibold"
                      >
                        Save Phone Owner
                      </Button>
                    </div>
                  </form>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}

        <div
          aria-label={`Select your role for the ${eyebrow}`}
          className={cn('grid items-start gap-4', gridClassName)}
        >
          {roles.map((role, index) => {
            const Icon = role.icon
            const isActive = role.id === selectedId
            const isInvalid = invalidRoleId === role.id

            return (
              <motion.div
                key={role.id}
                initial={{ opacity: 0, y: 18 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: false, amount: 0.12 }}
                transition={{
                  duration: 1.25,
                  delay: index * 0.12,
                  ease: [0.22, 1, 0.36, 1],
                }}
                className="will-change-[transform,opacity]"
              >
                <div
                  className={cn(
                    'group relative flex flex-col rounded-3xl transition-all duration-200 ease-out',
                    isActive
                      ? 'bg-[#E9EEF2] dark:bg-[#141A1F]'
                      : 'bg-card hover:bg-[#EAEFF3] dark:hover:bg-[#11171D]',
                  )}
                >
                <button
                  type="button"
                  aria-expanded={isActive}
                  onClick={() => {
                    setSelectedId((prev) => (prev === role.id ? null : role.id))
                    setInvalidRoleId(null)
                    setErrorMessage(null)
                  }}
                  className="flex w-full cursor-pointer flex-col gap-5 rounded-3xl p-6 text-left outline-none active:scale-[0.985] transition-transform duration-150"
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={cn(
                        'flex size-12 items-center justify-center rounded-2xl transition-colors',
                        isActive
                          ? 'bg-[#0095F6] text-white'
                          : 'bg-[#0095F6]/12 text-[#0077CC] dark:text-[#0095F6]',
                      )}
                    >
                      <Icon className="size-6 stroke-[1.9]" aria-hidden="true" />
                    </span>

                    <div className="flex items-center gap-2">
                      {isActive ? (
                        <span className="flex size-6 items-center justify-center rounded-full bg-[#0095F6] text-white">
                          <Check className="size-3.5 stroke-[2.5]" aria-hidden="true" />
                        </span>
                      ) : (
                        <span className="text-xs font-medium text-muted-foreground">
                          {role.tier}
                        </span>
                      )}
                      <span
                        className={cn(
                          'flex size-7 items-center justify-center rounded-full bg-background/70 text-muted-foreground transition-transform duration-300 dark:bg-white/8',
                          isActive && 'rotate-180 bg-[#0095F6]/15 text-[#0095F6]',
                        )}
                      >
                        <ChevronDown className="size-4" aria-hidden="true" />
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-col gap-2">
                    <h3 className="font-display text-2xl font-semibold text-foreground">
                      {role.title}
                    </h3>
                    <p className="text-sm leading-relaxed text-muted-foreground">
                      {role.description}
                    </p>
                  </div>

                  {!isActive && (
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0077CC] dark:text-[#0095F6]">
                      Tap to enter ID &amp; Password
                      <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
                    </span>
                  )}
                </button>

                <AnimatePresence initial={false}>
                  {isActive && (
                    <motion.div
                      key={`${role.id}-login-form`}
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
                      className="overflow-hidden"
                    >
                      <div className="px-6 pt-2 pb-6">
                        <div className="mb-4 flex flex-col gap-1">
                          <p className="text-xs font-bold tracking-wider text-[#0077CC] dark:text-[#0095F6] uppercase">
                            {role.tier} access
                          </p>
                          <p className="text-sm font-semibold text-foreground">
                            Log in as {role.title}
                          </p>
                          {role.id === 'teacher' && pendingAttendanceNotice && (
                            <div className="mt-2 flex items-center gap-2 rounded-2xl bg-[#0095F6]/12 px-3 py-2 text-xs font-semibold text-[#0077CC] dark:text-[#38B6FF]">
                              <AlarmClock className="size-4 shrink-0" aria-hidden="true" />
                              <span>
                                Sign in to open Class {pendingAttendanceNotice.className} · Period{' '}
                                {pendingAttendanceNotice.periodIndex} Attendance
                              </span>
                            </div>
                          )}
                        </div>

                        <form
                          onSubmit={(e) => handleRoleSubmit(role, e)}
                          className="flex flex-col gap-4"
                          aria-describedby={`${id}-${role.id}-status`}
                        >
                          <div className="flex flex-col gap-1.5">
                            <Label htmlFor={`${id}-${role.id}-id`}>
                              {role.idLabel}
                            </Label>
                            <Input
                              id={`${id}-${role.id}-id`}
                              name="identifier"
                              required
                              autoFocus
                              autoComplete="username"
                              defaultValue={
                                role.id === 'teacher' && prefilledIdentifier
                                  ? prefilledIdentifier
                                  : undefined
                              }
                              key={`${id}-${role.id}-${prefilledIdentifier}`}
                              placeholder={role.idPlaceholder}
                              onChange={() => {
                                if (isInvalid) setInvalidRoleId(null)
                              }}
                              className="h-11 rounded-2xl bg-background dark:bg-black"
                            />
                          </div>

                          <div className="flex flex-col gap-1.5">
                            <Label htmlFor={`${id}-${role.id}-password`}>
                              Password
                            </Label>
                            <Input
                              id={`${id}-${role.id}-password`}
                              name="password"
                              type="password"
                              required
                              autoComplete="current-password"
                              placeholder="Enter your password"
                              onChange={() => {
                                if (isInvalid) setInvalidRoleId(null)
                              }}
                              className="h-11 rounded-2xl bg-background dark:bg-black"
                            />
                          </div>

                          {primaryOwner && (
                            <div className="rounded-2xl bg-background/70 p-3.5 text-xs dark:bg-black/70">
                              <p className="font-semibold text-foreground">
                                Phone Notification Owner: {primaryOwner.actorName} ({primaryOwner.className})
                              </p>
                              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                                If a friend logs in temporarily on this phone, their notifications will NOT come after they log out.
                              </p>
                              <label className="mt-2.5 flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
                                <input
                                  type="checkbox"
                                  checked={setAsPrimaryOwner}
                                  onChange={(e) => setSetAsPrimaryOwner(e.target.checked)}
                                  className="size-4 rounded accent-[#0095F6]"
                                />
                                <span>Set this new login ID as this phone&apos;s Primary Owner</span>
                              </label>
                            </div>
                          )}

                          <Button
                            type="submit"
                            className="mt-1 h-12 w-full rounded-full text-sm font-semibold"
                          >
                            Log in to portal
                            <ArrowRight data-icon="inline-end" />
                          </Button>

                          {isInvalid && (
                            <p
                              id={`${id}-${role.id}-status`}
                              role="status"
                              className="text-xs font-medium text-red-500"
                            >
                              {errorMessage ||
                                'Invalid credentials. Please check your ID and password.'}
                            </p>
                          )}

                          <p className="text-xs leading-relaxed text-muted-foreground">
                            Forgot your credentials? Contact the academy office
                            to reset your access.
                          </p>
                        </form>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
                </div>
              </motion.div>
            )
          })}
        </div>
      </div>
    </section>
  )
}
