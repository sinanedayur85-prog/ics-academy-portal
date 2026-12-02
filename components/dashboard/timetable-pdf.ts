'use client'

import type { jsPDF } from 'jspdf'
import {
  ACADEMY_PRINCIPAL,
  ALL_ACADEMY_CLASS_NAMES,
  ARABIC_JUNIOR_HS_PERIOD_TIMINGS,
  ARABIC_SENIOR_PERIOD_TIMINGS,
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
  sanitizeTimetableTeacher,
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

const PAGE1_BS_CLASSES = ['BS 5', 'BS 4', 'BS 3', 'BS 2', 'BS 1']
const PAGE2_HS_CLASSES = ['HS 2A', 'HS 2B', 'HS 1']
const PAGE3_JUNIOR_CLASSES = ['10th', '9th', '8th']
const ALL_SENIOR_TIMETABLE_CLASSES = [...PAGE1_BS_CLASSES, ...PAGE2_HS_CLASSES]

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

function fitArabicBlockInCell(params: {
  pdf: jsPDF
  rawText: string
  maxWidth: number
  singleLineSize: number
  twoLineSize: number
  minSize: number
  weight?: 'normal' | 'bold'
  allowTwoLines?: boolean
}): { lines: string[]; fontSize: number } {
  const {
    pdf,
    rawText,
    maxWidth,
    singleLineSize,
    twoLineSize,
    minSize,
    weight = 'bold',
    allowTwoLines = true,
  } = params
  const clean = normalizeArabicTimetableText(rawText)
  if (!clean) return { lines: [], fontSize: singleLineSize }

  pdf.setFont('UthmanTN1', weight)

  const measureShapedWidth = (text: string, size: number) => {
    pdf.setFontSize(size)
    return pdf.getTextWidth(shapeArabicLineForUthmanVector(text, false))
  }

  // Try 1 line first: find largest font <= singleLineSize that fits maxWidth
  const shapedFull = shapeArabicLineForUthmanVector(clean, false)
  let oneLineSize = singleLineSize
  pdf.setFontSize(oneLineSize)
  while (oneLineSize > minSize && pdf.getTextWidth(shapedFull) > maxWidth) {
    oneLineSize = Math.round((oneLineSize - 0.25) * 100) / 100
    pdf.setFontSize(oneLineSize)
  }

  const words = clean.split(/\s+/).filter(Boolean)
  if (!allowTwoLines || words.length < 2 || oneLineSize >= twoLineSize * 0.94) {
    return { lines: [clean], fontSize: oneLineSize }
  }

  // Pick the most balanced 2-line split (minimizing the wider of the two lines)
  let bestSplit: [string, string] = [words[0], words.slice(1).join(' ')]
  let bestMaxWidth = Number.POSITIVE_INFINITY
  for (let splitIdx = 1; splitIdx < words.length; splitIdx++) {
    const l1 = words.slice(0, splitIdx).join(' ')
    const l2 = words.slice(splitIdx).join(' ')
    const wMax = Math.max(
      measureShapedWidth(l1, twoLineSize),
      measureShapedWidth(l2, twoLineSize),
    )
    if (wMax < bestMaxWidth) {
      bestMaxWidth = wMax
      bestSplit = [l1, l2]
    }
  }

  // Fit both balanced lines into maxWidth
  let fittedTwoSize = twoLineSize
  const shapedL1 = shapeArabicLineForUthmanVector(bestSplit[0], false)
  const shapedL2 = shapeArabicLineForUthmanVector(bestSplit[1], false)
  pdf.setFontSize(fittedTwoSize)
  while (
    fittedTwoSize > minSize &&
    (pdf.getTextWidth(shapedL1) > maxWidth || pdf.getTextWidth(shapedL2) > maxWidth)
  ) {
    fittedTwoSize = Math.round((fittedTwoSize - 0.25) * 100) / 100
    pdf.setFontSize(fittedTwoSize)
  }

  // If 2-line font is meaningfully larger than squished 1-line, use 2 balanced lines
  if (fittedTwoSize >= oneLineSize + 0.5) {
    return { lines: [bestSplit[0], bestSplit[1]], fontSize: fittedTwoSize }
  }
  return { lines: [clean], fontSize: oneLineSize }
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
    const minSize = options.minFontSize ?? 5.5
    pdf.setFontSize(size)
    if (options.maxWidth && options.maxWidth > 0) {
      while (size > minSize && pdf.getTextWidth(shaped) > options.maxWidth) {
        size = Math.round((size - 0.25) * 100) / 100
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

  const isCompact = headerH < 20
  const isTall = headerH >= 22

  if (logoDataUrl) {
    const LOGO_ASPECT_RATIO = 762 / 1024
    const boxW = isTall ? 14.5 : isCompact ? 11.2 : 12.2
    const boxH = headerH - 3.6
    const boxX = marginX + 4.8
    const boxY = y + 1.8
    pdf.setFillColor(255, 255, 255)
    pdf.roundedRect(boxX, boxY, boxW, boxH, 2.0, 2.0, 'F')
    const maxW = Math.max(4, boxW - 2.0)
    const maxH = Math.max(4, boxH - 2.0)
    const markH = Math.min(maxH, maxW / LOGO_ASPECT_RATIO)
    const markW = markH * LOGO_ASPECT_RATIO
    const markX = boxX + (boxW - markW) / 2
    const markY = boxY + (boxH - markH) / 2
    pdf.addImage(logoDataUrl, 'PNG', markX, markY, markW, markH)
  }

  const textStartX = logoDataUrl ? marginX + (isTall ? 23 : isCompact ? 19.2 : 20.5) : marginX + 6.5

  setFont('bold')
  pdf.setFontSize(isCompact ? 6.0 : 6.6)
  pdf.setTextColor(163, 230, 53)
  pdf.text(eyebrow, textStartX, y + (isCompact ? 4.2 : 5.1))

  setBrandFont()
  pdf.setFontSize(isTall ? 13.5 : isCompact ? 11.2 : 12)
  pdf.setTextColor(255, 255, 255)
  pdf.text('ICS ACADEMY MANHAPPATTA', textStartX, y + (isTall ? 11.2 : isCompact ? 9.0 : 10.1))

  setFont('semibold')
  pdf.setFontSize(isCompact ? 6.9 : 7.4)
  pdf.setTextColor(226, 232, 240)
  pdf.text(subtitleLine1, textStartX, y + (isTall ? 16 : isCompact ? 12.7 : 14.2))

  setFont('normal')
  pdf.setFontSize(isCompact ? 5.9 : 6.4)
  pdf.setTextColor(148, 163, 184)
  pdf.text(subtitleLine2, textStartX, y + (isTall ? 20 : isCompact ? 15.8 : 17.6))

  // Right-side summary badge
  const badgeW = contentWidth >= 240 ? 54 : 44
  const badgeH = headerH - (isCompact ? 3.8 : 5)
  const badgeX = pageRight - badgeW - 3.8
  const badgeY = y + (isCompact ? 1.9 : 2.5)
  pdf.setFillColor(13, 46, 50)
  pdf.setDrawColor(163, 230, 53)
  pdf.setLineWidth(0.3)
  pdf.roundedRect(badgeX, badgeY, badgeW, badgeH, 2.0, 2.0, 'FD')

  setFont('bold')
  pdf.setFontSize(isCompact ? 5.4 : 5.7)
  pdf.setTextColor(163, 230, 53)
  pdf.text(badgeTop, badgeX + badgeW / 2, badgeY + (isCompact ? 3.6 : 4), { align: 'center' })

  setFont('bold')
  pdf.setFontSize(isCompact ? 8.2 : 8.4)
  pdf.setTextColor(255, 255, 255)
  pdf.text(badgeMain, badgeX + badgeW / 2, badgeY + badgeH / 2 + 1.3, { align: 'center' })

  setFont('normal')
  pdf.setFontSize(isCompact ? 5.5 : 5.8)
  pdf.setTextColor(203, 213, 225)
  pdf.text(badgeSub, badgeX + badgeW / 2, badgeY + badgeH - 1.5, { align: 'center' })
}

function drawMinimalTimetableHeader(params: {
  pdf: jsPDF
  logoDataUrl: string | null
  setFont: (style: 'normal' | 'semibold' | 'bold') => void
  setBrandFont: () => void
  marginX: number
  y: number
  contentWidth: number
  headerH: number
  semester: 1 | 2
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
    semester,
  } = params

  const pageRight = marginX + contentWidth
  const centerX = marginX + contentWidth / 2
  const fontList = pdf.getFontList() as Record<string, string[]>
  const hasSoraBold = Boolean(fontList?.Sora?.includes('bold'))
  const hasSoraNormal = Boolean(fontList?.Sora?.includes('normal'))

  // Dark Emerald-Teal Official Institutional Banner (#081E21)
  pdf.setFillColor(8, 30, 33)
  pdf.roundedRect(marginX, y, contentWidth, headerH, 3.2, 3.2, 'F')

  // Subtle lime accent strip on left edge
  pdf.setFillColor(163, 230, 53)
  pdf.roundedRect(marginX, y, 2.2, headerH, 1.1, 1.1, 'F')

  // Left ICS Academy logo mark
  if (logoDataUrl) {
    const LOGO_ASPECT_RATIO = 762 / 1024
    const boxW = headerH >= 20 ? 14.0 : 12.2
    const boxH = headerH - 3.6
    const boxX = marginX + 4.8
    const boxY = y + 1.8
    pdf.setFillColor(255, 255, 255)
    pdf.roundedRect(boxX, boxY, boxW, boxH, 2.0, 2.0, 'F')
    const maxW = Math.max(4, boxW - 2.0)
    const maxH = Math.max(4, boxH - 2.0)
    const markH = Math.min(maxH, maxW / LOGO_ASPECT_RATIO)
    const markW = markH * LOGO_ASPECT_RATIO
    const markX = boxX + (boxW - markW) / 2
    const markY = boxY + (boxH - markH) / 2
    pdf.addImage(logoDataUrl, 'PNG', markX, markY, markW, markH)
  }

  // Center-aligned large title: ICS ACADEMY
  setBrandFont()
  pdf.setFontSize(headerH >= 20 ? 18.0 : 16.5)
  pdf.setTextColor(255, 255, 255)
  pdf.text('ICS ACADEMY', centerX, y + headerH * 0.49, { align: 'center' })

  // Center-aligned smaller subtitle: TIME TABLE - Academic Year 2026 - 27
  if (hasSoraNormal) {
    pdf.setFont('Sora', 'normal')
  } else if (hasSoraBold) {
    pdf.setFont('Sora', 'bold')
  } else {
    setFont('semibold')
  }
  pdf.setFontSize(headerH >= 20 ? 9.0 : 8.5)
  pdf.setTextColor(226, 232, 240)
  pdf.text('TIME TABLE - Academic Year 2026 - 27', centerX, y + headerH * 0.81, {
    align: 'center',
  })

  // Right-side clean Semester box (ONLY "SEMESTER X", no other text)
  const badgeW = contentWidth >= 240 ? 48 : 42
  const badgeH = headerH - 4.4
  const badgeX = pageRight - badgeW - 3.8
  const badgeY = y + 2.2
  pdf.setFillColor(13, 46, 50)
  pdf.setDrawColor(163, 230, 53)
  pdf.setLineWidth(0.32)
  pdf.roundedRect(badgeX, badgeY, badgeW, badgeH, 2.0, 2.0, 'FD')

  if (hasSoraBold) {
    pdf.setFont('Sora', 'bold')
  } else {
    setFont('bold')
  }
  pdf.setFontSize(10.2)
  pdf.setTextColor(255, 255, 255)
  pdf.text(`SEMESTER ${semester}`, badgeX + badgeW / 2, badgeY + badgeH / 2 + 1.3, {
    align: 'center',
  })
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
    preparedByName,
  } = params

  const pageWidth = 297
  const marginX = 4.5
  const contentWidth = pageWidth - marginX * 2 // 288mm — wide notice-board layout
  let y = 4.2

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
  const isJuniorPage = classNames.every((c) => isJuniorSecondaryFivePeriodClass(c))
  const standardTimings = isJuniorPage
    ? ARABIC_JUNIOR_HS_PERIOD_TIMINGS
    : ARABIC_SENIOR_PERIOD_TIMINGS

  // Determine the canonical header timing for each period column:
  // use the standard academy timing when available, otherwise the most frequent timing among classes
  const columnHeaderTimings: string[] = Array.from({ length: maxPeriods }, (_, p) => {
    const std = standardTimings[p]?.time
    if (std) return std
    const counts = new Map<string, { raw: string; count: number }>()
    for (const entry of schedulesByClass) {
      const t = entry.schedule.periods[p]?.time?.trim()
      if (!t) continue
      const key = compactTimeLabel(t).toLowerCase()
      const existing = counts.get(key)
      if (existing) {
        existing.count += 1
      } else {
        counts.set(key, { raw: t, count: 1 })
      }
    }
    let bestRaw = ''
    let bestCount = -1
    counts.forEach((v) => {
      if (v.count > bestCount) {
        bestCount = v.count
        bestRaw = v.raw
      }
    })
    return bestRaw
  })

  drawMinimalTimetableHeader({
    pdf,
    logoDataUrl,
    setFont,
    setBrandFont,
    marginX,
    y,
    contentWidth,
    headerH: 18.5,
    semester,
  })

  y += 20.5

  const classColW = 16.5
  // For BS 5 – HS 1 (Page 1), place crisp vertical double-line dividers after Period 3
  // (breakfast separation) and after Period 7 (lunch separation), matching official layout
  const dividerAfterPeriods = !isJuniorPage
    ? [3, 7].filter((boundary) => boundary < maxPeriods)
    : []
  const gutterW = 2.6
  const totalGutterW = dividerAfterPeriods.length * gutterW
  const periodColW = (contentWidth - classColW - totalGutterW) / maxPeriods

  const getPeriodCellX = (p: number): number => {
    const guttersBefore = dividerAfterPeriods.filter((b) => b <= p).length
    return marginX + classColW + p * periodColW + guttersBefore * gutterW
  }

  const getDividerGutterX = (boundary: number): number => getPeriodCellX(boundary) - gutterW

  const tableTopY = y

  // Table Header Row (with Period number + Period Timing)
  const headerRowH = 10.6
  pdf.setFillColor(8, 30, 33)
  pdf.roundedRect(marginX, y, contentWidth, headerRowH, 1.4, 1.4, 'F')

  pdf.setDrawColor(28, 63, 68)
  pdf.setLineWidth(0.24)
  for (let p = 0; p < maxPeriods; p++) {
    const colX = getPeriodCellX(p)
    pdf.line(colX, y + 1, colX, y + headerRowH - 1)
  }

  setFont('bold')
  pdf.setFontSize(7.4)
  pdf.setTextColor(163, 230, 53)
  pdf.text('CLASS', marginX + classColW / 2, y + 6.4, { align: 'center' })

  for (let p = 0; p < maxPeriods; p++) {
    const cx = getPeriodCellX(p) + periodColW / 2
    const pTiming = columnHeaderTimings[p] || ''
    setFont('bold')
    pdf.setFontSize(isJuniorPage ? 8.2 : 6.9)
    pdf.setTextColor(255, 255, 255)
    pdf.text(`PERIOD ${p + 1}`, cx, y + 4.3, { align: 'center' })

    if (pTiming) {
      setFont('semibold')
      pdf.setFontSize(isJuniorPage ? 7.2 : 5.7)
      pdf.setTextColor(163, 230, 53)
      pdf.text(
        formatSingleLineFit(pdf, compactTimeLabel(pTiming), periodColW - 1.6),
        cx,
        y + 8.6,
        { align: 'center' },
      )
    }
  }

  y += headerRowH

  const footerY = 202.5
  const availableH = footerY - 2.2 - y
  const maxRowCap = isJuniorPage ? 44 : schedulesByClass.length <= 3 ? 42 : 31.8
  const rowH = Math.min(maxRowCap, Math.floor((availableH / schedulesByClass.length) * 10) / 10)

  // Precompute per-row top Y positions and HS SCHOOL CLASSES merge flags
  const rowTopYs: number[] = []
  const hasMergedSchoolSpanByRow: boolean[] = []
  let cursorY = y

  schedulesByClass.forEach((entry) => {
    rowTopYs.push(cursorY)
    const isMergedHs =
      isHsMergedSchoolClass(entry.className) &&
      maxPeriods >= 5 &&
      entry.slots
        .slice(0, 5)
        .every((s) => String(s?.subject || '').trim().toUpperCase() === 'SCHOOL CLASSES')
    hasMergedSchoolSpanByRow.push(isMergedHs)
    cursorY += rowH
  })

  // Check whether two adjacent class rows share a clubbed period
  // (same period column, identical timing, identical non-empty subject & identical non-empty Usthad)
  const canMergePeriodRows = (rowA: number, rowB: number, p: number): boolean => {
    if (rowA < 0 || rowB < 0 || rowA >= schedulesByClass.length || rowB >= schedulesByClass.length) {
      return false
    }
    const entryA = schedulesByClass[rowA]
    const entryB = schedulesByClass[rowB]
    if (entryA.isBsDegree !== entryB.isBsDegree) return false
    if ((hasMergedSchoolSpanByRow[rowA] && p < 5) || (hasMergedSchoolSpanByRow[rowB] && p < 5)) {
      return false
    }
    const periodA = entryA.schedule.periods[p]
    const periodB = entryB.schedule.periods[p]
    const slotA = entryA.slots[p]
    const slotB = entryB.slots[p]
    if (!periodA || !periodB || !slotA || !slotB) return false

    const subjA = normalizeArabicTimetableText(slotA.subject)
    const subjB = normalizeArabicTimetableText(slotB.subject)
    const teacherA = sanitizeTimetableTeacher(slotA.teacher)
    const teacherB = sanitizeTimetableTeacher(slotB.teacher)
    if (!subjA || !teacherA || !subjB || !teacherB) return false
    if (subjA !== subjB || teacherA !== teacherB) return false

    const timeA = compactTimeLabel(periodA.time || '').toLowerCase()
    const timeB = compactTimeLabel(periodB.time || '').toLowerCase()
    return timeA === timeB
  }

  // PASS 1: Draw row base boxes, English Class column, and HS SCHOOL CLASSES blocks
  schedulesByClass.forEach((entry, rowIdx) => {
    const rowY = rowTopYs[rowIdx]
    const rowBg: [number, number, number] =
      rowIdx % 2 === 0 ? [255, 255, 255] : [248, 250, 252]

    // Row base rectangle
    pdf.setFillColor(...rowBg)
    pdf.setDrawColor(186, 198, 212)
    pdf.setLineWidth(0.24)
    pdf.rect(marginX, rowY, contentWidth, rowH, 'FD')

    // Class identity column cell (English class name strictly!)
    if (entry.isBsDegree) {
      pdf.setFillColor(240, 253, 244)
    } else {
      pdf.setFillColor(239, 246, 255)
    }
    pdf.setDrawColor(186, 198, 212)
    pdf.rect(marginX, rowY, classColW, rowH, 'FD')

    setFont('bold')
    pdf.setFontSize(isJuniorPage ? 12.5 : 10.8)
    pdf.setTextColor(8, 30, 33)
    pdf.text(entry.className, marginX + classColW / 2, rowY + rowH / 2 + 1.7, {
      align: 'center',
    })

    // HS 2A / HS 2B / HS 1 merged SCHOOL CLASSES span (Periods 1–5)
    // Split cleanly around the Period 3 double-line divider so neither text nor border collides
    if (hasMergedSchoolSpanByRow[rowIdx]) {
      const p1Start = entry.schedule.periods[0]?.time?.split(/[–-]/)[0]?.trim() || ''
      const p5End = entry.schedule.periods[4]?.time?.split(/[–-]/)[1]?.trim() || ''
      const stdP1Start = columnHeaderTimings[0]?.split(/[–-]/)[0]?.trim() || ''
      const stdP5End = columnHeaderTimings[4]?.split(/[–-]/)[1]?.trim() || ''
      const hasCustomSpanTiming =
        p1Start &&
        p5End &&
        (compactTimeLabel(p1Start).toLowerCase() !== compactTimeLabel(stdP1Start).toLowerCase() ||
          compactTimeLabel(p5End).toLowerCase() !== compactTimeLabel(stdP5End).toLowerCase())

      // Left block: Periods 1–3 (before breakfast double-line)
      const leftSpanX = getPeriodCellX(0)
      const leftSpanW = periodColW * 3
      pdf.setFillColor(241, 245, 249)
      pdf.setDrawColor(148, 163, 184)
      pdf.setLineWidth(0.24)
      pdf.rect(leftSpanX, rowY, leftSpanW, rowH, 'FD')

      setFont('bold')
      pdf.setFontSize(11.4)
      pdf.setTextColor(30, 41, 59)
      pdf.text(
        'SCHOOL CLASSES',
        leftSpanX + leftSpanW / 2,
        rowY + rowH / 2 + (hasCustomSpanTiming ? 0.4 : 1.6),
        { align: 'center' },
      )
      if (hasCustomSpanTiming) {
        setFont('semibold')
        pdf.setFontSize(6.4)
        pdf.setTextColor(3, 105, 161)
        pdf.text(
          `${compactTimeLabel(p1Start)} – ${compactTimeLabel(p5End)}`,
          leftSpanX + leftSpanW / 2,
          rowY + rowH / 2 + 5.0,
          { align: 'center' },
        )
      }

      // Right block: Periods 4–5 (after breakfast double-line)
      const rightSpanX = getPeriodCellX(3)
      const rightSpanW = periodColW * 2
      pdf.setFillColor(241, 245, 249)
      pdf.setDrawColor(148, 163, 184)
      pdf.setLineWidth(0.24)
      pdf.rect(rightSpanX, rowY, rightSpanW, rowH, 'FD')

      setFont('bold')
      pdf.setFontSize(9.6)
      pdf.setTextColor(51, 65, 85)
      pdf.text('SCHOOL CLASSES', rightSpanX + rightSpanW / 2, rowY + rowH / 2 + 1.4, {
        align: 'center',
      })
    }
  })

  // PASS 2: Draw period cells (merging vertically adjacent clubbed classes into one unified cell)
  schedulesByClass.forEach((entry, rowIdx) => {
    const cellY = rowTopYs[rowIdx]
    const rowBg: [number, number, number] =
      rowIdx % 2 === 0 ? [255, 255, 255] : [248, 250, 252]
    const startPeriod = hasMergedSchoolSpanByRow[rowIdx] ? 5 : 0

    for (let p = startPeriod; p < maxPeriods; p++) {
      // Skip if this cell was already merged into the clubbed cell starting in the row above
      if (rowIdx > 0 && canMergePeriodRows(rowIdx - 1, rowIdx, p)) {
        continue
      }

      // Count how many consecutive vertical class rows share this exact clubbed class
      let spanCount = 1
      while (
        rowIdx + spanCount < schedulesByClass.length &&
        canMergePeriodRows(rowIdx, rowIdx + spanCount, p)
      ) {
        spanCount += 1
      }

      const cellX = getPeriodCellX(p)
      const cellH = spanCount * rowH
      const isMergedClubbedCell = spanCount >= 2
      const period = entry.schedule.periods[p]
      const slot = entry.slots[p]

      const normalizedSubject = normalizeArabicTimetableText(slot?.subject)
      const teacherName = sanitizeTimetableTeacher(slot?.teacher)

      if (!period || (!normalizedSubject && !teacherName)) {
        pdf.setFillColor(250, 251, 252)
        pdf.setDrawColor(216, 224, 234)
        pdf.setLineWidth(0.22)
        pdf.rect(cellX, cellY, periodColW, cellH, 'FD')
        continue
      }

      const isNonTeaching = isNonTeachingTimetableSlot(slot)
      if (isMergedClubbedCell) {
        pdf.setFillColor(255, 255, 255)
      } else if (isNonTeaching) {
        pdf.setFillColor(244, 247, 250)
      } else {
        pdf.setFillColor(...rowBg)
      }
      pdf.setDrawColor(186, 198, 212)
      pdf.setLineWidth(0.24)
      pdf.rect(cellX, cellY, periodColW, cellH, 'FD')

      const innerPad = isJuniorPage ? 2.0 : 1.15
      const cellInnerW = periodColW - innerPad * 2
      const centerX = cellX + periodColW / 2

      // Per-class custom timing strip when this period's timing differs from the column standard
      const headerTiming = columnHeaderTimings[p] || ''
      const showLocalTiming = Boolean(
        period.time?.trim() &&
          headerTiming &&
          compactTimeLabel(period.time).toLowerCase() !==
            compactTimeLabel(headerTiming).toLowerCase(),
      )
      const timingBandH = showLocalTiming ? (isJuniorPage ? 6.4 : 4.0) : 0
      if (showLocalTiming) {
        pdf.setFillColor(224, 242, 254)
        pdf.rect(cellX + 0.3, cellY + 0.3, periodColW - 0.6, timingBandH - 0.3, 'F')
        setFont('bold')
        pdf.setFontSize(isJuniorPage ? 8.2 : 5.7)
        pdf.setTextColor(3, 105, 161)
        pdf.text(
          formatSingleLineFit(pdf, compactTimeLabel(period.time), cellInnerW),
          centerX,
          cellY + (isJuniorPage ? 4.4 : 3.0),
          { align: 'center' },
        )
      }

      const contentTop = cellY + timingBandH
      const contentH = cellH - timingBandH
      const hasTeacher = Boolean(teacherName)

      if (isMergedClubbedCell && hasTeacher) {
        // Vertically centered unified Subject + Usthad block for clubbed classes (e.g., BS 3 & BS 2, 9th & 8th)
        const singleSubjTarget = isJuniorPage ? 20.5 : 13.4
        const twoLineSubjTarget = isJuniorPage ? 17.0 : 11.4
        const teacherTargetSize = isJuniorPage ? 14.5 : 9.6
        const teacherMinSize = isJuniorPage ? 9.5 : 6.6

        if (hasUthman && ARABIC_REGEX.test(normalizedSubject)) {
          const fitted = fitArabicBlockInCell({
            pdf,
            rawText: normalizedSubject,
            maxWidth: cellInnerW,
            singleLineSize: singleSubjTarget,
            twoLineSize: twoLineSubjTarget,
            minSize: isJuniorPage ? 10.0 : 7.4,
            weight: 'bold',
            allowTwoLines: true,
          })

          const subjLineStep = fitted.lines.length > 1 ? fitted.fontSize * 0.48 : 0
          const subjBlockH =
            fitted.lines.length === 1
              ? fitted.fontSize * 0.36
              : subjLineStep + fitted.fontSize * 0.36
          const gapBetweenSubjAndTeacher = isJuniorPage ? 7.5 : 4.6
          const teacherBlockH = teacherTargetSize * 0.34
          const totalGroupH = subjBlockH + gapBetweenSubjAndTeacher + teacherBlockH
          const groupStartY = contentTop + (contentH - totalGroupH) / 2
          const firstSubjBaselineY = groupStartY + fitted.fontSize * 0.30

          pdf.setTextColor(11, 18, 32)
          fitted.lines.forEach((line, lIdx) => {
            pdf.setFont('UthmanTN1', 'bold')
            pdf.setFontSize(fitted.fontSize)
            pdf.text(
              shapeArabicLineForUthmanVector(line, false),
              centerX,
              firstSubjBaselineY + lIdx * subjLineStep,
              { align: 'center' },
            )
          })

          const teacherBaselineY =
            firstSubjBaselineY +
            (fitted.lines.length - 1) * subjLineStep +
            gapBetweenSubjAndTeacher +
            teacherBlockH * 0.65

          pdf.setTextColor(4, 108, 78)
          if (ARABIC_REGEX.test(teacherName)) {
            drawSafeVectorText(pdf, teacherName, centerX, teacherBaselineY, {
              align: 'center',
              hasUthman,
              weight: 'normal',
              fontSize: teacherTargetSize,
              minFontSize: teacherMinSize,
              maxWidth: cellInnerW,
            })
          } else {
            setFont('semibold')
            pdf.setFontSize(isJuniorPage ? 9.2 : 6.2)
            pdf.text(
              formatSingleLineFit(pdf, compactTeacherForMatrix(teacherName), cellInnerW),
              centerX,
              teacherBaselineY,
              { align: 'center' },
            )
          }
        } else {
          setFont('bold')
          pdf.setFontSize(isJuniorPage ? 12.2 : 8.4)
          pdf.setTextColor(15, 23, 42)
          const subjectLines = pdf
            .splitTextToSize(normalizedSubject, cellInnerW)
            .slice(0, 2) as string[]
          const lineStep = isJuniorPage ? 5.6 : 3.8
          const gapY = isJuniorPage ? 7.0 : 4.4
          const centerY = contentTop + contentH / 2
          const firstSubjY =
            subjectLines.length === 1 ? centerY - gapY / 2 : centerY - gapY / 2 - lineStep / 2
          subjectLines.forEach((line, lIdx) => {
            pdf.text(
              formatSingleLineFit(pdf, line, cellInnerW),
              centerX,
              firstSubjY + lIdx * lineStep,
              { align: 'center' },
            )
          })
          const teacherBaselineY =
            firstSubjY + (subjectLines.length - 1) * lineStep + gapY
          pdf.setTextColor(4, 108, 78)
          if (hasUthman && ARABIC_REGEX.test(teacherName)) {
            drawSafeVectorText(pdf, teacherName, centerX, teacherBaselineY, {
              align: 'center',
              hasUthman,
              weight: 'normal',
              fontSize: teacherTargetSize,
              minFontSize: teacherMinSize,
              maxWidth: cellInnerW,
            })
          } else {
            setFont('semibold')
            pdf.setFontSize(isJuniorPage ? 9.2 : 6.2)
            pdf.text(
              formatSingleLineFit(pdf, compactTeacherForMatrix(teacherName), cellInnerW),
              centerX,
              teacherBaselineY,
              { align: 'center' },
            )
          }
        }
        continue
      }

      // Standard single-row cell layout
      // Reserve bottom strip exclusively for Teacher ONLY when teacherName exists
      const teacherZoneH = hasTeacher
        ? isJuniorPage
          ? 11.5
          : rowH >= 36
            ? 9.8
            : 8.2
        : 0
      const subjectZoneTop = contentTop + (isJuniorPage ? 1.5 : 1.0)
      const subjectZoneH = Math.max(5, contentH - teacherZoneH - (isJuniorPage ? 2.0 : 1.4))

      const singleSubjTarget = isJuniorPage
        ? showLocalTiming
          ? 18.0
          : 19.5
        : showLocalTiming
          ? 12.2
          : 13.4
      const twoLineSubjTarget = isJuniorPage
        ? showLocalTiming
          ? 15.0
          : 16.2
        : showLocalTiming
          ? 10.2
          : 11.4

      if (hasUthman && ARABIC_REGEX.test(normalizedSubject)) {
        const fitted = fitArabicBlockInCell({
          pdf,
          rawText: normalizedSubject,
          maxWidth: cellInnerW,
          singleLineSize: singleSubjTarget,
          twoLineSize: twoLineSubjTarget,
          minSize: isJuniorPage ? 9.5 : 7.0,
          weight: 'bold',
          allowTwoLines: true,
        })

        pdf.setTextColor(
          isNonTeaching ? 51 : 11,
          isNonTeaching ? 65 : 18,
          isNonTeaching ? 85 : 32,
        )

        const lineStep =
          fitted.lines.length > 1
            ? Math.min(subjectZoneH * 0.48, fitted.fontSize * 0.46)
            : 0
        const blockHeight =
          fitted.lines.length === 1
            ? fitted.fontSize * 0.34
            : lineStep + fitted.fontSize * 0.32
        const firstBaselineY =
          subjectZoneTop + (subjectZoneH - blockHeight) / 2 + fitted.fontSize * 0.28

        fitted.lines.forEach((line, lIdx) => {
          pdf.setFont('UthmanTN1', 'bold')
          pdf.setFontSize(fitted.fontSize)
          pdf.text(
            shapeArabicLineForUthmanVector(line, false),
            centerX,
            firstBaselineY + lIdx * lineStep,
            { align: 'center' },
          )
        })
      } else {
        setFont('bold')
        pdf.setFontSize(isJuniorPage ? 11.5 : 7.8)
        pdf.setTextColor(
          isNonTeaching ? 51 : 15,
          isNonTeaching ? 65 : 23,
          isNonTeaching ? 85 : 42,
        )
        const subjectLines = pdf
          .splitTextToSize(normalizedSubject, cellInnerW)
          .slice(0, 2) as string[]
        const lineStep = isJuniorPage ? 5.2 : 3.6
        const baseY =
          subjectZoneTop + subjectZoneH / 2 + (subjectLines.length === 1 ? 1.3 : -0.6)
        subjectLines.forEach((line, lIdx) => {
          pdf.text(
            formatSingleLineFit(pdf, line, cellInnerW),
            centerX,
            baseY + lIdx * lineStep,
            { align: 'center' },
          )
        })
      }

      // Teacher / Usthad name at bottom of cell — NEVER drawn when teacherName is empty (e.g., بدون أستاذ)
      if (hasTeacher) {
        pdf.setTextColor(4, 108, 78)
        const teacherY = cellY + cellH - (isJuniorPage ? 4.4 : rowH >= 36 ? 4.4 : 3.5)
        if (hasUthman && ARABIC_REGEX.test(teacherName)) {
          drawSafeVectorText(pdf, teacherName, centerX, teacherY, {
            align: 'center',
            hasUthman,
            weight: 'normal',
            fontSize: isJuniorPage ? 13.8 : 9.8,
            minFontSize: isJuniorPage ? 9.0 : 6.6,
            maxWidth: cellInnerW,
          })
        } else {
          setFont('semibold')
          pdf.setFontSize(isJuniorPage ? 8.8 : 6.0)
          pdf.text(
            formatSingleLineFit(pdf, compactTeacherForMatrix(teacherName), cellInnerW),
            centerX,
            teacherY,
            { align: 'center' },
          )
        }
      }
    }
  })

  y = cursorY

  // Render unbroken crisp vertical double-line dividers after Period 3 (Breakfast)
  // and after Period 7 (Lunch) from top of table header all the way to bottom of HS 1
  const tableBottomY = y
  if (dividerAfterPeriods.length > 0) {
    for (const boundary of dividerAfterPeriods) {
      const gx = getDividerGutterX(boundary)
      const totalH = tableBottomY - tableTopY
      // Pure white unbroken vertical gutter channel
      pdf.setFillColor(255, 255, 255)
      pdf.rect(gx, tableTopY, gutterW, totalH, 'F')

      // Crisp double vertical border lines on left and right edges of the gutter
      pdf.setDrawColor(8, 30, 33)
      pdf.setLineWidth(0.45)
      pdf.line(gx, tableTopY, gx, tableBottomY)
      pdf.line(gx + gutterW, tableTopY, gx + gutterW, tableBottomY)

      // Clean top and bottom cap lines aligning flush with the table border
      pdf.setLineWidth(0.35)
      pdf.line(gx, tableTopY, gx + gutterW, tableTopY)
      pdf.line(gx, tableBottomY, gx + gutterW, tableBottomY)
    }
  }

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
 * 1. Master Timetable — 3-Page A4 Landscape Arabic Vector Grid PDF:
 *    - Page 1: BS 5, BS 4, BS 3, BS 2, BS 1 (BS Degree Wing — 10 periods)
 *    - Page 2: HS 2A, HS 2B, HS 1 (Higher Secondary Wing — 10 periods, Periods 1–5 merged SCHOOL CLASSES)
 *    - Page 3: 10th, 9th, 8th (High School Section — Dedicated 5-period schedule)
 */
export async function exportAllClassesMasterTimetablePdf(params: {
  semester?: 1 | 2
  preparedByName?: string
  mode: 'download' | 'print'
}): Promise<void> {
  const semester = params.semester ?? getActiveSemester()
  const { pdf, logoDataUrl, hasUthman, setFont, setBrandFont } = await createVectorPdf('landscape')

  // Page 1: BS 5 down to BS 1
  drawArabicTimetableMatrixPage({
    pdf,
    logoDataUrl,
    hasUthman,
    setFont,
    setBrandFont,
    classNames: PAGE1_BS_CLASSES,
    semester,
    pageNum: 1,
    totalPages: 3,
    preparedByName: params.preparedByName || ACADEMY_PRINCIPAL.name,
  })

  // Page 2: Higher Secondary Wing (HS 2A, HS 2B, HS 1)
  pdf.addPage('a4', 'landscape')
  drawArabicTimetableMatrixPage({
    pdf,
    logoDataUrl,
    hasUthman,
    setFont,
    setBrandFont,
    classNames: PAGE2_HS_CLASSES,
    semester,
    pageNum: 2,
    totalPages: 3,
    preparedByName: params.preparedByName || ACADEMY_PRINCIPAL.name,
  })

  // Page 3: High School Section (10th, 9th, 8th)
  pdf.addPage('a4', 'landscape')
  drawArabicTimetableMatrixPage({
    pdf,
    logoDataUrl,
    hasUthman,
    setFont,
    setBrandFont,
    classNames: PAGE3_JUNIOR_CLASSES,
    semester,
    pageNum: 3,
    totalPages: 3,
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

  drawMinimalTimetableHeader({
    pdf,
    logoDataUrl,
    setFont,
    setBrandFont,
    marginX,
    y,
    contentWidth,
    headerH: 21,
    semester,
  })

  y += 24

  // Clean class identity strip right above the table
  pdf.setFillColor(240, 253, 244)
  pdf.setDrawColor(187, 247, 208)
  pdf.setLineWidth(0.28)
  pdf.roundedRect(marginX, y, contentWidth, 7.6, 1.4, 1.4, 'FD')
  setFont('bold')
  pdf.setFontSize(8.4)
  pdf.setTextColor(8, 30, 33)
  pdf.text(`CLASS ${normClass.toUpperCase()}`, marginX + 3.5, y + 5.0)
  if (classUsthad?.name) {
    setFont('semibold')
    pdf.setFontSize(7.6)
    pdf.setTextColor(51, 65, 85)
    pdf.text(`Class Usthad: ${classUsthad.name}`, marginX + contentWidth - 3.5, y + 5.0, {
      align: 'right',
    })
  }

  y += 9.8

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
    endPeriodNum: number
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
      endPeriodNum: 5,
    })
  }

  schedule.periods.forEach((period, idx) => {
    if (hasMergedHs && idx < 5) return
    const slot = slots[idx] ?? { subject: '', teacher: '' }
    const subject = normalizeArabicTimetableText(slot.subject)
    const teacher = sanitizeTimetableTeacher(slot.teacher)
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
      endPeriodNum: idx + 1,
    })
  })

  const isSeniorClass = ALL_SENIOR_TIMETABLE_CLASSES.includes(normClass)
  const shouldInsertMealBreakAfter = (rowIdx: number): boolean => {
    if (!isSeniorClass) return false
    const curr = displayRows[rowIdx]
    const next = displayRows[rowIdx + 1]
    if (!curr || !next) return false
    return (
      (curr.endPeriodNum <= 3 && next.endPeriodNum >= 4) ||
      (curr.endPeriodNum <= 7 && next.endPeriodNum >= 8)
    )
  }

  const mealDividerH = 2.6
  const totalMealDividers = displayRows.reduce(
    (count, _, idx) => count + (shouldInsertMealBreakAfter(idx) ? 1 : 0),
    0,
  )

  const footerY = 196
  const maxBodyH = footerY - 8 - y - totalMealDividers * mealDividerH
  const rowCount = Math.max(1, displayRows.length)
  const rowH = Math.min(16.5, Math.max(11.0, Math.floor((maxBodyH / rowCount) * 10) / 10))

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

    const textY = y + rowH / 2 + 1.8

    // SL
    setFont('semibold')
    pdf.setFontSize(8.6)
    pdf.setTextColor(100, 116, 139)
    pdf.text(row.sl, colX[0] + colWidths[0] / 2, textY, { align: 'center' })

    // Period
    setFont('bold')
    pdf.setFontSize(9.0)
    pdf.setTextColor(row.isNonTeaching ? 100 : 8, row.isNonTeaching ? 116 : 30, row.isNonTeaching ? 139 : 33)
    pdf.text(row.periodLabel, colX[1] + 3, textY)

    // Time
    setFont('semibold')
    pdf.setFontSize(8.8)
    pdf.setTextColor(51, 65, 85)
    pdf.text(row.time, colX[2] + 3, textY)

    // Subject / Kitab — large notice-board vector Arabic
    pdf.setTextColor(row.isNonTeaching ? 71 : 15, row.isNonTeaching ? 85 : 23, row.isNonTeaching ? 105 : 42)
    if (hasUthman && ARABIC_REGEX.test(row.subject)) {
      drawSafeVectorText(pdf, row.subject, colX[3] + colWidths[3] - 4, textY, {
        align: 'right',
        hasUthman,
        weight: 'bold',
        fontSize: 15.2,
        minFontSize: 9.5,
        maxWidth: colWidths[3] - 8,
      })
    } else {
      setFont('bold')
      pdf.setFontSize(10.0)
      pdf.text(formatSingleLineFit(pdf, row.subject, colWidths[3] - 6), colX[3] + 3, textY)
    }

    // Usthad — leave completely blank when empty (e.g., بدون أستاذ)
    if (row.teacher) {
      pdf.setTextColor(
        row.isMine ? 4 : 15,
        row.isMine ? 120 : 23,
        row.isMine ? 87 : 42,
      )
      if (hasUthman && ARABIC_REGEX.test(row.teacher)) {
        drawSafeVectorText(pdf, row.teacher, colX[4] + colWidths[4] - 4, textY, {
          align: 'right',
          hasUthman,
          weight: row.isMine ? 'bold' : 'normal',
          fontSize: 13.0,
          minFontSize: 8.5,
          maxWidth: colWidths[4] - 8,
        })
      } else {
        setFont(row.isMine ? 'bold' : 'normal')
        pdf.setFontSize(9.2)
        pdf.text(formatSingleLineFit(pdf, row.teacher, colWidths[4] - 6), colX[4] + 3, textY)
      }
    }

    y += rowH

    if (shouldInsertMealBreakAfter(idx)) {
      // Crisp horizontal double-line break strip separating breakfast/lunch blocks
      pdf.setFillColor(255, 255, 255)
      pdf.rect(marginX, y, contentWidth, mealDividerH, 'F')
      pdf.setDrawColor(8, 30, 33)
      pdf.setLineWidth(0.45)
      pdf.line(marginX, y, marginX + contentWidth, y)
      pdf.line(marginX, y + mealDividerH, marginX + contentWidth, y + mealDividerH)
      pdf.setLineWidth(0.32)
      pdf.line(marginX, y, marginX, y + mealDividerH)
      pdf.line(marginX + contentWidth, y, marginX + contentWidth, y + mealDividerH)
      y += mealDividerH
    }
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
          fontSize: 14.8,
          minFontSize: 9.5,
          maxWidth: colWidths[4] - 8,
        })
      } else {
        setFont('bold')
        pdf.setFontSize(9.5)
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
