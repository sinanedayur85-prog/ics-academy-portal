'use client'

import {
  MONTHS_META,
  formatTargetClassesBadge,
  getNoticeTargetClasses,
  type Notice,
} from '@/components/dashboard/data'
import { downloadBlobOnDevice, printPdfBlobOnDevice } from '@/lib/mobile-pdf'

export function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function sanitizeFileSlug(raw: string): string {
  const cleaned = String(raw || 'Notice')
    .replace(/[^\p{L}\p{N}\s_-]+/gu, '')
    .trim()
    .replace(/\s+/g, '_')
    .slice(0, 48)
  return cleaned || 'Official_Notice'
}

function formatReadableNoticeDate(rawDate: string): string {
  const parsed = new Date(rawDate)
  if (Number.isNaN(parsed.getTime())) return rawDate || ''
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  }).format(parsed)
}

function hasArabicText(text: string): boolean {
  return /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/.test(text)
}

function hasMalayalamText(text: string): boolean {
  return /[\u0D00-\u0D7F]/.test(text)
}

function isSafeImageDataUrl(raw: string): boolean {
  return typeof raw === 'string' && /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(raw)
}

async function loadLogoDataUrl(): Promise<string> {
  try {
    const res = await fetch('/images/ics-mark-transparent.png')
    if (!res.ok) return ''
    const blob = await res.blob()
    const dataUrl = await new Promise<string>((resolve) => {
      const reader = new FileReader()
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : '')
      reader.onerror = () => resolve('')
      reader.readAsDataURL(blob)
    })
    return isSafeImageDataUrl(dataUrl) ? dataUrl : ''
  } catch {
    return ''
  }
}

function el<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  cssText?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = doc.createElement(tag)
  if (cssText) node.style.cssText = cssText
  if (typeof text === 'string') node.textContent = text
  return node
}

function buildOfficialNoticeElement(
  doc: Document,
  notice: Notice,
  issuerLabel: string,
  logoDataUrl: string,
): HTMLDivElement {
  const targetBatches = getNoticeTargetClasses(notice)
  const targetLabel = formatTargetClassesBadge(targetBatches)
  const displayDate = formatReadableNoticeDate(notice.date)
  const hMeta = notice.holidayMeta
  const monthLabel = hMeta?.monthId
    ? MONTHS_META.find((m) => m.id === hMeta.monthId)?.month ?? hMeta.monthId
    : ''

  const titleIsArabic = hasArabicText(notice.title)
  const bodyIsArabic = hasArabicText(notice.body)
  const bodyIsMalayalam = hasMalayalamText(notice.body) || hasMalayalamText(notice.title)

  const bodyFontFamily = bodyIsArabic
    ? `'SoraDigits', 'KFGQPC Uthman Taha Naskh', 'Noto Serif Malayalam', 'Poppins', serif`
    : bodyIsMalayalam
      ? `'SoraDigits', 'Noto Serif Malayalam', 'Poppins', serif`
      : `'SoraDigits', 'Poppins', 'Noto Serif Malayalam', sans-serif`

  const titleFontFamily = titleIsArabic
    ? `'SoraDigits', 'KFGQPC Uthman Taha Naskh', 'Noto Serif Malayalam', serif`
    : bodyIsMalayalam
      ? `'SoraDigits', 'Noto Serif Malayalam', 'Sora', sans-serif`
      : `'Sora', 'Poppins', sans-serif`

  const refNo = `ICS/NTC/${String(notice.date || '').replace(/-/g, '')}/${String(notice.id || '').slice(-4).toUpperCase()}`
  const issuedByName = hMeta?.announcedBy || issuerLabel || 'ICS Academy Administration'

  const sheet = el(
    doc,
    'div',
    `width:794px;min-height:1123px;box-sizing:border-box;background:#ffffff;color:#0f172a;padding:44px 50px 42px 50px;display:flex;flex-direction:column;justify-content:space-between;font-family:'SoraDigits','Poppins','Noto Serif Malayalam',sans-serif;`,
  )

  const topGroup = el(doc, 'div')

  // Official ICS Academy Letterhead
  const header = el(
    doc,
    'div',
    'display:flex;align-items:center;justify-content:space-between;gap:18px;border-bottom:3px solid #009245;padding-bottom:18px;',
  )
  const brandRow = el(doc, 'div', 'display:flex;align-items:center;gap:14px;')

  if (isSafeImageDataUrl(logoDataUrl)) {
    const logoBox = el(
      doc,
      'div',
      'width:46px;height:58px;flex-shrink:0;display:flex;align-items:center;justify-content:center;background:#ffffff;border-radius:8px;',
    )
    const img = el(doc, 'img', 'width:40.18px;height:54px;flex-shrink:0;display:block;')
    img.src = logoDataUrl
    img.alt = 'ICS Academy'
    img.width = 40
    img.height = 54
    logoBox.appendChild(img)
    brandRow.appendChild(logoBox)
  }

  const brandText = el(doc, 'div')
  brandText.appendChild(
    el(
      doc,
      'div',
      `font-family:'El Messiri',serif;font-size:26px;font-weight:700;line-height:1.08;letter-spacing:0.02em;color:#0f172a;`,
      'ICS ACADEMY',
    ),
  )
  brandText.appendChild(
    el(
      doc,
      'div',
      `font-family:'El Messiri',serif;font-size:12.5px;font-weight:700;letter-spacing:0.32em;color:#009245;margin-top:2px;`,
      'MANHAPPATTA',
    ),
  )
  brandText.appendChild(
    el(
      doc,
      'div',
      `font-family:'SoraDigits','Poppins',sans-serif;font-size:11px;color:#475569;margin-top:3px;`,
      'Islamic Cultural & Studies Academy • Official Campus Circular',
    ),
  )
  brandRow.appendChild(brandText)
  header.appendChild(brandRow)

  const metaRight = el(
    doc,
    'div',
    `text-align:right;font-family:'SoraDigits','Poppins',sans-serif;`,
  )
  metaRight.appendChild(
    el(
      doc,
      'div',
      'display:inline-block;background:#0f172a;color:#ffffff;font-size:10.5px;font-weight:700;letter-spacing:0.14em;text-transform:uppercase;padding:5px 12px;border-radius:999px;',
      'OFFICIAL NOTICE',
    ),
  )
  metaRight.appendChild(
    el(
      doc,
      'div',
      'margin-top:7px;font-size:11.5px;font-weight:600;color:#334155;',
      `Date: ${displayDate}`,
    ),
  )
  metaRight.appendChild(
    el(doc, 'div', 'margin-top:2px;font-size:10.5px;color:#64748b;', `Ref: ${refNo}`),
  )
  header.appendChild(metaRight)
  topGroup.appendChild(header)

  // Category & Audience Meta Strip
  const metaStrip = el(
    doc,
    'div',
    'display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:18px;padding:10px 16px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;font-size:12px;',
  )
  const catWrap = el(doc, 'div')
  catWrap.appendChild(el(doc, 'span', 'color:#64748b;font-weight:600;', 'Category:'))
  catWrap.appendChild(
    el(doc, 'span', 'margin-left:6px;font-weight:700;color:#0077cc;', String(notice.category || '')),
  )
  const audWrap = el(doc, 'div')
  audWrap.appendChild(el(doc, 'span', 'color:#64748b;font-weight:600;', 'Audience:'))
  audWrap.appendChild(
    el(doc, 'span', 'margin-left:6px;font-weight:700;color:#0f172a;', targetLabel),
  )
  metaStrip.appendChild(catWrap)
  metaStrip.appendChild(audWrap)
  topGroup.appendChild(metaStrip)

  // Notice Title
  const titleWrap = el(doc, 'div', 'margin-top:30px;margin-bottom:22px;text-align:center;')
  const titleH1 = el(
    doc,
    'h1',
    `margin:0;font-family:${titleFontFamily};font-size:23px;font-weight:700;line-height:1.45;color:#0f172a;direction:${titleIsArabic ? 'rtl' : 'ltr'};`,
    String(notice.title || ''),
  )
  titleWrap.appendChild(titleH1)
  titleWrap.appendChild(
    el(
      doc,
      'div',
      'width:72px;height:3px;background:linear-gradient(90deg,#009245,#00afd9);border-radius:999px;margin:14px auto 0 auto;',
    ),
  )
  topGroup.appendChild(titleWrap)

  // Notice Body
  const bodyBox = el(
    doc,
    'div',
    'margin-top:18px;padding:24px 26px;border:1px solid #e2e8f0;border-radius:14px;background:#ffffff;',
  )
  const lines = String(notice.body || '')
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean)
  for (const line of lines) {
    bodyBox.appendChild(
      el(
        doc,
        'p',
        `margin:0 0 14px 0;font-family:${bodyFontFamily};font-size:15.5px;line-height:1.9;color:#111827;text-align:${bodyIsArabic ? 'right' : 'left'};direction:${bodyIsArabic ? 'rtl' : 'ltr'};white-space:pre-wrap;`,
        line,
      ),
    )
  }
  topGroup.appendChild(bodyBox)

  // Official Holiday Schedule Box (optional)
  if (hMeta?.isOfficialHoliday) {
    const hBox = el(
      doc,
      'div',
      'margin-top:22px;border:1.5px solid #bae6fd;background:#f0f9ff;border-radius:14px;padding:18px 20px;',
    )
    hBox.appendChild(
      el(
        doc,
        'div',
        `font-family:'SoraDigits','Poppins',sans-serif;font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:#0369a1;margin-bottom:12px;`,
        hMeta.holidayType === 'monthly-second-saturday'
          ? 'Official 2nd Saturday Leave Schedule'
          : 'Official Festival / Batch Holiday Schedule',
      ),
    )
    const table = el(
      doc,
      'table',
      `width:100%;border-collapse:collapse;font-family:'SoraDigits','Poppins',sans-serif;font-size:13px;`,
    )
    const tr = el(doc, 'tr')

    const td1 = el(doc, 'td', 'width:33.3%;vertical-align:top;padding-right:12px;')
    td1.appendChild(
      el(
        doc,
        'div',
        'font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:#64748b;',
        'Departure Date & Time',
      ),
    )
    td1.appendChild(
      el(doc, 'div', 'margin-top:4px;font-weight:700;color:#0f172a;', String(hMeta.departureDate || '')),
    )
    td1.appendChild(
      el(doc, 'div', 'margin-top:2px;font-weight:600;color:#0284c7;', String(hMeta.departureTime || '')),
    )

    const td2 = el(
      doc,
      'td',
      'width:33.3%;vertical-align:top;padding:0 12px;border-left:1px solid #cbd5e1;',
    )
    td2.appendChild(
      el(
        doc,
        'div',
        'font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:#64748b;',
        'Return to Campus',
      ),
    )
    td2.appendChild(
      el(doc, 'div', 'margin-top:4px;font-weight:700;color:#0f172a;', String(hMeta.returnDate || '')),
    )
    td2.appendChild(
      el(doc, 'div', 'margin-top:2px;font-weight:600;color:#0284c7;', String(hMeta.returnTime || '')),
    )

    const td3 = el(
      doc,
      'td',
      'width:33.3%;vertical-align:top;padding-left:12px;border-left:1px solid #cbd5e1;',
    )
    td3.appendChild(
      el(
        doc,
        'div',
        'font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:#64748b;',
        'Working Days Impact',
      ),
    )
    td3.appendChild(
      el(
        doc,
        'div',
        'margin-top:4px;font-weight:700;color:#0369a1;',
        `-${String(hMeta.holidayDaysDeducted)} Days Excluded (${monthLabel})`,
      ),
    )
    td3.appendChild(
      el(doc, 'div', 'margin-top:2px;font-size:11.5px;color:#475569;', 'Not counted as student leave'),
    )

    tr.appendChild(td1)
    tr.appendChild(td2)
    tr.appendChild(td3)
    table.appendChild(tr)
    hBox.appendChild(table)
    topGroup.appendChild(hBox)
  }

  sheet.appendChild(topGroup)

  // Official Signature & Footer
  const footer = el(doc, 'div', 'margin-top:44px;padding-top:20px;border-top:1px solid #e2e8f0;')
  const footerRow = el(
    doc,
    'div',
    'display:flex;align-items:flex-end;justify-content:space-between;gap:24px;',
  )
  const footLeft = el(doc, 'div', 'font-size:11px;color:#64748b;line-height:1.6;')
  footLeft.appendChild(
    el(doc, 'div', `font-family:'El Messiri',serif;font-weight:700;color:#0f172a;`, 'ICS ACADEMY MANHAPPATTA'),
  )
  footLeft.appendChild(el(doc, 'div', undefined, 'Official Digital Notice Board Copy'))

  const footRight = el(doc, 'div', 'text-align:right;min-width:210px;')
  footRight.appendChild(
    el(
      doc,
      'div',
      'border-top:1.5px solid #334155;padding-top:8px;font-size:12.5px;font-weight:700;color:#0f172a;',
      issuedByName,
    ),
  )
  footRight.appendChild(
    el(doc, 'div', 'font-size:10.5px;color:#64748b;margin-top:2px;', 'Authorized Signatory • ICS Academy'),
  )
  footerRow.appendChild(footLeft)
  footerRow.appendChild(footRight)
  footer.appendChild(footerRow)
  sheet.appendChild(footer)

  return sheet
}

const PRINT_FONT_STYLES = `
  @font-face { font-family: 'El Messiri'; src: url('/fonts/ElMessiri-Bold.ttf') format('truetype'); font-weight: 400 700; }
  @font-face { font-family: 'Sora'; src: url('/fonts/Sora-Regular.ttf') format('truetype'); font-weight: 400; }
  @font-face { font-family: 'Sora'; src: url('/fonts/Sora-SemiBold.ttf') format('truetype'); font-weight: 600; }
  @font-face { font-family: 'Sora'; src: url('/fonts/Sora-Bold.ttf') format('truetype'); font-weight: 700; }
  @font-face { font-family: 'SoraDigits'; src: url('/fonts/Sora-Regular.ttf') format('truetype'); font-weight: 100 400; unicode-range: U+0030-0039; }
  @font-face { font-family: 'SoraDigits'; src: url('/fonts/Sora-SemiBold.ttf') format('truetype'); font-weight: 500 600; unicode-range: U+0030-0039; }
  @font-face { font-family: 'SoraDigits'; src: url('/fonts/Sora-Bold.ttf') format('truetype'); font-weight: 700 900; unicode-range: U+0030-0039; }
  @font-face { font-family: 'Poppins'; src: url('/fonts/Poppins-Regular.ttf') format('truetype'); font-weight: 400; }
  @font-face { font-family: 'Poppins'; src: url('/fonts/Poppins-Bold.ttf') format('truetype'); font-weight: 700; }
  @font-face { font-family: 'Noto Serif Malayalam'; src: url('/fonts/NotoSerifMalayalam-Regular.ttf') format('truetype'); font-weight: 400; }
  @font-face { font-family: 'Noto Serif Malayalam'; src: url('/fonts/NotoSerifMalayalam-Bold.ttf') format('truetype'); font-weight: 700; }
  @page { size: A4 portrait; margin: 0; }
  html, body { margin: 0; padding: 0; background: #ffffff; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
`

async function generateOfficialNoticePdfBlob(
  notice: Notice,
  issuerLabel: string,
): Promise<{ blob: Blob; logoDataUrl: string; fileName: string }> {
  const logoDataUrl = await loadLogoDataUrl()
  const fileName = `ICS_Notice_${sanitizeFileSlug(notice.title)}_${notice.date || 'Official'}.pdf`

  // Wait for bundled local fonts (El Messiri, Poppins, Noto Serif Malayalam) before capturing
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready
    } catch {
      // Continue cleanly
    }
  }

  const host = document.createElement('div')
  host.style.position = 'fixed'
  host.style.left = '-10000px'
  host.style.top = '0'
  host.style.width = '794px'
  host.style.fontSize = '16px'
  host.style.setProperty('-webkit-text-size-adjust', 'none')
  host.style.setProperty('text-size-adjust', 'none')
  host.style.background = '#ffffff'
  host.style.zIndex = '-1'

  const targetEl = buildOfficialNoticeElement(document, notice, issuerLabel, logoDataUrl)
  host.appendChild(targetEl)
  document.body.appendChild(host)

  try {
    const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
      import('html2canvas'),
      import('jspdf'),
    ])
    const canvas = await html2canvas(targetEl, {
      scale: 2,
      useCORS: true,
      backgroundColor: '#ffffff',
      logging: false,
      windowWidth: 794,
    })

    const pdf = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
      compress: true,
    })

    const pageW = pdf.internal.pageSize.getWidth()
    const pageH = pdf.internal.pageSize.getHeight()
    const imgData = canvas.toDataURL('image/jpeg', 0.94)
    const imgRatio = canvas.height / canvas.width
    const renderW = pageW
    const renderH = renderW * imgRatio

    if (renderH <= pageH + 1) {
      pdf.addImage(imgData, 'JPEG', 0, 0, renderW, Math.min(renderH, pageH))
    } else {
      let remainingH = renderH
      let offsetY = 0
      let pageIndex = 0
      while (remainingH > 0) {
        if (pageIndex > 0) pdf.addPage()
        pdf.addImage(imgData, 'JPEG', 0, offsetY, renderW, renderH)
        remainingH -= pageH
        offsetY -= pageH
        pageIndex += 1
      }
    }

    const blob = pdf.output('blob')
    return { blob, logoDataUrl, fileName }
  } finally {
    host.remove()
  }
}

function printNoticeViaHiddenIframe(
  notice: Notice,
  issuerLabel: string,
  logoDataUrl: string,
): void {
  if (typeof document === 'undefined') return
  const iframe = document.createElement('iframe')
  iframe.style.position = 'fixed'
  iframe.style.right = '0'
  iframe.style.bottom = '0'
  iframe.style.width = '0'
  iframe.style.height = '0'
  iframe.style.border = '0'
  document.body.appendChild(iframe)

  const doc = iframe.contentWindow?.document
  if (!doc) {
    iframe.remove()
    return
  }

  // Construct print document safely via DOM APIs (no innerHTML or document.write)
  doc.title = notice.title || 'ICS Academy Notice'
  const meta = doc.createElement('meta')
  meta.setAttribute('charset', 'utf-8')
  doc.head.appendChild(meta)

  const styleEl = doc.createElement('style')
  styleEl.textContent = PRINT_FONT_STYLES
  doc.head.appendChild(styleEl)

  const sheetEl = buildOfficialNoticeElement(doc, notice, issuerLabel, logoDataUrl)
  doc.body.appendChild(sheetEl)

  const trigger = () => {
    try {
      iframe.contentWindow?.focus()
      iframe.contentWindow?.print()
    } finally {
      window.setTimeout(() => iframe.remove(), 1500)
    }
  }

  if (iframe.contentWindow?.document.fonts?.ready) {
    iframe.contentWindow.document.fonts.ready
      .then(() => window.setTimeout(trigger, 180))
      .catch(() => window.setTimeout(trigger, 250))
  } else {
    window.setTimeout(trigger, 300)
  }
}

export async function exportNoticeAsPdf(
  notice: Notice,
  issuerLabel = 'ICS Academy Administration',
): Promise<void> {
  const { blob, fileName } = await generateOfficialNoticePdfBlob(notice, issuerLabel)
  await downloadBlobOnDevice(blob, fileName, 'application/pdf')
}

export async function printOfficialNotice(
  notice: Notice,
  issuerLabel = 'ICS Academy Administration',
): Promise<void> {
  const { blob, logoDataUrl, fileName } = await generateOfficialNoticePdfBlob(notice, issuerLabel)
  await printPdfBlobOnDevice(blob, fileName, () => {
    printNoticeViaHiddenIframe(notice, issuerLabel, logoDataUrl)
  })
}
