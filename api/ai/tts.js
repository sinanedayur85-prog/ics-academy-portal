import {
  applyCampusCors,
  checkRateLimit,
  getGeminiApiKeys,
  getOrbitCachedAudioFromRtdb,
  getTtsAiClient,
  markGeminiKeyInvalid,
  saveOrbitCachedAudioToRtdb,
  wrapPcm24kToWavBuffer,
} from '../_shared-runtime.js'

const ORBIT_TTS_MODELS = ['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts']

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function synthesizeWithGeminiSdk(apiKey, modelName, language, text) {
  const ttsAi = getTtsAiClient(apiKey)
  const style =
    language === 'ar'
      ? 'Deep, warm, clear adult male Arabic announcer speaking respectfully and clearly'
      : language === 'en'
        ? 'Deep, warm, clear adult male English narrator speaking naturally'
        : 'Deep, warm, clear adult male Malayalam narrator explaining app features naturally step by step'

  const langTag = language === 'ar' ? 'ar-XA' : language === 'en' ? 'en-US' : 'ml-IN'

  // 1. Primary path: Gemini 3.8 TTS Interactions API (v1beta, unary WAV)
  try {
    if (ttsAi?.interactions && typeof ttsAi.interactions.create === 'function') {
      const interaction = await ttsAi.interactions.create({
        model: modelName,
        input: [
          {
            type: 'text',
            text,
            annotations: [
              {
                type: 'speech_metadata',
                style,
              },
            ],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [
            {
              language: langTag,
              voice: 'Orbit',
            },
          ],
        },
        store: false,
      })

      const outAudio = interaction?.output_audio
      if (outAudio?.data) {
        const rawBuf = Buffer.from(outAudio.data, 'base64')
        const rawMime = String(outAudio.mime_type || 'audio/wav')
        if (
          rawMime.toLowerCase().includes('l16') ||
          rawMime.toLowerCase().includes('pcm') ||
          rawBuf.subarray(0, 4).toString('ascii') !== 'RIFF'
        ) {
          const wavBuf = wrapPcm24kToWavBuffer(rawBuf)
          return {
            audioBase64: wavBuf.toString('base64'),
            mimeType: 'audio/wav',
            voiceUsed: 'Orbit',
          }
        }
        return {
          audioBase64: outAudio.data,
          mimeType: 'audio/wav',
          voiceUsed: 'Orbit',
        }
      }
    }
  } catch (interactionErr) {
    const errMsg = interactionErr instanceof Error ? interactionErr.message : String(interactionErr)
    if (/429|RESOURCE_EXHAUSTED|quota/i.test(errMsg)) {
      throw interactionErr
    }
    // Fall through to models.generateContent for compatibility
  }

  // 2. Secondary path: models.generateContent with Orbit prebuiltVoiceConfig
  const response = await ttsAi.models.generateContent({
    model: modelName,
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
          prebuiltVoiceConfig: { voiceName: 'Orbit' },
        },
      },
    },
  })

  const inlineData = response?.candidates?.[0]?.content?.parts?.[0]?.inlineData
  if (!inlineData?.data) {
    throw new Error('Gemini Orbit TTS returned empty audio')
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
      voiceUsed: 'Orbit',
    }
  }

  return {
    audioBase64: inlineData.data,
    mimeType: 'audio/wav',
    voiceUsed: 'Orbit',
  }
}

const memoryCache = new Map()
const ttsModelKeyCooldownUntil = new Map()

function isModelKeyCoolingDown(modelName, apiKey) {
  const until = ttsModelKeyCooldownUntil.get(`${modelName}:${apiKey}`) || 0
  return Date.now() < until
}

function markModelKeyQuotaCoolingDown(modelName, apiKey, msg) {
  const isDailyLimit = /per\s+day|daily|Free\s*Tier/i.test(msg || '')
  const ttlMs = isDailyLimit ? 15 * 60_000 : 60_000
  ttsModelKeyCooldownUntil.set(`${modelName}:${apiKey}`, Date.now() + ttlMs)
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

  const rate = checkRateLimit(req, 'ai-tts', 60, 60_000)
  if (!rate.allowed) {
    res.status(429).json({ error: 'Too many speech requests. Please wait a moment.' })
    return
  }

  try {
    const { text = '', language = 'ml' } = req.body ?? {}
    const cleanText = typeof text === 'string' ? text.trim().slice(0, 1800) : ''
    if (!cleanText) {
      res.status(400).json({ error: 'Text is required for speech synthesis.' })
      return
    }

    // Strictly enforce Orbit male voice across the entire app (never fall back to female TTS)
    const selectedVoice = 'Orbit'
    const cacheKey = `orbit-only-v6:${selectedVoice}:${language}:${cleanText}`
    if (memoryCache.has(cacheKey)) {
      res.setHeader('Cache-Control', 'public, max-age=86400')
      res.setHeader('X-Orbit-Cache', 'memory')
      res.status(200).json(memoryCache.get(cacheKey))
      return
    }

    // Global shared Firebase RTDB cache: serves previously synthesized Orbit voice across all devices with 0 quota
    const rtdbCached = await getOrbitCachedAudioFromRtdb(language, cleanText)
    if (rtdbCached) {
      if (memoryCache.size > 100) {
        const firstKey = memoryCache.keys().next().value
        if (firstKey) memoryCache.delete(firstKey)
      }
      memoryCache.set(cacheKey, rtdbCached)
      res.setHeader('Cache-Control', 'public, max-age=86400')
      res.setHeader('X-Orbit-Cache', 'rtdb')
      res.status(200).json(rtdbCached)
      return
    }

    const apiKeys = getGeminiApiKeys({ excludeCoolingDown: true })
    let lastErrorMsg = 'Orbit voice service unavailable.'
    let sawQuotaError = false

    for (let pass = 0; pass < 2; pass++) {
      if (pass > 0) {
        if (sawQuotaError) break
        await sleep(650)
      }
      for (const modelName of ORBIT_TTS_MODELS) {
        for (const apiKey of apiKeys) {
          if (isModelKeyCoolingDown(modelName, apiKey)) {
            sawQuotaError = true
            lastErrorMsg = `429 Quota cooling down for ${modelName}`
            continue
          }
          try {
            const payload = await synthesizeWithGeminiSdk(
              apiKey,
              modelName,
              language,
              cleanText,
            )
            if (memoryCache.size > 100) {
              const firstKey = memoryCache.keys().next().value
              if (firstKey) memoryCache.delete(firstKey)
            }
            memoryCache.set(cacheKey, payload)
            await saveOrbitCachedAudioToRtdb(language, cleanText, payload)
            res.setHeader('Cache-Control', 'public, max-age=86400')
            res.setHeader('X-Orbit-Cache', 'gemini')
            res.status(200).json(payload)
            return
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err)
            lastErrorMsg = msg
            if (/429|RESOURCE_EXHAUSTED|quota/i.test(msg)) {
              sawQuotaError = true
              markModelKeyQuotaCoolingDown(modelName, apiKey, msg)
            }
            if (/API_KEY_INVALID|API key not valid|PERMISSION_DENIED/i.test(msg)) {
              markGeminiKeyInvalid(apiKey)
            }
            continue
          }
        }
      }
    }

    // Never fall back to Google Translate female TTS — return 503 so client handles Orbit cleanly
    res.status(503).json({
      error: 'Orbit voice is temporarily busy. Please try again in a moment.',
      quotaExceeded: sawQuotaError,
      detail: lastErrorMsg.slice(0, 140),
    })
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'TTS failed',
    })
  }
}
