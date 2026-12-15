'use client'

import { Suspense, useEffect, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { AppBackGuard } from '@/components/app-back-guard'
import { AppUpdateBanner } from '@/components/app-update-manager'
import { CampusMarqueeRibbon } from '@/components/campus-motion'
import { CampusNotificationBar } from '@/components/campus-notifications'
import {
  ACADEMY_PRINCIPAL,
  ensureGovernanceRtdbSync,
  ensureLiveCampusFirestoreSync,
  getCurrentSessionIdentity,
} from '@/components/dashboard/data'
import { startCampusProfilePhotosSync } from '@/components/dashboard/profile-photo-store'
import { Hero } from '@/components/hero'
import { LoginPortal, dawaCollegeRoles, englishSchoolRoles } from '@/components/login-portal'
import { SiteFooter } from '@/components/site-footer'
import { SiteHeader } from '@/components/site-header'
import { SplashIntro } from '@/components/splash-intro'
import { UsthadClassAlarmManager } from '@/components/usthad-class-alarm'
import { clearPortalSessionToken, ensurePortalSessionToken } from '@/lib/portal-session-client'
import { lazyWithRetry } from '@/lib/lazy-retry'
import { cn } from '@/lib/utils'

const loadCampusCallProvider = () =>
  import('@/components/dashboard/campus-call-provider').then((m) => ({
    default: m.CampusCallProvider,
  }))
const loadDashboardShell = () =>
  import('@/components/dashboard/dashboard-shell').then((m) => ({
    default: m.DashboardShell,
  }))
const loadUsthadDashboard = () =>
  import('@/components/dashboard/usthad-dashboard').then((m) => ({
    default: m.UsthadDashboard,
  }))
const loadPrincipalDashboard = () =>
  import('@/components/dashboard/principal-dashboard').then((m) => ({
    default: m.PrincipalDashboard,
  }))
const loadInstitutionManagerDashboard = () =>
  import('@/components/dashboard/institution-manager-dashboard').then((m) => ({
    default: m.InstitutionManagerDashboard,
  }))

const CampusCallProvider = lazyWithRetry(loadCampusCallProvider)
const DashboardShell = lazyWithRetry(loadDashboardShell)
const UsthadDashboard = lazyWithRetry(loadUsthadDashboard)
const PrincipalDashboard = lazyWithRetry(loadPrincipalDashboard)
const InstitutionManagerDashboard = lazyWithRetry(loadInstitutionManagerDashboard)

function SilentPortalFallback() {
  return <div className="min-h-svh bg-background" aria-hidden="true" />
}

function PortalReadySignal({ onReady }: { onReady: () => void }) {
  useEffect(() => {
    const raf = window.requestAnimationFrame(() => onReady())
    return () => window.cancelAnimationFrame(raf)
  }, [onReady])
  return null
}

const AUTH_STORAGE_KEY = 'isAuthenticated'
const AUTH_ROLE_STORAGE_KEY = 'authRole'

type PortalAuthRole = 'student' | 'class-leader' | 'usthad' | 'principal' | 'institution'

function preloadDashboardForRole(role: PortalAuthRole) {
  void loadCampusCallProvider()
  if (role === 'institution') {
    void loadInstitutionManagerDashboard()
  } else if (role === 'principal') {
    void loadPrincipalDashboard()
  } else if (role === 'usthad') {
    void loadUsthadDashboard()
  } else {
    void loadDashboardShell()
  }
}

function syncServerSessionForCurrentIdentity(role: PortalAuthRole) {
  try {
    const identity = getCurrentSessionIdentity()
    if (identity?.actorId) {
      void ensurePortalSessionToken({
        actorId: identity.actorId,
        role,
        name: identity.actorName,
      })
    }
  } catch {
    // Non-blocking
  }
}

export default function Page() {
  const [hasMounted, setHasMounted] = useState(false)
  const [isLoggedIn, setIsLoggedIn] = useState(false)
  const [authRole, setAuthRole] = useState<PortalAuthRole>('student')
  const [splashRunId, setSplashRunId] = useState(0)
  const [splashAnimDone, setSplashAnimDone] = useState(false)
  const [portalReady, setPortalReady] = useState(false)
  const [showEnglishPortal, setShowEnglishPortal] = useState(false)

  useEffect(() => {
    const authenticated = window.localStorage.getItem(AUTH_STORAGE_KEY) === 'true'
    const storedRole = window.localStorage.getItem(AUTH_ROLE_STORAGE_KEY)
    const resolvedRole: PortalAuthRole =
      storedRole === 'institution'
        ? 'institution'
        : storedRole === 'principal'
          ? 'principal'
          : storedRole === 'usthad'
            ? 'usthad'
            : storedRole === 'class-leader'
              ? 'class-leader'
              : 'student'

    setIsLoggedIn(authenticated)
    setAuthRole(resolvedRole)
    setHasMounted(true)

    function handleLogout() {
      window.localStorage.removeItem(AUTH_STORAGE_KEY)
      window.localStorage.removeItem(AUTH_ROLE_STORAGE_KEY)
      window.localStorage.removeItem('loggedInStudentId')
      window.localStorage.removeItem('loggedInLeaderId')
      window.localStorage.removeItem('classLeaderId')
      window.localStorage.removeItem('usthadStaffId')
      window.localStorage.removeItem('loggedInUsthadId')
      window.localStorage.removeItem('loggedInManagerId')
      clearPortalSessionToken()
      setSplashAnimDone(false)
      setPortalReady(false)
      setSplashRunId((n) => n + 1)
      setIsLoggedIn(false)
      setAuthRole('student')
      window.dispatchEvent(new CustomEvent('ics-auth-updated'))
      window.scrollTo({ top: 0 })
    }

    function handleSwitchRole(event: Event) {
      const custom = event as CustomEvent<{
        role: 'principal' | 'usthad' | 'institution'
        usthadId?: string
        managerId?: string
      }>
      const nextRole = custom.detail?.role
      if (!nextRole) return
      if (custom.detail?.usthadId) {
        window.localStorage.setItem('loggedInUsthadId', custom.detail.usthadId)
      }
      if (custom.detail?.managerId) {
        window.localStorage.setItem('loggedInManagerId', custom.detail.managerId)
      }
      window.localStorage.setItem(AUTH_STORAGE_KEY, 'true')
      window.localStorage.setItem(AUTH_ROLE_STORAGE_KEY, nextRole)
      setSplashAnimDone(false)
      setPortalReady(false)
      setSplashRunId((n) => n + 1)
      setAuthRole(nextRole)
      setIsLoggedIn(true)
      window.dispatchEvent(new CustomEvent('ics-auth-updated'))
      window.scrollTo({ top: 0 })
    }

    window.addEventListener('ics-logout', handleLogout)
    window.addEventListener('ics-switch-role', handleSwitchRole)
    return () => {
      window.removeEventListener('ics-logout', handleLogout)
      window.removeEventListener('ics-switch-role', handleSwitchRole)
    }
  }, [])

  // Start heavy dashboard preload & Firebase sync ONLY after the Model 4 splash animation
  // finishes cleanly so the phone main thread is 100% free during startup, login, and logout!
  useEffect(() => {
    if (!hasMounted || !splashAnimDone) return

    if (isLoggedIn) {
      preloadDashboardForRole(authRole)
      syncServerSessionForCurrentIdentity(authRole)
    }

    let stopProfilePhotoSync: (() => void) | null = null
    const syncTimer = window.setTimeout(() => {
      stopProfilePhotoSync = startCampusProfilePhotosSync()
      ensureGovernanceRtdbSync()
      ensureLiveCampusFirestoreSync()
    }, 120)

    return () => {
      window.clearTimeout(syncTimer)
      stopProfilePhotoSync?.()
    }
  }, [hasMounted, splashAnimDone, isLoggedIn, authRole])

  function completeRoleLogin(role: PortalAuthRole) {
    window.localStorage.setItem(AUTH_STORAGE_KEY, 'true')
    window.localStorage.setItem(AUTH_ROLE_STORAGE_KEY, role)
    setSplashAnimDone(false)
    setPortalReady(false)
    setSplashRunId((n) => n + 1)
    setAuthRole(role)
    setIsLoggedIn(true)
    window.dispatchEvent(new CustomEvent('ics-auth-updated'))
    window.scrollTo({ top: 0 })
  }

  function handleStudentLogin() {
    completeRoleLogin('student')
  }

  function handleClassLeaderLogin() {
    completeRoleLogin('class-leader')
  }

  function handleUsthadLogin() {
    completeRoleLogin('usthad')
  }

  function handlePrincipalLogin() {
    window.localStorage.setItem('loggedInUsthadId', ACADEMY_PRINCIPAL.usthadId || 'usthad-07')
    completeRoleLogin('principal')
  }

  function handleInstitutionLogin() {
    completeRoleLogin('institution')
  }

  return (
    <>
      <AppBackGuard />
      {!hasMounted ? (
        <>
          <SplashIntro
            key={splashRunId}
            ready={false}
            isTransition={splashRunId > 0}
            onAnimationComplete={() => setSplashAnimDone(true)}
          />
          <div className="min-h-svh bg-background" aria-hidden="true" />
        </>
      ) : isLoggedIn ? (
        <>
          <SplashIntro
            key={splashRunId}
            ready={portalReady}
            isTransition={splashRunId > 0}
            onAnimationComplete={() => setSplashAnimDone(true)}
          />
          {splashAnimDone ? (
            <Suspense fallback={<SilentPortalFallback />}>
              <CampusCallProvider authRole={authRole}>
                <AppUpdateBanner />
                <UsthadClassAlarmManager />
                <Suspense fallback={<SilentPortalFallback />}>
                  <PortalReadySignal onReady={() => setPortalReady(true)} />
                  {authRole === 'institution' ? (
                    <InstitutionManagerDashboard />
                  ) : authRole === 'principal' ? (
                    <PrincipalDashboard />
                  ) : authRole === 'usthad' ? (
                    <UsthadDashboard />
                  ) : (
                    <DashboardShell isClassLeader={authRole === 'class-leader'} />
                  )}
                </Suspense>
              </CampusCallProvider>
            </Suspense>
          ) : (
            <SilentPortalFallback />
          )}
        </>
      ) : (
        <>
          <SplashIntro
            key={splashRunId}
            ready={portalReady}
            isTransition={splashRunId > 0}
            onAnimationComplete={() => setSplashAnimDone(true)}
          />
          {splashAnimDone ? (
            <>
              <PortalReadySignal onReady={() => setPortalReady(true)} />
              <AppUpdateBanner />
              <CampusNotificationBar />
              <UsthadClassAlarmManager />
              <SiteHeader />
          <main>
            <Hero />
            <CampusMarqueeRibbon />
            <LoginPortal
              id="portal"
              eyebrow="Da'wa College"
              description="Select your role below and sign in with your academy ID."
              roles={dawaCollegeRoles}
              portalScope="dawa-college"
              gridClassName="sm:grid-cols-2 lg:grid-cols-5"
              className="border-t-0 bg-background"
              onStudentLogin={handleStudentLogin}
              onClassLeaderLogin={handleClassLeaderLogin}
              onUsthadLogin={handleUsthadLogin}
              onPrincipalLogin={handlePrincipalLogin}
              onInstitutionLogin={handleInstitutionLogin}
            />

        {/* Toggle Divider Section between Da'wa College Portal and ICS English School Portal */}
        <div className="relative bg-background py-10 md:py-14">
          <div className="relative mx-auto flex max-w-7xl flex-col items-center justify-center px-6">
            <button
              type="button"
              aria-expanded={showEnglishPortal}
              aria-controls="english-school-portal-region"
              onClick={() => setShowEnglishPortal((prev) => !prev)}
              className={cn(
                'group inline-flex items-center gap-3 rounded-full px-6 py-3.5 text-sm font-semibold transition-all duration-200 outline-none active:scale-[0.98]',
                showEnglishPortal
                  ? 'bg-[#0095F6]/15 text-[#0077CC] dark:text-[#0095F6]'
                  : 'bg-card text-foreground hover:bg-muted',
              )}
            >
              <span className="tracking-wide">
                {showEnglishPortal ? 'Hide English School Portal' : 'ICS English School Portal'}
              </span>
              <span
                className={cn(
                  'flex size-6 items-center justify-center rounded-full bg-[#0095F6]/15 text-[#0077CC] dark:text-[#0095F6] transition-transform duration-300',
                  showEnglishPortal && 'rotate-180 bg-[#0095F6] text-white dark:text-white',
                )}
              >
                <ChevronDown className="size-4" aria-hidden="true" />
              </span>
            </button>
          </div>
        </div>

        {/* Smooth Height & Fade Collapsible Region for ICS English School Portal */}
        <div
          id="english-school-portal-region"
          aria-hidden={!showEnglishPortal}
          className={cn(
            'grid bg-background transition-all duration-500 ease-in-out',
            showEnglishPortal
              ? 'grid-rows-[1fr] opacity-100'
              : 'pointer-events-none grid-rows-[0fr] opacity-0',
          )}
        >
          <div className="overflow-hidden bg-background">
            <LoginPortal
              id="english-school-portal"
              eyebrow="English School"
              description="ICS English School portal is separate from Da'wa College and is currently locked for Da'wa College IDs."
              roles={englishSchoolRoles}
              portalScope="english-school"
              gridClassName="grid-cols-1 md:grid-cols-3"
              className="bg-background"
            />
          </div>
        </div>
      </main>
      <SiteFooter />
            </>
          ) : (
            <SilentPortalFallback />
          )}
        </>
      )}
    </>
  )
}
