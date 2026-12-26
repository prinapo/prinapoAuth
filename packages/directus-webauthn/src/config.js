/**
 * Configurazione e helper puri dell'estensione WebAuthn.
 * Nessuna dipendenza da Directus: testabili con Vitest.
 */

export const CHALLENGE_TTL_MS = 5 * 60 * 1000
export const DEFAULT_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000

export function makeError(status, message) {
  const error = new Error(message)
  error.status = status
  return error
}

export function normalizeEmail(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
}

export function allowedOrigins(env = process.env) {
  const raw = env.WEBAUTHN_ALLOWED_ORIGINS || env.CORS_ORIGIN || ''
  return raw
    .split(',')
    .map(value => value.trim().replace(/\/$/, ''))
    .filter(Boolean)
}

export function requestOrigin(req, env = process.env) {
  const origin = String(req.get('origin') || '')
    .trim()
    .replace(/\/$/, '')
  if (!origin || !allowedOrigins(env).includes(origin)) {
    throw makeError(403, 'Origine non autorizzata per WebAuthn.')
  }
  return origin
}

export function rpIdFor(origin) {
  return new URL(origin).hostname
}

export function parseTtlMs(value, fallback = DEFAULT_SESSION_TTL_MS) {
  if (value === null || value === undefined || value === '') return fallback
  const text = String(value).trim()
  if (/^\d+$/.test(text)) return Number(text) * 1000
  const match = text.match(/^(\d+)([smhd])$/i)
  if (!match) return fallback
  const multiplier = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 }[match[2].toLowerCase()]
  return Number(match[1]) * multiplier
}

export function sessionTtlMs(env = process.env) {
  return parseTtlMs(env.WEBAUTHN_SESSION_TTL || env.REFRESH_TOKEN_TTL)
}

export function challengeSecret(env = process.env) {
  const secret = env.WEBAUTHN_SECRET || env.SECRET
  if (!secret) throw makeError(500, 'Configurazione WebAuthn mancante.')
  return secret
}

/** Attributi del cookie di refresh Directus, con gli stessi nomi usati da Directus. */
export function refreshCookieHeader({ name, token, maxAgeSeconds, secure, sameSite, domain, path = '/' }) {
  const normalizedSameSite = String(sameSite || 'lax').toLowerCase()
  const sameSiteValue = normalizedSameSite === 'none' ? 'None' : normalizedSameSite === 'strict' ? 'Strict' : 'Lax'
  const parts = [
    `${name}=${token}`,
    `Path=${path}`,
    'HttpOnly',
    `SameSite=${sameSiteValue}`,
    `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`,
  ]
  if (secure) parts.push('Secure')
  if (domain) parts.push(`Domain=${domain}`)
  return parts.join('; ')
}

export function refreshCookieConfig(env = process.env, req = null) {
  const forwardedProto = req
    ? String(req.get?.('x-forwarded-proto') || '')
        .split(',')[0]
        .trim()
    : ''
  const secureEnv = env.REFRESH_TOKEN_COOKIE_SECURE
  const secure =
    typeof secureEnv === 'string' && secureEnv !== ''
      ? secureEnv.toLowerCase() === 'true'
      : req
        ? Boolean(req.secure) || forwardedProto === 'https'
        : true
  return {
    name: env.REFRESH_TOKEN_COOKIE_NAME || 'directus_refresh_token',
    secure,
    sameSite: env.REFRESH_TOKEN_COOKIE_SAME_SITE || 'lax',
    domain: env.REFRESH_TOKEN_COOKIE_DOMAIN || undefined,
  }
}
