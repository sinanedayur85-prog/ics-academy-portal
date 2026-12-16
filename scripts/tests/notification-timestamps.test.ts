import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createAndStoreCampusNotification } from '../../components/dashboard/data'
import { formatCompactRelativeAge } from '../../lib/mobile-pdf'
import { runTestSuite } from './test-env'

export async function runNotificationTimestampTests(): Promise<number> {
  return runTestSuite('Notification Original Timestamp & Elapsed Age Preservation', [
    {
      name: 'createAndStoreCampusNotification preserves explicit event createdAtMs instead of overwriting with arrival time',
      fn: () => {
        const fiftySixMinAgo = Date.now() - 56 * 60_000
        const notif = createAndStoreCampusNotification({
          type: 'chat',
          title: 'Usthad Midlaj Ahsani',
          message: 'Assalamu Alaikum',
          href: '#campus-chat:direct__usthad-01__std-bs4-01',
          createdAtMs: fiftySixMinAgo,
        })
        assert.equal(notif.createdAtMs, fiftySixMinAgo)
        assert.equal(notif.createdAt, new Date(fiftySixMinAgo).toISOString())
      },
    },
    {
      name: 'formatCompactRelativeAge formats live (<1m) as empty and delayed alerts as 56m / 2h / 3d',
      fn: () => {
        const now = 1_765_900_000_000
        assert.equal(formatCompactRelativeAge(now - 25_000, now), '')
        assert.equal(formatCompactRelativeAge(now - 56 * 60_000, now), '56m')
        assert.equal(formatCompactRelativeAge(now - 2 * 60 * 60_000 - 15 * 60_000, now), '2h')
        assert.equal(formatCompactRelativeAge(now - 3 * 24 * 60 * 60_000, now), '3d')
      },
    },
    {
      name: 'Express and Vercel push dispatchers propagate createdAtMs into both Web Push and FCM payloads',
      fn: () => {
        const expressPush = fs.readFileSync(path.resolve('server/push-routes.ts'), 'utf8')
        const vercelPush = fs.readFileSync(path.resolve('api/push/dispatch.js'), 'utf8')

        assert.ok(expressPush.includes('createdAtMs:'), 'server/push-routes.ts missing createdAtMs forwarding')
        assert.ok(
          expressPush.includes('createdAtMs: String('),
          'server/push-routes.ts FCM data map must serialize createdAtMs',
        )
        assert.ok(vercelPush.includes('createdAtMs:'), 'api/push/dispatch.js missing createdAtMs forwarding')
        assert.ok(
          vercelPush.includes('createdAtMs: String('),
          'api/push/dispatch.js FCM data map must serialize createdAtMs',
        )
      },
    },
    {
      name: 'Android native Java notification builders set original event timestamp via setWhen + setShowWhen(true)',
      fn: () => {
        const fcmJava = fs.readFileSync(
          path.resolve('android-native/java/com/icsacademy/manhappatta/CampusFirebaseMessagingService.java'),
          'utf8',
        )
        const bgJava = fs.readFileSync(
          path.resolve('android-native/java/com/icsacademy/manhappatta/CampusBackgroundNotificationService.java'),
          'utf8',
        )
        const mainJava = fs.readFileSync(
          path.resolve('android-native/java/com/icsacademy/manhappatta/MainActivity.java'),
          'utf8',
        )

        assert.ok(fcmJava.includes('.setWhen(eventTs)'), 'FCM service must apply setWhen(eventTs)')
        assert.ok(fcmJava.includes('.setWhen(latestSummaryTs)'), 'FCM summary builder must apply setWhen(latestSummaryTs)')
        assert.ok(fcmJava.includes('.setShowWhen(true)'), 'FCM service must enable setShowWhen(true)')
        assert.ok(fcmJava.includes('data.get("createdAtMs")'), 'FCM service must read createdAtMs from data payload')

        assert.ok(bgJava.includes('.setWhen(latestEventTs)'), 'Background service must apply setWhen(latestEventTs)')
        assert.ok(bgJava.includes('.setShowWhen(true)'), 'Background service must enable setShowWhen(true)')

        assert.ok(mainJava.includes('showChatNotificationWithTime'), 'MainActivity missing showChatNotificationWithTime')
        assert.ok(mainJava.includes('showNotificationWithHrefAndTime'), 'MainActivity missing showNotificationWithHrefAndTime')
        assert.ok(mainJava.includes('.setWhen(effectiveGroupTs)'), 'MainActivity must apply setWhen(effectiveGroupTs)')
        assert.ok(mainJava.includes('.setShowWhen(true)'), 'MainActivity must enable setShowWhen(true)')
      },
    },
    {
      name: 'Service Worker (sw.js) preserves eventTimestampMs on both Web Push and iOS fallback and adds iOS delayed age hint',
      fn: () => {
        const swCode = fs.readFileSync(path.resolve('public/sw.js'), 'utf8')
        assert.ok(swCode.includes('resolveEventTimestampMs('), 'sw.js missing resolveEventTimestampMs')
        assert.ok(swCode.includes('formatCompactRelativeAge('), 'sw.js missing formatCompactRelativeAge')
        assert.ok(swCode.includes('timestamp: eventTimestampMs'), 'sw.js missing timestamp: eventTimestampMs')
        assert.ok(swCode.includes('displayTitle'), 'sw.js missing iOS delayed age displayTitle')
      },
    },
  ])
}
