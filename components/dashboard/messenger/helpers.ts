import {
  ACADEMY_PRINCIPAL,
  CLASS_USTHADS,
  OFFICIAL_CLASS_USTHADS,
  ensureCleanLaunchStorage,
  getCanonicalUsthadId,
  students,
} from '@/components/dashboard/data'
import { sanitizeRtdbKey } from '@/src/lib/firebase'
import type {
  ChatLockConfig,
  ChatMessage,
  ChatRoomMeta,
  ChatUserSettings,
  MessengerRole,
} from '@/components/dashboard/messenger/types'

export const LOCAL_CHAT_MESSAGES_KEY = 'ics_campus_messenger_messages_v2'
export const LOCAL_CHAT_META_KEY = 'ics_campus_messenger_meta_v2'
export const LOCAL_CHAT_SETTINGS_KEY = 'ics_campus_chat_settings_v1'
export const QUICK_REACTIONS = ['👍', '❤️', '🤲', '📚', '✅', '🌟'] as const

export const DEFAULT_CHAT_LOCK_CONFIG: ChatLockConfig = {
  enabled: false,
  passcodeHash: '',
  autoLockOnLeave: true,
  updatedAtMs: 0,
}

export function getChatLockStorageKey(actorId: string): string {
  return `ics_chat_lock_v1_${String(actorId || '').trim()}`
}

export function sanitizeChatLockConfig(raw: unknown): ChatLockConfig {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_CHAT_LOCK_CONFIG }
  const obj = raw as Partial<ChatLockConfig>
  const passcodeHash = typeof obj.passcodeHash === 'string' ? obj.passcodeHash.trim() : ''
  const enabled = Boolean(obj.enabled && passcodeHash)
  const autoLockOnLeave =
    typeof obj.autoLockOnLeave === 'boolean' ? obj.autoLockOnLeave : true
  const updatedAtMs =
    typeof obj.updatedAtMs === 'number' && Number.isFinite(obj.updatedAtMs)
      ? Math.max(0, Math.floor(obj.updatedAtMs))
      : 0
  return {
    enabled,
    passcodeHash: enabled ? passcodeHash : '',
    autoLockOnLeave,
    updatedAtMs,
  }
}

export function loadChatLockConfig(actorId: string): ChatLockConfig {
  if (typeof window === 'undefined' || !actorId) return { ...DEFAULT_CHAT_LOCK_CONFIG }
  try {
    const raw = window.localStorage.getItem(getChatLockStorageKey(actorId))
    if (!raw) return { ...DEFAULT_CHAT_LOCK_CONFIG }
    return sanitizeChatLockConfig(JSON.parse(raw))
  } catch {
    return { ...DEFAULT_CHAT_LOCK_CONFIG }
  }
}

export function saveChatLockConfig(actorId: string, config: ChatLockConfig): void {
  if (typeof window === 'undefined' || !actorId) return
  try {
    const clean = sanitizeChatLockConfig(config)
    window.localStorage.setItem(getChatLockStorageKey(actorId), JSON.stringify(clean))
  } catch {
    // Ignore storage quota errors
  }
}

export const DEFAULT_CHAT_SETTINGS: ChatUserSettings = {
  showOnlineStatus: true,
  sendReadReceipts: true,
  enterToSend: true,
  soundEffects: true,
  chatFontSize: 'medium',
  chatWallpaper: 'default',
  defaultImageQuality: 'standard',
}

export function loadChatSettings(): ChatUserSettings {
  if (typeof window === 'undefined') return DEFAULT_CHAT_SETTINGS
  try {
    const raw = window.localStorage.getItem(LOCAL_CHAT_SETTINGS_KEY)
    if (!raw) return DEFAULT_CHAT_SETTINGS
    const parsed = JSON.parse(raw) as Partial<ChatUserSettings>
    return {
      showOnlineStatus:
        typeof parsed.showOnlineStatus === 'boolean'
          ? parsed.showOnlineStatus
          : DEFAULT_CHAT_SETTINGS.showOnlineStatus,
      sendReadReceipts:
        typeof parsed.sendReadReceipts === 'boolean'
          ? parsed.sendReadReceipts
          : DEFAULT_CHAT_SETTINGS.sendReadReceipts,
      enterToSend:
        typeof parsed.enterToSend === 'boolean'
          ? parsed.enterToSend
          : DEFAULT_CHAT_SETTINGS.enterToSend,
      soundEffects:
        typeof parsed.soundEffects === 'boolean'
          ? parsed.soundEffects
          : DEFAULT_CHAT_SETTINGS.soundEffects,
      chatFontSize:
        parsed.chatFontSize === 'small' ||
        parsed.chatFontSize === 'medium' ||
        parsed.chatFontSize === 'large'
          ? parsed.chatFontSize
          : DEFAULT_CHAT_SETTINGS.chatFontSize,
      chatWallpaper:
        parsed.chatWallpaper === 'default' ||
        parsed.chatWallpaper === 'pitch_dark' ||
        parsed.chatWallpaper === 'soft_mint' ||
        parsed.chatWallpaper === 'warm_slate'
          ? parsed.chatWallpaper
          : DEFAULT_CHAT_SETTINGS.chatWallpaper,
      defaultImageQuality:
        parsed.defaultImageQuality === 'hd' || parsed.defaultImageQuality === 'standard'
          ? parsed.defaultImageQuality
          : DEFAULT_CHAT_SETTINGS.defaultImageQuality,
    }
  } catch {
    return DEFAULT_CHAT_SETTINGS
  }
}

export function playSubtleSendSound() {
  if (typeof window === 'undefined') return
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(520, ctx.currentTime)
    osc.frequency.exponentialRampToValueAtTime(740, ctx.currentTime + 0.06)
    gain.gain.setValueAtTime(0.04, ctx.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.07)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start()
    osc.stop(ctx.currentTime + 0.07)
  } catch {
    // Ignore audio context restrictions
  }
}

export const CHAT_SYNC_BASES = [
  '/api/campus/chat',
  'https://ais-pre-rhfqjrwneaewkmnanoof2j-896319436298.asia-east1.run.app/api/campus/chat',
  'https://ais-dev-rhfqjrwneaewkmnanoof2j-896319436298.asia-east1.run.app/api/campus/chat',
]

export function getOrderedChatSyncBases(): string[] {
  if (typeof window === 'undefined') return ['/api/campus/chat']
  const isCapacitorOrLocal =
    Boolean((window as unknown as { ICSNativeBridge?: unknown }).ICSNativeBridge) ||
    window.location.protocol === 'capacitor:' ||
    (window.location.hostname === 'localhost' && /Android/i.test(navigator.userAgent))

  if (isCapacitorOrLocal) {
    return [
      'https://ais-pre-rhfqjrwneaewkmnanoof2j-896319436298.asia-east1.run.app/api/campus/chat',
      'https://ais-dev-rhfqjrwneaewkmnanoof2j-896319436298.asia-east1.run.app/api/campus/chat',
      '/api/campus/chat',
    ]
  }
  return CHAT_SYNC_BASES
}

export function sanitizeFirestoreDocId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128) || 'doc'
}

export async function prepareMediaUrlForFirestore(
  mediaType: ChatMessage['mediaType'],
  mediaUrl?: string,
): Promise<string | undefined> {
  if (!mediaUrl || mediaUrl.startsWith('blob:')) return undefined
  if (mediaUrl.length <= 720000) return mediaUrl
  if (
    mediaType === 'image' &&
    mediaUrl.startsWith('data:image/') &&
    typeof window !== 'undefined'
  ) {
    const attemptCompress = (maxDim: number, quality: number) =>
      new Promise<string | undefined>((resolve) => {
        const img = new window.Image()
        img.onload = () => {
          try {
            const w = Math.max(1, img.naturalWidth || img.width || 1280)
            const h = Math.max(1, img.naturalHeight || img.height || 960)
            const scale = Math.max(w, h) > maxDim ? maxDim / Math.max(w, h) : 1
            const canvas = document.createElement('canvas')
            canvas.width = Math.max(1, Math.round(w * scale))
            canvas.height = Math.max(1, Math.round(h * scale))
            const ctx = canvas.getContext('2d')
            if (!ctx) {
              resolve(undefined)
              return
            }
            ctx.imageSmoothingEnabled = true
            ctx.imageSmoothingQuality = 'high'
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
            const compressed = canvas.toDataURL('image/jpeg', quality)
            resolve(compressed.length <= 740000 ? compressed : undefined)
          } catch {
            resolve(undefined)
          }
        }
        img.onerror = () => resolve(undefined)
        img.src = mediaUrl
      })
    const firstPass = await attemptCompress(1440, 0.76)
    if (firstPass) return firstPass
    return attemptCompress(960, 0.65)
  }
  return undefined
}

export function extractActorIdsFromRtdb(
  mapVal: unknown,
  arrayVal: unknown,
  fallbackSenderId?: string,
): string[] {
  const out = new Set<string>()
  if (mapVal && typeof mapVal === 'object' && !Array.isArray(mapVal)) {
    for (const [k, v] of Object.entries(mapVal as Record<string, unknown>)) {
      if (v) out.add(String(k))
    }
  }
  if (Array.isArray(arrayVal)) {
    for (const item of arrayVal) {
      if (item) out.add(String(item))
    }
  }
  if (fallbackSenderId) {
    out.add(String(fallbackSenderId))
  }
  return Array.from(out)
}

export function stripUndefinedForRtdb<T>(value: T): T {
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => stripUndefinedForRtdb(item)) as unknown as T
  }
  if (value && typeof value === 'object') {
    const clean: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        clean[k] = stripUndefinedForRtdb(v)
      }
    }
    return clean as T
  }
  return value
}

export function buildFirestoreChatMessagePayload(msg: ChatMessage, safeMediaUrl?: string) {
  const senderKey = sanitizeRtdbKey(msg.senderId)
  const deliveredList =
    Array.isArray(msg.deliveredTo) && msg.deliveredTo.length > 0
      ? msg.deliveredTo.slice(0, 300)
      : [msg.senderId]
  const deliveredToMap: Record<string, boolean> = {}
  for (const id of deliveredList) {
    deliveredToMap[sanitizeRtdbKey(id)] = true
  }
  deliveredToMap[senderKey] = true

  const readList =
    Array.isArray(msg.readBy) && msg.readBy.length > 0 ? msg.readBy.slice(0, 300) : [msg.senderId]
  const readByMap: Record<string, boolean> = {}
  for (const id of readList) {
    readByMap[sanitizeRtdbKey(id)] = true
  }
  readByMap[senderKey] = true

  const starredByMap: Record<string, boolean> = {}
  if (Array.isArray(msg.starredBy)) {
    for (const id of msg.starredBy.slice(0, 300)) {
      starredByMap[sanitizeRtdbKey(id)] = true
    }
  }

  const deletedForMap: Record<string, boolean> = {}
  if (Array.isArray(msg.deletedFor)) {
    for (const id of msg.deletedFor.slice(0, 300)) {
      deletedForMap[sanitizeRtdbKey(id)] = true
    }
  }

  const payload: Record<string, unknown> = {
    id: msg.id,
    campusId: 'ics-academy',
    roomId: msg.roomId.slice(0, 160),
    senderId: msg.senderId,
    senderName: (msg.senderName || 'Campus Member').slice(0, 120),
    senderRole: msg.senderRole,
    text: (msg.text || '').slice(0, 8000),
    mediaType: msg.mediaType,
    reactions: msg.reactions || {},
    deliveredToMap,
    deliveredAtMap:
      msg.deliveredAtMap && typeof msg.deliveredAtMap === 'object' ? msg.deliveredAtMap : {},
    readByMap,
    readAtMap: msg.readAtMap && typeof msg.readAtMap === 'object' ? msg.readAtMap : {},
    starredByMap,
    isForwarded: Boolean(msg.isForwarded),
    deletedForMap,
    isDeleted: Boolean(msg.isDeleted),
    createdAtMs: Math.floor(msg.createdAtMs || Date.now()),
  }

  if (msg.senderBadge) payload.senderBadge = msg.senderBadge.slice(0, 80)
  if (safeMediaUrl && safeMediaUrl.length <= 750000) payload.mediaUrl = safeMediaUrl
  if (msg.mediaName) payload.mediaName = msg.mediaName.slice(0, 200)
  if (msg.mediaSizeLabel) payload.mediaSizeLabel = msg.mediaSizeLabel.slice(0, 64)
  if (typeof msg.mediaDurationSec === 'number') {
    payload.mediaDurationSec = Math.max(0, Math.min(3600, Math.round(msg.mediaDurationSec)))
  }
  if (msg.imageQuality === 'standard' || msg.imageQuality === 'hd') {
    payload.imageQuality = msg.imageQuality
  }
  if (msg.imageDimensions) payload.imageDimensions = msg.imageDimensions.slice(0, 40)
  if (msg.replyTo) {
    payload.replyTo = {
      messageId: String(msg.replyTo.messageId).slice(0, 128),
      senderName: String(msg.replyTo.senderName).slice(0, 120),
      previewText: String(msg.replyTo.previewText).slice(0, 200),
    }
  }
  if (msg.callMeta) {
    payload.callMeta = stripUndefinedForRtdb(msg.callMeta)
  }
  if (msg.locationMeta) {
    payload.locationMeta = {
      label: String(msg.locationMeta.label || 'Shared Location').slice(0, 140),
      ...(msg.locationMeta.address
        ? { address: String(msg.locationMeta.address).slice(0, 220) }
        : {}),
      latitude: Number(msg.locationMeta.latitude) || 0,
      longitude: Number(msg.locationMeta.longitude) || 0,
    }
  }
  if (msg.contactMeta) {
    payload.contactMeta = {
      actorId: String(msg.contactMeta.actorId || '').slice(0, 64),
      name: String(msg.contactMeta.name || 'Campus Member').slice(0, 120),
      role: msg.contactMeta.role,
      ...(msg.contactMeta.subtitle
        ? { subtitle: String(msg.contactMeta.subtitle).slice(0, 120) }
        : {}),
      ...(msg.contactMeta.avatarUrl
        ? { avatarUrl: String(msg.contactMeta.avatarUrl).slice(0, 500) }
        : {}),
    }
  }
  if (msg.pollMeta) {
    payload.pollMeta = {
      question: String(msg.pollMeta.question || '').slice(0, 240),
      options: msg.pollMeta.options.slice(0, 8).map((o) => ({
        id: String(o.id),
        text: String(o.text).slice(0, 120),
      })),
      allowMultiple: Boolean(msg.pollMeta.allowMultiple),
      votes: msg.pollMeta.votes || {},
    }
  }
  return stripUndefinedForRtdb(payload)
}

export function makeDirectRoomId(idA: string, idB: string): string {
  const sorted = [idA.trim(), idB.trim()].sort()
  return `direct__${sorted[0]}__${sorted[1]}`
}

export function makeBatchRoomId(className: string): string {
  const clean = className.split('•')[0].replace(/^Class\s+/i, '').trim()
  return `batch_group__${clean}`
}

export const STAFF_ROOM_ID = 'staff_group__usthads'

/**
 * Generates a valid, playable short WAV data URL for synthesized voice notes
 * when browser MediaRecorder is unavailable or blocked inside a sandboxed preview.
 */
export function createSynthesizedVoiceWavDataUrl(durationSec = 4): string {
  const sampleRate = 8000
  const numSamples = Math.max(1, Math.min(15, durationSec)) * sampleRate
  const buffer = new ArrayBuffer(44 + numSamples)
  const view = new DataView(buffer)

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i))
    }
  }

  writeString(0, 'RIFF')
  view.setUint32(4, 36 + numSamples, true)
  writeString(8, 'WAVE')
  writeString(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate, true)
  view.setUint16(32, 1, true)
  view.setUint16(34, 8, true)
  writeString(36, 'data')
  view.setUint32(40, numSamples, true)

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate
    const envelope = Math.sin(Math.PI * (i / numSamples))
    const freq = 220 + 60 * Math.sin(2 * Math.PI * 2.5 * t)
    const sample = Math.sin(2 * Math.PI * freq * t) * envelope * 28
    view.setUint8(44 + i, Math.max(0, Math.min(255, Math.round(128 + sample))))
  }

  const bytes = new Uint8Array(buffer)
  let binary = ''
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i])
  }
  return `data:audio/wav;base64,${typeof window !== 'undefined' ? window.btoa(binary) : ''}`
}

const IST_TIME_ZONE = 'Asia/Kolkata'
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000
const MS_PER_DAY = 24 * 60 * 60 * 1000

export function getIstDayNumber(ms: number): number {
  return Math.floor((ms + IST_OFFSET_MS) / MS_PER_DAY)
}

function getIstYear(ms: number): number {
  return new Date(ms + IST_OFFSET_MS).getUTCFullYear()
}

export function formatChatTime(ms: number): string {
  try {
    return new Date(ms).toLocaleTimeString('en-IN', {
      timeZone: IST_TIME_ZONE,
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    })
  } catch {
    return 'Just now'
  }
}

export function formatLastSeenStatus(ms: number, nowMs: number = Date.now()): string {
  try {
    const timeStr = new Date(ms)
      .toLocaleTimeString('en-IN', {
        timeZone: IST_TIME_ZONE,
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      })
      .toLowerCase()
    const diffDays = getIstDayNumber(nowMs) - getIstDayNumber(ms)
    if (diffDays <= 0) {
      return `last seen today at ${timeStr}`
    }
    if (diffDays === 1) {
      return `last seen yesterday at ${timeStr}`
    }
    const sameYear = getIstYear(ms) === getIstYear(nowMs)
    const datePart = new Date(ms).toLocaleDateString('en-IN', {
      timeZone: IST_TIME_ZONE,
      day: 'numeric',
      month: 'short',
      ...(sameYear ? {} : { year: 'numeric' }),
    })
    return `last seen ${datePart} at ${timeStr}`
  } catch {
    return `last seen ${formatChatTime(ms)}`
  }
}

export function formatSidebarDateOrTime(ms: number, nowMs: number = Date.now()): string {
  try {
    const diffDays = getIstDayNumber(nowMs) - getIstDayNumber(ms)
    if (diffDays <= 0) {
      return formatChatTime(ms)
    }
    if (diffDays === 1) {
      return 'Yesterday'
    }
    const sameYear = getIstYear(ms) === getIstYear(nowMs)
    return new Date(ms).toLocaleDateString('en-IN', {
      timeZone: IST_TIME_ZONE,
      day: 'numeric',
      month: 'short',
      ...(sameYear ? {} : { year: '2-digit' }),
    })
  } catch {
    return formatChatTime(ms)
  }
}

export function formatInstagramDateDivider(ms: number, nowMs: number = Date.now()): string {
  try {
    const diffDays = getIstDayNumber(nowMs) - getIstDayNumber(ms)
    if (diffDays <= 0) return 'TODAY'
    if (diffDays === 1) return 'YESTERDAY'
    const d = new Date(ms)
    const day = d.toLocaleDateString('en-IN', { timeZone: IST_TIME_ZONE, day: '2-digit' })
    const month = d
      .toLocaleDateString('en-IN', { timeZone: IST_TIME_ZONE, month: 'short' })
      .toUpperCase()
    const year = d.toLocaleDateString('en-IN', { timeZone: IST_TIME_ZONE, year: 'numeric' })
    return `${day}-${month}-${year}`
  } catch {
    return ''
  }
}

export function formatInstagramRelativeTime(ms: number, nowMs: number = Date.now()): string {
  const diffSec = Math.max(0, Math.floor((nowMs - ms) / 1000))
  if (diffSec < 60) return 'now'
  const diffMin = Math.floor(diffSec / 60)
  if (diffMin < 60) return `${diffMin}m`
  const diffHr = Math.floor(diffMin / 60)
  if (diffHr < 24) return `${diffHr}h`
  const diffDay = Math.floor(diffHr / 24)
  if (diffDay < 7) return `${diffDay}d`
  const diffWeek = Math.floor(diffDay / 7)
  return `${diffWeek}w`
}

export function formatVoiceDurationPadded(sec: number): string {
  const safe = Math.max(0, Math.floor(sec))
  const m = Math.floor(safe / 60)
  const s = safe % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

const MUHAMMED_WORD_RE = /^m[ou]hamm?[ae]d\.?$/i
const INITIAL_TOKEN_RE = /^[A-Z]{1,3}\.?$/

/**
 * Messenger-only student name formatter:
 * Removes any occurrence of "Muhammed" / "Mohammed" / "Muhammad" and omits the first name word
 * while preserving the rest of the name and initials (e.g. "Muhammed Sinan. KP" -> "Sinan. KP",
 * "Ahmed Swalih. N" -> "Swalih. N", "Muhammed Jouhar Saheel. TK" -> "Jouhar Saheel. TK").
 * Never strips single-word names or reduces a name to only initials.
 * Usthads & Principal always retain their full official name.
 */
export function formatMessengerStudentName(fullName: string): string {
  const cleaned = (fullName || '').trim().replace(/\s+/g, ' ')
  if (!cleaned) return 'Student'

  const tokens = cleaned.split(' ').filter(Boolean)
  if (tokens.length <= 1) return cleaned

  const firstIsMuhammed = MUHAMMED_WORD_RE.test(tokens[0].replace(/\.+$/, ''))
  let remaining = tokens.filter((t) => !MUHAMMED_WORD_RE.test(t.replace(/\.+$/, '')))
  if (remaining.length === 0) return cleaned

  const isRealNameWord = (token: string): boolean => {
    const core = token.replace(/^\.+|\.+$/g, '')
    if (!core) return false
    const beforeDot = core.split('.')[0] || ''
    if (beforeDot.length >= 3) return true
    if (INITIAL_TOKEN_RE.test(core)) return false
    return core.length >= 3
  }

  if (!firstIsMuhammed && remaining.length > 1) {
    const afterFirst = remaining.slice(1)
    if (afterFirst.some(isRealNameWord)) {
      remaining = afterFirst
    }
  }

  const formatted = remaining.join(' ').replace(/^\.+/, '').trim()
  return formatted || cleaned
}

export function formatMessengerDisplayName(name: string, role?: MessengerRole): string {
  if (role === 'student') {
    return formatMessengerStudentName(name)
  }
  return name
}

export function getMessengerAvatarText(displayName: string): string {
  const cleaned = (displayName || '').replace(/^Usthad\s+/i, '').trim()
  const words = cleaned.split(/\s+/).filter(Boolean)
  if (words.length >= 2) {
    return `${words[0][0] || ''}${words[1][0] || ''}`.toUpperCase()
  }
  return cleaned.slice(0, 2).toUpperCase() || 'IC'
}

export function formatReceiptTimestamp(ms?: number): string {
  if (!ms || !Number.isFinite(ms) || ms <= 0) return '—'
  try {
    const nowMs = Date.now()
    const timeStr = new Date(ms)
      .toLocaleTimeString('en-IN', {
        timeZone: IST_TIME_ZONE,
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      })
      .toLowerCase()
    const diffDays = getIstDayNumber(nowMs) - getIstDayNumber(ms)
    if (diffDays <= 0) {
      return `Today, ${timeStr}`
    }
    if (diffDays === 1) {
      return `Yesterday, ${timeStr}`
    }
    const sameYear = getIstYear(ms) === getIstYear(nowMs)
    const datePart = new Date(ms).toLocaleDateString('en-IN', {
      timeZone: IST_TIME_ZONE,
      day: 'numeric',
      month: 'short',
      ...(sameYear ? {} : { year: 'numeric' }),
    })
    return `${datePart}, ${timeStr}`
  } catch {
    return '—'
  }
}

export function sanitizeTimestampMap(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object') return {}
  const out: Record<string, number> = {}
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const num = Number(v)
    if (k && Number.isFinite(num) && num > 0) {
      out[k] = Math.floor(num)
    }
  }
  return out
}

export function mergeTimestampMaps(
  a?: Record<string, number>,
  b?: Record<string, number>,
): Record<string, number> {
  const out: Record<string, number> = {}
  for (const src of [a, b]) {
    if (!src || typeof src !== 'object') continue
    for (const [k, v] of Object.entries(src)) {
      const num = Number(v)
      if (!k || !Number.isFinite(num) || num <= 0) continue
      if (!out[k] || num < out[k]) {
        out[k] = Math.floor(num)
      }
    }
  }
  return out
}

export function resolveActorDirectoryProfile(actorId: string): {
  id: string
  name: string
  subtitle: string
  avatarText: string
  avatarUrl?: string
  role: MessengerRole
} {
  const canonical = getCanonicalUsthadId(actorId)
  if (canonical === ACADEMY_PRINCIPAL.usthadId || actorId === ACADEMY_PRINCIPAL.id) {
    return {
      id: canonical,
      name: ACADEMY_PRINCIPAL.name,
      subtitle: 'Principal • ICS Academy',
      avatarText: 'PR',
      avatarUrl:
        OFFICIAL_CLASS_USTHADS.find((u) => u.id === ACADEMY_PRINCIPAL.usthadId)?.avatarUrl,
      role: 'principal',
    }
  }
  const usthadMatch =
    OFFICIAL_CLASS_USTHADS.find((u) => u.id === actorId || u.id === canonical) ||
    CLASS_USTHADS.find((u) => u.id === actorId || u.id === canonical)
  if (usthadMatch) {
    return {
      id: usthadMatch.id,
      name: usthadMatch.name,
      subtitle: usthadMatch.designation || `Class ${usthadMatch.className} Usthad`,
      avatarText: usthadMatch.name
        .replace(/^Usthad\s+/i, '')
        .slice(0, 2)
        .toUpperCase(),
      avatarUrl: usthadMatch.avatarUrl,
      role: 'usthad',
    }
  }
  const studentMatch = students.find((s) => s.id === actorId)
  if (studentMatch) {
    const messengerName = formatMessengerStudentName(studentMatch.name)
    return {
      id: studentMatch.id,
      name: messengerName,
      subtitle: `Class ${studentMatch.className} • ${studentMatch.admissionNo}`,
      avatarText: getMessengerAvatarText(messengerName),
      avatarUrl: studentMatch.avatarUrl,
      role: 'student',
    }
  }
  return {
    id: actorId,
    name: actorId,
    subtitle: 'ICS Academy Member',
    avatarText: actorId.slice(0, 2).toUpperCase(),
    role: 'student',
  }
}

export function formatVoiceDuration(sec: number): string {
  const clean = Math.max(1, Math.round(sec || 1))
  const m = Math.floor(clean / 60)
  const s = clean % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

export function buildInitialSeedMessages(): Record<string, ChatMessage[]> {
  return {}
}

export function buildInitialSeedMeta(): Record<string, ChatRoomMeta> {
  return {}
}

export function loadLocalMessages(): Record<string, ChatMessage[]> {
  const seeded = buildInitialSeedMessages()
  if (typeof window === 'undefined') return seeded
  ensureCleanLaunchStorage()
  try {
    const raw = window.localStorage.getItem(LOCAL_CHAT_MESSAGES_KEY)
    if (!raw) return seeded
    const parsed = JSON.parse(raw) as Record<string, ChatMessage[]>
    if (!parsed || typeof parsed !== 'object') return seeded
    const merged: Record<string, ChatMessage[]> = { ...seeded }
    for (const [roomId, msgs] of Object.entries(parsed)) {
      if (Array.isArray(msgs) && msgs.length > 0) {
        merged[roomId] = msgs.map((m) =>
          m.mediaType === 'voice' && m.text.includes('Voice Message')
            ? { ...m, text: '' }
            : m,
        )
      }
    }
    return merged
  } catch {
    return seeded
  }
}

export function loadLocalMeta(): Record<string, ChatRoomMeta> {
  const seeded = buildInitialSeedMeta()
  if (typeof window === 'undefined') return seeded
  ensureCleanLaunchStorage()
  try {
    const raw = window.localStorage.getItem(LOCAL_CHAT_META_KEY)
    if (!raw) return seeded
    const parsed = JSON.parse(raw) as Record<string, ChatRoomMeta>
    if (!parsed || typeof parsed !== 'object') return seeded
    return { ...seeded, ...parsed }
  } catch {
    return seeded
  }
}
