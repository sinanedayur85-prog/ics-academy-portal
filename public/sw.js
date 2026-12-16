// ICS Academy Service Worker for Instant Black Launch, Offline Support & Real-Time Web Push (Android + iOS Home Screen PWA)
const CACHE_NAME = 'ics-academy-pwa-v44';
const RTDB_BASE_URL = 'https://ics-academy-push-default-rtdb.asia-southeast1.firebasedatabase.app';
const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/audio/orbit/manifest.json',
  '/images/ics-mark.svg',
  '/images/ics-mark-transparent.png',
  '/icons/icon-192.png',
  '/fonts/ElMessiri-Bold.ttf',
  '/fonts/Sora-Regular.ttf',
  '/fonts/Sora-Medium.ttf',
  '/fonts/Sora-SemiBold.ttf',
  '/fonts/Sora-Bold.ttf',
  '/fonts/Poppins-Regular.ttf',
  '/fonts/Poppins-SemiBold.ttf',
  '/fonts/Poppins-Bold.ttf',
];

function sanitizeRtdbKey(raw) {
  return String(raw || '').trim().replace(/[.$#[\]/]/g, '_').slice(0, 160);
}

function resolveEventTimestampMs(rawTs) {
  const nowMs = Date.now();
  const num = Number(rawTs);
  if (Number.isFinite(num) && num > 1500000000000) {
    return Math.min(Math.floor(num), nowMs);
  }
  return nowMs;
}

function formatCompactRelativeAge(eventMs, nowMs = Date.now()) {
  const diffMs = nowMs - eventMs;
  if (!Number.isFinite(diffMs) || diffMs < 60000) return '';
  const mins = Math.floor(diffMs / 60000);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  return `${days}d`;
}

async function ackChatDeliveryInRtdb(messageId, recipientId) {
  const cleanMsgId = sanitizeRtdbKey(messageId);
  const cleanRecipient = sanitizeRtdbKey(recipientId);
  if (!/^[a-zA-Z0-9_-]{4,128}$/.test(cleanMsgId)) return;
  if (!/^[a-zA-Z0-9_-]{4,64}$/.test(cleanRecipient)) return;
  try {
    const checkUrl = `${RTDB_BASE_URL}/campusChatMessages/${encodeURIComponent(cleanMsgId)}/createdAtMs.json`;
    let exists = false;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetch(checkUrl, { cache: 'no-store' });
        if (res.ok) {
          const text = (await res.text()).trim();
          if (text && text !== 'null') {
            exists = true;
            break;
          }
        }
      } catch {
        // Retry briefly
      }
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 700));
      }
    }
    if (!exists) return;
    const nowMs = Date.now();
    await Promise.allSettled([
      fetch(
        `${RTDB_BASE_URL}/campusChatMessages/${encodeURIComponent(cleanMsgId)}/deliveredToMap/${encodeURIComponent(cleanRecipient)}.json`,
        { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: 'true' },
      ),
      fetch(
        `${RTDB_BASE_URL}/campusChatMessages/${encodeURIComponent(cleanMsgId)}/deliveredAtMap/${encodeURIComponent(cleanRecipient)}.json`,
        { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: String(nowMs) },
      ),
    ]);
  } catch {
    // Non-fatal
  }
}

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return Promise.allSettled(
        PRECACHE_URLS.map((url) =>
          fetch(url, { cache: 'reload' }).then((res) => {
            if (res && res.ok) {
              return cache.put(url, res);
            }
          }),
        ),
      );
    }),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((cacheNames) => {
        return Promise.all(
          cacheNames
            .filter((name) => name !== CACHE_NAME)
            .map((name) => caches.delete(name)),
        );
      })
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  if (
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/@') ||
    url.pathname.startsWith('/src/') ||
    url.pathname.startsWith('/components/') ||
    url.pathname.startsWith('/lib/') ||
    url.pathname.startsWith('/app/') ||
    url.pathname.startsWith('/node_modules/') ||
    /\.(?:ts|tsx|jsx|mts|cts)$/i.test(url.pathname)
  ) {
    return;
  }

  // 1. Navigation requests ('/' or '/index.html')
  if (
    event.request.mode === 'navigate' ||
    url.pathname === '/' ||
    url.pathname === '/index.html'
  ) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cachedNav =
          (await cache.match('/index.html')) ||
          (await cache.match('/')) ||
          (await cache.match(event.request));

        const networkFetch = fetch(event.request, { cache: 'no-store' })
          .then((res) => {
            if (res && res.ok) {
              cache.put('/index.html', res.clone());
              cache.put('/', res.clone());
            }
            return res;
          })
          .catch(() => cachedNav);

        if (cachedNav) {
          event.waitUntil(networkFetch);
          return cachedNav;
        }

        return networkFetch;
      }),
    );
    return;
  }

  // 2. Hashed static bundles, fonts, audio & icons (/assets/*, /fonts/*, /audio/*, /icons/*, /images/*)
  if (
    url.pathname.startsWith('/assets/') ||
    url.pathname.startsWith('/fonts/') ||
    url.pathname.startsWith('/audio/') ||
    url.pathname.startsWith('/icons/') ||
    url.pathname.startsWith('/images/')
  ) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(event.request);
        const fetchPromise = fetch(event.request)
          .then((res) => {
            if (res && res.ok) {
              cache.put(event.request, res.clone());
            }
            return res;
          })
          .catch(() => cached);

        return cached || fetchPromise;
      }),
    );
    return;
  }

  // 3. Other GET requests (e.g. /version.json, /manifest.json): Network first with cache fallback
  event.respondWith(
    fetch(event.request, { cache: 'no-store' })
      .then((res) => {
        if (res && res.ok) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return res;
      })
      .catch(async () => {
        const cached = await caches.match(event.request);
        return cached || Response.error();
      }),
  );
});

// Real-Time Background Web Push Handler (Android Chrome/PWA + iPhone iOS 16.4+ Add to Home Screen)
self.addEventListener('push', (event) => {
  let payload = {
    title: 'ICS Academy',
    body: 'You have a new campus update.',
    href: '#notices',
    hrefYes: '',
    hrefNo: '',
    tag: 'ics-academy-push',
    notificationId: '',
    type: 'notice',
    alarmKind: '',
    classLabel: '',
    periodLabel: '',
    subject: '',
    timeRange: '',
    durationSeconds: 30,
    icon: '/icons/icon-192.png',
    messageId: '',
    recipientId: '',
    senderId: '',
    callId: '',
    callType: 'voice',
    callerName: '',
    callerSubtitle: '',
    roomId: '',
    requireInteraction: false,
    createdAtMs: Date.now(),
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed === 'object') {
        const parsedIcon =
          typeof parsed.icon === 'string' &&
          (parsed.icon.startsWith('/images/') ||
            parsed.icon.startsWith('/icons/') ||
            parsed.icon.startsWith('https://'))
            ? parsed.icon.trim()
            : '/icons/icon-192.png';
        payload = {
          title: typeof parsed.title === 'string' && parsed.title.trim()
            ? (parsed.title.replace(/^New\s+Message\s+from\s+/i, '').trim() || 'ICS Academy')
            : 'ICS Academy',
          body: typeof parsed.body === 'string' ? parsed.body.trim() : '',
          href: typeof parsed.href === 'string' && parsed.href.trim() ? parsed.href.trim() : '#notices',
          hrefYes: typeof parsed.hrefYes === 'string' ? parsed.hrefYes.trim() : '',
          hrefNo: typeof parsed.hrefNo === 'string' ? parsed.hrefNo.trim() : '',
          tag: typeof parsed.tag === 'string' && parsed.tag.trim() ? parsed.tag.trim() : 'ics-academy-push',
          notificationId: typeof parsed.notificationId === 'string' ? parsed.notificationId : '',
          type: typeof parsed.type === 'string' ? parsed.type : 'notice',
          alarmKind: typeof parsed.alarmKind === 'string' ? parsed.alarmKind.trim() : '',
          classLabel: typeof parsed.classLabel === 'string' ? parsed.classLabel.trim() : '',
          periodLabel: typeof parsed.periodLabel === 'string' ? parsed.periodLabel.trim() : '',
          subject: typeof parsed.subject === 'string' ? parsed.subject.trim() : '',
          timeRange: typeof parsed.timeRange === 'string' ? parsed.timeRange.trim() : '',
          durationSeconds:
            typeof parsed.durationSeconds === 'number' && Number.isFinite(parsed.durationSeconds)
              ? parsed.durationSeconds
              : 30,
          icon: parsedIcon,
          messageId: typeof parsed.messageId === 'string' ? parsed.messageId.trim() : '',
          recipientId: typeof parsed.recipientId === 'string' ? parsed.recipientId.trim() : '',
          senderId: typeof parsed.senderId === 'string' ? parsed.senderId.trim() : '',
          callId: typeof parsed.callId === 'string' ? parsed.callId.trim() : '',
          callType: parsed.callType === 'video' ? 'video' : 'voice',
          callerName: typeof parsed.callerName === 'string' ? parsed.callerName.trim() : '',
          callerSubtitle: typeof parsed.callerSubtitle === 'string' ? parsed.callerSubtitle.trim() : '',
          roomId: typeof parsed.roomId === 'string' ? parsed.roomId.trim() : '',
          requireInteraction: Boolean(parsed.requireInteraction),
          createdAtMs: resolveEventTimestampMs(parsed.createdAtMs),
        };
      }
    } catch {
      try {
        const text = event.data.text();
        if (text) payload.body = text;
      } catch {
        // Keep default payload
      }
    }
  }

  event.waitUntil(
    (async () => {
      // 1. Send real closed-app double-tick delivery ACK in parallel for 1-on-1 chat pushes
      const ackPromise =
        payload.type === 'chat' &&
        payload.messageId &&
        payload.recipientId &&
        payload.recipientId !== payload.senderId
          ? ackChatDeliveryInRtdb(payload.messageId, payload.recipientId)
          : Promise.resolve();

      // 2. Notify open PWA windows immediately (especially incoming calls -> instant full-screen ring!)
      const windowClients = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });

      let hasFocusedClient = false;
      for (const client of windowClients) {
        if (client.visibilityState === 'visible' && client.focused) {
          hasFocusedClient = true;
        }
        try {
          client.postMessage({
            type: 'ICS_PUSH_RECEIVED',
            notificationId: payload.notificationId,
            notifType: payload.type,
            href: payload.href,
          });
          if (payload.type === 'call' && payload.callId) {
            client.postMessage({
              type: 'ICS_INCOMING_CALL_PUSH',
              callId: payload.callId,
              callType: payload.callType,
              callerName: payload.callerName,
              callerSubtitle: payload.callerSubtitle,
              roomId: payload.roomId,
              href: payload.href,
            });
          }
          if (payload.type === 'class-alarm') {
            client.postMessage({
              type: 'ICS_CLASS_ALARM_PUSH',
              title: payload.title,
              body: payload.body,
              href: payload.href,
              hrefYes: payload.hrefYes,
              hrefNo: payload.hrefNo,
              alarmKind: payload.alarmKind || 'class-start',
              classLabel: payload.classLabel,
              periodLabel: payload.periodLabel,
              subject: payload.subject,
              timeRange: payload.timeRange,
              durationSeconds: payload.durationSeconds,
              notificationId: payload.notificationId,
            });
          }
        } catch {
          // Ignore postMessage failure
        }
      }

      // Apple iOS Safari strictly revokes a PushSubscription after 3 silent pushes if showNotification() is skipped.
      let isApplePushEndpoint = false;
      try {
        const currentSub = await self.registration.pushManager.getSubscription();
        isApplePushEndpoint = Boolean(
          currentSub &&
            typeof currentSub.endpoint === 'string' &&
            currentSub.endpoint.includes('.push.apple.com'),
        );
      } catch {
        isApplePushEndpoint = false;
      }

      // Notify open tabs immediately with structured payload so in-app green unread badges update in real time
      try {
        for (const client of windowClients) {
          if (client && typeof client.postMessage === 'function') {
            client.postMessage({
              type: 'ICS_PUSH_RECEIVED',
              payload: {
                id: payload.notificationId,
                type: payload.type,
                href: payload.href,
                roomId: payload.roomId,
                createdAtMs: payload.createdAtMs || Date.now(),
              },
            });
          }
        }
      } catch {
        // Ignore postMessage errors
      }

      // Skip system banner only on non-Apple browsers when actively focused inside the app AND not a call/alarm/test alert
      if (
        !isApplePushEndpoint &&
        hasFocusedClient &&
        payload.type !== 'call' &&
        payload.type !== 'class-alarm' &&
        payload.type !== 'test'
      ) {
        await ackPromise;
        return;
      }

      try {
        if (self.navigator && typeof self.navigator.setAppBadge === 'function') {
          const existingNotifs = await self.registration.getNotifications().catch(() => []);
          const nextBadgeCount = Math.min(99, (Array.isArray(existingNotifs) ? existingNotifs.length : 0) + 1);
          await self.navigator.setAppBadge(nextBadgeCount);
        }
      } catch {
        // Ignore badge unsupported
      }

      const isClassAlarm = payload.type === 'class-alarm';
      const isFivePmArabic = isClassAlarm && payload.alarmKind === 'five-pm-arabic';
      const nowMs = Date.now();
      const eventTimestampMs = resolveEventTimestampMs(payload.createdAtMs);
      const swUa = (self.navigator && self.navigator.userAgent) || '';
      const isAppleOrIos = isApplePushEndpoint || /iPad|iPhone|iPod/i.test(swUa);
      const iosAgeBadge = isAppleOrIos ? formatCompactRelativeAge(eventTimestampMs, nowMs) : '';
      const baseTitle = (payload.title || 'ICS Academy').trim() || 'ICS Academy';
      const displayTitle = iosAgeBadge ? `${baseTitle} · ${iosAgeBadge}` : baseTitle;

      const notifOptions = {
        body: payload.body || 'Open ICS Academy to view details.',
        icon: payload.icon || '/icons/icon-192.png',
        badge: '/images/ics-mark-transparent.png',
        tag: payload.tag || `ics-push-${payload.notificationId || Date.now()}`,
        timestamp: eventTimestampMs,
        renotify: true,
        silent: false,
        requireInteraction: payload.requireInteraction || payload.type === 'call' || isClassAlarm,
        vibrate:
          payload.type === 'call' || isClassAlarm
            ? [650, 220, 650, 220, 650, 220, 650, 220, 650]
            : [180, 90, 180],
        data: {
          href: payload.href,
          hrefYes: payload.hrefYes || payload.href,
          hrefNo: payload.hrefNo || '',
          notificationId: payload.notificationId,
          type: payload.type,
          alarmKind: payload.alarmKind || '',
          classLabel: payload.classLabel || '',
          periodLabel: payload.periodLabel || '',
          subject: payload.subject || '',
          timeRange: payload.timeRange || '',
          durationSeconds: payload.durationSeconds || 30,
          title: payload.title,
          body: payload.body,
          callId: payload.callId,
          roomId: payload.roomId,
          createdAtMs: eventTimestampMs,
        },
      };

      if (payload.type === 'call' && !isApplePushEndpoint) {
        notifOptions.actions = [
          { action: 'accept', title: 'Accept Call' },
          { action: 'decline', title: 'Decline' },
        ];
      } else if (isFivePmArabic && !isApplePushEndpoint) {
        notifOptions.actions = [
          { action: 'yes', title: 'نعم — أخذت الدرس' },
          { action: 'no', title: 'لا — Not Held' },
        ];
      } else if (isClassAlarm && !isApplePushEndpoint) {
        notifOptions.actions = [
          { action: 'open-attendance', title: 'Open Class Attendance' },
          { action: 'dismiss', title: 'Stop Alarm' },
        ];
      }

      try {
        await self.registration.showNotification(displayTitle, notifOptions);
      } catch {
        // Ultra-safe WebKit fallback (iPhone iOS Home Screen PWA)
        await self.registration.showNotification(displayTitle, {
          body: payload.body || 'Open ICS Academy to view details.',
          icon: '/icons/icon-192.png',
          timestamp: eventTimestampMs,
          data: {
            href: payload.href,
            hrefYes: payload.hrefYes || payload.href,
            hrefNo: payload.hrefNo || '',
            notificationId: payload.notificationId,
            type: payload.type,
            alarmKind: payload.alarmKind || '',
            classLabel: payload.classLabel || '',
            periodLabel: payload.periodLabel || '',
            subject: payload.subject || '',
            timeRange: payload.timeRange || '',
            durationSeconds: payload.durationSeconds || 30,
            title: payload.title,
            body: payload.body,
            callId: payload.callId,
            roomId: payload.roomId,
            createdAtMs: eventTimestampMs,
          },
        });
      }

      await ackPromise;
    })(),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  if (event.action === 'dismiss') {
    return;
  }
  const notifData = event.notification.data || {};
  let targetHref = notifData.href || '#notices';
  if (event.action === 'yes' && notifData.hrefYes) {
    targetHref = notifData.hrefYes.replace(/[&?]alarmPopup=1/g, '');
  } else if (event.action === 'no' && notifData.hrefNo) {
    targetHref = notifData.hrefNo.replace(/[&?]alarmPopup=1/g, '');
  } else if (event.action === 'open-attendance') {
    targetHref = targetHref.replace(/[&?]alarmPopup=1/g, '');
  } else if (notifData.type === 'class-alarm' && !targetHref.includes('alarmPopup=1')) {
    targetHref += `${targetHref.includes('?') ? '&' : '?'}alarmPopup=1&alarmKind=${encodeURIComponent(notifData.alarmKind || 'class-start')}`;
  }
  if (
    (event.action === 'accept' || event.action === 'decline') &&
    !targetHref.includes('callAction=')
  ) {
    targetHref += `${targetHref.includes('?') ? '&' : '?'}callAction=${event.action}`;
  }
  const targetUrl = targetHref.startsWith('/') ? targetHref : `/${targetHref}`;

  event.waitUntil(
    (async () => {
      try {
        if (self.navigator && typeof self.navigator.clearAppBadge === 'function') {
          await self.navigator.clearAppBadge();
        }
      } catch {
        // Ignore badge clear errors
      }

      const clientList = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });

      for (const client of clientList) {
        client.postMessage({ type: 'ICS_CLEAR_GROUPED_NOTIFICATIONS', href: targetHref });
        if ('focus' in client) {
          await client.focus();
          if (notifData.type === 'class-alarm' && !event.action) {
            client.postMessage({
              type: 'ICS_CLASS_ALARM_PUSH',
              title: notifData.title || '',
              body: notifData.body || '',
              href: targetHref,
              hrefYes: notifData.hrefYes || targetHref,
              hrefNo: notifData.hrefNo || '',
              alarmKind: notifData.alarmKind || 'class-start',
              classLabel: notifData.classLabel || '',
              periodLabel: notifData.periodLabel || '',
              subject: notifData.subject || '',
              timeRange: notifData.timeRange || '',
              durationSeconds: notifData.durationSeconds || 30,
              notificationId: notifData.notificationId || '',
            });
          } else if (targetHref.startsWith('#')) {
            client.postMessage({ type: 'ICS_NAVIGATE_HASH', href: targetHref });
          }
          return;
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })(),
  );
});
