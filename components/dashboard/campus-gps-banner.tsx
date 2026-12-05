'use client'

import { useEffect, useState } from 'react'
import {
  CheckCircle2,
  Crosshair,
  ExternalLink,
  Loader2,
  MapPin,
  Navigation,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react'
import {
  DEFAULT_CAMPUS_GEOFENCE,
  formatDistanceReadable,
  getCampusGeofenceConfig,
  parseLatLngFromTextOrUrl,
  saveCampusGeofenceConfigByPrincipal,
  verifyCampusGpsLocation,
  type CampusGeofenceConfig,
  type CampusGpsVerificationResult,
} from '@/components/dashboard/data'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'

interface CampusGpsStatusBannerProps {
  gpsStatus: CampusGpsVerificationResult | null
  gpsChecking: boolean
  onVerify: () => void
  allowPrincipalOverride?: boolean
  principalOverrideActive?: boolean
  onTogglePrincipalOverride?: (next: boolean) => void
  compact?: boolean
  className?: string
}

export function CampusGpsStatusBanner({
  gpsStatus,
  gpsChecking,
  onVerify,
  allowPrincipalOverride = false,
  principalOverrideActive = false,
  onTogglePrincipalOverride,
  compact = false,
  className,
}: CampusGpsStatusBannerProps) {
  const [config, setConfig] = useState<CampusGeofenceConfig>(() => getCampusGeofenceConfig())

  useEffect(() => {
    const sync = () => setConfig(getCampusGeofenceConfig())
    window.addEventListener('ics-academy-config-updated', sync)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener('ics-academy-config-updated', sync)
      window.removeEventListener('storage', sync)
    }
  }, [])

  if (!config.enabled) {
    return (
      <div
        className={cn(
          'flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border/60 bg-muted/40 px-3.5 py-2.5 text-xs',
          className,
        )}
      >
        <div className="flex min-w-0 items-center gap-2 text-muted-foreground">
          <MapPin className="size-4 shrink-0 text-[#0095F6]" aria-hidden="true" />
          <span>Campus GPS lock is paused by Principal.</span>
        </div>
      </div>
    )
  }

  const isVerified = Boolean(gpsStatus?.allowed && gpsStatus.insideCampus)
  const isBlocked = Boolean(gpsStatus && !gpsStatus.allowed && !principalOverrideActive)

  return (
    <div
      className={cn(
        'flex flex-col gap-2.5 rounded-2xl border px-3.5 py-3 text-xs transition-colors',
        principalOverrideActive
          ? 'border-[#0095F6]/35 bg-[#0095F6]/[0.07]'
          : isVerified
            ? 'border-emerald-500/30 bg-emerald-500/[0.08]'
            : isBlocked
              ? 'border-amber-500/35 bg-amber-500/[0.09]'
              : 'border-border/60 bg-muted/40',
        compact && 'px-3 py-2.5',
        className,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-start gap-2">
          {gpsChecking ? (
            <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin text-[#0095F6]" aria-hidden="true" />
          ) : principalOverrideActive ? (
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-[#0077CC] dark:text-[#0095F6]" aria-hidden="true" />
          ) : isVerified ? (
            <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          ) : isBlocked ? (
            <ShieldAlert className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
          ) : (
            <MapPin className="mt-0.5 size-4 shrink-0 text-[#0095F6]" aria-hidden="true" />
          )}

          <div className="min-w-0 flex-1">
            <p className="font-semibold text-foreground">
              {gpsChecking
                ? `Checking GPS location for ${config.campusName}...`
                : principalOverrideActive
                  ? 'Principal Emergency Remote Override Active'
                  : isVerified
                    ? `Campus Location Verified (${formatDistanceReadable(gpsStatus?.distanceMeters)})`
                    : isBlocked
                      ? gpsStatus?.errorCode === 'outside-campus'
                        ? `Outside Campus (${formatDistanceReadable(gpsStatus.distanceMeters)} away)`
                        : 'Campus GPS Location Required'
                      : `Campus GPS Required (${config.campusName} · ${config.radiusMeters}m)`}
            </p>
            <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
              {gpsChecking
                ? 'Please allow Location access if prompted.'
                : principalOverrideActive
                  ? 'Leave and Return registration allowed remotely by Principal for emergency use.'
                  : gpsStatus?.message
                    ? `${gpsStatus.message}${
                        gpsStatus.accuracyMeters
                          ? ` (GPS accuracy ±${gpsStatus.accuracyMeters}m)`
                          : ''
                      }`
                    : `Must be within ${config.radiusMeters}m of ${config.campusName} to register Leave or Campus Return.`}
            </p>
          </div>
        </div>

        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={gpsChecking}
          onClick={onVerify}
          className="h-8 shrink-0 rounded-full px-3 text-[11px] font-semibold"
        >
          {gpsChecking ? (
            <Loader2 className="mr-1.5 size-3 animate-spin" aria-hidden="true" />
          ) : (
            <RefreshCw className="mr-1.5 size-3" aria-hidden="true" />
          )}
          {gpsStatus ? 'Re-check GPS' : 'Verify GPS'}
        </Button>
      </div>

      {allowPrincipalOverride && onTogglePrincipalOverride && (
        <label className="flex cursor-pointer items-center justify-between gap-2.5 border-t border-border/40 pt-2">
          <span className="text-[11px] font-medium text-foreground">
            Principal Emergency Override (allow Leave/Return from outside campus)
          </span>
          <input
            type="checkbox"
            checked={principalOverrideActive}
            onChange={(e) => onTogglePrincipalOverride(e.target.checked)}
            className="size-4 shrink-0 accent-[#0095F6]"
          />
        </label>
      )}
    </div>
  )
}

interface CampusGeofenceSettingsCardProps {
  principalName?: string
  className?: string
}

export function CampusGeofenceSettingsCard({
  principalName = 'Principal',
  className,
}: CampusGeofenceSettingsCardProps) {
  const [config, setConfig] = useState<CampusGeofenceConfig>(() => getCampusGeofenceConfig())
  const [enabled, setEnabled] = useState<boolean>(() => getCampusGeofenceConfig().enabled)
  const [radiusInput, setRadiusInput] = useState<string>(() =>
    String(getCampusGeofenceConfig().radiusMeters),
  )
  const [latInput, setLatInput] = useState<string>(() =>
    String(getCampusGeofenceConfig().latitude),
  )
  const [lngInput, setLngInput] = useState<string>(() =>
    String(getCampusGeofenceConfig().longitude),
  )
  const [mapsLinkInput, setMapsLinkInput] = useState<string>(() =>
    getCampusGeofenceConfig().mapsUrl,
  )
  const [detecting, setDetecting] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<CampusGpsVerificationResult | null>(null)
  const [toast, setToast] = useState<string | null>(null)

  useEffect(() => {
    const sync = () => {
      const latest = getCampusGeofenceConfig()
      setConfig(latest)
      setEnabled(latest.enabled)
      setRadiusInput(String(latest.radiusMeters))
      setLatInput(String(latest.latitude))
      setLngInput(String(latest.longitude))
      setMapsLinkInput(latest.mapsUrl)
    }
    window.addEventListener('ics-academy-config-updated', sync)
    return () => window.removeEventListener('ics-academy-config-updated', sync)
  }, [])

  function showToast(msg: string) {
    setToast(msg)
    window.setTimeout(() => setToast(null), 4500)
  }

  function handleApplyMapsInput(raw: string) {
    setMapsLinkInput(raw)
    const parsed = parseLatLngFromTextOrUrl(raw)
    if (parsed) {
      setLatInput(String(parsed.latitude))
      setLngInput(String(parsed.longitude))
    }
  }

  function handleSaveSettings() {
    const lat = Number.parseFloat(latInput)
    const lng = Number.parseFloat(lngInput)
    const radius = Number.parseInt(radiusInput, 10)
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      showToast('Please enter valid Latitude and Longitude values.')
      return
    }
    if (!Number.isFinite(radius) || radius < 20 || radius > 5000) {
      showToast('Allowed radius must be between 20m and 5000m.')
      return
    }
    const saved = saveCampusGeofenceConfigByPrincipal(
      {
        enabled,
        latitude: lat,
        longitude: lng,
        radiusMeters: radius,
        mapsUrl: mapsLinkInput.trim() || DEFAULT_CAMPUS_GEOFENCE.mapsUrl,
      },
      principalName,
    )
    setConfig(saved)
    showToast(
      `Saved! Campus GPS ${saved.enabled ? `enabled (${saved.radiusMeters}m radius)` : 'paused'} across all devices.`,
    )
  }

  function handleUseCurrentGpsAsCampus() {
    if (typeof window === 'undefined' || !('geolocation' in navigator)) {
      showToast('GPS location is not available on this browser.')
      return
    }
    setDetecting(true)
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setDetecting(false)
        const lat = Number(pos.coords.latitude.toFixed(7))
        const lng = Number(pos.coords.longitude.toFixed(7))
        setLatInput(String(lat))
        setLngInput(String(lng))
        showToast(
          `Captured current GPS (${lat}, ${lng} · accuracy ±${Math.round(pos.coords.accuracy)}m). Tap Save to apply.`,
        )
      },
      () => {
        setDetecting(false)
        showToast('Unable to read current GPS. Please allow Location access and retry.')
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 },
    )
  }

  async function handleTestMyDistance() {
    setTesting(true)
    const lat = Number.parseFloat(latInput)
    const lng = Number.parseFloat(lngInput)
    const radius = Number.parseInt(radiusInput, 10)
    const result = await verifyCampusGpsLocation({
      ...config,
      enabled: true,
      latitude: Number.isFinite(lat) ? lat : config.latitude,
      longitude: Number.isFinite(lng) ? lng : config.longitude,
      radiusMeters: Number.isFinite(radius) && radius >= 20 ? radius : config.radiusMeters,
    })
    setTestResult(result)
    setTesting(false)
  }

  const RADIUS_PRESETS = [100, 150, 200, 300]

  return (
    <div
      className={cn(
        'flex flex-col gap-4 rounded-2xl border border-border/60 bg-card p-4 sm:p-5',
        className,
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#0095F6]/15 px-2.5 py-0.5 text-[10px] font-bold tracking-wider text-[#0077CC] uppercase dark:text-[#0095F6]">
              <MapPin className="size-3" aria-hidden="true" />
              Campus GPS Geofence
            </span>
            <span
              className={cn(
                'rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase',
                enabled
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                  : 'bg-muted text-muted-foreground',
              )}
            >
              {enabled ? `Active · ${config.radiusMeters}m` : 'Paused'}
            </span>
          </div>
          <h3 className="mt-1.5 font-display text-base font-bold text-foreground">
            ICS Academy Manhappatta Location Lock
          </h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Students and Usthads must be inside the campus radius to register Leave or Campus
            Return. Only the Principal has an Emergency Remote Override.
          </p>
        </div>

        <a
          href={config.mapsUrl || DEFAULT_CAMPUS_GEOFENCE.mapsUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-muted/70 px-3 text-xs font-semibold text-foreground hover:bg-muted"
        >
          <Navigation className="size-3.5 text-[#0095F6]" aria-hidden="true" />
          Open Map
          <ExternalLink className="size-3 text-muted-foreground" aria-hidden="true" />
        </a>
      </div>

      {/* Enable / Pause Toggle */}
      <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl bg-muted/45 px-3.5 py-2.5">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-foreground">
            Require Campus GPS for Leave &amp; Return
          </p>
          <p className="text-[11px] text-muted-foreground">
            Synced live to all student and Usthad devices.
          </p>
        </div>
        <input
          type="checkbox"
          checked={enabled}
          onChange={(e) => setEnabled(e.target.checked)}
          className="size-4 shrink-0 accent-[#0095F6]"
        />
      </label>

      {/* Allowed Radius Controls */}
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label htmlFor="campus-geofence-radius" className="text-xs font-semibold">
            Allowed Campus Radius (meters)
          </Label>
          <div className="flex flex-wrap items-center gap-1.5">
            {RADIUS_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setRadiusInput(String(preset))}
                className={cn(
                  'rounded-full px-2.5 py-1 text-[11px] font-semibold tabular-nums transition-colors',
                  Number(radiusInput) === preset
                    ? 'bg-[#0095F6] text-white'
                    : 'bg-muted/70 text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                {preset}m
              </button>
            ))}
          </div>
        </div>
        <Input
          id="campus-geofence-radius"
          type="number"
          min={20}
          max={5000}
          step={10}
          value={radiusInput}
          onChange={(e) => setRadiusInput(e.target.value)}
          className="h-10 rounded-xl text-xs font-semibold tabular-nums"
        />
        <p className="text-[11px] text-muted-foreground">
          Recommended: 150m–200m to account for indoor classroom/hostel GPS drift (30–80m).
        </p>
      </div>

      {/* Coordinates & Maps Link */}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="campus-geofence-lat" className="text-xs font-semibold">
            Campus Latitude
          </Label>
          <Input
            id="campus-geofence-lat"
            type="text"
            value={latInput}
            onChange={(e) => setLatInput(e.target.value)}
            className="h-10 rounded-xl font-mono text-xs tabular-nums"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="campus-geofence-lng" className="text-xs font-semibold">
            Campus Longitude
          </Label>
          <Input
            id="campus-geofence-lng"
            type="text"
            value={lngInput}
            onChange={(e) => setLngInput(e.target.value)}
            className="h-10 rounded-xl font-mono text-xs tabular-nums"
          />
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="campus-geofence-maps" className="text-xs font-semibold">
          Google Maps Link or Coordinates (optional paste to auto-fill)
        </Label>
        <Input
          id="campus-geofence-maps"
          type="text"
          value={mapsLinkInput}
          onChange={(e) => handleApplyMapsInput(e.target.value)}
          placeholder="Paste coordinates (e.g. 11.1576933, 76.1495702) or Maps URL"
          className="h-10 rounded-xl text-xs"
        />
      </div>

      {testResult && (
        <div
          className={cn(
            'rounded-xl px-3 py-2 text-xs font-medium',
            testResult.insideCampus
              ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
              : 'bg-amber-500/12 text-amber-800 dark:text-amber-300',
          )}
        >
          {testResult.message}
          {testResult.accuracyMeters ? ` (GPS accuracy ±${testResult.accuracyMeters}m)` : ''}
        </div>
      )}

      {toast && (
        <div
          role="status"
          className="rounded-xl bg-[#0095F6]/12 px-3 py-2 text-xs font-semibold text-[#0077CC] dark:text-[#0095F6]"
        >
          {toast}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          onClick={handleSaveSettings}
          className="h-9 rounded-full bg-[#0095F6] px-4 text-xs font-semibold text-white hover:bg-[#0077CC]"
        >
          Save Campus Location Settings
        </Button>

        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={detecting}
          onClick={handleUseCurrentGpsAsCampus}
          className="h-9 rounded-full px-3.5 text-xs font-semibold"
        >
          {detecting ? (
            <Loader2 className="mr-1.5 size-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Crosshair className="mr-1.5 size-3.5" aria-hidden="true" />
          )}
          Set Current GPS
        </Button>

        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={testing}
          onClick={() => void handleTestMyDistance()}
          className="h-9 rounded-full px-3.5 text-xs font-semibold"
        >
          {testing ? (
            <Loader2 className="mr-1.5 size-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <MapPin className="mr-1.5 size-3.5" aria-hidden="true" />
          )}
          Test My Distance
        </Button>
      </div>
    </div>
  )
}
