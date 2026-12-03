'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AlarmClock, BellOff, ClipboardCheck, Clock } from 'lucide-react'
import {
  ACADEMY_MANAGER,
  ACADEMY_PRINCIPAL,
  CLASS_USTHADS,
  CURRENT_SEMESTER,
  OFFICIAL_CLASS_USTHADS,
  getActiveAcademyClosure,
  getCanonicalUsthadId,
  getCurrentSessionIdentity,
  getNoticeTargetClasses,
  getUsthadEffectivePeriodsForDate,
  loadCustomNotices,
  parseOfficialHolidayWindow,
  parseTimetableStartMinutes,
  type ClassUsthad,
  type UsthadEffectivePeriodSlot,
} from '@/components/dashboard/data'
import {
  dispatchNotificationNavigation,
  setPendingClassAttendanceTarget,
  triggerSystemNotification,
} from '@/lib/mobile-pdf'
import {
  syncUsthadAlarmScheduleToServer,
  type ServerHolidayWindowPayload,
  type ServerUsthadAlarmSlotPayload,
} from '@/lib/web-push-client'
import { cn } from '@/lib/utils'

const ALARM_DURATION_SECONDS = 30
const ALARM_FIRED_STORAGE_KEY = 'ics_usthad_alarm_fired_v1'
const ALARM_GRACE_WINDOW_SECONDS = 45

interface ActiveClassAlarm {
  slotKey: string
  usthadId: string
  usthadStaffId: string
  usthadName: string
  roleHint: 'usthad' | 'principal'
  startMinutes: number
  timeRange: string
  classes: UsthadEffectivePeriodSlot[]
  startedAtMs: number
}

function getLocalDateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function parseExactPeriodStartMinutes(timeRange: string): number {
  const raw = String(timeRange || '').trim()
  if (!raw) return 9999
  const direct = parseTimetableStartMinutes(raw)
  const parts = raw.split(/[–—-]|to/i).map((p) => p.trim())
  const startPart = parts[0] || ''
  const endPart = parts[1] || ''
  if (/(am|pm)/i.test(startPart)) {
    return direct
  }
  const startMatch = startPart.match(/^(\d{1,2}):(\d{2})/)
  if (!startMatch) return direct
  let hour = Number.parseInt(startMatch[1], 10)
  const minute = Number.parseInt(startMatch[2], 10) || 0
  const endMerMatch = endPart.match(/(am|pm)/i)
  const endMer = endMerMatch ? endMerMatch[1].toLowerCase() : ''
  if (endMer === 'pm' && hour >= 1 && hour <= 11) {
    // Handle ranges like "1:15 – 2:00 pm" vs "11:15 – 12:00 pm"
    const endHourMatch = endPart.match(/^(\d{1,2}):/)
    const endHour = endHourMatch ? Number.parseInt(endHourMatch[1], 10) : 0
    if (!(hour >= 10 && endHour === 12)) {
      hour += 12
    }
  } else if (endMer === 'am' && hour === 12) {
    hour = 0
  }
  return hour * 60 + minute
}

function resolveEligibleUsthadForCurrentDevice(): {
  usthad: ClassUsthad
  roleHint: 'usthad' | 'principal'
} | null {
  const session = getCurrentSessionIdentity()
  if (!session.hasDeviceIdentity || !session.actorId) return null
  // Strictly Usthads & Principal (who teaches classes) — never Students, Class Leaders, or non-teaching Institution Manager
  if (session.role !== 'usthad' && session.role !== 'principal') return null
  if (session.actorId === ACADEMY_MANAGER.id) return null

  const canonicalId = getCanonicalUsthadId(session.actorId)
  const matched =
    OFFICIAL_CLASS_USTHADS.find((u) => getCanonicalUsthadId(u.id) === canonicalId) ??
    CLASS_USTHADS.find((u) => getCanonicalUsthadId(u.id) === canonicalId) ??
    (session.isPrincipal
      ? OFFICIAL_CLASS_USTHADS.find(
          (u) => getCanonicalUsthadId(u.id) === getCanonicalUsthadId(ACADEMY_PRINCIPAL.usthadId),
        )
      : undefined)

  if (!matched) return null
  return {
    usthad: matched,
    roleHint: session.role === 'principal' ? 'principal' : 'usthad',
  }
}

function groupPeriodsByStartMinute(
  slots: UsthadEffectivePeriodSlot[],
): { startMinutes: number; timeRange: string; classes: UsthadEffectivePeriodSlot[] }[] {
  const byMinute = new Map<
    number,
    { startMinutes: number; timeRange: string; classes: UsthadEffectivePeriodSlot[] }
  >()
  for (const slot of slots) {
    const startMinutes = parseExactPeriodStartMinutes(slot.time)
    if (!Number.isFinite(startMinutes) || startMinutes < 0 || startMinutes >= 24 * 60) continue
    const existing = byMinute.get(startMinutes)
    if (existing) {
      const alreadyHasClass = existing.classes.some(
        (c) => c.className === slot.className && c.periodIndex === slot.periodIndex,
      )
      if (!alreadyHasClass) {
        existing.classes.push(slot)
      }
    } else {
      byMinute.set(startMinutes, {
        startMinutes,
        timeRange: slot.time,
        classes: [slot],
      })
    }
  }
  return Array.from(byMinute.values()).sort((a, b) => a.startMinutes - b.startMinutes)
}

function loadFiredKeysForDate(dateKey: string): Set<string> {
  if (typeof window === 'undefined') return new Set()
  try {
    const raw = window.localStorage.getItem(ALARM_FIRED_STORAGE_KEY)
    if (!raw) return new Set()
    const parsed = JSON.parse(raw) as { dateKey?: string; keys?: string[] }
    if (parsed?.dateKey === dateKey && Array.isArray(parsed.keys)) {
      return new Set(parsed.keys)
    }
    return new Set()
  } catch {
    return new Set()
  }
}

function markFiredKeyForDate(dateKey: string, slotKey: string): void {
  if (typeof window === 'undefined') return
  try {
    const keys = loadFiredKeysForDate(dateKey)
    keys.add(slotKey)
    window.localStorage.setItem(
      ALARM_FIRED_STORAGE_KEY,
      JSON.stringify({ dateKey, keys: Array.from(keys).slice(-40) }),
    )
  } catch {
    // Ignore storage quota errors
  }
}

// Shared unlocked Web Audio context for reliable mobile browser playback
let sharedAudioCtx: AudioContext | null = null

function getOrCreateAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return null
    if (!sharedAudioCtx) {
      sharedAudioCtx = new AudioCtx()
    }
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume().catch(() => {})
    }
    return sharedAudioCtx
  } catch {
    return null
  }
}

function playSingleAcademyBellBurst(ctx: AudioContext): void {
  try {
    const now = ctx.currentTime
    // Crisp, pleasant 3-note academy chime cadence (C6 -> E6 -> G6) with soft bell overtone
    const notes = [
      { freq: 1046.5, start: 0, dur: 0.34, gain: 0.24 },
      { freq: 1318.51, start: 0.22, dur: 0.36, gain: 0.24 },
      { freq: 1567.98, start: 0.44, dur: 0.52, gain: 0.26 },
    ]
    for (const note of notes) {
      const osc = ctx.createOscillator()
      const harmonic = ctx.createOscillator()
      const gainNode = ctx.createGain()
      const harmonicGain = ctx.createGain()

      osc.type = 'sine'
      osc.frequency.setValueAtTime(note.freq, now + note.start)
      harmonic.type = 'triangle'
      harmonic.frequency.setValueAtTime(note.freq * 2, now + note.start)

      gainNode.gain.setValueAtTime(0.0001, now + note.start)
      gainNode.gain.exponentialRampToValueAtTime(note.gain, now + note.start + 0.025)
      gainNode.gain.exponentialRampToValueAtTime(0.0001, now + note.start + note.dur)

      harmonicGain.gain.setValueAtTime(0.0001, now + note.start)
      harmonicGain.gain.exponentialRampToValueAtTime(note.gain * 0.22, now + note.start + 0.02)
      harmonicGain.gain.exponentialRampToValueAtTime(0.0001, now + note.start + note.dur * 0.7)

      osc.connect(gainNode)
      harmonic.connect(harmonicGain)
      gainNode.connect(ctx.destination)
      harmonicGain.connect(ctx.destination)

      osc.start(now + note.start)
      osc.stop(now + note.start + note.dur + 0.03)
      harmonic.start(now + note.start)
      harmonic.stop(now + note.start + note.dur + 0.03)
    }
  } catch {
    // Ignore audio context errors
  }
}

export function UsthadClassAlarmManager() {
  const [activeAlarm, setActiveAlarm] = useState<ActiveClassAlarm | null>(null)
  const [selectedClassIndex, setSelectedClassIndex] = useState(0)
  const [remainingSeconds, setRemainingSeconds] = useState(ALARM_DURATION_SECONDS)
  const [scheduleVersion, setScheduleVersion] = useState(0)

  const chimeIntervalRef = useRef<number | null>(null)
  const stopTimeoutRef = useRef<number | null>(null)
  const countdownIntervalRef = useRef<number | null>(null)
  const activeAlarmRef = useRef<ActiveClassAlarm | null>(null)

  useEffect(() => {
    activeAlarmRef.current = activeAlarm
  }, [activeAlarm])

  const stopAlarmAudioAndTimers = useCallback(() => {
    if (chimeIntervalRef.current !== null) {
      window.clearInterval(chimeIntervalRef.current)
      chimeIntervalRef.current = null
    }
    if (stopTimeoutRef.current !== null) {
      window.clearTimeout(stopTimeoutRef.current)
      stopTimeoutRef.current = null
    }
    if (countdownIntervalRef.current !== null) {
      window.clearInterval(countdownIntervalRef.current)
      countdownIntervalRef.current = null
    }
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(0)
      }
    } catch {
      // Ignore vibration errors
    }
  }, [])

  const dismissAlarm = useCallback(() => {
    stopAlarmAudioAndTimers()
    setActiveAlarm(null)
    setRemainingSeconds(ALARM_DURATION_SECONDS)
    setSelectedClassIndex(0)
  }, [stopAlarmAudioAndTimers])

  const startRingingAlarm = useCallback(
    (alarm: ActiveClassAlarm) => {
      stopAlarmAudioAndTimers()
      setSelectedClassIndex(0)
      setActiveAlarm(alarm)
      setRemainingSeconds(ALARM_DURATION_SECONDS)

      const ringOnce = () => {
        const ctx = getOrCreateAudioContext()
        if (ctx) {
          playSingleAcademyBellBurst(ctx)
        }
        try {
          if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
            navigator.vibrate([450, 200, 450])
          }
        } catch {
          // Ignore unsupported vibrate
        }
      }

      ringOnce()
      chimeIntervalRef.current = window.setInterval(ringOnce, 1750)

      const startedAt = Date.now()
      countdownIntervalRef.current = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - startedAt) / 1000)
        const left = Math.max(0, ALARM_DURATION_SECONDS - elapsed)
        setRemainingSeconds(left)
        if (left <= 0) {
          dismissAlarm()
        }
      }, 250)

      stopTimeoutRef.current = window.setTimeout(() => {
        dismissAlarm()
      }, ALARM_DURATION_SECONDS * 1000)

      // Also dispatch system tray notification with direct attendance deep-link
      const primary = alarm.classes[0]
      if (primary) {
        const classLabel =
          alarm.classes.length > 1
            ? alarm.classes.map((c) => c.className).join(' & ')
            : primary.className
        const href = `#usthad-attendance?class=${encodeURIComponent(primary.className)}&period=${primary.periodIndex}`
        triggerSystemNotification(
          `Class Time • ${classLabel} (${primary.periodLabel})`,
          `${primary.subject} • ${alarm.timeRange}`,
          href,
        )
      }
    },
    [dismissAlarm, stopAlarmAudioAndTimers],
  )

  // Unlock AudioContext silently on the first user interaction anywhere in the app
  useEffect(() => {
    const unlock = () => {
      getOrCreateAudioContext()
    }
    window.addEventListener('pointerdown', unlock, { passive: true })
    window.addEventListener('touchstart', unlock, { passive: true })
    window.addEventListener('keydown', unlock, { passive: true })
    return () => {
      window.removeEventListener('pointerdown', unlock)
      window.removeEventListener('touchstart', unlock)
      window.removeEventListener('keydown', unlock)
    }
  }, [])

  // React immediately when timetable, notices/holidays, substitutes, login, or Phone Owner changes
  useEffect(() => {
    const bump = () => setScheduleVersion((v) => v + 1)
    window.addEventListener('ics-academy-config-updated', bump)
    window.addEventListener('ics-period-attendance-updated', bump)
    window.addEventListener('ics-campus-sync', bump)
    window.addEventListener('ics-auth-updated', bump)
    window.addEventListener('ics-device-owner-changed', bump)
    return () => {
      window.removeEventListener('ics-academy-config-updated', bump)
      window.removeEventListener('ics-period-attendance-updated', bump)
      window.removeEventListener('ics-campus-sync', bump)
      window.removeEventListener('ics-auth-updated', bump)
      window.removeEventListener('ics-device-owner-changed', bump)
    }
  }, [])

  // Sync live Usthad schedule (including today's Substitute periods, excluding handed-over periods) + holiday windows to push server
  useEffect(() => {
    const eligible = resolveEligibleUsthadForCurrentDevice()
    if (!eligible) return
    const { usthad } = eligible
    const canonicalId = getCanonicalUsthadId(usthad.id)
    const todayKey = getLocalDateKey(new Date())
    const rawSlots = getUsthadEffectivePeriodsForDate(usthad, todayKey, CURRENT_SEMESTER).filter(
      (s) => !s.substitutedToUsthad,
    )
    const grouped: ServerUsthadAlarmSlotPayload[] = groupPeriodsByStartMinute(rawSlots).map(
      (g) => ({
        startMinutes: g.startMinutes,
        timeRange: g.timeRange,
        classes: g.classes.map((c) => ({
          className: c.className,
          periodIndex: c.periodIndex,
          periodLabel: c.isSubstituteSlot ? `${c.periodLabel} · Substitute` : c.periodLabel,
          subject: c.subject,
          ...(c.isSubstituteSlot ? { onlyForDateKey: todayKey } : {}),
        })),
      }),
    )

    const notices = loadCustomNotices()
    const holidays: ServerHolidayWindowPayload[] = []
    for (const nt of notices) {
      if (!nt.holidayMeta?.isOfficialHoliday) continue
      const win = parseOfficialHolidayWindow(nt.holidayMeta)
      if (!win) continue
      holidays.push({
        departureMs: win.departureMs,
        returnMs: win.returnMs,
        targetClasses: getNoticeTargetClasses(nt),
      })
    }

    void syncUsthadAlarmScheduleToServer({
      actorId: canonicalId,
      actorName: usthad.name,
      slots: grouped,
      holidays,
    })
  }, [scheduleVersion])

  // Core 1-second Usthad Exact-Period-Start Alarm Evaluator (auto-skips Fridays & Official Academy Holidays)
  useEffect(() => {
    const evaluateNow = () => {
      if (activeAlarmRef.current) return
      const eligible = resolveEligibleUsthadForCurrentDevice()
      if (!eligible) return

      const now = new Date()
      // Auto-skip Fridays (weekly academy holiday)
      if (now.getDay() === 5) return

      const nowMs = now.getTime()
      const currentMinuteOfDay = now.getHours() * 60 + now.getMinutes()
      const currentSecondsOfDay = currentMinuteOfDay * 60 + now.getSeconds()
      const dateKey = getLocalDateKey(now)
      const { usthad, roleHint } = eligible
      const canonicalId = getCanonicalUsthadId(usthad.id)

      const scheduled = getUsthadEffectivePeriodsForDate(usthad, dateKey, CURRENT_SEMESTER).filter(
        (s) => !s.substitutedToUsthad,
      )
      if (scheduled.length === 0) return

      const grouped = groupPeriodsByStartMinute(scheduled)
      const firedSet = loadFiredKeysForDate(dateKey)
      const customNotices = loadCustomNotices()

      for (const group of grouped) {
        const slotStartSeconds = group.startMinutes * 60
        const elapsedSec = currentSecondsOfDay - slotStartSeconds
        if (elapsedSec < 0 || elapsedSec >= ALARM_GRACE_WINDOW_SECONDS) continue

        const slotKey = `${dateKey}__${canonicalId}__${group.startMinutes}`
        if (firedSet.has(slotKey)) continue

        // Auto-skip any class currently inside an Official Academy Holiday / Closure window
        const activeClasses = group.classes.filter((clsSlot) => {
          const closure = getActiveAcademyClosure(customNotices, clsSlot.className, nowMs)
          return !closure.isClosed
        })

        if (activeClasses.length === 0) {
          markFiredKeyForDate(dateKey, slotKey)
          continue
        }

        markFiredKeyForDate(dateKey, slotKey)
        startRingingAlarm({
          slotKey,
          usthadId: canonicalId,
          usthadStaffId: usthad.staffId || '',
          usthadName: usthad.name,
          roleHint,
          startMinutes: group.startMinutes,
          timeRange: group.timeRange,
          classes: activeClasses,
          startedAtMs: nowMs,
        })
        break
      }
    }

    evaluateNow()
    const intervalId = window.setInterval(evaluateNow, 1000)
    const onWake = () => {
      if (document.visibilityState === 'visible') {
        evaluateNow()
      }
    }
    const onClassAlarmPush = () => {
      evaluateNow()
    }
    window.addEventListener('focus', onWake)
    document.addEventListener('visibilitychange', onWake)
    window.addEventListener('ics-class-alarm-push', onClassAlarmPush)

    return () => {
      window.clearInterval(intervalId)
      window.removeEventListener('focus', onWake)
      document.removeEventListener('visibilitychange', onWake)
      window.removeEventListener('ics-class-alarm-push', onClassAlarmPush)
    }
  }, [scheduleVersion, startRingingAlarm])

  // Clean up audio & timers if component unmounts
  useEffect(() => {
    return () => {
      stopAlarmAudioAndTimers()
    }
  }, [stopAlarmAudioAndTimers])

  const handleOpenClassAttendance = useCallback(() => {
    const alarm = activeAlarmRef.current
    if (!alarm) return
    const targetSlot = alarm.classes[selectedClassIndex] || alarm.classes[0]
    dismissAlarm()
    if (!targetSlot) return

    setPendingClassAttendanceTarget({
      className: targetSlot.className,
      periodIndex: targetSlot.periodIndex,
      subject: targetSlot.subject,
      timeRange: alarm.timeRange,
      usthadStaffId: alarm.usthadStaffId,
      roleHint: alarm.roleHint,
    })

    const isAuthenticated = window.localStorage.getItem('isAuthenticated') === 'true'
    const currentAuthRole = window.localStorage.getItem('authRole') || ''
    const targetHref = `#usthad-attendance?class=${encodeURIComponent(targetSlot.className)}&period=${targetSlot.periodIndex}`

    if (isAuthenticated) {
      if (currentAuthRole === 'principal') {
        // Principal also teaches classes — switch into Usthad Teaching Mode and immediately open this period's attendance
        window.dispatchEvent(
          new CustomEvent('ics-switch-role', {
            detail: { role: 'usthad', usthadId: alarm.usthadId },
          }),
        )
        window.setTimeout(() => {
          dispatchNotificationNavigation(targetHref)
        }, 180)
      } else {
        dispatchNotificationNavigation(targetHref)
      }
      return
    }

    // Logged out Phone Owner: open pre-filled Usthad/Principal login card on Login screen, then auto-open attendance on login
    window.dispatchEvent(
      new CustomEvent('ics-open-usthad-login-for-attendance', {
        detail: {
          className: targetSlot.className,
          periodIndex: targetSlot.periodIndex,
          subject: targetSlot.subject,
          timeRange: alarm.timeRange,
          usthadStaffId: alarm.usthadStaffId,
          roleHint: alarm.roleHint,
        },
      }),
    )
  }, [dismissAlarm, selectedClassIndex])

  if (!activeAlarm || typeof document === 'undefined') {
    return null
  }

  const focusedSlot = activeAlarm.classes[selectedClassIndex] || activeAlarm.classes[0]
  const isArabicSubject = focusedSlot ? /[\u0600-\u06FF]/.test(focusedSlot.subject) : false
  const formattedCountdown = `00:${String(remainingSeconds).padStart(2, '0')}`
  const combinedClassTitle =
    activeAlarm.classes.length > 1
      ? activeAlarm.classes.map((c) => `Class ${c.className}`).join(' & ')
      : `Class ${focusedSlot?.className || ''}`

  return createPortal(
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="ics-class-alarm-heading"
      className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-950/88 px-4 py-6 backdrop-blur-md"
    >
      <div className="w-full max-w-md overflow-hidden rounded-[28px] border border-white/12 bg-[#0B131B] text-white shadow-2xl">
        {/* Top Countdown & Ringing Pulse Band */}
        <div className="flex items-center justify-between border-b border-white/10 bg-[#0E1B26] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="relative flex size-10 items-center justify-center rounded-2xl bg-[#0095F6]/20 text-[#38B6FF]">
              <span className="absolute inset-0 animate-ping rounded-2xl bg-[#0095F6]/30" />
              <AlarmClock className="relative size-5" aria-hidden="true" />
            </span>
            <div>
              <p className="text-[11px] font-bold tracking-[0.18em] text-[#38B6FF] uppercase">
                {focusedSlot?.isSubstituteSlot ? 'Substitute Class Alarm' : 'Class Time Alarm'}
              </p>
              <p className="text-xs text-slate-300">
                {activeAlarm.usthadName}
                {focusedSlot?.isSubstituteSlot && focusedSlot.assignedBy
                  ? ` · Assigned by ${focusedSlot.assignedBy}`
                  : ''}
              </p>
            </div>
          </div>

          <div className="text-right">
            <p className="font-mono text-2xl font-bold tracking-tight text-white tabular-nums">
              {formattedCountdown}
            </p>
            <p className="text-[10px] font-medium text-slate-400">Auto-stops in 30s</p>
          </div>
        </div>

        {/* Period & Subject Details */}
        <div className="px-6 py-6 text-center">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#38B6FF]">
            <Clock className="size-3.5" aria-hidden="true" />
            <span>
              {combinedClassTitle} · {focusedSlot?.periodLabel} · {activeAlarm.timeRange}
            </span>
          </div>

          <h2
            id="ics-class-alarm-heading"
            dir={isArabicSubject ? 'rtl' : 'ltr'}
            className={cn(
              'mt-3 text-balance font-bold text-white',
              isArabicSubject ? 'text-3xl leading-relaxed' : 'font-display text-2xl leading-snug',
            )}
          >
            {focusedSlot?.subject || 'Scheduled Class Period'}
          </h2>

          {activeAlarm.classes.length > 1 && (
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              {activeAlarm.classes.map((cls, idx) => (
                <button
                  key={`${cls.className}-${cls.periodIndex}`}
                  type="button"
                  onClick={() => setSelectedClassIndex(idx)}
                  className={cn(
                    'min-h-[36px] rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors',
                    idx === selectedClassIndex
                      ? 'bg-[#0095F6] text-white'
                      : 'bg-white/10 text-slate-200 hover:bg-white/15',
                  )}
                >
                  Class {cls.className}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Two Direct Thumb-Zone Action Buttons */}
        <div className="flex flex-col gap-3 border-t border-white/10 bg-[#091017] px-5 py-5">
          <button
            type="button"
            onClick={handleOpenClassAttendance}
            className="flex min-h-[52px] w-full items-center justify-center gap-2.5 rounded-2xl bg-[#0095F6] px-5 text-sm font-semibold text-white shadow-lg transition-transform active:scale-[0.98] hover:bg-[#0086E0]"
          >
            <ClipboardCheck className="size-5 shrink-0" aria-hidden="true" />
            <span>
              Open Class Attendance
              {activeAlarm.classes.length > 1 && focusedSlot ? ` (${focusedSlot.className})` : ''}
            </span>
          </button>

          <button
            type="button"
            onClick={dismissAlarm}
            className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-2xl bg-white/10 px-5 text-sm font-semibold text-white transition-colors active:scale-[0.98] hover:bg-white/16"
          >
            <BellOff className="size-4 shrink-0" aria-hidden="true" />
            <span>Stop Alarm</span>
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
