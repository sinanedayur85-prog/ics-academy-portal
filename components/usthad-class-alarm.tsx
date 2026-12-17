'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  AlarmClock,
  BellOff,
  Check,
  ClipboardCheck,
  Clock,
  ExternalLink,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Volume2,
  X,
} from 'lucide-react'
import {
  ACADEMY_ASSISTANT_MANAGER,
  ACADEMY_MANAGER,
  ACADEMY_PRINCIPAL,
  CLASS_USTHADS,
  CURRENT_SEMESTER,
  OFFICIAL_CLASS_USTHADS,
  USTHAD_LEAVE_RECORDS_UPDATED_EVENT,
  buildRecordedPeriodAlarmKey,
  getActiveAcademyClosure,
  getCanonicalUsthadId,
  getNoticeTargetClasses,
  getPrimaryDeviceOwnerIdentity,
  getUsthadActiveLeaveForDate,
  getUsthadEffectivePeriodsForDate,
  isPeriodAttendanceRecorded,
  loadCustomNotices,
  loadPeriodAttendanceSubmissions,
  parseOfficialHolidayWindow,
  parseTimetableStartMinutes,
  type ClassUsthad,
  type UsthadEffectivePeriodSlot,
} from '@/components/dashboard/data'
import {
  fetchTtsSpeechAudio,
  getLastOrbitTtsFailureReason,
} from '@/lib/ai-chat-client'
import { getBundledOrbitAlarmStaticUrl } from '@/lib/orbit-offline-cache'
import {
  dispatchNotificationNavigation,
  getNativeAndroidAlarmPermissionStatus,
  isAndroidNativeApp,
  openAndroidFullScreenCallSettings,
  openNativeAppInfoSettings,
  openNativeExactAlarmSettings,
  openNativeNotificationSettings,
  openNativeOverlayPermissionSettings,
  previewNativeAndroidAlarmPopup,
  requestNativeBatteryOptimizationBypass,
  scheduleNativeClosedAppTestAlarm,
  setPendingClassAttendanceTarget,
  stopNativeAndroidActiveAlarm,
  syncNativeAndroidUsthadAlarms,
  triggerSystemNotification,
  type AndroidAlarmPermissionStatus,
  type ParsedNotificationTarget,
} from '@/lib/mobile-pdf'
import {
  syncUsthadAlarmScheduleToServer,
  type ServerHolidayWindowPayload,
  type ServerUsthadAlarmSlotPayload,
} from '@/lib/web-push-client'
import { cn } from '@/lib/utils'

const DEFAULT_ALARM_DURATION_SECONDS = 30
const ALARM_FIRED_STORAGE_KEY = 'ics_usthad_alarm_fired_v1'
const ALARM_SETTINGS_STORAGE_KEY = 'ics_usthad_alarm_settings_v1'
export const USTHAD_ALARM_SETTINGS_EVENT = 'ics-usthad-alarm-settings-updated'
const ALARM_GRACE_WINDOW_SECONDS = 45
const TEN_MIN_VOICE_GRACE_SECONDS = 120

export type UsthadAlarmRingtone = 'chime' | 'classic' | 'gentle'

export interface UsthadAlarmSettings {
  classAlarmEnabled: boolean
  tenMinOrbitVoiceEnabled: boolean
  fivePmArabicCheckEnabled: boolean
  soundEnabled: boolean
  vibrationEnabled: boolean
  ringtone: UsthadAlarmRingtone
  durationSeconds: 15 | 30 | 45
}

export const DEFAULT_USTHAD_ALARM_SETTINGS: UsthadAlarmSettings = {
  classAlarmEnabled: true,
  tenMinOrbitVoiceEnabled: true,
  fivePmArabicCheckEnabled: true,
  soundEnabled: true,
  vibrationEnabled: true,
  ringtone: 'chime',
  durationSeconds: 30,
}

export function loadUsthadAlarmSettings(usthadId?: string): UsthadAlarmSettings {
  if (typeof window === 'undefined') return { ...DEFAULT_USTHAD_ALARM_SETTINGS }
  try {
    const raw = window.localStorage.getItem(ALARM_SETTINGS_STORAGE_KEY)
    if (!raw) return { ...DEFAULT_USTHAD_ALARM_SETTINGS }
    const parsed = JSON.parse(raw) as Record<string, Partial<UsthadAlarmSettings>>
    const key = usthadId ? getCanonicalUsthadId(usthadId) : '__default__'
    const saved = parsed[key] ?? parsed.__default__
    if (!saved || typeof saved !== 'object') return { ...DEFAULT_USTHAD_ALARM_SETTINGS }
    const dur =
      saved.durationSeconds === 15 || saved.durationSeconds === 45
        ? saved.durationSeconds
        : 30
    const tone: UsthadAlarmRingtone =
      saved.ringtone === 'classic' || saved.ringtone === 'gentle' ? saved.ringtone : 'chime'
    return {
      classAlarmEnabled:
        typeof saved.classAlarmEnabled === 'boolean' ? saved.classAlarmEnabled : true,
      tenMinOrbitVoiceEnabled:
        typeof saved.tenMinOrbitVoiceEnabled === 'boolean'
          ? saved.tenMinOrbitVoiceEnabled
          : true,
      fivePmArabicCheckEnabled:
        typeof saved.fivePmArabicCheckEnabled === 'boolean'
          ? saved.fivePmArabicCheckEnabled
          : true,
      soundEnabled: typeof saved.soundEnabled === 'boolean' ? saved.soundEnabled : true,
      vibrationEnabled:
        typeof saved.vibrationEnabled === 'boolean' ? saved.vibrationEnabled : true,
      ringtone: tone,
      durationSeconds: dur,
    }
  } catch {
    return { ...DEFAULT_USTHAD_ALARM_SETTINGS }
  }
}

export function saveUsthadAlarmSettings(
  usthadId: string,
  next: UsthadAlarmSettings,
): UsthadAlarmSettings {
  if (typeof window === 'undefined') return next
  try {
    const raw = window.localStorage.getItem(ALARM_SETTINGS_STORAGE_KEY)
    const parsed: Record<string, UsthadAlarmSettings> = raw ? JSON.parse(raw) : {}
    const key = getCanonicalUsthadId(usthadId)
    parsed[key] = next
    const owner = getPrimaryDeviceOwnerIdentity()
    if (owner?.actorId && (owner.role === 'usthad' || owner.role === 'principal')) {
      const ownerCanonical = getCanonicalUsthadId(owner.actorId)
      if (ownerCanonical) {
        parsed[ownerCanonical] = next
      }
    }
    parsed.__default__ = next
    window.localStorage.setItem(ALARM_SETTINGS_STORAGE_KEY, JSON.stringify(parsed))
    window.dispatchEvent(new CustomEvent(USTHAD_ALARM_SETTINGS_EVENT, { detail: { key, next } }))
  } catch {
    // Ignore storage quota errors
  }
  return next
}

interface ActiveClassAlarm {
  kind: 'class-start' | 'five-pm-arabic'
  slotKey: string
  usthadId: string
  usthadStaffId: string
  usthadName: string
  roleHint: 'usthad' | 'principal'
  startMinutes: number
  timeRange: string
  classes: UsthadEffectivePeriodSlot[]
  startedAtMs: number
  durationSeconds: number
}

interface ActiveTenMinArabicNotice {
  slotKey: string
  usthadId: string
  usthadStaffId: string
  usthadName: string
  roleHint: 'usthad' | 'principal'
  slot: UsthadEffectivePeriodSlot
  arabicMessage: string
  isSpeaking: boolean
}

function getLocalDateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function parseExactPeriodStartMinutes(timeRange: string): number {
  const raw = String(timeRange || '').trim()
  if (!raw) return 9999
  const direct = parseTimetableStartMinutes(raw)
  const parts = raw.split(/[–—-]|to/i).map((p) => p.trim())
  const startPart = parts[0] || ''
  const endPart = parts[1] || ''
  if (/(am|pm)/i.test(startPart)) {
    return direct
  }
  const startMatch = startPart.match(/^(\d{1,2}):(\d{2})/)
  if (!startMatch) return direct
  let hour = Number.parseInt(startMatch[1], 10)
  const minute = Number.parseInt(startMatch[2], 10) || 0
  const endMerMatch = endPart.match(/(am|pm)/i)
  const endMer = endMerMatch ? endMerMatch[1].toLowerCase() : ''
  if (endMer === 'pm' && hour >= 1 && hour <= 11) {
    const endHourMatch = endPart.match(/^(\d{1,2}):/)
    const endHour = endHourMatch ? Number.parseInt(endHourMatch[1], 10) : 0
    if (!(hour >= 10 && endHour === 12)) {
      hour += 12
    }
  } else if (endMer === 'am' && hour === 12) {
    hour = 0
  }
  return hour * 60 + minute
}

/**
 * Strictly resolves the Usthad eligible for alarms on THIS phone.
 * ONLY fires/schedules alarms when a Phone Owner is explicitly configured
 * AND that Phone Owner is an Usthad or Principal (never for non-owners or temporary logins).
 */
function resolveEligibleUsthadForCurrentDevice(): {
  usthad: ClassUsthad
  roleHint: 'usthad' | 'principal'
} | null {
  const owner = getPrimaryDeviceOwnerIdentity()
  if (!owner || !owner.actorId) return null
  if (owner.actorId === ACADEMY_MANAGER.id) return null
  const isAssistantMgrOwner =
    owner.role === 'institution' &&
    (owner.actorId === ACADEMY_ASSISTANT_MANAGER.id ||
      getCanonicalUsthadId(owner.actorId) === ACADEMY_ASSISTANT_MANAGER.usthadId)
  if (owner.role !== 'usthad' && owner.role !== 'principal' && !isAssistantMgrOwner) return null

  const canonicalId = isAssistantMgrOwner
    ? (ACADEMY_ASSISTANT_MANAGER.usthadId || 'usthad-08')
    : getCanonicalUsthadId(owner.actorId)
  const matched =
    OFFICIAL_CLASS_USTHADS.find((u) => getCanonicalUsthadId(u.id) === canonicalId) ??
    CLASS_USTHADS.find((u) => getCanonicalUsthadId(u.id) === canonicalId) ??
    (owner.isPrincipal || owner.role === 'principal'
      ? OFFICIAL_CLASS_USTHADS.find(
          (u) => getCanonicalUsthadId(u.id) === getCanonicalUsthadId(ACADEMY_PRINCIPAL.usthadId),
        )
      : undefined)

  if (!matched) return null
  return {
    usthad: matched,
    roleHint: owner.role === 'principal' ? 'principal' : 'usthad',
  }
}

function groupPeriodsByStartMinute(
  slots: UsthadEffectivePeriodSlot[],
): { startMinutes: number; timeRange: string; classes: UsthadEffectivePeriodSlot[] }[] {
  const byMinute = new Map<
    number,
    { startMinutes: number; timeRange: string; classes: UsthadEffectivePeriodSlot[] }
  >()
  for (const slot of slots) {
    const startMinutes = parseExactPeriodStartMinutes(slot.time)
    if (!Number.isFinite(startMinutes) || startMinutes < 0 || startMinutes >= 24 * 60) continue
    const existing = byMinute.get(startMinutes)
    if (existing) {
      const alreadyHasClass = existing.classes.some(
        (c) => c.className === slot.className && c.periodIndex === slot.periodIndex,
      )
      if (!alreadyHasClass) {
        existing.classes.push(slot)
      }
    } else {
      byMinute.set(startMinutes, {
        startMinutes,
        timeRange: slot.time,
        classes: [slot],
      })
    }
  }
  return Array.from(byMinute.values()).sort((a, b) => a.startMinutes - b.startMinutes)
}

function loadFiredKeysForDate(dateKey: string): Set<string> {
  if (typeof window === 'undefined') return new Set()
  try {
    const raw = window.localStorage.getItem(ALARM_FIRED_STORAGE_KEY)
    if (!raw) return new Set()
    const parsed = JSON.parse(raw) as { dateKey?: string; keys?: string[] }
    if (parsed?.dateKey === dateKey && Array.isArray(parsed.keys)) {
      return new Set(parsed.keys)
    }
    return new Set()
  } catch {
    return new Set()
  }
}

function markFiredKeyForDate(dateKey: string, slotKey: string): void {
  if (typeof window === 'undefined') return
  try {
    const keys = loadFiredKeysForDate(dateKey)
    keys.add(slotKey)
    window.localStorage.setItem(
      ALARM_FIRED_STORAGE_KEY,
      JSON.stringify({ dateKey, keys: Array.from(keys).slice(-60) }),
    )
  } catch {
    // Ignore storage quota errors
  }
}

// Shared unlocked Web Audio context for reliable mobile browser playback
let sharedAudioCtx: AudioContext | null = null

function getOrCreateAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return null
    if (!sharedAudioCtx) {
      sharedAudioCtx = new AudioCtx()
    }
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume().catch(() => {})
    }
    return sharedAudioCtx
  } catch {
    return null
  }
}

export function playSingleAcademyBellBurst(
  ctx: AudioContext,
  ringtone: UsthadAlarmRingtone = 'chime',
): void {
  try {
    const now = ctx.currentTime
    const notes =
      ringtone === 'classic'
        ? [
            { freq: 880, start: 0, dur: 0.22, gain: 0.28 },
            { freq: 1174.66, start: 0.24, dur: 0.22, gain: 0.28 },
            { freq: 880, start: 0.5, dur: 0.22, gain: 0.28 },
            { freq: 1174.66, start: 0.74, dur: 0.34, gain: 0.28 },
          ]
        : ringtone === 'gentle'
          ? [
              { freq: 523.25, start: 0, dur: 0.48, gain: 0.18 },
              { freq: 659.25, start: 0.32, dur: 0.55, gain: 0.18 },
            ]
          : [
              { freq: 1046.5, start: 0, dur: 0.34, gain: 0.24 },
              { freq: 1318.51, start: 0.22, dur: 0.36, gain: 0.24 },
              { freq: 1567.98, start: 0.44, dur: 0.52, gain: 0.26 },
            ]

    for (const note of notes) {
      const osc = ctx.createOscillator()
      const harmonic = ctx.createOscillator()
      const gainNode = ctx.createGain()
      const harmonicGain = ctx.createGain()

      osc.type = ringtone === 'classic' ? 'triangle' : 'sine'
      osc.frequency.setValueAtTime(note.freq, now + note.start)
      harmonic.type = 'triangle'
      harmonic.frequency.setValueAtTime(note.freq * 2, now + note.start)

      gainNode.gain.setValueAtTime(0.0001, now + note.start)
      gainNode.gain.exponentialRampToValueAtTime(note.gain, now + note.start + 0.025)
      gainNode.gain.exponentialRampToValueAtTime(0.0001, now + note.start + note.dur)

      harmonicGain.gain.setValueAtTime(0.0001, now + note.start)
      harmonicGain.gain.exponentialRampToValueAtTime(note.gain * 0.22, now + note.start + 0.02)
      harmonicGain.gain.exponentialRampToValueAtTime(0.0001, now + note.start + note.dur * 0.7)

      osc.connect(gainNode)
      harmonic.connect(harmonicGain)
      gainNode.connect(ctx.destination)
      harmonicGain.connect(ctx.destination)

      osc.start(now + note.start)
      osc.stop(now + note.start + note.dur + 0.03)
      harmonic.start(now + note.start)
      harmonic.stop(now + note.start + note.dur + 0.03)
    }
  } catch {
    // Ignore audio context errors
  }
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binaryString = window.atob(base64)
  const len = binaryString.length
  const bytes = new Uint8Array(len)
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binaryString.charCodeAt(i)
  }
  return bytes
}

const GENERIC_TEN_MIN_ARABIC_PHRASE =
  'يا مدرس، يرجى تسجيل حضور طلاب فصل هذه الحصة اليوم.'

function decodePcmWavManual(
  ctx: AudioContext,
  bytes: Uint8Array,
): AudioBuffer | null {
  try {
    if (bytes.length < 44) return null
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const isRiff =
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46
    if (!isRiff) return null

    const channels = view.getUint16(22, true) || 1
    const sampleRate = view.getUint32(24, true) || 24000
    const bitsPerSample = view.getUint16(34, true) || 16
    if (bitsPerSample !== 16) return null

    let dataOffset = 44
    let dataSize = bytes.length - 44
    for (let i = 12; i < bytes.length - 8; i += 1) {
      if (
        bytes[i] === 0x64 &&
        bytes[i + 1] === 0x61 &&
        bytes[i + 2] === 0x74 &&
        bytes[i + 3] === 0x61
      ) {
        dataSize = view.getUint32(i + 4, true)
        dataOffset = i + 8
        break
      }
    }

    const totalSamples = Math.floor(
      Math.min(dataSize, bytes.length - dataOffset) / (2 * channels),
    )
    if (totalSamples <= 0) return null

    const audioBuffer = ctx.createBuffer(channels, totalSamples, sampleRate)
    for (let ch = 0; ch < channels; ch += 1) {
      const channelData = audioBuffer.getChannelData(ch)
      for (let s = 0; s < totalSamples; s += 1) {
        const sampleIdx = dataOffset + (s * channels + ch) * 2
        if (sampleIdx + 1 < bytes.length) {
          channelData[s] = view.getInt16(sampleIdx, true) / 32768
        }
      }
    }
    return audioBuffer
  } catch {
    return null
  }
}

export function buildArabicTenMinAttendancePhrase(slot: Pick<UsthadEffectivePeriodSlot, 'subject' | 'className'>): string {
  const cleanSubject = String(slot.subject || '').trim()
  const label = cleanSubject || `الصف ${slot.className}`
  return `يا مدرس، يرجى تسجيل حضور طلاب فصل ${label} اليوم.`
}

async function speakArabicOrbitVoice(
  text: string,
  activeAudioRef: { current: HTMLAudioElement | null },
  activeSourceRef?: { current: AudioBufferSourceNode | null },
  onDone?: () => void,
): Promise<'orbit' | 'unavailable'> {
  if (typeof window === 'undefined') {
    onDone?.()
    return 'unavailable'
  }

  try {
    if (activeSourceRef?.current) {
      activeSourceRef.current.onended = null
      activeSourceRef.current.stop()
      activeSourceRef.current.disconnect()
      activeSourceRef.current = null
    }
    if (activeAudioRef.current) {
      activeAudioRef.current.pause()
      activeAudioRef.current = null
    }
  } catch {
    // Ignore pause/stop errors
  }

  try {
    let ttsData = await fetchTtsSpeechAudio({
      text,
      language: 'ar',
      voiceName: 'Orbit',
      staticUrl: getBundledOrbitAlarmStaticUrl(text),
    })
    if (!ttsData?.audioBase64) {
      // Offline / quota-busy failsafe: check bundled generic MP3, IndexedDB, and RTDB generic cache without burning Gemini quota
      ttsData = await fetchTtsSpeechAudio({
        text: GENERIC_TEN_MIN_ARABIC_PHRASE,
        language: 'ar',
        voiceName: 'Orbit',
        clipId: 'alarm:generic',
        staticUrl: '/audio/orbit/alarm/generic.mp3',
        skipServerGeneration: true,
      })
    }
    if (
      ttsData?.audioBase64 &&
      ttsData.voiceUsed &&
      ttsData.voiceUsed.toLowerCase() === 'orbit'
    ) {
      const bytes = base64ToUint8Array(ttsData.audioBase64)

      // Path A: Primary unlocked Web Audio API AudioContext playback (most reliable on iOS Safari & Android Chrome)
      try {
        const ctx = getOrCreateAudioContext()
        if (ctx) {
          if (ctx.state === 'suspended') {
            await ctx.resume().catch(() => {})
          }
          let decodedBuffer: AudioBuffer | null = null
          try {
            const copyBuf = bytes.buffer.slice(
              bytes.byteOffset,
              bytes.byteOffset + bytes.byteLength,
            ) as ArrayBuffer
            decodedBuffer = await ctx.decodeAudioData(copyBuf)
          } catch {
            decodedBuffer = decodePcmWavManual(ctx, bytes)
          }
          if (decodedBuffer) {
            const source = ctx.createBufferSource()
            source.buffer = decodedBuffer
            source.connect(ctx.destination)
            if (activeSourceRef) {
              activeSourceRef.current = source
            }
            source.onended = () => {
              if (activeSourceRef?.current === source) {
                activeSourceRef.current = null
              }
              onDone?.()
            }
            source.start(0)
            return 'orbit'
          }
        }
      } catch {
        // Fall through to HTMLAudioElement path
      }

      // Path B: HTMLAudioElement playback for the same Orbit audio buffer
      const blob = new Blob([bytes.buffer as ArrayBuffer], {
        type: ttsData.mimeType || 'audio/wav',
      })
      const blobUrl = URL.createObjectURL(blob)
      const audio = new Audio()
      audio.setAttribute('playsinline', 'true')
      audio.volume = 1
      audio.src = blobUrl
      activeAudioRef.current = audio

      const cleanup = () => {
        URL.revokeObjectURL(blobUrl)
        if (activeAudioRef.current === audio) {
          activeAudioRef.current = null
        }
        onDone?.()
      }
      audio.onended = cleanup
      audio.onerror = cleanup
      await audio.play()
      return 'orbit'
    }
  } catch {
    // Strictly never fall back to device/browser female speechSynthesis
  }
  onDone?.()
  return 'unavailable'
}

async function dispatchFivePmSwNotification(params: {
  title: string
  body: string
  hrefYes: string
  hrefNo: string
  tag: string
}): Promise<void> {
  if (typeof window === 'undefined' || !('Notification' in window)) return
  if (Notification.permission !== 'granted') return
  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.ready
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(params.title, {
          body: params.body,
          icon: '/icons/icon-192.png',
          badge: '/images/ics-mark-transparent.png',
          tag: params.tag,
          requireInteraction: true,
          dir: 'rtl',
          lang: 'ar',
          actions: [
            { action: 'yes', title: 'نعم' },
            { action: 'no', title: 'لا' },
          ],
          data: {
            href: params.hrefYes,
            hrefYes: params.hrefYes,
            hrefNo: params.hrefNo,
            type: 'five-pm-check',
          },
        } as NotificationOptions)
        return
      }
    }
  } catch {
    // Fall back to standard notification helper
  }
  triggerSystemNotification(params.title, params.body, params.hrefYes)
}

function navigateToUsthadPeriodAttendance(params: {
  slot: UsthadEffectivePeriodSlot
  timeRange: string
  usthadId: string
  usthadStaffId: string
  roleHint: 'usthad' | 'principal'
  action: 'mark' | 'not_held'
}) {
  const { slot, timeRange, usthadId, usthadStaffId, roleHint, action } = params
  setPendingClassAttendanceTarget({
    className: slot.className,
    periodIndex: slot.periodIndex,
    subject: slot.subject,
    timeRange,
    usthadStaffId,
    roleHint,
    attendanceAction: action,
  })

  const isAuthenticated = window.localStorage.getItem('isAuthenticated') === 'true'
  const currentAuthRole = window.localStorage.getItem('authRole') || ''
  const targetHref = `#usthad-attendance?class=${encodeURIComponent(slot.className)}&period=${slot.periodIndex}&action=${action}`

  if (isAuthenticated) {
    if (currentAuthRole === 'principal') {
      window.dispatchEvent(
        new CustomEvent('ics-switch-role', {
          detail: { role: 'usthad', usthadId },
        }),
      )
      window.setTimeout(() => {
        dispatchNotificationNavigation(targetHref)
      }, 220)
    } else {
      dispatchNotificationNavigation(targetHref)
    }
    return
  }

  window.dispatchEvent(
    new CustomEvent('ics-open-usthad-login-for-attendance', {
      detail: {
        className: slot.className,
        periodIndex: slot.periodIndex,
        subject: slot.subject,
        timeRange,
        usthadStaffId,
        roleHint,
        attendanceAction: action,
      },
    }),
  )
}

export function UsthadAlarmSettingsButton({
  usthadId,
  usthadName,
  className,
}: {
  usthadId: string
  usthadName?: string
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const [settings, setSettings] = useState<UsthadAlarmSettings>(() =>
    loadUsthadAlarmSettings(usthadId),
  )
  const [statusFeedback, setStatusFeedback] = useState<string | null>(null)
  const feedbackTimerRef = useRef<number | null>(null)

  const showFeedback = useCallback((msg: string) => {
    setStatusFeedback(msg)
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current)
    }
    feedbackTimerRef.current = window.setTimeout(() => {
      setStatusFeedback(null)
    }, 2600)
  }, [])

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current)
      }
    }
  }, [])

  const [permStatus, setPermStatus] = useState<AndroidAlarmPermissionStatus | null>(null)
  const onAndroidApk = isAndroidNativeApp()

  const refreshAndroidPermissions = useCallback(() => {
    if (!isAndroidNativeApp()) return
    setPermStatus(getNativeAndroidAlarmPermissionStatus())
  }, [])

  useEffect(() => {
    setSettings(loadUsthadAlarmSettings(usthadId))
    if (isAndroidNativeApp()) {
      refreshAndroidPermissions()
    }
  }, [usthadId, open, refreshAndroidPermissions])

  useEffect(() => {
    if (!isAndroidNativeApp()) return
    const handleResume = () => {
      if (document.visibilityState === 'visible') {
        refreshAndroidPermissions()
      }
    }
    window.addEventListener('focus', refreshAndroidPermissions)
    document.addEventListener('visibilitychange', handleResume)
    return () => {
      window.removeEventListener('focus', refreshAndroidPermissions)
      document.removeEventListener('visibilitychange', handleResume)
    }
  }, [refreshAndroidPermissions])

  useEffect(() => {
    const onExternalUpdate = () => {
      setSettings(loadUsthadAlarmSettings(usthadId))
    }
    const onTenMinStatus = (ev: Event) => {
      const detail = (
        ev as CustomEvent<{
          status?: 'orbit' | 'chime-fallback' | 'muted'
          reason?: 'none' | 'quota' | 'network'
        }>
      ).detail
      if (!detail?.status) return
      if (detail.status === 'orbit') {
        showFeedback('Playing Arabic Orbit male voice')
      } else if (detail.status === 'chime-fallback') {
        showFeedback(
          detail.reason === 'quota'
            ? 'Orbit voice quota busy right now — played Academy Chime alert'
            : 'Orbit voice unavailable offline — played Academy Chime alert',
        )
      }
    }
    window.addEventListener(USTHAD_ALARM_SETTINGS_EVENT, onExternalUpdate)
    window.addEventListener('ics-ten-min-orbit-voice-status', onTenMinStatus)
    return () => {
      window.removeEventListener(USTHAD_ALARM_SETTINGS_EVENT, onExternalUpdate)
      window.removeEventListener('ics-ten-min-orbit-voice-status', onTenMinStatus)
    }
  }, [showFeedback, usthadId])

  const commitNextSettings = (next: UsthadAlarmSettings, stoppedAny: boolean, label?: string) => {
    setSettings(next)
    saveUsthadAlarmSettings(usthadId, next)
    if (stoppedAny) {
      stopNativeAndroidActiveAlarm()
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('ics-stop-active-alarm'))
      }
    }
    if (label) {
      showFeedback(label)
    }
  }

  const updateSetting = <K extends keyof UsthadAlarmSettings>(
    key: K,
    value: UsthadAlarmSettings[K],
    label?: string,
  ) => {
    const next: UsthadAlarmSettings = { ...settings, [key]: value }
    commitNextSettings(next, value === false, label)
  }

  const allAlarmsActive =
    settings.classAlarmEnabled ||
    settings.tenMinOrbitVoiceEnabled ||
    settings.fivePmArabicCheckEnabled

  const toggleAllAlarms = () => {
    const nextEnabled = !allAlarmsActive
    const next: UsthadAlarmSettings = {
      ...settings,
      classAlarmEnabled: nextEnabled,
      tenMinOrbitVoiceEnabled: nextEnabled,
      fivePmArabicCheckEnabled: nextEnabled,
    }
    commitNextSettings(
      next,
      !nextEnabled,
      nextEnabled ? 'All alarms turned ON and scheduled' : 'All alarms turned OFF',
    )
  }

  const handleTestAlarmSound = () => {
    if (!settings.soundEnabled && !settings.vibrationEnabled) {
      showFeedback('Turn ON Alarm Sound or Vibration to test')
      return
    }
    const ctx = getOrCreateAudioContext()
    if (ctx && settings.soundEnabled) {
      playSingleAcademyBellBurst(ctx, settings.ringtone)
    }
    if (settings.vibrationEnabled) {
      try {
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate([320, 150, 320])
        }
      } catch {
        // Ignore vibrate errors
      }
    }
    showFeedback(`Playing ${settings.ringtone === 'classic' ? 'Classic Bell' : settings.ringtone === 'gentle' ? 'Gentle Pulse' : 'Academy Chime'}`)
  }

  const handlePreviewClassAlarm = () => {
    setOpen(false)
    window.dispatchEvent(
      new CustomEvent('ics-preview-class-alarm', {
        detail: { usthadId },
      }),
    )
  }

  const handlePreviewFivePm = () => {
    setOpen(false)
    window.dispatchEvent(
      new CustomEvent('ics-preview-five-pm-arabic', {
        detail: { usthadId },
      }),
    )
  }

  const handlePreviewTenMinVoice = () => {
    getOrCreateAudioContext()
    if (onAndroidApk) {
      setOpen(false)
      window.dispatchEvent(
        new CustomEvent('ics-preview-ten-min-orbit-voice', {
          detail: { usthadId },
        }),
      )
      return
    }
    if (!settings.soundEnabled) {
      showFeedback('Turn ON Alarm Sound to test Arabic Orbit voice')
      return
    }
    showFeedback('Loading Arabic Orbit voice...')
    window.dispatchEvent(
      new CustomEvent('ics-preview-ten-min-orbit-voice', {
        detail: { usthadId },
      }),
    )
  }

  const handleScheduleClosedAppTest = (
    kind: 'class-start' | 'five-pm-arabic' | 'ten-min-reminder' = 'class-start',
  ) => {
    const ok = scheduleNativeClosedAppTestAlarm(
      10,
      settings.ringtone,
      settings.soundEnabled,
      settings.vibrationEnabled,
      kind,
    )
    if (ok) {
      showFeedback(
        kind === 'five-pm-arabic'
          ? '5:00 PM test scheduled! Close or stay in app — popup appears in 10s'
          : kind === 'ten-min-reminder'
            ? '+10m Orbit Arabic test scheduled! Popup & Orbit voice play in 10s'
            : 'Class alarm test scheduled! Close or stay in app — popup appears in 10s',
      )
    } else {
      showFeedback('Install the latest APK to use 10s alarm test')
    }
  }

  const isIosDevice =
    typeof navigator !== 'undefined' &&
    (/iPhone|iPad|iPod/i.test(navigator.userAgent || '') ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1))

  const allAndroidPermsGranted = Boolean(
    permStatus &&
      permStatus.notificationsEnabled &&
      permStatus.exactAlarmAllowed &&
      permStatus.fullScreenIntentAllowed &&
      permStatus.overlayAllowed &&
      permStatus.batteryOptimizationIgnored,
  )

  const deviceOwner = open ? getPrimaryDeviceOwnerIdentity() : null
  const isThisUsthadDeviceOwner = Boolean(
    deviceOwner &&
      (deviceOwner.role === 'usthad' || deviceOwner.role === 'principal') &&
      (getCanonicalUsthadId(deviceOwner.actorId) === getCanonicalUsthadId(usthadId) ||
        (deviceOwner.role === 'principal' &&
          getCanonicalUsthadId(ACADEMY_PRINCIPAL.usthadId) === getCanonicalUsthadId(usthadId))),
  )

  const needsAndroidPermAction = Boolean(onAndroidApk && permStatus && !allAndroidPermsGranted)

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Alarm & Notification Settings"
        title={
          needsAndroidPermAction
            ? 'Alarm & Notification Settings (Enable Pop-up Over Other Apps)'
            : 'Alarm & Notification Settings'
        }
        className={cn(
          'relative inline-flex size-9 items-center justify-center rounded-full transition-colors hover:bg-muted/70 active:scale-95',
          className,
        )}
      >
        <Settings className="size-[18px]" aria-hidden="true" />
        {needsAndroidPermAction && (
          <span
            aria-hidden="true"
            className="absolute right-1.5 top-1.5 size-2 rounded-full bg-amber-500 ring-2 ring-background"
          />
        )}
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="usthad-alarm-settings-title"
            className="fixed inset-0 z-[190] flex items-end justify-center bg-slate-950/70 p-3 backdrop-blur-sm sm:items-center sm:p-4"
            onClick={() => setOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex max-h-[88vh] w-full max-w-md flex-col overflow-hidden rounded-[26px] border border-border/70 bg-card text-foreground shadow-2xl"
            >
              <div className="flex items-center justify-between border-b border-border/50 px-5 py-4">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-2xl bg-[#0095F6]/15 text-[#0077CC] dark:text-[#0095F6]">
                    <AlarmClock className="size-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <h2
                      id="usthad-alarm-settings-title"
                      className="truncate font-display text-sm font-bold text-foreground"
                    >
                      Alarm &amp; Reminder Settings
                    </h2>
                    {usthadName && (
                      <p className="truncate text-[11px] text-muted-foreground">{usthadName}</p>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close settings"
                  className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground hover:text-foreground"
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              </div>

              <div className="flex flex-col gap-3.5 overflow-y-auto px-5 py-4">
                {!isThisUsthadDeviceOwner && (
                  <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-[11px] leading-relaxed text-amber-800 dark:text-amber-300">
                    Alarms only ring on this phone when your account is set as <strong>Phone Owner</strong> in the Profile menu.
                  </div>
                )}

                {statusFeedback && (
                  <div className="rounded-xl border border-[#0095F6]/30 bg-[#0095F6]/10 px-3 py-2 text-center text-[11px] font-semibold text-[#0077CC] dark:text-[#38B6FF]">
                    {statusFeedback}
                  </div>
                )}

                {onAndroidApk && (
                  <div
                    className={cn(
                      'rounded-2xl border p-3.5',
                      allAndroidPermsGranted
                        ? 'border-emerald-500/30 bg-emerald-500/8'
                        : 'border-amber-500/35 bg-amber-500/10',
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        {allAndroidPermsGranted ? (
                          <ShieldCheck
                            className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                            aria-hidden="true"
                          />
                        ) : (
                          <ShieldAlert
                            className="size-4 shrink-0 text-amber-600 dark:text-amber-400"
                            aria-hidden="true"
                          />
                        )}
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-foreground">
                            Closed-App Alarm Permissions
                          </p>
                          <p className="mt-0.5 text-[10.5px] leading-snug text-muted-foreground">
                            {allAndroidPermsGranted
                              ? 'All required Android alarm permissions are enabled.'
                              : 'Turn ON "Pop-up Over Other Apps" below so closed-app alarms appear in the app dark card instead of a phone notification banner.'}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={openNativeAppInfoSettings}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-card px-2 py-1 text-[10px] font-semibold text-foreground shadow-xs hover:bg-muted"
                        title="Open Android App Info (Auto-launch / Background)"
                      >
                        App Info
                        <ExternalLink className="size-3" aria-hidden="true" />
                      </button>
                    </div>

                    <div className="mt-2.5 flex flex-col gap-1.5">
                      {[
                        {
                          id: 'notif',
                          label: 'Notifications',
                          ok: permStatus ? permStatus.notificationsEnabled : true,
                          onFix: openNativeNotificationSettings,
                        },
                        {
                          id: 'exact',
                          label: 'Alarms & Reminders (Exact)',
                          ok: permStatus ? permStatus.exactAlarmAllowed : true,
                          onFix: openNativeExactAlarmSettings,
                        },
                        {
                          id: 'fullscreen',
                          label: 'Full-Screen Lockscreen Alarm',
                          ok: permStatus ? permStatus.fullScreenIntentAllowed : true,
                          onFix: openAndroidFullScreenCallSettings,
                        },
                        {
                          id: 'overlay',
                          label: 'Pop-up Over Other Apps (Unlocked Screen)',
                          ok: permStatus ? permStatus.overlayAllowed : true,
                          onFix: openNativeOverlayPermissionSettings,
                        },
                        {
                          id: 'battery',
                          label: 'Unrestricted Battery (Background)',
                          ok: permStatus ? permStatus.batteryOptimizationIgnored : true,
                          onFix: requestNativeBatteryOptimizationBypass,
                        },
                      ].map((row) => (
                        <div
                          key={row.id}
                          className="flex items-center justify-between gap-2 rounded-xl bg-card/85 px-2.5 py-2"
                        >
                          <span className="text-[11px] font-semibold text-foreground">
                            {row.label}
                          </span>
                          {row.ok ? (
                            <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-400">
                              <Check className="size-3" aria-hidden="true" />
                              ON
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={row.onFix}
                              className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-2.5 py-1 text-[10px] font-bold text-slate-950 hover:bg-amber-400 active:scale-95"
                            >
                              Enable
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {!onAndroidApk && isIosDevice && (
                  <div className="rounded-2xl border border-[#0095F6]/30 bg-[#0095F6]/8 p-3.5">
                    <div className="flex items-start gap-2.5">
                      <ShieldCheck
                        className="mt-0.5 size-4 shrink-0 text-[#0077CC] dark:text-[#38B6FF]"
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-foreground">
                          iPhone (iOS) Alarm Delivery
                        </p>
                        <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                          Add ICS Academy to your Home Screen and allow Notifications. When closed, Apple iOS delivers Class Start, +10m, and 5:00 PM alarms as push alerts with sound — tapping the alert opens the full-screen popup immediately. When the app is open, full-screen popups ring automatically.
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {/* Master Alarm Switch */}
                <button
                  type="button"
                  role="switch"
                  aria-checked={allAlarmsActive}
                  onClick={toggleAllAlarms}
                  className={cn(
                    'flex w-full min-w-0 items-center justify-between gap-3 rounded-2xl border px-4 py-3.5 text-left transition-colors',
                    allAlarmsActive
                      ? 'border-[#0095F6]/35 bg-[#0095F6]/10 hover:bg-[#0095F6]/15'
                      : 'border-border/70 bg-muted/60 hover:bg-muted/80',
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-foreground">
                      {allAlarmsActive ? 'Alarms Enabled (ON)' : 'All Alarms Turned OFF'}
                    </p>
                    <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
                      {allAlarmsActive
                        ? 'Tap to turn off all class alarms and daily reminders on this phone'
                        : 'No class, +10m, or 5:00 PM alarms will ring until turned back ON'}
                    </p>
                  </div>
                  <span
                    className={cn(
                      'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors',
                      allAlarmsActive ? 'bg-[#0095F6]' : 'bg-muted-foreground/35',
                    )}
                  >
                    <span
                      className={cn(
                        'inline-block size-5 transform rounded-full bg-white shadow transition-transform',
                        allAlarmsActive ? 'translate-x-5.5' : 'translate-x-0.5',
                      )}
                    />
                  </span>
                </button>

                {/* Toggle Rows */}
                {(
                  [
                    {
                      key: 'classAlarmEnabled' as const,
                      title: 'Class Start Alarm',
                      desc: 'Ring automatically with app sound when your period starts',
                    },
                    {
                      key: 'tenMinOrbitVoiceEnabled' as const,
                      title: '10-Min Arabic Voice Reminder (Orbit)',
                      desc: 'Arabic voice alert 10 minutes after class starts if attendance is pending',
                    },
                    {
                      key: 'fivePmArabicCheckEnabled' as const,
                      title: '5:00 PM Daily Arabic Check (نعم / لا)',
                      desc: '30-second alarm at 5:00 PM for any unmarked classes today',
                    },
                    {
                      key: 'soundEnabled' as const,
                      title: 'Alarm Sound',
                      desc: 'Play ICS Academy chime tone when alarms trigger',
                    },
                    {
                      key: 'vibrationEnabled' as const,
                      title: 'Vibration',
                      desc: 'Vibrate device during active alarms',
                    },
                  ] as const
                ).map((item) => {
                  const active = settings[item.key]
                  return (
                    <button
                      key={item.key}
                      type="button"
                      role="switch"
                      aria-checked={active}
                      onClick={() =>
                        updateSetting(
                          item.key,
                          !active,
                          `${item.title}: ${!active ? 'ON' : 'OFF'}`,
                        )
                      }
                      className="flex w-full min-w-0 items-center justify-between gap-3 rounded-2xl bg-muted/45 px-3.5 py-3 text-left transition-colors hover:bg-muted/70"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-foreground">{item.title}</p>
                        <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
                          {item.desc}
                        </p>
                      </div>
                      <span
                        className={cn(
                          'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors',
                          active ? 'bg-[#0095F6]' : 'bg-muted-foreground/30',
                        )}
                      >
                        <span
                          className={cn(
                            'inline-block size-5 transform rounded-full bg-white shadow transition-transform',
                            active ? 'translate-x-5.5' : 'translate-x-0.5',
                          )}
                        />
                      </span>
                    </button>
                  )
                })}

                {/* Ringtone Style */}
                <div className="rounded-2xl bg-muted/45 p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-foreground">App Alarm Sound</p>
                    <span className="text-[10px] font-medium text-muted-foreground">
                      Used in app &amp; closed-app alarm
                    </span>
                  </div>
                  <div className="mt-2 grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'chime', label: 'Academy Chime' },
                        { id: 'classic', label: 'Classic Bell' },
                        { id: 'gentle', label: 'Gentle Pulse' },
                      ] as const
                    ).map((tone) => {
                      const selected = settings.ringtone === tone.id
                      return (
                        <button
                          key={tone.id}
                          type="button"
                          onClick={() => {
                            updateSetting('ringtone', tone.id, `Sound set to ${tone.label}`)
                            const ctx = getOrCreateAudioContext()
                            if (ctx && settings.soundEnabled) {
                              playSingleAcademyBellBurst(ctx, tone.id)
                            }
                          }}
                          className={cn(
                            'flex min-h-[38px] items-center justify-center rounded-xl px-2 text-[11px] font-semibold transition-colors',
                            selected
                              ? 'bg-[#0095F6] text-white'
                              : 'bg-card text-foreground hover:bg-muted',
                          )}
                        >
                          {tone.label}
                        </button>
                      )
                    })}
                  </div>
                </div>

                {/* Alarm Duration */}
                <div className="rounded-2xl bg-muted/45 p-3.5">
                  <p className="text-xs font-bold text-foreground">Alarm Ring Duration</p>
                  <div className="mt-2 grid grid-cols-3 gap-1.5">
                    {([15, 30, 45] as const).map((sec) => {
                      const selected = settings.durationSeconds === sec
                      return (
                        <button
                          key={sec}
                          type="button"
                          onClick={() =>
                            updateSetting('durationSeconds', sec, `Duration set to ${sec}s`)
                          }
                          className={cn(
                            'flex min-h-[36px] items-center justify-center rounded-xl px-2 font-mono text-xs font-bold tabular-nums transition-colors',
                            selected
                              ? 'bg-[#0095F6] text-white'
                              : 'bg-card text-foreground hover:bg-muted',
                          )}
                        >
                          {sec}s
                        </button>
                      )
                    })}
                  </div>
                </div>

                {/* Quick Test Actions */}
                <div className="flex flex-col gap-2 pt-1">
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={handleTestAlarmSound}
                      className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-muted px-3 text-xs font-semibold text-foreground hover:bg-muted/80 active:scale-[0.98]"
                    >
                      <Volume2 className="size-3.5 shrink-0 text-[#0095F6]" aria-hidden="true" />
                      Test Chime
                    </button>
                    <button
                      type="button"
                      onClick={handlePreviewTenMinVoice}
                      className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-muted px-3 text-xs font-semibold text-foreground hover:bg-muted/80 active:scale-[0.98]"
                    >
                      <Volume2 className="size-3.5 shrink-0 text-emerald-500" aria-hidden="true" />
                      Test Orbit Arabic
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={handlePreviewClassAlarm}
                      className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-[#0095F6]/14 px-2.5 text-xs font-bold text-[#0077CC] hover:bg-[#0095F6]/20 active:scale-[0.98] dark:text-[#0095F6]"
                    >
                      <AlarmClock className="size-3.5 shrink-0" aria-hidden="true" />
                      Preview Class Alarm
                    </button>
                    <button
                      type="button"
                      onClick={handlePreviewFivePm}
                      className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-emerald-500/14 px-2.5 text-xs font-bold text-emerald-700 hover:bg-emerald-500/20 active:scale-[0.98] dark:text-emerald-400"
                    >
                      <AlarmClock className="size-3.5 shrink-0" aria-hidden="true" />
                      Preview 5 PM (نعم/لا)
                    </button>
                  </div>
                  {onAndroidApk && (
                    <div className="grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={() => handleScheduleClosedAppTest('class-start')}
                        className="flex min-h-[42px] items-center justify-center gap-1 rounded-xl bg-[#0095F6] px-2 text-[11px] font-bold text-white shadow-sm hover:bg-[#0082D6] active:scale-[0.98]"
                      >
                        <AlarmClock className="size-3.5 shrink-0" aria-hidden="true" />
                        Class (10s)
                      </button>
                      <button
                        type="button"
                        onClick={() => handleScheduleClosedAppTest('ten-min-reminder')}
                        className="flex min-h-[42px] items-center justify-center gap-1 rounded-xl bg-amber-600 px-2 text-[11px] font-bold text-white shadow-sm hover:bg-amber-500 active:scale-[0.98]"
                      >
                        <Volume2 className="size-3.5 shrink-0" aria-hidden="true" />
                        Orbit (10s)
                      </button>
                      <button
                        type="button"
                        onClick={() => handleScheduleClosedAppTest('five-pm-arabic')}
                        className="flex min-h-[42px] items-center justify-center gap-1 rounded-xl bg-emerald-600 px-2 text-[11px] font-bold text-white shadow-sm hover:bg-emerald-500 active:scale-[0.98]"
                      >
                        <AlarmClock className="size-3.5 shrink-0" aria-hidden="true" />
                        5 PM (10s)
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  )
}

export function UsthadClassAlarmManager() {
  const [activeAlarm, setActiveAlarm] = useState<ActiveClassAlarm | null>(null)
  const [selectedClassIndex, setSelectedClassIndex] = useState(0)
  const [remainingSeconds, setRemainingSeconds] = useState(DEFAULT_ALARM_DURATION_SECONDS)
  const [scheduleVersion, setScheduleVersion] = useState(0)

  const chimeIntervalRef = useRef<number | null>(null)
  const stopTimeoutRef = useRef<number | null>(null)
  const countdownIntervalRef = useRef<number | null>(null)
  const activeAlarmRef = useRef<ActiveClassAlarm | null>(null)
  const activeVoiceAudioRef = useRef<HTMLAudioElement | null>(null)
  const activeVoiceSourceRef = useRef<AudioBufferSourceNode | null>(null)

  useEffect(() => {
    activeAlarmRef.current = activeAlarm
  }, [activeAlarm])

  const stopVoiceAudio = useCallback(() => {
    try {
      if (activeVoiceSourceRef.current) {
        activeVoiceSourceRef.current.onended = null
        activeVoiceSourceRef.current.stop()
        activeVoiceSourceRef.current.disconnect()
        activeVoiceSourceRef.current = null
      }
      if (activeVoiceAudioRef.current) {
        activeVoiceAudioRef.current.pause()
        activeVoiceAudioRef.current = null
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel()
      }
    } catch {
      // Ignore audio stop errors
    }
  }, [])

  const stopAlarmAudioAndTimers = useCallback(() => {
    if (chimeIntervalRef.current !== null) {
      window.clearInterval(chimeIntervalRef.current)
      chimeIntervalRef.current = null
    }
    if (stopTimeoutRef.current !== null) {
      window.clearTimeout(stopTimeoutRef.current)
      stopTimeoutRef.current = null
    }
    if (countdownIntervalRef.current !== null) {
      window.clearInterval(countdownIntervalRef.current)
      countdownIntervalRef.current = null
    }
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(0)
      }
    } catch {
      // Ignore vibration errors
    }
  }, [])

  const dismissAlarm = useCallback(() => {
    stopAlarmAudioAndTimers()
    setActiveAlarm(null)
    setRemainingSeconds(DEFAULT_ALARM_DURATION_SECONDS)
    setSelectedClassIndex(0)
  }, [stopAlarmAudioAndTimers])

  const dismissTenMinNotice = useCallback(() => {
    stopVoiceAudio()
  }, [stopVoiceAudio])

  const startRingingAlarm = useCallback(
    (alarm: ActiveClassAlarm, settings: UsthadAlarmSettings) => {
      stopAlarmAudioAndTimers()
      const duration = alarm.kind === 'five-pm-arabic' ? 30 : settings.durationSeconds
      const resolvedAlarm: ActiveClassAlarm = { ...alarm, durationSeconds: duration }
      const isManualPreview = resolvedAlarm.slotKey.startsWith('preview-')
      const onAndroidApk = isAndroidNativeApp()

      // On Android APK, native ClassAlarmActivity is the single unified alarm UI for both closed
      // and open app states — never render a duplicate WebView alarm modal or WebAudio bell.
      if (onAndroidApk && !isManualPreview) {
        return
      }

      const playWebBell = !onAndroidApk || isManualPreview

      setSelectedClassIndex(0)
      setActiveAlarm(resolvedAlarm)
      setRemainingSeconds(duration)

      if (playWebBell) {
        const ringOnce = () => {
          if (settings.soundEnabled) {
            const ctx = getOrCreateAudioContext()
            if (ctx) {
              playSingleAcademyBellBurst(ctx, settings.ringtone)
            }
          }
          if (settings.vibrationEnabled) {
            try {
              if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
                navigator.vibrate([450, 200, 450])
              }
            } catch {
              // Ignore unsupported vibrate
            }
          }
        }

        ringOnce()
        chimeIntervalRef.current = window.setInterval(ringOnce, 1750)
      }

      const startedAt = Date.now()
      countdownIntervalRef.current = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - startedAt) / 1000)
        const left = Math.max(0, duration - elapsed)
        setRemainingSeconds(left)
        if (left <= 0) {
          dismissAlarm()
        }
      }, 250)

      stopTimeoutRef.current = window.setTimeout(() => {
        dismissAlarm()
      }, duration * 1000)

      if (onAndroidApk) {
        return
      }

      const primary = resolvedAlarm.classes[0]
      if (!primary) return

      const classLabel =
        resolvedAlarm.classes.length > 1
          ? resolvedAlarm.classes.map((c) => c.className).join(' & ')
          : primary.className

      if (resolvedAlarm.kind === 'five-pm-arabic') {
        const hrefYes = `#usthad-attendance?class=${encodeURIComponent(primary.className)}&period=${primary.periodIndex}&action=mark`
        const hrefNo = `#usthad-attendance?class=${encodeURIComponent(primary.className)}&period=${primary.periodIndex}&action=not_held`
        void dispatchFivePmSwNotification({
          title: 'هل قمت بتدريس الحصة اليوم؟',
          body: `${classLabel} · ${primary.periodLabel} · ${primary.subject}`,
          hrefYes,
          hrefNo,
          tag: resolvedAlarm.slotKey,
        })
      } else {
        const href = `#usthad-attendance?class=${encodeURIComponent(primary.className)}&period=${primary.periodIndex}&action=mark`
        triggerSystemNotification(
          `Class Time • ${classLabel} (${primary.periodLabel})`,
          `${primary.subject} • ${resolvedAlarm.timeRange}`,
          href,
        )
      }
    },
    [dismissAlarm, stopAlarmAudioAndTimers],
  )

  const triggerTenMinOrbitReminder = useCallback(
    (params: {
      slotKey: string
      usthadId: string
      usthadStaffId: string
      usthadName: string
      roleHint: 'usthad' | 'principal'
      slot: UsthadEffectivePeriodSlot
      settings: UsthadAlarmSettings
    }) => {
      // On Android APK, native ClassAlarmActivity already handles +10m reminders for both closed & open app states.
      if (isAndroidNativeApp() && !params.slotKey.startsWith('preview-')) {
        return
      }
      const arabicMessage = buildArabicTenMinAttendancePhrase(params.slot)
      const href = `#usthad-attendance?class=${encodeURIComponent(params.slot.className)}&period=${params.slot.periodIndex}&action=mark`
      triggerSystemNotification('تذكير تسجيل الحضور', arabicMessage, href)

      if (params.settings.vibrationEnabled) {
        try {
          if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
            navigator.vibrate([260, 120, 260])
          }
        } catch {
          // Ignore vibrate errors
        }
      }

      if (params.settings.soundEnabled) {
        void speakArabicOrbitVoice(
          arabicMessage,
          activeVoiceAudioRef,
          activeVoiceSourceRef,
        ).then((status) => {
          if (status === 'orbit') {
            window.dispatchEvent(
              new CustomEvent('ics-ten-min-orbit-voice-status', {
                detail: { status: 'orbit', reason: 'none' },
              }),
            )
            return
          }
          // Safeguard: never leave +10m alarm silent when Orbit TTS is quota-busy or uncached offline
          const ctx = getOrCreateAudioContext()
          if (ctx) {
            playSingleAcademyBellBurst(ctx, params.settings.ringtone)
          }
          window.dispatchEvent(
            new CustomEvent('ics-ten-min-orbit-voice-status', {
              detail: {
                status: 'chime-fallback',
                reason: getLastOrbitTtsFailureReason(),
              },
            }),
          )
        })
      } else {
        window.dispatchEvent(
          new CustomEvent('ics-ten-min-orbit-voice-status', {
            detail: { status: 'muted', reason: 'none' },
          }),
        )
      }
    },
    [],
  )

  // Unlock AudioContext silently on the first user interaction anywhere in the app
  useEffect(() => {
    const unlock = () => {
      getOrCreateAudioContext()
    }
    window.addEventListener('pointerdown', unlock, { passive: true })
    window.addEventListener('touchstart', unlock, { passive: true })
    window.addEventListener('keydown', unlock, { passive: true })
    return () => {
      window.removeEventListener('pointerdown', unlock)
      window.removeEventListener('touchstart', unlock)
      window.removeEventListener('keydown', unlock)
    }
  }, [])

  // React immediately when timetable, notices/holidays, substitutes, leave, settings, login, or Phone Owner changes
  useEffect(() => {
    const bump = () => setScheduleVersion((v) => v + 1)
    const onSettingsChanged = () => {
      bump()
      const current = activeAlarmRef.current
      if (current && !current.slotKey.startsWith('preview-')) {
        const latestSettings = loadUsthadAlarmSettings(current.usthadId)
        const stillEnabled =
          current.kind === 'five-pm-arabic'
            ? latestSettings.fivePmArabicCheckEnabled
            : latestSettings.classAlarmEnabled
        if (!stillEnabled) {
          dismissAlarm()
        }
      }
    }
    const onStopActiveAlarm = () => {
      dismissAlarm()
      dismissTenMinNotice()
    }
    const onPeriodAttendanceUpdated = () => {
      bump()
      const todayKey = getLocalDateKey(new Date())
      const subs = loadPeriodAttendanceSubmissions()
      const current = activeAlarmRef.current
      if (current && !current.slotKey.startsWith('preview-')) {
        const anyStillPending = current.classes.some(
          (cls) => !isPeriodAttendanceRecorded(subs, todayKey, cls.className, cls.periodIndex),
        )
        if (!anyStillPending) {
          dismissAlarm()
        }
      }
    }
    window.addEventListener('ics-academy-config-updated', bump)
    window.addEventListener('ics-period-attendance-updated', onPeriodAttendanceUpdated)
    window.addEventListener('ics-campus-sync', onPeriodAttendanceUpdated)
    window.addEventListener('ics-auth-updated', bump)
    window.addEventListener('ics-device-owner-changed', bump)
    window.addEventListener(USTHAD_LEAVE_RECORDS_UPDATED_EVENT, bump)
    window.addEventListener(USTHAD_ALARM_SETTINGS_EVENT, onSettingsChanged)
    window.addEventListener('ics-stop-active-alarm', onStopActiveAlarm)
    return () => {
      window.removeEventListener('ics-academy-config-updated', bump)
      window.removeEventListener('ics-period-attendance-updated', onPeriodAttendanceUpdated)
      window.removeEventListener('ics-campus-sync', onPeriodAttendanceUpdated)
      window.removeEventListener('ics-auth-updated', bump)
      window.removeEventListener('ics-device-owner-changed', bump)
      window.removeEventListener(USTHAD_LEAVE_RECORDS_UPDATED_EVENT, bump)
      window.removeEventListener(USTHAD_ALARM_SETTINGS_EVENT, onSettingsChanged)
      window.removeEventListener('ics-stop-active-alarm', onStopActiveAlarm)
    }
  }, [dismissAlarm, dismissTenMinNotice, stopVoiceAudio])

  // Listen for Settings manual preview triggers
  useEffect(() => {
    const onPreviewClassAlarm = (ev: Event) => {
      const detail = (ev as CustomEvent<{ usthadId?: string }>).detail
      const eligible = resolveEligibleUsthadForCurrentDevice()
      const targetUsthad =
        eligible?.usthad ??
        (detail?.usthadId
          ? OFFICIAL_CLASS_USTHADS.find(
              (u) => getCanonicalUsthadId(u.id) === getCanonicalUsthadId(detail.usthadId || ''),
            )
          : undefined)
      if (!targetUsthad) return
      const canonicalId = getCanonicalUsthadId(targetUsthad.id)
      const dateKey = getLocalDateKey(new Date())
      const settings = loadUsthadAlarmSettings(canonicalId)
      const allSlots = getUsthadEffectivePeriodsForDate(
        targetUsthad,
        dateKey,
        CURRENT_SEMESTER,
      ).filter((s) => !s.substitutedToUsthad)
      const sampleSlot: UsthadEffectivePeriodSlot = allSlots[0] ?? {
        className: targetUsthad.className || 'BS 3',
        periodIndex: 1,
        periodLabel: 'Period 1',
        time: '08:00 – 08:45 am',
        subject: 'فتح المعين',
        teacher: targetUsthad.shortName || targetUsthad.name,
        isSubstituteSlot: false,
      }

      // On Android APK, preview the real native closed-app ClassAlarmActivity with bundled fonts & app chime
      const launchedNative = previewNativeAndroidAlarmPopup({
        alarmKind: 'class-start',
        title: `Class Time • ${sampleSlot.className} (${sampleSlot.periodLabel})`,
        body: `${sampleSlot.subject} • ${sampleSlot.time}`,
        classLabel: sampleSlot.className,
        usthadName: targetUsthad.name,
        periodLabel: sampleSlot.periodLabel,
        subject: sampleSlot.subject,
        timeRange: sampleSlot.time,
        durationSeconds: settings.durationSeconds,
        ringtone: settings.ringtone,
        soundEnabled: settings.soundEnabled,
        vibrationEnabled: settings.vibrationEnabled,
      })
      if (launchedNative) return

      startRingingAlarm(
        {
          kind: 'class-start',
          slotKey: `preview-class-${Date.now()}`,
          usthadId: canonicalId,
          usthadStaffId: targetUsthad.staffId || '',
          usthadName: targetUsthad.name,
          roleHint: eligible?.roleHint ?? (targetUsthad.isPrincipalRole ? 'principal' : 'usthad'),
          startMinutes: parseTimetableStartMinutes(sampleSlot.time) || 8 * 60,
          timeRange: sampleSlot.time,
          classes: [sampleSlot],
          startedAtMs: Date.now(),
          durationSeconds: settings.durationSeconds,
        },
        settings,
      )
    }

    const onPreviewFivePm = (ev: Event) => {
      const detail = (ev as CustomEvent<{ usthadId?: string }>).detail
      const eligible = resolveEligibleUsthadForCurrentDevice()
      const targetUsthad =
        eligible?.usthad ??
        (detail?.usthadId
          ? OFFICIAL_CLASS_USTHADS.find(
              (u) => getCanonicalUsthadId(u.id) === getCanonicalUsthadId(detail.usthadId || ''),
            )
          : undefined)
      if (!targetUsthad) return
      const canonicalId = getCanonicalUsthadId(targetUsthad.id)
      const dateKey = getLocalDateKey(new Date())
      const settings = loadUsthadAlarmSettings(canonicalId)
      const allSlots = getUsthadEffectivePeriodsForDate(
        targetUsthad,
        dateKey,
        CURRENT_SEMESTER,
      ).filter((s) => !s.substitutedToUsthad)
      const submissions = loadPeriodAttendanceSubmissions()
      const pending = allSlots.filter(
        (slot) => !submissions[`${dateKey}__${slot.className}__${slot.periodIndex}`],
      )
      const previewSlots: UsthadEffectivePeriodSlot[] =
        pending.length > 0
          ? pending
          : allSlots.length > 0
            ? [allSlots[0]]
            : [
                {
                  className: targetUsthad.className || 'BS 3',
                  periodIndex: 1,
                  periodLabel: 'Period 1',
                  time: '08:00 – 08:45 am',
                  subject: 'فتح المعين',
                  teacher: targetUsthad.shortName || targetUsthad.name,
                  isSubstituteSlot: false,
                },
              ]
      const primary = previewSlots[0]
      const launchedNative = previewNativeAndroidAlarmPopup({
        alarmKind: 'five-pm-arabic',
        title: 'هل قمت بتدريس الحصة اليوم؟',
        body: `${primary.className} · ${primary.subject}`,
        usthadName: targetUsthad.name,
        classLabel: primary.className,
        periodLabel: primary.periodLabel,
        subject: primary.subject,
        timeRange: '5:00 PM Daily Check',
        durationSeconds: 30,
        ringtone: settings.ringtone,
        soundEnabled: settings.soundEnabled,
        vibrationEnabled: settings.vibrationEnabled,
      })
      if (launchedNative) return

      startRingingAlarm(
        {
          kind: 'five-pm-arabic',
          slotKey: `preview-fivepm-${Date.now()}`,
          usthadId: canonicalId,
          usthadStaffId: targetUsthad.staffId || '',
          usthadName: targetUsthad.name,
          roleHint: eligible?.roleHint ?? (targetUsthad.isPrincipalRole ? 'principal' : 'usthad'),
          startMinutes: 17 * 60,
          timeRange: '5:00 PM Daily Check',
          classes: previewSlots,
          startedAtMs: Date.now(),
          durationSeconds: 30,
        },
        settings,
      )
    }

    const onPreviewTenMinVoice = (ev: Event) => {
      const detail = (ev as CustomEvent<{ usthadId?: string }>).detail
      const eligible = resolveEligibleUsthadForCurrentDevice()
      const targetUsthad =
        eligible?.usthad ??
        (detail?.usthadId
          ? OFFICIAL_CLASS_USTHADS.find(
              (u) => getCanonicalUsthadId(u.id) === getCanonicalUsthadId(detail.usthadId || ''),
            )
          : undefined)
      if (!targetUsthad) return
      const canonicalId = getCanonicalUsthadId(targetUsthad.id)
      const dateKey = getLocalDateKey(new Date())
      const settings = loadUsthadAlarmSettings(canonicalId)
      const allSlots = getUsthadEffectivePeriodsForDate(
        targetUsthad,
        dateKey,
        CURRENT_SEMESTER,
      ).filter((s) => !s.substitutedToUsthad)
      const sampleSlot: UsthadEffectivePeriodSlot = allSlots[0] ?? {
        className: targetUsthad.className || 'BS 3',
        periodIndex: 1,
        periodLabel: 'Period 1',
        time: '08:00 – 08:45 am',
        subject: 'فتح المعين',
        teacher: targetUsthad.shortName || targetUsthad.name,
        isSubstituteSlot: false,
      }
      const launchedNative = previewNativeAndroidAlarmPopup({
        alarmKind: 'ten-min-reminder',
        title: `تذكير تسجيل الحضور • ${sampleSlot.className} (${sampleSlot.periodLabel})`,
        body: buildArabicTenMinAttendancePhrase(sampleSlot),
        usthadName: targetUsthad.name,
        classLabel: sampleSlot.className,
        periodLabel: sampleSlot.periodLabel,
        subject: sampleSlot.subject,
        timeRange: sampleSlot.time,
        durationSeconds: 20,
        ringtone: settings.ringtone,
        soundEnabled: settings.soundEnabled,
        vibrationEnabled: settings.vibrationEnabled,
      })
      if (launchedNative) return

      triggerTenMinOrbitReminder({
        slotKey: `preview-tenmin-${Date.now()}`,
        usthadId: canonicalId,
        usthadStaffId: targetUsthad.staffId || '',
        usthadName: targetUsthad.name,
        roleHint: eligible?.roleHint ?? (targetUsthad.isPrincipalRole ? 'principal' : 'usthad'),
        slot: sampleSlot,
        settings,
      })
    }

    window.addEventListener('ics-preview-class-alarm', onPreviewClassAlarm)
    window.addEventListener('ics-preview-five-pm-arabic', onPreviewFivePm)
    window.addEventListener('ics-preview-ten-min-orbit-voice', onPreviewTenMinVoice)
    return () => {
      window.removeEventListener('ics-preview-class-alarm', onPreviewClassAlarm)
      window.removeEventListener('ics-preview-five-pm-arabic', onPreviewFivePm)
      window.removeEventListener('ics-preview-ten-min-orbit-voice', onPreviewTenMinVoice)
    }
  }, [startRingingAlarm, triggerTenMinOrbitReminder])

  // Sync live Usthad schedule + alarm preferences + holiday windows to push server
  // so Class Start, +10m Reminder, and 5:00 PM Arabic Check fire when app is closed
  useEffect(() => {
    const eligible = resolveEligibleUsthadForCurrentDevice()
    if (!eligible) {
      // Phone Owner is NOT an Usthad/Principal (or no Phone Owner is set) -> clear any native Android alarms
      syncNativeAndroidUsthadAlarms({
        actorId: '',
        actorName: '',
        slots: [],
        holidays: [],
        settings: {
          classAlarmEnabled: false,
          tenMinOrbitVoiceEnabled: false,
          fivePmArabicCheckEnabled: false,
          soundEnabled: false,
          vibrationEnabled: false,
          ringtone: 'chime',
          durationSeconds: 30,
        },
      })
      return
    }
    const { usthad } = eligible
    const canonicalId = getCanonicalUsthadId(usthad.id)
    const todayKey = getLocalDateKey(new Date())
    const settings = loadUsthadAlarmSettings(canonicalId)
    const isOnLeaveToday = Boolean(getUsthadActiveLeaveForDate(usthad, todayKey))

    const rawSlots = isOnLeaveToday
      ? []
      : getUsthadEffectivePeriodsForDate(usthad, todayKey, CURRENT_SEMESTER).filter(
          (s) => !s.substitutedToUsthad,
        )
    const grouped: ServerUsthadAlarmSlotPayload[] = groupPeriodsByStartMinute(rawSlots).map(
      (g) => ({
        startMinutes: g.startMinutes,
        timeRange: g.timeRange,
        classes: g.classes.map((c) => ({
          className: c.className,
          periodIndex: c.periodIndex,
          periodLabel: c.isSubstituteSlot ? `${c.periodLabel} · Substitute` : c.periodLabel,
          subject: c.subject,
          ...(c.isSubstituteSlot ? { onlyForDateKey: todayKey } : {}),
        })),
      }),
    )

    const notices = loadCustomNotices()
    const holidays: ServerHolidayWindowPayload[] = []
    for (const nt of notices) {
      if (!nt.holidayMeta?.isOfficialHoliday) continue
      const win = parseOfficialHolidayWindow(nt.holidayMeta)
      if (!win) continue
      holidays.push({
        departureMs: win.departureMs,
        returnMs: win.returnMs,
        targetClasses: getNoticeTargetClasses(nt),
      })
    }

    const todaySubmissions = loadPeriodAttendanceSubmissions()
    const recordedTodayKeys = Array.from(
      new Set(
        Object.values(todaySubmissions)
          .filter((sub) => sub && sub.date === todayKey)
          .map((sub) => buildRecordedPeriodAlarmKey(sub.className, sub.periodIndex))
          .filter(Boolean),
      ),
    )

    const schedulePayload = {
      actorId: canonicalId,
      actorName: usthad.name,
      slots: grouped,
      holidays,
      recordedTodayDateKey: todayKey,
      recordedTodayKeys,
      settings: {
        classAlarmEnabled: settings.classAlarmEnabled,
        tenMinOrbitVoiceEnabled: settings.tenMinOrbitVoiceEnabled,
        fivePmArabicCheckEnabled: settings.fivePmArabicCheckEnabled,
        soundEnabled: settings.soundEnabled,
        vibrationEnabled: settings.vibrationEnabled,
        ringtone: settings.ringtone,
        durationSeconds: settings.durationSeconds,
        ...(isOnLeaveToday ? { onLeaveDateKey: todayKey } : {}),
      },
    }

    // 1. Sync to push server for remote FCM / iOS Home Screen Web Push delivery
    void syncUsthadAlarmScheduleToServer(schedulePayload)
    // 2. Sync to native Android hardware AlarmManager.setAlarmClock for exact closed-app / offline ringing
    syncNativeAndroidUsthadAlarms(schedulePayload)

    // 3. On Web / iOS PWA, softly prefetch today's Arabic +10m Orbit voices into IndexedDB so reminders play immediately
    if (isAndroidNativeApp() || !settings.tenMinOrbitVoiceEnabled) {
      return
    }
    const phrasesToPrefetch = Array.from(
      new Set([
        GENERIC_TEN_MIN_ARABIC_PHRASE,
        ...rawSlots.map((slot) => buildArabicTenMinAttendancePhrase(slot)),
      ]),
    ).slice(0, 8)
    let cancelled = false
    void (async () => {
      for (const phrase of phrasesToPrefetch) {
        if (cancelled) break
        const res = await fetchTtsSpeechAudio({
          text: phrase,
          language: 'ar',
          voiceName: 'Orbit',
          staticUrl: getBundledOrbitAlarmStaticUrl(phrase),
        })
        if (!res && getLastOrbitTtsFailureReason() === 'quota') {
          break
        }
        await new Promise((r) => window.setTimeout(r, 900))
      }
    })()
    return () => {
      cancelled = true
    }
  }, [scheduleVersion])

  // Core 1-second Evaluator:
  // 1) Exact Class Start Alarm
  // 2) +10 Minutes After Class Start Arabic Orbit Voice Attendance Reminder
  // 3) 5:00 PM Daily Arabic Pending-Attendance Check (نعم / لا) with 30s Alarm
  useEffect(() => {
    const evaluateNow = () => {
      // On Android APK, native AlarmManager + ClassAlarmActivity is the single unified alarm system
      // for both closed and open app states (Class Start, +10m Reminder, and 5:00 PM Arabic Check).
      // Skipping the WebView evaluator prevents duplicate in-app popups and re-firing on app open.
      const hasNativeAndroidScheduler =
        isAndroidNativeApp() &&
        typeof window !== 'undefined' &&
        typeof window.ICSNativeBridge?.scheduleUsthadAlarms === 'function'
      if (hasNativeAndroidScheduler) return

      const eligible = resolveEligibleUsthadForCurrentDevice()
      if (!eligible) return

      const now = new Date()
      // Auto-skip Fridays (weekly academy holiday)
      if (now.getDay() === 5) return

      const nowMs = now.getTime()
      const currentMinuteOfDay = now.getHours() * 60 + now.getMinutes()
      const currentSecondsOfDay = currentMinuteOfDay * 60 + now.getSeconds()
      const dateKey = getLocalDateKey(now)
      const { usthad, roleHint } = eligible
      const canonicalId = getCanonicalUsthadId(usthad.id)

      // Auto-skip all alarms while the Usthad is on registered leave
      if (getUsthadActiveLeaveForDate(usthad, dateKey)) return

      const settings = loadUsthadAlarmSettings(canonicalId)
      const scheduled = getUsthadEffectivePeriodsForDate(usthad, dateKey, CURRENT_SEMESTER).filter(
        (s) => !s.substitutedToUsthad,
      )
      if (scheduled.length === 0) return

      const grouped = groupPeriodsByStartMinute(scheduled)
      const firedSet = loadFiredKeysForDate(dateKey)
      const customNotices = loadCustomNotices()
      const submissions = loadPeriodAttendanceSubmissions()

      // 1) Exact Class Start Alarm (STRICTLY skip if attendance already recorded by Usthad or Class Leader)
      if (!activeAlarmRef.current && settings.classAlarmEnabled) {
        for (const group of grouped) {
          const slotStartSeconds = group.startMinutes * 60
          const elapsedSec = currentSecondsOfDay - slotStartSeconds
          if (elapsedSec < 0 || elapsedSec >= ALARM_GRACE_WINDOW_SECONDS) continue

          const slotKey = `${dateKey}__${canonicalId}__${group.startMinutes}`
          if (firedSet.has(slotKey)) continue

          const activeUnrecordedClasses = group.classes.filter((clsSlot) => {
            const closure = getActiveAcademyClosure(customNotices, clsSlot.className, nowMs)
            if (closure.isClosed) return false
            return !isPeriodAttendanceRecorded(submissions, dateKey, clsSlot.className, clsSlot.periodIndex)
          })

          if (activeUnrecordedClasses.length === 0) {
            markFiredKeyForDate(dateKey, slotKey)
            continue
          }

          markFiredKeyForDate(dateKey, slotKey)
          // Native Android AlarmManager already fires ClassAlarmActivity with the ICS Academy app chime
          if (hasNativeAndroidScheduler) {
            return
          }
          startRingingAlarm(
            {
              kind: 'class-start',
              slotKey,
              usthadId: canonicalId,
              usthadStaffId: usthad.staffId || '',
              usthadName: usthad.name,
              roleHint,
              startMinutes: group.startMinutes,
              timeRange: group.timeRange,
              classes: activeUnrecordedClasses,
              startedAtMs: nowMs,
              durationSeconds: settings.durationSeconds,
            },
            settings,
          )
          return
        }
      }

      // 2) +10 Minutes After Class Start: Arabic Orbit Voice Attendance Reminder
      // STRICTLY skip if attendance for this period is already recorded by Usthad or Class Leader
      if (settings.tenMinOrbitVoiceEnabled) {
        for (const group of grouped) {
          const tenMinTriggerSeconds = (group.startMinutes + 10) * 60
          const elapsedSec = currentSecondsOfDay - tenMinTriggerSeconds
          if (elapsedSec < 0 || elapsedSec >= TEN_MIN_VOICE_GRACE_SECONDS) continue

          const tenMinKey = `tenmin__${dateKey}__${canonicalId}__${group.startMinutes}`
          if (firedSet.has(tenMinKey)) continue

          const pendingClasses = group.classes.filter((clsSlot) => {
            const closure = getActiveAcademyClosure(customNotices, clsSlot.className, nowMs)
            if (closure.isClosed) return false
            return !isPeriodAttendanceRecorded(submissions, dateKey, clsSlot.className, clsSlot.periodIndex)
          })

          markFiredKeyForDate(dateKey, tenMinKey)
          if (pendingClasses.length > 0) {
            triggerTenMinOrbitReminder({
              slotKey: tenMinKey,
              usthadId: canonicalId,
              usthadStaffId: usthad.staffId || '',
              usthadName: usthad.name,
              roleHint,
              slot: pendingClasses[0],
              settings,
            })
            break
          }
        }
      }

      // 3) 5:00 PM Daily Arabic Pending-Attendance Check (نعم / لا) with 30s Alarm
      // STRICTLY fires ONLY when at least one of this Usthad's periods today is still unrecorded
      if (!activeAlarmRef.current && settings.fivePmArabicCheckEnabled && now.getHours() === 17) {
        const fivePmKey = `fivepm__${dateKey}__${canonicalId}`
        if (!firedSet.has(fivePmKey)) {
          const pendingSlots = scheduled.filter((clsSlot) => {
            const closure = getActiveAcademyClosure(customNotices, clsSlot.className, nowMs)
            if (closure.isClosed) return false
            return !isPeriodAttendanceRecorded(submissions, dateKey, clsSlot.className, clsSlot.periodIndex)
          })

          markFiredKeyForDate(dateKey, fivePmKey)
          if (pendingSlots.length > 0 && !hasNativeAndroidScheduler) {
            startRingingAlarm(
              {
                kind: 'five-pm-arabic',
                slotKey: fivePmKey,
                usthadId: canonicalId,
                usthadStaffId: usthad.staffId || '',
                usthadName: usthad.name,
                roleHint,
                startMinutes: 17 * 60,
                timeRange: '5:00 PM Daily Check',
                classes: pendingSlots,
                startedAtMs: nowMs,
                durationSeconds: 30,
              },
              settings,
            )
          }
        }
      }
    }

    const triggerPushAlarmPopup = (rawPayload?: {
      alarmKind?: string
      classLabel?: string
      periodLabel?: string
      subject?: string
      timeRange?: string
      href?: string
      durationSeconds?: number
      notificationId?: string
    }) => {
      const eligible = resolveEligibleUsthadForCurrentDevice()
      if (!eligible) {
        evaluateNow()
        return
      }
      const { usthad, roleHint } = eligible
      const canonicalId = getCanonicalUsthadId(usthad.id)
      const settings = loadUsthadAlarmSettings(canonicalId)
      const now = new Date()
      const dateKey = getLocalDateKey(now)
      const rawKind = (rawPayload?.alarmKind || '').trim()

      // Strictly respect user alarm settings & Usthad leave status even for incoming push popups
      if (getUsthadActiveLeaveForDate(usthad, dateKey)) {
        return
      }
      if (rawKind === 'five-pm-arabic') {
        if (!settings.fivePmArabicCheckEnabled) return
      } else if (rawKind === 'ten-min-reminder') {
        if (!settings.tenMinOrbitVoiceEnabled) return
      } else {
        if (!settings.classAlarmEnabled) return
      }

      const scheduled = getUsthadEffectivePeriodsForDate(usthad, dateKey, CURRENT_SEMESTER).filter(
        (s) => !s.substitutedToUsthad,
      )
      const submissions = loadPeriodAttendanceSubmissions()

      // Extract class & period hints from href if present
      let hintClass = ''
      let hintPeriod = 0
      const hrefStr = rawPayload?.href || ''
      const qIdx = hrefStr.indexOf('?')
      if (qIdx >= 0) {
        const params = new URLSearchParams(hrefStr.slice(qIdx + 1))
        hintClass = (params.get('class') || '').trim()
        hintPeriod = Number.parseInt(params.get('period') || '0', 10) || 0
      }

      const customNotices = loadCustomNotices()
      const nowMs = now.getTime()

      if (rawKind === 'five-pm-arabic') {
        const pendingSlots = scheduled.filter((clsSlot) => {
          const closure = getActiveAcademyClosure(customNotices, clsSlot.className, nowMs)
          if (closure.isClosed) return false
          return !isPeriodAttendanceRecorded(submissions, dateKey, clsSlot.className, clsSlot.periodIndex)
        })
        // STRICT RULE: 5:00 PM alarm ONLY rings if at least one teaching period today is still unrecorded
        if (pendingSlots.length === 0) {
          return
        }
        startRingingAlarm(
          {
            kind: 'five-pm-arabic',
            slotKey: rawPayload?.notificationId || `push_fivepm_${dateKey}_${Date.now()}`,
            usthadId: canonicalId,
            usthadStaffId: usthad.staffId || '',
            usthadName: usthad.name,
            roleHint,
            startMinutes: 17 * 60,
            timeRange: '5:00 PM Daily Check',
            classes: pendingSlots,
            startedAtMs: Date.now(),
            durationSeconds: 30,
          },
          settings,
        )
        return
      }

      const matchedSlot =
        scheduled.find(
          (s) =>
            (!hintClass || s.className.toLowerCase() === hintClass.toLowerCase()) &&
            (!hintPeriod || s.periodIndex === hintPeriod),
        ) ||
        scheduled[0] || {
          className: hintClass || rawPayload?.classLabel || usthad.className || 'BS 3',
          periodIndex: hintPeriod || 1,
          periodLabel: rawPayload?.periodLabel || 'Period 1',
          time: rawPayload?.timeRange || 'Class Time',
          subject: rawPayload?.subject || 'Scheduled Class',
          teacher: usthad.shortName || usthad.name,
          isSubstituteSlot: false,
        }

      // STRICT RULE: Skip both +10 min Arabic Orbit voice and class-start alarm if attendance is already recorded
      if (isPeriodAttendanceRecorded(submissions, dateKey, matchedSlot.className, matchedSlot.periodIndex)) {
        return
      }

      if (rawKind === 'ten-min-reminder') {
        triggerTenMinOrbitReminder({
          slotKey: rawPayload?.notificationId || `push_tenmin_${dateKey}_${Date.now()}`,
          usthadId: canonicalId,
          usthadStaffId: usthad.staffId || '',
          usthadName: usthad.name,
          roleHint,
          slot: matchedSlot,
          settings,
        })
        return
      }

      startRingingAlarm(
        {
          kind: 'class-start',
          slotKey: rawPayload?.notificationId || `push_class_${dateKey}_${Date.now()}`,
          usthadId: canonicalId,
          usthadStaffId: usthad.staffId || '',
          usthadName: usthad.name,
          roleHint,
          startMinutes: parseTimetableStartMinutes(matchedSlot.time) || now.getHours() * 60 + now.getMinutes(),
          timeRange: rawPayload?.timeRange || matchedSlot.time || 'Class Time',
          classes: [matchedSlot],
          startedAtMs: Date.now(),
          durationSeconds:
            rawPayload?.durationSeconds && rawPayload.durationSeconds >= 10
              ? rawPayload.durationSeconds
              : settings.durationSeconds,
        },
        settings,
      )
    }

    const inspectHashForAlarmPopup = () => {
      if (typeof window === 'undefined') return
      const hash = window.location.hash || ''
      if (!hash.includes('alarmPopup=1')) return
      const qIdx = hash.indexOf('?')
      if (qIdx < 0) return
      const params = new URLSearchParams(hash.slice(qIdx + 1))
      if (params.get('alarmPopup') !== '1') return
      const alarmKind = params.get('alarmKind') || 'class-start'
      // Remove alarmPopup flag from URL hash so refreshing doesn't re-trigger
      params.delete('alarmPopup')
      params.delete('alarmKind')
      const cleanQuery = params.toString()
      const cleanHash = `${hash.slice(0, qIdx)}${cleanQuery ? `?${cleanQuery}` : ''}`
      try {
        window.history.replaceState(null, '', cleanHash || '#usthad-attendance')
      } catch {
        // Ignore history errors
      }
      // On Android APK, never re-open a WebView alarm when returning from a closed-app alarm/notification.
      if (isAndroidNativeApp()) return
      triggerPushAlarmPopup({
        alarmKind,
        href: hash,
      })
    }

    const onClassAlarmPush = (ev: Event) => {
      const detail = (ev as CustomEvent<{
        alarmKind?: string
        classLabel?: string
        periodLabel?: string
        subject?: string
        timeRange?: string
        href?: string
        durationSeconds?: number
        notificationId?: string
      }>).detail
      // On Android APK, native ClassAlarmActivity already shows the unified popup & plays the
      // alarm tone for all alarm kinds (class-start, ten-min-reminder, five-pm-arabic).
      if (isAndroidNativeApp()) {
        return
      }
      if (detail && (detail.alarmKind || detail.href || detail.subject)) {
        triggerPushAlarmPopup(detail)
      } else {
        evaluateNow()
      }
    }

    const onNotificationNavigate = (ev: Event) => {
      const detail = (ev as CustomEvent<ParsedNotificationTarget>).detail
      if (!detail || !detail.alarmPopup) return
      if (isAndroidNativeApp()) return
      triggerPushAlarmPopup({
        alarmKind: detail.alarmKind || 'class-start',
        href: detail.href,
      })
    }

    evaluateNow()
    inspectHashForAlarmPopup()
    const intervalId = window.setInterval(evaluateNow, 1000)
    const onWake = () => {
      if (document.visibilityState === 'visible') {
        evaluateNow()
        inspectHashForAlarmPopup()
      }
    }
    window.addEventListener('focus', onWake)
    window.addEventListener('hashchange', inspectHashForAlarmPopup)
    document.addEventListener('visibilitychange', onWake)
    window.addEventListener('ics-class-alarm-push', onClassAlarmPush)
    window.addEventListener('ics-notification-navigate', onNotificationNavigate)

    return () => {
      window.clearInterval(intervalId)
      window.removeEventListener('focus', onWake)
      window.removeEventListener('hashchange', inspectHashForAlarmPopup)
      document.removeEventListener('visibilitychange', onWake)
      window.removeEventListener('ics-class-alarm-push', onClassAlarmPush)
      window.removeEventListener('ics-notification-navigate', onNotificationNavigate)
    }
  }, [scheduleVersion, startRingingAlarm, triggerTenMinOrbitReminder])

  // Clean up audio & timers if component unmounts
  useEffect(() => {
    return () => {
      stopAlarmAudioAndTimers()
      stopVoiceAudio()
    }
  }, [stopAlarmAudioAndTimers, stopVoiceAudio])

  const handleOpenClassAttendance = useCallback(
    (action: 'mark' | 'not_held' = 'mark') => {
      const alarm = activeAlarmRef.current
      if (!alarm) return
      const targetSlot = alarm.classes[selectedClassIndex] || alarm.classes[0]
      dismissAlarm()
      if (!targetSlot) return

      navigateToUsthadPeriodAttendance({
        slot: targetSlot,
        timeRange: alarm.timeRange,
        usthadId: alarm.usthadId,
        usthadStaffId: alarm.usthadStaffId,
        roleHint: alarm.roleHint,
        action,
      })
    },
    [dismissAlarm, selectedClassIndex],
  )

  // Keep alarms, Orbit voice, and notifications strictly outside the app UI (system/native layer only) —
  // never render a separate top notification banner inside the app screen.
  if (typeof document === 'undefined' || isAndroidNativeApp()) {
    return null
  }

  return createPortal(
    <>

      {/* Full-Screen Class-Start Alarm OR 5:00 PM Arabic Check (نعم / لا) */}
      {activeAlarm && (() => {
        const focusedSlot = activeAlarm.classes[selectedClassIndex] || activeAlarm.classes[0]
        const isFivePmArabic = activeAlarm.kind === 'five-pm-arabic'
        const isArabicSubject = focusedSlot ? /[\u0600-\u06FF]/.test(focusedSlot.subject) : false
        const formattedCountdown = `00:${String(remainingSeconds).padStart(2, '0')}`
        const combinedClassTitle =
          activeAlarm.classes.length > 1
            ? activeAlarm.classes.map((c) => `Class ${c.className}`).join(' & ')
            : `Class ${focusedSlot?.className || ''}`

        return (
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="ics-class-alarm-heading"
            className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-950/88 px-4 py-6 backdrop-blur-md"
          >
            <div
              dir={isFivePmArabic ? 'rtl' : 'ltr'}
              className="w-full max-w-md overflow-hidden rounded-[28px] border border-white/12 bg-[#0B131B] text-white shadow-2xl"
            >
              {/* Top Countdown & Ringing Pulse Band */}
              <div className="flex items-center justify-between border-b border-white/10 bg-[#0E1B26] px-5 py-4">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    className={cn(
                      'relative flex size-10 shrink-0 items-center justify-center rounded-2xl',
                      isFivePmArabic
                        ? 'bg-emerald-500/20 text-emerald-400'
                        : 'bg-[#0095F6]/20 text-[#38B6FF]',
                    )}
                  >
                    <span
                      className={cn(
                        'absolute inset-0 animate-ping rounded-2xl',
                        isFivePmArabic ? 'bg-emerald-500/30' : 'bg-[#0095F6]/30',
                      )}
                    />
                    <AlarmClock className="relative size-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p
                      className={cn(
                        'text-[11px] font-bold',
                        isFivePmArabic
                          ? 'font-arabic text-emerald-400'
                          : 'tracking-[0.18em] text-[#38B6FF] uppercase',
                      )}
                    >
                      {isFivePmArabic
                        ? 'تذكير الحضور اليومي · ٥:٠٠ مساءً'
                        : focusedSlot?.isSubstituteSlot
                          ? 'Substitute Class Alarm'
                          : 'Class Time Alarm'}
                    </p>
                    <p className="truncate text-xs text-slate-300">
                      {activeAlarm.usthadName}
                      {!isFivePmArabic && focusedSlot?.isSubstituteSlot && focusedSlot.assignedBy
                        ? ` · Assigned by ${focusedSlot.assignedBy}`
                        : ''}
                    </p>
                  </div>
                </div>

                <div dir="ltr" className="shrink-0 text-right">
                  <p className="font-mono text-2xl font-bold tracking-tight text-white tabular-nums">
                    {formattedCountdown}
                  </p>
                  <p className="text-[10px] font-medium text-slate-400">
                    {isFivePmArabic
                      ? `ينتهي خلال ${activeAlarm.durationSeconds} ثانية`
                      : `Auto-stops in ${activeAlarm.durationSeconds}s`}
                  </p>
                </div>
              </div>

              {/* Period & Subject Details */}
              <div className="px-6 py-6 text-center">
                {isFivePmArabic ? (
                  <>
                    <h2
                      id="ics-class-alarm-heading"
                      className="font-arabic text-balance text-2xl font-bold leading-relaxed text-white sm:text-3xl"
                    >
                      هل قمت بتدريس الحصة اليوم؟
                    </h2>
                    <p className="mt-2 font-arabic text-xs leading-relaxed text-slate-300">
                      يوجد تسجيل حضور معلق لهذا اليوم. اختر (نعم) لتسجيل الحضور أو (لا) لتحديد عدم إقامة الحصة.
                    </p>

                    {focusedSlot && (
                      <div
                        dir="ltr"
                        className="mt-4 rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3 text-center"
                      >
                        <p className="font-mono text-[11px] font-semibold text-[#38B6FF]">
                          Class {focusedSlot.className} · {focusedSlot.periodLabel} · {focusedSlot.time}
                        </p>
                        <p
                          dir={isArabicSubject ? 'rtl' : 'ltr'}
                          className={cn(
                            'mt-1 text-base font-bold text-white',
                            isArabicSubject ? 'font-arabic text-lg' : 'font-display',
                          )}
                        >
                          {focusedSlot.subject}
                        </p>
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <div className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-[#38B6FF]">
                      <Clock className="size-3.5" aria-hidden="true" />
                      <span>
                        {combinedClassTitle} · {focusedSlot?.periodLabel} · {activeAlarm.timeRange}
                      </span>
                    </div>

                    <h2
                      id="ics-class-alarm-heading"
                      dir={isArabicSubject ? 'rtl' : 'ltr'}
                      className={cn(
                        'mt-3 text-balance font-bold text-white',
                        isArabicSubject
                          ? 'font-arabic text-3xl leading-relaxed'
                          : 'font-display text-2xl leading-snug',
                      )}
                    >
                      {focusedSlot?.subject || 'Scheduled Class Period'}
                    </h2>
                  </>
                )}

                {activeAlarm.classes.length > 1 && (
                  <div
                    dir="ltr"
                    className="mt-4 flex flex-wrap items-center justify-center gap-2"
                  >
                    {activeAlarm.classes.map((cls, idx) => (
                      <button
                        key={`${cls.className}-${cls.periodIndex}`}
                        type="button"
                        onClick={() => setSelectedClassIndex(idx)}
                        className={cn(
                          'min-h-[36px] rounded-xl px-3 py-1.5 font-mono text-xs font-semibold transition-colors',
                          idx === selectedClassIndex
                            ? 'bg-[#0095F6] text-white'
                            : 'bg-white/10 text-slate-200 hover:bg-white/15',
                        )}
                      >
                        {cls.className} · P{cls.periodIndex}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Action Buttons */}
              <div className="flex flex-col gap-3 border-t border-white/10 bg-[#091017] px-5 py-5">
                {isFivePmArabic ? (
                  <>
                    <div className="grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => handleOpenClassAttendance('mark')}
                        className="flex min-h-[54px] w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-4 font-arabic text-lg font-bold text-white shadow-lg transition-transform active:scale-[0.98] hover:bg-emerald-500"
                      >
                        <Check className="size-5 shrink-0 stroke-[2.75]" aria-hidden="true" />
                        <span>نعم</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleOpenClassAttendance('not_held')}
                        className="flex min-h-[54px] w-full items-center justify-center gap-2 rounded-2xl bg-red-600 px-4 font-arabic text-lg font-bold text-white shadow-lg transition-transform active:scale-[0.98] hover:bg-red-500"
                      >
                        <X className="size-5 shrink-0 stroke-[2.75]" aria-hidden="true" />
                        <span>لا</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={dismissAlarm}
                      className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl bg-white/10 px-5 font-arabic text-xs font-semibold text-slate-200 transition-colors active:scale-[0.98] hover:bg-white/16"
                    >
                      <BellOff className="size-4 shrink-0" aria-hidden="true" />
                      <span>إيقاف المنبه الآن</span>
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => handleOpenClassAttendance('mark')}
                      className="flex min-h-[52px] w-full items-center justify-center gap-2.5 rounded-2xl bg-[#0095F6] px-5 text-sm font-semibold text-white shadow-lg transition-transform active:scale-[0.98] hover:bg-[#0086E0]"
                    >
                      <ClipboardCheck className="size-5 shrink-0" aria-hidden="true" />
                      <span>
                        Open Class Attendance
                        {activeAlarm.classes.length > 1 && focusedSlot
                          ? ` (${focusedSlot.className})`
                          : ''}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={dismissAlarm}
                      className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-2xl bg-white/10 px-5 text-sm font-semibold text-white transition-colors active:scale-[0.98] hover:bg-white/16"
                    >
                      <BellOff className="size-4 shrink-0" aria-hidden="true" />
                      <span>Stop Alarm</span>
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        )
      })()}
    </>,
    document.body,
  )
}
