'use client';

export interface ICSNativeBridgeInterface {
  saveAndOpenFile?: (
    base64Data: string,
    fileName: string,
    mimeType: string,
    action: 'download' | 'print' | 'share'
  ) => void;
  printCurrentPage?: (jobName: string) => void;
  setStatusBarTheme?: (isDark: boolean) => void;
  downloadAndInstallApk?: (apkUrl: string) => void;
  clearWebCacheAndReload?: () => void;
  showNotification?: (title: string, message: string) => void;
  showNotificationWithHref?: (title: string, message: string, href: string) => void;
  showNotificationWithHrefAndTime?: (
    title: string,
    message: string,
    href: string,
    eventTimestampMs: number
  ) => void;
  showChatNotification?: (
    title: string,
    message: string,
    href: string,
    senderId: string,
    senderAvatarUrl: string
  ) => void;
  showChatNotificationWithTime?: (
    title: string,
    message: string,
    href: string,
    senderId: string,
    senderAvatarUrl: string,
    eventTimestampMs: number
  ) => void;
  clearNotifications?: () => void;
  peekPendingNotificationHref?: () => string;
  consumePendingNotificationHref?: () => string;
  syncNotificationIdentity?: (
    actorId: string,
    actorName: string,
    role: string,
    className: string,
    assignedClassesJson: string
  ) => void;
  canUseFullScreenIntent?: () => boolean;
  openFullScreenIntentSettings?: () => void;
  canDrawOverlays?: () => boolean;
  openOverlayPermissionSettings?: () => void;
  getAlarmPermissionStatus?: () => string;
  openExactAlarmSettings?: () => void;
  requestIgnoreBatteryOptimizations?: () => void;
  openNotificationSettings?: () => void;
  openAppInfoSettings?: () => void;
  scheduleClosedAppTestAlarm?: (
    delaySeconds: number,
    ringtone: string,
    soundEnabled: boolean,
    vibrationEnabled: boolean
  ) => boolean;
  scheduleClosedAppTestAlarmWithKind?: (
    delaySeconds: number,
    ringtone: string,
    soundEnabled: boolean,
    vibrationEnabled: boolean,
    alarmKind: string
  ) => boolean;
  scheduleUsthadAlarms?: (scheduleJson: string) => void;
  stopActiveAlarm?: () => void;
  previewNativeAlarmPopup?: (alarmJson: string) => void;
  getNativeDeliveredNotificationIdsJson?: () => string;
  getNativeFiredAlarmTagsJson?: () => string;
  markNativeNotificationSeen?: (notifId: string) => void;
}

declare global {
  interface Window {
    ICSNativeBridge?: ICSNativeBridgeInterface;
    Capacitor?: {
      isNativePlatform?: () => boolean;
    };
  }
}

export function isAndroidNativeApp(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.ICSNativeBridge || window.Capacitor?.isNativePlatform?.())
  );
}

export function canAndroidUseFullScreenCalls(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    if (typeof window.ICSNativeBridge?.canUseFullScreenIntent === 'function') {
      return Boolean(window.ICSNativeBridge.canUseFullScreenIntent());
    }
  } catch {
    // Older APKs without Android 14 check default to true
  }
  return true;
}

export function openAndroidFullScreenCallSettings(): void {
  if (typeof window === 'undefined') return;
  try {
    window.ICSNativeBridge?.openFullScreenIntentSettings?.();
  } catch {
    // Ignore on older APKs
  }
}

export function syncNativeAndroidNotificationIdentity(identity: {
  actorId: string;
  actorName: string;
  role: string;
  className: string;
  assignedClasses: string[];
}): void {
  if (typeof window === 'undefined') return;
  if (!identity.actorId) return;
  try {
    window.ICSNativeBridge?.syncNotificationIdentity?.(
      identity.actorId,
      identity.actorName || '',
      identity.role || 'student',
      identity.className || '',
      JSON.stringify(Array.isArray(identity.assignedClasses) ? identity.assignedClasses : []),
    );
  } catch {
    // Ignore on older APK builds without syncNotificationIdentity
  }
}

export function syncNativeAndroidUsthadAlarms(payload: unknown): void {
  if (typeof window === 'undefined') return;
  if (!payload || typeof payload !== 'object') return;
  try {
    if (typeof window.ICSNativeBridge?.scheduleUsthadAlarms === 'function') {
      window.ICSNativeBridge.scheduleUsthadAlarms(JSON.stringify(payload));
    }
  } catch {
    // Ignore on older APK builds without native AlarmManager scheduler
  }
}

export function stopNativeAndroidActiveAlarm(): void {
  if (typeof window === 'undefined') return;
  try {
    if (typeof window.ICSNativeBridge?.stopActiveAlarm === 'function') {
      window.ICSNativeBridge.stopActiveAlarm();
    }
  } catch {
    // Ignore on older APK builds without stopActiveAlarm
  }
}

export function previewNativeAndroidAlarmPopup(payload: {
  alarmKind: 'class-start' | 'five-pm-arabic' | 'ten-min-reminder';
  title: string;
  body: string;
  usthadName?: string;
  classLabel: string;
  periodLabel: string;
  subject: string;
  timeRange: string;
  durationSeconds: number;
  ringtone: 'chime' | 'classic' | 'gentle';
  soundEnabled: boolean;
  vibrationEnabled: boolean;
}): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (typeof window.ICSNativeBridge?.previewNativeAlarmPopup === 'function') {
      window.ICSNativeBridge.previewNativeAlarmPopup(JSON.stringify(payload));
      return true;
    }
  } catch {
    // Fall back to web preview on older APKs
  }
  return false;
}

export function getNativeAndroidDeliveredNotificationIds(): Set<string> {
  const result = new Set<string>();
  if (typeof window === 'undefined') return result;
  try {
    if (typeof window.ICSNativeBridge?.getNativeDeliveredNotificationIdsJson === 'function') {
      const raw = window.ICSNativeBridge.getNativeDeliveredNotificationIdsJson();
      const parsed = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (typeof item === 'string' && item.trim()) {
            result.add(item.trim());
          }
        }
      }
    }
  } catch {
    // Ignore on older APKs
  }
  return result;
}

export function getNativeAndroidFiredAlarmTags(): Set<string> {
  const result = new Set<string>();
  if (typeof window === 'undefined') return result;
  try {
    if (typeof window.ICSNativeBridge?.getNativeFiredAlarmTagsJson === 'function') {
      const raw = window.ICSNativeBridge.getNativeFiredAlarmTagsJson();
      const parsed = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (typeof item === 'string' && item.trim()) {
            result.add(item.trim());
          }
        }
      }
    }
  } catch {
    // Ignore on older APKs
  }
  return result;
}

export function markNativeAndroidNotificationSeen(notifId: string): void {
  if (typeof window === 'undefined' || !notifId || !notifId.trim()) return;
  try {
    window.ICSNativeBridge?.markNativeNotificationSeen?.(notifId.trim());
  } catch {
    // Ignore on older APKs
  }
}

export interface AndroidAlarmPermissionStatus {
  supported: boolean;
  notificationsEnabled: boolean;
  exactAlarmAllowed: boolean;
  fullScreenIntentAllowed: boolean;
  overlayAllowed: boolean;
  batteryOptimizationIgnored: boolean;
  androidSdk: number;
}

export function getNativeAndroidAlarmPermissionStatus(): AndroidAlarmPermissionStatus {
  const fallback: AndroidAlarmPermissionStatus = {
    supported: false,
    notificationsEnabled: true,
    exactAlarmAllowed: true,
    fullScreenIntentAllowed: canAndroidUseFullScreenCalls(),
    overlayAllowed: true,
    batteryOptimizationIgnored: true,
    androidSdk: 0,
  };
  if (typeof window === 'undefined') return fallback;
  try {
    if (typeof window.ICSNativeBridge?.getAlarmPermissionStatus === 'function') {
      const raw = window.ICSNativeBridge.getAlarmPermissionStatus();
      const parsed = raw ? JSON.parse(raw) : null;
      if (parsed && typeof parsed === 'object') {
        return {
          supported: true,
          notificationsEnabled: parsed.notificationsEnabled !== false,
          exactAlarmAllowed: parsed.exactAlarmAllowed !== false,
          fullScreenIntentAllowed: parsed.fullScreenIntentAllowed !== false,
          overlayAllowed: parsed.overlayAllowed !== false,
          batteryOptimizationIgnored: parsed.batteryOptimizationIgnored !== false,
          androidSdk: Number(parsed.androidSdk) || 0,
        };
      }
    }
  } catch {
    // Older APK without getAlarmPermissionStatus
  }
  return fallback;
}

export function openNativeOverlayPermissionSettings(): void {
  if (typeof window === 'undefined') return;
  try {
    if (typeof window.ICSNativeBridge?.openOverlayPermissionSettings === 'function') {
      window.ICSNativeBridge.openOverlayPermissionSettings();
      return;
    }
    window.ICSNativeBridge?.openAppInfoSettings?.();
  } catch {
    // Ignore on older APKs
  }
}

export function openNativeExactAlarmSettings(): void {
  if (typeof window === 'undefined') return;
  try {
    window.ICSNativeBridge?.openExactAlarmSettings?.();
  } catch {
    // Ignore on older APKs
  }
}

export function requestNativeBatteryOptimizationBypass(): void {
  if (typeof window === 'undefined') return;
  try {
    window.ICSNativeBridge?.requestIgnoreBatteryOptimizations?.();
  } catch {
    // Ignore on older APKs
  }
}

export function openNativeNotificationSettings(): void {
  if (typeof window === 'undefined') return;
  try {
    window.ICSNativeBridge?.openNotificationSettings?.();
  } catch {
    // Ignore on older APKs
  }
}

export function openNativeAppInfoSettings(): void {
  if (typeof window === 'undefined') return;
  try {
    window.ICSNativeBridge?.openAppInfoSettings?.();
  } catch {
    // Ignore on older APKs
  }
}

export function scheduleNativeClosedAppTestAlarm(
  delaySeconds: number,
  ringtone: 'chime' | 'classic' | 'gentle',
  soundEnabled: boolean,
  vibrationEnabled: boolean,
  alarmKind: 'class-start' | 'five-pm-arabic' | 'ten-min-reminder' = 'class-start',
): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (typeof window.ICSNativeBridge?.scheduleClosedAppTestAlarmWithKind === 'function') {
      return Boolean(
        window.ICSNativeBridge.scheduleClosedAppTestAlarmWithKind(
          delaySeconds,
          ringtone,
          soundEnabled,
          vibrationEnabled,
          alarmKind,
        ),
      );
    }
    if (typeof window.ICSNativeBridge?.scheduleClosedAppTestAlarm === 'function') {
      return Boolean(
        window.ICSNativeBridge.scheduleClosedAppTestAlarm(
          delaySeconds,
          ringtone,
          soundEnabled,
          vibrationEnabled,
        ),
      );
    }
  } catch {
    // Older APK without scheduleClosedAppTestAlarm
  }
  return false;
}

export interface ParsedNotificationTarget {
  href: string
  baseHash: string
  roomId?: string
  callId?: string
  callAction?: 'accept' | 'decline'
  targetClass?: string
  periodIndex?: number
  attendanceAction?: 'mark' | 'not_held'
  alarmPopup?: boolean
  alarmKind?: 'class-start' | 'ten-min-reminder' | 'five-pm-arabic'
}

export interface PendingClassAttendanceTarget {
  className: string
  periodIndex: number
  subject?: string
  timeRange?: string
  usthadStaffId?: string
  roleHint?: 'usthad' | 'principal'
  attendanceAction?: 'mark' | 'not_held'
  createdAtMs: number
}

const PENDING_NOTIF_HREF_KEY = 'ics_pending_notif_href_v1'
const PENDING_NOTIF_TS_KEY = 'ics_pending_notif_ts_v1'
const PENDING_NOTIF_ROOM_KEY = 'ics_pending_notif_room_v1'
const PENDING_CLASS_ATTENDANCE_KEY = 'ics_pending_class_attendance_v1'

export function setPendingClassAttendanceTarget(
  target: Omit<PendingClassAttendanceTarget, 'createdAtMs'>,
): void {
  if (typeof window === 'undefined' || !target.className || !target.periodIndex) return
  try {
    const payload: PendingClassAttendanceTarget = {
      ...target,
      createdAtMs: Date.now(),
    }
    window.sessionStorage.setItem(PENDING_CLASS_ATTENDANCE_KEY, JSON.stringify(payload))
  } catch {
    // Ignore storage issues
  }
}

export function peekPendingClassAttendanceTarget(): PendingClassAttendanceTarget | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.sessionStorage.getItem(PENDING_CLASS_ATTENDANCE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as PendingClassAttendanceTarget
    if (
      parsed &&
      typeof parsed.className === 'string' &&
      parsed.className.trim() &&
      typeof parsed.periodIndex === 'number' &&
      parsed.periodIndex >= 1 &&
      Date.now() - (parsed.createdAtMs || 0) < 15 * 60 * 1000
    ) {
      return parsed
    }
    return null
  } catch {
    return null
  }
}

export function consumePendingClassAttendanceTarget(): PendingClassAttendanceTarget | null {
  const target = peekPendingClassAttendanceTarget()
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.removeItem(PENDING_CLASS_ATTENDANCE_KEY)
    } catch {
      // Ignore
    }
  }
  return target
}

export function clearPendingClassAttendanceTarget(): void {
  if (typeof window === 'undefined') return
  try {
    window.sessionStorage.removeItem(PENDING_CLASS_ATTENDANCE_KEY)
  } catch {
    // Ignore
  }
}

const VALID_NOTIFICATION_HASHES = new Set([
  'campus-chat',
  'notices',
  'usthad-notices',
  'attendance',
  'class-attendance',
  'usthad-attendance',
  'leave',
  'usthad-leave',
  'academic-hub',
  'timetable',
  'usthad-timetable',
  'digital-library',
  'library',
  'usthad-library',
  'usthad-kitabs',
  'university-portal',
  'gemini-chatbot',
  'class-roster',
])

export function parseNotificationHref(rawHref?: string | null): ParsedNotificationTarget | null {
  if (!rawHref || typeof rawHref !== 'string') return null
  let cleaned = rawHref.trim()
  if (!cleaned) return null
  if (cleaned.startsWith('/#')) cleaned = cleaned.slice(1)
  if (!cleaned.startsWith('#')) {
    const hashIdx = cleaned.indexOf('#')
    if (hashIdx >= 0) {
      cleaned = cleaned.slice(hashIdx)
    } else {
      cleaned = `#${cleaned}`
    }
  }
  const withoutHash = cleaned.slice(1)
  const qIdx = withoutHash.indexOf('?')
  const baseHash = (qIdx >= 0 ? withoutHash.slice(0, qIdx) : withoutHash).trim()
  if (!baseHash || !VALID_NOTIFICATION_HASHES.has(baseHash)) return null

  let roomId: string | undefined
  let callId: string | undefined
  let callAction: 'accept' | 'decline' | undefined
  let targetClass: string | undefined
  let periodIndex: number | undefined
  let attendanceAction: 'mark' | 'not_held' | undefined
  let alarmPopup: boolean | undefined
  let alarmKind: 'class-start' | 'ten-min-reminder' | 'five-pm-arabic' | undefined
  if (qIdx >= 0) {
    try {
      const params = new URLSearchParams(withoutHash.slice(qIdx + 1))
      const rawRoom = params.get('room')
      if (rawRoom && /^[a-zA-Z0-9_-]{3,160}$/.test(rawRoom.trim())) {
        roomId = rawRoom.trim()
      }
      const rawCallId = params.get('callId')
      if (rawCallId && /^[a-zA-Z0-9_-]{4,96}$/.test(rawCallId.trim())) {
        callId = rawCallId.trim()
      }
      const rawCallAction = params.get('callAction')
      if (rawCallAction === 'accept' || rawCallAction === 'decline') {
        callAction = rawCallAction
      }
      const rawClass = params.get('class')
      if (rawClass && /^[a-zA-Z0-9 _-]{1,32}$/.test(rawClass.trim())) {
        targetClass = rawClass.trim()
      }
      const rawPeriod = params.get('period')
      if (rawPeriod) {
        const parsedPeriod = Number.parseInt(rawPeriod, 10)
        if (Number.isFinite(parsedPeriod) && parsedPeriod >= 1 && parsedPeriod <= 16) {
          periodIndex = parsedPeriod
        }
      }
      const rawAction = params.get('action')
      if (rawAction === 'mark' || rawAction === 'not_held') {
        attendanceAction = rawAction
      }
      if (params.get('alarmPopup') === '1') {
        alarmPopup = true
      }
      const rawAlarmKind = params.get('alarmKind')
      if (
        rawAlarmKind === 'class-start' ||
        rawAlarmKind === 'ten-min-reminder' ||
        rawAlarmKind === 'five-pm-arabic'
      ) {
        alarmKind = rawAlarmKind
      }
    } catch {
      // Ignore malformed query string
    }
  }

  const queryParts: string[] = []
  if (roomId) queryParts.push(`room=${encodeURIComponent(roomId)}`)
  if (callId) queryParts.push(`callId=${encodeURIComponent(callId)}`)
  if (callAction) queryParts.push(`callAction=${encodeURIComponent(callAction)}`)
  if (targetClass) queryParts.push(`class=${encodeURIComponent(targetClass)}`)
  if (periodIndex) queryParts.push(`period=${encodeURIComponent(String(periodIndex))}`)
  if (attendanceAction) queryParts.push(`action=${encodeURIComponent(attendanceAction)}`)
  if (alarmPopup) queryParts.push('alarmPopup=1')
  if (alarmKind) queryParts.push(`alarmKind=${encodeURIComponent(alarmKind)}`)
  const normalizedHref = queryParts.length > 0 ? `#${baseHash}?${queryParts.join('&')}` : `#${baseHash}`

  return {
    href: normalizedHref,
    baseHash,
    roomId,
    callId,
    callAction,
    targetClass,
    periodIndex,
    attendanceAction,
    alarmPopup,
    alarmKind,
  }
}

export function peekPendingNotificationHref(): string | null {
  if (typeof window === 'undefined') return null
  try {
    const nativeHref = window.ICSNativeBridge?.peekPendingNotificationHref?.()
    const parsedNative = parseNotificationHref(nativeHref)
    if (parsedNative) return parsedNative.href
  } catch {
    // Ignore on older APKs
  }
  try {
    const saved = window.sessionStorage.getItem(PENDING_NOTIF_HREF_KEY)
    const savedTs = Number(window.sessionStorage.getItem(PENDING_NOTIF_TS_KEY) || '0')
    if (saved && Date.now() - savedTs < 60_000) {
      const parsedSaved = parseNotificationHref(saved)
      if (parsedSaved) return parsedSaved.href
    }
  } catch {
    // Ignore
  }
  const parsedHash = parseNotificationHref(window.location.hash)
  if (parsedHash) return parsedHash.href
  return null
}

export function consumePendingNotificationHref(): string | null {
  if (typeof window === 'undefined') return null
  try {
    const nativeHref = window.ICSNativeBridge?.consumePendingNotificationHref?.()
    const parsedNative = parseNotificationHref(nativeHref)
    if (parsedNative) return parsedNative.href
  } catch {
    // Ignore on older APKs
  }
  try {
    const saved = window.sessionStorage.getItem(PENDING_NOTIF_HREF_KEY)
    const savedTs = Number(window.sessionStorage.getItem(PENDING_NOTIF_TS_KEY) || '0')
    window.sessionStorage.removeItem(PENDING_NOTIF_HREF_KEY)
    window.sessionStorage.removeItem(PENDING_NOTIF_TS_KEY)
    if (saved && Date.now() - savedTs < 60_000) {
      const parsedSaved = parseNotificationHref(saved)
      if (parsedSaved) return parsedSaved.href
    }
  } catch {
    // Ignore
  }
  return null
}

export function peekPendingNotificationChatRoomId(): string | null {
  if (typeof window === 'undefined') return null
  const fromHash = parseNotificationHref(window.location.hash)
  if (fromHash?.baseHash === 'campus-chat' && fromHash.roomId) {
    return fromHash.roomId
  }
  try {
    const raw = window.sessionStorage.getItem(PENDING_NOTIF_ROOM_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as { roomId?: string; ts?: number }
      if (parsed?.roomId && Date.now() - (parsed.ts || 0) < 30_000) {
        return parsed.roomId
      }
    }
  } catch {
    // Ignore
  }
  return null
}

export function clearPendingNotificationChatRoomId(): void {
  if (typeof window === 'undefined') return
  try {
    window.sessionStorage.removeItem(PENDING_NOTIF_ROOM_KEY)
  } catch {
    // Ignore
  }
}

export function dispatchNotificationNavigation(rawHref?: string | null): boolean {
  if (typeof window === 'undefined') return false
  const parsed = parseNotificationHref(rawHref)
  if (!parsed) return false

  if (parsed.baseHash === 'usthad-attendance' && parsed.targetClass && parsed.periodIndex) {
    setPendingClassAttendanceTarget({
      className: parsed.targetClass,
      periodIndex: parsed.periodIndex,
      attendanceAction: parsed.attendanceAction,
    })
  }

  // If user is logged out and tapped a Class Attendance alarm link, prompt Usthad login pre-filled
  if (window.localStorage.getItem('isAuthenticated') !== 'true') {
    if (parsed.baseHash === 'usthad-attendance' && parsed.targetClass && parsed.periodIndex) {
      window.dispatchEvent(
        new CustomEvent('ics-open-usthad-login-for-attendance', {
          detail: {
            className: parsed.targetClass,
            periodIndex: parsed.periodIndex,
          },
        }),
      )
    }
    return false
  }

  try {
    window.sessionStorage.setItem(PENDING_NOTIF_HREF_KEY, parsed.href)
    window.sessionStorage.setItem(PENDING_NOTIF_TS_KEY, String(Date.now()))
    if (parsed.baseHash === 'campus-chat' && parsed.roomId) {
      window.sessionStorage.setItem(
        PENDING_NOTIF_ROOM_KEY,
        JSON.stringify({ roomId: parsed.roomId, ts: Date.now() }),
      )
    }
  } catch {
    // Ignore storage issues
  }

  try {
    if (window.location.hash !== parsed.href) {
      window.location.hash = parsed.href
    }
  } catch {
    // Ignore hash error
  }

  window.dispatchEvent(new CustomEvent('ics-notification-navigate', { detail: parsed }))
  clearGroupedPhoneNotifications()
  return true
}

export function isMobileDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
}

/**
 * Returns true ONLY when the portal is opened inside an installed mobile/tablet app
 * (Android APK, Capacitor native runtime, Android WebView, or installed standalone PWA on mobile/tablet).
 * Returns false on regular websites opened in a desktop or mobile browser.
 */
export function isInstalledApp(): boolean {
  if (typeof window === 'undefined') return false;
  if (Boolean(window.ICSNativeBridge)) return true;
  if (Boolean(window.Capacitor?.isNativePlatform?.())) return true;

  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const isAndroidWebView = /;\s*wv\)/i.test(ua) || (/Android/i.test(ua) && /Version\/[\d.]+/i.test(ua) && !/Chrome\/[\d.]+\s+Mobile\s+Safari/i.test(ua));
  if (isAndroidWebView) return true;

  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)').matches ||
    window.matchMedia?.('(display-mode: fullscreen)').matches ||
    (typeof navigator !== 'undefined' && (navigator as unknown as { standalone?: boolean }).standalone === true);

  if (isStandalone && isMobileDevice()) return true;

  // Capacitor Android local server uses https://localhost on an Android device
  if (window.location.hostname === 'localhost' && /Android/i.test(ua)) {
    return true;
  }

  return false;
}

const GROUPED_NOTIFICATION_TAG = 'ics-academy-grouped-updates';
const GROUPED_QUEUE_STORAGE_KEY = 'ics_grouped_phone_notifs_v1';

interface QueuedPhoneNotificationItem {
  title: string;
  message: string;
  href: string;
  timestamp: number;
}

function loadQueuedPhoneNotifications(): QueuedPhoneNotificationItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.sessionStorage.getItem(GROUPED_QUEUE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as QueuedPhoneNotificationItem[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveQueuedPhoneNotifications(items: QueuedPhoneNotificationItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(
      GROUPED_QUEUE_STORAGE_KEY,
      JSON.stringify(items.slice(-12))
    );
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Clears the grouped phone notification list when the user opens Messenger or taps the notification,
 * so the next future batch of messages starts fresh and plays the phone's default notification sound once.
 */
export function clearGroupedPhoneNotifications(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(GROUPED_QUEUE_STORAGE_KEY);
  } catch {
    // Ignore
  }

  try {
    window.ICSNativeBridge?.clearNotifications?.();
  } catch {
    // Ignore
  }

  try {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.ready
        .then((reg) => reg.getNotifications({ tag: GROUPED_NOTIFICATION_TAG }))
        .then((list) => {
          for (const n of list) {
            n.close();
          }
        })
        .catch(() => {});
    }
  } catch {
    // Ignore
  }
}

/**
 * Kept as a silent no-op so existing callers compile cleanly.
 * Custom in-app audio chimes are disabled per user preference; only the phone's
 * standard system notification sound is used on the first notification in a group.
 */
export function unlockNotificationAudio(): void {
  // No custom in-app sound
}

export function playWhatsAppStyleNotificationTone(): void {
  // No custom in-app sound
}

/**
 * Delivers notifications exclusively to the phone's system notification bar as a SINGLE grouped list.
 * - First notification in a batch: uses the phone's default system notification tone (`silent: false`, `onlyAlertOnce: true`).
 * - Subsequent notifications while unread items exist in the list: updates the same single notification card
 *   in-place with a consolidated multi-line list silently (`silent: true`, `renotify: false`).
 */
export function formatCompactRelativeAge(eventMs: number, nowMs = Date.now()): string {
  const diffMs = nowMs - eventMs;
  if (!Number.isFinite(diffMs) || diffMs < 60_000) return '';
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  return `${days}d`;
}

export function triggerSystemNotification(
  title: string,
  message: string,
  href = '#notices',
  meta?: {
    actorId?: string;
    actorAvatarUrl?: string;
    timestamp?: number;
  },
): void {
  if (typeof window === 'undefined') return;

  const cleanTitle = (title || 'ICS Academy')
    .replace(/^New\s+Message\s+from\s+/i, '')
    .trim() || 'ICS Academy';
  const cleanMessage = (message || '').trim();
  if (!cleanMessage && !cleanTitle) return;

  const safeHref = href || '#notices';
  const actorId = typeof meta?.actorId === 'string' ? meta.actorId.trim() : '';
  const rawAvatar = typeof meta?.actorAvatarUrl === 'string' ? meta.actorAvatarUrl.trim() : '';
  const nowMs = Date.now();
  const effectiveTimestamp =
    typeof meta?.timestamp === 'number' &&
    Number.isFinite(meta.timestamp) &&
    meta.timestamp > 1_500_000_000_000
      ? Math.min(Math.floor(meta.timestamp), nowMs)
      : nowMs;
  const safeAvatarUrl =
    rawAvatar &&
    rawAvatar.length <= 240 &&
    (rawAvatar.startsWith('/images/') ||
      rawAvatar.startsWith('/icons/') ||
      rawAvatar.startsWith('https://'))
      ? rawAvatar
      : '';

  const queue = loadQueuedPhoneNotifications();
  const isFirstInGroup = queue.length === 0;
  const nextQueue = [
    ...queue,
    {
      title: cleanTitle,
      message: cleanMessage,
      href: safeHref,
      timestamp: effectiveTimestamp,
    },
  ].slice(-10);
  saveQueuedPhoneNotifications(nextQueue);

  // 1. Native Android APK WhatsApp-style chat notification with real sender profile photo & real event time
  if (safeHref.startsWith('#campus-chat') && window.ICSNativeBridge?.showChatNotificationWithTime) {
    try {
      window.ICSNativeBridge.showChatNotificationWithTime(
        cleanTitle,
        cleanMessage,
        safeHref,
        actorId,
        safeAvatarUrl,
        effectiveTimestamp,
      );
      return;
    } catch {
      // Fallback below
    }
  }
  if (safeHref.startsWith('#campus-chat') && window.ICSNativeBridge?.showChatNotification) {
    try {
      window.ICSNativeBridge.showChatNotification(
        cleanTitle,
        cleanMessage,
        safeHref,
        actorId,
        safeAvatarUrl,
      );
      return;
    } catch {
      // Fallback below
    }
  }
  if (window.ICSNativeBridge?.showNotificationWithHrefAndTime) {
    try {
      window.ICSNativeBridge.showNotificationWithHrefAndTime(
        cleanTitle,
        cleanMessage,
        safeHref,
        effectiveTimestamp,
      );
      return;
    } catch {
      // Fallback below
    }
  }
  if (window.ICSNativeBridge?.showNotificationWithHref) {
    try {
      window.ICSNativeBridge.showNotificationWithHref(cleanTitle, cleanMessage, safeHref);
      return;
    } catch {
      // Fallback below
    }
  }
  if (window.ICSNativeBridge?.showNotification) {
    try {
      window.ICSNativeBridge.showNotification(cleanTitle, cleanMessage);
      return;
    } catch {
      // Fallback below
    }
  }

  // 2. Web Notification API / Service Worker notification (Android Chrome, iOS Home Screen PWA, Mobile Browser)
  if ('Notification' in window && Notification.permission === 'granted') {
    const latestQueueTimestamp = nextQueue.reduce(
      (maxTs, item) =>
        typeof item.timestamp === 'number' &&
        item.timestamp > 1_500_000_000_000 &&
        item.timestamp > maxTs
          ? Math.min(item.timestamp, nowMs)
          : maxTs,
      effectiveTimestamp,
    );

    const ua = navigator.userAgent || '';
    const isIosDevice =
      /iPad|iPhone|iPod/i.test(ua) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const titleAgeBadge = isIosDevice ? formatCompactRelativeAge(latestQueueTimestamp, nowMs) : '';

    const baseTitle =
      nextQueue.length === 1
        ? cleanTitle
        : `ICS Academy • ${nextQueue.length} New Updates`;
    const groupedTitle = titleAgeBadge ? `${baseTitle} · ${titleAgeBadge}` : baseTitle;

    const groupedBody =
      nextQueue.length === 1
        ? cleanMessage
        : nextQueue
            .map((item) => {
              const itemAge = isIosDevice ? formatCompactRelativeAge(item.timestamp, nowMs) : '';
              return itemAge
                ? `• ${item.title} (${itemAge}): ${item.message}`
                : `• ${item.title}: ${item.message}`;
            })
            .join('\n');

    const latestHref = nextQueue[nextQueue.length - 1]?.href || safeHref;
    const isDirectChat =
      safeHref.startsWith('#campus-chat') &&
      !safeHref.includes('batch_group__') &&
      !safeHref.includes('staff_group__') &&
      nextQueue.length === 1;

    const notifOptions: NotificationOptions & { renotify?: boolean; timestamp?: number } = {
      body: groupedBody,
      icon: isDirectChat && safeAvatarUrl ? safeAvatarUrl : '/icons/icon-192.png',
      badge: '/images/ics-mark-transparent.png',
      tag: GROUPED_NOTIFICATION_TAG,
      renotify: isFirstInGroup,
      silent: !isFirstInGroup,
      timestamp: latestQueueTimestamp,
      data: { href: latestHref, timestamp: latestQueueTimestamp },
    };

    try {
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.ready
          .then((reg) => {
            reg.showNotification(groupedTitle, notifOptions);
          })
          .catch(() => {
            try {
              new Notification(groupedTitle, notifOptions);
            } catch {
              // Ignore if blocked
            }
          });
      } else {
        new Notification(groupedTitle, notifOptions);
      }
    } catch {
      // Ignore if blocked
    }
  }
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = reader.result;
      if (typeof result === 'string') {
        const commaIdx = result.indexOf(',');
        resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
      } else {
        reject(new Error('Failed to convert Blob to Base64'));
      }
    };
    reader.onerror = () => reject(reader.error || new Error('FileReader error'));
    reader.readAsDataURL(blob);
  });
}

function triggerAnchorDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/**
 * Unified file download helper that works across:
 * 1. Android APK WebView (via window.ICSNativeBridge -> MediaStore.Downloads + FileProvider viewer)
 * 2. Mobile browsers / WebViews (via Web Share API file sheet + fallback anchor download)
 * 3. Desktop browsers (via standard <a download> click)
 */
export async function downloadBlobOnDevice(
  blob: Blob,
  fileName: string,
  mimeType = 'application/pdf'
): Promise<void> {
  const normalizedBlob = blob.type === mimeType ? blob : new Blob([blob], { type: mimeType });

  // 1. Native Android APK Bridge
  if (typeof window !== 'undefined' && window.ICSNativeBridge?.saveAndOpenFile) {
    try {
      const base64 = await blobToBase64(normalizedBlob);
      window.ICSNativeBridge.saveAndOpenFile(base64, fileName, mimeType, 'download');
      return;
    } catch (err) {
      console.error('Native APK bridge download failed, falling back:', err);
    }
  }

  // 2. Mobile Browser / WebView without native bridge
  if (isMobileDevice()) {
    try {
      const file = new File([normalizedBlob], fileName, { type: mimeType });
      if (typeof navigator !== 'undefined' && navigator.canShare && navigator.canShare({ files: [file] })) {
        // Also trigger anchor download first for mobile browsers that support direct download
        triggerAnchorDownload(normalizedBlob, fileName);
        try {
          await navigator.share({
            files: [file],
            title: fileName,
          });
        } catch (shareErr: unknown) {
          // Ignore AbortError when user closes share sheet after downloading
          if (shareErr instanceof Error && shareErr.name === 'AbortError') {
            return;
          }
        }
        return;
      }
    } catch {
      // Fallback to anchor download below
    }
  }

  // 3. Standard Desktop / Fallback Download
  triggerAnchorDownload(normalizedBlob, fileName);
}

/**
 * Unified PDF print helper that works across:
 * 1. Android APK WebView (via window.ICSNativeBridge -> Android PrintManager with exact PDF document)
 * 2. Mobile browsers (via Web Share API sheet which offers "Print" / "Save" on Android & iOS)
 * 3. Desktop browsers (via fallbackWindowPrint or window.print())
 */
export async function printPdfBlobOnDevice(
  blob: Blob,
  fileName: string,
  fallbackWindowPrint?: () => void
): Promise<void> {
  const pdfBlob = blob.type === 'application/pdf' ? blob : new Blob([blob], { type: 'application/pdf' });

  // 1. Native Android APK Bridge -> Native Android PrintManager
  if (typeof window !== 'undefined' && window.ICSNativeBridge?.saveAndOpenFile) {
    try {
      const base64 = await blobToBase64(pdfBlob);
      window.ICSNativeBridge.saveAndOpenFile(base64, fileName, 'application/pdf', 'print');
      return;
    } catch (err) {
      console.error('Native APK bridge print failed, falling back:', err);
    }
  }

  // 2. Mobile Browser / WebView without native bridge
  if (isMobileDevice()) {
    try {
      const file = new File([pdfBlob], fileName, { type: 'application/pdf' });
      if (typeof navigator !== 'undefined' && navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: fileName,
        });
        return;
      }
    } catch (shareErr: unknown) {
      if (shareErr instanceof Error && shareErr.name === 'AbortError') {
        return;
      }
    }
    // If Web Share isn't available on mobile, trigger download so user still gets the PDF
    triggerAnchorDownload(pdfBlob, fileName);
    return;
  }

  // 3. Desktop Browser -> window.print()
  if (fallbackWindowPrint) {
    fallbackWindowPrint();
  } else if (typeof window !== 'undefined') {
    window.print();
  }
}
