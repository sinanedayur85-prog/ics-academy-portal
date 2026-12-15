'use client'

import { Suspense, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import {
  BookMarked,
  CalendarCheck,
  CalendarDays,
  ClipboardList,
  Globe,
  Library,
  LogOut,
  Megaphone,
  MessageCircle,
  MessageSquareText,
  Sparkles,
  Trophy,
  UserCheck,
} from 'lucide-react'
import { AppUpdateButton } from '@/components/app-update-manager'
import { BrandLogoMark, BrandWordmark } from '@/components/brand-wordmark'
import {
  CampusNotificationBar,
  CampusNotificationBell,
} from '@/components/campus-notifications'
import { AttendanceCard } from '@/components/dashboard/attendance-card'
import { ClassLeaderAttendanceCard } from '@/components/dashboard/class-leader-attendance-card'
import {
  ensureLiveCampusFirestoreSync,
  getActiveAcademyClosure,
  getClassLeadersForClass,
  getEffectiveStudentAttendance,
  getLeaderInfoForStudent,
  loadAttendanceOverrides,
  loadCustomNotices,
  students,
  type AttendanceOverrideMap,
  type Notice,
} from '@/components/dashboard/data'
import { ExamResultCard } from '@/components/dashboard/exam-result-card'
import { LeaveRegister } from '@/components/dashboard/leave-register'
import { LibraryBooks } from '@/components/dashboard/library-books'
import { NoticeBoard } from '@/components/dashboard/notice-board'
import { StudentAvatar, StudentSwitcher } from '@/components/dashboard/student-switcher'
import { Timetable } from '@/components/dashboard/timetable'
import { ThemeToggle } from '@/components/theme-toggle'
import {
  INSTAGRAM_VIOLET_ACTIVE_PILL_CLASS,
  INSTAGRAM_VIOLET_ACTIVE_SIDEBAR_CLASS,
  INSTAGRAM_VIOLET_ACTIVE_TEXT_CLASS,
  INSTAGRAM_VIOLET_BADGE_CLASS,
  formatBadgeCount,
  useNavBadges,
  type NavBadgeSection,
} from '@/components/dashboard/use-nav-badges'
import { parseNotificationHref, type ParsedNotificationTarget } from '@/lib/mobile-pdf'
import { BACK_PRIORITY, useBackHandler } from '@/lib/app-back-navigation'
import { lazyWithRetry } from '@/lib/lazy-retry'
import { cn } from '@/lib/utils'

const StudentAcademicHub = lazyWithRetry(() =>
  import('@/components/dashboard/campus-academic-hub').then((m) => ({
    default: m.StudentAcademicHub,
  })),
)
const CampusMessenger = lazyWithRetry(() =>
  import('@/components/dashboard/campus-messenger').then((m) => ({
    default: m.CampusMessenger,
  })),
)
const DigitalLibrary = lazyWithRetry(() =>
  import('@/components/dashboard/digital-library').then((m) => ({
    default: m.DigitalLibrary,
  })),
)
const GeminiChatbot = lazyWithRetry(() =>
  import('@/components/dashboard/gemini-chatbot').then((m) => ({
    default: m.GeminiChatbot,
  })),
)

function TabChunkFallback() {
  return (
    <div className="flex min-h-[220px] items-center justify-center rounded-2xl bg-card/60 p-6 text-xs font-medium text-muted-foreground">
      Loading section...
    </div>
  )
}

const studentNavItems = [
  { label: 'Notices', href: '#notices', icon: Megaphone },
  { label: 'Tests & Zadul Khair', href: '#academic-hub', icon: Trophy },
  { label: 'Attendance', href: '#attendance', icon: CalendarCheck },
  { label: 'Leave', href: '#leave', icon: ClipboardList },
  { label: 'Messenger', href: '#campus-chat', icon: MessageCircle },
  { label: 'AI Guide', href: '#gemini-chatbot', icon: MessageSquareText },
  { label: 'Kitabs', href: '#digital-library', icon: Library },
  { label: 'Books', href: '#library', icon: BookMarked },
  { label: 'Timetable', href: '#timetable', icon: CalendarDays },
  { label: 'Results', href: '#university-portal', icon: Globe },
]

const classLeaderNavItems = [
  { label: 'Notices', href: '#notices', icon: Megaphone },
  { label: 'Tests & Zadul Khair', href: '#academic-hub', icon: Trophy },
  { label: 'Attendance', href: '#attendance', icon: CalendarCheck },
  { label: 'Class Attendance', href: '#class-attendance', icon: UserCheck },
  { label: 'Leave', href: '#leave', icon: ClipboardList },
  { label: 'Messenger', href: '#campus-chat', icon: MessageCircle },
  { label: 'AI Guide', href: '#gemini-chatbot', icon: MessageSquareText },
  { label: 'Kitabs', href: '#digital-library', icon: Library },
  { label: 'Books', href: '#library', icon: BookMarked },
  { label: 'Timetable', href: '#timetable', icon: CalendarDays },
  { label: 'Results', href: '#university-portal', icon: Globe },
]

type MobileTabId = 'home' | 'attendance' | 'campus-chat' | 'chatbot' | 'leave' | 'library'
type MobileAttendanceSubTab = 'personal' | 'class-leader'
type MobileResourceSubTab = 'digital-library' | 'library' | 'timetable' | 'university-portal'

type DashboardShellProps = {
  isClassLeader?: boolean
}

export function DashboardShell({ isClassLeader = false }: DashboardShellProps) {
  const [selectedStudentId] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      const saved = window.localStorage.getItem('loggedInStudentId')
      if (saved) {
        return saved
      }
    }
    return students[0].id
  })
  const [isOnLeave, setIsOnLeave] = useState(false)
  const [customNotices, setCustomNotices] = useState<Notice[]>([])
  const [attendanceOverrides, setAttendanceOverrides] = useState<AttendanceOverrideMap>({})
  const [clockTick, setClockTick] = useState(() => Date.now())
  const [, setAcademyConfigVersion] = useState(0)
  const [mobileTab, setMobileTab] = useState<MobileTabId>('home')
  const [mobileAttendanceSubTab, setMobileAttendanceSubTab] =
    useState<MobileAttendanceSubTab>('personal')
  const [mobileResourceSubTab, setMobileResourceSubTab] =
    useState<MobileResourceSubTab>('digital-library')
  const mobileScrollRef = useRef<HTMLDivElement | null>(null)

  useBackHandler(BACK_PRIORITY.SUB_VIEW, true, () => {
    if (mobileTab === 'attendance' && mobileAttendanceSubTab !== 'personal') {
      setMobileAttendanceSubTab('personal')
      return true
    }
    if (mobileTab === 'library' && mobileResourceSubTab !== 'digital-library') {
      setMobileResourceSubTab('digital-library')
      return true
    }
    return false
  })

  useBackHandler(BACK_PRIORITY.TAB_HOME, mobileTab !== 'home', () => {
    setMobileTab('home')
    setActiveSidebarHref('#notices')
    mobileScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
    return true
  })

  useEffect(() => {
    ensureLiveCampusFirestoreSync()
    const refreshConfig = () => setAcademyConfigVersion((v) => v + 1)
    const refreshNotices = () => {
      setCustomNotices(loadCustomNotices())
      setAttendanceOverrides(loadAttendanceOverrides())
    }
    refreshNotices()
    const timer = window.setInterval(() => setClockTick(Date.now()), 60_000)
    window.addEventListener('ics-academy-config-updated', refreshConfig)
    window.addEventListener('ics-attendance-updated', refreshNotices)
    window.addEventListener('ics-period-attendance-updated', refreshNotices)
    window.addEventListener('ics-notices-updated', refreshNotices)
    window.addEventListener('storage', refreshNotices)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('ics-academy-config-updated', refreshConfig)
      window.removeEventListener('ics-attendance-updated', refreshNotices)
      window.removeEventListener('ics-period-attendance-updated', refreshNotices)
      window.removeEventListener('ics-notices-updated', refreshNotices)
      window.removeEventListener('storage', refreshNotices)
    }
  }, [])

  const student = students.find((s) => s.id === selectedStudentId) ?? students[0]
  const effectiveAttendance = getEffectiveStudentAttendance(student, attendanceOverrides, customNotices)
  const studentWorkingDays =
    effectiveAttendance.attendance.present +
    effectiveAttendance.attendance.absent +
    effectiveAttendance.attendance.leave
  const studentAttendanceRate =
    studentWorkingDays > 0
      ? Math.round((effectiveAttendance.attendance.present / studentWorkingDays) * 1000) / 10
      : 100
  const closureStatus = getActiveAcademyClosure(customNotices, student.className, clockTick)
  const isAcademyClosed = closureStatus.isClosed
  const currentYear = new Date(clockTick).getFullYear()
  const leaderInfo = getLeaderInfoForStudent(student)
  const classLeaders = getClassLeadersForClass(student.className)
  const leaderId =
    (typeof window !== 'undefined' && window.localStorage.getItem('loggedInLeaderId')) ||
    leaderInfo.leaderId
  const leaderRoleTitle =
    (typeof window !== 'undefined' && window.localStorage.getItem('loggedInLeaderRoleTitle')) ||
    leaderInfo.roleTitle
  const navItems = isClassLeader ? classLeaderNavItems : studentNavItems
  const [activeSidebarHref, setActiveSidebarHref] = useState<string>('#notices')
  const { badges: navBadges, markSectionSeen } = useNavBadges({
    actorId: student.id,
    role: isClassLeader ? 'class-leader' : 'student',
    className: student.className,
    isChatOpen: mobileTab === 'campus-chat',
  })
  const markSectionSeenRef = useRef(markSectionSeen)
  markSectionSeenRef.current = markSectionSeen

  const getSidebarBadgeCount = (href: string): number => {
    if (href === '#campus-chat') return navBadges.chat
    if (href === '#notices') return navBadges.notices
    if (href === '#academic-hub') return navBadges.academic
    if (href === '#attendance') return navBadges.attendance
    if (href === '#leave') return navBadges.leave
    return 0
  }

  const markHrefSeen = (href: string) => {
    setActiveSidebarHref(href)
    const map: Record<string, NavBadgeSection> = {
      '#notices': 'notices',
      '#academic-hub': 'academic',
      '#attendance': 'attendance',
      '#class-attendance': 'attendance',
      '#leave': 'leave',
      '#campus-chat': 'chat',
    }
    const section = map[href]
    if (section) markSectionSeen(section)
  }

  // Automatically sync hash navigation & Android/Web notification taps directly to the exact tab & section
  useEffect(() => {
    const applyTargetHash = (rawHref?: string | null) => {
      if (typeof window === 'undefined') return
      const parsed = parseNotificationHref(rawHref || window.location.hash)
      const hash = parsed?.baseHash || window.location.hash.replace('#', '').split('?')[0]
      if (!hash) return
      if (hash === 'notices' || hash === 'usthad-notices' || hash === 'academic-hub') {
        setMobileTab('home')
        setActiveSidebarHref(hash === 'academic-hub' ? '#academic-hub' : '#notices')
        markSectionSeenRef.current(hash === 'academic-hub' ? 'academic' : 'notices')
      } else if (hash === 'attendance' || hash === 'usthad-attendance') {
        setMobileTab('attendance')
        setMobileAttendanceSubTab('personal')
        setActiveSidebarHref('#attendance')
        markSectionSeenRef.current('attendance')
      } else if (hash === 'class-attendance') {
        setMobileTab('attendance')
        setMobileAttendanceSubTab('class-leader')
        setActiveSidebarHref('#class-attendance')
        markSectionSeenRef.current('attendance')
      } else if (hash === 'campus-chat') {
        setMobileTab('campus-chat')
        setActiveSidebarHref('#campus-chat')
        markSectionSeenRef.current('chat')
      } else if (hash === 'gemini-chatbot') {
        setMobileTab('chatbot')
        setActiveSidebarHref('#gemini-chatbot')
      } else if (hash === 'leave' || hash === 'usthad-leave') {
        setMobileTab('leave')
        setActiveSidebarHref('#leave')
        markSectionSeenRef.current('leave')
      } else if (
        hash === 'digital-library' ||
        hash === 'usthad-kitabs' ||
        hash === 'library' ||
        hash === 'usthad-library' ||
        hash === 'timetable' ||
        hash === 'usthad-timetable' ||
        hash === 'university-portal'
      ) {
        setMobileTab('library')
        const mappedSub =
          hash === 'usthad-kitabs'
            ? 'digital-library'
            : hash === 'usthad-library'
              ? 'library'
              : hash === 'usthad-timetable'
                ? 'timetable'
                : (hash as 'digital-library' | 'library' | 'timetable' | 'university-portal')
        setMobileResourceSubTab(mappedSub)
      }

      const scrollTargetId =
        hash === 'usthad-notices'
          ? 'notices'
          : hash === 'usthad-leave'
            ? 'leave'
            : hash === 'usthad-attendance'
              ? 'attendance'
              : hash
      window.setTimeout(() => {
        const el = document.getElementById(scrollTargetId)
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' })
        }
      }, 120)
    }

    const syncHashToMobileTab = () => applyTargetHash(window.location.hash)
    const handleNotifNavigate = (e: Event) => {
      const custom = e as CustomEvent<ParsedNotificationTarget>
      applyTargetHash(custom.detail?.href)
    }

    syncHashToMobileTab()
    window.addEventListener('hashchange', syncHashToMobileTab)
    window.addEventListener('ics-notification-navigate', handleNotifNavigate)
    return () => {
      window.removeEventListener('hashchange', syncHashToMobileTab)
      window.removeEventListener('ics-notification-navigate', handleNotifNavigate)
    }
  }, [])

  const selectMobileTab = (tab: MobileTabId) => {
    setMobileTab(tab)
    if (tab === 'home') {
      markSectionSeen(['notices', 'academic'])
    } else if (tab === 'attendance') {
      markSectionSeen('attendance')
    } else if (tab === 'leave') {
      markSectionSeen('leave')
    } else if (tab === 'campus-chat') {
      markSectionSeen('chat')
    }
    if (mobileScrollRef.current) {
      mobileScrollRef.current.scrollTo({ top: 0, behavior: 'smooth' })
    }
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' })
    }
  }

  const jumpToStudentAttendanceFilter = (filter: 'all' | 'has-absent' | 'has-leave') => {
    setMobileTab('attendance')
    setMobileAttendanceSubTab('personal')
    window.dispatchEvent(new CustomEvent('ics-student-attendance-filter', { detail: { filter } }))
    window.setTimeout(() => {
      const target =
        document.getElementById('student-attendance-breakdown') ??
        document.getElementById('attendance')
      target?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 100)
  }

  const jumpToStudentLeaveSection = () => {
    setMobileTab('leave')
    window.setTimeout(() => {
      document.getElementById('leave')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 100)
  }

  return (
    <div className="lg:min-h-svh bg-background transition-colors duration-200 max-lg:fixed max-lg:inset-0 max-lg:flex max-lg:flex-col max-lg:overflow-hidden lg:pl-64">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col bg-background pt-[var(--safe-top)] transition-colors duration-200 lg:flex dark:bg-black">
        <Link href="/" className="flex h-20 items-center gap-3 px-6 active:opacity-80" aria-label="ICS Academy Manhappatta home">
          <BrandLogoMark className="h-10 w-auto" />
          <BrandWordmark
            className="pt-[2px]"
            gapClassName="gap-[1px]"
            topClassName="translate-y-[1px] text-lg font-bold text-[#009245] dark:text-[#89C53F] leading-none"
            bottomClassName="text-[10px] font-semibold text-[#0077CC] dark:text-[#0095F6] leading-none"
          />
        </Link>

        <nav aria-label="Dashboard" className="flex flex-1 flex-col gap-1 px-3 py-2">
          <p className="px-3 pb-2 text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            {isClassLeader ? "Da'wa College • Class Leader" : "Da'wa College"}
          </p>
          {navItems.map((item) => {
            const badgeCount = getSidebarBadgeCount(item.href)
            const isChatItem = item.href === '#campus-chat'
            const isActive = isChatItem && activeSidebarHref === item.href
            return (
              <a
                key={item.href}
                href={item.href}
                onClick={() => markHrefSeen(item.href)}
                className={cn(
                  'group flex items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-sm transition-all duration-150 active:scale-[0.98]',
                  isActive
                    ? INSTAGRAM_VIOLET_ACTIVE_SIDEBAR_CLASS
                    : 'font-medium text-muted-foreground hover:bg-card hover:text-foreground',
                )}
              >
                <span className="flex min-w-0 items-center gap-3.5">
                  <item.icon
                    className={cn(
                      'size-[19px] shrink-0 transition-colors',
                      isActive
                        ? 'stroke-[2.25] text-white'
                        : isChatItem
                          ? 'stroke-[1.85] group-hover:text-[#8B5CF6]'
                          : 'stroke-[1.85] group-hover:text-[#0095F6]',
                    )}
                    aria-hidden="true"
                  />
                  <span className="truncate">{item.label}</span>
                </span>
                {badgeCount > 0 ? (
                  <span
                    className={cn(
                      'flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1.5 font-mono text-[11px] font-bold leading-none tabular-nums',
                      isActive
                        ? 'bg-white/25 text-white ring-1 ring-white/40'
                        : isChatItem
                          ? INSTAGRAM_VIOLET_BADGE_CLASS
                          : 'bg-emerald-500 text-white shadow-xs',
                    )}
                  >
                    {formatBadgeCount(badgeCount)}
                  </span>
                ) : null}
              </a>
            )
          })}
        </nav>

        <div className="p-3">
          <Link
            href="/"
            onClick={(event) => {
              event.preventDefault()
              window.localStorage.removeItem('isAuthenticated')
              window.localStorage.removeItem('loggedInStudentId')
              window.localStorage.removeItem('loggedInLeaderId')
              window.localStorage.removeItem('loggedInLeaderRoleTitle')
              window.localStorage.removeItem('authRole')
              window.dispatchEvent(new CustomEvent('ics-logout'))
            }}
            className="flex items-center gap-3.5 rounded-2xl px-3.5 py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-card hover:text-foreground"
          >
            <LogOut className="size-[19px] stroke-[1.85]" aria-hidden="true" />
            Log out
          </Link>
        </div>
      </aside>

      <header className="z-40 shrink-0 bg-background/95 pt-[var(--safe-top)] backdrop-blur-xl transition-colors duration-200 lg:sticky lg:top-0">
        <div className="flex h-16 sm:h-20 items-center justify-between gap-2 px-3.5 sm:gap-4 sm:px-5 md:px-8">
          <Link href="/" className="flex shrink-0 items-center gap-2.5 sm:gap-3 lg:hidden active:opacity-80" aria-label="ICS Academy Manhappatta home">
            <BrandLogoMark className="h-8 sm:h-10 w-auto shrink-0" />
            <BrandWordmark
              className="pt-[2px]"
              gapClassName="gap-[1px]"
              topClassName="translate-y-[1px] text-[15px] sm:text-lg font-bold text-[#009245] dark:text-[#89C53F] leading-none"
              bottomClassName="text-[8.5px] sm:text-[10px] font-semibold text-[#0077CC] dark:text-[#0095F6] leading-none"
            />
          </Link>
          <div className="hidden lg:block">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              {isClassLeader ? 'Class Leader Dashboard' : 'Student Dashboard'}
            </p>
            <p className="text-sm font-medium text-foreground">Academic Year {currentYear}</p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
            <AppUpdateButton />
            <CampusNotificationBell
              studentId={student.id}
              classNameFilter={student.className}
            />
            <ThemeToggle />
            <StudentSwitcher student={student} />
          </div>
        </div>
      </header>

      <div
        ref={mobileScrollRef}
        className={cn(
          'max-lg:flex-1 max-lg:min-h-0 max-lg:w-full',
          mobileTab === 'chatbot' || mobileTab === 'campus-chat'
            ? 'max-lg:flex max-lg:flex-col max-lg:overflow-hidden'
            : 'max-lg:overflow-y-auto max-lg:overflow-x-hidden max-lg:overscroll-y-contain',
        )}
      >
        <CampusNotificationBar
          studentId={student.id}
          classNameFilter={student.className}
        />

        <main
          className={cn(
            'mx-auto flex w-full min-w-0 max-w-7xl flex-col lg:gap-6 lg:px-8 lg:py-10',
            mobileTab === 'chatbot' || mobileTab === 'campus-chat'
              ? 'max-lg:flex-1 max-lg:min-h-0 max-lg:w-full max-lg:max-w-none max-lg:gap-0 max-lg:p-0 max-lg:overflow-hidden'
              : 'gap-5 px-3.5 py-5 sm:gap-6 sm:px-5 sm:py-7 md:px-8 md:py-10',
          )}
        >
        {/* Welcome Student Header — Shown on Home Tab on Phone/Tablet, Always Shown on Desktop */}
        <div
          key={student.id}
          className={cn(
            'flex flex-col justify-between gap-2.5 animate-in fade-in-0 slide-in-from-bottom-2 duration-500 2xl:flex-row 2xl:items-end',
            mobileTab !== 'home' && 'hidden lg:flex',
          )}
        >
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <p className="text-xs font-semibold uppercase tracking-[0.15em] text-[#0077CC] dark:text-[#0095F6]">
                {isClassLeader ? 'Class Leader' : 'Student'}
              </p>
              {isClassLeader && (
                <a
                  href="#class-attendance"
                  onClick={(e) => {
                    if (window.innerWidth < 1024) {
                      e.preventDefault()
                      setMobileTab('attendance')
                      setMobileAttendanceSubTab('class-leader')
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#0095F6]/14 px-3 py-0.5 font-mono text-xs font-semibold tracking-wide text-[#0077CC] dark:text-[#0095F6] transition-colors hover:bg-[#0095F6]/22"
                >
                  <UserCheck className="size-3.5" aria-hidden="true" />
                  {leaderId}
                </a>
              )}
              <a
                href={isAcademyClosed ? '#notices' : '#leave'}
                onClick={(e) => {
                  if (window.innerWidth < 1024) {
                    e.preventDefault()
                    setMobileTab(isAcademyClosed ? 'home' : 'leave')
                  }
                }}
                role="status"
                aria-live="polite"
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full px-3 py-0.5 text-xs font-semibold tracking-wide transition-colors duration-200',
                  isAcademyClosed
                    ? 'bg-amber-500/15 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300'
                    : isOnLeave
                      ? 'bg-red-500/15 text-red-600 dark:bg-red-500/20 dark:text-red-400'
                      : 'bg-emerald-500/15 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-400',
                )}
              >
                <span
                  className={cn(
                    'size-2 rounded-full',
                    isAcademyClosed
                      ? 'bg-amber-500 animate-pulse'
                      : isOnLeave
                        ? 'bg-red-500 animate-pulse'
                        : 'bg-emerald-500',
                  )}
                  aria-hidden="true"
                />
                {isAcademyClosed ? 'Academy Closed' : isOnLeave ? 'On Leave' : 'At Academy'}
              </a>
            </div>
            <div className="mt-2 flex items-center gap-3.5">
              <StudentAvatar
                student={student}
                className="size-14 shrink-0 sm:size-16"
              />
              <h1 className="flex flex-col font-display leading-tight text-foreground">
                <span className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl md:text-4xl">
                  {student.firstName}
                </span>
              </h1>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-sans text-xs text-muted-foreground sm:text-sm">
            <p>
              Class <span className="font-semibold text-foreground">{student.className}</span>
            </p>
            <p>
              ID <span className="font-mono font-semibold tabular-nums text-foreground">{student.admissionNo}</span>
            </p>
            {classLeaders.length > 0 && (
              <p>
                Leaders:{' '}
                <span className="font-semibold text-[#0077CC] dark:text-[#0095F6]">
                  {classLeaders
                    .map((cl) => cl.studentName)
                    .join(' & ')}
                </span>
              </p>
            )}
          </div>
        </div>

        {/* Clickable Student Top Status Cards */}
        <div
          className={cn(
            'grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3',
            mobileTab !== 'home' && 'hidden lg:grid',
          )}
        >
          <button
            type="button"
            onClick={jumpToStudentLeaveSection}
            className="min-w-0 rounded-2xl bg-card p-3.5 text-left transition-all hover:bg-card/80 hover:ring-1 hover:ring-[#0095F6]/40 active:scale-[0.98]"
          >
            <p className="text-[11px] font-medium text-muted-foreground">Campus Status</p>
            <p
              className={cn(
                'mt-1 truncate font-display text-base font-bold sm:text-lg',
                isAcademyClosed
                  ? 'text-amber-600 dark:text-amber-400'
                  : isOnLeave
                    ? 'text-red-500'
                    : 'text-emerald-600 dark:text-emerald-400',
              )}
            >
              {isAcademyClosed ? 'Holiday' : isOnLeave ? 'On Leave' : 'At Academy'}
            </p>
            <p className="mt-0.5 truncate text-[10.5px] text-muted-foreground">
              Tap to open Leave
            </p>
          </button>

          <button
            type="button"
            onClick={() => jumpToStudentAttendanceFilter('all')}
            className="min-w-0 rounded-2xl bg-card p-3.5 text-left transition-all hover:bg-card/80 hover:ring-1 hover:ring-[#0095F6]/40 active:scale-[0.98]"
          >
            <p className="text-[11px] font-medium text-muted-foreground">Attendance</p>
            <p className="mt-1 font-display text-xl font-bold tabular-nums text-[#0077CC] dark:text-[#0095F6] sm:text-2xl">
              {studentAttendanceRate}%
            </p>
            <p className="mt-0.5 truncate text-[10.5px] text-muted-foreground">
              {effectiveAttendance.attendance.present} Present days
            </p>
          </button>

          <button
            type="button"
            onClick={() => jumpToStudentAttendanceFilter('has-absent')}
            className="min-w-0 rounded-2xl bg-card p-3.5 text-left transition-all hover:bg-card/80 hover:ring-1 hover:ring-red-500/40 active:scale-[0.98]"
          >
            <p className="text-[11px] font-medium text-muted-foreground">Absent Days</p>
            <p className="mt-1 font-display text-xl font-bold tabular-nums text-red-500 sm:text-2xl">
              {effectiveAttendance.attendance.absent}
            </p>
            <p className="mt-0.5 truncate text-[10.5px] text-muted-foreground">
              Tap to filter months
            </p>
          </button>

          <button
            type="button"
            onClick={() => jumpToStudentAttendanceFilter('has-leave')}
            className="min-w-0 rounded-2xl bg-card p-3.5 text-left transition-all hover:bg-card/80 hover:ring-1 hover:ring-[#0095F6]/40 active:scale-[0.98]"
          >
            <p className="text-[11px] font-medium text-muted-foreground">Leave Days</p>
            <p className="mt-1 font-display text-xl font-bold tabular-nums text-foreground sm:text-2xl">
              {effectiveAttendance.attendance.leave}
            </p>
            <p className="mt-0.5 truncate text-[10.5px] text-muted-foreground">
              Tap to filter months
            </p>
          </button>
        </div>

        {/* 1. HOME / NOTICE BOARD & STUDENT ACADEMIC HUB */}
        <div className={cn(mobileTab === 'home' ? 'space-y-5 block' : 'hidden lg:block lg:space-y-6')}>
          <NoticeBoard studentClass={student.className} />
          <Suspense fallback={<TabChunkFallback />}>
            <StudentAcademicHub student={student} isClassLeader={isClassLeader} />
          </Suspense>
        </div>

        {/* 2. ATTENDANCE TAB (With Class Leader Sub-Switcher on Phone/Tablet) */}
        {isClassLeader && mobileTab === 'attendance' ? (
          <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-card p-1.5 lg:hidden">
            <button
              type="button"
              onClick={() => setMobileAttendanceSubTab('personal')}
              className={cn(
                'flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-semibold transition-all active:scale-[0.98]',
                mobileAttendanceSubTab === 'personal'
                  ? 'bg-[#0095F6] text-white'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <CalendarCheck className="size-4" aria-hidden="true" />
              <span>My Attendance</span>
            </button>
            <button
              type="button"
              onClick={() => setMobileAttendanceSubTab('class-leader')}
              className={cn(
                'flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-semibold transition-all active:scale-[0.98]',
                mobileAttendanceSubTab === 'class-leader'
                  ? 'bg-[#0095F6] text-white'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <UserCheck className="size-4" aria-hidden="true" />
              <span>Class Attendance</span>
            </button>
          </div>
        ) : null}

        <div
          className={cn(
            mobileTab === 'attendance' &&
              (!isClassLeader || mobileAttendanceSubTab === 'personal')
              ? 'block'
              : 'hidden lg:block',
          )}
        >
          <AttendanceCard student={student} />
        </div>

        {isClassLeader && (
          <div
            className={cn(
              mobileTab === 'attendance' && mobileAttendanceSubTab === 'class-leader'
                ? 'block'
                : 'hidden lg:block',
            )}
          >
            <ClassLeaderAttendanceCard leader={student} leaderId={leaderId} />
          </div>
        )}

        {/* 3. LEAVE REGISTER TAB (Always mounted so onLeaveStatusChange stays active) */}
        <div className={cn(mobileTab === 'leave' ? 'block' : 'hidden lg:block')}>
          <LeaveRegister student={student} onLeaveStatusChange={setIsOnLeave} />
        </div>

        {/* 3.5. WHATSAPP-STYLE CAMPUS MESSENGER (Students & Usthads Chat) */}
        <div
          className={cn(
            mobileTab === 'campus-chat'
              ? 'max-lg:flex max-lg:flex-1 max-lg:min-h-0 max-lg:w-full max-lg:flex-col max-lg:overflow-hidden block'
              : 'hidden lg:block',
          )}
        >
          <Suspense fallback={<TabChunkFallback />}>
            <CampusMessenger
              role="student"
              student={student}
              mobileFullScreen
              mobileTabActive={mobileTab === 'campus-chat'}
            />
          </Suspense>
        </div>

        {/* 4. FULL-SCREEN AI CHATBOT TAB */}
        <div
          className={cn(
            mobileTab === 'chatbot'
              ? 'max-lg:flex max-lg:flex-1 max-lg:min-h-0 max-lg:flex-col max-lg:overflow-hidden block'
              : 'hidden lg:block',
          )}
        >
          <Suspense fallback={<TabChunkFallback />}>
            <GeminiChatbot student={student} mobileFullScreen />
          </Suspense>
        </div>

        {/* 5. LIBRARY, TIMETABLE & UNIVERSITY PORTAL TAB */}
        {mobileTab === 'library' ? (
          <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-card p-1.5 sm:grid-cols-4 lg:hidden">
            {(
              [
                { id: 'digital-library', label: 'Digital Kitabs', icon: Library },
                { id: 'library', label: 'Library', icon: BookMarked },
                { id: 'timetable', label: 'Time Table', icon: CalendarDays },
                { id: 'university-portal', label: 'Exam Results', icon: Globe },
              ] as const
            ).map((sub) => {
              const active = mobileResourceSubTab === sub.id
              return (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => setMobileResourceSubTab(sub.id)}
                  className={cn(
                    'flex items-center justify-center gap-1.5 rounded-xl px-2.5 py-2.5 text-xs font-semibold transition-all active:scale-[0.98]',
                    active
                      ? 'bg-[#0095F6] text-white'
                      : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                  )}
                >
                  <sub.icon className="size-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{sub.label}</span>
                </button>
              )
            })}
          </div>
        ) : null}

        <div
          className={cn(
            mobileTab === 'library' && mobileResourceSubTab === 'digital-library'
              ? 'block'
              : 'hidden lg:block',
          )}
        >
          <Suspense fallback={<TabChunkFallback />}>
            <DigitalLibrary student={student} />
          </Suspense>
        </div>

        <div
          className={cn(
            mobileTab === 'library' && mobileResourceSubTab === 'library'
              ? 'block'
              : 'hidden lg:block',
          )}
        >
          <LibraryBooks />
        </div>

        <div
          className={cn(
            mobileTab === 'library' && mobileResourceSubTab === 'timetable'
              ? 'block'
              : 'hidden lg:block',
          )}
        >
          <Timetable student={student} />
        </div>

        <div
          className={cn(
            mobileTab === 'library' && mobileResourceSubTab === 'university-portal'
              ? 'block'
              : 'hidden lg:block',
          )}
        >
          <ExamResultCard />
        </div>
        </main>
      </div>

      {/* INSTAGRAM-STYLE PHONE & TABLET BOTTOM NAVIGATION BAR */}
      <nav
        aria-label="Mobile & Tablet Bottom Navigation"
        className="z-50 shrink-0 bg-background/96 pb-[var(--safe-bottom)] backdrop-blur-xl lg:hidden dark:bg-black/96"
      >
        <div className="mx-auto grid h-[62px] max-w-xl grid-cols-6 items-center px-1.5">
          <button
            type="button"
            onClick={() => selectMobileTab('home')}
            className={cn(
              'flex flex-col items-center justify-center gap-1 rounded-2xl py-1 transition-all active:scale-90',
              mobileTab === 'home'
                ? 'text-foreground'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <span
              className={cn(
                'relative flex h-8 w-12 items-center justify-center rounded-full transition-all',
                mobileTab === 'home' && 'bg-foreground/10 dark:bg-white/12',
              )}
            >
              <Megaphone className={cn('size-[20px]', mobileTab === 'home' ? 'stroke-[2.4]' : 'stroke-[1.85]')} aria-hidden="true" />
              {navBadges.notices + navBadges.academic > 0 ? (
                <span className="absolute -top-0.5 right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-emerald-500 px-1 font-mono text-[9.5px] font-bold leading-none text-white tabular-nums shadow-xs">
                  {formatBadgeCount(navBadges.notices + navBadges.academic)}
                </span>
              ) : null}
            </span>
            <span className={cn('text-[10.5px] leading-none', mobileTab === 'home' ? 'font-bold' : 'font-medium')}>Notices</span>
          </button>

          <button
            type="button"
            onClick={() => selectMobileTab('attendance')}
            className={cn(
              'flex flex-col items-center justify-center gap-1 rounded-2xl py-1 transition-all active:scale-90',
              mobileTab === 'attendance'
                ? 'text-foreground'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <span
              className={cn(
                'relative flex h-8 w-12 items-center justify-center rounded-full transition-all',
                mobileTab === 'attendance' && 'bg-foreground/10 dark:bg-white/12',
              )}
            >
              <CalendarCheck className={cn('size-[20px]', mobileTab === 'attendance' ? 'stroke-[2.4]' : 'stroke-[1.85]')} aria-hidden="true" />
              {navBadges.attendance > 0 ? (
                <span className="absolute -top-0.5 right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-emerald-500 px-1 font-mono text-[9.5px] font-bold leading-none text-white tabular-nums shadow-xs">
                  {formatBadgeCount(navBadges.attendance)}
                </span>
              ) : isClassLeader ? (
                <span className="absolute top-1 right-2 size-2 rounded-full bg-[#0095F6]" />
              ) : null}
            </span>
            <span className={cn('text-[10.5px] leading-none', mobileTab === 'attendance' ? 'font-bold' : 'font-medium')}>Attendance</span>
          </button>

          {/* Campus Messenger (Instagram Violet Gradient) */}
          <button
            type="button"
            onClick={() => selectMobileTab('campus-chat')}
            className={cn(
              'flex flex-col items-center justify-center gap-1 rounded-2xl py-1 transition-all active:scale-90',
              mobileTab === 'campus-chat'
                ? 'text-foreground'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <span
              className={cn(
                'relative flex h-8 w-12 items-center justify-center rounded-full transition-all',
                mobileTab === 'campus-chat' && INSTAGRAM_VIOLET_ACTIVE_PILL_CLASS,
              )}
            >
              <MessageCircle className={cn('size-[20px]', mobileTab === 'campus-chat' ? 'stroke-[2.4]' : 'stroke-[1.85]')} aria-hidden="true" />
              {navBadges.chat > 0 ? (
                <span
                  className={cn(
                    'absolute -top-0.5 right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 font-mono text-[9.5px] font-bold leading-none tabular-nums ring-2 ring-background dark:ring-black',
                    INSTAGRAM_VIOLET_BADGE_CLASS,
                  )}
                >
                  {formatBadgeCount(navBadges.chat)}
                </span>
              ) : null}
            </span>
            <span className={cn('text-[10.5px] leading-none', mobileTab === 'campus-chat' ? INSTAGRAM_VIOLET_ACTIVE_TEXT_CLASS : 'font-medium')}>Chat</span>
          </button>

          {/* AI Chat Tab (Original Instagram Purple-Blue Gradient) */}
          <button
            type="button"
            onClick={() => selectMobileTab('chatbot')}
            className={cn(
              'flex flex-col items-center justify-center gap-1 py-1 transition-all active:scale-90',
              mobileTab === 'chatbot'
                ? 'text-[#0095F6]'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <span
              className={cn(
                'flex h-8 w-12 items-center justify-center rounded-full transition-all duration-200',
                mobileTab === 'chatbot'
                  ? 'bg-gradient-to-tr from-[#7C3AED] via-[#4F46E5] to-[#0095F6] text-white scale-105'
                  : 'bg-[#0095F6]/12 text-[#0077CC] dark:text-[#0095F6]',
              )}
            >
              <Sparkles className="size-[19px] stroke-[2.1]" aria-hidden="true" />
            </span>
            <span
              className={cn(
                'text-[10.5px] leading-none',
                mobileTab === 'chatbot' ? 'font-bold text-[#0095F6]' : 'font-medium text-foreground/85',
              )}
            >
              AI Chat
            </span>
          </button>

          <button
            type="button"
            onClick={() => selectMobileTab('leave')}
            className={cn(
              'flex flex-col items-center justify-center gap-1 rounded-2xl py-1 transition-all active:scale-90',
              mobileTab === 'leave'
                ? 'text-foreground'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <span
              className={cn(
                'relative flex h-8 w-12 items-center justify-center rounded-full transition-all',
                mobileTab === 'leave' && 'bg-foreground/10 dark:bg-white/12',
              )}
            >
              <ClipboardList className={cn('size-[20px]', mobileTab === 'leave' ? 'stroke-[2.4]' : 'stroke-[1.85]')} aria-hidden="true" />
              {navBadges.leave > 0 ? (
                <span className="absolute -top-0.5 right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-emerald-500 px-1 font-mono text-[9.5px] font-bold leading-none text-white tabular-nums shadow-xs">
                  {formatBadgeCount(navBadges.leave)}
                </span>
              ) : (
                <span
                  className={cn(
                    'absolute top-1 right-2 size-2 rounded-full',
                    isAcademyClosed
                      ? 'bg-amber-500 animate-pulse'
                      : isOnLeave
                        ? 'bg-red-500 animate-pulse'
                        : 'bg-emerald-500',
                  )}
                />
              )}
            </span>
            <span className={cn('text-[10.5px] leading-none', mobileTab === 'leave' ? 'font-bold' : 'font-medium')}>Leave</span>
          </button>

          <button
            type="button"
            onClick={() => selectMobileTab('library')}
            className={cn(
              'flex flex-col items-center justify-center gap-1 rounded-2xl py-1 transition-all active:scale-90',
              mobileTab === 'library'
                ? 'text-foreground'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <span
              className={cn(
                'flex h-8 w-12 items-center justify-center rounded-full transition-all',
                mobileTab === 'library' && 'bg-foreground/10 dark:bg-white/12',
              )}
            >
              <Library className={cn('size-[20px]', mobileTab === 'library' ? 'stroke-[2.4]' : 'stroke-[1.85]')} aria-hidden="true" />
            </span>
            <span className={cn('text-[10.5px] leading-none', mobileTab === 'library' ? 'font-bold' : 'font-medium')}>Library</span>
          </button>
        </div>
      </nav>
    </div>
  )
}
