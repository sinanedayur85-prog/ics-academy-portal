import fs from 'fs'
import path from 'path'
import { jsPDF } from 'jspdf'
import {
  ensureHarfBuzzVectorFonts,
  HarfBuzzVectorPdfSession,
  layoutHarfBuzzVectorParagraph,
  type HbFontKey,
  type VectorInlineRun,
} from '../lib/harfbuzz-vector-pdf'

const PAGE_W = 210
const PAGE_H = 297
const MARGIN_X = 16
const CONTENT_W = PAGE_W - MARGIN_X * 2
const FOOTER_SAFE_Y = PAGE_H - 18

type RGB = [number, number, number]

const COLOR = {
  navy: [11, 25, 44] as RGB,
  emerald: [5, 122, 85] as RGB,
  emeraldLight: [236, 253, 245] as RGB,
  emeraldBorder: [167, 243, 208] as RGB,
  blue: [0, 119, 204] as RGB,
  blueLight: [239, 246, 255] as RGB,
  blueBorder: [191, 219, 254] as RGB,
  amber: [180, 83, 9] as RGB,
  amberLight: [255, 251, 235] as RGB,
  amberBorder: [253, 230, 138] as RGB,
  rose: [185, 28, 28] as RGB,
  roseLight: [254, 242, 242] as RGB,
  roseBorder: [254, 202, 202] as RGB,
  slate900: [15, 23, 42] as RGB,
  slate700: [51, 65, 85] as RGB,
  slate500: [100, 116, 139] as RGB,
  slate200: [226, 232, 240] as RGB,
  slate50: [248, 250, 252] as RGB,
  white: [255, 255, 255] as RGB,
}

function readBuffer(filePath: string): ArrayBuffer {
  const buf = fs.readFileSync(filePath)
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)
}

function parseBoldRuns(text: string): VectorInlineRun[] {
  const parts = text.split(/(\*\*[^*]+\*\*)/g)
  const runs: VectorInlineRun[] = []
  for (const part of parts) {
    if (!part) continue
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      runs.push({ text: part.slice(2, -2), bold: true, italic: false })
    } else {
      runs.push({ text: part, bold: false, italic: false })
    }
  }
  return runs.length > 0 ? runs : [{ text, bold: false, italic: false }]
}

function hasArabicScript(s: string): boolean {
  return /[\u0600-\u06FF]/.test(s)
}

function hasMalayalamScript(s: string): boolean {
  return /[\u0D00-\u0D7F\u20B9]/.test(s)
}

class MalayalamReportBuilder {
  readonly pdf: jsPDF
  readonly session: HarfBuzzVectorPdfSession
  readonly hb: Awaited<ReturnType<typeof ensureHarfBuzzVectorFonts>>
  y = 18
  pageNum = 1

  constructor(
    pdf: jsPDF,
    hb: Awaited<ReturnType<typeof ensureHarfBuzzVectorFonts>>,
  ) {
    this.pdf = pdf
    this.hb = hb
    this.session = new HarfBuzzVectorPdfSession(pdf, hb)
  }

  private drawPageHeaderStrip() {
    this.pdf.setFillColor(...COLOR.navy)
    this.pdf.rect(0, 0, PAGE_W, 11, 'F')
    this.pdf.setFillColor(...COLOR.emerald)
    this.pdf.rect(0, 11, PAGE_W, 1.1, 'F')

    this.drawSingleLine(
      'ICS Academy Manhappatta  •  സ്റ്റോറേജ്, GB, .com / .in ഡൊമെയ്ൻ, ഇമെയിൽ മാറ്റം & ആശങ്കകൾ',
      MARGIN_X,
      7.4,
      CONTENT_W * 0.84,
      7.6,
      'bold',
      COLOR.white,
    )
    this.drawSingleLine(
      `പേജ് ${this.pageNum}`,
      PAGE_W - MARGIN_X - 22,
      7.4,
      22,
      7.8,
      'semibold',
      [167, 243, 208],
      'right',
    )
  }

  addNewPage() {
    this.pdf.addPage()
    this.pageNum++
    this.drawPageHeaderStrip()
    this.y = 20
  }

  ensureSpace(neededMm: number) {
    if (this.y + neededMm > FOOTER_SAFE_Y) {
      this.addNewPage()
    }
  }

  measureTextBlock(
    text: string,
    widthMm: number,
    fontSizePt: number,
    baseWeight: 'normal' | 'semibold' | 'bold' = 'normal',
  ) {
    const runs = parseBoldRuns(text)
    const layout = layoutHarfBuzzVectorParagraph({
      hb: this.hb,
      runs,
      widthMm,
      fontSizePt,
      baseWeight,
      isRtl: false,
      isArabic: hasArabicScript(text),
      isUrdu: false,
      hasMalayalam: hasMalayalamScript(text),
    })
    const heightMm = layout ? layout.lines.length * layout.lineHeightMm : 0
    return { layout, heightMm }
  }

  drawSingleLine(
    text: string,
    xMm: number,
    baselineYMm: number,
    widthMm: number,
    fontSizePt: number,
    baseWeight: 'normal' | 'semibold' | 'bold',
    rgb: RGB,
    align: 'left' | 'right' | 'center' = 'left',
  ) {
    const { layout } = this.measureTextBlock(text, widthMm + 4, fontSizePt, baseWeight)
    if (!layout || layout.lines.length === 0) return
    const line = layout.lines[0]
    let xLeft = xMm
    if (align === 'right') {
      xLeft = xMm + widthMm - line.widthMm
    } else if (align === 'center') {
      xLeft = xMm + (widthMm - line.widthMm) / 2
    }
    this.session.drawLine({
      line,
      xLeftMm: xLeft,
      xRightMm: xLeft + line.widthMm,
      baselineYMm,
      isRtl: false,
      normalRgb: rgb,
      boldRgb: rgb,
    })
  }

  drawParagraph(
    text: string,
    xMm: number,
    yTopMm: number,
    widthMm: number,
    fontSizePt: number,
    options?: {
      baseWeight?: 'normal' | 'semibold' | 'bold'
      normalRgb?: RGB
      boldRgb?: RGB
      allowPageBreak?: boolean
    },
  ): number {
    const baseWeight = options?.baseWeight ?? 'normal'
    const normalRgb = options?.normalRgb ?? COLOR.slate700
    const boldRgb = options?.boldRgb ?? COLOR.slate900
    const { layout } = this.measureTextBlock(text, widthMm, fontSizePt, baseWeight)
    if (!layout) return yTopMm

    let curY = yTopMm
    for (let i = 0; i < layout.lines.length; i++) {
      if (options?.allowPageBreak && curY + layout.lineHeightMm > FOOTER_SAFE_Y) {
        this.addNewPage()
        curY = this.y
      }
      const line = layout.lines[i]
      this.session.drawLine({
        line,
        xLeftMm: xMm,
        xRightMm: xMm + widthMm,
        baselineYMm: curY + layout.baselineOffsetMm,
        isRtl: false,
        normalRgb,
        boldRgb,
      })
      curY += layout.lineHeightMm
    }
    return curY
  }

  drawSectionTitle(numberLabel: string, malayalamTitle: string, malayalamSub: string) {
    this.ensureSpace(22)
    this.y += 2.2

    this.pdf.setFillColor(...COLOR.emerald)
    this.pdf.roundedRect(MARGIN_X, this.y, 10, 7.5, 2, 2, 'F')
    this.drawSingleLine(numberLabel, MARGIN_X, this.y + 5.2, 10, 8.5, 'bold', COLOR.white, 'center')

    const titleEndY = this.drawParagraph(
      malayalamTitle,
      MARGIN_X + 13,
      this.y - 0.5,
      CONTENT_W - 13,
      11.3,
      { baseWeight: 'bold', normalRgb: COLOR.navy, boldRgb: COLOR.navy },
    )

    const subEndY = this.drawParagraph(
      malayalamSub,
      MARGIN_X + 13,
      titleEndY + 0.3,
      CONTENT_W - 13,
      8.0,
      { baseWeight: 'semibold', normalRgb: COLOR.emerald, boldRgb: COLOR.emerald },
    )

    this.y = Math.max(titleEndY, subEndY) + 1.4
    this.pdf.setDrawColor(...COLOR.emeraldBorder)
    this.pdf.setLineWidth(0.45)
    this.pdf.line(MARGIN_X, this.y, PAGE_W - MARGIN_X, this.y)
    this.y += 3.2
  }

  drawCalloutCard(params: {
    title: string
    body: string[]
    accentRgb: RGB
    bgRgb: RGB
    borderRgb: RGB
    tag?: string
  }) {
    const padX = 5
    const padTop = 3.5
    const padBot = 3.5
    const innerW = CONTENT_W - padX * 2 - 2
    const tagW = params.tag ? 29 : 0

    const titleMeasure = this.measureTextBlock(params.title, innerW - (tagW ? tagW + 3 : 0), 9.4, 'bold')
    let totalBodyH = 0
    for (const b of params.body) {
      const m = this.measureTextBlock(b, innerW - 4, 8.5, 'normal')
      totalBodyH += m.heightMm + 1.35
    }

    const cardH = padTop + titleMeasure.heightMm + 1.7 + totalBodyH + padBot - 1.0
    this.ensureSpace(cardH + 2.2)

    this.pdf.setFillColor(...params.bgRgb)
    this.pdf.setDrawColor(...params.borderRgb)
    this.pdf.setLineWidth(0.35)
    this.pdf.roundedRect(MARGIN_X, this.y, CONTENT_W, cardH, 3, 3, 'FD')

    this.pdf.setFillColor(...params.accentRgb)
    this.pdf.roundedRect(MARGIN_X, this.y, 2.2, cardH, 1.1, 1.1, 'F')

    if (params.tag) {
      this.pdf.setFillColor(...params.accentRgb)
      this.pdf.roundedRect(MARGIN_X + CONTENT_W - tagW - 4, this.y + 3.0, tagW, 5.4, 1.6, 1.6, 'F')
      this.drawSingleLine(
        params.tag,
        MARGIN_X + CONTENT_W - tagW - 4,
        this.y + 6.7,
        tagW,
        6.7,
        'bold',
        COLOR.white,
        'center',
      )
    }

    let curY = this.y + padTop
    curY = this.drawParagraph(
      params.title,
      MARGIN_X + padX + 1.5,
      curY,
      innerW - (tagW ? tagW + 3 : 0),
      9.4,
      { baseWeight: 'bold', normalRgb: COLOR.navy, boldRgb: COLOR.navy },
    )
    curY += 1.3

    for (let i = 0; i < params.body.length; i++) {
      this.pdf.setFillColor(...params.accentRgb)
      this.pdf.circle(MARGIN_X + padX + 2.6, curY + 2.35, 0.72, 'F')
      curY = this.drawParagraph(
        params.body[i],
        MARGIN_X + padX + 5.2,
        curY,
        innerW - 4,
        8.5,
        { baseWeight: 'normal', normalRgb: COLOR.slate700, boldRgb: COLOR.slate900 },
      )
      curY += 1.3
    }

    this.y += cardH + 2.4
  }

  drawTable(headers: string[], rows: string[][], colWidths: number[]) {
    const headerH = 8.4
    this.ensureSpace(headerH + 14)

    this.pdf.setFillColor(...COLOR.navy)
    this.pdf.roundedRect(MARGIN_X, this.y, CONTENT_W, headerH, 2, 2, 'F')
    let cx = MARGIN_X
    for (let c = 0; c < headers.length; c++) {
      this.drawSingleLine(headers[c], cx + 2.5, this.y + 5.6, colWidths[c] - 4.6, 7.8, 'bold', COLOR.white)
      cx += colWidths[c]
    }
    this.y += headerH

    for (let r = 0; r < rows.length; r++) {
      const row = rows[r]
      let maxH = 0
      for (let c = 0; c < row.length; c++) {
        const m = this.measureTextBlock(row[c], colWidths[c] - 4.8, 8.0, c === 0 ? 'bold' : 'normal')
        if (m.heightMm > maxH) maxH = m.heightMm
      }
      const rowH = Math.max(8.0, maxH + 3.4)
      this.ensureSpace(rowH + 1)

      this.pdf.setFillColor(...(r % 2 === 0 ? COLOR.white : COLOR.slate50))
      this.pdf.setDrawColor(...COLOR.slate200)
      this.pdf.setLineWidth(0.25)
      this.pdf.rect(MARGIN_X, this.y, CONTENT_W, rowH, 'FD')

      let rx = MARGIN_X
      for (let c = 0; c < row.length; c++) {
        this.drawParagraph(row[c], rx + 2.5, this.y + 1.7, colWidths[c] - 4.6, 8.0, {
          baseWeight: c === 0 ? 'bold' : 'normal',
          normalRgb: c === 0 ? COLOR.navy : COLOR.slate700,
          boldRgb: COLOR.slate900,
        })
        rx += colWidths[c]
      }
      this.y += rowH
    }
    this.y += 3.0
  }

  stampAllPageFooters() {
    const total = this.pdf.getNumberOfPages()
    for (let p = 1; p <= total; p++) {
      this.pdf.setPage(p)
      this.pdf.setDrawColor(...COLOR.slate200)
      this.pdf.setLineWidth(0.3)
      this.pdf.line(MARGIN_X, PAGE_H - 12.5, PAGE_W - MARGIN_X, PAGE_H - 12.5)
      this.drawSingleLine(
        'ICS Academy Manhappatta  •  മാനേജ്മെന്റ് റിപ്പോർട്ട് (Firebase, .com / .in ഡൊമെയ്ൻ & ഇമെയിൽ മാറ്റം)',
        MARGIN_X,
        PAGE_H - 7.8,
        CONTENT_W * 0.86,
        7.1,
        'normal',
        COLOR.slate500,
      )
      this.drawSingleLine(
        `${p} / ${total}`,
        PAGE_W - MARGIN_X - 20,
        PAGE_H - 7.8,
        20,
        7.5,
        'bold',
        COLOR.navy,
        'right',
      )
    }
  }
}

async function generateManagerBriefingPdf() {
  const root = process.cwd()
  const fontBuffers: Partial<Record<HbFontKey, ArrayBuffer>> = {
    malayalamRegular: readBuffer(path.join(root, 'public/fonts/NotoSerifMalayalam-Regular.ttf')),
    malayalamBold: readBuffer(path.join(root, 'public/fonts/NotoSerifMalayalam-Bold.ttf')),
    arabicRegular: readBuffer(path.join(root, 'public/fonts/UthmanTN1-Regular.ttf')),
    arabicBold: readBuffer(path.join(root, 'public/fonts/UthmanTN1-Bold.ttf')),
    latinRegular: readBuffer(path.join(root, 'public/fonts/Sora-Regular.ttf')),
    latinSemiBold: readBuffer(path.join(root, 'public/fonts/Sora-SemiBold.ttf')),
    latinBold: readBuffer(path.join(root, 'public/fonts/Sora-Bold.ttf')),
    soraRegular: readBuffer(path.join(root, 'public/fonts/Sora-Regular.ttf')),
    soraSemiBold: readBuffer(path.join(root, 'public/fonts/Sora-SemiBold.ttf')),
    soraBold: readBuffer(path.join(root, 'public/fonts/Sora-Bold.ttf')),
  }

  const hb = await ensureHarfBuzzVectorFonts({
    loadArabic: true,
    loadMalayalam: true,
    loadLatin: true,
    loadUrdu: false,
    buffers: fontBuffers,
  })

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  })

  const doc = new MalayalamReportBuilder(pdf, hb)

  // =========================================================================
  // PAGE 1: COVER HEADER
  // =========================================================================
  pdf.setFillColor(...COLOR.navy)
  pdf.rect(0, 0, PAGE_W, 56, 'F')
  pdf.setFillColor(...COLOR.emerald)
  pdf.rect(0, 56, PAGE_W, 2.2, 'F')

  try {
    const logoPath = path.join(root, 'public/icons/icon-512.png')
    const logoBase64 = `data:image/png;base64,${fs.readFileSync(logoPath).toString('base64')}`
    pdf.setFillColor(255, 255, 255)
    pdf.roundedRect(MARGIN_X, 11, 22, 22, 5, 5, 'F')
    pdf.addImage(logoBase64, 'PNG', MARGIN_X + 2, 13, 18, 18)
  } catch {
    // Logo optional
  }

  doc.drawSingleLine(
    'ICS ACADEMY MANHAPPATTA  •  മാനേജർക്കുള്ള സാങ്കേതിക റിപ്പോർട്ട്',
    MARGIN_X + 27,
    17,
    CONTENT_W - 27,
    8.2,
    'bold',
    [110, 231, 183],
  )
  doc.drawParagraph(
    'Firebase സ്റ്റോറേജ്, .com / .in ഡൊമെയ്ൻ, ഇമെയിൽ മാറ്റം, ഹാക്കിംഗ് സുരക്ഷ & ഭാവി ആശങ്കകൾ',
    MARGIN_X + 27,
    20,
    CONTENT_W - 27,
    12.3,
    { baseWeight: 'bold', normalRgb: COLOR.white, boldRgb: COLOR.white },
  )

  pdf.setFillColor(18, 38, 63)
  pdf.roundedRect(MARGIN_X, 43, CONTENT_W, 9.5, 2, 2, 'F')
  doc.drawSingleLine(
    'മാനേജർ (Usthad Naeem Saqafi) & അസി. മാനേജർ (Usthad Alavudheen Ahsani)   |   സ്റ്റോറേജ്, ഡൊമെയ്ൻ, സൈബർ സുരക്ഷ',
    MARGIN_X + 3.5,
    49.1,
    CONTENT_W - 7,
    7.2,
    'semibold',
    [226, 232, 240],
  )

  doc.y = 63

  // 4 Key KPI Cards
  const kpis = [
    { value: '1 GB + 1 GB', sub: 'Firebase DB സൗജന്യം' },
    { value: '5 GB സൗജന്യം', sub: 'Cloud Storage (Blaze)' },
    { value: '100 GB / മാസം', sub: 'Vercel ബാൻഡ്‌വിഡ്ത്' },
    { value: '₹600 – ₹1,200', sub: '.in / .com വാർഷിക നിരക്ക്' },
  ]
  const cardGap = 3
  const kpiW = (CONTENT_W - cardGap * 3) / 4
  for (let i = 0; i < kpis.length; i++) {
    const kx = MARGIN_X + i * (kpiW + cardGap)
    pdf.setFillColor(...COLOR.slate50)
    pdf.setDrawColor(...COLOR.slate200)
    pdf.setLineWidth(0.35)
    pdf.roundedRect(kx, doc.y, kpiW, 18.5, 2.5, 2.5, 'FD')
    pdf.setFillColor(...COLOR.emerald)
    pdf.rect(kx + 3, doc.y, kpiW - 6, 1.2, 'F')
    doc.drawSingleLine(kpis[i].value, kx + 1.5, doc.y + 8.6, kpiW - 3, 9.0, 'bold', COLOR.navy, 'center')
    doc.drawSingleLine(kpis[i].sub, kx + 1.5, doc.y + 14.5, kpiW - 3, 6.6, 'normal', COLOR.slate500, 'center')
  }
  doc.y += 23

  // =========================================================================
  // SECTION 01: FIREBASE STORAGE DEEP DIVE & ALL GB LIMITS
  // =========================================================================
  doc.drawSectionTitle(
    '01',
    'Firebase സ്റ്റോറേജും ആപ്പിന്റെ GB സംവിധാനവും (വിശദവിവരം)',
    'Google Firebase-ലെ 3 തരം സ്റ്റോറേജുകൾ, ഫോൺ ലോക്കൽ സ്റ്റോറേജ്, കൃത്യമായ GB & ചെലവ് കണക്കുകൾ',
  )

  doc.y = doc.drawParagraph(
    'Google Firebase-ൽ ഡാറ്റ സൂക്ഷിക്കാൻ **3 വ്യത്യസ്ത സ്റ്റോറേജ് വിഭാഗങ്ങൾ** ആണുള്ളത്. നമ്മുടെ ആപ്പിൽ ഇവ മൂന്നും എങ്ങനെ പ്രവർത്തിക്കുന്നു, എത്ര GB സൗജന്യമായി ലഭിക്കും, പരിധി കഴിഞ്ഞാൽ എത്ര രൂപയാകും എന്നിവ താഴെ വ്യക്തമായി നൽകുന്നു:',
    MARGIN_X,
    doc.y,
    CONTENT_W,
    8.9,
    { allowPageBreak: true },
  )
  doc.y += 2.6

  doc.drawTable(
    ['സ്റ്റോറേജ് വിഭാഗം', 'സൗജന്യ പരിധി (GB)', 'പ്രവർത്തന രീതിയും യഥാർത്ഥ ഉപയോഗവും'],
    [
      [
        '1. Firebase Firestore\n(പ്രധാന ടെക്സ്റ്റ്\nഡാറ്റാബേസ്)',
        '• 1 GB ആകെ സ്റ്റോറേജ്\n• 50,000 Reads / ദിവസം\n• 20,000 Writes / ദിവസം\n• 10 GB / മാസം ട്രാഫിക്',
        'വിദ്യാർത്ഥികളുടെയും ഉസ്താദുമാരുടെയും ഹാജർ രേഖകൾ, ലീവ് രജിസ്റ്റർ, സിലബസ്, നോട്ടീസുകൾ, അഡ്മിൻ ക്രമീകരണങ്ങൾ എന്നിവ സൂക്ഷിക്കുന്നു. ഇവയെല്ലാം ചെറിയ ടെക്സ്റ്റ് രേഖകൾ ആയതിനാൽ ഒരു വർഷം മുഴുവൻ ഉപയോഗിച്ചാലും **20 MB – 50 MB** (1 GB-യുടെ 5%-ൽ താഴെ) മാത്രമേ നിറയൂ.',
      ],
      [
        '2. Firebase Realtime\nDatabase\n(തത്സമയ സിങ്ക് & ചാറ്റ്)',
        '• 1 GB ആകെ സ്റ്റോറേജ്\n• 10 GB / മാസം ഡൗൺലോഡ്\n• ഒരേസമയം 100 കണക്ഷൻ',
        'തത്സമയ ഹാജർ/ലീവ് സിങ്ക്, മെസ്സഞ്ചർ സന്ദേശങ്ങൾ, പുഷ് നോട്ടിഫിക്കേഷൻ എന്നിവ പ്രവർത്തിക്കുന്നു. ചാറ്റ് ഫോട്ടോകൾ ക്ലൗഡിൽ കുന്നുകൂടാതിരിക്കാൻ **7 ദിവസത്തിന് ശേഷം മീഡിയ ഓട്ടോമാറ്റിക്കായി ക്ലൗഡിൽ നിന്ന് നീക്കം ചെയ്യുന്ന** സംവിധാനം ഇതിലുണ്ട്.',
      ],
      [
        '3. Firebase Cloud\nStorage (ഫോട്ടോ &\nഫയൽ ബക്കറ്റ്)',
        '• Blaze പ്ലാനിൽ:\n  5 GB സ്റ്റോറേജ് സൗജന്യം\n• 1 GB / ദിവസം (~30 GB\n  / മാസം) ഡൗൺലോഡ് സൗജന്യം',
        'വലിയ ഫോട്ടോകൾ, PDF കിതാബുകൾ, ഫയലുകൾ എന്നിവ വർഷങ്ങളോളം ക്ലൗഡിൽ സൂക്ഷിക്കാനുള്ള Google സംവിധാനം. Google-ന്റെ പുതിയ നയം അനുസരിച്ച് ഇത് ഓൺ ആക്കാൻ Blaze (കാർഡ് ലിങ്ക്) വേണം; എന്നാൽ **5 GB വരെ ₹0** ആണ്. അതിന് മുകളിൽ ഓരോ അധിക 1 GB-യ്ക്കും മാസം വെറും **~₹2.20** ($0.026) മാത്രമാണ് സ്റ്റോറേജ് നിരക്ക്!',
      ],
      [
        '4. ഫോൺ ലോക്കൽ\nസ്റ്റോറേജ്\n(WhatsApp രീതി)',
        'ഓരോരുത്തരുടെയും\nഫോണിലെ സ്വന്തം GB',
        'നിലവിൽ മെസ്സഞ്ചറിലെ ഫോട്ടോകളും ചാറ്റുകളും ഓരോ ഉപയോക്താവിന്റെയും ഫോണിൽ (IndexedDB) നേരിട്ട് സേവ് ചെയ്യുന്നതിനാൽ, പണമടച്ചുള്ള Cloud Storage ബക്കറ്റ് കൂടാതെ തന്നെ ആപ്പ് **₹0-ൽ** സുഗമമായി പ്രവർത്തിക്കുന്നു.',
      ],
      [
        '5. Vercel & GitHub\n(ആപ്പ് & APK ഫയൽ)',
        '• Vercel: 100 GB / മാസം\n• GitHub: APK ഹോസ്റ്റിംഗ്\n  പൂർണ്ണമായും സൗജന്യം',
        'ആപ്പിന്റെ വെബ് ഫയലുകളും API സെർവറും Vercel-ലും (നമ്മുടെ ഉപയോഗം ~5–15 GB/മാസം), Android APK ഫയലുകൾ GitHub Releases-ലും സൗജന്യമായി പ്രവർത്തിക്കുന്നു.',
      ],
    ],
    [35, 42, CONTENT_W - 77],
  )

  doc.drawCalloutCard({
    title: 'Firebase Storage — മാനേജർ അറിഞ്ഞിരിക്കേണ്ട 3 നിർണ്ണായക വസ്തുതകൾ',
    tag: 'പ്രധാന വിവരം',
    accentRgb: COLOR.emerald,
    bgRgb: COLOR.emeraldLight,
    borderRgb: COLOR.emeraldBorder,
    body: [
      '**സ്റ്റോറേജ് (GB) നിറയുകയല്ല, പ്രതിമാസ ഡൗൺലോഡ് (Bandwidth) ആണ് പ്രധാനം:** 181 വിദ്യാർത്ഥികളും 11 ഉസ്താദുമാരും 5 വർഷം അറ്റൻഡൻസും ലീവും രേഖപ്പെടുത്തിയാലും ആകെ ടെക്സ്റ്റ് ഡാറ്റ **250 MB** പോലും ആകില്ല. എന്നാൽ എല്ലാവരും ഒരുമിച്ച് വലിയ ഫോട്ടോകൾ ചാറ്റിൽ അയച്ചാൽ Realtime DB-യിലെ **10 GB / മാസം ഡൗൺലോഡ്** പരിധി വേഗത്തിൽ എത്താം.',
      '**Blaze പ്ലാനിലേക്ക് മാറിയാൽ ചെലവ് എത്ര വരും?** സൗജന്യ (Spark) പ്ലാനിലെ 10 GB പരിധി കടന്നാൽ മാത്രമേ Blaze (Pay-as-you-go) ആവശ്യമുള്ളൂ. Blaze-ൽ ആദ്യത്തെ സൗജന്യ പരിധി കഴിഞ്ഞ് അധികം ഉപയോഗിക്കുന്നതിന് മാത്രമേ പണം നൽകേണ്ടൂ — 200 ഉപയോക്താക്കളുള്ള ക്യാമ്പസിന് സാധാരണ **₹500 – ₹1,500 / മാസം** മാത്രമേ ബിൽ വരൂ.',
      '**അപ്രതീക്ഷിത ബിൽ എങ്ങനെ തടയാം?** Google Cloud Billing-ൽ **₹1,000 അല്ലെങ്കിൽ ₹1,500 Budget Alert** സെറ്റ് ചെയ്താൽ, പരിധി അടുക്കുമ്പോൾ തന്നെ മാനേജരുടെ ഇമെയിലിലേക്ക് മുന്നറിയിപ്പ് വരും.',
    ],
  })

  // =========================================================================
  // SECTION 02: .COM vs .IN vs .ORG DOMAIN COMPARISON
  // =========================================================================
  doc.drawSectionTitle(
    '02',
    'ഡൊമെയ്ൻ വാങ്ങൽ: .com ആണോ .in ആണോ നല്ലത്?',
    '.com, .in, .org എന്നിവയുടെ കൃത്യമായ താരതമ്യം, വാർഷിക നിരക്കുകൾ & ശുപാർശ',
  )

  doc.y = doc.drawParagraph(
    'നിലവിൽ ആപ്പ് സൗജന്യമായ **vercel.app** വിലാസത്തിലാണ് ഓടുന്നത്. സ്ഥാപനത്തിന്റെ പേരിൽ സ്വന്തമായി ഒരു ഔദ്യോഗിക വിലാസം വാങ്ങാൻ തീരുമാനിക്കുമ്പോൾ ഏറ്റവും പ്രധാന ചോദ്യമാണ് **".com വാങ്ങണോ അതോ .in വാങ്ങണോ?"** എന്നത്. മൂന്ന് ഓപ്ഷനുകളുടെയും വ്യക്തമായ താരതമ്യം താഴെ നൽകുന്നു:',
    MARGIN_X,
    doc.y,
    CONTENT_W,
    8.9,
    { allowPageBreak: true },
  )
  doc.y += 2.6

  doc.drawTable(
    ['ഡൊമെയ്ൻ', 'വാർഷിക നിരക്ക് (₹)', 'ഗുണങ്ങൾ (Pros)', 'പരിമിതികൾ / ശ്രദ്ധിക്കേണ്ടവ'],
    [
      [
        '.com\n(ഉദാ:\nicsacademy.com)',
        'ആദ്യ വർഷം:\n~₹950 – ₹1,150\nപുതുക്കൽ:\n~₹1,050 – ₹1,300',
        '• ലോകമെമ്പാടും ഏറ്റവും പരിചിതം.\n• രക്ഷിതാക്കളും പ്രവാസികളും അഡ്രസ്സ് അടിക്കുമ്പോൾ ആദ്യം ഓർക്കുന്നത് **.com** ആണ്.\n• ആഗോളതലത്തിൽ മികച്ച ബ്രാൻഡ് മൂല്യം.',
        '• .in-നേക്കാൾ വർഷത്തിൽ ~₹250–₹350 മാത്രം കൂടുതൽ.\n• വളരെ ചെറിയ പേരുകൾ ഇതിനകം മറ്റുള്ളവർ എടുത്തിരിക്കാം.',
      ],
      [
        '.in\n(ഉദാ:\nicsacademy.in)',
        'ആദ്യ വർഷം:\n~₹550 – ₹750\nപുതുക്കൽ:\n~₹750 – ₹950',
        '• ഏറ്റവും ചെലവ് കുറഞ്ഞത്.\n• ഇന്ത്യയിലെ സ്ഥാപനമാണെന്ന് പെട്ടെന്ന് തിരിച്ചറിയാം.\n• ഇഷ്ടമുള്ള പേര് കിട്ടാൻ എളുപ്പം.',
        '• പലരും അബദ്ധത്തിൽ .in-ന് പകരം **.com** എന്ന് ടൈപ്പ് ചെയ്യാൻ സാധ്യതയുണ്ട്.\n• പ്രവാസികൾക്ക് .com ആണ് കൂടുതൽ പരിചയം.',
      ],
      [
        '.org\n(ഉദാ:\nicsacademy.org)',
        'ആദ്യ വർഷം:\n~₹950 – ₹1,200\nപുതുക്കൽ:\n~₹1,100 – ₹1,350',
        '• വിദ്യാഭ്യാസ/സന്നദ്ധ സ്ഥാപനങ്ങൾക്കും അക്കാദമികൾക്കും ഏറ്റവും ഔദ്യോഗികമായ ഇമേജ് നൽകുന്നു.',
        '• സാധാരണക്കാർക്ക് .com പോലെ മനസ്സിൽ പെട്ടെന്ന് പതിയാത്ത അവസരങ്ങൾ ഉണ്ടാകാം.',
      ],
    ],
    [33, 32, 60, CONTENT_W - 125],
  )

  doc.drawCalloutCard({
    title: 'വ്യക്തമായ ശുപാർശ: നമ്മുടെ സ്ഥാപനത്തിന് ഏതാണ് ഏറ്റവും നല്ലത്?',
    tag: 'ശുപാർശ: .COM',
    accentRgb: COLOR.blue,
    bgRgb: COLOR.blueLight,
    borderRgb: COLOR.blueBorder,
    body: [
      '**ഒന്നാം തിരഞ്ഞെടുപ്പ് — .com:** ഗൾഫ് പ്രവാസികളായ രക്ഷിതാക്കളും പൂർവ്വവിദ്യാർത്ഥികളും പൊതുജനങ്ങളും ഉപയോഗിക്കുന്ന സ്ഥാപനമായതിനാൽ, എല്ലാവർക്കും ഓർക്കാൻ എളുപ്പവും തെറ്റാതെ ടൈപ്പ് ചെയ്യാവുന്നതുമായ **.com** ആണ് ഏറ്റവും ഉചിതം. (**.in**-മായി താരതമ്യം ചെയ്യുമ്പോൾ വർഷത്തിൽ വെറും **₹300** മാത്രമേ വ്യത്യാസമുള്ളൂ!)',
      '**രണ്ടാം തിരഞ്ഞെടുപ്പ് — .in അല്ലെങ്കിൽ .org:** കുറഞ്ഞ ചെലവാണ് മുൻഗണനയെങ്കിൽ **.in** വാങ്ങാം; വിദ്യാഭ്യാസ ട്രസ്റ്റ്/അക്കാദമി എന്ന ഔദ്യോഗിക മുഖമുദ്ര വേണമെങ്കിൽ **.org** തിരഞ്ഞെടുക്കാം.',
      '**എവിടെ നിന്ന് വാങ്ങണം & SSL ചെലവ്:** **Cloudflare Registrar** അല്ലെങ്കിൽ **Namecheap / Porkbun** വഴി വാങ്ങുക. ഡൊമെയ്ൻ മാത്രം വാങ്ങിയാൽ മതി — അധിക "Web Hosting / SSL" പാക്കേജുകൾ ഒന്നും വാങ്ങരുത് (Vercel-ൽ ഹോസ്റ്റിംഗും HTTPS SSL സുരക്ഷയും പൂർണ്ണമായും **₹0 സൗജന്യമാണ്**).',
      '**Play Store / App Store (ഐച്ഛികം):** Google Play Store-ൽ ആപ്പ് ഇടാൻ **$25 (~₹2,150) ഒറ്റത്തവണ ഫീസ്** മാത്രം (APK നേരിട്ട് ഇൻസ്റ്റാൾ ചെയ്യുകയാണെങ്കിൽ ₹0). Apple App Store-ൽ ഇടാൻ **$99 (~₹8,500) / വർഷം** വേണം (അല്ലാതെ iPhone-ൽ Web/PWA ആയി സൗജന്യമായി ഉപയോഗിക്കാം).',
    ],
  })

  // =========================================================================
  // SECTION 03: STEP-BY-STEP EMAIL OWNERSHIP TRANSFER GUIDE
  // =========================================================================
  doc.drawSectionTitle(
    '03',
    'വ്യക്തിഗത ഇമെയിലിൽ നിന്ന് സ്ഥാപനത്തിന്റെ ഇമെയിലിലേക്ക് എങ്ങനെ മാറ്റാം?',
    'ഒരു ഡാറ്റയും നഷ്ടപ്പെടാതെ (Zero Data Loss) എല്ലാ അക്കൗണ്ടുകളും മാനേജ്മെന്റിന്റെ ഉടമസ്ഥതയിലേക്ക് മാറ്റുന്ന 4 ഘട്ടങ്ങൾ',
  )

  doc.y = doc.drawParagraph(
    'നിലവിൽ ആപ്പിന്റെ ക്ലൗഡ് അക്കൗണ്ടുകൾ വ്യക്തിഗത ഇമെയിലിൽ നിന്നാണ് നിയന്ത്രിക്കുന്നത്. ആപ്പിന്റെ പൂർണ്ണ ഉടമസ്ഥതയും ഭാവി സുരക്ഷയും ഉറപ്പാക്കാൻ, ഒരു ഡാറ്റയും നഷ്ടപ്പെടാതെ **സ്ഥാപനത്തിന്റെ ഔദ്യോഗിക ഇമെയിലിലേക്ക്** മാറ്റാനുള്ള കൃത്യമായ 4 ഘട്ടങ്ങൾ താഴെ നൽകുന്നു:',
    MARGIN_X,
    doc.y,
    CONTENT_W,
    8.9,
    { allowPageBreak: true },
  )
  doc.y += 2.6

  doc.drawCalloutCard({
    title: 'ഘട്ടം 1: സ്ഥാപനത്തിനായി ഒരു സ്ഥിരം ഔദ്യോഗിക ഇമെയിൽ ഉണ്ടാക്കുക',
    tag: 'ആദ്യ പടി',
    accentRgb: COLOR.emerald,
    bgRgb: COLOR.emeraldLight,
    borderRgb: COLOR.emeraldBorder,
    body: [
      'സ്ഥാപനത്തിന്റെ പേരിൽ പുതിയൊരു ഔദ്യോഗിക Gmail ഉണ്ടാക്കുക (ഉദാ: **icsacademymanhappatta.official@gmail.com**).',
      'ഇതിന്റെ **Recovery Phone Number & 2-Step Verification** സ്ഥാപന മാനേജരുടെ നമ്പറിലേക്ക് ബന്ധിപ്പിക്കുക. പാസ്‌വേഡ് മാനേജ്മെന്റ് സുരക്ഷിതമായി രേഖപ്പെടുത്തി വെക്കുക.',
    ],
  })

  doc.drawCalloutCard({
    title: 'ഘട്ടം 2: Google Firebase & ഡാറ്റാബേസ് ഉടമസ്ഥത മാറ്റൽ (Zero Data Loss)',
    tag: 'FIREBASE',
    accentRgb: COLOR.blue,
    bgRgb: COLOR.blueLight,
    borderRgb: COLOR.blueBorder,
    body: [
      '1. നിലവിലെ ഇമെയിലിൽ **console.firebase.google.com** തുറന്ന് നമ്മുടെ പ്രൊജക്ട് തിരഞ്ഞെടുക്കുക.',
      '2. ഇടതുവശത്തെ **Project Settings > Users and permissions > Add member** ക്ലിക്ക് ചെയ്യുക.',
      '3. സ്ഥാപനത്തിന്റെ പുതിയ ഇമെയിൽ നൽകി Role: **Owner** തിരഞ്ഞെടുത്ത് **Add member** അമർത്തുക.',
      '4. സ്ഥാപനത്തിന്റെ ഇമെയിലിൽ വരുന്ന Invite ലിങ്ക് തുറന്ന് **Accept** ചെയ്യുക. ഇതോടെ ഡാറ്റാബേസ്, Firestore, Realtime DB, Push Notification എന്നിവയുടെ **100% ഉടമസ്ഥത (Owner)** സ്ഥാപനത്തിന് ലഭിക്കും — ഒരു അറ്റൻഡൻസോ ലീവ് രേഖയോ നഷ്ടപ്പെടില്ല!',
      '5. സ്ഥാപനത്തിന്റെ ഇമെയിലിൽ ലോഗിൻ ചെയ്ത് എല്ലാം കാണുന്നുണ്ടെന്ന് ഉറപ്പാക്കിയ ശേഷം മാത്രം, പഴയ ഇമെയിലിനെ Editor (സഹായത്തിന്) ആക്കി മാറ്റുകയോ നീക്കം ചെയ്യുകയോ ചെയ്യാം.',
    ],
  })

  doc.drawCalloutCard({
    title: 'ഘട്ടം 3: GitHub (സോഴ്‌സ് കോഡും APK ഓട്ടോ-ബിൽഡും) മാറ്റൽ',
    tag: 'GITHUB',
    accentRgb: COLOR.navy,
    bgRgb: COLOR.slate50,
    borderRgb: COLOR.slate200,
    body: [
      '1. സ്ഥാപനത്തിന്റെ ഔദ്യോഗിക ഇമെയിലിൽ ഒരു പുതിയ **GitHub Account** (അല്ലെങ്കിൽ GitHub Organization) തുടങ്ങുക.',
      '2. നിലവിലെ GitHub Repository-യിൽ പോയി **Settings > General > Danger Zone > Transfer ownership** വഴി സ്ഥാപനത്തിന്റെ GitHub അക്കൗണ്ടിലേക്ക് പ്രൊജക്ട് മാറ്റുക.',
      '3. ട്രാൻസ്ഫറിന് ശേഷം **Settings > Secrets and variables > Actions** പരിശോധിച്ചു Android APK Keystore സീക്രട്ട്സ് അവിടെത്തന്നെ ഉണ്ടെന്ന് ഉറപ്പാക്കുക.',
    ],
  })

  doc.drawCalloutCard({
    title: 'ഘട്ടം 4: Vercel (വെബ് ഹോസ്റ്റിംഗ്), ഡൊമെയ്ൻ & Gemini AI Key മാറ്റൽ',
    tag: 'VERCEL & AI',
    accentRgb: COLOR.amber,
    bgRgb: COLOR.amberLight,
    borderRgb: COLOR.amberBorder,
    body: [
      '**Vercel മാറ്റൽ:** സ്ഥാപനത്തിന്റെ ഇമെയിലിൽ **vercel.com** അക്കൗണ്ട് തുറന്ന്, ട്രാൻസ്ഫർ ചെയ്ത GitHub Repository ഇംപോർട്ട് ചെയ്യുക. പഴയ Vercel പ്രൊജക്ടിലെ **Environment Variables** (Firebase, Gemini, Turath കീകൾ) അതേപടി പുതിയതിലേക്ക് കോപ്പി ചെയ്യുക.',
      '**ഡൊമെയ്ൻ വാങ്ങൽ:** പുതിയ **.com** അല്ലെങ്കിൽ **.in** ഡൊമെയ്ൻ നേരിട്ട് **സ്ഥാപനത്തിന്റെ ഇമെയിലിൽ** തന്നെ വാങ്ങി പുതിയ Vercel പ്രൊജക്ടിലെ **Settings > Domains** വഴി കണക്ട് ചെയ്യുക.',
      '**Gemini AI Key:** സ്ഥാപനത്തിന്റെ ഇമെയിലിൽ **aistudio.google.com**-ൽ ലോഗിൻ ചെയ്ത് പുതിയ API Key സൃഷ്ടിച്ച് Vercel Environment Variables-ൽ ചേർക്കുക.',
      '**സുരക്ഷാ നിർദ്ദേശം:** സ്ഥാപനത്തിന്റെ ഇമെയിലിൽ എല്ലാം പൂർണ്ണമായി പ്രവർത്തിക്കുന്നുണ്ടെന്ന് 100% ഉറപ്പാക്കുന്നത് വരെ പഴയ വ്യക്തിഗത അക്കൗണ്ടുകളിലെ പ്രൊജക്ടുകൾ ഡിലീറ്റ് ചെയ്യരുത്!',
    ],
  })

  // =========================================================================
  // SECTION 04: FUTURE CONCERNS & RISKS
  // =========================================================================
  doc.drawSectionTitle(
    '04',
    'ഭാവിയിൽ വരാനിടയുള്ള ആശങ്കകളും മുൻകരുതലുകളും',
    'മാനേജ്മെന്റ് മുൻകൂട്ടി അറിഞ്ഞിരിക്കേണ്ട പ്രധാന റിസ്കുകളും പരിഹാരങ്ങളും',
  )

  doc.drawCalloutCard({
    title: 'ആശങ്ക 1: Firebase സൗജന്യ പരിധി (10 GB / 100 Connections) കവിഞ്ഞാൽ സേവനം നിലയ്ക്കാം',
    tag: 'ഉയർന്ന റിസ്ക്',
    accentRgb: COLOR.rose,
    bgRgb: COLOR.roseLight,
    borderRgb: COLOR.roseBorder,
    body: [
      '**പ്രശ്നം:** Firebase Spark (സൗജന്യ) പ്ലാനിൽ ഒരേസമയം **100-ൽ കൂടുതൽ പേർ** തത്സമയ ചാറ്റ് ഉപയോഗിക്കുകയോ മാസം **10 GB** ഡൗൺലോഡ് കവിയുകയോ ചെയ്താൽ Realtime Database താൽക്കാലികമായി നിന്നുപോകാം.',
      '**പരിഹാരം:** ഉപയോഗം വളരുമ്പോൾ Firebase **Blaze** പ്ലാനിലേക്ക് മാറുകയും മാസം **₹1,000 – ₹1,500 Budget Alert** സെറ്റ് ചെയ്യുകയും ചെയ്യുക.',
    ],
  })

  doc.drawCalloutCard({
    title: 'ആശങ്ക 2: ഡൊമെയ്ൻ പുതുക്കാൻ മറന്നാലുള്ള അപകടം (Domain Expiry / Hijacking)',
    tag: 'ശ്രദ്ധിക്കുക',
    accentRgb: COLOR.amber,
    bgRgb: COLOR.amberLight,
    borderRgb: COLOR.amberBorder,
    body: [
      '**പ്രശ്നം:** വാങ്ങിയ **.com** / **.in** ഡൊമെയ്ൻ കാലാവധി കഴിഞ്ഞിട്ടും പുതുക്കാതെ വിട്ടാൽ ആപ്പ് വെബ് വിലാസം നിന്നുപോകും, ആ പേര് മറ്റാരെങ്കിലും വാങ്ങിക്കൊണ്ടുപോകാനും സാധ്യതയുണ്ട്.',
      '**പരിഹാരം:** തുടക്കത്തിൽ തന്നെ **3–5 വർഷത്തേക്ക് ഒരുമിച്ച് വാങ്ങുകയും**, സ്ഥാപന ഇമെയിലിൽ **Auto-Renew & Renewal Reminder** ഓൺ ആക്കി വെക്കുകയും ചെയ്യുക.',
    ],
  })

  doc.drawCalloutCard({
    title: 'ആശങ്ക 3: ഫോൺ മാറ്റുമ്പോഴോ ഫോർമാറ്റ് ചെയ്യുമ്പോഴോ പഴയ ചാറ്റ് ഫോട്ടോകൾ നഷ്ടപ്പെടൽ',
    tag: 'സ്റ്റോറേജ് നയം',
    accentRgb: COLOR.amber,
    bgRgb: COLOR.amberLight,
    borderRgb: COLOR.amberBorder,
    body: [
      '**പ്രശ്നം:** Firebase GB ലാഭിക്കാൻ മെസ്സഞ്ചറിലെ 7 ദിവസത്തിലേറെ പഴയ ഫോട്ടോകൾ ക്ലൗഡിൽ നിന്ന് നീക്കം ചെയ്യുന്നു. ഫോൺ നഷ്ടപ്പെട്ടാൽ പഴയ ചാറ്റ് മീഡിയ തിരികെ കിട്ടില്ല (ഹാജർ, ലീവ്, നോട്ടീസ് എന്നിവ ക്ലൗഡിൽ സുരക്ഷിതമായി തന്നെ തുടരും).',
      '**പരിഹാരം:** ഫോൺ മാറുന്നതിന് മുമ്പ് മെസ്സഞ്ചർ സെറ്റിംഗ്സിലെ **"Local Backup Export"** വഴി ചാറ്റുകൾ സേവ് ചെയ്തുവെക്കുക.',
    ],
  })

  doc.drawCalloutCard({
    title: 'ആശങ്ക 4: AI (Gemini API) ഉപയോഗച്ചെലവ്, Android/iOS അപ്‌ഡേറ്റുകൾ & വാർഷിക ബാക്കപ്പ്',
    tag: 'ദീർഘകാലം',
    accentRgb: COLOR.blue,
    bgRgb: COLOR.blueLight,
    borderRgb: COLOR.blueBorder,
    body: [
      '**AI API പരിധി:** 181 വിദ്യാർത്ഥികളും ഉസ്താദുമാരും ദിവസേന AI ധാരാളം ഉപയോഗിക്കുമ്പോൾ സൗജന്യ പരിധി കഴിഞ്ഞാൽ മാസം **₹300 – ₹1,500** വരെ API ചെലവ് വരാം.',
      '**Android / iOS അപ്‌ഡേറ്റുകൾ:** ഓരോ വർഷവും Android/iPhone സിസ്റ്റം അപ്‌ഡേറ്റുകൾ വരുമ്പോൾ വർഷത്തിൽ 1–2 തവണ ചെറിയ APK മെയിന്റനൻസ് ആവശ്യമായി വരും.',
      '**വാർഷിക ബാക്കപ്പ്:** ഓരോ സെമസ്റ്ററിന്റെയും അവസാനം അറ്റൻഡൻസ്/ലീവ് PDF റിപ്പോർട്ടുകളും ഡാറ്റാബേസ് ബാക്കപ്പും സ്ഥാപനത്തിന്റെ Google Drive-ൽ സൂക്ഷിക്കുക.',
    ],
  })

  // =========================================================================
  // SECTION 05: CYBERSECURITY & ANTI-HACKING ANALYSIS (AI-BUILT SYSTEM)
  // =========================================================================
  doc.drawSectionTitle(
    '05',
    'AI ഉപയോഗിച്ച് നിർമ്മിച്ച ഈ ആപ്പ് ഹാക്ക് ചെയ്യാൻ കഴിയുമോ? (സൈബർ സുരക്ഷ)',
    'വലിയ സംവിധാനമായതിനാൽ ഹാക്കിംഗ് സാധ്യത എത്രത്തോളം, നിലവിലുള്ള 6 സുരക്ഷാ കവചങ്ങളും തടയാനുള്ള വഴികളും',
  )

  doc.y = doc.drawParagraph(
    '**നേരിട്ടുള്ള ഉത്തരം:** "AI ഉപയോഗിച്ച് കോഡ് എഴുതി" എന്നതുകൊണ്ട് മാത്രം ഒരു ആപ്പ് എളുപ്പത്തിൽ ഹാക്ക് ചെയ്യാൻ കഴിയില്ല. കാരണം നമ്മുടെ ആപ്പ് പ്രവർത്തിക്കുന്നത് ലോകത്തിലെ ഏറ്റവും സുരക്ഷിതമായ **Google Firebase** ഡാറ്റാബേസ് സെർവറിലും **Vercel HTTPS** ക്ലൗഡ് നെറ്റ്‌വർക്കിലുമാണ്. വലിയ ബാങ്കുകളും സ്ഥാപനങ്ങളും ഉപയോഗിക്കുന്ന അതേ എൻക്രിപ്ഷൻ സംവിധാനമാണ് ഇതിന് പിന്നിലുള്ളത്. എങ്കിലും ഏതൊരു ഡിജിറ്റൽ സംവിധാനത്തിനുമെന്നപോലെ കൃത്യമായ സുരക്ഷാ മുൻകരുതലുകൾ അനിവാര്യമാണ്.',
    MARGIN_X,
    doc.y,
    CONTENT_W,
    8.7,
    { allowPageBreak: true },
  )
  doc.y += 2.6

  doc.drawTable(
    ['സുരക്ഷാ പാളി', 'നമ്മുടെ ആപ്പിൽ ഏർപ്പെടുത്തിയ സംവിധാനം', 'ഹാക്കർമാരെ എങ്ങനെ തടയുന്നു?'],
    [
      [
        '1. PBKDF2 പാസ്‌വേഡ്\nഎൻക്രിപ്ഷൻ',
        'Salted PBKDF2-SHA256\nക്രിപ്റ്റോഗ്രാഫിക് ഹാഷിംഗ്',
        'ആരുടെയും പാസ്‌വേഡ് പ്ലെയിൻ ടെക്സ്റ്റായി സേവ് ചെയ്യില്ല. ഡാറ്റാബേസ് തുറന്നു നോക്കിയാൽ പോലും യഥാർത്ഥ പാസ്‌വേഡ് വായിക്കാൻ കഴിയില്ല.',
      ],
      [
        '2. Google Firestore\nSecurity Rules',
        'Default-Deny സെർവർ\nനിയമങ്ങൾ (firestore.rules)',
        'അനുമതിയില്ലാത്ത പുറത്തുനിന്നുള്ള ഒരാൾക്കും ഹാജർ, മാർക്കുകൾ, സിലബസ് അല്ലെങ്കിൽ വിദ്യാർത്ഥി വിവരങ്ങൾ മാറ്റാനോ ഡിലീറ്റ് ചെയ്യാനോ കഴിയില്ല.',
      ],
      [
        '3. Server-Side\nSecret Keys',
        'Gemini AI, Turath, Push\nകീകൾ Vercel സെർവറിൽ മാത്രം',
        'രഹസ്യ API കീകൾ Android APK ഫയലിലോ ബ്രൗസറിലോ സൂക്ഷിച്ചിട്ടില്ല. APK ഡീകമ്പൈൽ ചെയ്താലും കീകൾ ചോരില്ല.',
      ],
      [
        '4. HTTPS/TLS &\nRate Limiting',
        'എൻക്രിപ്റ്റഡ് കണക്ഷൻ +\nOrigin Check + Rate Limit',
        'വൈഫൈ വഴിയുള്ള ഡാറ്റ ചോർത്തൽ (Man-in-the-Middle) തടയുന്നു; പുറത്തുനിന്നുള്ള വെബ്‌സൈറ്റുകളിൽ നിന്നോ ബോട്ടുകളിൽ നിന്നോ ഉള്ള ആക്രമണം ബ്ലോക്ക് ചെയ്യുന്നു.',
      ],
      [
        '5. Role-Based\nAccess (RBAC)',
        '6 തലത്തിലുള്ള കർശന\nഅധികാര വിഭജനം',
        'Student, Leader, Usthad, Principal, Manager, Assistant Manager എന്നിവർക്ക് സ്വന്തം പരിധിക്ക് പുറത്തുള്ള ഡാറ്റ എഡിറ്റ് ചെയ്യാൻ സാധിക്കില്ല.',
      ],
      [
        '6. Automated\nSecurity Tests',
        '66+ ഓട്ടോമേറ്റഡ് സുരക്ഷാ &\nലോജിക് ടെസ്റ്റുകൾ',
        'ഓരോ അപ്‌ഡേറ്റിനു ശേഷവും പാസ്‌വേഡ് ഹാഷിംഗ്, XSS സുരക്ഷ, റോൾ അതിരുകൾ, ക്ലാസ് അലാം ലോജിക് എന്നിവ കൃത്യമാണെന്ന് ഉറപ്പുവരുത്തുന്നു.',
      ],
    ],
    [35, 42, CONTENT_W - 77],
  )

  doc.drawCalloutCard({
    title: 'സത്യസന്ധമായ മുന്നറിയിപ്പ്: ഹാക്കിംഗ് സംഭവിക്കാവുന്ന 3 യഥാർത്ഥ വഴികളും തടയാനുള്ള നടപടികളും',
    tag: 'പ്രധാനം',
    accentRgb: COLOR.rose,
    bgRgb: COLOR.roseLight,
    borderRgb: COLOR.roseBorder,
    body: [
      '**1. ലളിതമായ / ഡിഫോൾട്ട് പാസ്‌വേഡുകൾ (ഏറ്റവും വലിയ റിസ്ക്):** സാങ്കേതിക ഹാക്കിംഗിനെക്കാൾ അപകടം ഡിഫോൾട്ട് പാസ്‌വേഡ് മാറ്റാതിരിക്കുന്നതും Login ID മറ്റുള്ളവർക്ക് നൽകുന്നതുമാണ്. **പരിഹാരം:** മാനേജർ, അസി. മാനേജർ, പ്രിൻസിപ്പാൾ, ഉസ്താദുമാർ, ലീഡർമാർ എല്ലാവരും പ്രൊഫൈലിൽ കയറി ശക്തമായ സ്വന്തം പാസ്‌വേഡ് ഉടൻ സെറ്റ് ചെയ്യുക.',
      '**2. ക്ലൗഡ് ഇമെയിൽ / ഫിഷിംഗ് (Phishing) ആക്രമണം:** സ്ഥാപനത്തിന്റെ ഔദ്യോഗിക Gmail പാസ്‌വേഡ് മറ്റൊരാളുടെ കൈയിലായാൽ Firebase-ഉം Vercel-ഉം നിയന്ത്രിക്കാൻ കഴിയും. **പരിഹാരം:** ഔദ്യോഗിക Gmail, GitHub, Vercel അക്കൗണ്ടുകളിൽ **2-Step Verification (2FA)** നിർബന്ധമായും ഓൺ ആക്കുക; പരിചിതമല്ലാത്ത ലിങ്കുകളിൽ ക്ലിക്ക് ചെയ്യരുത്.',
      '**3. GitHub കോഡ് & APK Keystore സുരക്ഷ:** സോഴ്സ് കോഡ് പബ്ലിക് ആയാലോ APK സൈനിംഗ് Keystore നഷ്ടപ്പെട്ടാലോ വ്യാജ ആപ്പ് നിർമ്മിക്കാൻ ശ്രമിക്കാം. **പരിഹാരം:** GitHub റിപ്പോസിറ്ററി **Private** ആയി സൂക്ഷിക്കുക; Keystore പാസ്‌വേഡുകൾ സ്ഥാപനത്തിന്റെ സുരക്ഷിത രേഖയിൽ മാത്രം സൂക്ഷിക്കുക.',
    ],
  })

  // =========================================================================
  // SECTION 06: SUMMARY COST & DECISION TABLE
  // =========================================================================
  doc.drawSectionTitle(
    '06',
    'വാർഷിക ചെലവും മാനേജർ എടുക്കേണ്ട തീരുമാനങ്ങളും (ഒറ്റനോട്ടത്തിൽ)',
    'ഇപ്പോൾ തുടങ്ങാനുള്ള ചെലവും ഭാവിയിലേക്കുള്ള കരുതൽ ബജറ്റും സുരക്ഷാ നയവും',
  )

  doc.drawTable(
    ['ഇനം', 'ഇപ്പോൾ തുടങ്ങുമ്പോൾ', 'ഭാവിയിൽ വളരുമ്പോൾ', 'മാനേജരുടെ തീരുമാനം'],
    [
      [
        'സ്വന്തം ഡൊമെയ്ൻ\n(.com / .in)',
        '.com: ~₹1,050/വർഷം\n.in: ~₹650/വർഷം',
        '.com: ~₹1,200/വർഷം\n.in: ~₹850/വർഷം',
        '**.com** (ശുപാർശ) അല്ലെങ്കിൽ **.in** സ്ഥാപന ഇമെയിലിൽ വാങ്ങുക.',
      ],
      [
        'Firebase സ്റ്റോറേജ്\n+ Vercel സെർവർ',
        '₹0 / വർഷം\n(സൗജന്യ പ്ലാൻ)',
        '₹6,000 – ₹18,000 / വർഷം\n(10 GB പരിധി കടന്നാൽ)',
        'ഇപ്പോൾ സൗജന്യ പ്ലാൻ; വളരുമ്പോൾ Budget Alert വെച്ച് Blaze.',
      ],
      [
        'ഇമെയിൽ ഉടമസ്ഥത\nമാറ്റം (Transfer)',
        '₹0 (സൗജന്യം)',
        '₹0 (സ്ഥാപന ഇമെയിൽ\nസ്ഥിരം Owner)',
        'ഔദ്യോഗിക Gmail ഉണ്ടാക്കി Firebase, GitHub, Vercel മാറ്റുക.',
      ],
      [
        'സൈബർ സുരക്ഷ &\n2FA / പാസ്‌വേഡ്',
        '₹0 (നിലവിൽ\nഉൾപ്പെടുത്തിയിട്ടുണ്ട്)',
        '₹0 (Google + Vercel\nHTTPS സുരക്ഷ)',
        'എല്ലാ അഡ്മിൻ അക്കൗണ്ടുകളിലും ശക്തമായ പാസ്‌വേഡും Gmail-ൽ 2FA-യും നിർബന്ധമാക്കുക.',
      ],
      [
        'Google Play Store\n& Gemini AI',
        'Play Store: ₹2,150 ഒറ്റത്തവണ\n(ഐച്ഛികം) | AI: ₹0',
        'AI API (വലിയ ഉപയോഗം):\n₹3,000 – ₹12,000 / വർഷം',
        'Play Store വേണോ അതോ നേരിട്ട് APK മതിയോ എന്ന് തീരുമാനിക്കുക.',
      ],
    ],
    [35, 40, 42, CONTENT_W - 117],
  )

  // Closing Assurance Box (dynamically measured)
  const closingText =
    '**ചുരുക്കത്തിൽ:** Google Firebase + Vercel HTTPS + 6-പാളി എൻക്രിപ്ഷൻ സംവിധാനത്തിൽ പ്രവർത്തിക്കുന്നതിനാൽ AI വെച്ച് നിർമ്മിച്ചു എന്നതുകൊണ്ട് മാത്രം ആപ്പ് ഹാക്ക് ചെയ്യപ്പെടില്ല. സ്ഥാപനത്തിന്റെ ഔദ്യോഗിക Gmail-ൽ **2-Step Verification (2FA)** ഓൺ ചെയ്ത് ക്ലൗഡ് അക്കൗണ്ടുകൾ മാറ്റുകയും, എല്ലാ അഡ്മിൻ/ഉസ്താദ് അക്കൗണ്ടുകളിലും ശക്തമായ പാസ്‌വേഡ് വെക്കുകയും, **~₹1,050/വർഷം** ചെലവിൽ **.com** ഡൊമെയ്ൻ വാങ്ങുകയും ചെയ്താൽ യാതൊരു ആശങ്കയും കൂടാതെ ദീർഘകാലം സുരക്ഷിതമായി പ്രവർത്തിപ്പിക്കാം.'
  const closingMeasure = doc.measureTextBlock(closingText, CONTENT_W - 10, 8.5, 'normal')
  const closingBoxH = 12 + closingMeasure.heightMm + 5.2
  doc.ensureSpace(closingBoxH + 4)

  pdf.setFillColor(...COLOR.navy)
  pdf.roundedRect(MARGIN_X, doc.y, CONTENT_W, closingBoxH, 3, 3, 'F')
  doc.drawSingleLine(
    'മാനേജർ & അസി. മാനേജർക്കുള്ള അന്തിമ നിർദ്ദേശം',
    MARGIN_X + 5,
    doc.y + 6.6,
    CONTENT_W - 10,
    9.1,
    'bold',
    [110, 231, 183],
  )
  doc.drawParagraph(
    closingText,
    MARGIN_X + 5,
    doc.y + 10.3,
    CONTENT_W - 10,
    8.5,
    { normalRgb: [226, 232, 240], boldRgb: COLOR.white },
  )
  doc.y += closingBoxH + 4

  doc.stampAllPageFooters()

  const outPath = path.join(root, 'public/ICS-Academy-Manager-Briefing.pdf')
  const arrayBuffer = pdf.output('arraybuffer')
  fs.writeFileSync(outPath, Buffer.from(arrayBuffer))
  const stat = fs.statSync(outPath)
  console.log(`Generated ${outPath} (${(stat.size / 1024).toFixed(1)} KB, ${pdf.getNumberOfPages()} pages)`)
}

generateManagerBriefingPdf().catch((err) => {
  console.error('Failed to generate Manager Briefing PDF:', err)
  process.exit(1)
})
