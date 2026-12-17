import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {
  computeOrbitCacheKey,
  computeOrbitFnvHash,
  getBundledOrbitAlarmFilename,
  getOrbitRtdbCacheNodeId,
} from '../../lib/orbit-offline-cache'
import {
  computeOrbitTtsFnvHash,
  getOrbitRtdbCacheNodeId as getServerOrbitRtdbNodeId,
} from '../../api/_shared-runtime.js'
import { runTestSuite } from './test-env'

function simulateJavaFnv1aDualHex(input: string): string {
  let h1 = 0x811c9dc5 | 0
  let h2 = 0x9e3779b9 | 0
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i)
    h1 ^= ch
    h1 = Math.imul(h1, 0x01000193)
    h2 ^= ch + (i & 0xff)
    h2 = Math.imul(h2, 0x85ebca6b)
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`
}

export async function runOrbitTenMinAlarmTests(): Promise<number> {
  return runTestSuite('10-Minute Orbit Arabic Voice Alarm & Shared Cache Integrity', [
    {
      name: 'FNV-1a dual-lane hash matches across client TS, server JS, RTDB cache key, and Android Java',
      fn: () => {
        const samples = [
          'يا مدرس، يرجى تسجيل حضور طلاب فصل فتح المعين اليوم.',
          'يا مدرس، يرجى تسجيل حضور طلاب فصل البخاري اليوم.',
          'يا مدرس، يرجى تسجيل حضور طلاب فصل هذه الحصة اليوم.',
          'يا مدرس، يرجى تسجيل حضور طلاب فصل SCHOOL CLASSES اليوم.',
        ]

        for (const phrase of samples) {
          const tsHash = computeOrbitFnvHash('ar', phrase)
          const serverHash = computeOrbitTtsFnvHash('ar', phrase)
          const javaHash = simulateJavaFnv1aDualHex(`ar:${phrase}`)
          assert.equal(tsHash, serverHash, 'Client TS hash must match Server JS hash')
          assert.equal(tsHash, javaHash, 'Client TS hash must match Java fnv1aDualHex')
          assert.equal(tsHash.length, 16)
          assert.equal(getOrbitRtdbCacheNodeId('ar', phrase), `ar_${tsHash}`)
          assert.equal(getServerOrbitRtdbNodeId('ar', phrase), `ar_${tsHash}`)
          assert.equal(
            computeOrbitCacheKey('ar', phrase),
            `orbit-text-v1:ar:${tsHash}`,
          )
        }

        assert.equal(
          getBundledOrbitAlarmFilename('يا مدرس، يرجى تسجيل حضور طلاب فصل هذه الحصة اليوم.'),
          'generic.mp3',
        )
        assert.equal(
          getBundledOrbitAlarmFilename('يا مدرس، يرجى تسجيل حضور طلاب فصل فتح المعين اليوم.'),
          `orbit_${computeOrbitFnvHash('ar', 'يا مدرس، يرجى تسجيل حضور طلاب فصل فتح المعين اليوم.')}.mp3`,
        )
      },
    },
    {
      name: 'Android ClassAlarmService uses identical FNV-1a lookup, RTDB cloud cache, generic failsafe, and chime safeguard (never female TTS)',
      fn: () => {
        const serviceJava = fs.readFileSync(
          path.resolve('android-native/java/com/icsacademy/manhappatta/ClassAlarmService.java'),
          'utf8',
        )
        const activityJava = fs.readFileSync(
          path.resolve('android-native/java/com/icsacademy/manhappatta/ClassAlarmActivity.java'),
          'utf8',
        )

        assert.ok(
          serviceJava.includes('public static String fnv1aDualHex(String input)'),
          'ClassAlarmService must implement fnv1aDualHex matching TS',
        )
        assert.ok(
          serviceJava.includes('fnv1aDualHex("ar:" + cleanPhrase)'),
          'ClassAlarmService must hash ar:cleanPhrase for asset & RTDB lookup',
        )
        assert.ok(
          serviceJava.includes('public/audio/orbit/alarm/orbit_" + fnvHash + ".mp3"'),
          'ClassAlarmService must check FNV-1a bundled asset filename',
        )
        assert.ok(
          serviceJava.includes('/campusChatMeta/__orbitTtsCache'),
          'ClassAlarmService must read shared Firebase RTDB Orbit cloud cache',
        )
        assert.ok(
          serviceJava.includes('synthesizeAppChimePcm(ringtoneStyle, sampleRate)'),
          'ClassAlarmService must play Academy Chime safeguard instead of total silence when Orbit is unavailable',
        )
        assert.ok(
          !serviceJava.includes('new TextToSpeech('),
          'ClassAlarmService must NEVER fall back to Android device female TextToSpeech',
        )
        assert.ok(
          activityJava.includes('synthesizeAppChimePcm(ringtoneStyle, sampleRate)') &&
            activityJava.includes('speakActivityFallbackTts'),
          'ClassAlarmActivity must play Academy Chime safeguard when Orbit is unavailable',
        )
        assert.ok(
          !activityJava.includes('new TextToSpeech('),
          'ClassAlarmActivity must NEVER fall back to Android device female TextToSpeech',
        )
      },
    },
    {
      name: 'Web & backend Orbit TTS pipeline shares RTDB cache, uses AudioContext playback, prefetches schedule phrases, and never drops into female TTS',
      fn: () => {
        const vercelTts = fs.readFileSync(path.resolve('api/ai/tts.js'), 'utf8')
        const serverRoutes = fs.readFileSync(path.resolve('server/ai-routes.ts'), 'utf8')
        const aiClient = fs.readFileSync(path.resolve('lib/ai-chat-client.ts'), 'utf8')
        const alarmTsx = fs.readFileSync(path.resolve('components/usthad-class-alarm.tsx'), 'utf8')

        assert.ok(vercelTts.includes('getOrbitCachedAudioFromRtdb'))
        assert.ok(vercelTts.includes('saveOrbitCachedAudioToRtdb'))
        assert.ok(serverRoutes.includes('getOrbitCachedAudioFromRtdb'))
        assert.ok(serverRoutes.includes('saveOrbitCachedAudioToRtdb'))
        assert.ok(aiClient.includes('fetchOrbitClipFromSharedRtdb'))
        assert.ok(alarmTsx.includes('decodePcmWavManual'))
        assert.ok(alarmTsx.includes('playSingleAcademyBellBurst(ctx, params.settings.ringtone)'))
        assert.ok(!alarmTsx.includes('new SpeechSynthesisUtterance'))
        assert.ok(!alarmTsx.includes('speechSynthesis.speak'))
        assert.ok(!alarmTsx.includes('tenMinNotice'))
      },
    },
    {
      name: 'public/audio/orbit/manifest.json only lists audio files that actually exist on disk',
      fn: () => {
        const manifestRaw = fs.readFileSync(
          path.resolve('public/audio/orbit/manifest.json'),
          'utf8',
        )
        const manifest = JSON.parse(manifestRaw) as {
          voice?: string
          guideIds?: string[]
          alarmFiles?: string[]
        }
        assert.equal(manifest.voice, 'Orbit')
        const guideIds = manifest.guideIds || []
        const alarmFiles = manifest.alarmFiles || []
        for (const id of guideIds) {
          assert.ok(
            fs.existsSync(path.resolve('public/audio/orbit/guide', `${id}.mp3`)),
            `manifest.json lists missing guide MP3: ${id}.mp3`,
          )
        }
        for (const file of alarmFiles) {
          assert.ok(
            fs.existsSync(path.resolve('public/audio/orbit/alarm', file)),
            `manifest.json lists missing alarm MP3: ${file}`,
          )
        }
      },
    },
  ])
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runOrbitTenMinAlarmTests()
    .then((count) => {
      console.log(`\nOrbit 10-Min Alarm Suite: ${count} passed`)
    })
    .catch((err) => {
      console.error(err)
      process.exit(1)
    })
}
