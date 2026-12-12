'use client'

import { Suspense, lazy, useEffect, useState } from 'react'
import { ChevronDown, Loader2 } from 'lucide-react'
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
import { cn } from '@/lib/utils'

const CampusCallProvider = lazy(() =>
  import('@/components/dashboard/campus-call-provider').then((m) => ({
    default: m.CampusCallProvider,
  })),
)
const DashboardShell = lazy(() =>
  import('@/components/dashboard/dashboard-shell').then((m) => ({
    default: m.DashboardShell,
  })),
)
const UsthadDashboard = lazy(() =>
  import('@/components/dashboard/usthad-dashboard').then((m) => ({
    default: m.UsthadDashboard,
  })),
)
const PrincipalDashboard = lazy(() =>
  import('@/components/dashboard/principal-dashboard').then((m) => ({
    default: m.PrincipalDashboard,
  })),
)
const InstitutionManagerDashboard = lazy(() =>
  import('@/components/dashboard/institution-manager-dashboard').then((m) => ({
    default: m.InstitutionManagerDashboard,
  })),
)

function DashboardLoadingFallback() {
  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-3 bg-background text-foreground">
      <Loader2 className="size-7 animate-spin text-[#0095F6]" aria-hidden="true" />
      <p className="text-xs font-medium tracking-wide text-muted-foreground">
        Loading ICS Academy Portal...
      </p>
    </div>
  )
}

const AUTH_STORAGE_KEY = 'isAuthenticated'
const AUTH_ROLE_STORAGE_KEY = 'authRole'

type PortalAuthRole = 'student' | 'class-leader' | 'usthad' | 'principal' | 'institution'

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

    if (authenticated) {
      syncServerSessionForCurrentIdentity(resolvedRole)
    }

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
      // Note: 'ics_device_bound_identity_v1' is intentionally preserved on the phone
      // so the device continues receiving notifications meant for the Primary Phone Owner even while logged out!
      setIsLoggedIn(false)
      setAuthRole('student')
      window.dispatchEvent(new CustomEvent('ics-auth-updated'))
      window.scrollTo({ top: 0 })
    }

    function handleSwitchRole(event: Event) {
      const custom = event as CustomEvent<{
        role: 'principal' | 'usthad' | 'institution'
        usthadId?: string
      }>
      const nextRole = custom.detail?.role
      if (!nextRole) return
      if (custom.detail?.usthadId) {
        window.localStorage.setItem('loggedInUsthadId', custom.detail.usthadId)
      }
      window.localStorage.setItem(AUTH_STORAGE_KEY, 'true')
      window.localStorage.setItem(AUTH_ROLE_STORAGE_KEY, nextRole)
      setAuthRole(nextRole)
      setIsLoggedIn(true)
      syncServerSessionForCurrentIdentity(nextRole)
      window.scrollTo({ top: 0 })
    }

    const stopProfilePhotoSync = startCampusProfilePhotosSync()
    ensureGovernanceRtdbSync()
    ensureLiveCampusFirestoreSync()
    window.addEventListener('ics-logout', handleLogout)
    window.addEventListener('ics-switch-role', handleSwitchRole)
    return () => {
      stopProfilePhotoSync()
      window.removeEventListener('ics-logout', handleLogout)
      window.removeEventListener('ics-switch-role', handleSwitchRole)
    }
  }, [])

  function completeRoleLogin(role: PortalAuthRole) {
    window.localStorage.setItem(AUTH_STORAGE_KEY, 'true')
    window.localStorage.setItem(AUTH_ROLE_STORAGE_KEY, role)
    setAuthRole(role)
    setIsLoggedIn(true)
    syncServerSessionForCurrentIdentity(role)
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

  // Wait for client mount before rendering persistent auth state to prevent hydration mismatch
  if (!hasMounted) {
    return <div className="min-h-svh bg-background" aria-hidden="true" />
  }

  if (isLoggedIn) {
    return (
      <Suspense fallback={<DashboardLoadingFallback />}>
        <CampusCallProvider authRole={authRole}>
          <SplashIntro />
          <AppUpdateBanner />
          <UsthadClassAlarmManager />
          <Suspense fallback={<DashboardLoadingFallback />}>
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
    )
  }

  return (
    <>
      <SplashIntro />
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
  )
}
