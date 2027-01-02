import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthError, isTokenExpiring } from '@prinapo/auth-core'
import { createDirectusAdapter, type DirectusAdapterOptions } from '../src/adapter'
import { createMemoryMarker, type SessionMarker, type StorageLike } from '../src/marker'

vi.mock('@simplewebauthn/browser', () => ({
  startAuthentication: vi.fn(async () => ({ id: 'cred-1', rawId: 'cred-1', response: {}, type: 'public-key' })),
  startRegistration: vi.fn(async () => ({ id: 'cred-2', rawId: 'cred-2', response: {}, type: 'public-key' })),
}))

function memoryStorage(initial: Record<string, string> = {}): StorageLike {
  const data = new Map<string, string>(Object.entries(initial))
  return {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: key => void data.delete(key),
  }
}

function jwt(expSeconds: number): string {
  const enc = (value: unknown) =>
    btoa(JSON.stringify(value)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
  return `${enc({ alg: 'HS256' })}.${enc({ exp: expSeconds })}.sig`
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })
}

type Route = (url: string, init: RequestInit) => Response | Promise<Response>

function mockFetch(handler: Route) {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    return handler(url, init ?? {})
  }) as unknown as typeof fetch
}

const user = {
  id: 'u1',
  email: 'mario@example.org',
  first_name: 'Mario',
  last_name: 'Rossi',
  role: { id: 'r1', name: 'Manager' },
}

function makeAdapter(overrides: Partial<DirectusAdapterOptions> = {}) {
  const storage = overrides.storage ?? memoryStorage()
  const marker: SessionMarker = overrides.sessionMarker ?? createMemoryMarker()
  const calls: Array<{ url: string; init: RequestInit }> = []
  const fetchImpl = mockFetch(async (url, init) => {
    calls.push({ url, init })
    return json({ data: user })
  })
  const adapter = createDirectusAdapter({
    apiUrl: 'https://api.example.org',
    fetch: fetchImpl,
    storage,
    sessionMarker: marker,
    locks: null,
    ...overrides,
  })
  return { adapter, storage, marker, calls, fetchImpl }
}

describe('Directus adapter', () => {
  let stored: StorageLike

  beforeEach(() => {
    stored = memoryStorage()
  })

  it('login cookie mode: salva solo access token, mai il refresh token', async () => {
    const calls: Array<{ url: string; body: Record<string, unknown> }> = []
    const { adapter, storage, marker } = makeAdapter({
      storage: stored,
      fetch: mockFetch(async (url, init) => {
        calls.push({ url, body: init.body ? JSON.parse(String(init.body)) : {} })
        if (url.endsWith('/auth/login')) {
          expect(init.credentials).toBe('include')
          return json({ data: { access_token: 'access-1' } })
        }
        if (url.includes('/users/me')) return json({ data: user })
        return json({}, 404)
      }),
    })
    const result = await adapter.loginWithPassword({ email: 'mario@example.org', password: 'segreta' })
    expect(result.status).toBe('authenticated')
    if (result.status === 'authenticated') {
      expect(result.session.user).toMatchObject({ id: 'u1', displayName: 'Mario Rossi', role: 'Manager' })
    }
    expect(storage.getItem('prinapo_access_token')).toBe('access-1')
    expect(marker.has()).toBe(true)
    expect(calls[0]).toMatchObject({
      url: 'https://api.example.org/auth/login',
      body: { email: 'mario@example.org', password: 'segreta', mode: 'cookie' },
    })
    expect('refresh_token' in (calls[0]?.body ?? {})).toBe(false)
  })

  it('login con TOTP: prima richiesta senza codice, seconda con otp', async () => {
    const calls: Array<{ url: string; body: Record<string, unknown> }> = []
    const adapter = createDirectusAdapter({
      apiUrl: 'https://api.example.org',
      storage: stored,
      sessionMarker: createMemoryMarker(),
      locks: null,
      fetch: mockFetch(async (url, init) => {
        const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {}
        calls.push({ url, body })
        if (url.endsWith('/auth/login')) {
          if (!body.otp) {
            return json({ errors: [{ message: 'Invalid user OTP.', extensions: { code: 'INVALID_OTP' } }] }, 401)
          }
          return json({ data: { access_token: 'access-otp' } })
        }
        if (url.includes('/users/me')) return json({ data: user })
        return json({}, 404)
      }),
    })
    const first = await adapter.loginWithPassword({ email: 'mario@example.org', password: 'segreta' })
    expect(first).toMatchObject({ status: 'totp_required', identity: 'mario@example.org' })
    const second = await adapter.submitTotp({ code: '123456' })
    expect(second.status).toBe('authenticated')
    expect(calls[1]?.body).toMatchObject({
      email: 'mario@example.org',
      password: 'segreta',
      otp: '123456',
      mode: 'cookie',
    })
    await expect(adapter.submitTotp({ code: '000000' })).rejects.toMatchObject({ code: 'TOTP_INVALID' })
  })

  it('cancelPendingAuth annulla il login TOTP in sospeso', async () => {
    const adapter = createDirectusAdapter({
      apiUrl: 'https://api.example.org',
      storage: stored,
      sessionMarker: createMemoryMarker(),
      fetch: mockFetch(async () =>
        json({ errors: [{ message: 'Invalid user OTP.', extensions: { code: 'INVALID_OTP' } }] }, 401),
      ),
    })
    const first = await adapter.loginWithPassword({ email: 'mario@example.org', password: 'segreta' })
    expect(first).toMatchObject({ status: 'totp_required', identity: 'mario@example.org' })
    adapter.cancelPendingAuth?.()
    await expect(adapter.submitTotp({ code: '123456' })).rejects.toMatchObject({ code: 'TOTP_INVALID' })
  })

  it('mappa credenziali errate e codice TOTP errato', async () => {
    const adapter = createDirectusAdapter({
      apiUrl: 'https://api.example.org',
      storage: stored,
      sessionMarker: createMemoryMarker(),
      fetch: mockFetch(async (url, init) => {
        const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {}
        if (url.endsWith('/auth/login') && body.otp) {
          return json({ errors: [{ message: 'Invalid user OTP.', extensions: { code: 'INVALID_OTP' } }] }, 401)
        }
        return json({ errors: [{ message: 'Invalid credentials.', extensions: { code: 'INVALID_CREDENTIALS' } }] }, 401)
      }),
    })
    await expect(adapter.loginWithPassword({ email: 'x@example.org', password: 'no' })).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
    })
  })

  it('refresh single-flight, lock tra schede e nuovo token salvato', async () => {
    const oldToken = jwt(Math.floor(Date.now() / 1000) + 30)
    const newToken = jwt(Math.floor(Date.now() / 1000) + 3600)
    stored.setItem('prinapo_access_token', oldToken)
    const refreshCalls: string[] = []
    const requestLock = vi.fn(async (_name: string, callback: () => Promise<unknown>) => callback())
    const adapter = createDirectusAdapter({
      apiUrl: 'https://api.example.org',
      storage: stored,
      sessionMarker: createMemoryMarker(),
      locks: {
        request: requestLock as unknown as <T>(name: string, callback: () => Promise<T>) => Promise<T>,
      },
      fetch: mockFetch(async (url, init) => {
        if (url.endsWith('/auth/refresh')) {
          refreshCalls.push(String(init.body))
          return json({ data: { access_token: newToken } })
        }
        return json({}, 404)
      }),
    })
    const [a, b] = await Promise.all([
      adapter.refreshAccessToken({ failedToken: oldToken }),
      adapter.refreshAccessToken({ failedToken: oldToken }),
    ])
    expect(a).toBe(newToken)
    expect(b).toBe(newToken)
    expect(refreshCalls).toHaveLength(1)
    expect(JSON.parse(refreshCalls[0] ?? '{}')).toEqual({ mode: 'cookie' })
    expect(requestLock).toHaveBeenCalledWith('prinapo-auth-refresh', expect.any(Function))
    expect(stored.getItem('prinapo_access_token')).toBe(newToken)
    expect(isTokenExpiring(newToken, 60_000)).toBe(false)
  })

  it('un errore di rete sul refresh è transitorio: non azzera il token', async () => {
    const token = jwt(Math.floor(Date.now() / 1000) + 10)
    stored.setItem('prinapo_access_token', token)
    const adapter = createDirectusAdapter({
      apiUrl: 'https://api.example.org',
      storage: stored,
      sessionMarker: createMemoryMarker(),
      locks: null,
      fetch: mockFetch(async () => {
        throw new TypeError('fetch failed')
      }),
    })
    await expect(adapter.refreshAccessToken({ force: true })).rejects.toMatchObject({ code: 'NETWORK' })
    expect(stored.getItem('prinapo_access_token')).toBe(token)
    await expect(adapter.handleUnauthorized()).rejects.toMatchObject({ code: 'NETWORK' })
    expect(stored.getItem('prinapo_access_token')).toBe(token)
  })

  it('refresh definitivo su 401: handleUnauthorized pulisce la sessione e notifica', async () => {
    stored.setItem('prinapo_access_token', 'vecchio')
    const marker = createMemoryMarker()
    marker.mark()
    const listener = vi.fn()
    const adapter = createDirectusAdapter({
      apiUrl: 'https://api.example.org',
      storage: stored,
      sessionMarker: marker,
      locks: null,
      fetch: mockFetch(async () =>
        json({ errors: [{ message: 'Expired', extensions: { code: 'INVALID_TOKEN' } }] }, 401),
      ),
    })
    adapter.onAuthStateChange?.(listener)
    await expect(adapter.handleUnauthorized()).resolves.toBeNull()
    expect(stored.getItem('prinapo_access_token')).toBeNull()
    expect(marker.has()).toBe(false)
    expect(listener).toHaveBeenCalledWith(null)
  })

  it('ripristina dal cookie solo con marker presente', async () => {
    const marker = createMemoryMarker()
    const calls: string[] = []
    const adapter = createDirectusAdapter({
      apiUrl: 'https://api.example.org',
      storage: stored,
      sessionMarker: marker,
      locks: null,
      fetch: mockFetch(async url => {
        calls.push(url)
        if (url.endsWith('/auth/refresh')) return json({ data: { access_token: 'nuovo' } })
        if (url.includes('/users/me')) return json({ data: user })
        return json({}, 404)
      }),
    })
    expect(await adapter.getSession()).toBeNull()
    expect(calls).toHaveLength(0)
    marker.mark()
    const session = await adapter.getSession()
    expect(session?.user?.id).toBe('u1')
    expect(calls[0]).toContain('/auth/refresh')
  })

  it('logout azzera lo stato locale anche se la rete fallisce', async () => {
    stored.setItem('prinapo_access_token', 'token')
    const marker = createMemoryMarker()
    marker.mark()
    const adapter = createDirectusAdapter({
      apiUrl: 'https://api.example.org',
      storage: stored,
      sessionMarker: marker,
      locks: null,
      fetch: mockFetch(async () => {
        throw new TypeError('offline')
      }),
    })
    await adapter.logout()
    expect(stored.getItem('prinapo_access_token')).toBeNull()
    expect(marker.has()).toBe(false)
  })

  it('reset password: richiesta uniforme e token non valido normalizzato', async () => {
    const adapter = createDirectusAdapter({
      apiUrl: 'https://api.example.org',
      storage: stored,
      sessionMarker: createMemoryMarker(),
      fetch: mockFetch(async url => {
        if (url.endsWith('/auth/password/request')) return json({ errors: [{ message: 'not found' }] }, 404)
        return json({ errors: [{ message: 'Invalid token' }] }, 400)
      }),
    })
    await expect(adapter.requestPasswordReset('x@example.org', 'https://app/reset')).resolves.toBeUndefined()
    await expect(adapter.resetPassword({ token: 'bad', password: 'nuova' })).rejects.toMatchObject({
      code: 'INVALID_TOKEN',
    })
  })

  it('passkey disabilitate: capacità false e chiamata rifiutata', async () => {
    const { adapter } = makeAdapter({ storage: stored })
    expect(adapter.capabilities()).toMatchObject({ passkeyLogin: false, passkeyRegistration: false })
    await expect(adapter.loginWithPasskey()).rejects.toMatchObject({ code: 'UNSUPPORTED' })
  })

  it('passkey discoverable: login senza email, poi refresh cookie e sessione', async () => {
    const calls: Array<{ url: string; body: Record<string, unknown> }> = []
    const adapter = createDirectusAdapter({
      apiUrl: 'https://api.example.org',
      storage: stored,
      sessionMarker: createMemoryMarker(),
      locks: null,
      webauthn: { enabled: true },
      fetch: mockFetch(async (url, init) => {
        const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {}
        calls.push({ url, body })
        if (url.includes('/prinapo-auth-webauthn/webauthn/login/options')) {
          return json({ options: { challenge: 'abc' }, challengeToken: 'signed.challenge' })
        }
        if (url.includes('/prinapo-auth-webauthn/webauthn/login/verify')) return json({ ok: true })
        if (url.endsWith('/auth/refresh')) return json({ data: { access_token: 'post-passkey' } })
        if (url.includes('/users/me')) return json({ data: user })
        return json({}, 404)
      }),
    })
    expect(adapter.capabilities()).toMatchObject({
      passkeyLogin: true,
      passkeyRegistration: true,
      discoverablePasskey: true,
    })
    const result = await adapter.loginWithPasskey()
    expect(result.status).toBe('authenticated')
    expect(calls[0]?.url).toContain('/prinapo-auth-webauthn/webauthn/login/options')
    expect(calls[0]?.body).toEqual({})
    expect(calls.find(call => call.url.includes('/login/verify'))?.body).toMatchObject({
      challengeToken: 'signed.challenge',
    })
    expect(stored.getItem('prinapo_access_token')).toBe('post-passkey')
  })

  it("passkey: registrazione, elenco e rimozione usano le risposte raw dell'estensione", async () => {
    stored.setItem('prinapo_access_token', 'token')
    const calls: Array<{ url: string; method: string; body: unknown }> = []
    const adapter = createDirectusAdapter({
      apiUrl: 'https://api.example.org',
      storage: stored,
      sessionMarker: createMemoryMarker(),
      locks: null,
      webauthn: { enabled: true, basePath: '/custom-auth' },
      fetch: mockFetch(async (url, init) => {
        const body = init.body ? JSON.parse(String(init.body)) : undefined
        calls.push({ url, method: init.method ?? 'GET', body })
        if (url.endsWith('/custom-auth/webauthn/register/options')) {
          return json({ options: { challenge: 'reg' }, challengeToken: 'signed.reg' })
        }
        if (url.endsWith('/custom-auth/webauthn/register/verify')) {
          return json({ credential: { id: 'cred-2', label: 'Portatile', createdAt: '2026-01-01T00:00:00.000Z' } })
        }
        if (url.endsWith('/custom-auth/webauthn/credentials')) {
          return json({ credentials: [{ id: 'cred-2', label: 'Portatile' }] })
        }
        return json({})
      }),
    })
    const created = await adapter.registerPasskey?.({ label: 'Portatile' })
    expect(created).toMatchObject({ id: 'cred-2', label: 'Portatile' })
    const list = await adapter.listPasskeys?.()
    expect(list).toEqual([{ id: 'cred-2', label: 'Portatile', createdAt: null, lastUsedAt: null }])
    await adapter.removePasskey?.('cred-2')
    expect(calls.at(-1)).toMatchObject({ method: 'DELETE' })
    expect(calls.at(-1)?.url).toContain('/custom-auth/webauthn/credentials/cred-2')
  })

  it('normalizza errori di rete del login', async () => {
    const adapter = createDirectusAdapter({
      apiUrl: 'https://api.example.org',
      storage: stored,
      sessionMarker: createMemoryMarker(),
      fetch: mockFetch(async () => {
        throw new TypeError('fetch failed')
      }),
    })
    await expect(adapter.loginWithPassword({ email: 'a@b.it', password: 'x' })).rejects.toBeInstanceOf(AuthError)
    await expect(adapter.loginWithPassword({ email: 'a@b.it', password: 'x' })).rejects.toMatchObject({
      code: 'NETWORK',
    })
  })
})
