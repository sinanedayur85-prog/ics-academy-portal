'use client'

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
  { audioBase64: string; mimeType: string; voiceUsed?: string }
>()

export async function fetchTtsSpeechAudio(payload: {
  text: string
  language?: 'ml' | 'en' | 'ar'
  voiceGender?: 'male' | 'female'
  voiceName?: string
}): Promise<{ audioBase64: string; mimeType: string; voiceUsed?: string } | null> {
  const clean = payload.text.trim()
  if (!clean) return null

  const voiceName = payload.voiceName ?? 'Orbit'
  const lang = payload.language ?? 'ml'
  const cacheKey = `orbit-v4:${voiceName}:${lang}:${clean}`
  const cached = clientTtsAudioCache.get(cacheKey)
  if (cached) return cached

  const urls = getCandidateApiUrls('/api/ai/tts')

  for (const url of urls) {
    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), 20000)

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
        if (data?.audioBase64) {
          const result = {
            audioBase64: data.audioBase64,
            mimeType: data.mimeType || 'audio/mpeg',
            voiceUsed: data.voiceUsed || voiceName,
          }
          clientTtsAudioCache.set(cacheKey, result)
          return result
        }
      }
    } catch {
      clearTimeout(timeoutId)
    }
  }

  return null
}

export interface JamiaSyllabusClientExtractResponse {
  modelUsed: string
  detectedHeader: string
  detectedSemester: 1 | 2
  months: Array<{
    monthNumber: number
    monthNameArabic: string
    monthId: string
  }>
  subjects: Array<{
    subjectName: string
    kitabName: string
    monthlyPlans: Array<{
      monthNumber: number
      monthNameArabic: string
      monthId: string
      fromChapter: string
      toChapter: string
      totalPages: number
      isRevisionOrExam: boolean
      rawText?: string
    }>
  }>
}

export async function parseJamiaSyllabusFile(payload: {
  fileBase64: string
  mimeType: string
  className: string
  semester: 1 | 2
  startYear: number
}): Promise<JamiaSyllabusClientExtractResponse> {
  const urls = getCandidateApiUrls('/api/ai/parse-jamia-syllabus')
  let lastErrorMsg = 'Unable to extract syllabus from the uploaded file. Please try again.'

  for (const url of urls) {
    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), 58000)

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify(payload),
      })
      clearTimeout(timeoutId)

      const contentType = (res.headers.get('content-type') || '').toLowerCase()
      if (res.ok && contentType.includes('application/json')) {
        const data = (await res.json()) as JamiaSyllabusClientExtractResponse
        if (data && Array.isArray(data.subjects)) {
          return data
        }
      }

      if (res.status === 413) {
        throw new Error('File is too large for upload. Please crop the photo or upload a smaller PDF.')
      }

      if (contentType.includes('application/json')) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string }
        if (errBody?.error) {
          const formatted = formatClientAiErrorMessage(errBody.error)
          lastErrorMsg = formatted.replace(
            'AI mentor is temporarily unavailable. Please tap Retry.',
            'Syllabus AI extractor is temporarily unavailable. Please tap Extract Syllabus again.',
          )
          if (
            res.status >= 400 &&
            res.status < 500 &&
            res.status !== 404 &&
            res.status !== 408 &&
            res.status !== 429
          ) {
            throw new Error(lastErrorMsg)
          }
        }
      }
    } catch (err) {
      clearTimeout(timeoutId)
      if (err instanceof Error && err.name !== 'AbortError' && !isRetryableClientError(err.message)) {
        if (urls.length === 1 || err.message === lastErrorMsg) {
          throw err
        }
      }
      const formatted = formatClientAiErrorMessage(err)
      lastErrorMsg = formatted.replace(
        'AI mentor is temporarily unavailable. Please tap Retry.',
        'Syllabus AI extractor is temporarily unavailable. Please tap Extract Syllabus again.',
      )
    }
  }

  throw new Error(lastErrorMsg)
}

