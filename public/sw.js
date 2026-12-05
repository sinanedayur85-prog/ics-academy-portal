// ICS Academy Service Worker for Instant Black Launch, Offline Support & Real-Time Web Push (Android + iOS Home Screen PWA)
const CACHE_NAME = 'ics-academy-pwa-v38';
const RTDB_BASE_URL = 'https://ics-academy-push-default-rtdb.asia-southeast1.firebasedatabase.app';
const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/manifest.json',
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
    url.pathname.startsWith('/@vite/') ||
    url.pathname.startsWith('/src/') ||
    url.pathname.startsWith('/node_modules/')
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

  // 2. Hashed static bundles, fonts & icons (/assets/*, /fonts/*, /icons/*, /images/*)
  if (
    url.pathname.startsWith('/assets/') ||
    url.pathname.startsWith('/fonts/') ||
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
      .catch(() => caches.match(event.request)),
  );
});

// Real-Time Background Web Push Handler (Android Chrome/PWA + iPhone iOS 16.4+ Add to Home Screen)
self.addEventListener('push', (event) => {
  let payload = {
    title: 'ICS Academy',
    body: 'You have a new campus update.',
    href: '#notices',
    tag: 'ics-academy-push',
    notificationId: '',
    type: 'notice',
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
          tag: typeof parsed.tag === 'string' && parsed.tag.trim() ? parsed.tag.trim() : 'ics-academy-push',
          notificationId: typeof parsed.notificationId === 'string' ? parsed.notificationId : '',
          type: typeof parsed.type === 'string' ? parsed.type : 'notice',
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
          createdAtMs:
            typeof parsed.createdAtMs === 'number' && Number.isFinite(parsed.createdAtMs) && parsed.createdAtMs > 0
              ? parsed.createdAtMs
              : Date.now(),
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
          await self.navigator.setAppBadge(1);
        }
      } catch {
        // Ignore badge unsupported
      }

      const isClassAlarm = payload.type === 'class-alarm';
      const notifOptions = {
        body: payload.body || 'Open ICS Academy to view details.',
        icon: payload.icon || '/icons/icon-192.png',
        badge: '/images/ics-mark-transparent.png',
        tag: payload.tag || `ics-push-${payload.notificationId || Date.now()}`,
        timestamp: payload.createdAtMs || Date.now(),
        renotify: true,
        silent: false,
        requireInteraction: payload.requireInteraction || payload.type === 'call' || isClassAlarm,
        vibrate:
          payload.type === 'call' || isClassAlarm
            ? [550, 250, 550, 250, 550, 250, 550]
            : [180, 90, 180],
        data: {
          href: payload.href,
          notificationId: payload.notificationId,
          type: payload.type,
          callId: payload.callId,
          roomId: payload.roomId,
          createdAtMs: payload.createdAtMs || Date.now(),
        },
      };

      if (payload.type === 'call' && !isApplePushEndpoint) {
        notifOptions.actions = [
          { action: 'accept', title: 'Accept Call' },
          { action: 'decline', title: 'Decline' },
        ];
      } else if (isClassAlarm && !isApplePushEndpoint) {
        notifOptions.actions = [
          { action: 'open-attendance', title: 'Open Class Attendance' },
          { action: 'dismiss', title: 'Stop Alarm' },
        ];
      }

      try {
        await self.registration.showNotification(payload.title, notifOptions);
      } catch {
        // Ultra-safe WebKit fallback
        await self.registration.showNotification(payload.title || 'ICS Academy', {
          body: payload.body || 'Open ICS Academy to view details.',
          icon: '/icons/icon-192.png',
          data: {
            href: payload.href,
            notificationId: payload.notificationId,
            type: payload.type,
            callId: payload.callId,
            roomId: payload.roomId,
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
    targetHref = notifData.hrefYes;
  } else if (event.action === 'no' && notifData.hrefNo) {
    targetHref = notifData.hrefNo;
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
          if (targetHref.startsWith('#')) {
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
