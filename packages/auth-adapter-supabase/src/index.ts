import {
  AuthError,
  type AuthAdapter,
  type AuthCapabilities,
  type AuthLoginResult,
  type AuthSession,
  type AuthUser,
  type PasskeyInfo,
  type TotpEnrollment,
  type TotpFactor,
} from '@prinapo/auth-core'

export interface SupabaseAuthErrorLike {
  message?: string
  code?: string
  status?: number
  name?: string
}

export interface SupabaseUserLike {
  id: string
  email?: string | null
  email_confirmed_at?: string | null
  user_metadata?: Record<string, unknown> | null
}

export interface SupabaseSessionLike {
  user?: SupabaseUserLike | null
  expires_at?: number | null
}

export interface SupabaseResponse<T> {
  data: T | null
  error: SupabaseAuthErrorLike | null
}

export interface SupabaseAuthLike {
  signInWithPassword(credentials: {
    email: string
    password: string
  }): Promise<SupabaseResponse<{ user?: SupabaseUserLike | null; session?: SupabaseSessionLike | null } | null>>
  signUp(input: {
    email: string
    password: string
    options?: { data?: Record<string, unknown> }
  }): Promise<SupabaseResponse<{ user?: SupabaseUserLike | null; session?: SupabaseSessionLike | null } | null>>
  signOut(options?: { scope?: 'global' | 'local' | 'others' }): Promise<{ error: SupabaseAuthErrorLike | null }>
  getSession(): Promise<SupabaseResponse<{ session: SupabaseSessionLike | null }>>
  refreshSession(): Promise<SupabaseResponse<{ session: SupabaseSessionLike | null }>>
  onAuthStateChange(callback: (event: string, session: SupabaseSessionLike | null) => void): {
    data: { subscription: { unsubscribe(): void } }
  }
  resetPasswordForEmail(
    email: string,
    options?: { redirectTo?: string },
  ): Promise<{ error: SupabaseAuthErrorLike | null }>
  updateUser(attributes: { password?: string }): Promise<{ error: SupabaseAuthErrorLike | null }>
  mfa: {
    listFactors(): Promise<
      SupabaseResponse<{
        all?: Array<{
          id: string
          factor_type?: string
          status?: string
          friendly_name?: string | null
          created_at?: string | null
        }>
        totp?: Array<{
          id: string
          factor_type?: string
          status?: string
          friendly_name?: string | null
          created_at?: string | null
        }>
      }>
    >
    getAuthenticatorAssuranceLevel(): Promise<
      SupabaseResponse<{ currentLevel?: string | null; nextLevel?: string | null }>
    >
    challenge(input: { factorId: string }): Promise<SupabaseResponse<{ id: string }>>
    verify(input: { factorId: string; challengeId: string; code: string }): Promise<SupabaseResponse<unknown>>
    challengeAndVerify(input: { factorId: string; code: string }): Promise<SupabaseResponse<unknown>>
    enroll(input: { factorType: 'totp'; friendlyName?: string }): Promise<
      SupabaseResponse<{
        id: string
        totp?: { qr_code?: string; secret?: string; uri?: string }
      }>
    >
    unenroll(input: { factorId: string }): Promise<SupabaseResponse<unknown>>
  }
  passkey?: {
    list(): Promise<SupabaseResponse<Array<Record<string, unknown>> | null>>
    delete(input: { passkeyId: string }): Promise<SupabaseResponse<unknown>>
  }
  registerPasskey?: (credentials?: { options?: { signal?: AbortSignal } }) => Promise<SupabaseResponse<unknown>>
  signInWithPasskey?: (credentials?: {
    options?: { signal?: AbortSignal }
  }) => Promise<SupabaseResponse<{ session?: SupabaseSessionLike | null } | null>>
}

export interface SupabaseClientLike {
  auth: SupabaseAuthLike
}

export interface SupabaseAdapterOptions {
  client: SupabaseClientLike
  /** Base per i link di reset password (es. https://app.example.org/#/reset-password). */
  resetRedirectTo?: string
  /** Timeout (ms) del controllo fattori MFA in `restore()`: oltre, si prosegue con la sessione locale. */
  mfaTimeoutMs?: number
}

const DEFAULT_MFA_TIMEOUT_MS = 1500

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  if (!Number.isFinite(ms) || ms <= 0) return promise
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('mfa check timeout')), ms)
    promise.then(
      value => {
        clearTimeout(timer)
        resolve(value)
      },
      error => {
        clearTimeout(timer)
        reject(error)
      },
    )
  })
}

function mapUser(user: SupabaseUserLike | null | undefined): AuthUser | null {
  if (!user?.id) return null
  const meta = user.user_metadata ?? {}
  const fullName = typeof meta.full_name === 'string' ? meta.full_name : null
  const displayNameFromMeta =
    fullName ??
    (typeof meta.display_name === 'string' ? meta.display_name : null) ??
    (typeof meta.name === 'string' ? meta.name : null)
  return {
    id: user.id,
    email: user.email ?? null,
    displayName: displayNameFromMeta ?? user.email ?? null,
    emailVerified: Boolean(user.email_confirmed_at),
    role: null,
    raw: user,
  }
}

function sessionFrom(user: SupabaseUserLike | null | undefined, expiresAtSeconds?: number | null): AuthSession | null {
  const mapped = mapUser(user)
  if (!mapped) return null
  return {
    user: mapped,
    expiresAt: typeof expiresAtSeconds === 'number' ? expiresAtSeconds * 1000 : null,
  }
}

/** Traduce gli errori GoTrue in codici normalizzati. */
export function mapSupabaseError(error: unknown): AuthError {
  if (error instanceof AuthError) return error
  const record = (error && typeof error === 'object' ? error : {}) as SupabaseAuthErrorLike
  const message = typeof record.message === 'string' ? record.message : 'Errore di autenticazione'
  const code = String(record.code ?? '').toLowerCase()
  const lower = message.toLowerCase()
  const status = record.status

  if (code === 'invalid_credentials' || lower.includes('invalid login credentials')) {
    return new AuthError('INVALID_CREDENTIALS', message, { status: 401, cause: error })
  }
  if (code === 'invalid_email' || lower.includes('invalid email') || lower.includes('unable to validate email')) {
    return new AuthError('INVALID_EMAIL', message, { status: 400, cause: error })
  }
  if (code === 'email_not_confirmed' || lower.includes('email not confirmed')) {
    return new AuthError('EMAIL_NOT_CONFIRMED', message, { status: 400, cause: error })
  }
  if (code === 'user_banned' || lower.includes('user is banned') || lower.includes('banned')) {
    return new AuthError('ACCOUNT_DISABLED', message, { status: 403, cause: error })
  }
  if (
    code === 'email_exists' ||
    code === 'user_already_exists' ||
    lower.includes('already been registered') ||
    lower.includes('already registered')
  ) {
    return new AuthError('EMAIL_IN_USE', message, { status: 422, cause: error })
  }
  if (code === 'invalid_otp' || lower.includes('invalid totp') || lower.includes('mfa verification failed')) {
    return new AuthError('TOTP_INVALID', message, { status: 401, cause: error })
  }
  if (code === 'mfa_required' || lower.includes('mfa required')) {
    return new AuthError('TOTP_REQUIRED', message, { status: 401, cause: error })
  }
  if (
    code === 'over_email_send_rate_limit' ||
    code === 'over_request_rate_limit' ||
    status === 429 ||
    lower.includes('rate limit')
  ) {
    return new AuthError('RATE_LIMITED', message, { status: 429, cause: error })
  }
  if (code === 'weak_password' || lower.includes('weak password') || lower.includes('password should be')) {
    return new AuthError('WEAK_PASSWORD', message, { status: 422, cause: error })
  }
  if (code.includes('passkey') || lower.includes('passkey')) {
    if (lower.includes('not allowed') || lower.includes('cancel')) {
      return new AuthError('PASSKEY_CANCELLED', message, { cause: error })
    }
    return new AuthError('PASSKEY_FAILED', message, { cause: error })
  }
  if (typeof status === 'number' && status >= 500) {
    return new AuthError('SERVER_ERROR', message, { status, retryable: true, cause: error })
  }
  if (record.name === 'AuthRetryableFetchError' || lower.includes('failed to fetch') || lower.includes('network')) {
    return new AuthError('NETWORK', message, { retryable: true, cause: error })
  }
  return new AuthError('UNKNOWN', message, { status, cause: error })
}

function mapPasskey(raw: Record<string, unknown>): PasskeyInfo {
  return {
    id: String(raw.id ?? raw.passkey_id ?? ''),
    label: typeof raw.name === 'string' ? raw.name : typeof raw.label === 'string' ? raw.label : null,
    createdAt:
      typeof raw.createdAt === 'string' ? raw.createdAt : typeof raw.created_at === 'string' ? raw.created_at : null,
    lastUsedAt:
      typeof raw.lastUsedAt === 'string'
        ? raw.lastUsedAt
        : typeof raw.last_used_at === 'string'
          ? raw.last_used_at
          : null,
  }
}

const AUTH_EVENTS_WITH_SESSION = new Set(['SIGNED_IN', 'TOKEN_REFRESHED', 'USER_UPDATED', 'INITIAL_SESSION'])

export function createSupabaseAdapter(options: SupabaseAdapterOptions): AuthAdapter {
  const client = options.client
  const auth = client.auth
  const mfaTimeoutMs = options.mfaTimeoutMs ?? DEFAULT_MFA_TIMEOUT_MS
  let pendingFactorId: string | null = null
  let loginInFlight = false
  let restoring = false
  let unsubscribeAuth: (() => void) | null = null
  const listeners = new Set<(session: AuthSession | null) => void>()
  const capabilities = (): AuthCapabilities => {
    const hasPasskeyLogin = Boolean(auth.passkey && auth.signInWithPasskey)
    return {
      passwordLogin: true,
      totpLogin: true,
      totpEnrollment: true,
      passkeyLogin: hasPasskeyLogin,
      passkeyRegistration: Boolean(auth.passkey && auth.registerPasskey),
      discoverablePasskey: hasPasskeyLogin,
      passwordReset: true,
      changePassword: true,
      registration: true,
    }
  }

  function ensureAuthSubscription(): void {
    if (unsubscribeAuth) return
    const { data } = auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        pendingFactorId = null
        for (const listener of listeners) listener(null)
        return
      }
      // Durante un login email/password o passkey supabase-js emette SIGNED_IN
      // con sessione `aal1` PRIMA che si possa verificare la presenza di un
      // fattore TOTP. Inoltrarlo farebbe credere al resto dell'app che il login
      // sia completo mentre serve ancora il codice. Lo stesso vale mentre un
      // fattore TOTP è in sospeso (refresh del token aal1): solo submitTotp
      // può completare l'accesso.
      if (loginInFlight || restoring || pendingFactorId) return
      if (AUTH_EVENTS_WITH_SESSION.has(event) && session?.user) {
        const mapped = sessionFrom(session.user, session.expires_at)
        if (mapped) for (const listener of listeners) listener(mapped)
      }
    })
    unsubscribeAuth = () => data.subscription.unsubscribe()
  }

  async function currentSession(): Promise<AuthSession | null> {
    const { data, error } = await auth.getSession()
    if (error) throw mapSupabaseError(error)
    const session = data?.session
    if (!session?.user) return null
    return sessionFrom(session.user, session.expires_at)
  }

  async function verifiedTotpFactors(): Promise<
    Array<{ id: string; friendlyName?: string | null; createdAt?: string | null }>
  > {
    const { data, error } = await auth.mfa.listFactors()
    if (error) throw mapSupabaseError(error)
    const all = Array.isArray(data?.all) ? data.all : Array.isArray(data?.totp) ? data.totp : []
    // Includiamo anche i fattori TOTP non ancora verificati: l'app li tratta
    // come secondo fattore da completare al login (challengeAndVerify verifica
    // il fattore al primo codice valido).
    return all
      .filter(factor => factor.factor_type === 'totp')
      .map(factor => ({
        id: factor.id,
        friendlyName: factor.friendly_name ?? null,
        createdAt: factor.created_at ?? null,
      }))
  }

  async function completeWithMfaCheck(session: SupabaseSessionLike | null | undefined): Promise<AuthLoginResult> {
    const factors = await verifiedTotpFactors()
    if (factors.length > 0) {
      const level = await auth.mfa.getAuthenticatorAssuranceLevel()
      if (level.error) throw mapSupabaseError(level.error)
      if (level.data?.currentLevel !== 'aal2') {
        pendingFactorId = factors[0]?.id ?? null
        return { status: 'totp_required', identity: session?.user?.email ?? null }
      }
    }
    pendingFactorId = null
    const mapped = session ? sessionFrom(session.user, session.expires_at) : await currentSession()
    if (!mapped) throw new AuthError('INVALID_TOKEN', 'Sessione Supabase non disponibile dopo il login')
    return { status: 'authenticated', session: mapped }
  }

  const adapter: AuthAdapter = {
    id: 'supabase',
    capabilities,
    async init() {
      ensureAuthSubscription()
    },
    getSession: currentSession,
    async restore() {
      if (!auth.getSession) return null
      restoring = true
      try {
        const { data, error } = await auth.getSession()
        if (error) throw mapSupabaseError(error)
        const session = data?.session
        if (!session?.user) {
          pendingFactorId = null
          return null
        }
        const mapped = sessionFrom(session.user, session.expires_at)
        if (!mapped) return null
        // Livello locale (claim JWT + fattori nella sessione): nessuna rete.
        let level: SupabaseResponse<{ currentLevel?: string | null; nextLevel?: string | null }> | null = null
        try {
          level = await auth.mfa.getAuthenticatorAssuranceLevel()
        } catch {
          level = null
        }
        if (level && !level.error && level.data?.currentLevel === 'aal2') {
          pendingFactorId = null
          return { status: 'authenticated', session: mapped }
        }
        let factors: Array<{ id: string; friendlyName?: string | null; createdAt?: string | null }>
        try {
          factors = await withTimeout(verifiedTotpFactors(), mfaTimeoutMs)
        } catch {
          // Controllo fattori non disponibile (rete assente/lenta o timeout):
          // non bloccare il boot e non buttare la sessione locale. Il server
          // continua comunque a richiedere aal2 per le operazioni protette.
          pendingFactorId = null
          return { status: 'authenticated', session: mapped }
        }
        if (factors.length > 0) {
          if (!level) {
            try {
              level = await auth.mfa.getAuthenticatorAssuranceLevel()
            } catch {
              level = null
            }
          }
          if (level?.error) throw mapSupabaseError(level.error)
          if (level?.data?.currentLevel !== 'aal2') {
            // Sessione aal1 con TOTP attivo: all'avvio non è un login completo.
            // Si resta in attesa del codice (anche dopo un reload della pagina).
            pendingFactorId = factors[0]?.id ?? null
            return { status: 'totp_required', identity: mapped.user?.email ?? null }
          }
        }
        pendingFactorId = null
        return { status: 'authenticated', session: mapped }
      } finally {
        restoring = false
      }
    },
    async loginWithPassword({ email, password }) {
      loginInFlight = true
      try {
        const { data, error } = await auth.signInWithPassword({ email, password })
        if (error) throw mapSupabaseError(error)
        return await completeWithMfaCheck(data?.session)
      } finally {
        loginInFlight = false
      }
    },
    async register({ email, password, displayName }) {
      const { data, error } = await auth.signUp({
        email,
        password,
        options: displayName ? { data: { full_name: displayName } } : undefined,
      })
      if (error) throw mapSupabaseError(error)
      if (data?.session?.user) {
        pendingFactorId = null
        const mapped = sessionFrom(data.session.user, data.session.expires_at)
        if (!mapped) throw new AuthError('INVALID_TOKEN', 'Sessione Supabase non disponibile dopo la registrazione')
        return { status: 'authenticated', session: mapped }
      }
      return { status: 'verification_required', identity: email }
    },
    async submitTotp({ code }) {
      if (!pendingFactorId) throw new AuthError('TOTP_INVALID', 'Nessun accesso TOTP in sospeso')
      const challenge = await auth.mfa.challenge({ factorId: pendingFactorId })
      if (challenge.error) throw mapSupabaseError(challenge.error)
      const challengeId = challenge.data?.id
      if (!challengeId) throw new AuthError('TOTP_INVALID', 'Challenge TOTP non disponibile')
      const verify = await auth.mfa.verify({
        factorId: pendingFactorId,
        challengeId,
        code,
      })
      if (verify.error) throw mapSupabaseError(verify.error)
      pendingFactorId = null
      const session = await currentSession()
      if (!session) throw new AuthError('INVALID_TOKEN', 'Sessione Supabase non disponibile dopo il TOTP')
      return { status: 'authenticated', session }
    },
    async loginWithPasskey() {
      if (!auth.signInWithPasskey)
        throw new AuthError('UNSUPPORTED', 'Passkey non supportate da questa versione di supabase-js')
      loginInFlight = true
      try {
        const { data, error } = await auth.signInWithPasskey()
        if (error) throw mapSupabaseError(error)
        return await completeWithMfaCheck(data?.session)
      } finally {
        loginInFlight = false
      }
    },
    async requestPasswordReset(email, redirectTo) {
      const { error } = await auth.resetPasswordForEmail(email, {
        redirectTo: redirectTo ?? options.resetRedirectTo,
      })
      if (error) throw mapSupabaseError(error)
    },
    async resetPassword({ password }) {
      // Il link di recovery crea una sessione temporanea: il token non serve al client.
      const { error } = await auth.updateUser({ password })
      if (error) throw mapSupabaseError(error)
    },
    async changePassword({ newPassword }) {
      const { error } = await auth.updateUser({ password: newPassword })
      if (error) throw mapSupabaseError(error)
    },
    async logout() {
      pendingFactorId = null
      const { error } = await auth.signOut()
      if (error) throw mapSupabaseError(error)
    },
    async cancelPendingAuth() {
      pendingFactorId = null
      // La sessione aal1 creata dal login parziale è già persistita da
      // supabase-js: va rimossa in locale, altrimenti al reload `restore()`
      // ritroverebbe lo stesso pending TOTP (vicolo cieco / cambio account
      // impossibile). scope local non revoca le altre sessioni dell'utente.
      try {
        await auth.signOut({ scope: 'local' })
      } catch {
        // La cancellazione del pending non deve fallire per un errore locale.
      }
    },
    async listPasskeys() {
      if (!auth.passkey) throw new AuthError('UNSUPPORTED', 'Passkey non supportate')
      const { data, error } = await auth.passkey.list()
      if (error) throw mapSupabaseError(error)
      return Array.isArray(data) ? data.map(mapPasskey).filter(item => item.id) : []
    },
    async registerPasskey(input) {
      if (!auth.passkey || !auth.registerPasskey) throw new AuthError('UNSUPPORTED', 'Passkey non supportate')
      const { error } = await auth.registerPasskey()
      if (error) throw mapSupabaseError(error)
      const list = (await adapter.listPasskeys?.()) ?? []
      return list.at(-1) ?? { id: `passkey-${Date.now()}`, label: input?.label ?? null }
    },
    async removePasskey(id) {
      if (!auth.passkey) throw new AuthError('UNSUPPORTED', 'Passkey non supportate')
      const { error } = await auth.passkey.delete({ passkeyId: id })
      if (error) throw mapSupabaseError(error)
    },
    async listTotpFactors(): Promise<TotpFactor[]> {
      return verifiedTotpFactors()
    },
    async enrollTotp(): Promise<TotpEnrollment> {
      const { data, error } = await auth.mfa.enroll({ factorType: 'totp' })
      if (error) throw mapSupabaseError(error)
      if (!data?.id) throw new AuthError('UNKNOWN', 'Risposta enrollment TOTP non valida')
      const totp = data.totp ?? {}
      return {
        factorId: data.id,
        secret: totp.secret ?? '',
        uri: totp.uri ?? '',
        qrCode: totp.qr_code ?? null,
      }
    },
    async verifyTotpEnrollment({ factorId, code }) {
      const { error } = await auth.mfa.challengeAndVerify({ factorId, code })
      if (error) throw mapSupabaseError(error)
    },
    async disableTotp(factorId) {
      const { error } = await auth.mfa.unenroll({ factorId })
      if (error) throw mapSupabaseError(error)
    },
    async refresh() {
      const { data, error } = await auth.refreshSession()
      if (error) throw mapSupabaseError(error)
      const session = data?.session
      return session?.user ? sessionFrom(session.user, session.expires_at) : null
    },
    onAuthStateChange(listener) {
      listeners.add(listener)
      ensureAuthSubscription()
      return () => listeners.delete(listener)
    },
    destroy() {
      listeners.clear()
      unsubscribeAuth?.()
      unsubscribeAuth = null
    },
  }

  return adapter
}
