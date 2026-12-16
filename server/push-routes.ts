import type { Express } from 'express'
import fs from 'fs'
import path from 'path'
import * as webpush from 'web-push'
import { getApps, initializeApp, type App as FirebaseAdminApp } from 'firebase-admin/app'
import { getMessaging, type Messaging as FirebaseAdminMessaging } from 'firebase-admin/messaging'
import {
  applyCampusCors,
  checkRateLimit,
  extractBearerSession,
} from '../api/_shared-runtime.js'
import type { PushDispatchers, ServerCampusNotification, ServerCampusState } from './types'

export function registerPushRoutes(
  app: Express,
  campusState: ServerCampusState,
  __dirname: string,
): PushDispatchers {
  // Real-Time Background Web Push (VAPID) for Android PWA/Chrome & iPhone iOS 16.4+ Add to Home Screen
  interface StoredPushSubscription {
    endpoint: string
    keys: {
      p256dh: string
      auth: string
    }
    actorId: string
    actorRole: 'student' | 'usthad' | 'principal' | 'manager'
    actorName: string
    className: string
    assignedClasses: string[]
    platform: string
    updatedAtMs: number
  }

  const ALLOWED_PUSH_HOST_SUFFIXES = [
    'fcm.googleapis.com',
    'android.googleapis.com',
    'web.push.apple.com',
    '.push.apple.com',
    'updates.push.services.mozilla.com',
    '.push.services.mozilla.com',
    '.notify.windows.com',
    '.push.samsungosp.com',
  ]

  function isValidPushEndpointUrl(raw: string): boolean {
    if (typeof raw !== 'string' || raw.length < 16 || raw.length > 2048) return false
    try {
      const parsed = new URL(raw)
      if (parsed.protocol !== 'https:') return false
      const host = parsed.hostname.toLowerCase()
      if (
        !host ||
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

  function isValidBase64UrlKey(raw: unknown): raw is string {
    return (
      typeof raw === 'string' &&
      raw.length >= 16 &&
      raw.length <= 256 &&
      /^[A-Za-z0-9_-]+={0,2}$/.test(raw)
    )
  }

  function isValidPushActorId(raw: unknown): raw is string {
    return (
      typeof raw === 'string' &&
      raw.length >= 4 &&
      raw.length <= 64 &&
      /^(st[d]?|student|usthad|principal|manager)-[a-zA-Z0-9_-]+$/.test(raw)
    )
  }

  function isValidFcmToken(raw: unknown): raw is string {
    return (
      typeof raw === 'string' &&
      raw.length >= 32 &&
      raw.length <= 512 &&
      /^[A-Za-z0-9:_-]+$/.test(raw)
    )
  }

  function normalizePushClassLabel(raw?: string): string {
    if (!raw || typeof raw !== 'string') return ''
    return raw
      .replace(/^class\s+/i, '')
      .replace(/\s+/g, ' ')
      .trim()
      .toUpperCase()
  }

  const envVapidPublic = (process.env.VAPID_PUBLIC_KEY || '').trim()
  const envVapidPrivate = (process.env.VAPID_PRIVATE_KEY || '').trim()
  const rawVapidSubject = (process.env.VAPID_SUBJECT || '').trim()
  const envVapidSubject =
    rawVapidSubject.startsWith('mailto:') || rawVapidSubject.startsWith('https://')
      ? rawVapidSubject
      : 'mailto:admin@icsacademy.edu'

  let vapidPublicKey = ''
  let vapidReady = false
  let usingPersistentEnvVapid = false

  if (envVapidPublic && envVapidPrivate) {
    try {
      webpush.setVapidDetails(envVapidSubject, envVapidPublic, envVapidPrivate)
      vapidPublicKey = envVapidPublic
      vapidReady = true
      usingPersistentEnvVapid = true
    } catch {
      // Configured env keys are invalid or placeholders — fall back to generated keys below
    }
  }

  if (!vapidReady) {
    try {
      const generated = webpush.generateVAPIDKeys()
      webpush.setVapidDetails(envVapidSubject, generated.publicKey, generated.privateKey)
      vapidPublicKey = generated.publicKey
      vapidReady = true
    } catch (err) {
      console.error('Web Push VAPID initialization error:', err)
    }
  }

  const pushSubscriptionsByEndpoint = new Map<string, StoredPushSubscription>()

  // Native Android APK Real-Time Push via Firebase Cloud Messaging (FCM HTTP v1 + ADC)
  interface StoredFcmDevice {
    token: string
    actorId: string
    actorRole: 'student' | 'usthad' | 'principal' | 'manager'
    actorName: string
    className: string
    assignedClasses: string[]
    platform: string
    updatedAtMs: number
  }

  const rawEnvFcmProjectId = (process.env.FCM_PROJECT_ID || '').trim()
  const FCM_PROJECT_ID = /^[a-z][a-z0-9-]{4,29}$/.test(rawEnvFcmProjectId)
    ? rawEnvFcmProjectId
    : 'ics-academy-push'
  const FCM_TOKEN_CACHE_PATH = '/tmp/ics-academy-fcm-tokens.json'
  let fcmMessaging: FirebaseAdminMessaging | null = null

  try {
    const existingFcmApp = getApps().find((a) => a.name === 'fcm-push')
    const fcmApp: FirebaseAdminApp =
      existingFcmApp || initializeApp({ projectId: FCM_PROJECT_ID }, 'fcm-push')
    fcmMessaging = getMessaging(fcmApp)
  } catch (err) {
    console.error('Firebase Cloud Messaging (FCM) initialization error:', err)
  }

  const fcmDevicesByToken = new Map<string, StoredFcmDevice>()

  // Restore recently registered Android FCM tokens after container restart if available
  try {
    if (fs.existsSync(FCM_TOKEN_CACHE_PATH)) {
      const raw = fs.readFileSync(FCM_TOKEN_CACHE_PATH, 'utf8')
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item && isValidFcmToken(item.token) && isValidPushActorId(item.actorId)) {
            fcmDevicesByToken.set(item.token, {
              token: item.token,
              actorId: item.actorId,
              actorRole:
                item.actorRole === 'principal' ||
                item.actorRole === 'usthad' ||
                item.actorRole === 'manager'
                  ? item.actorRole
                  : 'student',
              actorName: typeof item.actorName === 'string' ? item.actorName.slice(0, 120) : 'Campus Member',
              className: typeof item.className === 'string' ? item.className.slice(0, 60) : '',
              assignedClasses: Array.isArray(item.assignedClasses)
                ? item.assignedClasses.filter((c: unknown): c is string => typeof c === 'string').slice(0, 20)
                : [],
              platform: typeof item.platform === 'string' ? item.platform.slice(0, 40) : 'android-apk',
              updatedAtMs: typeof item.updatedAtMs === 'number' ? item.updatedAtMs : Date.now(),
            })
          }
        }
      }
    }
  } catch {
    // Ignore corrupted cache
  }

  function persistFcmDevicesCache() {
    try {
      const list = Array.from(fcmDevicesByToken.values()).slice(0, 2000)
      fs.writeFileSync(FCM_TOKEN_CACHE_PATH, JSON.stringify(list), { mode: 0o600 })
    } catch {
      // Non-fatal
    }
  }

  function pruneOldFcmDevices() {
    if (fcmDevicesByToken.size <= 2000) return
    const sorted = Array.from(fcmDevicesByToken.entries()).sort(
      (a, b) => b[1].updatedAtMs - a[1].updatedAtMs,
    )
    for (const [token] of sorted.slice(1600)) {
      fcmDevicesByToken.delete(token)
    }
  }

  function pruneOldPushSubscriptions() {
    if (pushSubscriptionsByEndpoint.size <= 1500) return
    const sorted = Array.from(pushSubscriptionsByEndpoint.entries()).sort(
      (a, b) => b[1].updatedAtMs - a[1].updatedAtMs,
    )
    for (const [endpoint] of sorted.slice(1200)) {
      pushSubscriptionsByEndpoint.delete(endpoint)
    }
  }

  function isPushSubscriptionTargeted(
    sub: Pick<
      StoredPushSubscription,
      'actorId' | 'actorRole' | 'actorName' | 'className' | 'assignedClasses'
    >,
    notif: ServerCampusNotification,
  ): boolean {
    const myActorId = sub.actorId
    const myActorName = sub.actorName
    const isPrincipal = sub.actorRole === 'principal'
    const isManager = sub.actorRole === 'manager' || sub.actorId.startsWith('manager-')
    const isStaff = isPrincipal || isManager || sub.actorRole === 'usthad'

    // 1. Never push back to the sender
    if (notif.actorId && myActorId && notif.actorId === myActorId) {
      return false
    }
    if (
      !notif.actorId &&
      notif.actorName &&
      myActorName &&
      notif.actorName.trim().toLowerCase() === myActorName.trim().toLowerCase()
    ) {
      return false
    }

    // 2. Direct 1-on-1 Chat / Specific Recipient / Call Target
    if (notif.targetRecipientId) {
      return notif.targetRecipientId === myActorId
    }

    // 2b. Private Usthad Leave alerts: Strictly Principal & Institution Manager ONLY
    if (notif.targetPrincipalAndManagerOnly || notif.category === 'usthad-leave-private') {
      if (isPrincipal || isManager) return true
      if (Array.isArray(notif.targetRecipientIds) && notif.targetRecipientIds.length > 0) {
        return notif.targetRecipientIds.includes(myActorId)
      }
      return false
    }
    if (notif.category === 'student-leave-principal-only') {
      if (isPrincipal) return true
      if (Array.isArray(notif.targetRecipientIds) && notif.targetRecipientIds.length > 0) {
        return notif.targetRecipientIds.includes(myActorId)
      }
      return false
    }
    if (notif.category === 'student-leave-exec-only') {
      if (Array.isArray(notif.targetRecipientIds) && notif.targetRecipientIds.length > 0) {
        return notif.targetRecipientIds.includes(myActorId)
      }
      return isPrincipal
    }
    if (Array.isArray(notif.targetRecipientIds) && notif.targetRecipientIds.length > 0) {
      return notif.targetRecipientIds.includes(myActorId)
    }

    const normMyClass = normalizePushClassLabel(sub.className)
    const normAssigned = sub.assignedClasses.map(normalizePushClassLabel).filter(Boolean)
    const normTargetClass = normalizePushClassLabel(notif.targetClass)
    const normTargetClasses = Array.isArray(notif.targetClasses)
      ? notif.targetClasses.map(normalizePushClassLabel).filter(Boolean)
      : []

    // 3. Staff Room Group Targeting (Usthads & Principal only)
    if (notif.targetStaffOnly) {
      if (!isStaff) return false
      if (notif.type === 'leave' && normTargetClass && normTargetClass !== 'ALL' && !isPrincipal) {
        return normAssigned.includes(normTargetClass)
      }
      return true
    }

    // 4. Batch Group Chat Targeting
    if (notif.type === 'chat') {
      if (normTargetClass && normTargetClass !== 'ALL') {
        if (!isStaff) {
          return normMyClass === normTargetClass
        }
        return normMyClass === normTargetClass || normAssigned.includes(normTargetClass)
      }
      return false
    }

    // 5. Student / Class Leader targeting
    if (!isStaff) {
      if (notif.targetStudentId && notif.targetStudentId !== myActorId) {
        return false
      }
      if (notif.type === 'attendance' || notif.type === 'leave') {
        return Boolean(notif.targetStudentId && notif.targetStudentId === myActorId)
      }
      if (normTargetClasses.length > 0 && !normTargetClasses.includes('ALL')) {
        if (normMyClass && !normTargetClasses.includes(normMyClass)) {
          return false
        }
      }
      if (normTargetClass && normTargetClass !== 'ALL') {
        if (normMyClass && normTargetClass !== normMyClass) {
          return false
        }
      }
      return true
    }

    // 6. Usthad (non-Principal) targeting
    if (!isPrincipal) {
      if (normTargetClasses.length > 0 && !normTargetClasses.includes('ALL')) {
        const matchesAny =
          (normMyClass && normTargetClasses.includes(normMyClass)) ||
          normAssigned.some((c) => normTargetClasses.includes(c))
        if (!matchesAny) return false
      }
      if (normTargetClass && normTargetClass !== 'ALL') {
        if (notif.type === 'leave') {
          if (!normAssigned.includes(normTargetClass)) return false
        } else {
          const matchesSingle =
            normMyClass === normTargetClass || normAssigned.includes(normTargetClass)
          if (!matchesSingle) return false
        }
      }
    }

    return true
  }

  async function sendWebPushToSubscription(
    sub: StoredPushSubscription,
    payloadObj: {
      title: string
      body: string
      href: string
      hrefYes?: string
      hrefNo?: string
      tag: string
      notificationId: string
      type: string
      alarmKind?: string
      classLabel?: string
      periodLabel?: string
      subject?: string
      timeRange?: string
      durationSeconds?: number
      requireInteraction?: boolean
      createdAtMs?: number
    },
    urgency: 'normal' | 'high' = 'normal',
  ): Promise<boolean> {
    if (!vapidReady) return false
    try {
      await webpush.sendNotification(
        {
          endpoint: sub.endpoint,
          keys: sub.keys,
        },
        JSON.stringify(payloadObj),
        {
          TTL: urgency === 'high' ? 60 : 60 * 60 * 6,
          urgency,
        },
      )
      return true
    } catch (err: unknown) {
      const statusCode = (err as { statusCode?: number })?.statusCode
      if (statusCode === 404 || statusCode === 410) {
        pushSubscriptionsByEndpoint.delete(sub.endpoint)
      }
      return false
    }
  }

  function cleanNotificationTitle(raw: unknown): string {
    const cleaned = String(raw || '')
      .replace(/^New\s+Message\s+from\s+/i, '')
      .trim()
    return (cleaned || 'ICS Academy').slice(0, 140)
  }

  function extractRoomIdFromHref(href: string): string {
    const match = String(href || '').match(/[?&]room=([a-zA-Z0-9_%-]{3,160})/)
    if (!match) return ''
    try {
      return decodeURIComponent(match[1]).slice(0, 120)
    } catch {
      return match[1].slice(0, 120)
    }
  }

  function sanitizeShortAvatarUrl(raw: unknown): string {
    const clean = typeof raw === 'string' ? raw.trim() : ''
    if (
      clean &&
      clean.length <= 240 &&
      (clean.startsWith('/images/') || clean.startsWith('/icons/') || clean.startsWith('https://'))
    ) {
      return clean
    }
    return ''
  }

  async function sendFcmMulticast(
    tokens: string[],
    payloadObj: {
      title: string
      body: string
      href: string
      hrefYes?: string
      hrefNo?: string
      tag: string
      notificationId: string
      type: string
      alarmKind?: string
      classLabel?: string
      periodLabel?: string
      subject?: string
      timeRange?: string
      durationSeconds?: number
      senderId?: string
      senderName?: string
      senderAvatarUrl?: string
      roomId?: string
      createdAtMs?: number
    },
    urgency: 'normal' | 'high' = 'high',
  ): Promise<void> {
    if (!fcmMessaging || tokens.length === 0) return
    const uniqueTokens = Array.from(new Set(tokens))
    let prunedAny = false
    for (let i = 0; i < uniqueTokens.length; i += 500) {
      const batch = uniqueTokens.slice(i, i + 500)
      try {
        const response = await fcmMessaging.sendEachForMulticast({
          tokens: batch,
          data: {
            title: cleanNotificationTitle(payloadObj.title),
            body: payloadObj.body,
            href: payloadObj.href,
            hrefYes: payloadObj.hrefYes || payloadObj.href,
            hrefNo: payloadObj.hrefNo || '',
            tag: payloadObj.tag,
            notificationId: payloadObj.notificationId,
            type: payloadObj.type,
            alarmKind: payloadObj.alarmKind || '',
            classLabel: payloadObj.classLabel || '',
            periodLabel: payloadObj.periodLabel || '',
            subject: payloadObj.subject || '',
            timeRange: payloadObj.timeRange || '',
            durationSeconds: String(payloadObj.durationSeconds || 30),
            senderId: payloadObj.senderId || '',
            senderName: payloadObj.senderName || '',
            senderAvatarUrl: sanitizeShortAvatarUrl(payloadObj.senderAvatarUrl),
            roomId: payloadObj.roomId || extractRoomIdFromHref(payloadObj.href),
            createdAtMs: String(
              typeof payloadObj.createdAtMs === 'number' &&
                Number.isFinite(payloadObj.createdAtMs) &&
                payloadObj.createdAtMs > 0
                ? Math.floor(payloadObj.createdAtMs)
                : Date.now(),
            ),
          },
          android: {
            priority: 'high',
            ttl: urgency === 'high' ? 60 * 1000 : 6 * 60 * 60 * 1000,
          },
        })
        if (response.failureCount > 0) {
          response.responses.forEach((resp, idx) => {
            if (!resp.success) {
              const code = resp.error?.code || ''
              if (
                code === 'messaging/registration-token-not-registered' ||
                code === 'messaging/invalid-registration-token'
              ) {
                fcmDevicesByToken.delete(batch[idx])
                prunedAny = true
              }
            }
          })
        }
      } catch (err) {
        console.error('FCM multicast send error:', err instanceof Error ? err.message : err)
      }
    }
    if (prunedAny) {
      persistFcmDevicesCache()
    }
  }

  function dispatchWebPushForNotification(notif: ServerCampusNotification) {
    const hasWebSubs = vapidReady && pushSubscriptionsByEndpoint.size > 0
    const hasFcmDevices = Boolean(fcmMessaging) && fcmDevicesByToken.size > 0
    if (!hasWebSubs && !hasFcmDevices) return

    const hrefVal = notif.href || '#notices'
    const safeAvatarUrl = sanitizeShortAvatarUrl(
      (notif as ServerCampusNotification & { actorAvatarUrl?: string }).actorAvatarUrl,
    )
    const payload = {
      title: cleanNotificationTitle(notif.title),
      body: String(notif.message || 'Open ICS Academy to view details.').slice(0, 320),
      href: hrefVal,
      tag: `ics-notif-${notif.type || 'notice'}-${notif.id}`,
      notificationId: notif.id,
      type: notif.type || 'notice',
      senderId: notif.actorId || '',
      senderName: notif.actorName || '',
      senderAvatarUrl: safeAvatarUrl,
      icon: safeAvatarUrl || '/icons/icon-192.png',
      roomId: extractRoomIdFromHref(hrefVal),
      requireInteraction: false,
      createdAtMs:
        Number.isFinite(Number(notif.createdAtMs)) && Number(notif.createdAtMs) > 0
          ? Math.floor(Number(notif.createdAtMs))
          : Date.now(),
    }
    const urgency: 'normal' | 'high' =
      notif.type === 'chat' || notif.type === 'leave' || notif.type === 'attendance'
        ? 'high'
        : 'normal'

    if (hasWebSubs) {
      for (const sub of pushSubscriptionsByEndpoint.values()) {
        if (isPushSubscriptionTargeted(sub, notif)) {
          void sendWebPushToSubscription(sub, payload, urgency)
        }
      }
    }

    if (hasFcmDevices) {
      const targetTokens: string[] = []
      for (const dev of fcmDevicesByToken.values()) {
        if (isPushSubscriptionTargeted(dev, notif)) {
          targetTokens.push(dev.token)
        }
      }
      if (targetTokens.length > 0) {
        void sendFcmMulticast(targetTokens, payload, urgency)
      }
    }
  }

  function dispatchWebPushForIncomingCall(record: {
    id: string
    callType: 'voice' | 'video'
    callerId: string
    callerName: string
    calleeId: string
  }) {
    if (!record.calleeId) return
    const hasWebSubs = vapidReady && pushSubscriptionsByEndpoint.size > 0
    const hasFcmDevices = Boolean(fcmMessaging) && fcmDevicesByToken.size > 0
    if (!hasWebSubs && !hasFcmDevices) return

    const callLabel = record.callType === 'video' ? 'Incoming Video Call' : 'Incoming Voice Call'
    const payload = {
      title: `${callLabel} — ${record.callerName}`,
      body: 'Tap to open ICS Academy and answer.',
      href: '#campus-chat',
      tag: `ics-call-${record.id}`,
      notificationId: `call_${record.id}`,
      type: 'call',
      requireInteraction: true,
      createdAtMs: Date.now(),
    }

    if (hasWebSubs) {
      for (const sub of pushSubscriptionsByEndpoint.values()) {
        if (sub.actorId === record.calleeId && sub.actorId !== record.callerId) {
          void sendWebPushToSubscription(sub, payload, 'high')
        }
      }
    }

    if (hasFcmDevices) {
      const targetTokens: string[] = []
      for (const dev of fcmDevicesByToken.values()) {
        if (dev.actorId === record.calleeId && dev.actorId !== record.callerId) {
          targetTokens.push(dev.token)
        }
      }
      if (targetTokens.length > 0) {
        void sendFcmMulticast(targetTokens, payload, 'high')
      }
    }
  }

  app.use('/api/push', (req, res, next) => {
    const originAllowed = applyCampusCors(req, res, {
      methods: 'GET, POST, OPTIONS',
      headers: 'Content-Type, Authorization',
    })
    if (req.method === 'OPTIONS') {
      res.status(204).end()
      return
    }
    if (!originAllowed) {
      res.status(403).json({ ok: false, error: 'Origin not allowed.' })
      return
    }
    next()
  })

  function sanitizeFcmActorTopic(actorId?: string): string {
    if (!actorId || !isValidPushActorId(actorId)) return ''
    return `ics_actor_${actorId.trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64)}`
  }

  function sanitizeFcmClassTopic(rawClass?: string): string {
    const norm = normalizePushClassLabel(rawClass)
    if (!norm || norm === 'ALL') return ''
    const slug = norm.replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '')
    return slug ? `ics_class_${slug}` : ''
  }

  function buildServerFcmTargets(notif: Partial<ServerCampusNotification>): Array<{ topic: string } | { condition: string }> {
    const senderTopic = sanitizeFcmActorTopic(notif.actorId)
    const excludeSender = (expr: string) =>
      senderTopic ? `${expr} && !('${senderTopic}' in topics)` : expr

    if (notif.targetRecipientId) {
      if (notif.actorId && notif.targetRecipientId === notif.actorId) return []
      const t = sanitizeFcmActorTopic(notif.targetRecipientId)
      return t ? [{ topic: t }] : []
    }
    if (
      notif.targetPrincipalAndManagerOnly ||
      notif.category === 'usthad-leave-private' ||
      notif.category === 'student-leave-principal-only' ||
      notif.category === 'student-leave-exec-only' ||
      (Array.isArray(notif.targetRecipientIds) && notif.targetRecipientIds.length > 0)
    ) {
      const rawIds =
        Array.isArray(notif.targetRecipientIds) && notif.targetRecipientIds.length > 0
          ? notif.targetRecipientIds
          : notif.category === 'student-leave-principal-only' ||
              notif.category === 'student-leave-exec-only'
            ? ['principal-01', 'usthad-07']
            : ['principal-01', 'usthad-07', 'manager-naeem-saqafi']
      const uniqueTopics = Array.from(
        new Set(
          rawIds
            .filter((rid) => typeof rid === 'string' && rid.trim() && rid.trim() !== notif.actorId)
            .map((rid) => sanitizeFcmActorTopic(rid))
            .filter(Boolean),
        ),
      )
      return uniqueTopics.map((topic) =>
        senderTopic ? { condition: excludeSender(`'${topic}' in topics`) } : { topic },
      )
    }
    if (notif.targetStudentId) {
      if (notif.actorId && notif.targetStudentId === notif.actorId) return []
      const t = sanitizeFcmActorTopic(notif.targetStudentId)
      return t ? [{ topic: t }] : []
    }
    if (notif.targetStaffOnly) {
      return senderTopic
        ? [{ condition: excludeSender("'ics_staff' in topics") }]
        : [{ topic: 'ics_staff' }]
    }
    const classTopics = Array.isArray(notif.targetClasses)
      ? Array.from(new Set(notif.targetClasses.map((c) => sanitizeFcmClassTopic(c)).filter(Boolean)))
      : []
    if (
      classTopics.length > 0 &&
      !notif.targetClasses?.some((c) => normalizePushClassLabel(c) === 'ALL')
    ) {
      const out: Array<{ topic: string } | { condition: string }> = []
      for (let i = 0; i < classTopics.length; i += 4) {
        const chunk = classTopics.slice(i, i + 4)
        const orExpr = chunk.map((t) => `'${t}' in topics`).join(' || ')
        out.push({ condition: excludeSender(chunk.length > 1 ? `(${orExpr})` : orExpr) })
      }
      return out
    }
    const singleClass = sanitizeFcmClassTopic(notif.targetClass)
    if (singleClass) {
      return senderTopic
        ? [{ condition: excludeSender(`'${singleClass}' in topics`) }]
        : [{ topic: singleClass }]
    }
    if (notif.type === 'chat') return []
    return senderTopic
      ? [{ condition: excludeSender("'ics_all' in topics") }]
      : [{ topic: 'ics_all' }]
  }

  async function sendFcmTopicTargets(
    targets: Array<{ topic: string } | { condition: string }>,
    payload: {
      title: string
      body: string
      href: string
      tag: string
      notificationId: string
      type: string
      senderId?: string
      senderName?: string
      senderAvatarUrl?: string
      roomId?: string
      createdAtMs?: number
    },
    ttlMs: number,
  ): Promise<{ sent: number; failed: number }> {
    if (!fcmMessaging || targets.length === 0) return { sent: 0, failed: 0 }
    const results = await Promise.allSettled(
      targets.map((target) =>
        fcmMessaging!.send({
          ...target,
          data: {
            title: cleanNotificationTitle(payload.title),
            body: payload.body,
            href: payload.href,
            tag: payload.tag,
            notificationId: payload.notificationId,
            type: payload.type,
            senderId: payload.senderId || '',
            senderName: payload.senderName || '',
            senderAvatarUrl: sanitizeShortAvatarUrl(payload.senderAvatarUrl),
            roomId: payload.roomId || extractRoomIdFromHref(payload.href),
            createdAtMs: String(
              typeof payload.createdAtMs === 'number' &&
                Number.isFinite(payload.createdAtMs) &&
                payload.createdAtMs > 0
                ? Math.floor(payload.createdAtMs)
                : Date.now(),
            ),
          },
          android: {
            priority: 'high',
            ttl: ttlMs,
          },
        }),
      ),
    )
    const sent = results.filter((r) => r.status === 'fulfilled').length
    return { sent, failed: results.length - sent }
  }

  app.get('/api/push/dispatch', (_req, res) => {
    res.setHeader('Content-Type', 'application/json')
    res.setHeader('Cache-Control', 'no-store')
    res.json({
      ok: true,
      configured: Boolean(fcmMessaging),
      projectId: FCM_PROJECT_ID,
      mode: 'fcm-topics-v1-adc',
    })
  })

  app.post('/api/push/dispatch', async (req, res) => {
    res.setHeader('Content-Type', 'application/json')
    const rate = checkRateLimit(req, 'push-dispatch', 90, 60_000)
    if (!rate.allowed) {
      res.status(429).json({ ok: false, error: 'Rate limit exceeded for push dispatch.' })
      return
    }
    const authHeader = typeof req.headers?.authorization === 'string' ? req.headers.authorization : ''
    const _verifiedSession = authHeader.startsWith('Bearer ') ? extractBearerSession(req) : null
    void _verifiedSession
    if (!fcmMessaging) {
      res.status(200).json({ ok: false, configured: false })
      return
    }
    try {
      const body = req.body ?? {}
      if (body.call && typeof body.call === 'object') {
        const call = body.call
        const calleeTopic = sanitizeFcmActorTopic(call.calleeId)
        if (!calleeTopic || (call.callerId && call.callerId === call.calleeId)) {
          res.json({ ok: true, sent: 0 })
          return
        }
        const callLabel = call.callType === 'video' ? 'Incoming Video Call' : 'Incoming Voice Call'
        const callerName = String(call.callerName || 'ICS Academy').slice(0, 80)
        const result = await sendFcmTopicTargets(
          [{ topic: calleeTopic }],
          {
            title: `${callLabel} — ${callerName}`.slice(0, 140),
            body: 'Tap to open ICS Academy and answer.',
            href: '#campus-chat',
            tag: `ics-call-${String(call.id || Date.now()).slice(0, 48)}`,
            notificationId: `call_${String(call.id || Date.now()).slice(0, 48)}`,
            type: 'call',
            senderId: typeof call.callerId === 'string' ? call.callerId.slice(0, 64) : '',
            senderName: callerName,
          },
          60 * 1000,
        )
        res.json({ ok: result.sent > 0, ...result })
        return
      }
      if (body.notification && typeof body.notification === 'object') {
        const n = body.notification
        const targets = buildServerFcmTargets(n)
        if (targets.length === 0) {
          res.json({ ok: true, sent: 0 })
          return
        }
        const safeType = typeof n.type === 'string' ? n.type.slice(0, 32) : 'notice'
        const safeHref =
          typeof n.href === 'string' && n.href.startsWith('#') ? n.href.slice(0, 180) : '#notices'
        const result = await sendFcmTopicTargets(
          targets,
          {
            title: cleanNotificationTitle(n.title),
            body: String(n.message || 'Open ICS Academy to view details.').trim().slice(0, 320),
            href: safeHref,
            tag: `ics-notif-${safeType}-${String(n.id || Date.now()).slice(0, 48)}`,
            notificationId: String(n.id || `notif_${Date.now()}`).slice(0, 64),
            type: safeType,
            senderId: typeof n.actorId === 'string' ? n.actorId.slice(0, 64) : '',
            senderName: typeof n.actorName === 'string' ? n.actorName.trim().slice(0, 80) : '',
            senderAvatarUrl: sanitizeShortAvatarUrl(n.actorAvatarUrl),
            roomId: extractRoomIdFromHref(safeHref),
            createdAtMs:
              Number.isFinite(Number(n.createdAtMs)) && Number(n.createdAtMs) > 0
                ? Math.floor(Number(n.createdAtMs))
                : Date.now(),
          },
          safeType === 'chat' || safeType === 'leave' || safeType === 'attendance'
            ? 30 * 60 * 1000
            : 6 * 60 * 60 * 1000,
        )
        res.json({ ok: result.sent > 0, ...result })
        return
      }
      res.status(400).json({ error: 'notification or call payload is required.' })
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Push dispatch failed',
      })
    }
  })

  app.get('/api/push/vapid-public-key', (_req, res) => {
    res.setHeader('Content-Type', 'application/json')
    res.setHeader('Cache-Control', 'no-store')
    res.json({
      ok: vapidReady,
      publicKey: vapidPublicKey,
      persistentEnvConfigured: usingPersistentEnvVapid,
    })
  })

  app.post('/api/push/subscribe', (req, res) => {
    res.setHeader('Content-Type', 'application/json')
    try {
      const {
        subscription,
        actorId,
        actorRole,
        actorName,
        className,
        assignedClasses,
        platform,
      } = req.body ?? {}

      if (!subscription || typeof subscription !== 'object') {
        res.status(400).json({ error: 'Valid push subscription is required.' })
        return
      }
      const endpoint = typeof subscription.endpoint === 'string' ? subscription.endpoint.trim() : ''
      const p256dh = subscription.keys?.p256dh
      const authKey = subscription.keys?.auth

      if (!isValidPushEndpointUrl(endpoint) || !isValidBase64UrlKey(p256dh) || !isValidBase64UrlKey(authKey)) {
        res.status(400).json({ error: 'Invalid push subscription endpoint or keys.' })
        return
      }

      if (!isValidPushActorId(actorId)) {
        res.status(400).json({ error: 'Valid portal actorId is required.' })
        return
      }

      const safeRole: 'student' | 'usthad' | 'principal' | 'manager' =
        actorRole === 'principal' || actorRole === 'usthad' || actorRole === 'manager'
          ? actorRole
          : 'student'
      const safeName =
        typeof actorName === 'string' && actorName.trim()
          ? actorName.trim().slice(0, 120)
          : 'Campus Member'
      const safeClass =
        typeof className === 'string' ? className.trim().slice(0, 60) : ''
      const safeAssigned = Array.isArray(assignedClasses)
        ? assignedClasses
            .filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
            .map((c) => c.trim().slice(0, 60))
            .slice(0, 20)
        : []
      const safePlatform =
        typeof platform === 'string' ? platform.trim().slice(0, 40) : 'web'

      pushSubscriptionsByEndpoint.set(endpoint, {
        endpoint,
        keys: { p256dh, auth: authKey },
        actorId,
        actorRole: safeRole,
        actorName: safeName,
        className: safeClass,
        assignedClasses: safeAssigned,
        platform: safePlatform,
        updatedAtMs: Date.now(),
      })
      pruneOldPushSubscriptions()

      res.json({
        ok: true,
        actorId,
        actorRole: safeRole,
        activeDevicesForActor: Array.from(pushSubscriptionsByEndpoint.values()).filter(
          (s) => s.actorId === actorId,
        ).length,
      })
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to register push subscription.',
      })
    }
  })

  app.post('/api/push/unsubscribe', (req, res) => {
    res.setHeader('Content-Type', 'application/json')
    const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint.trim() : ''
    if (endpoint && isValidPushEndpointUrl(endpoint)) {
      pushSubscriptionsByEndpoint.delete(endpoint)
    }
    res.json({ ok: true })
  })

  // Native Android APK FCM Token Registration & Status
  app.get('/api/push/fcm/status', (_req, res) => {
    res.setHeader('Content-Type', 'application/json')
    res.setHeader('Cache-Control', 'no-store')
    res.json({
      ok: Boolean(fcmMessaging),
      projectId: FCM_PROJECT_ID,
      registeredDevices: fcmDevicesByToken.size,
    })
  })

  app.post('/api/push/fcm/register', (req, res) => {
    res.setHeader('Content-Type', 'application/json')
    try {
      const { token, actorId, actorRole, actorName, className, assignedClasses, platform } =
        req.body ?? {}

      const cleanToken = typeof token === 'string' ? token.trim() : ''
      if (!isValidFcmToken(cleanToken)) {
        res.status(400).json({ error: 'Valid FCM device token is required.' })
        return
      }
      if (!isValidPushActorId(actorId)) {
        res.status(400).json({ error: 'Valid portal actorId is required.' })
        return
      }

      const safeRole: 'student' | 'usthad' | 'principal' | 'manager' =
        actorRole === 'principal' || actorRole === 'usthad' || actorRole === 'manager'
          ? actorRole
          : 'student'
      const safeName =
        typeof actorName === 'string' && actorName.trim()
          ? actorName.trim().slice(0, 120)
          : 'Campus Member'
      const safeClass = typeof className === 'string' ? className.trim().slice(0, 60) : ''
      const safeAssigned = Array.isArray(assignedClasses)
        ? assignedClasses
            .filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
            .map((c) => c.trim().slice(0, 60))
            .slice(0, 20)
        : []
      const safePlatform =
        typeof platform === 'string' ? platform.trim().slice(0, 40) : 'android-apk'

      fcmDevicesByToken.set(cleanToken, {
        token: cleanToken,
        actorId,
        actorRole: safeRole,
        actorName: safeName,
        className: safeClass,
        assignedClasses: safeAssigned,
        platform: safePlatform,
        updatedAtMs: Date.now(),
      })
      pruneOldFcmDevices()
      persistFcmDevicesCache()

      res.json({
        ok: true,
        actorId,
        actorRole: safeRole,
        activeAndroidDevicesForActor: Array.from(fcmDevicesByToken.values()).filter(
          (d) => d.actorId === actorId,
        ).length,
      })
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to register FCM device.',
      })
    }
  })

  app.post('/api/push/fcm/unregister', (req, res) => {
    res.setHeader('Content-Type', 'application/json')
    const cleanToken = typeof req.body?.token === 'string' ? req.body.token.trim() : ''
    if (cleanToken && isValidFcmToken(cleanToken)) {
      if (fcmDevicesByToken.delete(cleanToken)) {
        persistFcmDevicesCache()
      }
    }
    res.json({ ok: true })
  })

  app.post('/api/push/test', async (req, res) => {
    res.setHeader('Content-Type', 'application/json')
    try {
      const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint.trim() : ''
      if (!endpoint || !isValidPushEndpointUrl(endpoint)) {
        res.status(400).json({ error: 'Valid push endpoint is required.' })
        return
      }
      const sub = pushSubscriptionsByEndpoint.get(endpoint)
      if (!sub) {
        res.status(404).json({ error: 'Device subscription not found. Please enable notifications first.' })
        return
      }
      const delivered = await sendWebPushToSubscription(
        sub,
        {
          title: 'ICS Academy — Notifications Active',
          body: `Real-time alerts are active for ${sub.actorName}${sub.className ? ` (${sub.className})` : ''}.`,
          href: '#notices',
          tag: `ics-test-${Date.now()}`,
          notificationId: `test_${Date.now()}`,
          type: 'test',
          requireInteraction: false,
        },
        'high',
      )
      res.json({ ok: delivered })
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to send test push notification.',
      })
    }
  })

  // Server-side Usthad Class-Time Alarm Push Scheduler (IST exact period start time, skips Fridays & Official Holidays)
  interface ServerSyncedAlarmSlot {
    startMinutes: number
    timeRange: string
    classes: {
      className: string
      periodIndex: number
      periodLabel: string
      subject: string
      onlyForDateKey?: string
    }[]
  }
  interface ServerSyncedHolidayWindow {
    departureMs: number
    returnMs: number
    targetClasses: string[]
  }
  interface ServerSyncedAlarmSettings {
    classAlarmEnabled: boolean
    tenMinOrbitVoiceEnabled: boolean
    fivePmArabicCheckEnabled: boolean
    durationSeconds: 15 | 30 | 45
    onLeaveDateKey?: string
  }
  interface ServerSyncedUsthadSchedule {
    actorId: string
    actorName: string
    slots: ServerSyncedAlarmSlot[]
    holidays: ServerSyncedHolidayWindow[]
    settings: ServerSyncedAlarmSettings
    recordedTodayDateKey?: string
    recordedTodayKeys?: string[]
    updatedAtMs: number
  }

  const usthadAlarmSchedulesByActorId = new Map<string, ServerSyncedUsthadSchedule>()
  const firedServerAlarmKeys = new Set<string>()
  let lastServerAlarmDateKey = ''

  app.post('/api/push/sync-usthad-alarm-schedule', (req, res) => {
    res.setHeader('Content-Type', 'application/json')
    try {
      const {
        actorId,
        actorName,
        slots,
        holidays,
        settings,
        recordedTodayDateKey,
        recordedTodayKeys,
      } = req.body ?? {}
      if (!isValidPushActorId(actorId)) {
        res.status(400).json({ error: 'Valid Usthad actorId is required.' })
        return
      }
      const cleanSlots: ServerSyncedAlarmSlot[] = Array.isArray(slots)
        ? slots
            .filter(
              (s): s is ServerSyncedAlarmSlot =>
                Boolean(s) &&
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
              timeRange: typeof s.timeRange === 'string' ? s.timeRange.slice(0, 60) : '',
              classes: s.classes.slice(0, 6).map((c) => ({
                className: typeof c.className === 'string' ? c.className.trim().slice(0, 32) : '',
                periodIndex:
                  typeof c.periodIndex === 'number' && Number.isFinite(c.periodIndex)
                    ? Math.max(1, Math.min(16, Math.floor(c.periodIndex)))
                    : 1,
                periodLabel:
                  typeof c.periodLabel === 'string' ? c.periodLabel.trim().slice(0, 40) : 'Period',
                subject: typeof c.subject === 'string' ? c.subject.trim().slice(0, 120) : 'Class',
                ...(typeof c.onlyForDateKey === 'string' &&
                /^\d{4}-\d{2}-\d{2}$/.test(c.onlyForDateKey.trim())
                  ? { onlyForDateKey: c.onlyForDateKey.trim() }
                  : {}),
              })),
            }))
        : []

      const cleanHolidays: ServerSyncedHolidayWindow[] = Array.isArray(holidays)
        ? holidays
            .filter(
              (h): h is ServerSyncedHolidayWindow =>
                Boolean(h) &&
                typeof h.departureMs === 'number' &&
                typeof h.returnMs === 'number' &&
                h.returnMs >= h.departureMs,
            )
            .slice(0, 40)
            .map((h) => ({
              departureMs: h.departureMs,
              returnMs: h.returnMs,
              targetClasses: Array.isArray(h.targetClasses)
                ? h.targetClasses
                    .filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
                    .map((c) => c.trim().toUpperCase())
                    .slice(0, 20)
                : [],
            }))
        : []

      const rawSettings = settings && typeof settings === 'object' ? settings : {}
      const rawDur = Number(rawSettings.durationSeconds)
      const cleanSettings: ServerSyncedAlarmSettings = {
        classAlarmEnabled: rawSettings.classAlarmEnabled !== false,
        tenMinOrbitVoiceEnabled: rawSettings.tenMinOrbitVoiceEnabled !== false,
        fivePmArabicCheckEnabled: rawSettings.fivePmArabicCheckEnabled !== false,
        durationSeconds: rawDur === 15 || rawDur === 45 ? rawDur : 30,
        ...(typeof rawSettings.onLeaveDateKey === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(rawSettings.onLeaveDateKey.trim())
          ? { onLeaveDateKey: rawSettings.onLeaveDateKey.trim() }
          : {}),
      }

      const cleanRecordedDateKey =
        typeof recordedTodayDateKey === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(recordedTodayDateKey.trim())
          ? recordedTodayDateKey.trim()
          : undefined
      const cleanRecordedKeys = Array.isArray(recordedTodayKeys)
        ? Array.from(
            new Set(
              recordedTodayKeys
                .filter((k): k is string => typeof k === 'string' && k.trim().length > 0)
                .map((k) => k.trim().toUpperCase().slice(0, 64))
                .slice(0, 120),
            ),
          )
        : undefined

      usthadAlarmSchedulesByActorId.set(actorId, {
        actorId,
        actorName:
          typeof actorName === 'string' && actorName.trim()
            ? actorName.trim().slice(0, 120)
            : 'Usthad',
        slots: cleanSlots,
        holidays: cleanHolidays,
        settings: cleanSettings,
        ...(cleanRecordedDateKey
          ? { recordedTodayDateKey: cleanRecordedDateKey, recordedTodayKeys: cleanRecordedKeys || [] }
          : {}),
        updatedAtMs: Date.now(),
      })

      res.json({ ok: true, actorId, slotCount: cleanSlots.length })
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to sync Usthad alarm schedule.',
      })
    }
  })

  function getCurrentIstClockParts(): {
    dateKey: string
    weekday: string
    minuteOfDay: number
    nowMs: number
  } {
    const now = new Date()
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(now)
    const map: Record<string, string> = {}
    for (const p of parts) {
      map[p.type] = p.value
    }
    const hour = Number.parseInt(map.hour || '0', 10) % 24
    const minute = Number.parseInt(map.minute || '0', 10)
    return {
      dateKey: `${map.year}-${map.month}-${map.day}`,
      weekday: map.weekday || '',
      minuteOfDay: hour * 60 + minute,
      nowMs: now.getTime(),
    }
  }

  function dispatchServerAlarmEvent(
    schedule: ServerSyncedUsthadSchedule,
    eventData: {
      alarmKind: 'class-start' | 'ten-min-reminder' | 'five-pm-arabic'
      notifId: string
      title: string
      body: string
      href: string
      hrefYes?: string
      hrefNo?: string
      classLabel: string
      periodLabel: string
      subject: string
      timeRange: string
      durationSeconds: number
    },
  ) {
    const matchingWebSubs = Array.from(pushSubscriptionsByEndpoint.values()).filter(
      (sub) => sub.actorId === schedule.actorId,
    )
    for (const sub of matchingWebSubs) {
      void sendWebPushToSubscription(
        sub,
        {
          title: eventData.title,
          body: eventData.body,
          href: eventData.href,
          hrefYes: eventData.hrefYes || eventData.href,
          hrefNo: eventData.hrefNo || '',
          tag: eventData.notifId,
          notificationId: eventData.notifId,
          type: 'class-alarm',
          alarmKind: eventData.alarmKind,
          classLabel: eventData.classLabel,
          periodLabel: eventData.periodLabel,
          subject: eventData.subject,
          timeRange: eventData.timeRange,
          durationSeconds: eventData.durationSeconds,
          requireInteraction: true,
        },
        'high',
      )
    }

    const matchingFcmTokens = Array.from(fcmDevicesByToken.values())
      .filter((dev) => dev.actorId === schedule.actorId)
      .map((dev) => dev.token)
    if (matchingFcmTokens.length > 0) {
      void sendFcmMulticast(
        matchingFcmTokens,
        {
          title: eventData.title,
          body: eventData.body,
          href: eventData.href,
          hrefYes: eventData.hrefYes || eventData.href,
          hrefNo: eventData.hrefNo || '',
          tag: eventData.notifId,
          notificationId: eventData.notifId,
          type: 'class-alarm',
          alarmKind: eventData.alarmKind,
          classLabel: eventData.classLabel,
          periodLabel: eventData.periodLabel,
          subject: eventData.subject,
          timeRange: eventData.timeRange,
          durationSeconds: eventData.durationSeconds,
        },
        'high',
      )
    }
  }

  const buildServerRecordedPeriodKey = (className: string, periodIndex: number): string => {
    const normClass = String(className || '')
      .replace(/^class\s+/i, '')
      .replace(/\s+/g, ' ')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
    const pIdx = Math.max(1, Math.min(16, Math.floor(Number(periodIndex) || 1)))
    return `${normClass || 'CLASS'}__${pIdx}`
  }

  setInterval(() => {
    if (usthadAlarmSchedulesByActorId.size === 0) return
    const ist = getCurrentIstClockParts()
    if (ist.dateKey !== lastServerAlarmDateKey) {
      firedServerAlarmKeys.clear()
      lastServerAlarmDateKey = ist.dateKey
    }
    // Auto-skip Fridays
    if (ist.weekday === 'Fri') return

    // Gather all periods already recorded today (by ANY Usthad or Class Leader) in server state
    const serverRecordedTodaySet = new Set<string>()
    if (campusState.periodSubmissions && typeof campusState.periodSubmissions === 'object') {
      for (const rawSub of Object.values(campusState.periodSubmissions)) {
        if (!rawSub || typeof rawSub !== 'object') continue
        const sub = rawSub as { date?: unknown; className?: unknown; periodIndex?: unknown }
        if (sub.date === ist.dateKey && typeof sub.className === 'string') {
          serverRecordedTodaySet.add(
            buildServerRecordedPeriodKey(sub.className, Number(sub.periodIndex) || 1),
          )
        }
      }
    }

    for (const schedule of usthadAlarmSchedulesByActorId.values()) {
      if (schedule.settings?.onLeaveDateKey === ist.dateKey) continue

      const effectiveRecordedSet = new Set<string>(serverRecordedTodaySet)
      if (schedule.recordedTodayDateKey === ist.dateKey && Array.isArray(schedule.recordedTodayKeys)) {
        for (const rk of schedule.recordedTodayKeys) {
          if (typeof rk === 'string' && rk.trim()) {
            effectiveRecordedSet.add(rk.trim().toUpperCase())
          }
        }
      }
      const isPeriodMarked = (cls: { className: string; periodIndex: number }) =>
        effectiveRecordedSet.has(buildServerRecordedPeriodKey(cls.className, cls.periodIndex))

      const pendingDayClasses: (ServerSyncedAlarmSlot['classes'][number] & { timeRange: string })[] = []

      for (const slot of schedule.slots) {
        const activeClasses = slot.classes.filter((cls) => {
          if (cls.onlyForDateKey && cls.onlyForDateKey !== ist.dateKey) return false
          const normCls = cls.className.trim().toUpperCase()
          return !schedule.holidays.some(
            (h) =>
              ist.nowMs >= h.departureMs &&
              ist.nowMs <= h.returnMs &&
              (h.targetClasses.length === 0 ||
                h.targetClasses.includes('ALL') ||
                h.targetClasses.includes(normCls)),
          )
        })
        const unrecordedClasses = activeClasses.filter((cls) => !isPeriodMarked(cls))
        for (const c of unrecordedClasses) {
          pendingDayClasses.push({ ...c, timeRange: slot.timeRange })
        }

        // 1) Exact Class Start Alarm — skip completely if attendance already recorded by Usthad or Leader
        if (
          schedule.settings.classAlarmEnabled &&
          ist.minuteOfDay >= slot.startMinutes &&
          ist.minuteOfDay < slot.startMinutes + 3
        ) {
          const dedupKey = `${ist.dateKey}__${schedule.actorId}__${slot.startMinutes}`
          if (!firedServerAlarmKeys.has(dedupKey)) {
            firedServerAlarmKeys.add(dedupKey)
            if (unrecordedClasses.length > 0) {
              const primary = unrecordedClasses[0]
              const classLabel =
                unrecordedClasses.length > 1
                  ? unrecordedClasses.map((c) => c.className).join(' & ')
                  : primary.className
              const notifId = `class_alarm_${schedule.actorId}_${ist.dateKey}_${slot.startMinutes}`
              const href = `#usthad-attendance?class=${encodeURIComponent(primary.className)}&period=${primary.periodIndex}&action=mark&alarmPopup=1&alarmKind=class-start`
              const hrefNo = `#usthad-attendance?class=${encodeURIComponent(primary.className)}&period=${primary.periodIndex}&action=not_held`
              dispatchServerAlarmEvent(schedule, {
                alarmKind: 'class-start',
                notifId,
                title: `Class Time • ${classLabel} (${primary.periodLabel})`,
                body: `${primary.subject} • ${slot.timeRange}`,
                href,
                hrefYes: href,
                hrefNo,
                classLabel,
                periodLabel: primary.periodLabel,
                subject: primary.subject,
                timeRange: slot.timeRange,
                durationSeconds: schedule.settings.durationSeconds || 30,
              })
            }
          }
        }

        // 2) +10 Min Attendance Reminder / Arabic Orbit Voice — skip if attendance already recorded
        if (
          schedule.settings.tenMinOrbitVoiceEnabled &&
          ist.minuteOfDay >= slot.startMinutes + 10 &&
          ist.minuteOfDay < slot.startMinutes + 13
        ) {
          const dedupTenKey = `${ist.dateKey}__${schedule.actorId}__tenmin_${slot.startMinutes}`
          if (!firedServerAlarmKeys.has(dedupTenKey)) {
            firedServerAlarmKeys.add(dedupTenKey)
            if (unrecordedClasses.length > 0) {
              const primary = unrecordedClasses[0]
              const classLabel =
                unrecordedClasses.length > 1
                  ? unrecordedClasses.map((c) => c.className).join(' & ')
                  : primary.className
              const notifId = `tenmin_alarm_${schedule.actorId}_${ist.dateKey}_${slot.startMinutes}`
              const href = `#usthad-attendance?class=${encodeURIComponent(primary.className)}&period=${primary.periodIndex}&action=mark&alarmPopup=1&alarmKind=ten-min-reminder`
              const hrefNo = `#usthad-attendance?class=${encodeURIComponent(primary.className)}&period=${primary.periodIndex}&action=not_held`
              dispatchServerAlarmEvent(schedule, {
                alarmKind: 'ten-min-reminder',
                notifId,
                title: `تذكير الحضور • ${classLabel} (${primary.periodLabel})`,
                body: `هل سجّلت حضور الطلاب؟ • ${primary.subject} (${slot.timeRange})`,
                href,
                hrefYes: href,
                hrefNo,
                classLabel,
                periodLabel: primary.periodLabel,
                subject: primary.subject,
                timeRange: slot.timeRange,
                durationSeconds: 15,
              })
            }
          }
        }
      }

      // 3) 5:00 PM Daily Arabic Pending-Attendance Check — ONLY trigger when at least 1 period today was missed
      if (
        schedule.settings.fivePmArabicCheckEnabled &&
        ist.minuteOfDay >= 17 * 60 &&
        ist.minuteOfDay < 17 * 60 + 10 &&
        pendingDayClasses.length > 0
      ) {
        const dedupFivePmKey = `${ist.dateKey}__${schedule.actorId}__fivepm`
        if (!firedServerAlarmKeys.has(dedupFivePmKey)) {
          firedServerAlarmKeys.add(dedupFivePmKey)
          const primary = pendingDayClasses[0]
          const classLabel = Array.from(new Set(pendingDayClasses.map((c) => c.className))).join(' · ')
          const notifId = `fivepm_alarm_${schedule.actorId}_${ist.dateKey}`
          const hrefYes = `#usthad-attendance?class=${encodeURIComponent(primary.className)}&period=${primary.periodIndex}&action=mark&alarmPopup=1&alarmKind=five-pm-arabic`
          const hrefNo = `#usthad-attendance?class=${encodeURIComponent(primary.className)}&period=${primary.periodIndex}&action=not_held&alarmPopup=1&alarmKind=five-pm-arabic`
          dispatchServerAlarmEvent(schedule, {
            alarmKind: 'five-pm-arabic',
            notifId,
            title: 'هل أخذت الدرس اليوم؟',
            body: `${classLabel} — ${primary.subject} • اضغط نعم لتسجيل الحضور أو لا لتحديد (Not Held)`,
            href: hrefYes,
            hrefYes,
            hrefNo,
            classLabel,
            periodLabel: primary.periodLabel,
            subject: primary.subject,
            timeRange: '5:00 PM Daily Check',
            durationSeconds: 30,
          })
        }
      }
    }
  }, 15_000)


  return {
    dispatchWebPushForNotification,
    dispatchWebPushForIncomingCall,
  }
}
