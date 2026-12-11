/**
 * Salted PBKDF2-HMAC-SHA256 password hashing & constant-time verification
 * using the standard Web Crypto API (works identically in Browser, Android WebView, and Node 22).
 *
 * Stored format: `ics_pbkdf2_v1$<iterations>$<saltHex>$<hashHex>`
 * Plain-text passwords are NEVER written to Firestore or localStorage.
 */

export const PASSWORD_HASH_PREFIX = 'ics_pbkdf2_v1$'
const DEFAULT_PBKDF2_ITERATIONS = 100_000
const SALT_BYTES = 16
const HASH_BITS = 256

function bytesToHex(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0')
  }
  return out
}

function hexToBytes(hex: string): Uint8Array | null {
  const clean = hex.trim().toLowerCase()
  if (!clean || clean.length % 2 !== 0 || !/^[0-9a-f]+$/.test(clean)) {
    return null
  }
  const out = new Uint8Array(clean.length / 2)
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16)
  }
  return out
}

function constantTimeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length || a.length === 0) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i]
  }
  return diff === 0
}

function constantTimeEqualStrings(a: string, b: string): boolean {
  const enc = new TextEncoder()
  const bufA = enc.encode(a)
  const bufB = enc.encode(b)
  if (bufA.length !== bufB.length) return false
  return constantTimeEqualBytes(bufA, bufB)
}

async function derivePbkdf2Hex(
  plainPassword: string,
  saltBytes: Uint8Array,
  iterations: number,
): Promise<string> {
  const subtle = globalThis.crypto?.subtle
  if (!subtle) {
    throw new Error('Secure Web Crypto API is unavailable in this environment.')
  }
  const enc = new TextEncoder()
  const keyMaterial = await subtle.importKey(
    'raw',
    enc.encode(plainPassword),
    { name: 'PBKDF2' },
    false,
    ['deriveBits'],
  )
  const derivedBits = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    HASH_BITS,
  )
  return bytesToHex(new Uint8Array(derivedBits))
}

export function isHashedPassword(value?: string | null): boolean {
  const clean = String(value || '').trim()
  if (!clean.startsWith(PASSWORD_HASH_PREFIX)) return false
  const parts = clean.split('$')
  if (parts.length !== 4) return false
  const iter = Number.parseInt(parts[1], 10)
  return (
    Number.isFinite(iter) &&
    iter >= 10_000 &&
    /^[0-9a-f]{32}$/i.test(parts[2]) &&
    /^[0-9a-f]{64}$/i.test(parts[3])
  )
}

/**
 * Generates a unique random 128-bit salt and derives a PBKDF2-HMAC-SHA256 hash.
 */
export async function hashPassword(plainPassword: string): Promise<string> {
  const clean = String(plainPassword || '').trim()
  if (!clean) {
    throw new Error('Password cannot be empty.')
  }
  const salt = new Uint8Array(SALT_BYTES)
  globalThis.crypto.getRandomValues(salt)
  const derivedHex = await derivePbkdf2Hex(clean, salt, DEFAULT_PBKDF2_ITERATIONS)
  return `${PASSWORD_HASH_PREFIX}${DEFAULT_PBKDF2_ITERATIONS}$${bytesToHex(salt)}$${derivedHex}`
}

/**
 * Verifies an entered password against a stored value (either salted PBKDF2 hash
 * or legacy plain-text string for seamless automatic upgrade on login).
 */
export async function verifyPasswordHash(
  enteredPassword: string,
  storedValue: string,
): Promise<{ matched: boolean; needsRehash: boolean }> {
  const cleanEntered = String(enteredPassword || '').trim()
  const cleanStored = String(storedValue || '').trim()
  if (!cleanEntered || !cleanStored) {
    return { matched: false, needsRehash: false }
  }

  if (isHashedPassword(cleanStored)) {
    const [, iterRaw, saltHex, expectedHex] = cleanStored.split('$')
    const iterations = Number.parseInt(iterRaw, 10)
    const saltBytes = hexToBytes(saltHex)
    const expectedBytes = hexToBytes(expectedHex)
    if (!saltBytes || !expectedBytes || !Number.isFinite(iterations) || iterations < 10_000) {
      return { matched: false, needsRehash: false }
    }
    const actualHex = await derivePbkdf2Hex(cleanEntered, saltBytes, iterations)
    const actualBytes = hexToBytes(actualHex)
    const matched = Boolean(actualBytes && constantTimeEqualBytes(actualBytes, expectedBytes))
    return {
      matched,
      needsRehash: matched && iterations < DEFAULT_PBKDF2_ITERATIONS,
    }
  }

  // Legacy plain-text compatibility: verify in constant time and signal automatic hash upgrade
  const matched = constantTimeEqualStrings(cleanEntered, cleanStored)
  return { matched, needsRehash: matched }
}

/**
 * Removes any legacy plain-text `ics_own_password_*` keys from browser/WebView localStorage.
 */
export function purgeLegacyPlaintextPasswordStorage(): void {
  if (typeof window === 'undefined') return
  try {
    const toRemove: string[] = []
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i)
      if (key && key.startsWith('ics_own_password_')) {
        toRemove.push(key)
      }
    }
    for (const key of toRemove) {
      window.localStorage.removeItem(key)
    }
  } catch {
    // Ignore storage errors
  }
}
