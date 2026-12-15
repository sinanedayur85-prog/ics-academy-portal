'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  AlarmClock,
  Award,
  Bell,
  BookOpen,
  Building2,
  CalendarCheck,
  CalendarOff,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  KeyRound,
  Library,
  Loader2,
  Lock,
  MessageSquare,
  Mic,
  Pause,
  Play,
  PlayCircle,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  UserCheck,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { BACK_PRIORITY, useBackHandler } from '@/lib/app-back-navigation'
import {
  downloadOrbitOfflineVoicePack,
  fetchTtsSpeechAudio,
} from '@/lib/ai-chat-client'
import {
  listOfflineSavedOrbitClipIds,
  probeBundledGuideClipIds,
} from '@/lib/orbit-offline-cache'
import {
  ALL_GUIDE_ROLES,
  GUIDE_CHAPTERS_BY_ROLE,
  GUIDE_UI_TEXT,
  ROLE_DESCRIPTIONS,
  ROLE_LABELS,
  type DemoSceneType,
  type GuideChapter,
  type GuideRole,
} from '@/components/dashboard/app-video-guide-data'

export type { GuideRole, GuideChapter }

// Shared Android-safe audio unlock context (must be initialized inside user tap)
let sharedAudioCtx: AudioContext | null = null
let sharedUnlockedAudioEl: HTMLAudioElement | null = null

export function unlockAndroidAudioOnGesture() {
  if (typeof window === 'undefined') return
  try {
    const AudioCtxClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext
    if (AudioCtxClass) {
      if (!sharedAudioCtx) {
        sharedAudioCtx = new AudioCtxClass()
      }
      if (sharedAudioCtx.state === 'suspended') {
        void sharedAudioCtx.resume()
      }
      const silentBuf = sharedAudioCtx.createBuffer(1, 1, 22050)
      const src = sharedAudioCtx.createBufferSource()
      src.buffer = silentBuf
      src.connect(sharedAudioCtx.destination)
      src.start(0)
    }
  } catch {
    // Ignore AudioContext unlock errors on restricted browsers
  }

  try {
    if (!sharedUnlockedAudioEl) {
      const el = new Audio()
      el.setAttribute('playsinline', 'true')
      el.src =
        'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA'
      el.volume = 0.01
      const p = el.play()
      if (p) {
        p.then(() => {
          el.pause()
          el.currentTime = 0
          el.volume = 1
        }).catch(() => {})
      }
      sharedUnlockedAudioEl = el
    }
  } catch {
    // Ignore HTMLAudioElement unlock errors
  }
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binaryStr = window.atob(base64)
  const len = binaryStr.length
  const bytes = new Uint8Array(len)
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryStr.charCodeAt(i)
  }
  return bytes
}

function decodePcmWavManual(
  ctx: AudioContext,
  bytes: Uint8Array,
): AudioBuffer | null {
  try {
    if (bytes.length < 44) return null
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const isRiff =
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46
    if (!isRiff) return null

    const channels = view.getUint16(22, true) || 1
    const sampleRate = view.getUint32(24, true) || 24000
    const bitsPerSample = view.getUint16(34, true) || 16
    if (bitsPerSample !== 16) return null

    let dataOffset = 44
    let dataSize = bytes.length - 44
    for (let i = 12; i < bytes.length - 8; i++) {
      if (
        bytes[i] === 0x64 &&
        bytes[i + 1] === 0x61 &&
        bytes[i + 2] === 0x74 &&
        bytes[i + 3] === 0x61
      ) {
        dataSize = view.getUint32(i + 4, true)
        dataOffset = i + 8
        break
      }
    }

    const totalSamples = Math.floor(
      Math.min(dataSize, bytes.length - dataOffset) / (2 * channels),
    )
    if (totalSamples <= 0) return null

    const audioBuffer = ctx.createBuffer(channels, totalSamples, sampleRate)
    for (let ch = 0; ch < channels; ch++) {
      const channelData = audioBuffer.getChannelData(ch)
      for (let s = 0; s < totalSamples; s++) {
        const sampleIdx = dataOffset + (s * channels + ch) * 2
        if (sampleIdx + 1 < bytes.length) {
          const int16 = view.getInt16(sampleIdx, true)
          channelData[s] = int16 / 32768
        }
      }
    }
    return audioBuffer
  } catch {
    return null
  }
}

function formatVideoTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds))
  const m = Math.floor(safe / 60)
  const s = safe % 60
  return `${m}:${s < 10 ? '0' : ''}${s}`
}

// =========================================================================
// ANIMATED PHONE SCREEN SIMULATOR (Real Video-Style Feature Walkthrough)
// =========================================================================

function SimulatedAppViewport({
  scene,
  step,
  role,
}: {
  scene: DemoSceneType
  step: number
  role: GuideRole
}) {
  const englishRoleLabel =
    role === 'manager'
      ? 'Institution Manager'
      : role === 'principal'
        ? 'Principal'
        : role === 'usthad'
          ? 'Class Usthad'
          : role === 'class-leader'
            ? 'Class Leader'
            : 'Student'

  if (scene === 'alarm') {
    return (
      <div className="flex h-full flex-col justify-between p-3 text-white">
        <div className="rounded-2xl border border-white/10 bg-[#0D141C] p-3 shadow-lg">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="flex size-8 items-center justify-center rounded-full bg-[#0095F6]/20 text-[#38BDF8]">
                <AlarmClock className={cn('size-4', step === 0 && 'animate-bounce')} />
              </span>
              <div>
                <p className="text-[9px] font-bold tracking-wider text-[#38BDF8] uppercase">
                  CLASS TIME ALARM
                </p>
                <p className="text-[10px] text-slate-300">Usthad Yasir Ahsani</p>
              </div>
            </div>
            <div className="text-right">
              <p className="font-mono text-sm font-bold text-white">
                {step >= 2 ? '00:10' : '00:18'}
              </p>
              <p className="text-[8px] text-slate-400">Auto-stops in 30s</p>
            </div>
          </div>

          <div className="my-3 rounded-xl bg-white/[0.04] px-2.5 py-3 text-center">
            <p className="text-[9.5px] font-medium text-[#38BDF8]">
              Class BS 3 • Period 9 • 2:30 pm – 3:15 pm
            </p>
            <p className="mt-1.5 font-arabic text-xl font-bold text-white">
              فتح المعين
            </p>
          </div>

          <div className="space-y-1.5">
            <div
              className={cn(
                'flex h-8 items-center justify-center gap-1.5 rounded-xl bg-[#0095F6] text-[10.5px] font-bold text-white transition-all',
                step === 1 && 'ring-2 ring-white scale-[1.02]',
              )}
            >
              <CheckCircle2 className="size-3.5" />
              <span>Open Class Attendance</span>
            </div>
            <div className="flex h-7 items-center justify-center rounded-xl bg-white/10 text-[10px] font-medium text-slate-300">
              Stop Alarm
            </div>
          </div>
        </div>

        <div className="mt-2 grid grid-cols-2 gap-1.5">
          <div
            className={cn(
              'rounded-xl border px-2 py-1.5 text-[9.5px] transition-all',
              step === 2
                ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                : 'border-white/10 bg-white/[0.04] text-slate-300',
            )}
          >
            <p className="font-bold">+10m Orbit Voice</p>
            <p className="text-[8.5px] opacity-80">If Attendance Pending</p>
          </div>
          <div
            className={cn(
              'rounded-xl border px-2 py-1.5 text-[9.5px] transition-all',
              step === 3
                ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                : 'border-white/10 bg-white/[0.04] text-slate-300',
            )}
          >
            <p className="font-bold">5:00 PM Arabic Check</p>
            <p className="text-[8.5px] opacity-80">
              {step === 3 ? 'Auto-Suppressed ✓' : 'Pending Period Check'}
            </p>
          </div>
        </div>
      </div>
    )
  }

  if (scene === 'period-attendance') {
    const allPresent = step >= 1
    const oneAbsent = step >= 2
    const synced = step >= 3
    const demoStudents = [
      { name: 'Muhammed Adil', roll: 'BS3-01', present: allPresent },
      { name: 'Abdulla Midlaj', roll: 'BS3-02', present: allPresent && !oneAbsent },
      { name: 'Salmanul Faris', roll: 'BS3-03', present: allPresent },
    ]
    return (
      <div className="flex h-full flex-col justify-between p-3 text-white">
        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[10px] font-bold text-[#38BDF8]">
              Period Attendance • Class BS 3
            </span>
            <span className="rounded-md bg-white/10 px-1.5 py-0.5 text-[9px] text-slate-200">
              Today
            </span>
          </div>

          <div className="mb-2.5 grid grid-cols-5 gap-1">
            {['P1', 'P2', 'P3', 'P4', 'P5'].map((p, i) => (
              <div
                key={p}
                className={cn(
                  'rounded-lg py-1 text-center text-[9.5px] font-bold transition-all',
                  i === 2
                    ? 'bg-[#0095F6] text-white ring-2 ring-[#38BDF8]/60'
                    : 'bg-white/[0.07] text-slate-300',
                )}
              >
                {p}
              </div>
            ))}
          </div>

          <div className="mb-2 flex items-center gap-1.5">
            <div
              className={cn(
                'flex-1 rounded-xl px-2.5 py-1.5 text-center text-[10px] font-bold transition-all',
                step === 1
                  ? 'bg-emerald-500 text-white ring-2 ring-white/70'
                  : 'bg-emerald-500/20 text-emerald-300',
              )}
            >
              ✓ Mark All Present
            </div>
            <div className="rounded-xl bg-red-500/15 px-2 py-1.5 text-[9.5px] font-semibold text-red-300">
              Class Not Held
            </div>
          </div>

          <div className="space-y-1.5">
            {demoStudents.map((st, idx) => (
              <div
                key={st.roll}
                className={cn(
                  'flex items-center justify-between rounded-xl border px-2.5 py-1.5 transition-all',
                  idx === 1 && step === 2
                    ? 'border-red-400/70 bg-red-500/20'
                    : st.present
                      ? 'border-emerald-500/30 bg-emerald-500/10'
                      : 'border-white/10 bg-white/[0.04]',
                )}
              >
                <div>
                  <p className="text-[10.5px] font-semibold text-white">{st.name}</p>
                  <p className="text-[8.5px] text-slate-400">{st.roll}</p>
                </div>
                <span
                  className={cn(
                    'rounded-lg px-2 py-0.5 text-[9px] font-bold',
                    idx === 1 && oneAbsent
                      ? 'bg-red-500 text-white'
                      : st.present
                        ? 'bg-emerald-500 text-white'
                        : 'bg-white/10 text-slate-300',
                  )}
                >
                  {idx === 1 && oneAbsent ? 'Absent' : st.present ? 'Present' : 'Pending'}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div
          className={cn(
            'mt-2 flex h-8 items-center justify-center gap-1.5 rounded-xl text-[10.5px] font-bold transition-all',
            synced
              ? 'bg-emerald-500 text-white shadow-lg shadow-emerald-500/30'
              : 'bg-[#0095F6] text-white',
          )}
        >
          <CheckCircle2 className="size-3.5" />
          <span>{synced ? 'Saved & Synced to Cloud ✓' : 'Save & Sync Attendance'}</span>
        </div>
      </div>
    )
  }

  if (scene === 'profile') {
    return (
      <div className="flex h-full flex-col justify-between p-3 text-white">
        <div className="flex items-center justify-between border-b border-white/10 pb-2">
          <span className="text-[10.5px] font-bold text-white">ICS Academy</span>
          <div
            className={cn(
              'flex size-7 items-center justify-center rounded-full bg-gradient-to-tr from-[#7C3AED] to-[#0095F6] text-[10px] font-bold transition-all',
              step === 0 && 'ring-2 ring-white scale-110',
            )}
          >
            {role === 'usthad' ? 'US' : role === 'manager' ? 'MG' : 'ST'}
          </div>
        </div>

        <div className="my-2 rounded-2xl border border-white/10 bg-[#121922] p-3">
          <div className="flex items-center gap-2.5">
            <div
              className={cn(
                'relative flex size-11 items-center justify-center rounded-full bg-gradient-to-tr from-[#0095F6] to-cyan-400 text-xs font-bold',
                step === 1 && 'ring-2 ring-cyan-300',
              )}
            >
              <span>ICS</span>
              <span className="absolute -right-0.5 -bottom-0.5 flex size-4 items-center justify-center rounded-full bg-white text-slate-900">
                <Camera className="size-2.5" />
              </span>
            </div>
            <div>
              <p className="text-[11px] font-bold text-white">
                {englishRoleLabel} Profile
              </p>
              <p className="text-[9px] text-emerald-400">● In Campus • Active</p>
            </div>
          </div>

          <div className="mt-3 space-y-1.5 text-[9.5px]">
            <div className="flex items-center justify-between rounded-lg bg-white/[0.05] px-2.5 py-1.5">
              <span className="flex items-center gap-1 text-slate-300">
                <KeyRound className="size-3 text-amber-400" /> Password
              </span>
              <span
                className={cn(
                  'rounded-md px-2 py-0.5 font-bold transition-all',
                  step === 2
                    ? 'bg-amber-500 text-slate-950 scale-105'
                    : 'bg-[#0095F6]/20 text-[#38BDF8]',
                )}
              >
                {step >= 2 ? 'Saved ✓' : 'Edit Password'}
              </span>
            </div>
            <div
              className={cn(
                'flex items-center justify-between rounded-lg px-2.5 py-1.5 transition-all',
                step === 3
                  ? 'bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-400/50'
                  : 'bg-white/[0.05] text-slate-300',
              )}
            >
              <span>Live Campus Status</span>
              <span className="font-bold text-emerald-400">Encrypted ✓</span>
            </div>
          </div>
        </div>

        <div className="rounded-xl bg-white/[0.06] px-2.5 py-1.5 text-center text-[9.5px] text-slate-300">
          Profile &amp; Account Security
        </div>
      </div>
    )
  }

  if (scene === 'notices' || scene === 'holiday-notice') {
    const isHoliday = scene === 'holiday-notice'
    return (
      <div className="flex h-full flex-col justify-between p-3 text-white">
        <div className="flex items-center justify-between border-b border-white/10 pb-2">
          <span className="text-[10.5px] font-bold">
            {isHoliday ? 'Holiday & Notice Control' : 'Campus Notice Board'}
          </span>
          <span
            className={cn(
              'flex size-6 items-center justify-center rounded-full bg-[#0095F6]/20 text-[#38BDF8]',
              step === 0 && 'ring-2 ring-[#38BDF8]',
            )}
          >
            <Bell className="size-3.5" />
          </span>
        </div>

        <div className="my-2 space-y-2">
          <div
            className={cn(
              'rounded-xl border p-2.5 transition-all',
              (isHoliday && step === 0) || (!isHoliday && step === 1)
                ? 'border-amber-400/60 bg-amber-500/20'
                : 'border-white/10 bg-white/[0.05]',
            )}
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold text-amber-300">
                {isHoliday ? 'Official Holiday Mode' : 'Push Notifications'}
              </span>
              <span className="rounded-full bg-emerald-500 px-2 py-0.5 text-[8.5px] font-bold text-white">
                {step >= 1 ? 'ON' : 'Enable Alerts'}
              </span>
            </div>
            <p className="mt-1 text-[9px] text-slate-300">
              {isHoliday
                ? 'Auto-silences all class alarms & adjusts monthly working days.'
                : 'Receive instant campus alerts even when the app is closed.'}
            </p>
          </div>

          <div
            className={cn(
              'rounded-xl border p-2.5 transition-all',
              step >= 2
                ? 'border-[#0095F6]/60 bg-[#0095F6]/15'
                : 'border-white/10 bg-white/[0.04]',
            )}
          >
            <p className="text-[10px] font-bold text-[#60B6FF]">
              Principal Notice • Just now
            </p>
            <p className="mt-0.5 text-[9.5px] text-slate-200">
              Morning campus assembly starts tomorrow at 9:00 AM sharp.
            </p>
          </div>
        </div>

        <div
          className={cn(
            'rounded-xl py-2 text-center text-[10px] font-bold transition-all',
            step >= 2 ? 'bg-emerald-500 text-white' : 'bg-[#0095F6] text-white',
          )}
        >
          {isHoliday
            ? step >= 2
              ? 'Broadcast Push Sent to All ✓'
              : 'Publish & Broadcast Notice'
            : 'All Notices Up to Date ✓'}
        </div>
      </div>
    )
  }

  if (scene === 'attendance') {
    return (
      <div className="flex h-full flex-col justify-between p-3 text-white">
        <div className="flex items-center justify-between">
          <span className="text-[10.5px] font-bold text-[#38BDF8]">
            Monthly &amp; Period Attendance
          </span>
          <span className="rounded-lg bg-white/10 px-2 py-0.5 text-[9px]">
            December
          </span>
        </div>

        <div className="my-2 grid grid-cols-2 gap-2">
          <div
            className={cn(
              'rounded-xl border p-2.5 text-center transition-all',
              step === 1
                ? 'border-emerald-400 bg-emerald-500/20'
                : 'border-white/10 bg-white/[0.05]',
            )}
          >
            <p className="font-mono text-lg font-bold text-emerald-400">94%</p>
            <p className="text-[8.5px] text-slate-300">Monthly Rate</p>
          </div>
          <div className="rounded-xl border border-white/10 bg-white/[0.05] p-2.5 text-center">
            <p className="font-mono text-lg font-bold text-[#38BDF8]">22</p>
            <p className="text-[8.5px] text-slate-300">Working Days</p>
          </div>
        </div>

        <div
          className={cn(
            'rounded-xl border p-2.5 transition-all',
            step === 2
              ? 'border-[#0095F6]/70 bg-[#0095F6]/15'
              : 'border-white/10 bg-white/[0.04]',
          )}
        >
          <p className="mb-1.5 text-[9.5px] font-semibold text-slate-200">
            Today&apos;s Periods (1 – 9)
          </p>
          <div className="grid grid-cols-9 gap-1">
            {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((p) => (
              <span
                key={p}
                className={cn(
                  'flex h-6 items-center justify-center rounded-md text-[9px] font-bold',
                  p === 6
                    ? 'bg-red-500/80 text-white'
                    : 'bg-emerald-500/80 text-white',
                )}
              >
                {p}
              </span>
            ))}
          </div>
        </div>

        <div className="mt-2 flex items-center justify-between rounded-xl bg-emerald-500/15 px-2.5 py-1.5 text-[9.5px] text-emerald-300">
          <span>Exam Eligibility (75%+)</span>
          <span className="font-bold">Eligible ✓</span>
        </div>
      </div>
    )
  }

  if (scene === 'leave') {
    return (
      <div className="flex h-full flex-col justify-between p-3 text-white">
        <div className="flex items-center justify-between">
          <span className="text-[10.5px] font-bold text-amber-300">
            Leave &amp; Return Register
          </span>
          <CalendarOff className="size-4 text-amber-400" />
        </div>

        <div className="my-2 space-y-2">
          <div
            className={cn(
              'rounded-xl border p-2.5 transition-all',
              step === 0
                ? 'border-amber-400/70 bg-amber-500/20'
                : 'border-white/10 bg-white/[0.05]',
            )}
          >
            <div className="flex items-center justify-between">
              <span className="text-[10.5px] font-bold">Muhammed Adil (BS 3)</span>
              <span className="rounded-md bg-amber-500/25 px-1.5 py-0.5 text-[8.5px] font-bold text-amber-300">
                {step >= 1 ? 'Returned ✓' : 'On Leave'}
              </span>
            </div>
            <p className="mt-1 text-[9px] text-slate-300">
              Reason: Home Leave • Left: 10:15 AM
            </p>
          </div>

          <div
            className={cn(
              'flex items-center justify-between rounded-xl border px-2.5 py-2 transition-all',
              step === 1
                ? 'border-emerald-400 bg-emerald-500/20'
                : 'border-white/10 bg-white/[0.04]',
            )}
          >
            <span className="text-[9.5px] text-slate-200">
              Returned at: 04:30 PM
            </span>
            <span className="rounded-lg bg-emerald-500 px-2 py-0.5 text-[9px] font-bold text-white">
              Mark Returned
            </span>
          </div>
        </div>

        <div
          className={cn(
            'rounded-xl py-2 text-center text-[10px] font-bold transition-all',
            step >= 2 ? 'bg-[#0095F6] text-white' : 'bg-white/10 text-slate-200',
          )}
        >
          {step >= 2 ? 'Synced to Cloud Leave Register ✓' : 'View Leave History'}
        </div>
      </div>
    )
  }

  if (scene === 'messenger') {
    return (
      <div className="flex h-full flex-col justify-between p-3 text-white">
        <div className="flex items-center justify-between border-b border-white/10 pb-2">
          <div className="flex items-center gap-2">
            <span className="flex size-6 items-center justify-center rounded-full bg-[#0095F6] text-[9px] font-bold">
              BS3
            </span>
            <div>
              <p className="text-[10px] font-bold">Class BS 3 Group • Live</p>
              <p className="text-[8px] text-emerald-400">● 18 members online</p>
            </div>
          </div>
          <span
            className={cn(
              'rounded-lg p-1 text-slate-300',
              step === 3 && 'bg-amber-500/30 text-amber-300 ring-1 ring-amber-400',
            )}
          >
            <Lock className="size-3.5" />
          </span>
        </div>

        <div className="my-2 flex-1 space-y-1.5">
          <div className="max-w-[82%] rounded-2xl rounded-tl-sm bg-white/10 px-2.5 py-1.5 text-[9.5px]">
            <p className="text-[8px] font-bold text-[#38BDF8]">Class Usthad</p>
            <p>Please revise today&apos;s Fathul Mueen notes before class.</p>
          </div>

          {step >= 1 && (
            <div className="ml-auto max-w-[80%] rounded-2xl rounded-tr-sm bg-[#0095F6] px-2.5 py-1.5 text-[9.5px] text-white animate-in fade-in-0">
              <p className="flex items-center gap-1">
                <Mic className="size-3" /> Voice Note (0:14)
              </p>
            </div>
          )}

          {step >= 2 && (
            <div className="ml-auto max-w-[78%] rounded-2xl rounded-tr-sm bg-emerald-600 px-2.5 py-1.5 text-[9.5px] text-white animate-in fade-in-0">
              Insha Allah Usthad ✓✓
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1.5">
          <span className="flex-1 text-[9.5px] text-slate-300">Type a message...</span>
          <Mic className={cn('size-3.5', step === 1 ? 'text-cyan-300 scale-125' : 'text-slate-300')} />
          <span className="flex size-6 items-center justify-center rounded-full bg-[#0095F6] text-white">
            <Send className="size-3" />
          </span>
        </div>
      </div>
    )
  }

  if (scene === 'ai') {
    return (
      <div className="flex h-full flex-col justify-between p-3 text-white">
        <div className="flex items-center justify-between border-b border-white/10 pb-2">
          <span className="flex items-center gap-1.5 text-[10.5px] font-bold text-[#A78BFA]">
            <Sparkles className="size-3.5" /> AI Study Mentor
          </span>
          <span
            className={cn(
              'rounded-full px-2 py-0.5 text-[8.5px] font-bold',
              step >= 0 ? 'bg-emerald-500/20 text-emerald-300' : 'bg-white/10',
            )}
          >
            Turath ON
          </span>
        </div>

        <div className="my-2 space-y-2">
          <div
            className={cn(
              'rounded-xl border px-2.5 py-2 text-[9.5px] transition-all',
              step === 1
                ? 'border-cyan-400 bg-cyan-500/20'
                : 'border-white/10 bg-white/[0.06]',
            )}
          >
            <p className="text-[8.5px] font-bold text-cyan-300">Kitab Page Scan</p>
            <p className="mt-0.5 text-slate-200">
              Explain Fathul Mueen — Babul Wudu with Shafi&apos;i references
            </p>
          </div>

          <div className="rounded-xl border border-[#7C3AED]/40 bg-[#7C3AED]/15 p-2.5 text-[9.5px]">
            <p className="font-bold text-[#C4B5FD]">AI Mentor (Turath Verified):</p>
            <p className="mt-1 text-slate-200">
              The 6 obligatory pillars (Fard) of Wudu according to Imam al-Shafi&apos;i...
            </p>
            <div
              className={cn(
                'mt-2 inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[9px] font-bold transition-all',
                step === 3
                  ? 'bg-[#0095F6] text-white ring-2 ring-white/70'
                  : 'bg-white/10 text-[#60B6FF]',
              )}
            >
              <Download className="size-3" /> Study Note PDF
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between rounded-full bg-white/10 px-3 py-1.5 text-[9.5px] text-slate-300">
          <Camera className="size-3.5 text-cyan-300" />
          <span>Ask AI Study Mentor...</span>
          <Mic className={cn('size-3.5', step === 2 ? 'text-amber-300 scale-125' : 'text-slate-300')} />
        </div>
      </div>
    )
  }

  if (scene === 'library') {
    return (
      <div className="flex h-full flex-col justify-between p-3 text-white">
        <div className="flex items-center justify-between border-b border-white/10 pb-2">
          <span className="flex items-center gap-1.5 text-[10.5px] font-bold text-[#38BDF8]">
            <Library className="size-3.5" /> Digital Library &amp; Results
          </span>
        </div>

        <div className="my-2 space-y-2">
          <div
            className={cn(
              'rounded-xl border p-2 transition-all',
              step === 0 ? 'border-[#0095F6] bg-[#0095F6]/20' : 'border-white/10 bg-white/[0.05]',
            )}
          >
            <p className="text-[10px] font-bold">Class Timetable (9 Periods)</p>
            <p className="text-[8.5px] text-slate-300">P1 Tafsir • P2 Fiqh • P3 Nahw</p>
          </div>

          <div
            className={cn(
              'flex items-center justify-between rounded-xl border p-2 transition-all',
              step === 1 ? 'border-cyan-400 bg-cyan-500/20' : 'border-white/10 bg-white/[0.05]',
            )}
          >
            <div>
              <p className="font-arabic text-[11px] font-bold">فتح المعين (PDF)</p>
              <p className="text-[8.5px] text-slate-300">Digital Kitab • Read in App</p>
            </div>
            <BookOpen className="size-4 text-cyan-300" />
          </div>

          <div
            className={cn(
              'flex items-center justify-between rounded-xl border p-2 transition-all',
              step >= 2 ? 'border-amber-400 bg-amber-500/20' : 'border-white/10 bg-white/[0.05]',
            )}
          >
            <div>
              <p className="text-[10px] font-bold text-amber-300">Exam Results Portal</p>
              <p className="text-[8.5px] text-slate-300">Grade: A+ (92%) • Published</p>
            </div>
            <Award className="size-4 text-amber-300" />
          </div>
        </div>

        <div className="rounded-xl bg-white/10 py-1.5 text-center text-[9.5px] text-slate-200">
          ICS Academy Digital Resource Hub
        </div>
      </div>
    )
  }

  if (scene === 'syllabus') {
    const pct = step >= 2 ? 78 : step === 1 ? 65 : 52
    return (
      <div className="flex h-full flex-col justify-between p-3 text-white">
        <div className="flex items-center justify-between">
          <span className="text-[10.5px] font-bold text-[#38BDF8]">
            Monthly Syllabus Tracker
          </span>
          <span className="rounded-md bg-emerald-500/20 px-2 py-0.5 text-[9px] font-bold text-emerald-300">
            {pct}% Done
          </span>
        </div>

        <div className="my-2 space-y-2">
          <div className="rounded-xl border border-white/10 bg-white/[0.05] p-2.5">
            <div className="flex items-center justify-between text-[10px]">
              <span className="font-bold">
                <span className="font-arabic">فتح المعين</span> — BS 3
              </span>
              <span className="font-mono text-[#38BDF8]">{pct} / 100 pgs</span>
            </div>
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-white/10">
              <div
                style={{ width: `${pct}%` }}
                className="h-full rounded-full bg-gradient-to-r from-[#0095F6] to-emerald-400 transition-all duration-500"
              />
            </div>
            <div className="mt-1.5 flex justify-between text-[8.5px] text-slate-300">
              <span>Completed: {pct}</span>
              <span>Remaining: {100 - pct}</span>
            </div>
          </div>

          <div className="rounded-xl border border-white/10 bg-white/[0.04] p-2 text-[9.5px] text-slate-200">
            <span className="font-arabic font-bold text-amber-300">تفسير الجلالين</span>
            <span>: 48 / 80 pgs (60%)</span>
          </div>
        </div>

        <div
          className={cn(
            'rounded-xl py-2 text-center text-[10px] font-bold transition-all',
            step >= 2 ? 'bg-emerald-500 text-white' : 'bg-[#0095F6] text-white',
          )}
        >
          {step >= 2 ? 'Syllabus Progress Saved ✓' : 'Update Monthly Syllabus'}
        </div>
      </div>
    )
  }

  if (scene === 'live-monitor') {
    const classes = [
      { cls: 'BS 1', stat: '9/9', ok: true },
      { cls: 'BS 2', stat: '8/9', ok: true },
      { cls: 'BS 3', stat: '9/9', ok: true },
      { cls: 'BS 4', stat: 'Pending', ok: false },
      { cls: 'BS 5', stat: '9/9', ok: true },
      { cls: 'D 1', stat: '9/9', ok: true },
    ]
    return (
      <div className="flex h-full flex-col justify-between p-3 text-white">
        <div className="flex items-center justify-between">
          <span className="text-[10.5px] font-bold text-emerald-400">
            ● 11-Class Live Monitor
          </span>
          <span className="rounded-md bg-white/10 px-1.5 py-0.5 text-[9px]">
            181 Students
          </span>
        </div>

        <div className="my-2 grid grid-cols-3 gap-1.5 text-center">
          <div className="rounded-lg bg-emerald-500/20 py-1.5">
            <p className="font-mono text-xs font-bold text-emerald-300">172</p>
            <p className="text-[8px] text-slate-300">Present</p>
          </div>
          <div className="rounded-lg bg-amber-500/20 py-1.5">
            <p className="font-mono text-xs font-bold text-amber-300">7</p>
            <p className="text-[8px] text-slate-300">On Leave</p>
          </div>
          <div className="rounded-lg bg-red-500/20 py-1.5">
            <p className="font-mono text-xs font-bold text-red-300">2</p>
            <p className="text-[8px] text-slate-300">Absent</p>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          {classes.map((c, idx) => (
            <div
              key={c.cls}
              className={cn(
                'rounded-xl border px-2 py-1.5 text-center transition-all',
                idx === 2 && step >= 2
                  ? 'border-[#0095F6] bg-[#0095F6]/25 scale-105'
                  : c.ok
                    ? 'border-emerald-500/30 bg-emerald-500/10'
                    : 'border-amber-500/40 bg-amber-500/15',
              )}
            >
              <p className="text-[10px] font-bold">{c.cls}</p>
              <p className="text-[8.5px] text-slate-300">{c.stat}</p>
            </div>
          ))}
        </div>

        <div className="mt-2 rounded-xl bg-white/10 py-1.5 text-center text-[9.5px] text-[#60B6FF]">
          Tap any class card for live period report
        </div>
      </div>
    )
  }

  if (scene === 'substitute') {
    return (
      <div className="flex h-full flex-col justify-between p-3 text-white">
        <div className="flex items-center justify-between">
          <span className="text-[10.5px] font-bold text-red-300">
            Unheld Period / Substitute
          </span>
          <ShieldCheck className="size-4 text-[#38BDF8]" />
        </div>

        <div className="my-2 space-y-2">
          <div
            className={cn(
              'rounded-xl border p-2.5 transition-all',
              step === 0
                ? 'border-red-400 bg-red-500/20'
                : 'border-white/10 bg-white/[0.05]',
            )}
          >
            <p className="text-[10px] font-bold text-red-300">
              Class BS 2 • Period 4 (Class Not Held)
            </p>
            <p className="mt-0.5 text-[9px] text-slate-300">
              Reason: Usthad On Leave • Principal Alerted
            </p>
          </div>

          <div
            className={cn(
              'rounded-xl border p-2.5 transition-all',
              step >= 1
                ? 'border-amber-400 bg-amber-500/20'
                : 'border-white/10 bg-white/[0.04]',
            )}
          >
            <p className="text-[9.5px] font-bold text-amber-300">
              Assign Substitute Usthad:
            </p>
            <p className="mt-1 text-[10px] font-semibold text-white">
              {step >= 1 ? 'Usthad Abdul Hakeem Saqafi ✓' : 'Select available Usthad'}
            </p>
          </div>
        </div>

        <div
          className={cn(
            'rounded-xl py-2 text-center text-[10px] font-bold transition-all',
            step >= 2 ? 'bg-emerald-500 text-white' : 'bg-[#0095F6] text-white',
          )}
        >
          {step >= 2
            ? 'Substitute Assigned & Notified ✓'
            : 'Assign Substitute & Notify'}
        </div>
      </div>
    )
  }

  if (scene === 'roster' || scene === 'directory') {
    return (
      <div className="flex h-full flex-col justify-between p-3 text-white">
        <div className="flex items-center justify-between">
          <span className="text-[10.5px] font-bold text-[#38BDF8]">
            {scene === 'roster' ? 'Class Roster & Parent PDF' : 'Academy Directory'}
          </span>
          <Users className="size-4 text-[#38BDF8]" />
        </div>

        <div className="my-2 space-y-1.5">
          {[
            { name: 'Muhammed Adil', sub: 'Class BS 3 • Attendance 96%', id: 'ICS-104' },
            { name: 'Usthad Yasir Ahsani', sub: 'Class Usthad • UST-03', id: 'Staff' },
          ].map((item, idx) => (
            <div
              key={item.id}
              className={cn(
                'flex items-center justify-between rounded-xl border px-2.5 py-2 transition-all',
                idx === 0 && step >= 1
                  ? 'border-[#0095F6] bg-[#0095F6]/20'
                  : 'border-white/10 bg-white/[0.05]',
              )}
            >
              <div>
                <p className="text-[10px] font-bold">{item.name}</p>
                <p className="text-[8.5px] text-slate-300">{item.sub}</p>
              </div>
              <span className="rounded-lg bg-white/10 px-2 py-0.5 text-[8.5px] font-semibold">
                {scene === 'directory' && step >= 1 ? 'Reset Pass' : item.id}
              </span>
            </div>
          ))}
        </div>

        <div
          className={cn(
            'flex items-center justify-center gap-1.5 rounded-xl py-2 text-[10px] font-bold transition-all',
            step >= 2 ? 'bg-amber-500 text-slate-950' : 'bg-[#0095F6] text-white',
          )}
        >
          <FileText className="size-3.5" />
          <span>
            {scene === 'roster'
              ? 'Download Parent Progress PDF'
              : 'Admissions • Timetable • Reset Pass'}
          </span>
        </div>
      </div>
    )
  }

  if (scene === 'leadership' || scene === 'timetable-pdf' || scene === 'workspace-switch') {
    return (
      <div className="flex h-full flex-col justify-between p-3 text-white">
        <div className="flex items-center justify-between border-b border-white/10 pb-2">
          <span className="flex items-center gap-1.5 text-[10.5px] font-bold text-amber-300">
            <Building2 className="size-3.5" /> Institution Dashboard
          </span>
          <span className="rounded-md bg-amber-500/20 px-1.5 py-0.5 text-[8.5px] font-bold text-amber-300">
            Manager
          </span>
        </div>

        <div className="my-2 space-y-1.5">
          {scene === 'leadership' && (
            <>
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-2">
                <p className="text-[9px] text-amber-300">Principal</p>
                <p className="text-[10.5px] font-bold">Usthad Abdul Gafoor Saqafi</p>
              </div>
              <div
                className={cn(
                  'rounded-xl border p-2 transition-all',
                  step >= 1
                    ? 'border-[#0095F6] bg-[#0095F6]/20'
                    : 'border-white/10 bg-white/[0.05]',
                )}
              >
                <p className="text-[9px] text-[#38BDF8]">Swadr &amp; Staff Secretary</p>
                <p className="text-[10.5px] font-bold">Save Appointment ✓</p>
              </div>
            </>
          )}

          {scene === 'timetable-pdf' && (
            <>
              <div className="rounded-xl border border-white/10 bg-white/[0.05] p-2.5">
                <p className="text-[10px] font-bold text-white">
                  Master Timetable (11 Classes)
                </p>
                <p className="mt-0.5 text-[8.5px] text-slate-300">
                  Arabic Kitab Titles • Print-Ready A4 PDF
                </p>
              </div>
              <div
                className={cn(
                  'flex items-center justify-between rounded-xl border p-2.5 transition-all',
                  step >= 1
                    ? 'border-amber-400 bg-amber-500/20'
                    : 'border-white/10 bg-white/[0.04]',
                )}
              >
                <span className="text-[9.5px] font-bold">Download Briefing PDF</span>
                <Download className="size-3.5 text-amber-300" />
              </div>
            </>
          )}

          {scene === 'workspace-switch' && (
            <>
              <div className="rounded-xl border border-white/10 bg-white/[0.05] p-2">
                <p className="text-[9.5px] font-bold text-amber-300">
                  Usthad Alavudheen Ahsani
                </p>
                <p className="text-[8.5px] text-slate-300">
                  Assistant Manager • Class Usthad
                </p>
              </div>
              <div
                className={cn(
                  'rounded-xl p-2.5 text-center text-[10px] font-bold transition-all',
                  step >= 2
                    ? 'bg-[#0095F6] text-white ring-2 ring-white/70'
                    : 'bg-amber-500/25 text-amber-200',
                )}
              >
                Switch to My Class Usthad Workspace
              </div>
            </>
          )}
        </div>

        <div className="rounded-xl bg-emerald-500/20 py-1.5 text-center text-[9.5px] font-bold text-emerald-300">
          {step >= 2 ? 'Live Cloud Sync Complete ✓' : 'ICS Academy Management Control'}
        </div>
      </div>
    )
  }

  return null
}

function InteractivePhoneVideoStage({
  chapter,
  role,
  activeStepIndex,
  isPlaying,
  isLoadingAudio,
  isMuted,
  progressPercent,
  onTogglePlay,
  onReplay,
  onToggleMute,
  onSeekStep,
}: {
  chapter: GuideChapter
  role: GuideRole
  activeStepIndex: number
  isPlaying: boolean
  isLoadingAudio: boolean
  isMuted: boolean
  progressPercent: number
  onTogglePlay: () => void
  onReplay: () => void
  onToggleMute: () => void
  onSeekStep: (idx: number) => void
}) {
  const activeSpot = chapter.hotspots[activeStepIndex] ?? chapter.hotspots[0]
  const elapsedSec = Math.round((progressPercent / 100) * chapter.durationSec)

  return (
    <div className="relative flex flex-col overflow-hidden rounded-[26px] border border-white/10 bg-gradient-to-b from-[#070B10] via-[#0B111A] to-[#05080D] p-3.5 text-white shadow-2xl">
      {/* Video Top Status Header */}
      <div className="mb-2.5 flex items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-1.5">
          <span
            className={cn(
              'size-2 rounded-full',
              isPlaying ? 'bg-emerald-400 animate-ping' : 'bg-slate-500',
            )}
          />
          <span className="font-malayalam text-[10px] font-semibold text-slate-300">
            {isLoadingAudio
              ? 'Orbit വോയിസ് ലോഡ് ചെയ്യുന്നു…'
              : isPlaying
                ? 'Orbit വോയിസ് • പ്ലേ ചെയ്യുന്നു'
                : 'വീഡിയോ ഡെമോ • Orbit'}
          </span>
        </div>
        <span className="font-mono text-[10px] text-slate-400">
          {formatVideoTime(elapsedSec)} / {formatVideoTime(chapter.durationSec)}
        </span>
      </div>

      {/* Simulated Smartphone Screen Canvas */}
      <div className="relative mx-auto aspect-[9/12] w-full max-w-[290px] overflow-hidden rounded-[22px] border-[3px] border-slate-700/80 bg-[#0A0F16] shadow-inner">
        {/* Top Phone Notch Bar */}
        <div className="flex items-center justify-between bg-black/50 px-3 py-1 text-[8.5px] font-mono text-slate-400">
          <span>9:41</span>
          <span className="h-1.5 w-10 rounded-full bg-slate-700" />
          <span>5G 100%</span>
        </div>

        {/* Live Simulated App Content */}
        <div className="relative h-[calc(100%-56px)]">
          <SimulatedAppViewport
            scene={chapter.scene}
            step={activeStepIndex}
            role={role}
          />

          {/* Animated Touch Pointer & Ripple */}
          <div
            style={{
              left: `${activeSpot.pointerX}%`,
              top: `${activeSpot.pointerY}%`,
            }}
            className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-1/2 transition-all duration-700 ease-out"
          >
            <span className="absolute -inset-3 rounded-full bg-[#0095F6]/35 animate-ping" />
            <span className="relative flex size-6 items-center justify-center rounded-full border-2 border-white bg-[#0095F6] text-[9px] font-bold text-white shadow-lg">
              {activeSpot.stepNumber}
            </span>
          </div>
        </div>

        {/* Malayalam Video Closed-Caption Subtitle Bar */}
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black via-black/95 to-black/70 px-2.5 py-2 text-center">
          <p className="font-malayalam text-[10.5px] font-medium leading-snug text-white">
            {activeSpot.videoCaption}
          </p>
        </div>
      </div>

      {/* Interactive Video Scrubber + Step Dots */}
      <div className="mt-3 space-y-2 px-1">
        <div className="relative h-2 w-full overflow-hidden rounded-full bg-white/10">
          <div
            style={{ width: `${progressPercent}%` }}
            className="h-full rounded-full bg-gradient-to-r from-[#7C3AED] via-[#4F46E5] to-[#0095F6] transition-all duration-300"
          />
        </div>

        <div className="flex items-center justify-between gap-1">
          {chapter.hotspots.map((spot, idx) => (
            <button
              key={spot.id}
              type="button"
              onClick={() => onSeekStep(idx)}
              className={cn(
                'flex-1 rounded-lg py-1 text-[10px] font-bold transition-all',
                idx === activeStepIndex
                  ? 'bg-[#0095F6] text-white'
                  : 'bg-white/[0.06] text-slate-400 hover:bg-white/15 hover:text-white',
              )}
            >
              {GUIDE_UI_TEXT.stepPrefix} {spot.stepNumber}
            </button>
          ))}
        </div>

        {/* Video Transport Controls */}
        <div className="flex items-center justify-between gap-2 pt-1">
          <button
            type="button"
            onClick={onTogglePlay}
            className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#0095F6] px-3 text-xs font-bold text-white transition-transform hover:bg-[#0077CC] active:scale-95"
          >
            {isLoadingAudio ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : isPlaying ? (
              <Pause className="size-4" aria-hidden="true" />
            ) : (
              <Play className="size-4" aria-hidden="true" />
            )}
            <span className="font-malayalam">
              {isPlaying ? GUIDE_UI_TEXT.pauseVideo : GUIDE_UI_TEXT.playVideo}
            </span>
          </button>

          <button
            type="button"
            onClick={onReplay}
            title={GUIDE_UI_TEXT.replay}
            aria-label={GUIDE_UI_TEXT.replay}
            className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-white/10 text-white transition-colors hover:bg-white/20"
          >
            <RotateCcw className="size-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onToggleMute}
            title={isMuted ? GUIDE_UI_TEXT.unmute : GUIDE_UI_TEXT.mute}
            aria-label={isMuted ? GUIDE_UI_TEXT.unmute : GUIDE_UI_TEXT.mute}
            className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-white/10 text-white transition-colors hover:bg-white/20"
          >
            {isMuted ? (
              <VolumeX className="size-4 text-red-400" aria-hidden="true" />
            ) : (
              <Volume2 className="size-4 text-[#38BDF8]" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>
    </div>
  )
}

// =========================================================================
// TRIGGER BUTTON & MODAL
// =========================================================================

export function AppVideoGuideTriggerButton({
  initialRole,
  className,
}: {
  initialRole: GuideRole
  className?: string
}) {
  const [open, setOpen] = useState(false)

  return (
    <>
      <button
        type="button"
        onClick={() => {
          unlockAndroidAudioOnGesture()
          setOpen(true)
        }}
        className={cn(
          'inline-flex h-10 items-center gap-2 rounded-full bg-gradient-to-r from-[#7C3AED] via-[#4F46E5] to-[#0095F6] px-4 text-xs font-bold text-white shadow-sm transition-all active:scale-95',
          className,
        )}
      >
        <PlayCircle className="size-4 shrink-0" aria-hidden="true" />
        <span className="font-malayalam">{GUIDE_UI_TEXT.triggerTitle}</span>
      </button>

      {open ? (
        <AppVideoGuideModal
          initialRole={initialRole}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  )
}

export function AppVideoGuideModal({
  onClose,
  initialRole = 'student',
}: {
  onClose: () => void
  initialRole?: GuideRole
}) {
  const [mounted, setMounted] = useState(false)
  const [activeRole, setActiveRole] = useState<GuideRole>(initialRole)
  const [chapterIndex, setChapterIndex] = useState(0)
  const [activeHotspotIndex, setActiveHotspotIndex] = useState(0)
  const [isPlaying, setIsPlaying] = useState(false)
  const [isLoadingAudio, setIsLoadingAudio] = useState(false)
  const [isMuted, setIsMuted] = useState(false)
  const [progressPercent, setProgressPercent] = useState(0)
  const [autoAdvanceChapters, setAutoAdvanceChapters] = useState(true)
  const [offlineSavedIds, setOfflineSavedIds] = useState<Set<string>>(new Set())
  const [isDownloadingPack, setIsDownloadingPack] = useState(false)
  const [packProgress, setPackProgress] = useState<{ done: number; total: number } | null>(null)
  const [packStatusNote, setPackStatusNote] = useState<string | null>(null)

  const audioRef = useRef<HTMLAudioElement | null>(null)
  const objectUrlRef = useRef<string | null>(null)
  const webAudioSourceRef = useRef<AudioBufferSourceNode | null>(null)
  const webAudioTimerRef = useRef<number | null>(null)
  const visualTimerRef = useRef<number | null>(null)
  const playSessionRef = useRef<number>(0)
  const cancelPackRef = useRef<boolean>(false)

  const chapters = useMemo(
    () => GUIDE_CHAPTERS_BY_ROLE[activeRole] ?? GUIDE_CHAPTERS_BY_ROLE.student,
    [activeRole],
  )
  const currentChapter = chapters[chapterIndex] ?? chapters[0]

  const stopAllAudioAndTimers = useCallback(() => {
    playSessionRef.current += 1
    if (visualTimerRef.current) {
      window.clearInterval(visualTimerRef.current)
      visualTimerRef.current = null
    }
    if (webAudioTimerRef.current) {
      window.clearInterval(webAudioTimerRef.current)
      webAudioTimerRef.current = null
    }
    if (webAudioSourceRef.current) {
      try {
        webAudioSourceRef.current.onended = null
        webAudioSourceRef.current.stop()
        webAudioSourceRef.current.disconnect()
      } catch {
        // Ignore already stopped source
      }
      webAudioSourceRef.current = null
    }
    if (audioRef.current) {
      try {
        audioRef.current.onended = null
        audioRef.current.onerror = null
        audioRef.current.ontimeupdate = null
        audioRef.current.pause()
      } catch {
        // Ignore pause error
      }
      audioRef.current = null
    }
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current)
      objectUrlRef.current = null
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel()
      } catch {
        // Ignore speechSynthesis cancel error
      }
    }
    setIsPlaying(false)
    setIsLoadingAudio(false)
  }, [])

  const startChapterNarration = useCallback(
    async (targetRole: GuideRole, targetIdx: number) => {
      stopAllAudioAndTimers()
      const sessionId = playSessionRef.current
      const roleChapters =
        GUIDE_CHAPTERS_BY_ROLE[targetRole] ?? GUIDE_CHAPTERS_BY_ROLE.student
      const chapter = roleChapters[targetIdx]
      if (!chapter) return

      setActiveHotspotIndex(0)
      setProgressPercent(4)
      setIsPlaying(true)

      const totalHotspots = Math.max(1, chapter.hotspots.length)
      const fallbackDurationMs = Math.max(12000, chapter.durationSec * 1000)
      const startedAt = Date.now()

      const handleChapterFinished = () => {
        if (sessionId !== playSessionRef.current) return
        if (visualTimerRef.current) {
          window.clearInterval(visualTimerRef.current)
          visualTimerRef.current = null
        }
        if (webAudioTimerRef.current) {
          window.clearInterval(webAudioTimerRef.current)
          webAudioTimerRef.current = null
        }
        setProgressPercent(100)
        setActiveHotspotIndex(totalHotspots - 1)
        setIsPlaying(false)
        if (autoAdvanceChapters && targetIdx + 1 < roleChapters.length) {
          window.setTimeout(() => {
            if (sessionId !== playSessionRef.current) return
            setChapterIndex(targetIdx + 1)
            void startChapterNarration(targetRole, targetIdx + 1)
          }, 1100)
        }
      }

      // Smooth visual video timeline fallback (runs while audio loads or when muted)
      visualTimerRef.current = window.setInterval(() => {
        if (sessionId !== playSessionRef.current) return
        const elapsedMs = Date.now() - startedAt
        const ratio = Math.min(1, elapsedMs / fallbackDurationMs)
        const pct = Math.max(4, Math.round(ratio * 100))
        setProgressPercent(pct)
        const idx = Math.min(totalHotspots - 1, Math.floor(ratio * totalHotspots))
        setActiveHotspotIndex(idx)
        if (ratio >= 1 && !audioRef.current && !webAudioSourceRef.current) {
          handleChapterFinished()
        }
      }, 250)

      if (isMuted) {
        return
      }

      setIsLoadingAudio(true)
      const clipId = `guide:${chapter.id}`
      const staticUrl = `/audio/orbit/guide/${chapter.id}.mp3`
      const ttsData = await fetchTtsSpeechAudio({
        text: chapter.voiceScript,
        language: 'ml',
        voiceName: 'Orbit',
        clipId,
        staticUrl,
      })

      if (sessionId !== playSessionRef.current) return
      setIsLoadingAudio(false)

      if (ttsData?.audioBase64) {
        setOfflineSavedIds((prev) => {
          if (prev.has(clipId)) return prev
          const next = new Set(prev)
          next.add(clipId)
          return next
        })
      }

      const scheduleNextPrefetch = () => {
        const nextChapter = roleChapters[targetIdx + 1]
        if (!nextChapter) return
        const nextClipId = `guide:${nextChapter.id}`
        window.setTimeout(() => {
          if (sessionId !== playSessionRef.current) return
          void fetchTtsSpeechAudio({
            text: nextChapter.voiceScript,
            language: 'ml',
            voiceName: 'Orbit',
            clipId: nextClipId,
            staticUrl: `/audio/orbit/guide/${nextChapter.id}.mp3`,
          }).then((res) => {
            if (res?.audioBase64) {
              setOfflineSavedIds((prev) => {
                if (prev.has(nextClipId)) return prev
                const next = new Set(prev)
                next.add(nextClipId)
                return next
              })
            }
          })
        }, 2800)
      }

      // Strictly enforce genuine Orbit male voice ONLY — never play fallback/female speechSynthesis
      if (
        ttsData?.audioBase64 &&
        ttsData.voiceUsed &&
        ttsData.voiceUsed.toLowerCase() === 'orbit'
      ) {
        const bytes = base64ToUint8Array(ttsData.audioBase64)

        try {
          const AudioCtxClass =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext?: typeof AudioContext })
              .webkitAudioContext
          if (AudioCtxClass) {
            if (!sharedAudioCtx) {
              sharedAudioCtx = new AudioCtxClass()
            }
            if (sharedAudioCtx.state === 'suspended') {
              await sharedAudioCtx.resume()
            }
            let decodedBuffer: AudioBuffer | null = null
            try {
              const copyBuf = bytes.buffer.slice(
                bytes.byteOffset,
                bytes.byteOffset + bytes.byteLength,
              )
              decodedBuffer = await sharedAudioCtx.decodeAudioData(copyBuf)
            } catch {
              decodedBuffer = decodePcmWavManual(sharedAudioCtx, bytes)
            }

            if (decodedBuffer && sessionId === playSessionRef.current) {
              if (visualTimerRef.current) {
                window.clearInterval(visualTimerRef.current)
                visualTimerRef.current = null
              }

              const source = sharedAudioCtx.createBufferSource()
              source.buffer = decodedBuffer
              source.connect(sharedAudioCtx.destination)
              webAudioSourceRef.current = source

              const durationSec = Math.max(0.5, decodedBuffer.duration)
              const startTime = sharedAudioCtx.currentTime
              webAudioTimerRef.current = window.setInterval(() => {
                if (!sharedAudioCtx || sessionId !== playSessionRef.current) return
                const elapsed = Math.max(0, sharedAudioCtx.currentTime - startTime)
                const pct = Math.min(100, Math.round((elapsed / durationSec) * 100))
                setProgressPercent(pct)
                const hotspotIdx = Math.min(
                  totalHotspots - 1,
                  Math.floor((elapsed / durationSec) * totalHotspots),
                )
                setActiveHotspotIndex(hotspotIdx)
              }, 200)

              source.onended = handleChapterFinished
              source.start(0)
              scheduleNextPrefetch()
              return
            }
          }
        } catch {
          // Fall through to HTMLAudioElement for the same Orbit audio buffer
        }

        try {
          if (visualTimerRef.current) {
            window.clearInterval(visualTimerRef.current)
            visualTimerRef.current = null
          }

          const blob = new Blob([bytes], { type: ttsData.mimeType || 'audio/wav' })
          const blobUrl = URL.createObjectURL(blob)
          objectUrlRef.current = blobUrl

          const audio = sharedUnlockedAudioEl ?? new Audio()
          audio.setAttribute('playsinline', 'true')
          audio.volume = 1
          audio.playbackRate = 1.0
          audio.src = blobUrl
          audioRef.current = audio
          audio.ontimeupdate = () => {
            if (audio.duration && Number.isFinite(audio.duration)) {
              const pct = Math.min(
                100,
                Math.round((audio.currentTime / audio.duration) * 100),
              )
              setProgressPercent(pct)
              const hotspotIdx = Math.min(
                totalHotspots - 1,
                Math.floor((audio.currentTime / audio.duration) * totalHotspots),
              )
              setActiveHotspotIndex(hotspotIdx)
            }
          }
          audio.onended = handleChapterFinished
          audio.onerror = handleChapterFinished
          await audio.play()
          scheduleNextPrefetch()
          return
        } catch {
          // Visual walkthrough continues silently with Malayalam captions — never use female browser speechSynthesis
        }
      }
    },
    [autoAdvanceChapters, isMuted, stopAllAudioAndTimers],
  )

  const refreshOfflineSavedStatus = useCallback(async () => {
    const allIds = ALL_GUIDE_ROLES.flatMap((r) =>
      (GUIDE_CHAPTERS_BY_ROLE[r] ?? []).map((c) => c.id),
    )
    const [dbIds, bundledIds] = await Promise.all([
      listOfflineSavedOrbitClipIds(),
      probeBundledGuideClipIds(allIds),
    ])
    const merged = new Set<string>()
    dbIds.forEach((id) => merged.add(id))
    bundledIds.forEach((id) => merged.add(id))
    setOfflineSavedIds(merged)
  }, [])

  const handleDownloadRoleOfflinePack = useCallback(async () => {
    if (isDownloadingPack) {
      cancelPackRef.current = true
      return
    }
    unlockAndroidAudioOnGesture()
    cancelPackRef.current = false
    setIsDownloadingPack(true)
    setPackStatusNote(null)

    const items = chapters.map((ch) => ({
      clipId: `guide:${ch.id}`,
      text: ch.voiceScript,
      language: 'ml' as const,
      staticUrl: `/audio/orbit/guide/${ch.id}.mp3`,
    }))
    setPackProgress({ done: 0, total: items.length })

    const res = await downloadOrbitOfflineVoicePack(items, {
      shouldCancel: () => cancelPackRef.current,
      onProgress: (done, total, savedClipId) => {
        setPackProgress({ done, total })
        if (savedClipId) {
          setOfflineSavedIds((prev) => {
            if (prev.has(savedClipId)) return prev
            const next = new Set(prev)
            next.add(savedClipId)
            return next
          })
        }
      },
    })

    setIsDownloadingPack(false)
    setPackProgress(null)
    if (res.saved >= res.total) {
      setPackStatusNote('എല്ലാ അധ്യായങ്ങളും ഓഫ്‌ലൈൻ ഓർബിറ്റ് ശബ്ദത്തിൽ സേവ് ചെയ്തു ✓')
    } else if (res.failed > 0) {
      setPackStatusNote(
        `${res.saved}/${res.total} സേവ് ചെയ്തു — ഓർബിറ്റ് സെർവർ തിരക്കിലായതിനാൽ ബാക്കി അൽപസമയം കഴിഞ്ഞ് വീണ്ടും ശ്രമിക്കാം`,
      )
    }
  }, [chapters, isDownloadingPack])

  useEffect(() => {
    setMounted(true)
    unlockAndroidAudioOnGesture()
    void refreshOfflineSavedStatus()
    const timer = window.setTimeout(() => {
      void startChapterNarration(initialRole, 0)
    }, 120)
    return () => {
      cancelPackRef.current = true
      window.clearTimeout(timer)
      stopAllAudioAndTimers()
    }
  }, [initialRole, refreshOfflineSavedStatus, startChapterNarration, stopAllAudioAndTimers])

  useBackHandler(BACK_PRIORITY.LIGHTBOX, true, () => {
    stopAllAudioAndTimers()
    onClose()
    return true
  })

  if (!mounted || typeof document === 'undefined') return null

  const roleSavedCount = chapters.filter((ch) =>
    offlineSavedIds.has(`guide:${ch.id}`),
  ).length
  const isRoleFullyOffline =
    chapters.length > 0 && roleSavedCount >= chapters.length

  const ChapterIcon = currentChapter.icon

  return createPortal(
    <div
      onPointerDown={() => unlockAndroidAudioOnGesture()}
      onTouchStart={() => unlockAndroidAudioOnGesture()}
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/80 p-2 sm:p-4 backdrop-blur-sm animate-in fade-in-0 duration-200"
      onClick={() => {
        stopAllAudioAndTimers()
        onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={GUIDE_UI_TEXT.modalTitle}
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[95dvh] w-full max-w-5xl flex-col overflow-hidden rounded-[28px] bg-popover text-foreground shadow-2xl"
      >
        {/* Top Modal Header + 5 Role Tabs */}
        <div className="flex flex-col gap-3 border-b border-border/40 bg-popover px-4 py-3.5 sm:px-6 sm:py-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#7C3AED] via-[#4F46E5] to-[#0095F6] text-white shadow-sm">
                <PlayCircle className="size-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-malayalam text-[10.5px] font-bold text-[#0077CC] dark:text-[#38BDF8]">
                    {GUIDE_UI_TEXT.modalTag}
                  </span>
                  {isPlaying && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 font-malayalam text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                      <span className="size-1.5 rounded-full bg-emerald-500 animate-ping" />
                      {GUIDE_UI_TEXT.livePlaying}
                    </span>
                  )}
                </div>
                <h2 className="truncate font-malayalam text-sm font-bold text-foreground sm:text-base">
                  {GUIDE_UI_TEXT.modalTitle}
                </h2>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                stopAllAudioAndTimers()
                onClose()
              }}
              aria-label={GUIDE_UI_TEXT.closeLabel}
              className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted/75 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>

          {/* 5 Role Switcher Tabs (Malayalam) */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {ALL_GUIDE_ROLES.map((r) => {
              const isSelected = activeRole === r
              return (
                <button
                  key={r}
                  type="button"
                  onClick={() => {
                    setActiveRole(r)
                    setChapterIndex(0)
                    void startChapterNarration(r, 0)
                  }}
                  className={cn(
                    'inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 py-1.5 font-malayalam text-xs font-bold whitespace-nowrap shrink-0 transition-all active:scale-[0.98]',
                    isSelected
                      ? 'bg-[#0095F6] text-white shadow-sm'
                      : 'bg-muted/70 text-muted-foreground hover:bg-muted hover:text-foreground',
                  )}
                >
                  <span>{ROLE_LABELS[r]}</span>
                </button>
              )
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-malayalam text-[11px] leading-relaxed text-muted-foreground">
              <strong className="text-foreground">{ROLE_LABELS[activeRole]}:</strong>{' '}
              {ROLE_DESCRIPTIONS[activeRole]}
            </p>
            <button
              type="button"
              onClick={() => void handleDownloadRoleOfflinePack()}
              disabled={isRoleFullyOffline && !isDownloadingPack}
              className={cn(
                'inline-flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-xl px-3 py-1 font-malayalam text-[11px] font-bold transition-all active:scale-[0.98]',
                isRoleFullyOffline
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : isDownloadingPack
                    ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                    : 'bg-[#0095F6]/12 text-[#0077CC] hover:bg-[#0095F6]/20 dark:text-[#38BDF8]',
              )}
            >
              {isDownloadingPack ? (
                <>
                  <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                  <span>
                    ഓഫ്‌ലൈൻ സേവ് ({packProgress?.done ?? 0}/{packProgress?.total ?? chapters.length})
                  </span>
                </>
              ) : isRoleFullyOffline ? (
                <>
                  <CheckCircle2 className="size-3.5" aria-hidden="true" />
                  <span>ഓഫ്‌ലൈൻ ഓർബിറ്റ് റെഡി ({roleSavedCount}/{chapters.length})</span>
                </>
              ) : (
                <>
                  <Download className="size-3.5" aria-hidden="true" />
                  <span>
                    ഓഫ്‌ലൈൻ ഓർബിറ്റ് സേവ് ({roleSavedCount}/{chapters.length})
                  </span>
                </>
              )}
            </button>
          </div>
          {packStatusNote && (
            <p className="font-malayalam text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
              {packStatusNote}
            </p>
          )}
        </div>

        {/* Main Scrollable Content */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
          {/* Chapter Selector Strip */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {chapters.map((ch, idx) => {
              const active = idx === chapterIndex
              const isCachedOffline = offlineSavedIds.has(`guide:${ch.id}`)
              const ChIcon = ch.icon
              return (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => {
                    setChapterIndex(idx)
                    void startChapterNarration(activeRole, idx)
                  }}
                  className={cn(
                    'inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3 py-1.5 font-malayalam text-xs font-semibold whitespace-nowrap shrink-0 transition-all active:scale-[0.98]',
                    active
                      ? 'bg-[#0095F6]/15 text-[#0077CC] ring-1 ring-[#0095F6]/40 dark:text-[#38BDF8]'
                      : 'bg-muted/50 text-muted-foreground hover:bg-muted hover:text-foreground',
                  )}
                >
                  <ChIcon className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    {ch.chapterNumber}. {ch.shortTitle}
                  </span>
                  {isCachedOffline && (
                    <span
                      title="ഓഫ്‌ലൈൻ ഓർബിറ്റ് സേവ് ചെയ്തു"
                      className="size-1.5 rounded-full bg-emerald-500 shrink-0"
                    />
                  )}
                </button>
              )
            })}
          </div>

          {/* 2-Column Responsive Walkthrough Layout: Left Live Video Phone + Right Interactive Steps & Malayalam Transcript */}
          <div className="grid gap-4 lg:grid-cols-[330px_1fr] lg:items-start">
            {/* Left: Animated Phone Video Stage */}
            <InteractivePhoneVideoStage
              chapter={currentChapter}
              role={activeRole}
              activeStepIndex={activeHotspotIndex}
              isPlaying={isPlaying}
              isLoadingAudio={isLoadingAudio}
              isMuted={isMuted}
              progressPercent={progressPercent}
              onTogglePlay={() => {
                if (isPlaying) {
                  stopAllAudioAndTimers()
                } else {
                  void startChapterNarration(activeRole, chapterIndex)
                }
              }}
              onReplay={() => void startChapterNarration(activeRole, chapterIndex)}
              onToggleMute={() => {
                const nextMuted = !isMuted
                setIsMuted(nextMuted)
                if (nextMuted) {
                  if (audioRef.current) audioRef.current.pause()
                  if (webAudioSourceRef.current) {
                    try {
                      webAudioSourceRef.current.stop()
                    } catch {
                      // Ignore
                    }
                  }
                  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
                    window.speechSynthesis.cancel()
                  }
                }
              }}
              onSeekStep={(idx) => {
                setActiveHotspotIndex(idx)
                const pct = Math.round(
                  ((idx + 0.5) / Math.max(1, currentChapter.hotspots.length)) * 100,
                )
                setProgressPercent(pct)
              }}
            />

            {/* Right: Feature Title, Interactive Step Cards & Voice Transcript */}
            <div className="space-y-3.5">
              {/* Active Feature Header Card */}
              <div className="rounded-2xl border border-border/50 bg-card/80 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#0095F6]/15 text-[#0077CC] dark:text-[#38BDF8]">
                      <ChapterIcon className="size-4.5" aria-hidden="true" />
                    </span>
                    <div>
                      <p className="font-malayalam text-[10.5px] font-bold text-[#0077CC] dark:text-[#38BDF8]">
                        {currentChapter.badge} • {GUIDE_UI_TEXT.chapterProgress}{' '}
                        {chapterIndex + 1}/{chapters.length}
                      </p>
                      <h3 className="font-malayalam text-sm font-bold text-foreground sm:text-base">
                        {currentChapter.title}
                      </h3>
                    </div>
                  </div>
                </div>

                <p className="mt-2.5 rounded-xl bg-[#0095F6]/10 p-3 font-malayalam text-xs leading-relaxed text-foreground">
                  <strong className="text-[#0077CC] dark:text-[#38BDF8]">
                    {GUIDE_UI_TEXT.overviewLabel}{' '}
                  </strong>
                  {currentChapter.purpose}
                </p>
              </div>

              {/* Clickable Step-by-Step Cards */}
              <div className="space-y-2">
                <p className="px-1 font-malayalam text-[11px] font-bold text-muted-foreground">
                  {GUIDE_UI_TEXT.stepsHeading}
                </p>

                <div className="grid gap-2 sm:grid-cols-2">
                  {currentChapter.hotspots.map((spot, idx) => {
                    const isFocused = idx === activeHotspotIndex
                    return (
                      <button
                        key={spot.id}
                        type="button"
                        onClick={() => {
                          setActiveHotspotIndex(idx)
                          const pct = Math.round(
                            ((idx + 0.5) / Math.max(1, currentChapter.hotspots.length)) * 100,
                          )
                          setProgressPercent(pct)
                        }}
                        className={cn(
                          'flex flex-col justify-between gap-1.5 rounded-2xl border p-3 text-left transition-all active:scale-[0.99]',
                          isFocused
                            ? 'border-[#0095F6] bg-[#0095F6]/10 shadow-sm'
                            : 'border-border/50 bg-card/60 hover:bg-muted/60',
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={cn(
                              'inline-flex items-center gap-1 rounded-lg px-2 py-0.5 font-malayalam text-[10.5px] font-bold text-white',
                              spot.tone === 'red'
                                ? 'bg-red-500'
                                : spot.tone === 'cyan'
                                  ? 'bg-[#4F46E5]'
                                  : spot.tone === 'amber'
                                    ? 'bg-amber-600'
                                    : 'bg-[#0095F6]',
                            )}
                          >
                            {GUIDE_UI_TEXT.stepPrefix} {spot.stepNumber}: {spot.buttonLabel}
                          </span>

                          {isFocused && (
                            <span className="font-malayalam text-[10px] font-bold text-[#0077CC] dark:text-[#38BDF8]">
                              ● ലൈവ്
                            </span>
                          )}
                        </div>

                        <p className="font-malayalam text-xs font-bold text-foreground">
                          {spot.title}
                        </p>
                        <p className="font-malayalam text-[11.5px] leading-relaxed text-muted-foreground">
                          {spot.action}
                        </p>
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Malayalam Voice Script + Auto-Play Toggle */}
              <div className="rounded-2xl border border-border/50 bg-muted/40 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2">
                  <span className="font-malayalam text-[11px] font-bold text-[#7C3AED] dark:text-[#A78BFA]">
                    {GUIDE_UI_TEXT.voiceTranscriptLabel}
                  </span>

                  <label className="inline-flex cursor-pointer items-center gap-2 font-malayalam text-[11px] font-semibold text-muted-foreground">
                    <input
                      type="checkbox"
                      checked={autoAdvanceChapters}
                      onChange={(e) => setAutoAdvanceChapters(e.target.checked)}
                      className="size-4 accent-[#0095F6]"
                    />
                    <span>{GUIDE_UI_TEXT.autoPlayNext}</span>
                  </label>
                </div>

                <p className="font-malayalam text-xs leading-relaxed text-foreground/90">
                  {currentChapter.voiceScript}
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Thumb-Friendly Navigation Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/40 bg-popover px-4 py-3 sm:px-6">
          <button
            type="button"
            disabled={chapterIndex === 0}
            onClick={() => {
              const prevIdx = Math.max(0, chapterIndex - 1)
              setChapterIndex(prevIdx)
              void startChapterNarration(activeRole, prevIdx)
            }}
            className="inline-flex h-11 items-center gap-1.5 rounded-xl bg-muted/75 px-3.5 font-malayalam text-xs font-semibold text-foreground transition-colors hover:bg-muted disabled:opacity-40"
          >
            <ChevronLeft className="size-4" aria-hidden="true" />
            <span>{GUIDE_UI_TEXT.prevFeature}</span>
          </button>

          <div className="flex items-center gap-2">
            {chapterIndex + 1 < chapters.length ? (
              <button
                type="button"
                onClick={() => {
                  const nextIdx = Math.min(chapters.length - 1, chapterIndex + 1)
                  setChapterIndex(nextIdx)
                  void startChapterNarration(activeRole, nextIdx)
                }}
                className="inline-flex h-11 items-center gap-1.5 rounded-xl bg-[#0095F6] px-4 font-malayalam text-xs font-bold text-white shadow-sm transition-colors hover:bg-[#0077CC] active:scale-95"
              >
                <span>{GUIDE_UI_TEXT.nextFeature}</span>
                <ChevronRight className="size-4" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  stopAllAudioAndTimers()
                  onClose()
                }}
                className="inline-flex h-11 items-center gap-1.5 rounded-xl bg-emerald-600 px-4 font-malayalam text-xs font-bold text-white hover:bg-emerald-700 active:scale-95"
              >
                <CheckCircle2 className="size-4" aria-hidden="true" />
                <span>{GUIDE_UI_TEXT.done}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
