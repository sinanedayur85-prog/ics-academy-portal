import { ThinkingLevel, Type } from '@google/genai'
import {
  getGeminiApiKeys,
  getGenAiClient,
  markGeminiKeyInvalid,
} from './_shared-runtime.js'

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
])

const ARABIC_MONTH_LOOKUP = [
  { num: 1, ar: 'يناير', patterns: ['يناير', 'كانون الثاني', 'january', 'jan'] },
  { num: 2, ar: 'فبراير', patterns: ['فبراير', 'شباط', 'february', 'feb'] },
  { num: 3, ar: 'مارس', patterns: ['مارس', 'آذار', 'اذار', 'march', 'mar'] },
  { num: 4, ar: 'أبريل', patterns: ['أبريل', 'ابريل', 'نيسان', 'april', 'apr'] },
  { num: 5, ar: 'مايو', patterns: ['مايو', 'أيار', 'ايار', 'may'] },
  { num: 6, ar: 'يونيو', patterns: ['يونيو', 'حزيران', 'june', 'jun'] },
  { num: 7, ar: 'يوليو', patterns: ['يوليو', 'تموز', 'july', 'jul'] },
  { num: 8, ar: 'أغسطس', patterns: ['أغسطس', 'اغسطس', 'آب', 'اب', 'august', 'aug'] },
  { num: 9, ar: 'سبتمبر', patterns: ['سبتمبر', 'أيلول', 'ايلول', 'september', 'sep', 'sept'] },
  { num: 10, ar: 'أكتوبر', patterns: ['أكتوبر', 'اكتوبر', 'تشرين الأول', 'october', 'oct'] },
  { num: 11, ar: 'نوفمبر', patterns: ['نوفمبر', 'تشرين الثاني', 'november', 'nov'] },
  { num: 12, ar: 'ديسمبر', patterns: ['ديسمبر', 'كانون الأول', 'december', 'dec'] },
]

export function detectArabicMonthNumber(rawMonth) {
  const s = String(rawMonth || '')
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
  if (!s) return null
  const asNum = Number(s)
  if (Number.isInteger(asNum) && asNum >= 1 && asNum <= 12) return asNum
  for (const m of ARABIC_MONTH_LOOKUP) {
    if (m.patterns.some((p) => s.includes(p.replace(/[أإآ]/g, 'ا')))) {
      return m.num
    }
  }
  return null
}

export function resolveMonthIdForSemester(monthNumber, semester, startYear) {
  const baseYear = Number.isFinite(Number(startYear)) ? Number(startYear) : new Date().getFullYear()
  const m = Number(monthNumber)
  if (!Number.isInteger(m) || m < 1 || m > 12) {
    return `${baseYear}-${String(semester === 2 ? 12 : 6).padStart(2, '0')}`
  }
  // Semester 2 typically runs Dec (startYear) -> Jan..May (startYear + 1)
  if (Number(semester) === 2) {
    const year = m >= 10 ? baseYear : baseYear + 1
    return `${year}-${String(m).padStart(2, '0')}`
  }
  // Semester 1 typically runs Jun..Nov (startYear); if Jan..May appears, advance year
  const year = m <= 5 ? baseYear + 1 : baseYear
  return `${year}-${String(m).padStart(2, '0')}`
}

function normalizeArabicDigits(text) {
  return String(text || '')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
}

function extractPageCountFallback(text) {
  const norm = normalizeArabicDigits(text)
  const match = /\(?\s*(\d{1,4})\s*(?:صفح[ةه]|ص\.?|pages?|pgs?|p\b)/i.exec(norm)
  if (match) {
    const val = Number(match[1])
    if (Number.isFinite(val) && val >= 0 && val <= 1000) return val
  }
  return 0
}

function splitArabicRangeFallback(rawText) {
  const clean = String(rawText || '')
    .replace(/\(\s*[\d٠-٩]+\s*صفح[ةه]\s*\)/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!clean) return { fromChapter: '', toChapter: '' }
  const match = /^(?:من\s+)?(.+?)\s+(?:إلى|الى)\s+(.+)$/i.exec(clean)
  if (match) {
    return {
      fromChapter: match[1].trim(),
      toChapter: match[2].trim(),
    }
  }
  return { fromChapter: clean, toChapter: clean }
}

function withTimeout(promise, timeoutMs, label) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`TIMEOUT: ${label} exceeded ${timeoutMs}ms`))
    }, timeoutMs)
    promise
      .then((val) => {
        clearTimeout(timer)
        resolve(val)
      })
      .catch((err) => {
        clearTimeout(timer)
        reject(err)
      })
  })
}

const JAMIA_SYLLABUS_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    detectedHeader: {
      type: Type.STRING,
      description: 'Title/header found on the Jamia Al-Hind monthly plan table, in Arabic or English.',
    },
    detectedSemester: {
      type: Type.INTEGER,
      description: 'Detected semester number: 1 for الفصل الدراسي الأول, 2 for الفصل الدراسي الثاني.',
    },
    months: {
      type: Type.ARRAY,
      description: 'List of month columns found in the table header.',
      items: {
        type: Type.OBJECT,
        properties: {
          monthNumber: {
            type: Type.INTEGER,
            description: 'Calendar month number 1..12 (e.g. 12 for ديسمبر, 1 for يناير, 2 for فبراير, 3 for مارس, 4 for أبريل, 5 for مايو).',
          },
          monthNameArabic: {
            type: Type.STRING,
            description: 'Month header name in Arabic (e.g. ديسمبر).',
          },
        },
        required: ['monthNumber', 'monthNameArabic'],
      },
    },
    subjects: {
      type: Type.ARRAY,
      description: 'Every subject/kitab row in the monthly syllabus plan table.',
      items: {
        type: Type.OBJECT,
        properties: {
          subjectName: {
            type: Type.STRING,
            description: 'Subject name from المادة column (e.g. أصول الفقه, الفقه, التفسير, الحديث, العقائد, التاريخ, الحكمة). Remove trailing colons.',
          },
          kitabName: {
            type: Type.STRING,
            description: 'Kitab / book name from الكتاب column (e.g. جمع الجوامع, محلي, تفسير الجلالين, مشكاة المصابيح).',
          },
          monthlyPlans: {
            type: Type.ARRAY,
            description: 'Non-empty cells for each month column for this Kitab. Skip shaded/blank cells.',
            items: {
              type: Type.OBJECT,
              properties: {
                monthNumber: {
                  type: Type.INTEGER,
                  description: 'Calendar month number 1..12.',
                },
                monthNameArabic: {
                  type: Type.STRING,
                  description: 'Month name in Arabic.',
                },
                fromChapter: {
                  type: Type.STRING,
                  description: 'Starting chapter/topic (after من ...). For revision/exam cells like التكرار والامتحان, put التكرار والامتحان.',
                },
                toChapter: {
                  type: Type.STRING,
                  description: 'Target ending chapter/topic (after إلى ...). If single topic or revision, repeat or summarize cleanly.',
                },
                totalPages: {
                  type: Type.INTEGER,
                  description: 'Numeric page count extracted from e.g. (36 صفحة) -> 36. Put 0 if no page count is printed or if it is revision/exam.',
                },
                isRevisionOrExam: {
                  type: Type.BOOLEAN,
                  description: 'True if the cell is التكرار والامتحان (revision & exam month).',
                },
                rawText: {
                  type: Type.STRING,
                  description: 'Exact original Arabic text of the cell, cleaned of line breaks.',
                },
              },
              required: [
                'monthNumber',
                'monthNameArabic',
                'fromChapter',
                'toChapter',
                'totalPages',
                'isRevisionOrExam',
              ],
            },
          },
        },
        required: ['subjectName', 'kitabName', 'monthlyPlans'],
      },
    },
  },
  required: ['detectedHeader', 'detectedSemester', 'months', 'subjects'],
}

export async function parseJamiaSyllabusDocument({
  fileBase64,
  mimeType,
  className = '',
  semester = 2,
  startYear = new Date().getFullYear(),
}) {
  const cleanMime = String(mimeType || '').toLowerCase().trim()
  if (!ALLOWED_MIME_TYPES.has(cleanMime)) {
    const err = new Error('Unsupported file type. Please upload a PDF, JPG, PNG, or WebP image.')
    err.statusCode = 400
    throw err
  }

  const cleanBase64 = String(fileBase64 || '')
    .replace(/^data:[^;]+;base64,/, '')
    .replace(/\s+/g, '')

  if (!cleanBase64 || cleanBase64.length < 100) {
    const err = new Error('Uploaded file appears empty.')
    err.statusCode = 400
    throw err
  }

  // ~14 MB base64 cap (~10.5 MB raw binary)
  if (cleanBase64.length > 14_500_000) {
    const err = new Error('File is too large. Please upload a PDF or photo under 10 MB.')
    err.statusCode = 413
    throw err
  }

  const apiKeys = getGeminiApiKeys({ excludeCoolingDown: true })
  if (apiKeys.length === 0) {
    const err = new Error('GEMINI_API_KEY is not configured on the server.')
    err.statusCode = 503
    throw err
  }

  const promptText = [
    'You are an expert Arabic academic document OCR and table parser for Jamiathul Hind Al Islamiyya (دليل الجامعة — الخطة الشهرية).',
    `Target Class context: ${className || 'Not specified'} | Expected Semester: ${semester} | Start Year: ${startYear}.`,
    'Carefully read the Arabic right-to-left (RTL) table in the attached PDF or image.',
    'IMPORTANT RTL TABLE RULES:',
    '1. The rightmost columns are usually "المادة" (Subject) and "الكتاب" (Kitab/Book).',
    '2. To their left are the monthly columns (e.g. ديسمبر, يناير, فبراير, مارس, أبريل, مايو OR يونيو, يوليو, أغسطس, سبتمبر, أكتوبر, نوفمبر). Note that Arabic tables read RIGHT-TO-LEFT, so match each cell strictly to its exact column header directly above it!',
    '3. If a page contains a partial table cut off at the top from a previous page AND a main complete table with title "الخطة الشهرية", extract ONLY the main complete table (or if all rows belong to one class table, extract all rows).',
    '4. For every non-empty, non-shaded cell:',
    '   - Split "من X إلى Y (NN صفحة)" cleanly into fromChapter="X", toChapter="Y", and totalPages=NN (integer).',
    '   - If a cell has no "من ... إلى ..." (for example "الطبيعيات" or "الإلهيات" or "جزء عم (25 صفحة)"), put the topic in both fromChapter and toChapter, and extract totalPages if shown.',
    '   - If a cell says "التكرار والامتحان" (even if split across lines like "التكرار والامتحا ن"), normalize it cleanly to "التكرار والامتحان", set isRevisionOrExam=true, and totalPages=0.',
    '   - Skip completely shaded/greyed/empty cells.',
    '5. Preserve accurate, crisp Arabic spelling without line-break artifacts (fix broken Arabic words across narrow columns like "الامتحا ن" -> "الامتحان").',
    'Return ONLY valid JSON matching the schema.',
  ].join('\n')

  const modelCandidates = [
    'gemini-3.5-flash-lite',
    'gemini-4-hydrogen',
    'gemini-3.1-flash-lite',
    'gemini-2.5-flash',
  ]
  let lastError = null

  for (const apiKey of apiKeys) {
    const ai = getGenAiClient(apiKey)

    for (const modelName of modelCandidates) {
      try {
        const isGemini4 = modelName.startsWith('gemini-4')
        const config = {
          temperature: 0.1,
          maxOutputTokens: 8192,
          responseMimeType: 'application/json',
          responseSchema: JAMIA_SYLLABUS_SCHEMA,
          ...(isGemini4
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
            : {}),
        }

        const response = await withTimeout(
          ai.models.generateContent({
            model: modelName,
            contents: [
              {
                role: 'user',
                parts: [
                  {
                    inlineData: {
                      mimeType: cleanMime === 'image/jpg' ? 'image/jpeg' : cleanMime,
                      data: cleanBase64,
                    },
                  },
                  { text: promptText },
                ],
              },
            ],
            config,
          }),
          45000,
          `jamia-parse:${modelName}`,
        )

        const rawJson = String(response.text || '')
          .trim()
          .replace(/^```(?:json)?\s*/i, '')
          .replace(/\s*```$/i, '')
          .trim()
        if (!rawJson) {
          throw new Error(`Empty response from ${modelName}`)
        }

        const parsed = JSON.parse(rawJson)
        const effectiveSemester =
          parsed.detectedSemester === 1 || parsed.detectedSemester === 2
            ? parsed.detectedSemester
            : Number(semester) === 1
              ? 1
              : 2

        const monthsSeen = new Map()
        const rawMonths = Array.isArray(parsed.months) ? parsed.months : []
        for (const m of rawMonths) {
          const mNum = detectArabicMonthNumber(m.monthNumber || m.monthNameArabic)
          if (!mNum) continue
          const mId = resolveMonthIdForSemester(mNum, effectiveSemester, startYear)
          const arMeta = ARABIC_MONTH_LOOKUP.find((item) => item.num === mNum)
          monthsSeen.set(mId, {
            monthNumber: mNum,
            monthNameArabic: String(m.monthNameArabic || arMeta?.ar || '').trim(),
            monthId: mId,
          })
        }

        const normalizedSubjects = []
        const rawSubjects = Array.isArray(parsed.subjects) ? parsed.subjects : []
        for (const subj of rawSubjects) {
          const subjectName = String(subj.subjectName || '')
            .replace(/[:：]+$/g, '')
            .replace(/\s+/g, ' ')
            .trim()
          const kitabName = String(subj.kitabName || '')
            .replace(/[:：]+$/g, '')
            .replace(/\s+/g, ' ')
            .trim()
          if (!subjectName && !kitabName) continue

          const monthlyPlans = []
          const rawPlans = Array.isArray(subj.monthlyPlans) ? subj.monthlyPlans : []
          for (const plan of rawPlans) {
            const mNum = detectArabicMonthNumber(plan.monthNumber || plan.monthNameArabic)
            if (!mNum) continue
            const monthId = resolveMonthIdForSemester(mNum, effectiveSemester, startYear)
            const arMeta = ARABIC_MONTH_LOOKUP.find((item) => item.num === mNum)
            const rawText = String(plan.rawText || '')
              .replace(/الامتحا\s+ن/g, 'الامتحان')
              .replace(/\s+/g, ' ')
              .trim()

            const isRevisionOrExam = Boolean(
              plan.isRevisionOrExam || /التكرار|الامتحان|مراجعة/.test(`${plan.fromChapter || ''} ${rawText}`),
            )

            let fromChapter = String(plan.fromChapter || '')
              .replace(/الامتحا\s+ن/g, 'الامتحان')
              .replace(/\s+/g, ' ')
              .trim()
            let toChapter = String(plan.toChapter || '')
              .replace(/الامتحا\s+ن/g, 'الامتحان')
              .replace(/\s+/g, ' ')
              .trim()

            if ((!fromChapter || !toChapter) && rawText) {
              const split = splitArabicRangeFallback(rawText)
              if (!fromChapter) fromChapter = split.fromChapter
              if (!toChapter) toChapter = split.toChapter
            }

            if (isRevisionOrExam) {
              if (!fromChapter) fromChapter = 'التكرار والامتحان'
              if (!toChapter) toChapter = 'التكرار والامتحان'
            }

            let totalPages = Number(plan.totalPages)
            if (!Number.isFinite(totalPages) || totalPages < 0) {
              totalPages = extractPageCountFallback(rawText)
            }
            if (totalPages === 0 && rawText && !isRevisionOrExam) {
              totalPages = extractPageCountFallback(rawText)
            }
            totalPages = Math.max(0, Math.min(1000, Math.round(totalPages)))

            if (!fromChapter && !toChapter && totalPages === 0 && !isRevisionOrExam) {
              continue
            }

            if (!monthsSeen.has(monthId)) {
              monthsSeen.set(monthId, {
                monthNumber: mNum,
                monthNameArabic: String(plan.monthNameArabic || arMeta?.ar || '').trim(),
                monthId,
              })
            }

            monthlyPlans.push({
              monthNumber: mNum,
              monthNameArabic: String(plan.monthNameArabic || arMeta?.ar || '').trim(),
              monthId,
              fromChapter,
              toChapter,
              totalPages,
              isRevisionOrExam,
              rawText,
            })
          }

          if (monthlyPlans.length > 0) {
            normalizedSubjects.push({
              subjectName: subjectName || kitabName,
              kitabName: kitabName || subjectName,
              monthlyPlans,
            })
          }
        }

        const sortedMonths = Array.from(monthsSeen.values()).sort((a, b) =>
          a.monthId.localeCompare(b.monthId),
        )

        return {
          modelUsed: modelName,
          detectedHeader: String(parsed.detectedHeader || '').trim(),
          detectedSemester: effectiveSemester,
          months: sortedMonths,
          subjects: normalizedSubjects,
        }
      } catch (err) {
        lastError = err
        const msg = err instanceof Error ? err.message : String(err || '')
        if (/API_KEY_INVALID|API key not valid|PERMISSION_DENIED/i.test(msg)) {
          markGeminiKeyInvalid(apiKey)
          break
        }
      }
    }
  }

  const finalErr = new Error(
    lastError instanceof Error ? lastError.message : 'Unable to extract syllabus from the uploaded file.',
  )
  finalErr.statusCode = 502
  throw finalErr
}
