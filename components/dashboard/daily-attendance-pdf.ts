'use client'

import type { jsPDF } from 'jspdf'
import {
  ALL_ACADEMY_CLASS_NAMES,
  CLASS_USTHADS,
  getActiveSemester,
  getClassSemesterTimetableByClassName,
  getEffectiveStudentAttendance,
  getOfficialHolidayForPeriod,
  getUsthadEffectivePeriodsForDate,
  getUsthadRegisteredLeaveForPeriod,
  isNonTeachingTimetableSlot,
  loadActiveOnLeaveStudentsForClass,
  loadAttendanceOverrides,
  loadCustomNotices,
  loadPeriodAttendanceSubmissions,
  normalizeArabicTimetableText,
  normalizeClassName,
  sanitizeTimetableTeacher,
  students,
  type AttendanceOverrideMap,
  type ClassUsthad,
  type Notice,
  type PeriodAttendanceSubmission,
} from '@/components/dashboard/data'
import {
  loadVectorPdfAssets,
  registerOfficialVectorPdfFonts,
  shapeArabicLineForUthmanVector,
} from '@/components/dashboard/study-note-pdf'
import { downloadBlobOnDevice } from '@/lib/mobile-pdf'

const ARABIC_REGEX = /[\u0600-\u06FF]/

function formatDateReadable(dateIso: string): string {
  const parts = String(dateIso || '').split('-')
  if (parts.length !== 3) return dateIso || ''
  const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]))
  if (Number.isNaN(d.getTime())) return dateIso
  return new Intl.DateTimeFormat('en-GB', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d)
}

function fitText(pdf: jsPDF, text: string, maxWidth: number): string {
  const clean = String(text || '').replace(/\s+/g, ' ').trim()
  if (!clean) return ''
  if (pdf.getTextWidth(clean) <= maxWidth) return clean
  let out = clean
  while (out.length > 2 && pdf.getTextWidth(`${out}...`) > maxWidth) {
    out = out.slice(0, -1).trimEnd()
  }
  return `${out}...`
}

function drawSafeText(
  pdf: jsPDF,
  text: string,
  x: number,
  y: number,
  opts: {
    maxWidth?: number
    fontSize?: number
    weight?: 'normal' | 'semibold' | 'bold'
    align?: 'left' | 'center' | 'right'
    hasUthman: boolean
    setLatinFont: (w: 'normal' | 'semibold' | 'bold') => void
  },
) {
  const value = normalizeArabicTimetableText(text) || String(text || '').trim()
  if (!value) return
  const baseSize = opts.fontSize ?? 8
  if (opts.hasUthman && ARABIC_REGEX.test(value)) {
    const shaped = shapeArabicLineForUthmanVector(value, false)
    pdf.setFont('UthmanTN1', opts.weight === 'normal' ? 'normal' : 'bold')
    let sz = Math.max(baseSize, 8.2)
    pdf.setFontSize(sz)
    if (opts.maxWidth && opts.maxWidth > 0) {
      while (sz > 5.8 && pdf.getTextWidth(shaped) > opts.maxWidth) {
        sz = Math.round((sz - 0.3) * 100) / 100
        pdf.setFontSize(sz)
      }
    }
    pdf.text(shaped, x, y, opts.align ? { align: opts.align } : undefined)
    opts.setLatinFont('normal')
    return
  }
  opts.setLatinFont(opts.weight ?? 'normal')
  pdf.setFontSize(baseSize)
  const fitted = opts.maxWidth ? fitText(pdf, value, opts.maxWidth) : value
  pdf.text(fitted, x, y, opts.align ? { align: opts.align } : undefined)
}

async function initVectorAttendancePdf(orientation: 'portrait' | 'landscape' = 'portrait') {
  const { jsPDF } = await import('jspdf')
  const pdf = new jsPDF({
    orientation,
    unit: 'mm',
    format: 'a4',
    compress: true,
  })

  let hasPoppins = false
  let hasSora = false
  let hasElMessiri = false
  let hasUthman = false
  let logoDataUrl: string | null = null

  try {
    const assets = await loadVectorPdfAssets()
    registerOfficialVectorPdfFonts(pdf, assets)
    hasPoppins = true
    hasSora = true
    hasElMessiri = true
    hasUthman = true
    logoDataUrl = assets.logoDataUrl
  } catch {
    // Fallback to built-in vector Helvetica
  }

  const setLatinFont = (style: 'normal' | 'semibold' | 'bold') => {
    if (hasPoppins) {
      pdf.setFont('Poppins', style)
    } else {
      pdf.setFont('helvetica', style === 'normal' ? 'normal' : 'bold')
    }
  }

  const setSoraFont = (style: 'normal' | 'semibold' | 'bold') => {
    if (hasSora) {
      pdf.setFont('Sora', style)
    } else {
      setLatinFont(style)
    }
  }

  const setBrandFont = () => {
    if (hasElMessiri) {
      pdf.setFont('ElMessiri', 'bold')
    } else {
      setLatinFont('bold')
    }
  }

  return { pdf, logoDataUrl, hasUthman, setLatinFont, setSoraFont, setBrandFont }
}

function drawAcademyHeader(params: {
  pdf: jsPDF
  logoDataUrl: string | null
  setLatinFont: (s: 'normal' | 'semibold' | 'bold') => void
  setBrandFont: () => void
  title: string
  subtitleLeft: string
  subtitleRight: string
}): number {
  const { pdf, logoDataUrl, setLatinFont, setBrandFont, title, subtitleLeft, subtitleRight } =
    params
  const pageW = pdf.internal.pageSize.getWidth()
  const marginX = 12
  const contentW = pageW - marginX * 2
  const topY = 10
  const headerH = 25

  // Outer crisp vector card
  pdf.setFillColor(246, 250, 248)
  pdf.setDrawColor(16, 128, 72)
  pdf.setLineWidth(0.45)
  pdf.roundedRect(marginX, topY, contentW, headerH, 2.5, 2.5, 'FD')

  // Top green accent bar cleanly inset inside the rounded card
  pdf.setFillColor(0, 146, 69)
  pdf.roundedRect(marginX + 0.4, topY + 0.4, contentW - 0.8, 2.0, 1.0, 1.0, 'F')

  let textStartX = marginX + 4.5
  if (logoDataUrl) {
    try {
      const LOGO_ASPECT_RATIO = 762 / 1024 // Exact natural pixel ratio of ics-mark-transparent.png (381:512)
      const badgeW = 14.6
      const badgeH = 18.2
      const badgeX = marginX + 3.8
      const badgeY = topY + 4.2
      pdf.setFillColor(255, 255, 255)
      pdf.setDrawColor(209, 231, 221)
      pdf.setLineWidth(0.25)
      pdf.roundedRect(badgeX, badgeY, badgeW, badgeH, 2.0, 2.0, 'FD')

      const innerPad = 1.4
      const maxLogoW = badgeW - innerPad * 2
      const maxLogoH = badgeH - innerPad * 2
      const drawH = Math.min(maxLogoH, maxLogoW / LOGO_ASPECT_RATIO)
      const drawW = drawH * LOGO_ASPECT_RATIO
      const imgX = badgeX + (badgeW - drawW) / 2
      const imgY = badgeY + (badgeH - drawH) / 2
      pdf.addImage(logoDataUrl, 'PNG', imgX, imgY, drawW, drawH)
      textStartX = badgeX + badgeW + 3.6
    } catch {
      // Ignore logo render fallback
    }
  }

  setBrandFont()
  pdf.setFontSize(13)
  pdf.setTextColor(0, 108, 52)
  pdf.text("ICS ACADEMY & DA'WA COLLEGE MANHAPPATTA", textStartX, topY + 9.2)

  setLatinFont('bold')
  pdf.setFontSize(9.2)
  pdf.setTextColor(15, 23, 42)
  pdf.text(title, textStartX, topY + 14.8)

  setLatinFont('normal')
  pdf.setFontSize(7.6)
  pdf.setTextColor(71, 85, 105)
  pdf.text(fitText(pdf, subtitleLeft, contentW * 0.56), textStartX, topY + 20.6)

  setLatinFont('semibold')
  pdf.setFontSize(7.8)
  pdf.setTextColor(0, 119, 204)
  pdf.text(subtitleRight, marginX + contentW - 4, topY + 20.6, { align: 'right' })

  return topY + headerH + 4
}

function drawFooterPageNumbers(
  pdf: jsPDF,
  setLatinFont: (s: 'normal' | 'semibold' | 'bold') => void,
  leftNote: string,
) {
  const totalPages = pdf.getNumberOfPages()
  const pageW = pdf.internal.pageSize.getWidth()
  const pageH = pdf.internal.pageSize.getHeight()
  for (let i = 1; i <= totalPages; i++) {
    pdf.setPage(i)
    pdf.setDrawColor(203, 213, 225)
    pdf.setLineWidth(0.25)
    pdf.line(12, pageH - 11, pageW - 12, pageH - 11)
    setLatinFont('normal')
    pdf.setFontSize(7)
    pdf.setTextColor(100, 116, 139)
    pdf.text(leftNote, 12, pageH - 6.8)
    pdf.text(`Page ${i} of ${totalPages}`, pageW - 12, pageH - 6.8, { align: 'right' })
  }
}

function summarizeSubmissionCounts(
  sub: PeriodAttendanceSubmission | undefined,
  className: string,
  dateIso?: string,
): {
  total: number
  present: number
  absent: number
  leave: number
  absentDetails: Array<{ name: string; admNo: string; reason: string }>
  leaveDetails: Array<{ name: string; admNo: string; reason: string }>
} {
  const batchStudents = students.filter(
    (s) => normalizeClassName(s.className) === normalizeClassName(className),
  )
  const absentDetails: Array<{ name: string; admNo: string; reason: string }> = []
  const leaveDetails: Array<{ name: string; admNo: string; reason: string }> = []

  if (!sub || sub.sessionStatus === 'not-held' || !sub.records || Object.keys(sub.records).length === 0) {
    return {
      total: batchStudents.length,
      present: 0,
      absent: 0,
      leave: 0,
      absentDetails,
      leaveDetails,
    }
  }

  const liveLeaveMap = loadActiveOnLeaveStudentsForClass(className, dateIso)

  let present = 0
  let absent = 0
  let leave = 0
  for (const st of batchStudents) {
    const liveLeave = liveLeaveMap[st.id]
    const status = liveLeave ? 'leave' : (sub.records[st.id] ?? 'present')
    if (status === 'absent') {
      absent += 1
      absentDetails.push({
        name: st.name,
        admNo: st.admissionNo,
        reason: sub.reasons?.[st.id] || 'Absent',
      })
    } else if (status === 'leave') {
      leave += 1
      leaveDetails.push({
        name: st.name,
        admNo: st.admissionNo,
        reason: liveLeave?.reason || sub.reasons?.[st.id] || 'On Leave',
      })
    } else {
      present += 1
    }
  }
  return { total: batchStudents.length, present, absent, leave, absentDetails, leaveDetails }
}

/**
 * Generates a crisp Vector PDF of a single Usthad's daily period attendance records
 * (including regular periods and incoming substitute duties) for the selected date.
 */
export async function exportUsthadDailyAttendanceVectorPdf(params: {
  usthad: ClassUsthad
  dateIso: string
  semester?: 1 | 2
  periodSubmissionsMap?: Record<string, PeriodAttendanceSubmission>
}): Promise<void> {
  const { usthad, dateIso } = params
  const semester = params.semester ?? getActiveSemester()
  const subsMap = params.periodSubmissionsMap ?? loadPeriodAttendanceSubmissions()
  const slots = getUsthadEffectivePeriodsForDate(usthad, dateIso, semester, subsMap)

  const { pdf, logoDataUrl, hasUthman, setLatinFont, setSoraFont, setBrandFont } =
    await initVectorAttendancePdf('portrait')

  const pageW = pdf.internal.pageSize.getWidth()
  const pageH = pdf.internal.pageSize.getHeight()
  const marginX = 12
  const contentW = pageW - marginX * 2

  const readableDate = formatDateReadable(dateIso)
  let y = drawAcademyHeader({
    pdf,
    logoDataUrl,
    setLatinFont,
    setBrandFont,
    title: 'USTHAD DAILY PERIOD ATTENDANCE REPORT (VECTOR PDF)',
    subtitleLeft: `${usthad.name} (${usthad.staffId}) · Semester ${semester}`,
    subtitleRight: `${readableDate} (${dateIso})`,
  })

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > pageH - 16) {
      pdf.addPage()
      y = 14
    }
  }

  // Compute day KPIs
  let markedPeriods = 0
  let totalPresent = 0
  let totalAbsent = 0
  let totalLeave = 0

  const pdfNotices = loadCustomNotices()
  const enrichedSlots = slots.map((slot) => {
    const key = `${dateIso}__${slot.className}__${slot.periodIndex}`
    const sub = subsMap[key]
    const officialHoliday = getOfficialHolidayForPeriod(
      slot.className,
      dateIso,
      slot.time,
      pdfNotices,
    )
    const slotLeaveInfo =
      !officialHoliday && !slot.isSubstituteSlot
        ? getUsthadRegisteredLeaveForPeriod(usthad, dateIso, slot.time)
        : null
    const hasConductedRecords = Boolean(
      !officialHoliday &&
        sub &&
        sub.sessionStatus !== 'not-held' &&
        sub.sessionStatus !== 'substituted' &&
        Object.keys(sub.records ?? {}).length > 0,
    )
    const isAutoNotHeld = Boolean(
      !officialHoliday &&
        slotLeaveInfo &&
        !slot.isSubstituteSlot &&
        !slot.substitutedToUsthad &&
        !hasConductedRecords &&
        sub?.sessionStatus !== 'substituted',
    )
    const counts =
      officialHoliday || isAutoNotHeld
        ? summarizeSubmissionCounts(undefined, slot.className, dateIso)
        : summarizeSubmissionCounts(sub, slot.className, dateIso)
    const hasRecords = Boolean(
      !officialHoliday && !isAutoNotHeld && sub?.records && Object.keys(sub.records).length > 0,
    )
    if (officialHoliday || isAutoNotHeld || (sub && (sub.sessionStatus === 'not-held' || hasRecords))) {
      markedPeriods += 1
      totalPresent += counts.present
      totalAbsent += counts.absent
      totalLeave += counts.leave
    }
    return { slot, sub, counts, hasRecords, isAutoNotHeld, slotLeaveInfo, officialHoliday }
  })

  // KPI strip
  const kpis = [
    { label: 'MY PERIODS', value: String(slots.length), color: [15, 23, 42] as const },
    {
      label: 'MARKED',
      value: `${markedPeriods}/${slots.length}`,
      color: [0, 146, 69] as const,
    },
    { label: 'TOTAL ABSENT', value: String(totalAbsent), color: [220, 38, 38] as const },
    { label: 'TOTAL ON LEAVE', value: String(totalLeave), color: [220, 38, 38] as const },
  ]
  const cardGap = 3
  const cardW = (contentW - cardGap * 3) / 4
  kpis.forEach((k, idx) => {
    const cx = marginX + idx * (cardW + cardGap)
    pdf.setFillColor(248, 250, 252)
    pdf.setDrawColor(226, 232, 240)
    pdf.setLineWidth(0.25)
    pdf.roundedRect(cx, y, cardW, 13.5, 2, 2, 'FD')
    setLatinFont('bold')
    pdf.setFontSize(6.4)
    pdf.setTextColor(100, 116, 139)
    pdf.text(k.label, cx + 3, y + 4.5)
    pdf.setFontSize(11)
    pdf.setTextColor(k.color[0], k.color[1], k.color[2])
    pdf.text(k.value, cx + 3, y + 10.8)
  })
  y += 17.5

  // Period summary table
  setLatinFont('bold')
  pdf.setFontSize(8.8)
  pdf.setTextColor(15, 23, 42)
  pdf.text(`Daily Schedule & Submission Summary (${readableDate})`, marginX, y)
  y += 3.2

  const cols = [
    { label: 'Class', w: 18 },
    { label: 'Period & Time', w: 36 },
    { label: 'Subject', w: 54 },
    { label: 'Status', w: 38 },
    { label: 'P / A / L', w: contentW - 146 },
  ]

  const drawSummaryTableHeader = () => {
    pdf.setFillColor(15, 23, 42)
    pdf.rect(marginX, y, contentW, 6.8, 'F')
    setLatinFont('bold')
    pdf.setFontSize(7.2)
    pdf.setTextColor(255, 255, 255)
    let cx = marginX
    cols.forEach((col) => {
      pdf.text(col.label, cx + 2, y + 4.6)
      cx += col.w
    })
    y += 6.8
  }

  drawSummaryTableHeader()

  if (enrichedSlots.length === 0) {
    pdf.setFillColor(248, 250, 252)
    pdf.rect(marginX, y, contentW, 9, 'FD')
    setLatinFont('normal')
    pdf.setFontSize(8)
    pdf.setTextColor(100, 116, 139)
    pdf.text('No scheduled or substitute periods found for this date.', marginX + 4, y + 5.7)
    y += 12
  } else {
    enrichedSlots.forEach(({ slot, sub, counts, hasRecords, isAutoNotHeld, officialHoliday }, idx) => {
      ensureSpace(8)
      const rowH = 7.4
      if (officialHoliday) {
        pdf.setFillColor(255, 251, 235)
        pdf.rect(marginX, y, contentW, rowH, 'F')
      } else if (isAutoNotHeld || sub?.sessionStatus === 'not-held') {
        pdf.setFillColor(254, 242, 242)
        pdf.rect(marginX, y, contentW, rowH, 'F')
      } else if (idx % 2 === 1) {
        pdf.setFillColor(248, 250, 252)
        pdf.rect(marginX, y, contentW, rowH, 'F')
      }
      pdf.setDrawColor(226, 232, 240)
      pdf.setLineWidth(0.2)
      pdf.line(marginX, y + rowH, marginX + contentW, y + rowH)

      const statusText = officialHoliday
        ? `Official Leave (${officialHoliday.title})`
        : slot.substitutedToUsthad
          ? `Sub -> ${slot.substitutedToUsthad.usthadName}`
          : isAutoNotHeld
            ? 'Not Held (Usthad On Leave)'
            : !sub
              ? 'Pending'
              : sub.sessionStatus === 'not-held'
                ? `Not Held (${sub.notHeldReason || 'Reason'})`
                : slot.isSubstituteSlot
                  ? hasRecords
                    ? 'Substitute (Marked)'
                    : 'Substitute (Pending)'
                  : 'Conducted (Marked)'

      const palText =
        officialHoliday || isAutoNotHeld || (sub && sub.sessionStatus === 'not-held')
          ? 'Locked'
          : hasRecords
            ? `${counts.present}P · ${counts.absent}A · ${counts.leave}L`
            : '—'

      let cx = marginX
      pdf.setTextColor(15, 23, 42)
      drawSafeText(pdf, slot.className, cx + 2, y + 4.9, {
        maxWidth: cols[0].w - 3,
        fontSize: 7.4,
        weight: 'bold',
        hasUthman,
        setLatinFont,
      })
      cx += cols[0].w

      pdf.setTextColor(51, 65, 85)
      drawSafeText(pdf, `${slot.periodLabel} · ${slot.time}`, cx + 2, y + 4.9, {
        maxWidth: cols[1].w - 3,
        fontSize: 6.9,
        weight: 'normal',
        hasUthman,
        setLatinFont,
      })
      cx += cols[1].w

      pdf.setTextColor(15, 23, 42)
      drawSafeText(pdf, slot.subject, cx + 2, y + 4.9, {
        maxWidth: cols[2].w - 3,
        fontSize: 7.6,
        weight: 'semibold',
        hasUthman,
        setLatinFont,
      })
      cx += cols[2].w

      if (statusText.startsWith('Not Held')) pdf.setTextColor(220, 38, 38)
      else if (statusText.includes('Marked')) pdf.setTextColor(0, 130, 62)
      else if (statusText.startsWith('Sub')) pdf.setTextColor(0, 119, 204)
      else pdf.setTextColor(180, 83, 9)

      drawSafeText(pdf, statusText, cx + 2, y + 4.9, {
        maxWidth: cols[3].w - 3,
        fontSize: 6.9,
        weight: 'semibold',
        hasUthman,
        setLatinFont,
      })
      cx += cols[3].w

      pdf.setTextColor(15, 23, 42)
      drawSafeText(pdf, palText, cx + 2, y + 4.9, {
        maxWidth: cols[4].w - 3,
        fontSize: 7.2,
        weight: 'bold',
        hasUthman,
        setLatinFont,
      })
      y += rowH
    })
  }

  y += 6

  // Detailed Student Attendance Breakdown per Marked Period
  for (const { slot, sub, counts, hasRecords, isAutoNotHeld, slotLeaveInfo, officialHoliday } of enrichedSlots) {
    if (officialHoliday) continue
    if (!isAutoNotHeld && (!sub || (!hasRecords && sub.sessionStatus !== 'not-held'))) continue

    ensureSpace(22)
    pdf.setFillColor(240, 249, 255)
    pdf.setDrawColor(186, 230, 253)
    pdf.setLineWidth(0.3)
    pdf.roundedRect(marginX, y, contentW, 10.5, 1.8, 1.8, 'FD')

    setLatinFont('bold')
    pdf.setFontSize(8.2)
    pdf.setTextColor(3, 105, 161)
    pdf.text(
      `Class ${slot.className} · ${slot.periodLabel} (${slot.time})${slot.isSubstituteSlot ? ' [Substitute]' : ''}`,
      marginX + 3,
      y + 4.5,
    )

    pdf.setTextColor(15, 23, 42)
    drawSafeText(pdf, slot.subject, marginX + contentW - 3, y + 4.5, {
      maxWidth: contentW * 0.45,
      fontSize: 8.2,
      weight: 'bold',
      align: 'right',
      hasUthman,
      setLatinFont,
    })

    setLatinFont('normal')
    pdf.setFontSize(7)
    pdf.setTextColor(isAutoNotHeld || sub?.sessionStatus === 'not-held' ? 185 : 71, isAutoNotHeld || sub?.sessionStatus === 'not-held' ? 28 : 85, isAutoNotHeld || sub?.sessionStatus === 'not-held' ? 28 : 105)
    const metaText = isAutoNotHeld
      ? `Class Not Held (Auto) · Usthad On Leave (${slotLeaveInfo?.reason || 'Leave'})`
      : sub?.sessionStatus === 'not-held'
        ? `Class Not Held · Reason: ${sub.notHeldReason || 'Not specified'} · Marked by ${sub.markedNotHeldBy || sub.submittedByName}`
        : `Present: ${counts.present}  |  Absent: ${counts.absent}  |  On Leave: ${counts.leave}  |  Submitted by: ${sub?.submittedByName ?? ''}`
    pdf.text(fitText(pdf, metaText, contentW - 6), marginX + 3, y + 8.7)
    y += 12.2

    if (isAutoNotHeld || sub?.sessionStatus === 'not-held') {
      y += 2
      continue
    }

    const batchStudents = students.filter(
      (s) => normalizeClassName(s.className) === normalizeClassName(slot.className),
    )
    const liveLeaveMap = loadActiveOnLeaveStudentsForClass(slot.className, dateIso)

    // Student roll table header
    const sCols = [
      { label: '#', w: 9 },
      { label: 'Student Name', w: 58 },
      { label: 'Adm No', w: 30 },
      { label: 'Status', w: 24 },
      { label: 'Reason / Remarks', w: contentW - 121 },
    ]
    const drawStudentHeader = () => {
      pdf.setFillColor(241, 245, 249)
      pdf.rect(marginX, y, contentW, 6, 'F')
      setLatinFont('bold')
      pdf.setFontSize(6.8)
      pdf.setTextColor(51, 65, 85)
      let sx = marginX
      sCols.forEach((c) => {
        pdf.text(c.label, sx + 2, y + 4.1)
        sx += c.w
      })
      y += 6
    }

    drawStudentHeader()

    batchStudents.forEach((st, stIdx) => {
      if (y + 6.4 > pageH - 16) {
        pdf.addPage()
        y = 14
        drawStudentHeader()
      }
      const liveLeave = liveLeaveMap[st.id]
      const stStatus = liveLeave ? 'leave' : (sub?.records?.[st.id] ?? 'present')
      const stReason =
        stStatus === 'present'
          ? '—'
          : liveLeave?.reason || sub?.reasons?.[st.id] || (stStatus === 'absent' ? 'Absent' : 'On Leave')

      const rh = 6
      if (stStatus === 'leave') {
        pdf.setFillColor(254, 226, 226)
        pdf.rect(marginX, y, contentW, rh, 'F')
      } else if (stStatus === 'absent') {
        pdf.setFillColor(254, 242, 242)
        pdf.rect(marginX, y, contentW, rh, 'F')
      } else if (stIdx % 2 === 1) {
        pdf.setFillColor(250, 251, 252)
        pdf.rect(marginX, y, contentW, rh, 'F')
      }

      pdf.setDrawColor(232, 236, 240)
      pdf.setLineWidth(0.15)
      pdf.line(marginX, y + rh, marginX + contentW, y + rh)

      let sx = marginX
      setLatinFont('normal')
      pdf.setFontSize(6.9)
      pdf.setTextColor(100, 116, 139)
      pdf.text(String(stIdx + 1).padStart(2, '0'), sx + 2, y + 4.1)
      sx += sCols[0].w

      setLatinFont(stStatus === 'present' ? 'normal' : 'bold')
      if (stStatus === 'leave') pdf.setTextColor(185, 28, 28)
      else pdf.setTextColor(15, 23, 42)
      pdf.text(fitText(pdf, st.name, sCols[1].w - 3), sx + 2, y + 4.1)
      sx += sCols[1].w

      setSoraFont('normal')
      pdf.setTextColor(71, 85, 105)
      pdf.text(fitText(pdf, st.admissionNo, sCols[2].w - 3), sx + 2, y + 4.1)
      sx += sCols[2].w

      setLatinFont('bold')
      if (stStatus === 'present') pdf.setTextColor(0, 130, 62)
      else pdf.setTextColor(220, 38, 38)
      pdf.text(stStatus === 'leave' ? 'ON LEAVE' : stStatus.toUpperCase(), sx + 2, y + 4.1)
      sx += sCols[3].w

      setLatinFont(stStatus === 'leave' ? 'semibold' : 'normal')
      pdf.setTextColor(stStatus === 'leave' ? 185 : 51, stStatus === 'leave' ? 28 : 65, stStatus === 'leave' ? 28 : 85)
      pdf.text(fitText(pdf, stReason, sCols[4].w - 3), sx + 2, y + 4.1)

      y += rh
    })

    y += 5
  }

  // Signature block
  ensureSpace(18)
  y += 3
  pdf.setDrawColor(148, 163, 184)
  pdf.setLineWidth(0.25)
  pdf.line(marginX, y + 9, marginX + 56, y + 9)
  pdf.line(pageW - marginX - 56, y + 9, pageW - marginX, y + 9)
  setLatinFont('semibold')
  pdf.setFontSize(7.4)
  pdf.setTextColor(51, 65, 85)
  pdf.text(usthad.name, marginX, y + 13)
  pdf.text('Principal Verification', pageW - marginX, y + 13, { align: 'right' })

  drawFooterPageNumbers(
    pdf,
    setLatinFont,
    `ICS Academy Manhappatta · Daily Attendance Vector PDF · ${usthad.staffId} · ${dateIso}`,
  )

  const blob = pdf.output('blob')
  const safeStaff = String(usthad.staffId || 'USTHAD').replace(/[^a-zA-Z0-9_-]/g, '')
  await downloadBlobOnDevice(blob, `ICS_Daily_Attendance_${safeStaff}_${dateIso}.pdf`)
}

/**
 * Generates a crisp Master Vector PDF for the Principal covering ALL 11 classes
 * (and every Usthad's periods, absent/leave students & reasons) for the selected date.
 */
export async function exportPrincipalDailyAttendanceVectorPdf(params: {
  principalName: string
  dateIso: string
  semester?: 1 | 2
  periodSubmissionsMap?: Record<string, PeriodAttendanceSubmission>
  filterClassName?: string
}): Promise<void> {
  const { principalName, dateIso, filterClassName } = params
  const semester = params.semester ?? getActiveSemester()
  const subsMap = params.periodSubmissionsMap ?? loadPeriodAttendanceSubmissions()

  const targetClasses = filterClassName
    ? ALL_ACADEMY_CLASS_NAMES.filter(
        (c) => normalizeClassName(c) === normalizeClassName(filterClassName),
      )
    : ALL_ACADEMY_CLASS_NAMES

  const { pdf, logoDataUrl, hasUthman, setLatinFont, setSoraFont, setBrandFont } =
    await initVectorAttendancePdf('landscape')

  const pageW = pdf.internal.pageSize.getWidth()
  const pageH = pdf.internal.pageSize.getHeight()
  const marginX = 12
  const contentW = pageW - marginX * 2
  const readableDate = formatDateReadable(dateIso)

  let y = drawAcademyHeader({
    pdf,
    logoDataUrl,
    setLatinFont,
    setBrandFont,
    title: filterClassName
      ? `PRINCIPAL DAILY ATTENDANCE REPORT — CLASS ${filterClassName} (VECTOR PDF)`
      : 'PRINCIPAL CAMPUS-WIDE DAILY ATTENDANCE MASTER REPORT (ALL 11 CLASSES · VECTOR PDF)',
    subtitleLeft: `Prepared for ${principalName} (Principal) · Semester ${semester}`,
    subtitleRight: `${readableDate} (${dateIso})`,
  })

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > pageH - 16) {
      pdf.addPage()
      y = 14
    }
  }

  // Collect class summaries
  let campusTotalPeriods = 0
  let campusMarkedPeriods = 0
  let campusNotHeld = 0
  let campusSubstituted = 0
  let campusAbsentTotal = 0
  let campusLeaveTotal = 0

  const campusNotices = loadCustomNotices()
  const classBlocks = targetClasses.map((className) => {
    const tt = getClassSemesterTimetableByClassName(className)
    const semSlots = semester === 1 ? tt.semester1 : tt.semester2
    const classUsthad = CLASS_USTHADS.find(
      (u) => normalizeClassName(u.className) === normalizeClassName(className),
    )
    const totalStudents = students.filter(
      (s) => normalizeClassName(s.className) === normalizeClassName(className),
    ).length

    let clsTotal = 0
    let clsMarked = 0
    let clsNotHeld = 0
    let clsSub = 0
    let clsAbsent = 0
    let clsLeave = 0

    const periodItems = tt.periods
      .map((pDef, idx) => {
        const slot = semSlots[idx] ?? { subject: '', teacher: '' }
        if (isNonTeachingTimetableSlot(slot)) return null
        const periodIndex = idx + 1
        clsTotal += 1
        campusTotalPeriods += 1
        const subKey = `${dateIso}__${className}__${periodIndex}`
        const sub = subsMap[subKey]
        const officialHoliday = getOfficialHolidayForPeriod(
          className,
          dateIso,
          pDef.time,
          campusNotices,
        )
        const teacherLeave = !officialHoliday
          ? getUsthadRegisteredLeaveForPeriod(slot.teacher, dateIso, pDef.time)
          : null
        const hasConductedRecords = Boolean(
          !officialHoliday &&
            sub &&
            sub.sessionStatus !== 'not-held' &&
            sub.sessionStatus !== 'substituted' &&
            Object.keys(sub.records ?? {}).length > 0,
        )
        const isAutoNotHeld = Boolean(
          !officialHoliday &&
            teacherLeave &&
            !hasConductedRecords &&
            sub?.sessionStatus !== 'substituted' &&
            !sub?.substituteUsthad,
        )
        const counts =
          officialHoliday || isAutoNotHeld
            ? summarizeSubmissionCounts(undefined, className, dateIso)
            : summarizeSubmissionCounts(sub, className, dateIso)
        const hasRecords = Boolean(
          !officialHoliday && !isAutoNotHeld && sub?.records && Object.keys(sub.records).length > 0,
        )

        if (officialHoliday) {
          clsMarked += 1
          campusMarkedPeriods += 1
        } else if (isAutoNotHeld) {
          clsMarked += 1
          campusMarkedPeriods += 1
          clsNotHeld += 1
          campusNotHeld += 1
        } else if (sub) {
          if (sub.sessionStatus === 'not-held') {
            clsMarked += 1
            campusMarkedPeriods += 1
            clsNotHeld += 1
            campusNotHeld += 1
          } else if (sub.sessionStatus === 'substituted') {
            clsSub += 1
            campusSubstituted += 1
            if (hasRecords) {
              clsMarked += 1
              campusMarkedPeriods += 1
              clsAbsent += counts.absent
              clsLeave += counts.leave
              campusAbsentTotal += counts.absent
              campusLeaveTotal += counts.leave
            }
          } else if (hasRecords) {
            clsMarked += 1
            campusMarkedPeriods += 1
            clsAbsent += counts.absent
            clsLeave += counts.leave
            campusAbsentTotal += counts.absent
            campusLeaveTotal += counts.leave
          }
        }

        return {
          periodIndex,
          periodLabel: pDef.label,
          time: pDef.time,
          subject: slot.subject,
          teacher: sanitizeTimetableTeacher(slot.teacher) || slot.teacher,
          sub,
          counts,
          hasRecords,
          isAutoNotHeld,
          teacherLeave,
          officialHoliday,
        }
      })
      .filter((item): item is NonNullable<typeof item> => Boolean(item))

    return {
      className,
      classUsthadName: classUsthad?.name ?? 'Unassigned',
      totalStudents,
      clsTotal,
      clsMarked,
      clsNotHeld,
      clsSub,
      clsAbsent,
      clsLeave,
      periodItems,
    }
  })

  // Campus KPI Bar
  const kpis = [
    { label: 'CLASSES', value: String(classBlocks.length), color: [15, 23, 42] as const },
    {
      label: 'PERIODS MARKED',
      value: `${campusMarkedPeriods} / ${campusTotalPeriods}`,
      color: [0, 146, 69] as const,
    },
    { label: 'SUBSTITUTED', value: String(campusSubstituted), color: [0, 119, 204] as const },
    { label: 'NOT HELD', value: String(campusNotHeld), color: [220, 38, 38] as const },
    { label: 'ABSENT ENTRIES', value: String(campusAbsentTotal), color: [220, 38, 38] as const },
    { label: 'ON LEAVE', value: String(campusLeaveTotal), color: [220, 38, 38] as const },
  ]
  const gap = 2.5
  const kpiW = (contentW - gap * (kpis.length - 1)) / kpis.length
  kpis.forEach((k, i) => {
    const cx = marginX + i * (kpiW + gap)
    pdf.setFillColor(248, 250, 252)
    pdf.setDrawColor(226, 232, 240)
    pdf.setLineWidth(0.25)
    pdf.roundedRect(cx, y, kpiW, 13, 2, 2, 'FD')
    setLatinFont('bold')
    pdf.setFontSize(6.3)
    pdf.setTextColor(100, 116, 139)
    pdf.text(k.label, cx + 2.8, y + 4.4)
    pdf.setFontSize(10.5)
    pdf.setTextColor(k.color[0], k.color[1], k.color[2])
    pdf.text(k.value, cx + 2.8, y + 10.5)
  })
  y += 16.5

  // Overview Matrix Table (when all classes selected)
  if (classBlocks.length > 1) {
    setLatinFont('bold')
    pdf.setFontSize(8.8)
    pdf.setTextColor(15, 23, 42)
    pdf.text(`1. Campus Overview Summary (${readableDate})`, marginX, y)
    y += 3

    const ovCols = [
      { label: 'Class', w: 22 },
      { label: 'Class Usthad', w: 72 },
      { label: 'Students', w: 24 },
      { label: 'Marked / Total', w: 34 },
      { label: 'Substituted', w: 28 },
      { label: 'Not Held', w: 26 },
      { label: 'Absent Count', w: 32 },
      { label: 'Leave Count', w: contentW - 238 },
    ]
    pdf.setFillColor(15, 23, 42)
    pdf.rect(marginX, y, contentW, 6.5, 'F')
    setLatinFont('bold')
    pdf.setFontSize(7.1)
    pdf.setTextColor(255, 255, 255)
    let cx = marginX
    ovCols.forEach((c) => {
      pdf.text(c.label, cx + 2, y + 4.4)
      cx += c.w
    })
    y += 6.5

    classBlocks.forEach((blk, idx) => {
      ensureSpace(6.8)
      const rh = 6.3
      if (idx % 2 === 1) {
        pdf.setFillColor(248, 250, 252)
        pdf.rect(marginX, y, contentW, rh, 'F')
      }
      pdf.setDrawColor(226, 232, 240)
      pdf.setLineWidth(0.18)
      pdf.line(marginX, y + rh, marginX + contentW, y + rh)

      let rx = marginX
      setLatinFont('bold')
      pdf.setFontSize(7.4)
      pdf.setTextColor(15, 23, 42)
      pdf.text(blk.className, rx + 2, y + 4.3)
      rx += ovCols[0].w

      setLatinFont('normal')
      pdf.setTextColor(51, 65, 85)
      pdf.text(fitText(pdf, blk.classUsthadName, ovCols[1].w - 3), rx + 2, y + 4.3)
      rx += ovCols[1].w

      pdf.text(String(blk.totalStudents), rx + 2, y + 4.3)
      rx += ovCols[2].w

      setLatinFont('semibold')
      pdf.setTextColor(blk.clsMarked === blk.clsTotal ? 0 : 3, blk.clsMarked === blk.clsTotal ? 130 : 105, blk.clsMarked === blk.clsTotal ? 62 : 161)
      pdf.text(`${blk.clsMarked} / ${blk.clsTotal}`, rx + 2, y + 4.3)
      rx += ovCols[3].w

      pdf.setTextColor(blk.clsSub > 0 ? 0 : 100, blk.clsSub > 0 ? 119 : 116, blk.clsSub > 0 ? 204 : 139)
      pdf.text(String(blk.clsSub), rx + 2, y + 4.3)
      rx += ovCols[4].w

      pdf.setTextColor(blk.clsNotHeld > 0 ? 220 : 100, blk.clsNotHeld > 0 ? 38 : 116, blk.clsNotHeld > 0 ? 38 : 139)
      pdf.text(String(blk.clsNotHeld), rx + 2, y + 4.3)
      rx += ovCols[5].w

      pdf.setTextColor(blk.clsAbsent > 0 ? 220 : 100, blk.clsAbsent > 0 ? 38 : 116, blk.clsAbsent > 0 ? 38 : 139)
      pdf.text(String(blk.clsAbsent), rx + 2, y + 4.3)
      rx += ovCols[6].w

      pdf.setTextColor(blk.clsLeave > 0 ? 220 : 100, blk.clsLeave > 0 ? 38 : 116, blk.clsLeave > 0 ? 38 : 139)
      pdf.text(String(blk.clsLeave), rx + 2, y + 4.3)

      y += rh
    })

    y += 7
  }

  // Class-by-Class Detailed Period Log (All Usthads + Absent / Leave Student Names & Reasons)
  const detCols = [
    { label: 'Period & Time', w: 34 },
    { label: 'Subject', w: 46 },
    { label: 'Usthad / Substitute', w: 46 },
    { label: 'Status', w: 28 },
    { label: 'P / A / L', w: 28 },
    { label: 'Absent & Leave Students (with Reasons)', w: contentW - 182 },
  ]

  const drawDetailHeader = () => {
    pdf.setFillColor(241, 245, 249)
    pdf.rect(marginX, y, contentW, 6.2, 'F')
    setLatinFont('bold')
    pdf.setFontSize(6.9)
    pdf.setTextColor(51, 65, 85)
    let dx = marginX
    detCols.forEach((c) => {
      pdf.text(c.label, dx + 2, y + 4.2)
      dx += c.w
    })
    y += 6.2
  }

  for (const blk of classBlocks) {
    ensureSpace(24)

    // Class Section Header Strip
    pdf.setFillColor(240, 249, 255)
    pdf.setDrawColor(186, 230, 253)
    pdf.setLineWidth(0.3)
    pdf.roundedRect(marginX, y, contentW, 8.2, 1.5, 1.5, 'FD')
    setLatinFont('bold')
    pdf.setFontSize(8.4)
    pdf.setTextColor(3, 105, 161)
    pdf.text(`Class ${blk.className}  —  Class Usthad: ${blk.classUsthadName}`, marginX + 3, y + 5.5)
    setLatinFont('semibold')
    pdf.setFontSize(7.4)
    pdf.setTextColor(51, 65, 85)
    pdf.text(
      `Students: ${blk.totalStudents}  |  Marked: ${blk.clsMarked}/${blk.clsTotal}  |  Absent: ${blk.clsAbsent}  |  Leave: ${blk.clsLeave}`,
      marginX + contentW - 3,
      y + 5.5,
      { align: 'right' },
    )
    y += 9.5

    drawDetailHeader()

    blk.periodItems.forEach((p, pIdx) => {
      const notesParts: string[] = []
      if (p.officialHoliday) {
        notesParts.push(
          `Official Leave: ${p.officialHoliday.title} (${p.officialHoliday.scheduleLabel})`,
        )
      } else if (p.isAutoNotHeld) {
        notesParts.push(
          `Not Held (Auto): Usthad On Leave (${p.teacherLeave?.reason || 'On Leave'})`,
        )
      } else if (p.sub?.sessionStatus === 'not-held') {
        notesParts.push(`Not Held: ${p.sub.notHeldReason || 'Reason not specified'}`)
      } else if (p.hasRecords) {
        if (p.counts.absentDetails.length > 0) {
          notesParts.push(
            `ABSENT: ${p.counts.absentDetails
              .map((d) => `${d.name} (${d.reason})`)
              .join('; ')}`,
          )
        }
        if (p.counts.leaveDetails.length > 0) {
          notesParts.push(
            `ON LEAVE: ${p.counts.leaveDetails
              .map((d) => `${d.name} (${d.reason})`)
              .join('; ')}`,
          )
        }
        if (notesParts.length === 0) {
          notesParts.push('All students present')
        }
      } else if (p.sub?.sessionStatus === 'substituted') {
        notesParts.push(
          `Substitute assigned (${p.sub.substituteUsthad?.usthadName || 'Usthad'}) — Attendance pending`,
        )
      } else {
        notesParts.push('Attendance pending')
      }

      setLatinFont('normal')
      pdf.setFontSize(6.7)
      const wrappedNotes = pdf.splitTextToSize(notesParts.join('  |  '), detCols[5].w - 4) as string[]
      const lineCount = Math.max(1, wrappedNotes.length)
      const rowH = Math.max(6.8, lineCount * 3.6 + 2.8)

      if (y + rowH > pageH - 16) {
        pdf.addPage()
        y = 14
        drawDetailHeader()
      }

      if (p.officialHoliday) {
        pdf.setFillColor(255, 251, 235)
        pdf.rect(marginX, y, contentW, rowH, 'F')
      } else if (p.isAutoNotHeld || p.sub?.sessionStatus === 'not-held') {
        pdf.setFillColor(254, 242, 242)
        pdf.rect(marginX, y, contentW, rowH, 'F')
      } else if (p.counts.leaveDetails.length > 0) {
        pdf.setFillColor(254, 242, 242)
        pdf.rect(marginX, y, contentW, rowH, 'F')
      } else if (pIdx % 2 === 1) {
        pdf.setFillColor(250, 251, 252)
        pdf.rect(marginX, y, contentW, rowH, 'F')
      }

      pdf.setDrawColor(226, 232, 240)
      pdf.setLineWidth(0.16)
      pdf.line(marginX, y + rowH, marginX + contentW, y + rowH)

      let dx = marginX
      const baseTextY = y + 4.4

      pdf.setTextColor(15, 23, 42)
      drawSafeText(pdf, `${p.periodLabel} · ${p.time}`, dx + 2, baseTextY, {
        maxWidth: detCols[0].w - 3,
        fontSize: 6.9,
        weight: 'semibold',
        hasUthman,
        setLatinFont,
      })
      dx += detCols[0].w

      pdf.setTextColor(15, 23, 42)
      drawSafeText(pdf, p.subject, dx + 2, baseTextY, {
        maxWidth: detCols[1].w - 3,
        fontSize: 7.4,
        weight: 'semibold',
        hasUthman,
        setLatinFont,
      })
      dx += detCols[1].w

      const teacherDisplay =
        p.sub?.sessionStatus === 'substituted' && p.sub.substituteUsthad?.usthadName
          ? `Sub: ${p.sub.substituteUsthad.usthadName}`
          : p.teacher
      pdf.setTextColor(51, 65, 85)
      drawSafeText(pdf, teacherDisplay, dx + 2, baseTextY, {
        maxWidth: detCols[2].w - 3,
        fontSize: 7,
        weight: 'normal',
        hasUthman,
        setLatinFont,
      })
      dx += detCols[2].w

      const statusLabel = p.officialHoliday
        ? 'Official Leave'
        : p.isAutoNotHeld
          ? 'Not Held'
          : !p.sub
            ? 'Pending'
            : p.sub.sessionStatus === 'not-held'
              ? 'Not Held'
              : p.sub.sessionStatus === 'substituted'
                ? p.hasRecords
                  ? 'Sub (Marked)'
                  : 'Substituted'
                : 'Conducted'

      if (statusLabel === 'Official Leave') pdf.setTextColor(180, 83, 9)
      else if (statusLabel === 'Not Held') pdf.setTextColor(220, 38, 38)
      else if (statusLabel === 'Conducted' || statusLabel === 'Sub (Marked)')
        pdf.setTextColor(0, 130, 62)
      else if (statusLabel === 'Substituted') pdf.setTextColor(0, 119, 204)
      else pdf.setTextColor(180, 83, 9)

      setLatinFont('bold')
      pdf.setFontSize(6.9)
      pdf.text(statusLabel, dx + 2, baseTextY)
      dx += detCols[3].w

      setLatinFont('bold')
      pdf.setFontSize(7)
      pdf.setTextColor(15, 23, 42)
      const pal =
        p.officialHoliday || p.isAutoNotHeld || p.sub?.sessionStatus === 'not-held'
          ? 'Locked'
          : p.hasRecords
            ? `${p.counts.present}P · ${p.counts.absent}A · ${p.counts.leave}L`
            : '—'
      pdf.text(pal, dx + 2, baseTextY)
      dx += detCols[4].w

      setLatinFont(p.counts.leaveDetails.length > 0 ? 'semibold' : 'normal')
      pdf.setFontSize(6.7)
      if (
        p.isAutoNotHeld ||
        p.counts.absentDetails.length > 0 ||
        p.counts.leaveDetails.length > 0 ||
        p.sub?.sessionStatus === 'not-held'
      ) {
        pdf.setTextColor(220, 38, 38)
      } else {
        pdf.setTextColor(71, 85, 105)
      }
      pdf.text(wrappedNotes, dx + 2, baseTextY)

      y += rowH
    })

    y += 5
  }

  // When a single class is selected, also include a crisp Student-by-Student Period Attendance Matrix
  if (classBlocks.length === 1) {
    const singleBlk = classBlocks[0]
    const classStudents = students.filter(
      (s) => normalizeClassName(s.className) === normalizeClassName(singleBlk.className),
    )
    const liveLeaveMap = loadActiveOnLeaveStudentsForClass(singleBlk.className, dateIso)
    const periods = singleBlk.periodItems

    if (classStudents.length > 0 && periods.length > 0) {
      ensureSpace(26)
      setLatinFont('bold')
      pdf.setFontSize(8.8)
      pdf.setTextColor(15, 23, 42)
      pdf.text(
        `Student-by-Student Period Attendance Matrix — Class ${singleBlk.className} (${readableDate})`,
        marginX,
        y,
      )
      y += 3.2

      const fixedLeftW = 8 + 26 + 52 // # + Adm No + Name = 86mm
      const fixedRightW = 12 + 12 + 12 + 48 // P + A + L + Remarks = 84mm
      const periodZoneW = Math.max(40, contentW - fixedLeftW - fixedRightW)
      const pColW = periodZoneW / periods.length

      const drawMatrixHeader = () => {
        pdf.setFillColor(15, 23, 42)
        pdf.rect(marginX, y, contentW, 6.4, 'F')
        setLatinFont('bold')
        pdf.setFontSize(6.7)
        pdf.setTextColor(255, 255, 255)
        let mx = marginX
        pdf.text('#', mx + 2, y + 4.3)
        mx += 8
        pdf.text('Adm No', mx + 2, y + 4.3)
        mx += 26
        pdf.text('Student Name', mx + 2, y + 4.3)
        mx += 52
        periods.forEach((p) => {
          setSoraFont('bold')
          pdf.text(`P${p.periodIndex}`, mx + pColW / 2, y + 4.3, { align: 'center' })
          mx += pColW
        })
        setLatinFont('bold')
        pdf.text('P', mx + 6, y + 4.3, { align: 'center' })
        mx += 12
        pdf.text('A', mx + 6, y + 4.3, { align: 'center' })
        mx += 12
        pdf.text('L', mx + 6, y + 4.3, { align: 'center' })
        mx += 12
        pdf.text('Day Remarks', mx + 2, y + 4.3)
        y += 6.4
      }

      drawMatrixHeader()

      classStudents.forEach((st, idx) => {
        if (y + 6.4 > pageH - 16) {
          pdf.addPage()
          y = 14
          drawMatrixHeader()
        }
        const liveLeave = liveLeaveMap[st.id]
        let pCount = 0
        let aCount = 0
        let lCount = 0
        const reasons = new Set<string>()
        const codes: Array<'P' | 'A' | 'L' | 'NH' | '—'> = periods.map((p) => {
          if (p.isAutoNotHeld || p.sub?.sessionStatus === 'not-held') return 'NH'
          if (!p.hasRecords) return '—'
          const stStatus = liveLeave ? 'leave' : (p.sub?.records?.[st.id] ?? 'present')
          if (stStatus === 'absent') {
            aCount += 1
            const r = p.sub?.reasons?.[st.id]
            if (r) reasons.add(r)
            return 'A'
          }
          if (stStatus === 'leave') {
            lCount += 1
            const r = liveLeave?.reason || p.sub?.reasons?.[st.id]
            if (r) reasons.add(r)
            return 'L'
          }
          pCount += 1
          return 'P'
        })

        const rh = 6
        if (lCount > 0) {
          pdf.setFillColor(254, 226, 226)
          pdf.rect(marginX, y, contentW, rh, 'F')
        } else if (aCount > 0) {
          pdf.setFillColor(254, 242, 242)
          pdf.rect(marginX, y, contentW, rh, 'F')
        } else if (idx % 2 === 1) {
          pdf.setFillColor(248, 250, 252)
          pdf.rect(marginX, y, contentW, rh, 'F')
        }
        pdf.setDrawColor(226, 232, 240)
        pdf.setLineWidth(0.15)
        pdf.line(marginX, y + rh, marginX + contentW, y + rh)

        let mx = marginX
        setSoraFont('normal')
        pdf.setFontSize(6.8)
        pdf.setTextColor(100, 116, 139)
        pdf.text(String(idx + 1).padStart(2, '0'), mx + 2, y + 4.1)
        mx += 8

        setSoraFont('semibold')
        pdf.setTextColor(0, 119, 204)
        pdf.text(fitText(pdf, st.admissionNo, 24), mx + 2, y + 4.1)
        mx += 26

        setLatinFont(aCount > 0 || lCount > 0 ? 'bold' : 'normal')
        pdf.setTextColor(15, 23, 42)
        pdf.text(fitText(pdf, st.name, 50), mx + 2, y + 4.1)
        mx += 52

        codes.forEach((code) => {
          setSoraFont(code === 'P' || code === 'A' || code === 'L' ? 'bold' : 'normal')
          if (code === 'P') pdf.setTextColor(0, 130, 62)
          else if (code === 'A' || code === 'L') pdf.setTextColor(220, 38, 38)
          else pdf.setTextColor(148, 163, 184)
          pdf.text(code, mx + pColW / 2, y + 4.1, { align: 'center' })
          mx += pColW
        })

        setSoraFont('bold')
        pdf.setTextColor(0, 130, 62)
        pdf.text(String(pCount), mx + 6, y + 4.1, { align: 'center' })
        mx += 12

        pdf.setTextColor(aCount > 0 ? 220 : 100, aCount > 0 ? 38 : 116, aCount > 0 ? 38 : 139)
        pdf.text(String(aCount), mx + 6, y + 4.1, { align: 'center' })
        mx += 12

        pdf.setTextColor(lCount > 0 ? 220 : 100, lCount > 0 ? 38 : 116, lCount > 0 ? 38 : 139)
        pdf.text(String(lCount), mx + 6, y + 4.1, { align: 'center' })
        mx += 12

        setLatinFont('normal')
        pdf.setFontSize(6.5)
        const remarkStr =
          reasons.size > 0
            ? Array.from(reasons).join('; ')
            : liveLeave
              ? `On Leave (${liveLeave.reason || 'Approved'})`
              : aCount === 0 && lCount === 0 && pCount > 0
                ? 'Full Day Present'
                : '—'
        pdf.setTextColor(aCount > 0 || lCount > 0 ? 185 : 100, aCount > 0 || lCount > 0 ? 28 : 116, aCount > 0 || lCount > 0 ? 28 : 139)
        pdf.text(fitText(pdf, remarkStr, contentW - (mx - marginX) - 2), mx + 2, y + 4.1)

        y += rh
      })

      y += 5
    }
  }

  // Principal Signature Strip
  ensureSpace(16)
  y += 2
  pdf.setDrawColor(148, 163, 184)
  pdf.setLineWidth(0.25)
  if (classBlocks.length === 1) {
    pdf.line(marginX, y + 8, marginX + 60, y + 8)
    setLatinFont('semibold')
    pdf.setFontSize(7.4)
    pdf.setTextColor(51, 65, 85)
    pdf.text(`${classBlocks[0].classUsthadName} · Class Usthad`, marginX, y + 12.2)
  }
  pdf.line(pageW - marginX - 66, y + 8, pageW - marginX, y + 8)
  setLatinFont('semibold')
  pdf.setFontSize(7.6)
  pdf.setTextColor(15, 23, 42)
  pdf.text(`${principalName} · Principal`, pageW - marginX, y + 12.2, { align: 'right' })

  drawFooterPageNumbers(
    pdf,
    setLatinFont,
    `ICS Academy Manhappatta · Principal Daily Attendance Vector PDF · ${filterClassName ? `Class ${filterClassName}` : 'All 11 Classes'} · ${dateIso}`,
  )

  const blob = pdf.output('blob')
  const suffix = filterClassName
    ? filterClassName.replace(/\s+/g, '_')
    : 'All_11_Classes'
  await downloadBlobOnDevice(blob, `ICS_Daily_Attendance_${suffix}_${dateIso}.pdf`)
}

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

/**
 * Generates a crisp 100% Vector PDF of Monthly Attendance for a specific class
 * or All 11 Classes for the Principal.
 */
export async function exportPrincipalMonthlyAttendanceVectorPdf(params: {
  principalName: string
  className: string | 'ALL'
  year: number
  monthIndex: number // 0..11
  overrides?: AttendanceOverrideMap
  customNotices?: Notice[]
}): Promise<void> {
  const { principalName, className, year } = params
  const safeMonthIdx = Math.max(0, Math.min(11, Math.floor(params.monthIndex)))
  const monthId = `${year}-${String(safeMonthIdx + 1).padStart(2, '0')}`
  const monthName = MONTH_FULL_NAMES[safeMonthIdx] ?? 'Month'
  const overrides = params.overrides ?? loadAttendanceOverrides()
  const notices = params.customNotices ?? loadCustomNotices()

  const isAll = className === 'ALL'
  const targetClasses = isAll
    ? ALL_ACADEMY_CLASS_NAMES
    : ALL_ACADEMY_CLASS_NAMES.filter(
        (c) => normalizeClassName(c) === normalizeClassName(className),
      )

  const { pdf, logoDataUrl, setLatinFont, setSoraFont, setBrandFont } =
    await initVectorAttendancePdf('portrait')

  const pageW = pdf.internal.pageSize.getWidth()
  const pageH = pdf.internal.pageSize.getHeight()
  const marginX = 12
  const contentW = pageW - marginX * 2

  let y = drawAcademyHeader({
    pdf,
    logoDataUrl,
    setLatinFont,
    setBrandFont,
    title: isAll
      ? `PRINCIPAL MONTHLY ATTENDANCE REPORT — ALL 11 CLASSES (VECTOR PDF)`
      : `PRINCIPAL MONTHLY ATTENDANCE REPORT — CLASS ${className} (VECTOR PDF)`,
    subtitleLeft: `Prepared for ${principalName} (Principal) · ICS Academy Manhappatta`,
    subtitleRight: `${monthName} ${year} (${monthId})`,
  })

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > pageH - 16) {
      pdf.addPage()
      y = 14
    }
  }

  let totalStudentsAll = 0
  let totalPresentAll = 0
  let totalAbsentAll = 0
  let totalLeaveAll = 0
  let totalWorkingAll = 0
  let sampleOpenDays = 0
  let sampleClosedDays = 0

  const classDatasets = targetClasses.map((cls) => {
    const classUsthad = CLASS_USTHADS.find(
      (u) => normalizeClassName(u.className) === normalizeClassName(cls),
    )
    const batchStudents = students.filter(
      (s) => normalizeClassName(s.className) === normalizeClassName(cls),
    )

    let clsPresent = 0
    let clsAbsent = 0
    let clsLeave = 0
    let clsWorking = 0
    let clsOpenDays = 0
    let clsClosedDays = 0
    let clsHolidayNote = ''

    const rows = batchStudents.map((st) => {
      const eff = getEffectiveStudentAttendance(st, overrides, notices, year)
      const mRec = eff.monthlyAttendance.find((m) => m.id === monthId)
      const present = mRec?.present ?? 0
      const absent = mRec?.absent ?? 0
      const leave = mRec?.leave ?? 0
      const working = mRec?.workingDays ?? present + absent + leave
      const openDays = mRec?.openDays ?? 0
      const closedDays = mRec?.closedDays ?? 0
      const rate = working > 0 ? Math.round((present / working) * 1000) / 10 : null

      const ov = overrides[`${st.id}__${monthId}`]
      const remarkParts: string[] = []
      if (ov?.absentReason) remarkParts.push(`A: ${ov.absentReason}`)
      if (ov?.leaveReason) remarkParts.push(`L: ${ov.leaveReason}`)
      if (!clsHolidayNote) {
        const noteChunks = [
          mRec?.closedDays && mRec.officialHolidayNote ? mRec.officialHolidayNote : '',
          mRec?.workingDaysExcluded && mRec.workingDaysLeaveNote
            ? mRec.workingDaysLeaveNote
            : '',
        ].filter(Boolean)
        if (noteChunks.length > 0) {
          clsHolidayNote = noteChunks.join('  |  ')
        }
      }

      clsPresent += present
      clsAbsent += absent
      clsLeave += leave
      clsWorking += working
      clsOpenDays = Math.max(clsOpenDays, openDays)
      clsClosedDays = Math.max(clsClosedDays, closedDays)

      return {
        student: st,
        present,
        absent,
        leave,
        working,
        openDays,
        closedDays,
        rate,
        remarks: remarkParts.join(' · '),
      }
    })

    totalStudentsAll += batchStudents.length
    totalPresentAll += clsPresent
    totalAbsentAll += clsAbsent
    totalLeaveAll += clsLeave
    totalWorkingAll += clsWorking
    sampleOpenDays = Math.max(sampleOpenDays, clsOpenDays)
    sampleClosedDays = Math.max(sampleClosedDays, clsClosedDays)

    const clsAvgRate =
      clsWorking > 0 ? Math.round((clsPresent / clsWorking) * 1000) / 10 : null

    return {
      className: cls,
      usthadName: classUsthad?.name ?? 'Unassigned',
      usthadStaffId: classUsthad?.staffId ?? '',
      holidayNote: clsHolidayNote,
      openDays: clsOpenDays,
      closedDays: clsClosedDays,
      clsPresent,
      clsAbsent,
      clsLeave,
      clsWorking,
      clsAvgRate,
      rows,
    }
  })

  const overallAvgRate =
    totalWorkingAll > 0 ? `${(Math.round((totalPresentAll / totalWorkingAll) * 1000) / 10).toFixed(1)}%` : '—'

  // KPI strip
  const kpis = [
    { label: 'STUDENTS', value: String(totalStudentsAll), color: [15, 23, 42] as const },
    { label: 'AVG ATTENDANCE', value: overallAvgRate, color: [0, 130, 62] as const },
    { label: 'OPEN DAYS', value: String(sampleOpenDays), color: [0, 119, 204] as const },
    { label: 'HOLIDAYS / CLOSED', value: String(sampleClosedDays), color: [180, 83, 9] as const },
    { label: 'TOTAL ABSENT', value: String(totalAbsentAll), color: [220, 38, 38] as const },
    { label: 'TOTAL LEAVE', value: String(totalLeaveAll), color: [220, 38, 38] as const },
  ]
  const kGap = 2.4
  const kW = (contentW - kGap * (kpis.length - 1)) / kpis.length
  kpis.forEach((k, i) => {
    const cx = marginX + i * (kW + kGap)
    pdf.setFillColor(248, 250, 252)
    pdf.setDrawColor(226, 232, 240)
    pdf.setLineWidth(0.25)
    pdf.roundedRect(cx, y, kW, 13, 2, 2, 'FD')
    setLatinFont('bold')
    pdf.setFontSize(5.7)
    pdf.setTextColor(100, 116, 139)
    pdf.text(k.label, cx + 2.2, y + 4.3)
    setSoraFont('bold')
    pdf.setFontSize(9.8)
    pdf.setTextColor(k.color[0], k.color[1], k.color[2])
    pdf.text(k.value, cx + 2.2, y + 10.4)
  })
  y += 16.5

  // Overview table when all classes are exported
  if (classDatasets.length > 1) {
    setLatinFont('bold')
    pdf.setFontSize(8.6)
    pdf.setTextColor(15, 23, 42)
    pdf.text(`Campus Monthly Summary — ${monthName} ${year}`, marginX, y)
    y += 3

    const ovCols = [
      { label: 'Class', w: 18 },
      { label: 'Class Usthad', w: 56 },
      { label: 'Staff ID', w: 20 },
      { label: 'Std', w: 12 },
      { label: 'Open', w: 13 },
      { label: 'Present', w: 17 },
      { label: 'Absent', w: 16 },
      { label: 'Leave', w: 15 },
      { label: 'Avg %', w: contentW - 167 },
    ]
    pdf.setFillColor(15, 23, 42)
    pdf.rect(marginX, y, contentW, 6.2, 'F')
    setLatinFont('bold')
    pdf.setFontSize(6.7)
    pdf.setTextColor(255, 255, 255)
    let cx = marginX
    ovCols.forEach((c) => {
      pdf.text(c.label, cx + 1.8, y + 4.2)
      cx += c.w
    })
    y += 6.2

    classDatasets.forEach((ds, idx) => {
      ensureSpace(6.5)
      const rh = 6
      if (idx % 2 === 1) {
        pdf.setFillColor(248, 250, 252)
        pdf.rect(marginX, y, contentW, rh, 'F')
      }
      pdf.setDrawColor(226, 232, 240)
      pdf.setLineWidth(0.16)
      pdf.line(marginX, y + rh, marginX + contentW, y + rh)

      let rx = marginX
      setLatinFont('bold')
      pdf.setFontSize(7.1)
      pdf.setTextColor(15, 23, 42)
      pdf.text(ds.className, rx + 1.8, y + 4.1)
      rx += ovCols[0].w

      setLatinFont('normal')
      pdf.setTextColor(51, 65, 85)
      pdf.text(fitText(pdf, ds.usthadName, ovCols[1].w - 2.5), rx + 1.8, y + 4.1)
      rx += ovCols[1].w

      setSoraFont('semibold')
      pdf.setTextColor(0, 119, 204)
      pdf.text(ds.usthadStaffId || '—', rx + 1.8, y + 4.1)
      rx += ovCols[2].w

      setSoraFont('normal')
      pdf.setTextColor(15, 23, 42)
      pdf.text(String(ds.rows.length), rx + 1.8, y + 4.1)
      rx += ovCols[3].w

      pdf.text(String(ds.openDays), rx + 1.8, y + 4.1)
      rx += ovCols[4].w

      setSoraFont('semibold')
      pdf.setTextColor(0, 130, 62)
      pdf.text(String(ds.clsPresent), rx + 1.8, y + 4.1)
      rx += ovCols[5].w

      pdf.setTextColor(ds.clsAbsent > 0 ? 220 : 100, ds.clsAbsent > 0 ? 38 : 116, ds.clsAbsent > 0 ? 38 : 139)
      pdf.text(String(ds.clsAbsent), rx + 1.8, y + 4.1)
      rx += ovCols[6].w

      pdf.setTextColor(ds.clsLeave > 0 ? 220 : 100, ds.clsLeave > 0 ? 38 : 116, ds.clsLeave > 0 ? 38 : 139)
      pdf.text(String(ds.clsLeave), rx + 1.8, y + 4.1)
      rx += ovCols[7].w

      setSoraFont('bold')
      const rateColor =
        ds.clsAvgRate === null
          ? [100, 116, 139]
          : ds.clsAvgRate >= 90
            ? [0, 130, 62]
            : ds.clsAvgRate >= 75
              ? [0, 119, 204]
              : [220, 38, 38]
      pdf.setTextColor(rateColor[0], rateColor[1], rateColor[2])
      pdf.text(ds.clsAvgRate !== null ? `${ds.clsAvgRate.toFixed(1)}%` : '—', rx + 1.8, y + 4.1)

      y += rh
    })
    y += 7
  }

  // Class-by-class Student Monthly Attendance Roster
  const sCols = [
    { label: '#', w: 8 },
    { label: 'Adm No', w: 26 },
    { label: 'Student Name', w: 48 },
    { label: 'Open', w: 12 },
    { label: 'Work', w: 12 },
    { label: 'Present', w: 14 },
    { label: 'Absent', w: 13 },
    { label: 'Leave', w: 13 },
    { label: 'Rate %', w: 15 },
    { label: 'Remarks / Reasons', w: contentW - 161 },
  ]

  const drawRosterHeader = () => {
    pdf.setFillColor(241, 245, 249)
    pdf.rect(marginX, y, contentW, 6.2, 'F')
    setLatinFont('bold')
    pdf.setFontSize(6.6)
    pdf.setTextColor(51, 65, 85)
    let sx = marginX
    sCols.forEach((c) => {
      pdf.text(c.label, sx + 1.8, y + 4.2)
      sx += c.w
    })
    y += 6.2
  }

  for (const ds of classDatasets) {
    ensureSpace(26)

    // Class Header Strip
    pdf.setFillColor(240, 249, 255)
    pdf.setDrawColor(186, 230, 253)
    pdf.setLineWidth(0.3)
    const stripH = ds.holidayNote ? 12.2 : 8.4
    pdf.roundedRect(marginX, y, contentW, stripH, 1.6, 1.6, 'FD')

    setLatinFont('bold')
    pdf.setFontSize(8.2)
    pdf.setTextColor(3, 105, 161)
    pdf.text(`Class ${ds.className}  —  ${ds.usthadName}`, marginX + 3, y + 5.4)

    if (ds.usthadStaffId) {
      const prefixW = pdf.getTextWidth(`Class ${ds.className}  —  ${ds.usthadName} `)
      setSoraFont('semibold')
      pdf.setFontSize(7.4)
      pdf.setTextColor(0, 119, 204)
      pdf.text(`(${ds.usthadStaffId})`, marginX + 3 + prefixW, y + 5.4)
    }

    setSoraFont('bold')
    pdf.setFontSize(7.2)
    pdf.setTextColor(51, 65, 85)
    pdf.text(
      `Students: ${ds.rows.length}  |  Open: ${ds.openDays}  |  Closed: ${ds.closedDays}  |  Avg: ${ds.clsAvgRate !== null ? `${ds.clsAvgRate.toFixed(1)}%` : '—'}`,
      marginX + contentW - 3,
      y + 5.4,
      { align: 'right' },
    )

    if (ds.holidayNote) {
      setLatinFont('normal')
      pdf.setFontSize(6.5)
      pdf.setTextColor(180, 83, 9)
      pdf.text(fitText(pdf, `Official Holidays: ${ds.holidayNote}`, contentW - 6), marginX + 3, y + 10.2)
    }

    y += stripH + 1.5
    drawRosterHeader()

    ds.rows.forEach((row, idx) => {
      if (y + 6.4 > pageH - 16) {
        pdf.addPage()
        y = 14
        drawRosterHeader()
      }

      const rh = 6
      if (row.rate !== null && row.rate < 75) {
        pdf.setFillColor(254, 242, 242)
        pdf.rect(marginX, y, contentW, rh, 'F')
      } else if (idx % 2 === 1) {
        pdf.setFillColor(248, 250, 252)
        pdf.rect(marginX, y, contentW, rh, 'F')
      }
      pdf.setDrawColor(226, 232, 240)
      pdf.setLineWidth(0.15)
      pdf.line(marginX, y + rh, marginX + contentW, y + rh)

      let sx = marginX
      setSoraFont('normal')
      pdf.setFontSize(6.7)
      pdf.setTextColor(100, 116, 139)
      pdf.text(String(idx + 1).padStart(2, '0'), sx + 1.8, y + 4.1)
      sx += sCols[0].w

      setSoraFont('semibold')
      pdf.setTextColor(0, 119, 204)
      pdf.text(fitText(pdf, row.student.admissionNo, sCols[1].w - 2.5), sx + 1.8, y + 4.1)
      sx += sCols[1].w

      setLatinFont('normal')
      pdf.setTextColor(15, 23, 42)
      pdf.text(fitText(pdf, row.student.name, sCols[2].w - 2.5), sx + 1.8, y + 4.1)
      sx += sCols[2].w

      setSoraFont('normal')
      pdf.setTextColor(71, 85, 105)
      pdf.text(String(row.openDays), sx + 1.8, y + 4.1)
      sx += sCols[3].w

      pdf.text(String(row.working), sx + 1.8, y + 4.1)
      sx += sCols[4].w

      setSoraFont('semibold')
      pdf.setTextColor(0, 130, 62)
      pdf.text(String(row.present), sx + 1.8, y + 4.1)
      sx += sCols[5].w

      pdf.setTextColor(row.absent > 0 ? 220 : 100, row.absent > 0 ? 38 : 116, row.absent > 0 ? 38 : 139)
      pdf.text(String(row.absent), sx + 1.8, y + 4.1)
      sx += sCols[6].w

      pdf.setTextColor(row.leave > 0 ? 220 : 100, row.leave > 0 ? 38 : 116, row.leave > 0 ? 38 : 139)
      pdf.text(String(row.leave), sx + 1.8, y + 4.1)
      sx += sCols[7].w

      setSoraFont('bold')
      const rc =
        row.rate === null
          ? [100, 116, 139]
          : row.rate >= 90
            ? [0, 130, 62]
            : row.rate >= 75
              ? [0, 119, 204]
              : [220, 38, 38]
      pdf.setTextColor(rc[0], rc[1], rc[2])
      pdf.text(row.rate !== null ? `${row.rate.toFixed(1)}%` : '—', sx + 1.8, y + 4.1)
      sx += sCols[8].w

      setLatinFont('normal')
      pdf.setFontSize(6.3)
      pdf.setTextColor(71, 85, 105)
      pdf.text(fitText(pdf, row.remarks || '—', sCols[9].w - 2.5), sx + 1.8, y + 4.1)

      y += rh
    })

    // Class Total Footer Row
    ensureSpace(7.5)
    pdf.setFillColor(241, 245, 249)
    pdf.rect(marginX, y, contentW, 6.4, 'F')
    pdf.setDrawColor(148, 163, 184)
    pdf.setLineWidth(0.25)
    pdf.line(marginX, y + 6.4, marginX + contentW, y + 6.4)
    setLatinFont('bold')
    pdf.setFontSize(6.9)
    pdf.setTextColor(15, 23, 42)
    pdf.text(`Class ${ds.className} Total (${ds.rows.length} Students)`, marginX + 1.8, y + 4.3)
    setSoraFont('bold')
    let fx = marginX + sCols[0].w + sCols[1].w + sCols[2].w + sCols[3].w
    pdf.text(String(ds.clsWorking), fx + 1.8, y + 4.3)
    fx += sCols[4].w
    pdf.setTextColor(0, 130, 62)
    pdf.text(String(ds.clsPresent), fx + 1.8, y + 4.3)
    fx += sCols[5].w
    pdf.setTextColor(220, 38, 38)
    pdf.text(String(ds.clsAbsent), fx + 1.8, y + 4.3)
    fx += sCols[6].w
    pdf.text(String(ds.clsLeave), fx + 1.8, y + 4.3)
    fx += sCols[7].w
    pdf.setTextColor(0, 119, 204)
    pdf.text(ds.clsAvgRate !== null ? `${ds.clsAvgRate.toFixed(1)}%` : '—', fx + 1.8, y + 4.3)
    y += 11
  }

  // Signature Strip
  ensureSpace(17)
  y += 2
  pdf.setDrawColor(148, 163, 184)
  pdf.setLineWidth(0.25)
  if (classDatasets.length === 1) {
    pdf.line(marginX, y + 8, marginX + 58, y + 8)
    setLatinFont('semibold')
    pdf.setFontSize(7.2)
    pdf.setTextColor(51, 65, 85)
    pdf.text(`${classDatasets[0].usthadName} · Class Usthad`, marginX, y + 12)
  }
  pdf.line(pageW - marginX - 60, y + 8, pageW - marginX, y + 8)
  setLatinFont('semibold')
  pdf.setFontSize(7.4)
  pdf.setTextColor(15, 23, 42)
  pdf.text(`${principalName} · Principal`, pageW - marginX, y + 12, { align: 'right' })

  drawFooterPageNumbers(
    pdf,
    setLatinFont,
    `ICS Academy Manhappatta · Monthly Attendance Vector PDF · ${isAll ? 'All 11 Classes' : `Class ${className}`} · ${monthName} ${year}`,
  )

  const blob = pdf.output('blob')
  const suffix = isAll ? 'All_11_Classes' : className.replace(/\s+/g, '_')
  await downloadBlobOnDevice(blob, `ICS_Monthly_Attendance_${suffix}_${monthId}.pdf`)
}

/**
 * Generates a crisp 100% Vector PDF (A4 Landscape) of Yearly Attendance
 * (Jan–Dec monthly % matrix + yearly totals) for a specific class or All 11 Classes.
 */
export async function exportPrincipalYearlyAttendanceVectorPdf(params: {
  principalName: string
  className: string | 'ALL'
  year: number
  overrides?: AttendanceOverrideMap
  customNotices?: Notice[]
}): Promise<void> {
  const { principalName, className, year } = params
  const overrides = params.overrides ?? loadAttendanceOverrides()
  const notices = params.customNotices ?? loadCustomNotices()

  const isAll = className === 'ALL'
  const targetClasses = isAll
    ? ALL_ACADEMY_CLASS_NAMES
    : ALL_ACADEMY_CLASS_NAMES.filter(
        (c) => normalizeClassName(c) === normalizeClassName(className),
      )

  const { pdf, logoDataUrl, setLatinFont, setSoraFont, setBrandFont } =
    await initVectorAttendancePdf('landscape')

  const pageW = pdf.internal.pageSize.getWidth()
  const pageH = pdf.internal.pageSize.getHeight()
  const marginX = 12
  const contentW = pageW - marginX * 2 // 273mm on A4 landscape

  let y = drawAcademyHeader({
    pdf,
    logoDataUrl,
    setLatinFont,
    setBrandFont,
    title: isAll
      ? `PRINCIPAL YEARLY ATTENDANCE MASTER REPORT — ALL 11 CLASSES (VECTOR PDF)`
      : `PRINCIPAL YEARLY ATTENDANCE REPORT — CLASS ${className} (VECTOR PDF)`,
    subtitleLeft: `Prepared for ${principalName} (Principal) · ICS Academy Manhappatta`,
    subtitleRight: `Academic Year ${year} (Jan – Dec ${year})`,
  })

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > pageH - 16) {
      pdf.addPage()
      y = 14
    }
  }

  let totalStudentsAll = 0
  let totalPresentAll = 0
  let totalAbsentAll = 0
  let totalLeaveAll = 0
  let totalWorkingAll = 0
  let maxYearOpenDays = 0
  let maxYearClosedDays = 0

  const classDatasets = targetClasses.map((cls) => {
    const classUsthad = CLASS_USTHADS.find(
      (u) => normalizeClassName(u.className) === normalizeClassName(cls),
    )
    const batchStudents = students.filter(
      (s) => normalizeClassName(s.className) === normalizeClassName(cls),
    )

    let clsPresent = 0
    let clsAbsent = 0
    let clsLeave = 0
    let clsWorking = 0
    let clsOpen = 0
    let clsClosed = 0

    const monthTotals = Array.from({ length: 12 }, () => ({ present: 0, working: 0 }))

    const rows = batchStudents.map((st) => {
      const eff = getEffectiveStudentAttendance(st, overrides, notices, year)
      const monthRates: Array<number | null> = Array.from({ length: 12 }, (_, mIdx) => {
        const mId = `${year}-${String(mIdx + 1).padStart(2, '0')}`
        const mRec = eff.monthlyAttendance.find((m) => m.id === mId)
        if (!mRec || mRec.workingDays <= 0) return null
        monthTotals[mIdx].present += mRec.present
        monthTotals[mIdx].working += mRec.workingDays
        return Math.round((mRec.present / mRec.workingDays) * 100)
      })

      const present = eff.attendance.present
      const absent = eff.attendance.absent
      const leave = eff.attendance.leave
      const working = eff.attendance.workingDays
      const openDays = eff.attendance.openDays
      const closedDays = eff.attendance.closedDays
      const yearRate = working > 0 ? Math.round((present / working) * 1000) / 10 : null

      clsPresent += present
      clsAbsent += absent
      clsLeave += leave
      clsWorking += working
      clsOpen = Math.max(clsOpen, openDays)
      clsClosed = Math.max(clsClosed, closedDays)

      return {
        student: st,
        monthRates,
        present,
        absent,
        leave,
        working,
        yearRate,
      }
    })

    totalStudentsAll += batchStudents.length
    totalPresentAll += clsPresent
    totalAbsentAll += clsAbsent
    totalLeaveAll += clsLeave
    totalWorkingAll += clsWorking
    maxYearOpenDays = Math.max(maxYearOpenDays, clsOpen)
    maxYearClosedDays = Math.max(maxYearClosedDays, clsClosed)

    const clsAvgRate =
      clsWorking > 0 ? Math.round((clsPresent / clsWorking) * 1000) / 10 : null
    const monthAvgRates = monthTotals.map((mt) =>
      mt.working > 0 ? Math.round((mt.present / mt.working) * 100) : null,
    )

    return {
      className: cls,
      usthadName: classUsthad?.name ?? 'Unassigned',
      usthadStaffId: classUsthad?.staffId ?? '',
      openDays: clsOpen,
      closedDays: clsClosed,
      clsPresent,
      clsAbsent,
      clsLeave,
      clsWorking,
      clsAvgRate,
      monthAvgRates,
      rows,
    }
  })

  const overallYearRate =
    totalWorkingAll > 0 ? `${(Math.round((totalPresentAll / totalWorkingAll) * 1000) / 10).toFixed(1)}%` : '—'

  // KPI strip
  const kpis = [
    { label: 'TOTAL STUDENTS', value: String(totalStudentsAll), color: [15, 23, 42] as const },
    { label: `YEAR ${year} AVG %`, value: overallYearRate, color: [0, 130, 62] as const },
    { label: 'YEAR OPEN DAYS', value: String(maxYearOpenDays), color: [0, 119, 204] as const },
    { label: 'CLOSED / HOLIDAYS', value: String(maxYearClosedDays), color: [180, 83, 9] as const },
    { label: 'TOTAL PRESENT', value: String(totalPresentAll), color: [0, 130, 62] as const },
    { label: 'ABSENT / LEAVE', value: `${totalAbsentAll}A · ${totalLeaveAll}L`, color: [220, 38, 38] as const },
  ]
  const kGap = 2.6
  const kW = (contentW - kGap * (kpis.length - 1)) / kpis.length
  kpis.forEach((k, i) => {
    const cx = marginX + i * (kW + kGap)
    pdf.setFillColor(248, 250, 252)
    pdf.setDrawColor(226, 232, 240)
    pdf.setLineWidth(0.25)
    pdf.roundedRect(cx, y, kW, 13, 2, 2, 'FD')
    setLatinFont('bold')
    pdf.setFontSize(6.2)
    pdf.setTextColor(100, 116, 139)
    pdf.text(k.label, cx + 2.6, y + 4.3)
    setSoraFont('bold')
    pdf.setFontSize(10.2)
    pdf.setTextColor(k.color[0], k.color[1], k.color[2])
    pdf.text(k.value, cx + 2.6, y + 10.4)
  })
  y += 16.5

  // Campus Yearly Overview Table when All 11 Classes selected
  if (classDatasets.length > 1) {
    setLatinFont('bold')
    pdf.setFontSize(8.8)
    pdf.setTextColor(15, 23, 42)
    pdf.text(`Campus-Wide Yearly Attendance Overview (${year})`, marginX, y)
    y += 3

    const ovCols = [
      { label: 'Class', w: 20 },
      { label: 'Class Usthad', w: 68 },
      { label: 'Staff ID', w: 24 },
      { label: 'Students', w: 20 },
      { label: 'Open Days', w: 22 },
      { label: 'Working', w: 24 },
      { label: 'Present', w: 25 },
      { label: 'Absent', w: 22 },
      { label: 'Leave', w: 22 },
      { label: 'Year Avg %', w: contentW - 247 },
    ]
    pdf.setFillColor(15, 23, 42)
    pdf.rect(marginX, y, contentW, 6.4, 'F')
    setLatinFont('bold')
    pdf.setFontSize(7)
    pdf.setTextColor(255, 255, 255)
    let cx = marginX
    ovCols.forEach((c) => {
      pdf.text(c.label, cx + 2, y + 4.3)
      cx += c.w
    })
    y += 6.4

    classDatasets.forEach((ds, idx) => {
      ensureSpace(6.5)
      const rh = 6.1
      if (idx % 2 === 1) {
        pdf.setFillColor(248, 250, 252)
        pdf.rect(marginX, y, contentW, rh, 'F')
      }
      pdf.setDrawColor(226, 232, 240)
      pdf.setLineWidth(0.16)
      pdf.line(marginX, y + rh, marginX + contentW, y + rh)

      let rx = marginX
      setLatinFont('bold')
      pdf.setFontSize(7.2)
      pdf.setTextColor(15, 23, 42)
      pdf.text(ds.className, rx + 2, y + 4.2)
      rx += ovCols[0].w

      setLatinFont('normal')
      pdf.setTextColor(51, 65, 85)
      pdf.text(fitText(pdf, ds.usthadName, ovCols[1].w - 3), rx + 2, y + 4.2)
      rx += ovCols[1].w

      setSoraFont('semibold')
      pdf.setTextColor(0, 119, 204)
      pdf.text(ds.usthadStaffId || '—', rx + 2, y + 4.2)
      rx += ovCols[2].w

      setSoraFont('normal')
      pdf.setTextColor(15, 23, 42)
      pdf.text(String(ds.rows.length), rx + 2, y + 4.2)
      rx += ovCols[3].w

      pdf.text(String(ds.openDays), rx + 2, y + 4.2)
      rx += ovCols[4].w

      pdf.text(String(ds.clsWorking), rx + 2, y + 4.2)
      rx += ovCols[5].w

      setSoraFont('semibold')
      pdf.setTextColor(0, 130, 62)
      pdf.text(String(ds.clsPresent), rx + 2, y + 4.2)
      rx += ovCols[6].w

      pdf.setTextColor(ds.clsAbsent > 0 ? 220 : 100, ds.clsAbsent > 0 ? 38 : 116, ds.clsAbsent > 0 ? 38 : 139)
      pdf.text(String(ds.clsAbsent), rx + 2, y + 4.2)
      rx += ovCols[7].w

      pdf.setTextColor(ds.clsLeave > 0 ? 220 : 100, ds.clsLeave > 0 ? 38 : 116, ds.clsLeave > 0 ? 38 : 139)
      pdf.text(String(ds.clsLeave), rx + 2, y + 4.2)
      rx += ovCols[8].w

      setSoraFont('bold')
      const rc =
        ds.clsAvgRate === null
          ? [100, 116, 139]
          : ds.clsAvgRate >= 90
            ? [0, 130, 62]
            : ds.clsAvgRate >= 75
              ? [0, 119, 204]
              : [220, 38, 38]
      pdf.setTextColor(rc[0], rc[1], rc[2])
      pdf.text(ds.clsAvgRate !== null ? `${ds.clsAvgRate.toFixed(1)}%` : '—', rx + 2, y + 4.2)

      y += rh
    })
    y += 7
  }

  // Per-class 12-month Student Yearly Matrix
  const colNumW = 8
  const colAdmW = 25
  const colNameW = 44
  const colMonthW = 11.5 // 12 * 11.5 = 138mm
  const colWorkW = 11
  const colPW = 11
  const colAW = 10
  const colLW = 10
  const colYearPctW = contentW - (colNumW + colAdmW + colNameW + colMonthW * 12 + colWorkW + colPW + colAW + colLW) // 16mm

  const drawYearMatrixHeader = () => {
    pdf.setFillColor(15, 23, 42)
    pdf.rect(marginX, y, contentW, 6.4, 'F')
    setLatinFont('bold')
    pdf.setFontSize(6.5)
    pdf.setTextColor(255, 255, 255)
    let x = marginX
    pdf.text('#', x + 1.8, y + 4.3)
    x += colNumW
    pdf.text('Adm No', x + 1.8, y + 4.3)
    x += colAdmW
    pdf.text('Student Name', x + 1.8, y + 4.3)
    x += colNameW
    MONTH_SHORT_NAMES.forEach((mLabel) => {
      pdf.text(mLabel, x + colMonthW / 2, y + 4.3, { align: 'center' })
      x += colMonthW
    })
    pdf.text('Work', x + colWorkW / 2, y + 4.3, { align: 'center' })
    x += colWorkW
    pdf.text('P', x + colPW / 2, y + 4.3, { align: 'center' })
    x += colPW
    pdf.text('A', x + colAW / 2, y + 4.3, { align: 'center' })
    x += colAW
    pdf.text('L', x + colLW / 2, y + 4.3, { align: 'center' })
    x += colLW
    pdf.text('Year %', x + colYearPctW / 2, y + 4.3, { align: 'center' })
    y += 6.4
  }

  for (const ds of classDatasets) {
    ensureSpace(26)

    // Class Section Header Strip
    pdf.setFillColor(240, 249, 255)
    pdf.setDrawColor(186, 230, 253)
    pdf.setLineWidth(0.3)
    pdf.roundedRect(marginX, y, contentW, 8.4, 1.5, 1.5, 'FD')

    setLatinFont('bold')
    pdf.setFontSize(8.4)
    pdf.setTextColor(3, 105, 161)
    pdf.text(`Class ${ds.className}  —  Class Usthad: ${ds.usthadName}`, marginX + 3, y + 5.5)
    if (ds.usthadStaffId) {
      const wPrefix = pdf.getTextWidth(`Class ${ds.className}  —  Class Usthad: ${ds.usthadName} `)
      setSoraFont('semibold')
      pdf.setFontSize(7.5)
      pdf.setTextColor(0, 119, 204)
      pdf.text(`(${ds.usthadStaffId})`, marginX + 3 + wPrefix, y + 5.5)
    }

    setSoraFont('bold')
    pdf.setFontSize(7.3)
    pdf.setTextColor(51, 65, 85)
    pdf.text(
      `Students: ${ds.rows.length}  |  Open: ${ds.openDays}  |  Closed: ${ds.closedDays}  |  Year Avg: ${ds.clsAvgRate !== null ? `${ds.clsAvgRate.toFixed(1)}%` : '—'}`,
      marginX + contentW - 3,
      y + 5.5,
      { align: 'right' },
    )
    y += 9.8

    drawYearMatrixHeader()

    ds.rows.forEach((row, idx) => {
      if (y + 6.4 > pageH - 16) {
        pdf.addPage()
        y = 14
        drawYearMatrixHeader()
      }

      const rh = 6
      if (row.yearRate !== null && row.yearRate < 75) {
        pdf.setFillColor(254, 242, 242)
        pdf.rect(marginX, y, contentW, rh, 'F')
      } else if (idx % 2 === 1) {
        pdf.setFillColor(248, 250, 252)
        pdf.rect(marginX, y, contentW, rh, 'F')
      }
      pdf.setDrawColor(226, 232, 240)
      pdf.setLineWidth(0.15)
      pdf.line(marginX, y + rh, marginX + contentW, y + rh)

      let x = marginX
      setSoraFont('normal')
      pdf.setFontSize(6.6)
      pdf.setTextColor(100, 116, 139)
      pdf.text(String(idx + 1).padStart(2, '0'), x + 1.8, y + 4.1)
      x += colNumW

      setSoraFont('semibold')
      pdf.setTextColor(0, 119, 204)
      pdf.text(fitText(pdf, row.student.admissionNo, colAdmW - 2.4), x + 1.8, y + 4.1)
      x += colAdmW

      setLatinFont('normal')
      pdf.setTextColor(15, 23, 42)
      pdf.text(fitText(pdf, row.student.name, colNameW - 2.4), x + 1.8, y + 4.1)
      x += colNameW

      row.monthRates.forEach((mr) => {
        setSoraFont(mr !== null ? 'normal' : 'normal')
        pdf.setFontSize(6.3)
        if (mr === null) {
          pdf.setTextColor(148, 163, 184)
          pdf.text('—', x + colMonthW / 2, y + 4.1, { align: 'center' })
        } else {
          if (mr >= 90) pdf.setTextColor(0, 130, 62)
          else if (mr >= 75) pdf.setTextColor(15, 23, 42)
          else pdf.setTextColor(220, 38, 38)
          pdf.text(`${mr}%`, x + colMonthW / 2, y + 4.1, { align: 'center' })
        }
        x += colMonthW
      })

      setSoraFont('normal')
      pdf.setFontSize(6.6)
      pdf.setTextColor(51, 65, 85)
      pdf.text(String(row.working), x + colWorkW / 2, y + 4.1, { align: 'center' })
      x += colWorkW

      setSoraFont('semibold')
      pdf.setTextColor(0, 130, 62)
      pdf.text(String(row.present), x + colPW / 2, y + 4.1, { align: 'center' })
      x += colPW

      pdf.setTextColor(row.absent > 0 ? 220 : 100, row.absent > 0 ? 38 : 116, row.absent > 0 ? 38 : 139)
      pdf.text(String(row.absent), x + colAW / 2, y + 4.1, { align: 'center' })
      x += colAW

      pdf.setTextColor(row.leave > 0 ? 220 : 100, row.leave > 0 ? 38 : 116, row.leave > 0 ? 38 : 139)
      pdf.text(String(row.leave), x + colLW / 2, y + 4.1, { align: 'center' })
      x += colLW

      setSoraFont('bold')
      const rc =
        row.yearRate === null
          ? [100, 116, 139]
          : row.yearRate >= 90
            ? [0, 130, 62]
            : row.yearRate >= 75
              ? [0, 119, 204]
              : [220, 38, 38]
      pdf.setTextColor(rc[0], rc[1], rc[2])
      pdf.text(
        row.yearRate !== null ? `${row.yearRate.toFixed(1)}%` : '—',
        x + colYearPctW / 2,
        y + 4.1,
        { align: 'center' },
      )

      y += rh
    })

    // Class Yearly Average Footer Row
    ensureSpace(7.5)
    pdf.setFillColor(241, 245, 249)
    pdf.rect(marginX, y, contentW, 6.4, 'F')
    pdf.setDrawColor(148, 163, 184)
    pdf.setLineWidth(0.25)
    pdf.line(marginX, y + 6.4, marginX + contentW, y + 6.4)

    setLatinFont('bold')
    pdf.setFontSize(6.8)
    pdf.setTextColor(15, 23, 42)
    pdf.text(`Class ${ds.className} Average / Totals`, marginX + 1.8, y + 4.3)

    let fx = marginX + colNumW + colAdmW + colNameW
    setSoraFont('semibold')
    pdf.setFontSize(6.3)
    ds.monthAvgRates.forEach((mr) => {
      pdf.setTextColor(mr === null ? 148 : 3, mr === null ? 163 : 105, mr === null ? 184 : 161)
      pdf.text(mr !== null ? `${mr}%` : '—', fx + colMonthW / 2, y + 4.3, { align: 'center' })
      fx += colMonthW
    })
    setSoraFont('bold')
    pdf.setFontSize(6.7)
    pdf.setTextColor(15, 23, 42)
    pdf.text(String(ds.clsWorking), fx + colWorkW / 2, y + 4.3, { align: 'center' })
    fx += colWorkW
    pdf.setTextColor(0, 130, 62)
    pdf.text(String(ds.clsPresent), fx + colPW / 2, y + 4.3, { align: 'center' })
    fx += colPW
    pdf.setTextColor(220, 38, 38)
    pdf.text(String(ds.clsAbsent), fx + colAW / 2, y + 4.3, { align: 'center' })
    fx += colAW
    pdf.text(String(ds.clsLeave), fx + colLW / 2, y + 4.3, { align: 'center' })
    fx += colLW
    pdf.setTextColor(0, 119, 204)
    pdf.text(
      ds.clsAvgRate !== null ? `${ds.clsAvgRate.toFixed(1)}%` : '—',
      fx + colYearPctW / 2,
      y + 4.3,
      { align: 'center' },
    )
    y += 11
  }

  // Signature Strip
  ensureSpace(17)
  y += 2
  pdf.setDrawColor(148, 163, 184)
  pdf.setLineWidth(0.25)
  if (classDatasets.length === 1) {
    pdf.line(marginX, y + 8, marginX + 62, y + 8)
    setLatinFont('semibold')
    pdf.setFontSize(7.4)
    pdf.setTextColor(51, 65, 85)
    pdf.text(`${classDatasets[0].usthadName} · Class Usthad`, marginX, y + 12.2)
  }
  pdf.line(pageW - marginX - 66, y + 8, pageW - marginX, y + 8)
  setLatinFont('semibold')
  pdf.setFontSize(7.6)
  pdf.setTextColor(15, 23, 42)
  pdf.text(`${principalName} · Principal`, pageW - marginX, y + 12.2, { align: 'right' })

  drawFooterPageNumbers(
    pdf,
    setLatinFont,
    `ICS Academy Manhappatta · Yearly Attendance Vector PDF · ${isAll ? 'All 11 Classes' : `Class ${className}`} · Year ${year}`,
  )

  const blob = pdf.output('blob')
  const suffix = isAll ? 'All_11_Classes' : className.replace(/\s+/g, '_')
  await downloadBlobOnDevice(blob, `ICS_Yearly_Attendance_${suffix}_${year}.pdf`)
}
