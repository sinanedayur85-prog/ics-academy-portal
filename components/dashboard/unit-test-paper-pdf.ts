'use client'

import { jsPDF } from 'jspdf'
import type { CampusAcademicRecord, UnitTestQuestion } from '@/components/dashboard/academic-hub-data'
import {
  loadVectorPdfAssets,
  registerOfficialVectorPdfFonts,
  toArabicNumerals,
} from '@/components/dashboard/study-note-pdf'
import {
  ensureHarfBuzzVectorFonts,
  HarfBuzzVectorPdfSession,
  layoutHarfBuzzVectorParagraph,
  type VectorInlineRun,
  type VectorParagraphLayout,
} from '@/lib/harfbuzz-vector-pdf'
import { downloadBlobOnDevice, printPdfBlobOnDevice } from '@/lib/mobile-pdf'

export type PaperDirectionMode = 'auto' | 'rtl' | 'ltr'

const ARABIC_SCRIPT_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/
const URDU_SPECIFIC_RE = /[\u0679\u067E\u0686\u0688\u0691\u0698\u06A9\u06AF\u06BA\u06BE\u06C1\u06C3\u06CC\u06D2]/
const MALAYALAM_SCRIPT_RE = /[\u0D00-\u0D7F]/

const ARABIC_MCQ_LETTERS = ['أ', 'ب', 'ج', 'د', 'هـ', 'و'] as const

/**
 * Automatically maps a written question's mark value to a practical number of ruled
 * A4 writing lines (at ~8.4mm spacing per handwritten line).
 */
export function getRecommendedAnswerLinesForMarks(marks: number): number {
  const safeMarks = Math.max(1, Math.min(100, Math.round(Number(marks) || 1)))
  if (safeMarks === 1) return 2
  if (safeMarks === 2) return 3
  if (safeMarks === 3) return 4
  if (safeMarks === 4) return 5
  if (safeMarks === 5) return 7
  if (safeMarks <= 8) return Math.round(safeMarks * 1.35)
  return Math.min(24, Math.round(safeMarks * 1.3))
}

export function resolveQuestionAnswerLines(q: UnitTestQuestion): number {
  if (q.type === 'mcq') return 0
  if (typeof q.answerLines === 'number' && Number.isFinite(q.answerLines) && q.answerLines >= 1) {
    return Math.max(1, Math.min(24, Math.round(q.answerLines)))
  }
  return getRecommendedAnswerLinesForMarks(q.marks)
}

export function estimateQuestionPaperPageCount(
  questions: UnitTestQuestion[],
  hasInstructions: boolean,
): number {
  const usableFirstPageMm = hasInstructions ? 188 : 204
  const usableNextPageMm = 248
  let totalMm = 0
  for (const q of questions) {
    const promptLines = Math.max(1, Math.ceil((q.prompt || '').trim().length / 68))
    const promptMm = promptLines * 6.5 + 4
    if (q.type === 'mcq') {
      const optCount = (q.options || []).filter((o) => o.trim().length > 0).length || 4
      const rows = Math.ceil(optCount / 2)
      totalMm += promptMm + rows * 8.5 + 6
    } else {
      const lines = resolveQuestionAnswerLines(q)
      totalMm += promptMm + lines * 8.4 + 6
    }
  }
  if (totalMm <= usableFirstPageMm) return 1
  return 1 + Math.ceil((totalMm - usableFirstPageMm) / usableNextPageMm)
}

function detectScriptProfile(text: string): {
  hasArabic: boolean
  hasUrdu: boolean
  hasMalayalam: boolean
  isPredominantlyRtl: boolean
} {
  const sample = (text || '').trim()
  const hasArabic = ARABIC_SCRIPT_RE.test(sample)
  const hasUrdu = URDU_SPECIFIC_RE.test(sample)
  const hasMalayalam = MALAYALAM_SCRIPT_RE.test(sample)

  if (!hasArabic) {
    return { hasArabic: false, hasUrdu: false, hasMalayalam, isPredominantlyRtl: false }
  }

  let rtlCount = 0
  let ltrCount = 0
  for (const ch of sample) {
    if (ARABIC_SCRIPT_RE.test(ch)) {
      rtlCount += 1
    } else if (MALAYALAM_SCRIPT_RE.test(ch) || /[A-Za-z]/.test(ch)) {
      ltrCount += 1
    }
  }

  return {
    hasArabic,
    hasUrdu,
    hasMalayalam,
    isPredominantlyRtl: rtlCount >= ltrCount,
  }
}

function resolveDocumentDirection(
  test: CampusAcademicRecord,
  explicitMode?: PaperDirectionMode,
): { isDocumentRtl: boolean; hasMalayalamAny: boolean; hasUrduAny: boolean; hasArabicAny: boolean } {
  const mode =
    explicitMode ||
    ((test.answers?.paperDirection as PaperDirectionMode | undefined) ?? 'auto')

  const combinedText = [
    test.title || '',
    test.subjectOrCategory || '',
    test.description || '',
    ...(test.questions || []).flatMap((q) => [q.prompt || '', ...(q.options || [])]),
  ].join(' ')

  const profile = detectScriptProfile(combinedText)

  const isDocumentRtl =
    mode === 'rtl' ? true : mode === 'ltr' ? false : profile.isPredominantlyRtl

  return {
    isDocumentRtl,
    hasMalayalamAny: profile.hasMalayalam,
    hasUrduAny: profile.hasUrdu,
    hasArabicAny: profile.hasArabic,
  }
}

function resolveQuestionIsRtl(
  prompt: string,
  mode: PaperDirectionMode,
  isDocumentRtl: boolean,
): boolean {
  if (mode === 'rtl') return true
  if (mode === 'ltr') return false
  const profile = detectScriptProfile(prompt)
  if (profile.hasArabic && !profile.hasMalayalam) return profile.isPredominantlyRtl
  if (profile.hasMalayalam && !profile.hasArabic) return false
  return profile.hasArabic ? profile.isPredominantlyRtl : isDocumentRtl
}

function buildParagraphLayout(
  session: HarfBuzzVectorPdfSession,
  text: string,
  options: {
    widthMm: number
    fontSizePt: number
    baseWeight: 'normal' | 'semibold' | 'bold'
    isRtl: boolean
    forceBold?: boolean
  },
): VectorParagraphLayout | null {
  const cleaned = (text || '').replace(/\r\n/g, '\n').trim()
  if (!cleaned) return null

  const profile = detectScriptProfile(cleaned)
  const runs: VectorInlineRun[] = [
    {
      text: cleaned,
      bold: Boolean(options.forceBold || options.baseWeight === 'bold'),
      italic: false,
    },
  ]

  return layoutHarfBuzzVectorParagraph({
    hb: session.getHarfBuzz(),
    runs,
    widthMm: options.widthMm,
    fontSizePt: options.fontSizePt,
    baseWeight: options.baseWeight,
    isRtl: options.isRtl,
    isArabic: profile.hasArabic,
    isUrdu: profile.hasUrdu,
    hasMalayalam: profile.hasMalayalam,
  })
}

function drawVectorBlock(
  session: HarfBuzzVectorPdfSession,
  layout: VectorParagraphLayout,
  options: {
    xLeftMm: number
    xRightMm: number
    topYMm: number
    align?: 'left' | 'right' | 'center'
    normalRgb?: [number, number, number]
    boldRgb?: [number, number, number]
  },
): number {
  const normalRgb = options.normalRgb ?? [15, 23, 42]
  const boldRgb = options.boldRgb ?? [15, 23, 42]
  const align = options.align ?? (layout.isRtl ? 'right' : 'left')

  let y = options.topYMm
  for (const line of layout.lines) {
    const baselineY = y + layout.baselineOffsetMm
    let lineLeft = options.xLeftMm
    let lineRight = options.xRightMm

    if (align === 'center') {
      const centerX = (options.xLeftMm + options.xRightMm) / 2
      lineLeft = centerX - line.widthMm / 2
      lineRight = centerX + line.widthMm / 2
    }

    session.drawLine({
      line,
      xLeftMm: lineLeft,
      xRightMm: lineRight,
      baselineYMm: baselineY,
      isRtl: align === 'center' ? layout.isRtl : align === 'right',
      normalRgb,
      boldRgb,
    })

    y += layout.lineHeightMm
  }

  return y - options.topYMm
}

/**
 * Generates an official 100% Vector A4 Question Paper PDF with Arabic (RTL), Malayalam,
 * and English OpenType HarfBuzz shaping, student identity box, optional MCQ bubbles,
 * and mark-scaled ruled handwriting lines.
 */
export async function exportUnitTestQuestionPaperPdf(params: {
  test: CampusAcademicRecord
  mode?: 'download' | 'print'
}): Promise<void> {
  const { test, mode = 'download' } = params
  const questions = (test.questions || []).filter((q) => (q.prompt || '').trim().length > 0)
  const directionMode = (test.answers?.paperDirection as PaperDirectionMode | undefined) ?? 'auto'
  const durationLabel = (test.answers?.duration || '').trim() || '45 Minutes'
  const totalMarks =
    test.totalMarks ||
    questions.reduce((acc, q) => acc + (Number(q.marks) || 0), 0) ||
    20

  const { isDocumentRtl, hasMalayalamAny, hasUrduAny } = resolveDocumentDirection(
    test,
    directionMode,
  )

  // 1. Load cached PDF fonts/logo + HarfBuzz OpenType engine in parallel
  const assets = await loadVectorPdfAssets()
  const hb = await ensureHarfBuzzVectorFonts({
    loadArabic: true,
    loadLatin: true,
    loadMalayalam: hasMalayalamAny || true,
    loadUrdu: hasUrduAny,
    buffers: {
      arabicRegular: assets.uthmanRegularBuf,
      arabicBold: assets.uthmanBoldBuf,
      latinRegular: assets.regularBuf,
      latinSemiBold: assets.semiBoldBuf,
      latinBold: assets.boldBuf,
      soraRegular: assets.soraRegularBuf,
      soraSemiBold: assets.soraSemiBoldBuf,
      soraBold: assets.soraBoldBuf,
    },
  })

  // 2. Initialize crisp A4 Portrait Vector PDF
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  })
  registerOfficialVectorPdfFonts(pdf, assets)
  const session = new HarfBuzzVectorPdfSession(pdf, hb)

  const pageWidth = 210
  const pageHeight = 297
  const marginX = 14
  const contentWidth = pageWidth - marginX * 2 // 182mm
  const xLeft = marginX
  const xRight = pageWidth - marginX
  const footerLineY = 281.5
  const maxContentY = 274.5
  const answerLineSpacingMm = 8.4

  const drawPageFrame = () => {
    pdf.setDrawColor(203, 213, 225)
    pdf.setLineWidth(0.32)
    pdf.roundedRect(8.5, 8.5, pageWidth - 17, pageHeight - 17, 2.2, 2.2, 'S')
  }

  const drawContinuationHeader = (pageNumber: number) => {
    drawPageFrame()
    pdf.setFillColor(248, 250, 252)
    pdf.setDrawColor(226, 232, 240)
    pdf.setLineWidth(0.25)
    pdf.roundedRect(xLeft, 12.5, contentWidth, 9.5, 1.4, 1.4, 'FD')

    pdf.setFont('ElMessiri', 'bold')
    pdf.setFontSize(8.2)
    pdf.setTextColor(11, 31, 38)
    pdf.text('ICS ACADEMY MANHAPPATTA', xLeft + 3, 18.2)

    pdf.setFont('Poppins', 'semibold')
    pdf.setFontSize(7.6)
    pdf.setTextColor(71, 85, 105)
    pdf.text(
      `Class ${test.className}  •  Max Marks: ${totalMarks}  •  Page ${pageNumber}`,
      xRight - 3,
      18.2,
      { align: 'right' },
    )
  }

  let currentPage = 1
  let y = 12.5

  const startNewPage = () => {
    pdf.addPage('a4', 'portrait')
    currentPage += 1
    drawContinuationHeader(currentPage)
    y = 27
  }

  // ==================== PAGE 1 OFFICIAL HEADER ====================
  drawPageFrame()

  // Top Institutional Banner
  const bannerH = 24.5
  pdf.setFillColor(11, 31, 38)
  pdf.roundedRect(xLeft, y, contentWidth, bannerH, 2.2, 2.2, 'F')

  // Subtle top accent line inside banner
  pdf.setFillColor(0, 149, 246)
  pdf.rect(xLeft + 2.2, y, contentWidth - 4.4, 1.1, 'F')

  // Crest logo (exact native 762x1024 aspect ratio matching all other official ICS PDFs)
  if (assets.logoDataUrl) {
    try {
      const LOGO_ASPECT_RATIO = 762 / 1024
      const boxW = 14.0
      const boxH = bannerH - 5.2
      const boxX = xLeft + 3.6
      const boxY = y + (bannerH - boxH) / 2
      pdf.setFillColor(255, 255, 255)
      pdf.roundedRect(boxX, boxY, boxW, boxH, 2.2, 2.2, 'F')
      const markH = boxH - 2.6
      const markW = markH * LOGO_ASPECT_RATIO
      const markX = boxX + (boxW - markW) / 2
      const markY = boxY + (boxH - markH) / 2
      pdf.addImage(assets.logoDataUrl, 'PNG', markX, markY, markW, markH)
    } catch {
      // Proceed cleanly without logo if image embed fails
    }
  }

  // Brand title & subtitle
  const brandCenterX = pageWidth / 2
  pdf.setFont('ElMessiri', 'bold')
  pdf.setFontSize(14.5)
  pdf.setTextColor(255, 255, 255)
  pdf.text('ICS ACADEMY MANHAPPATTA', brandCenterX, y + 9.8, { align: 'center' })

  pdf.setFont('Poppins', 'semibold')
  pdf.setFontSize(7.5)
  pdf.setTextColor(186, 230, 253)
  pdf.text('MONTHLY / UNIT TEST QUESTION PAPER', brandCenterX, y + 15.0, { align: 'center' })

  if (isDocumentRtl) {
    const arSub = buildParagraphLayout(session, 'ورقة أسئلة الاختبار', {
      widthMm: 60,
      fontSizePt: 9.2,
      baseWeight: 'bold',
      isRtl: true,
      forceBold: true,
    })
    if (arSub) {
      drawVectorBlock(session, arSub, {
        xLeftMm: brandCenterX - 30,
        xRightMm: brandCenterX + 30,
        topYMm: y + 16.3,
        align: 'center',
        normalRgb: [224, 242, 254],
        boldRgb: [224, 242, 254],
      })
    }
  }

  // Right Max Marks + Time box inside banner
  const badgeW = 34
  const badgeH = 16.0
  const badgeX = xRight - badgeW - 3.2
  const badgeY = y + (bannerH - badgeH) / 2
  pdf.setFillColor(18, 49, 60)
  pdf.setDrawColor(56, 189, 248)
  pdf.setLineWidth(0.28)
  pdf.roundedRect(badgeX, badgeY, badgeW, badgeH, 1.8, 1.8, 'FD')

  pdf.setFont('Sora', 'bold')
  pdf.setFontSize(9.2)
  pdf.setTextColor(255, 255, 255)
  pdf.text(`${totalMarks} MARKS`, badgeX + badgeW / 2, badgeY + 6.9, { align: 'center' })

  pdf.setFont('Poppins', 'semibold')
  pdf.setFontSize(6.8)
  pdf.setTextColor(186, 230, 253)
  pdf.text(durationLabel.slice(0, 18), badgeX + badgeW / 2, badgeY + 12.4, { align: 'center' })

  y += bannerH + 4

  // Paper Title & Subject (100% HarfBuzz Vector — Arabic / Malayalam / English)
  const titleText = (test.title || 'Monthly Unit Test').trim()
  const titleProfile = detectScriptProfile(titleText)
  const titleLayout = buildParagraphLayout(session, titleText, {
    widthMm: contentWidth - 4,
    fontSizePt: titleProfile.hasArabic ? 14.5 : 13,
    baseWeight: 'bold',
    isRtl: titleProfile.isPredominantlyRtl,
    forceBold: true,
  })
  if (titleLayout) {
    const h = drawVectorBlock(session, titleLayout, {
      xLeftMm: xLeft + 2,
      xRightMm: xRight - 2,
      topYMm: y,
      align: 'center',
      normalRgb: [15, 23, 42],
      boldRgb: [15, 23, 42],
    })
    y += h + 1.2
  }

  const subjectText = (test.subjectOrCategory || '').trim()
  if (subjectText) {
    const subProfile = detectScriptProfile(subjectText)
    const subLayout = buildParagraphLayout(session, subjectText, {
      widthMm: contentWidth - 10,
      fontSizePt: subProfile.hasArabic ? 11.5 : 10,
      baseWeight: 'semibold',
      isRtl: subProfile.isPredominantlyRtl,
    })
    if (subLayout) {
      const h = drawVectorBlock(session, subLayout, {
        xLeftMm: xLeft + 5,
        xRightMm: xRight - 5,
        topYMm: y,
        align: 'center',
        normalRgb: [51, 65, 85],
        boldRgb: [15, 23, 42],
      })
      y += h + 2.5
    }
  } else {
    y += 1.5
  }

  // Student Answer Booklet Identity Box
  const idBoxH = 19.5
  pdf.setFillColor(248, 250, 252)
  pdf.setDrawColor(148, 163, 184)
  pdf.setLineWidth(0.3)
  pdf.roundedRect(xLeft, y, contentWidth, idBoxH, 1.8, 1.8, 'FD')

  // Horizontal divider inside identity box
  const midBoxY = y + idBoxH / 2
  pdf.setDrawColor(203, 213, 225)
  pdf.setLineWidth(0.22)
  pdf.line(xLeft, midBoxY, xRight, midBoxY)

  // Vertical column dividers
  const colSplit1 = xLeft + 118
  const colSplit2 = xLeft + 74
  const colSplit3 = xLeft + 132
  pdf.line(colSplit1, y, colSplit1, midBoxY)
  pdf.line(colSplit2, midBoxY, colSplit2, y + idBoxH)
  pdf.line(colSplit3, midBoxY, colSplit3, y + idBoxH)

  pdf.setFont('Poppins', 'semibold')
  pdf.setFontSize(7.6)
  pdf.setTextColor(51, 65, 85)
  pdf.text('Student Name:', xLeft + 3, y + 6.4)
  pdf.setDrawColor(148, 163, 184)
  pdf.setLineWidth(0.2)
  pdf.line(xLeft + 25.5, y + 6.8, colSplit1 - 3.5, y + 6.8)

  pdf.setFont('Poppins', 'semibold')
  pdf.setTextColor(51, 65, 85)
  pdf.text('Class:', colSplit1 + 3, y + 6.4)
  pdf.setFont('Sora', 'bold')
  pdf.setFontSize(8.4)
  pdf.setTextColor(15, 23, 42)
  pdf.text(String(test.className || ''), colSplit1 + 14.5, y + 6.4)

  // Row 2 of identity box
  pdf.setFont('Poppins', 'semibold')
  pdf.setFontSize(7.6)
  pdf.setTextColor(51, 65, 85)
  pdf.text('Admission No.:', xLeft + 3, midBoxY + 6.4)
  pdf.line(xLeft + 27, midBoxY + 6.8, colSplit2 - 3.5, midBoxY + 6.8)

  pdf.text('Date:', colSplit2 + 3, midBoxY + 6.4)
  pdf.setFont('Sora', 'semibold')
  pdf.setFontSize(7.8)
  pdf.setTextColor(15, 23, 42)
  pdf.text(test.dateString || '', colSplit2 + 13, midBoxY + 6.4)

  pdf.setFont('Poppins', 'semibold')
  pdf.setFontSize(7.6)
  pdf.setTextColor(51, 65, 85)
  pdf.text('Marks:', colSplit3 + 3, midBoxY + 6.4)
  pdf.setFont('Sora', 'bold')
  pdf.setFontSize(8.2)
  pdf.setTextColor(15, 23, 42)
  pdf.text(`_______ / ${totalMarks}`, colSplit3 + 16, midBoxY + 6.4)

  y += idBoxH + 3.5

  // Optional General Instructions Box
  const instructionsText = (test.description || '').trim()
  if (instructionsText) {
    const instProfile = detectScriptProfile(instructionsText)
    const instIsRtl =
      directionMode === 'rtl'
        ? true
        : directionMode === 'ltr'
          ? false
          : instProfile.isPredominantlyRtl
    const instPrefix = instIsRtl ? 'تعليمات: ' : 'Instructions: '
    const instLayout = buildParagraphLayout(session, `${instPrefix}${instructionsText}`, {
      widthMm: contentWidth - 7,
      fontSizePt: instProfile.hasArabic ? 10 : 8.6,
      baseWeight: 'normal',
      isRtl: instIsRtl,
    })

    if (instLayout) {
      const boxHeight = instLayout.lines.length * instLayout.lineHeightMm + 4.4
      pdf.setFillColor(241, 245, 249)
      pdf.setDrawColor(203, 213, 225)
      pdf.setLineWidth(0.24)
      pdf.roundedRect(xLeft, y, contentWidth, boxHeight, 1.5, 1.5, 'FD')
      drawVectorBlock(session, instLayout, {
        xLeftMm: xLeft + 3.5,
        xRightMm: xRight - 3.5,
        topYMm: y + 2.2,
        align: instIsRtl ? 'right' : 'left',
        normalRgb: [51, 65, 85],
        boldRgb: [15, 23, 42],
      })
      y += boxHeight + 4.5
    }
  }

  // Hairline section divider before questions
  pdf.setDrawColor(15, 23, 42)
  pdf.setLineWidth(0.45)
  pdf.line(xLeft, y, xRight, y)
  y += 5

  // ==================== QUESTIONS & MARK-SCALED ANSWER LINES ====================
  const drawRuledAnswerLine = (lineY: number) => {
    pdf.setDrawColor(148, 163, 184)
    pdf.setLineWidth(0.24)
    pdf.line(xLeft + 3.5, lineY, xRight - 2, lineY)
  }

  for (let qIdx = 0; qIdx < questions.length; qIdx++) {
    const q = questions[qIdx]
    const qIsRtl = resolveQuestionIsRtl(q.prompt, directionMode, isDocumentRtl)
    const qProfile = detectScriptProfile(q.prompt)
    const qFontSizePt = qProfile.hasArabic ? 12.2 : qProfile.hasMalayalam ? 10.6 : 10.4

    const markBadgeWidthMm = 21
    const qNumWidthMm = 9.5
    const promptBoxWidthMm = contentWidth - markBadgeWidthMm - qNumWidthMm - 3

    const promptLayout = buildParagraphLayout(session, q.prompt, {
      widthMm: promptBoxWidthMm,
      fontSizePt: qFontSizePt,
      baseWeight: 'semibold',
      isRtl: qIsRtl,
      forceBold: true,
    })

    const promptHeightMm = promptLayout
      ? promptLayout.lines.length * promptLayout.lineHeightMm
      : 6

    const answerLineCount = resolveQuestionAnswerLines(q)
    const optionsList =
      q.type === 'mcq' && Array.isArray(q.options)
        ? q.options.map((o) => o.trim()).filter(Boolean)
        : []

    // Pre-measure MCQ options so pagination keeps stem + options together cleanly
    let mcqTwoCol = false
    let mcqTotalHeightMm = 0
    const mcqLayouts: Array<{
      letter: string
      layout: VectorParagraphLayout | null
      isRtl: boolean
    }> = []

    if (q.type === 'mcq' && optionsList.length > 0) {
      const halfColWidth = (contentWidth - 18) / 2 - 8
      const fullColWidth = contentWidth - 18
      // Test if every option fits cleanly in 1 line of halfColWidth
      const halfFitsAll = optionsList.every((optText) => {
        const optProfile = detectScriptProfile(optText)
        const optIsRtl =
          directionMode === 'rtl'
            ? true
            : directionMode === 'ltr'
              ? false
              : optProfile.hasArabic
                ? optProfile.isPredominantlyRtl
                : qIsRtl
        const testLayout = buildParagraphLayout(session, optText, {
          widthMm: halfColWidth,
          fontSizePt: optProfile.hasArabic ? 10.8 : 9.4,
          baseWeight: 'normal',
          isRtl: optIsRtl,
        })
        return Boolean(testLayout && testLayout.lines.length <= 1)
      })

      mcqTwoCol = halfFitsAll && optionsList.length >= 2
      const targetOptWidth = mcqTwoCol ? halfColWidth : fullColWidth

      optionsList.forEach((optText, optIdx) => {
        const optProfile = detectScriptProfile(optText)
        const optIsRtl =
          directionMode === 'rtl'
            ? true
            : directionMode === 'ltr'
              ? false
              : optProfile.hasArabic
                ? optProfile.isPredominantlyRtl
                : qIsRtl
        const letter = qIsRtl
          ? ARABIC_MCQ_LETTERS[optIdx] || String.fromCharCode(65 + optIdx)
          : String.fromCharCode(65 + optIdx)
        const optLayout = buildParagraphLayout(session, optText, {
          widthMm: targetOptWidth,
          fontSizePt: optProfile.hasArabic ? 10.8 : 9.4,
          baseWeight: 'normal',
          isRtl: optIsRtl,
        })
        mcqLayouts.push({ letter, layout: optLayout, isRtl: optIsRtl })
      })

      if (mcqTwoCol) {
        const rowCount = Math.ceil(mcqLayouts.length / 2)
        const rowH = Math.max(
          7.6,
          ...mcqLayouts.map((m) =>
            m.layout ? m.layout.lines.length * m.layout.lineHeightMm + 1.8 : 7.6,
          ),
        )
        mcqTotalHeightMm = rowCount * rowH + 3
      } else {
        mcqTotalHeightMm =
          mcqLayouts.reduce(
            (sum, m) =>
              sum + Math.max(7.2, m.layout ? m.layout.lines.length * m.layout.lineHeightMm + 1.8 : 7.2),
            0,
          ) + 3
      }
    }

    // Ensure question stem is never orphaned at page bottom
    const minRequiredHeightMm =
      q.type === 'mcq'
        ? promptHeightMm + mcqTotalHeightMm + 6
        : promptHeightMm + Math.min(2, answerLineCount) * answerLineSpacingMm + 6

    if (y + minRequiredHeightMm > maxContentY) {
      startNewPage()
    }

    // Draw Question Header Row (Number + Prompt + Mark Badge)
    const stemTopY = y
    const firstBaselineY = promptLayout
      ? stemTopY + promptLayout.baselineOffsetMm
      : stemTopY + 4.5

    // Mark badge (right edge for LTR, left edge for RTL)
    const markLabel = qIsRtl
      ? `(${toArabicNumerals(q.marks)})`
      : `[${q.marks} ${q.marks === 1 ? 'Mark' : 'Marks'}]`

    if (qIsRtl) {
      // RTL: Number on right, Prompt in middle, Mark badge on left
      const numLayout = buildParagraphLayout(session, `${toArabicNumerals(qIdx + 1)}.`, {
        widthMm: qNumWidthMm,
        fontSizePt: 12,
        baseWeight: 'bold',
        isRtl: true,
        forceBold: true,
      })
      if (numLayout && numLayout.lines[0]) {
        session.drawLine({
          line: numLayout.lines[0],
          xLeftMm: xRight - qNumWidthMm,
          xRightMm: xRight,
          baselineYMm: firstBaselineY,
          isRtl: true,
          normalRgb: [0, 119, 204],
          boldRgb: [0, 119, 204],
        })
      }

      if (promptLayout) {
        drawVectorBlock(session, promptLayout, {
          xLeftMm: xLeft + markBadgeWidthMm + 2,
          xRightMm: xRight - qNumWidthMm - 1.5,
          topYMm: stemTopY,
          align: 'right',
          normalRgb: [15, 23, 42],
          boldRgb: [15, 23, 42],
        })
      }

      const markLayout = buildParagraphLayout(session, markLabel, {
        widthMm: markBadgeWidthMm,
        fontSizePt: 10.5,
        baseWeight: 'bold',
        isRtl: true,
        forceBold: true,
      })
      if (markLayout && markLayout.lines[0]) {
        const markLine = markLayout.lines[0]
        session.drawLine({
          line: markLine,
          xLeftMm: xLeft,
          xRightMm: xLeft + markLine.widthMm,
          baselineYMm: firstBaselineY,
          isRtl: true,
          normalRgb: [71, 85, 105],
          boldRgb: [71, 85, 105],
        })
      }
    } else {
      // LTR: Number on left, Prompt in middle, Mark badge on right
      pdf.setFont('Sora', 'bold')
      pdf.setFontSize(9.5)
      pdf.setTextColor(0, 119, 204)
      pdf.text(`${qIdx + 1}.`, xLeft, firstBaselineY)

      if (promptLayout) {
        drawVectorBlock(session, promptLayout, {
          xLeftMm: xLeft + qNumWidthMm,
          xRightMm: xRight - markBadgeWidthMm - 2,
          topYMm: stemTopY,
          align: 'left',
          normalRgb: [15, 23, 42],
          boldRgb: [15, 23, 42],
        })
      }

      pdf.setFont('Sora', 'semibold')
      pdf.setFontSize(8.2)
      pdf.setTextColor(71, 85, 105)
      pdf.text(markLabel, xRight, firstBaselineY, { align: 'right' })
    }

    y += promptHeightMm + 2.2

    // Draw MCQ Options OR Mark-Scaled Ruled Answer Lines
    if (q.type === 'mcq' && mcqLayouts.length > 0) {
      if (mcqTwoCol) {
        const colW = (contentWidth - 10) / 2
        const rowH = Math.max(
          7.6,
          ...mcqLayouts.map((m) =>
            m.layout ? m.layout.lines.length * m.layout.lineHeightMm + 1.8 : 7.6,
          ),
        )
        for (let i = 0; i < mcqLayouts.length; i += 2) {
          if (y + rowH > maxContentY) {
            startNewPage()
          }
          const pair = [mcqLayouts[i], mcqLayouts[i + 1]].filter(Boolean)
          pair.forEach((item, colOffset) => {
            const colStart = qIsRtl
              ? colOffset === 0
                ? xRight - colW - 3
                : xLeft + 3
              : colOffset === 0
                ? xLeft + 6
                : xLeft + 6 + colW + 4
            const colEnd = colStart + colW
            const circleR = 1.65
            const circleCenterY = y + (item.layout ? item.layout.baselineOffsetMm - 1.1 : 3.2)

            if (qIsRtl) {
              // Tick circle on right side of option column
              pdf.setDrawColor(100, 116, 139)
              pdf.setLineWidth(0.28)
              pdf.circle(colEnd - circleR, circleCenterY, circleR, 'S')

              const letterLayout = buildParagraphLayout(session, `(${item.letter})`, {
                widthMm: 8,
                fontSizePt: 9.8,
                baseWeight: 'bold',
                isRtl: true,
                forceBold: true,
              })
              if (letterLayout && letterLayout.lines[0]) {
                session.drawLine({
                  line: letterLayout.lines[0],
                  xLeftMm: colEnd - 12,
                  xRightMm: colEnd - circleR * 2 - 1.4,
                  baselineYMm: y + (item.layout?.baselineOffsetMm ?? 4),
                  isRtl: true,
                  normalRgb: [51, 65, 85],
                  boldRgb: [51, 65, 85],
                })
              }

              if (item.layout) {
                drawVectorBlock(session, item.layout, {
                  xLeftMm: colStart,
                  xRightMm: colEnd - 12.5,
                  topYMm: y,
                  align: 'right',
                  normalRgb: [30, 41, 59],
                  boldRgb: [15, 23, 42],
                })
              }
            } else {
              // Tick circle on left side of option column
              pdf.setDrawColor(100, 116, 139)
              pdf.setLineWidth(0.28)
              pdf.circle(colStart + circleR, circleCenterY, circleR, 'S')

              pdf.setFont('Sora', 'semibold')
              pdf.setFontSize(8.2)
              pdf.setTextColor(51, 65, 85)
              pdf.text(
                `${item.letter})`,
                colStart + circleR * 2 + 1.6,
                y + (item.layout?.baselineOffsetMm ?? 4),
              )

              if (item.layout) {
                drawVectorBlock(session, item.layout, {
                  xLeftMm: colStart + 10.5,
                  xRightMm: colEnd,
                  topYMm: y,
                  align: 'left',
                  normalRgb: [30, 41, 59],
                  boldRgb: [15, 23, 42],
                })
              }
            }
          })
          y += rowH
        }
      } else {
        for (const item of mcqLayouts) {
          const itemH = Math.max(
            7.2,
            item.layout ? item.layout.lines.length * item.layout.lineHeightMm + 1.8 : 7.2,
          )
          if (y + itemH > maxContentY) {
            startNewPage()
          }
          const circleR = 1.65
          const circleCenterY = y + (item.layout ? item.layout.baselineOffsetMm - 1.1 : 3.2)

          if (qIsRtl) {
            pdf.setDrawColor(100, 116, 139)
            pdf.setLineWidth(0.28)
            pdf.circle(xRight - 5 - circleR, circleCenterY, circleR, 'S')

            const letterLayout = buildParagraphLayout(session, `(${item.letter})`, {
              widthMm: 8,
              fontSizePt: 9.8,
              baseWeight: 'bold',
              isRtl: true,
              forceBold: true,
            })
            if (letterLayout && letterLayout.lines[0]) {
              session.drawLine({
                line: letterLayout.lines[0],
                xLeftMm: xRight - 17,
                xRightMm: xRight - 5 - circleR * 2 - 1.4,
                baselineYMm: y + (item.layout?.baselineOffsetMm ?? 4),
                isRtl: true,
                normalRgb: [51, 65, 85],
                boldRgb: [51, 65, 85],
              })
            }

            if (item.layout) {
              drawVectorBlock(session, item.layout, {
                xLeftMm: xLeft + 4,
                xRightMm: xRight - 18,
                topYMm: y,
                align: 'right',
                normalRgb: [30, 41, 59],
                boldRgb: [15, 23, 42],
              })
            }
          } else {
            pdf.setDrawColor(100, 116, 139)
            pdf.setLineWidth(0.28)
            pdf.circle(xLeft + 8 + circleR, circleCenterY, circleR, 'S')

            pdf.setFont('Sora', 'semibold')
            pdf.setFontSize(8.2)
            pdf.setTextColor(51, 65, 85)
            pdf.text(
              `${item.letter})`,
              xLeft + 8 + circleR * 2 + 1.6,
              y + (item.layout?.baselineOffsetMm ?? 4),
            )

            if (item.layout) {
              drawVectorBlock(session, item.layout, {
                xLeftMm: xLeft + 18.5,
                xRightMm: xRight - 2,
                topYMm: y,
                align: 'left',
                normalRgb: [30, 41, 59],
                boldRgb: [15, 23, 42],
              })
            }
          }
          y += itemH
        }
      }
      y += 4.5
    } else {
      // Written question: draw mark-scaled ruled handwriting lines
      for (let lineIdx = 0; lineIdx < answerLineCount; lineIdx++) {
        const nextLineY = y + answerLineSpacingMm
        if (nextLineY > maxContentY) {
          startNewPage()
        }
        y += answerLineSpacingMm
        drawRuledAnswerLine(y)
      }
      y += 5.5
    }
  }

  // Final Page Signature Strip (if enough room above footer)
  if (y + 12 > footerLineY - 2) {
    startNewPage()
  }
  const sigY = Math.max(y + 4, footerLineY - 9.5)
  pdf.setFont('Poppins', 'semibold')
  pdf.setFontSize(7.6)
  pdf.setTextColor(71, 85, 105)
  pdf.text(`Prepared by: ${test.actorName || 'Subject Usthad'}`, xLeft, sigY)
  pdf.text('Examiner Signature: _______________________', xRight, sigY, { align: 'right' })

  // ==================== RUNNING FOOTER ON ALL PAGES ====================
  const totalPages = pdf.getNumberOfPages()
  for (let p = 1; p <= totalPages; p++) {
    pdf.setPage(p)
    pdf.setDrawColor(203, 213, 225)
    pdf.setLineWidth(0.26)
    pdf.line(xLeft, footerLineY, xRight, footerLineY)

    pdf.setFont('ElMessiri', 'bold')
    pdf.setFontSize(7.2)
    pdf.setTextColor(51, 65, 85)
    pdf.text('ICS ACADEMY MANHAPPATTA', xLeft, footerLineY + 4.4)

    pdf.setFont('Poppins', 'normal')
    pdf.setFontSize(6.8)
    pdf.setTextColor(100, 116, 139)
    pdf.text(
      `  •  Class ${test.className}  •  Official Question Paper`,
      xLeft + 36.5,
      footerLineY + 4.4,
    )

    pdf.setFont('Sora', 'semibold')
    pdf.setFontSize(7.2)
    pdf.setTextColor(71, 85, 105)
    pdf.text(`Page ${p} of ${totalPages}`, xRight, footerLineY + 4.4, { align: 'right' })
  }

  const safeTitle = (test.title || 'Unit_Test')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 42)
  const safeClass = (test.className || 'Class').replace(/\s+/g, '_')
  const fileName = `ICS_Question_Paper_${safeClass}_${safeTitle || 'UnitTest'}.pdf`
  const blob = pdf.output('blob')

  if (mode === 'print') {
    await printPdfBlobOnDevice(blob, fileName)
  } else {
    await downloadBlobOnDevice(blob, fileName, 'application/pdf')
  }
}
