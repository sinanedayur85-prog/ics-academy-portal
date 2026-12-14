import { ThinkingLevel } from '@google/genai'
import { getGeminiApiKeys, getGenAiClient } from './_shared-runtime.js'

const TURATH_SEARCH_CACHE_TTL_MS = 15 * 60 * 1000
const TURATH_SEARCH_CACHE_MAX = 250
const turathSearchCache = new Map()

/**
 * Verified Classical Sunni / Shafi'i / Da'wa College Kitab IDs on Turath.io & Shamela.ws.
 * When a student mentions one of these Kitabs, we filter directly by `book=<id>` instead of
 * stuffing the book title into the full-text `q=` parameter (which previously caused Turath
 * to miss the actual book and return unrelated commentaries).
 */
const KITAB_BOOK_MAPPINGS = [
  {
    pattern: /ഫത്ഹു(?:ൽ|ല്)\s*മുഈ(?:ൻ|ന)|fath(?:ul|\s+al[- ]?)?\s*mu['’]?[ei]+n|فتح\s+المعين/i,
    bookIds: [11327, 963], // فتح المعين + إعانة الطالبين
    catId: 16,
    stripArabic: /فتح\s+المعين|بشرح\s+قرة\s+العين|قرة\s+العين/g,
  },
  {
    pattern: /ഇആനത|i['’]?anat(?:ul|\s+al[- ]?)?\s*talibin|إعانة\s+الطالبين/i,
    bookIds: [963, 11327],
    catId: 16,
    stripArabic: /إعانة\s+الطالبين/g,
  },
  {
    pattern: /തുഹ്ഫ|tuhfa(?:tul|h|t\s+al[- ]?)?\s*muhtaj|تحفة\s+المحتاج/i,
    bookIds: [9059], // تحفة المحتاج في شرح المنهاج وحواشي الشرواني والعبادي
    catId: 16,
    stripArabic: /تحفة\s+المحتاج/g,
  },
  {
    pattern: /നിഹായ|nihaya(?:tul|h|t\s+al[- ]?)?\s*muhtaj|نهاية\s+المحتاج/i,
    bookIds: [3565], // نهاية المحتاج إلى شرح المنهاج
    catId: 16,
    stripArabic: /نهاية\s+المحتاج/g,
  },
  {
    pattern: /മുഗ്നി|mughni\s*(?:al[- ]?)?\s*muhtaj|مغني\s+المحتاج/i,
    bookIds: [11444], // مغني المحتاج
    catId: 16,
    stripArabic: /مغني\s+المحتاج/g,
  },
  {
    pattern: /മഹല്ലി|mahalli|kanzul?\s*raghibin|qalyubi|كنز\s+الراغبين|شرح\s+المحلي|قليوبي/i,
    bookIds: [21843, 12096], // حاشيتا قليوبي وعميرة (شرح المحلي) + منهاج الطالبين
    catId: 16,
    stripArabic: /كنز\s+الراغبين|شرح\s+المحلي|المحلي|حاشيتا\s+قليوبي\s+وعميرة/g,
  },
  {
    pattern: /മിൻഹാജ|minhaj\s*al[- ]?talibin|منهاج\s+الطالبين/i,
    bookIds: [12096, 9059],
    catId: 16,
    stripArabic: /منهاج\s+الطالبين/g,
  },
  {
    pattern: /മജ്മൂഅ|majmu['’]?|المجموع\s+شرح\s+المهذب/i,
    bookIds: [2186], // المجموع شرح المهذب للنووي
    catId: 16,
    stripArabic: /المجموع\s+شرح\s+المهذب|المجموع/g,
  },
  {
    pattern: /ബുഷ്റ|മുഖദ്ദിമ(?:ത്തുൽ)?\s*ഹള്റമിയ്യ|bushra\s*al[- ]?karim|hadramiyya|بشرى\s+الكريم|المقدمة\s+الحضرمية/i,
    bookIds: [26535, 9973, 6125],
    catId: 16,
    stripArabic: /بشرى\s+الكريم|المقدمة\s+الحضرمية|المنهاج\s+القويم/g,
  },
  {
    pattern: /ഫത്ഹു(?:ൽ|ല്)\s*ബാരി|fath\s*al[- ]?bari|فتح\s+الباري/i,
    bookIds: [1673], // فتح الباري بشرح البخاري
    catId: 7,
    stripArabic: /فتح\s+الباري/g,
  },
  {
    pattern: /ബുഖാരി|bukhari|صحيح\s+البخاري/i,
    bookIds: [1681, 735, 1673], // صحيح البخاري + فتح الباري
    catId: 6,
    stripArabic: /صحيح\s+البخاري|البخاري/g,
  },
  {
    pattern: /ശർഹു\s*മുസ്‌?ലിമ|sharh\s*(?:al[- ]?)?nawawi.*muslim|شرح\s+النووي\s+على\s+مسلم/i,
    bookIds: [1711, 1727],
    catId: 7,
    stripArabic: /شرح\s+النووي\s+على\s+مسلم/g,
  },
  {
    pattern: /സ്വഹീഹ്\s*മുസ്‌?ലിമ|sahih\s*muslim|صحيح\s+مسلم/i,
    bookIds: [1727, 1711], // صحيح مسلم + شرح النووي على مسلم
    catId: 6,
    stripArabic: /صحيح\s+مسلم/g,
  },
  {
    pattern: /റിയാളുസ്വാലിഹീ(?:ൻ|ന)|riyad\s*as[- ]?salihin|رياض\s+الصالحين/i,
    bookIds: [2348], // رياض الصالحين
    catId: 6,
    stripArabic: /رياض\s+الصالحين/g,
  },
  {
    pattern: /മിശ്കാത|mishkat\s*al[- ]?masabih|مشكاة\s+المصابيح/i,
    bookIds: [8360],
    catId: 6,
    stripArabic: /مشكاة\s+المصابيح/g,
  },
  {
    pattern: /ഇബ്നു\s*കസീ(?:ർ|ര)|ibn\s*kathir|تفسير\s+ابن\s+كثير/i,
    bookIds: [8473, 23604], // تفسير ابن كثير
    catId: 3,
    stripArabic: /تفسير\s+ابن\s+كثير|ابن\s+كثير/g,
  },
  {
    pattern: /ഖുർതുബി|qurtubi|القرطبي|الجامع\s+لأحكام\s+القرآن/i,
    bookIds: [20855], // تفسير القرطبي
    catId: 3,
    stripArabic: /تفسير\s+القرطبي|القرطبي|الجامع\s+لأحكام\s+القرآن/g,
  },
  {
    pattern: /ജലാലൈ(?:ൻ|ന)|jalalayn|jalalain|تفسير\s+الجلالين/i,
    bookIds: [8473, 20855],
    catId: 3,
    stripArabic: /تفسير\s+الجلالين|الجلالين/g,
  },
  {
    pattern: /ഇഹ്‌യാ|ഇഹ്യാ|ihya\s*ulum|إحياء\s+علوم\s+الدين/i,
    bookIds: [9472], // إحياء علوم الدين
    catId: 23,
    stripArabic: /إحياء\s+علوم\s+الدين/g,
  },
  {
    pattern: /അൽഫിയ്യ|ഇബ്നു\s*അഖീൽ|alfiyyah?|ibn\s*aqil|ألفية\s+ابن\s+مالك|شرح\s+ابن\s+عقيل/i,
    bookIds: [9904, 8522], // شرح ابن عقيل + ألفية ابن مالك
    catId: 31,
    stripArabic: /شرح\s+ابن\s+عقيل|ألفية\s+ابن\s+مالك/g,
  },
  {
    pattern: /ഖത്വ്റുനദാ|ഖത്റുനദാ|qatr\s*al[- ]?nada|قطر\s+الندى/i,
    bookIds: [6970], // شرح قطر الندى وبل الصدى
    catId: 31,
    stripArabic: /شرح\s+قطر\s+الندى|قطر\s+الندى/g,
  },
  {
    pattern: /ആജുറൂമിയ്യ|ajurrumiyyah?|الآجرومية/i,
    bookIds: [11371],
    catId: 31,
    stripArabic: /الآجرومية/g,
  },
]

/**
 * Authoritative classical Sunni / Shafi'i / Da'wa College books boosted in search ranking.
 */
const PRIORITY_CLASSICAL_BOOK_IDS = new Set([
  11327, // فتح المعين
  963, // إعانة الطالبين
  9059, // تحفة المحتاج
  3565, // نهاية المحتاج
  11444, // مغني المحتاج
  12096, // منهاج الطالبين
  21843, // حاشيتا قليوبي وعميرة (شرح المحلي)
  2186, // المجموع شرح المهذب
  9973, // المنهاج القويم
  26535, // بشرى الكريم
  6125, // المقدمة الحضرمية
  21599, // حاشية البجيرمي على الخطيب
  30130, // أسنى المطالب
  13783, // النجم الوهاج
  1681, // صحيح البخاري
  735, // صحيح البخاري - ت البغا
  1727, // صحيح مسلم
  1673, // فتح الباري
  1711, // شرح النووي على مسلم
  1712, // شرح السيوطي على مسلم
  2348, // رياض الصالحين
  8360, // مشكاة المصابيح
  8473, // تفسير ابن كثير
  23604, // تفسير ابن كثير - ط العلمية
  20855, // تفسير القرطبي
  9472, // إحياء علوم الدين
  9904, // شرح ابن عقيل
  6970, // شرح قطر الندى
  11371, // الآجرومية
  8522, // ألفية ابن مالك
])

// Contemporary lecture transcripts, manuscript indexes, and magazines that pollute search results
const LOW_PRIORITY_CAT_IDS = new Set([32, 36, 37, 39])
const NOISY_TITLE_PATTERN =
  /خزانة\s+التراث|فهرس\s+مخطوطات|دروس\s+(?:للشيخ|الشيخ)|سلسلة\s+|مجلة\s+|التعليق\s+على\s+.*-\s+|شرح\s+.*للعثيمين|الراجحي|المغامسي|المقدم|المنجد|عائض\s+القرني/i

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

const SCHOLARLY_TOPIC_TO_ARABIC = [
  [/തയമ്മും|തയമ്മുമ|tayammum/i, 'التيمم', 16],
  [/വുളൂഅ്|വുളു|wudu|wudhu|ablution/i, 'الوضوء', 16],
  [/കുളി|ജനാബത്ത്|ghusl|janabah/i, 'الغسل الجنابة', 16],
  [/നിസ്കാരം|നമസ്കാരം|സ്വലാത്ത്|salah|salat|prayer/i, 'الصلاة', 16],
  [/ജുമുഅ|jumuah|juma/i, 'صلاة الجمعة', 16],
  [/ജമാഅത്ത്|jama['’]?ah|congregational\s+prayer/i, 'صلاة الجماعة', 16],
  [/ഖസ്‌ർ|ഖസ്ർ|ജംഅ്|qasr|jam['’]?/i, 'صلاة المسافر الجمع القصر', 16],
  [/മയ്യിത്ത്|ജനാസ|janazah|funeral/i, 'الجنائز', 16],
  [/സകാത്ത്|സക്കാത്ത്|zakat|zakah/i, 'الزكاة', 16],
  [/ഫിത്വ്ർ|ഫിത്ർ|fitr/i, 'زكاة الفطر', 16],
  [/നോമ്പ്|സ്വിയാം|റമളാൻ|fasting|sawm|siyam|ramadan/i, 'الصيام', 16],
  [/ഇഅ്തികാഫ്|itikaf|i['’]?tikaf/i, 'الاعتكاف', 16],
  [/ഹജ്ജ്|ഉംറ|hajj|umrah/i, 'الحج العمرة', 16],
  [/ഉള്ഹിയ്യത്ത്|ബലി|udhiyah|qurbani/i, 'الأضحية', 16],
  [/അഖീഖ|aqiqah/i, 'العقيقة', 16],
  [/നിക്കാഹ്|വിവാഹം|nikah|marriage/i, 'النكاح', 16],
  [/ത്വലാഖ്|തലാഖ്|talaq|divorce/i, 'الطلاق', 16],
  [/ഇദ്ദ|iddah/i, 'العدة', 16],
  [/കച്ചവടം|ബയ്അ്|bai['’]?|sale/i, 'البيع', 16],
  [/പലിശ|രിബാ|riba|usury/i, 'الربا', 16],
  [/വഖ്ഫ്|waqf/i, 'الوقف', 16],
  [/അനന്തരാവകാശം|ഫറാഇള്|faraid|inheritance/i, 'الفرائض', 16],
  [/നജസ്|ശുദ്ധി|ത്വഹാറത്ത്|taharah|najasah/i, 'الطهارة النجاسة', 16],
  [/ഹൈള്|നിഫാസ്|hayd|haid|nifas/i, 'الحيض والنفاس', 16],
  [/മിഅ്റാജ്|ഇസ്റാഅ്|isra|miraj/i, 'الإسراء والمعراج', 7],
  [/അഖീദ|ഈമാൻ|aqidah|aqeedah|tawhid/i, 'أهل السنة العقيدة', 1],
  [/തസവ്വുഫ്|സൂഫി|tasawwuf|ikhlas|ഇഖ്‌ലാസ്/i, 'الإخلاص التصوف', 23],
  [/ഉസൂലുൽ\s*ഫിഖ്ഹ്|usul\s*al[- ]?fiqh/i, 'أصول الفقه', 11],
  [/ഖിയാസ്|qiyas/i, 'القياس', 11],
  [/ഇജ്മാഅ്|ijma/i, 'الإجماع', 11],
  [/ആംമ്|ഖാസ്വ്|aam\s*(?:&|and)\s*khas/i, 'العام والخاص', 11],
  [/ഇഅ്റാബ്|നഹ്‌വ്|നഹ്വ്|i['’]?rab|nahw/i, 'النحو الإعراب', 31],
  [/മുബ്തദഅ്|ഖബർ|mubtada|khabar/i, 'المبتدأ والخبر', 31],
  [/ഫാഇൽ|മഫ്ഊൽ|fa['’]?il|maf['’]?ul/i, 'الفاعل المفعول', 31],
  [/സർഫ്|sarf|morphology/i, 'الصرف', 31],
  [/ബലാഗ|balaghah|rhetoric/i, 'البلاغة', 31],
  [/മൻത്വിഖ്|mantiq|logic/i, 'المنطق', null],
  [/തഫ്സീർ|ഖുർആൻ|സൂറത്ത്|ആയത്ത്|tafsir|tafseer|quran|surah|ayah/i, 'تفسير القرآن', 3],
  [/ഹദീസ്|hadith|hadeeth/i, 'الحديث', 6],
  [/ശർത്വുകൾ|ശർത്ത്|conditions|shart|shurut/i, 'شروط', null],
  [/ഫർളുകൾ|ഫർള്|അർകാൻ|fard|arkan|pillars/i, 'أركان فروض', null],
  [/സുന്നത്തുകൾ|സുന്നത്ത്|sunnah|sunnat/i, 'سنن', null],
  [/മുബ്ത്വിലാത്ത്|അസാധു|invalidators|nullifiers/i, 'مبطلات', null],
]

function isGreetingOrCampusAdminQuery(text) {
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
  // Skip Turath search when the student is strictly asking about ICS Academy faculty, classes, or app features
  if (
    /\b(ics\s*academy|manhappatta|faculty|usthads?\s+list|principal|class\s+usthad|attendance|timetable|leave\s+register|staff\s+list)\b/i.test(
      clean,
    ) ||
    /(ഐ\.?സി\.?എസ്|മഞ്ഞപ്പറ്റ|ഫാക്കൽറ്റി|ഉസ്താദുമാർ\s*ആരൊക്കെ|പ്രിൻസിപ്പൽ\s*ആരാണ്|അറ്റൻഡൻസ്|ലീവ്\s*രജിസ്റ്റർ|ടൈംടേബിൾ)/.test(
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
      /(?:السلام\s+عليكم|وعليكم\s+السلام|ورحمة\s+الله|وبركاته|بسم\s+الله\s+الرحمن\s+الرحيم|جزاك\s+الله\s+خيرا|ما\s+هي|ما\s+هو|كيف|لماذا|اشرح|وضح|أخبرني|اذكر|بين|عن|في|من|إلى|على|هل|حكم\s+ما)/g,
      ' ',
    )
  const arabicTokens = (withoutGreetings.match(/[\u0621-\u064A]{3,}/g) || []).filter(
    (w, i, arr) => arr.indexOf(w) === i,
  )
  return arabicTokens.slice(0, 5).join(' ').trim()
}

function inferCategoryId(userMessage, matchedKitabCatId) {
  if (matchedKitabCatId) return matchedKitabCatId
  const msg = String(userMessage || '')
  if (
    /ശാഫിഈ|ഫിഖ്ഹ്|മസ്അല|വുളൂ|നിസ്കാരം|നമസ്കാരം|തയമ്മും|കുളി|നജസ്|ഹൈള്|നിഫാസ്|സകാത്ത്|നോമ്പ്|ഹജ്ജ്|നിക്കാഹ്|ത്വലാഖ്|കച്ചവടം|പലിശ|വഖ്ഫ്|ഫറാഇള്|ഫർള്|ശർത്|മുബ്ത്വിലാത്ത്|\b(fiqh|shafi|shafii|wudu|tayammum|salah|zakat|nikah|talaq|ghusl|hayd|najasah|taharah|masala|hukm|fard|shart)\b|الفقه|الشافعي|الوضوء|التيمم|الصلاة|الزكاة|الصيام|الحج|النكاح|الطلاق|الطهارة|الحيض|البيع|الربا/i.test(
      msg,
    )
  ) {
    return 16 // الفقه الشافعي
  }
  if (/തഫ്സീർ|ഖുർആൻ|സൂറത്ത്|ആയത്ത്|\b(tafsir|tafseer|quran|surah|ayah)\b|تفسير|سورة|آية/i.test(msg)) {
    return 3 // التفسير
  }
  if (/ഹദീസ്|സ്വഹീഹ്|സനദ്|\b(hadith|hadeeth|sunnah|sahih|sanad|narration)\b|حديث|رواه|صحيح|الإسناد/i.test(msg)) {
    return 6 // كتب الحديث
  }
  if (/നഹ്‌വ്|നഹ്വ്|സർഫ്|ഇഅ്റാബ്|മുബ്തദഅ്|ഖബർ|\b(nahw|sarf|irab|i'rab|grammar|mubtada|khabar)\b|النحو|الصرف|الإعراب|المبتدأ|الفاعل/i.test(msg)) {
    return 31 // النحو والصرف
  }
  if (/ഉസൂലുൽ\s*ഫിഖ്ഹ്|ഖിയാസ്|ഇജ്മാഅ്|\b(usul\s*al[- ]?fiqh|qiyas|ijma)\b|أصول\s+الفقه|القياس|الإجماع/i.test(msg)) {
    return 11 // أصول الفقه
  }
  if (/തസവ്വുഫ്|സൂഫി|ഇഖ്‌ലാസ്|\b(tasawwuf|sufi|ihsan|tazkiyah)\b|التصوف|الرقائق/i.test(msg)) {
    return 23 // الرقائق والآداب والأذكار
  }
  return null
}

/**
 * Produces a structured Turath/Shamela search plan:
 * - `query`: clean Classical Arabic content search terms (WITHOUT book titles mixed in)
 * - `bookIds`: specific verified book IDs if the student named a Kitab (e.g. Fathul Mueen -> [11327, 963])
 * - `catId`: subject category ID (e.g. 16 = Shafi'i Fiqh, 6 = Hadith, 3 = Tafsir, 31 = Nahw)
 */
export async function deriveTurathSearchPlan(userMessage, role = 'usthad') {
  if (!userMessage || isGreetingOrCampusAdminQuery(userMessage)) return null

  // 1. Detect explicit Kitab references -> map to verified Turath/Shamela book IDs
  const bookIdsSet = new Set()
  let kitabCatId = null
  let textWithoutBookNames = String(userMessage)

  for (const mapping of KITAB_BOOK_MAPPINGS) {
    if (mapping.pattern.test(userMessage)) {
      for (const id of mapping.bookIds) bookIdsSet.add(id)
      if (!kitabCatId && mapping.catId) kitabCatId = mapping.catId
      if (mapping.stripArabic) {
        textWithoutBookNames = textWithoutBookNames.replace(mapping.stripArabic, ' ')
      }
    }
  }

  const bookIds = Array.from(bookIdsSet)
  let inferredCatId = inferCategoryId(userMessage, kitabCatId)

  // 2. Collect content terms from direct Arabic and fast topic dictionary
  const mappedTerms = []
  for (const [pattern, arTerm, termCat] of SCHOLARLY_TOPIC_TO_ARABIC) {
    if (pattern.test(userMessage)) {
      mappedTerms.push(arTerm)
      if (!inferredCatId && termCat) inferredCatId = termCat
      if (mappedTerms.length >= 3) break
    }
  }

  const directArabic = extractDirectArabicKeywords(textWithoutBookNames)
  if (directArabic && mappedTerms.length > 0) {
    const combined = Array.from(
      new Set([...mappedTerms.flatMap((t) => t.split(/\s+/)), ...directArabic.split(/\s+/)]),
    ).slice(0, 4)
    return { query: combined.join(' '), bookIds, catId: inferredCatId }
  }
  if (directArabic.length >= 3) {
    return { query: directArabic, bookIds, catId: inferredCatId }
  }
  if (mappedTerms.length > 0) {
    const dedup = Array.from(new Set(mappedTerms.flatMap((t) => t.split(/\s+/)))).slice(0, 4)
    return { query: dedup.join(' '), bookIds, catId: inferredCatId }
  }

  // 3. For any other scholarly/Islamic question (in Malayalam, Manglish, English, Urdu, etc.),
  // use fast Gemini keyword extraction to get exact Classical Arabic search keywords
  const looksIslamicOrKitabQuery =
    role === 'usthad' ||
    bookIds.length > 0 ||
    inferredCatId !== null ||
    /\b(fiqh|hadith|tafsir|quran|shafi|imam|kitab|madhhab|sunnah|fatwa|usul|nahw|sarf|aqidah|ibadah|zakat|salah|wudu|nikah|islamic|islam|prophet|sahabah|masala|hukm|daleel|dalil|turath|shamela|shamila|surah|ayah|haram|halal|makruh|wajib|mustahab|bidah|dua|dhikr|seerah|khilafah|ashari|maturidi|ghazali|nawawi|rafii|ramli|ibn\s*hajar|makhdoom|reference|ibarah|ibarat)\b/i.test(
      userMessage,
    ) ||
    /(ഫിഖ്ഹ്|ഹദീസ്|തഫ്സീർ|ഖുർആൻ|കിതാബ്|മദ്ഹബ്|സുന്നത്ത്|ഫത്‌വ|ഇസ്ലാമിക|ഇസ്‌ലാം|ഇമാം|നബി|സ്വഹാബ|മസ്അല|ഹുക്മ്|ദലീൽ|തുറാസ്|ശാമില|ഷാമില|ഹറാം|ഹലാൽ|കറാഹത്ത്|വാജിബ്|ദുആ|ദിക്ർ|സീറ|അശ്അരി|ശാഫിഈ|ഗസാലി|നവവി|മഖ്ദൂം|ഇബാറത്ത്|റഫറൻസ്)/.test(
      userMessage,
    )

  if (!looksIslamicOrKitabQuery) return null

  const keys = getGeminiApiKeys({ excludeCoolingDown: true })
  if (!keys[0]) return null

  try {
    const ai = getGenAiClient(keys[0])
    const resp = await withTimeout(
      ai.models.generateContent({
        model: 'gemini-3.5-flash-lite',
        contents: `Convert this Islamic/Arabic study question into 2 to 4 concise Classical Arabic content search keywords for Al-Maktaba Al-Shamela / Turath.io.
RULES:
- Output ONLY the Classical Arabic topic/ruling keywords (e.g. "شروط التيمم", "نواقض الوضوء", "أحكام المسح على الخفين").
- DO NOT include book names (like فتح المعين or تحفة المحتاج) or punctuation or Malayalam/English text.
- If the question is NOT about Islam, Fiqh, Hadith, Tafsir, Quran, Arabic grammar, or Islamic history, reply NONE.

Question: ${String(userMessage).slice(0, 400)}`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        },
      }),
      3600,
      'turath-query-extract',
    )
    const raw = (resp.text || '').trim()
    if (!raw || /NONE/i.test(raw)) return null
    const cleanAr = extractDirectArabicKeywords(raw)
    if (cleanAr.length < 3) return null
    return { query: cleanAr, bookIds, catId: inferredCatId }
  } catch {
    return null
  }
}

export async function deriveTurathArabicQuery(userMessage, role = 'usthad') {
  const plan = await deriveTurathSearchPlan(userMessage, role)
  return plan ? plan.query : null
}

async function fetchTurathSearchJson(cleanQuery, apiKey, opts = {}) {
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), 5000)
  try {
    const params = new URLSearchParams({
      q: cleanQuery,
      ver: '3',
    })
    if (opts.bookId) params.set('book', String(opts.bookId))
    if (opts.catId && !opts.bookId) params.set('cat', String(opts.catId))
    const url = `https://api.turath.io/search?${params.toString()}`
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

async function queryTurathRows(cleanQuery, apiKey, opts = {}) {
  try {
    let response = await fetchTurathSearchJson(cleanQuery, apiKey, opts)
    if (apiKey && (response.status === 401 || response.status === 403)) {
      response = await fetchTurathSearchJson(cleanQuery, '', opts)
    }
    if (!response.ok) return []
    const payload = await response.json()
    return Array.isArray(payload?.data) ? payload.data : []
  } catch {
    return []
  }
}

function parseTurathRowToSource(row, requestedBookIdsSet, preferredCatId) {
  const bookId = Number(row?.book_id)
  if (!Number.isFinite(bookId) || bookId <= 0) return null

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
  if (!bookName) return null

  const rawExcerpt = stripTurathHtml(row.text || row.snip || '')
  if (!rawExcerpt || rawExcerpt.length < 12) return null

  const catId = Number(row?.cat_id)
  const pageIdNum = Number(metaObj.page_id)
  const pageNum = Number(metaObj.page)
  const volStr =
    metaObj.vol !== undefined && metaObj.vol !== null ? String(metaObj.vol).trim() : ''
  const headings = Array.isArray(metaObj.headings)
    ? metaObj.headings.map((h) => String(h || '').trim()).filter(Boolean).slice(0, 3)
    : []

  // Quality & scholarly relevance score (prioritizes requested Kitabs + classical Sunni/Shafi'i books)
  let score = 0
  if (requestedBookIdsSet.has(bookId)) score += 100
  if (PRIORITY_CLASSICAL_BOOK_IDS.has(bookId)) score += 45
  if (preferredCatId && catId === preferredCatId) score += 25
  if (catId === 16) score += 15 // Shafi'i Fiqh bonus for ICS Academy Da'wa College
  if (headings.length > 0) score += 8
  if (Number.isFinite(pageNum) && pageNum > 0) score += 5
  if (rawExcerpt.length >= 120) score += 6

  // Demote contemporary lecture transcripts, manuscript catalogs, and magazines
  if (LOW_PRIORITY_CAT_IDS.has(catId)) score -= 60
  if (NOISY_TITLE_PATTERN.test(bookName)) score -= 50

  return {
    score,
    source: {
      bookId,
      bookName,
      authorName: String(metaObj.author_name || '').trim() || 'مؤلف كلاسيكي',
      ...(volStr ? { volume: volStr } : {}),
      ...(Number.isFinite(pageNum) && pageNum > 0 ? { page: pageNum } : {}),
      ...(Number.isFinite(pageIdNum) && pageIdNum > 0 ? { pageId: pageIdNum } : {}),
      headings,
      excerpt: rawExcerpt.slice(0, 950),
      turathUrl:
        Number.isFinite(pageIdNum) && pageIdNum > 0
          ? `https://app.turath.io/book/${bookId}?page=${pageIdNum}`
          : `https://app.turath.io/book/${bookId}`,
      shamelaUrl:
        Number.isFinite(pageIdNum) && pageIdNum > 0
          ? `https://shamela.ws/book/${bookId}/${pageIdNum}`
          : `https://shamela.ws/book/${bookId}`,
    },
  }
}

export async function searchTurathShamelaCorpus(arabicQuery, maxResults = 4, options = {}) {
  const cleanQuery = String(arabicQuery || '').trim().replace(/\s+/g, ' ').slice(0, 120)
  if (!cleanQuery) return []

  const bookIds = Array.isArray(options?.bookIds)
    ? options.bookIds.map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0)
    : []
  const catId = Number.isFinite(Number(options?.catId)) && Number(options?.catId) > 0
    ? Number(options.catId)
    : null

  const apiKey = getTurathApiKey()
  const cacheKey = `${cleanQuery}|${maxResults}|b:${bookIds.join(',')}|c:${catId || ''}|${apiKey ? 'auth' : 'pub'}`
  const cached = turathSearchCache.get(cacheKey)
  if (cached && Date.now() - cached.cachedAt < TURATH_SEARCH_CACHE_TTL_MS) {
    return cached.sources
  }

  try {
    const requestedBookIdsSet = new Set(bookIds)
    const collectedRows = []

    // 1. If the student asked about specific Kitab(s), search inside those exact books first!
    if (bookIds.length > 0) {
      const bookSearches = await Promise.all(
        bookIds.slice(0, 3).map((bId) => queryTurathRows(cleanQuery, apiKey, { bookId: bId })),
      )
      for (const rows of bookSearches) {
        collectedRows.push(...rows.slice(0, 4))
      }
    }

    // 2. Supplement with subject-category search (e.g. cat=16 for Shafi'i Fiqh, cat=6 for Hadith, cat=3 for Tafsir)
    if (catId && collectedRows.length < maxResults * 2) {
      const catRows = await queryTurathRows(cleanQuery, apiKey, { catId })
      collectedRows.push(...catRows)
    }

    // 3. Fallback to general corpus search ONLY if targeted searches found too few matches
    if (collectedRows.length < maxResults) {
      const broadRows = await queryTurathRows(cleanQuery, apiKey)
      collectedRows.push(...broadRows)
    }

    // 4. Rank results: prefer requested Kitabs and authoritative classical books, filter out noisy transcripts
    const scored = []
    for (const row of collectedRows) {
      const parsed = parseTurathRowToSource(row, requestedBookIdsSet, catId)
      if (parsed) scored.push(parsed)
    }

    scored.sort((a, b) => b.score - a.score)

    const seenBookIds = new Set()
    const sources = []
    for (const item of scored) {
      // Allow up to 2 passages from the SAME book only if the user explicitly requested a single specific book
      const allowDuplicateSingleBook = bookIds.length === 1 && requestedBookIdsSet.has(item.source.bookId)
      const dedupeKey = allowDuplicateSingleBook
        ? `${item.source.bookId}:${item.source.pageId || item.source.page || sources.length}`
        : String(item.source.bookId)
      if (seenBookIds.has(dedupeKey)) continue
      seenBookIds.add(dedupeKey)
      sources.push(item.source)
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
The following authentic passages were retrieved LIVE right now from classical Islamic books in the Turath / Al-Maktaba Al-Shamela database:

${formatted}

STRICT CITATION & ANTI-HALLUCINATION RULES FOR THESE LIVE SOURCES:
- Base your answer directly on the relevant passages above.
- When citing a passage above, quote the EXACT Arabic عبارت (Ibarah) in a blockquote (> ...) and write the EXACT Book Name (اسم الكتاب), Author, and Volume/Page (ج / ص) shown above — NEVER alter or invent a different page/volume number!
- If any retrieved passage above is NOT relevant to the student's exact question, ignore that irrelevant passage and do NOT force-cite it.
- NEVER fabricate or guess volume numbers, page numbers, hadith numbers, or Arabic Ibarats that do not appear in the verified passages above.`
}
