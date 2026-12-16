import assert from 'node:assert/strict'
import {
  buildCompactLocalStoragePreviewCache,
  buildMessengerBackupPayload,
  computeMessengerStorageStats,
  formatStorageBytes,
  parseMessengerBackupJson,
} from '../../components/dashboard/messenger/local-storage-db'
import {
  CLOUD_MEDIA_RETENTION_DAYS,
  planCloudRetentionPurge,
} from '../../components/dashboard/messenger/cloud-retention'
import { buildEphemeralSyncChunks } from '../../components/dashboard/messenger/device-sync'
import {
  loadChatLockConfig,
  sanitizeChatLockConfig,
  saveChatLockConfig,
} from '../../components/dashboard/messenger/helpers'
import type { ChatMessage } from '../../components/dashboard/messenger/types'
import { hashPassword, verifyPasswordHash } from '../../lib/password-hash'
import { runTestSuite } from './test-env'

const DAY_MS = 24 * 60 * 60 * 1000

function makeSampleMsg(overrides: Partial<ChatMessage> & { id: string }): ChatMessage {
  const createdAtMs = overrides.createdAtMs ?? Date.now()
  return {
    id: overrides.id,
    roomId: overrides.roomId ?? 'batch_group__8th',
    senderId: overrides.senderId ?? 'usthad-14',
    senderName: overrides.senderName ?? 'Usthad Hashim Saqafi',
    senderRole: overrides.senderRole ?? 'usthad',
    text: overrides.text ?? 'Assalamu Alaikum',
    mediaType: overrides.mediaType ?? 'none',
    mediaUrl: overrides.mediaUrl,
    mediaName: overrides.mediaName,
    reactions: overrides.reactions ?? {},
    deliveredTo: overrides.deliveredTo ?? ['usthad-14'],
    readBy: overrides.readBy ?? ['usthad-14'],
    createdAt: new Date(createdAtMs).toISOString(),
    createdAtMs,
  }
}

export async function runMessengerHybridStorageTests(): Promise<number> {
  return runTestSuite('Messenger Smart Hybrid Storage, Cloud Auto-Purge & Web Sync', [
    {
      name: 'planCloudRetentionPurge strips media older than 7 days while keeping recent cloud text for Web',
      fn: () => {
        const now = new Date(2026, 11, 20, 12, 0, 0).getTime()
        const heavyPhoto = `data:image/jpeg;base64,${'A'.repeat(25_000)}`
        const heavyVoice = `data:audio/webm;base64,${'B'.repeat(18_000)}`

        const cloudMessages = [
          // 2 days old photo -> MUST stay in cloud (within 7d window)
          {
            id: 'msg-fresh-photo',
            roomId: 'batch_group__8th',
            createdAtMs: now - 2 * DAY_MS,
            mediaType: 'image',
            mediaUrl: heavyPhoto,
          },
          // 9 days old photo -> MUST strip mediaUrl (exceeds 7d media retention)
          {
            id: 'msg-expired-photo',
            roomId: 'batch_group__8th',
            createdAtMs: now - (CLOUD_MEDIA_RETENTION_DAYS + 2) * DAY_MS,
            mediaType: 'image',
            mediaUrl: heavyPhoto,
          },
          // 12 days old voice note -> MUST strip mediaUrl
          {
            id: 'msg-expired-voice',
            roomId: 'batch_group__8th',
            createdAtMs: now - 12 * DAY_MS,
            mediaType: 'voice',
            mediaUrl: heavyVoice,
          },
          // 45 days old text, inside maxRecentTextPerRoom=3 -> MUST stay for Web login
          {
            id: 'msg-old-recent-text',
            roomId: 'batch_group__8th',
            createdAtMs: now - 45 * DAY_MS,
            mediaType: 'none',
          },
          // 46 days old text, outside maxRecentTextPerRoom=3 -> MUST prune from RTDB
          {
            id: 'msg-very-old-prune',
            roomId: 'batch_group__8th',
            createdAtMs: now - 46 * DAY_MS,
            mediaType: 'none',
          },
        ]

        const plan = planCloudRetentionPurge(cloudMessages, now, {
          mediaRetentionDays: 7,
          textRetentionDays: 30,
          maxRecentTextPerRoom: 4,
          maxOps: 20,
        })

        assert.deepEqual(plan.stripMediaIds.sort(), ['msg-expired-photo', 'msg-expired-voice'])
        assert.deepEqual(plan.deleteMessageIds, ['msg-very-old-prune'])
        assert.equal(plan.stripMediaIds.includes('msg-fresh-photo'), false)
        assert.equal(plan.deleteMessageIds.includes('msg-old-recent-text'), false)
        assert.ok(plan.estimatedBytesFreed > 40_000)
      },
    },
    {
      name: 'computes per-category & per-room storage stats and builds compact quota-safe localStorage preview',
      fn: () => {
        const photoBlob = `data:image/jpeg;base64,${'X'.repeat(12_000)}`
        const voiceBlob = `data:audio/wav;base64,${'Y'.repeat(6_000)}`
        const rooms: Record<string, ChatMessage[]> = {
          roomA: [
            makeSampleMsg({ id: 'm1', roomId: 'roomA', mediaType: 'image', mediaUrl: photoBlob }),
            makeSampleMsg({ id: 'm2', roomId: 'roomA', text: 'Class starts at 8 AM' }),
          ],
          roomB: [
            makeSampleMsg({ id: 'm3', roomId: 'roomB', mediaType: 'voice', mediaUrl: voiceBlob }),
          ],
        }

        const stats = computeMessengerStorageStats(rooms)
        assert.equal(stats.totalMessages, 3)
        assert.equal(stats.totalMediaCount, 2)
        assert.equal(stats.imagesBytes, photoBlob.length)
        assert.equal(stats.voiceBytes, voiceBlob.length)
        assert.equal(stats.rooms[0].roomId, 'roomA')
        assert.ok(formatStorageBytes(stats.totalBytes).includes('KB'))

        // Compact localStorage cache strips large base64 URLs (>4KB) while keeping text & metadata
        const compact = buildCompactLocalStoragePreviewCache(rooms, 20)
        assert.equal(compact.roomA[0].mediaUrl, undefined)
        assert.equal(compact.roomA[1].text, 'Class starts at 8 AM')
        assert.equal(compact.roomB[0].mediaUrl, undefined)
      },
    },
    {
      name: 'exports and validates local JSON backups with and without media',
      fn: () => {
        const photoBlob = `data:image/jpeg;base64,${'Z'.repeat(5_000)}`
        const rooms: Record<string, ChatMessage[]> = {
          'direct__stu-1__usthad-14': [
            makeSampleMsg({
              id: 'bk-1',
              roomId: 'direct__stu-1__usthad-14',
              text: 'Notes attached',
              mediaType: 'image',
              mediaUrl: photoBlob,
            }),
          ],
        }

        const withMedia = buildMessengerBackupPayload('usthad-14', rooms, true)
        const parsedWith = parseMessengerBackupJson(JSON.stringify(withMedia))
        assert.equal(parsedWith.ok, true)
        if (parsedWith.ok) {
          assert.equal(parsedWith.payload.messageCount, 1)
          assert.equal(
            parsedWith.payload.messagesByRoom['direct__stu-1__usthad-14'][0].mediaUrl,
            photoBlob,
          )
        }

        const textOnly = buildMessengerBackupPayload('usthad-14', rooms, false)
        const parsedTextOnly = parseMessengerBackupJson(JSON.stringify(textOnly))
        assert.equal(parsedTextOnly.ok, true)
        if (parsedTextOnly.ok) {
          assert.equal(
            parsedTextOnly.payload.messagesByRoom['direct__stu-1__usthad-14'][0].mediaUrl,
            undefined,
          )
        }

        const invalid = parseMessengerBackupJson('{"schema":"wrong"}')
        assert.equal(invalid.ok, false)
      },
    },
    {
      name: 'packs Phone-to-Web ephemeral sync chunks within RTDB byte caps and prioritizes newest media',
      fn: () => {
        const now = Date.now()
        const olderPhoto = `data:image/jpeg;base64,${'O'.repeat(80_000)}`
        const newerPhoto = `data:image/jpeg;base64,${'N'.repeat(80_000)}`
        const rooms: Record<string, ChatMessage[]> = {
          room1: [
            makeSampleMsg({
              id: 'old-p',
              roomId: 'room1',
              createdAtMs: now - 5000,
              mediaType: 'image',
              mediaUrl: olderPhoto,
            }),
            makeSampleMsg({
              id: 'new-p',
              roomId: 'room1',
              createdAtMs: now - 1000,
              mediaType: 'image',
              mediaUrl: newerPhoto,
            }),
          ],
        }

        // Media budget allows only 1 photo (100 KB) -> MUST keep the NEWER photo and strip older photo
        const res = buildEphemeralSyncChunks(rooms, true, {
          maxChunkBytes: 120_000,
          maxTotalMediaBytes: 100_000,
        })
        assert.equal(res.messageCount, 2)
        assert.equal(res.mediaCount, 1)
        const allSyncedMsgs = res.chunks.flatMap((c) => c.messages)
        const oldMsg = allSyncedMsgs.find((m) => m.id === 'old-p')
        const newMsg = allSyncedMsgs.find((m) => m.id === 'new-p')
        assert.equal(oldMsg?.mediaUrl, undefined)
        assert.equal(newMsg?.mediaUrl, newerPhoto)
      },
    },
    {
      name: 'Chat Lock config isolates per-actor hashed passcodes and rejects enabled lock without valid hash',
      fn: async () => {
        const invalidEnabled = sanitizeChatLockConfig({
          enabled: true,
          passcodeHash: '',
          autoLockOnLeave: false,
        })
        assert.equal(invalidEnabled.enabled, false)
        assert.equal(invalidEnabled.passcodeHash, '')

        const passcodeHash = await hashPassword('2580')
        saveChatLockConfig('student-lock-a', {
          enabled: true,
          passcodeHash,
          autoLockOnLeave: true,
          updatedAtMs: 123456,
        })

        const loadedA = loadChatLockConfig('student-lock-a')
        const loadedB = loadChatLockConfig('student-lock-b')
        assert.equal(loadedA.enabled, true)
        assert.equal(loadedA.autoLockOnLeave, true)
        assert.equal(loadedB.enabled, false)

        const goodCheck = await verifyPasswordHash('2580', loadedA.passcodeHash)
        const badCheck = await verifyPasswordHash('0000', loadedA.passcodeHash)
        assert.equal(goodCheck.matched, true)
        assert.equal(badCheck.matched, false)
      },
    },
  ])
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runMessengerHybridStorageTests()
    .then((count) => {
      console.log(`\nMessenger Smart Hybrid Storage Suite: ${count} passed`)
    })
    .catch((err) => {
      console.error(err)
      process.exit(1)
    })
}
