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

import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import { spawnSync } from 'child_process'
import { GoogleGenAI } from '@google/genai'
import {
  ALL_GUIDE_ROLES,
  GUIDE_CHAPTERS_BY_ROLE,
} from '../components/dashboard/app-video-guide-data'
import { CLASS_SEMESTER_SCHEDULES } from '../components/dashboard/campus-timetable-data'

const GUIDE_OUT_DIR = path.resolve(process.cwd(), 'public/audio/orbit/guide')
const ALARM_OUT_DIR = path.resolve(process.cwd(), 'public/audio/orbit/alarm')
const MANIFEST_PATH = path.resolve(process.cwd(), 'public/audio/orbit/manifest.json')
const REMOTE_TTS_URL = 'https://ics-academy-manhappatta.vercel.app/api/ai/tts'
const GENERIC_ARABIC_PHRASE = 'يا مدرس، يرجى تسجيل حضور طلاب فصل هذه الحصة اليوم.'

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function sha256Prefix24(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex').slice(0, 24)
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
): Promise<{ buf: Buffer; isMp3: boolean } | null> {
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

  try {
    const res = await fetch(REMOTE_TTS_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://ics-academy-manhappatta.vercel.app',
      },
      body: JSON.stringify({ text, language, voiceName: 'Orbit' }),
    })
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
      console.warn(`  [remote] HTTP ${res.status}:`, (await res.text()).slice(0, 140))
    }
  } catch (err) {
    console.warn('  [remote] error:', err instanceof Error ? err.message : err)
  }

  return null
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

  const guideIds: string[] = []
  let downloaded = 0
  let skipped = 0
  let failed = 0

  for (const role of ALL_GUIDE_ROLES) {
    const chapters = GUIDE_CHAPTERS_BY_ROLE[role] ?? []
    for (const ch of chapters) {
      const outPath = path.join(GUIDE_OUT_DIR, `${ch.id}.mp3`)
      if (fs.existsSync(outPath) && fs.statSync(outPath).size > 1500) {
        guideIds.push(ch.id)
        skipped += 1
        continue
      }
      console.log(`Downloading guide Orbit clip: ${ch.id} (${role})...`)
      const audio = await synthesizeOrbit(ch.voiceScript, 'ml', aiClient)
      if (!audio) {
        failed += 1
        console.error(`  FAILED ${ch.id} — stopping to avoid quota exhaustion.`)
        break
      }
      const mp3 = convertBufferToCompactMp3(audio.buf, audio.isMp3)
      fs.writeFileSync(outPath, mp3)
      guideIds.push(ch.id)
      downloaded += 1
      console.log(`  Saved ${ch.id}.mp3 (${(mp3.length / 1024).toFixed(1)} KB)`)
      await sleep(750)
    }
    if (failed > 0) break
  }

  // Also download generic Arabic +10m Orbit alarm phrase + top timetable subjects
  const alarmPhrases: { file: string; phrase: string }[] = [
    { file: 'generic.mp3', phrase: GENERIC_ARABIC_PHRASE },
  ]
  const seenSubjects = new Set<string>()
  for (const sched of Object.values(CLASS_SEMESTER_SCHEDULES)) {
    const allSlots = [...(sched.semester1 || []), ...(sched.semester2 || [])]
    for (const slot of allSlots) {
      const subject = String(slot.subject || '').trim()
      if (!subject || seenSubjects.has(subject)) continue
      seenSubjects.add(subject)
      const phrase = `يا مدرس، يرجى تسجيل حضور طلاب فصل ${subject} اليوم.`
      alarmPhrases.push({
        file: `orbit_${sha256Prefix24(phrase)}.mp3`,
        phrase,
      })
    }
  }

  const alarmFiles: string[] = []
  if (failed === 0) {
    for (const item of alarmPhrases) {
      const outPath = path.join(ALARM_OUT_DIR, item.file)
      if (fs.existsSync(outPath) && fs.statSync(outPath).size > 1200) {
        alarmFiles.push(item.file)
        skipped += 1
        continue
      }
      console.log(`Downloading alarm Orbit clip: ${item.file}...`)
      const audio = await synthesizeOrbit(item.phrase, 'ar', aiClient)
      if (!audio) {
        failed += 1
        break
      }
      const mp3 = convertBufferToCompactMp3(audio.buf, audio.isMp3)
      fs.writeFileSync(outPath, mp3)
      alarmFiles.push(item.file)
      downloaded += 1
      console.log(`  Saved ${item.file} (${(mp3.length / 1024).toFixed(1)} KB)`)
      await sleep(750)
    }
  }

  if (guideIds.length > 0 || alarmFiles.length > 0) {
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

  console.log(
    `\nOrbit Offline Pack summary: downloaded=${downloaded}, skipped=${skipped}, failed=${failed}`,
  )
}

void main()
