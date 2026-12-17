import type { GoogleGenAI } from '@google/genai'

export interface PortalSessionClaims {
  sub: string
  role: 'student' | 'class-leader' | 'usthad' | 'principal' | 'institution'
  name: string
  iat: number
  exp: number
}

export interface RateLimitResult {
  allowed: boolean
  remaining: number
  resetAt: number
}

export function isAllowedCampusOrigin(origin: string): boolean
export function applyCampusCors(
  req: { headers?: Record<string, unknown> },
  res: { setHeader(name: string, value: string): unknown },
  options?: {
    methods?: string
    headers?: string
    permissionsPolicy?: boolean
    jsonContentType?: boolean
  },
): boolean
export function getClientIp(req: {
  headers?: Record<string, unknown>
  socket?: { remoteAddress?: string }
}): string
export function checkRateLimit(
  req: { headers?: Record<string, unknown>; socket?: { remoteAddress?: string } },
  bucketName: string,
  maxRequests?: number,
  windowMs?: number,
): RateLimitResult
export function isValidPortalActorId(raw: unknown): raw is string
export function issuePortalSessionToken(
  claims: { actorId: string; role?: string; name?: string },
  ttlSeconds?: number,
): { token: string; expiresAt: number; claims: PortalSessionClaims }
export function verifyPortalSessionToken(rawToken: unknown): PortalSessionClaims | null
export function extractBearerSession(req: {
  headers?: Record<string, unknown>
}): PortalSessionClaims | null
export function sanitizeSafeAvatarUrl(raw: unknown): string
export function isUsableGeminiApiKey(raw: unknown): raw is string
export function markGeminiKeyInvalid(apiKey: string, ttlMs?: number): void
export function isGeminiKeyCoolingDown(apiKey: string): boolean
export function getGeminiApiKeys(options?: { excludeCoolingDown?: boolean }): string[]
export function getGenAiClient(apiKey: string): GoogleGenAI
export function getTtsAiClient(apiKey: string): GoogleGenAI
export function wrapPcm24kToWavBuffer(pcmBuffer: Buffer): Buffer

export interface OrbitRtdbCachedAudio {
  audioBase64: string
  mimeType: string
  voiceUsed: 'Orbit'
}

export function computeOrbitTtsFnvHash(
  language: 'ml' | 'en' | 'ar',
  text: string,
): string
export function getOrbitRtdbCacheNodeId(
  language: 'ml' | 'en' | 'ar',
  text: string,
): string
export function getOrbitCachedAudioFromRtdb(
  language: 'ml' | 'en' | 'ar',
  text: string,
): Promise<OrbitRtdbCachedAudio | null>
export function saveOrbitCachedAudioToRtdb(
  language: 'ml' | 'en' | 'ar',
  text: string,
  payload: OrbitRtdbCachedAudio,
): Promise<boolean>

