import {
  get as rtdbGet,
  ref as rtdbRef,
  remove as rtdbRemove,
  update as rtdbUpdate,
} from 'firebase/database'
import { rtdb, sanitizeRtdbKey } from '@/src/lib/firebase'
import { estimateStringBytes } from '@/components/dashboard/messenger/local-storage-db'

export const CLOUD_MEDIA_RETENTION_DAYS = 7
export const CLOUD_TEXT_RETENTION_DAYS = 30
export const CLOUD_MAX_RECENT_TEXT_PER_ROOM = 150

const MS_PER_DAY = 24 * 60 * 60 * 1000
const RETENTION_SWEEP_COOLDOWN_MS = 12 * 60 * 60 * 1000
const RETENTION_LAST_SWEEP_KEY = 'ics_messenger_cloud_retention_last_sweep_v1'
const MAX_OPS_PER_SWEEP = 30

export interface CloudMessageRetentionSnapshot {
  id: string
  roomId: string
  createdAtMs: number
  mediaType?: string
  mediaUrl?: string
  mediaCloudExpired?: boolean
}

export interface CloudRetentionPlan {
  /** Message IDs whose heavy `mediaUrl` should be stripped from RTDB (keeps text & metadata) */
  stripMediaIds: string[]
  /** Message IDs older than 30 days AND outside the room's latest 150 messages to delete from RTDB */
  deleteMessageIds: string[]
  /** Estimated bytes freed in Firebase Realtime Database */
  estimatedBytesFreed: number
}

/**
 * Pure, deterministic planner for Option A (Smart Hybrid) Firebase RTDB retention:
 * 1. Heavy Media (`image`, `voice`, `pdf` with `mediaUrl`): stripped from RTDB after 7 days
 *    (recipients already have full media cached permanently in device IndexedDB).
 * 2. Old Text Messages: pruned from RTDB ONLY when BOTH older than 30 days AND outside
 *    the most recent 150 messages in that room (so Web login always sees recent history!).
 */
export function planCloudRetentionPurge(
  cloudMessages: CloudMessageRetentionSnapshot[],
  nowMs: number = Date.now(),
  options?: {
    mediaRetentionDays?: number
    textRetentionDays?: number
    maxRecentTextPerRoom?: number
    maxOps?: number
  },
): CloudRetentionPlan {
  const mediaCutoffMs =
    nowMs - (options?.mediaRetentionDays ?? CLOUD_MEDIA_RETENTION_DAYS) * MS_PER_DAY
  const textCutoffMs =
    nowMs - (options?.textRetentionDays ?? CLOUD_TEXT_RETENTION_DAYS) * MS_PER_DAY
  const maxRecentPerRoom = options?.maxRecentTextPerRoom ?? CLOUD_MAX_RECENT_TEXT_PER_ROOM
  const maxOps = options?.maxOps ?? MAX_OPS_PER_SWEEP

  const byRoom = new Map<string, CloudMessageRetentionSnapshot[]>()
  for (const m of cloudMessages) {
    if (!m?.id || !m.roomId) continue
    const list = byRoom.get(m.roomId) ?? []
    list.push(m)
    byRoom.set(m.roomId, list)
  }

  const deleteSet = new Set<string>()
  const deleteMessageIds: string[] = []
  const stripMediaIds: string[] = []
  let estimatedBytesFreed = 0

  for (const list of byRoom.values()) {
    // Sort newest first so index < maxRecentPerRoom are preserved in cloud for instant Web access
    const sortedDesc = [...list].sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0))
    for (let i = 0; i < sortedDesc.length; i += 1) {
      const msg = sortedDesc[i]
      const createdAt = Number(msg.createdAtMs) || 0
      if (createdAt <= 0) continue

      const isOutsideRecentWindow = i >= maxRecentPerRoom
      const isOlderThanTextLimit = createdAt < textCutoffMs

      if (isOutsideRecentWindow && isOlderThanTextLimit) {
        if (deleteMessageIds.length + stripMediaIds.length < maxOps) {
          deleteSet.add(msg.id)
          deleteMessageIds.push(msg.id)
          estimatedBytesFreed += estimateStringBytes(msg.mediaUrl) + 512
        }
        continue
      }

      const isOlderThanMediaLimit = createdAt < mediaCutoffMs
      const hasCloudMedia =
        typeof msg.mediaUrl === 'string' &&
        msg.mediaUrl.length > 0 &&
        (msg.mediaType === 'image' || msg.mediaType === 'voice' || msg.mediaType === 'pdf')

      if (isOlderThanMediaLimit && hasCloudMedia && !deleteSet.has(msg.id)) {
        if (deleteMessageIds.length + stripMediaIds.length < maxOps) {
          stripMediaIds.push(msg.id)
          estimatedBytesFreed += estimateStringBytes(msg.mediaUrl)
        }
      }
    }
  }

  return {
    stripMediaIds,
    deleteMessageIds,
    estimatedBytesFreed,
  }
}

/**
 * Throttled background cleanup sweep (max once per 12h per device, or immediately when forced)
 * that executes `planCloudRetentionPurge` against Firebase RTDB `campusChatMessages`.
 */
export async function runCloudRetentionCleanupSweep(options?: {
  force?: boolean
}): Promise<{
  ran: boolean
  strippedMediaCount: number
  prunedMessageCount: number
  estimatedBytesFreed: number
}> {
  if (typeof window === 'undefined') {
    return { ran: false, strippedMediaCount: 0, prunedMessageCount: 0, estimatedBytesFreed: 0 }
  }

  const nowMs = Date.now()
  if (!options?.force) {
    try {
      const lastRaw = window.localStorage.getItem(RETENTION_LAST_SWEEP_KEY)
      const lastMs = lastRaw ? Number(lastRaw) : 0
      if (Number.isFinite(lastMs) && nowMs - lastMs < RETENTION_SWEEP_COOLDOWN_MS) {
        return {
          ran: false,
          strippedMediaCount: 0,
          prunedMessageCount: 0,
          estimatedBytesFreed: 0,
        }
      }
    } catch {
      // Ignore storage access errors
    }
  }

  try {
    window.localStorage.setItem(RETENTION_LAST_SWEEP_KEY, String(nowMs))
  } catch {
    // Ignore
  }

  try {
    const snap = await rtdbGet(rtdbRef(rtdb, 'campusChatMessages'))
    if (!snap.exists()) {
      return { ran: true, strippedMediaCount: 0, prunedMessageCount: 0, estimatedBytesFreed: 0 }
    }

    const snapshots: CloudMessageRetentionSnapshot[] = []
    snap.forEach((child) => {
      const raw = child.val() as Record<string, unknown> | null
      if (!raw || typeof raw.id !== 'string' || typeof raw.roomId !== 'string') return
      snapshots.push({
        id: raw.id,
        roomId: raw.roomId,
        createdAtMs: typeof raw.createdAtMs === 'number' ? raw.createdAtMs : 0,
        mediaType: typeof raw.mediaType === 'string' ? raw.mediaType : undefined,
        mediaUrl: typeof raw.mediaUrl === 'string' ? raw.mediaUrl : undefined,
        mediaCloudExpired: raw.mediaCloudExpired === true,
      })
    })

    const plan = planCloudRetentionPurge(snapshots, nowMs)
    if (plan.stripMediaIds.length === 0 && plan.deleteMessageIds.length === 0) {
      return { ran: true, strippedMediaCount: 0, prunedMessageCount: 0, estimatedBytesFreed: 0 }
    }

    let strippedMediaCount = 0
    for (const msgId of plan.stripMediaIds) {
      try {
        await rtdbUpdate(rtdbRef(rtdb, `campusChatMessages/${sanitizeRtdbKey(msgId)}`), {
          mediaUrl: null,
          mediaCloudExpired: true,
        })
        strippedMediaCount += 1
      } catch {
        // Continue with remaining items
      }
    }

    let prunedMessageCount = 0
    for (const msgId of plan.deleteMessageIds) {
      try {
        await rtdbRemove(rtdbRef(rtdb, `campusChatMessages/${sanitizeRtdbKey(msgId)}`))
        prunedMessageCount += 1
      } catch {
        // Continue with remaining items
      }
    }

    return {
      ran: true,
      strippedMediaCount,
      prunedMessageCount,
      estimatedBytesFreed: plan.estimatedBytesFreed,
    }
  } catch {
    return { ran: false, strippedMediaCount: 0, prunedMessageCount: 0, estimatedBytesFreed: 0 }
  }
}
