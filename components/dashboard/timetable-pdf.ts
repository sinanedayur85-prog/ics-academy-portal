'use client'

import type { jsPDF } from 'jspdf'
import {
  ACADEMY_PRINCIPAL,
  ALL_ACADEMY_CLASS_NAMES,
  BS_DEGREE_CLASS_NAMES,
  CLASS_USTHADS,
  OFFICIAL_CLASS_USTHADS,
  compareAcademyClassOrder,
  doesUsthadMatchTeacherName,
  getActiveSemester,
  getActiveStaffSecretaryUsthad,
  getClassSemesterTimetableByClassName,
  getUsthadScheduledPeriodsAcrossClasses,
  isHsMergedSchoolClass,
  isJuniorSecondaryFivePeriodClass,
  isNonTeachingTimetableSlot,
  isUsthadAssignedClassUsthadOfBatch,
  normalizeArabicTimetableText,
  normalizeClassName,
  type ClassUsthad,
  type StaffMeetingRecord,
} from '@/components/dashboard/data'
import {
  loadVectorPdfAssets,
  registerOfficialVectorPdfFonts,
  shapeArabicLineForUthmanVector,
} from '@/components/dashboard/study-note-pdf'
import type { CampusAcademicRecord } from '@/components/dashboard/academic-hub-data'
import { downloadBlobOnDevice, printPdfBlobOnDevice } from '@/lib/mobile-pdf'

const ARABIC_REGEX = /[\u0600-\u06FF]/

const PAGE1_SENIOR_CLASSES = ['BS 5', 'BS 4', 'BS 3', 'BS 2', 'BS 1', 'HS 2A', 'HS 2B', 'HS 1']
const PAGE2_JUNIOR_CLASSES = ['10th', '9th', '8th']

function compactTimeLabel(raw: string): string {
  return String(raw || '')
    .replace(/\s*[–-]\s*/g, '–')
    .replace(/\s+AM/gi, 'am')
    .replace(/\s+PM/gi, 'pm')
    .trim()
}

function compactTeacherForMatrix(raw: string): string {
  const cleaned = String(raw || '').trim()
  if (!cleaned) return ''
  if (ARABIC_REGEX.test(cleaned)) {
    return cleaned
  }
  if (cleaned.toLowerCase().includes('shaikhuna')) return 'Shaikhuna'
  if (cleaned.length <= 23) return cleaned
  return cleaned
    .replace(/^Usthad\s+Muhammed\s+/i, 'U. ')
    .replace(/^Usthad\s+Hafiz\s+/i, 'U. H. ')
    .replace(/^Usthad\s+Abdul\s+/i, 'U. A. ')
    .replace(/^Usthad\s+Abdu\s+/i, 'U. A. ')
    .replace(/^Usthad\s+/i, 'U. ')
}

function formatSingleLineFit(pdf: jsPDF, text: string, maxWidth: number): string {
  const clean = String(text || '').trim()
  if (!clean) return ''
  if (pdf.getTextWidth(clean) <= maxWidth) return clean
  let out = clean
  while (out.length > 3 && pdf.getTextWidth(`${out}…`) > maxWidth) {
    out = out.slice(0, -1).trimEnd()
  }
  return `${out}…`
}

function splitArabicTextToLines(
  pdf: jsPDF,
  rawText: string,
  maxWidth: number,
  fontSize: number,
  weight: 'normal' | 'bold' = 'bold',
  maxLines = 2,
): string[] {
  const clean = normalizeArabicTimetableText(rawText)
  if (!clean) return []
  pdf.setFont('UthmanTN1', weight)
  pdf.setFontSize(fontSize)

  const words = clean.split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let current = ''

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word
    const shapedCandidate = shapeArabicLineForUthmanVector(candidate, false)
    if (!current || pdf.getTextWidth(shapedCandidate) <= maxWidth) {
      current = candidate
    } else {
      lines.push(current)
      current = word
      if (lines.length >= maxLines - 1) {
        // Put remaining words onto final line (will be scaled down slightly if needed)
        const remainingIdx = words.indexOf(word)
        if (remainingIdx >= 0) {
          current = words.slice(remainingIdx).join(' ')
          break
        }
      }
    }
  }
  if (current) lines.push(current)
  return lines.slice(0, maxLines)
}

function drawSafeVectorText(
  pdf: jsPDF,
  text: string,
  x: number,
  y: number,
  options?: {
    align?: 'left' | 'center' | 'right'
    hasUthman?: boolean
    weight?: 'normal' | 'bold'
    maxWidth?: number
    fontSize?: number
    minFontSize?: number
  },
) {
  const value = normalizeArabicTimetableText(text)
  if (!value) return
  if (options?.hasUthman && ARABIC_REGEX.test(value)) {
    const shaped = shapeArabicLineForUthmanVector(value, false)
    pdf.setFont('UthmanTN1', options.weight === 'bold' ? 'bold' : 'normal')
    let size = options.fontSize ?? pdf.getFontSize()
    const minSize = options.minFontSize ?? 4.8
    pdf.setFontSize(size)
    if (options.maxWidth && options.maxWidth > 0) {
      while (size > minSize && pdf.getTextWidth(shaped) > options.maxWidth) {
        size = Math.round((size - 0.3) * 10) / 10
        pdf.setFontSize(size)
      }
    }
    pdf.text(shaped, x, y, options.align ? { align: options.align } : undefined)
    return
  }
  if (options?.fontSize) {
    pdf.setFontSize(options.fontSize)
  }
  const fitted =
    options?.maxWidth && options.maxWidth > 0
      ? formatSingleLineFit(pdf, value, options.maxWidth)
      : value
  pdf.text(fitted, x, y, options?.align ? { align: options.align } : undefined)
}

async function createVectorPdf(orientation: 'landscape' | 'portrait'): Promise<{
  pdf: jsPDF
  logoDataUrl: string | null
  hasUthman: boolean
  setFont: (style: 'normal' | 'semibold' | 'bold') => void
  setBrandFont: () => void
}> {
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
    const vectorAssets = await loadVectorPdfAssets()
    registerOfficialVectorPdfFonts(pdf, vectorAssets)
    hasPoppins = true
    hasElMessiri = true
    hasUthman = true
    logoDataUrl = vectorAssets.logoDataUrl
  } catch {
    // Fallback to built-in vector Helvetica
  }

  const setFont = (style: 'normal' | 'semibold' | 'bold') => {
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
      setFont('bold')
    }
  }

  return { pdf, logoDataUrl, hasUthman, setFont, setBrandFont }
}

function drawInstitutionalHeader(params: {
  pdf: jsPDF
  logoDataUrl: string | null
  setFont: (style: 'normal' | 'semibold' | 'bold') => void
  setBrandFont: () => void
  marginX: number
  y: number
  contentWidth: number
  headerH: number
  eyebrow: string
  subtitleLine1: string
  subtitleLine2: string
  badgeTop: string
  badgeMain: string
  badgeSub: string
}) {
  const {
    pdf,
    logoDataUrl,
    setFont,
    setBrandFont,
    marginX,
    y,
    contentWidth,
    headerH,
    eyebrow,
    subtitleLine1,
    subtitleLine2,
    badgeTop,
    badgeMain,
    badgeSub,
  } = params

  const pageRight = marginX + contentWidth

  // Dark Emerald-Teal Official Institutional Banner (#081E21)
  pdf.setFillColor(8, 30, 33)
  pdf.roundedRect(marginX, y, contentWidth, headerH, 3.2, 3.2, 'F')

  // Subtle lime accent strip on left edge
  pdf.setFillColor(163, 230, 53)
  pdf.roundedRect(marginX, y, 2.2, headerH, 1.1, 1.1, 'F')

  if (logoDataUrl) {
    const boxW = headerH >= 22 ? 14.5 : 12.2
    const boxH = headerH - 4.2
    const boxX = marginX + 5
    const boxY = y + 2.1
    pdf.setFillColor(255, 255, 255)
    pdf.roundedRect(boxX, boxY, boxW, boxH, 2.1, 2.1, 'F')
    const markH = boxH - 2.4
    const markW = markH * (381 / 512)
    const markX = boxX + (boxW - markW) / 2
    const markY = boxY + (boxH - markH) / 2
    pdf.addImage(logoDataUrl, 'PNG', markX, markY, markW, markH)
  }

  const textStartX = logoDataUrl ? marginX + (headerH >= 22 ? 23 : 20.5) : marginX + 6.5

  setFont('bold')
  pdf.setFontSize(6.6)
  pdf.setTextColor(163, 230, 53)
  pdf.text(eyebrow, textStartX, y + 5.1)

  setBrandFont()
  pdf.setFontSize(headerH >= 22 ? 13.5 : 12)
  pdf.setTextColor(255, 255, 255)
  pdf.text('ICS ACADEMY MANHAPPATTA', textStartX, y + (headerH >= 22 ? 11.2 : 10.1))

  setFont('semibold')
  pdf.setFontSize(7.4)
  pdf.setTextColor(226, 232, 240)
  pdf.text(subtitleLine1, textStartX, y + (headerH >= 22 ? 16 : 14.2))

  setFont('normal')
  pdf.setFontSize(6.4)
  pdf.setTextColor(148, 163, 184)
  pdf.text(subtitleLine2, textStartX, y + (headerH >= 22 ? 20 : 17.6))

  // Right-side summary badge
  const badgeW = contentWidth >= 240 ? 54 : 44
  const badgeH = headerH - 5
  const badgeX = pageRight - badgeW - 4
  const badgeY = y + 2.5
  pdf.setFillColor(13, 46, 50)
  pdf.setDrawColor(163, 230, 53)
  pdf.setLineWidth(0.3)
  pdf.roundedRect(badgeX, badgeY, badgeW, badgeH, 2.2, 2.2, 'FD')

  setFont('bold')
  pdf.setFontSize(5.7)
  pdf.setTextColor(163, 230, 53)
  pdf.text(badgeTop, badgeX + badgeW / 2, badgeY + 4, { align: 'center' })

  setFont('bold')
  pdf.setFontSize(8.4)
  pdf.setTextColor(255, 255, 255)
  pdf.text(badgeMain, badgeX + badgeW / 2, badgeY + badgeH / 2 + 1.4, { align: 'center' })

  setFont('normal')
  pdf.setFontSize(5.8)
  pdf.setTextColor(203, 213, 225)
  pdf.text(badgeSub, badgeX + badgeW / 2, badgeY + badgeH - 1.9, { align: 'center' })
}

function drawFooter(params: {
  pdf: jsPDF
  setFont: (style: 'normal' | 'semibold' | 'bold') => void
  setBrandFont: () => void
  marginX: number
  pageWidth: number
  footerY: number
  leftLabel: string
  centerLabel: string
  rightLabel: string
}) {
  const { pdf, setFont, setBrandFont, marginX, pageWidth, footerY, leftLabel, centerLabel, rightLabel } =
    params
  pdf.setDrawColor(203, 213, 225)
  pdf.setLineWidth(0.3)
  pdf.line(marginX, footerY, pageWidth - marginX, footerY)

  setFont('semibold')
  pdf.setFontSize(6.6)
  pdf.setTextColor(51, 65, 85)
  pdf.text(leftLabel, marginX, footerY + 4.4)
  pdf.text(rightLabel, pageWidth - marginX, footerY + 4.4, { align: 'right' })

  const brandPrefix = 'ICS ACADEMY MANHAPPATTA'
  if (centerLabel.startsWith(brandPrefix)) {
    const suffix = centerLabel.slice(brandPrefix.length)
    setBrandFont()
    pdf.setFontSize(6.6)
    const brandW = pdf.getTextWidth(brandPrefix)
    pdf.setFont('Sora', 'bold')
    pdf.setFontSize(6.2)
    const suffixW = suffix ? pdf.getTextWidth(suffix) : 0
    const startX = pageWidth / 2 - (brandW + suffixW) / 2

    setBrandFont()
    pdf.setFontSize(6.6)
    pdf.setTextColor(8, 30, 33)
    pdf.text(brandPrefix, startX, footerY + 4.4)

    if (suffix) {
      pdf.setFont('Sora', 'bold')
      pdf.setFontSize(6.2)
      pdf.setTextColor(51, 65, 85)
      pdf.text(suffix, startX + brandW, footerY + 4.4)
    }
  } else {
    setFont('semibold')
    pdf.setFontSize(6.4)
    pdf.setTextColor(8, 30, 33)
    pdf.text(centerLabel, pageWidth / 2, footerY + 4.4, { align: 'center' })
  }
}

async function emitPdfOutput(pdf: jsPDF, fileName: string, mode: 'download' | 'print') {
  const blob = pdf.output('blob')
  if (mode === 'print') {
    await printPdfBlobOnDevice(blob, fileName)
  } else {
    await downloadBlobOnDevice(blob, fileName, 'application/pdf')
  }
}

function drawArabicTimetableMatrixPage(params: {
  pdf: jsPDF
  logoDataUrl: string | null
  hasUthman: boolean
  setFont: (style: 'normal' | 'semibold' | 'bold') => void
  setBrandFont: () => void
  classNames: string[]
  semester: 1 | 2
  pageNum: number
  totalPages: number
  eyebrow: string
  subtitleLine2: string
  badgeTop: string
  badgeMain: string
  preparedByName: string
}) {
  const {
    pdf,
    logoDataUrl,
    hasUthman,
    setFont,
    setBrandFont,
    classNames,
    semester,
    pageNum,
    totalPages,
    eyebrow,
    subtitleLine2,
    badgeTop,
    badgeMain,
    preparedByName,
  } = params

  const pageWidth = 297
  const marginX = 7.5
  const contentWidth = pageWidth - marginX * 2 // 282mm
  let y = 7

  const schedulesByClass = classNames.map((className) => {
    const schedule = getClassSemesterTimetableByClassName(className)
    const slots = semester === 1 ? schedule.semester1 : schedule.semester2
    return {
      className,
      schedule,
      slots,
      isBsDegree: BS_DEGREE_CLASS_NAMES.includes(className),
    }
  })

  const maxPeriods = Math.max(
    1,
    ...schedulesByClass.map((entry) => entry.schedule.periods.length),
  )

  // Representative header timings from the first class with maxPeriods
  const refSchedule =
    schedulesByClass.find((e) => e.schedule.periods.length === maxPeriods)?.schedule ??
    schedulesByClass[0]?.schedule

  const todayFormatted = new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })

  drawInstitutionalHeader({
    pdf,
    logoDataUrl,
    setFont,
    setBrandFont,
    marginX,
    y,
    contentWidth,
    headerH: 20,
    eyebrow,
    subtitleLine1: `ICS Da’wa College Manhappatta  •  Semester ${semester} (Academic Year 2026–27)`,
    subtitleLine2,
    badgeTop,
    badgeMain,
    badgeSub: `Page ${pageNum} of ${totalPages} • ${todayFormatted}`,
  })

  y += 23

  const classColW = 20
  const periodColW = (contentWidth - classColW) / maxPeriods

  // Table Header Row (with Period number + Period Timing)
  const headerRowH = 11.2
  pdf.setFillColor(8, 30, 33)
  pdf.roundedRect(marginX, y, contentWidth, headerRowH, 1.4, 1.4, 'F')

  pdf.setDrawColor(28, 63, 68)
  pdf.setLineWidth(0.22)
  for (let p = 0; p < maxPeriods; p++) {
    const colX = marginX + classColW + p * periodColW
    pdf.line(colX, y + 1, colX, y + headerRowH - 1)
  }

  setFont('bold')
  pdf.setFontSize(7.2)
  pdf.setTextColor(163, 230, 53)
  pdf.text('CLASS', marginX + classColW / 2, y + 6.6, { align: 'center' })

  for (let p = 0; p < maxPeriods; p++) {
    const cx = marginX + classColW + p * periodColW + periodColW / 2
    const pTiming = refSchedule?.periods[p]?.time || ''
    setFont('bold')
    pdf.setFontSize(6.6)
    pdf.setTextColor(255, 255, 255)
    pdf.text(`PERIOD ${p + 1}`, cx, y + 4.4, { align: 'center' })

    if (pTiming) {
      setFont('normal')
      pdf.setFontSize(5.3)
      pdf.setTextColor(163, 230, 53)
      pdf.text(
        formatSingleLineFit(pdf, compactTimeLabel(pTiming), periodColW - 2),
        cx,
        y + 8.6,
        { align: 'center' },
      )
    }
  }

  y += headerRowH

  const footerY = 199.5
  const isJuniorPage = classNames.every((c) => isJuniorSecondaryFivePeriodClass(c))
  const dividerGap = isJuniorPage ? 0 : 2.8
  const availableH = footerY - 4 - y - dividerGap
  const maxRowCap = isJuniorPage ? 34 : 18.8
  const rowH = Math.min(maxRowCap, Math.floor((availableH / schedulesByClass.length) * 10) / 10)

  let insertedHsDivider = false

  schedulesByClass.forEach((entry, rowIdx) => {
    if (!isJuniorPage && !entry.isBsDegree && !insertedHsDivider) {
      insertedHsDivider = true
      pdf.setFillColor(236, 253, 245)
      pdf.setDrawColor(16, 185, 129)
      pdf.setLineWidth(0.25)
      pdf.rect(marginX, y, contentWidth, dividerGap, 'FD')
      setFont('bold')
      pdf.setFontSize(4.9)
      pdf.setTextColor(6, 95, 70)
      pdf.text(
        'HIGHER SECONDARY WING (HS 2A • HS 2B • HS 1) — PERIODS 1 TO 5: SCHOOL CLASSES',
        marginX + 3,
        y + 2,
      )
      y += dividerGap
    }

    const rowBg: [number, number, number] =
      rowIdx % 2 === 0 ? [255, 255, 255] : [248, 250, 252]

    // Row base rectangle
    pdf.setFillColor(...rowBg)
    pdf.setDrawColor(203, 213, 225)
    pdf.setLineWidth(0.22)
    pdf.rect(marginX, y, contentWidth, rowH, 'FD')

    // Class identity column cell (English class name strictly!)
    if (entry.isBsDegree) {
      pdf.setFillColor(240, 253, 244)
    } else {
      pdf.setFillColor(239, 246, 255)
    }
    pdf.setDrawColor(203, 213, 225)
    pdf.rect(marginX, y, classColW, rowH, 'FD')

    setFont('bold')
    pdf.setFontSize(isJuniorPage ? 10.5 : 8.8)
    pdf.setTextColor(8, 30, 33)
    pdf.text(entry.className, marginX + classColW / 2, y + rowH / 2 + 1.4, {
      align: 'center',
    })

    // Detect HS 2A / HS 2B / HS 1 merged SCHOOL CLASSES span (Periods 1–5)
    const hasMergedSchoolSpan =
      isHsMergedSchoolClass(entry.className) &&
      maxPeriods >= 5 &&
      entry.slots
        .slice(0, 5)
        .every((s) => String(s?.subject || '').trim().toUpperCase() === 'SCHOOL CLASSES')

    if (hasMergedSchoolSpan) {
      const spanX = marginX + classColW
      const spanW = periodColW * 5
      pdf.setFillColor(241, 245, 249)
      pdf.setDrawColor(148, 163, 184)
      pdf.setLineWidth(0.24)
      pdf.rect(spanX, y, spanW, rowH, 'FD')

      setFont('bold')
      pdf.setFontSize(10.2)
      pdf.setTextColor(30, 41, 59)
      pdf.text('SCHOOL CLASSES', spanX + spanW / 2, y + rowH / 2 + 1.5, {
        align: 'center',
      })
    }

    const startPeriod = hasMergedSchoolSpan ? 5 : 0

    for (let p = startPeriod; p < maxPeriods; p++) {
      const cellX = marginX + classColW + p * periodColW
      const period = entry.schedule.periods[p]
      const slot = entry.slots[p]

      const normalizedSubject = normalizeArabicTimetableText(slot?.subject)
      const teacherName = String(slot?.teacher || '').trim()

      if (!period || (!normalizedSubject && !teacherName)) {
        pdf.setFillColor(250, 251, 252)
        pdf.setDrawColor(226, 232, 240)
        pdf.setLineWidth(0.2)
        pdf.rect(cellX, y, periodColW, rowH, 'FD')
        setFont('normal')
        pdf.setFontSize(6.5)
        pdf.setTextColor(203, 213, 225)
        pdf.text('—', cellX + periodColW / 2, y + rowH / 2 + 1.2, { align: 'center' })
        continue
      }

      const isNonTeaching = isNonTeachingTimetableSlot(slot)
      if (isNonTeaching) {
        pdf.setFillColor(244, 247, 250)
      } else {
        pdf.setFillColor(...rowBg)
      }
      pdf.setDrawColor(203, 213, 225)
      pdf.setLineWidth(0.22)
      pdf.rect(cellX, y, periodColW, rowH, 'FD')

      const innerPad = 1.4
      const cellInnerW = periodColW - innerPad * 2
      const centerX = cellX + periodColW / 2

      // If this class has a different period timing from the header, show micro-timing at top
      const headerTiming = refSchedule?.periods[p]?.time || ''
      const showLocalTiming =
        period.time && compactTimeLabel(period.time) !== compactTimeLabel(headerTiming)
      if (showLocalTiming) {
        setFont('normal')
        pdf.setFontSize(4.4)
        pdf.setTextColor(100, 116, 139)
        pdf.text(
          formatSingleLineFit(pdf, compactTimeLabel(period.time), cellInnerW),
          centerX,
          y + 3,
          { align: 'center' },
        )
      }

      const subjFontSize = isJuniorPage ? 11.2 : 8.2
      const teacherFontSize = isJuniorPage ? 8.8 : 6.4

      if (hasUthman && ARABIC_REGEX.test(normalizedSubject)) {
        const lines = splitArabicTextToLines(
          pdf,
          normalizedSubject,
          cellInnerW,
          subjFontSize,
          'bold',
          2,
        )
        pdf.setTextColor(isNonTeaching ? 71 : 15, isNonTeaching ? 85 : 23, isNonTeaching ? 105 : 42)
        if (!teacherName) {
          // Center vertically inside cell when there is no teacher
          const baseY =
            lines.length === 1
              ? y + rowH / 2 + 1.6
              : y + rowH / 2 - 1.0
          lines.forEach((line, lIdx) => {
            drawSafeVectorText(pdf, line, centerX, baseY + lIdx * (isJuniorPage ? 5.2 : 3.9), {
              align: 'center',
              hasUthman,
              weight: 'bold',
              fontSize: subjFontSize,
              minFontSize: 5.2,
              maxWidth: cellInnerW,
            })
          })
        } else {
          const topY =
            lines.length === 1
              ? y + (isJuniorPage ? 12.5 : 7.8)
              : y + (isJuniorPage ? 9.5 : 5.8)
          lines.forEach((line, lIdx) => {
            drawSafeVectorText(pdf, line, centerX, topY + lIdx * (isJuniorPage ? 5.2 : 3.6), {
              align: 'center',
              hasUthman,
              weight: 'bold',
              fontSize: subjFontSize,
              minFontSize: 5.0,
              maxWidth: cellInnerW,
            })
          })
        }
      } else {
        setFont('bold')
        pdf.setFontSize(isJuniorPage ? 9.5 : 6.8)
        pdf.setTextColor(isNonTeaching ? 71 : 15, isNonTeaching ? 85 : 23, isNonTeaching ? 105 : 42)
        const subjectLines = pdf
          .splitTextToSize(normalizedSubject, cellInnerW)
          .slice(0, 2) as string[]
        const baseY = !teacherName ? y + rowH / 2 + 1.2 : y + (isJuniorPage ? 12 : 7.2)
        subjectLines.forEach((line, lIdx) => {
          pdf.text(
            formatSingleLineFit(pdf, line, cellInnerW),
            centerX,
            baseY + lIdx * 3.4,
            { align: 'center' },
          )
        })
      }

      // Teacher / Usthad name at bottom of cell (only when teacher exists)
      if (teacherName) {
        pdf.setTextColor(4, 120, 87)
        const teacherY = y + rowH - (isJuniorPage ? 4.8 : 2.3)
        if (hasUthman && ARABIC_REGEX.test(teacherName)) {
          drawSafeVectorText(pdf, teacherName, centerX, teacherY, {
            align: 'center',
            hasUthman,
            weight: 'normal',
            fontSize: teacherFontSize,
            minFontSize: 4.6,
            maxWidth: cellInnerW,
          })
        } else {
          setFont('semibold')
          pdf.setFontSize(isJuniorPage ? 7.2 : 5.0)
          pdf.text(
            formatSingleLineFit(pdf, compactTeacherForMatrix(teacherName), cellInnerW),
            centerX,
            teacherY,
            { align: 'center' },
          )
        }
      }
    }

    y += rowH
  })

  drawFooter({
    pdf,
    setFont,
    setBrandFont,
    marginX,
    pageWidth,
    footerY,
    leftLabel: `Prepared By: ${preparedByName || ACADEMY_PRINCIPAL.name} • ICS Academy`,
    centerLabel: `ICS ACADEMY MANHAPPATTA • OFFICIAL TIMETABLE (PAGE ${pageNum}/${totalPages})`,
    rightLabel: 'Principal Seal & Signature: _______________________',
  })
}

/**
 * 1. Master Timetable — 2-Page A4 Landscape Arabic Vector Grid PDF:
 *    - Page 1: BS 5, BS 4, BS 3, BS 2, BS 1, HS 2A, HS 2B, HS 1 (10+ periods, HS Periods 1–5 merged SCHOOL CLASSES)
 *    - Page 2: 10th, 9th, 8th (Dedicated 5-period schedule)
 */
export async function exportAllClassesMasterTimetablePdf(params: {
  semester?: 1 | 2
  preparedByName?: string
  mode: 'download' | 'print'
}): Promise<void> {
  const semester = params.semester ?? getActiveSemester()
  const { pdf, logoDataUrl, hasUthman, setFont, setBrandFont } = await createVectorPdf('landscape')

  // Page 1: BS 5 down to HS 1
  drawArabicTimetableMatrixPage({
    pdf,
    logoDataUrl,
    hasUthman,
    setFont,
    setBrandFont,
    classNames: PAGE1_SENIOR_CLASSES,
    semester,
    pageNum: 1,
    totalPages: 2,
    eyebrow: 'OFFICIAL ARABIC MASTER TIMETABLE • BS DEGREE & HIGHER SECONDARY (BS 5 – HS 1)',
    subtitleLine2: 'Classes: BS 5, BS 4, BS 3, BS 2, BS 1, HS 2A, HS 2B, HS 1  |  Periods 1–10 (6:30 am – 4:00 pm)',
    badgeTop: 'DA’WA COLLEGE',
    badgeMain: `SEMESTER ${semester}`,
    preparedByName: params.preparedByName || ACADEMY_PRINCIPAL.name,
  })

  // Page 2: 10th, 9th, 8th (5 Periods)
  pdf.addPage('a4', 'landscape')
  drawArabicTimetableMatrixPage({
    pdf,
    logoDataUrl,
    hasUthman,
    setFont,
    setBrandFont,
    classNames: PAGE2_JUNIOR_CLASSES,
    semester,
    pageNum: 2,
    totalPages: 2,
    eyebrow: 'OFFICIAL ARABIC TIMETABLE • HIGH SCHOOL SECTION (10th, 9th, 8th)',
    subtitleLine2: 'Classes: 10th, 9th, 8th  |  Dedicated 5-Period Academy Schedule (6:00 am – 9:10 am & 3:15 pm – 4:00 pm)',
    badgeTop: 'HIGH SCHOOL',
    badgeMain: '10th • 9th • 8th',
    preparedByName: params.preparedByName || ACADEMY_PRINCIPAL.name,
  })

  await emitPdfOutput(
    pdf,
    `ICS_Academy_Master_Timetable_Sem${semester}.pdf`,
    params.mode,
  )
}

/**
 * 2. Single Class Timetable — Spacious A4 Landscape Vector Table PDF
 */
export async function exportClassTimetablePdf(params: {
  className: string
  semester?: 1 | 2
  preparedByName?: string
  preparedByRole?: string
  highlightUsthad?: Pick<ClassUsthad, 'id' | 'staffId' | 'name' | 'shortName'> | null
  mode: 'download' | 'print'
}): Promise<void> {
  const semester = params.semester ?? getActiveSemester()
  const normClass = normalizeClassName(params.className)
  const schedule = getClassSemesterTimetableByClassName(normClass)
  const slots = semester === 1 ? schedule.semester1 : schedule.semester2
  const classUsthad = CLASS_USTHADS.find(
    (u) => normalizeClassName(u.className) === normClass,
  )

  const { pdf, logoDataUrl, hasUthman, setFont, setBrandFont } = await createVectorPdf('landscape')

  const pageWidth = 297
  const marginX = 11
  const contentWidth = pageWidth - marginX * 2 // 275mm
  let y = 10

  const teachingCount = slots.filter((s) => s && !isNonTeachingTimetableSlot(s)).length
  const todayFormatted = new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })

  drawInstitutionalHeader({
    pdf,
    logoDataUrl,
    setFont,
    setBrandFont,
    marginX,
    y,
    contentWidth,
    headerH: 24,
    eyebrow: `OFFICIAL CLASS TIMETABLE • CLASS ${normClass.toUpperCase()}`,
    subtitleLine1: `${classUsthad?.fullClassLabel || `Class ${normClass}`}  •  Class Usthad: ${classUsthad?.name || 'Assigned Faculty'}`,
    subtitleLine2: `Academic Year 2026–27  |  Semester ${semester}  |  ${teachingCount} Teaching Periods (${schedule.periods.length} Total Slots)`,
    badgeTop: 'CLASS SCHEDULE',
    badgeMain: `CLASS ${normClass}`,
    badgeSub: `Semester ${semester} • ${todayFormatted}`,
  })

  y += 29

  const colWidths = [16, 32, 54, 95, 78] // SL, Period, Time, Subject/Kitab, Usthad
  const colX: number[] = []
  let cursorX = marginX
  colWidths.forEach((w) => {
    colX.push(cursorX)
    cursorX += w
  })

  const tableHeaderH = 9.2
  pdf.setFillColor(8, 30, 33)
  pdf.roundedRect(marginX, y, contentWidth, tableHeaderH, 1.6, 1.6, 'F')

  setFont('bold')
  pdf.setFontSize(7.6)
  pdf.setTextColor(255, 255, 255)
  const headers = ['SL', 'PERIOD', 'TIME SLOT', 'SUBJECT / KITAB', 'USTHAD / FACULTY']
  headers.forEach((h, idx) => {
    if (idx === 0) {
      pdf.text(h, colX[idx] + colWidths[idx] / 2, y + 5.9, { align: 'center' })
    } else {
      pdf.text(h, colX[idx] + 3, y + 5.9)
    }
  })

  y += tableHeaderH

  // Collapse HS 2A / HS 2B / HS 1 Periods 1-5 SCHOOL CLASSES into a single clean row
  const hasMergedHs =
    isHsMergedSchoolClass(normClass) &&
    schedule.periods.length >= 5 &&
    slots.slice(0, 5).every((s) => String(s?.subject || '').trim().toUpperCase() === 'SCHOOL CLASSES')

  type DisplayRow = {
    sl: string
    periodLabel: string
    time: string
    subject: string
    teacher: string
    isNonTeaching: boolean
    isMine: boolean
  }

  const displayRows: DisplayRow[] = []
  if (hasMergedHs) {
    const startTime = schedule.periods[0]?.time.split(/[–-]/)[0]?.trim() || '6:30 am'
    const endTime = schedule.periods[4]?.time.split(/[–-]/)[1]?.trim() || '10:45 am'
    displayRows.push({
      sl: '01–05',
      periodLabel: 'Periods 1 – 5',
      time: `${startTime} – ${endTime}`,
      subject: 'SCHOOL CLASSES',
      teacher: '',
      isNonTeaching: true,
      isMine: false,
    })
  }

  schedule.periods.forEach((period, idx) => {
    if (hasMergedHs && idx < 5) return
    const slot = slots[idx] ?? { subject: '', teacher: '' }
    const subject = normalizeArabicTimetableText(slot.subject)
    const teacher = String(slot.teacher || '').trim()
    if (!subject && !teacher) return
    const isNonTeaching = isNonTeachingTimetableSlot(slot)
    const isMine = Boolean(
      !isNonTeaching &&
        params.highlightUsthad &&
        doesUsthadMatchTeacherName(params.highlightUsthad, teacher),
    )
    displayRows.push({
      sl: String(idx + 1).padStart(2, '0'),
      periodLabel: period.label,
      time: period.time,
      subject,
      teacher,
      isNonTeaching,
      isMine,
    })
  })

  const footerY = 196
  const maxBodyH = footerY - 8 - y
  const rowCount = Math.max(1, displayRows.length)
  const rowH = Math.min(15.5, Math.max(10.5, Math.floor((maxBodyH / rowCount) * 10) / 10))

  displayRows.forEach((row, idx) => {
    if (row.isMine) {
      pdf.setFillColor(236, 253, 245)
    } else if (row.isNonTeaching) {
      pdf.setFillColor(244, 247, 250)
    } else if (idx % 2 === 0) {
      pdf.setFillColor(255, 255, 255)
    } else {
      pdf.setFillColor(248, 250, 252)
    }

    pdf.setDrawColor(203, 213, 225)
    pdf.setLineWidth(0.25)
    pdf.rect(marginX, y, contentWidth, rowH, 'FD')

    pdf.setDrawColor(226, 232, 240)
    for (let c = 1; c < colX.length; c++) {
      pdf.line(colX[c], y, colX[c], y + rowH)
    }

    const textY = y + rowH / 2 + 1.5

    // SL
    setFont('semibold')
    pdf.setFontSize(8.2)
    pdf.setTextColor(100, 116, 139)
    pdf.text(row.sl, colX[0] + colWidths[0] / 2, textY, { align: 'center' })

    // Period
    setFont('bold')
    pdf.setFontSize(8.6)
    pdf.setTextColor(row.isNonTeaching ? 100 : 8, row.isNonTeaching ? 116 : 30, row.isNonTeaching ? 139 : 33)
    pdf.text(row.periodLabel, colX[1] + 3, textY)

    // Time
    setFont('semibold')
    pdf.setFontSize(8.2)
    pdf.setTextColor(51, 65, 85)
    pdf.text(row.time, colX[2] + 3, textY)

    // Subject / Kitab
    pdf.setTextColor(row.isNonTeaching ? 71 : 15, row.isNonTeaching ? 85 : 23, row.isNonTeaching ? 105 : 42)
    if (hasUthman && ARABIC_REGEX.test(row.subject)) {
      drawSafeVectorText(pdf, row.subject, colX[3] + colWidths[3] - 4, textY, {
        align: 'right',
        hasUthman,
        weight: 'bold',
        fontSize: 10.6,
        maxWidth: colWidths[3] - 8,
      })
    } else {
      setFont('bold')
      pdf.setFontSize(9.2)
      pdf.text(formatSingleLineFit(pdf, row.subject, colWidths[3] - 6), colX[3] + 3, textY)
    }

    // Usthad
    pdf.setTextColor(
      row.isMine ? 4 : 51,
      row.isMine ? 120 : 65,
      row.isMine ? 87 : 85,
    )
    if (!row.teacher) {
      setFont('normal')
      pdf.setFontSize(8.5)
      pdf.setTextColor(148, 163, 184)
      pdf.text('—', colX[4] + colWidths[4] / 2, textY, { align: 'center' })
    } else if (hasUthman && ARABIC_REGEX.test(row.teacher)) {
      drawSafeVectorText(pdf, row.teacher, colX[4] + colWidths[4] - 4, textY, {
        align: 'right',
        hasUthman,
        weight: row.isMine ? 'bold' : 'normal',
        fontSize: 9.8,
        maxWidth: colWidths[4] - 8,
      })
    } else {
      setFont(row.isMine ? 'bold' : 'normal')
      pdf.setFontSize(8.6)
      pdf.text(formatSingleLineFit(pdf, row.teacher, colWidths[4] - 6), colX[4] + 3, textY)
    }

    y += rowH
  })

  drawFooter({
    pdf,
    setFont,
    setBrandFont,
    marginX,
    pageWidth,
    footerY,
    leftLabel: `Prepared By: ${params.preparedByName || classUsthad?.name || 'Academy Office'}${params.preparedByRole ? ` (${params.preparedByRole})` : ''}`,
    centerLabel: `ICS ACADEMY MANHAPPATTA • CLASS ${normClass.toUpperCase()} TIMETABLE (SEMESTER ${semester})`,
    rightLabel: 'Principal Seal & Signature: _______________________',
  })

  const safeClass = normClass.replace(/[^a-zA-Z0-9_-]/g, '_')
  await emitPdfOutput(
    pdf,
    `ICS_Timetable_Class_${safeClass}_Sem${semester}.pdf`,
    params.mode,
  )
}

/**
 * 3. Usthad Personal Teaching Timetable — A4 Landscape Vector Table PDF
 */
export async function exportUsthadPersonalTimetablePdf(params: {
  usthad: ClassUsthad
  semester?: 1 | 2
  mode: 'download' | 'print'
}): Promise<void> {
  const { usthad, mode } = params
  const semester = params.semester ?? getActiveSemester()
  const scheduled = getUsthadScheduledPeriodsAcrossClasses(usthad, semester)
  const uniqueClasses = Array.from(new Set(scheduled.map((s) => s.className))).sort(
    compareAcademyClassOrder,
  )

  const { pdf, logoDataUrl, hasUthman, setFont, setBrandFont } = await createVectorPdf('landscape')

  const pageWidth = 297
  const marginX = 11
  const contentWidth = pageWidth - marginX * 2 // 275mm
  let y = 10

  const isClassUsthad = isUsthadAssignedClassUsthadOfBatch(usthad, usthad.className)
  const roleDesc = isClassUsthad
    ? `Class Usthad (${usthad.fullClassLabel})`
    : usthad.designation || 'Faculty Usthad'
  const todayFormatted = new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })

  drawInstitutionalHeader({
    pdf,
    logoDataUrl,
    setFont,
    setBrandFont,
    marginX,
    y,
    contentWidth,
    headerH: 24,
    eyebrow: 'FACULTY PERSONAL TEACHING TIMETABLE',
    subtitleLine1: `${usthad.name}  •  Staff ID: ${usthad.staffId}  •  ${roleDesc}`,
    subtitleLine2: `Semester ${semester} (2026–27)  |  Classes Covered: ${uniqueClasses.length > 0 ? uniqueClasses.join(', ') : usthad.className}  |  Total Scheduled Periods: ${scheduled.length}`,
    badgeTop: 'FACULTY SCHEDULE',
    badgeMain: `${scheduled.length} PERIODS`,
    badgeSub: `Semester ${semester} • ${todayFormatted}`,
  })

  y += 29

  const colWidths = [16, 28, 50, 34, 102, 45]
  const colX: number[] = []
  let cursorX = marginX
  colWidths.forEach((w) => {
    colX.push(cursorX)
    cursorX += w
  })

  const drawTableHeader = (topY: number) => {
    const tableHeaderH = 9.2
    pdf.setFillColor(8, 30, 33)
    pdf.roundedRect(marginX, topY, contentWidth, tableHeaderH, 1.6, 1.6, 'F')

    setFont('bold')
    pdf.setFontSize(7.6)
    pdf.setTextColor(255, 255, 255)
    const headers = ['SL', 'PERIOD', 'TIME SLOT', 'CLASS', 'SUBJECT / KITAB', 'ASSIGNMENT']
    headers.forEach((h, idx) => {
      if (idx === 0 || idx === 3) {
        pdf.text(h, colX[idx] + colWidths[idx] / 2, topY + 5.9, { align: 'center' })
      } else {
        pdf.text(h, colX[idx] + 3, topY + 5.9)
      }
    })
    return topY + tableHeaderH
  }

  y = drawTableHeader(y)

  const footerY = 196

  if (scheduled.length === 0) {
    pdf.setFillColor(248, 250, 252)
    pdf.setDrawColor(203, 213, 225)
    pdf.roundedRect(marginX, y + 4, contentWidth, 24, 2, 2, 'FD')
    setFont('semibold')
    pdf.setFontSize(9.5)
    pdf.setTextColor(71, 85, 105)
    pdf.text(
      `No teaching periods scheduled for ${usthad.name} in Semester ${semester}.`,
      pageWidth / 2,
      y + 17,
      { align: 'center' },
    )
  } else {
    const maxBodyH = footerY - 8 - y
    const rowH =
      scheduled.length <= 12
        ? Math.min(13.5, Math.max(10.5, Math.floor((maxBodyH / scheduled.length) * 10) / 10))
        : 9.8

    scheduled.forEach((slot, idx) => {
      if (y + rowH > footerY - 5) {
        drawFooter({
          pdf,
          setFont,
          setBrandFont,
          marginX,
          pageWidth,
          footerY,
          leftLabel: `Faculty: ${usthad.name} (${usthad.staffId})`,
          centerLabel: `ICS ACADEMY MANHAPPATTA • PERSONAL TIMETABLE (SEMESTER ${semester})`,
          rightLabel: 'Continued on next page…',
        })
        pdf.addPage('a4', 'landscape')
        y = 12
        y = drawTableHeader(y)
      }

      const isOwnBatch = isUsthadAssignedClassUsthadOfBatch(usthad, slot.className)
      if (isOwnBatch) {
        pdf.setFillColor(236, 253, 245)
      } else if (idx % 2 === 0) {
        pdf.setFillColor(255, 255, 255)
      } else {
        pdf.setFillColor(248, 250, 252)
      }

      pdf.setDrawColor(203, 213, 225)
      pdf.setLineWidth(0.25)
      pdf.rect(marginX, y, contentWidth, rowH, 'FD')

      pdf.setDrawColor(226, 232, 240)
      for (let c = 1; c < colX.length; c++) {
        pdf.line(colX[c], y, colX[c], y + rowH)
      }

      const textY = y + rowH / 2 + 1.5

      setFont('semibold')
      pdf.setFontSize(8.3)
      pdf.setTextColor(100, 116, 139)
      pdf.text(String(idx + 1).padStart(2, '0'), colX[0] + colWidths[0] / 2, textY, {
        align: 'center',
      })

      setFont('bold')
      pdf.setFontSize(8.6)
      pdf.setTextColor(8, 30, 33)
      pdf.text(slot.periodLabel, colX[1] + 3, textY)

      setFont('semibold')
      pdf.setFontSize(8.3)
      pdf.setTextColor(51, 65, 85)
      pdf.text(slot.time, colX[2] + 3, textY)

      setFont('bold')
      pdf.setFontSize(8.8)
      pdf.setTextColor(isOwnBatch ? 4 : 3, isOwnBatch ? 120 : 105, isOwnBatch ? 87 : 161)
      pdf.text(`Class ${slot.className}`, colX[3] + colWidths[3] / 2, textY, {
        align: 'center',
      })

      pdf.setTextColor(15, 23, 42)
      const subj = normalizeArabicTimetableText(slot.subject)
      if (hasUthman && ARABIC_REGEX.test(subj)) {
        drawSafeVectorText(pdf, subj, colX[4] + colWidths[4] - 4, textY, {
          align: 'right',
          hasUthman,
          weight: 'bold',
          fontSize: 10.4,
          maxWidth: colWidths[4] - 8,
        })
      } else {
        setFont('bold')
        pdf.setFontSize(9)
        pdf.text(formatSingleLineFit(pdf, subj, colWidths[4] - 6), colX[4] + 3, textY)
      }

      setFont('semibold')
      pdf.setFontSize(7.5)
      pdf.setTextColor(isOwnBatch ? 4 : 71, isOwnBatch ? 120 : 85, isOwnBatch ? 87 : 105)
      pdf.text(isOwnBatch ? 'Own Class (Class Usthad)' : 'Subject Teaching', colX[5] + 3, textY)

      y += rowH
    })
  }

  drawFooter({
    pdf,
    setFont,
    setBrandFont,
    marginX,
    pageWidth,
    footerY,
    leftLabel: `Faculty: ${usthad.name} (${usthad.staffId})`,
    centerLabel: `ICS ACADEMY MANHAPPATTA • PERSONAL TEACHING TIMETABLE (SEMESTER ${semester})`,
    rightLabel: 'Principal Seal & Signature: _______________________',
  })

  const safeName = usthad.name.replace(/[^a-zA-Z0-9_-]/g, '_')
  await emitPdfOutput(
    pdf,
    `ICS_Timetable_${safeName}_Sem${semester}.pdf`,
    mode,
  )
}

/**
 * 4. Staff Secretary All-Classes Jamiathul Hind Monthly Syllabus Meeting Report — A4 Portrait PDF
 */
export async function exportAllClassesSyllabusReportPdf(params: {
  monthId: string
  monthLabel: string
  rowsByClass: Array<{ className: string; rows: CampusAcademicRecord[] }>
  preparedByName?: string
  mode: 'download' | 'print'
}): Promise<void> {
  const { monthId, monthLabel, rowsByClass, mode } = params
  const { pdf, logoDataUrl, hasUthman, setFont, setBrandFont } = await createVectorPdf('portrait')

  const pageWidth = 210
  const marginX = 10
  const contentWidth = pageWidth - marginX * 2 // 190mm
  const footerY = 285
  let y = 10

  const allRows = rowsByClass.flatMap((c) => c.rows)
  const totalTarget = allRows.reduce((s, r) => s + Number(r.totalMarks || 0), 0)
  const totalDone = allRows.reduce((s, r) => s + Number(r.obtainedMarks || 0), 0)
  const overallPct = totalTarget > 0 ? Math.min(100, Math.round((totalDone / totalTarget) * 100)) : 0
  const secretary = getActiveStaffSecretaryUsthad()

  const todayFormatted = new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })

  drawInstitutionalHeader({
    pdf,
    logoDataUrl,
    setFont,
    setBrandFont,
    marginX,
    y,
    contentWidth,
    headerH: 22,
    eyebrow: 'JAMIATHUL HIND AL ISLAMIYYA • MONTHLY SYLLABUS MEETING REPORT',
    subtitleLine1: `All-Classes Kitab & Page Progress Summary • ${monthLabel}`,
    subtitleLine2: `Staff Secretary: ${params.preparedByName || secretary?.name || ACADEMY_PRINCIPAL.name}  |  Generated: ${todayFormatted}`,
    badgeTop: 'OVERALL PROGRESS',
    badgeMain: `${overallPct}% DONE`,
    badgeSub: `${totalDone} / ${totalTarget} Pages`,
  })

  y += 26

  // KPI strip
  const kpiW = (contentWidth - 6) / 3
  const kpis = [
    { label: 'TOTAL CLASSES', value: `${rowsByClass.length} Classes (BS 5 – 8th)` },
    { label: 'TOTAL SUBJECTS', value: `${allRows.length} Kitab / Syllabus Rows` },
    { label: 'PAGES COVERED', value: `${totalDone} / ${totalTarget} (${overallPct}%)` },
  ]
  kpis.forEach((k, idx) => {
    const kx = marginX + idx * (kpiW + 3)
    pdf.setFillColor(248, 250, 252)
    pdf.setDrawColor(203, 213, 225)
    pdf.setLineWidth(0.25)
    pdf.roundedRect(kx, y, kpiW, 12, 1.8, 1.8, 'FD')
    setFont('bold')
    pdf.setFontSize(5.8)
    pdf.setTextColor(100, 116, 139)
    pdf.text(k.label, kx + 3, y + 4.4)
    setFont('bold')
    pdf.setFontSize(8.2)
    pdf.setTextColor(8, 30, 33)
    pdf.text(k.value, kx + 3, y + 9.4)
  })

  y += 16

  const colWidths = [16, 44, 38, 42, 16, 17, 17] // Period, Subject, Usthad, Portion, Target, Done, %
  const colX: number[] = []
  let cx = marginX
  colWidths.forEach((w) => {
    colX.push(cx)
    cx += w
  })

  let pageNumber = 1

  const ensureSpace = (neededH: number) => {
    if (y + neededH > footerY - 6) {
      drawFooter({
        pdf,
        setFont,
        setBrandFont,
        marginX,
        pageWidth,
        footerY,
        leftLabel: `Staff Secretary: ${params.preparedByName || secretary?.name || 'Staff Secretary'}`,
        centerLabel: `ICS ACADEMY MANHAPPATTA • SYLLABUS REPORT (${monthLabel})`,
        rightLabel: `Page ${pageNumber}`,
      })
      pdf.addPage('a4', 'portrait')
      pageNumber += 1
      y = 12
    }
  }

  for (const group of rowsByClass) {
    if (group.rows.length === 0) continue
    const classTarget = group.rows.reduce((s, r) => s + Number(r.totalMarks || 0), 0)
    const classDone = group.rows.reduce((s, r) => s + Number(r.obtainedMarks || 0), 0)
    const classPct = classTarget > 0 ? Math.min(100, Math.round((classDone / classTarget) * 100)) : 0

    ensureSpace(22)

    // Class section header bar
    pdf.setFillColor(8, 30, 33)
    pdf.roundedRect(marginX, y, contentWidth, 7.2, 1.2, 1.2, 'F')
    setFont('bold')
    pdf.setFontSize(7.8)
    pdf.setTextColor(163, 230, 53)
    pdf.text(`CLASS ${group.className}`, marginX + 3, y + 4.9)
    pdf.setTextColor(255, 255, 255)
    pdf.text(
      `${group.rows.length} Subjects  •  ${classDone}/${classTarget} Pages (${classPct}%)`,
      marginX + contentWidth - 3,
      y + 4.9,
      { align: 'right' },
    )
    y += 7.4

    // Sub-header columns
    pdf.setFillColor(241, 245, 249)
    pdf.setDrawColor(203, 213, 225)
    pdf.setLineWidth(0.2)
    pdf.rect(marginX, y, contentWidth, 6, 'FD')
    setFont('bold')
    pdf.setFontSize(5.9)
    pdf.setTextColor(51, 65, 85)
    const hdrs = ['PERIOD', 'SUBJECT / KITAB', 'USTHAD', 'PORTION (FROM – TO)', 'TARGET', 'DONE', 'STATUS']
    hdrs.forEach((h, i) => {
      if (i >= 4) {
        pdf.text(h, colX[i] + colWidths[i] / 2, y + 4, { align: 'center' })
      } else {
        pdf.text(h, colX[i] + 2, y + 4)
      }
    })
    y += 6

    for (let rIdx = 0; rIdx < group.rows.length; rIdx++) {
      const row = group.rows[rIdx]
      const rowH = 8.2
      ensureSpace(rowH + 2)

      pdf.setFillColor(rIdx % 2 === 0 ? 255 : 248, rIdx % 2 === 0 ? 255 : 250, rIdx % 2 === 0 ? 255 : 252)
      pdf.setDrawColor(226, 232, 240)
      pdf.setLineWidth(0.2)
      pdf.rect(marginX, y, contentWidth, rowH, 'FD')
      for (let c = 1; c < colX.length; c++) {
        pdf.line(colX[c], y, colX[c], y + rowH)
      }

      const midY = y + rowH / 2 + 1.3
      const target = Number(row.totalMarks || 0)
      const done = Number(row.obtainedMarks || 0)
      const pct = target > 0 ? Math.min(100, Math.round((done / target) * 100)) : 0
      const subj = normalizeArabicTimetableText(row.title)
      const teacher = String(row.studentName || '—').trim()
      const portion = String(
        row.answers?.fromChapter || row.answers?.toChapter
          ? `${row.answers?.fromChapter || '—'} → ${row.answers?.toChapter || '—'}`
          : row.subjectOrCategory || '—',
      )

      // Period
      setFont('semibold')
      pdf.setFontSize(6.2)
      pdf.setTextColor(71, 85, 105)
      pdf.text(formatSingleLineFit(pdf, row.admissionNo || '—', colWidths[0] - 2), colX[0] + 1.8, midY)

      // Subject
      pdf.setTextColor(15, 23, 42)
      if (hasUthman && ARABIC_REGEX.test(subj)) {
        drawSafeVectorText(pdf, subj, colX[1] + colWidths[1] - 2, midY, {
          align: 'right',
          hasUthman,
          weight: 'bold',
          fontSize: 8.2,
          maxWidth: colWidths[1] - 4,
        })
      } else {
        setFont('bold')
        pdf.setFontSize(6.6)
        pdf.text(formatSingleLineFit(pdf, subj, colWidths[1] - 3), colX[1] + 2, midY)
      }

      // Usthad
      pdf.setTextColor(4, 120, 87)
      if (hasUthman && ARABIC_REGEX.test(teacher)) {
        drawSafeVectorText(pdf, teacher, colX[2] + colWidths[2] - 2, midY, {
          align: 'right',
          hasUthman,
          weight: 'normal',
          fontSize: 7.4,
          maxWidth: colWidths[2] - 4,
        })
      } else {
        setFont('normal')
        pdf.setFontSize(6.2)
        pdf.text(formatSingleLineFit(pdf, teacher, colWidths[2] - 3), colX[2] + 2, midY)
      }

      // Portion
      pdf.setTextColor(51, 65, 85)
      if (hasUthman && ARABIC_REGEX.test(portion)) {
        drawSafeVectorText(pdf, portion, colX[3] + colWidths[3] - 2, midY, {
          align: 'right',
          hasUthman,
          weight: 'normal',
          fontSize: 7.2,
          maxWidth: colWidths[3] - 4,
        })
      } else {
        setFont('normal')
        pdf.setFontSize(6.0)
        pdf.text(formatSingleLineFit(pdf, portion, colWidths[3] - 3), colX[3] + 2, midY)
      }

      // Target
      setFont('semibold')
      pdf.setFontSize(6.8)
      pdf.setTextColor(15, 23, 42)
      pdf.text(`${target}p`, colX[4] + colWidths[4] / 2, midY, { align: 'center' })

      // Done
      setFont('bold')
      pdf.setFontSize(6.8)
      pdf.setTextColor(4, 120, 87)
      pdf.text(`${done}p`, colX[5] + colWidths[5] / 2, midY, { align: 'center' })

      // % Status
      setFont('bold')
      pdf.setFontSize(6.6)
      pdf.setTextColor(pct >= 100 ? 4 : pct >= 50 ? 3 : 180, pct >= 100 ? 120 : pct >= 50 ? 105 : 83, pct >= 100 ? 87 : pct >= 50 ? 161 : 9)
      pdf.text(`${pct}%`, colX[6] + colWidths[6] / 2, midY, { align: 'center' })

      y += rowH
    }

    y += 3.5
  }

  // Signature block for Staff Meeting Discussion
  ensureSpace(22)
  y += 4
  pdf.setDrawColor(203, 213, 225)
  pdf.setLineWidth(0.25)
  pdf.line(marginX, y + 10, marginX + 55, y + 10)
  pdf.line(pageWidth / 2 - 27, y + 10, pageWidth / 2 + 27, y + 10)
  pdf.line(pageWidth - marginX - 55, y + 10, pageWidth - marginX, y + 10)

  setFont('semibold')
  pdf.setFontSize(6.8)
  pdf.setTextColor(51, 65, 85)
  pdf.text('Staff Secretary Signature', marginX + 27.5, y + 14.2, { align: 'center' })
  pdf.text('Principal Signature', pageWidth / 2, y + 14.2, { align: 'center' })
  pdf.text('Manager Signature', pageWidth - marginX - 27.5, y + 14.2, { align: 'center' })

  drawFooter({
    pdf,
    setFont,
    setBrandFont,
    marginX,
    pageWidth,
    footerY,
    leftLabel: `Staff Secretary: ${params.preparedByName || secretary?.name || 'Staff Secretary'}`,
    centerLabel: `ICS ACADEMY MANHAPPATTA • JAMIATHUL HIND SYLLABUS (${monthLabel})`,
    rightLabel: `Page ${pageNumber}`,
  })

  await emitPdfOutput(
    pdf,
    `ICS_Jamiathul_Hind_Syllabus_Report_${monthId}.pdf`,
    mode,
  )
}

/**
 * 5. Staff Meeting Attendance Register — A4 Portrait PDF
 */
export async function exportStaffMeetingAttendancePdf(params: {
  meeting: StaffMeetingRecord
  mode: 'download' | 'print'
}): Promise<void> {
  const { meeting, mode } = params
  const { pdf, logoDataUrl, setFont, setBrandFont } = await createVectorPdf('portrait')

  const pageWidth = 210
  const marginX = 12
  const contentWidth = pageWidth - marginX * 2 // 186mm
  const footerY = 284
  let y = 11

  const entries = Object.values(meeting.attendance || {})
  const presentCount = entries.filter((e) => e.status === 'present').length
  const absentCount = entries.filter((e) => e.status === 'absent').length
  const excusedCount = entries.filter((e) => e.status === 'excused').length

  drawInstitutionalHeader({
    pdf,
    logoDataUrl,
    setFont,
    setBrandFont,
    marginX,
    y,
    contentWidth,
    headerH: 22,
    eyebrow: 'OFFICIAL FACULTY MEETING ATTENDANCE REGISTER',
    subtitleLine1: `${meeting.title || 'Staff Meeting'}  •  Date: ${meeting.date}`,
    subtitleLine2: `Recorded By: ${meeting.recordedByName} (Staff Secretary)  |  Total Faculty: ${entries.length || OFFICIAL_CLASS_USTHADS.length}`,
    badgeTop: 'ATTENDANCE',
    badgeMain: `${presentCount} PRESENT`,
    badgeSub: `${absentCount} Absent • ${excusedCount} Excused`,
  })

  y += 27

  if (meeting.agenda) {
    pdf.setFillColor(248, 250, 252)
    pdf.setDrawColor(203, 213, 225)
    pdf.setLineWidth(0.25)
    pdf.roundedRect(marginX, y, contentWidth, 14, 1.8, 1.8, 'FD')
    setFont('bold')
    pdf.setFontSize(6.6)
    pdf.setTextColor(8, 30, 33)
    pdf.text('MEETING AGENDA / NOTES:', marginX + 3.5, y + 5)
    setFont('normal')
    pdf.setFontSize(7.4)
    pdf.setTextColor(51, 65, 85)
    const agendaLines = pdf.splitTextToSize(meeting.agenda, contentWidth - 7).slice(0, 2) as string[]
    pdf.text(agendaLines, marginX + 3.5, y + 9.5)
    y += 18
  }

  const colWidths = [14, 24, 72, 28, 48] // SL, Staff ID, Usthad Name, Status, Remarks
  const colX: number[] = []
  let cx = marginX
  colWidths.forEach((w) => {
    colX.push(cx)
    cx += w
  })

  pdf.setFillColor(8, 30, 33)
  pdf.roundedRect(marginX, y, contentWidth, 8.5, 1.4, 1.4, 'F')
  setFont('bold')
  pdf.setFontSize(7)
  pdf.setTextColor(255, 255, 255)
  const headers = ['SL', 'STAFF ID', 'USTHAD NAME', 'STATUS', 'REMARKS / NOTE']
  headers.forEach((h, i) => {
    if (i === 0 || i === 3) {
      pdf.text(h, colX[i] + colWidths[i] / 2, y + 5.5, { align: 'center' })
    } else {
      pdf.text(h, colX[i] + 3, y + 5.5)
    }
  })
  y += 8.5

  const rows = entries.length > 0
    ? entries
    : OFFICIAL_CLASS_USTHADS.map((u) => ({
        usthadId: u.id,
        usthadName: u.name,
        staffId: u.staffId,
        status: 'present' as const,
        note: '',
      }))

  rows.forEach((entry, idx) => {
    const rowH = 9.5
    pdf.setFillColor(idx % 2 === 0 ? 255 : 248, idx % 2 === 0 ? 255 : 250, idx % 2 === 0 ? 255 : 252)
    pdf.setDrawColor(203, 213, 225)
    pdf.setLineWidth(0.22)
    pdf.rect(marginX, y, contentWidth, rowH, 'FD')
    for (let c = 1; c < colX.length; c++) {
      pdf.line(colX[c], y, colX[c], y + rowH)
    }

    const midY = y + rowH / 2 + 1.4
    setFont('semibold')
    pdf.setFontSize(7.6)
    pdf.setTextColor(100, 116, 139)
    pdf.text(String(idx + 1).padStart(2, '0'), colX[0] + colWidths[0] / 2, midY, { align: 'center' })

    setFont('bold')
    pdf.setFontSize(7.4)
    pdf.setTextColor(8, 30, 33)
    pdf.text(entry.staffId || '—', colX[1] + 3, midY)

    setFont('semibold')
    pdf.setFontSize(8.0)
    pdf.setTextColor(15, 23, 42)
    pdf.text(formatSingleLineFit(pdf, entry.usthadName, colWidths[2] - 5), colX[2] + 3, midY)

    setFont('bold')
    pdf.setFontSize(7.5)
    if (entry.status === 'present') {
      pdf.setTextColor(4, 120, 87)
      pdf.text('PRESENT', colX[3] + colWidths[3] / 2, midY, { align: 'center' })
    } else if (entry.status === 'absent') {
      pdf.setTextColor(220, 38, 38)
      pdf.text('ABSENT', colX[3] + colWidths[3] / 2, midY, { align: 'center' })
    } else {
      pdf.setTextColor(180, 83, 9)
      pdf.text('EXCUSED', colX[3] + colWidths[3] / 2, midY, { align: 'center' })
    }

    setFont('normal')
    pdf.setFontSize(7.2)
    pdf.setTextColor(71, 85, 105)
    pdf.text(formatSingleLineFit(pdf, entry.note || '—', colWidths[4] - 5), colX[4] + 3, midY)

    y += rowH
  })

  y += 14
  pdf.setDrawColor(203, 213, 225)
  pdf.setLineWidth(0.25)
  pdf.line(marginX, y, marginX + 54, y)
  pdf.line(pageWidth / 2 - 27, y, pageWidth / 2 + 27, y)
  pdf.line(pageWidth - marginX - 54, y, pageWidth - marginX, y)
  setFont('semibold')
  pdf.setFontSize(7)
  pdf.setTextColor(51, 65, 85)
  pdf.text('Staff Secretary', marginX + 27, y + 4.5, { align: 'center' })
  pdf.text('Principal', pageWidth / 2, y + 4.5, { align: 'center' })
  pdf.text('Manager', pageWidth - marginX - 27, y + 4.5, { align: 'center' })

  drawFooter({
    pdf,
    setFont,
    setBrandFont,
    marginX,
    pageWidth,
    footerY,
    leftLabel: `Recorded By: ${meeting.recordedByName}`,
    centerLabel: `ICS ACADEMY MANHAPPATTA • STAFF MEETING REGISTER (${meeting.date})`,
    rightLabel: 'Official Copy',
  })

  await emitPdfOutput(
    pdf,
    `ICS_Staff_Meeting_Attendance_${meeting.date}.pdf`,
    mode,
  )
}
