'use client'

import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore'
import { ref as rtdbRef, set as rtdbSet } from 'firebase/database'
import { getDownloadURL, ref as storageRef, uploadBytes } from 'firebase/storage'
import {
  ACADEMY_PRINCIPAL,
  OFFICIAL_CLASS_USTHADS,
  applySyncedProfilePhotos,
  getCanonicalProfilePhotoActorId,
  loadAcademyAdminConfig,
  students,
  updateStudentProfilePhoto,
  updateUsthadProfilePhoto,
} from '@/components/dashboard/data'
import {
  db,
  handleFirestoreError,
  OperationType,
  rtdb,
  RTDB_DATABASE_URL,
  sanitizeRtdbKey,
  storage,
} from '@/src/lib/firebase'

export type ProfilePhotoActorRole = 'student' | 'usthad' | 'principal'

export type SyncedProfilePhotoRecord = {
  actorId: string
  actorRole: ProfilePhotoActorRole
  actorName: string
  avatarUrl: string
  updatedAtMs: number
}

const COLLECTION_NAME = 'campusProfilePhotos'
const RTDB_PROFILE_PHOTOS_PATH = 'campusChatMeta/__profilePhotos'
const STORAGE_KEY = 'ics_campus_profile_photos_v1'
const LAST_SYNC_MS_KEY = 'ics_campus_profile_photos_sync_ms_v1'
const PROFILE_PHOTO_IDB_NAME = 'ics_campus_profile_photos_hd_v1'
const PROFILE_PHOTO_IDB_STORE = 'photos'
const PROFILE_PHOTO_SYNC_TTL_MS = 60 * 60 * 1000
export const PROFILE_PHOTOS_UPDATED_EVENT = 'ics-profile-photos-updated'

// Support crystal-clear Ultra-HD portraits up to 3.2 MB in RTDB & IndexedDB
const MAX_AVATAR_URL_LENGTH = 3_200_000
// Firestore security rule cap for inline base64 strings (https:// Storage URLs are <200 chars)
const FIRESTORE_MAX_AVATAR_LENGTH = 245_000

let activeRefCount = 0
let activeRefreshTimer: number | null = null
let activeFetchPromise: Promise<void> | null = null
let hasMigratedLocalPhotos = false
const inFlightOptimisticUpdates = new Map<string, SyncedProfilePhotoRecord>()
const memoryHdPhotoRecords: Record<string, SyncedProfilePhotoRecord> = {}

function isValidAvatarUrl(url: string): boolean {
  const clean = url.trim()
  if (!clean || clean.length > MAX_AVATAR_URL_LENGTH) return false
  return (
    /^data:image\/(jpeg|jpg|png|webp);base64,/i.test(clean) ||
    clean.startsWith('/') ||
    clean.startsWith('https://')
  )
}

function isValidPortalActorId(actorId: string): boolean {
  return (
    /^(st[d]?|usthad|principal)-[a-zA-Z0-9_-]+$/.test(actorId) &&
    actorId.length >= 4 &&
    actorId.length <= 64
  )
}

function openProfilePhotoIdb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || typeof window.indexedDB === 'undefined') {
    return Promise.resolve(null)
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(PROFILE_PHOTO_IDB_NAME, 1)
      req.onupgradeneeded = () => {
        const idb = req.result
        if (!idb.objectStoreNames.contains(PROFILE_PHOTO_IDB_STORE)) {
          idb.createObjectStore(PROFILE_PHOTO_IDB_STORE, { keyPath: 'actorId' })
        }
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
}

async function loadProfilePhotosFromIndexedDb(): Promise<Record<string, SyncedProfilePhotoRecord>> {
  const idb = await openProfilePhotoIdb()
  if (!idb) return {}
  return new Promise((resolve) => {
    try {
      const tx = idb.transaction(PROFILE_PHOTO_IDB_STORE, 'readonly')
      const store = tx.objectStore(PROFILE_PHOTO_IDB_STORE)
      const req = store.getAll()
      req.onsuccess = () => {
        const out: Record<string, SyncedProfilePhotoRecord> = {}
        const rows = Array.isArray(req.result) ? (req.result as SyncedProfilePhotoRecord[]) : []
        for (const rec of rows) {
          if (rec && rec.actorId && typeof rec.avatarUrl === 'string' && isValidAvatarUrl(rec.avatarUrl)) {
            out[rec.actorId] = rec
          }
        }
        resolve(out)
      }
      req.onerror = () => resolve({})
    } catch {
      resolve({})
    }
  })
}

async function saveProfilePhotosToIndexedDb(
  records: Record<string, SyncedProfilePhotoRecord>,
): Promise<void> {
  const idb = await openProfilePhotoIdb()
  if (!idb) return
  return new Promise((resolve) => {
    try {
      const tx = idb.transaction(PROFILE_PHOTO_IDB_STORE, 'readwrite')
      const store = tx.objectStore(PROFILE_PHOTO_IDB_STORE)
      for (const rec of Object.values(records)) {
        if (rec && rec.actorId && isValidAvatarUrl(rec.avatarUrl)) {
          store.put(rec)
        }
      }
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
    } catch {
      resolve()
    }
  })
}

export function loadCachedProfilePhotos(): Record<string, SyncedProfilePhotoRecord> {
  const merged: Record<string, SyncedProfilePhotoRecord> = { ...memoryHdPhotoRecords }
  if (typeof window === 'undefined') return merged
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, SyncedProfilePhotoRecord>
      if (parsed && typeof parsed === 'object') {
        for (const [k, rec] of Object.entries(parsed)) {
          if (!rec || !isValidAvatarUrl(rec.avatarUrl || '')) continue
          const existing = merged[k]
          if (!existing || (rec.updatedAtMs || 0) > (existing.updatedAtMs || 0)) {
            merged[k] = rec
          }
        }
      }
    }
  } catch {
    // Ignore localStorage read errors
  }
  return merged
}

function saveCachedProfilePhotos(records: Record<string, SyncedProfilePhotoRecord>): void {
  for (const [k, rec] of Object.entries(records)) {
    if (rec && isValidAvatarUrl(rec.avatarUrl || '')) {
      memoryHdPhotoRecords[k] = rec
    }
  }
  if (typeof window === 'undefined') return

  // Always persist full Ultra-HD records into unlimited IndexedDB
  void saveProfilePhotosToIndexedDb(records)

  // Keep localStorage mirror slim & quota-safe (store URLs + compact photos only)
  try {
    const compact: Record<string, SyncedProfilePhotoRecord> = {}
    let totalChars = 0
    const sorted = Object.entries(records).sort(
      (a, b) => (b[1]?.updatedAtMs || 0) - (a[1]?.updatedAtMs || 0),
    )
    for (const [k, rec] of sorted) {
      if (!rec || !isValidAvatarUrl(rec.avatarUrl || '')) continue
      const isUrl = rec.avatarUrl.startsWith('https://') || rec.avatarUrl.startsWith('/')
      if (!isUrl && rec.avatarUrl.length > 220_000) continue
      if (totalChars + rec.avatarUrl.length > 1_600_000) continue
      compact[k] = rec
      totalChars += rec.avatarUrl.length
    }
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(compact))
  } catch {
    // Ignore localStorage quota limits; IndexedDB + RTDB hold the full HD copies
  }
}

function applyRecordsToApp(records: Record<string, SyncedProfilePhotoRecord>): void {
  const urlMap: Record<string, string> = {}
  for (const [id, rec] of Object.entries(records)) {
    if (rec && typeof rec.avatarUrl === 'string' && isValidAvatarUrl(rec.avatarUrl)) {
      const canonical = getCanonicalProfilePhotoActorId(rec.actorId || id)
      if (canonical) {
        urlMap[canonical] = rec.avatarUrl
      }
    }
  }
  applySyncedProfilePhotos(urlMap)
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(PROFILE_PHOTOS_UPDATED_EVENT))
    window.dispatchEvent(new CustomEvent('ics-academy-config-updated'))
  }
}

function isBrowserOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false
}

function isOfflineOrTransientFirestoreError(error: unknown): boolean {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code ?? '').toLowerCase()
      : ''
  const msg = (error instanceof Error ? error.message : String(error)).toLowerCase()
  return (
    code === 'unavailable' ||
    code === 'failed-precondition' ||
    code === 'deadline-exceeded' ||
    code === 'aborted' ||
    msg.includes('client is offline') ||
    msg.includes('offline') ||
    msg.includes('unavailable') ||
    msg.includes('network') ||
    msg.includes('failed to fetch')
  )
}

function dataUrlToBlob(dataUrl: string): { blob: Blob; mimeType: string; ext: string } | null {
  try {
    const match = dataUrl.match(/^data:(image\/(jpeg|jpg|png|webp));base64,(.+)$/i)
    if (!match) return null
    const mimeType = match[1].toLowerCase()
    const extRaw = match[2].toLowerCase()
    const ext = extRaw === 'jpeg' ? 'jpg' : extRaw
    const bin = atob(match[3])
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i += 1) {
      bytes[i] = bin.charCodeAt(i)
    }
    return { blob: new Blob([bytes], { type: mimeType }), mimeType, ext }
  } catch {
    return null
  }
}

async function tryUploadProfilePhotoToStorage(
  canonicalId: string,
  dataUrl: string,
): Promise<string | null> {
  if (typeof window === 'undefined' || isBrowserOffline()) return null
  if (!dataUrl.startsWith('data:image/')) return null
  const decoded = dataUrlToBlob(dataUrl)
  if (!decoded) return null

  const objectPath = `campusProfilePhotos/${sanitizeRtdbKey(canonicalId)}_${Date.now()}.${decoded.ext}`
  const targetRef = storageRef(storage, objectPath)

  try {
    const uploaded = await Promise.race<string | null>([
      (async () => {
        await uploadBytes(targetRef, decoded.blob, {
          contentType: decoded.mimeType,
          cacheControl: 'public, max-age=31536000',
        })
        const url = await getDownloadURL(targetRef)
        return url && url.startsWith('https://') ? url : null
      })(),
      new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 3500)),
    ])
    return uploaded
  } catch {
    return null
  }
}

async function persistPhotoDocToFirestore(record: SyncedProfilePhotoRecord): Promise<boolean> {
  const canonicalId = getCanonicalProfilePhotoActorId(record.actorId)
  if (!isValidPortalActorId(canonicalId) || !isValidAvatarUrl(record.avatarUrl)) {
    return false
  }
  // Firestore doc rules cap inline base64 strings at 250 KB; Ultra-HD inline photos sync via RTDB
  if (record.avatarUrl.length > FIRESTORE_MAX_AVATAR_LENGTH) {
    return false
  }
  if (isBrowserOffline()) {
    return false
  }
  const docRef = doc(db, COLLECTION_NAME, canonicalId)
  const path = `${COLLECTION_NAME}/${canonicalId}`
  const safeName = (record.actorName || canonicalId).trim().slice(0, 120) || 'Member'
  const safeRole: ProfilePhotoActorRole =
    record.actorRole === 'principal' || record.actorRole === 'usthad' ? record.actorRole : 'student'
  const safeUpdatedAtMs = Math.max(1, Math.floor(record.updatedAtMs || Date.now()))

  try {
    const snap = await getDoc(docRef)
    if (snap.exists()) {
      await updateDoc(docRef, {
        actorRole: safeRole,
        actorName: safeName,
        avatarUrl: record.avatarUrl,
        updatedAtMs: safeUpdatedAtMs,
      })
    } else {
      await setDoc(docRef, {
        actorId: canonicalId,
        campusId: 'ics-academy',
        actorRole: safeRole,
        actorName: safeName,
        avatarUrl: record.avatarUrl,
        createdAt: serverTimestamp(),
        updatedAtMs: safeUpdatedAtMs,
      })
    }
    return true
  } catch (error) {
    if (isOfflineOrTransientFirestoreError(error)) {
      return false
    }
    const msg = error instanceof Error ? error.message : String(error)
    if (msg.includes('permission') || msg.includes('insufficient')) {
      try {
        handleFirestoreError(error, OperationType.WRITE, path)
      } catch {
        // Logged with structured FirestoreErrorInfo
      }
    }
    return false
  }
}

async function migrateExistingLocalPhotosToFirestore(
  remoteRecords: Record<string, SyncedProfilePhotoRecord>,
): Promise<void> {
  if (hasMigratedLocalPhotos || typeof window === 'undefined' || isBrowserOffline()) return
  hasMigratedLocalPhotos = true

  const config = loadAcademyAdminConfig()
  const toUpload: SyncedProfilePhotoRecord[] = []

  // Migrate any locally saved student custom photos not yet in Firestore
  for (const [studentId, edit] of Object.entries(config.editedStudents ?? {})) {
    const avatarUrl = typeof edit?.avatarUrl === 'string' ? edit.avatarUrl.trim() : ''
    if (!avatarUrl || !avatarUrl.startsWith('data:image/') || !isValidAvatarUrl(avatarUrl)) continue
    const canonicalId = getCanonicalProfilePhotoActorId(studentId)
    if (!isValidPortalActorId(canonicalId) || remoteRecords[canonicalId]) continue
    const matchedStudent = students.find((s) => s.id === canonicalId)
    toUpload.push({
      actorId: canonicalId,
      actorRole: 'student',
      actorName: matchedStudent?.name || edit.name || canonicalId,
      avatarUrl,
      updatedAtMs: Math.max(1, config.updatedAtMs || Date.now()),
    })
  }

  // Migrate any locally saved usthad/principal custom photos not yet in Firestore
  for (const [usthadId, edit] of Object.entries(config.editedUsthads ?? {})) {
    const avatarUrl = typeof edit?.avatarUrl === 'string' ? edit.avatarUrl.trim() : ''
    if (!avatarUrl || !avatarUrl.startsWith('data:image/') || !isValidAvatarUrl(avatarUrl)) continue
    const canonicalId = getCanonicalProfilePhotoActorId(usthadId)
    if (!isValidPortalActorId(canonicalId) || remoteRecords[canonicalId]) continue
    const matchedUsthad = OFFICIAL_CLASS_USTHADS.find((u) => u.id === canonicalId)
    const isPrincipal = canonicalId === ACADEMY_PRINCIPAL.usthadId
    toUpload.push({
      actorId: canonicalId,
      actorRole: isPrincipal ? 'principal' : 'usthad',
      actorName: matchedUsthad?.name || (isPrincipal ? ACADEMY_PRINCIPAL.name : canonicalId),
      avatarUrl,
      updatedAtMs: Math.max(1, config.updatedAtMs || Date.now()),
    })
  }

  for (const rec of toUpload) {
    if (isBrowserOffline()) {
      hasMigratedLocalPhotos = false
      break
    }
    const ok = await persistPhotoDocToFirestore(rec)
    if (!ok) {
      hasMigratedLocalPhotos = false
      break
    }
  }
}

export async function saveProfilePhotoToFirestore(input: {
  actorId: string
  actorRole: ProfilePhotoActorRole
  actorName: string
  avatarUrl: string
}): Promise<boolean> {
  const canonicalId = getCanonicalProfilePhotoActorId(input.actorId)
  const rawAvatar = typeof input.avatarUrl === 'string' ? input.avatarUrl.trim() : ''
  if (!isValidPortalActorId(canonicalId) || !isValidAvatarUrl(rawAvatar)) {
    return false
  }

  const timestamp = Date.now()
  // 1. Immediate optimistic UI update at full Ultra-HD clarity before network round-trip
  const optimisticRecord: SyncedProfilePhotoRecord = {
    actorId: canonicalId,
    actorRole: input.actorRole,
    actorName: (input.actorName || canonicalId).trim().slice(0, 120),
    avatarUrl: rawAvatar,
    updatedAtMs: timestamp,
  }

  inFlightOptimisticUpdates.set(canonicalId, optimisticRecord)
  const cached = loadCachedProfilePhotos()
  cached[canonicalId] = optimisticRecord
  saveCachedProfilePhotos(cached)

  if (optimisticRecord.actorRole === 'student') {
    updateStudentProfilePhoto(canonicalId, rawAvatar)
  } else {
    updateUsthadProfilePhoto(canonicalId, rawAvatar)
  }
  applyRecordsToApp(cached)

  // 2. Try uploading full cropped Ultra-HD blob to Firebase Storage for permanent CDN URL;
  // if unavailable, keep full Ultra-HD data URL intact for RTDB + IndexedDB sync (zero quality loss!)
  const uploadedStorageUrl = await tryUploadProfilePhotoToStorage(canonicalId, rawAvatar)
  const finalAvatarUrl = uploadedStorageUrl || rawAvatar
  const finalRecord: SyncedProfilePhotoRecord = {
    ...optimisticRecord,
    avatarUrl: finalAvatarUrl,
  }

  if (uploadedStorageUrl) {
    inFlightOptimisticUpdates.set(canonicalId, finalRecord)
    const refreshedCache = loadCachedProfilePhotos()
    refreshedCache[canonicalId] = finalRecord
    saveCachedProfilePhotos(refreshedCache)
    if (finalRecord.actorRole === 'student') {
      updateStudentProfilePhoto(canonicalId, finalAvatarUrl)
    } else {
      updateUsthadProfilePhoto(canonicalId, finalAvatarUrl)
    }
    applyRecordsToApp(refreshedCache)
  }

  // 3. Persist to RTDB (handles multi-MB Ultra-HD seamlessly) + Firestore (when URL or <=245KB)
  const rtdbPath = `${RTDB_PROFILE_PHOTOS_PATH}/${sanitizeRtdbKey(canonicalId)}`
  const rtdbPromise = rtdbSet(rtdbRef(rtdb, rtdbPath), finalRecord)
    .then(() => true)
    .catch(() =>
      fetch(`${RTDB_DATABASE_URL}/${rtdbPath}.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(finalRecord),
      })
        .then((res) => res.ok)
        .catch(() => false),
    )

  try {
    const [rtdbOk, fsOk] = await Promise.all([rtdbPromise, persistPhotoDocToFirestore(finalRecord)])
    return rtdbOk || fsOk
  } finally {
    const latest = inFlightOptimisticUpdates.get(canonicalId)
    if (latest && latest.updatedAtMs === timestamp) {
      inFlightOptimisticUpdates.delete(canonicalId)
    }
  }
}

async function fetchProfilePhotosFromFirestore(force = false): Promise<void> {
  if (typeof window === 'undefined' || isBrowserOffline()) return
  if (!force) {
    try {
      const lastSync = Number(window.localStorage.getItem(LAST_SYNC_MS_KEY) || '0')
      if (lastSync > 0 && Date.now() - lastSync < PROFILE_PHOTO_SYNC_TTL_MS) {
        return
      }
    } catch {
      // Proceed with fetch
    }
  }
  if (activeFetchPromise) return activeFetchPromise

  activeFetchPromise = (async () => {
    const idbCached = await loadProfilePhotosFromIndexedDb()
    const merged: Record<string, SyncedProfilePhotoRecord> = {
      ...loadCachedProfilePhotos(),
      ...idbCached,
    }
    const mergePhotoEntry = (rawId: string, data: Record<string, unknown>) => {
      const rawActorId = typeof data.actorId === 'string' && data.actorId ? data.actorId : rawId
      const canonicalId = getCanonicalProfilePhotoActorId(rawActorId)
      const avatarUrl = typeof data.avatarUrl === 'string' ? data.avatarUrl.trim() : ''
      if (!canonicalId || !isValidAvatarUrl(avatarUrl)) return
      const role: ProfilePhotoActorRole =
        data.actorRole === 'principal' || data.actorRole === 'usthad' ? data.actorRole : 'student'
      const updatedAtMs =
        typeof data.updatedAtMs === 'number' && data.updatedAtMs > 0 ? data.updatedAtMs : 1
      const existing = merged[canonicalId]
      if (!existing || updatedAtMs > existing.updatedAtMs) {
        merged[canonicalId] = {
          actorId: canonicalId,
          actorRole: role,
          actorName: typeof data.actorName === 'string' ? data.actorName : canonicalId,
          avatarUrl,
          updatedAtMs,
        }
      }
    }

    try {
      const rtdbRes = await fetch(`${RTDB_DATABASE_URL}/${RTDB_PROFILE_PHOTOS_PATH}.json`, {
        method: 'GET',
        cache: 'no-store',
      })
      if (rtdbRes.ok) {
        const rtdbVal = (await rtdbRes.json()) as Record<string, Record<string, unknown>> | null
        if (rtdbVal && typeof rtdbVal === 'object') {
          for (const [k, v] of Object.entries(rtdbVal)) {
            if (v && typeof v === 'object') mergePhotoEntry(k, v)
          }
        }
      }
    } catch {
      // Ignore RTDB fetch error
    }

    try {
      const q = query(
        collection(db, COLLECTION_NAME),
        where('campusId', '==', 'ics-academy'),
        limit(200),
      )
      const snapshot = await getDocs(q)
      snapshot.forEach((docSnap) => {
        mergePhotoEntry(docSnap.id, docSnap.data() as Record<string, unknown>)
      })
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error)
      if (msg.includes('permission') || msg.includes('insufficient')) {
        try {
          handleFirestoreError(error, OperationType.LIST, COLLECTION_NAME)
        } catch {
          // Logged safely; RTDB & cached profile photos remain active
        }
      }
    }

    try {
      for (const [id, optimistic] of inFlightOptimisticUpdates.entries()) {
        const remote = merged[id]
        if (!remote || optimistic.updatedAtMs >= remote.updatedAtMs) {
          merged[id] = optimistic
        }
      }

      saveCachedProfilePhotos(merged)
      try {
        window.localStorage.setItem(LAST_SYNC_MS_KEY, String(Date.now()))
      } catch {
        // Ignore storage error
      }
      applyRecordsToApp(merged)
      void migrateExistingLocalPhotosToFirestore(merged)
    } finally {
      activeFetchPromise = null
    }
  })()

  return activeFetchPromise
}

/**
 * Starts cached Ultra-HD profile photo synchronization (IndexedDB + RTDB + Storage + Firestore).
 * Reference-counted so multiple components can safely call it and clean up on unmount.
 */
export function startCampusProfilePhotosSync(): () => void {
  if (typeof window === 'undefined') {
    return () => {}
  }

  activeRefCount += 1

  // Immediately hydrate from localStorage & memory cache on mount
  const initialCached = loadCachedProfilePhotos()
  if (Object.keys(initialCached).length > 0) {
    applyRecordsToApp(initialCached)
  }

  // Hydrate full Ultra-HD photos from IndexedDB asynchronously for zero-flicker crisp avatars
  void loadProfilePhotosFromIndexedDb().then((idbRecords) => {
    if (Object.keys(idbRecords).length === 0) return
    const merged: Record<string, SyncedProfilePhotoRecord> = { ...loadCachedProfilePhotos() }
    let changed = false
    for (const [k, rec] of Object.entries(idbRecords)) {
      const existing = merged[k]
      if (!existing || rec.updatedAtMs >= existing.updatedAtMs) {
        merged[k] = rec
        memoryHdPhotoRecords[k] = rec
        changed = true
      }
    }
    if (changed) {
      applyRecordsToApp(merged)
    }
  })

  void fetchProfilePhotosFromFirestore(false)

  if (activeRefreshTimer === null) {
    activeRefreshTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void fetchProfilePhotosFromFirestore(false)
      }
    }, PROFILE_PHOTO_SYNC_TTL_MS)
  }

  return () => {
    activeRefCount = Math.max(0, activeRefCount - 1)
    if (activeRefCount === 0 && activeRefreshTimer !== null) {
      window.clearInterval(activeRefreshTimer)
      activeRefreshTimer = null
    }
  }
}
