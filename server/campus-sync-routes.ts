import type { Express } from 'express'
import type { PushDispatchers, ServerCampusNotification, ServerCampusState } from './types'

export function registerCampusSyncRoutes(
  app: Express,
  campusState: ServerCampusState,
  pushDispatchers: PushDispatchers,
) {
  const { dispatchWebPushForNotification, dispatchWebPushForIncomingCall } = pushDispatchers

  // Enable CORS on /api/campus/* so Website (ais-dev / ais-pre), Android APK, and iPhone Home Screen PWA can sync seamlessly
  app.use('/api/campus', (req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
    if (req.method === 'OPTIONS') {
      res.status(204).end()
      return
    }
    next()
  })


  // Real-Time WhatsApp-Style Campus Messenger State (Rooms, Messages, Presence, Typing, Moderation)
  interface ServerChatReplyRef {
    messageId: string
    senderName: string
    previewText: string
  }

  interface ServerChatMessage {
    id: string
    roomId: string
    senderId: string
    senderName: string
    senderRole: 'student' | 'usthad' | 'principal'
    senderBadge?: string
    text: string
    mediaType: 'none' | 'voice' | 'image' | 'pdf' | 'call' | 'location' | 'contact' | 'poll'
    callMeta?: {
      callId: string
      callType: 'voice' | 'video'
      callStatus: 'ringing' | 'accepted' | 'connected' | 'declined' | 'missed' | 'ended' | 'busy'
      durationSec?: number
      callerId: string
      calleeId: string
    }
    locationMeta?: {
      label: string
      address?: string
      latitude: number
      longitude: number
    }
    contactMeta?: {
      actorId: string
      name: string
      role: 'student' | 'usthad' | 'principal'
      subtitle?: string
      avatarUrl?: string
    }
    pollMeta?: {
      question: string
      options: { id: string; text: string }[]
      allowMultiple: boolean
      votes: Record<string, string[]>
    }
    mediaUrl?: string
    mediaName?: string
    mediaSizeLabel?: string
    mediaDurationSec?: number
    imageQuality?: 'standard' | 'hd'
    imageDimensions?: string
    replyTo?: ServerChatReplyRef
    reactions: Record<string, string[]>
    deliveredTo: string[]
    deliveredAtMap?: Record<string, number>
    readBy: string[]
    readAtMap?: Record<string, number>
    starredBy?: string[]
    isForwarded?: boolean
    isDeleted?: boolean
    deletedBy?: string
    deletedById?: string
    deletedFor?: string[]
    createdAt: string
    createdAtMs: number
  }

  interface ServerChatRoomMeta {
    roomId: string
    onlyAdminsCanPost: boolean
    pinnedMessageId: string | null
    updatedAtMs: number
  }

  interface ServerPresenceEntry {
    actorId: string
    actorName: string
    actorRole: 'student' | 'usthad' | 'principal'
    lastSeenMs: number
    isOnline?: boolean
    hideOnline?: boolean
  }

  interface ServerTypingEntry {
    actorId: string
    actorName: string
    mode: 'typing' | 'recording' | 'idle'
    updatedAtMs: number
  }

  interface ServerCampusChatState {
    updatedAtMs: number
    roomsMeta: Record<string, ServerChatRoomMeta>
    messagesByRoom: Record<string, ServerChatMessage[]>
    presenceMap: Record<string, ServerPresenceEntry>
    typingMap: Record<string, Record<string, ServerTypingEntry>>
  }

  const campusChatState: ServerCampusChatState = {
    updatedAtMs: Date.now(),
    roomsMeta: {},
    messagesByRoom: {},
    presenceMap: {},
    typingMap: {},
  }

  function isRoomRelevantToActor(
    rId: string,
    actorId: string,
    className?: string,
    isStaff?: boolean,
  ): boolean {
    if (!actorId) return false
    if (rId.startsWith('direct__')) {
      const parts = rId.split('__')
      return parts[1] === actorId || parts[2] === actorId
    }
    if (rId === 'staff_group__usthads') {
      return Boolean(isStaff)
    }
    if (rId.startsWith('batch_group__')) {
      if (isStaff) return true
      if (!className) return false
      const roomBatch = rId.replace(/^batch_group__/, '').trim().toLowerCase()
      const userBatch = className.replace(/^Class\s+/i, '').trim().toLowerCase()
      return roomBatch === userBatch
    }
    return false
  }

  function acknowledgeDeliveryForActor(
    actorId?: string,
    className?: string,
    isStaff?: boolean,
  ): boolean {
    if (!actorId || typeof actorId !== 'string') return false
    let changed = false
    const now = Date.now()
    for (const [rId, list] of Object.entries(campusChatState.messagesByRoom)) {
      if (!Array.isArray(list) || list.length === 0) continue
      if (!isRoomRelevantToActor(rId, actorId, className, isStaff)) continue
      for (const msg of list) {
        if (!Array.isArray(msg.deliveredTo)) {
          msg.deliveredTo = msg.senderId ? [msg.senderId] : []
        }
        if (!msg.deliveredAtMap || typeof msg.deliveredAtMap !== 'object') {
          msg.deliveredAtMap = {}
        }
        if (!msg.deliveredTo.includes(actorId)) {
          msg.deliveredTo.push(actorId)
          if (!msg.deliveredAtMap[actorId]) {
            msg.deliveredAtMap[actorId] = now
          }
          changed = true
        } else if (actorId !== msg.senderId && !msg.deliveredAtMap[actorId]) {
          msg.deliveredAtMap[actorId] = now
          changed = true
        }
      }
    }
    if (changed) {
      campusChatState.updatedAtMs = now
    }
    return changed
  }

  app.get('/api/campus/state', (req, res) => {
    res.setHeader('Content-Type', 'application/json')
    res.setHeader('Cache-Control', 'no-store')
    const qActorId = typeof req.query.actorId === 'string' ? req.query.actorId.trim() : ''
    const qClassName = typeof req.query.className === 'string' ? req.query.className.trim() : ''
    const qIsStaff = req.query.isStaff === 'true'
    if (qActorId) {
      acknowledgeDeliveryForActor(qActorId, qClassName, qIsStaff)
    }
    res.json(campusState)
  })

  app.post('/api/campus/sync', (req, res) => {
    res.setHeader('Content-Type', 'application/json')
    try {
      const {
        customNotices,
        attendanceOverrides,
        periodSubmissions,
        deletedPeriodKey,
        deletedAtMs,
        academyAdminConfig,
        notification,
      } = req.body ?? {}

      if (Array.isArray(customNotices)) {
        campusState.customNotices = customNotices.slice(0, 100)
        campusState.updatedAtMs = Date.now()
      }

      if (attendanceOverrides && typeof attendanceOverrides === 'object') {
        campusState.attendanceOverrides = {
          ...(campusState.attendanceOverrides || {}),
          ...(attendanceOverrides as Record<string, unknown>),
        }
        campusState.updatedAtMs = Date.now()
      }

      if (academyAdminConfig && typeof academyAdminConfig === 'object') {
        campusState.academyAdminConfig = academyAdminConfig as Record<string, unknown>
        campusState.updatedAtMs = Date.now()
      }

      if (typeof deletedPeriodKey === 'string' && deletedPeriodKey) {
        if (campusState.periodSubmissions && deletedPeriodKey in campusState.periodSubmissions) {
          delete campusState.periodSubmissions[deletedPeriodKey]
        }
        campusState.deletedPeriodKeys[deletedPeriodKey] =
          typeof deletedAtMs === 'number' ? deletedAtMs : Date.now()
        campusState.updatedAtMs = Date.now()
      }

      if (periodSubmissions && typeof periodSubmissions === 'object') {
        const incomingMap = periodSubmissions as Record<string, unknown>
        const nextSubs: Record<string, unknown> = {
          ...(campusState.periodSubmissions || {}),
        }
        for (const [k, val] of Object.entries(incomingMap)) {
          nextSubs[k] = val
          delete campusState.deletedPeriodKeys[k]
        }
        campusState.periodSubmissions = nextSubs
        campusState.updatedAtMs = Date.now()
      }

      if (notification && typeof notification === 'object' && notification.title) {
        const incomingNotif = notification as ServerCampusNotification
        const safeId =
          typeof incomingNotif.id === 'string' && incomingNotif.id
            ? incomingNotif.id
            : `notif_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
        const exists = campusState.notifications.some((n) => n.id === safeId)
        if (!exists) {
          const normalizedNotif: ServerCampusNotification = {
            id: safeId,
            type: incomingNotif.type || 'notice',
            title: String(incomingNotif.title).slice(0, 180),
            message: String(incomingNotif.message || '').slice(0, 500),
            category: incomingNotif.category,
            targetClass: incomingNotif.targetClass,
            targetClasses: Array.isArray(incomingNotif.targetClasses)
              ? incomingNotif.targetClasses
              : undefined,
            targetStudentId: incomingNotif.targetStudentId,
            targetRecipientId: incomingNotif.targetRecipientId,
            targetRecipientIds: Array.isArray(incomingNotif.targetRecipientIds)
              ? incomingNotif.targetRecipientIds
              : undefined,
            targetPrincipalAndManagerOnly:
              Boolean(incomingNotif.targetPrincipalAndManagerOnly) ||
              incomingNotif.category === 'usthad-leave-private',
            targetStaffOnly: Boolean(incomingNotif.targetStaffOnly),
            actorId: incomingNotif.actorId,
            actorName: incomingNotif.actorName,
            href: incomingNotif.href || '#notices',
            createdAt: incomingNotif.createdAt || new Date().toISOString(),
            createdAtMs: Number(incomingNotif.createdAtMs) || Date.now(),
          }
          campusState.notifications = [normalizedNotif, ...campusState.notifications].slice(0, 80)
          campusState.updatedAtMs = Date.now()
          dispatchWebPushForNotification(normalizedNotif)
        }
      }

      res.json({ ok: true, state: campusState })
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Sync failed' })
    }
  })

  app.get('/api/campus/chat/state', (req, res) => {
    res.setHeader('Content-Type', 'application/json')
    res.setHeader('Cache-Control', 'no-store')
    const now = Date.now()
    const qActorId = typeof req.query.actorId === 'string' ? req.query.actorId.trim() : ''
    const qClassName = typeof req.query.className === 'string' ? req.query.className.trim() : ''
    const qIsStaff = req.query.isStaff === 'true'
    const qReadRoomId = typeof req.query.readRoomId === 'string' ? req.query.readRoomId.trim() : ''

    if (qActorId) {
      acknowledgeDeliveryForActor(qActorId, qClassName, qIsStaff)
      if (qReadRoomId && Array.isArray(campusChatState.messagesByRoom[qReadRoomId])) {
        for (const msg of campusChatState.messagesByRoom[qReadRoomId]) {
          if (!Array.isArray(msg.deliveredTo)) msg.deliveredTo = msg.senderId ? [msg.senderId] : []
          if (!msg.deliveredAtMap || typeof msg.deliveredAtMap !== 'object') msg.deliveredAtMap = {}
          if (!msg.deliveredTo.includes(qActorId)) {
            msg.deliveredTo.push(qActorId)
            if (!msg.deliveredAtMap[qActorId]) msg.deliveredAtMap[qActorId] = now
            campusChatState.updatedAtMs = now
          } else if (qActorId !== msg.senderId && !msg.deliveredAtMap[qActorId]) {
            msg.deliveredAtMap[qActorId] = now
            campusChatState.updatedAtMs = now
          }
          if (!Array.isArray(msg.readBy)) msg.readBy = msg.senderId ? [msg.senderId] : []
          if (!msg.readAtMap || typeof msg.readAtMap !== 'object') msg.readAtMap = {}
          if (!msg.readBy.includes(qActorId)) {
            msg.readBy.push(qActorId)
            if (!msg.readAtMap[qActorId]) msg.readAtMap[qActorId] = now
            campusChatState.updatedAtMs = now
          } else if (qActorId !== msg.senderId && !msg.readAtMap[qActorId]) {
            msg.readAtMap[qActorId] = now
            campusChatState.updatedAtMs = now
          }
        }
      }
    }

    // Clean up stale typing indicators older than 8 seconds and mark stale presence (>15s) as offline
    for (const rId of Object.keys(campusChatState.typingMap)) {
      const roomTyping = campusChatState.typingMap[rId]
      if (!roomTyping) continue
      for (const aId of Object.keys(roomTyping)) {
        if (now - roomTyping[aId].updatedAtMs > 8000 || roomTyping[aId].mode === 'idle') {
          delete roomTyping[aId]
        }
      }
    }
    for (const aId of Object.keys(campusChatState.presenceMap)) {
      const p = campusChatState.presenceMap[aId]
      if (p && p.isOnline && now - p.lastSeenMs > 15000) {
        p.isOnline = false
      }
    }
    res.json(campusChatState)
  })

  app.post('/api/campus/chat/action', (req, res) => {
    res.setHeader('Content-Type', 'application/json')
    try {
      const {
        action,
        roomId,
        actorId,
        actorName,
        actorRole,
        actorClassName,
        message,
        messageId,
        messageIds,
        starred,
        deleteMode,
        emoji,
        onlyAdminsCanPost,
        pinnedMessageId,
        typingMode,
        hideOnline,
        sendReadReceipts,
      } = req.body ?? {}

      const now = Date.now()
      const isStaffActor = actorRole === 'usthad' || actorRole === 'principal'

      if (action === 'leave_presence') {
        if (actorId && typeof actorId === 'string') {
          const existing = campusChatState.presenceMap[actorId]
          campusChatState.presenceMap[actorId] = {
            actorId,
            actorName: String(actorName || existing?.actorName || 'Campus Member').slice(0, 120),
            actorRole:
              actorRole === 'principal' || actorRole === 'usthad' ? actorRole : 'student',
            lastSeenMs: now,
            isOnline: false,
            hideOnline: Boolean(hideOnline ?? existing?.hideOnline),
          }
          for (const rId of Object.keys(campusChatState.typingMap)) {
            if (campusChatState.typingMap[rId]?.[actorId]) {
              delete campusChatState.typingMap[rId][actorId]
            }
          }
        }
        res.json({ ok: true, state: campusChatState })
        return
      }

      if (actorId && typeof actorId === 'string') {
        const shouldHide = Boolean(hideOnline)
        campusChatState.presenceMap[actorId] = {
          actorId,
          actorName: String(actorName || 'Campus Member').slice(0, 120),
          actorRole:
            actorRole === 'principal' || actorRole === 'usthad' ? actorRole : 'student',
          lastSeenMs: now,
          isOnline: !shouldHide,
          hideOnline: shouldHide,
        }
        // Automatically mark all incoming messages for this actor as delivered
        acknowledgeDeliveryForActor(
          actorId,
          typeof actorClassName === 'string' ? actorClassName : undefined,
          isStaffActor,
        )
      }

      if (action === 'mark_delivered_all') {
        res.json({ ok: true, state: campusChatState })
        return
      }

      if (action === 'heartbeat') {
        if (roomId && typeof roomId === 'string' && actorId && typeof actorId === 'string') {
          if (!campusChatState.typingMap[roomId]) {
            campusChatState.typingMap[roomId] = {}
          }
          if (typingMode === 'typing' || typingMode === 'recording') {
            campusChatState.typingMap[roomId][actorId] = {
              actorId,
              actorName: String(actorName || 'Member').slice(0, 80),
              mode: typingMode,
              updatedAtMs: now,
            }
          } else {
            delete campusChatState.typingMap[roomId][actorId]
          }
        }
        res.json({ ok: true, state: campusChatState })
        return
      }

      if (!roomId || typeof roomId !== 'string') {
        res.status(400).json({ error: 'roomId is required' })
        return
      }

      if (!campusChatState.roomsMeta[roomId]) {
        campusChatState.roomsMeta[roomId] = {
          roomId,
          onlyAdminsCanPost: false,
          pinnedMessageId: null,
          updatedAtMs: now,
        }
      }

      if (!Array.isArray(campusChatState.messagesByRoom[roomId])) {
        campusChatState.messagesByRoom[roomId] = []
      }

      if (action === 'send_message' && message && typeof message === 'object') {
        const roomMeta = campusChatState.roomsMeta[roomId]
        if (roomMeta.onlyAdminsCanPost && !isStaffActor) {
          res.status(403).json({
            error: 'Only Usthads and Principal can send messages in this group right now.',
          })
          return
        }

        const msgId =
          typeof message.id === 'string' && message.id
            ? message.id
            : `msg_${now}_${Math.random().toString(36).slice(2, 7)}`

        const senderIdStr = String(message.senderId || actorId || 'unknown').slice(0, 120)
        const senderNameStr = String(message.senderName || actorName || 'Member').slice(0, 120)

        // Keep deliveredTo strictly sender-only until the recipient's device actually receives the message online
        const initialDelivered = new Set<string>(
          Array.isArray(message.deliveredTo) ? message.deliveredTo : [senderIdStr],
        )
        initialDelivered.add(senderIdStr)
        const initialDeliveredAtMap: Record<string, number> =
          message.deliveredAtMap && typeof message.deliveredAtMap === 'object'
            ? { ...(message.deliveredAtMap as Record<string, number>) }
            : {}

        const initialReadBy = new Set<string>(
          Array.isArray(message.readBy) ? message.readBy : [senderIdStr],
        )
        initialReadBy.add(senderIdStr)
        const initialReadAtMap: Record<string, number> =
          message.readAtMap && typeof message.readAtMap === 'object'
            ? { ...(message.readAtMap as Record<string, number>) }
            : {}

        const existingIdx = campusChatState.messagesByRoom[roomId].findIndex(
          (m) => m.id === msgId,
        )
        if (existingIdx === -1) {
          const newMsg: ServerChatMessage = {
            id: msgId,
            roomId,
            senderId: senderIdStr,
            senderName: senderNameStr,
            senderRole:
              message.senderRole === 'principal' || message.senderRole === 'usthad'
                ? message.senderRole
                : 'student',
            senderBadge: message.senderBadge ? String(message.senderBadge).slice(0, 80) : undefined,
            text: String(message.text || '').slice(0, 4000),
            mediaType: ['none', 'voice', 'image', 'pdf', 'call', 'location', 'contact', 'poll'].includes(
              message.mediaType,
            )
              ? message.mediaType
              : 'none',
            callMeta:
              message.callMeta && typeof message.callMeta === 'object'
                ? {
                    callId: String(message.callMeta.callId || '').slice(0, 128),
                    callType: message.callMeta.callType === 'video' ? 'video' : 'voice',
                    callStatus: (
                      ['ringing', 'accepted', 'connected', 'declined', 'missed', 'ended', 'busy'].includes(
                        message.callMeta.callStatus,
                      )
                        ? message.callMeta.callStatus
                        : 'ended'
                    ) as
                      | 'ringing'
                      | 'accepted'
                      | 'connected'
                      | 'declined'
                      | 'missed'
                      | 'ended'
                      | 'busy',
                    durationSec:
                      typeof message.callMeta.durationSec === 'number'
                        ? Math.max(0, Math.min(86400, Math.round(message.callMeta.durationSec)))
                        : undefined,
                    callerId: String(message.callMeta.callerId || '').slice(0, 64),
                    calleeId: String(message.callMeta.calleeId || '').slice(0, 64),
                  }
                : undefined,
            locationMeta:
              message.locationMeta && typeof message.locationMeta === 'object'
                ? {
                    label: String(message.locationMeta.label || 'Shared Location').slice(0, 140),
                    address: message.locationMeta.address
                      ? String(message.locationMeta.address).slice(0, 220)
                      : undefined,
                    latitude: Number(message.locationMeta.latitude) || 0,
                    longitude: Number(message.locationMeta.longitude) || 0,
                  }
                : undefined,
            contactMeta:
              message.contactMeta && typeof message.contactMeta === 'object'
                ? {
                    actorId: String(message.contactMeta.actorId || '').slice(0, 64),
                    name: String(message.contactMeta.name || 'Campus Member').slice(0, 120),
                    role:
                      message.contactMeta.role === 'principal' ||
                      message.contactMeta.role === 'usthad'
                        ? message.contactMeta.role
                        : 'student',
                    subtitle: message.contactMeta.subtitle
                      ? String(message.contactMeta.subtitle).slice(0, 120)
                      : undefined,
                    avatarUrl: message.contactMeta.avatarUrl
                      ? String(message.contactMeta.avatarUrl).slice(0, 500)
                      : undefined,
                  }
                : undefined,
            pollMeta:
              message.pollMeta && typeof message.pollMeta === 'object'
                ? {
                    question: String(message.pollMeta.question || '').slice(0, 240),
                    options: Array.isArray(message.pollMeta.options)
                      ? message.pollMeta.options.slice(0, 8).map((opt: { id?: string; text?: string }, idx: number) => ({
                          id: String(opt?.id || `opt_${idx}`),
                          text: String(opt?.text || '').slice(0, 120),
                        }))
                      : [],
                    allowMultiple: Boolean(message.pollMeta.allowMultiple),
                    votes:
                      message.pollMeta.votes && typeof message.pollMeta.votes === 'object'
                        ? (message.pollMeta.votes as Record<string, string[]>)
                        : {},
                  }
                : undefined,
            mediaUrl: message.mediaUrl ? String(message.mediaUrl) : undefined,
            mediaName: message.mediaName ? String(message.mediaName).slice(0, 180) : undefined,
            mediaSizeLabel: message.mediaSizeLabel
              ? String(message.mediaSizeLabel).slice(0, 40)
              : undefined,
            mediaDurationSec:
              typeof message.mediaDurationSec === 'number' ? message.mediaDurationSec : undefined,
            imageQuality:
              message.imageQuality === 'hd' || message.imageQuality === 'standard'
                ? message.imageQuality
                : undefined,
            imageDimensions: message.imageDimensions
              ? String(message.imageDimensions).slice(0, 40)
              : undefined,
            replyTo:
              message.replyTo && typeof message.replyTo === 'object'
                ? {
                    messageId: String(message.replyTo.messageId || ''),
                    senderName: String(message.replyTo.senderName || '').slice(0, 100),
                    previewText: String(message.replyTo.previewText || '').slice(0, 200),
                  }
                : undefined,
            reactions:
              message.reactions && typeof message.reactions === 'object'
                ? message.reactions
                : {},
            deliveredTo: Array.from(initialDelivered),
            deliveredAtMap: initialDeliveredAtMap,
            readBy: Array.from(initialReadBy),
            readAtMap: initialReadAtMap,
            starredBy: Array.isArray(message.starredBy) ? message.starredBy.map(String) : [],
            isForwarded: Boolean(message.isForwarded),
            isDeleted: false,
            createdAt: message.createdAt || new Date(now).toISOString(),
            createdAtMs: Number(message.createdAtMs) || now,
          }
          campusChatState.messagesByRoom[roomId] = [
            ...campusChatState.messagesByRoom[roomId],
            newMsg,
          ].slice(-150)
          campusChatState.roomsMeta[roomId].updatedAtMs = now
          campusChatState.updatedAtMs = now

          // Also guarantee a corresponding Campus Notification in campusState.notifications
          // so any device polling /api/campus/state immediately receives the message notification!
          const deterministicNotifId = `notif_chat_${msgId}`
          if (!campusState.notifications.some((n) => n.id === deterministicNotifId)) {
            const preview =
              newMsg.mediaType === 'pdf'
                ? `📄 ${newMsg.mediaName || 'Document'}`
                : newMsg.mediaType === 'voice'
                  ? `🎤 Voice message`
                  : newMsg.mediaType === 'image'
                    ? `📷 ${newMsg.imageQuality === 'hd' ? 'HD ' : ''}Photo${newMsg.text ? `: ${newMsg.text.slice(0, 80)}` : ''}`
                    : newMsg.text.slice(0, 120)

            let targetRecipientId: string | undefined
            let targetClass: string | undefined
            let targetStaffOnly: boolean | undefined
            let notifTitle = senderNameStr
            let notifBody = preview

            if (roomId.startsWith('direct__')) {
              const parts = roomId.split('__')
              targetRecipientId = parts[1] === senderIdStr ? parts[2] : parts[1]
            } else if (roomId.startsWith('batch_group__')) {
              targetClass = roomId.replace(/^batch_group__/, '').trim()
              notifTitle = `${targetClass} Group`
              notifBody = `${senderNameStr}: ${preview}`
            } else if (roomId === 'staff_group__usthads') {
              targetStaffOnly = true
              notifTitle = 'Staff Room'
              notifBody = `${senderNameStr}: ${preview}`
            }

            const chatNotif: ServerCampusNotification = {
              id: deterministicNotifId,
              type: 'chat',
              title: notifTitle,
              message: notifBody,
              targetRecipientId,
              targetClass,
              targetStaffOnly,
              actorId: senderIdStr,
              actorName: senderNameStr,
              href: `#campus-chat?room=${encodeURIComponent(roomId)}`,
              createdAt: newMsg.createdAt,
              createdAtMs: newMsg.createdAtMs,
            }
            campusState.notifications = [chatNotif, ...campusState.notifications].slice(0, 80)
            campusState.updatedAtMs = now
            dispatchWebPushForNotification(chatNotif)
          }
        } else {
          // Merge deliveredTo and readBy if message already exists
          const existingMsg = campusChatState.messagesByRoom[roomId][existingIdx]
          existingMsg.deliveredTo = Array.from(
            new Set([...(existingMsg.deliveredTo || []), ...Array.from(initialDelivered)]),
          )
          existingMsg.readBy = Array.from(
            new Set([...(existingMsg.readBy || []), ...Array.from(initialReadBy)]),
          )
        }

        if (actorId && campusChatState.typingMap[roomId]) {
          delete campusChatState.typingMap[roomId][actorId]
        }
      } else if (action === 'toggle_reaction' && messageId && emoji && actorId) {
        const list = campusChatState.messagesByRoom[roomId] || []
        const target = list.find((m) => m.id === messageId)
        if (target && !target.isDeleted) {
          const safeEmoji = String(emoji).slice(0, 12)
          const currentReactors = Array.isArray(target.reactions[safeEmoji])
            ? target.reactions[safeEmoji]
            : []
          if (currentReactors.includes(actorId)) {
            target.reactions[safeEmoji] = currentReactors.filter((id) => id !== actorId)
            if (target.reactions[safeEmoji].length === 0) {
              delete target.reactions[safeEmoji]
            }
          } else {
            target.reactions[safeEmoji] = [...currentReactors, actorId]
          }
          campusChatState.updatedAtMs = now
        }
      } else if (action === 'mark_delivered' && actorId) {
        const list = campusChatState.messagesByRoom[roomId] || []
        let changed = false
        for (const msg of list) {
          if (!Array.isArray(msg.deliveredTo)) {
            msg.deliveredTo = msg.senderId ? [msg.senderId] : []
          }
          if (!msg.deliveredAtMap || typeof msg.deliveredAtMap !== 'object') {
            msg.deliveredAtMap = {}
          }
          if (!msg.deliveredTo.includes(actorId)) {
            msg.deliveredTo.push(actorId)
            if (!msg.deliveredAtMap[actorId]) msg.deliveredAtMap[actorId] = now
            changed = true
          } else if (actorId !== msg.senderId && !msg.deliveredAtMap[actorId]) {
            msg.deliveredAtMap[actorId] = now
            changed = true
          }
        }
        if (changed) {
          campusChatState.updatedAtMs = now
        }
      } else if (action === 'mark_read' && actorId) {
        const list = campusChatState.messagesByRoom[roomId] || []
        let changed = false
        for (const msg of list) {
          if (!Array.isArray(msg.deliveredTo)) {
            msg.deliveredTo = msg.senderId ? [msg.senderId] : []
          }
          if (!msg.deliveredAtMap || typeof msg.deliveredAtMap !== 'object') {
            msg.deliveredAtMap = {}
          }
          if (!msg.deliveredTo.includes(actorId)) {
            msg.deliveredTo.push(actorId)
            if (!msg.deliveredAtMap[actorId]) msg.deliveredAtMap[actorId] = now
            changed = true
          } else if (actorId !== msg.senderId && !msg.deliveredAtMap[actorId]) {
            msg.deliveredAtMap[actorId] = now
            changed = true
          }
          if (sendReadReceipts !== false) {
            if (!Array.isArray(msg.readBy)) {
              msg.readBy = msg.senderId ? [msg.senderId] : []
            }
            if (!msg.readAtMap || typeof msg.readAtMap !== 'object') {
              msg.readAtMap = {}
            }
            if (!msg.readBy.includes(actorId)) {
              msg.readBy.push(actorId)
              if (!msg.readAtMap[actorId]) msg.readAtMap[actorId] = now
              changed = true
            } else if (actorId !== msg.senderId && !msg.readAtMap[actorId]) {
              msg.readAtMap[actorId] = now
              changed = true
            }
          }
        }
        if (changed) {
          campusChatState.updatedAtMs = now
        }
      } else if (action === 'toggle_star' && actorId) {
        const list = campusChatState.messagesByRoom[roomId] || []
        const idsToUpdate: string[] = Array.isArray(messageIds)
          ? messageIds.map(String)
          : messageId
            ? [String(messageId)]
            : []
        let changed = false
        for (const target of list) {
          if (!idsToUpdate.includes(target.id) || target.isDeleted) continue
          const curStars = Array.isArray(target.starredBy) ? target.starredBy : []
          const shouldStar = typeof starred === 'boolean' ? starred : !curStars.includes(actorId)
          if (shouldStar && !curStars.includes(actorId)) {
            target.starredBy = [...curStars, actorId].slice(0, 300)
            changed = true
          } else if (!shouldStar && curStars.includes(actorId)) {
            target.starredBy = curStars.filter((id) => id !== actorId)
            changed = true
          }
        }
        if (changed) {
          campusChatState.updatedAtMs = now
        }
      } else if (action === 'toggle_pin') {
        const canPinRoom =
          isStaffActor ||
          (roomId.startsWith('direct__') && actorId && roomId.split('__').includes(String(actorId)))
        if (canPinRoom) {
          campusChatState.roomsMeta[roomId].pinnedMessageId =
            typeof pinnedMessageId === 'string' && pinnedMessageId ? pinnedMessageId : null
          campusChatState.roomsMeta[roomId].updatedAtMs = now
          campusChatState.updatedAtMs = now
        }
      } else if (action === 'delete_message' && messageId) {
        const list = campusChatState.messagesByRoom[roomId] || []
        const target = list.find((m) => m.id === messageId)
        if (target) {
          if (deleteMode === 'me' && actorId) {
            const curDeletedFor = Array.isArray(target.deletedFor) ? target.deletedFor : []
            if (!curDeletedFor.includes(actorId)) {
              target.deletedFor = [...curDeletedFor, actorId]
            }
            campusChatState.updatedAtMs = now
          } else {
            target.isDeleted = true
            target.deletedBy = String(actorName || 'Member').slice(0, 80)
            target.deletedById = actorId ? String(actorId).slice(0, 120) : undefined
            target.text = ''
            target.mediaType = 'none'
            target.mediaUrl = undefined
            if (campusChatState.roomsMeta[roomId].pinnedMessageId === messageId) {
              campusChatState.roomsMeta[roomId].pinnedMessageId = null
            }
            campusChatState.updatedAtMs = now
          }
        }
      } else if (action === 'vote_poll' && messageId && actorId && req.body?.optionId) {
        const optionId = String(req.body.optionId)
        const list = campusChatState.messagesByRoom[roomId] || []
        const target = list.find((m) => m.id === messageId)
        if (target && target.pollMeta) {
          const votes: Record<string, string[]> = { ...(target.pollMeta.votes || {}) }
          const curForOption = Array.isArray(votes[optionId]) ? [...votes[optionId]] : []
          const alreadyVoted = curForOption.includes(actorId)
          if (!target.pollMeta.allowMultiple) {
            for (const key of Object.keys(votes)) {
              votes[key] = (votes[key] || []).filter((id) => id !== actorId)
            }
          }
          if (alreadyVoted) {
            votes[optionId] = (votes[optionId] || []).filter((id) => id !== actorId)
          } else {
            votes[optionId] = Array.from(new Set([...(votes[optionId] || []), actorId]))
          }
          target.pollMeta = { ...target.pollMeta, votes }
          campusChatState.updatedAtMs = now
        }
      } else if (action === 'clear_chat_for_me' && actorId) {
        const list = campusChatState.messagesByRoom[roomId] || []
        for (const msg of list) {
          const cur = Array.isArray(msg.deletedFor) ? msg.deletedFor : []
          if (!cur.includes(actorId)) {
            msg.deletedFor = [...cur, actorId]
          }
        }
        campusChatState.updatedAtMs = now
      } else if (action === 'toggle_group_lock') {
        if (isStaffActor) {
          campusChatState.roomsMeta[roomId].onlyAdminsCanPost = Boolean(onlyAdminsCanPost)
          campusChatState.roomsMeta[roomId].updatedAtMs = now
          campusChatState.updatedAtMs = now
        }
      }

      res.json({ ok: true, state: campusChatState })
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Chat action failed' })
    }
  })

  // Real-Time WhatsApp-Style 1-on-1 Voice & Video Call Signaling (Server Dual-Sync Fallback)
  type ServerCallStatus =
    | 'ringing'
    | 'accepted'
    | 'connected'
    | 'declined'
    | 'missed'
    | 'ended'
    | 'busy'

  interface ServerCampusCall {
    id: string
    campusId: 'ics-academy'
    roomId: string
    callType: 'voice' | 'video'
    callerId: string
    callerName: string
    callerRole: 'student' | 'usthad' | 'principal'
    callerSubtitle?: string
    calleeId: string
    calleeName: string
    calleeRole: 'student' | 'usthad' | 'principal'
    calleeSubtitle?: string
    status: ServerCallStatus
    offerSdp: string
    answerSdp?: string
    callerCandidates: string[]
    calleeCandidates: string[]
    startedAtMs: number
    connectedAtMs?: number
    endedAtMs?: number
    durationSec?: number
    updatedAtMs: number
  }

  const campusCallsStore: Record<string, ServerCampusCall> = {}

  function cleanupStaleCampusCalls(now: number) {
    const entries = Object.values(campusCallsStore)
    for (const c of entries) {
      if (c.status === 'ringing' && now - c.startedAtMs > 50000) {
        c.status = 'missed'
        c.endedAtMs = now
        c.durationSec = 0
        c.updatedAtMs = now
      }
    }
    if (entries.length > 220) {
      const sorted = entries.sort((a, b) => b.startedAtMs - a.startedAtMs)
      for (const stale of sorted.slice(200)) {
        delete campusCallsStore[stale.id]
      }
    }
  }

  app.get('/api/campus/call/state', (req, res) => {
    res.setHeader('Content-Type', 'application/json')
    res.setHeader('Cache-Control', 'no-store')
    const now = Date.now()
    cleanupStaleCampusCalls(now)
    const actorId = typeof req.query.actorId === 'string' ? req.query.actorId.trim() : ''
    const callId = typeof req.query.callId === 'string' ? req.query.callId.trim() : ''

    if (callId && campusCallsStore[callId]) {
      res.json({ ok: true, call: campusCallsStore[callId], calls: [campusCallsStore[callId]] })
      return
    }

    const calls = Object.values(campusCallsStore)
      .filter((c) => !actorId || c.callerId === actorId || c.calleeId === actorId)
      .sort((a, b) => b.startedAtMs - a.startedAtMs)
      .slice(0, 80)

    res.json({ ok: true, calls })
  })

  app.post('/api/campus/call/action', (req, res) => {
    res.setHeader('Content-Type', 'application/json')
    try {
      const now = Date.now()
      cleanupStaleCampusCalls(now)
      const {
        action,
        callId,
        call,
        actorId,
        answerSdp,
        candidate,
        candidateSide,
        durationSec,
      } = req.body ?? {}

      const id = String(callId || call?.id || '').trim().slice(0, 128)
      if (!id) {
        res.status(400).json({ error: 'callId is required' })
        return
      }

      if (action === 'initiate' && call && typeof call === 'object') {
        const record: ServerCampusCall = {
          id,
          campusId: 'ics-academy',
          roomId: String(call.roomId || '').slice(0, 160),
          callType: call.callType === 'video' ? 'video' : 'voice',
          callerId: String(call.callerId || actorId || '').slice(0, 64),
          callerName: String(call.callerName || 'Member').slice(0, 120),
          callerRole:
            call.callerRole === 'principal' || call.callerRole === 'usthad'
              ? call.callerRole
              : 'student',
          callerSubtitle: call.callerSubtitle ? String(call.callerSubtitle).slice(0, 120) : undefined,
          calleeId: String(call.calleeId || '').slice(0, 64),
          calleeName: String(call.calleeName || 'Member').slice(0, 120),
          calleeRole:
            call.calleeRole === 'principal' || call.calleeRole === 'usthad'
              ? call.calleeRole
              : 'student',
          calleeSubtitle: call.calleeSubtitle ? String(call.calleeSubtitle).slice(0, 120) : undefined,
          status: 'ringing',
          offerSdp: String(call.offerSdp || '').slice(0, 24000),
          callerCandidates: Array.isArray(call.callerCandidates)
            ? call.callerCandidates.map(String).slice(0, 60)
            : [],
          calleeCandidates: [],
          startedAtMs: Number(call.startedAtMs) || now,
          updatedAtMs: now,
        }
        campusCallsStore[id] = record
        dispatchWebPushForIncomingCall(record)
        res.json({ ok: true, call: record })
        return
      }

      const existing = campusCallsStore[id]
      if (!existing) {
        res.json({ ok: true, call: null })
        return
      }

      const isTerminal =
        existing.status === 'declined' ||
        existing.status === 'missed' ||
        existing.status === 'ended' ||
        existing.status === 'busy'

      if (!isTerminal) {
        if (action === 'answer') {
          existing.status = 'accepted'
          if (typeof answerSdp === 'string' && answerSdp.length > 0) {
            existing.answerSdp = answerSdp.slice(0, 24000)
          }
          existing.connectedAtMs = existing.connectedAtMs || now
          existing.updatedAtMs = now
        } else if (action === 'connected') {
          existing.status = 'connected'
          existing.connectedAtMs = existing.connectedAtMs || now
          existing.updatedAtMs = now
        } else if (action === 'add_ice' && typeof candidate === 'string' && candidate.length > 0) {
          const side =
            candidateSide === 'caller' || actorId === existing.callerId ? 'caller' : 'callee'
          if (side === 'caller') {
            if (!existing.callerCandidates.includes(candidate) && existing.callerCandidates.length < 60) {
              existing.callerCandidates.push(candidate)
            }
          } else if (
            !existing.calleeCandidates.includes(candidate) &&
            existing.calleeCandidates.length < 60
          ) {
            existing.calleeCandidates.push(candidate)
          }
          existing.updatedAtMs = now
        } else if (
          action === 'decline' ||
          action === 'missed' ||
          action === 'ended' ||
          action === 'end' ||
          action === 'busy'
        ) {
          existing.status =
            action === 'decline'
              ? 'declined'
              : action === 'end'
                ? 'ended'
                : (action as ServerCallStatus)
          existing.endedAtMs = now
          existing.durationSec =
            typeof durationSec === 'number'
              ? Math.max(0, Math.min(86400, Math.round(durationSec)))
              : existing.connectedAtMs
                ? Math.max(0, Math.round((now - existing.connectedAtMs) / 1000))
                : 0
          existing.updatedAtMs = now
        }
      }

      res.json({ ok: true, call: existing })
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Call action failed' })
    }
  })

}
