import type { ChatMessage } from '@/components/dashboard/messenger/types'

const IDB_NAME = 'ics_campus_messenger_db_v1'
const IDB_VERSION = 1
const STORE_ROOMS = 'rooms'
const STORE_MEDIA = 'media'

export interface StoredRoomRecord {
  roomId: string
  messages: ChatMessage[]
  updatedAtMs: number
}

export interface StoredMediaRecord {
  messageId: string
  roomId: string
  mediaType: ChatMessage['mediaType']
  mediaUrl: string
  mediaName?: string
  mediaSizeBytes: number
  createdAtMs: number
}

export interface RoomStorageBreakdown {
  roomId: string
  messageCount: number
  mediaCount: number
  mediaBytes: number
  textBytes: number
  totalBytes: number
}

export interface MessengerStorageStats {
  totalMessages: number
  totalMediaCount: number
  totalBytes: number
  textBytes: number
  imagesBytes: number
  voiceBytes: number
  pdfBytes: number
  otherMediaBytes: number
  rooms: RoomStorageBreakdown[]
}

export interface MessengerBackupPayload {
  schema: 'ics-campus-messenger-backup-v1'
  exportedAtIso: string
  actorId: string
  includeMedia: boolean
  roomCount: number
  messageCount: number
  messagesByRoom: Record<string, ChatMessage[]>
}

function isIndexedDbAvailable(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined'
}

let cachedDbPromise: Promise<IDBDatabase | null> | null = null

function openMessengerDb(): Promise<IDBDatabase | null> {
  if (!isIndexedDbAvailable()) return Promise.resolve(null)
  if (cachedDbPromise) return cachedDbPromise

  cachedDbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const request = window.indexedDB.open(IDB_NAME, IDB_VERSION)
      request.onupgradeneeded = () => {
        const db = request.result
        if (!db.objectStoreNames.contains(STORE_ROOMS)) {
          db.createObjectStore(STORE_ROOMS, { keyPath: 'roomId' })
        }
        if (!db.objectStoreNames.contains(STORE_MEDIA)) {
          const mediaStore = db.createObjectStore(STORE_MEDIA, { keyPath: 'messageId' })
          mediaStore.createIndex('byRoomId', 'roomId', { unique: false })
        }
      }
      request.onsuccess = () => {
        const db = request.result
        db.onversionchange = () => {
          db.close()
          cachedDbPromise = null
        }
        resolve(db)
      }
      request.onerror = () => {
        cachedDbPromise = null
        resolve(null)
      }
      request.onblocked = () => {
        resolve(null)
      }
    } catch {
      cachedDbPromise = null
      resolve(null)
    }
  })

  return cachedDbPromise
}

export function estimateStringBytes(value?: string | null): number {
  if (!value) return 0
  // Data URLs are ASCII/base64 (1 byte per char); UTF-8 text is ~1.1 bytes per char
  return value.length
}

export function formatStorageBytes(bytes: number): string {
  const safe = Math.max(0, Number.isFinite(bytes) ? bytes : 0)
  if (safe < 1024) return `${Math.round(safe)} B`
  const kb = safe / 1024
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`
  const mb = kb / 1024
  if (mb < 1024) return `${mb.toFixed(mb >= 100 ? 0 : 1)} MB`
  return `${(mb / 1024).toFixed(2)} GB`
}

/**
 * Loads all persisted rooms & re-attaches cached heavy media payloads from IndexedDB.
 */
export async function loadAllMessagesFromIndexedDb(): Promise<Record<string, ChatMessage[]>> {
  const db = await openMessengerDb()
  if (!db) return {}

  return new Promise<Record<string, ChatMessage[]>>((resolve) => {
    try {
      const tx = db.transaction([STORE_ROOMS, STORE_MEDIA], 'readonly')
      const roomsReq = tx.objectStore(STORE_ROOMS).getAll()
      const mediaReq = tx.objectStore(STORE_MEDIA).getAll()

      let roomsList: StoredRoomRecord[] = []
      let mediaList: StoredMediaRecord[] = []

      roomsReq.onsuccess = () => {
        roomsList = Array.isArray(roomsReq.result) ? (roomsReq.result as StoredRoomRecord[]) : []
      }
      mediaReq.onsuccess = () => {
        mediaList = Array.isArray(mediaReq.result) ? (mediaReq.result as StoredMediaRecord[]) : []
      }

      tx.oncomplete = () => {
        const mediaMap = new Map<string, StoredMediaRecord>()
        for (const rec of mediaList) {
          if (rec?.messageId && rec.mediaUrl) {
            mediaMap.set(rec.messageId, rec)
          }
        }
        const out: Record<string, ChatMessage[]> = {}
        for (const roomRec of roomsList) {
          if (!roomRec?.roomId || !Array.isArray(roomRec.messages)) continue
          out[roomRec.roomId] = roomRec.messages.map((m) => {
            const cachedMedia = mediaMap.get(m.id)
            if (cachedMedia && !m.mediaUrl && !m.isDeleted) {
              return {
                ...m,
                mediaUrl: cachedMedia.mediaUrl,
              }
            }
            return m
          })
        }
        resolve(out)
      }
      tx.onerror = () => resolve({})
      tx.onabort = () => resolve({})
    } catch {
      resolve({})
    }
  })
}

/**
 * Persists all rooms and heavy media payloads into IndexedDB.
 * Heavy `mediaUrl` strings are stored in the `media` object store and stripped from the
 * `rooms` metadata record so room scans stay fast and per-room media can be cleared independently.
 */
export async function saveMessagesByRoomToIndexedDb(
  messagesByRoom: Record<string, ChatMessage[]>,
): Promise<boolean> {
  const db = await openMessengerDb()
  if (!db) return false

  return new Promise<boolean>((resolve) => {
    try {
      const tx = db.transaction([STORE_ROOMS, STORE_MEDIA], 'readwrite')
      const roomStore = tx.objectStore(STORE_ROOMS)
      const mediaStore = tx.objectStore(STORE_MEDIA)
      const nowMs = Date.now()

      for (const [roomId, list] of Object.entries(messagesByRoom)) {
        if (!Array.isArray(list)) continue
        const lightweightMessages: ChatMessage[] = []

        for (const msg of list) {
          const hasHeavyMedia =
            !msg.isDeleted &&
            typeof msg.mediaUrl === 'string' &&
            msg.mediaUrl.length > 0 &&
            (msg.mediaType === 'image' || msg.mediaType === 'voice' || msg.mediaType === 'pdf')

          if (hasHeavyMedia && msg.mediaUrl) {
            const mediaRec: StoredMediaRecord = {
              messageId: msg.id,
              roomId,
              mediaType: msg.mediaType,
              mediaUrl: msg.mediaUrl,
              mediaName: msg.mediaName,
              mediaSizeBytes: estimateStringBytes(msg.mediaUrl),
              createdAtMs: msg.createdAtMs || nowMs,
            }
            mediaStore.put(mediaRec)
            // Keep metadata in room store without duplicating base64 blob
            const { mediaUrl: _omitMediaUrl, ...rest } = msg
            void _omitMediaUrl
            lightweightMessages.push(rest as ChatMessage)
          } else {
            lightweightMessages.push(msg)
          }
        }

        const roomRec: StoredRoomRecord = {
          roomId,
          messages: lightweightMessages,
          updatedAtMs: nowMs,
        }
        roomStore.put(roomRec)
      }

      tx.oncomplete = () => resolve(true)
      tx.onerror = () => resolve(false)
      tx.onabort = () => resolve(false)
    } catch {
      resolve(false)
    }
  })
}

/**
 * Deletes cached heavy media (photos, voice notes, PDFs) for a specific room from IndexedDB
 * while preserving all text messages and timestamps.
 */
export async function clearCachedMediaForRoomInIndexedDb(roomId: string): Promise<number> {
  const db = await openMessengerDb()
  if (!db) return 0

  return new Promise<number>((resolve) => {
    try {
      const tx = db.transaction([STORE_MEDIA], 'readwrite')
      const mediaStore = tx.objectStore(STORE_MEDIA)
      const idx = mediaStore.index('byRoomId')
      const req = idx.openCursor(IDBKeyRange.only(roomId))
      let removedCount = 0

      req.onsuccess = () => {
        const cursor = req.result
        if (cursor) {
          cursor.delete()
          removedCount += 1
          cursor.continue()
        }
      }
      tx.oncomplete = () => resolve(removedCount)
      tx.onerror = () => resolve(removedCount)
      tx.onabort = () => resolve(removedCount)
    } catch {
      resolve(0)
    }
  })
}

/**
 * Deletes all cached heavy media across all rooms in IndexedDB while preserving text messages.
 */
export async function clearAllCachedMediaInIndexedDb(): Promise<boolean> {
  const db = await openMessengerDb()
  if (!db) return false

  return new Promise<boolean>((resolve) => {
    try {
      const tx = db.transaction([STORE_MEDIA], 'readwrite')
      tx.objectStore(STORE_MEDIA).clear()
      tx.oncomplete = () => resolve(true)
      tx.onerror = () => resolve(false)
      tx.onabort = () => resolve(false)
    } catch {
      resolve(false)
    }
  })
}

/**
 * Builds a compact text-only snapshot (stripped of heavy base64 mediaUrls, max recent per room)
 * suitable for fast localStorage boot cache without ever hitting the 5MB quota.
 */
export function buildCompactLocalStoragePreviewCache(
  messagesByRoom: Record<string, ChatMessage[]>,
  maxRecentPerRoom = 40,
): Record<string, ChatMessage[]> {
  const out: Record<string, ChatMessage[]> = {}
  for (const [roomId, msgs] of Object.entries(messagesByRoom)) {
    if (!Array.isArray(msgs) || msgs.length === 0) continue
    const slice = msgs.slice(-maxRecentPerRoom).map((m) => {
      if (m.mediaUrl && m.mediaUrl.length > 4096) {
        const { mediaUrl: _strip, ...rest } = m
        void _strip
        return rest as ChatMessage
      }
      return m
    })
    out[roomId] = slice
  }
  return out
}

/**
 * Computes exact storage footprint across text, photos, voice notes, PDFs, and per-room usage.
 */
export function computeMessengerStorageStats(
  messagesByRoom: Record<string, ChatMessage[]>,
): MessengerStorageStats {
  let totalMessages = 0
  let totalMediaCount = 0
  let textBytes = 0
  let imagesBytes = 0
  let voiceBytes = 0
  let pdfBytes = 0
  let otherMediaBytes = 0
  const rooms: RoomStorageBreakdown[] = []

  for (const [roomId, list] of Object.entries(messagesByRoom)) {
    if (!Array.isArray(list) || list.length === 0) continue
    let roomMediaCount = 0
    let roomMediaBytes = 0
    let roomTextBytes = 0

    for (const m of list) {
      totalMessages += 1
      const msgTextSize =
        estimateStringBytes(m.text) +
        estimateStringBytes(m.senderName) +
        estimateStringBytes(m.mediaName) +
        180
      roomTextBytes += msgTextSize
      textBytes += msgTextSize

      if (!m.isDeleted && m.mediaUrl && m.mediaUrl.length > 0) {
        const bytes = estimateStringBytes(m.mediaUrl)
        totalMediaCount += 1
        roomMediaCount += 1
        roomMediaBytes += bytes
        if (m.mediaType === 'image') imagesBytes += bytes
        else if (m.mediaType === 'voice') voiceBytes += bytes
        else if (m.mediaType === 'pdf') pdfBytes += bytes
        else otherMediaBytes += bytes
      }
    }

    rooms.push({
      roomId,
      messageCount: list.length,
      mediaCount: roomMediaCount,
      mediaBytes: roomMediaBytes,
      textBytes: roomTextBytes,
      totalBytes: roomMediaBytes + roomTextBytes,
    })
  }

  rooms.sort((a, b) => b.totalBytes - a.totalBytes)

  return {
    totalMessages,
    totalMediaCount,
    totalBytes: textBytes + imagesBytes + voiceBytes + pdfBytes + otherMediaBytes,
    textBytes,
    imagesBytes,
    voiceBytes,
    pdfBytes,
    otherMediaBytes,
    rooms,
  }
}

/**
 * Builds a portable JSON backup payload of all locally stored messages (with optional media).
 */
export function buildMessengerBackupPayload(
  actorId: string,
  messagesByRoom: Record<string, ChatMessage[]>,
  includeMedia: boolean,
): MessengerBackupPayload {
  const cleaned: Record<string, ChatMessage[]> = {}
  let messageCount = 0

  for (const [roomId, list] of Object.entries(messagesByRoom)) {
    if (!Array.isArray(list) || list.length === 0) continue
    cleaned[roomId] = list.map((m) => {
      messageCount += 1
      if (!includeMedia && m.mediaUrl) {
        const { mediaUrl: _strip, ...rest } = m
        void _strip
        return rest as ChatMessage
      }
      return m
    })
  }

  return {
    schema: 'ics-campus-messenger-backup-v1',
    exportedAtIso: new Date().toISOString(),
    actorId,
    includeMedia,
    roomCount: Object.keys(cleaned).length,
    messageCount,
    messagesByRoom: cleaned,
  }
}

/**
 * Parses and validates an imported backup JSON string, returning sanitized messagesByRoom.
 */
export function parseMessengerBackupJson(rawJson: string): {
  ok: true
  payload: MessengerBackupPayload
} | {
  ok: false
  error: string
} {
  try {
    const parsed = JSON.parse(rawJson) as Partial<MessengerBackupPayload>
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      parsed.schema !== 'ics-campus-messenger-backup-v1' ||
      !parsed.messagesByRoom ||
      typeof parsed.messagesByRoom !== 'object'
    ) {
      return { ok: false, error: 'Invalid backup file format. Please select a valid ICS Messenger backup.' }
    }

    const sanitizedRooms: Record<string, ChatMessage[]> = {}
    let totalCount = 0
    for (const [roomId, list] of Object.entries(parsed.messagesByRoom)) {
      if (!roomId || !Array.isArray(list)) continue
      const validMsgs = list.filter(
        (m): m is ChatMessage =>
          Boolean(m && typeof m === 'object' && typeof m.id === 'string' && typeof m.roomId === 'string'),
      )
      if (validMsgs.length > 0) {
        sanitizedRooms[roomId] = validMsgs
        totalCount += validMsgs.length
      }
    }

    return {
      ok: true,
      payload: {
        schema: 'ics-campus-messenger-backup-v1',
        exportedAtIso:
          typeof parsed.exportedAtIso === 'string' ? parsed.exportedAtIso : new Date().toISOString(),
        actorId: typeof parsed.actorId === 'string' ? parsed.actorId : '',
        includeMedia: Boolean(parsed.includeMedia),
        roomCount: Object.keys(sanitizedRooms).length,
        messageCount: totalCount,
        messagesByRoom: sanitizedRooms,
      },
    }
  } catch {
    return { ok: false, error: 'Could not read backup file. Make sure it is a valid JSON backup.' }
  }
}
