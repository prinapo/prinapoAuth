import { AuthError, isAuthError, toAuthError, unsupported } from './errors'
import type {
  AuthAdapter,
  AuthControllerState,
  AuthLoginResult,
  AuthSession,
  AuthUser,
  PasskeyInfo,
  TotpEnrollment,
  TotpFactor,
} from './types'

export interface AuthController {
  getState(): AuthControllerState
  subscribe(listener: (state: AuthControllerState) => void): () => void
  init(): Promise<void>
  loginWithPassword(email: string, password: string): Promise<AuthLoginResult>
  register(input: { email: string; password: string; displayName?: string }): Promise<AuthLoginResult>
  submitTotp(code: string): Promise<AuthLoginResult>
  cancelTotp(): Promise<void>
  loginWithPasskey(input?: { email?: string }): Promise<AuthLoginResult>
  refresh(): Promise<AuthSession | null>
  logout(): Promise<void>
  requestPasswordReset(email: string, redirectTo?: string): Promise<void>
  resetPassword(input: { token?: string; password: string }): Promise<void>
  changePassword(input: { currentPassword?: string; newPassword: string }): Promise<void>
  listPasskeys(): Promise<PasskeyInfo[]>
  registerPasskey(input?: { label?: string }): Promise<PasskeyInfo>
  removePasskey(id: string): Promise<void>
  listTotpFactors(): Promise<TotpFactor[]>
  enrollTotp(): Promise<TotpEnrollment>
  verifyTotpEnrollment(input: { factorId: string; code: string }): Promise<void>
  disableTotp(factorId: string): Promise<void>
  clearError(): void
  destroy(): void
}

/**
 * Controller framework-agnostico: possiede lo stato osservabile e orchestra
 * l'adapter. Non conosce Vue, Pinia, Quasar né token.
 */
export function createAuthController(adapter: AuthAdapter, options: { autoInit?: boolean } = {}): AuthController {
  let state: AuthControllerState = {
    status: 'loading',
    user: null,
    session: null,
    capabilities: adapter.capabilities(),
    initialized: false,
    pendingTotp: false,
    pendingVerification: false,
    loading: false,
    error: null,
  }
  const listeners = new Set<(state: AuthControllerState) => void>()
  let unsubscribeAdapter: (() => void) | null = null
  let initPromise: Promise<void> | null = null
  let destroyed = false

  function emit(): void {
    if (destroyed) return
    for (const listener of listeners) listener(state)
  }

  function patch(next: Partial<AuthControllerState>): void {
    state = { ...state, ...next, capabilities: adapter.capabilities() }
    emit()
  }

  function applySession(session: AuthSession | null, extra: Partial<AuthControllerState> = {}): void {
    if (session) {
      patch({
        status: 'authenticated',
        session,
        user: session.user,
        pendingTotp: false,
        pendingVerification: false,
        error: null,
        ...extra,
      })
    } else {
      patch({
        status: 'anonymous',
        session: null,
        user: null,
        pendingTotp: false,
        pendingVerification: false,
        ...extra,
      })
    }
  }

  function setError(error: unknown): AuthError {
    const authError = isAuthError(error) ? error : toAuthError(error)
    patch({ error: authError, loading: false })
    return authError
  }

  async function wrap<T>(task: () => Promise<T>): Promise<T> {
    patch({ loading: true, error: null })
    try {
      const result = await task()
      patch({ loading: false })
      return result
    } catch (error) {
      throw setError(error)
    }
  }

  async function init(): Promise<void> {
    if (initPromise) return initPromise
    initPromise = (async () => {
      patch({ capabilities: adapter.capabilities(), loading: true, error: null })
      try {
        await adapter.init?.()
        if (!unsubscribeAdapter && adapter.onAuthStateChange) {
          unsubscribeAdapter = adapter.onAuthStateChange(session => {
            if (destroyed) return
            applySession(session)
          })
        }
        if (adapter.restore) {
          const restored = await adapter.restore()
          if (restored) await completeLogin(restored)
          else applySession(null, { initialized: true, loading: false })
        } else {
          const session = await adapter.getSession()
          applySession(session, { initialized: true, loading: false })
        }
      } catch (error) {
        const authError = isAuthError(error) ? error : toAuthError(error)
        patch({ status: 'anonymous', session: null, user: null, initialized: true, loading: false, error: authError })
      }
    })()
    return initPromise
  }

  async function completeLogin(result: AuthLoginResult): Promise<AuthLoginResult> {
    if (result.status === 'totp_required') {
      patch({
        pendingTotp: true,
        pendingVerification: false,
        status: 'anonymous',
        session: null,
        user: null,
        initialized: true,
        loading: false,
        error: null,
      })
      return result
    }
    if (result.status === 'verification_required') {
      patch({
        pendingTotp: false,
        pendingVerification: true,
        status: 'anonymous',
        session: null,
        user: null,
        initialized: true,
        loading: false,
        error: null,
      })
      return result
    }
    applySession(result.session, { initialized: true, loading: false })
    return result
  }

  const controller: AuthController = {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    init,
    loginWithPassword(email, password) {
      return wrap(async () => {
        const result = await adapter.loginWithPassword({ email, password })
        return completeLogin(result)
      })
    },
    register(input) {
      return wrap(async () => {
        if (!adapter.register || !adapter.capabilities().registration) throw unsupported('registration')
        const result = await adapter.register(input)
        return completeLogin(result)
      })
    },
    submitTotp(code) {
      return wrap(async () => {
        if (!adapter.submitTotp) throw unsupported('TOTP')
        if (!state.pendingTotp) throw new AuthError('TOTP_INVALID', 'Nessun accesso TOTP in sospeso')
        const result = await adapter.submitTotp({ code })
        return completeLogin(result)
      })
    },
    async cancelTotp() {
      try {
        await adapter.cancelPendingAuth?.()
      } finally {
        patch({ pendingTotp: false, pendingVerification: false, error: null })
      }
    },
    loginWithPasskey(input) {
      return wrap(async () => {
        if (!adapter.loginWithPasskey || !adapter.capabilities().passkeyLogin) throw unsupported('passkey')
        const result = await adapter.loginWithPasskey(input)
        return completeLogin(result)
      })
    },
    refresh() {
      return wrap(async () => {
        if (!adapter.refresh) throw unsupported('refresh')
        const session = await adapter.refresh()
        applySession(session, { loading: false })
        return session
      })
    },
    async logout() {
      await wrap(async () => {
        try {
          await adapter.logout()
        } finally {
          applySession(null, { loading: false, error: null })
        }
      })
    },
    requestPasswordReset: (email, redirectTo) => wrap(() => adapter.requestPasswordReset(email, redirectTo)),
    resetPassword: input => wrap(() => adapter.resetPassword(input)),
    changePassword: input => wrap(() => adapter.changePassword(input)),
    listPasskeys() {
      return wrap(async () => {
        if (!adapter.listPasskeys) throw unsupported('passkey')
        return adapter.listPasskeys()
      })
    },
    registerPasskey(input) {
      return wrap(async () => {
        if (!adapter.registerPasskey || !adapter.capabilities().passkeyRegistration) throw unsupported('passkey')
        return adapter.registerPasskey(input)
      })
    },
    removePasskey(id) {
      return wrap(async () => {
        if (!adapter.removePasskey) throw unsupported('passkey')
        return adapter.removePasskey(id)
      })
    },
    listTotpFactors() {
      return wrap(async () => {
        if (!adapter.listTotpFactors) throw unsupported('TOTP')
        return adapter.listTotpFactors()
      })
    },
    enrollTotp() {
      return wrap(async () => {
        if (!adapter.enrollTotp || !adapter.capabilities().totpEnrollment) throw unsupported('TOTP enrollment')
        return adapter.enrollTotp()
      })
    },
    verifyTotpEnrollment(input) {
      return wrap(async () => {
        if (!adapter.verifyTotpEnrollment) throw unsupported('TOTP enrollment')
        return adapter.verifyTotpEnrollment(input)
      })
    },
    disableTotp(factorId) {
      return wrap(async () => {
        if (!adapter.disableTotp) throw unsupported('TOTP')
        return adapter.disableTotp(factorId)
      })
    },
    clearError() {
      if (state.error) patch({ error: null })
    },
    destroy() {
      destroyed = true
      unsubscribeAdapter?.()
      unsubscribeAdapter = null
      listeners.clear()
      adapter.destroy?.()
    },
  }

  if (options.autoInit !== false) void init()
  return controller
}

export function makeAnonymousCapabilities(): AuthControllerState['capabilities'] {
  return {
    passwordLogin: false,
    totpLogin: false,
    totpEnrollment: false,
    passkeyLogin: false,
    passkeyRegistration: false,
    discoverablePasskey: false,
    passwordReset: false,
    changePassword: false,
    registration: false,
  }
}

export type { AuthUser }
