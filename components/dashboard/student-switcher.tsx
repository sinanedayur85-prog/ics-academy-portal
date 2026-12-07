'use client'

import { useEffect, useId, useRef, useState } from 'react'
import Link from 'next/link'
import {
  Award,
  BookOpen,
  Building2,
  Camera,
  Check,
  Eye,
  EyeOff,
  GraduationCap,
  Hash,
  KeyRound,
  LogOut,
  Pencil,
  PlayCircle,
  ShieldCheck,
  User,
  Volume2,
  X,
} from 'lucide-react'
import {
  ACADEMY_MANAGER,
  ACADEMY_PRINCIPAL,
  OFFICIAL_CLASS_USTHADS,
  getAccountCustomPassword,
  getCanonicalUsthadId,
  updateNonStudentCredentialsBySelf,
  updateStudentPasswordBySelf,
  type ClassUsthad,
  type PrincipalProfile,
  type Student,
  students,
} from '@/components/dashboard/data'
import { AppVideoGuideModal, unlockAndroidAudioOnGesture } from '@/components/dashboard/app-video-guide'
import {
  ProfilePhotoModal,
  StudentProfilePhotoModal,
} from '@/components/dashboard/student-profile-photo-modal'
import { cn } from '@/lib/utils'

function initials(name: string) {
  const cleanedParts = name
    .split(' ')
    .map((part) => part.trim())
    .filter(
      (part) =>
        Boolean(part) &&
        ![
          'dr.',
          'dr',
          'usthad',
          'prof.',
          'prof',
          'shaykh',
          'shaikhuna',
          'maulana',
          'hafiz',
        ].includes(part.toLowerCase()),
    )
  const source = cleanedParts.length > 0 ? cleanedParts : name.split(' ').filter(Boolean)
  return source
    .map((part) => part[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()
}

export function ProfileInitialsAvatar({
  name,
  avatarUrl,
  className,
}: {
  name: string
  avatarUrl?: string
  className?: string
}) {
  if (avatarUrl) {
    return (
      <span
        className={cn(
          'relative inline-flex size-9 shrink-0 overflow-hidden rounded-full bg-muted',
          className,
        )}
      >
        <img
          src={avatarUrl}
          alt={name}
          className="size-full object-cover object-top"
        />
      </span>
    )
  }
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex size-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-tr from-[#7C3AED] via-[#4F46E5] to-[#0095F6] text-xs font-bold text-white',
        className,
      )}
    >
      {initials(name)}
    </span>
  )
}

export function StudentAvatar({ student, className }: { student: Student; className?: string }) {
  return (
    <ProfileInitialsAvatar
      name={student.name}
      avatarUrl={student.avatarUrl}
      className={className}
    />
  )
}

type StudentSwitcherProps = {
  student: Student
}

export function StudentSwitcher({ student }: StudentSwitcherProps) {
  const [open, setOpen] = useState(false)
  const [guideOpen, setGuideOpen] = useState(false)
  const [photoModalOpen, setPhotoModalOpen] = useState(false)
  const [showOwnPassword, setShowOwnPassword] = useState(false)
  const [editingPassword, setEditingPassword] = useState(false)
  const [newPasswordInput, setNewPasswordInput] = useState('')
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('')
  const [credFeedback, setCredFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null)
  const [, setConfigVersion] = useState(0)
  const containerRef = useRef<HTMLDivElement>(null)
  const popoverId = useId()

  useEffect(() => {
    const syncConfig = () => setConfigVersion((v) => v + 1)
    window.addEventListener('ics-academy-config-updated', syncConfig)
    return () => {
      window.removeEventListener('ics-academy-config-updated', syncConfig)
    }
  }, [])

  const liveStudent = students.find((s) => s.id === student.id) ?? student
  const savedCustomPassword = getAccountCustomPassword(liveStudent.id)

  const ownPassword =
    savedCustomPassword ||
    (typeof window !== 'undefined' &&
      window.localStorage.getItem(`ics_own_password_${liveStudent.id}`)) ||
    liveStudent.admissionNo

  const isClassLeader =
    typeof window !== 'undefined' && window.localStorage.getItem('authRole') === 'class-leader'

  useEffect(() => {
    if (!open) {
      setShowOwnPassword(false)
      setEditingPassword(false)
      setNewPasswordInput('')
      setConfirmPasswordInput('')
      setCredFeedback(null)
      return
    }
    function handlePointerDown(event: PointerEvent) {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false)
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  function handleSaveStudentPassword(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const cleanNext = newPasswordInput.trim()
    const cleanConfirm = confirmPasswordInput.trim()
    if (cleanNext !== cleanConfirm) {
      setCredFeedback({ kind: 'error', text: 'Passwords do not match.' })
      return
    }
    const res = updateStudentPasswordBySelf(liveStudent.id, cleanNext)
    if (!res.ok) {
      setCredFeedback({ kind: 'error', text: res.error || 'Could not update password.' })
      return
    }
    setEditingPassword(false)
    setNewPasswordInput('')
    setConfirmPasswordInput('')
    setCredFeedback({ kind: 'success', text: 'Password updated successfully.' })
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-label="My Profile"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={popoverId}
        onClick={() => setOpen((value) => !value)}
        className={cn(
          'flex size-9 sm:size-10 shrink-0 items-center justify-center rounded-full bg-muted p-0.5 transition-transform duration-150 outline-none active:scale-95',
          open && 'scale-95',
        )}
      >
        <StudentAvatar student={liveStudent} className="size-full" />
        <span className="sr-only">My Profile</span>
      </button>

      {open ? (
        <div
          id={popoverId}
          role="dialog"
          aria-label="Logged-in student profile"
          className="absolute right-0 z-50 mt-2.5 w-[min(20rem,calc(100vw-1.5rem))] origin-top-right rounded-3xl bg-popover p-4 shadow-[0_20px_50px_rgba(0,0,0,0.45)] animate-in fade-in-0 zoom-in-95 duration-150"
        >
          <div className="flex items-center gap-3.5 pb-4">
            <button
              type="button"
              onClick={() => {
                setOpen(false)
                setPhotoModalOpen(true)
              }}
              aria-label="View full screen profile photo or change photo"
              className="group relative shrink-0 rounded-full outline-none transition-transform duration-150 hover:scale-[1.03] active:scale-95"
            >
              <StudentAvatar
                student={liveStudent}
                className="size-14 text-sm ring-2 ring-[#0095F6]/35 transition-all group-hover:ring-[#0095F6]"
              />
              <span
                aria-hidden="true"
                className="absolute -right-0.5 -bottom-0.5 flex size-6 items-center justify-center rounded-full bg-[#0095F6] text-white shadow-md ring-2 ring-popover"
              >
                <Camera className="size-3" />
              </span>
            </button>
            <div className="min-w-0 flex-1">
              <p className="text-[0.68rem] font-semibold uppercase tracking-[0.16em] text-[#0077CC] dark:text-[#0095F6]">
                Logged-in Student
              </p>
              <p className="mt-0.5 truncate font-display text-lg font-semibold text-foreground">
                {liveStudent.name}
              </p>
              <button
                type="button"
                onClick={() => {
                  setOpen(false)
                  setPhotoModalOpen(true)
                }}
                className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-medium text-[#0077CC] transition-colors hover:underline dark:text-[#38BDF8]"
              >
                <Camera className="size-3" aria-hidden="true" />
                <span>{liveStudent.avatarUrl ? 'View / Change Photo' : 'Add Required Photo'}</span>
              </button>
            </div>
          </div>

          <dl className="mb-3.5 flex flex-col gap-2.5 rounded-2xl bg-card p-3.5 text-sm">
            <div className="flex items-start justify-between gap-3">
              <dt className="flex items-center gap-2 text-xs text-muted-foreground">
                <User className="size-3.5 text-[#0077CC] dark:text-[#0095F6]" aria-hidden="true" />
                Full Name
              </dt>
              <dd className="text-right text-xs font-medium text-foreground">{student.name}</dd>
            </div>

            <div className="h-px bg-border/40" aria-hidden="true" />

            <div className="flex items-center justify-between gap-3">
              <dt className="flex items-center gap-2 text-xs text-muted-foreground">
                <Hash className="size-3.5 text-[#0077CC] dark:text-[#0095F6]" aria-hidden="true" />
                My Admission ID
              </dt>
              <dd className="font-mono text-xs font-semibold tabular-nums text-[#0077CC] dark:text-[#0095F6]">
                {student.admissionNo}
              </dd>
            </div>

            <div className="h-px bg-border/40" aria-hidden="true" />

            <div className="flex items-center justify-between gap-3">
              <dt className="flex items-center gap-2 text-xs text-muted-foreground">
                <KeyRound className="size-3.5 text-[#0077CC] dark:text-[#0095F6]" aria-hidden="true" />
                My Password
              </dt>
              <dd className="flex items-center gap-1 font-mono text-xs font-semibold text-foreground">
                <span className="max-w-[7.5rem] truncate">
                  {showOwnPassword ? ownPassword : '••••••••'}
                </span>
                <button
                  type="button"
                  onClick={() => setShowOwnPassword((v) => !v)}
                  aria-label={showOwnPassword ? 'Hide password' : 'Show password'}
                  className="rounded-lg p-1 text-muted-foreground hover:bg-muted hover:text-[#0095F6]"
                >
                  {showOwnPassword ? (
                    <EyeOff className="size-3.5" aria-hidden="true" />
                  ) : (
                    <Eye className="size-3.5" aria-hidden="true" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditingPassword((v) => !v)
                    setNewPasswordInput('')
                    setConfirmPasswordInput('')
                    setCredFeedback(null)
                  }}
                  aria-label="Change password"
                  className="inline-flex items-center gap-0.5 rounded-lg bg-[#0095F6]/12 px-2 py-0.5 font-sans text-[10.5px] font-semibold text-[#0077CC] transition-colors hover:bg-[#0095F6]/20 dark:text-[#38BDF8]"
                >
                  <Pencil className="size-2.5" aria-hidden="true" />
                  Set
                </button>
              </dd>
            </div>

            {editingPassword ? (
              <form
                onSubmit={handleSaveStudentPassword}
                className="flex flex-col gap-2 rounded-xl bg-muted/60 p-2.5"
              >
                <input
                  type="password"
                  required
                  minLength={4}
                  maxLength={40}
                  value={newPasswordInput}
                  onChange={(e) => setNewPasswordInput(e.target.value)}
                  placeholder="New password (min 4 chars)"
                  className="h-8 w-full rounded-lg border border-border/60 bg-background px-2.5 font-mono text-xs text-foreground outline-none focus:border-[#0095F6]"
                />
                <input
                  type="password"
                  required
                  minLength={4}
                  maxLength={40}
                  value={confirmPasswordInput}
                  onChange={(e) => setConfirmPasswordInput(e.target.value)}
                  placeholder="Confirm new password"
                  className="h-8 w-full rounded-lg border border-border/60 bg-background px-2.5 font-mono text-xs text-foreground outline-none focus:border-[#0095F6]"
                />
                <div className="flex items-center justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingPassword(false)
                      setCredFeedback(null)
                    }}
                    className="inline-flex h-7 items-center gap-1 rounded-lg bg-background px-2.5 text-[11px] font-medium text-muted-foreground hover:text-foreground"
                  >
                    <X className="size-3" aria-hidden="true" />
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="inline-flex h-7 items-center gap-1 rounded-lg bg-[#0095F6] px-2.5 text-[11px] font-semibold text-white hover:bg-[#0077CC]"
                  >
                    <Check className="size-3" aria-hidden="true" />
                    Save Password
                  </button>
                </div>
              </form>
            ) : null}

            {credFeedback ? (
              <p
                role="status"
                className={cn(
                  'rounded-lg px-2.5 py-1.5 text-[11px] font-medium',
                  credFeedback.kind === 'success'
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                    : 'bg-red-500/15 text-red-700 dark:text-red-400',
                )}
              >
                {credFeedback.text}
              </p>
            ) : null}

            <div className="h-px bg-border/40" aria-hidden="true" />

            <div className="flex items-center justify-between gap-3">
              <dt className="flex items-center gap-2 text-xs text-muted-foreground">
                <GraduationCap className="size-3.5 text-[#0077CC] dark:text-[#0095F6]" aria-hidden="true" />
                Class
              </dt>
              <dd className="text-right text-xs font-medium text-foreground">
                Class {student.className} ({student.batch})
              </dd>
            </div>
          </dl>

          <button
            type="button"
            onClick={() => {
              unlockAndroidAudioOnGesture()
              setOpen(false)
              setGuideOpen(true)
            }}
            className="mb-2 flex h-12 w-full items-center justify-between gap-2 rounded-2xl bg-gradient-to-r from-[#7C3AED]/15 via-[#4F46E5]/15 to-[#0095F6]/15 px-3.5 text-left transition-all duration-150 outline-none hover:from-[#7C3AED]/25 hover:to-[#0095F6]/25 active:scale-[0.98]"
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-tr from-[#7C3AED] to-[#0095F6] text-white">
                <PlayCircle className="size-4" aria-hidden="true" />
              </span>
              <span className="flex flex-col leading-tight min-w-0">
                <span className="truncate text-xs font-bold text-foreground">
                  App Video Guide
                </span>
                <span className="truncate text-[10.5px] font-medium text-[#0077CC] dark:text-[#38BDF8]">
                  Voice Guide • Screen Demo
                </span>
              </span>
            </span>
            <Volume2 className="size-4 shrink-0 text-[#0095F6] animate-pulse" aria-hidden="true" />
          </button>

          <Link
            href="/"
            onClick={(event) => {
              event.preventDefault()
              setOpen(false)
              window.localStorage.removeItem('isAuthenticated')
              window.localStorage.removeItem('loggedInStudentId')
              window.localStorage.removeItem(`ics_own_password_${student.id}`)
              window.dispatchEvent(new CustomEvent('ics-logout'))
            }}
            className="flex h-10 w-full items-center justify-center gap-2 rounded-2xl bg-muted px-4 text-xs font-semibold text-foreground transition-colors duration-150 outline-none hover:bg-red-500/15 hover:text-red-500 active:scale-[0.98] dark:bg-[#232A30]"
          >
            <LogOut className="size-4" aria-hidden="true" />
            Log out
          </Link>
        </div>
      ) : null}

      {guideOpen ? (
        <AppVideoGuideModal
          onClose={() => setGuideOpen(false)}
          initialRole={isClassLeader ? 'class-leader' : 'student'}
        />
      ) : null}

      <StudentProfilePhotoModal
        student={liveStudent}
        open={photoModalOpen}
        onClose={() => setPhotoModalOpen(false)}
      />
    </div>
  )
}

export function UsthadSwitcher({ usthad }: { usthad: ClassUsthad }) {
  const [open, setOpen] = useState(false)
  const [guideOpen, setGuideOpen] = useState(false)
  const [photoModalOpen, setPhotoModalOpen] = useState(false)
  const [editingCreds, setEditingCreds] = useState(false)
  const [showPwd, setShowPwd] = useState(false)
  const [loginIdInput, setLoginIdInput] = useState('')
  const [passwordInput, setPasswordInput] = useState('')
  const [credFeedback, setCredFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null)
  const [, setConfigVersion] = useState(0)
  const containerRef = useRef<HTMLDivElement>(null)
  const popoverId = useId()

  useEffect(() => {
    const syncConfig = () => setConfigVersion((v) => v + 1)
    window.addEventListener('ics-academy-config-updated', syncConfig)
    return () => {
      window.removeEventListener('ics-academy-config-updated', syncConfig)
    }
  }, [])

  const canonicalUsthadId = getCanonicalUsthadId(usthad.id)
  const liveUsthad =
    OFFICIAL_CLASS_USTHADS.find((u) => u.id === canonicalUsthadId || u.id === usthad.id) ?? usthad
  const customUsthadPwd = getAccountCustomPassword(canonicalUsthadId)

  useEffect(() => {
    if (!open) {
      setEditingCreds(false)
      setShowPwd(false)
      setCredFeedback(null)
      return
    }
    function handlePointerDown(event: PointerEvent) {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false)
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  function handleSaveUsthadCreds(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const res = updateNonStudentCredentialsBySelf({
      kind: 'usthad',
      usthadId: canonicalUsthadId,
      newLoginId: loginIdInput,
      newPassword: passwordInput.trim() || undefined,
    })
    if (!res.ok) {
      setCredFeedback({ kind: 'error', text: res.error || 'Could not update credentials.' })
      return
    }
    setEditingCreds(false)
    setPasswordInput('')
    setCredFeedback({
      kind: 'success',
      text: `Updated Login ID (${res.updatedLoginId})${passwordInput.trim() ? ' & Password' : ''}.`,
    })
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-label="My Profile"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={popoverId}
        onClick={() => setOpen((value) => !value)}
        className={cn(
          'flex size-9 sm:size-10 shrink-0 items-center justify-center rounded-full bg-muted p-0.5 transition-transform duration-150 outline-none active:scale-95',
          open && 'scale-95',
        )}
      >
        <ProfileInitialsAvatar
          name={liveUsthad.name}
          avatarUrl={liveUsthad.avatarUrl}
          className="size-full"
        />
        <span className="sr-only">Usthad account profile</span>
      </button>

      {open ? (
        <div
          id={popoverId}
          role="dialog"
          aria-label="Logged-in Class Usthad profile"
          className="absolute right-0 z-50 mt-2.5 w-[min(21rem,calc(100vw-1.5rem))] origin-top-right rounded-3xl bg-popover p-4 shadow-[0_20px_50px_rgba(0,0,0,0.45)] animate-in fade-in-0 zoom-in-95 duration-150"
        >
          <div className="flex items-center gap-3.5 pb-4">
            <button
              type="button"
              onClick={() => {
                setOpen(false)
                setPhotoModalOpen(true)
              }}
              aria-label="View full screen profile photo or change photo"
              className="group relative shrink-0 rounded-full outline-none transition-transform duration-150 hover:scale-[1.03] active:scale-95"
            >
              <ProfileInitialsAvatar
                name={liveUsthad.name}
                avatarUrl={liveUsthad.avatarUrl}
                className="size-14 text-sm ring-2 ring-[#0095F6]/35 transition-all group-hover:ring-[#0095F6]"
              />
              <span
                aria-hidden="true"
                className="absolute -right-0.5 -bottom-0.5 flex size-6 items-center justify-center rounded-full bg-[#0095F6] text-white shadow-md ring-2 ring-popover"
              >
                <Camera className="size-3" />
              </span>
            </button>
            <div className="min-w-0 flex-1">
              <p className="text-[0.68rem] font-semibold uppercase tracking-[0.16em] text-[#0077CC] dark:text-[#0095F6]">
                {usthad.designation}
              </p>
              <p className="mt-0.5 truncate font-display text-lg font-semibold text-foreground">
                {liveUsthad.name}
              </p>
              <button
                type="button"
                onClick={() => {
                  setOpen(false)
                  setPhotoModalOpen(true)
                }}
                className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-medium text-[#0077CC] transition-colors hover:underline dark:text-[#38BDF8]"
              >
                <Camera className="size-3" aria-hidden="true" />
                <span>{liveUsthad.avatarUrl ? 'View / Change Photo' : 'Add Photo'}</span>
              </button>
            </div>
          </div>

          <dl className="mb-3.5 flex flex-col gap-2.5 rounded-2xl bg-card p-3.5 text-sm">
            <div className="flex items-start justify-between gap-3">
              <dt className="flex items-center gap-2 text-xs text-muted-foreground">
                <User className="size-3.5 text-[#0077CC] dark:text-[#0095F6]" aria-hidden="true" />
                Full Name
              </dt>
              <dd className="text-right text-xs font-medium text-foreground">{usthad.name}</dd>
            </div>

            <div className="h-px bg-border/40" aria-hidden="true" />

            <div className="flex items-center justify-between gap-3">
              <dt className="flex items-center gap-2 text-xs text-muted-foreground">
                <Hash className="size-3.5 text-[#0077CC] dark:text-[#0095F6]" aria-hidden="true" />
                Staff ID
              </dt>
              <dd className="font-mono text-xs font-semibold tabular-nums text-[#0077CC] dark:text-[#0095F6]">
                {liveUsthad.staffId}
              </dd>
            </div>

            <div className="h-px bg-border/40" aria-hidden="true" />

            <div className="flex items-center justify-between gap-3">
              <dt className="flex items-center gap-2 text-xs text-muted-foreground">
                <KeyRound className="size-3.5 text-[#0077CC] dark:text-[#0095F6]" aria-hidden="true" />
                Password
              </dt>
              <dd className="flex items-center gap-1 font-mono text-xs font-semibold text-foreground">
                <span className="max-w-[6.5rem] truncate">
                  {customUsthadPwd ? (showPwd ? customUsthadPwd : '••••••••') : 'Not set'}
                </span>
                {customUsthadPwd ? (
                  <button
                    type="button"
                    onClick={() => setShowPwd((v) => !v)}
                    aria-label={showPwd ? 'Hide password' : 'Show password'}
                    className="rounded-lg p-1 text-muted-foreground hover:bg-muted hover:text-[#0095F6]"
                  >
                    {showPwd ? (
                      <EyeOff className="size-3.5" aria-hidden="true" />
                    ) : (
                      <Eye className="size-3.5" aria-hidden="true" />
                    )}
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => {
                    setEditingCreds((v) => !v)
                    setLoginIdInput(liveUsthad.staffId)
                    setPasswordInput('')
                    setCredFeedback(null)
                  }}
                  className="inline-flex items-center gap-0.5 rounded-lg bg-[#0095F6]/12 px-2 py-0.5 font-sans text-[10.5px] font-semibold text-[#0077CC] transition-colors hover:bg-[#0095F6]/20 dark:text-[#38BDF8]"
                >
                  <Pencil className="size-2.5" aria-hidden="true" />
                  Edit ID &amp; Pass
                </button>
              </dd>
            </div>

            {editingCreds ? (
              <form
                onSubmit={handleSaveUsthadCreds}
                className="flex flex-col gap-2 rounded-xl bg-muted/60 p-2.5"
              >
                <div className="flex flex-col gap-1">
                  <label className="text-[10.5px] font-medium text-muted-foreground">
                    Custom Login ID
                  </label>
                  <input
                    type="text"
                    required
                    minLength={3}
                    maxLength={24}
                    value={loginIdInput}
                    onChange={(e) => setLoginIdInput(e.target.value)}
                    placeholder="e.g. UST-05 or custom ID"
                    className="h-8 w-full rounded-lg border border-border/60 bg-background px-2.5 font-mono text-xs text-foreground outline-none focus:border-[#0095F6]"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-[10.5px] font-medium text-muted-foreground">
                    New Password (optional to keep current)
                  </label>
                  <input
                    type="password"
                    minLength={4}
                    maxLength={40}
                    value={passwordInput}
                    onChange={(e) => setPasswordInput(e.target.value)}
                    placeholder="Set new password (min 4 chars)"
                    className="h-8 w-full rounded-lg border border-border/60 bg-background px-2.5 font-mono text-xs text-foreground outline-none focus:border-[#0095F6]"
                  />
                </div>
                <div className="flex items-center justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingCreds(false)
                      setCredFeedback(null)
                    }}
                    className="inline-flex h-7 items-center gap-1 rounded-lg bg-background px-2.5 text-[11px] font-medium text-muted-foreground hover:text-foreground"
                  >
                    <X className="size-3" aria-hidden="true" />
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="inline-flex h-7 items-center gap-1 rounded-lg bg-[#0095F6] px-2.5 text-[11px] font-semibold text-white hover:bg-[#0077CC]"
                  >
                    <Check className="size-3" aria-hidden="true" />
                    Save
                  </button>
                </div>
              </form>
            ) : null}

            {credFeedback ? (
              <p
                role="status"
                className={cn(
                  'rounded-lg px-2.5 py-1.5 text-[11px] font-medium',
                  credFeedback.kind === 'success'
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                    : 'bg-red-500/15 text-red-700 dark:text-red-400',
                )}
              >
                {credFeedback.text}
              </p>
            ) : null}

            <div className="h-px bg-border/40" aria-hidden="true" />

            <div className="flex items-center justify-between gap-3">
              <dt className="flex items-center gap-2 text-xs text-muted-foreground">
                <GraduationCap className="size-3.5 text-[#0077CC] dark:text-[#0095F6]" aria-hidden="true" />
                {usthad.teachingBatches && usthad.teachingBatches.length > 1
                  ? 'Assigned Classes'
                  : 'Assigned Class'}
              </dt>
              <dd className="text-right text-xs font-medium text-foreground">
                {usthad.teachingBatches && usthad.teachingBatches.length > 0
                  ? `Class ${usthad.teachingBatches.join(', ')}`
                  : 'Teaching Usthad'}
              </dd>
            </div>

            <div className="h-px bg-border/40" aria-hidden="true" />

            <div className="flex items-start justify-between gap-3">
              <dt className="flex items-center gap-2 text-xs text-muted-foreground">
                <BookOpen className="size-3.5 text-[#0077CC] dark:text-[#0095F6]" aria-hidden="true" />
                Department
              </dt>
              <dd className="text-right text-xs font-medium text-foreground">
                {usthad.specialization}
              </dd>
            </div>
          </dl>

          <button
            type="button"
            onClick={() => {
              unlockAndroidAudioOnGesture()
              setOpen(false)
              setGuideOpen(true)
            }}
            className="mb-2 flex h-12 w-full items-center justify-between gap-2 rounded-2xl bg-gradient-to-r from-[#7C3AED]/15 via-[#4F46E5]/15 to-[#0095F6]/15 px-3.5 text-left transition-all duration-150 outline-none hover:from-[#7C3AED]/25 hover:to-[#0095F6]/25 active:scale-[0.98]"
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-tr from-[#7C3AED] to-[#0095F6] text-white">
                <PlayCircle className="size-4" aria-hidden="true" />
              </span>
              <span className="flex flex-col leading-tight min-w-0">
                <span className="truncate text-xs font-bold text-foreground">
                  App Video Guide
                </span>
                <span className="truncate text-[10.5px] font-medium text-[#0077CC] dark:text-[#38BDF8]">
                  Voice Guide • Screen Demo
                </span>
              </span>
            </span>
            <Volume2 className="size-4 shrink-0 text-[#0095F6] animate-pulse" aria-hidden="true" />
          </button>

          {usthad.isPrincipalRole ? (
            <button
              type="button"
              onClick={() => {
                setOpen(false)
                window.dispatchEvent(
                  new CustomEvent('ics-switch-role', {
                    detail: { role: 'principal', usthadId: usthad.id },
                  }),
                )
              }}
              className="mb-2 flex h-10 w-full items-center justify-center gap-2 rounded-2xl bg-[#0095F6] px-4 text-xs font-semibold text-white transition-all duration-150 outline-none hover:bg-[#0084DC] active:scale-[0.98]"
            >
              <ShieldCheck className="size-4" aria-hidden="true" />
              Switch to Principal Command Center
            </button>
          ) : null}

          <Link
            href="/"
            onClick={(event) => {
              event.preventDefault()
              setOpen(false)
              window.localStorage.removeItem('isAuthenticated')
              window.localStorage.removeItem('authRole')
              window.localStorage.removeItem('loggedInUsthadId')
              window.dispatchEvent(new CustomEvent('ics-logout'))
            }}
            className="flex h-10 w-full items-center justify-center gap-2 rounded-2xl bg-muted px-4 text-xs font-semibold text-foreground transition-colors duration-150 outline-none hover:bg-red-500/15 hover:text-red-500 active:scale-[0.98] dark:bg-[#232A30]"
          >
            <LogOut className="size-4" aria-hidden="true" />
            Log out
          </Link>
        </div>
      ) : null}

      {guideOpen ? (
        <AppVideoGuideModal
          onClose={() => setGuideOpen(false)}
          initialRole="usthad"
        />
      ) : null}

      <ProfilePhotoModal
        actorId={canonicalUsthadId}
        actorRole={canonicalUsthadId === ACADEMY_PRINCIPAL.usthadId ? 'principal' : 'usthad'}
        name={liveUsthad.name}
        subtitle={`${usthad.designation} • ${usthad.staffId}`}
        currentAvatarUrl={liveUsthad.avatarUrl}
        open={photoModalOpen}
        onClose={() => setPhotoModalOpen(false)}
      />
    </div>
  )
}

export function PrincipalSwitcher({ principal }: { principal: PrincipalProfile }) {
  const [open, setOpen] = useState(false)
  const [guideOpen, setGuideOpen] = useState(false)
  const [photoModalOpen, setPhotoModalOpen] = useState(false)
  const [editingCreds, setEditingCreds] = useState(false)
  const [showPwd, setShowPwd] = useState(false)
  const [loginIdInput, setLoginIdInput] = useState('')
  const [passwordInput, setPasswordInput] = useState('')
  const [credFeedback, setCredFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null)
  const [, setConfigVersion] = useState(0)
  const containerRef = useRef<HTMLDivElement>(null)
  const popoverId = useId()

  useEffect(() => {
    const syncConfig = () => setConfigVersion((v) => v + 1)
    window.addEventListener('ics-academy-config-updated', syncConfig)
    return () => {
      window.removeEventListener('ics-academy-config-updated', syncConfig)
    }
  }, [])

  const livePrincipalAvatar =
    OFFICIAL_CLASS_USTHADS.find((u) => u.id === principal.usthadId)?.avatarUrl ||
    ACADEMY_PRINCIPAL.avatarUrl ||
    principal.avatarUrl
  const livePrincipalLoginId = ACADEMY_PRINCIPAL.staffId || principal.staffId
  const customPrincipalPwd = getAccountCustomPassword('principal')

  useEffect(() => {
    if (!open) {
      setEditingCreds(false)
      setShowPwd(false)
      setCredFeedback(null)
      return
    }
    function handlePointerDown(event: PointerEvent) {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false)
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  function handleSavePrincipalCreds(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const res = updateNonStudentCredentialsBySelf({
      kind: 'principal',
      newLoginId: loginIdInput,
      newPassword: passwordInput.trim() || undefined,
    })
    if (!res.ok) {
      setCredFeedback({ kind: 'error', text: res.error || 'Could not update credentials.' })
      return
    }
    setEditingCreds(false)
    setPasswordInput('')
    setCredFeedback({
      kind: 'success',
      text: `Updated Principal ID (${res.updatedLoginId})${passwordInput.trim() ? ' & Password' : ''}.`,
    })
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-label="My Profile"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={popoverId}
        onClick={() => setOpen((value) => !value)}
        className={cn(
          'flex size-9 sm:size-10 shrink-0 items-center justify-center rounded-full bg-muted p-0.5 transition-transform duration-150 outline-none active:scale-95',
          open && 'scale-95',
        )}
      >
        <ProfileInitialsAvatar
          name={principal.name}
          avatarUrl={livePrincipalAvatar}
          className="size-full"
        />
        <span className="sr-only">Principal account profile</span>
      </button>

      {open ? (
        <div
          id={popoverId}
          role="dialog"
          aria-label="Logged-in Principal profile"
          className="absolute right-0 z-50 mt-2.5 w-[min(21rem,calc(100vw-1.5rem))] origin-top-right rounded-3xl bg-popover p-4 shadow-[0_20px_50px_rgba(0,0,0,0.45)] animate-in fade-in-0 zoom-in-95 duration-150"
        >
          <div className="flex items-center gap-3.5 pb-4">
            <button
              type="button"
              onClick={() => {
                setOpen(false)
                setPhotoModalOpen(true)
              }}
              aria-label="View full screen profile photo or change photo"
              className="group relative shrink-0 rounded-full outline-none transition-transform duration-150 hover:scale-[1.03] active:scale-95"
            >
              <ProfileInitialsAvatar
                name={principal.name}
                avatarUrl={livePrincipalAvatar}
                className="size-14 text-sm ring-2 ring-[#0095F6]/35 transition-all group-hover:ring-[#0095F6]"
              />
              <span
                aria-hidden="true"
                className="absolute -right-0.5 -bottom-0.5 flex size-6 items-center justify-center rounded-full bg-[#0095F6] text-white shadow-md ring-2 ring-popover"
              >
                <Camera className="size-3" />
              </span>
            </button>
            <div className="min-w-0 flex-1">
              <p className="text-[0.68rem] font-semibold uppercase tracking-[0.16em] text-[#0077CC] dark:text-[#0095F6]">
                Principal
              </p>
              <p className="mt-0.5 truncate font-display text-lg font-semibold text-foreground">
                {principal.name}
              </p>
              <button
                type="button"
                onClick={() => {
                  setOpen(false)
                  setPhotoModalOpen(true)
                }}
                className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-medium text-[#0077CC] transition-colors hover:underline dark:text-[#38BDF8]"
              >
                <Camera className="size-3" aria-hidden="true" />
                <span>{livePrincipalAvatar ? 'View / Change Photo' : 'Add Photo'}</span>
              </button>
            </div>
          </div>

          <dl className="mb-3.5 flex flex-col gap-2.5 rounded-2xl bg-card p-3.5 text-sm">
            <div className="flex items-start justify-between gap-3">
              <dt className="flex items-center gap-2 text-xs text-muted-foreground">
                <User className="size-3.5 text-[#0077CC] dark:text-[#0095F6]" aria-hidden="true" />
                Full Name
              </dt>
              <dd className="text-right text-xs font-medium text-foreground">{principal.name}</dd>
            </div>

            <div className="h-px bg-border/40" aria-hidden="true" />

            <div className="flex items-center justify-between gap-3">
              <dt className="flex items-center gap-2 text-xs text-muted-foreground">
                <Hash className="size-3.5 text-[#0077CC] dark:text-[#0095F6]" aria-hidden="true" />
                Principal / Usthad ID
              </dt>
              <dd className="font-mono text-xs font-semibold tabular-nums text-[#0077CC] dark:text-[#0095F6]">
                {livePrincipalLoginId} / {ACADEMY_PRINCIPAL.usthadStaffId || principal.usthadStaffId}
              </dd>
            </div>

            <div className="h-px bg-border/40" aria-hidden="true" />

            <div className="flex items-center justify-between gap-3">
              <dt className="flex items-center gap-2 text-xs text-muted-foreground">
                <KeyRound className="size-3.5 text-[#0077CC] dark:text-[#0095F6]" aria-hidden="true" />
                Password
              </dt>
              <dd className="flex items-center gap-1 font-mono text-xs font-semibold text-foreground">
                <span className="max-w-[6.5rem] truncate">
                  {customPrincipalPwd ? (showPwd ? customPrincipalPwd : '••••••••') : 'Not set'}
                </span>
                {customPrincipalPwd ? (
                  <button
                    type="button"
                    onClick={() => setShowPwd((v) => !v)}
                    aria-label={showPwd ? 'Hide password' : 'Show password'}
                    className="rounded-lg p-1 text-muted-foreground hover:bg-muted hover:text-[#0095F6]"
                  >
                    {showPwd ? (
                      <EyeOff className="size-3.5" aria-hidden="true" />
                    ) : (
                      <Eye className="size-3.5" aria-hidden="true" />
                    )}
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => {
                    setEditingCreds((v) => !v)
                    setLoginIdInput(livePrincipalLoginId)
                    setPasswordInput('')
                    setCredFeedback(null)
                  }}
                  className="inline-flex items-center gap-0.5 rounded-lg bg-[#0095F6]/12 px-2 py-0.5 font-sans text-[10.5px] font-semibold text-[#0077CC] transition-colors hover:bg-[#0095F6]/20 dark:text-[#38BDF8]"
                >
                  <Pencil className="size-2.5" aria-hidden="true" />
                  Edit ID &amp; Pass
                </button>
              </dd>
            </div>

            {editingCreds ? (
              <form
                onSubmit={handleSavePrincipalCreds}
                className="flex flex-col gap-2 rounded-xl bg-muted/60 p-2.5"
              >
                <div className="flex flex-col gap-1">
                  <label className="text-[10.5px] font-medium text-muted-foreground">
                    Principal Login ID
                  </label>
                  <input
                    type="text"
                    required
                    minLength={3}
                    maxLength={24}
                    value={loginIdInput}
                    onChange={(e) => setLoginIdInput(e.target.value)}
                    placeholder="e.g. ADM-001 or custom ID"
                    className="h-8 w-full rounded-lg border border-border/60 bg-background px-2.5 font-mono text-xs text-foreground outline-none focus:border-[#0095F6]"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-[10.5px] font-medium text-muted-foreground">
                    New Password (optional to keep current)
                  </label>
                  <input
                    type="password"
                    minLength={4}
                    maxLength={40}
                    value={passwordInput}
                    onChange={(e) => setPasswordInput(e.target.value)}
                    placeholder="Set new password (min 4 chars)"
                    className="h-8 w-full rounded-lg border border-border/60 bg-background px-2.5 font-mono text-xs text-foreground outline-none focus:border-[#0095F6]"
                  />
                </div>
                <div className="flex items-center justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingCreds(false)
                      setCredFeedback(null)
                    }}
                    className="inline-flex h-7 items-center gap-1 rounded-lg bg-background px-2.5 text-[11px] font-medium text-muted-foreground hover:text-foreground"
                  >
                    <X className="size-3" aria-hidden="true" />
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="inline-flex h-7 items-center gap-1 rounded-lg bg-[#0095F6] px-2.5 text-[11px] font-semibold text-white hover:bg-[#0077CC]"
                  >
                    <Check className="size-3" aria-hidden="true" />
                    Save
                  </button>
                </div>
              </form>
            ) : null}

            {credFeedback ? (
              <p
                role="status"
                className={cn(
                  'rounded-lg px-2.5 py-1.5 text-[11px] font-medium',
                  credFeedback.kind === 'success'
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                    : 'bg-red-500/15 text-red-700 dark:text-red-400',
                )}
              >
                {credFeedback.text}
              </p>
            ) : null}

            <div className="h-px bg-border/40" aria-hidden="true" />

            <div className="flex items-center justify-between gap-3">
              <dt className="flex items-center gap-2 text-xs text-muted-foreground">
                <ShieldCheck className="size-3.5 text-[#0077CC] dark:text-[#0095F6]" aria-hidden="true" />
                Role
              </dt>
              <dd className="text-right text-xs font-medium text-foreground">
                Principal (All 11 Classes)
              </dd>
            </div>

            <div className="h-px bg-border/40" aria-hidden="true" />

            <div className="flex items-center justify-between gap-3">
              <dt className="flex items-center gap-2 text-xs text-muted-foreground">
                <GraduationCap className="size-3.5 text-[#0077CC] dark:text-[#38BDF8]" aria-hidden="true" />
                Assigned Classes
              </dt>
              <dd className="text-right text-xs font-semibold text-[#0077CC] dark:text-[#38BDF8]">
                Class {principal.assignedClassesLabel} ({principal.assignedBatch})
              </dd>
            </div>

            <div className="h-px bg-border/40" aria-hidden="true" />

            <div className="flex items-start justify-between gap-3">
              <dt className="flex items-center gap-2 text-xs text-muted-foreground">
                <Award className="size-3.5 text-[#0077CC] dark:text-[#0095F6]" aria-hidden="true" />
                Institution
              </dt>
              <dd className="text-right text-xs font-medium text-foreground">
                ICS Academy Manhappatta
              </dd>
            </div>
          </dl>

          <button
            type="button"
            onClick={() => {
              unlockAndroidAudioOnGesture()
              setOpen(false)
              setGuideOpen(true)
            }}
            className="mb-2 flex h-12 w-full items-center justify-between gap-2 rounded-2xl bg-gradient-to-r from-[#7C3AED]/15 via-[#4F46E5]/15 to-[#0095F6]/15 px-3.5 text-left transition-all duration-150 outline-none hover:from-[#7C3AED]/25 hover:to-[#0095F6]/25 active:scale-[0.98]"
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-tr from-[#7C3AED] to-[#0095F6] text-white">
                <PlayCircle className="size-4" aria-hidden="true" />
              </span>
              <span className="flex flex-col leading-tight min-w-0">
                <span className="truncate text-xs font-bold text-foreground">
                  App Video Guide
                </span>
                <span className="truncate text-[10.5px] font-medium text-[#0077CC] dark:text-[#38BDF8]">
                  Voice Guide • Screen Demo
                </span>
              </span>
            </span>
            <Volume2 className="size-4 shrink-0 text-[#0095F6] animate-pulse" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => {
              setOpen(false)
              window.dispatchEvent(
                new CustomEvent('ics-switch-role', {
                  detail: { role: 'usthad', usthadId: principal.usthadId },
                }),
              )
            }}
            className="mb-2 flex h-10 w-full items-center justify-center gap-2 rounded-2xl bg-[#0095F6] px-4 text-xs font-semibold text-white transition-all duration-150 outline-none hover:bg-[#0084DC] active:scale-[0.98]"
          >
            <BookOpen className="size-4" aria-hidden="true" />
            Switch to My Class Usthad Workspace
          </button>

          <Link
            href="/"
            onClick={(event) => {
              event.preventDefault()
              setOpen(false)
              window.localStorage.removeItem('isAuthenticated')
              window.localStorage.removeItem('authRole')
              window.dispatchEvent(new CustomEvent('ics-logout'))
            }}
            className="flex h-10 w-full items-center justify-center gap-2 rounded-2xl bg-muted px-4 text-xs font-semibold text-foreground transition-colors duration-150 outline-none hover:bg-red-500/15 hover:text-red-500 active:scale-[0.98] dark:bg-[#232A30]"
          >
            <LogOut className="size-4" aria-hidden="true" />
            Log out
          </Link>
        </div>
      ) : null}

      {guideOpen ? (
        <AppVideoGuideModal
          onClose={() => setGuideOpen(false)}
          initialRole="principal"
        />
      ) : null}

      <ProfilePhotoModal
        actorId={principal.usthadId || 'usthad-07'}
        actorRole="principal"
        name={principal.name}
        subtitle={`Principal • ${livePrincipalLoginId}`}
        currentAvatarUrl={livePrincipalAvatar}
        open={photoModalOpen}
        onClose={() => setPhotoModalOpen(false)}
      />
    </div>
  )
}

export function InstitutionManagerSwitcher({ onSignOut }: { onSignOut: () => void }) {
  const [open, setOpen] = useState(false)
  const [editingCreds, setEditingCreds] = useState(false)
  const [showPwd, setShowPwd] = useState(false)
  const [loginIdInput, setLoginIdInput] = useState('')
  const [passwordInput, setPasswordInput] = useState('')
  const [credFeedback, setCredFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null)
  const [, setConfigVersion] = useState(0)
  const containerRef = useRef<HTMLDivElement>(null)
  const popoverId = useId()

  useEffect(() => {
    const syncConfig = () => setConfigVersion((v) => v + 1)
    window.addEventListener('ics-academy-config-updated', syncConfig)
    return () => {
      window.removeEventListener('ics-academy-config-updated', syncConfig)
    }
  }, [])

  const liveManagerId = ACADEMY_MANAGER.staffId || 'MGR-001'
  const liveManagerPwd = getAccountCustomPassword('manager') || ACADEMY_MANAGER.defaultPassword

  useEffect(() => {
    if (!open) {
      setEditingCreds(false)
      setShowPwd(false)
      setCredFeedback(null)
      return
    }
    function handlePointerDown(event: PointerEvent) {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false)
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  function handleSaveManagerCreds(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const res = updateNonStudentCredentialsBySelf({
      kind: 'manager',
      newLoginId: loginIdInput,
      newPassword: passwordInput.trim() || undefined,
    })
    if (!res.ok) {
      setCredFeedback({ kind: 'error', text: res.error || 'Could not update credentials.' })
      return
    }
    setEditingCreds(false)
    setPasswordInput('')
    setCredFeedback({
      kind: 'success',
      text: `Updated Manager ID (${res.updatedLoginId})${passwordInput.trim() ? ' & Password' : ''}.`,
    })
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-label="Institution Manager Profile"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={popoverId}
        onClick={() => setOpen((value) => !value)}
        className={cn(
          'flex size-9 sm:size-10 shrink-0 items-center justify-center rounded-full bg-amber-500/15 p-0.5 ring-1 ring-amber-500/35 transition-transform duration-150 outline-none active:scale-95',
          open && 'scale-95',
        )}
      >
        <ProfileInitialsAvatar
          name={ACADEMY_MANAGER.name}
          className="size-full bg-gradient-to-tr from-amber-600 via-amber-500 to-yellow-500"
        />
        <span className="sr-only">Institution Manager account profile</span>
      </button>

      {open ? (
        <div
          id={popoverId}
          role="dialog"
          aria-label="Logged-in Institution Manager profile"
          className="absolute right-0 z-50 mt-2.5 w-[min(21rem,calc(100vw-1.5rem))] origin-top-right rounded-3xl bg-popover p-4 shadow-[0_20px_50px_rgba(0,0,0,0.45)] animate-in fade-in-0 zoom-in-95 duration-150"
        >
          <div className="flex items-center gap-3.5 pb-4">
            <ProfileInitialsAvatar
              name={ACADEMY_MANAGER.name}
              className="size-14 bg-gradient-to-tr from-amber-600 via-amber-500 to-yellow-500 text-sm ring-2 ring-amber-500/40"
            />
            <div className="min-w-0 flex-1">
              <p className="text-[0.68rem] font-semibold uppercase tracking-[0.16em] text-amber-700 dark:text-amber-400">
                Institution Manager
              </p>
              <p className="mt-0.5 truncate font-display text-lg font-semibold text-foreground">
                {ACADEMY_MANAGER.name}
              </p>
              <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                {ACADEMY_MANAGER.arabicName}
              </p>
            </div>
          </div>

          <dl className="mb-3.5 flex flex-col gap-2.5 rounded-2xl bg-card p-3.5 text-sm">
            <div className="flex items-start justify-between gap-3">
              <dt className="flex items-center gap-2 text-xs text-muted-foreground">
                <User className="size-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                Full Name
              </dt>
              <dd className="text-right text-xs font-medium text-foreground">{ACADEMY_MANAGER.name}</dd>
            </div>

            <div className="h-px bg-border/40" aria-hidden="true" />

            <div className="flex items-center justify-between gap-3">
              <dt className="flex items-center gap-2 text-xs text-muted-foreground">
                <Hash className="size-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                Manager ID
              </dt>
              <dd className="font-mono text-xs font-semibold tabular-nums text-amber-700 dark:text-amber-400">
                {liveManagerId}
              </dd>
            </div>

            <div className="h-px bg-border/40" aria-hidden="true" />

            <div className="flex items-center justify-between gap-3">
              <dt className="flex items-center gap-2 text-xs text-muted-foreground">
                <KeyRound className="size-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                Password
              </dt>
              <dd className="flex items-center gap-1 font-mono text-xs font-semibold text-foreground">
                <span className="max-w-[6.5rem] truncate">
                  {showPwd ? liveManagerPwd : '••••••••'}
                </span>
                <button
                  type="button"
                  onClick={() => setShowPwd((v) => !v)}
                  aria-label={showPwd ? 'Hide password' : 'Show password'}
                  className="rounded-lg p-1 text-muted-foreground hover:bg-muted hover:text-amber-600"
                >
                  {showPwd ? (
                    <EyeOff className="size-3.5" aria-hidden="true" />
                  ) : (
                    <Eye className="size-3.5" aria-hidden="true" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditingCreds((v) => !v)
                    setLoginIdInput(liveManagerId)
                    setPasswordInput('')
                    setCredFeedback(null)
                  }}
                  className="inline-flex items-center gap-0.5 rounded-lg bg-amber-500/15 px-2 py-0.5 font-sans text-[10.5px] font-semibold text-amber-700 transition-colors hover:bg-amber-500/25 dark:text-amber-400"
                >
                  <Pencil className="size-2.5" aria-hidden="true" />
                  Edit ID &amp; Pass
                </button>
              </dd>
            </div>

            {editingCreds ? (
              <form
                onSubmit={handleSaveManagerCreds}
                className="flex flex-col gap-2 rounded-xl bg-muted/60 p-2.5"
              >
                <div className="flex flex-col gap-1">
                  <label className="text-[10.5px] font-medium text-muted-foreground">
                    Manager Login ID
                  </label>
                  <input
                    type="text"
                    required
                    minLength={3}
                    maxLength={24}
                    value={loginIdInput}
                    onChange={(e) => setLoginIdInput(e.target.value)}
                    placeholder="e.g. MGR-001 or custom ID"
                    className="h-8 w-full rounded-lg border border-border/60 bg-background px-2.5 font-mono text-xs text-foreground outline-none focus:border-amber-500"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-[10.5px] font-medium text-muted-foreground">
                    New Password (optional to keep current)
                  </label>
                  <input
                    type="password"
                    minLength={4}
                    maxLength={40}
                    value={passwordInput}
                    onChange={(e) => setPasswordInput(e.target.value)}
                    placeholder="Set new password (min 4 chars)"
                    className="h-8 w-full rounded-lg border border-border/60 bg-background px-2.5 font-mono text-xs text-foreground outline-none focus:border-amber-500"
                  />
                </div>
                <div className="flex items-center justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingCreds(false)
                      setCredFeedback(null)
                    }}
                    className="inline-flex h-7 items-center gap-1 rounded-lg bg-background px-2.5 text-[11px] font-medium text-muted-foreground hover:text-foreground"
                  >
                    <X className="size-3" aria-hidden="true" />
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="inline-flex h-7 items-center gap-1 rounded-lg bg-amber-600 px-2.5 text-[11px] font-semibold text-white hover:bg-amber-700"
                  >
                    <Check className="size-3" aria-hidden="true" />
                    Save
                  </button>
                </div>
              </form>
            ) : null}

            {credFeedback ? (
              <p
                role="status"
                className={cn(
                  'rounded-lg px-2.5 py-1.5 text-[11px] font-medium',
                  credFeedback.kind === 'success'
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                    : 'bg-red-500/15 text-red-700 dark:text-red-400',
                )}
              >
                {credFeedback.text}
              </p>
            ) : null}

            <div className="h-px bg-border/40" aria-hidden="true" />

            <div className="flex items-start justify-between gap-3">
              <dt className="flex items-center gap-2 text-xs text-muted-foreground">
                <Building2 className="size-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                Institution
              </dt>
              <dd className="text-right text-xs font-medium text-foreground">
                ICS Academy Manhappatta
              </dd>
            </div>
          </dl>

          <button
            type="button"
            onClick={() => {
              setOpen(false)
              onSignOut()
            }}
            className="flex h-10 w-full items-center justify-center gap-2 rounded-2xl bg-muted px-4 text-xs font-semibold text-foreground transition-colors duration-150 outline-none hover:bg-red-500/15 hover:text-red-500 active:scale-[0.98] dark:bg-[#232A30]"
          >
            <LogOut className="size-4" aria-hidden="true" />
            Log out
          </button>
        </div>
      ) : null}
    </div>
  )
}


