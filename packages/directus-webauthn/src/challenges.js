import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { CHALLENGE_TTL_MS, makeError } from './config.js'

/**
 * Challenge WebAuthn firmate con HMAC e MONOUSO.
 *
 * La firma da sola non basta: senza uno store lato server la stessa challenge
 * potrebbe essere riproposta entro la scadenza. Qui ogni challenge ha un `jti`
 * che viene consumato atomicamente al primo verify.
 *
 * Limite noto: lo store è in memoria del processo Directus. Con più repliche
 * servono uno store condiviso (Redis/DB) o session affinity.
 */
export function createChallengeStore({ secret, ttlMs = CHALLENGE_TTL_MS, now = () => Date.now() } = {}) {
  if (!secret) throw makeError(500, 'Configurazione WebAuthn mancante.')
  const used = new Map()

  function prune() {
    const current = now()
    for (const [jti, expiresAt] of used) {
      if (expiresAt <= current) used.delete(jti)
    }
  }

  function sign(payload) {
    const body = Buffer.from(JSON.stringify(payload)).toString('base64url')
    const signature = createHmac('sha256', secret).update(body).digest('base64url')
    return `${body}.${signature}`
  }

  function issue(payload) {
    const full = {
      ...payload,
      jti: payload.jti || randomBytes(18).toString('base64url'),
      exp: payload.exp ?? now() + ttlMs,
    }
    return sign(full)
  }

  function verifySignatureAndExpiry(token) {
    const [body, signature] = String(token || '').split('.')
    if (!body || !signature) throw makeError(400, 'Challenge WebAuthn non valida.')
    const expected = createHmac('sha256', secret).update(body).digest('base64url')
    const received = Buffer.from(signature)
    const wanted = Buffer.from(expected)
    if (received.length !== wanted.length || !timingSafeEqual(received, wanted)) {
      throw makeError(400, 'Challenge WebAuthn non valida.')
    }
    let payload
    try {
      payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'))
    } catch {
      throw makeError(400, 'Challenge WebAuthn non valida.')
    }
    if (!payload.exp || payload.exp < now()) throw makeError(400, 'Challenge WebAuthn scaduta. Riprova.')
    if (!payload.jti) throw makeError(400, 'Challenge WebAuthn non valida.')
    return payload
  }

  /** Verifica firma/scadenza e consuma il jti. La seconda chiamata fallisce sempre. */
  function consume(token) {
    const payload = verifySignatureAndExpiry(token)
    prune()
    if (used.has(payload.jti)) throw makeError(400, 'Challenge WebAuthn non valida o già utilizzata.')
    used.set(payload.jti, payload.exp)
    return payload
  }

  return {
    issue,
    consume,
    size: () => used.size,
  }
}
