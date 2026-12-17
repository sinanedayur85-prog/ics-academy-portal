import crypto from 'crypto'
import { GoogleGenAI } from '@google/genai'

// ── Strict Campus Origin Allowlist & CORS ───────────────────────────────────

const ALLOWED_EXACT_ORIGINS = new Set([
  'capacitor://localhost',
  'https://localhost',
  'http://localhost',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'https://ics-academy-manhappatta.vercel.app',
])

export function isAllowedCampusOrigin(origin) {
  if (!origin || typeof origin !== 'string') return true
  const trimmed = origin.trim()
  if (ALLOWED_EXACT_ORIGINS.has(trimmed)) return true
  if (
    /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.(vercel\.app|run\.app|netlify\.app)$/i.test(trimmed)
  ) {
    return true
  }
  if (/^(capacitor|https?):\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(trimmed)) {
    return true
  }
  const configuredAppUrl = (process.env.APP_URL || '').trim()
  if (configuredAppUrl) {
    try {
      const parsed = new URL(configuredAppUrl)
      if (trimmed === parsed.origin) return true
    } catch {
      // Ignore malformed APP_URL
    }
  }
  return false
}

export function applyCampusCors(req, res, options = {}) {
  const {
    methods = 'GET, POST, OPTIONS',
    headers = 'Content-Type, Authorization, Accept, X-Requested-With',
    permissionsPolicy = false,
    jsonContentType = false,
  } = options

  const origin = typeof req.headers?.origin === 'string' ? req.headers.origin.trim() : ''
  const allowed = isAllowedCampusOrigin(origin)

  if (origin && allowed) {
    res.setHeader('Access-Control-Allow-Origin', origin)
    res.setHeader('Vary', 'Origin')
  }
  res.setHeader('Access-Control-Allow-Methods', methods)
  res.setHeader('Access-Control-Allow-Headers', headers)
  res.setHeader('Cache-Control', 'no-store')
  if (permissionsPolicy) {
    res.setHeader('Permissions-Policy', 'microphone=*, camera=*, autoplay=*')
  }
  if (jsonContentType) {
    res.setHeader('Content-Type', 'application/json')
  }
  return allowed
}

// ── Lightweight Per-IP Rate Limiting ────────────────────────────────────────

const rateBuckets = new Map()
let lastPruneMs = 0

export function getClientIp(req) {
  const xff = req.headers?.['x-forwarded-for']
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim().slice(0, 64)
  }
  const realIp = req.headers?.['x-real-ip']
  if (typeof realIp === 'string' && realIp.trim()) {
    return realIp.trim().slice(0, 64)
  }
  return (req.socket?.remoteAddress || 'unknown').slice(0, 64)
}

export function checkRateLimit(req, bucketName, maxRequests = 60, windowMs = 60_000) {
  const now = Date.now()
  if (now - lastPruneMs > 120_000) {
    lastPruneMs = now
    for (const [k, entry] of rateBuckets.entries()) {
      if (now > entry.resetAt) rateBuckets.delete(k)
    }
  }
  const ip = getClientIp(req)
  const key = `${bucketName}:${ip}`
  const existing = rateBuckets.get(key)
  if (!existing || now > existing.resetAt) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs })
    return { allowed: true, remaining: maxRequests - 1, resetAt: now + windowMs }
  }
  if (existing.count >= maxRequests) {
    return { allowed: false, remaining: 0, resetAt: existing.resetAt }
  }
  existing.count += 1
  return { allowed: true, remaining: maxRequests - existing.count, resetAt: existing.resetAt }
}

// ── Server-Signed Portal Session Tokens (HMAC-SHA256) ───────────────────────

let ephemeralSessionSecret = null

function getSessionSigningSecret() {
  const envSecret = (process.env.PORTAL_SESSION_SECRET || '').trim()
  if (envSecret.length >= 16) return envSecret

  // Deterministically derive a shared HMAC key across independent serverless functions
  // (e.g., Vercel /api/auth/session and /api/push/dispatch run in separate containers).
  const seedCandidates = [
    process.env.FCM_PRIVATE_KEY,
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON,
    process.env.FCM_SERVICE_ACCOUNT_JSON,
    process.env.FIREBASE_SERVICE_ACCOUNT,
    process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON,
    process.env.VAPID_PRIVATE_KEY,
    process.env.VAPID_DERIVATION_SECRET,
    process.env.GEMINI_API_KEY,
  ]
  const seed = seedCandidates.find((v) => typeof v === 'string' && v.trim().length >= 16)
  if (seed) {
    return crypto
      .createHash('sha256')
      .update('ics-academy-portal-session-hmac-v1:')
      .update(seed.trim())
      .digest('hex')
  }

  if (!ephemeralSessionSecret) {
    ephemeralSessionSecret = crypto.randomBytes(32).toString('hex')
  }
  return ephemeralSessionSecret
}

function base64UrlEncode(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), 'utf8')
  return buf.toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_')
}

function base64UrlDecode(str) {
  const normalized = String(str || '')
    .replace(/-/g, '+')
    .replace(/_/g, '/')
  const padLen = (4 - (normalized.length % 4)) % 4
  return Buffer.from(normalized + '='.repeat(padLen), 'base64').toString('utf8')
}

export function isValidPortalActorId(raw) {
  return (
    typeof raw === 'string' &&
    raw.trim().length >= 4 &&
    raw.trim().length <= 64 &&
    /^(st[d]?|student|usthad|principal|manager)-[a-zA-Z0-9_-]+$/.test(raw.trim())
  )
}

export function issuePortalSessionToken(claims, ttlSeconds = 12 * 3600) {
  const actorId = typeof claims?.actorId === 'string' ? claims.actorId.trim() : ''
  const allowedRoles = new Set(['student', 'class-leader', 'usthad', 'principal', 'institution'])
  const role = allowedRoles.has(claims?.role) ? claims.role : 'student'
  if (!isValidPortalActorId(actorId)) {
    throw new Error('Invalid actorId for session token')
  }
  const nowSec = Math.floor(Date.now() / 1000)
  const payload = {
    sub: actorId,
    role,
    name: typeof claims?.name === 'string' ? claims.name.trim().slice(0, 80) : '',
    iat: nowSec,
    exp: nowSec + Math.max(300, Math.min(ttlSeconds, 7 * 24 * 3600)),
  }
  const headerB64 = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'ICS' }))
  const payloadB64 = base64UrlEncode(JSON.stringify(payload))
  const signingInput = `${headerB64}.${payloadB64}`
  const sig = crypto
    .createHmac('sha256', getSessionSigningSecret())
    .update(signingInput)
    .digest()
  return {
    token: `${signingInput}.${base64UrlEncode(sig)}`,
    expiresAt: payload.exp * 1000,
    claims: payload,
  }
}

export function verifyPortalSessionToken(rawToken) {
  if (typeof rawToken !== 'string') return null
  const token = rawToken.replace(/^Bearer\s+/i, '').trim()
  const parts = token.split('.')
  if (parts.length !== 3) return null
  const [headerB64, payloadB64, sigB64] = parts
  const signingInput = `${headerB64}.${payloadB64}`
  const expectedSig = base64UrlEncode(
    crypto.createHmac('sha256', getSessionSigningSecret()).update(signingInput).digest(),
  )
  const a = Buffer.from(sigB64, 'utf8')
  const b = Buffer.from(expectedSig, 'utf8')
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null
  }
  try {
    const payload = JSON.parse(base64UrlDecode(payloadB64))
    if (!payload || typeof payload !== 'object') return null
    if (!isValidPortalActorId(payload.sub)) return null
    const nowSec = Math.floor(Date.now() / 1000)
    if (typeof payload.exp !== 'number' || nowSec > payload.exp) return null
    return payload
  } catch {
    return null
  }
}

export function extractBearerSession(req) {
  const auth = typeof req.headers?.authorization === 'string' ? req.headers.authorization : ''
  if (!auth.startsWith('Bearer ')) return null
  return verifyPortalSessionToken(auth)
}

export function sanitizeSafeAvatarUrl(raw) {
  if (typeof raw !== 'string') return ''
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 240) return ''
  if (
    trimmed.startsWith('/images/') ||
    trimmed.startsWith('/icons/') ||
    trimmed.startsWith('https://')
  ) {
    return trimmed
  }
  return ''
}

// ── Shared Gemini API Key Management & SDK Client Cache ─────────────────────

const PLACEHOLDER_KEY_RE =
  /^(MY_GEMINI_API_KEY|YOUR_GEMINI_API_KEY|YOUR_API_KEY|PLACEHOLDER|REPLACE_ME|GEMINI_API_KEY)$/i

const genAiClients = new Map()
const ttsAiClients = new Map()
const invalidKeyCooldownUntil = new Map()

export function isUsableGeminiApiKey(raw) {
  if (typeof raw !== 'string') return false
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length < 16) return false
  if (PLACEHOLDER_KEY_RE.test(trimmed)) return false
  return true
}

export function markGeminiKeyInvalid(apiKey, ttlMs = 5 * 60 * 1000) {
  if (typeof apiKey === 'string' && apiKey.trim()) {
    invalidKeyCooldownUntil.set(apiKey.trim(), Date.now() + ttlMs)
  }
}

export function isGeminiKeyCoolingDown(apiKey) {
  if (typeof apiKey !== 'string') return true
  const until = invalidKeyCooldownUntil.get(apiKey.trim()) || 0
  return Date.now() < until
}

export function getGeminiApiKeys({ excludeCoolingDown = false } = {}) {
  const keys = []
  const multi = process.env.GEMINI_API_KEYS
  if (typeof multi === 'string' && multi.trim()) {
    for (const part of multi.split(/[\s,;\n]+/)) {
      const k = part.trim()
      if (isUsableGeminiApiKey(k) && !keys.includes(k)) keys.push(k)
    }
  }
  for (const raw of [
    process.env.GEMINI_API_KEY,
    process.env.GEMINI_API_KEY_2,
    process.env.GEMINI_API_KEY_3,
    process.env.API_KEY,
    process.env.GOOGLE_API_KEY,
    process.env.VITE_GEMINI_API_KEY,
  ]) {
    const k = typeof raw === 'string' ? raw.trim() : ''
    if (isUsableGeminiApiKey(k) && !keys.includes(k)) keys.push(k)
  }
  if (!excludeCoolingDown) return keys
  return keys.filter((k) => !isGeminiKeyCoolingDown(k))
}

export function getGenAiClient(apiKey) {
  if (genAiClients.has(apiKey)) return genAiClients.get(apiKey)
  const client = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  })
  genAiClients.set(apiKey, client)
  return client
}

export function getTtsAiClient(apiKey) {
  if (ttsAiClients.has(apiKey)) return ttsAiClients.get(apiKey)
  const client = new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  })
  ttsAiClients.set(apiKey, client)
  return client
}

export function wrapPcm24kToWavBuffer(pcmBuffer) {
  const sampleRate = 24000
  const numChannels = 1
  const bitsPerSample = 16
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8
  const blockAlign = (numChannels * bitsPerSample) / 8
  const dataSize = pcmBuffer.length
  const header = Buffer.alloc(44)

  header.write('RIFF', 0)
  header.writeUInt32LE(36 + dataSize, 4)
  header.write('WAVE', 8)
  header.write('fmt ', 12)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(numChannels, 22)
  header.writeUInt32LE(sampleRate, 24)
  header.writeUInt32LE(byteRate, 28)
  header.writeUInt16LE(blockAlign, 32)
  header.writeUInt16LE(bitsPerSample, 34)
  header.write('data', 36)
  header.writeUInt32LE(dataSize, 40)

  return Buffer.concat([header, pcmBuffer])
}

// ── Shared Firebase RTDB Orbit TTS Cloud Cache ───────────────────────────────
// Ensures each unique Orbit narration/alarm phrase is synthesized once globally
// and shared across all devices/APK/Web installs with zero extra Gemini quota.

const DEFAULT_ORBIT_RTDB_CACHE_BASE =
  'https://ics-academy-push-default-rtdb.asia-southeast1.firebasedatabase.app/campusChatMeta/__orbitTtsCache'

function getOrbitRtdbCacheBaseUrl() {
  const raw = (process.env.FIREBASE_RTDB_URL || process.env.RTDB_DATABASE_URL || '').trim()
  if (/^https:\/\/[a-z0-9-]+\.(firebaseio\.com|[a-z0-9-]+\.firebasedatabase\.app)\/?$/i.test(raw)) {
    return `${raw.replace(/\/+$/, '')}/campusChatMeta/__orbitTtsCache`
  }
  return DEFAULT_ORBIT_RTDB_CACHE_BASE
}

export function computeOrbitTtsFnvHash(language, text) {
  const cleanLang = language === 'ar' || language === 'en' ? language : 'ml'
  const cleanText = typeof text === 'string' ? text.trim() : ''
  let h1 = 0x811c9dc5
  let h2 = 0x9e3779b9
  const input = `${cleanLang}:${cleanText}`
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i)
    h1 ^= ch
    h1 = Math.imul(h1, 0x01000193)
    h2 ^= ch + (i & 0xff)
    h2 = Math.imul(h2, 0x85ebca6b)
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`
}

export function getOrbitRtdbCacheNodeId(language, text) {
  const cleanLang = language === 'ar' || language === 'en' ? language : 'ml'
  return `${cleanLang}_${computeOrbitTtsFnvHash(cleanLang, text)}`
}

export async function getOrbitCachedAudioFromRtdb(language, text) {
  const cleanText = typeof text === 'string' ? text.trim() : ''
  if (!cleanText) return null
  const nodeId = getOrbitRtdbCacheNodeId(language, cleanText)
  const url = `${getOrbitRtdbCacheBaseUrl()}/${encodeURIComponent(nodeId)}.json`
  try {
    const res = await fetch(url, {
      cache: 'no-store',
      signal: AbortSignal.timeout(2500),
    })
    if (!res.ok) return null
    const data = await res.json().catch(() => null)
    if (
      data &&
      typeof data === 'object' &&
      typeof data.audioBase64 === 'string' &&
      data.audioBase64.length > 500 &&
      String(data.voiceUsed || '').toLowerCase() === 'orbit'
    ) {
      return {
        audioBase64: data.audioBase64,
        mimeType: typeof data.mimeType === 'string' && data.mimeType ? data.mimeType : 'audio/wav',
        voiceUsed: 'Orbit',
      }
    }
  } catch {
    // Non-fatal: fall through to live Gemini synthesis
  }
  return null
}

export async function saveOrbitCachedAudioToRtdb(language, text, payload) {
  const cleanText = typeof text === 'string' ? text.trim() : ''
  if (
    !cleanText ||
    !payload ||
    typeof payload.audioBase64 !== 'string' ||
    payload.audioBase64.length < 500 ||
    payload.audioBase64.length > 2_500_000 ||
    String(payload.voiceUsed || '').toLowerCase() !== 'orbit'
  ) {
    return false
  }
  const nodeId = getOrbitRtdbCacheNodeId(language, cleanText)
  const url = `${getOrbitRtdbCacheBaseUrl()}/${encodeURIComponent(nodeId)}.json`
  try {
    const res = await fetch(url, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(3500),
      body: JSON.stringify({
        voiceUsed: 'Orbit',
        language: language === 'ar' || language === 'en' ? language : 'ml',
        mimeType: typeof payload.mimeType === 'string' && payload.mimeType ? payload.mimeType : 'audio/wav',
        audioBase64: payload.audioBase64,
        updatedAtMs: Date.now(),
      }),
    })
    return Boolean(res.ok)
  } catch {
    return false
  }
}

