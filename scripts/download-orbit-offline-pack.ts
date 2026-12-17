/**
 * Offline Orbit Male Voice Pack Generator
 *
 * Pre-downloads all 33 Malayalam App Video Guide narrations and Arabic +10m Class Alarm
 * phrases using the genuine Gemini Orbit male voice, compresses them to crisp mono MP3
 * (~32 kbps, 24 kHz) via ffmpeg, and saves them under public/audio/orbit/ so the Web PWA
 * and Android APK play Orbit voice instantaneously (<5ms) even 100% offline.
 *
 * Usage:
 *   GEMINI_API_KEY=... npm run download:orbit-voices
 *   (or without GEMINI_API_KEY, calls https://ics-academy-manhappatta.vercel.app/api/ai/tts)
 */

import fs from 'fs'
import path from 'path'
import { spawnSync } from 'child_process'
import { GoogleGenAI } from '@google/genai'
import {
  ALL_GUIDE_ROLES,
  GUIDE_CHAPTERS_BY_ROLE,
} from '../components/dashboard/app-video-guide-data'
import { CLASS_SEMESTER_SCHEDULES } from '../components/dashboard/campus-timetable-data'
import {
  ORBIT_RTDB_CACHE_BASE_URL,
  getBundledOrbitAlarmFilename,
  getOrbitRtdbCacheNodeId,
} from '../lib/orbit-offline-cache'

const GUIDE_OUT_DIR = path.resolve(process.cwd(), 'public/audio/orbit/guide')
const ALARM_OUT_DIR = path.resolve(process.cwd(), 'public/audio/orbit/alarm')
const MANIFEST_PATH = path.resolve(process.cwd(), 'public/audio/orbit/manifest.json')
const REMOTE_TTS_URL = 'https://ics-academy-manhappatta.vercel.app/api/ai/tts'
const GENERIC_ARABIC_PHRASE = 'يا مدرس، يرجى تسجيل حضور طلاب فصل هذه الحصة اليوم.'

async function fetchOrbitFromRtdb(
  text: string,
  language: 'ml' | 'ar',
): Promise<{ buf: Buffer; isMp3: boolean } | null> {
  try {
    const nodeId = getOrbitRtdbCacheNodeId(language, text)
    const res = await fetch(`${ORBIT_RTDB_CACHE_BASE_URL}/${encodeURIComponent(nodeId)}.json`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(3500),
    })
    if (!res.ok) return null
    const data = (await res.json().catch(() => null)) as {
      audioBase64?: string
      mimeType?: string
      voiceUsed?: string
    } | null
    if (
      data?.audioBase64 &&
      data.audioBase64.length > 500 &&
      String(data.voiceUsed || '').toLowerCase() === 'orbit'
    ) {
      return {
        buf: Buffer.from(data.audioBase64, 'base64'),
        isMp3: String(data.mimeType || '').toLowerCase().includes('mpeg'),
      }
    }
  } catch {
    // Ignore RTDB fetch failure
  }
  return null
}

async function pushCompactMp3ToRtdb(
  text: string,
  language: 'ml' | 'ar',
  mp3Buf: Buffer,
): Promise<void> {
  if (mp3Buf.length < 1000) return
  try {
    const nodeId = getOrbitRtdbCacheNodeId(language, text)
    await fetch(`${ORBIT_RTDB_CACHE_BASE_URL}/${encodeURIComponent(nodeId)}.json`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(4500),
      body: JSON.stringify({
        voiceUsed: 'Orbit',
        language,
        mimeType: 'audio/mpeg',
        audioBase64: mp3Buf.toString('base64'),
        updatedAtMs: Date.now(),
      }),
    })
  } catch {
    // Non-fatal
  }
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function wrapPcm24kToWav(pcmBuf: Buffer): Buffer {
  const header = Buffer.alloc(44)
  header.write('RIFF', 0)
  header.writeUInt32LE(36 + pcmBuf.length, 4)
  header.write('WAVE', 8)
  header.write('fmt ', 12)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(1, 22)
  header.writeUInt32LE(24000, 24)
  header.writeUInt32LE(48000, 28)
  header.writeUInt16LE(2, 32)
  header.writeUInt16LE(16, 34)
  header.write('data', 36)
  header.writeUInt32LE(pcmBuf.length, 40)
  return Buffer.concat([header, pcmBuf])
}

function convertBufferToCompactMp3(audioBuf: Buffer, isAlreadyMp3: boolean): Buffer {
  if (isAlreadyMp3) return audioBuf
  const result = spawnSync(
    'ffmpeg',
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-f',
      'wav',
      '-i',
      'pipe:0',
      '-ac',
      '1',
      '-ar',
      '24000',
      '-b:a',
      '32k',
      '-f',
      'mp3',
      'pipe:1',
    ],
    { input: audioBuf, maxBuffer: 25 * 1024 * 1024 },
  )
  if (result.status === 0 && result.stdout && result.stdout.length > 1000) {
    return Buffer.from(result.stdout)
  }
  return audioBuf
}

async function synthesizeOrbit(
  text: string,
  language: 'ml' | 'ar',
  aiClient: GoogleGenAI | null,
): Promise<{ buf: Buffer; isMp3: boolean; quotaHardExhausted?: boolean } | null> {
  const cachedFromRtdb = await fetchOrbitFromRtdb(text, language)
  if (cachedFromRtdb) {
    return cachedFromRtdb
  }

  const style =
    language === 'ar'
      ? 'Deep, warm, clear adult male Arabic announcer speaking respectfully and clearly'
      : 'Deep, warm, clear adult male Malayalam narrator explaining app features naturally step by step'
  const langTag = language === 'ar' ? 'ar-XA' : 'ml-IN'

  if (aiClient) {
    for (const model of ['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts']) {
      try {
        const interaction = await aiClient.interactions.create({
          model,
          input: [
            {
              type: 'text',
              text,
              annotations: [{ type: 'speech_metadata', style }],
            },
          ],
          response_format: { type: 'audio' },
          generation_config: {
            speech_config: [{ language: langTag, voice: 'Orbit' }],
          },
          store: false,
        })
        const data = interaction.output_audio?.data
        if (data) {
          const raw = Buffer.from(data, 'base64')
          const wav =
            raw.subarray(0, 4).toString('ascii') === 'RIFF'
              ? raw
              : wrapPcm24kToWav(raw)
          return { buf: wav, isMp3: false }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        console.warn(`  [${model}] failed:`, msg.slice(0, 120))
      }
    }
  }

  const backoffMs = [0, 8000, 20000, 45000]
  for (let attempt = 0; attempt < backoffMs.length; attempt += 1) {
    if (backoffMs[attempt] > 0) {
      console.log(`  Waiting ${backoffMs[attempt] / 1000}s before retry #${attempt}...`)
      await sleep(backoffMs[attempt])
    }
    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), 50000)
    try {
      const res = await fetch(REMOTE_TTS_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://ics-academy-manhappatta.vercel.app',
        },
        signal: controller.signal,
        body: JSON.stringify({ text, language, voiceName: 'Orbit' }),
      })
      clearTimeout(timeoutId)
      if (res.ok) {
        const json = (await res.json()) as {
          audioBase64?: string
          mimeType?: string
          voiceUsed?: string
        }
        if (
          json.audioBase64 &&
          json.voiceUsed &&
          json.voiceUsed.toLowerCase() === 'orbit'
        ) {
          const buf = Buffer.from(json.audioBase64, 'base64')
          const isMp3 = String(json.mimeType || '').includes('mpeg')
          return { buf, isMp3 }
        }
      } else {
        const errText = (await res.text()).slice(0, 260)
        console.warn(`  [remote] HTTP ${res.status}:`, errText)
        if (/per\s+day|daily|Free\s*Tier|Quota cooling down/i.test(errText)) {
          break
        }
        if (res.status === 429 || res.status === 503) {
          continue
        }
        break
      }
    } catch (err) {
      clearTimeout(timeoutId)
      console.warn('  [remote] error:', err instanceof Error ? err.message : err)
    }
  }

  return null
}

function writeManifest(guideIds: string[], alarmFiles: string[]) {
  fs.writeFileSync(
    MANIFEST_PATH,
    JSON.stringify(
      {
        voice: 'Orbit',
        updatedAt: new Date().toISOString(),
        guideIds,
        alarmFiles,
      },
      null,
      2,
    ),
    'utf8',
  )
}

async function main() {
  fs.mkdirSync(GUIDE_OUT_DIR, { recursive: true })
  fs.mkdirSync(ALARM_OUT_DIR, { recursive: true })

  const apiKey = (process.env.GEMINI_API_KEY || '').trim()
  const aiClient =
    apiKey.length >= 16
      ? new GoogleGenAI({
          apiKey,
          apiVersion: 'v1beta',
          httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
        })
      : null

  console.log(
    aiClient
      ? 'Using local GEMINI_API_KEY (Orbit v1beta Interactions API)'
      : `Using production Orbit endpoint (${REMOTE_TTS_URL})`,
  )

  type PackJob = {
    label: string
    outPath: string
    minBytes: number
    text: string
    language: 'ml' | 'ar'
  }

  const allGuideChapters = ALL_GUIDE_ROLES.flatMap((role) =>
    (GUIDE_CHAPTERS_BY_ROLE[role] ?? []).map((ch) => ({ role, ch })),
  )

  const alarmPhrases: { file: string; phrase: string }[] = [
    { file: getBundledOrbitAlarmFilename(GENERIC_ARABIC_PHRASE), phrase: GENERIC_ARABIC_PHRASE },
  ]
  const seenFiles = new Set<string>([alarmPhrases[0].file])
  for (const sched of Object.values(CLASS_SEMESTER_SCHEDULES)) {
    const allSlots = [...(sched.semester1 || []), ...(sched.semester2 || [])]
    for (const slot of allSlots) {
      const subject = String(slot.subject || '').trim()
      if (!subject) continue
      const phrase = `يا مدرس، يرجى تسجيل حضور طلاب فصل ${subject} اليوم.`
      const file = getBundledOrbitAlarmFilename(phrase)
      if (seenFiles.has(file)) continue
      seenFiles.add(file)
      alarmPhrases.push({ file, phrase })
    }
  }

  const jobs: PackJob[] = []
  let skipped = 0

  for (const { role, ch } of allGuideChapters) {
    const outPath = path.join(GUIDE_OUT_DIR, `${ch.id}.mp3`)
    if (fs.existsSync(outPath) && fs.statSync(outPath).size > 1500) {
      skipped += 1
      continue
    }
    jobs.push({
      label: `guide:${ch.id} (${role})`,
      outPath,
      minBytes: 1500,
      text: ch.voiceScript,
      language: 'ml',
    })
  }

  for (const item of alarmPhrases) {
    const outPath = path.join(ALARM_OUT_DIR, item.file)
    if (fs.existsSync(outPath) && fs.statSync(outPath).size > 1200) {
      skipped += 1
      continue
    }
    jobs.push({
      label: `alarm:${item.file}`,
      outPath,
      minBytes: 1200,
      text: item.phrase,
      language: 'ar',
    })
  }

  let downloaded = 0
  let failed = 0
  let nextIdx = 0
  let quotaStop = false
  const CONCURRENCY = 3

  async function runWorker(workerId: number) {
    await sleep(workerId * 1400)
    while (!quotaStop) {
      const idx = nextIdx
      nextIdx += 1
      if (idx >= jobs.length) break
      const job = jobs[idx]
      console.log(`[w${workerId}] Downloading ${job.label}...`)
      const audio = await synthesizeOrbit(job.text, job.language, aiClient)
      if (!audio) {
        failed += 1
        quotaStop = true
        console.error(`[w${workerId}] FAILED ${job.label} — pausing pack download.`)
        break
      }
      const mp3 = convertBufferToCompactMp3(audio.buf, audio.isMp3)
      fs.writeFileSync(job.outPath, mp3)
      await pushCompactMp3ToRtdb(job.text, job.language, mp3)
      downloaded += 1
      console.log(`[w${workerId}] Saved ${path.basename(job.outPath)} (${(mp3.length / 1024).toFixed(1)} KB)`)
      await sleep(1200)
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, Math.max(1, jobs.length)) }, (_, i) =>
      runWorker(i),
    ),
  )

  const guideIds = allGuideChapters
    .map(({ ch }) => ch.id)
    .filter((id) => {
      const p = path.join(GUIDE_OUT_DIR, `${id}.mp3`)
      return fs.existsSync(p) && fs.statSync(p).size > 1500
    })

  const alarmFiles = alarmPhrases
    .map((item) => item.file)
    .filter((file) => {
      const p = path.join(ALARM_OUT_DIR, file)
      return fs.existsSync(p) && fs.statSync(p).size > 1200
    })

  if (guideIds.length > 0 || alarmFiles.length > 0) {
    writeManifest(guideIds, alarmFiles)
  }

  console.log(
    `\nOrbit Offline Pack summary: downloaded=${downloaded}, skipped=${skipped}, failed=${failed}, guideIds=${guideIds.length}/${allGuideChapters.length}, alarmFiles=${alarmFiles.length}/${alarmPhrases.length}`,
  )
}

void main()
