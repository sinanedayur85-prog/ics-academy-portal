import {
  applyCampusCors,
  checkRateLimit,
  getGeminiApiKeys,
  getTtsAiClient,
  markGeminiKeyInvalid,
  wrapPcm24kToWavBuffer,
} from '../_shared-runtime.js'

async function synthesizeWithGeminiSdk(apiKey, voiceName, language, text) {
  const ttsAi = getTtsAiClient(apiKey)
  const style =
    language === 'ar'
      ? 'Warm, clear, confident male Arabic announcer speaking clearly'
      : language === 'en'
        ? 'Warm, clear, confident male English narrator speaking naturally'
        : 'Warm, clear, confident male Malayalam narrator explaining app features naturally step by step'

  const response = await ttsAi.models.generateContent({
    model: 'gemini-3.8-flash-lite-tts',
    contents: [
      {
        role: 'user',
        parts: [
          {
            text,
            speechMetadata: { style },
          },
        ],
      },
    ],
    config: {
      responseModalities: ['AUDIO'],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName },
        },
      },
    },
  })

  const inlineData = response?.candidates?.[0]?.content?.parts?.[0]?.inlineData
  if (!inlineData?.data) {
    throw new Error('Gemini TTS returned empty audio')
  }

  const rawMime = String(inlineData.mimeType || 'audio/wav')
  const rawBuf = Buffer.from(inlineData.data, 'base64')

  if (
    rawMime.toLowerCase().includes('l16') ||
    rawMime.toLowerCase().includes('pcm') ||
    rawBuf.subarray(0, 4).toString('ascii') !== 'RIFF'
  ) {
    const wavBuf = wrapPcm24kToWavBuffer(rawBuf)
    return {
      audioBase64: wavBuf.toString('base64'),
      mimeType: 'audio/wav',
      voiceUsed: voiceName,
    }
  }

  return {
    audioBase64: inlineData.data,
    mimeType: 'audio/wav',
    voiceUsed: voiceName,
  }
}

const memoryCache = new Map()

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

  const rate = checkRateLimit(req, 'ai-tts', 45, 60_000)
  if (!rate.allowed) {
    res.status(429).json({ error: 'Too many speech requests. Please wait a moment.' })
    return
  }

  try {
    const { text = '', language = 'ml', voiceName = 'Orbit' } = req.body ?? {}
    const cleanText = typeof text === 'string' ? text.trim().slice(0, 1800) : ''
    if (!cleanText) {
      res.status(400).json({ error: 'Text is required for speech synthesis.' })
      return
    }

    const selectedVoice =
      typeof voiceName === 'string' && voiceName.trim() ? voiceName.trim() : 'Orbit'
    const cacheKey = `orbit-v4:${selectedVoice}:${language}:${cleanText}`
    if (memoryCache.has(cacheKey)) {
      res.status(200).json(memoryCache.get(cacheKey))
      return
    }

    const apiKeys = getGeminiApiKeys({ excludeCoolingDown: true })
    for (const apiKey of apiKeys) {
      try {
        const payload = await synthesizeWithGeminiSdk(
          apiKey,
          selectedVoice,
          language,
          cleanText,
        )
        if (memoryCache.size > 60) {
          const firstKey = memoryCache.keys().next().value
          if (firstKey) memoryCache.delete(firstKey)
        }
        memoryCache.set(cacheKey, payload)
        res.status(200).json(payload)
        return
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        if (/API_KEY_INVALID|API key not valid|PERMISSION_DENIED/i.test(msg)) {
          markGeminiKeyInvalid(apiKey)
        }
        continue
      }
    }

    // Fallback: native speech synthesis
    const rawSentences = cleanText
      .split(/(?<=[.!?।])\s+|\n+/)
      .map((s) => s.trim())
      .filter(Boolean)

    const chunks = []
    for (const sentence of rawSentences) {
      if (sentence.length <= 180) {
        chunks.push(sentence)
      } else {
        const words = sentence.split(/\s+/)
        let current = ''
        for (const w of words) {
          if ((current + ' ' + w).trim().length > 180) {
            if (current) chunks.push(current.trim())
            current = w
          } else {
            current = (current + ' ' + w).trim()
          }
        }
        if (current) chunks.push(current.trim())
      }
    }

    const tl = language === 'ml' ? 'ml' : language === 'ar' ? 'ar' : 'en'
    const buffers = await Promise.all(
      chunks.map(async (chunk) => {
        const ttsUrl = `https://translate.googleapis.com/translate_tts?ie=UTF-8&tl=${tl}&client=gtx&q=${encodeURIComponent(chunk)}`
        const ttsRes = await fetch(ttsUrl, {
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          },
        })
        if (!ttsRes.ok) {
          throw new Error(`TTS upstream status ${ttsRes.status}`)
        }
        const arrBuf = await ttsRes.arrayBuffer()
        return Buffer.from(arrBuf)
      }),
    )

    if (buffers.length > 0) {
      const combined = Buffer.concat(buffers)
      const payload = {
        audioBase64: combined.toString('base64'),
        mimeType: 'audio/mpeg',
        voiceUsed: 'fallback-raw',
      }
      memoryCache.set(cacheKey, payload)
      res.status(200).json(payload)
      return
    }

    res.status(500).json({ error: 'Unable to synthesize speech audio.' })
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'TTS failed',
    })
  }
}
