import { ThinkingLevel } from '@google/genai'
import { getGeminiApiKeys, getGenAiClient } from './_shared-runtime.js'

const TURATH_SEARCH_CACHE_TTL_MS = 15 * 60 * 1000
const TURATH_SEARCH_CACHE_MAX = 200
const turathSearchCache = new Map()

/**
 * Reads the server-side Turath API key from environment variables.
 * Supports both `TURATH_API_KEY` (standard) and `THURATH_API_KEY` (common alternate spelling).
 */
export function getTurathApiKey() {
  const candidates = [process.env.TURATH_API_KEY, process.env.THURATH_API_KEY]
  for (const raw of candidates) {
    const clean = typeof raw === 'string' ? raw.trim() : ''
    if (clean && !/^MY_TURATH_API_KEY$/i.test(clean)) {
      return clean
    }
  }
  return ''
}

export function clearTurathSearchCache() {
  turathSearchCache.clear()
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

export function stripTurathHtml(raw) {
  return String(raw || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\(\^[\d٠-٩]+\)/g, '')
    .replace(/\s+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim()
}

const SCHOLARLY_TERM_TO_ARABIC = [
  [/ഫത്ഹുൽ\s*മുഈൻ|ഫത്ഹുല്\s*മുഈന്|fathul\s*mu['’]?[ei]+n/i, 'فتح المعين'],
  [/തുഹ്ഫ|tuhfa(?:tul|h)?\s*muhtaj/i, 'تحفة المحتاج'],
  [/നിഹായ|nihaya(?:tul|h)?\s*muhtaj/i, 'نهاية المحتاج'],
  [/മഹല്ലി|mahalli|kanzul?\s*raghibin/i, 'كنز الراغبين المحلي'],
  [/മിൻഹാജ്|minhaj\s*al[- ]?talibin/i, 'منهاج الطالبين'],
  [/മജ്മൂഅ്|majmu['’]?/i, 'المجموع شرح المهذب'],
  [/ജലാലൈൻ|jalalayn|jalalain/i, 'تفسير الجلالين'],
  [/ഇബ്നു\s*കസീർ|ibn\s*kathir/i, 'تفسير ابن كثير'],
  [/അൽഫിയ്യ|alfiyyah?/i, 'ألفية ابن مالك'],
  [/ബുഖാരി|bukhari/i, 'صحيح البخاري'],
  [/മുസ്‌ലിം|മുസ്ലിം|sahih\s*muslim/i, 'صحيح مسلم'],
  [/റിയാളുസ്വാലിഹീൻ|riyad\s*as[- ]?salihin/i, 'رياض الصالحين'],
  [/ഇഹ്‌യാ|ihya\s*ulum/i, 'إحياء علوم الدين'],
  [/തയമ്മും|തയമ്മുമ|tayammum/i, 'شروط التيمم'],
  [/വുളൂഅ്|വുളു|wudu|wudhu|ablution/i, 'الوضوء'],
  [/കുളി|ജനാബത്ത്|ghusl|janabah/i, 'الغسل الجنابة'],
  [/നിസ്കാരം|നമസ്കാരം|സ്വലാത്ത്|salah|salat|prayer/i, 'الصلاة'],
  [/ജുമുഅ|jumuah|juma/i, 'صلاة الجمعة'],
  [/സകാത്ത്|സക്കാത്ത്|zakat|zakah/i, 'الزكاة'],
  [/നോമ്പ്|സ്വിയാം|റമളാൻ|fasting|sawm|siyam|ramadan/i, 'الصيام'],
  [/ഹജ്ജ്|ഉംറ|hajj|umrah/i, 'الحج'],
  [/നിക്കാഹ്|വിവാഹം|ത്വലാഖ്|nikah|marriage|talaq/i, 'النكاح'],
  [/കച്ചവടം|പലിശ|രിബാ|bai['’]?|riba|usury/i, 'البيع الربا'],
  [/വഖ്ഫ്|waqf/i, 'الوقف'],
  [/മിഅ്റാജ്|ഇസ്റാഅ്|isra|miraj/i, 'الإسراء والمعراج'],
  [/നജസ്|ശുദ്ധി|ത്വഹാറത്ത്|taharah|najasah/i, 'الطهارة النجاسة'],
  [/ഹൈള്|നിഫാസ്|hayd|haid|nifas/i, 'الحيض والنفاس'],
  [/അഖീദ|ഈമാൻ|aqidah|aqeedah|tawhid/i, 'العقيدة أهل السنة'],
  [/തസവ്വുഫ്|സൂഫി|tasawwuf/i, 'التصوف'],
  [/ഉസൂലുൽ\s*ഫിഖ്ഹ്|usul\s*al[- ]?fiqh/i, 'أصول الفقه'],
  [/ആംമ്|ഖാസ്വ്|aam\s*(?:&|and)\s*khas/i, 'العام والخاص'],
  [/ഇഅ്റാബ്|നഹ്‌വ്|നഹ്വ്|i['’]?rab|nahw/i, 'النحو الإعراب'],
  [/മുബ്തദഅ്|ഖബർ|mubtada|khabar/i, 'المبتدأ والخبر'],
  [/സർഫ്|sarf|morphology/i, 'الصرف'],
  [/ബലാഗ|balaghah|rhetoric/i, 'البلاغة'],
  [/മൻത്വിഖ്|mantiq|logic/i, 'المنطق'],
  [/തഫ്സീർ|ഖുർആൻ|tafsir|tafseer|quran/i, 'تفسير القرآن'],
  [/ഹദീസ്|hadith|hadeeth/i, 'الحديث'],
  [/ശാഫിഈ|shafi['’]?i/i, 'الشافعي'],
  [/ശർത്വുകൾ|ശർത്ത്|conditions|shart|shurut/i, 'شروط'],
  [/ഫർളുകൾ|ഫർള്|അർകാൻ|fard|arkan|pillars/i, 'أركان فروض'],
  [/സുന്നത്തുകൾ|സുന്നത്ത്|sunnah|sunnat/i, 'سنن'],
  [/മുബ്ത്വിലാത്ത്|അസാധു|invalidators|nullifiers/i, 'مبطلات'],
]

function isGreetingOrTrivialQuery(text) {
  const clean = String(text || '')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[.,!?؟،\s]+/g, ' ')
    .trim()
  if (clean.length < 4) return true
  if (
    /^(?:hi|hello|hey|salam|salaam|assalam(?:u)?\s*alaikum|thanks|thank you|ok|okay|yes|no|السلام عليكم|وعليكم السلام|شكرا|مرحبا|ഹായ്|ഹലോ|സലാം|നന്ദി|ശരി|അതെ|ഇല്ല)$/i.test(
      clean,
    )
  ) {
    return true
  }
  return false
}

function extractDirectArabicKeywords(text) {
  const withoutGreetings = String(text || '')
    .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g, '')
    .replace(
      /(?:السلام\s+عليكم|وعليكم\s+السلام|ورحمة\s+الله|وبركاته|بسم\s+الله\s+الرحمن\s+الرحيم|جزاك\s+الله\s+خيرا|ما\s+هي|ما\s+هو|كيف|لماذا|اشرح|وضح|أخبرني|عن|في|من|إلى|على|هل)/g,
      ' ',
    )
  const arabicTokens = (withoutGreetings.match(/[\u0621-\u064A]{3,}/g) || []).filter(
    (w, i, arr) => arr.indexOf(w) === i,
  )
  return arabicTokens.slice(0, 5).join(' ').trim()
}

export async function deriveTurathArabicQuery(userMessage, role = 'usthad') {
  if (!userMessage || isGreetingOrTrivialQuery(userMessage)) return null

  const mappedTerms = []
  for (const [pattern, arTerm] of SCHOLARLY_TERM_TO_ARABIC) {
    if (pattern.test(userMessage)) {
      mappedTerms.push(arTerm)
      if (mappedTerms.length >= 3) break
    }
  }

  const directArabic = extractDirectArabicKeywords(userMessage)
  if (directArabic && mappedTerms.length > 0) {
    const combined = Array.from(new Set([...mappedTerms, ...directArabic.split(/\s+/)])).slice(0, 5)
    return combined.join(' ')
  }
  if (directArabic.length >= 3) {
    return directArabic
  }
  if (mappedTerms.length > 0) {
    return mappedTerms.join(' ')
  }

  // Only invoke a quick lightweight keyword extractor for Usthad Kitab Mentor or explicit Islamic queries
  const looksIslamicScholarly =
    role === 'usthad' ||
    /\b(fiqh|hadith|tafsir|quran|shafi|imam|kitab|madhhab|sunnah|fatwa|usul|nahw|sarf|aqidah|ibadah|zakat|salah|wudu|nikah|islamic|prophet|sahabah|masala|hukm|daleel|dalil|turath|shamela)\b/i.test(
      userMessage,
    ) ||
    /(ഫിഖ്ഹ്|ഹദീസ്|തഫ്സീർ|ഖുർആൻ|കിതാബ്|മദ്ഹബ്|സുന്നത്ത്|ഫത്‌വ|ഇസ്ലാമിക|ഇമാം|നബി|സ്വഹാബ|മസ്അല|ഹുക്മ്|ദലീൽ|തുറാസ്)/.test(
      userMessage,
    )

  if (!looksIslamicScholarly) return null

  const keys = getGeminiApiKeys({ excludeCoolingDown: true })
  if (!keys[0]) return null

  try {
    const ai = getGenAiClient(keys[0])
    const resp = await withTimeout(
      ai.models.generateContent({
        model: 'gemini-3.5-flash-lite',
        contents: `Convert this Islamic/Arabic study question into 2 to 4 concise Classical Arabic search keywords suitable for searching Al-Maktaba Al-Shamela / Turath.io. Reply ONLY with the Arabic keywords (no punctuation, no explanation, no Latin/Malayalam text). If it is NOT an Islamic/Arabic scholarly question, reply NONE.\n\nQuestion: ${String(userMessage).slice(0, 350)}`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        },
      }),
      2600,
      'turath-query-extract',
    )
    const raw = (resp.text || '').trim()
    if (!raw || /NONE/i.test(raw)) return null
    const cleanAr = extractDirectArabicKeywords(raw)
    return cleanAr.length >= 3 ? cleanAr : null
  } catch {
    return null
  }
}

async function fetchTurathSearchJson(cleanQuery, apiKey) {
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), 4500)
  try {
    const url = `https://api.turath.io/search?q=${encodeURIComponent(cleanQuery)}&ver=3`
    const headers = {
      Accept: 'application/json',
      'User-Agent': 'ICS-Academy-Manhappatta-Scholarly-Client/1.0',
      ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
    }
    const response = await fetch(url, {
      method: 'GET',
      headers,
      signal: controller.signal,
    })
    clearTimeout(timeoutId)
    return response
  } catch (err) {
    clearTimeout(timeoutId)
    throw err
  }
}

export async function searchTurathShamelaCorpus(arabicQuery, maxResults = 4) {
  const cleanQuery = String(arabicQuery || '').trim().replace(/\s+/g, ' ').slice(0, 120)
  if (!cleanQuery) return []

  const apiKey = getTurathApiKey()
  const cacheKey = `${cleanQuery}|${maxResults}|${apiKey ? 'auth' : 'pub'}`
  const cached = turathSearchCache.get(cacheKey)
  if (cached && Date.now() - cached.cachedAt < TURATH_SEARCH_CACHE_TTL_MS) {
    return cached.sources
  }

  try {
    let response = await fetchTurathSearchJson(cleanQuery, apiKey)

    // If a configured server API key was revoked/expired (401/403), seamlessly fall back
    // to Turath's public search tier so scholarly answers never break for students.
    if (apiKey && (response.status === 401 || response.status === 403)) {
      response = await fetchTurathSearchJson(cleanQuery, '')
    }

    if (!response.ok) return []

    const payload = await response.json()
    const rows = Array.isArray(payload?.data) ? payload.data : []
    const seenBookIds = new Set()
    const sources = []

    for (const row of rows) {
      const bookId = Number(row?.book_id)
      if (!Number.isFinite(bookId) || bookId <= 0 || seenBookIds.has(bookId)) continue

      let metaObj = {}
      if (typeof row.meta === 'string' && row.meta.trim()) {
        try {
          metaObj = JSON.parse(row.meta)
        } catch {
          metaObj = {}
        }
      } else if (row.meta && typeof row.meta === 'object') {
        metaObj = row.meta
      }

      const bookName = String(metaObj.book_name || '').trim()
      if (!bookName) continue

      const rawExcerpt = stripTurathHtml(row.text || row.snip || '')
      if (!rawExcerpt) continue

      seenBookIds.add(bookId)
      const pageIdNum = Number(metaObj.page_id)
      const pageNum = Number(metaObj.page)
      const volStr =
        metaObj.vol !== undefined && metaObj.vol !== null ? String(metaObj.vol).trim() : ''
      const headings = Array.isArray(metaObj.headings)
        ? metaObj.headings.map((h) => String(h || '').trim()).filter(Boolean).slice(0, 3)
        : []

      sources.push({
        bookId,
        bookName,
        authorName: String(metaObj.author_name || '').trim() || 'مؤلف كلاسيكي',
        ...(volStr ? { volume: volStr } : {}),
        ...(Number.isFinite(pageNum) && pageNum > 0 ? { page: pageNum } : {}),
        ...(Number.isFinite(pageIdNum) && pageIdNum > 0 ? { pageId: pageIdNum } : {}),
        headings,
        excerpt: rawExcerpt.slice(0, 480),
        turathUrl:
          Number.isFinite(pageIdNum) && pageIdNum > 0
            ? `https://app.turath.io/book/${bookId}?page=${pageIdNum}`
            : `https://app.turath.io/book/${bookId}`,
        shamelaUrl: `https://shamela.ws/book/${bookId}`,
      })

      if (sources.length >= maxResults) break
    }

    if (turathSearchCache.size >= TURATH_SEARCH_CACHE_MAX) {
      const firstKey = turathSearchCache.keys().next().value
      if (firstKey) turathSearchCache.delete(firstKey)
    }
    turathSearchCache.set(cacheKey, { sources, cachedAt: Date.now() })
    return sources
  } catch {
    return []
  }
}

export function formatTurathSourcesForSystemPrompt(query, sources) {
  if (!Array.isArray(sources) || !sources.length) return ''
  const formatted = sources
    .map((src, i) => {
      const locParts = [
        src.volume ? `ج ${src.volume}` : '',
        src.page ? `ص ${src.page}` : '',
      ].filter(Boolean)
      const locLabel = locParts.length ? ` (${locParts.join(' / ')})` : ''
      const headingLine = src.headings?.length
        ? `\n   الباب/الفصل: ${src.headings.join(' › ')}`
        : ''
      return `[${i + 1}] الكتاب: ${src.bookName} — المؤلف: ${src.authorName}${locLabel}${headingLine}\n   النص (عبارة): ${src.excerpt}`
    })
    .join('\n\n')

  return `\n\n--- LIVE VERIFIED REFERENCES FROM TURATH (تراث) & AL-MAKTABA AL-SHAMELA CORPUS (Query: "${query}") ---
The following authentic passages were retrieved live from classical Islamic books in the Turath / Al-Maktaba Al-Shamela database:

${formatted}

CITATION INSTRUCTIONS FOR THESE LIVE SOURCES:
- Use the relevant passages above to ground your scholarly answer accurately.
- When citing a passage above, quote the key Arabic عبارت (Ibarah) in a blockquote (> ...) and clearly mention the exact Book Name (اسم الكتاب), Author, and Volume/Page (ج / ص) shown above.
- Never fabricate page numbers or quotations that are not in the verified sources above. If the retrieved passages are only partially related, supplement with accurate orthodox Sunni/Shafi'i scholarship while clearly distinguishing what is directly cited from Turath/Shamela.`
}
