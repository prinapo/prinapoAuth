import { describe, expect, it } from 'vitest'
import { createChallengeStore } from '../src/challenges.js'
import {
  allowedOrigins,
  normalizeEmail,
  parseTtlMs,
  refreshCookieConfig,
  refreshCookieHeader,
  requestOrigin,
  rpIdFor,
} from '../src/config.js'

describe('challenge store', () => {
  it('emette challenge firmate e le consuma una sola volta', () => {
    const store = createChallengeStore({ secret: 's3cret', now: () => 1_000 })
    const token = store.issue({ ch: 'abc', t: 'auth', o: 'https://app.example.org' })
    expect(token.split('.')).toHaveLength(2)
    const first = store.consume(token)
    expect(first).toMatchObject({ ch: 'abc', t: 'auth', o: 'https://app.example.org' })
    expect(first.jti).toBeTruthy()
    expect(() => store.consume(token)).toThrow(/già utilizzata|non valida/)
    expect(store.size()).toBe(1)
  })

  it('rifiuta token manomessi, scaduti o firmati con un altro segreto', () => {
    let current = 1_000
    const store = createChallengeStore({ secret: 's3cret', ttlMs: 100, now: () => current })
    const token = store.issue({ ch: 'abc' })
    const tampered = `${token.slice(0, -1)}${token.endsWith('a') ? 'b' : 'a'}`
    expect(() => store.consume(tampered)).toThrow(/non valida/)
    const other = createChallengeStore({ secret: 'altro', now: () => current })
    expect(() => other.consume(token)).toThrow(/non valida/)
    current = 2_000
    expect(() => store.consume(token)).toThrow(/scaduta/)
  })

  it('ogni challenge ha un jti distinto anche a parità di payload', () => {
    const store = createChallengeStore({ secret: 's3cret' })
    const a = store.issue({ ch: 'x' })
    const b = store.issue({ ch: 'x' })
    expect(a).not.toBe(b)
  })
})

describe('config', () => {
  it('normalizza email, origini, RP ID e TTL', () => {
    expect(normalizeEmail('  Mario@Example.ORG ')).toBe('mario@example.org')
    expect(allowedOrigins({ CORS_ORIGIN: 'https://app.example.org/, http://localhost:9000' })).toEqual([
      'https://app.example.org',
      'http://localhost:9000',
    ])
    expect(rpIdFor('https://app.example.org')).toBe('app.example.org')
    expect(parseTtlMs('30d')).toBe(30 * 86_400_000)
    expect(parseTtlMs('15m')).toBe(15 * 60_000)
    expect(parseTtlMs('3600')).toBe(3_600_000)
    expect(parseTtlMs('non-valido', 42)).toBe(42)
  })

  it('requestOrigin accetta solo origini in allowlist', () => {
    const req = { get: name => (name === 'origin' ? 'https://app.example.org' : '') }
    expect(requestOrigin(req, { CORS_ORIGIN: 'https://app.example.org' })).toBe('https://app.example.org')
    expect(() => requestOrigin(req, { CORS_ORIGIN: 'https://altro.example.org' })).toThrow(/Origine non autorizzata/)
    expect(() => requestOrigin({ get: () => '' }, {})).toThrow(/Origine non autorizzata/)
  })

  it('cookie di refresh: httpOnly, SameSite, Secure, Max-Age e nome Directus', () => {
    const header = refreshCookieHeader({
      name: 'directus_refresh_token',
      token: 'tok',
      maxAgeSeconds: 3600,
      secure: true,
      sameSite: 'lax',
      domain: 'app.example.org',
    })
    expect(header).toContain('directus_refresh_token=tok')
    expect(header).toContain('HttpOnly')
    expect(header).toContain('SameSite=Lax')
    expect(header).toContain('Secure')
    expect(header).toContain('Max-Age=3600')
    expect(header).toContain('Domain=app.example.org')
    expect(header).toContain('Path=/')
    expect(refreshCookieHeader({ name: 'n', token: 't', maxAgeSeconds: 1, secure: false, sameSite: 'none' })).toContain(
      'SameSite=None',
    )
  })

  it('refreshCookieConfig rispetta env e fallback su HTTPS', () => {
    expect(
      refreshCookieConfig({ REFRESH_TOKEN_COOKIE_SECURE: 'true', REFRESH_TOKEN_COOKIE_SAME_SITE: 'strict' }),
    ).toMatchObject({
      name: 'directus_refresh_token',
      secure: true,
      sameSite: 'strict',
    })
    const req = { secure: false, get: name => (name === 'x-forwarded-proto' ? 'https' : '') }
    expect(refreshCookieConfig({}, req).secure).toBe(true)
  })
})
