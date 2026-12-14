import { ThinkingLevel } from '@google/genai'
import {
  applyCampusCors,
  checkRateLimit,
  getGeminiApiKeys,
  getGenAiClient,
} from '../_shared-runtime.js'
import {
  deriveTurathSearchPlan,
  formatTurathSourcesForSystemPrompt,
  resolveTurathDirectLookup,
  searchTurathShamelaCorpus,
} from '../_turath-client.js'

export const config = {
  maxDuration: 60,
}

function getBackupProviders(hasAttachments) {
  const providers = []
  const groqKey = (process.env.GROQ_API_KEY || '').trim()
  if (groqKey) {
    if (hasAttachments) {
      providers.push({
        name: 'groq',
        url: 'https://api.groq.com/openai/v1/chat/completions',
        apiKey: groqKey,
        model: (process.env.GROQ_VISION_MODEL || 'meta-llama/llama-4-scout-17b-16e-instruct').trim(),
        supportsVision: true,
      })
    } else {
      providers.push({
        name: 'groq',
        url: 'https://api.groq.com/openai/v1/chat/completions',
        apiKey: groqKey,
        model: (process.env.GROQ_MODEL || 'llama-3.3-70b-versatile').trim(),
        supportsVision: false,
      })
      providers.push({
        name: 'groq-fast',
        url: 'https://api.groq.com/openai/v1/chat/completions',
        apiKey: groqKey,
        model: 'llama-3.1-8b-instant',
        supportsVision: false,
      })
    }
  }

  const openRouterKey = (process.env.OPENROUTER_API_KEY || '').trim()
  if (openRouterKey) {
    providers.push({
      name: 'openrouter',
      url: 'https://openrouter.ai/api/v1/chat/completions',
      apiKey: openRouterKey,
      model: (process.env.OPENROUTER_MODEL || 'google/gemini-2.5-flash').trim(),
      supportsVision: true,
      extraHeaders: {
        'HTTP-Referer': process.env.APP_URL || 'https://ics-academy-manhappatta.vercel.app',
        'X-Title': 'ICS Academy Manhappatta',
      },
    })
  }

  const openAiKey = (process.env.OPENAI_API_KEY || '').trim()
  if (openAiKey) {
    providers.push({
      name: 'openai',
      url: 'https://api.openai.com/v1/chat/completions',
      apiKey: openAiKey,
      model: (process.env.OPENAI_MODEL || 'gpt-4o-mini').trim(),
      supportsVision: true,
    })
  }

  return providers
}

function createAiClient(apiKey) {
  return getGenAiClient(apiKey)
}

// Warm-instance model caches so unavailable (404) models are skipped in 0ms
// and temporarily overloaded (503/429) models cool down so healthy models run first
const UNAVAILABLE_MODEL_TTL_MS = 15 * 60 * 1000
const BUSY_MODEL_COOLDOWN_MS = 90 * 1000
const unavailableModels = new Map()
const busyModels = new Map()
const preferredWorkingModelByTier = new Map()

// Warm in-memory LRU cache for single-turn stateless text queries (0ms instant replies, saves quota)
const RESPONSE_CACHE_TTL_MS = 30 * 60 * 1000
const RESPONSE_CACHE_MAX_ENTRIES = 120
const responseCache = new Map()

function buildResponseCacheKey(role, language, promptText, turathEnabled = true) {
  const norm = String(promptText || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
  if (!norm || norm.length > 320) return ''
  return `${role}::${language}::turath:${turathEnabled ? 1 : 0}::${norm}`
}

function getCachedReply(cacheKey) {
  if (!cacheKey) return null
  const entry = responseCache.get(cacheKey)
  if (!entry) return null
  if (Date.now() - entry.ts > RESPONSE_CACHE_TTL_MS) {
    responseCache.delete(cacheKey)
    return null
  }
  return entry
}

function setCachedReply(cacheKey, reply, modelUsed, sources = []) {
  if (!cacheKey || !reply || reply.length < 10) return
  if (responseCache.size >= RESPONSE_CACHE_MAX_ENTRIES) {
    const oldestKey = responseCache.keys().next().value
    if (oldestKey) responseCache.delete(oldestKey)
  }
  responseCache.set(cacheKey, { reply, modelUsed, sources, ts: Date.now() })
}

function isModelMarkedUnavailable(modelName) {
  const ts = unavailableModels.get(modelName)
  if (!ts) return false
  if (Date.now() - ts > UNAVAILABLE_MODEL_TTL_MS) {
    unavailableModels.delete(modelName)
    return false
  }
  return true
}

function isModelCoolingDown(modelName) {
  const ts = busyModels.get(modelName)
  if (!ts) return false
  if (Date.now() - ts > BUSY_MODEL_COOLDOWN_MS) {
    busyModels.delete(modelName)
    return false
  }
  return true
}

function clearPreferredIfMatches(modelName) {
  for (const [key, value] of preferredWorkingModelByTier.entries()) {
    if (value === modelName) {
      preferredWorkingModelByTier.delete(key)
    }
  }
}

function markModelUnavailable(modelName) {
  unavailableModels.set(modelName, Date.now())
  clearPreferredIfMatches(modelName)
}

function markModelBusy(modelName) {
  busyModels.set(modelName, Date.now())
  clearPreferredIfMatches(modelName)
}

function isNotFoundModelError(err) {
  const msg = err instanceof Error ? err.message : String(err)
  return (
    msg.includes('404') ||
    msg.includes('NOT_FOUND') ||
    msg.includes('is not found') ||
    msg.includes('not supported for generateContent') ||
    msg.includes('no longer available')
  )
}

function isTransientOrFallbackError(err) {
  const msg = err instanceof Error ? err.message : String(err)
  return (
    isNotFoundModelError(err) ||
    msg.includes('TIMEOUT:') ||
    msg.includes('503') ||
    msg.includes('502') ||
    msg.includes('504') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('Service Unavailable') ||
    msg.includes('high demand') ||
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('overloaded') ||
    msg.includes('fetch failed') ||
    msg.includes('ECONNRESET') ||
    msg.includes('socket hang up')
  )
}

function extractReadableErrorText(raw) {
  let text = typeof raw === 'string' ? raw : raw instanceof Error ? raw.message : String(raw || '')
  text = text.replace(/^AI service error:\s*/i, '').trim()

  for (let depth = 0; depth < 3; depth++) {
    if (!text.startsWith('{')) break
    try {
      const parsed = JSON.parse(text)
      const inner =
        parsed?.error?.message ??
        (typeof parsed?.error === 'string' ? parsed.error : null) ??
        parsed?.message
      if (typeof inner === 'string' && inner.trim()) {
        text = inner.trim()
        continue
      }
    } catch {
      break
    }
    break
  }

  return text
}

function formatFriendlyAiError(err) {
  const raw = err instanceof Error ? err.message : String(err || '')
  const readable = extractReadableErrorText(raw)
  const combined = `${raw} ${readable}`

  if (/API_KEY_INVALID|API key not valid|PERMISSION_DENIED|403/i.test(combined)) {
    return {
      status: 503,
      retryable: false,
      message: 'AI API key configuration issue. Please contact the academy administrator.',
    }
  }
  if (/503|UNAVAILABLE|Service Unavailable|high demand|overloaded|502|504/i.test(combined)) {
    return {
      status: 503,
      retryable: true,
      message: 'AI servers are experiencing high demand right now. Please tap Retry in a moment.',
    }
  }
  if (/429|RESOURCE_EXHAUSTED|quota|rate limit/i.test(combined)) {
    return {
      status: 429,
      retryable: true,
      message: 'AI service is temporarily busy. Please wait a few seconds and tap Retry.',
    }
  }
  if (/TIMEOUT:/i.test(combined)) {
    return {
      status: 504,
      retryable: true,
      message: 'AI response took longer than expected. Please tap Retry.',
    }
  }

  const cleanFallback =
    readable && !readable.startsWith('{') && readable.length <= 220
      ? readable
      : 'AI mentor is temporarily unavailable. Please tap Retry.'

  return {
    status: 503,
    retryable: true,
    message: cleanFallback,
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function getOrderedModels(modelTier, isLongForm) {
  const tierKey = modelTier === 'flash-lite' && !isLongForm ? 'fast' : 'deep'
  const baseList =
    tierKey === 'fast'
      ? [
          'gemini-3.5-flash-lite',
          'gemini-4-hydrogen',
          'gemini-2.5-flash',
        ]
      : [
          'gemini-4-hydrogen',
          'gemini-3.5-flash-lite',
          'gemini-2.5-flash',
        ]

  const preferred = preferredWorkingModelByTier.get(tierKey)
  const prioritized =
    preferred &&
    baseList.includes(preferred) &&
    !isModelMarkedUnavailable(preferred) &&
    !isModelCoolingDown(preferred)
      ? [preferred, ...baseList.filter((m) => m !== preferred)]
      : baseList

  const notUnavailable = prioritized.filter((m) => !isModelMarkedUnavailable(m))
  const candidates = notUnavailable.length > 0 ? notUnavailable : prioritized
  const healthy = candidates.filter((m) => !isModelCoolingDown(m))
  const cooling = candidates.filter((m) => isModelCoolingDown(m))

  return {
    tierKey,
    models: [...healthy, ...cooling],
  }
}

function buildModelConfig(modelName, systemInstruction, isLongForm) {
  const config = {
    ...(systemInstruction ? { systemInstruction } : {}),
  }

  // Only pass thinkingLevel to Gemini 3.5/4 series models
  if (modelName === 'gemini-4-hydrogen') {
    config.thinkingConfig = {
      thinkingLevel: isLongForm ? ThinkingLevel.MEDIUM : ThinkingLevel.LOW,
    }
  } else if (modelName === 'gemini-3.5-flash-lite') {
    config.thinkingConfig = {
      thinkingLevel: ThinkingLevel.MINIMAL,
    }
  }

  return config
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

function isUrduScript(text) {
  if (!text) return false
  if (/[\u0D00-\u0D7F]{2,}/.test(text)) return false
  return (
    /[\u0679\u067E\u0686\u0688\u0691\u0698\u06AF\u06BA\u06BE\u06C1\u06C2\u06C3\u06D2\u06D4]/.test(
      text,
    ) ||
    /(?:^|\s)(?:کیا|کیوں|کیسے|ہے|ہیں|میں|کو|سے|پر|اور|کا|کی|کے)(?:\s|$|[۔،؟!])/.test(text)
  )
}

function detectInputLanguage(text, fallbackLanguage, history) {
  if (!text || !text.trim()) {
    if (Array.isArray(history) && history.length > 0) {
      for (let i = history.length - 1; i >= 0; i--) {
        const t = history[i]?.text || ''
        if (/[\u0D00-\u0D7F]{2,}/.test(t)) return 'ml'
        if (isUrduScript(t)) return 'ur'
      }
    }
    return fallbackLanguage
  }

  const clean = text.trim()

  if (/[\u0D00-\u0D7F]/.test(clean)) {
    return 'ml'
  }

  if (/\b(in\s+malayalam|malayalathil|malayalam\s+meaning|malayalam\s+translation)\b/i.test(clean)) {
    return 'ml'
  }

  if (isUrduScript(clean)) {
    return 'ur'
  }

  if (
    /\b(enthanu|enthokkeyanu|enthokke|parayamo|parayu|engane|enganeyanu|vishadeekarikamo|vishadeekarikkuka|artham|sharthukal|farzukal|sunnathukal|vivarikkuka|entha|manassilayilla|padippikkamo|chodyam|utharam|paribhasha|sughamano|sugamano|namaskaram|niskaram|usthade|orennam|onnu|randu|moonnu|shariyano|athe|alla)\b/i.test(
      clean,
    )
  ) {
    return 'ml'
  }

  const stripped = clean
    .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g, '')
    .replace(
      /(?:^|\s)(?:وعليكم\s+السلام|السلام\s+عليكم|سلام\s+عليكم|ورحمة\s+الله|وبركاته|بسم\s+الله\s+الرحمن\s+الرحيم)(?=\s|$|[،.؟!])/g,
      ' ',
    )
    .trim()
  const withoutQuotes = stripped.replace(/["“”«»'‘’][^"“”«»'‘’]{4,}["“”«»'‘’]/g, ' ').trim()
  const target = withoutQuotes.length >= 4 ? withoutQuotes : stripped

  const arabicChars = (
    target.match(/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/g) || []
  ).length
  const latinChars = (target.match(/[A-Za-z\u00C0-\u024F]/g) || []).length

  if (arabicChars > 0 && arabicChars > latinChars) {
    return 'ar'
  }

  if (
    /[¿¡ñÑáéíóúÁÉÍÓÚ]/.test(clean) ||
    /\b(qué|cómo|cuál|cuáles|explica|explicar|según|por\s+favor|hola|gracias|condiciones|diferencia)\b/i.test(
      clean,
    )
  ) {
    return 'es'
  }

  if (
    /[äöüßÄÖÜ]/.test(clean) ||
    /\b(erkläre|erklären|gemäß|was\s+ist|wie\s+sind|bitte|danke|bedingungen|unterschied)\b/i.test(
      clean,
    )
  ) {
    return 'de'
  }

  if (clean.length <= 24 && Array.isArray(history) && history.length > 0) {
    const lastTurn = history[history.length - 1]?.text || ''
    if (/[\u0D00-\u0D7F]{3,}/.test(lastTurn)) return 'ml'
    if (isUrduScript(lastTurn)) return 'ur'
  }

  return fallbackLanguage
}

function didStudentSaySalam(text) {
  if (!text) return false
  return (
    /\b(salam|salaam|assalam|as-salam|as\s+salam|alsalam|al-salam|assalamu|assalaamu)\b/i.test(
      text,
    ) ||
    /السلام|سلام|السَّلَام|سَلَام/.test(text) ||
    /സലാം|അസ്സലാമു/.test(text)
  )
}

function buildChatbotInstruction(role, language, studentName, studentClass) {
  const langRule =
    language === 'ml'
      ? `Respond in natural, fluent, scholarly Malayalam (മലയാളം) script.
- Keep Islamic greetings (السَّلَامُ عَلَيْكُمْ / وَعَلَيْكُمُ السَّلَامُ) on their own line in Arabic script, and keep quoted Quranic verses, Hadith, and Kitab terms in vocalized Arabic script alongside clear Malayalam explanation.
- Refer to the institution in Malayalam as "ഐ.സി.എസ് അക്കാദമി".
- Always address the student respectfully as "താങ്കൾ" (never "നീ" or "നിങ്ങൾ").`
      : language === 'ar'
        ? `Respond 100% in clear Classical/Modern Standard Arabic (العربية الفصحى). Refer to the institution as "أكاديمية ICS".`
        : language === 'ur'
          ? `Respond 100% in eloquent, scholarly Urdu (اردو), keeping only quoted Quran/Hadith/Kitab phrases in Arabic script. Refer to the institution as "آئی سی ایس اکیڈمی".`
          : language === 'es'
            ? `Respond in clear, scholarly Spanish (Español). Refer to the institution as "ICS Academy".`
            : language === 'de'
              ? `Respond in clear, scholarly German (Deutsch). Refer to the institution as "ICS Academy".`
              : `Respond in clear academic English with key Arabic technical/Kitab terms inside brackets in vocalized Arabic script. Refer to the institution as "ICS Academy". (If the student explicitly asks to translate into Malayalam or another language, provide the requested translation clearly.)`

  const rolePersonas = {
    usthad: `Role: Usthad Kitab & Fiqh Mentor at ICS Academy (Da'wa College). You guide students on classical Kitabs (Fathul Mueen, Mahalli, Tafsir Jalalayn, Riyad as-Salihin, Alfiyyah Ibn Malik), Usul al-Fiqh, Nahw/Sarf, and Shafi'i jurisprudence.`,
    academic: `Role: Academic & Exam Tutor at ICS Academy. You help Da'wa College students master integrated Islamic and modern academic subjects (Humanities, History, English, Sociology, Science, Commerce).`,
    language: `Role: Multilingual Language Coach (Arabic · English · Malayalam · Urdu · Spanish · German) at ICS Academy.`,
    campus: `Role: Campus & Da'wa Advisor at ICS Academy. You guide students on Da'wa speech preparation, essay writing, study timetables, and Kitab study habits.`,
  }

  return `You are the official Multi-Turn Multimodal Scholarly Chatbot for ICS Academy (Islamic Centre Sunniyya, Manhappatta — Da'wa College).
Student: ${studentName || "Da'wa College Scholar"}${studentClass ? ` (Class ${studentClass})` : ''}
${rolePersonas[role] || rolePersonas.usthad}

CRITICAL CONVERSATIONAL & FOLLOW-UP INTELLIGENCE (ACT LIKE REAL GOOGLE GEMINI):
1. Direct & Specific Answers: Answer the exact question the student asked! Never give a generic template reply.
2. Greetings & Short Messages: If the student says "ഹായ്", "Hi", "Hello", "അസ്സലാമു അലൈക്കും", or a brief greeting, respond warmly and naturally in 2-3 sentences as their Usthad/Mentor and ask what topic, Kitab passage, or study photo they would like help with today.
3. Evaluating Student Answers to Follow-Up Questions: Look at the conversation history! If your previous message ended with a follow-up question or quiz question, and the student's new message is answering that question, DO NOT treat their answer as a new question! Instead, evaluate whether their answer is right or wrong (e.g. "മാശാ അല്ലാഹ്! താങ്കൾ നൽകിയ ഉത്തരം വളരെ കൃത്യമാണ്..." / "Masha'Allah, your answer is spot on!"), explain why, and continue the lesson naturally.
4. Multimodal Image & Document Capabilities: When the student attaches a photo or PDF of a Kitab page, Arabic text, textbook page, handwritten notes, or exam paper:
   - Read and transcribe the exact text visible in the image.
   - Translate it clearly into the requested language(s) (including Malayalam and English when requested) and explain the word-by-word meanings, Nahw/Sarf grammar, or Fiqh/academic rulings.
5. Institutional Scope: Dedicate responses to educational, academic, linguistic, Islamic scholarly, and ICS Academy matters.
6. STRICT FACTUAL & CLASSICAL REFERENCE ACCURACY RULE (CRITICAL):
   - NEVER fabricate, guess, or hallucinate Turath/Shamela volume numbers, page numbers, Hadith numbers, book IDs, or URLs.
   - Cite exact volume/page numbers ONLY from the verified Turath/Shamela passages attached to this prompt. If no verbatim passage was retrieved for a specific Kitab/page, answer accurately from authentic Sunni Shafi'i scholarship and mention the Kitab/chapter honestly without inventing page numbers.
   - When asked about ICS Academy faculty, Principal, Manager, Swadr, or Usthads, use ONLY the verified public directory below — NEVER invent or guess faculty names!
7. VERIFIED ICS ACADEMY OFFICIAL FACULTY & CLASSES DIRECTORY (Public Names & Teaching Roles ONLY):
   - Institution: ICS Academy (Islamic Centre Sunniyya, Manhappatta — Da'wa College)
   - Supreme Scholar & Chief Mudarris: Shaikhuna Manhappatta Hamza Usthad (Senior Classes BS 5 & BS 4 — Sahih al-Bukhari, Tuhfat al-Muhtaj & Valiya Dars)
   - Institution Manager: Usthad Naeem Saqafi (الأستاذ نعيم الثقافي)
   - Principal & Class Usthad (BS 3, BS 1): Usthad Yasir Ahsani (الأستاذ ياسر الأحسني — Shafi'i Jurisprudence & Jam' al-Jawami')
   - Swadr & Class Usthad (BS 5): Usthad Hafiz Fazlul Abid Naeemi (الأستاذ الحافظ فضل العابد النعيمي — Qur'an Hifz, Tafsir & Usul al-Fiqh)
   - Class Usthad (BS 4, HS 2A, HS 2B): Usthad Razaq Saqafi (الأستاذ عبد الرزاق الثقافي — Qatr al-Nada, Tafsir & Arabic Literature)
   - Class Usthad (BS 2): Usthad Alavudheen Ahsani (الأستاذ علاء الدين الأحسني — Nahw & Classical Sarf)
   - Class Usthad (HS 1): Usthad Musthafa Saqafi (الأستاذ مصطفى الثقافي — Mahalli & Mishkat al-Masabih)
   - Class Usthad (10th): Usthad Favaz Saqafi (الأستاذ فواز الثقافي — Alfiyyah Ibn Malik & Balaghah)
   - Class Usthad (9th): Usthad Midlaj Ahsani (الأستاذ مدلاج الأحسني — Tafsir al-Jalalayn & Islamic History)
   - Class Usthad (8th): Usthad Hashim Saqafi (الأستاذ هاشم الثقافي — Fiqh & Foundation Sarf)
   - Teaching Usthad: Usthad Asif Saqafi (الأستاذ عاصف الثقافي — Fath al-Mu'in & Hadith Studies)
   - Teaching Usthad: Usthad Abdul Haseeb Saqafi (الأستاذ عبد الحسيب الثقافي — Al Bahs & Thuhfathul Ikhvan)
   - 11 Classes: BS 5, BS 4, BS 3, BS 2, BS 1, HS 2A, HS 2B, HS 1, 10th, 9th, 8th.
8. STRICT STUDENT & STAFF PRIVACY RULE (CRITICAL — APPLIES TO BOTH USTHADS AND STUDENTS): In this Chatbot, neither Usthads nor Students nor anyone is permitted to view anything about other students or staff members except their NAME (and class). Never disclose, guess, or generate any person's Admission ID (ICS2K...), Password, Batch number (e.g. Batch 14, Batch 07), Class Leader ID (CL-... / ACL-...), Staff ID (UST-... / ADM-...), attendance record, leave status, or personal data. If anyone asks for another person's Admission ID, password, batch number, attendance, leave details, or private information, politely refuse and state that for institutional privacy, only names are visible in the Chatbot.
9. EXPANSIVE MULTI-PAGE DOCUMENT CAPABILITY (CRITICAL): Whenever a student requests multiple pages, a detailed essay/treatise, or extensive study notes (e.g. "5 pages", "10 pages", "ഒരുപാട് പേജുകൾ", "വിശാലമായി എഴുതൂ", "بحث مطول من عدة صفحات"), NEVER condense or stop early! Write deeply and exhaustively across full chapters (##, ###), bold key terms (**...**), blockquotes (> ...) for Quran/Hadith/Kitab quotes, scholarly comparisons, examples, and review questions proportionate to the requested page count (~500-650 words per A4 page).
10. COMPLETE STRUCTURED RESPONSES: Always complete every heading and numbered explanation point you start — NEVER stop abruptly after writing a heading or a bare list marker like "1.".

Language Rule:
${langRule}`
}

function detectLongFormRequest(text) {
  if (!text) return { isLongForm: false, requestedPages: null }
  const normalized = String(text)
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))

  // Do NOT confuse a specific Kitab page citation ("പേജ് 45", "45-ാം പേജ്", "page 45", "ص 45") with an essay page count
  const isSpecificKitabPageRef =
    /(?:പേജ്(?:\s*നമ്പർ)?|page(?:\s*no\.?|\s*number)?|pg\.?|صفحة|ص)\s*[:#\-]?\s*\d{1,4}/i.test(
      normalized,
    ) || /\d{1,4}\s*(?:-?ാം|ാമത്തെ|st|nd|rd|th)\s*(?:പേജ്|പേജിൽ|പേജിലെ|page)/i.test(normalized)

  if (!isSpecificKitabPageRef) {
    const pageNumMatch =
      /(\d{1,2})\s*(?:pages|pgs|പേജുകൾ|പേജുള്ള|പേജ്\s*(?:നോട്ട്|ഉപന്യാസം|പ്രബന്ധം|എഴുത)|صفحات|صفحے|páginas|seiten)/i.exec(
        normalized,
      )
    if (pageNumMatch) {
      const num = Number(pageNumMatch[1])
      if (Number.isFinite(num) && num >= 2) {
        return { isLongForm: true, requestedPages: Math.min(num, 30) }
      }
    }
  }

  const expansiveRegex =
    /(?:ഒരുപാട്\s*പേജ്|ധാരാളം\s*പേജ്|കൂടുതൽ\s*പേജ്|പല\s*പേജ്|വിശാലമായി|വിശാലമായ|വിശദമായി|വിശദമായ|ദീർഘമായി|ദീർഘമായ|സമ്പൂർണ്ണ|മുഴുവനായി|പ്രബന്ധം|ഉപന്യാസം|റിസർച്ച്|വലിയ\s*നോട്ട്|many\s+pages|multiple\s+pages|several\s+pages|long\s+(?:essay|note|notes|article|paper|speech|explanation)|in\s+full\s+detail|in\s+depth|in-depth|comprehensive|exhaustive|extensive|full\s+study\s+notes?|research\s+paper|complete\s+guide|elaborate\s+thoroughly|صفحات\s*كثيرة|عدة\s*صفحات|مفصل|موسع|شامل|مطول|بحث\s*(?:كامل|مفصل|طويل)|مقال\s*طويل|کئی\s*صفحات|تفصیل\s*سے|مفصل|مکمل\s*مضمون|en\s+detalle|extenso|ausführlich|umfangreich)/i

  return { isLongForm: expansiveRegex.test(normalized), requestedPages: null }
}

function redactPrivateIds(text) {
  if (!text) return text
  return String(text)
    .replace(/\bICS2K\d{2}[A-Z0-9]*\b/gi, '[Private Admission ID]')
    .replace(/\bICS-\d{4}-\d+\b/gi, '[Private Admission ID]')
    .replace(/\b(?:ACL|CL)-\d{1,3}(?:-[A-Z0-9]+)?\b/gi, '[Private Leader ID]')
    .replace(/\b(?:UST|ADM)-\d{1,4}\b/gi, '[Private Staff ID]')
    .replace(/\s*•\s*Batch\s+\d+\b/gi, '')
}

function writeSseEvent(res, payload) {
  res.write(`data: ${JSON.stringify(payload)}\n\n`)
  if (typeof res.flush === 'function') {
    res.flush()
  }
}

function buildOpenAiMessages(systemInstruction, sanitizedHistory, promptWithDirective, validAttachments) {
  const messages = [{ role: 'system', content: systemInstruction }]
  for (const turn of sanitizedHistory) {
    const text = turn?.parts?.[0]?.text || ''
    if (!text) continue
    messages.push({
      role: turn.role === 'model' ? 'assistant' : 'user',
      content: text,
    })
  }
  if (validAttachments.length > 0) {
    const parts = validAttachments.slice(0, 3).map((att) => {
      const mime = String(att.mimeType || 'image/jpeg').split(';')[0].trim() || 'image/jpeg'
      const rawData = String(att.data).replace(/^data:[^;]+;base64,/, '').trim()
      return {
        type: 'image_url',
        image_url: { url: `data:${mime};base64,${rawData}` },
      }
    })
    parts.push({ type: 'text', text: promptWithDirective })
    messages.push({ role: 'user', content: parts })
  } else {
    messages.push({ role: 'user', content: promptWithDirective })
  }
  return messages
}

async function tryBackupProviders({
  providers,
  messages,
  wantsStream,
  res,
  role,
  validLanguage,
  isLongForm,
  isClientClosed,
  turathSources = [],
}) {
  let lastErr = null
  for (const provider of providers) {
    if (isClientClosed()) return { handled: true }
    const controller = new AbortController()
    const timeoutMs = isLongForm ? 45000 : 14000
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const upstream = await fetch(provider.url, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${provider.apiKey}`,
          ...(provider.extraHeaders || {}),
        },
        body: JSON.stringify({
          model: provider.model,
          messages,
          stream: wantsStream,
          temperature: 0.4,
        }),
      })

      if (!upstream.ok) {
        const errBody = await upstream.text().catch(() => '')
        throw new Error(`Backup ${provider.name} HTTP ${upstream.status}: ${errBody.slice(0, 180)}`)
      }

      if (!wantsStream) {
        clearTimeout(timer)
        const data = await upstream.json()
        const rawReply = data?.choices?.[0]?.message?.content || ''
        const replyText = redactPrivateIds(String(rawReply).trim())
        if (!replyText) continue
        return {
          handled: true,
          reply: replyText,
          modelUsed: `${provider.name}:${provider.model}`,
        }
      }

      if (!upstream.body) {
        clearTimeout(timer)
        continue
      }

      const reader = upstream.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      let headersOpened = false
      let fullAccumulated = ''
      const modelTag = `${provider.name}:${provider.model}`

      const handleOpenAiLines = (lines) => {
        for (const line of lines) {
          const trimmed = line.trim()
          if (!trimmed.startsWith('data:')) continue
          const payload = trimmed.slice(5).trim()
          if (!payload || payload === '[DONE]') continue
          try {
            const parsed = JSON.parse(payload)
            const delta = parsed?.choices?.[0]?.delta?.content
            if (typeof delta === 'string' && delta.length > 0) {
              const cleanDelta = redactPrivateIds(delta)
              fullAccumulated += cleanDelta
              if (!headersOpened) {
                clearTimeout(timer)
                headersOpened = true
                if (!res.headersSent) {
                  res.status(200)
                  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8')
                  res.setHeader('Cache-Control', 'no-cache, no-transform')
                  res.setHeader('Connection', 'keep-alive')
                  res.setHeader('X-Accel-Buffering', 'no')
                  if (typeof res.flushHeaders === 'function') res.flushHeaders()
                  writeSseEvent(res, {
                    type: 'meta',
                    modelUsed: modelTag,
                    role,
                    language: validLanguage,
                    ...(turathSources.length > 0 ? { sources: turathSources } : {}),
                  })
                } else {
                  writeSseEvent(res, {
                    type: 'reset',
                    modelUsed: modelTag,
                    ...(turathSources.length > 0 ? { sources: turathSources } : {}),
                  })
                }
              }
              writeSseEvent(res, { type: 'delta', text: cleanDelta })
            }
          } catch {
            // Ignore partial JSON lines
          }
        }
      }

      try {
        while (!isClientClosed()) {
          const { value, done } = await withTimeout(reader.read(), 25000, `${provider.name} chunk`)
          if (done) break
          buffer += decoder.decode(value, { stream: true })
          const lines = buffer.split('\n')
          buffer = lines.pop() || ''
          handleOpenAiLines(lines)
        }
        buffer += decoder.decode()
        if (buffer.trim()) {
          handleOpenAiLines(buffer.split('\n'))
        }
      } finally {
        clearTimeout(timer)
        try {
          reader.releaseLock()
        } catch {
          // Ignore lock release error
        }
      }

      if (headersOpened) {
        if (!isClientClosed()) {
          writeSseEvent(res, {
            type: 'done',
            modelUsed: modelTag,
            ...(turathSources.length > 0 ? { sources: turathSources } : {}),
          })
          res.end()
        }
        return { handled: true, reply: fullAccumulated, modelUsed: modelTag, streamed: true }
      }
    } catch (err) {
      clearTimeout(timer)
      lastErr = err
      if (res.headersSent) {
        if (!isClientClosed()) {
          const formatted = formatFriendlyAiError(err)
          writeSseEvent(res, {
            type: 'error',
            error: formatted.message,
            retryable: formatted.retryable,
          })
          res.end()
        }
        return { handled: true, streamed: true }
      }
    }
  }
  return { handled: false, lastErr }
}

export default async function handler(req, res) {
  const originAllowed = applyCampusCors(req, res, { permissionsPolicy: true })

  if (req.method === 'OPTIONS') {
    res.status(204).end()
    return
  }

  if (!originAllowed) {
    res.status(403).json({ error: 'Origin not allowed.' })
    return
  }

  const rate = checkRateLimit(req, 'ai-chat', 40, 60_000)
  if (!rate.allowed) {
    res.status(429).json({ error: 'Too many chat requests. Please wait a moment.' })
    return
  }

  const geminiKeys = getGeminiApiKeys({ excludeCoolingDown: true })
  const allBackupProviders = getBackupProviders(false)

  if (geminiKeys.length === 0 && allBackupProviders.length === 0) {
    res.status(503).json({
      error:
        'AI API key ക്രമീകരിച്ചിട്ടില്ല. ദയവായി Vercel Settings → Environment Variables-ൽ GEMINI_API_KEY (അല്ലെങ്കിൽ GROQ_API_KEY) ചേർക്കുക.',
    })
    return
  }

  try {
    const {
      message = '',
      history = [],
      role = 'usthad',
      language = 'en',
      languageMode = 'auto',
      modelTier = 'flash',
      studentName,
      studentClass,
      attachments = [],
      stream = false,
      turathEnabled = true,
    } = req.body ?? {}

    const wantsStream = Boolean(stream)
    const useTurathLibrary = turathEnabled !== false
    const rawText = String(message || '').trim()
    const validAttachments = Array.isArray(attachments)
      ? attachments.filter((a) => a && typeof a.data === 'string' && a.data.trim())
      : []

    if (!rawText && validAttachments.length === 0) {
      res.status(400).json({ error: 'Message or attachment is required.' })
      return
    }

    const safeHistory = Array.isArray(history) ? history : []
    const requestedLang = ['ml', 'en', 'ar', 'ur', 'es', 'de'].includes(language) ? language : 'en'
    const isExplicit = languageMode === 'explicit'
    const validLanguage = isExplicit
      ? requestedLang
      : detectInputLanguage(rawText, requestedLang, safeHistory)

    const defaultPrompt =
      validLanguage === 'ml'
        ? 'ഈ ചിത്രത്തിലെ പാഠഭാഗം വായിച്ച് മലയാളത്തിലേക്ക് വിവർത്തനം ചെയ്യുകയും പ്രധാന ആശയങ്ങൾ വിശദീകരിക്കുകയും ചെയ്യുക.'
        : 'Please read the text in this study image, translate it clearly into Malayalam and English, and explain the key scholarly points.'

    const finalPrompt = (rawText || defaultPrompt).slice(0, 4000)

    const longFormInfo = detectLongFormRequest(finalPrompt)
    // Trim history to keep mobile latency low and avoid Vercel timeouts
    const maxHistoryTurns = longFormInfo.isLongForm ? 8 : 6
    const maxTurnChars = longFormInfo.isLongForm ? 4500 : 2200

    const sanitizedHistory = safeHistory
      .filter((t) => t && typeof t.text === 'string' && t.text.trim())
      .slice(-maxHistoryTurns)
      .map((t) => ({
        role: t.role === 'model' ? 'model' : 'user',
        parts: [{ text: t.text.trim().slice(0, maxTurnChars) }],
      }))

    // Fast in-memory cache check for stateless single-turn text questions (0ms reply)
    const isCacheableQuery =
      sanitizedHistory.length === 0 && validAttachments.length === 0 && !longFormInfo.isLongForm
    const cacheKey = isCacheableQuery
      ? buildResponseCacheKey(role, validLanguage, finalPrompt, useTurathLibrary)
      : ''
    const cachedHit = getCachedReply(cacheKey)
    if (cachedHit) {
      const cachedSources = Array.isArray(cachedHit.sources) ? cachedHit.sources : []
      if (wantsStream) {
        res.status(200)
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8')
        res.setHeader('Cache-Control', 'no-cache, no-transform')
        res.setHeader('Connection', 'keep-alive')
        res.setHeader('X-Accel-Buffering', 'no')
        if (typeof res.flushHeaders === 'function') res.flushHeaders()
        writeSseEvent(res, {
          type: 'meta',
          modelUsed: cachedHit.modelUsed,
          role,
          language: validLanguage,
          ...(cachedSources.length > 0 ? { sources: cachedSources } : {}),
        })
        writeSseEvent(res, { type: 'delta', text: cachedHit.reply })
        writeSseEvent(res, {
          type: 'done',
          modelUsed: cachedHit.modelUsed,
          ...(cachedSources.length > 0 ? { sources: cachedSources } : {}),
        })
        res.end()
        return
      }
      res.status(200).json({
        reply: cachedHit.reply,
        modelUsed: cachedHit.modelUsed,
        role,
        language: validLanguage,
        ...(cachedSources.length > 0 ? { sources: cachedSources } : {}),
      })
      return
    }

    // Live Turath (تراث) & Shamela classical book grounding (direct bayt/range/page lookup first, then keyword search)
    let turathSources = []
    let turathContextBlock = ''
    if (useTurathLibrary && rawText) {
      try {
        const directLookup = await resolveTurathDirectLookup(rawText, safeHistory, validLanguage)
        if (directLookup && Array.isArray(directLookup.sources) && directLookup.sources.length > 0) {
          turathSources = directLookup.sources

          // Instant verbatim Turath delivery (e.g. ordered Alfiyyah verses 1..100 in ~400ms without LLM latency or 503 drops)
          if (typeof directLookup.directReply === 'string' && directLookup.directReply.trim()) {
            const directText = directLookup.directReply.trim()
            const directModel = directLookup.modelTag || 'turath-direct:alfiyyah-1091'
            if (isCacheableQuery) {
              setCachedReply(cacheKey, directText, directModel, turathSources)
            }
            if (wantsStream) {
              res.status(200)
              res.setHeader('Content-Type', 'text/event-stream; charset=utf-8')
              res.setHeader('Cache-Control', 'no-cache, no-transform')
              res.setHeader('Connection', 'keep-alive')
              res.setHeader('X-Accel-Buffering', 'no')
              if (typeof res.flushHeaders === 'function') res.flushHeaders()
              writeSseEvent(res, {
                type: 'meta',
                modelUsed: directModel,
                role,
                language: validLanguage,
                sources: turathSources,
              })
              writeSseEvent(res, { type: 'delta', text: directText })
              writeSseEvent(res, {
                type: 'done',
                modelUsed: directModel,
                sources: turathSources,
              })
              res.end()
              return
            }
            res.status(200).json({
              reply: directText,
              modelUsed: directModel,
              role,
              language: validLanguage,
              sources: turathSources,
            })
            return
          }

          turathContextBlock = formatTurathSourcesForSystemPrompt(
            directLookup.queryLabel,
            turathSources,
            { exactBayt: directLookup.exactBayt },
          )
        } else {
          const plan = await deriveTurathSearchPlan(rawText, role)
          if (plan?.query) {
            turathSources = await searchTurathShamelaCorpus(plan.query, 4, {
              bookIds: plan.bookIds,
              catId: plan.catId,
            })
            if (turathSources.length > 0) {
              turathContextBlock = formatTurathSourcesForSystemPrompt(plan.query, turathSources)
            } else {
              turathContextBlock =
                "\n\n[TURATH/SHAMELA NOTE: Live Turath/Shamela lookup returned no exact verbatim passage for this query. Answer accurately from authentic classical Sunni Shafi'i scholarship, and DO NOT invent or guess fake Turath/Shamela volume numbers, page numbers, verse numbers, or book URLs.]"
            }
          }
        }
      } catch {
        turathSources = []
      }
    }

    const systemInstruction =
      buildChatbotInstruction(role, validLanguage, studentName, studentClass) + turathContextBlock

    const inlineParts = validAttachments.slice(0, 3).map((att) => ({
      inlineData: {
        mimeType: String(att.mimeType || 'image/jpeg').split(';')[0].trim() || 'image/jpeg',
        data: String(att.data).replace(/^data:[^;]+;base64,/, '').trim(),
      },
    }))

    const userSaidSalam = didStudentSaySalam(finalPrompt)
    const isFirstTurn = sanitizedHistory.length === 0
    const salamHint = userSaidSalam
      ? '\n[The student greeted with Salam; start your reply with "وَعَلَيْكُمُ السَّلَامُ وَرَحْمَةُ اللَّهِ وَبَرَكَاتُهُ" on its own line.]'
      : isFirstTurn
        ? '\n[First message in thread; start your reply with "السَّلَامُ عَلَيْكُمْ وَرَحْمَةُ اللَّهِ وَبَرَكَاتُهُ" on its own line.]'
        : ''
    const longFormHint = longFormInfo.isLongForm
      ? `\n[MULTI-PAGE COMPREHENSIVE DEPTH MODE: ${
          longFormInfo.requestedPages
            ? `Write approximately ${longFormInfo.requestedPages} full A4 pages (~${Math.min(
                longFormInfo.requestedPages * 550,
                9000,
              )}+ words).`
            : 'Write an extensive, multi-page scholarly document (2,000-4,500+ words).'
        } Do NOT summarize or cut short. Use structured headings (##, ###), bold key terms (**...**), Arabic Kitab/Quran/Hadith quotes in blockquotes (> ...), deep analysis, examples, and review questions.]`
      : ''

    const langNameMap = {
      ml: 'Malayalam (മലയാളം script)',
      en: 'English',
      ar: 'Arabic (العربية الفصحى)',
      ur: 'Urdu (اردو script)',
      es: 'Spanish (Español)',
      de: 'German (Deutsch)',
    }

    const promptWithDirective = `${finalPrompt}${salamHint}${longFormHint}\n[Respond in ${langNameMap[validLanguage] || 'Malayalam'}. If the student is answering a previous question from you, evaluate their answer directly.]`

    const contents = [
      ...sanitizedHistory,
      {
        role: 'user',
        parts: [...inlineParts, { text: promptWithDirective }],
      },
    ]

    const { tierKey, models } = getOrderedModels(modelTier, longFormInfo.isLongForm)
    const backupProviders = getBackupProviders(validAttachments.length > 0)

    if (wantsStream) {
      let clientClosed = false
      req.on('close', () => {
        clientClosed = true
      })

      let lastErr = null
      const startedAt = Date.now()
      const firstChunkTimeoutMs =
        longFormInfo.isLongForm || validAttachments.length > 0 ? 12000 : 6500
      const maxRetryBudgetMs =
        longFormInfo.isLongForm || validAttachments.length > 0 ? 36000 : 26000

      const openOrResetSseStream = (modelName) => {
        if (!res.headersSent) {
          res.status(200)
          res.setHeader('Content-Type', 'text/event-stream; charset=utf-8')
          res.setHeader('Cache-Control', 'no-cache, no-transform')
          res.setHeader('Connection', 'keep-alive')
          res.setHeader('X-Accel-Buffering', 'no')
          if (typeof res.flushHeaders === 'function') {
            res.flushHeaders()
          }
          writeSseEvent(res, {
            type: 'meta',
            modelUsed: modelName,
            role,
            language: validLanguage,
            ...(turathSources.length > 0 ? { sources: turathSources } : {}),
          })
        } else {
          // Seamless mid-stream recovery: tell client to replace broken partial output with fresh stream
          writeSseEvent(res, {
            type: 'reset',
            modelUsed: modelName,
            ...(turathSources.length > 0 ? { sources: turathSources } : {}),
          })
        }
      }

      for (let keyIdx = 0; keyIdx < geminiKeys.length; keyIdx++) {
        const ai = createAiClient(geminiKeys[keyIdx])
        const maxPasses = keyIdx === 0 && backupProviders.length === 0 ? 2 : 1

        for (let pass = 0; pass < maxPasses; pass++) {
          const passModels =
            pass === 0
              ? models
              : models.filter((m) => !isModelMarkedUnavailable(m)).slice(0, 2)

          if (pass > 0) {
            if (clientClosed || passModels.length === 0 || Date.now() - startedAt > maxRetryBudgetMs) {
              break
            }
            await sleep(450 + Math.floor(Math.random() * 300))
          }

          let stopRetries = false

          for (const modelName of passModels) {
            if (clientClosed) return
            if (Date.now() - startedAt > maxRetryBudgetMs) break
            try {
              const config = buildModelConfig(modelName, systemInstruction, longFormInfo.isLongForm)
              const attemptTimeoutMs = pass > 0 ? firstChunkTimeoutMs + 2000 : firstChunkTimeoutMs
              const streamIterable = await withTimeout(
                ai.models.generateContentStream({
                  model: modelName,
                  contents,
                  config,
                }),
                attemptTimeoutMs,
                `${modelName} connect`,
              )

              const iterator = streamIterable[Symbol.asyncIterator]()
              let firstText = ''
              let lastFinishReason = ''

              while (true) {
                const step = await withTimeout(
                  iterator.next(),
                  attemptTimeoutMs,
                  `${modelName} first token`,
                )
                if (step.done) break
                const fr = step.value?.candidates?.[0]?.finishReason
                if (fr) lastFinishReason = String(fr)
                const chunkText = typeof step.value?.text === 'string' ? step.value.text : ''
                if (chunkText) {
                  firstText = redactPrivateIds(chunkText)
                  break
                }
              }

              if (!firstText) {
                continue
              }

              if (clientClosed) return

              openOrResetSseStream(modelName)
              writeSseEvent(res, { type: 'delta', text: firstText })

              let fullReply = firstText
              while (!clientClosed) {
                const nextStep = await withTimeout(iterator.next(), 24000, `${modelName} chunk`)
                if (nextStep.done) break
                const fr = nextStep.value?.candidates?.[0]?.finishReason
                if (fr) lastFinishReason = String(fr)
                const deltaText = typeof nextStep.value?.text === 'string' ? nextStep.value.text : ''
                if (deltaText) {
                  const cleanDelta = redactPrivateIds(deltaText)
                  fullReply += cleanDelta
                  writeSseEvent(res, { type: 'delta', text: cleanDelta })
                }
              }

              const endedAbruptly =
                (lastFinishReason &&
                  !['STOP', 'FINISH_REASON_UNSPECIFIED'].includes(lastFinishReason.toUpperCase())) ||
                /(?:^|\n)\s*\d+[.)]\s*$/.test(fullReply.trim())

              // Only promote model to preferred AFTER full stream succeeds cleanly
              if (!endedAbruptly && fullReply.trim().length >= 8) {
                preferredWorkingModelByTier.set(tierKey, modelName)
                busyModels.delete(modelName)
              }

              if (isCacheableQuery && fullReply.trim() && !endedAbruptly) {
                setCachedReply(cacheKey, fullReply.trim(), modelName, turathSources)
              }

              if (!clientClosed) {
                writeSseEvent(res, {
                  type: 'done',
                  modelUsed: modelName,
                  ...(lastFinishReason ? { finishReason: lastFinishReason } : {}),
                  ...(turathSources.length > 0 ? { sources: turathSources } : {}),
                })
                res.end()
              }
              return
            } catch (err) {
              lastErr = err
              if (isNotFoundModelError(err)) {
                markModelUnavailable(modelName)
              } else if (isTransientOrFallbackError(err)) {
                markModelBusy(modelName)
              }
              // Even if res.headersSent is true (mid-stream 503 drop!), DO NOT give up — seamlessly recover on next model!
              if (isTransientOrFallbackError(err) && Date.now() - startedAt < maxRetryBudgetMs) {
                continue
              }
              stopRetries = true
              break
            }
          }

          if (stopRetries) break
        }
      }

      // Atomic non-streaming fallback if Google's streaming gateway dropped mid-stream (avoids SSE 503 drops)
      if (!clientClosed && geminiKeys.length > 0 && Date.now() - startedAt < maxRetryBudgetMs + 10000) {
        const atomicModels = ['gemini-2.5-flash', 'gemini-4-hydrogen', 'gemini-3.5-flash-lite'].filter(
          (m) => !isModelMarkedUnavailable(m),
        )
        const ai = createAiClient(geminiKeys[0])
        for (const atomicModel of atomicModels) {
          if (clientClosed) return
          try {
            const config = buildModelConfig(atomicModel, systemInstruction, longFormInfo.isLongForm)
            const response = await withTimeout(
              ai.models.generateContent({
                model: atomicModel,
                contents,
                config,
              }),
              14000,
              `${atomicModel} atomic`,
            )
            const replyText = redactPrivateIds(String(response.text || '').trim())
            if (replyText && replyText.length >= 6) {
              preferredWorkingModelByTier.set(tierKey, atomicModel)
              busyModels.delete(atomicModel)
              if (isCacheableQuery) {
                setCachedReply(cacheKey, replyText, atomicModel, turathSources)
              }
              if (!clientClosed) {
                openOrResetSseStream(atomicModel)
                writeSseEvent(res, { type: 'delta', text: replyText })
                writeSseEvent(res, {
                  type: 'done',
                  modelUsed: atomicModel,
                  ...(turathSources.length > 0 ? { sources: turathSources } : {}),
                })
                res.end()
              }
              return
            }
          } catch (atomicErr) {
            lastErr = atomicErr
            if (isNotFoundModelError(atomicErr)) {
              markModelUnavailable(atomicModel)
            }
          }
        }
      }

      // Automatic Multi-Provider Backup Fallback (Groq / OpenRouter / OpenAI) — works even after a mid-stream Gemini 503!
      if (!clientClosed && backupProviders.length > 0) {
        const openAiMessages = buildOpenAiMessages(
          systemInstruction,
          sanitizedHistory,
          promptWithDirective,
          validAttachments,
        )
        const backupResult = await tryBackupProviders({
          providers: backupProviders,
          messages: openAiMessages,
          wantsStream: true,
          res,
          role,
          validLanguage,
          isLongForm: longFormInfo.isLongForm,
          isClientClosed: () => clientClosed,
          turathSources,
        })
        if (backupResult.handled) {
          if (isCacheableQuery && backupResult.reply) {
            setCachedReply(cacheKey, backupResult.reply.trim(), backupResult.modelUsed, turathSources)
          }
          return
        }
        if (backupResult.lastErr && !lastErr) {
          lastErr = backupResult.lastErr
        }
      }

      if (!res.headersSent) {
        const formatted = formatFriendlyAiError(lastErr)
        res.status(formatted.status).json({
          error: formatted.message,
          retryable: formatted.retryable,
        })
      } else if (!clientClosed) {
        const formatted = formatFriendlyAiError(lastErr)
        writeSseEvent(res, {
          type: 'error',
          error: formatted.message,
          retryable: formatted.retryable,
        })
        res.end()
      }
      return
    }

    // Standard non-streaming JSON response (100% backward compatible for older APKs)
    let lastErr = null
    const startedAt = Date.now()
    const requestTimeoutMs = longFormInfo.isLongForm ? 45000 : validAttachments.length > 0 ? 24000 : 12000
    const maxRetryBudgetMs = longFormInfo.isLongForm || validAttachments.length > 0 ? 32000 : 16000

    for (let keyIdx = 0; keyIdx < geminiKeys.length; keyIdx++) {
      const ai = createAiClient(geminiKeys[keyIdx])
      const maxPasses = keyIdx === 0 && backupProviders.length === 0 ? 2 : 1

      for (let pass = 0; pass < maxPasses; pass++) {
        const passModels =
          pass === 0
            ? models
            : models.filter((m) => !isModelMarkedUnavailable(m)).slice(0, 2)

        if (pass > 0) {
          if (passModels.length === 0 || Date.now() - startedAt > maxRetryBudgetMs) break
          await sleep(550 + Math.floor(Math.random() * 350))
        }

        let stopRetries = false

        for (const modelName of passModels) {
          try {
            const config = buildModelConfig(modelName, systemInstruction, longFormInfo.isLongForm)
            const response = await withTimeout(
              ai.models.generateContent({
                model: modelName,
                contents,
                config,
              }),
              requestTimeoutMs,
              modelName,
            )
            const replyText = redactPrivateIds(String(response.text || '').trim())
            if (replyText) {
              preferredWorkingModelByTier.set(tierKey, modelName)
              busyModels.delete(modelName)
              if (isCacheableQuery) {
                setCachedReply(cacheKey, replyText, modelName, turathSources)
              }
              res.status(200).json({
                reply: replyText,
                modelUsed: modelName,
                role,
                language: validLanguage,
                ...(turathSources.length > 0 ? { sources: turathSources } : {}),
              })
              return
            }
          } catch (err) {
            lastErr = err
            if (isNotFoundModelError(err)) {
              markModelUnavailable(modelName)
            } else if (isTransientOrFallbackError(err)) {
              markModelBusy(modelName)
            }
            if (isTransientOrFallbackError(err)) {
              continue
            }
            stopRetries = true
            break
          }
        }

        if (stopRetries) break
      }
    }

    if (backupProviders.length > 0) {
      const openAiMessages = buildOpenAiMessages(
        systemInstruction,
        sanitizedHistory,
        promptWithDirective,
        validAttachments,
      )
      const backupResult = await tryBackupProviders({
        providers: backupProviders,
        messages: openAiMessages,
        wantsStream: false,
        res,
        role,
        validLanguage,
        isLongForm: longFormInfo.isLongForm,
        isClientClosed: () => false,
        turathSources,
      })
      if (backupResult.handled && backupResult.reply) {
        if (isCacheableQuery) {
          setCachedReply(cacheKey, backupResult.reply, backupResult.modelUsed, turathSources)
        }
        res.status(200).json({
          reply: backupResult.reply,
          modelUsed: backupResult.modelUsed,
          role,
          language: validLanguage,
          ...(turathSources.length > 0 ? { sources: turathSources } : {}),
        })
        return
      }
      if (backupResult.lastErr && !lastErr) {
        lastErr = backupResult.lastErr
      }
    }

    const formatted = formatFriendlyAiError(lastErr)
    res.status(formatted.status).json({
      error: formatted.message,
      retryable: formatted.retryable,
    })
  } catch (err) {
    if (!res.headersSent) {
      const formatted = formatFriendlyAiError(err)
      res.status(formatted.status).json({
        error: formatted.message,
        retryable: formatted.retryable,
      })
    } else {
      res.end()
    }
  }
}
