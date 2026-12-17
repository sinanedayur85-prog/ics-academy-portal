'use client'

/**
 * Permanent Offline Orbit Male Voice Cache (2-Tier Local Storage)
 *
 * Tier 1: Pre-bundled static Orbit MP3/WAV files under /audio/orbit/...
 *         (instant <5ms playback, 100% offline inside both Web PWA and Android APK)
 * Tier 2: Persistent on-device IndexedDB storage (survives app restarts & airplane mode)
 *         Every verified Orbit male voice clip downloaded once is permanently saved locally
 *         so subsequent plays are instant with zero network latency and zero API calls.
 */

const ORBIT_IDB_NAME = 'ics_orbit_voice_offline_v1'
const ORBIT_IDB_STORE = 'clips'
const ORBIT_IDB_VERSION = 1
const MAX_STORED_ORBIT_CLIPS = 120

export interface StoredOrbitClip {
  key: string
  clipId?: string
  language: 'ml' | 'en' | 'ar'
  voiceUsed: 'Orbit'
  mimeType: string
  audioBase64: string
  updatedAt: number
}

export interface ResolvedOrbitAudio {
  audioBase64: string
  mimeType: string
  voiceUsed: 'Orbit'
  source: 'memory' | 'bundled' | 'offline-db' | 'network'
}

const missingBundledUrlCache = new Set<string>()
let openDbPromise: Promise<IDBDatabase | null> | null = null

export const ORBIT_RTDB_CACHE_BASE_URL =
  'https://ics-academy-push-default-rtdb.asia-southeast1.firebasedatabase.app/campusChatMeta/__orbitTtsCache'

export function computeOrbitFnvHash(
  language: 'ml' | 'en' | 'ar',
  text: string,
): string {
  const cleanText = text.trim()
  // Fast deterministic 64-bit FNV-1a dual-lane hash (works in HTTP & HTTPS contexts)
  let h1 = 0x811c9dc5
  let h2 = 0x9e3779b9
  const input = `${language}:${cleanText}`
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i)
    h1 ^= ch
    h1 = Math.imul(h1, 0x01000193)
    h2 ^= ch + (i & 0xff)
    h2 = Math.imul(h2, 0x85ebca6b)
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`
}

export function getOrbitRtdbCacheNodeId(
  language: 'ml' | 'en' | 'ar',
  text: string,
): string {
  return `${language}_${computeOrbitFnvHash(language, text)}`
}

export function computeOrbitCacheKey(
  language: 'ml' | 'en' | 'ar',
  text: string,
  clipId?: string,
): string {
  const cleanText = text.trim()
  const cleanClip = (clipId || '').trim()
  if (cleanClip) {
    return `orbit-clip-v1:${cleanClip}:${language}`
  }
  const hex = computeOrbitFnvHash(language, cleanText)
  return `orbit-text-v1:${language}:${hex}`
}

export function getBundledOrbitAlarmFilename(phrase: string): string {
  const clean = phrase.trim()
  if (clean === 'يا مدرس، يرجى تسجيل حضور طلاب فصل هذه الحصة اليوم.') {
    return 'generic.mp3'
  }
  const hex = computeOrbitFnvHash('ar', clean)
  return `orbit_${hex}.mp3`
}

export function getBundledOrbitAlarmStaticUrl(phrase: string): string {
  return `/audio/orbit/alarm/${getBundledOrbitAlarmFilename(phrase)}`
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000
  let binary = ''
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length))
    binary += String.fromCharCode(...slice)
  }
  return window.btoa(binary)
}

function getOrbitIdb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || typeof window.indexedDB === 'undefined') {
    return Promise.resolve(null)
  }
  if (openDbPromise) return openDbPromise

  openDbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = window.indexedDB.open(ORBIT_IDB_NAME, ORBIT_IDB_VERSION)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains(ORBIT_IDB_STORE)) {
          const store = db.createObjectStore(ORBIT_IDB_STORE, { keyPath: 'key' })
          store.createIndex('updatedAt', 'updatedAt', { unique: false })
          store.createIndex('clipId', 'clipId', { unique: false })
        }
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => {
        openDbPromise = null
        resolve(null)
      }
    } catch {
      openDbPromise = null
      resolve(null)
    }
  })

  return openDbPromise
}

/**
 * Tier 1: Try loading a pre-bundled static Orbit audio file from /audio/orbit/...
 */
export async function loadBundledOrbitAudio(
  staticUrl?: string,
): Promise<ResolvedOrbitAudio | null> {
  if (typeof window === 'undefined' || !staticUrl) return null
  const cleanUrl = staticUrl.trim()
  if (!cleanUrl || missingBundledUrlCache.has(cleanUrl)) return null

  try {
    const res = await fetch(cleanUrl, { cache: 'force-cache' })
    const contentType = (res.headers.get('content-type') || '').toLowerCase()
    if (!res.ok || !contentType.startsWith('audio/')) {
      missingBundledUrlCache.add(cleanUrl)
      return null
    }
    const buf = await res.arrayBuffer()
    if (buf.byteLength < 1000) {
      missingBundledUrlCache.add(cleanUrl)
      return null
    }
    const bytes = new Uint8Array(buf)
    return {
      audioBase64: uint8ArrayToBase64(bytes),
      mimeType: contentType.split(';')[0] || 'audio/mpeg',
      voiceUsed: 'Orbit',
      source: 'bundled',
    }
  } catch {
    return null
  }
}

/**
 * Tier 2: Read a permanently saved Orbit voice clip from on-device IndexedDB.
 */
export async function readOrbitClipFromOfflineDb(
  key: string,
  fallbackTextKey?: string,
): Promise<ResolvedOrbitAudio | null> {
  const db = await getOrbitIdb()
  if (!db) return null

  const readSingle = (lookupKey: string): Promise<StoredOrbitClip | null> =>
    new Promise((resolve) => {
      try {
        const tx = db.transaction(ORBIT_IDB_STORE, 'readonly')
        const req = tx.objectStore(ORBIT_IDB_STORE).get(lookupKey)
        req.onsuccess = () => {
          const val = req.result as StoredOrbitClip | undefined
          if (
            val &&
            typeof val.audioBase64 === 'string' &&
            val.audioBase64.length > 500 &&
            val.voiceUsed === 'Orbit'
          ) {
            resolve(val)
          } else {
            resolve(null)
          }
        }
        req.onerror = () => resolve(null)
      } catch {
        resolve(null)
      }
    })

  const found =
    (await readSingle(key)) ||
    (fallbackTextKey && fallbackTextKey !== key
      ? await readSingle(fallbackTextKey)
      : null)

  if (!found) return null
  return {
    audioBase64: found.audioBase64,
    mimeType: found.mimeType || 'audio/wav',
    voiceUsed: 'Orbit',
    source: 'offline-db',
  }
}

/**
 * Permanently persist a verified Orbit male voice clip in on-device IndexedDB.
 */
export async function saveOrbitClipToOfflineDb(params: {
  key: string
  clipId?: string
  language: 'ml' | 'en' | 'ar'
  mimeType: string
  audioBase64: string
}): Promise<void> {
  if (!params.audioBase64 || params.audioBase64.length < 500) return
  const db = await getOrbitIdb()
  if (!db) return

  const record: StoredOrbitClip = {
    key: params.key,
    clipId: params.clipId,
    language: params.language,
    voiceUsed: 'Orbit',
    mimeType: params.mimeType || 'audio/wav',
    audioBase64: params.audioBase64,
    updatedAt: Date.now(),
  }

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(ORBIT_IDB_STORE, 'readwrite')
      tx.objectStore(ORBIT_IDB_STORE).put(record)
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
    } catch {
      resolve()
    }
  })

  // Prune oldest clips only if exceeding MAX_STORED_ORBIT_CLIPS
  try {
    const tx = db.transaction(ORBIT_IDB_STORE, 'readwrite')
    const store = tx.objectStore(ORBIT_IDB_STORE)
    const countReq = store.count()
    countReq.onsuccess = () => {
      const total = countReq.result || 0
      if (total <= MAX_STORED_ORBIT_CLIPS) return
      const excess = total - MAX_STORED_ORBIT_CLIPS
      let deleted = 0
      const idx = store.index('updatedAt')
      const cursorReq = idx.openCursor()
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result
        if (!cursor || deleted >= excess) return
        store.delete(cursor.primaryKey)
        deleted += 1
        cursor.continue()
      }
    }
  } catch {
    // Non-fatal prune failure
  }
}

/**
 * Returns the set of clipIds currently saved offline in IndexedDB.
 */
export async function listOfflineSavedOrbitClipIds(): Promise<Set<string>> {
  const result = new Set<string>()
  const db = await getOrbitIdb()
  if (!db) return result

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(ORBIT_IDB_STORE, 'readonly')
      const store = tx.objectStore(ORBIT_IDB_STORE)
      const req = store.getAll()
      req.onsuccess = () => {
        const items = (req.result || []) as StoredOrbitClip[]
        for (const item of items) {
          if (item.voiceUsed === 'Orbit' && item.clipId) {
            result.add(item.clipId)
          }
        }
        resolve(result)
      }
      req.onerror = () => resolve(result)
    } catch {
      resolve(result)
    }
  })
}

/**
 * Checks whether a bundled static Orbit MP3 exists under /audio/orbit/guide/{chapterId}.mp3
 */
export async function probeBundledGuideClipIds(
  chapterIds: string[],
): Promise<Set<string>> {
  const bundled = new Set<string>()
  if (typeof window === 'undefined' || chapterIds.length === 0) return bundled

  // Probe the first chapter first — if static audio manifest/pack is not bundled yet, avoid 33 HEAD calls
  try {
    const manifestRes = await fetch('/audio/orbit/manifest.json', {
      cache: 'force-cache',
    })
    const ct = (manifestRes.headers.get('content-type') || '').toLowerCase()
    if (manifestRes.ok && ct.includes('application/json')) {
      const manifest = (await manifestRes.json()) as {
        guideIds?: string[]
      }
      if (Array.isArray(manifest?.guideIds)) {
        for (const id of manifest.guideIds) {
          if (chapterIds.includes(id)) {
            bundled.add(`guide:${id}`)
          }
        }
        return bundled
      }
    }
  } catch {
    // No bundled manifest yet — fall back silently to IndexedDB offline cache
  }

  return bundled
}
