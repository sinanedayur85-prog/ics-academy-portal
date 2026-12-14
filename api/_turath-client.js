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
    pattern:
      /അൽഫിയ്യ?|അല്ഫിയ്യ?|അൽഫിയ|അല്ഫിയ|ഇബ്നു\s*അഖീൽ|alfiy+ah?|ibn\s*aqil|ألفية(?:\s+ابن\s+مالك)?|الالفية|الألفية|شرح\s+ابن\s+عقيل/i,
    bookIds: [9904, 1091, 8522], // شرح ابن عقيل + ألفية ابن مالك (مرقمة 1-1002) + ألفية ط التعاون
    catId: 31,
    stripArabic: /شرح\s+ابن\s+عقيل|ألفية\s+ابن\s+مالك|الألفية|الالفية|ألفية/g,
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
  1091, // ألفية ابن مالك المرقمة (متون طالب العلم)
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

const turathBookMetaCache = new Map()
const alfiyyahPageCache = new Map()

export function clearTurathSearchCache() {
  turathSearchCache.clear()
  turathBookMetaCache.clear()
  alfiyyahPageCache.clear()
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
  [/ഫർളുകൾ|ഫർള്|fard|farz|فروض/i, 'فروض', null],
  [/അർകാൻ|arkan|pillars|أركان/i, 'أركان', null],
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
      1800,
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
  const timeoutId = setTimeout(() => controller.abort(), 3500)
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

const ALFIYYAH_NUMBERED_BOOK_ID = 1091
const ALFIYYAH_SHARH_IBN_AQIL_BOOK_ID = 9904
const ALFIYYAH_MIN_PAGE = 8
const ALFIYYAH_MAX_PAGE = 109
const ALFIYYAH_MAX_BAYT = 1002

const ALFIYYAH_MENTION_PATTERN =
  /അൽഫിയ്യ?|അല്ഫിയ്യ?|അൽഫിയ|അല്ഫിയ|alfiy+ah?|ألفية(?:\s+ابن\s+مالك)?|الالفية|الألفية/i

const BAYT_WORD_PATTERN =
  /ബൈത്(?:ത്|ത|തി|തുകൾ|തുകളെ)?|വരി(?:കൾ)?|\bbayts?\b|\bbaits?\b|\bverses?\b|\blines?\b|البيت|الأبيات|بيت(?:\s+رقم)?/i

function normalizeDigits(text) {
  return String(text || '')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
}

function stripArabicDiacritics(text) {
  return String(text || '').replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g, '')
}

/**
 * Extracts a 1..1002 bayt number from Malayalam, Arabic, or English text (digits OR words).
 */
function extractBaytNumberFromText(rawText) {
  const text = normalizeDigits(rawText)

  // 1. Direct numeric forms (e.g. "100-ാം ബൈത്ത്", "ബൈത്ത് 100", "100th bayt", "البيت 100", "verse 100")
  const numericPatterns = [
    /(?:ബൈത്(?:ത്|ത)?|വരി|bayt|bait|verse|line|البيت|بيت)(?:\s*(?:നമ്പർ|number|no\.?|#|رقم|:|-))?\s*(\d{1,4})/i,
    /(\d{1,4})\s*(?:(?:-|–)?ാം|ാമത്തെ|ാമത്|st|nd|rd|th)?\s*(?:ബൈത്(?:ത്|ത)?|വരി|bayt|bait|verse|line|البيت|بيت)/i,
    /\b(\d{1,4})\b/,
  ]
  for (const pat of numericPatterns) {
    const m = pat.exec(text)
    if (m) {
      const n = Number(m[1])
      if (Number.isInteger(n) && n >= 1 && n <= ALFIYYAH_MAX_BAYT) {
        return n
      }
    }
  }

  // 2. Malayalam compound & standalone ordinal/cardinal words (e.g. "നൂറാമത്തെ", "നൂറ്റി ഒന്നാമത്തെ", "അമ്പതാമത്തെ", "ഇരുപത്തിയഞ്ചാമത്തെ")
  if (/അവസാനത്തെ/.test(text)) return ALFIYYAH_MAX_BAYT
  if (/ആദ്യത്തെ|ഒന്നാമത്തെ/.test(text) && !/നൂറ|ഇരുപ|മുപ്പ|നാല്പ|അമ്പ|അറുപ|എഴുപ|എൺപ|തൊണ്ണൂ|ആയിര/.test(text)) {
    return 1
  }

  const mlHundreds = [
    [/തൊള്ളായിര(?:ത്തി|ത്താമത്തെ|ം)?/, 900],
    [/എണ്ണൂറ(?:ി|ാമത്തെ|്)?|എണ്ണൂറ്റി/, 800],
    [/എഴുന്നൂറ(?:ി|ാമത്തെ|്)?|എഴുന്നൂറ്റി/, 700],
    [/അറുനൂറ(?:ി|ാമത്തെ|്)?|അറുനൂറ്റി/, 600],
    [/അഞ്ഞൂറ(?:ി|ാമത്തെ|്)?|അഞ്ഞൂറ്റി/, 500],
    [/നാനൂറ(?:ി|ാമത്തെ|്)?|നാനൂറ്റി/, 400],
    [/മുന്നൂറ(?:ി|ാമത്തെ|്)?|മുന്നൂറ്റി/, 300],
    [/ഇരുന്നൂറ(?:ി|ാമത്തെ|്)?|ഇരുന്നൂറ്റി/, 200],
    [/നൂറ്റി|നൂറ്റൊ|നൂറാമത്തെ|നൂറാമത്|നൂറ്/, 100],
  ]
  const mlTens = [
    [/തൊണ്ണൂറ(?:ി|ാമത്തെ|്)?|തൊണ്ണൂറ്റി/, 90],
    [/എൺപത(?:ി|ാമത്തെ|്)?|എൺപത്തി/, 80],
    [/എഴുപത(?:ി|ാമത്തെ|്)?|എഴുപത്തി/, 70],
    [/അറുപത(?:ി|ാമത്തെ|്)?|അറുപത്തി/, 60],
    [/അമ്പത(?:ി|ാമത്തെ|്)?|അമ്പത്തി/, 50],
    [/നാല്പത(?:ി|ാമത്തെ|്)?|നാല്പത്തി|നാൽപത(?:ി|ാമത്തെ|്)?|നാൽപത്തി/, 40],
    [/മുപ്പത(?:ി|ാമത്തെ|്)?|മുപ്പത്തി/, 30],
    [/ഇരുപത(?:ി|ാമത്തെ|്)?|ഇരുപത്തി/, 20],
    [/പത്തൊമ്പത(?:ാമത്തെ|്)?|പത്തൊൻപത(?:ാമത്തെ|്)?/, 19],
    [/പതിനെട്ട(?:ാമത്തെ|്)?/, 18],
    [/പതിനേഴ(?:ാമത്തെ|്)?/, 17],
    [/പതിനാറ(?:ാമത്തെ|്)?/, 16],
    [/പതിനഞ്ച(?:ാമത്തെ|്)?/, 15],
    [/പതിനാല(?:ാമത്തെ|്)?/, 14],
    [/പതിമൂന്ന(?:ാമത്തെ|്)?/, 13],
    [/പന്ത്രണ്ട(?:ാമത്തെ|്)?/, 12],
    [/പതിനൊന്ന(?:ാമത്തെ|്)?/, 11],
    [/പത്താമത്തെ|പത്താമത്/, 10],
  ]
  const mlUnits = [
    [/ഒമ്പതാമത്തെ|ഒൻപതാമത്തെ/, 9],
    [/എട്ടാമത്തെ/, 8],
    [/ഏഴാമത്തെ/, 7],
    [/ആറാമത്തെ/, 6],
    [/അഞ്ചാമത്തെ/, 5],
    [/നാലാമത്തെ/, 4],
    [/മൂന്നാമത്തെ/, 3],
    [/രണ്ടാമത്തെ/, 2],
    [/ഒന്നാമത്തെ|നൂറ്റൊന്നാമത്തെ/, 1],
  ]

  let mlTotal = 0
  if (/ആയിരത്താമത്തെ|ആയിരത്തി|ആയിരം/.test(text)) {
    mlTotal += 1000
  }
  for (const [pat, val] of mlHundreds) {
    if (pat.test(text)) {
      mlTotal += val
      break
    }
  }
  let matchedTeen = false
  for (const [pat, val] of mlTens) {
    if (pat.test(text)) {
      mlTotal += val
      if (val >= 11 && val <= 19) matchedTeen = true
      break
    }
  }
  if (!matchedTeen) {
    for (const [pat, val] of mlUnits) {
      if (pat.test(text)) {
        mlTotal += val
        break
      }
    }
  }
  if (mlTotal >= 1 && mlTotal <= ALFIYYAH_MAX_BAYT) {
    return mlTotal
  }

  // 3. Arabic word ordinals (strip Alfiyyah book title first so "الألفية" never matches "الألف")
  const arNoDiac = stripArabicDiacritics(text).replace(/الألفية|الالفية|ألفية|الفية/g, ' ')
  const arOrdinals = [
    [/الاخير|الأخير/, ALFIYYAH_MAX_BAYT],
    [/(?:^|\s)(?:الالف|الألف)(?:\s|$|[؟?.!،])/, 1000],
    [/المائتين|المائتان|المئتين|المئتان/, 200],
    [/المائة|المئة|المية/, 100],
    [/الخمسون|الخمسين/, 50],
    [/العاشر/, 10],
    [/التاسع/, 9],
    [/الثامن/, 8],
    [/السابع/, 7],
    [/السادس/, 6],
    [/الخامس/, 5],
    [/الرابع/, 4],
    [/الثالث/, 3],
    [/الثاني/, 2],
    [/الاول|الأول/, 1],
  ]
  for (const [pat, val] of arOrdinals) {
    if (pat.test(arNoDiac)) return val
  }

  // 4. English word ordinals
  const enOrdinals = [
    [/\blast\b|\bfinal\b/i, ALFIYYAH_MAX_BAYT],
    [/\bthousandth\b/i, 1000],
    [/\btwo\s+hundredth\b/i, 200],
    [/\bhundredth\b/i, 100],
    [/\bfiftieth\b/i, 50],
    [/\btwentieth\b/i, 20],
    [/\btenth\b/i, 10],
    [/\bninth\b/i, 9],
    [/\beighth\b/i, 8],
    [/\bseventh\b/i, 7],
    [/\bsixth\b/i, 6],
    [/\bfifth\b/i, 5],
    [/\bfourth\b/i, 4],
    [/\bthird\b/i, 3],
    [/\bsecond\b/i, 2],
    [/\bfirst\b/i, 1],
  ]
  for (const [pat, val] of enOrdinals) {
    if (pat.test(text)) return val
  }

  return null
}

function historyMentionsAlfiyyah(history) {
  if (!Array.isArray(history) || history.length === 0) return false
  const recent = history.slice(-6)
  return recent.some((turn) => {
    const t = String(turn?.text || '')
    return ALFIYYAH_MENTION_PATTERN.test(t) || /ابن\s*مالك|ഇബ്നു\s*മാലിക്|അൽഫിയ/.test(t)
  })
}

function extractLastBaytNumberFromHistory(history) {
  if (!Array.isArray(history) || history.length === 0) return null
  const recent = history.slice(-4).reverse()
  for (const turn of recent) {
    const t = normalizeDigits(String(turn?.text || ''))
    const rangeEnd = /(?:മുതൽ|to|-|–|إلى)\s*(\d{1,4})\b/i.exec(t)
    if (rangeEnd) {
      const n = Number(rangeEnd[1])
      if (Number.isInteger(n) && n >= 1 && n < ALFIYYAH_MAX_BAYT) return n
    }
    const lastVerse = /(?:\n|^)\s*(\d{1,4})\.\s+[\u0600-\u06FF]/g
    let m
    let maxFound = null
    while ((m = lastVerse.exec(t)) !== null) {
      const n = Number(m[1])
      if (Number.isInteger(n) && n >= 1 && n < ALFIYYAH_MAX_BAYT) {
        maxFound = n
      }
    }
    if (maxFound !== null) return maxFound
  }
  return null
}

const ALFIYYAH_RANGE_MAX_COUNT = 150

/**
 * Extracts a bayt range like:
 *  - "ആദ്യത്തെ 100 ബൈത്ത്" / "first 100 bayts" / "أول 100 بيت" -> { startBayt: 1, endBayt: 100 }
 *  - "1 മുതൽ 50 വരെയുള്ള ബൈത്തുകൾ" / "bayts 1 to 50" / "1-50" -> { startBayt: 1, endBayt: 50 }
 *  - "അടുത്ത 50 ബൈത്ത്" / "next 50 bayts" -> continues from history
 */
function extractBaytRangeFromText(rawText, history = []) {
  const text = normalizeDigits(rawText)

  // 1. Explicit "X to Y" / "X മുതൽ Y" / "X-Y" / "من X إلى Y"
  const explicitRangePatterns = [
    /(\d{1,4})\s*(?:മുതൽ|to|through|until|–|-|إلى|حتى)\s*(\d{1,4})/i,
    /من\s*(?:البيت\s*)?(\d{1,4})\s*(?:إلى|حتى|-)\s*(\d{1,4})/i,
  ]
  for (const pat of explicitRangePatterns) {
    const m = pat.exec(text)
    if (m) {
      const a = Number(m[1])
      const b = Number(m[2])
      if (Number.isInteger(a) && Number.isInteger(b) && a >= 1 && b > a && a <= ALFIYYAH_MAX_BAYT) {
        const clampedEnd = Math.min(b, ALFIYYAH_MAX_BAYT, a + ALFIYYAH_RANGE_MAX_COUNT - 1)
        return { startBayt: a, endBayt: clampedEnd, requestedEnd: Math.min(b, ALFIYYAH_MAX_BAYT) }
      }
    }
  }

  // 2. "ആദ്യത്തെ N ബൈത്ത്" / "first N bayts" / "أول N بيت"
  const firstNPatterns = [
    /(?:ആദ്യത്തെ|ആദ്യ|തുടക്കത്തിലെ|first|starting|initial|أول|أولى)\s*(\d{1,4})\s*(?:ബൈത്|വരി|bayt|bait|verse|line|أبيات|بيت)/i,
    /(?:ആദ്യത്തെ|first|أول)\s*(?:നൂറ്|നൂറു|hundred|مائة|مئة)\s*(?:ബൈത്|വരി|bayt|verse|أبيات|بيت)/i,
    /(?:ആദ്യത്തെ|first|أول)\s*(?:അമ്പത്|അമ്പതു|fifty|خمسين|خمسون)\s*(?:ബൈത്|വരി|bayt|verse|أبيات|بيت)/i,
    /(?:ആദ്യത്തെ|first|أول)\s*(?:പത്ത്|പത്തു|ten|عشرة|عشر)\s*(?:ബൈത്|വരി|bayt|verse|أبيات|بيت)/i,
    /(?:ബൈത്(?:തുകൾ)?|bayts?|verses?|الأبيات)\s*(?:ആദ്യത്തെ|first|أول)\s*(\d{1,4})/i,
  ]
  for (let i = 0; i < firstNPatterns.length; i++) {
    const m = firstNPatterns[i].exec(text)
    if (m) {
      let count = m[1] ? Number(m[1]) : i === 1 ? 100 : i === 2 ? 50 : 10
      if (Number.isInteger(count) && count >= 2) {
        const requestedEnd = Math.min(count, ALFIYYAH_MAX_BAYT)
        const clampedEnd = Math.min(requestedEnd, ALFIYYAH_RANGE_MAX_COUNT)
        return { startBayt: 1, endBayt: clampedEnd, requestedEnd }
      }
    }
  }

  // 3. "അടുത്ത N ബൈത്ത്" / "next N bayts" / "الـ N بيت التالية"
  const nextNMatch =
    /(?:അടുത്ത|ബാക്കി|തുടർന്നുള്ള|next|following|more|التالية|القادمة)\s*(\d{1,4})\s*(?:ബൈത്|വരി|bayt|bait|verse|line|أبيات|بيت)/i.exec(
      text,
    )
  if (nextNMatch) {
    const count = Number(nextNMatch[1])
    if (Number.isInteger(count) && count >= 2) {
      const prevEnd = extractLastBaytNumberFromHistory(history) || 0
      const startBayt = Math.min(prevEnd + 1, ALFIYYAH_MAX_BAYT)
      const requestedEnd = Math.min(startBayt + count - 1, ALFIYYAH_MAX_BAYT)
      const clampedEnd = Math.min(requestedEnd, startBayt + ALFIYYAH_RANGE_MAX_COUNT - 1)
      if (clampedEnd > startBayt) {
        return { startBayt, endBayt: clampedEnd, requestedEnd }
      }
    }
  }

  // 4. "100 ബൈത്ത് order ആയി അയക്കുമോ" (plural count + order/list without "first")
  const orderCountMatch =
    /\b(\d{1,3})\s*(?:ബൈത്(?:ത്|ത|തുകൾ)?|വരികൾ|bayts?|verses?|أبيات|بيت)\b/i.exec(text)
  if (
    orderCountMatch &&
    /(?:order|ക്രമത്തിൽ|ക്രമമായി|വരിവരിയായി|ലിസ്റ്റ്|list|in\s+order|بالترتيب|مرتبة|അയക്ക|തരൂ|send)/i.test(
      text,
    ) &&
    !/\d+\s*(?:-?ാം|ാമത്തെ|ാമത്|st|nd|rd|th)\b/i.test(text)
  ) {
    const count = Number(orderCountMatch[1])
    if (Number.isInteger(count) && count >= 2 && count <= ALFIYYAH_MAX_BAYT) {
      const requestedEnd = Math.min(count, ALFIYYAH_MAX_BAYT)
      const clampedEnd = Math.min(requestedEnd, ALFIYYAH_RANGE_MAX_COUNT)
      return { startBayt: 1, endBayt: clampedEnd, requestedEnd }
    }
  }

  return null
}

/**
 * Detects whether the user is asking for:
 *  1. A range of numbered bayts of Alfiyyah Ibn Malik (e.g. "ആദ്യത്തെ 100 ബൈത്ത്", "1 to 50"), OR
 *  2. An exact numbered bayt of Alfiyyah Ibn Malik (1..1002), OR
 *  3. A specific printed page (and optional volume) of any mapped classical Kitab.
 */
export function detectDirectTurathReference(userMessage, history = []) {
  if (!userMessage || isGreetingOrCampusAdminQuery(userMessage)) return null
  const normalized = normalizeDigits(userMessage)
  const hasAlfiyyahContext =
    ALFIYYAH_MENTION_PATTERN.test(normalized) || historyMentionsAlfiyyah(history)

  // 1. Range of Alfiyyah bayts (e.g. "ആദ്യത്തെ 100 ബൈത്ത് order ആയി അയക്കുമോ", "bayts 1 to 50")
  if (hasAlfiyyahContext && BAYT_WORD_PATTERN.test(normalized)) {
    const range = extractBaytRangeFromText(normalized, history)
    if (range) {
      const wantsDetailedExplanation =
        range.endBayt - range.startBayt <= 4 &&
        /(?:വിശദീകരിക്ക|വ്യാഖ്യാന|അർത്ഥം|ഇഅ്റാബ്|explain|meaning|commentary|sharh|اشرح|شرح|إعراب)/i.test(
          normalized,
        )
      return {
        type: 'alfiyyah_bayt_range',
        bookId: ALFIYYAH_NUMBERED_BOOK_ID,
        startBayt: range.startBayt,
        endBayt: range.endBayt,
        requestedEnd: range.requestedEnd,
        directAnswerOnly: !wantsDetailedExplanation,
      }
    }
  }

  // 2. Exact single numbered bayt in Alfiyyah Ibn Malik
  if (hasAlfiyyahContext && BAYT_WORD_PATTERN.test(normalized)) {
    const baytNumber = extractBaytNumberFromText(normalized)
    if (baytNumber && baytNumber >= 1 && baytNumber <= ALFIYYAH_MAX_BAYT) {
      return {
        type: 'alfiyyah_bayt',
        bookId: ALFIYYAH_NUMBERED_BOOK_ID,
        sharhBookId: ALFIYYAH_SHARH_IBN_AQIL_BOOK_ID,
        baytNumber,
      }
    }
  }

  // 3. Direct page lookup in any mapped Kitab (excluding essay length requests like "5 പേജ് നോട്ട് എഴുതുക")
  const looksLikeEssayLength =
    /(\d{1,2})\s*(?:pages?|pgs?|പേജ്|പേജുകൾ|പേജുള്ള)\s*(?:essay|notes?|article|speech|paper|document|നോട്ട്|ഉപന്യാസം|പ്രബന്ധം|എഴുത|തയ്യാറാക്ക)/i.test(
      normalized,
    )
  if (!looksLikeEssayLength) {
    let matchedBookId = null
    for (const mapping of KITAB_BOOK_MAPPINGS) {
      if (mapping.pattern.test(normalized)) {
        matchedBookId = mapping.bookIds[0]
        break
      }
    }

    if (matchedBookId) {
      const pageMatch =
        /(?:പേജ്(?:\s*നമ്പർ)?|page(?:\s*no\.?|\s*number)?|pg\.?|p\.|صفحة|ص)\s*[:#\-]?\s*(\d{1,4})/i.exec(
          normalized,
        ) || /(\d{1,4})\s*(?:-?ാം|ാമത്തെ|st|nd|rd|th)?\s*(?:പേജ്|പേജിൽ|പേജിലെ|page)/i.exec(normalized)

      if (pageMatch) {
        const pageNumber = Number(pageMatch[1])
        if (Number.isInteger(pageNumber) && pageNumber >= 1 && pageNumber <= 5000) {
          const volMatch =
            /(?:വാല്യം|ജുസ്അ്|വോളിയം|vol(?:ume)?\.?|v\.|الجزء|ج)\s*[:#\-]?\s*(\d{1,2})/i.exec(
              normalized,
            ) || /(\d{1,2})\s*(?:-?ാം|ാമത്തെ)?\s*(?:വാല്യം|ജുസ്അ്|volume)/i.exec(normalized)
          const volume = volMatch ? String(Number(volMatch[1])) : undefined
          return {
            type: 'book_page',
            bookId: matchedBookId,
            pageNumber,
            ...(volume ? { volume } : {}),
          }
        }
      }
    }
  }

  return null
}

async function fetchTurathJsonEndpoint(pathWithQuery, apiKey) {
  const fetchOnce = async (token) => {
    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), 4500)
    try {
      const url = `https://api.turath.io${pathWithQuery}`
      const headers = {
        Accept: 'application/json',
        'User-Agent': 'ICS-Academy-Manhappatta-Scholarly-Client/1.0',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      }
      const res = await fetch(url, { method: 'GET', headers, signal: controller.signal })
      clearTimeout(timeoutId)
      return res
    } catch (err) {
      clearTimeout(timeoutId)
      throw err
    }
  }

  let response = await fetchOnce(apiKey)
  if (apiKey && (response.status === 401 || response.status === 403)) {
    response = await fetchOnce('')
  }
  if (!response.ok) return null
  return await response.json()
}

/**
 * Parses numbered Alfiyyah verses (١. .. ١٠٠٢.) and <span data-type="title"> headings
 * from a Turath book 1091 page HTML string.
 */
function parseAlfiyyahPageHtml(rawHtml) {
  const html = String(rawHtml || '')
  const titles = []
  const titleRegex = /<span[^>]*data-type="title"[^>]*>([\s\S]*?)<\/span>/gi
  let tm
  while ((tm = titleRegex.exec(html)) !== null) {
    const cleanTitle = stripTurathHtml(tm[1]).replace(/^\[|\]$/g, '').trim()
    if (cleanTitle) {
      titles.push({ index: tm.index, title: cleanTitle })
    }
  }

  const verseStarts = []
  const verseStartRegex = /([٠-٩]{1,4})\.\s+/g
  let vm
  while ((vm = verseStartRegex.exec(html)) !== null) {
    const num = Number(normalizeDigits(vm[1]))
    if (Number.isInteger(num) && num >= 1 && num <= ALFIYYAH_MAX_BAYT) {
      verseStarts.push({
        num,
        matchStart: vm.index,
        textStart: vm.index + vm[0].length,
      })
    }
  }

  const verses = []
  for (let i = 0; i < verseStarts.length; i++) {
    const curr = verseStarts[i]
    const nextStart = i + 1 < verseStarts.length ? verseStarts[i + 1].matchStart : html.length

    // Stop before any mid-page title span that belongs to the NEXT verse
    let sliceEnd = nextStart
    for (const t of titles) {
      if (t.index > curr.textStart && t.index < sliceEnd) {
        sliceEnd = t.index
        break
      }
    }

    let chapter = ''
    for (const t of titles) {
      if (t.index < curr.matchStart) {
        chapter = t.title
      }
    }

    const rawSlice = html.slice(curr.textStart, sliceEnd)
    const cleanVerse = stripTurathHtml(rawSlice)
      .replace(/\* \* \*[\s\S]*$/, '')
      .replace(/تم بحمد[\s\S]*$/, '')
      .replace(/\s+/g, ' ')
      .trim()

    if (cleanVerse.length >= 10) {
      verses.push({
        num: curr.num,
        text: cleanVerse,
        chapter,
      })
    }
  }

  const lastTitle = titles.length > 0 ? titles[titles.length - 1].title : ''
  return { verses, lastTitle }
}

async function fetchParsedAlfiyyahPage(pg, apiKey) {
  if (alfiyyahPageCache.has(pg)) {
    return alfiyyahPageCache.get(pg)
  }
  const payload = await fetchTurathJsonEndpoint(
    `/page?book_id=${ALFIYYAH_NUMBERED_BOOK_ID}&pg=${pg}&ver=3`,
    apiKey,
  )
  if (!payload || typeof payload.text !== 'string') return null
  const parsed = parseAlfiyyahPageHtml(payload.text)
  const record = {
    pg,
    meta: payload.meta || '',
    verses: parsed.verses,
    lastTitle: parsed.lastTitle,
    minBayt: parsed.verses.length > 0 ? parsed.verses[0].num : null,
    maxBayt: parsed.verses.length > 0 ? parsed.verses[parsed.verses.length - 1].num : null,
  }
  alfiyyahPageCache.set(pg, record)
  return record
}

/**
 * Retrieves an exact numbered bayt (1..1002) of Alfiyyah Ibn Malik directly from Turath.io
 * book 1091 (canonical numbered & fully vocalized edition), plus matching Sharh Ibn Aqil
 * commentary from Turath book 9904.
 */
export async function lookupAlfiyyahBaytFromTurath(baytNumber) {
  const num = Number(baytNumber)
  if (!Number.isInteger(num) || num < 1 || num > ALFIYYAH_MAX_BAYT) return null

  const apiKey = getTurathApiKey()
  let lo = ALFIYYAH_MIN_PAGE
  let hi = ALFIYYAH_MAX_PAGE
  // Linear estimate lands within 1-2 pages of the exact bayt on the very first request
  let probe = Math.max(
    lo,
    Math.min(hi, Math.round(lo + ((num - 1) / ALFIYYAH_MAX_BAYT) * (hi - lo))),
  )

  let foundPage = null
  let foundIdx = -1

  for (let iter = 0; iter < 8 && lo <= hi; iter++) {
    const pageRec = await fetchParsedAlfiyyahPage(probe, apiKey)
    if (!pageRec || pageRec.minBayt === null || pageRec.maxBayt === null) {
      probe = Math.floor((lo + hi) / 2)
      if (probe === lo && probe === hi) break
      continue
    }

    if (num >= pageRec.minBayt && num <= pageRec.maxBayt) {
      const idx = pageRec.verses.findIndex((v) => v.num === num)
      if (idx !== -1) {
        foundPage = pageRec
        foundIdx = idx
        break
      }
      break
    }

    if (num < pageRec.minBayt) {
      hi = probe - 1
    } else {
      lo = probe + 1
    }
    probe = Math.floor((lo + hi) / 2)
  }

  if (!foundPage || foundIdx === -1) return null

  const targetVerse = foundPage.verses[foundIdx]
  let chapter = targetVerse.chapter || ''

  // If the chapter heading started on a preceding page, walk back up to 2 pages to get the exact باب title
  if (!chapter && foundPage.pg > ALFIYYAH_MIN_PAGE) {
    for (let backPg = foundPage.pg - 1; backPg >= Math.max(ALFIYYAH_MIN_PAGE, foundPage.pg - 2); backPg--) {
      const prevRec = await fetchParsedAlfiyyahPage(backPg, apiKey)
      if (prevRec?.lastTitle) {
        chapter = prevRec.lastTitle
        break
      }
    }
  }
  if (!chapter) {
    chapter = 'ألفية ابن مالك'
  }

  const prevVerse = foundIdx > 0 ? foundPage.verses[foundIdx - 1] : null
  const nextVerse =
    foundIdx + 1 < foundPage.verses.length ? foundPage.verses[foundIdx + 1] : null

  const contextLines = []
  if (prevVerse) contextLines.push(`[البيت السابق ${prevVerse.num}]: ${prevVerse.text}`)
  contextLines.push(`[البيت المطلوب رقم ${targetVerse.num}]: ${targetVerse.text}`)
  if (nextVerse) contextLines.push(`[البيت التالي ${nextVerse.num}]: ${nextVerse.text}`)

  const primarySource = {
    bookId: ALFIYYAH_NUMBERED_BOOK_ID,
    bookName: 'ألفية ابن مالك (الخلاصة في النحو — متون طالب العلم)',
    authorName: 'الإمام جمال الدين محمد بن عبد الله بن مالك الأندلسي (ت ٦٧٢ هـ)',
    page: foundPage.pg,
    pageId: foundPage.pg,
    headings: [chapter, `البيت رقم ${targetVerse.num}`],
    excerpt: contextLines.join('\n'),
    turathUrl: `https://app.turath.io/book/${ALFIYYAH_NUMBERED_BOOK_ID}?page=${foundPage.pg}`,
    shamelaUrl: `https://shamela.ws/book/${ALFIYYAH_NUMBERED_BOOK_ID}/${foundPage.pg}`,
  }

  const sources = [primarySource]

  // Fetch matching classical commentary from شرح ابن عقيل على ألفية ابن مالك (book 9904)
  try {
    const cleanWords = stripArabicDiacritics(targetVerse.text)
      .replace(/[«»…"“”'،,.؛؟()]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 2)
    const sharhQuery = cleanWords.slice(0, 4).join(' ').trim()
    if (sharhQuery.length >= 5) {
      const sharhSources = await searchTurathShamelaCorpus(sharhQuery, 2, {
        bookIds: [ALFIYYAH_SHARH_IBN_AQIL_BOOK_ID],
        catId: 31,
      })
      for (const s of sharhSources) {
        if (s.bookId === ALFIYYAH_SHARH_IBN_AQIL_BOOK_ID) {
          sources.push(s)
          break
        }
      }
    }
  } catch {
    // Non-fatal: primary verbatim bayt is already verified
  }

  return {
    queryLabel: `ألفية ابن مالك — البيت رقم ${targetVerse.num} (${chapter})`,
    sources,
    exactBayt: {
      number: targetVerse.num,
      text: targetVerse.text,
      chapter,
      ...(prevVerse ? { previousBayt: `${prevVerse.num}. ${prevVerse.text}` } : {}),
      ...(nextVerse ? { nextBayt: `${nextVerse.num}. ${nextVerse.text}` } : {}),
    },
  }
}

async function fetchTurathBookMeta(bookId, apiKey) {
  const cached = turathBookMetaCache.get(bookId)
  if (cached && Date.now() - cached.cachedAt < TURATH_SEARCH_CACHE_TTL_MS) {
    return cached
  }
  const payload = await fetchTurathJsonEndpoint(
    `/book?id=${bookId}&ver=3&include=indexes`,
    apiKey,
  )
  if (!payload || !payload.meta) return null
  const record = {
    meta: payload.meta,
    indexes: payload.indexes || {},
    cachedAt: Date.now(),
  }
  turathBookMetaCache.set(bookId, record)
  return record
}

/**
 * Fetches an exact printed page (and optional volume) of any Turath/Shamela Kitab.
 */
export async function lookupTurathBookPage(bookId, pageNumber, volume) {
  const bId = Number(bookId)
  const pgNum = Number(pageNumber)
  if (!Number.isInteger(bId) || bId <= 0 || !Number.isInteger(pgNum) || pgNum <= 0) return null

  const apiKey = getTurathApiKey()
  const bookRecord = await fetchTurathBookMeta(bId, apiKey)
  if (!bookRecord) return null

  const printMap = bookRecord.indexes?.print_pg_to_pg || {}
  const volumes = Array.isArray(bookRecord.indexes?.volumes) ? bookRecord.indexes.volumes : ['1']
  const targetVol = volume ? String(volume) : String(volumes[0] || '1')

  let turathPg = printMap[`${targetVol},${pgNum}`]
  if (!turathPg && !volume) {
    // Try volume "1" or scan first volume containing this page
    for (const v of volumes) {
      if (printMap[`${v},${pgNum}`]) {
        turathPg = printMap[`${v},${pgNum}`]
        break
      }
    }
  }
  if (!turathPg) {
    turathPg = pgNum
  }

  const pagePayload = await fetchTurathJsonEndpoint(
    `/page?book_id=${bId}&pg=${turathPg}&ver=3`,
    apiKey,
  )
  if (!pagePayload || typeof pagePayload.text !== 'string') return null

  const cleanText = stripTurathHtml(pagePayload.text)
  if (cleanText.length < 12) return null

  const bookName = String(bookRecord.meta.name || '').trim() || `كتاب #${bId}`
  const authorName = String(bookRecord.meta.author_name || '').trim() || 'مؤلف كلاسيكي'

  const source = {
    bookId: bId,
    bookName,
    authorName,
    ...(targetVol ? { volume: targetVol } : {}),
    page: pgNum,
    pageId: Number(turathPg),
    headings: [`ج ${targetVol} / ص ${pgNum}`],
    excerpt: cleanText.slice(0, 1400),
    turathUrl: `https://app.turath.io/book/${bId}?page=${turathPg}`,
    shamelaUrl: `https://shamela.ws/book/${bId}/${turathPg}`,
  }

  return {
    queryLabel: `${bookName} — ج ${targetVol} / ص ${pgNum}`,
    sources: [source],
  }
}

/**
 * Helper to locate the Turath book 1091 page number containing a specific Alfiyyah bayt (1..1002).
 */
async function findAlfiyyahPageRecForBayt(baytNum, apiKey) {
  let lo = ALFIYYAH_MIN_PAGE
  let hi = ALFIYYAH_MAX_PAGE
  let probe = Math.max(
    lo,
    Math.min(hi, Math.round(lo + ((baytNum - 1) / ALFIYYAH_MAX_BAYT) * (hi - lo))),
  )
  for (let iter = 0; iter < 8 && lo <= hi; iter++) {
    const pageRec = await fetchParsedAlfiyyahPage(probe, apiKey)
    if (!pageRec || pageRec.minBayt === null || pageRec.maxBayt === null) {
      probe = Math.floor((lo + hi) / 2)
      if (probe === lo && probe === hi) break
      continue
    }
    if (baytNum >= pageRec.minBayt && baytNum <= pageRec.maxBayt) {
      return pageRec
    }
    if (baytNum < pageRec.minBayt) {
      hi = probe - 1
    } else {
      lo = probe + 1
    }
    probe = Math.floor((lo + hi) / 2)
  }
  return null
}

/**
 * Fetches an ordered range of Alfiyyah Ibn Malik verses (e.g. 1..100) in parallel directly
 * from Turath.io book 1091 — delivering 100% exact vocalized verses with chapter headings
 * in ~300-500ms without LLM latency or mid-stream cutoffs.
 */
export async function lookupAlfiyyahBaytRangeFromTurath(startBayt, endBayt, options = {}) {
  const sNum = Math.max(1, Math.min(ALFIYYAH_MAX_BAYT, Number(startBayt)))
  const eNum = Math.max(sNum, Math.min(ALFIYYAH_MAX_BAYT, Number(endBayt)))
  if (!Number.isInteger(sNum) || !Number.isInteger(eNum)) return null

  const apiKey = getTurathApiKey()
  const language = options?.language || 'ml'
  const directAnswerOnly = options?.directAnswerOnly !== false
  const requestedEnd = Number(options?.requestedEnd || eNum)

  let startPg = ALFIYYAH_MIN_PAGE
  let endPg = ALFIYYAH_MIN_PAGE

  if (sNum === 1) {
    startPg = ALFIYYAH_MIN_PAGE
    const endRec = await findAlfiyyahPageRecForBayt(eNum, apiKey)
    endPg = endRec ? endRec.pg : Math.min(ALFIYYAH_MAX_PAGE, Math.round(ALFIYYAH_MIN_PAGE + (eNum / ALFIYYAH_MAX_BAYT) * 101) + 2)
  } else {
    const [startRec, endRec] = await Promise.all([
      findAlfiyyahPageRecForBayt(sNum, apiKey),
      findAlfiyyahPageRecForBayt(eNum, apiKey),
    ])
    if (!startRec || !endRec) return null
    startPg = startRec.pg
    endPg = Math.max(startPg, endRec.pg)
  }

  // Cap max parallel pages per single call for safety
  const pageNums = []
  for (let pg = startPg; pg <= Math.min(endPg, startPg + 20); pg++) {
    pageNums.push(pg)
  }

  const pageRecords = (
    await Promise.all(pageNums.map((pg) => fetchParsedAlfiyyahPage(pg, apiKey)))
  ).filter(Boolean)

  // Determine active chapter heading before startPg if first verse has no inline title
  let activeChapter = sNum === 1 ? 'الْمُقَدِّمَةُ' : ''
  if (!activeChapter && startPg > ALFIYYAH_MIN_PAGE) {
    for (let backPg = startPg - 1; backPg >= Math.max(ALFIYYAH_MIN_PAGE, startPg - 2); backPg--) {
      const prevRec = await fetchParsedAlfiyyahPage(backPg, apiKey)
      if (prevRec?.lastTitle) {
        activeChapter = prevRec.lastTitle
        break
      }
    }
  }

  const versesMap = new Map()
  for (const rec of pageRecords) {
    for (const v of rec.verses) {
      if (v.chapter) {
        activeChapter = v.chapter
      }
      if (v.num >= sNum && v.num <= eNum && !versesMap.has(v.num)) {
        versesMap.set(v.num, {
          num: v.num,
          text: v.text,
          chapter: v.chapter || activeChapter || 'ألفية ابن مالك',
        })
      }
    }
  }

  const orderedVerses = Array.from(versesMap.values()).sort((a, b) => a.num - b.num)
  if (orderedVerses.length === 0) return null

  const actualStart = orderedVerses[0].num
  const actualEnd = orderedVerses[orderedVerses.length - 1].num

  const source = {
    bookId: ALFIYYAH_NUMBERED_BOOK_ID,
    bookName: 'ألفية ابن مالك (الخلاصة في النحو — متون طالب العلم)',
    authorName: 'الإمام جمال الدين محمد بن عبد الله بن مالك الأندلسي (ت ٦٧٢ هـ)',
    page: startPg,
    pageId: startPg,
    headings: [`الأبيات ${actualStart}–${actualEnd} (ص ${startPg}–${endPg})`],
    excerpt: orderedVerses
      .slice(0, 6)
      .map((v) => `${v.num}. ${v.text}`)
      .join('\n'),
    turathUrl: `https://app.turath.io/book/${ALFIYYAH_NUMBERED_BOOK_ID}?page=${startPg}`,
    shamelaUrl: `https://shamela.ws/book/${ALFIYYAH_NUMBERED_BOOK_ID}/${startPg}`,
  }

  let directReply = ''
  if (directAnswerOnly) {
    const headerByLang = {
      ml: `## അൽഫിയ്യുബ്നു മാലിക് — ${actualStart} മുതൽ ${actualEnd} വരെയുള്ള ബൈത്തുകൾ\n\nമക്തബത്തു തുറാസ് / അൽ-മക്തബത്തുശ്ശാമിലയിലെ കൃത്യമായ മൂലഗ്രന്ഥത്തിൽ (*ألفية ابن مالك — متون طالب العلم*) നിന്ന് ക്രമമായി (Order ആയി) നൽകുന്നു:\n`,
      ar: `## ألفية ابن مالك — الأبيات من ${actualStart} إلى ${actualEnd}\n\nالنص الموثّق والمشكول من مكتبة تراث والشاملة (*ألفية ابن مالك — متون طالب العلم*) بالترتيب:\n`,
      ur: `## الفیہ ابن مالک — اشعار ${actualStart} تا ${actualEnd}\n\nمکتبہ تراث و شاملہ کے مستند متن (*ألفية ابن مالك*) سے ترتیب وار پیش خدمت ہیں:\n`,
    }
    const lines = [
      headerByLang[language] ||
        `## Alfiyyah Ibn Malik — Verses ${actualStart} to ${actualEnd}\n\nVerified vocalized text in exact canonical order directly from Turath / Al-Maktaba Al-Shamela (*ألفية ابن مالك — متون طالب العلم*):\n`,
    ]

    let lastPrintedChapter = ''
    for (const v of orderedVerses) {
      if (v.chapter && v.chapter !== lastPrintedChapter) {
        lines.push(`\n### ${v.chapter}`)
        lastPrintedChapter = v.chapter
      }
      lines.push(`${v.num}. ${v.text}`)
    }

    if (requestedEnd > actualEnd) {
      const nextCount = Math.min(ALFIYYAH_RANGE_MAX_COUNT, requestedEnd - actualEnd)
      lines.push(
        language === 'ml'
          ? `\n---\nബാക്കിയുള്ള ബൈത്തുകൾക്കായി **"അടുത്ത ${nextCount} ബൈത്ത് അയക്കൂ"** (അല്ലെങ്കിൽ **"${actualEnd + 1} മുതൽ ${Math.min(requestedEnd, actualEnd + nextCount)} വരെ"**) എന്ന് ചോദിച്ചാൽ മതി.`
          : language === 'ar'
            ? `\n---\nللحصول على الأبيات التالية، اكتب: **"الأبيات من ${actualEnd + 1} إلى ${Math.min(requestedEnd, actualEnd + nextCount)}"**.`
            : `\n---\nTo receive the next batch, simply ask **"next ${nextCount} bayts"** (or **"bayts ${actualEnd + 1} to ${Math.min(requestedEnd, actualEnd + nextCount)}"**).`,
      )
    } else if (actualEnd < ALFIYYAH_MAX_BAYT) {
      lines.push(
        language === 'ml'
          ? `\n---\nഇതിൽ ഏതെങ്കിലും ബൈത്തിന്റെ **പദവിഭംഗവും ശർഹു ഇബ്നു അഖീൽ വ്യാഖ്യാനവും** വേണമെങ്കിൽ ആ ബൈത്ത് നമ്പർ ചോദിച്ചാൽ മതി. തുടർന്നുള്ള വരികൾക്ക് **"അടുത്ത 100 ബൈത്ത്"** എന്ന് ചോദിക്കാം.`
          : language === 'ar'
            ? `\n---\nإذا أردت شرح أي بيت من شرح ابن عقيل فاذكر رقم البيت، وللمتابعة اكتب **"الـ 100 بيت التالية"**.`
            : `\n---\nAsk for any specific verse number to get its full **Sharh Ibn Aqil** explanation, or reply **"next 100 bayts"** to continue.`,
      )
    }

    directReply = lines.join('\n')
  }

  return {
    queryLabel: `ألفية ابن مالك — الأبيات ${actualStart} إلى ${actualEnd}`,
    sources: [source],
    ...(directReply
      ? {
          directReply,
          modelTag: 'turath-direct:alfiyyah-1091',
        }
      : {}),
  }
}

/**
 * Runs exact Turath/Shamela direct lookup (Alfiyyah numbered bayt/range OR Kitab page) before
 * falling back to full-text keyword search.
 */
export async function resolveTurathDirectLookup(userMessage, history = [], language = 'ml') {
  const ref = detectDirectTurathReference(userMessage, history)
  if (!ref) return null
  try {
    if (ref.type === 'alfiyyah_bayt_range' && ref.startBayt && ref.endBayt) {
      return await lookupAlfiyyahBaytRangeFromTurath(ref.startBayt, ref.endBayt, {
        language,
        directAnswerOnly: ref.directAnswerOnly,
        requestedEnd: ref.requestedEnd,
      })
    }
    if (ref.type === 'alfiyyah_bayt' && ref.baytNumber) {
      return await lookupAlfiyyahBaytFromTurath(ref.baytNumber)
    }
    if (ref.type === 'book_page' && ref.pageNumber) {
      return await lookupTurathBookPage(ref.bookId, ref.pageNumber, ref.volume)
    }
  } catch {
    return null
  }
  return null
}

export function formatTurathSourcesForSystemPrompt(query, sources, options = {}) {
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

  const exactBaytBlock = options?.exactBayt
    ? `\n\n=== EXACT VERIFIED ALFIYYAH IBN MALIK BAYT #${options.exactBayt.number} (RETRIEVED LIVE FROM TURATH.IO / SHAMELA) ===
Chapter (الباب): ${options.exactBayt.chapter}
EXACT VERBATIM ARABIC VERSE (COPY CHARACTER-FOR-CHARACTER — DO NOT CHANGE EVEN ONE LETTER OR WORD):
> ${options.exactBayt.text}
${options.exactBayt.previousBayt ? `Preceding Verse (for grammatical context ONLY): ${options.exactBayt.previousBayt}\n` : ''}${options.exactBayt.nextBayt ? `Following Verse (for grammatical context ONLY): ${options.exactBayt.nextBayt}\n` : ''}CRITICAL MANDATE:
- You MUST display the EXACT verbatim Arabic verse above inside a blockquote (> ...) without modifying, paraphrasing, or substituting ANY word from memory.
- Explain the verse clearly and completely (word-by-word meaning, Nahw grammatical rule, and examples) grounded in the attached Sharh Ibn Aqil commentary. Complete EVERY numbered point fully — never stop halfway.\n`
    : ''

  return `${exactBaytBlock}

--- LIVE VERIFIED REFERENCES FROM TURATH (تراث) & AL-MAKTABA AL-SHAMELA CORPUS (Query: "${query}") ---
The following authentic passages were retrieved LIVE right now from classical Islamic books in the Turath / Al-Maktaba Al-Shamela database:

${formatted}

STRICT CITATION & ANTI-HALLUCINATION RULES FOR THESE LIVE SOURCES:
- Base your answer directly on the relevant passages above.
- When citing a passage above, quote the EXACT Arabic عبارت (Ibarah) in a blockquote (> ...) and write the EXACT Book Name (اسم الكتاب), Author, and Volume/Page (ج / ص) shown above — NEVER alter or invent a different page/volume number!
- If any retrieved passage above is NOT relevant to the student's exact question, ignore that irrelevant passage and do NOT force-cite it.
- NEVER fabricate or guess volume numbers, page numbers, hadith numbers, verse numbers, or Arabic Ibarats that do not appear in the verified passages above.`
}
