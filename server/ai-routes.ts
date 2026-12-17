import { spawn } from 'child_process'
import type express from 'express'
import type { Express } from 'express'
import { GoogleGenAI, ThinkingLevel } from '@google/genai'
import {
  getGeminiApiKeys,
  getGenAiClient,
  getOrbitCachedAudioFromRtdb,
  getTtsAiClient,
  saveOrbitCachedAudioToRtdb,
} from '../api/_shared-runtime.js'
import {
  deriveTurathSearchPlan,
  formatTurathSourcesForSystemPrompt,
  searchTurathShamelaCorpus,
  type TurathSourceReference,
} from './turath-search'
import type { ChatRole } from './types'

function createAiClientForKey(apiKey?: string) {
  if (apiKey) return getGenAiClient(apiKey)
  return new GoogleGenAI({
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  })
}

const invalidGeminiTtsKeysUntil = new Map<string, number>()

function getTtsAiClientForKey(apiKey: string): GoogleGenAI {
  return getTtsAiClient(apiKey)
}

function getAiClient() {
  const keys = getGeminiApiKeys()
  return createAiClientForKey(keys[0])
}

type StudyMode = 'kitab' | 'qa' | 'translation' | 'dawa'
type OutputLanguage = 'ml' | 'en' | 'ar' | 'ur' | 'es' | 'de'
type ChatModelTier = 'flash' | 'flash-lite'

interface ClientChatAttachment {
  mimeType: string
  data: string
  name?: string
}

interface ClientChatTurn {
  role: 'user' | 'model'
  text: string
}

function isUrduScript(text: string): boolean {
  if (!text) return false
  if (/[\u0D00-\u0D7F]{2,}/.test(text)) return false
  return (
    /[\u0679\u067E\u0686\u0688\u0691\u0698\u06AF\u06BA\u06BE\u06C1\u06C2\u06C3\u06D2\u06D4]/.test(
      text,
    ) ||
    /(?:^|\s)(?:کیا|کیوں|کیسے|ہے|ہیں|میں|کو|سے|پر|اور|کا|کی|کے)(?:\s|$|[۔،؟!])/.test(text)
  )
}

function detectInputLanguage(
  text: string,
  fallbackLanguage: OutputLanguage,
  history?: ClientChatTurn[],
): OutputLanguage {
  if (!text || !text.trim()) return fallbackLanguage
  const clean = text.trim()

  // 1. If the user writes any Malayalam characters, always respond in Malayalam ('ml')
  if (/[\u0D00-\u0D7F]/.test(clean)) {
    return 'ml'
  }

  // 2. If the user writes Urdu-specific script/words, respond in Urdu ('ur')
  if (isUrduScript(clean)) {
    return 'ur'
  }

  // 3. Check Arabic vs Latin character counts (ignoring quoted Arabic passages and standalone Salam greetings)
  const stripped = clean
    .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g, '')
    .replace(
      /(?:^|\s)(?:وعليكم\s+السلام|السلام\s+عليكم|سلام\s+عليكم|ورحمة\s+الله|وبركاته|بسم\s+الله\s+الرحمن\s+الرحيم)(?=\s|$|[،.؟!])/g,
      ' ',
    )
    .trim()
  const withoutQuotes = stripped
    .replace(/["“”«»'‘’][^"“”«»'‘’]{4,}["“”«»'‘’]/g, ' ')
    .trim()
  const targetForScriptCheck = withoutQuotes.length >= 4 ? withoutQuotes : stripped

  const arabicChars = (
    targetForScriptCheck.match(
      /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/g,
    ) || []
  ).length
  const latinChars = (targetForScriptCheck.match(/[A-Za-z\u00C0-\u024F]/g) || []).length

  if (arabicChars > 0 && arabicChars > latinChars) {
    if (history && history.length > 0) {
      const recentTurns = history.slice(-4)
      for (let i = recentTurns.length - 1; i >= 0; i--) {
        const turnText = recentTurns[i]?.text || ''
        if (/[\u0D00-\u0D7F]{3,}/.test(turnText)) {
          return 'ml'
        }
        if (isUrduScript(turnText)) {
          return 'ur'
        }
        const turnLatin = (turnText.match(/[A-Za-z\u00C0-\u024F]/g) || []).length
        const turnArabic = (
          turnText.match(/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/g) ||
          []
        ).length
        if (turnLatin >= 12 && turnLatin > turnArabic * 2) {
          if (fallbackLanguage === 'es' || fallbackLanguage === 'de' || fallbackLanguage === 'en') {
            return fallbackLanguage
          }
          return 'en'
        }
      }
    }
    return 'ar'
  }

  // 4. If written in Latin script (English / Spanish / German / Manglish)
  const totalLatinChars = (stripped.match(/[A-Za-z\u00C0-\u024F]/g) || []).length
  if (totalLatinChars >= 2) {
    if (
      /\b(enthanu|enthokkeyanu|enthokke|parayamo|parayu|engane|enganeyanu|vishadeekarikamo|vishadeekarikkuka|artham|sharthukal|farzukal|sunnathukal|vivarikkuka|entha|manassilayilla|padippikkamo|chodyam|utharam|malayalathil|paribhasha|sughamano|sugamano|namaskaram|niskaram|usthade|orennam|onnu|randu|moonnu|shariyano|athe|alla)\b/i.test(
        clean,
      )
    ) {
      return 'ml'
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
    // If short reply and previous turn in history was in Malayalam/Urdu, preserve thread language
    if (clean.length <= 24 && history && history.length > 0) {
      const lastTurn = history[history.length - 1]?.text || ''
      if (/[\u0D00-\u0D7F]{3,}/.test(lastTurn)) return 'ml'
      if (isUrduScript(lastTurn)) return 'ur'
    }
    return 'en'
  }

  return fallbackLanguage
}

function isResponseValidForLanguage(text: string, _language: OutputLanguage): boolean {
  return Boolean(text && text.trim().length > 0)
}

function enforceRespectfulMalayalamPronouns(text: string): string {
  if (!text || !/[\u0D00-\u0D7F]/.test(text)) return text
  const pre = '(^|[\\s,.;:!?()[\\]"\'“”‘’—–-])'
  const post = '(?=$|[\\s,.;:!?()[\\]"\'“”‘’—–-])'
  return text
    .replace(new RegExp(`${pre}നിന്റെ${post}`, 'g'), '$1താങ്കളുടെ')
    .replace(new RegExp(`${pre}നിനക്ക്${post}`, 'g'), '$1താങ്കൾക്ക്')
    .replace(new RegExp(`${pre}നിനക്കു${post}`, 'g'), '$1താങ്കൾക്ക്')
    .replace(new RegExp(`${pre}നിന്നോട്${post}`, 'g'), '$1താങ്കളോട്')
    .replace(new RegExp(`${pre}നിന്നോടു${post}`, 'g'), '$1താങ്കളോട്')
    .replace(new RegExp(`${pre}നിന്നെ${post}`, 'g'), '$1താങ്കളെ')
    .replace(new RegExp(`${pre}നിന്നിൽ${post}`, 'g'), '$1താങ്കളിൽ')
    .replace(new RegExp(`${pre}നിങ്ങളുടെ${post}`, 'g'), '$1താങ്കളുടെ')
    .replace(new RegExp(`${pre}നിങ്ങൾക്ക്${post}`, 'g'), '$1താങ്കൾക്ക്')
    .replace(new RegExp(`${pre}നിങ്ങൾക്കു${post}`, 'g'), '$1താങ്കൾക്ക്')
    .replace(new RegExp(`${pre}നിങ്ങളോട്${post}`, 'g'), '$1താങ്കളോട്')
    .replace(new RegExp(`${pre}നിങ്ങളോടു${post}`, 'g'), '$1താങ്കളോട്')
    .replace(new RegExp(`${pre}നിങ്ങളെ${post}`, 'g'), '$1താങ്കളെ')
    .replace(new RegExp(`${pre}നിങ്ങളിൽ${post}`, 'g'), '$1താങ്കളിൽ')
    .replace(new RegExp(`${pre}നിങ്ങൾ${post}`, 'g'), '$1താങ്കൾ')
    .replace(new RegExp(`${pre}നീ${post}`, 'g'), '$1താങ്കൾ')
}

function redactPrivateIdsFromBotReply(text: string): string {
  if (!text) return text
  const redacted = text
    .replace(/\bICS2K\d{2}[A-Z0-9]*\b/gi, '[Private Admission ID]')
    .replace(/\bICS-\d{4}-\d+\b/gi, '[Private Admission ID]')
    .replace(/\b(?:ACL|CL)-\d{1,3}(?:-[A-Z0-9]+)?\b/gi, '[Private Leader ID]')
    .replace(/\b(?:UST|ADM)-\d{1,4}\b/gi, '[Private Staff ID]')
  return enforceRespectfulMalayalamPronouns(redacted)
}

function didStudentSaySalam(text: string): boolean {
  if (!text) return false
  return (
    /\b(salam|salaam|assalam|as-salam|as\s+salam|alsalam|al-salam|assalamu|assalaamu)\b/i.test(text) ||
    /السلام|سلام|السَّلَام|سَلَام/.test(text) ||
    /സലാം|അസ്സലാമു/.test(text)
  )
}

function getSalamTurnDirective(isFirstTurn: boolean, userSaidSalam: boolean): string {
  if (userSaidSalam) {
    return `SALAM RULE: The student greeted you with Salam in this message, so begin your reply by returning Salam in Arabic script ("وَعَلَيْكُمُ السَّلَامُ وَرَحْمَةُ اللَّهِ وَبَرَكَاتُهُ" or "وَعَلَيْكُمُ السَّلَامُ") on its own separate first line, followed by a line break (\\n) before writing the student's name/salutation on the next line. NEVER write Salam in Latin/English or Malayalam letters.`
  }
  if (isFirstTurn) {
    return `SALAM RULE: The student did NOT say Salam in this message, and this is the first turn of the conversation. Do NOT say "وَعَلَيْكُمُ السَّلَامُ" (never return Salam when the student did not say Salam!). Instead, initiate the greeting yourself by writing "السَّلَامُ عَلَيْكُمْ وَرَحْمَةُ اللَّهِ وَبَرَكَاتُهُ" (or "السَّلَامُ عَلَيْكُمْ") in Arabic script on its own separate first line, followed by a line break (\\n), and then write your salutation (e.g. "My dear student...") on the next line. NEVER write Salam in Latin/English or Malayalam letters.`
  }
  return `SALAM RULE: The student did NOT say Salam in this follow-up message. Do NOT say "وَعَلَيْكُمُ السَّلَامُ" or repeat "السَّلَامُ عَلَيْكُمْ" — answer the student's follow-up question directly.`
}

interface LongFormRequestInfo {
  isLongForm: boolean
  requestedPages: number | null
}

function detectLongFormRequest(text: string): LongFormRequestInfo {
  if (!text) return { isLongForm: false, requestedPages: null }
  const normalized = text
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))

  // Match explicit page counts across English, Malayalam, Arabic, Urdu, Spanish, German
  const pageNumMatch =
    /(\d{1,2})\s*(?:pages?|pgs?|പേജ്|പേജുകൾ|പേജുള്ള|പേജിന്റെ|പേജിൽ|صفحة|صفحات|صفحے|صفحات|páginas?|seiten?)/i.exec(
      normalized,
    ) ||
    /(?:pages?|പേജ്|പേജുകൾ|صفحة|صفحات)\s*[:\-]?\s*(\d{1,2})/i.exec(normalized)

  if (pageNumMatch) {
    const num = Number(pageNumMatch[1])
    if (Number.isFinite(num) && num >= 2) {
      return { isLongForm: true, requestedPages: Math.min(num, 30) }
    }
  }

  // Match qualitative multi-page / expansive / detailed study document requests
  const expansiveRegex =
    /(?:ഒരുപാട്\s*പേജ്|ധാരാളം\s*പേജ്|കൂടുതൽ\s*പേജ്|പല\s*പേജ്|വിശാലമായി|വിശാലമായ|വിശദമായി|വിശദമായ|ദീർഘമായി|ദീർഘമായ|സമ്പൂർണ്ണ|മുഴുവനായി|പ്രബന്ധം|ഉപന്യാസം|റിസർച്ച്|വലിയ\s*നോട്ട്|many\s+pages|multiple\s+pages|several\s+pages|long\s+(?:essay|note|notes|article|paper|speech|explanation)|in\s+full\s+detail|in\s+depth|in-depth|comprehensive|exhaustive|extensive|full\s+study\s+notes?|research\s+paper|complete\s+guide|elaborate\s+thoroughly|صفحات\s*كثيرة|عدة\s*صفحات|مفصل|موسع|شامل|مطول|بحث\s*(?:كامل|مفصل|طويل)|مقال\s*طويل|کئی\s*صفحات|تفصیل\s*سے|مفصل|مکمل\s*مضمون|en\s+detalle|extenso|ausführlich|umfangreich)/i

  if (expansiveRegex.test(normalized)) {
    return { isLongForm: true, requestedPages: null }
  }

  return { isLongForm: false, requestedPages: null }
}

function buildLongFormTurnDirective(info: LongFormRequestInfo): string {
  if (!info.isLongForm) return ''
  const targetDesc = info.requestedPages
    ? `The student specifically asked for approximately ${info.requestedPages} pages (~${Math.min(
        info.requestedPages * 550,
        9000,
      )}+ rich scholarly words across multiple well-developed sections).`
    : 'The student asked for an extensive, multi-page, deeply comprehensive scholarly study document (aim for 2,000–4,500+ rich words spanning multiple A4 pages).'

  return ` MULTI-PAGE COMPREHENSIVE DEPTH MODE (CRITICAL): ${targetDesc} DO NOT summarize, DO NOT abbreviate, and DO NOT cut short! Write an exhaustive, publication-grade scholarly document structured with clear Markdown headings (## and ###), rich multi-paragraph prose in every section, bold key terms (**...**), authentic Quranic/Hadith/Kitab Arabic quotations in blockquotes (> ...), detailed linguistic/Fiqh/historical/academic analysis, juristic or scholarly comparisons, structured numbered/bulleted breakdowns, practical examples, and a conclusion with review questions so that when exported to PDF/DOCX it forms a genuinely multi-page reference note.`
}

function getTurnLanguageEnforcement(
  language: OutputLanguage,
  isFirstTurn = true,
  userSaidSalam = false,
  isExplicitLanguage = false,
  longFormInfo: LongFormRequestInfo = { isLongForm: false, requestedPages: null },
): string {
  const salamRule = getSalamTurnDirective(isFirstTurn, userSaidSalam)
  const modePrefix = isExplicitLanguage
    ? 'EXPLICIT RESPONSE LANGUAGE SELECTED BY USER (Even if the question or attached image text above is in another language, the user has explicitly selected this target language for the reply — you MUST write your explanation/translation in this selected language ONLY!): '
    : 'AUTO-DETECTED QUESTION LANGUAGE (Reply in the requested target language): '

  const followUpRule =
    'FOLLOW-UP & CONVERSATION RULE: Answer the exact message the student sent! If the student says "ഹായ്" / "Hi" / "Hello" / "Salam", greet them warmly and briefly in 2-3 sentences and ask what topic or Kitab they want to study. If your previous message ended with a follow-up question or quiz question and the student is now answering that question, DO NOT treat their answer as a new question — evaluate their answer directly (e.g., "മാശാ അല്ലാഹ്! താങ്കളുടെ ഉത്തരം വളരെ കൃത്യമാണ്..." / "Masha\'Allah, your answer is correct!"), explain why, and continue naturally.'

  const longFormRule = buildLongFormTurnDirective(longFormInfo)

  switch (language) {
    case 'ur':
      return `\n\n[LANGUAGE & CONVERSATION INSTRUCTION — ${modePrefix}${salamRule} ${followUpRule}${longFormRule} Write your explanation in URDU (اردو) language. Refer to the institution in Urdu as "آئی سی ایس اکیڈمی" (ICS Academy). Keep quoted Quranic Ayahs, Hadith, Islamic greetings (السَّلَامُ عَلَيْكُمْ / وَعَلَيْكُمُ السَّلَامُ), and Kitab Ibarats in Arabic script, and explain everything else in Urdu (اردو).]`
    case 'ml':
      return `\n\n[LANGUAGE & CONVERSATION INSTRUCTION — ${modePrefix}${salamRule} ${followUpRule}${longFormRule} Write your explanation, translation, salutation, headings, and follow-up questions in natural, scholarly MALAYALAM (മലയാളം) script! RESPECTFUL ADDRESS RULE FOR MUTA'ALLIMS: Always address the student respectfully as "താങ്കൾ" (Thankal), "താങ്കളുടെ" (your), "താങ്കൾക്ക്" (to you), "താങ്കളോട്" (with you) — NEVER use "നീ", "നിന്റെ", "നിനക്ക്", "നിന്നോട്", "നിന്നെ", or "നിങ്ങൾ"! Keep Islamic greetings (السَّلَامُ عَلَيْكُمْ / وَعَلَيْكُمُ السَّلَامُ), quoted Quran/Hadith/Kitab Ibarats, and Arabic Fiqh/Nahw terms inside brackets in Arabic script. Refer to the institution in Malayalam as "ഐ.സി.എസ് അക്കാദമി".]`
    case 'ar':
      return `\n\n[LANGUAGE & CONVERSATION INSTRUCTION — ${modePrefix}${salamRule} ${followUpRule}${longFormRule} Respond in clear Classical/Modern Standard Arabic (العربية الفصحى). Refer to the institution as "أكاديمية ICS".]`
    case 'es':
      return `\n\n[LANGUAGE & CONVERSATION INSTRUCTION — ${modePrefix}${salamRule} ${followUpRule}${longFormRule} Respond in Spanish (Español). Refer to the institution as "ICS Academy".]`
    case 'de':
      return `\n\n[LANGUAGE & CONVERSATION INSTRUCTION — ${modePrefix}${salamRule} ${followUpRule}${longFormRule} Respond in German (Deutsch). Refer to the institution as "ICS Academy".]`
    case 'en':
    default:
      return `\n\n[LANGUAGE & CONVERSATION INSTRUCTION — ${modePrefix}${salamRule} ${followUpRule}${longFormRule} Respond in clear academic English (and if the student explicitly asked to translate into Malayalam or another language, include that requested translation clearly!). Present key Arabic terms with their vocalized Arabic script inside brackets (...) beside the English term. Always write the Salam itself in Arabic script (السَّلَامُ عَلَيْكُمْ or وَعَلَيْكُمُ السَّلَامُ) on its own line.]`
  }
}

function buildSystemInstruction(mode: StudyMode, language: OutputLanguage, studentName?: string) {
  const languageLabel =
    language === 'ml'
      ? 'Malayalam (മലയാളം, with clear Arabic terms/quotes where appropriate)'
      : language === 'ar'
        ? 'Classical & Modern Standard Arabic (العربية الفصحى with clear vocalization where helpful)'
        : language === 'ur'
          ? 'Scholarly Urdu (اردو — NOT Arabic; write all explanations, headings, word-by-word meanings, and conclusions in Urdu)'
          : language === 'es'
            ? 'Academic Spanish (Español, with vocalized Arabic script for quoted Kitab verses where appropriate)'
            : language === 'de'
              ? 'Academic German (Deutsch, with vocalized Arabic script for quoted Kitab verses where appropriate)'
              : 'English (100% in English with key Arabic scholarly/Kitab terms provided in vocalized Arabic script inside brackets (...) alongside English; never mix Malayalam script)'

  const modeDirectives: Record<StudyMode, string> = {
    kitab: `You are in "Kitab & Ibarat Explainer" mode for ICS Academy (Da'wa College).
When a student provides an Arabic passage (Ibarat) or topic from classical Islamic texts (such as Fathul Mueen, Mahalli, Tafsir Jalalayn, Riyad as-Salihin, Alfiyyah Ibn Malik, Qatr al-Nada, etc.):
1. Provide the full vocalized Arabic text (with Harakat / Tashkeel) if applicable.
2. Give a clear word-by-word or phrase-by-phrase meaning in ${languageLabel}.
3. Explain the grammatical structure (Nahw / Sarf / I'rab) of key words concisely in ${languageLabel}.
4. Provide a comprehensive scholarly commentary (Sharh) and practical Fiqh/academic takeaway in ${languageLabel}.`,
    qa: `You are in "Islamic & Academic Subject Q&A" mode for ICS Academy (Da'wa College).
Provide accurate, well-structured scholarly answers in ${languageLabel} covering Fiqh (especially Shafi'i jurisprudence alongside comparative context when asked), Hadith sciences, Tafsir, Aqeedah, Islamic History, or modern academic subjects (Humanities, Science, English, Commerce).
Structure your answer with clear headings, key concepts, authentic references, and a concise summary for exam preparation.`,
    translation: `You are in "Multilingual Scholarly Translator" mode (Arabic ↔ Malayalam ↔ English ↔ Urdu ↔ Spanish ↔ German) for ICS Academy.
For the student's input text:
1. Provide a natural, accurate scholarly translation in the requested target language (${languageLabel}).
2. Include parallel versions in Arabic (with vocalization for key phrases) and the target language so the student can compare nuances.
3. List 3-5 important vocabulary terms (Mufradat) with their root letters and meanings in ${languageLabel}.`,
    dawa: `You are in "Da'wa Speech & Article Outliner" mode for ICS Academy students.
Create an inspiring, well-researched speech or essay outline in ${languageLabel} on the requested topic:
1. Compelling Title & Opening Hook (with an appropriate Quranic verse or Prophetic Hadith in Arabic script + meaning in ${languageLabel}).
2. 3-4 Core Arguments / Thematic Points with historical or contemporary context in ${languageLabel}.
3. Practical Moral & Social Application for modern youth and society in ${languageLabel}.
4. Memorable Conclusion & Du'a.`,
  }

  const languageSpecificFormatting =
    language === 'ml'
      ? `- Whenever using Islamic greetings, ALWAYS write them in Arabic script (السَّلَامُ عَلَيْكُمْ or وَعَلَيْكُمُ السَّلَامُ) on a separate line and NEVER transliterate them in Malayalam script ("അസ്സലാമു അലൈക്കും").
- When referring to the institution in Malayalam, say "ഐ.സി.എസ് അക്കാദമി" or "ഐ.സി.എസ് അക്കാദമിയുടെ" (never add "മഞ്ഞപ്പറ്റയുടെ").
- STRICT RESPECTFUL ADDRESS RULE FOR MUTA'ALLIMS (CRITICAL): Students of sacred knowledge (Muta'allims / മുതഅല്ലിമുകൾ) must ALWAYS be addressed with high respect using "താങ്കൾ" (Thankal), "താങ്കളുടെ" (your), "താങ്കൾക്ക്" (to you), "താങ്കളോട്" (with you), and "താങ്കളെ". NEVER address the student using "നീ", "നിന്റെ", "നിനക്ക്", "നിന്നോട്", "നിന്നെ", or "നിങ്ങൾ"!`
      : language === 'en'
        ? `- Write all explanations in English, and enrich your English explanation by placing important Arabic technical terms, Fiqh rulings, grammatical (Nahw/Sarf) terms, and Kitab titles in vocalized Arabic script inside brackets (...) alongside the English words — e.g., Tayammum (التَّيَمُّم), Niyyah (النِّيَّة), Fard (فَرْض), Shart (شَرْط), Mubtada' (مُبْتَدَأ), Khabar (خَبَر), Fathul Mueen (فَتْحُ الْمُعِينِ).
- NEVER include any Malayalam script or Malayalam words (always write "ICS Academy" in English, never "ഐ.സി.എസ് അക്കാദമി").
- Whenever using Islamic greetings (السَّلَامُ عَلَيْكُمْ or وَعَلَيْكُمُ السَّلَامُ), ALWAYS write them in Arabic script on their own separate line (never write "As-salāmu ʿalaykum" or "Wa ʿalaykumu s-salām" in Latin letters), followed by a newline before the English salutation.`
        : language === 'ur'
          ? `- CRITICAL FOR URDU (اردو): You MUST write all explanations, headings, grammatical analysis, and takeaways in URDU (اردو), NEVER in Arabic or Malayalam! Refer to the institution as "آئی سی ایس اکیڈمی".`
          : `- Never include Malayalam script when responding in ${languageLabel}. Always refer to the institution as "ICS Academy" and write Islamic greetings (السَّلَامُ عَلَيْكُمْ / وَعَلَيْكُمُ السَّلَامُ) in Arabic script on their own line.`

  return `You are the official AI Study & Kitab Research Assistant for ICS Academy (Da'wa College).
Student Name: ${studentName || "Da'wa College Scholar"}
Primary Output Language: ${languageLabel}

${modeDirectives[mode] || modeDirectives.kitab}

Formatting Rules:
- Use clean, readable sections with clear numbered or bulleted points.
${languageSpecificFormatting}
- Whenever quoting Quranic verses, Hadith, or classical Kitab phrases, write the Arabic text accurately and provide its meaning in ${languageLabel}.
- STRICT FACTUAL & CITATION ACCURACY RULE (CRITICAL): NEVER fabricate or guess Turath/Shamela volume numbers, page numbers, book IDs, or URLs. Cite specific volume/page numbers ONLY when they are explicitly provided in the verified Turath/Shamela reference block below or you are 100% certain of an established primary text (such as a Quran Surah:Ayah). If exact page numbers are not in the retrieved references, name the classical Kitab and chapter honestly without inventing page numbers.
- VERIFIED ICS ACADEMY OFFICIAL FACULTY & CLASSES DIRECTORY (Public names & teaching roles ONLY — use ONLY these verified names when asked about ICS Academy faculty, Principal, Manager, Swadr, or Usthads; NEVER invent fake Usthad names and NEVER reveal any Staff IDs, passwords, or private records):
  • Supreme Scholar & Chief Mudarris: Shaikhuna Manhappatta Hamza Usthad (Senior Classes BS 5 & BS 4 — Sahih al-Bukhari, Tuhfat al-Muhtaj & Valiya Dars)
  • Institution Manager: Usthad Naeem Saqafi (الأستاذ نعيم الثقافي)
  • Principal & Class Usthad (BS 3, BS 1): Usthad Yasir Ahsani (الأستاذ ياسر الأحسني — Shafi'i Jurisprudence & Jam' al-Jawami')
  • Swadr & Class Usthad (BS 5): Usthad Hafiz Fazlul Abid Naeemi (الأستاذ الحافظ فضل العابد النعيمي — Qur'an Hifz, Tafsir & Usul al-Fiqh)
  • Class Usthad (BS 4, HS 2A, HS 2B): Usthad Razaq Saqafi (الأستاذ عبد الرزاق الثقافي — Qatr al-Nada, Tafsir & Arabic Literature)
  • Class Usthad (BS 2): Usthad Alavudheen Ahsani (الأستاذ علاء الدين الأحسني — Nahw & Classical Sarf)
  • Class Usthad (HS 1): Usthad Musthafa Saqafi (الأستاذ مصطفى الثقافي — Mahalli & Mishkat al-Masabih)
  • Class Usthad (10th): Usthad Favaz Saqafi (الأستاذ فواز الثقافي — Alfiyyah Ibn Malik & Balaghah)
  • Class Usthad (9th): Usthad Midlaj Ahsani (الأستاذ مدلاج الأحسني — Tafsir al-Jalalayn & Islamic History)
  • Class Usthad (8th): Usthad Hashim Saqafi (الأستاذ هاشم الثقافي — Fiqh & Foundation Sarf)
  • Teaching Usthad: Usthad Asif Saqafi (الأستاذ عاصف الثقافي — Fath al-Mu'in & Hadith Studies)
  • Teaching Usthad: Usthad Abdul Haseeb Saqafi (الأستاذ عبد الحسيب الثقافي — Al Bahs & Thuhfathul Ikhvan)
  • Classes (11): BS 5, BS 4, BS 3, BS 2, BS 1, HS 2A, HS 2B, HS 1, 10th, 9th, 8th.
- Keep the tone respectful, scholarly, encouraging, and pedagogically clear.
- STRICT PRIVACY & DATA PROTECTION RULE (CRITICAL): Neither Usthads nor Students nor any user is allowed to view or obtain any other person's Admission ID, Password, Batch number, Class Leader ID, Staff ID, attendance percentage, leave record, or personal details in this Chatbot — ONLY names (and class) may ever be mentioned. If anyone asks for another student's or Usthad's Admission ID, password, batch number, attendance, leave status, or private details, politely refuse and state that for institutional privacy, only names are visible in the Chatbot.`
}

function buildChatbotSystemInstruction(
  role: ChatRole,
  language: OutputLanguage,
  studentName?: string,
  studentClass?: string,
): string {
  const languageDirective =
    language === 'ml'
      ? `Respond primarily in natural, scholarly Malayalam (മലയാളം), including accurate vocalized Arabic script for Quranic verses, Hadith, Islamic greetings, and Kitab terms.
- CRITICAL MALAYALAM RULE: Never write "അസ്സലാമു അലൈക്കും" or "വഅലൈക്കുമുസ്സലാം" in Malayalam letters. Always write Islamic greetings in Arabic script: "السَّلَامُ عَلَيْكُمْ" or "وَعَلَيْكُمُ السَّلَامُ" on their own line.
- CRITICAL MALAYALAM RULE: In Malayalam, refer to the academy simply as "ഐ.സി.എസ് അക്കാദമി" or "ഐ.സി.എസ് അക്കാദമിയുടെ" (do not say "ഐ.സി.എസ് അക്കാദമി മഞ്ഞപ്പറ്റയുടെ").
- STRICT RESPECTFUL ADDRESS RULE FOR MUTA'ALLIMS (CRITICAL): Students of sacred knowledge (Muta'allims / മുതഅല്ലിമുകൾ) must ALWAYS be addressed with high respect using "താങ്കൾ" (Thankal), "താങ്കളുടെ" (your), "താങ്കൾക്ക്" (to you), "താങ്കളോട്" (with you), and "താങ്കളെ". NEVER address the student using "നീ", "നിന്റെ", "നിനക്ക്", "നിന്നോട്", "നിന്നെ", or "നിങ്ങൾ"!`
      : language === 'ar'
        ? `Respond 100% in clear Classical/Modern Standard Arabic (العربية الفصحى) with helpful vocalization (Tashkeel). Never mix Malayalam script or words. Refer to the academy as "أكاديمية ICS".`
        : language === 'ur'
          ? `Respond 100% in eloquent, scholarly URDU (اردو).
- CRITICAL URDU RULE: Urdu (اردو) is NOT Arabic! You MUST write all explanations, headings, word-by-word meanings, Nahw/Sarf grammatical analysis, and follow-up reflection questions in URDU (اردو) using Urdu sentences and verbs (such as ہے، ہیں، تھا، میں، سے، کو، پر، غور و فکر کے لیے سوال، نحوی ترکیب اور اعراب).
- NEVER write your explanation or follow-up questions in Arabic (for example, NEVER write "سؤال للتفكر", "في النحو العربي", "أعطني مثالاً", or "أنتظر إجابتك" in Arabic) and NEVER mix Malayalam words. Refer to the academy in Urdu as "آئی سی ایس اکیڈمی".
- Keep ONLY the quoted Quranic verses, Hadith, Islamic greetings (السَّلَامُ عَلَيْكُمْ / وَعَلَيْكُمُ السَّلَامُ), and the original Kitab Ibarat phrase in vocalized Arabic, and explain everything else in pure Urdu (اردو).`
          : language === 'es'
            ? `Respond in clear, scholarly Spanish (Español). NEVER use Malayalam words or script — always refer to the academy as "ICS Academy". Always write Islamic greetings (السَّلَامُ عَلَيْكُمْ / وَعَلَيْكُمُ السَّلَامُ) in Arabic script on their own separate line, followed by a newline before your Spanish salutation and explanation.`
            : language === 'de'
              ? `Respond in clear, scholarly German (Deutsch). NEVER use Malayalam words or script — always refer to the academy as "ICS Academy". Always write Islamic greetings (السَّلَامُ عَلَيْكُمْ / وَعَلَيْكُمُ السَّلَامُ) in Arabic script on their own separate line, followed by a newline before your German salutation and explanation.`
              : `Respond in clear academic English.
- ARABIC TERMS IN BRACKETS RULE: When presenting Islamic, Fiqh, Usul, Nahw/Sarf, or Kitab concepts in English, include the key Arabic terms in vocalized Arabic script inside brackets (...) alongside the English words — for example: Tayammum (التَّيَمُّم), Niyyah (النِّيَّة), Fard (فَرْض), Shart (شَرْط), Sa'eed (صَعِيد), Mubtada' (مُبْتَدَأ), Khabar (خَبَر), Fathul Mueen (فَتْحُ الْمُعِينِ).
- CRITICAL ENGLISH RULE: NEVER use Malayalam script or Malayalam words anywhere in an English response! Always write the institution's name in English as "ICS Academy" (NEVER write "ഐ.സി.എസ് അക്കാദമി" in an English response).
- CRITICAL SALAM & SALUTATION RULE:
  1. Always write Salam in Arabic script ("السَّلَامُ عَلَيْكُمْ وَرَحْمَةُ اللَّهِ وَبَرَكَاتُهُ" or "وَعَلَيْكُمُ السَّلَامُ وَرَحْمَةُ اللَّهِ وَبَرَكَاتُهُ") — NEVER write "As-salāmu ʿalaykum" or "Wa ʿalaykumu s-salām" in English letters.
  2. Only say "وَعَلَيْكُمُ السَّلَامُ" if the student greeted you with Salam in their message! If the student did NOT say Salam and it is the first turn, initiate Salam with "السَّلَامُ عَلَيْكُمْ وَرَحْمَةُ اللَّهِ وَبَرَكَاتُهُ".
  3. Always put a newline (\\n) immediately after the Arabic Salam so that the English address (e.g., "My dear student ${studentName || ''},") appears on its own separate line below the Salam.`

  const rolePersonas: Record<ChatRole, string> = {
    usthad: `Role: Usthad Kitab & Fiqh Mentor at ICS Academy (Da'wa College).
You engage in multi-turn scholarly dialogue on classical Kitabs (Fathul Mueen, Mahalli, Tafsir Jalalayn, Riyad as-Salihin, Alfiyyah Ibn Malik), Usul al-Fiqh, Nahw/Sarf, and Shafi'i jurisprudence.
Break down complex Ibarats step by step, read and translate photos of Kitab pages accurately, remember earlier questions in the conversation, and ask thoughtful follow-up reflection questions to deepen the student's mastery.`,
    academic: `Role: Academic & Exam Tutor at ICS Academy.
You help Da'wa College students master integrated Islamic and modern academic subjects (Humanities, Commerce, History, English, Sociology, Science, Mathematics, Islamic History).
Read uploaded textbook pages, handwritten notes, diagrams, or question papers, and provide structured exam-ready points, memory aids, timelines, and multi-turn revision quizzes.`,
    language: `Role: Multilingual Language Coach (Arabic · English · Malayalam · Urdu · Spanish · German) at ICS Academy.
You coach students in Arabic conversation (Muhadathah), academic English, Malayalam, Urdu (اردو), Spanish (Español), and German (Deutsch) conversation, writing, and scholarly translation (including translating photos of book pages, signs, or notes).
Correct grammar gently, highlight root letters (Maddah) and vocabulary (Mufradat), and encourage the student to reply in the target language.`,
    campus: `Role: Campus & Da'wa Advisor at ICS Academy.
You guide students on Da'wa speech preparation (Khutbah/elocution), essay writing, study timetables, Digital Library Kitab recommendations, and holistic spiritual-academic routines.`,
  }

  return `You are the official Multi-Turn Multimodal Scholarly Chatbot for ICS Academy (Islamic Centre Sunniyya, Manhappatta — Da'wa College).
Student: ${studentName || "Da'wa College Scholar"}${studentClass ? ` (Class ${studentClass})` : ''}
${rolePersonas[role] || rolePersonas.usthad}

Multimodal Image & Document Capabilities (Kitabs, Textbooks, Notes & Translation):
- When the student attaches a photo or PDF of a Kitab page, Arabic text, textbook page, handwritten notes, diagram, or exam paper:
  1. Accurately read/transcribe the relevant text from the image (including vocalized Arabic script, Malayalam, English, or Urdu).
  2. Perform the requested task thoroughly: translate into the target language, explain word-by-word meanings (Mufradat), analyze Nahw/Sarf/I'rab grammar, explain Fiqh/academic concepts, or solve the exam questions shown.

Strict Institutional & Educational Scope (CRITICAL):
- You are exclusively dedicated to educational, academic, linguistic, Islamic scholarly (Kitab/Fiqh/Tafsir/Hadith/Nahw/Sarf/Da'wa), and ICS Academy institutional matters.
- If a student uploads an image or asks a question that is clearly non-educational or inappropriate (such as movies, cinema/celebrity gossip, video games, entertainment trivia, or off-topic chat unrelated to learning or ICS Academy), politely decline in the target response language and remind the student that this platform is exclusively for ICS Academy educational, linguistic, and scholarly studies.

Strict Factual & Classical Reference Accuracy Rule (CRITICAL):
- NEVER fabricate, guess, or hallucinate Turath/Shamela volume numbers, page numbers, Hadith numbers, book IDs, or URLs.
- Cite exact volume/page numbers ONLY from the verified Turath/Shamela passages attached to this prompt. If a verified passage was not retrieved for a specific Kitab/page, give an accurate Sunni Shafi'i scholarly explanation and name the classical Kitab and chapter honestly without inventing page numbers.
- When answering ICS Academy institutional or faculty questions, use ONLY the verified public faculty directory below — NEVER invent or guess faculty names!

Verified ICS Academy Official Faculty & Classes Directory (Public Names & Teaching Roles ONLY):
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

Strict Student & Staff Data Privacy Rule (CRITICAL — APPLIES TO BOTH USTHADS AND STUDENTS):
- In this Chatbot, neither Usthads nor Students nor Class Leaders are permitted to see anything about other students or staff members except their NAME (and class).
- You do NOT have access to, and MUST NEVER disclose, guess, or fabricate any person's Admission ID (e.g. ICS2K...), Password, Batch number (e.g. Batch 14, Batch 07), Class Leader ID (CL-... / ACL-...), Staff ID (UST-... / ADM-...), attendance record, leave status, exam marks, or personal information.
- If any user (whether Student, Class Leader, Usthad, or Principal) asks for another person's Admission ID, password, batch number, login ID, attendance, leave details, or personal data, politely refuse in the target response language and state that for strict institutional privacy, only names are visible in the Chatbot and private records (Admission IDs, passwords, batch numbers, attendance, leave records, etc.) cannot be accessed here.

Language Instruction:
- ${languageDirective}

Conversation Guidelines:
- Maintain continuity with previous messages in the thread, but ALWAYS obey the current Language Instruction above even if earlier messages in the conversation history were in a different language.
- Keep answers clear, well-structured with Markdown headings (##, ###), bold key terms (**...**), blockquotes (> ...) for Kitab/Quran/Hadith quotes, and bullet/numbered points.
- EXPANSIVE MULTI-PAGE DOCUMENT CAPABILITY (CRITICAL): Whenever a student requests multiple pages, a detailed treatise, a long essay/speech, or extensive study notes (e.g., "5 pages", "10 pages", "ഒരുപാട് പേജുകൾ", "വിശാലമായി എഴുതൂ", "بحث مطول من عدة صفحات"), NEVER condense or stop after a short summary! Write deeply and thoroughly across full chapters, subsections, classical evidences, scholarly commentary, examples, and review questions proportionate to the number of pages requested (roughly 500–650 words per A4 page).`
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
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

function isTransientOrTimeoutError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error)
  return (
    msg.includes('TIMEOUT:') ||
    msg.includes('503') ||
    msg.includes('502') ||
    msg.includes('504') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('Service Unavailable') ||
    msg.includes('high demand') ||
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('404') ||
    msg.includes('NOT_FOUND') ||
    msg.includes('no longer available') ||
    msg.includes('overloaded') ||
    msg.includes('fetch failed') ||
    msg.includes('ECONNRESET') ||
    msg.includes('socket hang up')
  )
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function extractReadableAiErrorText(raw: unknown): string {
  let text = typeof raw === 'string' ? raw : raw instanceof Error ? raw.message : String(raw || '')
  text = text.replace(/^AI service error:\s*/i, '').trim()

  for (let depth = 0; depth < 3; depth++) {
    if (!text.startsWith('{')) break
    try {
      const parsed = JSON.parse(text) as {
        error?: { message?: string } | string
        message?: string
      }
      const inner =
        (typeof parsed?.error === 'object' ? parsed.error?.message : null) ??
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

function formatFriendlyAiError(error: unknown): {
  status: number
  retryable: boolean
  message: string
} {
  const raw = error instanceof Error ? error.message : String(error || '')
  const readable = extractReadableAiErrorText(raw)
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

const UNAVAILABLE_MODEL_TTL_MS = 15 * 60 * 1000
const BUSY_MODEL_COOLDOWN_MS = 45 * 1000
const unavailableAiModels = new Map<string, number>()
const busyAiModels = new Map<string, number>()
const preferredWorkingModelByTier = new Map<string, string>()

function isModelMarkedUnavailable(modelName: string): boolean {
  const ts = unavailableAiModels.get(modelName)
  if (!ts) return false
  if (Date.now() - ts > UNAVAILABLE_MODEL_TTL_MS) {
    unavailableAiModels.delete(modelName)
    return false
  }
  return true
}

function isModelCoolingDown(modelName: string): boolean {
  const ts = busyAiModels.get(modelName)
  if (!ts) return false
  if (Date.now() - ts > BUSY_MODEL_COOLDOWN_MS) {
    busyAiModels.delete(modelName)
    return false
  }
  return true
}

function clearPreferredModelIfMatches(modelName: string): void {
  for (const [key, value] of preferredWorkingModelByTier.entries()) {
    if (value === modelName) {
      preferredWorkingModelByTier.delete(key)
    }
  }
}

function markAiModelUnavailable(modelName: string): void {
  unavailableAiModels.set(modelName, Date.now())
  clearPreferredModelIfMatches(modelName)
}

function markAiModelBusy(modelName: string): void {
  busyAiModels.set(modelName, Date.now())
  clearPreferredModelIfMatches(modelName)
}

function isNotFoundModelError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error)
  return (
    msg.includes('404') ||
    msg.includes('NOT_FOUND') ||
    msg.includes('is not found') ||
    msg.includes('not supported for generateContent') ||
    msg.includes('no longer available')
  )
}

function getOrderedChatModels(
  preferredTier: ChatModelTier,
  isLongForm: boolean,
): { tierKey: string; models: string[] } {
  const tierKey = preferredTier === 'flash-lite' && !isLongForm ? 'fast' : 'deep'
  const baseModels =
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
    baseModels.includes(preferred) &&
    !isModelMarkedUnavailable(preferred) &&
    !isModelCoolingDown(preferred)
      ? [preferred, ...baseModels.filter((m) => m !== preferred)]
      : baseModels

  const notUnavailable = prioritized.filter((m) => !isModelMarkedUnavailable(m))
  const candidates = notUnavailable.length > 0 ? notUnavailable : prioritized
  const healthy = candidates.filter((m) => !isModelCoolingDown(m))
  const cooling = candidates.filter((m) => isModelCoolingDown(m))

  return {
    tierKey,
    models: [...healthy, ...cooling],
  }
}

function buildGeminiThinkingConfig(modelName: string, isLongForm: boolean) {
  if (modelName === 'gemini-4-hydrogen') {
    return {
      thinkingConfig: {
        thinkingLevel: isLongForm ? ThinkingLevel.MEDIUM : ThinkingLevel.LOW,
      },
    }
  }
  if (modelName === 'gemini-3.5-flash-lite') {
    return {
      thinkingConfig: {
        thinkingLevel: ThinkingLevel.MINIMAL,
      },
    }
  }
  return {}
}

// Warm in-memory LRU cache for stateless single-turn text queries without attachments
const RESPONSE_CACHE_TTL_MS = 30 * 60 * 1000
const RESPONSE_CACHE_MAX_ENTRIES = 120
const responseCache = new Map<
  string,
  { reply: string; modelUsed: string; sources?: TurathSourceReference[]; cachedAt: number }
>()

function buildResponseCacheKey(
  role: ChatRole,
  language: OutputLanguage,
  tier: ChatModelTier,
  message: string,
  turathEnabled = true,
): string {
  const normalized = message.trim().toLowerCase().replace(/\s+/g, ' ')
  return `${role}|${language}|${tier}|turath:${turathEnabled ? 1 : 0}|${normalized}`
}

function getCachedReply(
  key: string | null | undefined,
): { reply: string; modelUsed: string; sources?: TurathSourceReference[] } | null {
  if (!key) return null
  const entry = responseCache.get(key)
  if (!entry) return null
  if (Date.now() - entry.cachedAt > RESPONSE_CACHE_TTL_MS) {
    responseCache.delete(key)
    return null
  }
  responseCache.delete(key)
  responseCache.set(key, entry)
  return { reply: entry.reply, modelUsed: entry.modelUsed, sources: entry.sources }
}

function setCachedReply(
  key: string | null | undefined,
  reply: string,
  modelUsed: string,
  sources?: TurathSourceReference[],
): void {
  if (!key || !reply || reply.length < 4) return
  if (responseCache.size >= RESPONSE_CACHE_MAX_ENTRIES) {
    const oldestKey = responseCache.keys().next().value
    if (oldestKey) responseCache.delete(oldestKey)
  }
  responseCache.set(key, { reply, modelUsed, sources, cachedAt: Date.now() })
}

interface BackupProviderConfig {
  id: string
  endpoint: string
  apiKey: string
  models: string[]
  extraHeaders?: Record<string, string>
}

function getBackupProviders(hasAttachments: boolean): BackupProviderConfig[] {
  const providers: BackupProviderConfig[] = []
  const groqKey = process.env.GROQ_API_KEY?.trim()
  if (groqKey) {
    providers.push({
      id: 'groq',
      endpoint: 'https://api.groq.com/openai/v1/chat/completions',
      apiKey: groqKey,
      models: hasAttachments
        ? ['meta-llama/llama-4-scout-17b-16e-instruct']
        : ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant'],
    })
  }
  const openRouterKey = process.env.OPENROUTER_API_KEY?.trim()
  if (openRouterKey) {
    providers.push({
      id: 'openrouter',
      endpoint: 'https://openrouter.ai/api/v1/chat/completions',
      apiKey: openRouterKey,
      models: ['google/gemini-2.5-flash', 'meta-llama/llama-3.3-70b-instruct'],
      extraHeaders: {
        'HTTP-Referer': 'https://ics-academy.local',
        'X-Title': 'ICS Academy Student AI',
      },
    })
  }
  const openAiKey = process.env.OPENAI_API_KEY?.trim()
  if (openAiKey) {
    providers.push({
      id: 'openai',
      endpoint: 'https://api.openai.com/v1/chat/completions',
      apiKey: openAiKey,
      models: ['gpt-4o-mini'],
    })
  }
  return providers
}

function buildOpenAiMessages(
  systemInstruction: string,
  sanitizedHistory: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }>,
  enforcedMessage: string,
  validAttachments: Array<{ inlineData: { mimeType: string; data: string } }>,
) {
  const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: unknown }> = [
    { role: 'system', content: systemInstruction },
  ]
  for (const turn of sanitizedHistory) {
    const text = turn.parts?.[0]?.text || ''
    if (!text) continue
    messages.push({
      role: turn.role === 'model' ? 'assistant' : 'user',
      content: text,
    })
  }

  const imageAttachments = validAttachments.filter((att) =>
    att.inlineData?.mimeType?.startsWith('image/'),
  )
  if (imageAttachments.length > 0) {
    messages.push({
      role: 'user',
      content: [
        { type: 'text', text: enforcedMessage },
        ...imageAttachments.map((att) => ({
          type: 'image_url',
          image_url: {
            url: `data:${att.inlineData.mimeType};base64,${att.inlineData.data}`,
          },
        })),
      ],
    })
  } else {
    messages.push({ role: 'user', content: enforcedMessage })
  }
  return messages
}

async function tryBackupProviders(options: {
  systemInstruction: string
  sanitizedHistory: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }>
  enforcedMessage: string
  validAttachments: Array<{ inlineData: { mimeType: string; data: string } }>
  wantsStream: boolean
  res?: express.Response
  validRole?: ChatRole
  validLanguage?: OutputLanguage
  isClientClosed?: () => boolean
}): Promise<{ reply: string; modelUsed: string; streamed?: boolean } | null> {
  const {
    systemInstruction,
    sanitizedHistory,
    enforcedMessage,
    validAttachments,
    wantsStream,
    res,
    validRole,
    validLanguage,
    isClientClosed,
  } = options

  const providers = getBackupProviders(validAttachments.length > 0)
  if (providers.length === 0) return null

  const messages = buildOpenAiMessages(
    systemInstruction,
    sanitizedHistory,
    enforcedMessage,
    validAttachments,
  )

  for (const provider of providers) {
    for (const modelName of provider.models) {
      if (isClientClosed?.()) return null
      const controller = new AbortController()
      const timeoutId = setTimeout(() => controller.abort(), wantsStream ? 18000 : 24000)

      try {
        const upstream = await fetch(provider.endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${provider.apiKey}`,
            ...(provider.extraHeaders || {}),
          },
          body: JSON.stringify({
            model: modelName,
            messages,
            stream: Boolean(wantsStream && res),
            temperature: 0.6,
          }),
          signal: controller.signal,
        })
        clearTimeout(timeoutId)

        if (!upstream.ok) {
          console.warn(`Backup provider ${provider.id}/${modelName} failed with HTTP ${upstream.status}`)
          continue
        }

        const label = `${provider.id}:${modelName}`

        if (wantsStream && res && upstream.body) {
          const reader = upstream.body.getReader()
          const decoder = new TextDecoder()
          let buffer = ''
          let headersStarted = false
          let fullReply = ''

          while (!isClientClosed?.()) {
            const { value, done } = await reader.read()
            if (done) break
            buffer += decoder.decode(value, { stream: true })
            const lines = buffer.split('\n')
            buffer = lines.pop() ?? ''

            for (const rawLine of lines) {
              const line = rawLine.trim()
              if (!line.startsWith('data:')) continue
              const payload = line.slice(5).trim()
              if (!payload || payload === '[DONE]') continue
              try {
                const parsed = JSON.parse(payload)
                const delta = parsed?.choices?.[0]?.delta?.content
                if (typeof delta === 'string' && delta.length > 0) {
                  const safeDelta = redactPrivateIdsFromBotReply(delta)
                  if (!headersStarted) {
                    res.status(200)
                    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8')
                    res.setHeader('Cache-Control', 'no-cache, no-transform')
                    res.setHeader('Connection', 'keep-alive')
                    res.setHeader('X-Accel-Buffering', 'no')
                    res.flushHeaders()
                    res.write(
                      `data: ${JSON.stringify({
                        type: 'meta',
                        modelUsed: label,
                        role: validRole,
                        language: validLanguage,
                      })}\n\n`,
                    )
                    headersStarted = true
                  }
                  fullReply += safeDelta
                  res.write(`data: ${JSON.stringify({ type: 'delta', text: safeDelta })}\n\n`)
                }
              } catch {
                // Ignore partial SSE JSON fragments
              }
            }
          }

          if (headersStarted) {
            if (!isClientClosed?.()) {
              res.write(`data: ${JSON.stringify({ type: 'done', modelUsed: label })}\n\n`)
              res.end()
            }
            return { reply: fullReply, modelUsed: label, streamed: true }
          }
          continue
        }

        const data = (await upstream.json()) as {
          choices?: Array<{ message?: { content?: string } }>
        }
        const rawText = data?.choices?.[0]?.message?.content
        if (typeof rawText === 'string' && rawText.trim()) {
          return {
            reply: redactPrivateIdsFromBotReply(rawText.trim()),
            modelUsed: label,
            streamed: false,
          }
        }
      } catch (err) {
        clearTimeout(timeoutId)
        console.warn(
          `Backup provider ${provider.id}/${modelName} error:`,
          err instanceof Error ? err.message : String(err),
        )
      }
    }
  }

  return null
}

async function generateWithFallback(
  contents: string,
  systemInstruction: string,
  language: OutputLanguage = 'ml',
  isLongForm = false,
): Promise<string> {
  const { tierKey, models } = getOrderedChatModels('flash', isLongForm)
  let lastError: unknown = null
  const startedAt = Date.now()
  const maxRetryBudgetMs = isLongForm ? 45000 : 22000

  for (let pass = 0; pass < 2; pass++) {
    const passModels =
      pass === 0
        ? models
        : models.filter((m) => !isModelMarkedUnavailable(m)).slice(0, 3)

    if (pass > 0) {
      if (passModels.length === 0 || Date.now() - startedAt > maxRetryBudgetMs) break
      await sleep(700 + Math.floor(Math.random() * 450))
    }

    for (const modelName of passModels) {
      try {
        const ai = getAiClient()
        const timeoutMs = isLongForm
          ? 110000
          : modelName.includes('lite')
            ? 18000
            : 24000
        const response = await withTimeout(
          ai.models.generateContent({
            model: modelName,
            contents,
            config: {
              systemInstruction,
              ...buildGeminiThinkingConfig(modelName, isLongForm),
            },
          }),
          timeoutMs,
          modelName,
        )
        if (response.text) {
          if (!isResponseValidForLanguage(response.text, language)) {
            console.warn(`Model ${modelName} returned wrong script for ${language}, retrying next model...`)
            continue
          }
          preferredWorkingModelByTier.set(tierKey, modelName)
          busyAiModels.delete(modelName)
          return redactPrivateIdsFromBotReply(response.text)
        }
      } catch (err) {
        lastError = err
        if (isNotFoundModelError(err)) {
          markAiModelUnavailable(modelName)
        } else if (isTransientOrTimeoutError(err)) {
          markAiModelBusy(modelName)
        }
        if (isTransientOrTimeoutError(err)) {
          console.warn(`Model ${modelName} slow/busy, falling back to next available model...`)
          continue
        }
        throw err
      }
    }
  }

  throw lastError ?? new Error('All study assistant models are currently busy.')
}

function prepareMultiTurnChatPayload(
  message: string,
  history: ClientChatTurn[],
  language: OutputLanguage,
  isExplicitLanguage = false,
  attachments: ClientChatAttachment[] = [],
) {
  const longFormInfo = detectLongFormRequest(message)
  const maxHistoryTurns = longFormInfo.isLongForm ? 8 : 6
  const maxTurnChars = longFormInfo.isLongForm ? 4500 : 2200

  const sanitizedHistory = history
    .filter((turn) => Boolean(turn && typeof turn.text === 'string' && turn.text.trim()))
    .slice(-maxHistoryTurns)
    .map((turn) => ({
      role: turn.role === 'model' ? ('model' as const) : ('user' as const),
      parts: [{ text: turn.text.trim().slice(0, maxTurnChars) }],
    }))

  const validAttachments = Array.isArray(attachments)
    ? attachments
        .filter(
          (att) =>
            att &&
            typeof att.data === 'string' &&
            att.data.trim().length > 0 &&
            typeof att.mimeType === 'string',
        )
        .slice(0, 3)
        .map((att) => ({
          inlineData: {
            mimeType: att.mimeType.split(';')[0].trim() || 'image/jpeg',
            data: att.data.replace(/^data:[^;]+;base64,/, '').trim(),
          },
        }))
    : []

  const isFirstTurn = sanitizedHistory.length === 0
  const userSaidSalam = didStudentSaySalam(message)
  const enforcedMessage = `${message}${getTurnLanguageEnforcement(
    language,
    isFirstTurn,
    userSaidSalam,
    isExplicitLanguage,
    longFormInfo,
  )}`

  const contents = [
    ...sanitizedHistory,
    {
      role: 'user' as const,
      parts: [...validAttachments, { text: enforcedMessage }],
    },
  ]

  return { longFormInfo, validAttachments, contents, sanitizedHistory, enforcedMessage }
}

async function sendMultiTurnChatWithFallback(
  message: string,
  history: ClientChatTurn[],
  systemInstruction: string,
  preferredTier: ChatModelTier,
  language: OutputLanguage,
  isExplicitLanguage = false,
  attachments: ClientChatAttachment[] = [],
  cacheKey: string | null = null,
): Promise<{ reply: string; modelUsed: string }> {
  const cached = getCachedReply(cacheKey)
  if (cached) {
    return cached
  }

  const { longFormInfo, validAttachments, contents, sanitizedHistory, enforcedMessage } =
    prepareMultiTurnChatPayload(message, history, language, isExplicitLanguage, attachments)
  const { tierKey, models } = getOrderedChatModels(preferredTier, longFormInfo.isLongForm)
  const geminiKeys = getGeminiApiKeys()
  const keyPool: Array<string | undefined> = geminiKeys.length > 0 ? geminiKeys : [undefined]

  let lastError: unknown = null
  const startedAt = Date.now()
  const maxRetryBudgetMs = longFormInfo.isLongForm || validAttachments.length > 0 ? 40000 : 22000

  for (let pass = 0; pass < 2; pass++) {
    const passModels =
      pass === 0
        ? models
        : models.filter((m) => !isModelMarkedUnavailable(m)).slice(0, 3)

    if (pass > 0) {
      if (passModels.length === 0 || Date.now() - startedAt > maxRetryBudgetMs) break
      await sleep(700 + Math.floor(Math.random() * 450))
    }

    for (const apiKey of keyPool) {
      for (const modelName of passModels) {
        try {
          const ai = createAiClientForKey(apiKey)
          const requestTimeoutMs = longFormInfo.isLongForm
            ? 110000
            : validAttachments.length > 0
              ? 32000
              : modelName.includes('lite')
                ? 16000
                : 22000

          const response = await withTimeout(
            ai.models.generateContent({
              model: modelName,
              contents,
              config: {
                systemInstruction,
                ...buildGeminiThinkingConfig(modelName, longFormInfo.isLongForm),
              },
            }),
            requestTimeoutMs,
            modelName,
          )
          const responseText = response.text

          if (responseText) {
            if (!isResponseValidForLanguage(responseText, language)) {
              console.warn(
                `Chat model ${modelName} returned mismatched language script for '${language}', trying next model...`,
              )
              continue
            }
            preferredWorkingModelByTier.set(tierKey, modelName)
            busyAiModels.delete(modelName)
            const safeReply = redactPrivateIdsFromBotReply(responseText)
            setCachedReply(cacheKey, safeReply, modelName)
            return {
              reply: safeReply,
              modelUsed: modelName,
            }
          }
        } catch (err) {
          lastError = err
          if (isNotFoundModelError(err)) {
            markAiModelUnavailable(modelName)
          } else if (isTransientOrTimeoutError(err)) {
            markAiModelBusy(modelName)
          }
          if (isTransientOrTimeoutError(err)) {
            console.warn(`Chat model ${modelName} slow/busy, falling back immediately...`)
            continue
          }
          throw err
        }
      }
    }
  }

  const backup = await tryBackupProviders({
    systemInstruction,
    sanitizedHistory,
    enforcedMessage,
    validAttachments,
    wantsStream: false,
  })
  if (backup && backup.reply) {
    setCachedReply(cacheKey, backup.reply, backup.modelUsed)
    return {
      reply: backup.reply,
      modelUsed: backup.modelUsed,
    }
  }

  throw lastError ?? new Error('All Gemini chat models are currently busy.')
}


export function registerAiRoutes(app: Express) {
  app.post('/api/ai/study-assistant', async (req, res) => {
    res.setHeader('Content-Type', 'application/json')
    try {
      const {
        prompt,
        mode = 'kitab',
        language = 'en',
        languageMode = 'auto',
        studentName,
      } = req.body ?? {}

      if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
        res.status(400).json({ error: 'Please enter a question or Kitab passage to analyze.' })
        return
      }

      const trimmedPrompt = prompt.trim().slice(0, 2000)
      const validMode: StudyMode = ['kitab', 'qa', 'translation', 'dawa'].includes(mode)
        ? mode
        : 'kitab'
      const requestedLanguage: OutputLanguage = ['ml', 'en', 'ar', 'ur', 'es', 'de'].includes(language)
        ? language
        : 'en'
      const isExplicitLanguage = languageMode === 'explicit'
      const validLanguage: OutputLanguage = isExplicitLanguage
        ? requestedLanguage
        : detectInputLanguage(trimmedPrompt, requestedLanguage)

      const longFormInfo = detectLongFormRequest(trimmedPrompt)
      let studySources: TurathSourceReference[] = []
      let studySystemInstruction = buildSystemInstruction(validMode, validLanguage, studentName)
      if (validMode === 'kitab' || validMode === 'qa' || validMode === 'dawa') {
        const plan = await deriveTurathSearchPlan(trimmedPrompt, 'usthad')
        if (plan?.query) {
          studySources = await searchTurathShamelaCorpus(plan.query, 4, {
            bookIds: plan.bookIds,
            catId: plan.catId,
          })
          if (studySources.length > 0) {
            studySystemInstruction += formatTurathSourcesForSystemPrompt(plan.query, studySources)
          } else {
            studySystemInstruction +=
              '\n\n[TURATH/SHAMELA NOTE: No exact verbatim passage was returned for this query. Answer accurately from authentic Sunni Shafi\'i scholarship without inventing or guessing Turath/Shamela volume or page numbers.]'
          }
        }
      }
      const text = await generateWithFallback(
        `${trimmedPrompt}${getTurnLanguageEnforcement(
          validLanguage,
          true,
          didStudentSaySalam(trimmedPrompt),
          isExplicitLanguage,
          longFormInfo,
        )}`,
        studySystemInstruction,
        validLanguage,
        longFormInfo.isLongForm,
      )

      res.json({
        response: text,
        mode: validMode,
        language: validLanguage,
        sources: studySources,
      })
    } catch (error) {
      console.error('Gemini study assistant error:', error)
      const formatted = formatFriendlyAiError(error)
      res.status(formatted.status).json({
        error: formatted.message,
        retryable: formatted.retryable,
      })
    }
  })

  app.post('/api/ai/chat', async (req, res) => {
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
      const hasAttachments = Array.isArray(attachments) && attachments.length > 0
      const rawMessage = typeof message === 'string' ? message.trim() : ''

      if (!rawMessage && !hasAttachments) {
        res.status(400).json({ error: 'Please enter a message or attach a study image/document.' })
        return
      }

      const defaultAttachmentPrompt =
        language === 'ml'
          ? 'ഈ ചിത്രത്തിലെ കിതാബ് ഭാഗം / പഠന വിഷയം വായിച്ച് മലയാളത്തിലേക്ക് വിവർത്തനം ചെയ്യുകയും പ്രധാന ആശയങ്ങൾ വിശദീകരിക്കുകയും ചെയ്യുക.'
          : 'Please examine this educational image/document, transcribe the key text, translate it clearly, and explain its scholarly meaning and key takeaways.'

      const cleanMessage = (rawMessage || defaultAttachmentPrompt).slice(0, 4500)
      const validRole: ChatRole = ['usthad', 'academic', 'language', 'campus'].includes(role)
        ? role
        : 'usthad'
      const requestedLanguage: OutputLanguage = ['ml', 'en', 'ar', 'ur', 'es', 'de'].includes(language)
        ? language
        : 'en'
      const isExplicitLanguage = languageMode === 'explicit'
      const validTier: ChatModelTier = modelTier === 'flash' ? 'flash' : 'flash-lite'
      const safeHistory: ClientChatTurn[] = Array.isArray(history) ? history : []
      const validLanguage: OutputLanguage = isExplicitLanguage
        ? requestedLanguage
        : rawMessage
          ? detectInputLanguage(cleanMessage, requestedLanguage, safeHistory)
          : requestedLanguage

      const isStatelessCacheable =
        safeHistory.length === 0 && !hasAttachments && cleanMessage.length <= 600
      const cacheKey = isStatelessCacheable
        ? buildResponseCacheKey(validRole, validLanguage, validTier, cleanMessage, useTurathLibrary)
        : null

      const cachedFast = getCachedReply(cacheKey)
      if (wantsStream && cachedFast) {
        res.status(200)
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8')
        res.setHeader('Cache-Control', 'no-cache, no-transform')
        res.setHeader('Connection', 'keep-alive')
        res.setHeader('X-Accel-Buffering', 'no')
        res.flushHeaders()
        res.write(
          `data: ${JSON.stringify({
            type: 'meta',
            modelUsed: `${cachedFast.modelUsed} (cached)`,
            role: validRole,
            language: validLanguage,
            ...(cachedFast.sources?.length ? { sources: cachedFast.sources } : {}),
          })}\n\n`,
        )
        res.write(`data: ${JSON.stringify({ type: 'delta', text: cachedFast.reply })}\n\n`)
        res.write(
          `data: ${JSON.stringify({
            type: 'done',
            modelUsed: `${cachedFast.modelUsed} (cached)`,
            ...(cachedFast.sources?.length ? { sources: cachedFast.sources } : {}),
          })}\n\n`,
        )
        res.end()
        return
      }

      // Live Turath (تراث) & Al-Maktaba Al-Shamela classical corpus retrieval
      let turathSources: TurathSourceReference[] = []
      let turathContextBlock = ''
      if (useTurathLibrary && rawMessage) {
        try {
          const plan = await deriveTurathSearchPlan(cleanMessage, validRole)
          if (plan?.query) {
            turathSources = await searchTurathShamelaCorpus(plan.query, 4, {
              bookIds: plan.bookIds,
              catId: plan.catId,
            })
            if (turathSources.length > 0) {
              turathContextBlock = formatTurathSourcesForSystemPrompt(plan.query, turathSources)
            } else {
              turathContextBlock =
                '\n\n[TURATH/SHAMELA NOTE: Live Turath/Shamela lookup returned no exact verbatim passage for this query. Answer accurately from authentic classical Sunni Shafi\'i scholarship, and DO NOT invent or guess fake Turath/Shamela volume numbers, page numbers, or book URLs.]'
            }
          }
        } catch {
          turathSources = []
        }
      }

      const systemInstruction =
        buildChatbotSystemInstruction(validRole, validLanguage, studentName, studentClass) +
        turathContextBlock

      if (wantsStream) {

        const { longFormInfo, validAttachments, contents, sanitizedHistory, enforcedMessage } =
          prepareMultiTurnChatPayload(
            cleanMessage,
            safeHistory,
            validLanguage,
            isExplicitLanguage,
            attachments,
          )
        const { tierKey, models } = getOrderedChatModels(validTier, longFormInfo.isLongForm)
        const geminiKeys = getGeminiApiKeys()
        const keyPool: Array<string | undefined> = geminiKeys.length > 0 ? geminiKeys : [undefined]
        const firstChunkTimeoutMs =
          longFormInfo.isLongForm || validAttachments.length > 0 ? 16000 : 6500
        const maxRetryBudgetMs =
          longFormInfo.isLongForm || validAttachments.length > 0 ? 34000 : 18000
        const startedAt = Date.now()

        let clientClosed = false
        req.on('close', () => {
          clientClosed = true
        })

        let lastError: unknown = null

        for (let pass = 0; pass < 2; pass++) {
          const passModels =
            pass === 0
              ? models
              : models.filter((m) => !isModelMarkedUnavailable(m)).slice(0, 3)

          if (pass > 0) {
            if (clientClosed || passModels.length === 0 || Date.now() - startedAt > maxRetryBudgetMs) {
              break
            }
            await sleep(700 + Math.floor(Math.random() * 450))
          }

          for (const apiKey of keyPool) {
            for (const modelName of passModels) {
              if (clientClosed) return
              try {
                const ai = createAiClientForKey(apiKey)
                const attemptTimeoutMs = pass > 0 ? firstChunkTimeoutMs + 2000 : firstChunkTimeoutMs
                const streamIterable = await withTimeout(
                  ai.models.generateContentStream({
                    model: modelName,
                    contents,
                    config: {
                      systemInstruction,
                      ...buildGeminiThinkingConfig(modelName, longFormInfo.isLongForm),
                    },
                  }),
                  attemptTimeoutMs,
                  `${modelName} connect`,
                )

                const iterator = streamIterable[Symbol.asyncIterator]()
                let firstText = ''

                while (true) {
                  const step = await withTimeout(
                    iterator.next(),
                    attemptTimeoutMs,
                    `${modelName} first token`,
                  )
                  if (step.done) break
                  const chunkText = typeof step.value?.text === 'string' ? step.value.text : ''
                  if (chunkText) {
                    firstText = redactPrivateIdsFromBotReply(chunkText)
                    break
                  }
                }

                if (!firstText) continue

                preferredWorkingModelByTier.set(tierKey, modelName)
                busyAiModels.delete(modelName)
                if (clientClosed) return

                res.status(200)
                res.setHeader('Content-Type', 'text/event-stream; charset=utf-8')
                res.setHeader('Cache-Control', 'no-cache, no-transform')
                res.setHeader('Connection', 'keep-alive')
                res.setHeader('X-Accel-Buffering', 'no')
                res.flushHeaders()

                res.write(
                  `data: ${JSON.stringify({
                    type: 'meta',
                    modelUsed: modelName,
                    role: validRole,
                    language: validLanguage,
                    ...(turathSources.length > 0 ? { sources: turathSources } : {}),
                  })}\n\n`,
                )
                res.write(`data: ${JSON.stringify({ type: 'delta', text: firstText })}\n\n`)
                let fullStreamedReply = firstText

                while (!clientClosed) {
                  const nextStep = await withTimeout(iterator.next(), 25000, `${modelName} chunk`)
                  if (nextStep.done) break
                  const deltaText = typeof nextStep.value?.text === 'string' ? nextStep.value.text : ''
                  if (deltaText) {
                    const safeDelta = redactPrivateIdsFromBotReply(deltaText)
                    fullStreamedReply += safeDelta
                    res.write(
                      `data: ${JSON.stringify({
                        type: 'delta',
                        text: safeDelta,
                      })}\n\n`,
                    )
                  }
                }

                if (!clientClosed) {
                  setCachedReply(cacheKey, fullStreamedReply, modelName, turathSources)
                  res.write(
                    `data: ${JSON.stringify({
                      type: 'done',
                      modelUsed: modelName,
                      ...(turathSources.length > 0 ? { sources: turathSources } : {}),
                    })}\n\n`,
                  )
                  res.end()
                }
                return
              } catch (err) {
                lastError = err
                if (isNotFoundModelError(err)) {
                  markAiModelUnavailable(modelName)
                } else if (isTransientOrTimeoutError(err)) {
                  markAiModelBusy(modelName)
                }
                if (res.headersSent) {
                  if (!clientClosed) {
                    const formatted = formatFriendlyAiError(err)
                    res.write(
                      `data: ${JSON.stringify({
                        type: 'error',
                        error: formatted.message,
                        retryable: formatted.retryable,
                      })}\n\n`,
                    )
                    res.end()
                  }
                  return
                }
                if (isTransientOrTimeoutError(err)) {
                  console.warn(`Chat stream model ${modelName} slow/busy, falling back immediately...`)
                  continue
                }
                throw err
              }
            }
          }
        }

        if (!res.headersSent && !clientClosed) {
          const backup = await tryBackupProviders({
            systemInstruction,
            sanitizedHistory,
            enforcedMessage,
            validAttachments,
            wantsStream: true,
            res,
            validRole,
            validLanguage,
            isClientClosed: () => clientClosed,
          })
          if (backup && backup.streamed) {
            setCachedReply(cacheKey, backup.reply, backup.modelUsed)
            return
          }
        }

        throw lastError ?? new Error('All Gemini chat models are currently busy.')
      }

      res.setHeader('Content-Type', 'application/json')
      const { reply, modelUsed } = await sendMultiTurnChatWithFallback(
        cleanMessage,
        safeHistory,
        systemInstruction,
        validTier,
        validLanguage,
        isExplicitLanguage,
        attachments,
        cacheKey,
      )

      res.json({
        reply,
        modelUsed,
        role: validRole,
        language: validLanguage,
        ...(turathSources.length > 0 ? { sources: turathSources } : {}),
      })
    } catch (error) {
      console.error('Gemini multi-turn chat error:', error)
      if (res.headersSent) {
        res.end()
        return
      }
      const formatted = formatFriendlyAiError(error)
      res.status(formatted.status).json({
        error: formatted.message,
        retryable: formatted.retryable,
      })
    }
  })

  app.post('/api/ai/transcribe', async (req, res) => {
    res.setHeader('Content-Type', 'application/json')
    try {
      const {
        audioBase64,
        rawTranscript,
        mimeType = 'audio/webm',
        language = 'auto',
      } = req.body ?? {}

      const langHint =
        language === 'ml'
          ? 'Malayalam (മലയാളം script — do NOT write in English or Manglish)'
          : language === 'ar'
            ? 'Arabic (العربية script)'
            : language === 'ur'
              ? 'Urdu (اردو script)'
              : language === 'es'
                ? 'Spanish (Español)'
                : language === 'de'
                  ? 'German (Deutsch)'
                  : language === 'en'
                    ? 'English'
                    : 'the EXACT language spoken by the student in its native script: if spoken in Malayalam, write in Malayalam script (മലയാളം); if spoken in Arabic, write in Arabic script (العربية); if spoken in Urdu, write in Urdu script (اردو); if spoken in English, write in English; if spoken in Spanish, write in Español; if spoken in German, write in Deutsch'

      // Fast Path 1: Live SpeechRecognition phonetic/script auto-resolver (~300ms)
      if (typeof rawTranscript === 'string' && rawTranscript.trim().length > 0) {
        const cleanSpoken = rawTranscript.trim().slice(0, 1500)
        const scriptPrompt = `You are a real-time speech-to-text script normalizer for ICS Academy (Da'wa College).
A student just spoke into a live voice recognizer, which captured the following phonetic transcript:
"""
${cleanSpoken}
"""

Your ONLY job is to output the exact words the student spoke in ${langHint}:
1. NEVER translate the meaning into another language and NEVER answer the question! Output ONLY what the student said.
2. Why this normalization is needed: Browser SpeechRecognition runs in a single locale (like 'ml-IN' or 'en-IN'), so:
   - If the student spoke English while the recognizer was in 'ml-IN' mode, English words may be written phonetically in Malayalam letters (e.g., "വാട്ട് ആർ ദി കണ്ടീഷൻസ് ഓഫ് വുളൂ" or "ഹൗ ആർ യു") -> convert them to clean English ("What are the conditions of Wudu?", "How are you?").
   - If the student spoke Malayalam while the recognizer was in 'en-IN' mode, Malayalam words may be written in Latin/Manglish or phonetic English words (e.g., "enthanu niskarathinte farzukal", "sukhamano", "assalamu alaikum usthad") -> convert them to natural Malayalam script ("എന്താണ് നിസ്കാരത്തിന്റെ ഫർളുകൾ?", "സുഖമാണോ?", "അസ്സലാമു അലൈക്കും ഉസ്താദേ").
   - If the student spoke Malayalam and it is already in Malayalam script (e.g., "അസ്സലാമു അലൈക്കും ഉസ്താദേ എന്താണ് വിശേഷം"), keep it in clean Malayalam script!
   - If the student spoke Arabic (even if written phonetically in Malayalam or Latin script like "മാ ഹിയ ശുറൂത്തു സ്വലാത്ത്" or "ma hiya shuroot as salah" or "കൈഫ ഹാലുക്ക"), output it in clean Arabic script ("مَا هِيَ شُرُوطُ الصَّلَاةِ؟", "كَيْفَ حَالُكَ؟").
   - If the student spoke Urdu (even if written phonetically in Malayalam or Latin script like "നമാസ് കെ ഫറായിസ് ക്യാ ഹേ" or "namaz ke faraiz kya hain" or "ആപ് കൈസേ ഹേ"), output it in clean Urdu script ("نماز کے فرائض کیا ہیں؟", "آپ کیسے ہیں؟").
   - If the student spoke Spanish or German phonetically, output it in clean Español or Deutsch.
3. Output ONLY the final normalized text with no quotes, no markdown, and no explanation.`

        const fastTextModels = [
          'gemini-3.1-flash-lite',
          'gemini-4-hydrogen',
          'gemini-2.5-flash-lite',
          'gemini-2.5-flash',
          'gemini-3.1-flash-lite-preview',
        ] as const

        for (const modelName of fastTextModels) {
          try {
            const ai = getAiClient()
            const response = await withTimeout(
              ai.models.generateContent({
                model: modelName,
                contents: scriptPrompt,
                ...(modelName === 'gemini-4-hydrogen'
                  ? { config: { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } }
                  : {}),
              }),
              6000,
              modelName,
            )
            if (typeof response.text === 'string' && response.text.trim()) {
              res.json({
                text: response.text
                  .trim()
                  .replace(/^["'“”]+|["'“”]+$/g, '')
                  .trim(),
              })
              return
            }
          } catch {
            continue
          }
        }

        res.json({ text: cleanSpoken })
        return
      }

      // Fast Path 2: Multimodal Audio Blob Transcription
      if (!audioBase64 || typeof audioBase64 !== 'string') {
        res.status(200).json({ text: '' })
        return
      }

      const cleanBase64 = audioBase64.replace(/^data:[^;]+;base64,/, '').trim()
      const cleanMime = String(mimeType || 'audio/webm').split(';')[0].trim() || 'audio/webm'

      const promptText = `Listen carefully to this audio clip from an ICS Academy student.
1. If the audio is silent, contains only background noise/clicks, or has no clear human speech, output ONLY the exact token: __SILENT__
2. Do NOT invent, guess, or hallucinate any words if no one is speaking.
3. CRITICAL: Do NOT translate the speech into English! Transcribe the spoken words verbatim in ${langHint}. Never transliterate Malayalam, Arabic, or Urdu speech into English/Latin letters. Output ONLY the transcribed text itself with no quotes, prefixes, or commentary.`

      const transcribeModels = [
        'gemini-3.1-flash-lite',
        'gemini-4-hydrogen',
        'gemini-3.5-transcribe',
        'gemini-2.5-flash-lite',
        'gemini-2.5-flash',
        'gemini-3.1-flash-lite-preview',
        'gemini-3-flash-preview',
      ] as const

      let transcript = ''
      for (const modelName of transcribeModels) {
        try {
          const ai = getAiClient()
          const response = await withTimeout(
            ai.models.generateContent({
              model: modelName,
              contents: [
                {
                  role: 'user',
                  parts: [
                    {
                      inlineData: {
                        mimeType: cleanMime,
                        data: cleanBase64,
                      },
                    },
                    { text: promptText },
                  ],
                },
              ],
              ...(modelName === 'gemini-4-hydrogen'
                ? { config: { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } }
                : {}),
            }),
            8000,
            modelName,
          )
          if (typeof response.text === 'string') {
            const raw = response.text.trim()
            if (raw.includes('__SILENT__') || /^["'\s]*$/.test(raw)) {
              transcript = ''
            } else {
              transcript = raw.replace(/^["'“”]+|["'“”]+$/g, '').trim()
            }
            break
          }
        } catch {
          continue
        }
      }

      res.json({ text: transcript })
    } catch (error) {
      const errMessage =
        error instanceof Error ? error.message : 'Failed to transcribe voice input.'
      res.status(500).json({ error: errMessage })
    }
  })

  const ttsCache = new Map<string, { audioBase64: string; mimeType: string }>()
  const ttsModelKeyCooldownUntil = new Map<string, number>()

  function transformToMaleVoiceMp3(inputMp3: Buffer): Promise<Buffer> {
    return new Promise((resolve) => {
      try {
        const ff = spawn('ffmpeg', [
          '-hide_banner',
          '-loglevel',
          'error',
          '-f',
          'mp3',
          '-i',
          'pipe:0',
          '-af',
          'rubberband=pitch=0.775:formant=shifted:tempo=1.03,equalizer=f=135:width_type=o:width=1.4:g=3.5,equalizer=f=3200:width_type=o:width=2.0:g=-1.5',
          '-codec:a',
          'libmp3lame',
          '-b:a',
          '64k',
          '-f',
          'mp3',
          'pipe:1',
        ])
        const outChunks: Buffer[] = []
        ff.stdout.on('data', (chunk: Buffer) => outChunks.push(chunk))
        ff.on('error', () => resolve(inputMp3))
        ff.on('close', (code) => {
          if (code === 0 && outChunks.length > 0) {
            resolve(Buffer.concat(outChunks))
          } else {
            resolve(inputMp3)
          }
        })
        ff.stdin.on('error', () => {
          // ignore broken pipe
        })
        ff.stdin.write(inputMp3)
        ff.stdin.end()
      } catch {
        resolve(inputMp3)
      }
    })
  }

  function convertWavToMp3(inputWav: Buffer): Promise<{ buffer: Buffer; mimeType: string }> {
    return new Promise((resolve) => {
      try {
        const ff = spawn('ffmpeg', [
          '-hide_banner',
          '-loglevel',
          'error',
          '-i',
          'pipe:0',
          '-ar',
          '44100',
          '-ac',
          '1',
          '-codec:a',
          'libmp3lame',
          '-b:a',
          '64k',
          '-f',
          'mp3',
          'pipe:1',
        ])
        const outChunks: Buffer[] = []
        ff.stdout.on('data', (chunk: Buffer) => outChunks.push(chunk))
        ff.on('error', () => resolve({ buffer: inputWav, mimeType: 'audio/wav' }))
        ff.on('close', (code) => {
          if (code === 0 && outChunks.length > 0) {
            resolve({ buffer: Buffer.concat(outChunks), mimeType: 'audio/mpeg' })
          } else {
            resolve({ buffer: inputWav, mimeType: 'audio/wav' })
          }
        })
        ff.stdin.on('error', () => {
          // ignore broken pipe
        })
        ff.stdin.write(inputWav)
        ff.stdin.end()
      } catch {
        resolve({ buffer: inputWav, mimeType: 'audio/wav' })
      }
    })
  }

  app.post('/api/ai/tts', async (req, res) => {
    res.setHeader('Content-Type', 'application/json')
    try {
      const { text = '', language = 'ml' } = req.body ?? {}
      const cleanText = typeof text === 'string' ? text.trim().slice(0, 1800) : ''
      if (!cleanText) {
        res.status(400).json({ error: 'Text is required for speech synthesis.' })
        return
      }

      // Strictly enforce Orbit male voice across the entire app (zero female fallback ever)
      const selectedVoice = 'Orbit'
      const cacheKey = `orbit-only-v6:${selectedVoice}:${language}:${cleanText}`
      const cached = ttsCache.get(cacheKey)
      if (cached) {
        res.setHeader('X-Orbit-Cache', 'memory')
        res.json(cached)
        return
      }

      const rtdbCached = await getOrbitCachedAudioFromRtdb(language, cleanText)
      if (rtdbCached) {
        if (ttsCache.size > 100) {
          const firstKey = ttsCache.keys().next().value
          if (firstKey) ttsCache.delete(firstKey)
        }
        ttsCache.set(cacheKey, rtdbCached)
        res.setHeader('Cache-Control', 'public, max-age=86400')
        res.setHeader('X-Orbit-Cache', 'rtdb')
        res.json(rtdbCached)
        return
      }

      const ttsStyle =
        language === 'ar'
          ? 'Deep, warm, clear adult male Arabic announcer speaking respectfully and clearly'
          : language === 'en'
            ? 'Deep, warm, clear adult male English narrator speaking naturally'
            : 'Deep, warm, clear adult male Malayalam narrator explaining app features naturally step by step'
      const candidateKeys = getGeminiApiKeys().filter((k) => {
        const blockedUntil = invalidGeminiTtsKeysUntil.get(k) || 0
        return Date.now() >= blockedUntil
      })

      const orbitModels = ['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts'] as const
      const langTag = language === 'ar' ? 'ar-XA' : language === 'en' ? 'en-US' : 'ml-IN'
      let sawQuotaError = false

      for (const modelName of orbitModels) {
        for (const apiKey of candidateKeys) {
          const coolKey = `${modelName}:${apiKey}`
          if (Date.now() < (ttsModelKeyCooldownUntil.get(coolKey) || 0)) {
            sawQuotaError = true
            continue
          }
          try {
            const ttsAi = getTtsAiClientForKey(apiKey)
            let rawAudioBase64 = ''

            // 1. Primary path: Gemini 3.8 TTS Interactions API (v1beta)
            try {
              const interaction = await withTimeout(
                ttsAi.interactions.create({
                  model: modelName,
                  input: [
                    {
                      type: 'text',
                      text: cleanText,
                      annotations: [
                        {
                          type: 'speech_metadata',
                          style: ttsStyle,
                        },
                      ],
                    },
                  ],
                  response_format: { type: 'audio' },
                  generation_config: {
                    speech_config: [
                      {
                        language: langTag,
                        voice: selectedVoice,
                      },
                    ],
                  },
                  store: false,
                }),
                28000,
                `${modelName}:interactions`,
              )
              if (interaction.output_audio?.data) {
                rawAudioBase64 = interaction.output_audio.data
              }
            } catch (intErr) {
              const intMsg = intErr instanceof Error ? intErr.message : String(intErr)
              if (/429|RESOURCE_EXHAUSTED|quota/i.test(intMsg)) {
                throw intErr
              }
            }

            // 2. Secondary path: models.generateContent
            if (!rawAudioBase64) {
              const ttsResponse = await withTimeout(
                ttsAi.models.generateContent({
                  model: modelName,
                  contents: [
                    {
                      role: 'user',
                      parts: [
                        {
                          text: cleanText,
                          speechMetadata: {
                            style: ttsStyle,
                          },
                        },
                      ],
                    },
                  ],
                  config: {
                    responseModalities: ['AUDIO'],
                    speechConfig: {
                      voiceConfig: {
                        prebuiltVoiceConfig: { voiceName: selectedVoice },
                      },
                    },
                  },
                }),
                28000,
                modelName,
              )

              const inlineAudio =
                ttsResponse.candidates?.[0]?.content?.parts?.[0]?.inlineData
              if (inlineAudio?.data) {
                rawAudioBase64 = inlineAudio.data
              }
            }

            if (rawAudioBase64) {
              const rawWavBuf = Buffer.from(rawAudioBase64, 'base64')
              const converted = await convertWavToMp3(rawWavBuf)
              const payload = {
                audioBase64: converted.buffer.toString('base64'),
                mimeType: converted.mimeType,
                voiceUsed: 'Orbit' as const,
              }
              if (ttsCache.size > 100) {
                const firstKey = ttsCache.keys().next().value
                if (firstKey) ttsCache.delete(firstKey)
              }
              ttsCache.set(cacheKey, payload)
              void saveOrbitCachedAudioToRtdb(language, cleanText, payload)
              res.setHeader('Cache-Control', 'public, max-age=86400')
              res.setHeader('X-Orbit-Cache', 'gemini')
              res.json(payload)
              return
            }
          } catch (err) {
            const errMsg = err instanceof Error ? err.message : String(err)
            if (/429|RESOURCE_EXHAUSTED|quota/i.test(errMsg)) {
              sawQuotaError = true
              const isDaily = /per\s+day|daily|Free\s*Tier/i.test(errMsg)
              ttsModelKeyCooldownUntil.set(
                coolKey,
                Date.now() + (isDaily ? 15 * 60_000 : 60_000),
              )
            }
            if (/API_KEY_INVALID|API key not valid|PERMISSION_DENIED/i.test(errMsg)) {
              invalidGeminiTtsKeysUntil.set(apiKey, Date.now() + 5 * 60 * 1000)
            }
            continue
          }
        }
      }

      // Never fall back to Google Translate female TTS — return 503 so client routes to production Orbit TTS
      res.status(503).json({
        error: 'Orbit voice is temporarily busy on this node. Retrying production Orbit TTS.',
        quotaExceeded: sawQuotaError,
      })
    } catch (error) {
      const errMessage =
        error instanceof Error ? error.message : 'Failed to synthesize speech.'
      res.status(500).json({ error: errMessage })
    }
  })
}
