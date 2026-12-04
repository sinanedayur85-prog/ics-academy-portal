'use client'

import type { jsPDF } from 'jspdf'
import {
  ALL_ACADEMY_CLASS_NAMES,
  CLASS_USTHADS,
  getActiveSemester,
  getClassSemesterTimetableByClassName,
  getUsthadActiveLeaveForDate,
  getUsthadEffectivePeriodsForDate,
  isNonTeachingTimetableSlot,
  loadActiveOnLeaveStudentsForClass,
  loadPeriodAttendanceSubmissions,
  normalizeArabicTimetableText,
  normalizeClassName,
  sanitizeTimetableTeacher,
  students,
  type ClassUsthad,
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
  let hasElMessiri = false
  let hasUthman = false
  let logoDataUrl: string | null = null

  try {
    const assets = await loadVectorPdfAssets()
    registerOfficialVectorPdfFonts(pdf, assets)
    hasPoppins = true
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

  const setBrandFont = () => {
    if (hasElMessiri) {
      pdf.setFont('ElMessiri', 'bold')
    } else {
      setLatinFont('bold')
    }
  }

  return { pdf, logoDataUrl, hasUthman, setLatinFont, setBrandFont }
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

  const { pdf, logoDataUrl, hasUthman, setLatinFont, setBrandFont } =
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

  const usthadLeaveInfo = getUsthadActiveLeaveForDate(usthad, dateIso)

  const enrichedSlots = slots.map((slot) => {
    const key = `${dateIso}__${slot.className}__${slot.periodIndex}`
    const sub = subsMap[key]
    const isAutoNotHeld = Boolean(
      usthadLeaveInfo &&
        !slot.isSubstituteSlot &&
        !slot.substitutedToUsthad &&
        sub?.sessionStatus !== 'substituted',
    )
    const counts = isAutoNotHeld
      ? summarizeSubmissionCounts(undefined, slot.className, dateIso)
      : summarizeSubmissionCounts(sub, slot.className, dateIso)
    const hasRecords = Boolean(!isAutoNotHeld && sub?.records && Object.keys(sub.records).length > 0)
    if (isAutoNotHeld || (sub && (sub.sessionStatus === 'not-held' || hasRecords))) {
      markedPeriods += 1
      totalPresent += counts.present
      totalAbsent += counts.absent
      totalLeave += counts.leave
    }
    return { slot, sub, counts, hasRecords, isAutoNotHeld }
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
    enrichedSlots.forEach(({ slot, sub, counts, hasRecords, isAutoNotHeld }, idx) => {
      ensureSpace(8)
      const rowH = 7.4
      if (isAutoNotHeld || sub?.sessionStatus === 'not-held') {
        pdf.setFillColor(254, 242, 242)
        pdf.rect(marginX, y, contentW, rowH, 'F')
      } else if (idx % 2 === 1) {
        pdf.setFillColor(248, 250, 252)
        pdf.rect(marginX, y, contentW, rowH, 'F')
      }
      pdf.setDrawColor(226, 232, 240)
      pdf.setLineWidth(0.2)
      pdf.line(marginX, y + rowH, marginX + contentW, y + rowH)

      const statusText = slot.substitutedToUsthad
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
        isAutoNotHeld || (sub && sub.sessionStatus === 'not-held')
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
  for (const { slot, sub, counts, hasRecords, isAutoNotHeld } of enrichedSlots) {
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
      ? `Class Not Held (Auto) · Usthad On Leave (${usthadLeaveInfo?.reason || 'Leave'})`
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

      setLatinFont('normal')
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

  const { pdf, logoDataUrl, hasUthman, setLatinFont, setBrandFont } =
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
        const teacherLeave = getUsthadActiveLeaveForDate(slot.teacher, dateIso)
        const isAutoNotHeld = Boolean(teacherLeave && sub?.sessionStatus !== 'substituted')
        const counts = isAutoNotHeld
          ? summarizeSubmissionCounts(undefined, className, dateIso)
          : summarizeSubmissionCounts(sub, className, dateIso)
        const hasRecords = Boolean(!isAutoNotHeld && sub?.records && Object.keys(sub.records).length > 0)

        if (isAutoNotHeld) {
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
      if (p.isAutoNotHeld) {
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

      if (p.isAutoNotHeld || p.sub?.sessionStatus === 'not-held') {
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

      const statusLabel = p.isAutoNotHeld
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

      if (statusLabel === 'Not Held') pdf.setTextColor(220, 38, 38)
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
        p.isAutoNotHeld || p.sub?.sessionStatus === 'not-held'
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

  // Principal Signature Strip
  ensureSpace(16)
  y += 2
  pdf.setDrawColor(148, 163, 184)
  pdf.setLineWidth(0.25)
  pdf.line(pageW - marginX - 66, y + 8, pageW - marginX, y + 8)
  setLatinFont('semibold')
  pdf.setFontSize(7.6)
  pdf.setTextColor(15, 23, 42)
  pdf.text(`${principalName} · Principal`, pageW - marginX, y + 12.2, { align: 'right' })

  drawFooterPageNumbers(
    pdf,
    setLatinFont,
    `ICS Academy Manhappatta · Principal Daily Attendance Master Vector PDF · ${dateIso}`,
  )

  const blob = pdf.output('blob')
  const suffix = filterClassName
    ? filterClassName.replace(/\s+/g, '_')
    : 'All_11_Classes'
  await downloadBlobOnDevice(blob, `ICS_Principal_Attendance_${suffix}_${dateIso}.pdf`)
}
