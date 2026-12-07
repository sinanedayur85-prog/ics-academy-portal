'use client'

import { CalendarMonthYearPicker } from '@/components/ui/calendar-time-pickers'
import { getAvailableYears, parseMonthId } from '@/components/dashboard/data'
import { cn } from '@/lib/utils'

type MonthYearSelectProps = {
  /** Value in 'YYYY-MM' format, or 'overall' when allowAllMonths is enabled */
  value: string
  onChange: (nextValue: string, nextYear: number) => void
  /** Optional active year used when value === 'overall' */
  year?: number
  /** Alias for year */
  selectedYear?: number
  onYearChange?: (nextYear: number) => void
  allowAllMonths?: boolean
  allMonthsLabel?: string
  shortMonthLabels?: boolean
  idPrefix?: string
  disallowFuture?: boolean
  className?: string
  selectClassName?: string
}

export function MonthYearSelect({
  value,
  onChange,
  year,
  selectedYear,
  onYearChange,
  allowAllMonths = false,
  allMonthsLabel = 'All Months',
  shortMonthLabels = false,
  idPrefix = 'period',
  disallowFuture = false,
  className,
  selectClassName,
}: MonthYearSelectProps) {
  const isOverall = value === 'overall'
  const parsed = !isOverall ? parseMonthId(value) : null
  const activeYear = parsed?.year ?? year ?? selectedYear ?? new Date().getFullYear()
  const years = getAvailableYears([activeYear])

  return (
    <div className={cn('inline-flex items-center', className)}>
      <CalendarMonthYearPicker
        id={`${idPrefix}-calendar`}
        value={value}
        year={activeYear}
        onChange={onChange}
        onYearChange={onYearChange}
        allowAllMonths={allowAllMonths}
        allMonthsLabel={allMonthsLabel}
        shortMonthLabels={shortMonthLabels}
        disallowFuture={disallowFuture}
        availableYears={years}
        ariaLabel="Select month and year from calendar"
        className={selectClassName}
      />
    </div>
  )
}

