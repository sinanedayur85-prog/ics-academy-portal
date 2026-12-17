'use client'

import {
  ORBIT_RTDB_CACHE_BASE_URL,
  computeOrbitCacheKey,
  getOrbitRtdbCacheNodeId,
  loadBundledOrbitAudio,
  readOrbitClipFromOfflineDb,
  saveOrbitClipToOfflineDb,
} from '@/lib/orbit-offline-cache'

export type ChatRole = 'usthad' | 'academic' | 'language' | 'campus'
export type ChatLanguage = 'ml' | 'en' | 'ar' | 'ur' | 'es' | 'de'
export type ChatModelTier = 'flash' | 'flash-lite'
export type StudyMode = 'kitab' | 'qa' | 'translation' | 'dawa'

export interface ClientChatTurn {
  role: 'user' | 'model'
  text: string
}

export interface ClientChatAttachment {
  mimeType: string
  data: string
  name?: string
}

export interface TurathSourceReference {
  bookId: number
  bookName: string
  authorName: string
  volume?: string
  page?: number
  pageId?: number
  headings: string[]
  excerpt: string
  turathUrl: string
  shamelaUrl: string
}

export interface AiChatRequestPayload {
  message: string
  history: ClientChatTurn[]
  role: ChatRole
  language: ChatLanguage
  languageMode: 'auto' | 'explicit'
  modelTier: ChatModelTier
  studentName?: string
  studentClass?: string
  attachments?: ClientChatAttachment[]
  turathEnabled?: boolean
}

// Always target the live Vercel production server directly for native APK/Capacitor bundles
// (avoids 45-90s timeouts against sleeping preview containers).
const REMOTE_BACKEND_ORIGINS = ['https://ics-academy-manhappatta.vercel.app']

function isLocalCapacitorBundleOrigin(): boolean {
  if (typeof window === 'undefined') return false
  const { protocol, hostname, port } = window.location
  if (protocol === 'capacitor:' || protocol === 'file:') return true
  if (hostname === 'localhost' && (!port || port === '80' || port === '443')) {
    return true
  }
  return false
}

function getCandidateApiUrls(apiPath: string): string[] {
  if (typeof window === 'undefined') return [apiPath]
  const urls: string[] = []
  if (!isLocalCapacitorBundleOrigin()) {
    urls.push(apiPath)
  }
  const currentOrigin = window.location.origin
  for (const origin of REMOTE_BACKEND_ORIGINS) {
    if (origin !== currentOrigin) {
      urls.push(`${origin}${apiPath}`)
    }
  }
  return urls
}

function isLongFormPrompt(text: string): boolean {
  if (!text) return false
  const isSpecificKitabPageRef =
    /(?:പേജ്(?:\s*നമ്പർ)?|page(?:\s*no\.?|\s*number)?|pg\.?|صفحة|ص)\s*[:#\-]?\s*\d{1,4}/i.test(
      text,
    ) || /\d{1,4}\s*(?:-?ാം|ാമത്തെ|st|nd|rd|th)\s*(?:പേജ്|പേജിൽ|പേജിലെ|page)/i.test(text)
  if (isSpecificKitabPageRef) return false
  return /(\d{1,2}\s*(?:pages|pgs|പേജുകൾ|പേജുള്ള|صفحات|صفحے|páginas|seiten)|ഒരുപാട്\s*പേജ്|ധാരാളം\s*പേജ്|കൂടുതൽ\s*പേജ്|വിശാലമായി|വിശാലമായ|വിശദമായി|വിശദമായ|ദീർഘമായി|സമ്പൂർണ്ണ|പ്രബന്ധം|ഉപന്യാസം|many\s+pages|multiple\s+pages|long\s+(?:essay|note|notes|article|paper)|in\s+full\s+detail|in\s+depth|comprehensive|exhaustive|extensive|صفحات\s*كثيرة|عدة\s*صفحات|مفصل|موسع|شامل|مطول|کئی\s*صفحات|تفصیل\s*سے)/i.test(
    text,
  )
}

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Request aborted', 'AbortError'))
      return
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(new DOMException('Request aborted', 'AbortError'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

export function formatClientAiErrorMessage(raw: unknown): string {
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

  if (/API_KEY_INVALID|API key not valid|PERMISSION_DENIED|403|GEMINI_API_KEY/i.test(text)) {
    return 'AI service is temporarily unavailable due to configuration. Please inform the academy admin.'
  }
  if (/503|UNAVAILABLE|Service Unavailable|high demand|overloaded|502|504/i.test(text)) {
    return 'AI servers are experiencing high demand right now. Please tap Retry in a moment.'
  }
  if (/429|RESOURCE_EXHAUSTED|quota|rate limit|temporarily busy/i.test(text)) {
    return 'AI service is temporarily busy. Please wait a few seconds and tap Retry.'
  }
  if (/timed out|timeout|AbortError/i.test(text)) {
    return 'AI response took longer than expected. Please tap Retry.'
  }
  if (/Failed to fetch|NetworkError|Load failed|Unable to reach/i.test(text)) {
    return 'Unable to reach the AI server. Please check your internet connection and tap Retry.'
  }

  if (!text || text.startsWith('{') || text.length > 220) {
    return 'AI mentor is temporarily unavailable. Please tap Retry.'
  }

  return text
}

function isRetryableClientError(msg: string, httpStatus?: number): boolean {
  if (httpStatus && [408, 429, 500, 502, 503, 504].includes(httpStatus)) {
    return true
  }
  return /503|502|504|429|UNAVAILABLE|Service Unavailable|high demand|overloaded|busy|timed out|timeout|Failed to fetch|NetworkError|Load failed|Unable to reach|temporarily unavailable/i.test(
    msg,
  )
}

export async function streamAiChatReply(
  payload: AiChatRequestPayload,
  options?: {
    onDelta?: (delta: string, accumulated: string) => void
    onModelResolved?: (modelUsed: string) => void
    onSourcesResolved?: (sources: TurathSourceReference[]) => void
    onStatusChange?: (status: 'connecting' | 'retrying') => void
    signal?: AbortSignal
  },
): Promise<{ reply: string; modelUsed: string; sources?: TurathSourceReference[] }> {
  const urls = getCandidateApiUrls('/api/ai/chat')
  const hasAttachments = Array.isArray(payload.attachments) && payload.attachments.length > 0
  const isLongForm = isLongFormPrompt(payload.message)
  const firstByteTimeoutMs = isLongForm || hasAttachments ? 60000 : 38000
  const chunkIdleTimeoutMs = isLongForm ? 38000 : 30000
  const fallbackModelLabel =
    payload.modelTier === 'flash-lite' ? 'gemini-3.1-flash-lite' : 'gemini-4-hydrogen'

  const trimmedHistory = Array.isArray(payload.history)
    ? payload.history
        .filter((t) => Boolean(t && typeof t.text === 'string' && t.text.trim()))
        .slice(-8)
        .map((t) => ({
          role: t.role,
          text: t.text.trim().slice(0, isLongForm ? 4500 : 2400),
        }))
    : []
  const compactPayload: AiChatRequestPayload = {
    ...payload,
    history: trimmedHistory,
  }

  const MAX_CLIENT_ATTEMPTS = 3
  let lastErrorMsg = ''
  let lastHttpStatus: number | undefined

  for (let attempt = 0; attempt < MAX_CLIENT_ATTEMPTS; attempt++) {
    if (options?.signal?.aborted) {
      throw new DOMException('Request aborted', 'AbortError')
    }

    if (attempt > 0) {
      options?.onStatusChange?.('retrying')
      const baseDelay = attempt === 1 ? 750 : 1600
      await sleepWithAbort(baseDelay + Math.floor(Math.random() * 450), options?.signal)
    } else {
      options?.onStatusChange?.('connecting')
    }

    let retryableFailure = false

    for (const url of urls) {
      if (options?.signal?.aborted) {
        throw new DOMException('Request aborted', 'AbortError')
      }

      const controller = new AbortController()
      const onExternalAbort = () => controller.abort()
      options?.signal?.addEventListener('abort', onExternalAbort, { once: true })

      let timeoutId: ReturnType<typeof setTimeout> | null = setTimeout(
        () => controller.abort(),
        firstByteTimeoutMs,
      )

      const resetIdleTimer = () => {
        if (timeoutId) clearTimeout(timeoutId)
        timeoutId = setTimeout(() => controller.abort(), chunkIdleTimeoutMs)
      }

      const clearTimer = () => {
        if (timeoutId) {
          clearTimeout(timeoutId)
          timeoutId = null
        }
      }

      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'text/event-stream, application/json',
          },
          signal: controller.signal,
          body: JSON.stringify({ ...compactPayload, stream: true }),
        })

        lastHttpStatus = res.status
        const contentType = (res.headers.get('content-type') || '').toLowerCase()

        if (res.ok && contentType.includes('text/event-stream') && res.body) {
          const reader = res.body.getReader()
          const decoder = new TextDecoder()
          let buffer = ''
          let accumulated = ''
          let modelUsed = fallbackModelLabel
          let resolvedSources: TurathSourceReference[] | undefined
          let streamError = ''

          const processSseEventBlock = (rawEvent: string) => {
            const lines = rawEvent.split('\n')
            for (const line of lines) {
              const trimmed = line.trim()
              if (!trimmed.startsWith('data:')) continue
              const jsonStr = trimmed.slice(5).trim()
              if (!jsonStr || jsonStr === '[DONE]') continue

              try {
                const evt = JSON.parse(jsonStr) as {
                  type?: string
                  text?: string
                  modelUsed?: string
                  reply?: string
                  sources?: TurathSourceReference[]
                  error?: string
                  retryable?: boolean
                }

                if (evt.modelUsed) {
                  modelUsed = evt.modelUsed
                  options?.onModelResolved?.(modelUsed)
                }

                if (Array.isArray(evt.sources) && evt.sources.length > 0) {
                  resolvedSources = evt.sources
                  options?.onSourcesResolved?.(evt.sources)
                }

                if (evt.type === 'reset') {
                  accumulated = ''
                  streamError = ''
                  options?.onDelta?.('', '')
                } else if (evt.type === 'delta' && typeof evt.text === 'string' && evt.text.length > 0) {
                  accumulated += evt.text
                  options?.onDelta?.(evt.text, accumulated)
                } else if (evt.type === 'done') {
                  if (!accumulated && typeof evt.reply === 'string' && evt.reply.trim()) {
                    accumulated = evt.reply.trim()
                    options?.onDelta?.(accumulated, accumulated)
                  }
                } else if (evt.type === 'error' && evt.error) {
                  streamError = evt.error
                  if (evt.retryable !== false) {
                    retryableFailure = true
                  }
                }
              } catch {
                // Ignore malformed partial SSE line
              }
            }
          }

          resetIdleTimer()

          try {
            while (true) {
              const { value, done } = await reader.read()
              if (done) break
              resetIdleTimer()

              buffer += decoder.decode(value, { stream: true })

              let sepIdx = buffer.indexOf('\n\n')
              while (sepIdx !== -1) {
                const rawEvent = buffer.slice(0, sepIdx)
                buffer = buffer.slice(sepIdx + 2)
                processSseEventBlock(rawEvent)
                sepIdx = buffer.indexOf('\n\n')
              }
            }
            // Flush any trailing bytes/events left in buffer when stream closes
            buffer += decoder.decode()
            if (buffer.trim()) {
              processSseEventBlock(buffer)
              buffer = ''
            }
          } finally {
            clearTimer()
            try {
              reader.releaseLock()
            } catch {
              // Ignore lock release errors
            }
          }

          // CRITICAL: If the server emitted a mid-stream error (e.g. Gemini 503 after 1 character "و"),
          // NEVER accept the broken partial text as a complete answer — retry automatically instead!
          if (streamError) {
            lastErrorMsg = streamError
            if (isRetryableClientError(streamError)) {
              retryableFailure = true
            }
            options?.onDelta?.('', '')
            continue
          }

          if (accumulated.trim()) {
            return {
              reply: accumulated.trim(),
              modelUsed,
              ...(resolvedSources?.length ? { sources: resolvedSources } : {}),
            }
          }
          retryableFailure = true
          continue
        }

        clearTimer()

        if (contentType.includes('application/json')) {
          const data = (await res.json()) as {
            reply?: string
            modelUsed?: string
            sources?: TurathSourceReference[]
            error?: string
            retryable?: boolean
          }
          if (res.ok && data && typeof data.reply === 'string' && data.reply.trim()) {
            const reply = data.reply.trim()
            const modelUsed = data.modelUsed || fallbackModelLabel
            options?.onModelResolved?.(modelUsed)
            if (Array.isArray(data.sources) && data.sources.length > 0) {
              options?.onSourcesResolved?.(data.sources)
            }
            options?.onDelta?.(reply, reply)
            return {
              reply,
              modelUsed,
              ...(Array.isArray(data.sources) && data.sources.length > 0
                ? { sources: data.sources }
                : {}),
            }
          }
          if (data?.error) {
            lastErrorMsg = data.error
          }
          if (data?.retryable === true || isRetryableClientError(lastErrorMsg, res.status)) {
            retryableFailure = true
          }
        } else if (!res.ok) {
          lastErrorMsg = `HTTP ${res.status}`
          if (isRetryableClientError(lastErrorMsg, res.status)) {
            retryableFailure = true
          }
        }
      } catch (err) {
        clearTimer()
        if (options?.signal?.aborted) {
          throw err
        }
        if (err instanceof Error && err.message) {
          lastErrorMsg =
            err.name === 'AbortError' ? 'AI response timed out. Please tap Retry.' : err.message
        }
        retryableFailure = true
      } finally {
        options?.signal?.removeEventListener('abort', onExternalAbort)
      }
    }

    if (!retryableFailure && !isRetryableClientError(lastErrorMsg, lastHttpStatus)) {
      break
    }
  }

  throw new Error(formatClientAiErrorMessage(lastErrorMsg))
}

export async function fetchAiChatReply(
  payload: AiChatRequestPayload,
): Promise<{ reply: string; modelUsed: string }> {
  return streamAiChatReply(payload)
}

export async function fetchAiStudyAssistantReply(payload: {
  prompt: string
  mode: StudyMode
  language: ChatLanguage
  languageMode: 'auto' | 'explicit'
  studentName?: string
}): Promise<{ response: string }> {
  const urls = getCandidateApiUrls('/api/ai/study-assistant')
  const requestTimeoutMs = isLongFormPrompt(payload.prompt) ? 90000 : 38000
  let lastErrorMsg = ''

  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0) {
      await sleepWithAbort(1100 + Math.floor(Math.random() * 450))
    }

    let retryableFailure = false

    for (const url of urls) {
      const controller = new AbortController()
      const timeoutId = setTimeout(() => controller.abort(), requestTimeoutMs)

      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify(payload),
        })
        clearTimeout(timeoutId)

        const contentType = res.headers.get('content-type') || ''
        if (contentType.includes('application/json')) {
          const data = (await res.json()) as {
            response?: string
            error?: string
            retryable?: boolean
          }
          if (res.ok && data && typeof data.response === 'string' && data.response.trim()) {
            return { response: data.response.trim() }
          }
          if (data?.error) {
            lastErrorMsg = data.error
          }
          if (data?.retryable === true || isRetryableClientError(lastErrorMsg, res.status)) {
            retryableFailure = true
          }
        } else if (!res.ok) {
          lastErrorMsg = `HTTP ${res.status}`
          if (isRetryableClientError(lastErrorMsg, res.status)) {
            retryableFailure = true
          }
        }
      } catch (err) {
        clearTimeout(timeoutId)
        if (err instanceof Error && err.message) {
          lastErrorMsg = err.message
        }
        retryableFailure = true
      }
    }

    if (!retryableFailure) break
  }

  throw new Error(formatClientAiErrorMessage(lastErrorMsg))
}

export async function transcribeVoiceAudio(payload: {
  audioBase64: string
  mimeType: string
  language: string
}): Promise<string> {
  const urls = getCandidateApiUrls('/api/ai/transcribe')

  for (const url of urls) {
    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), 14000)

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify(payload),
      })
      clearTimeout(timeoutId)

      const contentType = res.headers.get('content-type') || ''
      if (res.ok && contentType.includes('application/json')) {
        const data = (await res.json()) as { text?: string }
        if (data && typeof data.text === 'string' && data.text.trim()) {
          return data.text.trim()
        }
      }
    } catch {
      clearTimeout(timeoutId)
    }
  }

  return ''
}

export async function normalizeSpokenVoiceText(payload: {
  rawTranscript: string
  language: string
}): Promise<string> {
  const clean = payload.rawTranscript.trim()
  if (!clean) return ''

  const urls = getCandidateApiUrls('/api/ai/transcribe')

  for (const url of urls) {
    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), 7000)

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          rawTranscript: clean,
          language: payload.language,
        }),
      })
      clearTimeout(timeoutId)

      const contentType = res.headers.get('content-type') || ''
      if (res.ok && contentType.includes('application/json')) {
        const data = (await res.json()) as { text?: string }
        if (data && typeof data.text === 'string' && data.text.trim()) {
          return data.text.trim()
        }
      }
    } catch {
      clearTimeout(timeoutId)
    }
  }

  return clean
}

const clientTtsAudioCache = new Map<
  string,
  {
    audioBase64: string
    mimeType: string
    voiceUsed?: string
    source?: 'memory' | 'bundled' | 'offline-db' | 'network'
  }
>()

const inFlightTtsRequests = new Map<
  string,
  Promise<{
    audioBase64: string
    mimeType: string
    voiceUsed?: string
    source?: 'memory' | 'bundled' | 'offline-db' | 'network'
  } | null>
>()

export interface OrbitTtsPayload {
  text: string
  language?: 'ml' | 'en' | 'ar'
  voiceGender?: 'male' | 'female'
  voiceName?: string
  /** Optional stable clip identifier (e.g. 'guide:st-profile') for offline caching & bundled MP3 lookup */
  clipId?: string
  /** Optional static pre-bundled audio URL (e.g. '/audio/orbit/guide/st-profile.mp3') */
  staticUrl?: string
  /** If true, ONLY check local memory / bundled MP3 / IndexedDB without hitting network */
  offlineOnly?: boolean
  /** If true, check local caches + shared Firebase RTDB cache, but do not invoke live Gemini TTS generation */
  skipServerGeneration?: boolean
}

export interface OrbitTtsResult {
  audioBase64: string
  mimeType: string
  voiceUsed?: string
  source?: 'memory' | 'bundled' | 'offline-db' | 'network'
}

let lastOrbitTtsFailureReason: 'none' | 'quota' | 'network' = 'none'

export function getLastOrbitTtsFailureReason(): 'none' | 'quota' | 'network' {
  return lastOrbitTtsFailureReason
}

async function fetchOrbitClipFromSharedRtdb(
  language: 'ml' | 'en' | 'ar',
  text: string,
): Promise<OrbitTtsResult | null> {
  try {
    const nodeId = getOrbitRtdbCacheNodeId(language, text)
    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), 3000)
    try {
      const res = await fetch(
        `${ORBIT_RTDB_CACHE_BASE_URL}/${encodeURIComponent(nodeId)}.json`,
        {
          cache: 'no-store',
          signal: controller.signal,
        },
      )
      clearTimeout(timeoutId)
      if (!res.ok) return null
      const data = (await res.json().catch(() => null)) as {
        audioBase64?: string
        mimeType?: string
        voiceUsed?: string
      } | null
      if (
        data?.audioBase64 &&
        data.audioBase64.length > 500 &&
        String(data.voiceUsed || '').toLowerCase() === 'orbit'
      ) {
        return {
          audioBase64: data.audioBase64,
          mimeType: data.mimeType || 'audio/wav',
          voiceUsed: 'Orbit',
          source: 'network',
        }
      }
    } catch {
      clearTimeout(timeoutId)
    }
  } catch {
    // Ignore RTDB cache fetch errors
  }
  return null
}

export async function fetchTtsSpeechAudio(
  payload: OrbitTtsPayload,
): Promise<OrbitTtsResult | null> {
  const clean = payload.text.trim()
  if (!clean) return null

  const voiceName = 'Orbit'
  const lang = payload.language ?? 'ml'
  const clipId = payload.clipId?.trim() || undefined
  const primaryKey = computeOrbitCacheKey(lang, clean, clipId)
  const textKey = computeOrbitCacheKey(lang, clean)

  // 1. Instant in-memory hit (0ms)
  const memHit =
    clientTtsAudioCache.get(primaryKey) ?? clientTtsAudioCache.get(textKey)
  if (memHit) {
    lastOrbitTtsFailureReason = 'none'
    return { ...memHit, source: 'memory' }
  }

  // 2. Instant pre-bundled static Orbit MP3 (/audio/orbit/...) (<5ms, 100% offline)
  if (payload.staticUrl) {
    const bundled = await loadBundledOrbitAudio(payload.staticUrl)
    if (bundled) {
      lastOrbitTtsFailureReason = 'none'
      clientTtsAudioCache.set(primaryKey, bundled)
      clientTtsAudioCache.set(textKey, bundled)
      void saveOrbitClipToOfflineDb({
        key: primaryKey,
        clipId,
        language: lang,
        mimeType: bundled.mimeType,
        audioBase64: bundled.audioBase64,
      })
      return bundled
    }
  }

  // 3. Permanent on-device IndexedDB offline storage (<10ms, survives restarts & airplane mode)
  const offlineDbHit = await readOrbitClipFromOfflineDb(primaryKey, textKey)
  if (offlineDbHit) {
    lastOrbitTtsFailureReason = 'none'
    clientTtsAudioCache.set(primaryKey, offlineDbHit)
    clientTtsAudioCache.set(textKey, offlineDbHit)
    return offlineDbHit
  }

  if (payload.offlineOnly) {
    return null
  }

  // If browser reports offline, fail fast without waiting for network timeouts
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    lastOrbitTtsFailureReason = 'network'
    return null
  }

  // 4. Deduplicate concurrent requests for the same clip
  const existingPromise = inFlightTtsRequests.get(primaryKey)
  if (existingPromise) {
    return existingPromise
  }

  const requestPromise = (async (): Promise<OrbitTtsResult | null> => {
    lastOrbitTtsFailureReason = 'none'

    // 4a. Check shared Firebase RTDB Orbit cloud cache first (0 Gemini quota, fast across all phones)
    const rtdbHit = await fetchOrbitClipFromSharedRtdb(lang, clean)
    if (rtdbHit) {
      clientTtsAudioCache.set(primaryKey, rtdbHit)
      clientTtsAudioCache.set(textKey, rtdbHit)
      void saveOrbitClipToOfflineDb({
        key: primaryKey,
        clipId,
        language: lang,
        mimeType: rtdbHit.mimeType,
        audioBase64: rtdbHit.audioBase64,
      })
      if (textKey !== primaryKey) {
        void saveOrbitClipToOfflineDb({
          key: textKey,
          clipId,
          language: lang,
          mimeType: rtdbHit.mimeType,
          audioBase64: rtdbHit.audioBase64,
        })
      }
      return rtdbHit
    }

    if (payload.skipServerGeneration) {
      return null
    }

    const urls = getCandidateApiUrls('/api/ai/tts')

    // Strictly require authentic Orbit male voice — NEVER return fallback-raw or female TTS
    let sawHardQuota = false
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt > 0) {
        await sleepWithAbort(900)
      }

      let hitHardQuota = false

      for (const url of urls) {
        const controller = new AbortController()
        const timeoutId = setTimeout(() => controller.abort(), 28000)

        try {
          const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({
              text: clean,
              language: lang,
              voiceName,
            }),
          })
          clearTimeout(timeoutId)

          const contentType = res.headers.get('content-type') || ''
          if (res.ok && contentType.includes('application/json')) {
            const data = (await res.json()) as {
              audioBase64?: string
              mimeType?: string
              voiceUsed?: string
            }
            const resolvedVoice = (data?.voiceUsed || '').trim()
            if (
              data?.audioBase64 &&
              resolvedVoice &&
              resolvedVoice.toLowerCase() === 'orbit'
            ) {
              const result: OrbitTtsResult = {
                audioBase64: data.audioBase64,
                mimeType: data.mimeType || 'audio/wav',
                voiceUsed: 'Orbit',
                source: 'network',
              }
              lastOrbitTtsFailureReason = 'none'
              clientTtsAudioCache.set(primaryKey, result)
              clientTtsAudioCache.set(textKey, result)
              // Save permanently to IndexedDB so future replays are 100% instant & offline!
              void saveOrbitClipToOfflineDb({
                key: primaryKey,
                clipId,
                language: lang,
                mimeType: result.mimeType,
                audioBase64: result.audioBase64,
              })
              if (textKey !== primaryKey) {
                void saveOrbitClipToOfflineDb({
                  key: textKey,
                  clipId,
                  language: lang,
                  mimeType: result.mimeType,
                  audioBase64: result.audioBase64,
                })
              }
              return result
            }
          } else if (contentType.includes('application/json')) {
            const errBody = (await res.json().catch(() => null)) as {
              quotaExceeded?: boolean
              detail?: string
            } | null
            if (
              res.status === 429 ||
              errBody?.quotaExceeded ||
              /429|quota|RESOURCE_EXHAUSTED/i.test(String(errBody?.detail || ''))
            ) {
              hitHardQuota = true
              sawHardQuota = true
            }
          }
        } catch {
          clearTimeout(timeoutId)
        }
      }

      // Do not waste 30+ seconds retrying if Gemini API returned hard quota exhaustion
      if (hitHardQuota) {
        break
      }
    }

    lastOrbitTtsFailureReason = sawHardQuota ? 'quota' : 'network'
    return null
  })()

  inFlightTtsRequests.set(primaryKey, requestPromise)
  try {
    return await requestPromise
  } finally {
    inFlightTtsRequests.delete(primaryKey)
  }
}

/**
 * Sequentially downloads and permanently saves a list of Orbit voice clips to IndexedDB
 * for instant offline playback (paced gently to avoid rate-limit spikes).
 */
export async function downloadOrbitOfflineVoicePack(
  items: {
    clipId: string
    text: string
    language: 'ml' | 'en' | 'ar'
    staticUrl?: string
  }[],
  options?: {
    onProgress?: (completed: number, total: number, savedClipId?: string) => void
    shouldCancel?: () => boolean
  },
): Promise<{ saved: number; total: number; failed: number }> {
  let saved = 0
  let failed = 0
  const total = items.length

  for (let i = 0; i < items.length; i += 1) {
    if (options?.shouldCancel?.()) break
    const item = items[i]
    const existing = await fetchTtsSpeechAudio({
      text: item.text,
      language: item.language,
      voiceName: 'Orbit',
      clipId: item.clipId,
      staticUrl: item.staticUrl,
      offlineOnly: true,
    })

    if (existing) {
      saved += 1
      options?.onProgress?.(saved, total, item.clipId)
      continue
    }

    const fetched = await fetchTtsSpeechAudio({
      text: item.text,
      language: item.language,
      voiceName: 'Orbit',
      clipId: item.clipId,
      staticUrl: item.staticUrl,
    })

    if (fetched) {
      saved += 1
      options?.onProgress?.(saved, total, item.clipId)
      // Polite spacing between live Gemini TTS requests
      if (i + 1 < items.length) {
        await sleepWithAbort(650)
      }
    } else {
      failed += 1
      // If network/quota failed, stop hammering the API
      break
    }
  }

  return { saved, total, failed }
}


