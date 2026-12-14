'use client'

import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Minus,
  Plus,
  RotateCcw,
  X,
} from 'lucide-react'
import { cn } from '@/lib/utils'

const MONTH_FULL_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const

const MONTH_SHORT_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const

const WEEKDAY_LABELS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] as const
const HOUR_OPTIONS_12 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const
const MINUTE_STOPS_5 = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55] as const

const PERPETUAL_MIN_YEAR = 1900
const PERPETUAL_MAX_YEAR = 2199
const YEAR_PAGE_SIZE = 12

function getYearPageStart(year: number): number {
  const anchor = 2020
  const pageIndex = Math.floor((year - anchor) / YEAR_PAGE_SIZE)
  return Math.max(PERPETUAL_MIN_YEAR, anchor + pageIndex * YEAR_PAGE_SIZE)
}

function pad2(n: number): string {
  return String(Math.max(0, Math.floor(n))).padStart(2, '0')
}

export function getLocalTodayIso(): string {
  const now = new Date()
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`
}

export function getLocalNowTime24(): string {
  const now = new Date()
  return `${pad2(now.getHours())}:${pad2(now.getMinutes())}`
}

function parseIsoDate(iso: string): { year: number; month: number; day: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim())
  if (!m) return null
  const year = Number(m[1])
  const month = Number(m[2])
  const day = Number(m[3])
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  return { year, month, day }
}

function buildIsoDate(year: number, month: number, day: number): string {
  return `${year}-${pad2(month)}-${pad2(day)}`
}

function formatDisplayDate(iso: string, compact = false): string {
  const parsed = parseIsoDate(iso)
  if (!parsed) return ''
  const mon = MONTH_SHORT_NAMES[parsed.month - 1] ?? ''
  if (compact) {
    return `${pad2(parsed.day)} ${mon} ${String(parsed.year).slice(-2)}`
  }
  return `${pad2(parsed.day)} ${mon} ${parsed.year}`
}

function parse24hTime(raw: string): { hour12: number; minute: number; period: 'AM' | 'PM' } {
  const m = /^(\d{1,2}):(\d{2})$/.exec(raw.trim())
  if (!m) {
    const now = new Date()
    const h24 = now.getHours()
    const period: 'AM' | 'PM' = h24 >= 12 ? 'PM' : 'AM'
    const hour12 = h24 % 12 === 0 ? 12 : h24 % 12
    return { hour12, minute: now.getMinutes(), period }
  }
  const h24 = Math.min(23, Math.max(0, Number(m[1])))
  const minute = Math.min(59, Math.max(0, Number(m[2])))
  const period: 'AM' | 'PM' = h24 >= 12 ? 'PM' : 'AM'
  const hour12 = h24 % 12 === 0 ? 12 : h24 % 12
  return { hour12, minute, period }
}

function to24hTime(hour12: number, minute: number, period: 'AM' | 'PM'): string {
  let h24 = hour12 % 12
  if (period === 'PM') h24 += 12
  return `${pad2(h24)}:${pad2(minute)}`
}

function format12hDisplay(raw24: string): string {
  if (!/^\d{1,2}:\d{2}$/.test(raw24.trim())) return '--:-- --'
  const { hour12, minute, period } = parse24hTime(raw24)
  return `${pad2(hour12)}:${pad2(minute)} ${period}`
}

function PickerModalShell({
  open,
  onClose,
  title,
  subtitle,
  children,
}: {
  open: boolean
  onClose: () => void
  title: string
  subtitle?: string
  children: React.ReactNode
}) {
  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        e.stopImmediatePropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [open, onClose])

  if (!open || typeof document === 'undefined') return null

  return createPortal(
    <div
      className="fixed inset-0 z-[9990] flex items-end justify-center bg-black/55 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => {
        e.stopPropagation()
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className="w-full max-w-[360px] overflow-hidden rounded-t-3xl border border-border/70 bg-card text-foreground shadow-2xl sm:rounded-3xl dark:bg-[#121921]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-border/50 px-4 py-3.5">
          <div className="min-w-0">
            <h3 className="truncate font-display text-sm font-bold text-foreground">{title}</h3>
            {subtitle && (
              <p className="truncate text-[11px] text-muted-foreground">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close picker"
            className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted/70 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
        <div className="p-4">{children}</div>
      </div>
    </div>,
    document.body,
  )
}

/* ==========================================================================
   1. CALENDAR DATE PICKER (Full Interactive Month Grid + Month/Year Jump)
   ========================================================================== */

export type CalendarDatePickerProps = {
  id?: string
  value: string
  onChange: (nextIso: string) => void
  disallowFuture?: boolean
  maxDate?: string
  minDate?: string
  allowClear?: boolean
  clearLabel?: string
  placeholder?: string
  ariaLabel?: string
  className?: string
  compact?: boolean
  title?: string
}

export function CalendarDatePicker({
  id,
  value,
  onChange,
  disallowFuture = false,
  maxDate,
  minDate,
  allowClear = false,
  clearLabel = 'Any Date',
  placeholder = 'Select date',
  ariaLabel = 'Choose date from calendar',
  className,
  compact = false,
  title = 'Select Date',
}: CalendarDatePickerProps) {
  const [open, setOpen] = useState(false)
  const [viewMode, setViewMode] = useState<'days' | 'months' | 'years'>('days')

  const todayIso = getLocalTodayIso()
  const effectiveMax = disallowFuture
    ? maxDate && maxDate < todayIso
      ? maxDate
      : todayIso
    : maxDate

  const parsedValue = parseIsoDate(value)
  const parsedToday = parseIsoDate(todayIso)!

  const [cursorYear, setCursorYear] = useState<number>(parsedValue?.year ?? parsedToday.year)
  const [cursorMonth, setCursorMonth] = useState<number>(parsedValue?.month ?? parsedToday.month)
  const [yearPageStart, setYearPageStart] = useState<number>(
    getYearPageStart(parsedValue?.year ?? parsedToday.year),
  )

  const handleOpen = () => {
    const base = parseIsoDate(value) ?? parseIsoDate(getLocalTodayIso())!
    setCursorYear(base.year)
    setCursorMonth(base.month)
    setYearPageStart(getYearPageStart(base.year))
    setViewMode('days')
    setOpen(true)
  }

  const maxParsed = effectiveMax ? parseIsoDate(effectiveMax) : null
  const minParsed = minDate ? parseIsoDate(minDate) : null
  const minAllowedYear = minParsed ? minParsed.year : PERPETUAL_MIN_YEAR
  const maxAllowedYear = maxParsed ? maxParsed.year : PERPETUAL_MAX_YEAR

  const canGoNextMonth = useMemo(() => {
    if (cursorYear > maxAllowedYear) return false
    if (maxParsed) {
      if (cursorYear < maxParsed.year) return true
      return cursorYear === maxParsed.year && cursorMonth < maxParsed.month
    }
    return cursorYear < maxAllowedYear || cursorMonth < 12
  }, [cursorYear, cursorMonth, maxParsed, maxAllowedYear])

  const canGoPrevMonth = useMemo(() => {
    if (cursorYear < minAllowedYear) return false
    if (minParsed) {
      if (cursorYear > minParsed.year) return true
      return cursorYear === minParsed.year && cursorMonth > minParsed.month
    }
    return cursorYear > minAllowedYear || cursorMonth > 1
  }, [cursorYear, cursorMonth, minParsed, minAllowedYear])

  const dayCells = useMemo(() => {
    const firstDow = new Date(cursorYear, cursorMonth - 1, 1).getDay()
    const daysInMonth = new Date(cursorYear, cursorMonth, 0).getDate()
    const cells: Array<{ day: number | null; iso: string | null }> = []
    for (let i = 0; i < firstDow; i++) {
      cells.push({ day: null, iso: null })
    }
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({ day: d, iso: buildIsoDate(cursorYear, cursorMonth, d) })
    }
    return cells
  }, [cursorYear, cursorMonth])

  const yearGrid = useMemo(() => {
    const list: number[] = []
    for (let i = 0; i < YEAR_PAGE_SIZE; i++) {
      const yr = yearPageStart + i
      if (yr <= PERPETUAL_MAX_YEAR) {
        list.push(yr)
      }
    }
    return list
  }, [yearPageStart])

  const canGoPrevYearPage = yearPageStart > minAllowedYear
  const canGoNextYearPage = yearPageStart + YEAR_PAGE_SIZE <= maxAllowedYear

  const handleSelectIso = (iso: string) => {
    if (effectiveMax && iso > effectiveMax) return
    if (minDate && iso < minDate) return
    onChange(iso)
    setOpen(false)
  }

  const displayLabel = value ? formatDisplayDate(value, compact) : placeholder

  return (
    <>
      <button
        id={id}
        type="button"
        onClick={handleOpen}
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={cn(
          'inline-flex h-10 min-w-0 cursor-pointer items-center justify-between gap-2 rounded-xl border border-border/60 bg-muted/65 px-3 text-left font-mono text-xs font-semibold text-foreground tabular-nums transition-colors hover:bg-muted focus-visible:border-[#0095F6] focus-visible:outline-none',
          className,
        )}
      >
        <span className="inline-flex min-w-0 items-center gap-2">
          <Calendar className="size-3.5 shrink-0 text-[#0095F6]" aria-hidden="true" />
          <span className={cn('truncate', !value && 'font-sans text-muted-foreground')}>
            {displayLabel}
          </span>
        </span>
        <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
      </button>

      <PickerModalShell
        open={open}
        onClose={() => setOpen(false)}
        title={title}
        subtitle={value ? formatDisplayDate(value) : placeholder}
      >
        {/* Month / Year Navigation Bar */}
        <div className="mb-3 flex items-center justify-between gap-2">
          <button
            type="button"
            disabled={
              (viewMode === 'days' && !canGoPrevMonth) ||
              (viewMode === 'months' && cursorYear <= minAllowedYear) ||
              (viewMode === 'years' && !canGoPrevYearPage)
            }
            onClick={() => {
              if (viewMode === 'days') {
                if (cursorMonth === 1) {
                  setCursorMonth(12)
                  setCursorYear((y) => Math.max(minAllowedYear, y - 1))
                } else {
                  setCursorMonth((m) => m - 1)
                }
              } else if (viewMode === 'months') {
                setCursorYear((y) => Math.max(minAllowedYear, y - 1))
              } else {
                setYearPageStart((s) => Math.max(PERPETUAL_MIN_YEAR, s - YEAR_PAGE_SIZE))
              }
            }}
            aria-label={viewMode === 'years' ? 'Previous 12 years' : 'Previous'}
            className="flex size-9 items-center justify-center rounded-xl bg-muted/70 text-foreground transition-colors hover:bg-muted disabled:opacity-35"
          >
            <ChevronLeft className="size-4" aria-hidden="true" />
          </button>

          <div className="flex items-center gap-1">
            {viewMode === 'years' ? (
              <button
                type="button"
                onClick={() => setViewMode('days')}
                className="rounded-xl bg-[#0095F6] px-3 py-1.5 font-mono text-xs font-bold text-white tabular-nums transition-colors"
              >
                {yearGrid[0]} – {yearGrid[yearGrid.length - 1]}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setViewMode((m) => (m === 'months' ? 'days' : 'months'))}
                  className={cn(
                    'rounded-xl px-2.5 py-1.5 text-xs font-bold transition-colors',
                    viewMode === 'months'
                      ? 'bg-[#0095F6] text-white'
                      : 'bg-muted/60 text-foreground hover:bg-muted',
                  )}
                >
                  {MONTH_FULL_NAMES[cursorMonth - 1]}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setYearPageStart(getYearPageStart(cursorYear))
                    setViewMode('years')
                  }}
                  className="rounded-xl bg-muted/60 px-2.5 py-1.5 font-mono text-xs font-bold text-foreground tabular-nums transition-colors hover:bg-muted"
                >
                  {cursorYear}
                </button>
              </>
            )}
          </div>

          <button
            type="button"
            disabled={
              (viewMode === 'days' && !canGoNextMonth) ||
              (viewMode === 'months' && cursorYear >= maxAllowedYear) ||
              (viewMode === 'years' && !canGoNextYearPage)
            }
            onClick={() => {
              if (viewMode === 'days') {
                if (cursorMonth === 12) {
                  setCursorMonth(1)
                  setCursorYear((y) => Math.min(maxAllowedYear, y + 1))
                } else {
                  setCursorMonth((m) => m + 1)
                }
              } else if (viewMode === 'months') {
                setCursorYear((y) => Math.min(maxAllowedYear, y + 1))
              } else {
                setYearPageStart((s) =>
                  Math.min(PERPETUAL_MAX_YEAR - YEAR_PAGE_SIZE + 1, s + YEAR_PAGE_SIZE),
                )
              }
            }}
            aria-label={viewMode === 'years' ? 'Next 12 years' : 'Next'}
            className="flex size-9 items-center justify-center rounded-xl bg-muted/70 text-foreground transition-colors hover:bg-muted disabled:opacity-35"
          >
            <ChevronRight className="size-4" aria-hidden="true" />
          </button>
        </div>

        {/* Days View */}
        {viewMode === 'days' && (
          <>
            <div className="mb-1.5 grid grid-cols-7 gap-1 text-center">
              {WEEKDAY_LABELS.map((wd) => (
                <span
                  key={wd}
                  className="py-1 text-[10px] font-bold tracking-wider text-muted-foreground uppercase"
                >
                  {wd}
                </span>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-1">
              {dayCells.map((cell, idx) => {
                if (!cell.day || !cell.iso) {
                  return <span key={`empty_${idx}`} className="h-9" aria-hidden="true" />
                }
                const isSelected = value === cell.iso
                const isToday = todayIso === cell.iso
                const isDisabled =
                  Boolean(effectiveMax && cell.iso > effectiveMax) ||
                  Boolean(minDate && cell.iso < minDate)
                return (
                  <button
                    key={cell.iso}
                    type="button"
                    disabled={isDisabled}
                    onClick={() => handleSelectIso(cell.iso!)}
                    className={cn(
                      'relative flex h-9 items-center justify-center rounded-xl font-mono text-xs font-semibold tabular-nums transition-all active:scale-95',
                      isSelected
                        ? 'bg-[#0095F6] font-bold text-white shadow-xs'
                        : isToday
                          ? 'bg-[#0095F6]/15 font-bold text-[#0077CC] ring-1 ring-[#0095F6]/50 dark:text-[#0095F6]'
                          : 'text-foreground hover:bg-muted',
                      isDisabled && 'cursor-not-allowed opacity-30 hover:bg-transparent',
                    )}
                  >
                    {cell.day}
                  </button>
                )
              })}
            </div>
          </>
        )}

        {/* Month Jump Grid */}
        {viewMode === 'months' && (
          <div className="grid grid-cols-3 gap-2 py-1">
            {MONTH_SHORT_NAMES.map((mName, idx) => {
              const mNum = idx + 1
              const isSelected = mNum === cursorMonth
              const isDisabled =
                Boolean(
                  maxParsed &&
                    (cursorYear > maxParsed.year ||
                      (cursorYear === maxParsed.year && mNum > maxParsed.month)),
                ) ||
                Boolean(
                  minParsed &&
                    (cursorYear < minParsed.year ||
                      (cursorYear === minParsed.year && mNum < minParsed.month)),
                )
              return (
                <button
                  key={mName}
                  type="button"
                  disabled={isDisabled}
                  onClick={() => {
                    setCursorMonth(mNum)
                    setViewMode('days')
                  }}
                  className={cn(
                    'flex h-11 items-center justify-center rounded-xl text-xs font-semibold transition-all active:scale-95',
                    isSelected
                      ? 'bg-[#0095F6] font-bold text-white shadow-xs'
                      : 'bg-muted/55 text-foreground hover:bg-muted',
                    isDisabled && 'cursor-not-allowed opacity-30 hover:bg-muted/55',
                  )}
                >
                  {mName}
                </button>
              )
            })}
          </div>
        )}

        {/* Year Jump Grid (Perpetual 12-Year Calendar Pages) */}
        {viewMode === 'years' && (
          <div className="grid grid-cols-3 gap-2 py-1">
            {yearGrid.map((yr) => {
              const isSelected = yr === cursorYear
              const isCurrentYear = yr === parsedToday.year
              const isDisabled = yr < minAllowedYear || yr > maxAllowedYear
              return (
                <button
                  key={yr}
                  type="button"
                  disabled={isDisabled}
                  onClick={() => {
                    setCursorYear(yr)
                    if (maxParsed && yr === maxParsed.year && cursorMonth > maxParsed.month) {
                      setCursorMonth(maxParsed.month)
                    }
                    if (minParsed && yr === minParsed.year && cursorMonth < minParsed.month) {
                      setCursorMonth(minParsed.month)
                    }
                    setViewMode('months')
                  }}
                  className={cn(
                    'flex h-11 items-center justify-center rounded-xl font-mono text-xs font-bold tabular-nums transition-all active:scale-95',
                    isSelected
                      ? 'bg-[#0095F6] text-white shadow-xs'
                      : isCurrentYear
                        ? 'bg-[#0095F6]/15 text-[#0077CC] ring-1 ring-[#0095F6]/45 dark:text-[#0095F6]'
                        : 'bg-muted/55 text-foreground hover:bg-muted',
                    isDisabled && 'cursor-not-allowed opacity-30 hover:bg-muted/55',
                  )}
                >
                  {yr}
                </button>
              )
            })}
          </div>
        )}

        {/* Footer Actions */}
        <div className="mt-4 flex items-center justify-between gap-2 border-t border-border/50 pt-3">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleSelectIso(todayIso)}
              className="rounded-xl bg-[#0095F6]/12 px-3 py-2 text-xs font-bold text-[#0077CC] transition-colors hover:bg-[#0095F6]/20 dark:text-[#0095F6]"
            >
              Today
            </button>
            {allowClear && (
              <button
                type="button"
                onClick={() => {
                  onChange('')
                  setOpen(false)
                }}
                className="rounded-xl bg-muted/70 px-3 py-2 text-xs font-semibold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                {clearLabel}
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded-xl bg-muted px-3.5 py-2 text-xs font-semibold text-foreground transition-colors hover:bg-muted/80"
          >
            Done
          </button>
        </div>
      </PickerModalShell>
    </>
  )
}

/* ==========================================================================
   2. CALENDAR MONTH & YEAR PICKER (Visual 3x4 Month Calendar + Year Switcher)
   ========================================================================== */

export type CalendarMonthYearPickerProps = {
  id?: string
  /** 'YYYY-MM' or 'overall' when allowAllMonths is enabled */
  value: string
  year?: number
  onChange: (nextValue: string, nextYear: number) => void
  onYearChange?: (nextYear: number) => void
  allowAllMonths?: boolean
  allMonthsLabel?: string
  shortMonthLabels?: boolean
  disallowFuture?: boolean
  availableYears?: number[]
  ariaLabel?: string
  className?: string
  title?: string
}

export function CalendarMonthYearPicker({
  id,
  value,
  year,
  onChange,
  onYearChange,
  allowAllMonths = false,
  allMonthsLabel = 'All Months',
  shortMonthLabels = false,
  disallowFuture = false,
  availableYears,
  ariaLabel = 'Choose month and year from calendar',
  className,
  title = 'Select Month & Year',
}: CalendarMonthYearPickerProps) {
  const [open, setOpen] = useState(false)
  const [showYearGrid, setShowYearGrid] = useState(false)

  const now = new Date()
  const currentYear = now.getFullYear()
  const currentMonth = now.getMonth() + 1

  const isOverall = value === 'overall'
  const match = !isOverall ? /^(\d{4})-(\d{2})$/.exec(value) : null
  const rawYear = match ? Number(match[1]) : (year ?? currentYear)
  const activeYear = disallowFuture ? Math.min(rawYear, currentYear) : rawYear
  const rawMonth = match ? Number(match[2]) : currentMonth
  const activeMonth =
    disallowFuture && activeYear === currentYear
      ? Math.min(rawMonth, currentMonth)
      : rawMonth

  const [cursorYear, setCursorYear] = useState<number>(activeYear)
  const [yearPageStart, setYearPageStart] = useState<number>(getYearPageStart(activeYear))

  // Perpetual calendar bounds: every past & future year (1900 - 2199), clamped only when disallowFuture is true
  void availableYears
  const minAllowedYear = PERPETUAL_MIN_YEAR
  const maxAllowedYear = disallowFuture ? currentYear : PERPETUAL_MAX_YEAR

  const yearPage = useMemo(() => {
    const list: number[] = []
    for (let i = 0; i < YEAR_PAGE_SIZE; i++) {
      const yr = yearPageStart + i
      if (yr <= PERPETUAL_MAX_YEAR) {
        list.push(yr)
      }
    }
    return list
  }, [yearPageStart])

  const canGoPrevYearPage = yearPageStart > minAllowedYear
  const canGoNextYearPage = yearPageStart + YEAR_PAGE_SIZE <= maxAllowedYear

  const handleOpen = () => {
    setCursorYear(activeYear)
    setYearPageStart(getYearPageStart(activeYear))
    setShowYearGrid(false)
    setOpen(true)
  }

  const displayMonthLabel = isOverall
    ? allMonthsLabel
    : shortMonthLabels
      ? MONTH_SHORT_NAMES[activeMonth - 1]
      : MONTH_FULL_NAMES[activeMonth - 1]

  const commitMonth = (monthNum: number, targetYear: number) => {
    const safeYear = disallowFuture ? Math.min(targetYear, currentYear) : targetYear
    const safeMonth =
      disallowFuture && safeYear === currentYear
        ? Math.min(monthNum, currentMonth)
        : monthNum
    onYearChange?.(safeYear)
    onChange(`${safeYear}-${pad2(safeMonth)}`, safeYear)
    setOpen(false)
  }

  const commitOverall = (targetYear: number) => {
    const safeYear = disallowFuture ? Math.min(targetYear, currentYear) : targetYear
    onYearChange?.(safeYear)
    onChange('overall', safeYear)
    setOpen(false)
  }

  return (
    <>
      <button
        id={id}
        type="button"
        onClick={handleOpen}
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={cn(
          'inline-flex h-9 min-w-0 cursor-pointer items-center justify-between gap-2 rounded-xl border border-border/50 bg-muted/70 px-3 text-xs font-semibold text-foreground transition-colors hover:bg-muted focus-visible:border-[#0095F6] focus-visible:outline-none',
          className,
        )}
      >
        <span className="inline-flex min-w-0 items-center gap-1.5">
          <Calendar className="size-3.5 shrink-0 text-[#0095F6]" aria-hidden="true" />
          <span className="truncate">{displayMonthLabel}</span>
          <span className="shrink-0 font-mono font-bold text-[#0077CC] tabular-nums dark:text-[#0095F6]">
            {activeYear}
          </span>
        </span>
        <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
      </button>

      <PickerModalShell
        open={open}
        onClose={() => setOpen(false)}
        title={title}
        subtitle={`${displayMonthLabel} · ${activeYear}`}
      >
        {/* Year / Decade Stepper Bar */}
        <div className="mb-3 flex items-center justify-between gap-2">
          <button
            type="button"
            disabled={showYearGrid ? !canGoPrevYearPage : cursorYear <= minAllowedYear}
            onClick={() => {
              if (showYearGrid) {
                setYearPageStart((s) => Math.max(PERPETUAL_MIN_YEAR, s - YEAR_PAGE_SIZE))
              } else {
                setCursorYear((y) => Math.max(minAllowedYear, y - 1))
              }
            }}
            aria-label={showYearGrid ? 'Previous 12 years' : 'Previous year'}
            className="flex size-9 items-center justify-center rounded-xl bg-muted/70 text-foreground transition-colors hover:bg-muted disabled:opacity-35"
          >
            <ChevronLeft className="size-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => {
              setShowYearGrid((v) => {
                const next = !v
                if (next) setYearPageStart(getYearPageStart(cursorYear))
                return next
              })
            }}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-xl px-4 py-2 font-mono text-sm font-bold tabular-nums transition-colors',
              showYearGrid
                ? 'bg-[#0095F6] text-white'
                : 'bg-muted/65 text-foreground hover:bg-muted',
            )}
          >
            <span>
              {showYearGrid
                ? `${yearPage[0]} – ${yearPage[yearPage.length - 1]}`
                : cursorYear}
            </span>
            <ChevronDown
              className={cn('size-3.5 transition-transform', showYearGrid && 'rotate-180')}
              aria-hidden="true"
            />
          </button>

          <button
            type="button"
            disabled={showYearGrid ? !canGoNextYearPage : cursorYear >= maxAllowedYear}
            onClick={() => {
              if (showYearGrid) {
                setYearPageStart((s) =>
                  Math.min(PERPETUAL_MAX_YEAR - YEAR_PAGE_SIZE + 1, s + YEAR_PAGE_SIZE),
                )
              } else {
                setCursorYear((y) => Math.min(maxAllowedYear, y + 1))
              }
            }}
            aria-label={showYearGrid ? 'Next 12 years' : 'Next year'}
            className="flex size-9 items-center justify-center rounded-xl bg-muted/70 text-foreground transition-colors hover:bg-muted disabled:opacity-35"
          >
            <ChevronRight className="size-4" aria-hidden="true" />
          </button>
        </div>

        {showYearGrid ? (
          <div className="grid grid-cols-3 gap-2 py-1">
            {yearPage.map((yr) => {
              const isSelected = yr === cursorYear
              const isCurrentYear = yr === currentYear
              const isDisabled = yr < minAllowedYear || yr > maxAllowedYear
              return (
                <button
                  key={yr}
                  type="button"
                  disabled={isDisabled}
                  onClick={() => {
                    setCursorYear(yr)
                    setShowYearGrid(false)
                  }}
                  className={cn(
                    'flex h-11 items-center justify-center rounded-xl font-mono text-xs font-bold tabular-nums transition-all active:scale-95',
                    isSelected
                      ? 'bg-[#0095F6] text-white shadow-xs'
                      : isCurrentYear
                        ? 'bg-[#0095F6]/15 text-[#0077CC] ring-1 ring-[#0095F6]/45 dark:text-[#0095F6]'
                        : 'bg-muted/55 text-foreground hover:bg-muted',
                    isDisabled && 'cursor-not-allowed opacity-30 hover:bg-muted/55',
                  )}
                >
                  {yr}
                </button>
              )
            })}
          </div>
        ) : (
          <div className="space-y-2.5">
            {allowAllMonths && (
              <button
                type="button"
                onClick={() => commitOverall(cursorYear)}
                className={cn(
                  'flex h-10 w-full items-center justify-center rounded-xl text-xs font-bold transition-all active:scale-[0.98]',
                  isOverall && cursorYear === activeYear
                    ? 'bg-[#0095F6] text-white shadow-xs'
                    : 'bg-muted/60 text-foreground hover:bg-muted',
                )}
              >
                {allMonthsLabel} ({cursorYear})
              </button>
            )}

            <div className="grid grid-cols-3 gap-2">
              {MONTH_SHORT_NAMES.map((shortName, idx) => {
                const monthNum = idx + 1
                const isSelected =
                  !isOverall && cursorYear === activeYear && monthNum === activeMonth
                const isThisMonth = cursorYear === currentYear && monthNum === currentMonth
                const isDisabled =
                  disallowFuture &&
                  (cursorYear > currentYear ||
                    (cursorYear === currentYear && monthNum > currentMonth))

                return (
                  <button
                    key={shortName}
                    type="button"
                    disabled={isDisabled}
                    onClick={() => commitMonth(monthNum, cursorYear)}
                    className={cn(
                      'flex h-11 flex-col items-center justify-center rounded-xl text-xs font-semibold transition-all active:scale-95',
                      isSelected
                        ? 'bg-[#0095F6] font-bold text-white shadow-xs'
                        : isThisMonth
                          ? 'bg-[#0095F6]/15 font-bold text-[#0077CC] ring-1 ring-[#0095F6]/45 dark:text-[#0095F6]'
                          : 'bg-muted/55 text-foreground hover:bg-muted',
                      isDisabled && 'cursor-not-allowed opacity-30 hover:bg-muted/55',
                    )}
                  >
                    <span>{shortName}</span>
                  </button>
                )
              })}
            </div>
          </div>
        )}

        <div className="mt-4 flex items-center justify-between gap-2 border-t border-border/50 pt-3">
          <button
            type="button"
            onClick={() => commitMonth(currentMonth, currentYear)}
            className="rounded-xl bg-[#0095F6]/12 px-3 py-2 text-xs font-bold text-[#0077CC] transition-colors hover:bg-[#0095F6]/20 dark:text-[#0095F6]"
          >
            This Month
          </button>
          <button
            type="button"
            onClick={() => {
              if (cursorYear !== activeYear) {
                if (isOverall) {
                  commitOverall(cursorYear)
                } else {
                  commitMonth(activeMonth, cursorYear)
                }
              } else {
                setOpen(false)
              }
            }}
            className={cn(
              'rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors',
              cursorYear !== activeYear
                ? 'bg-[#0095F6] font-bold text-white hover:bg-[#0077CC]'
                : 'bg-muted text-foreground hover:bg-muted/80',
            )}
          >
            {cursorYear !== activeYear ? `Set ${cursorYear}` : 'Close'}
          </button>
        </div>
      </PickerModalShell>
    </>
  )
}

/* ==========================================================================
   3. CLOCK TIME PICKER (Tactile 12-Hour Interactive Time Picker Sheet)
   ========================================================================== */

export type ClockTimePickerProps = {
  id?: string
  /** 24-hour 'HH:mm' string */
  value: string
  onChange: (next24h: string) => void
  disallowFuture?: boolean
  maxTime?: string
  onResetToLive?: () => void
  isManual?: boolean
  ariaLabel?: string
  className?: string
  compact?: boolean
  title?: string
}

export function ClockTimePicker({
  id,
  value,
  onChange,
  disallowFuture = false,
  maxTime,
  onResetToLive,
  ariaLabel = 'Choose time',
  className,
  compact = false,
  title = 'Select Time',
}: ClockTimePickerProps) {
  const [open, setOpen] = useState(false)
  const [step, setStep] = useState<'hour' | 'minute'>('hour')

  const parsedInitial = parse24hTime(value)
  const [draftHour, setDraftHour] = useState<number>(parsedInitial.hour12)
  const [draftMinute, setDraftMinute] = useState<number>(parsedInitial.minute)
  const [draftPeriod, setDraftPeriod] = useState<'AM' | 'PM'>(parsedInitial.period)

  const effectiveMaxTime = disallowFuture
    ? maxTime && maxTime < getLocalNowTime24()
      ? maxTime
      : getLocalNowTime24()
    : maxTime

  const handleOpen = () => {
    const p = parse24hTime(value)
    setDraftHour(p.hour12)
    setDraftMinute(p.minute)
    setDraftPeriod(p.period)
    setStep('hour')
    setOpen(true)
  }

  const isCandidateDisabled = (h12: number, min: number, per: 'AM' | 'PM') => {
    if (!effectiveMaxTime) return false
    return to24hTime(h12, min, per) > effectiveMaxTime
  }

  const clampAndSet = (h12: number, min: number, per: 'AM' | 'PM') => {
    let next24 = to24hTime(h12, min, per)
    if (effectiveMaxTime && next24 > effectiveMaxTime) {
      next24 = effectiveMaxTime
    }
    const p = parse24hTime(next24)
    setDraftHour(p.hour12)
    setDraftMinute(p.minute)
    setDraftPeriod(p.period)
  }

  const handleConfirm = () => {
    let next24 = to24hTime(draftHour, draftMinute, draftPeriod)
    if (effectiveMaxTime && next24 > effectiveMaxTime) {
      next24 = effectiveMaxTime
    }
    onChange(next24)
    setOpen(false)
  }

  const handleUseNow = () => {
    if (onResetToLive) {
      onResetToLive()
      setOpen(false)
      return
    }
    const now24 = getLocalNowTime24()
    onChange(now24)
    setOpen(false)
  }

  const displayText = format12hDisplay(value)

  return (
    <>
      <button
        id={id}
        type="button"
        onClick={handleOpen}
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={cn(
          'inline-flex h-10 min-w-0 cursor-pointer items-center justify-between gap-2 rounded-xl border border-border/60 bg-muted/65 px-3 text-left font-mono text-xs font-semibold text-foreground tabular-nums transition-colors hover:bg-muted focus-visible:border-[#0095F6] focus-visible:outline-none',
          compact && 'h-8 rounded-lg px-2 text-[11px]',
          className,
        )}
      >
        <span className="inline-flex min-w-0 items-center gap-1.5">
          <Clock
            className={cn('shrink-0 text-[#0095F6]', compact ? 'size-3' : 'size-3.5')}
            aria-hidden="true"
          />
          <span className="truncate">{displayText}</span>
        </span>
        {!compact && (
          <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        )}
      </button>

      <PickerModalShell
        open={open}
        onClose={() => setOpen(false)}
        title={title}
        subtitle="Tap hour, minute, and AM / PM"
      >
        {/* Tactile Digital Readout Header */}
        <div className="mb-4 flex items-center justify-between gap-2 rounded-2xl bg-muted/55 p-3">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setStep('hour')}
              className={cn(
                'flex h-13 w-14 items-center justify-center rounded-xl font-mono text-2xl font-bold tabular-nums transition-all',
                step === 'hour'
                  ? 'bg-[#0095F6] text-white shadow-xs'
                  : 'bg-card text-foreground hover:bg-muted',
              )}
              aria-label="Edit hour"
            >
              {pad2(draftHour)}
            </button>
            <span className="font-mono text-2xl font-bold text-muted-foreground">:</span>
            <button
              type="button"
              onClick={() => setStep('minute')}
              className={cn(
                'flex h-13 w-14 items-center justify-center rounded-xl font-mono text-2xl font-bold tabular-nums transition-all',
                step === 'minute'
                  ? 'bg-[#0095F6] text-white shadow-xs'
                  : 'bg-card text-foreground hover:bg-muted',
              )}
              aria-label="Edit minute"
            >
              {pad2(draftMinute)}
            </button>
          </div>

          {/* AM / PM Segmented Toggle */}
          <div className="grid grid-cols-1 gap-1 rounded-xl bg-card p-1">
            {(['AM', 'PM'] as const).map((per) => {
              const disabled =
                Boolean(effectiveMaxTime) &&
                per === 'PM' &&
                to24hTime(12, 0, 'PM') > effectiveMaxTime!
              return (
                <button
                  key={per}
                  type="button"
                  disabled={disabled}
                  onClick={() => clampAndSet(draftHour, draftMinute, per)}
                  className={cn(
                    'rounded-lg px-3 py-1.5 font-mono text-xs font-bold transition-all',
                    draftPeriod === per
                      ? 'bg-[#0095F6] text-white shadow-xs'
                      : 'text-muted-foreground hover:text-foreground',
                    disabled && 'cursor-not-allowed opacity-30',
                  )}
                >
                  {per}
                </button>
              )
            })}
          </div>
        </div>

        {/* Hour Grid (01-12) */}
        {step === 'hour' ? (
          <div className="space-y-2">
            <p className="text-[11px] font-bold tracking-wider text-muted-foreground uppercase">
              Select Hour ({draftPeriod})
            </p>
            <div className="grid grid-cols-4 gap-2">
              {HOUR_OPTIONS_12.map((h) => {
                const isSelected = draftHour === h
                const disabled = isCandidateDisabled(h, 0, draftPeriod)
                return (
                  <button
                    key={h}
                    type="button"
                    disabled={disabled}
                    onClick={() => {
                      clampAndSet(h, draftMinute, draftPeriod)
                      setStep('minute')
                    }}
                    className={cn(
                      'flex h-11 items-center justify-center rounded-xl font-mono text-sm font-bold tabular-nums transition-all active:scale-95',
                      isSelected
                        ? 'bg-[#0095F6] text-white shadow-xs'
                        : 'bg-muted/55 text-foreground hover:bg-muted',
                      disabled && 'cursor-not-allowed opacity-30 hover:bg-muted/55',
                    )}
                  >
                    {pad2(h)}
                  </button>
                )
              })}
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-bold tracking-wider text-muted-foreground uppercase">
                Select Minute
              </p>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    const nextMin = (draftMinute + 59) % 60
                    clampAndSet(draftHour, nextMin, draftPeriod)
                  }}
                  aria-label="Decrease minute by 1"
                  className="flex size-8 items-center justify-center rounded-lg bg-muted/70 text-foreground transition-colors hover:bg-muted active:scale-95"
                >
                  <Minus className="size-3.5" aria-hidden="true" />
                </button>
                <span className="min-w-[34px] text-center font-mono text-xs font-bold text-foreground tabular-nums">
                  :{pad2(draftMinute)}
                </span>
                <button
                  type="button"
                  disabled={isCandidateDisabled(
                    draftHour,
                    (draftMinute + 1) % 60,
                    draftPeriod,
                  )}
                  onClick={() => {
                    const nextMin = (draftMinute + 1) % 60
                    clampAndSet(draftHour, nextMin, draftPeriod)
                  }}
                  aria-label="Increase minute by 1"
                  className="flex size-8 items-center justify-center rounded-lg bg-muted/70 text-foreground transition-colors hover:bg-muted active:scale-95 disabled:opacity-35"
                >
                  <Plus className="size-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-4 gap-2">
              {MINUTE_STOPS_5.map((m) => {
                const isSelected = draftMinute === m
                const disabled = isCandidateDisabled(draftHour, m, draftPeriod)
                return (
                  <button
                    key={m}
                    type="button"
                    disabled={disabled}
                    onClick={() => clampAndSet(draftHour, m, draftPeriod)}
                    className={cn(
                      'flex h-11 items-center justify-center rounded-xl font-mono text-sm font-bold tabular-nums transition-all active:scale-95',
                      isSelected
                        ? 'bg-[#0095F6] text-white shadow-xs'
                        : 'bg-muted/55 text-foreground hover:bg-muted',
                      disabled && 'cursor-not-allowed opacity-30 hover:bg-muted/55',
                    )}
                  >
                    :{pad2(m)}
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {/* Footer Actions */}
        <div className="mt-4 flex items-center justify-between gap-2 border-t border-border/50 pt-3">
          <button
            type="button"
            onClick={handleUseNow}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0095F6]/12 px-3 py-2 text-xs font-bold text-[#0077CC] transition-colors hover:bg-[#0095F6]/20 dark:text-[#0095F6]"
          >
            <RotateCcw className="size-3.5" aria-hidden="true" />
            <span>Now</span>
          </button>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-xl bg-muted px-3 py-2 text-xs font-semibold text-foreground transition-colors hover:bg-muted/80"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              className="rounded-xl bg-[#0095F6] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-[#0077CC]"
            >
              Set Time
            </button>
          </div>
        </div>
      </PickerModalShell>
    </>
  )
}
