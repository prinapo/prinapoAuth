import { AuthError, isAuthError, toAuthError, unsupported } from './errors'
import { AUTH_EVENTS, AUTH_PHASES, isTotpPhase, transitionAuthPhase } from './machine'
import type { AuthEventType, AuthPhase } from './machine'
import type {
  AuthAdapter,
  AuthControllerState,
  AuthLoginResult,
  AuthSession,
  AuthUser,
  PasskeyInfo,
  PendingTotpOrigin,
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

interface CompleteLoginOptions {
  origin?: PendingTotpOrigin
  identity?: string | null
  authenticatedEvent?: AuthEventType
  totpRequiredEvent?: AuthEventType
  verificationEvent?: AuthEventType
}

/**
 * Controller framework-agnostico: possiede lo stato osservabile e orchestra
 * l'adapter. La fase di sessione è validata dalla macchina @xstate/fsm in
 * `machine.ts`; qui restano solo I/O, adapter e campi ortogonali
 * (`loading`, `error`). Non conosce Vue, Pinia, Quasar né token.
 */
export function createAuthController(adapter: AuthAdapter, options: { autoInit?: boolean } = {}): AuthController {
  let phase: AuthPhase = AUTH_PHASES.Initializing
  let state: AuthControllerState = {
    status: 'loading',
    phase,
    user: null,
    session: null,
    capabilities: adapter.capabilities(),
    initialized: false,
    pendingTotp: false,
    pendingIdentity: null,
    pendingOrigin: null,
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
    state = { ...state, ...next, phase, capabilities: adapter.capabilities() }
    emit()
  }

  function fieldsForPhase(
    nextPhase: AuthPhase,
    session: AuthSession | null,
    pendingIdentity: string | null,
  ): Partial<AuthControllerState> {
    switch (nextPhase) {
      case AUTH_PHASES.Initializing:
        return {
          status: 'loading',
          initialized: false,
          user: null,
          session: null,
          pendingTotp: false,
          pendingVerification: false,
          pendingIdentity: null,
          pendingOrigin: null,
        }
      case AUTH_PHASES.Anonymous:
        return {
          status: 'anonymous',
          initialized: true,
          user: null,
          session: null,
          pendingTotp: false,
          pendingVerification: false,
          pendingIdentity: null,
          pendingOrigin: null,
        }
      case AUTH_PHASES.PendingVerification:
        return {
          status: 'anonymous',
          initialized: true,
          user: null,
          session: null,
          pendingTotp: false,
          pendingVerification: true,
          pendingIdentity,
          pendingOrigin: null,
        }
      case AUTH_PHASES.AwaitingTotpLogin:
        return {
          status: 'anonymous',
          initialized: true,
          user: null,
          session: null,
          pendingTotp: true,
          pendingVerification: false,
          pendingIdentity,
          pendingOrigin: 'login',
        }
      case AUTH_PHASES.AwaitingTotpRestore:
        return {
          status: 'anonymous',
          initialized: true,
          user: null,
          session: null,
          pendingTotp: true,
          pendingVerification: false,
          pendingIdentity,
          pendingOrigin: 'restore',
        }
      case AUTH_PHASES.Authenticated:
        return {
          status: 'authenticated',
          initialized: true,
          user: session?.user ?? null,
          session,
          pendingTotp: false,
          pendingVerification: false,
          pendingIdentity: null,
          pendingOrigin: null,
        }
    }
  }

  /**
   * Applica un evento alla macchina. Se l'evento non è dichiarato per la fase
   * corrente viene ignorato e ritorna false (nessuno stato impossibile).
   */
  function applyEvent(
    event: AuthEventType,
    opts: {
      session?: AuthSession | null
      pendingIdentity?: string | null
      extra?: Partial<AuthControllerState>
    } = {},
  ): boolean {
    const transition = transitionAuthPhase(phase, event)
    if (!transition.allowed) return false
    const nextSession = transition.phase === AUTH_PHASES.Authenticated ? (opts.session ?? state.session) : null
    const keepsIdentity = transition.phase === AUTH_PHASES.PendingVerification || isTotpPhase(transition.phase)
    const nextIdentity = keepsIdentity ? (opts.pendingIdentity ?? state.pendingIdentity ?? null) : null
    phase = transition.phase
    patch({
      ...fieldsForPhase(phase, nextSession, nextIdentity),
      ...(opts.extra ?? {}),
    })
    return true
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
            if (session) {
              // Durante un TOTP in sospeso gli eventi di sessione del provider
              // (es. refresh di token aal1) non devono autenticare: solo
              // submitTotp porta ad authenticated da questa fase.
              if (isTotpPhase(phase)) return
              applyEvent(AUTH_EVENTS.SessionActive, {
                session,
                extra: { initialized: true, loading: false, error: null },
              })
            } else if (phase !== AUTH_PHASES.Initializing) {
              applyEvent(AUTH_EVENTS.SessionExpired, {
                extra: { initialized: true, loading: false },
              })
            }
          })
        }
        if (adapter.restore) {
          const restored = await adapter.restore()
          if (restored) {
            await completeLogin(restored, {
              origin: 'restore',
              authenticatedEvent: AUTH_EVENTS.RestoreAuthenticated,
              totpRequiredEvent: AUTH_EVENTS.RestorePendingTotp,
              verificationEvent: AUTH_EVENTS.RestoreNone,
            })
          } else {
            applyEvent(AUTH_EVENTS.RestoreNone, {
              extra: { initialized: true, loading: false },
            })
          }
        } else {
          const session = await adapter.getSession()
          if (session) {
            applyEvent(AUTH_EVENTS.RestoreAuthenticated, {
              session,
              extra: { initialized: true, loading: false },
            })
          } else {
            applyEvent(AUTH_EVENTS.RestoreNone, {
              extra: { initialized: true, loading: false },
            })
          }
        }
      } catch (error) {
        const authError = isAuthError(error) ? error : toAuthError(error)
        applyEvent(AUTH_EVENTS.RestoreFailed, {
          extra: { initialized: true, loading: false, error: authError },
        })
      }
    })()
    return initPromise
  }

  function isLoginPhaseAllowed(): boolean {
    return (
      transitionAuthPhase(phase, AUTH_EVENTS.LoginSuccess).allowed ||
      transitionAuthPhase(phase, AUTH_EVENTS.LoginTotpRequired).allowed
    )
  }

  async function completeLogin(result: AuthLoginResult, opts: CompleteLoginOptions = {}): Promise<AuthLoginResult> {
    if (result.status === 'totp_required') {
      const identity = result.identity ?? opts.identity ?? state.pendingIdentity ?? null
      if (isTotpPhase(phase)) {
        // Ancora in attesa (es. codice errato o nuovo challenge): aggiorna
        // solo l'identità nota, senza cambiare fase.
        patch({ pendingIdentity: identity, loading: false, error: null })
        return result
      }
      const event =
        opts.totpRequiredEvent ??
        (opts.origin === 'restore' ? AUTH_EVENTS.RestorePendingTotp : AUTH_EVENTS.LoginTotpRequired)
      const applied = applyEvent(event, {
        pendingIdentity: identity,
        extra: { initialized: true, loading: false, error: null },
      })
      if (!applied) {
        patch({ pendingIdentity: identity, loading: false, error: null })
      }
      return result
    }
    if (result.status === 'verification_required') {
      const identity = result.identity ?? opts.identity ?? null
      applyEvent(opts.verificationEvent ?? AUTH_EVENTS.RegisterVerificationRequired, {
        pendingIdentity: identity,
        extra: { initialized: true, loading: false, error: null },
      })
      return result
    }
    const event = opts.authenticatedEvent ?? AUTH_EVENTS.LoginSuccess
    const applied = applyEvent(event, {
      session: result.session,
      extra: { initialized: true, loading: false, error: null },
    })
    if (!applied) {
      // Fallback di sicurezza: un risultato authenticated valido non deve
      // lasciare lo store in uno stato incoerente.
      throw new AuthError('UNKNOWN', `Transizione di autenticazione non valida dalla fase ${phase}`)
    }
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
        if (!isLoginPhaseAllowed()) {
          throw new AuthError(
            'FORBIDDEN',
            'Completare o annullare il login in sospeso prima di accedere con un altro account',
          )
        }
        const result = await adapter.loginWithPassword({ email, password })
        return completeLogin(result, {
          origin: 'login',
          identity: email,
          authenticatedEvent: AUTH_EVENTS.LoginSuccess,
          totpRequiredEvent: AUTH_EVENTS.LoginTotpRequired,
        })
      })
    },
    register(input) {
      return wrap(async () => {
        if (!adapter.register || !adapter.capabilities().registration) throw unsupported('registration')
        const result = await adapter.register(input)
        return completeLogin(result, {
          origin: 'login',
          identity: input.email,
          authenticatedEvent: AUTH_EVENTS.LoginSuccess,
          totpRequiredEvent: AUTH_EVENTS.LoginTotpRequired,
          verificationEvent: AUTH_EVENTS.RegisterVerificationRequired,
        })
      })
    },
    submitTotp(code) {
      return wrap(async () => {
        if (!adapter.submitTotp) throw unsupported('TOTP')
        if (!state.pendingTotp || !isTotpPhase(phase)) {
          throw new AuthError('TOTP_INVALID', 'Nessun accesso TOTP in sospeso')
        }
        const result = await adapter.submitTotp({ code })
        return completeLogin(result, {
          origin: state.pendingOrigin ?? 'login',
          identity: state.pendingIdentity,
          authenticatedEvent: AUTH_EVENTS.TotpSuccess,
          totpRequiredEvent:
            phase === AUTH_PHASES.AwaitingTotpRestore ? AUTH_EVENTS.RestorePendingTotp : AUTH_EVENTS.LoginTotpRequired,
        })
      })
    },
    async cancelTotp() {
      if (!state.pendingTotp && !state.pendingVerification) return
      try {
        await adapter.cancelPendingAuth?.()
      } finally {
        applyEvent(AUTH_EVENTS.CancelPending, { extra: { error: null, loading: false } })
      }
    },
    loginWithPasskey(input) {
      return wrap(async () => {
        if (!adapter.loginWithPasskey || !adapter.capabilities().passkeyLogin) throw unsupported('passkey')
        if (!isLoginPhaseAllowed()) {
          throw new AuthError(
            'FORBIDDEN',
            'Completare o annullare il login in sospeso prima di accedere con un altro account',
          )
        }
        const result = await adapter.loginWithPasskey(input)
        return completeLogin(result, {
          origin: 'login',
          identity: input?.email ?? null,
          authenticatedEvent: AUTH_EVENTS.LoginSuccess,
          totpRequiredEvent: AUTH_EVENTS.LoginTotpRequired,
        })
      })
    },
    refresh() {
      return wrap(async () => {
        if (!adapter.refresh) throw unsupported('refresh')
        const session = await adapter.refresh()
        if (session) {
          applyEvent(AUTH_EVENTS.SessionActive, { session, extra: { loading: false } })
        } else if (phase !== AUTH_PHASES.Anonymous && phase !== AUTH_PHASES.Initializing) {
          applyEvent(AUTH_EVENTS.SessionExpired, { extra: { loading: false } })
        }
        return session
      })
    },
    async logout() {
      await wrap(async () => {
        try {
          await adapter.logout()
        } finally {
          applyEvent(AUTH_EVENTS.Logout, { extra: { loading: false, error: null } })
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
        if (!adapter.verifyTotpEnrollment || !adapter.capabilities().totpEnrollment)
          throw unsupported('TOTP enrollment')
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
