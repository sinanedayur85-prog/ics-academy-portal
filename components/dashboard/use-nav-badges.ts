'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ACADEMY_PRINCIPAL,
  getCanonicalUsthadId,
  isNoticeVisibleForClass,
  isNotificationVisibleForDeviceOwner,
  loadCampusNotifications,
  loadCustomNotices,
  type CampusNotification,
} from '@/components/dashboard/data'
import { loadCampusAcademicRecords } from '@/components/dashboard/academic-hub-data'
import { LOCAL_CHAT_MESSAGES_KEY } from '@/components/dashboard/messenger/helpers'

export const CHAT_UNREAD_UPDATED_EVENT = 'ics-chat-unread-updated'
const CHAT_UNREAD_STORAGE_PREFIX = 'ics_nav_chat_unread_v1_'
const NAV_SEEN_STORAGE_PREFIX = 'ics_nav_seen_ms_v1_'
const CHAT_LOCAL_READ_STORAGE_PREFIX = 'ics_chat_local_read_v1_'
const BASE_DOCUMENT_TITLE = 'ICS Academy Manhappatta'

export const INSTAGRAM_VIOLET_BADGE_CLASS =
  'bg-gradient-to-tr from-[#7C3AED] via-[#8B5CF6] to-[#C026D3] text-white shadow-xs'
export const INSTAGRAM_VIOLET_ACTIVE_PILL_CLASS =
  'bg-gradient-to-tr from-[#7C3AED] via-[#8B5CF6] to-[#C026D3] text-white shadow-sm'
export const INSTAGRAM_VIOLET_ACTIVE_SIDEBAR_CLASS =
  'bg-gradient-to-r from-[#7C3AED] via-[#8B5CF6] to-[#C026D3] font-semibold text-white shadow-sm'
export const INSTAGRAM_VIOLET_ACTIVE_TEXT_CLASS =
  'font-bold text-[#7C3AED] dark:text-[#C084FC]'

export type NavBadgeSection = 'chat' | 'notices' | 'academic' | 'attendance' | 'leave'

export interface MessengerUnreadSummary {
  unreadRooms: number
  unreadMessages: number
  roomIds: string[]
  syncedAtMs: number
}

export interface NavBadgeCounts {
  chat: number
  chatMessages: number
  notices: number
  academic: number
  attendance: number
  leave: number
  total: number
}

type SeenTimestampMap = Record<NavBadgeSection, number>

export function normalizeBadgeActorKey(actorId: string): string {
  const clean = String(actorId || '').trim()
  if (!clean) return 'guest'
  if (clean === 'principal-01' || clean === ACADEMY_PRINCIPAL.id) {
    return getCanonicalUsthadId(ACADEMY_PRINCIPAL.usthadId || 'usthad-07')
  }
  return clean.startsWith('usthad-') ? getCanonicalUsthadId(clean) : clean
}

function getChatUnreadStorageKey(actorId: string): string {
  return `${CHAT_UNREAD_STORAGE_PREFIX}${normalizeBadgeActorKey(actorId)}`
}

function getSeenStorageKey(actorId: string): string {
  return `${NAV_SEEN_STORAGE_PREFIX}${normalizeBadgeActorKey(actorId)}`
}

export function getChatLocalReadStorageKey(actorId: string): string {
  return `${CHAT_LOCAL_READ_STORAGE_PREFIX}${normalizeBadgeActorKey(actorId)}`
}

export function loadChatLocalReadMap(actorId: string): Record<string, number> {
  if (typeof window === 'undefined' || !actorId) return {}
  try {
    const raw = window.localStorage.getItem(getChatLocalReadStorageKey(actorId))
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, unknown>
    if (!parsed || typeof parsed !== 'object') return {}
    const out: Record<string, number> = {}
    for (const [k, v] of Object.entries(parsed)) {
      const n = Number(v)
      if (k && Number.isFinite(n) && n > 0) out[k] = n
    }
    return out
  } catch {
    return {}
  }
}

export function saveChatLocalReadMap(actorId: string, map: Record<string, number>): void {
  if (typeof window === 'undefined' || !actorId) return
  try {
    window.localStorage.setItem(getChatLocalReadStorageKey(actorId), JSON.stringify(map))
  } catch {
    // Ignore storage quota errors
  }
}

function getActorAliasSet(
  actorId: string,
  role?: 'student' | 'class-leader' | 'usthad' | 'principal' | 'institution',
): Set<string> {
  const canonical = normalizeBadgeActorKey(actorId)
  const set = new Set<string>([actorId, canonical])
  const principalCanonical = getCanonicalUsthadId(ACADEMY_PRINCIPAL.usthadId || 'usthad-07')
  if (
    role === 'principal' ||
    actorId === 'principal-01' ||
    actorId === ACADEMY_PRINCIPAL.id ||
    canonical === principalCanonical
  ) {
    set.add('principal-01')
    set.add(ACADEMY_PRINCIPAL.id)
    set.add(principalCanonical)
    set.add('usthad-07')
  }
  return set
}

export function publishMessengerUnreadSummary(
  actorId: string,
  summary: { unreadRooms: number; unreadMessages: number; roomIds?: string[] },
): void {
  if (typeof window === 'undefined' || !actorId) return
  const now = Date.now()
  const payload: MessengerUnreadSummary = {
    unreadRooms: Math.max(0, Math.floor(summary.unreadRooms || 0)),
    unreadMessages: Math.max(0, Math.floor(summary.unreadMessages || 0)),
    roomIds: Array.isArray(summary.roomIds)
      ? Array.from(new Set(summary.roomIds.map(String).filter(Boolean))).slice(0, 200)
      : [],
    syncedAtMs: now,
  }
  try {
    const key = getChatUnreadStorageKey(actorId)
    const prevRaw = window.localStorage.getItem(key)
    let prev: Partial<MessengerUnreadSummary> | null = null
    if (prevRaw) {
      try {
        prev = JSON.parse(prevRaw) as Partial<MessengerUnreadSummary>
      } catch {
        prev = null
      }
    }
    const meaningfulChange =
      !prev ||
      prev.unreadRooms !== payload.unreadRooms ||
      prev.unreadMessages !== payload.unreadMessages ||
      JSON.stringify(prev.roomIds || []) !== JSON.stringify(payload.roomIds)

    window.localStorage.setItem(key, JSON.stringify(payload))

    // Also advance seen.chat whenever Messenger confirms 0 unread chats so historical chat notifs never resurrect
    if (payload.unreadRooms === 0) {
      const seen = loadOrInitSeenMap(actorId)
      if (seen.chat < now) {
        seen.chat = now
        saveSeenMap(actorId, seen)
      }
    }

    const syncedGapMs = now - (Number(prev?.syncedAtMs) || 0)
    if (meaningfulChange || (payload.unreadRooms === 0 && syncedGapMs > 1200)) {
      window.dispatchEvent(
        new CustomEvent(CHAT_UNREAD_UPDATED_EVENT, {
          detail: { actorId: normalizeBadgeActorKey(actorId), ...payload },
        }),
      )
    }
  } catch {
    // Ignore storage quota errors
  }
}

function readStoredMessengerUnread(actorId: string): MessengerUnreadSummary | null {
  if (typeof window === 'undefined' || !actorId) return null
  try {
    const raw = window.localStorage.getItem(getChatUnreadStorageKey(actorId))
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<MessengerUnreadSummary>
    if (!parsed || typeof parsed !== 'object') return null
    return {
      unreadRooms: Math.max(0, Number(parsed.unreadRooms) || 0),
      unreadMessages: Math.max(0, Number(parsed.unreadMessages) || 0),
      roomIds: Array.isArray(parsed.roomIds) ? parsed.roomIds.map(String) : [],
      syncedAtMs: Math.max(0, Number(parsed.syncedAtMs) || 0),
    }
  } catch {
    return null
  }
}

function computeFallbackMessengerUnreadFromCache(
  actorId: string,
  role: 'student' | 'class-leader' | 'usthad' | 'principal' | 'institution',
  className?: string,
): MessengerUnreadSummary {
  if (typeof window === 'undefined' || !actorId) {
    return { unreadRooms: 0, unreadMessages: 0, roomIds: [], syncedAtMs: 0 }
  }
  try {
    const raw = window.localStorage.getItem(LOCAL_CHAT_MESSAGES_KEY)
    if (!raw) return { unreadRooms: 0, unreadMessages: 0, roomIds: [], syncedAtMs: 0 }
    const parsed = JSON.parse(raw) as Record<
      string,
      Array<{
        id?: string
        roomId?: string
        senderId?: string
        readBy?: string[]
        isDeleted?: boolean
        deletedFor?: string[]
        createdAtMs?: number
      }>
    >
    if (!parsed || typeof parsed !== 'object') {
      return { unreadRooms: 0, unreadMessages: 0, roomIds: [], syncedAtMs: 0 }
    }
    const actorIdsToMatch = getActorAliasSet(actorId, role)
    const localReadMap = loadChatLocalReadMap(actorId)
    const isStaff = role === 'usthad' || role === 'principal' || role === 'institution'
    const normalizedBatch = String(className || '')
      .replace(/^class\s+/i, '')
      .trim()
      .toLowerCase()

    const unreadRoomIds: string[] = []
    let unreadMessages = 0
    for (const [roomId, msgs] of Object.entries(parsed)) {
      if (!Array.isArray(msgs) || msgs.length === 0) continue
      const roomRelevant =
        (roomId.startsWith('direct__') &&
          roomId.split('__').some((part) => actorIdsToMatch.has(part))) ||
        (roomId === 'staff_group__usthads' && isStaff) ||
        (roomId.startsWith('batch_group__') &&
          (isStaff ||
            (normalizedBatch &&
              roomId
                .slice('batch_group__'.length)
                .replace(/^class\s+/i, '')
                .trim()
                .toLowerCase() === normalizedBatch)))
      if (!roomRelevant) continue

      const localReadAt = localReadMap[roomId] || 0
      let roomUnread = 0
      for (const m of msgs) {
        if (!m || m.isDeleted) continue
        const sender = String(m.senderId || '')
        if (!sender || actorIdsToMatch.has(sender) || actorIdsToMatch.has(normalizeBadgeActorKey(sender))) {
          continue
        }
        const delFor = Array.isArray(m.deletedFor) ? m.deletedFor : []
        if (delFor.some((id) => actorIdsToMatch.has(String(id)) || actorIdsToMatch.has(normalizeBadgeActorKey(String(id))))) {
          continue
        }
        const readBy = Array.isArray(m.readBy) ? m.readBy : []
        if (readBy.some((id) => actorIdsToMatch.has(String(id)) || actorIdsToMatch.has(normalizeBadgeActorKey(String(id))))) {
          continue
        }
        if (localReadAt > 0 && (Number(m.createdAtMs) || 0) <= localReadAt) {
          continue
        }
        roomUnread += 1
      }
      if (roomUnread > 0) {
        unreadRoomIds.push(roomId)
        unreadMessages += roomUnread
      }
    }
    return {
      unreadRooms: unreadRoomIds.length,
      unreadMessages,
      roomIds: unreadRoomIds,
      syncedAtMs: 0,
    }
  } catch {
    return { unreadRooms: 0, unreadMessages: 0, roomIds: [], syncedAtMs: 0 }
  }
}

function loadOrInitSeenMap(actorId: string): SeenTimestampMap {
  const now = Date.now()
  const fallback: SeenTimestampMap = {
    chat: now,
    notices: now,
    academic: now,
    attendance: now,
    leave: now,
  }
  if (typeof window === 'undefined' || !actorId) return fallback
  const key = getSeenStorageKey(actorId)
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) {
      window.localStorage.setItem(key, JSON.stringify(fallback))
      return fallback
    }
    const parsed = JSON.parse(raw) as Partial<SeenTimestampMap>
    const result: SeenTimestampMap = {
      chat: typeof parsed.chat === 'number' && parsed.chat > 0 ? parsed.chat : now,
      notices: typeof parsed.notices === 'number' && parsed.notices > 0 ? parsed.notices : now,
      academic: typeof parsed.academic === 'number' && parsed.academic > 0 ? parsed.academic : now,
      attendance:
        typeof parsed.attendance === 'number' && parsed.attendance > 0 ? parsed.attendance : now,
      leave: typeof parsed.leave === 'number' && parsed.leave > 0 ? parsed.leave : now,
    }
    if (typeof parsed.chat !== 'number' || parsed.chat <= 0) {
      window.localStorage.setItem(key, JSON.stringify(result))
    }
    return result
  } catch {
    return fallback
  }
}

function saveSeenMap(actorId: string, map: SeenTimestampMap): void {
  if (typeof window === 'undefined' || !actorId) return
  try {
    window.localStorage.setItem(getSeenStorageKey(actorId), JSON.stringify(map))
  } catch {
    // Ignore storage errors
  }
}

function extractRoomIdFromHref(href?: string): string {
  if (!href) return ''
  const match = String(href).match(/[?&]room=([^&]+)/)
  if (!match) return ''
  try {
    return decodeURIComponent(match[1]).trim()
  } catch {
    return match[1].trim()
  }
}

function isSelfActor(candidateActorId: string | undefined, myActorIds: Set<string>): boolean {
  if (!candidateActorId) return false
  const clean = candidateActorId.trim()
  if (!clean) return false
  return myActorIds.has(clean) || myActorIds.has(normalizeBadgeActorKey(clean))
}

function normalizeClassKey(raw?: string): string {
  return String(raw || '')
    .replace(/^class\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase()
}

export function formatBadgeCount(count: number): string {
  if (!count || count <= 0) return ''
  return count > 99 ? '99+' : String(count)
}

function syncPlatformAppBadgeAndTitle(totalCount: number): void {
  if (typeof window === 'undefined') return
  const safeCount = Math.max(0, Math.floor(totalCount || 0))
  try {
    const nav = window.navigator as Navigator & {
      setAppBadge?: (contents?: number) => Promise<void>
      clearAppBadge?: () => Promise<void>
    }
    if (safeCount > 0 && typeof nav.setAppBadge === 'function') {
      void nav.setAppBadge(safeCount).catch(() => {})
    } else if (safeCount === 0 && typeof nav.clearAppBadge === 'function') {
      void nav.clearAppBadge().catch(() => {})
    }
  } catch {
    // Ignore platforms without Badging API
  }

  try {
    if (typeof document !== 'undefined') {
      const cleanBase = (document.title || BASE_DOCUMENT_TITLE).replace(/^\(\d+\+?\)\s*/, '').trim()
      const base = cleanBase || BASE_DOCUMENT_TITLE
      document.title = safeCount > 0 ? `(${safeCount > 99 ? '99+' : safeCount}) ${base}` : base
    }
  } catch {
    // Ignore title update errors
  }
}

export function useNavBadges(params: {
  actorId: string
  role: 'student' | 'class-leader' | 'usthad' | 'principal' | 'institution'
  className?: string
  assignedClasses?: string[]
  isChatOpen?: boolean
}) {
  const { actorId, role, className, assignedClasses, isChatOpen } = params
  const [pushBumpChatRooms, setPushBumpChatRooms] = useState<string[]>([])
  const [counts, setCounts] = useState<NavBadgeCounts>({
    chat: 0,
    chatMessages: 0,
    notices: 0,
    academic: 0,
    attendance: 0,
    leave: 0,
    total: 0,
  })
  const lastBadgeSyncRef = useRef<number>(-1)
  const assignedClassesKey = (assignedClasses || []).join('|')

  const recompute = useCallback(() => {
    if (typeof window === 'undefined' || !actorId) return
    const myActorIds = getActorAliasSet(actorId, role)
    const seen = loadOrInitSeenMap(actorId)
    const localReadMap = loadChatLocalReadMap(actorId)
    const allNotifs = loadCampusNotifications().filter((n) => {
      if (!n || !n.id) return false
      if (isSelfActor(n.actorId, myActorIds)) return false
      return isNotificationVisibleForDeviceOwner(n)
    })

    // 1. Messenger Unread Chats Count
    const storedChat = readStoredMessengerUnread(actorId)
    const baseChat = storedChat ?? computeFallbackMessengerUnreadFromCache(actorId, role, className)
    const unreadRoomSet = new Set<string>(baseChat.roomIds)
    let unreadMessages = baseChat.unreadMessages

    if (!isChatOpen) {
      const chatCutoffMs = Math.max(baseChat.syncedAtMs || 0, seen.chat || 0)
      const incomingChatNotifs = allNotifs.filter(
        (n) => n.type === 'chat' && (n.createdAtMs || 0) > chatCutoffMs,
      )
      for (const cn of incomingChatNotifs) {
        const roomKey = extractRoomIdFromHref(cn.href) || cn.actorId || cn.id
        if (roomKey && (localReadMap[roomKey] || 0) >= (cn.createdAtMs || 0)) {
          continue
        }
        if (roomKey && !unreadRoomSet.has(roomKey)) {
          unreadRoomSet.add(roomKey)
        }
        unreadMessages += 1
      }
      for (const pushedRoom of pushBumpChatRooms) {
        if (pushedRoom && !unreadRoomSet.has(pushedRoom)) {
          unreadRoomSet.add(pushedRoom)
          unreadMessages += 1
        }
      }
    }

    const chatRoomsCount = Math.max(baseChat.unreadRooms, unreadRoomSet.size)
    const finalChatBadge = isChatOpen ? baseChat.unreadRooms : chatRoomsCount

    // 2. Notices unread count (custom notices + non-academic notice notifications since lastSeen.notices)
    const isAcademicNotif = (n: CampusNotification): boolean =>
      String(n.href || '').toLowerCase().includes('academic-hub')

    const noticeIdSet = new Set<string>()
    for (const n of allNotifs) {
      if (n.type === 'notice' && !isAcademicNotif(n) && (n.createdAtMs || 0) > seen.notices) {
        noticeIdSet.add(n.id)
      }
    }
    const myClassKey = normalizeClassKey(className)
    const customNotices = loadCustomNotices()
    for (const cn of customNotices) {
      const idTsMatch = String(cn.id || '').match(/(\d{13})/)
      const createdMs = idTsMatch
        ? Number(idTsMatch[1])
        : cn.date
          ? Date.parse(cn.date)
          : 0
      if (!createdMs || Number.isNaN(createdMs) || createdMs <= seen.notices) continue
      if (role === 'student' || role === 'class-leader') {
        if (!isNoticeVisibleForClass(cn, className)) continue
      }
      noticeIdSet.add(`custom_${cn.id}`)
    }

    // 3. Academic (Tests, Marks, Syllabus & Zadul Khair) unread count
    const academicIdSet = new Set<string>()
    for (const n of allNotifs) {
      if (isAcademicNotif(n) && (n.createdAtMs || 0) > seen.academic) {
        academicIdSet.add(n.id)
      }
    }
    const assignedSet = new Set(
      (assignedClassesKey ? assignedClassesKey.split('|') : []).map(normalizeClassKey).filter(Boolean),
    )
    const academicRecords = loadCampusAcademicRecords()
    for (const rec of academicRecords) {
      if (!rec || rec.isDeleted) continue
      const ts = Number(rec.updatedAtMs) || 0
      if (ts <= seen.academic) continue
      if (isSelfActor(rec.actorId, myActorIds)) continue
      const recClass = normalizeClassKey(rec.className)
      if (role === 'student' || role === 'class-leader') {
        if (rec.studentId && !myActorIds.has(rec.studentId)) continue
        if (!rec.studentId && recClass && recClass !== 'ALL' && recClass !== myClassKey) continue
      } else if (role === 'usthad' && assignedSet.size > 0) {
        if (recClass && recClass !== 'ALL' && !assignedSet.has(recClass)) continue
      }
      academicIdSet.add(rec.id)
    }

    // 4. Attendance unread count
    let attendanceCount = 0
    for (const n of allNotifs) {
      if (
        (n.type === 'attendance' || n.type === 'period-attendance') &&
        (n.createdAtMs || 0) > seen.attendance
      ) {
        attendanceCount += 1
      }
    }

    // 5. Leave unread notifications count
    let leaveCount = 0
    for (const n of allNotifs) {
      if (n.type === 'leave' && (n.createdAtMs || 0) > seen.leave) {
        leaveCount += 1
      }
    }

    const total =
      finalChatBadge + noticeIdSet.size + academicIdSet.size + attendanceCount + leaveCount

    setCounts((prev) => {
      if (
        prev.chat === finalChatBadge &&
        prev.chatMessages === unreadMessages &&
        prev.notices === noticeIdSet.size &&
        prev.academic === academicIdSet.size &&
        prev.attendance === attendanceCount &&
        prev.leave === leaveCount &&
        prev.total === total
      ) {
        return prev
      }
      return {
        chat: finalChatBadge,
        chatMessages: unreadMessages,
        notices: noticeIdSet.size,
        academic: academicIdSet.size,
        attendance: attendanceCount,
        leave: leaveCount,
        total,
      }
    })

    if (lastBadgeSyncRef.current !== total) {
      lastBadgeSyncRef.current = total
      syncPlatformAppBadgeAndTitle(total)
    }
  }, [actorId, role, className, assignedClassesKey, isChatOpen, pushBumpChatRooms])

  useEffect(() => {
    if (isChatOpen) {
      if (pushBumpChatRooms.length > 0) {
        setPushBumpChatRooms([])
      }
      const seen = loadOrInitSeenMap(actorId)
      const now = Date.now()
      if (seen.chat < now) {
        seen.chat = now
        saveSeenMap(actorId, seen)
      }
    }
  }, [isChatOpen, actorId, pushBumpChatRooms.length])

  useEffect(() => {
    recompute()
    const onUpdate = () => recompute()
    const onSwMessage = (event: MessageEvent) => {
      const data = event.data as {
        type?: string
        payload?: Partial<CampusNotification> & { roomId?: string }
      } | null
      if (!data || data.type !== 'ICS_PUSH_RECEIVED') return
      if (data.payload?.type === 'chat' && !isChatOpen) {
        const roomKey =
          (typeof data.payload.roomId === 'string' && data.payload.roomId.trim()) ||
          extractRoomIdFromHref(data.payload.href) ||
          data.payload.id ||
          `push_${Date.now()}`
        setPushBumpChatRooms((prev) => (prev.includes(roomKey) ? prev : [...prev, roomKey]))
      }
      recompute()
    }

    window.addEventListener(CHAT_UNREAD_UPDATED_EVENT, onUpdate)
    window.addEventListener('ics-campus-notification', onUpdate)
    window.addEventListener('ics-notices-updated', onUpdate)
    window.addEventListener('ics-academic-records-updated', onUpdate)
    window.addEventListener('ics-attendance-updated', onUpdate)
    window.addEventListener('ics-period-attendance-updated', onUpdate)
    window.addEventListener('ics-leave-records-updated', onUpdate)
    window.addEventListener('ics-usthad-leave-records-updated', onUpdate)
    window.addEventListener('storage', onUpdate)
    if (typeof navigator !== 'undefined' && navigator.serviceWorker) {
      navigator.serviceWorker.addEventListener('message', onSwMessage)
    }

    return () => {
      window.removeEventListener(CHAT_UNREAD_UPDATED_EVENT, onUpdate)
      window.removeEventListener('ics-campus-notification', onUpdate)
      window.removeEventListener('ics-notices-updated', onUpdate)
      window.removeEventListener('ics-academic-records-updated', onUpdate)
      window.removeEventListener('ics-attendance-updated', onUpdate)
      window.removeEventListener('ics-period-attendance-updated', onUpdate)
      window.removeEventListener('ics-leave-records-updated', onUpdate)
      window.removeEventListener('ics-usthad-leave-records-updated', onUpdate)
      window.removeEventListener('storage', onUpdate)
      if (typeof navigator !== 'undefined' && navigator.serviceWorker) {
        navigator.serviceWorker.removeEventListener('message', onSwMessage)
      }
    }
  }, [recompute, isChatOpen])

  const markSectionSeen = useCallback(
    (sections: NavBadgeSection | NavBadgeSection[]) => {
      if (!actorId) return
      const list = Array.isArray(sections) ? sections : [sections]
      const current = loadOrInitSeenMap(actorId)
      const now = Date.now()
      let changed = false
      for (const s of list) {
        if (s === 'chat') {
          setPushBumpChatRooms([])
        }
        if (current[s] < now) {
          current[s] = now
          changed = true
        }
      }
      if (changed) {
        saveSeenMap(actorId, current)
        recompute()
      }
    },
    [actorId, recompute],
  )

  return {
    badges: counts,
    markSectionSeen,
    refreshBadges: recompute,
  }
}
