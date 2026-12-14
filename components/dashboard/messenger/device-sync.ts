import {
  onValue,
  ref as rtdbRef,
  remove as rtdbRemove,
  set as rtdbSet,
  update as rtdbUpdate,
} from 'firebase/database'
import { rtdb, sanitizeRtdbKey } from '@/src/lib/firebase'
import { stripUndefinedForRtdb } from '@/components/dashboard/messenger/helpers'
import { estimateStringBytes } from '@/components/dashboard/messenger/local-storage-db'
import type { ChatMessage } from '@/components/dashboard/messenger/types'

const DEVICE_ID_STORAGE_KEY = 'ics_messenger_device_id_v1'
const SYNC_RELAY_TTL_MS = 10 * 60 * 1000 // 10 min max ephemeral lifetime in RTDB
const MAX_CHUNK_BYTES = 480_000 // Safe RTDB chunk size (~480 KB)
const MAX_TOTAL_SYNC_MEDIA_BYTES = 4_500_000 // Up to 4.5 MB of recent media per Phone->Web sync
const MAX_SYNC_MESSAGES_PER_ROOM = 250

export type DevicePlatformKind = 'phone' | 'web'

export interface DeviceSyncRequestPayload {
  requestId: string
  requesterDeviceId: string
  requesterKind: DevicePlatformKind
  requesterLabel: string
  includeMedia: boolean
  requestedAtMs: number
  status: 'pending' | 'uploading' | 'ready' | 'completed'
  responderDeviceId?: string
  responderLabel?: string
  chunkCount?: number
  messageCount?: number
  mediaCount?: number
  updatedAtMs: number
}

export interface DeviceSyncChunkPayload {
  chunkIndex: number
  messages: ChatMessage[]
}

export function getOrCreateMessengerDeviceId(): string {
  if (typeof window === 'undefined') return 'server-device'
  try {
    const existing = window.localStorage.getItem(DEVICE_ID_STORAGE_KEY)
    if (existing && existing.length >= 6) return existing
    const created = `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
    window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, created)
    return created
  } catch {
    return `dev_${Date.now().toString(36)}`
  }
}

export function detectMessengerDeviceKind(): DevicePlatformKind {
  if (typeof window === 'undefined') return 'web'
  const hasNativeBridge = Boolean(
    (window as unknown as { ICSNativeBridge?: unknown }).ICSNativeBridge,
  )
  if (hasNativeBridge || window.location.protocol === 'capacitor:') return 'phone'
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)) return 'phone'
  return 'web'
}

export function getDeviceDisplayLabel(): string {
  const kind = detectMessengerDeviceKind()
  if (kind === 'phone') {
    const hasNative =
      typeof window !== 'undefined' &&
      Boolean((window as unknown as { ICSNativeBridge?: unknown }).ICSNativeBridge)
    return hasNative ? 'Android App (Phone)' : 'Mobile Device'
  }
  return 'Web Browser'
}

/**
 * Pure helper that packs locally cached messages into RTDB-safe ephemeral chunks
 * (prioritizing newest messages & recent media up to MAX_TOTAL_SYNC_MEDIA_BYTES).
 */
export function buildEphemeralSyncChunks(
  messagesByRoom: Record<string, ChatMessage[]>,
  includeMedia: boolean,
  options?: {
    maxChunkBytes?: number
    maxTotalMediaBytes?: number
    maxMessagesPerRoom?: number
  },
): {
  chunks: DeviceSyncChunkPayload[]
  messageCount: number
  mediaCount: number
} {
  const maxChunkBytes = options?.maxChunkBytes ?? MAX_CHUNK_BYTES
  const maxTotalMediaBytes = options?.maxTotalMediaBytes ?? MAX_TOTAL_SYNC_MEDIA_BYTES
  const maxPerRoom = options?.maxMessagesPerRoom ?? MAX_SYNC_MESSAGES_PER_ROOM

  // Gather most recent messages per room, then prioritize newest across rooms for media budget
  const candidates: ChatMessage[] = []
  for (const list of Object.values(messagesByRoom)) {
    if (!Array.isArray(list) || list.length === 0) continue
    const slice = list.slice(-maxPerRoom)
    for (const m of slice) {
      candidates.push(m)
    }
  }

  // Sort newest first while allocating media budget so recent photos/voice notes always sync first
  candidates.sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0))

  let usedMediaBytes = 0
  let mediaCount = 0
  const prepared: ChatMessage[] = []

  for (const msg of candidates) {
    if (includeMedia && !msg.isDeleted && msg.mediaUrl && msg.mediaUrl.length > 0) {
      const bytes = estimateStringBytes(msg.mediaUrl)
      if (bytes <= maxChunkBytes - 16_000 && usedMediaBytes + bytes <= maxTotalMediaBytes) {
        usedMediaBytes += bytes
        mediaCount += 1
        prepared.push(msg)
        continue
      }
    }
    if (msg.mediaUrl) {
      const { mediaUrl: _strip, ...rest } = msg
      void _strip
      prepared.push(rest as ChatMessage)
    } else {
      prepared.push(msg)
    }
  }

  // Restore chronological order inside chunks
  prepared.sort((a, b) => (a.createdAtMs || 0) - (b.createdAtMs || 0))

  const chunks: DeviceSyncChunkPayload[] = []
  let currentMsgs: ChatMessage[] = []
  let currentBytes = 0

  for (const msg of prepared) {
    const msgSize = estimateStringBytes(msg.mediaUrl) + estimateStringBytes(msg.text) + 450
    if (currentMsgs.length > 0 && currentBytes + msgSize > maxChunkBytes) {
      chunks.push({ chunkIndex: chunks.length, messages: currentMsgs })
      currentMsgs = []
      currentBytes = 0
    }
    currentMsgs.push(msg)
    currentBytes += msgSize
  }

  if (currentMsgs.length > 0) {
    chunks.push({ chunkIndex: chunks.length, messages: currentMsgs })
  }

  return {
    chunks,
    messageCount: prepared.length,
    mediaCount,
  }
}

function getDeviceSyncBasePath(actorId: string): string {
  return `campusChatDeviceSync/${sanitizeRtdbKey(actorId)}`
}

/**
 * Web/Secondary device requests chat history from the user's Phone (WhatsApp Web style).
 */
export async function requestHistoryFromPhoneViaRelay(params: {
  actorId: string
  includeMedia: boolean
}): Promise<string> {
  const deviceId = getOrCreateMessengerDeviceId()
  const requestId = `sync_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
  const nowMs = Date.now()
  const reqPayload: DeviceSyncRequestPayload = {
    requestId,
    requesterDeviceId: deviceId,
    requesterKind: detectMessengerDeviceKind(),
    requesterLabel: getDeviceDisplayLabel(),
    includeMedia: params.includeMedia,
    requestedAtMs: nowMs,
    status: 'pending',
    updatedAtMs: nowMs,
  }

  const basePath = getDeviceSyncBasePath(params.actorId)
  await rtdbRemove(rtdbRef(rtdb, basePath)).catch(() => undefined)
  await rtdbSet(rtdbRef(rtdb, `${basePath}/request`), reqPayload)
  return requestId
}

/**
 * Phone (or primary device with full local history) pushes its IndexedDB history
 * into the ephemeral RTDB relay so a linked Web browser immediately receives it.
 */
export async function pushLocalHistoryToRelay(params: {
  actorId: string
  messagesByRoom: Record<string, ChatMessage[]>
  includeMedia: boolean
  existingRequestId?: string
}): Promise<{ messageCount: number; mediaCount: number; chunkCount: number }> {
  const deviceId = getOrCreateMessengerDeviceId()
  const basePath = getDeviceSyncBasePath(params.actorId)
  const nowMs = Date.now()

  const { chunks, messageCount, mediaCount } = buildEphemeralSyncChunks(
    params.messagesByRoom,
    params.includeMedia,
  )

  const requestId =
    params.existingRequestId ||
    `push_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`

  // Mark uploading first so Web UI shows live progress
  await rtdbUpdate(rtdbRef(rtdb, `${basePath}/request`), {
    requestId,
    status: 'uploading',
    responderDeviceId: deviceId,
    responderLabel: getDeviceDisplayLabel(),
    includeMedia: params.includeMedia,
    updatedAtMs: nowMs,
  })

  await rtdbRemove(rtdbRef(rtdb, `${basePath}/chunks`)).catch(() => undefined)

  for (const chunk of chunks) {
    const cleanChunk = stripUndefinedForRtdb({
      chunkIndex: chunk.chunkIndex,
      messages: chunk.messages,
    })
    await rtdbSet(rtdbRef(rtdb, `${basePath}/chunks/c_${chunk.chunkIndex}`), cleanChunk)
  }

  await rtdbUpdate(rtdbRef(rtdb, `${basePath}/request`), {
    requestId,
    status: 'ready',
    responderDeviceId: deviceId,
    responderLabel: getDeviceDisplayLabel(),
    chunkCount: chunks.length,
    messageCount,
    mediaCount,
    updatedAtMs: Date.now(),
  })

  return { messageCount, mediaCount, chunkCount: chunks.length }
}

/**
 * Immediately wipes the ephemeral Phone-to-Web sync relay from Firebase RTDB
 * so ZERO bytes remain stored in the cloud after transfer completes.
 */
export async function clearEphemeralSyncRelay(actorId: string): Promise<void> {
  try {
    await rtdbRemove(rtdbRef(rtdb, getDeviceSyncBasePath(actorId)))
  } catch {
    // Ignore cleanup errors
  }
}

/**
 * Subscribes to the user's ephemeral `campusChatDeviceSync/{actorId}` channel:
 * - If another device requests history (`status === 'pending'`), invokes `onIncomingSyncRequest`.
 * - If another device finished uploading chunks (`status === 'ready'`), gathers chunks,
 *   invokes `onReceivedHistory`, and immediately deletes the relay from Firebase RTDB!
 * - Automatically cleans up stale relays older than 10 minutes.
 */
export function subscribeToEphemeralDeviceSync(params: {
  actorId: string
  onIncomingSyncRequest: (req: DeviceSyncRequestPayload) => void
  onReceivedHistory: (data: {
    messagesByRoom: Record<string, ChatMessage[]>
    messageCount: number
    mediaCount: number
    fromLabel: string
  }) => void
  onStatusChange?: (req: DeviceSyncRequestPayload | null) => void
}): () => void {
  const myDeviceId = getOrCreateMessengerDeviceId()
  const baseRef = rtdbRef(rtdb, getDeviceSyncBasePath(params.actorId))
  const handledRequestIds = new Set<string>()
  const receivedReadyIds = new Set<string>()

  const unsub = onValue(
    baseRef,
    (snapshot) => {
      if (!snapshot.exists()) {
        params.onStatusChange?.(null)
        return
      }
      const val = snapshot.val() as {
        request?: DeviceSyncRequestPayload
        chunks?: Record<string, DeviceSyncChunkPayload>
      } | null
      const req = val?.request
      if (!req || !req.requestId) {
        params.onStatusChange?.(null)
        return
      }

      // Auto-purge stale abandoned sync relays (> 10 min old)
      const ageMs = Date.now() - (req.updatedAtMs || req.requestedAtMs || 0)
      if (ageMs > SYNC_RELAY_TTL_MS) {
        void clearEphemeralSyncRelay(params.actorId)
        params.onStatusChange?.(null)
        return
      }

      params.onStatusChange?.(req)

      // Case 1: Another device is requesting history from us (e.g. Web asking Phone)
      if (
        req.status === 'pending' &&
        req.requesterDeviceId !== myDeviceId &&
        !handledRequestIds.has(req.requestId)
      ) {
        handledRequestIds.add(req.requestId)
        params.onIncomingSyncRequest(req)
        return
      }

      // Case 2: Another device pushed ready chunks for us (e.g. Phone pushed to Web)
      if (
        req.status === 'ready' &&
        req.responderDeviceId &&
        req.responderDeviceId !== myDeviceId &&
        !receivedReadyIds.has(req.requestId)
      ) {
        receivedReadyIds.add(req.requestId)
        const chunksMap = val?.chunks || {}
        const grouped: Record<string, ChatMessage[]> = {}
        let totalReceived = 0
        let mediaReceived = 0

        const orderedChunks = Object.values(chunksMap).sort(
          (a, b) => (a?.chunkIndex ?? 0) - (b?.chunkIndex ?? 0),
        )
        for (const chunk of orderedChunks) {
          if (!Array.isArray(chunk?.messages)) continue
          for (const msg of chunk.messages) {
            if (!msg?.id || !msg.roomId) continue
            if (!grouped[msg.roomId]) grouped[msg.roomId] = []
            grouped[msg.roomId].push(msg)
            totalReceived += 1
            if (msg.mediaUrl) mediaReceived += 1
          }
        }

        params.onReceivedHistory({
          messagesByRoom: grouped,
          messageCount: totalReceived,
          mediaCount: mediaReceived,
          fromLabel: req.responderLabel || 'Linked Device',
        })

        // Wipe the temporary relay from Firebase RTDB immediately after successful receipt!
        void clearEphemeralSyncRelay(params.actorId)
      }
    },
    () => {
      // Ignore offline listener errors
    },
  )

  return unsub
}
