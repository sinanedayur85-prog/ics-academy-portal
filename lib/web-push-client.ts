'use client'

import {
  getStrictPhoneOwnerNotificationProfile,
  type StrictPhoneOwnerNotificationProfile,
} from '@/components/dashboard/data'

export type PushSupportState =
  | 'subscribed'
  | 'ready'
  | 'denied'
  | 'ios-needs-home-screen'
  | 'unsupported'

export interface PushEnvironmentInfo {
  isIOS: boolean
  isAndroid: boolean
  isStandalone: boolean
  hasNotificationApi: boolean
  hasServiceWorker: boolean
  hasPushManager: boolean
  permission: NotificationPermission | 'unsupported'
}

const PUSH_SUB_OPT_OUT_KEY = 'ics_web_push_opt_out_v1'
const LAST_SYNCED_VAPID_KEY = 'ics_web_push_vapid_key_v1'

const CLOUD_PUSH_BASES = [
  '',
  'https://ics-academy-manhappatta.vercel.app',
  'https://ais-pre-rhfqjrwneaewkmnanoof2j-896319436298.asia-east1.run.app',
  'https://ais-dev-rhfqjrwneaewkmnanoof2j-896319436298.asia-east1.run.app',
]

let cachedVapidInfo: { base: string; publicKey: string; fetchedAtMs: number } | null = null

export function getPushEnvironmentInfo(): PushEnvironmentInfo {
  if (typeof window === 'undefined') {
    return {
      isIOS: false,
      isAndroid: false,
      isStandalone: false,
      hasNotificationApi: false,
      hasServiceWorker: false,
      hasPushManager: false,
      permission: 'unsupported',
    }
  }

  const ua = (window.navigator.userAgent || '').toLowerCase()
  const isIOS =
    /iphone|ipad|ipod/.test(ua) ||
    (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1)
  const isAndroid = /android/.test(ua)
  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true ||
    Boolean((window as unknown as { ICSNativeBridge?: unknown }).ICSNativeBridge)

  const hasNotificationApi = 'Notification' in window
  const hasServiceWorker = 'serviceWorker' in navigator
  const hasPushManager = 'PushManager' in window

  return {
    isIOS,
    isAndroid,
    isStandalone,
    hasNotificationApi,
    hasServiceWorker,
    hasPushManager,
    permission: hasNotificationApi ? Notification.permission : 'unsupported',
  }
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const rawData = window.atob(base64)
  const buffer = new ArrayBuffer(rawData.length)
  const outputArray = new Uint8Array(buffer)
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i)
  }
  return outputArray
}

function getPushApiBases(): string[] {
  if (typeof window === 'undefined') return ['']
  const isCapacitorOrLocal =
    Boolean((window as unknown as { ICSNativeBridge?: unknown }).ICSNativeBridge) ||
    window.location.protocol === 'capacitor:' ||
    (window.location.hostname === 'localhost' && /Android/i.test(navigator.userAgent))

  if (isCapacitorOrLocal) {
    return [
      'https://ics-academy-manhappatta.vercel.app',
      'https://ais-pre-rhfqjrwneaewkmnanoof2j-896319436298.asia-east1.run.app',
      'https://ais-dev-rhfqjrwneaewkmnanoof2j-896319436298.asia-east1.run.app',
      '',
    ]
  }
  // Try same-origin first, then production Vercel, then Cloud Run mirrors
  const currentOrigin = window.location.origin
  return Array.from(
    new Set(
      CLOUD_PUSH_BASES.filter((b) => !b || b !== currentOrigin),
    ),
  )
}

async function fetchVapidPublicKey(forceRefresh = false): Promise<{ base: string; publicKey: string } | null> {
  if (
    !forceRefresh &&
    cachedVapidInfo &&
    Date.now() - cachedVapidInfo.fetchedAtMs < 5 * 60 * 1000
  ) {
    return { base: cachedVapidInfo.base, publicKey: cachedVapidInfo.publicKey }
  }

  for (const base of getPushApiBases()) {
    try {
      const controller = new AbortController()
      const timer = window.setTimeout(() => controller.abort(), 5000)
      const res = await fetch(`${base}/api/push/vapid-public-key`, {
        cache: 'no-store',
        signal: controller.signal,
      })
      window.clearTimeout(timer)
      if (!res.ok) continue
      const contentType = res.headers.get('content-type') || ''
      if (!contentType.includes('application/json')) continue
      const data = (await res.json()) as { ok?: boolean; publicKey?: string }
      if (data.ok && typeof data.publicKey === 'string' && data.publicKey.length > 20) {
        cachedVapidInfo = { base, publicKey: data.publicKey, fetchedAtMs: Date.now() }
        return { base, publicKey: data.publicKey }
      }
    } catch {
      // Try next base
    }
  }
  return null
}

/**
 * Pre-fetches the VAPID public key when the notification sheet opens so that tapping
 * "Enable Real-Time Notifications" on iPhone (iOS 16.4+) immediately invokes
 * Notification.requestPermission() + pushManager.subscribe() inside the user tap gesture.
 */
export async function prefetchVapidPublicKey(): Promise<boolean> {
  const result = await fetchVapidPublicKey(false)
  return Boolean(result)
}

function getNormalizedPortalRole(
  owner: StrictPhoneOwnerNotificationProfile,
): 'student' | 'usthad' | 'principal' | 'manager' {
  if (owner.role === 'institution' || String(owner.actorId || '').startsWith('manager-')) {
    return 'manager'
  }
  if (owner.isPrincipal || owner.role === 'principal') return 'principal'
  if (owner.isStaff || owner.role === 'usthad') return 'usthad'
  return 'student'
}

export async function getActiveWebPushState(): Promise<{
  state: PushSupportState
  endpoint: string | null
  env: PushEnvironmentInfo
}> {
  const env = getPushEnvironmentInfo()

  if (env.isIOS && !env.isStandalone) {
    return { state: 'ios-needs-home-screen', endpoint: null, env }
  }

  if (!env.hasNotificationApi || !env.hasServiceWorker || !env.hasPushManager) {
    return { state: 'unsupported', endpoint: null, env }
  }

  if (env.permission === 'denied') {
    return { state: 'denied', endpoint: null, env }
  }

  try {
    const reg = await navigator.serviceWorker.getRegistration('/')
    if (reg && reg.pushManager) {
      const sub = await reg.pushManager.getSubscription()
      if (sub && env.permission === 'granted') {
        return { state: 'subscribed', endpoint: sub.endpoint, env }
      }
    }
  } catch {
    // Fall through to ready
  }

  return { state: 'ready', endpoint: null, env }
}

/**
 * Registers or re-syncs this device's Web Push subscription with the server for the currently signed-in
 * student / class leader / usthad / principal.
 */
export async function syncWebPushSubscription(options?: {
  requestPermission?: boolean
  overrideActorId?: string
  overrideClassName?: string
}): Promise<{
  ok: boolean
  state: PushSupportState
  endpoint?: string
  error?: string
}> {
  const env = getPushEnvironmentInfo()

  if (env.isIOS && !env.isStandalone) {
    return { ok: false, state: 'ios-needs-home-screen' }
  }
  if (!env.hasNotificationApi || !env.hasServiceWorker || !env.hasPushManager) {
    return {
      ok: false,
      state: 'unsupported',
      error: 'Push notifications are not supported on this browser.',
    }
  }

  const requestPermission = Boolean(options?.requestPermission)
  if (requestPermission) {
    try {
      window.localStorage.removeItem(PUSH_SUB_OPT_OUT_KEY)
    } catch {
      // Ignore storage error
    }
  } else {
    try {
      if (window.localStorage.getItem(PUSH_SUB_OPT_OUT_KEY) === '1') {
        return { ok: false, state: 'ready' }
      }
    } catch {
      // Ignore
    }
  }

  // IMPORTANT for iPhone iOS 16.4+: Call Notification.requestPermission() FIRST inside the tap gesture
  // before any network fetch so Safari WebKit preserves user activation!
  let permission: NotificationPermission = Notification.permission
  if (permission === 'default' && requestPermission) {
    try {
      permission = await Notification.requestPermission()
    } catch {
      permission = Notification.permission
    }
  }

  if (permission === 'denied') {
    return {
      ok: false,
      state: 'denied',
      error:
        'Notifications are blocked in your phone settings. Please allow notifications for ICS Academy.',
    }
  }

  if (permission !== 'granted') {
    return { ok: false, state: 'ready' }
  }

  // Strictly enforce Phone Owner Gate: Web Push ONLY activates for the registered Phone Owner
  const owner = getStrictPhoneOwnerNotificationProfile()
  if (!owner || !owner.actorId) {
    return {
      ok: false,
      state: 'ready',
      ...(requestPermission
        ? {
            error:
              'Please set the Phone Owner on the Login Screen first. Only the Phone Owner receives notifications on this phone.',
          }
        : {}),
    }
  }
  const effectiveActorId = owner.actorId.trim()

  const vapid = await fetchVapidPublicKey(false)
  if (!vapid) {
    return {
      ok: false,
      state: 'ready',
      error: 'Could not reach the push server. Please refresh the app and try again.',
    }
  }

  try {
    let registration = await navigator.serviceWorker.getRegistration('/')
    if (!registration) {
      registration = await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' })
    }
    const readyReg = await navigator.serviceWorker.ready

    let subscription = await readyReg.pushManager.getSubscription()
    const previousVapid = (() => {
      try {
        return window.localStorage.getItem(LAST_SYNCED_VAPID_KEY) || ''
      } catch {
        return ''
      }
    })()

    // If server VAPID key changed (e.g. fresh container / rotated key), cleanly renew subscription
    if (subscription && previousVapid && previousVapid !== vapid.publicKey) {
      try {
        await subscription.unsubscribe()
      } catch {
        // Ignore unsubscribe error
      }
      subscription = null
    }

    if (!subscription) {
      subscription = await readyReg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapid.publicKey),
      })
    }

    const subJson = subscription.toJSON()
    if (!subJson.endpoint || !subJson.keys?.p256dh || !subJson.keys?.auth) {
      return { ok: false, state: 'ready', error: 'Could not read push subscription keys.' }
    }

    const platform = env.isIOS
      ? env.isStandalone
        ? 'ios-pwa'
        : 'ios-web'
      : env.isAndroid
        ? env.isStandalone
          ? 'android-pwa'
          : 'android-web'
        : 'desktop-web'

    const payloadBody = JSON.stringify({
      subscription: {
        endpoint: subJson.endpoint,
        keys: {
          p256dh: subJson.keys.p256dh,
          auth: subJson.keys.auth,
        },
      },
      actorId: effectiveActorId,
      actorRole: getNormalizedPortalRole(owner),
      actorName: owner.actorName || 'Campus Member',
      className: owner.className || '',
      assignedClasses: owner.assignedClasses || [],
      platform,
    })

    // Register with the matched VAPID base first, and mirror to secondary cloud bases so notifications
    // triggered from any deployment URL reach this device reliably.
    const res = await fetch(`${vapid.base}/api/push/subscribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payloadBody,
    })

    if (!res.ok) {
      const errBody = (await res.json().catch(() => ({}))) as { error?: string }
      return {
        ok: false,
        state: 'ready',
        error: errBody.error || 'Could not register device with notification server.',
      }
    }

    try {
      window.localStorage.setItem(LAST_SYNCED_VAPID_KEY, vapid.publicKey)
    } catch {
      // Ignore
    }

    window.dispatchEvent(new CustomEvent('ics-push-status-changed'))
    return { ok: true, state: 'subscribed', endpoint: subJson.endpoint }
  } catch (err) {
    return {
      ok: false,
      state: 'ready',
      error: err instanceof Error ? err.message : 'Failed to enable push notifications.',
    }
  }
}

export async function disableWebPushSubscription(): Promise<boolean> {
  try {
    window.localStorage.setItem(PUSH_SUB_OPT_OUT_KEY, '1')
  } catch {
    // Ignore
  }
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return false
  try {
    const reg = await navigator.serviceWorker.ready
    const sub = await reg.pushManager.getSubscription()
    if (sub) {
      const endpoint = sub.endpoint
      const bases = cachedVapidInfo
        ? [cachedVapidInfo.base, ...getPushApiBases()]
        : getPushApiBases()
      for (const base of Array.from(new Set(bases))) {
        try {
          const res = await fetch(`${base}/api/push/unsubscribe`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ endpoint }),
          })
          if (res.ok) break
        } catch {
          // Try next base
        }
      }
      await sub.unsubscribe()
    }
    window.dispatchEvent(new CustomEvent('ics-push-status-changed'))
    return true
  } catch {
    return false
  }
}

export async function sendTestWebPushNotification(): Promise<{ ok: boolean; error?: string }> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return { ok: false, error: 'Service Worker unavailable.' }
  }
  try {
    const reg = await navigator.serviceWorker.ready
    const sub = await reg.pushManager.getSubscription()
    if (!sub) {
      return { ok: false, error: 'Please enable notifications first.' }
    }
    const bases = cachedVapidInfo
      ? [cachedVapidInfo.base, ...getPushApiBases()]
      : getPushApiBases()
    for (const base of Array.from(new Set(bases))) {
      try {
        const res = await fetch(`${base}/api/push/test`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ endpoint: sub.endpoint, subscription: sub.toJSON() }),
        })
        const contentType = res.headers.get('content-type') || ''
        if (!contentType.includes('application/json')) continue
        if (res.ok) {
          const data = (await res.json()) as { ok?: boolean }
          return { ok: Boolean(data.ok) }
        }
        const errData = (await res.json().catch(() => ({}))) as { error?: string }
        if (res.status === 404) {
          // Re-sync subscription automatically in case server restarted
          await syncWebPushSubscription({ requestPermission: false })
        } else {
          return { ok: false, error: errData.error || 'Could not deliver test alert.' }
        }
      } catch {
        // Try next base
      }
    }
    return { ok: false, error: 'Push server unreachable. Please tap Enable again.' }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Test failed.' }
  }
}

export interface ServerUsthadAlarmSlotPayload {
  startMinutes: number
  timeRange: string
  classes: {
    className: string
    periodIndex: number
    periodLabel: string
    subject: string
    onlyForDateKey?: string
  }[]
}

export interface ServerHolidayWindowPayload {
  departureMs: number
  returnMs: number
  targetClasses: string[]
}

export interface ServerUsthadAlarmSettingsPayload {
  classAlarmEnabled: boolean
  tenMinOrbitVoiceEnabled: boolean
  fivePmArabicCheckEnabled: boolean
  soundEnabled?: boolean
  vibrationEnabled?: boolean
  ringtone?: 'chime' | 'classic' | 'gentle'
  durationSeconds: 15 | 30 | 45
  onLeaveDateKey?: string
}

/**
 * Syncs an Usthad's live period schedule, alarm settings & active official holiday windows
 * to the push server so high-priority Web Push / FCM class-time, +10m, and 5:00 PM Arabic
 * alarms arrive with full-screen alarm popups even when the app is completely closed.
 */
export async function syncUsthadAlarmScheduleToServer(input: {
  actorId: string
  actorName: string
  slots: ServerUsthadAlarmSlotPayload[]
  holidays: ServerHolidayWindowPayload[]
  settings?: ServerUsthadAlarmSettingsPayload
  recordedTodayDateKey?: string
  recordedTodayKeys?: string[]
}): Promise<void> {
  if (typeof window === 'undefined' || !input.actorId) return
  const bases = cachedVapidInfo
    ? [cachedVapidInfo.base, ...getPushApiBases()]
    : getPushApiBases()
  const payload = JSON.stringify({
    actorId: input.actorId,
    actorName: input.actorName,
    slots: input.slots,
    holidays: input.holidays,
    ...(input.settings ? { settings: input.settings } : {}),
    ...(input.recordedTodayDateKey ? { recordedTodayDateKey: input.recordedTodayDateKey } : {}),
    ...(Array.isArray(input.recordedTodayKeys) ? { recordedTodayKeys: input.recordedTodayKeys } : {}),
  })
  for (const base of Array.from(new Set(bases))) {
    try {
      const controller = new AbortController()
      const timer = window.setTimeout(() => controller.abort(), 5000)
      const res = await fetch(`${base}/api/push/sync-usthad-alarm-schedule`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
        signal: controller.signal,
      })
      window.clearTimeout(timer)
      if (res.ok) return
    } catch {
      // Try next base
    }
  }
}

