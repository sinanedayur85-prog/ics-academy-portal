'use client'

import { useEffect, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { AppUpdateBanner } from '@/components/app-update-manager'
import { CampusMarqueeRibbon } from '@/components/campus-motion'
import { CampusNotificationBar } from '@/components/campus-notifications'
import { CampusCallProvider } from '@/components/dashboard/campus-call-provider'
import { DashboardShell } from '@/components/dashboard/dashboard-shell'
import { ACADEMY_PRINCIPAL, ensureGovernanceRtdbSync } from '@/components/dashboard/data'
import { InstitutionManagerDashboard } from '@/components/dashboard/institution-manager-dashboard'
import { PrincipalDashboard } from '@/components/dashboard/principal-dashboard'
import { startCampusProfilePhotosSync } from '@/components/dashboard/profile-photo-store'
import { UsthadDashboard } from '@/components/dashboard/usthad-dashboard'
import { Hero } from '@/components/hero'
import { LoginPortal, dawaCollegeRoles, englishSchoolRoles } from '@/components/login-portal'
import { SiteFooter } from '@/components/site-footer'
import { SiteHeader } from '@/components/site-header'
import { SplashIntro } from '@/components/splash-intro'
import { UsthadClassAlarmManager } from '@/components/usthad-class-alarm'
import { cn } from '@/lib/utils'

const AUTH_STORAGE_KEY = 'isAuthenticated'
const AUTH_ROLE_STORAGE_KEY = 'authRole'

export default function Page() {
  const [hasMounted, setHasMounted] = useState(false)
  const [isLoggedIn, setIsLoggedIn] = useState(false)
  const [authRole, setAuthRole] = useState<
    'student' | 'class-leader' | 'usthad' | 'principal' | 'institution'
  >('student')
  const [showEnglishPortal, setShowEnglishPortal] = useState(false)

  useEffect(() => {
    const authenticated = window.localStorage.getItem(AUTH_STORAGE_KEY) === 'true'
    const storedRole = window.localStorage.getItem(AUTH_ROLE_STORAGE_KEY)
    setIsLoggedIn(authenticated)
    setAuthRole(
      storedRole === 'institution'
        ? 'institution'
        : storedRole === 'principal'
          ? 'principal'
          : storedRole === 'usthad'
            ? 'usthad'
            : storedRole === 'class-leader'
              ? 'class-leader'
              : 'student',
    )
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
      window.scrollTo({ top: 0 })
    }

    const stopProfilePhotoSync = startCampusProfilePhotosSync()
    ensureGovernanceRtdbSync()
    window.addEventListener('ics-logout', handleLogout)
    window.addEventListener('ics-switch-role', handleSwitchRole)
    return () => {
      stopProfilePhotoSync()
      window.removeEventListener('ics-logout', handleLogout)
      window.removeEventListener('ics-switch-role', handleSwitchRole)
    }
  }, [])

  function handleStudentLogin() {
    window.localStorage.setItem(AUTH_STORAGE_KEY, 'true')
    window.localStorage.setItem(AUTH_ROLE_STORAGE_KEY, 'student')
    setAuthRole('student')
    setIsLoggedIn(true)
    window.dispatchEvent(new CustomEvent('ics-auth-updated'))
    window.scrollTo({ top: 0 })
  }

  function handleClassLeaderLogin() {
    window.localStorage.setItem(AUTH_STORAGE_KEY, 'true')
    window.localStorage.setItem(AUTH_ROLE_STORAGE_KEY, 'class-leader')
    setAuthRole('class-leader')
    setIsLoggedIn(true)
    window.dispatchEvent(new CustomEvent('ics-auth-updated'))
    window.scrollTo({ top: 0 })
  }

  function handleUsthadLogin() {
    window.localStorage.setItem(AUTH_STORAGE_KEY, 'true')
    window.localStorage.setItem(AUTH_ROLE_STORAGE_KEY, 'usthad')
    setAuthRole('usthad')
    setIsLoggedIn(true)
    window.dispatchEvent(new CustomEvent('ics-auth-updated'))
    window.scrollTo({ top: 0 })
  }

  function handlePrincipalLogin() {
    window.localStorage.setItem(AUTH_STORAGE_KEY, 'true')
    window.localStorage.setItem(AUTH_ROLE_STORAGE_KEY, 'principal')
    window.localStorage.setItem('loggedInUsthadId', ACADEMY_PRINCIPAL.usthadId || 'usthad-07')
    setAuthRole('principal')
    setIsLoggedIn(true)
    window.dispatchEvent(new CustomEvent('ics-auth-updated'))
    window.scrollTo({ top: 0 })
  }

  function handleInstitutionLogin() {
    window.localStorage.setItem(AUTH_STORAGE_KEY, 'true')
    window.localStorage.setItem(AUTH_ROLE_STORAGE_KEY, 'institution')
    setAuthRole('institution')
    setIsLoggedIn(true)
    window.dispatchEvent(new CustomEvent('ics-auth-updated'))
    window.scrollTo({ top: 0 })
  }

  // Wait for client mount before rendering persistent auth state to prevent hydration mismatch
  if (!hasMounted) {
    return <div className="min-h-svh bg-background" aria-hidden="true" />
  }

  if (isLoggedIn) {
    return (
      <CampusCallProvider authRole={authRole}>
        <SplashIntro />
        <AppUpdateBanner />
        <UsthadClassAlarmManager />
        {authRole === 'institution' ? (
          <InstitutionManagerDashboard />
        ) : authRole === 'principal' ? (
          <PrincipalDashboard />
        ) : authRole === 'usthad' ? (
          <UsthadDashboard />
        ) : (
          <DashboardShell isClassLeader={authRole === 'class-leader'} />
        )}
      </CampusCallProvider>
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
