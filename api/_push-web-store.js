import crypto from 'crypto'
import * as webpush from 'web-push'

const P256_ORDER = BigInt('0xFFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551')

const DEFAULT_RTDB_BASE_URL =
  'https://ics-academy-push-default-rtdb.asia-southeast1.firebasedatabase.app'

const ALLOWED_PUSH_HOST_SUFFIXES = [
  '.push.apple.com',
  'web.push.apple.com',
  'fcm.googleapis.com',
  'android.googleapis.com',
  '.push.services.mozilla.com',
  'updates.push.services.mozilla.com',
  '.notify.windows.com',
  '.push.samsungosp.com',
  '.push.opera.com',
]

let cachedVapidKeys = null
let cachedRtdbAccessToken = null
let cachedRtdbTokenExpiryMs = 0

function toBase64Url(buf) {
  return Buffer.from(buf).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_')
}

function getRtdbBaseUrl() {
  const raw = (process.env.FIREBASE_RTDB_URL || process.env.RTDB_DATABASE_URL || '').trim()
  if (/^https:\/\/[a-z0-9-]+\.(firebaseio\.com|[a-z0-9-]+\.firebasedatabase\.app)\/?$/i.test(raw)) {
    return raw.replace(/\/+$/, '')
  }
  return DEFAULT_RTDB_BASE_URL
}

function normalizePrivateKey(raw) {
  if (typeof raw !== 'string') return ''
  let key = raw.trim()
  if ((key.startsWith('"') && key.endsWith('"')) || (key.startsWith("'") && key.endsWith("'"))) {
    key = key.slice(1, -1).trim()
  }
  key = key.replace(/\\\\n/g, '\n').replace(/\\n/g, '\n').replace(/\r\n/g, '\n').trim()
  return key
}

function extractPemKey(raw) {
  const normalized = normalizePrivateKey(raw)
  const pemMatch = normalized.match(
    /-----BEGIN (?:RSA )?PRIVATE KEY-----[\s\S]*?-----END (?:RSA )?PRIVATE KEY-----/,
  )
  return pemMatch ? `${pemMatch[0].trim()}\n` : ''
}

function loadServiceAccountCredentials() {
  const splitEmail = (process.env.FCM_CLIENT_EMAIL || '').trim()
  const splitKey = extractPemKey(process.env.FCM_PRIVATE_KEY || '')
  if (splitEmail && splitKey) {
    return { clientEmail: splitEmail, privateKey: splitKey }
  }

  const rawEnvCandidates = [
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON,
    process.env.FCM_SERVICE_ACCOUNT_JSON,
    process.env.FIREBASE_SERVICE_ACCOUNT,
    process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON,
  ]
  const rawJson = (rawEnvCandidates.find((v) => typeof v === 'string' && v.trim().length > 0) || '').trim()
  if (!rawJson) return null

  let candidate = rawJson
  if (
    (candidate.startsWith('"') && candidate.endsWith('"')) ||
    (candidate.startsWith("'") && candidate.endsWith("'"))
  ) {
    candidate = candidate.slice(1, -1).trim()
  }

  const attempts = [candidate]
  if (!candidate.startsWith('{')) {
    try {
      attempts.push(Buffer.from(candidate, 'base64').toString('utf8').trim())
    } catch {
      // Ignore base64 failure
    }
  }

  for (const text of attempts) {
    try {
      const parsed = JSON.parse(text)
      const obj = typeof parsed === 'string' ? JSON.parse(parsed) : parsed
      const clientEmail = typeof obj?.client_email === 'string' ? obj.client_email.trim() : ''
      const privateKey = extractPemKey(obj?.private_key || '')
      if (clientEmail && privateKey) {
        return { clientEmail, privateKey }
      }
    } catch {
      const unescaped = text.replace(/\\"/g, '"')
      const emailMatch = unescaped.match(/"client_email"\s*:\s*"([^"\s]+@[^"\s]+)"/)
      const privateKey = extractPemKey(unescaped)
      const clientEmail = emailMatch ? emailMatch[1].trim() : ''
      if (clientEmail && privateKey) {
        return { clientEmail, privateKey }
      }
    }
  }

  return null
}

async function getRtdbAdminAccessToken() {
  const nowMs = Date.now()
  if (cachedRtdbAccessToken && nowMs < cachedRtdbTokenExpiryMs - 60_000) {
    return cachedRtdbAccessToken
  }

  const creds = loadServiceAccountCredentials()
  if (!creds) {
    throw new Error('Firebase service account credentials are not configured on the push server.')
  }

  const iat = Math.floor(nowMs / 1000)
  const exp = iat + 3600
  const header = toBase64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const claimSet = toBase64Url(
    JSON.stringify({
      iss: creds.clientEmail,
      scope:
        'https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/firebase.database',
      aud: 'https://oauth2.googleapis.com/token',
      iat,
      exp,
    }),
  )
  const unsignedJwt = `${header}.${claimSet}`
  const signer = crypto.createSign('RSA-SHA256')
  signer.update(unsignedJwt)
  signer.end()
  const signature = toBase64Url(signer.sign(creds.privateKey))
  const assertion = `${unsignedJwt}.${signature}`

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  })

  if (!tokenRes.ok) {
    const errText = await tokenRes.text().catch(() => '')
    throw new Error(`RTDB OAuth token exchange failed (${tokenRes.status}): ${errText.slice(0, 160)}`)
  }

  const tokenData = await tokenRes.json()
  if (!tokenData?.access_token) {
    throw new Error('RTDB OAuth token response missing access_token')
  }

  cachedRtdbAccessToken = tokenData.access_token
  cachedRtdbTokenExpiryMs = nowMs + (Number(tokenData.expires_in) || 3500) * 1000
  return cachedRtdbAccessToken
}

function getServerVapidSeedMaterial() {
  const candidates = [
    process.env.VAPID_DERIVATION_SECRET,
    process.env.FCM_PRIVATE_KEY,
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON,
    process.env.FCM_SERVICE_ACCOUNT_JSON,
    process.env.FIREBASE_SERVICE_ACCOUNT,
    process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON,
  ]
  const found = candidates.find((v) => typeof v === 'string' && v.trim().length >= 32)
  return found ? found.trim() : ''
}

export function getVapidKeyPair() {
  if (cachedVapidKeys) return cachedVapidKeys

  const subject =
    typeof process.env.VAPID_SUBJECT === 'string' &&
    /^(mailto:|https:\/\/)/i.test(process.env.VAPID_SUBJECT.trim())
      ? process.env.VAPID_SUBJECT.trim()
      : 'mailto:admin@icsacademy.edu.in'

  const envPub = typeof process.env.VAPID_PUBLIC_KEY === 'string' ? process.env.VAPID_PUBLIC_KEY.trim() : ''
  const envPriv = typeof process.env.VAPID_PRIVATE_KEY === 'string' ? process.env.VAPID_PRIVATE_KEY.trim() : ''

  if (envPub.length >= 60 && envPriv.length >= 32) {
    webpush.setVapidDetails(subject, envPub, envPriv)
    cachedVapidKeys = {
      ok: true,
      publicKey: envPub,
      privateKey: envPriv,
      subject,
      persistent: true,
      source: 'env',
    }
    return cachedVapidKeys
  }

  // Deterministically derive a persistent RFC 8292 P-256 ECDSA VAPID keypair from server-side credentials
  const seedMaterial = getServerVapidSeedMaterial()
  if (seedMaterial) {
    const hash = crypto
      .createHash('sha256')
      .update('ics-academy-manhappatta-vapid-p256-v1:')
      .update(seedMaterial)
      .digest()
    const scalar = (BigInt(`0x${hash.toString('hex')}`) % (P256_ORDER - 1n)) + 1n
    const privBuf = Buffer.from(scalar.toString(16).padStart(64, '0'), 'hex')
    const ecdh = crypto.createECDH('prime256v1')
    ecdh.setPrivateKey(privBuf)
    const pubBuf = ecdh.getPublicKey(null, 'uncompressed')
    const publicKey = toBase64Url(pubBuf)
    const privateKey = toBase64Url(privBuf)
    webpush.setVapidDetails(subject, publicKey, privateKey)
    cachedVapidKeys = {
      ok: true,
      publicKey,
      privateKey,
      subject,
      persistent: true,
      source: 'derived-server-secret',
    }
    return cachedVapidKeys
  }

  // Last-resort ephemeral fallback for local dev without env vars
  const generated = webpush.generateVAPIDKeys()
  webpush.setVapidDetails(subject, generated.publicKey, generated.privateKey)
  cachedVapidKeys = {
    ok: true,
    publicKey: generated.publicKey,
    privateKey: generated.privateKey,
    subject,
    persistent: false,
    source: 'ephemeral',
  }
  return cachedVapidKeys
}

export function isValidPushEndpointUrl(raw) {
  if (typeof raw !== 'string') return false
  const trimmed = raw.trim()
  if (trimmed.length < 16 || trimmed.length > 600) return false
  try {
    const u = new URL(trimmed)
    if (u.protocol !== 'https:') return false
    const host = u.hostname.toLowerCase()
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '169.254.169.254' ||
      /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)
    ) {
      return false
    }
    return ALLOWED_PUSH_HOST_SUFFIXES.some((suffix) =>
      suffix.startsWith('.') ? host.endsWith(suffix) : host === suffix,
    )
  } catch {
    return false
  }
}

export function isValidBase64UrlKey(raw, minLen = 8, maxLen = 200) {
  return (
    typeof raw === 'string' &&
    raw.length >= minLen &&
    raw.length <= maxLen &&
    /^[A-Za-z0-9_-]+=*$/.test(raw)
  )
}

export function isValidPortalActorId(raw) {
  return (
    typeof raw === 'string' &&
    raw.length >= 4 &&
    raw.length <= 64 &&
    /^(st[d]?|student|usthad|principal|manager)-[a-zA-Z0-9_-]+$/.test(raw.trim())
  )
}

export function normalizeClassLabel(raw) {
  if (!raw || typeof raw !== 'string') return ''
  return raw
    .replace(/^class\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase()
}

export function buildRecordedPeriodKey(className, periodIndex) {
  const normClass = normalizeClassLabel(className)
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
  const pIdx = Math.max(1, Math.min(16, Math.floor(Number(periodIndex) || 1)))
  return `${normClass || 'CLASS'}__${pIdx}`
}

export async function getRecordedPeriodsForDate(dateKey) {
  const cleanDate = String(dateKey || '').trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) return new Set()
  const url = `${getRtdbBaseUrl()}/campusChatMeta/__recordedPeriods/${encodeURIComponent(cleanDate)}.json`
  try {
    let res = null
    try {
      const token = await getRtdbAdminAccessToken()
      res = await fetch(url, {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(2500),
      })
    } catch {
      res = null
    }
    if (!res || !res.ok) {
      res = await fetch(url, {
        cache: 'no-store',
        signal: AbortSignal.timeout(2500),
      }).catch(() => null)
    }
    if (!res || !res.ok) return new Set()
    const data = await res.json().catch(() => null)
    if (!data || typeof data !== 'object') return new Set()
    const recorded = new Set()
    for (const [k, v] of Object.entries(data)) {
      if (!v) continue
      const cleanKey = String(k || '').trim().toUpperCase()
      if (cleanKey) recorded.add(cleanKey)
      if (v && typeof v === 'object' && typeof v.className === 'string') {
        recorded.add(buildRecordedPeriodKey(v.className, v.periodIndex))
      }
    }
    return recorded
  } catch {
    return new Set()
  }
}

export function makeSubDocId(endpoint) {
  return `wsub_${crypto.createHash('sha256').update(endpoint).digest('hex').slice(0, 40)}`
}

export function sanitizeRtdbKey(raw) {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[.$#[\]/]/g, '_')
    .slice(0, 160)
  return cleaned || 'unknown'
}

/**
 * Resolves the exact Chat display name a recipient should see in a push notification:
 * Priority 1: Recipient's personal saved contact nickname for the sender (Option A)
 * Priority 2: Sender's public Chat Display Name saved in campusChatProfiles (Option B)
 * Fails fast (1.5s timeout) and returns '' on any error so push dispatch is never blocked.
 */
export async function resolveRecipientSavedChatName(recipientActorId, senderActorId) {
  const cleanRecipient = typeof recipientActorId === 'string' ? recipientActorId.trim() : ''
  const cleanSender = typeof senderActorId === 'string' ? senderActorId.trim() : ''
  if (!cleanSender) return ''

  try {
    const token = await getRtdbAdminAccessToken()
    const baseUrl = getRtdbBaseUrl()
    const headers = { Authorization: `Bearer ${token}` }

    // 1. Check recipient's personal saved contact nickname for this sender
    if (cleanRecipient && cleanRecipient !== cleanSender) {
      const nickUrl = `${baseUrl}/campusMessengerUserState/${encodeURIComponent(
        sanitizeRtdbKey(cleanRecipient),
      )}/contactNicknamesJson.json`
      const nickRes = await fetch(nickUrl, {
        cache: 'no-store',
        headers,
        signal: AbortSignal.timeout(1500),
      }).catch(() => null)
      if (nickRes && nickRes.ok) {
        const rawJson = await nickRes.json().catch(() => null)
        if (typeof rawJson === 'string' && rawJson.trim()) {
          try {
            const parsed = JSON.parse(rawJson)
            const personalNick = parsed && typeof parsed === 'object' ? parsed[cleanSender] : ''
            if (typeof personalNick === 'string' && personalNick.trim()) {
              return personalNick.trim().slice(0, 80)
            }
          } catch {
            // Ignore malformed JSON
          }
        }
      }
    }

    // 2. Fall back to sender's own saved Chat Display Name (Option B)
    const profileUrl = `${baseUrl}/campusChatProfiles/${encodeURIComponent(
      sanitizeRtdbKey(cleanSender),
    )}/displayName.json`
    const profileRes = await fetch(profileUrl, {
      cache: 'no-store',
      headers,
      signal: AbortSignal.timeout(1200),
    }).catch(() => null)
    if (profileRes && profileRes.ok) {
      const publicName = await profileRes.json().catch(() => null)
      if (typeof publicName === 'string' && publicName.trim()) {
        return publicName.trim().slice(0, 80)
      }
    }
  } catch {
    // Non-fatal: fall back to client-provided title
  }
  return ''
}

function parseRtdbSubRecord(raw, fallbackId = '') {
  if (!raw || typeof raw !== 'object') return null
  const endpoint = typeof raw.endpoint === 'string' ? raw.endpoint.trim() : ''
  const p256dh = typeof raw.keys?.p256dh === 'string' ? raw.keys.p256dh : typeof raw.p256dh === 'string' ? raw.p256dh : ''
  const auth = typeof raw.keys?.auth === 'string' ? raw.keys.auth : typeof raw.auth === 'string' ? raw.auth : ''
  const actorId = typeof raw.actorId === 'string' ? raw.actorId.trim() : ''
  if (!endpoint || !p256dh || !auth || !actorId) return null

  const assignedArr = Array.isArray(raw.assignedClasses)
    ? raw.assignedClasses.filter((v) => typeof v === 'string' && v.trim().length > 0)
    : []

  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : fallbackId || makeSubDocId(endpoint),
    endpoint,
    keys: { p256dh, auth },
    actorId,
    actorRole: typeof raw.actorRole === 'string' ? raw.actorRole : 'student',
    actorName: typeof raw.actorName === 'string' ? raw.actorName : 'Campus Member',
    className: typeof raw.className === 'string' ? raw.className : '',
    assignedClasses: assignedArr,
    platform: typeof raw.platform === 'string' ? raw.platform : 'web',
    updatedAtMs: Number(raw.updatedAtMs || 0),
  }
}

export async function getWebPushSubByEndpoint(endpoint) {
  if (!isValidPushEndpointUrl(endpoint)) return null
  try {
    const token = await getRtdbAdminAccessToken()
    const subId = makeSubDocId(endpoint)
    const url = `${getRtdbBaseUrl()}/campusWebPushSubs/${encodeURIComponent(subId)}.json`
    const res = await fetch(url, {
      cache: 'no-store',
      headers: { Authorization: `Bearer ${token}` },
    })
    if (!res.ok) return null
    const data = await res.json()
    return parseRtdbSubRecord(data, subId)
  } catch {
    return null
  }
}

export async function upsertWebPushSub(record) {
  const token = await getRtdbAdminAccessToken()
  const subId = makeSubDocId(record.endpoint)
  const nowMs = Date.now()
  const url = `${getRtdbBaseUrl()}/campusWebPushSubs/${encodeURIComponent(subId)}.json`

  const payload = {
    id: subId,
    campusId: 'ics-academy',
    endpoint: record.endpoint,
    keys: {
      p256dh: record.keys.p256dh,
      auth: record.keys.auth,
    },
    actorId: record.actorId,
    actorRole: record.actorRole,
    actorName: record.actorName,
    className: record.className || '',
    assignedClasses: Array.isArray(record.assignedClasses) ? record.assignedClasses : [],
    platform: record.platform || 'web',
    updatedAtMs: nowMs,
  }

  const res = await fetch(url, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json; charset=UTF-8',
    },
    body: JSON.stringify(payload),
  })

  if (!res.ok) {
    const errText = await res.text().catch(() => '')
    throw new Error(`RTDB subscription save failed (${res.status}): ${errText.slice(0, 180)}`)
  }
  return { id: subId, updatedAtMs: nowMs }
}

export async function deleteWebPushSubByEndpoint(endpoint) {
  if (!isValidPushEndpointUrl(endpoint)) return false
  try {
    const token = await getRtdbAdminAccessToken()
    const subId = makeSubDocId(endpoint)
    const url = `${getRtdbBaseUrl()}/campusWebPushSubs/${encodeURIComponent(subId)}.json`
    const res = await fetch(url, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    })
    return res.ok || res.status === 404
  } catch {
    return false
  }
}

export async function listWebPushSubs() {
  try {
    const token = await getRtdbAdminAccessToken()
    const url = `${getRtdbBaseUrl()}/campusWebPushSubs.json`
    const res = await fetch(url, {
      cache: 'no-store',
      headers: { Authorization: `Bearer ${token}` },
    })
    if (!res.ok) return []
    const data = await res.json()
    if (!data || typeof data !== 'object') return []
    const subs = []
    for (const [key, value] of Object.entries(data)) {
      const parsed = parseRtdbSubRecord(value, key)
      if (parsed) subs.push(parsed)
    }
    return subs
  } catch {
    return []
  }
}

function matchesWebPushTarget(sub, filter) {
  if (!sub || !sub.actorId) return false
  if (filter.senderId && sub.actorId === filter.senderId) return false

  const isPrincipal = sub.actorRole === 'principal'
  const isManager = sub.actorRole === 'manager' || sub.actorId.startsWith('manager-')
  const isStaff = isPrincipal || isManager || sub.actorRole === 'usthad'
  const normMyClass = normalizeClassLabel(sub.className)
  const normAssigned = (sub.assignedClasses || []).map(normalizeClassLabel).filter(Boolean)

  if (filter.targetRecipientId) {
    return doesActorIdMatch(sub.actorId, filter.targetRecipientId)
  }
  if (filter.targetPrincipalAndManagerOnly) {
    if (isPrincipal || isManager) return true
    if (Array.isArray(filter.targetRecipientIds) && filter.targetRecipientIds.length > 0) {
      return filter.targetRecipientIds.some((rid) => doesActorIdMatch(sub.actorId, rid))
    }
    return false
  }
  if (filter.category === 'student-leave-principal-only') {
    if (isPrincipal) return true
    if (Array.isArray(filter.targetRecipientIds) && filter.targetRecipientIds.length > 0) {
      return filter.targetRecipientIds.some((rid) => doesActorIdMatch(sub.actorId, rid))
    }
    return false
  }
  if (filter.category === 'student-leave-exec-only') {
    if (Array.isArray(filter.targetRecipientIds) && filter.targetRecipientIds.length > 0) {
      return filter.targetRecipientIds.some((rid) => doesActorIdMatch(sub.actorId, rid))
    }
    return isPrincipal
  }
  if (Array.isArray(filter.targetRecipientIds) && filter.targetRecipientIds.length > 0) {
    return filter.targetRecipientIds.some((rid) => doesActorIdMatch(sub.actorId, rid))
  }
  if (filter.targetStudentId) {
    return sub.actorId === filter.targetStudentId
  }
  if (filter.targetStaffOnly) {
    return isStaff
  }

  const targetClasses = Array.isArray(filter.targetClasses)
    ? filter.targetClasses.map(normalizeClassLabel).filter(Boolean)
    : []
  const singleClass = normalizeClassLabel(filter.targetClass)

  if (filter.type === 'chat') {
    if (singleClass && singleClass !== 'ALL') {
      if (!isStaff) return normMyClass === singleClass
      return normMyClass === singleClass || normAssigned.includes(singleClass)
    }
    return false
  }

  if (targetClasses.length > 0 && !targetClasses.includes('ALL')) {
    if (isPrincipal) return true
    if (normMyClass && targetClasses.includes(normMyClass)) return true
    return normAssigned.some((c) => targetClasses.includes(c))
  }

  if (singleClass && singleClass !== 'ALL') {
    if (isPrincipal) return true
    if (normMyClass === singleClass) return true
    return normAssigned.includes(singleClass)
  }

  return true
}

export async function sendWebPushNotification(sub, payload, urgency = 'high', ttlSeconds = 3600) {
  const vapid = getVapidKeyPair()
  if (!vapid.ok) return false
  try {
    await webpush.sendNotification(
      {
        endpoint: sub.endpoint,
        keys: {
          p256dh: sub.keys.p256dh,
          auth: sub.keys.auth,
        },
      },
      JSON.stringify(payload),
      {
        TTL: ttlSeconds,
        urgency,
        topic: payload.tag ? String(payload.tag).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) : undefined,
      },
    )
    return true
  } catch (err) {
    const statusCode = Number(err?.statusCode || 0)
    if (statusCode === 404 || statusCode === 410) {
      await deleteWebPushSubByEndpoint(sub.endpoint).catch(() => {})
    }
    return false
  }
}

export async function dispatchWebPushToMatchingSubs(payload, filter, urgency = 'high', ttlSeconds = 3600) {
  const subs = await listWebPushSubs()
  if (subs.length === 0) return { sent: 0, failed: 0, matched: 0 }
  const matched = subs.filter((s) => matchesWebPushTarget(s, filter))
  if (matched.length === 0) return { sent: 0, failed: 0, matched: 0 }

  const results = await Promise.allSettled(
    matched.map((s) => sendWebPushNotification(s, payload, urgency, ttlSeconds)),
  )
  const sent = results.filter((r) => r.status === 'fulfilled' && r.value === true).length
  return { sent, failed: matched.length - sent, matched: matched.length }
}

// ============================================================================
// Direct Android APK FCM Device Token Store (RTDB campusFcmTokens via Admin token)
// Enables guaranteed instant direct-token FCM delivery alongside topic delivery,
// preventing OEM Android (ColorOS / Realme / Xiaomi / Vivo) topic subscription drops.
// ============================================================================

export function isValidFcmToken(raw) {
  return (
    typeof raw === 'string' &&
    raw.trim().length >= 32 &&
    raw.trim().length <= 4096 &&
    !/\s/.test(raw.trim())
  )
}

export function makeFcmTokenDocId(fcmToken) {
  return `fcm_${crypto.createHash('sha256').update(String(fcmToken).trim()).digest('hex').slice(0, 40)}`
}

function parseRtdbFcmTokenRecord(raw, fallbackId = '') {
  if (!raw || typeof raw !== 'object') return null
  const token = typeof raw.token === 'string' ? raw.token.trim() : ''
  const actorId = typeof raw.actorId === 'string' ? raw.actorId.trim() : ''
  if (!token || !actorId || !isValidFcmToken(token)) return null

  const assignedArr = Array.isArray(raw.assignedClasses)
    ? raw.assignedClasses.filter((v) => typeof v === 'string' && v.trim().length > 0)
    : []

  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : fallbackId || makeFcmTokenDocId(token),
    token,
    actorId,
    actorRole: typeof raw.actorRole === 'string' ? raw.actorRole : 'student',
    actorName: typeof raw.actorName === 'string' ? raw.actorName : 'Campus Member',
    className: typeof raw.className === 'string' ? raw.className : '',
    assignedClasses: assignedArr,
    platform: typeof raw.platform === 'string' ? raw.platform : 'android-apk',
    updatedAtMs: Number(raw.updatedAtMs || 0),
  }
}

export async function upsertFcmToken(record) {
  const token = await getRtdbAdminAccessToken()
  const cleanFcmToken = String(record.token || '').trim()
  const docId = makeFcmTokenDocId(cleanFcmToken)
  const nowMs = Date.now()
  const url = `${getRtdbBaseUrl()}/campusFcmTokens/${encodeURIComponent(docId)}.json`

  const payload = {
    id: docId,
    campusId: 'ics-academy',
    token: cleanFcmToken,
    actorId: String(record.actorId || '').trim(),
    actorRole: record.actorRole || 'student',
    actorName: record.actorName || 'Campus Member',
    className: record.className || '',
    assignedClasses: Array.isArray(record.assignedClasses) ? record.assignedClasses : [],
    platform: record.platform || 'android-apk',
    updatedAtMs: nowMs,
  }

  const res = await fetch(url, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json; charset=UTF-8',
    },
    body: JSON.stringify(payload),
  })

  if (!res.ok) {
    const errText = await res.text().catch(() => '')
    throw new Error(`RTDB FCM token save failed (${res.status}): ${errText.slice(0, 180)}`)
  }
  return { id: docId, updatedAtMs: nowMs }
}

export async function deleteFcmTokenByToken(fcmToken) {
  if (!isValidFcmToken(fcmToken)) return false
  try {
    const token = await getRtdbAdminAccessToken()
    const docId = makeFcmTokenDocId(fcmToken)
    const url = `${getRtdbBaseUrl()}/campusFcmTokens/${encodeURIComponent(docId)}.json`
    const res = await fetch(url, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    })
    return res.ok || res.status === 404
  } catch {
    return false
  }
}

export async function listFcmTokens() {
  try {
    const token = await getRtdbAdminAccessToken()
    const url = `${getRtdbBaseUrl()}/campusFcmTokens.json`
    const res = await fetch(url, {
      cache: 'no-store',
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(2500),
    })
    if (!res.ok) return []
    const data = await res.json()
    if (!data || typeof data !== 'object') return []
    const records = []
    for (const [key, value] of Object.entries(data)) {
      const parsed = parseRtdbFcmTokenRecord(value, key)
      if (parsed) records.push(parsed)
    }
    return records
  } catch {
    return []
  }
}

export async function listMatchingFcmTokens(filter) {
  if (!filter || typeof filter !== 'object') return []
  const all = await listFcmTokens()
  if (all.length === 0) return []
  const matched = all.filter((rec) => matchesWebPushTarget(rec, filter))
  const seen = new Set()
  const uniqueTokens = []
  for (const rec of matched) {
    if (!seen.has(rec.token)) {
      seen.add(rec.token)
      uniqueTokens.push(rec.token)
    }
  }
  return uniqueTokens
}

// ============================================================================
// Persistent Cloud Usthad Class-Time Alarm Store (Firebase RTDB via Admin token)
// Survives server restarts/sleep so cron-triggered FCM + Web Push alarms reach
// Android APK and iPhone Home Screen PWA even when the app is completely closed.
// ============================================================================

let cachedFcmAccessToken = null
let cachedFcmTokenExpiryMs = 0

export function canonicalizeAlarmActorId(raw) {
  if (typeof raw !== 'string') return ''
  const clean = raw.trim()
  if (!clean) return ''
  const lower = clean.toLowerCase()
  if (lower === 'principal-01' || lower === 'principal-1') return 'usthad-07'
  if (/^usthad-\d{2}/.test(lower)) {
    return lower.slice(0, 9)
  }
  return clean
}

export function doesActorIdMatch(candidateActorId, targetActorId) {
  const a = typeof candidateActorId === 'string' ? candidateActorId.trim() : ''
  const b = typeof targetActorId === 'string' ? targetActorId.trim() : ''
  if (!a || !b) return false
  if (a === b) return true
  return canonicalizeAlarmActorId(a) === canonicalizeAlarmActorId(b)
}

export function sanitizeActorTopicName(actorId) {
  const clean = typeof actorId === 'string' ? actorId.trim() : ''
  if (!isValidPortalActorId(clean)) return ''
  return `ics_actor_${clean.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64)}`
}

export function isValidUsthadOrPrincipalActorId(raw) {
  return (
    typeof raw === 'string' &&
    raw.trim().length >= 6 &&
    raw.trim().length <= 64 &&
    /^(usthad|principal)-[a-zA-Z0-9_-]+$/.test(raw.trim())
  )
}

export function sanitizeAlarmSchedulePayload(raw) {
  const actorId = typeof raw?.actorId === 'string' ? raw.actorId.trim() : ''
  if (!isValidUsthadOrPrincipalActorId(actorId)) {
    return null
  }

  const actorName =
    typeof raw?.actorName === 'string' && raw.actorName.trim()
      ? raw.actorName.trim().slice(0, 120)
      : 'Usthad'

  const slots = Array.isArray(raw?.slots)
    ? raw.slots
        .filter(
          (s) =>
            s &&
            typeof s.startMinutes === 'number' &&
            Number.isFinite(s.startMinutes) &&
            s.startMinutes >= 0 &&
            s.startMinutes < 1440 &&
            Array.isArray(s.classes) &&
            s.classes.length > 0,
        )
        .slice(0, 24)
        .map((s) => ({
          startMinutes: Math.floor(s.startMinutes),
          timeRange: typeof s.timeRange === 'string' ? s.timeRange.trim().slice(0, 60) : '',
          classes: s.classes.slice(0, 6).map((c) => ({
            className: typeof c?.className === 'string' ? c.className.trim().slice(0, 32) : '',
            periodIndex:
              typeof c?.periodIndex === 'number' && Number.isFinite(c.periodIndex)
                ? Math.max(1, Math.min(16, Math.floor(c.periodIndex)))
                : 1,
            periodLabel:
              typeof c?.periodLabel === 'string' && c.periodLabel.trim()
                ? c.periodLabel.trim().slice(0, 48)
                : 'Period',
            subject:
              typeof c?.subject === 'string' && c.subject.trim()
                ? c.subject.trim().slice(0, 120)
                : 'Class',
            ...(typeof c?.onlyForDateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(c.onlyForDateKey.trim())
              ? { onlyForDateKey: c.onlyForDateKey.trim() }
              : {}),
          })),
        }))
    : []

  const holidays = Array.isArray(raw?.holidays)
    ? raw.holidays
        .filter(
          (h) =>
            h &&
            typeof h.departureMs === 'number' &&
            Number.isFinite(h.departureMs) &&
            typeof h.returnMs === 'number' &&
            Number.isFinite(h.returnMs) &&
            h.returnMs >= h.departureMs,
        )
        .slice(0, 40)
        .map((h) => ({
          departureMs: Math.floor(h.departureMs),
          returnMs: Math.floor(h.returnMs),
          targetClasses: Array.isArray(h.targetClasses)
            ? h.targetClasses
                .filter((c) => typeof c === 'string' && c.trim().length > 0)
                .map((c) => normalizeClassLabel(c))
                .filter(Boolean)
                .slice(0, 20)
            : [],
        }))
    : []

  const rawSettings = raw?.settings && typeof raw.settings === 'object' ? raw.settings : {}
  const rawDuration = Number(rawSettings.durationSeconds)
  const rawRingtone = String(rawSettings.ringtone || '').trim()
  const ringtone =
    rawRingtone === 'classic' || rawRingtone === 'gentle' ? rawRingtone : 'chime'
  const settings = {
    classAlarmEnabled: rawSettings.classAlarmEnabled !== false,
    tenMinOrbitVoiceEnabled: rawSettings.tenMinOrbitVoiceEnabled !== false,
    fivePmArabicCheckEnabled: rawSettings.fivePmArabicCheckEnabled !== false,
    soundEnabled: rawSettings.soundEnabled !== false,
    vibrationEnabled: rawSettings.vibrationEnabled !== false,
    ringtone,
    durationSeconds: rawDuration === 15 || rawDuration === 45 ? rawDuration : 30,
    ...(typeof rawSettings.onLeaveDateKey === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(rawSettings.onLeaveDateKey.trim())
      ? { onLeaveDateKey: rawSettings.onLeaveDateKey.trim() }
      : {}),
  }

  const recordedTodayDateKey =
    typeof raw?.recordedTodayDateKey === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(raw.recordedTodayDateKey.trim())
      ? raw.recordedTodayDateKey.trim()
      : ''
  const recordedTodayKeys = Array.isArray(raw?.recordedTodayKeys)
    ? Array.from(
        new Set(
          raw.recordedTodayKeys
            .filter((k) => typeof k === 'string' && k.trim().length > 0)
            .map((k) => k.trim().toUpperCase().slice(0, 64))
            .slice(0, 120),
        ),
      )
    : []

  return {
    actorId: canonicalizeAlarmActorId(actorId),
    originalActorId: actorId,
    actorName,
    slots,
    holidays,
    settings,
    ...(recordedTodayDateKey ? { recordedTodayDateKey, recordedTodayKeys } : {}),
    updatedAtMs: Date.now(),
  }
}

export async function upsertUsthadAlarmSchedule(rawSchedule) {
  const clean = sanitizeAlarmSchedulePayload(rawSchedule)
  if (!clean) {
    throw new Error('Valid Usthad actorId and schedule payload are required.')
  }
  const token = await getRtdbAdminAccessToken()
  const key = sanitizeRtdbKey(clean.actorId)
  const url = `${getRtdbBaseUrl()}/campusUsthadAlarmSchedules/${encodeURIComponent(key)}.json`

  const res = await fetch(url, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json; charset=UTF-8',
    },
    body: JSON.stringify(clean),
  })

  if (!res.ok) {
    const errText = await res.text().catch(() => '')
    throw new Error(`RTDB alarm schedule save failed (${res.status}): ${errText.slice(0, 180)}`)
  }
  return clean
}

export async function listUsthadAlarmSchedules() {
  try {
    const token = await getRtdbAdminAccessToken()
    const url = `${getRtdbBaseUrl()}/campusUsthadAlarmSchedules.json`
    const res = await fetch(url, {
      cache: 'no-store',
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(4000),
    })
    if (!res.ok) return []
    const data = await res.json()
    if (!data || typeof data !== 'object') return []
    const schedules = []
    for (const value of Object.values(data)) {
      if (!value || typeof value !== 'object') continue
      if (!isValidUsthadOrPrincipalActorId(value.actorId)) continue
      if (!Array.isArray(value.slots) || value.slots.length === 0) continue
      const rawSettings = value.settings && typeof value.settings === 'object' ? value.settings : {}
      const rawDuration = Number(rawSettings.durationSeconds)
      schedules.push({
        actorId: canonicalizeAlarmActorId(value.actorId),
        originalActorId: typeof value.originalActorId === 'string' ? value.originalActorId : value.actorId,
        actorName: typeof value.actorName === 'string' ? value.actorName : 'Usthad',
        slots: value.slots,
        holidays: Array.isArray(value.holidays) ? value.holidays : [],
        settings: {
          classAlarmEnabled: rawSettings.classAlarmEnabled !== false,
          tenMinOrbitVoiceEnabled: rawSettings.tenMinOrbitVoiceEnabled !== false,
          fivePmArabicCheckEnabled: rawSettings.fivePmArabicCheckEnabled !== false,
          soundEnabled: rawSettings.soundEnabled !== false,
          vibrationEnabled: rawSettings.vibrationEnabled !== false,
          ringtone:
            rawSettings.ringtone === 'classic' || rawSettings.ringtone === 'gentle'
              ? rawSettings.ringtone
              : 'chime',
          durationSeconds: rawDuration === 15 || rawDuration === 45 ? rawDuration : 30,
          onLeaveDateKey:
            typeof rawSettings.onLeaveDateKey === 'string' ? rawSettings.onLeaveDateKey.trim() : '',
        },
        recordedTodayDateKey:
          typeof value.recordedTodayDateKey === 'string' ? value.recordedTodayDateKey.trim() : '',
        recordedTodayKeys: Array.isArray(value.recordedTodayKeys)
          ? value.recordedTodayKeys
              .filter((k) => typeof k === 'string' && k.trim().length > 0)
              .map((k) => k.trim().toUpperCase())
          : [],
        updatedAtMs: Number(value.updatedAtMs || 0),
      })
    }
    return schedules
  } catch {
    return []
  }
}

export async function getFiredClassAlarmsForDate(dateKey) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateKey || ''))) return new Set()
  try {
    const token = await getRtdbAdminAccessToken()
    const url = `${getRtdbBaseUrl()}/campusFiredClassAlarms/${encodeURIComponent(dateKey)}.json`
    const res = await fetch(url, {
      cache: 'no-store',
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(3000),
    })
    if (!res.ok) return new Set()
    const data = await res.json()
    if (!data || typeof data !== 'object') return new Set()
    return new Set(Object.keys(data))
  } catch {
    return new Set()
  }
}

export async function markClassAlarmFired(dateKey, dedupKey, meta = {}) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateKey || ''))) return false
  try {
    const token = await getRtdbAdminAccessToken()
    const safeKey = sanitizeRtdbKey(dedupKey)
    const url = `${getRtdbBaseUrl()}/campusFiredClassAlarms/${encodeURIComponent(dateKey)}/${encodeURIComponent(safeKey)}.json`
    const res = await fetch(url, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json; charset=UTF-8',
      },
      body: JSON.stringify({
        firedAtMs: Date.now(),
        ...meta,
      }),
      signal: AbortSignal.timeout(3000),
    })
    return res.ok
  } catch {
    return false
  }
}

export async function pruneOldFiredClassAlarms(currentDateKey) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(currentDateKey || ''))) return
  try {
    const token = await getRtdbAdminAccessToken()
    const url = `${getRtdbBaseUrl()}/campusFiredClassAlarms.json?shallow=true`
    const res = await fetch(url, {
      cache: 'no-store',
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(2500),
    })
    if (!res.ok) return
    const keysObj = await res.json()
    if (!keysObj || typeof keysObj !== 'object') return
    const currentMs = Date.parse(`${currentDateKey}T00:00:00Z`)
    if (!Number.isFinite(currentMs)) return
    const staleKeys = Object.keys(keysObj).filter((k) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(k) || k === currentDateKey) return false
      const kMs = Date.parse(`${k}T00:00:00Z`)
      return Number.isFinite(kMs) && currentMs - kMs > 2 * 24 * 60 * 60 * 1000
    })
    await Promise.allSettled(
      staleKeys.slice(0, 10).map((k) =>
        fetch(`${getRtdbBaseUrl()}/campusFiredClassAlarms/${encodeURIComponent(k)}.json`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(2500),
        }),
      ),
    )
  } catch {
    // Non-fatal cleanup
  }
}

function getFcmProjectId() {
  const envProjectId = (process.env.FCM_PROJECT_ID || '').trim()
  if (/^[a-z][a-z0-9-]{4,29}$/.test(envProjectId)) return envProjectId
  return 'ics-academy-push'
}

async function getGoogleFcmMessagingAccessToken() {
  const nowMs = Date.now()
  if (cachedFcmAccessToken && nowMs < cachedFcmTokenExpiryMs - 60_000) {
    return cachedFcmAccessToken
  }

  const creds = loadServiceAccountCredentials()
  if (!creds) return null

  const iat = Math.floor(nowMs / 1000)
  const exp = iat + 3600
  const header = toBase64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const claimSet = toBase64Url(
    JSON.stringify({
      iss: creds.clientEmail,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      iat,
      exp,
    }),
  )
  const unsignedJwt = `${header}.${claimSet}`
  const signer = crypto.createSign('RSA-SHA256')
  signer.update(unsignedJwt)
  signer.end()
  const signature = toBase64Url(signer.sign(creds.privateKey))
  const assertion = `${unsignedJwt}.${signature}`

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  })
  if (!tokenRes.ok) return null
  const tokenData = await tokenRes.json()
  if (!tokenData?.access_token) return null

  cachedFcmAccessToken = tokenData.access_token
  cachedFcmTokenExpiryMs = nowMs + (Number(tokenData.expires_in) || 3500) * 1000
  return cachedFcmAccessToken
}

export async function dispatchFcmClassAlarm(targets, payload, ttlSeconds = 180) {
  if (!Array.isArray(targets) || targets.length === 0) {
    return { sent: 0, failed: 0 }
  }
  const accessToken = await getGoogleFcmMessagingAccessToken()
  if (!accessToken) {
    return { sent: 0, failed: targets.length }
  }
  const projectId = getFcmProjectId()
  const endpoint = `https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`

  const results = await Promise.allSettled(
    targets.map(async (target) => {
      const fcmBody = {
        message: {
          ...target,
          data: {
            title: String(payload.title || 'ICS Academy Class Time'),
            body: String(payload.body || ''),
            href: String(payload.href || '#usthad-attendance'),
            hrefYes: String(payload.hrefYes || payload.href || '#usthad-attendance'),
            hrefNo: String(payload.hrefNo || ''),
            tag: String(payload.tag || ''),
            notificationId: String(payload.notificationId || ''),
            type: 'class-alarm',
            alarmKind: String(payload.alarmKind || 'class-start'),
            classLabel: String(payload.classLabel || ''),
            periodLabel: String(payload.periodLabel || ''),
            subject: String(payload.subject || ''),
            timeRange: String(payload.timeRange || ''),
            durationSeconds: String(payload.durationSeconds || 30),
            senderId: '',
            senderName: 'ICS Academy Alarm',
            senderAvatarUrl: '',
            recipientId: String(payload.recipientId || ''),
            messageId: '',
            callId: '',
            callType: '',
            callerName: '',
            callerSubtitle: '',
            roomId: '',
            callAction: '',
          },
          android: {
            priority: 'HIGH',
            ttl: `${ttlSeconds}s`,
          },
        },
      }
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json; charset=UTF-8',
        },
        body: JSON.stringify(fcmBody),
      })
      if (!res.ok) {
        const errText = await res.text().catch(() => '')
        if (
          target.token &&
          (res.status === 404 ||
            errText.includes('UNREGISTERED') ||
            errText.includes('NOT_FOUND') ||
            errText.includes('INVALID_ARGUMENT'))
        ) {
          await deleteFcmTokenByToken(target.token).catch(() => {})
        }
        throw new Error(`FCM v1 alarm error (${res.status})`)
      }
      return true
    }),
  )

  const sent = results.filter((r) => r.status === 'fulfilled').length
  return { sent, failed: results.length - sent }
}


