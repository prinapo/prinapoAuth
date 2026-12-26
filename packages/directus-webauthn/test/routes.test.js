import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@simplewebauthn/server', () => ({
  generateAuthenticationOptions: vi.fn(async options => ({
    challenge: 'challenge-auth',
    allowCredentials: options.allowCredentials,
    rpId: options.rpID,
  })),
  generateRegistrationOptions: vi.fn(async options => ({
    challenge: 'challenge-reg',
    rp: { id: options.rpID, name: options.rpName },
    user: { id: 'dXNlcg', name: options.userName },
    excludeCredentials: options.excludeCredentials,
    authenticatorSelection: options.authenticatorSelection,
  })),
  verifyAuthenticationResponse: vi.fn(async () => ({
    verified: true,
    authenticationInfo: { newCounter: 7 },
  })),
  verifyRegistrationResponse: vi.fn(async () => ({
    verified: true,
    registrationInfo: {
      credential: { id: 'cred-new', publicKey: new Uint8Array([1, 2, 3]), counter: 0, transports: ['internal'] },
    },
  })),
}))

import { registerWebAuthn } from '../src/index.js'

const ORIGIN = 'https://app.example.org'

function makeRouter() {
  const routes = new Map()
  for (const method of ['post', 'get', 'delete']) {
    routes[method] = (path, handler) => {
      routes[`${method} ${path}`] = handler
    }
  }
  return routes
}

function makeRes() {
  const res = {
    statusCode: 200,
    body: undefined,
    headers: {},
    status(code) {
      this.statusCode = code
      return this
    },
    json(body) {
      this.body = body
      return this
    },
    setHeader(name, value) {
      this.headers[name.toLowerCase()] = value
    },
  }
  return res
}

function makeReq({ body = {}, origin = ORIGIN, user = null, agent = 'Mozilla/5.0 (Macintosh)' } = {}) {
  return {
    body,
    accountability: user ? { user } : {},
    ip: '127.0.0.1',
    get(name) {
      const key = String(name).toLowerCase()
      if (key === 'origin') return origin
      if (key === 'user-agent') return agent
      return ''
    },
  }
}

function makeContext(users) {
  const sessions = []
  const updates = []
  const context = {
    logger: { error: vi.fn(), warn: vi.fn() },
    database(table) {
      if (table === 'directus_sessions') {
        return { insert: async row => void sessions.push(row) }
      }
      if (table === 'directus_users') {
        const state = { filter: {}, id: null }
        const builder = {
          select() {
            return builder
          },
          where(condition) {
            if (condition?.id) state.id = condition.id
            return builder
          },
          whereRaw(_sql, params) {
            const email = String(params[0]).toLowerCase()
            state.email = email
            return builder
          },
          whereNotNull() {
            return Promise.resolve(users.filter(user => user.auth_data != null))
          },
          first() {
            if (state.email) return Promise.resolve(users.find(user => user.email.toLowerCase() === state.email))
            return Promise.resolve(users.find(user => user.id === state.id))
          },
          update(patch) {
            const user = users.find(item => item.id === state.id)
            if (user) Object.assign(user, patch)
            updates.push({ id: state.id, patch })
            return Promise.resolve(1)
          },
        }
        return builder
      }
      throw new Error(`tabella inattesa: ${table}`)
    },
  }
  return { context, sessions, updates }
}

const baseUser = () => ({
  id: '11111111-1111-4111-8111-111111111111',
  email: 'mario@example.org',
  first_name: 'Mario',
  last_name: 'Rossi',
  role: 'role-1',
  status: 'active',
  auth_data: {
    webauthn: [{ id: 'cred-1', publicKey: 'cGtieXRlcw', counter: 0, transports: ['internal'], label: 'Mac' }],
  },
})

describe('estensioni endpoint WebAuthn', () => {
  const saved = {}

  beforeEach(() => {
    for (const key of ['SECRET', 'CORS_ORIGIN', 'REFRESH_TOKEN_TTL', 'REFRESH_TOKEN_COOKIE_SECURE']) {
      saved[key] = process.env[key]
    }
    process.env.SECRET = 'test-secret'
    process.env.CORS_ORIGIN = ORIGIN
    process.env.REFRESH_TOKEN_TTL = '3600'
    process.env.REFRESH_TOKEN_COOKIE_SECURE = 'true'
  })

  afterEach(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    vi.clearAllMocks()
  })

  it('login/options è discoverable e non consulta il database', async () => {
    const router = makeRouter()
    const users = []
    const { context } = makeContext(users)
    registerWebAuthn(router, context)
    const resA = makeRes()
    await router['post /webauthn/login/options'](makeReq({ body: {} }), resA)
    const resB = makeRes()
    await router['post /webauthn/login/options'](makeReq({ body: { email: 'chiunque@example.org' } }), resB)
    expect(resA.statusCode).toBe(200)
    expect(resB.statusCode).toBe(200)
    expect(resA.body.options.allowCredentials).toEqual([])
    expect(resB.body.options.allowCredentials).toEqual([])
    expect(Object.keys(resA.body).sort()).toEqual(['challengeToken', 'options'])
    expect(Object.keys(resB.body).sort()).toEqual(['challengeToken', 'options'])
    expect(users).toEqual([])
  })

  it('login/verify consuma la challenge, crea la sessione e imposta il cookie httpOnly senza esporre il refresh token', async () => {
    const router = makeRouter()
    const users = [baseUser()]
    const { context, sessions } = makeContext(users)
    registerWebAuthn(router, context)
    const optionsRes = makeRes()
    await router['post /webauthn/login/options'](makeReq(), optionsRes)
    const verifyReq = makeReq({
      body: { challengeToken: optionsRes.body.challengeToken, response: { id: 'cred-1' } },
    })
    const verifyRes = makeRes()
    await router['post /webauthn/login/verify'](verifyReq, verifyRes)
    expect(verifyRes.statusCode).toBe(200)
    expect(verifyRes.body).toEqual({
      verified: true,
      user: { id: users[0].id, email: 'mario@example.org', first_name: 'Mario', last_name: 'Rossi', role: 'role-1' },
    })
    expect(JSON.stringify(verifyRes.body)).not.toContain('refresh')
    expect(sessions).toHaveLength(1)
    expect(sessions[0]).toMatchObject({ user: users[0].id, origin: ORIGIN })
    expect(sessions[0].expires.getTime()).toBeGreaterThan(Date.now())
    const cookie = verifyRes.headers['set-cookie']
    expect(cookie).toContain('directus_refresh_token=')
    expect(cookie).toContain('HttpOnly')
    expect(cookie).toContain('SameSite=Lax')
    expect(cookie).toContain('Secure')
    expect(cookie).toContain('Max-Age=3600')
    expect(users[0].auth_data.webauthn[0]).toMatchObject({ counter: 7 })

    // Replay della stessa challenge: rifiutato.
    const replayRes = makeRes()
    await router['post /webauthn/login/verify'](verifyReq, replayRes)
    expect(replayRes.statusCode).toBe(400)
    expect(sessions).toHaveLength(1)
  })

  it('login/verify con credenziale sconosciuta risponde 401 generico', async () => {
    const router = makeRouter()
    const { context } = makeContext([baseUser()])
    registerWebAuthn(router, context)
    const optionsRes = makeRes()
    await router['post /webauthn/login/options'](makeReq(), optionsRes)
    const res = makeRes()
    await router['post /webauthn/login/verify'](
      makeReq({ body: { challengeToken: optionsRes.body.challengeToken, response: { id: 'altra' } } }),
      res,
    )
    expect(res.statusCode).toBe(401)
    expect(res.body.message).toBe('Verifica della passkey non riuscita.')
  })

  it('registrazione: richiede autenticazione e registra una credenziale residente', async () => {
    const router = makeRouter()
    const users = [baseUser()]
    const { context } = makeContext(users)
    registerWebAuthn(router, context)

    const unauth = makeRes()
    await router['post /webauthn/register/options'](makeReq(), unauth)
    expect(unauth.statusCode).toBe(401)

    const optsRes = makeRes()
    await router['post /webauthn/register/options'](makeReq({ user: users[0].id }), optsRes)
    expect(optsRes.statusCode).toBe(200)
    expect(optsRes.body.options.authenticatorSelection).toMatchObject({
      residentKey: 'required',
      userVerification: 'required',
    })
    const verifyRes = makeRes()
    await router['post /webauthn/register/verify'](
      makeReq({
        user: users[0].id,
        body: {
          challengeToken: optsRes.body.challengeToken,
          response: { id: 'cred-new' },
          label: 'Portatile',
        },
      }),
      verifyRes,
    )
    expect(verifyRes.statusCode).toBe(201)
    expect(verifyRes.body.credential).toMatchObject({ id: 'cred-new', label: 'Portatile' })
    expect(users[0].auth_data.webauthn.map(item => item.id)).toEqual(['cred-1', 'cred-new'])
    expect(users[0].auth_data.webauthn[1].publicKey).toBe('AQID')
    expect(JSON.stringify(verifyRes.body)).not.toContain('AQID')
  })

  it('origine non autorizzata: 403', async () => {
    const router = makeRouter()
    const { context } = makeContext([])
    registerWebAuthn(router, context)
    const res = makeRes()
    await router['post /webauthn/login/options'](makeReq({ origin: 'https://evil.example' }), res)
    expect(res.statusCode).toBe(403)
  })
})
