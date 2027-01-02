import {
  AuthError,
  isAuthError,
  isTokenExpiring,
  tokenExpiresAt,
  withCrossTabLock,
  type AuthAdapter,
  type AuthCapabilities,
  type AuthLoginResult,
  type AuthSession,
  type AuthUser,
  type LockManagerLike,
  type PasskeyInfo,
} from '@prinapo/auth-core'
import { createCookieSessionMarker, type SessionMarker, type StorageLike } from './marker'

const DEFAULT_ACCESS_KEY = 'prinapo_access_token'
const DEFAULT_LOCK_NAME = 'prinapo-auth-refresh'
const TRANSIENT_COOLDOWN_MS = 5_000
const REFRESH_RETRY_DELAY_MS = 300
const DEFAULT_WEBAUTHN_BASE = '/prinapo-auth-webauthn'

export interface DirectusWebAuthnOptions {
  enabled?: boolean
  /** Path pubblico dell'estensione `prinapo-auth-webauthn` montata in Directus. */
  basePath?: string
}

export interface DirectusAdapterOptions {
  /** Base URL dell'API Directus, es. `/api` o `https://directus.example.org`. */
  apiUrl: string
  fetch?: typeof fetch
  storage?: StorageLike
  locks?: LockManagerLike | null
  sessionMarker?: SessionMarker
  accessTokenKey?: string
  refreshLeewayMs?: number
  webauthn?: DirectusWebAuthnOptions
  now?: () => number
  sleep?: (ms: number) => Promise<void>
}

export interface DirectusAuthAdapter extends AuthAdapter {
  id: 'directus'
  getAccessToken(): string | null
  refreshAccessToken(options?: { failedToken?: string | null; force?: boolean }): Promise<string>
  /** Da usare negli interceptor delle app: rinnova o segnala sessione definitivamente scaduta. */
  handleUnauthorized(): Promise<string | null>
  clearLocalSession(): void
  isAuthenticated(): boolean
  submitTotp(input: { code: string }): Promise<AuthLoginResult>
  loginWithPasskey(input?: { email?: string }): Promise<AuthLoginResult>
  listPasskeys(): Promise<PasskeyInfo[]>
  registerPasskey(input?: { label?: string }): Promise<PasskeyInfo>
  removePasskey(id: string): Promise<void>
}

interface HttpResponse {
  status: number
  ok: boolean
  data: unknown
}

interface PendingCredentials {
  email: string
  password: string
}

function defaultStorage(): StorageLike {
  try {
    if (typeof localStorage !== 'undefined') return localStorage
  } catch {
    // storage non accessibile (privacy mode)
  }
  const map = new Map<string, string>()
  return {
    getItem: key => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: key => void map.delete(key),
  }
}

function defaultFetch(): typeof fetch {
  if (typeof fetch !== 'function') {
    throw new AuthError('NETWORK', 'fetch non disponibile in questo ambiente')
  }
  return fetch.bind(globalThis)
}

function parseErrorPayload(data: unknown): { code: string | null; message: string | null } {
  if (data && typeof data === 'object') {
    const record = data as Record<string, unknown>
    const errors = record.errors
    if (Array.isArray(errors) && errors.length > 0) {
      const first = errors[0] as Record<string, unknown>
      const extensions = first.extensions as Record<string, unknown> | undefined
      return {
        code: typeof extensions?.code === 'string' ? extensions.code : null,
        message: typeof first.message === 'string' ? first.message : null,
      }
    }
    return {
      code: typeof record.code === 'string' ? record.code : null,
      message: typeof record.message === 'string' ? record.message : null,
    }
  }
  return { code: null, message: null }
}

function isDirectusUser(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && typeof (value as Record<string, unknown>).id === 'string')
}

function mapUser(raw: Record<string, unknown>): AuthUser {
  const roleRaw = raw.role
  let role: string | null = null
  if (typeof roleRaw === 'string') role = roleRaw
  else if (roleRaw && typeof roleRaw === 'object') {
    const name = (roleRaw as Record<string, unknown>).name
    if (typeof name === 'string') role = name
  }
  const first = typeof raw.first_name === 'string' ? raw.first_name : null
  const last = typeof raw.last_name === 'string' ? raw.last_name : null
  const email = typeof raw.email === 'string' ? raw.email : null
  return {
    id: String(raw.id),
    email,
    firstName: first,
    lastName: last,
    displayName: [first, last].filter(Boolean).join(' ') || email,
    role,
    raw: raw,
  }
}

function mapPasskey(raw: unknown): PasskeyInfo {
  const record = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  return {
    id: String(record.id ?? ''),
    label: typeof record.label === 'string' ? record.label : null,
    createdAt: typeof record.createdAt === 'string' ? record.createdAt : null,
    lastUsedAt: typeof record.lastUsedAt === 'string' ? record.lastUsedAt : null,
  }
}

function mapWebAuthnError(error: unknown): AuthError {
  const name = error && typeof error === 'object' ? (error as { name?: string }).name : undefined
  if (name === 'NotAllowedError' || name === 'AbortError') {
    return new AuthError('PASSKEY_CANCELLED', 'Operazione passkey annullata o non consentita', { cause: error })
  }
  if (isAuthError(error)) return error
  return new AuthError('PASSKEY_FAILED', 'Login o registrazione con passkey non riuscita', { cause: error })
}

export function createDirectusAdapter(options: DirectusAdapterOptions): DirectusAuthAdapter {
  const apiUrl = options.apiUrl.replace(/\/$/, '')
  const fetchImpl = options.fetch ?? defaultFetch()
  const storage = options.storage ?? defaultStorage()
  const locks =
    options.locks === undefined
      ? (globalThis.navigator as unknown as { locks?: LockManagerLike } | undefined)?.locks
      : options.locks
  const sessionMarker = options.sessionMarker ?? createCookieSessionMarker()
  const accessKey = options.accessTokenKey ?? DEFAULT_ACCESS_KEY
  const userKey = `${accessKey}_user`
  const refreshLeewayMs = options.refreshLeewayMs ?? 120_000
  const now = options.now ?? (() => Date.now())
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)))
  const webauthnEnabled = options.webauthn?.enabled === true
  const webauthnBase = (options.webauthn?.basePath ?? DEFAULT_WEBAUTHN_BASE).replace(/\/$/, '')

  const listeners = new Set<(session: AuthSession | null) => void>()
  let inFlightRefresh: Promise<string> | null = null
  let lastTransientFailure: AuthError | null = null
  let lastTransientAt = 0
  let pendingCredentials: PendingCredentials | null = null

  function notify(session: AuthSession | null): void {
    for (const listener of listeners) listener(session)
  }

  function url(path: string): string {
    return `${apiUrl}${path.startsWith('/') ? path : `/${path}`}`
  }

  function getAccessToken(): string | null {
    return storage.getItem(accessKey)
  }

  function readCachedUser(): AuthUser | null {
    const raw = storage.getItem(userKey)
    if (!raw) return null
    try {
      const parsed: unknown = JSON.parse(raw)
      if (isDirectusUser(parsed)) return mapUser(parsed)
    } catch {
      storage.removeItem(userKey)
    }
    return null
  }

  function writeCachedUser(user: AuthUser | null): void {
    if (!user) {
      storage.removeItem(userKey)
      return
    }
    const raw = user.raw && typeof user.raw === 'object' ? user.raw : user
    storage.setItem(userKey, JSON.stringify(raw))
  }

  function clearLocalSession(): void {
    storage.removeItem(accessKey)
    storage.removeItem(userKey)
    sessionMarker.clear()
    pendingCredentials = null
    lastTransientFailure = null
    lastTransientAt = 0
  }

  function isDefinitiveAuthFailure(error: unknown): boolean {
    if (!isAuthError(error)) return false
    if (error.status === 400 || error.status === 401) return true
    return error.code === 'SESSION_EXPIRED' || error.code === 'INVALID_TOKEN' || error.code === 'NOT_AUTHENTICATED'
  }

  async function fetchJson(
    path: string,
    init: { method?: string; body?: unknown; auth?: boolean } = {},
  ): Promise<HttpResponse> {
    const headers: Record<string, string> = { Accept: 'application/json' }
    if (init.body !== undefined) headers['Content-Type'] = 'application/json'
    if (init.auth) {
      const token = getAccessToken()
      if (token) headers.Authorization = `Bearer ${token}`
    }
    let response: Response
    try {
      response = await fetchImpl(url(path), {
        method: init.method ?? 'GET',
        credentials: 'include',
        headers,
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
      })
    } catch (error) {
      throw new AuthError('NETWORK', 'Impossibile contattare il server di autenticazione', {
        retryable: true,
        cause: error,
      })
    }
    let data: unknown = null
    const text = await response.text().catch(() => '')
    if (text) {
      try {
        data = JSON.parse(text)
      } catch {
        data = text
      }
    }
    return { status: response.status, ok: response.ok, data }
  }

  function mapHttpError(response: HttpResponse, fallbackMessage = 'Errore di autenticazione'): AuthError {
    const { code, message } = parseErrorPayload(response.data)
    const text = message ?? fallbackMessage
    if (response.status === 401) {
      if (code === 'INVALID_OTP') return new AuthError('TOTP_INVALID', text, { status: 401 })
      if (code === 'INVALID_CREDENTIALS') return new AuthError('INVALID_CREDENTIALS', text, { status: 401 })
      return new AuthError('SESSION_EXPIRED', text, { status: 401 })
    }
    if (response.status === 403) return new AuthError('FORBIDDEN', text, { status: 403 })
    if (response.status === 429) return new AuthError('RATE_LIMITED', text, { status: 429 })
    if (response.status >= 500) return new AuthError('SERVER_ERROR', text, { status: response.status, retryable: true })
    return new AuthError('UNKNOWN', text, { status: response.status })
  }

  async function publicJson(
    path: string,
    init: { method?: string; body?: unknown } = {},
  ): Promise<{ status: number; data: unknown }> {
    const response = await fetchJson(path, { ...init, auth: false })
    if (!response.ok) throw mapHttpError(response)
    return { status: response.status, data: response.data }
  }

  async function authorizedRaw(
    path: string,
    init: { method?: string; body?: unknown } = {},
    retry = true,
  ): Promise<unknown> {
    const response = await fetchJson(path, { ...init, auth: true })
    if (response.status === 401 && retry) {
      const failedToken = getAccessToken()
      try {
        await refreshAccessToken({ failedToken })
      } catch (error) {
        if (isDefinitiveAuthFailure(error)) {
          clearLocalSession()
          notify(null)
        }
        throw error
      }
      return authorizedRaw(path, init, false)
    }
    if (!response.ok) throw mapHttpError(response)
    return response.data
  }

  async function authorizedJson<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
    const data = await authorizedRaw(path, init)
    return (data as { data?: T })?.data as T
  }

  async function postRefresh(): Promise<string> {
    const response = await fetchJson('/auth/refresh', { method: 'POST', body: { mode: 'cookie' }, auth: false })
    if (!response.ok) {
      if (response.status === 400 || response.status === 401) {
        throw new AuthError('SESSION_EXPIRED', 'Sessione scaduta', { status: response.status })
      }
      throw mapHttpError(response, 'Rinnovo della sessione non riuscito')
    }
    const data = (response.data as { data?: { access_token?: unknown } } | null)?.data
    const token = typeof data?.access_token === 'string' ? data.access_token : null
    if (!token) throw new AuthError('INVALID_TOKEN', 'Refresh senza access_token')
    storage.setItem(accessKey, token)
    sessionMarker.mark()
    return token
  }

  async function refreshOnce(params: { failedToken: string | null; force: boolean; attempt: number }): Promise<string> {
    const current = getAccessToken()
    if (
      !params.force &&
      current &&
      current !== params.failedToken &&
      !isTokenExpiring(current, refreshLeewayMs, now())
    ) {
      return current
    }
    try {
      return await postRefresh()
    } catch (error) {
      // Un 401 sul refresh può essere la corsa persa con un'altra scheda che ha
      // già ruotato il cookie: un solo retry, poi il fallimento è definitivo.
      if (isAuthError(error) && error.status === 401 && params.attempt < 1) {
        await sleep(REFRESH_RETRY_DELAY_MS)
        return refreshOnce({ ...params, attempt: params.attempt + 1 })
      }
      throw error
    }
  }

  function refreshAccessToken(params: { failedToken?: string | null; force?: boolean } = {}): Promise<string> {
    if (inFlightRefresh) return inFlightRefresh
    if (!params.force && lastTransientFailure && now() - lastTransientAt < TRANSIENT_COOLDOWN_MS) {
      return Promise.reject(lastTransientFailure)
    }
    const failedToken = params.failedToken ?? null
    const force = params.force === true
    inFlightRefresh = (async () => {
      try {
        return await withCrossTabLock(locks, DEFAULT_LOCK_NAME, () => refreshOnce({ failedToken, force, attempt: 0 }))
      } catch (error) {
        const authError = isAuthError(error)
          ? error
          : new AuthError('UNKNOWN', 'Rinnovo sessione fallito', { cause: error })
        if (!isDefinitiveAuthFailure(authError)) {
          lastTransientFailure = authError
          lastTransientAt = now()
        }
        throw authError
      } finally {
        inFlightRefresh = null
      }
    })()
    return inFlightRefresh
  }

  async function fetchUser(): Promise<AuthUser> {
    const raw = await authorizedJson<Record<string, unknown>>(
      '/users/me?fields=id,email,first_name,last_name,role,role.id,role.name',
    )
    if (!isDirectusUser(raw)) throw new AuthError('INVALID_TOKEN', 'Profilo utente non valido')
    const user = mapUser(raw)
    writeCachedUser(user)
    return user
  }

  function sessionFor(user: AuthUser | null): AuthSession {
    return { user, expiresAt: tokenExpiresAt(getAccessToken()) }
  }

  async function loadSessionAfterToken(): Promise<AuthSession> {
    const token = getAccessToken()
    try {
      const user = await fetchUser()
      return { user, expiresAt: tokenExpiresAt(token) }
    } catch (error) {
      if (isDefinitiveAuthFailure(error)) {
        clearLocalSession()
        throw error
      }
      return { user: readCachedUser(), expiresAt: tokenExpiresAt(token) }
    }
  }

  async function performLogin(
    email: string,
    password: string,
    otp?: string,
  ): Promise<{ totpRequired: true } | { token: string }> {
    const body: Record<string, string> = { email, password, mode: 'cookie' }
    if (otp) body.otp = otp
    const response = await fetchJson('/auth/login', { method: 'POST', body, auth: false })
    if (!response.ok) {
      const { code, message } = parseErrorPayload(response.data)
      if (response.status === 401 && code === 'INVALID_OTP') {
        if (!otp) return { totpRequired: true }
        throw new AuthError('TOTP_INVALID', message ?? 'Codice di verifica non valido', { status: 401 })
      }
      if (response.status === 401) {
        throw new AuthError('INVALID_CREDENTIALS', message ?? 'Credenziali non valide', { status: 401 })
      }
      throw mapHttpError(response, 'Login non riuscito')
    }
    const data = (response.data as { data?: { access_token?: unknown } } | null)?.data
    const token = typeof data?.access_token === 'string' ? data.access_token : null
    if (!token) throw new AuthError('INVALID_TOKEN', 'Login senza access_token')
    storage.setItem(accessKey, token)
    sessionMarker.mark()
    return { token }
  }

  async function completeLogin(): Promise<AuthLoginResult> {
    const session = await loadSessionAfterToken()
    notify(session)
    return { status: 'authenticated', session }
  }

  function requireWebAuthn(): void {
    if (!webauthnEnabled) {
      throw new AuthError('UNSUPPORTED', 'Passkey non configurate su questo adapter Directus')
    }
  }

  const adapter: DirectusAuthAdapter = {
    id: 'directus',
    capabilities(): AuthCapabilities {
      return {
        passwordLogin: true,
        totpLogin: true,
        totpEnrollment: false,
        passkeyLogin: webauthnEnabled,
        passkeyRegistration: webauthnEnabled,
        discoverablePasskey: webauthnEnabled,
        passwordReset: true,
        changePassword: true,
        registration: false,
      }
    },
    getAccessToken,
    isAuthenticated: () => Boolean(getAccessToken()),
    refreshAccessToken,
    clearLocalSession,
    async handleUnauthorized() {
      try {
        return await refreshAccessToken({ force: true })
      } catch (error) {
        if (isDefinitiveAuthFailure(error)) {
          clearLocalSession()
          notify(null)
          return null
        }
        throw error
      }
    },
    async getSession(): Promise<AuthSession | null> {
      if (getAccessToken()) {
        try {
          const user = await fetchUser()
          return sessionFor(user)
        } catch (error) {
          if (isDefinitiveAuthFailure(error)) return null
          return sessionFor(readCachedUser())
        }
      }
      if (!sessionMarker.has()) return null
      try {
        await refreshAccessToken({ force: true })
        const user = await fetchUser()
        return sessionFor(user)
      } catch (error) {
        if (isDefinitiveAuthFailure(error)) {
          clearLocalSession()
          return null
        }
        return null
      }
    },
    async loginWithPassword({ email, password }) {
      pendingCredentials = { email, password }
      const result = await performLogin(email, password)
      if ('totpRequired' in result) return { status: 'totp_required', identity: email }
      pendingCredentials = null
      return completeLogin()
    },
    async submitTotp({ code }) {
      if (!pendingCredentials) throw new AuthError('TOTP_INVALID', 'Nessun accesso TOTP in sospeso')
      const result = await performLogin(pendingCredentials.email, pendingCredentials.password, code)
      if ('totpRequired' in result) return { status: 'totp_required', identity: pendingCredentials?.email ?? null }
      pendingCredentials = null
      return completeLogin()
    },
    async loginWithPasskey(input) {
      requireWebAuthn()
      if (!input?.email && !webauthnEnabled) throw new AuthError('UNSUPPORTED', 'Passkey non configurate')
      const opts = await publicJson(`${webauthnBase}/webauthn/login/options`, {
        method: 'POST',
        body: input?.email ? { email: input.email } : {},
      })
      const payload = opts.data as { options?: unknown; challengeToken?: string }
      if (!payload?.options || !payload.challengeToken)
        throw new AuthError('PASSKEY_FAILED', 'Opzioni passkey non valide')
      let response: unknown
      try {
        const { startAuthentication } = await import('@simplewebauthn/browser')
        response = await startAuthentication({ optionsJSON: payload.options as never })
      } catch (error) {
        throw mapWebAuthnError(error)
      }
      await publicJson(`${webauthnBase}/webauthn/login/verify`, {
        method: 'POST',
        body: { response, challengeToken: payload.challengeToken },
      })
      pendingCredentials = null
      await refreshAccessToken({ force: true })
      return completeLogin()
    },
    async requestPasswordReset(email, redirectTo) {
      const response = await fetchJson('/auth/password/request', {
        method: 'POST',
        body: { email, ...(redirectTo ? { reset_url: redirectTo } : {}) },
        auth: false,
      })
      // Risposta uniforme: non rivelare se l'email è registrata.
      if (response.status === 429) throw mapHttpError(response)
      if (response.status >= 500) throw mapHttpError(response)
    },
    async resetPassword({ token, password }) {
      if (!token) throw new AuthError('INVALID_TOKEN', 'Token di reset mancante')
      const response = await fetchJson('/auth/password/reset', {
        method: 'POST',
        body: { token, password },
        auth: false,
      })
      if (!response.ok) {
        if (response.status === 400 || response.status === 401) {
          throw new AuthError('INVALID_TOKEN', 'Token di reset non valido o scaduto', { status: response.status })
        }
        throw mapHttpError(response)
      }
    },
    async changePassword({ newPassword }) {
      await authorizedJson('/users/me', { method: 'PATCH', body: { password: newPassword } })
    },
    async logout() {
      try {
        await fetchJson('/auth/logout', { method: 'POST', body: { mode: 'cookie' }, auth: false })
      } catch {
        // La revoca server è best-effort: lo stato locale va comunque azzerato.
      } finally {
        clearLocalSession()
        notify(null)
      }
    },
    async cancelPendingAuth() {
      pendingCredentials = null
      // Nessuna sessione completa è stata emessa, ma se un cookie/token
      // parziale fosse rimasto va rimosso in locale per poter cambiare account.
      clearLocalSession()
      notify(null)
    },
    async listPasskeys() {
      requireWebAuthn()
      const data = (await authorizedRaw(`${webauthnBase}/webauthn/credentials`)) as { credentials?: unknown[] }
      return Array.isArray(data?.credentials) ? data.credentials.map(mapPasskey) : []
    },
    async registerPasskey(input) {
      requireWebAuthn()
      const opts = (await authorizedRaw(`${webauthnBase}/webauthn/register/options`, {
        method: 'POST',
      })) as { options?: unknown; challengeToken?: string }
      if (!opts?.options || !opts.challengeToken) throw new AuthError('PASSKEY_FAILED', 'Opzioni passkey non valide')
      let response: unknown
      try {
        const { startRegistration } = await import('@simplewebauthn/browser')
        response = await startRegistration({ optionsJSON: opts.options as never })
      } catch (error) {
        throw mapWebAuthnError(error)
      }
      const verified = (await authorizedRaw(`${webauthnBase}/webauthn/register/verify`, {
        method: 'POST',
        body: { response, challengeToken: opts.challengeToken, label: input?.label ?? '' },
      })) as { credential?: unknown }
      return mapPasskey(verified?.credential)
    },
    async removePasskey(id) {
      requireWebAuthn()
      await authorizedRaw(`${webauthnBase}/webauthn/credentials/${encodeURIComponent(id)}`, { method: 'DELETE' })
    },
    async refresh() {
      try {
        await refreshAccessToken({ force: true })
        return await loadSessionAfterToken()
      } catch (error) {
        if (isDefinitiveAuthFailure(error)) {
          clearLocalSession()
          notify(null)
          return null
        }
        throw error
      }
    },
    onAuthStateChange(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    destroy() {
      listeners.clear()
    },
  }

  return adapter
}
