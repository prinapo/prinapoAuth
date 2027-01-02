import { describe, expect, it, vi } from 'vitest'
import { createAuthController } from '../src/controller'
import { AuthError } from '../src/errors'
import type { AuthAdapter, AuthCapabilities, AuthSession } from '../src/types'

const capabilities: AuthCapabilities = {
  passwordLogin: true,
  totpLogin: true,
  totpEnrollment: false,
  passkeyLogin: true,
  passkeyRegistration: false,
  discoverablePasskey: true,
  passwordReset: true,
  changePassword: true,
  registration: false,
}

const session: AuthSession = { user: { id: 'u1', email: 'a@example.org', role: 'admin' } }

function fakeAdapter(overrides: Partial<AuthAdapter> = {}): AuthAdapter {
  return {
    id: 'fake',
    capabilities: () => capabilities,
    getSession: vi.fn(async () => null),
    loginWithPassword: vi.fn(async () => ({ status: 'authenticated' as const, session })),
    submitTotp: vi.fn(async () => ({ status: 'authenticated' as const, session })),
    loginWithPasskey: vi.fn(async () => ({ status: 'authenticated' as const, session })),
    requestPasswordReset: vi.fn(async () => undefined),
    resetPassword: vi.fn(async () => undefined),
    changePassword: vi.fn(async () => undefined),
    logout: vi.fn(async () => undefined),
    refresh: vi.fn(async () => session),
    ...overrides,
  }
}

describe('createAuthController', () => {
  it('parte in loading e dopo init è anonimo senza sessione', async () => {
    const adapter = fakeAdapter()
    const controller = createAuthController(adapter, { autoInit: false })
    expect(controller.getState().status).toBe('loading')
    await controller.init()
    expect(controller.getState()).toMatchObject({ status: 'anonymous', initialized: true, user: null })
  })

  it('dopo init con sessione è autenticato e notifica i listener', async () => {
    const adapter = fakeAdapter({ getSession: vi.fn(async () => session) })
    const controller = createAuthController(adapter, { autoInit: false })
    const listener = vi.fn()
    controller.subscribe(listener)
    await controller.init()
    expect(controller.getState().status).toBe('authenticated')
    expect(controller.getState().user?.email).toBe('a@example.org')
    expect(listener).toHaveBeenCalled()
  })

  it('gestisce il flusso TOTP in due passi', async () => {
    const submitTotp = vi.fn(async () => ({ status: 'authenticated' as const, session }))
    const adapter = fakeAdapter({
      loginWithPassword: vi.fn(async () => ({ status: 'totp_required' as const })),
      submitTotp,
    })
    const controller = createAuthController(adapter, { autoInit: false })
    await controller.init()
    const first = await controller.loginWithPassword('a@example.org', 'pw')
    expect(first.status).toBe('totp_required')
    expect(controller.getState()).toMatchObject({ status: 'anonymous', pendingTotp: true })
    await controller.submitTotp('123456')
    expect(submitTotp).toHaveBeenCalledWith({ code: '123456' })
    expect(controller.getState()).toMatchObject({ status: 'authenticated', pendingTotp: false })
  })

  it('normalizza gli errori e li espone nello stato', async () => {
    const adapter = fakeAdapter({
      loginWithPassword: vi.fn(async () => {
        throw new AuthError('INVALID_CREDENTIALS', 'Credenziali non valide', { status: 401 })
      }),
    })
    const controller = createAuthController(adapter, { autoInit: false })
    await controller.init()
    await expect(controller.loginWithPassword('a@example.org', 'x')).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
    })
    expect(controller.getState().error?.code).toBe('INVALID_CREDENTIALS')
    controller.clearError()
    expect(controller.getState().error).toBeNull()
  })

  it('logout azzera lo stato anche se il provider fallisce', async () => {
    const adapter = fakeAdapter({
      getSession: vi.fn(async () => session),
      logout: vi.fn(async () => {
        throw new Error('rete giù')
      }),
    })
    const controller = createAuthController(adapter, { autoInit: false })
    await controller.init()
    await expect(controller.logout()).rejects.toThrow()
    expect(controller.getState()).toMatchObject({ status: 'anonymous', user: null, session: null })
  })

  it('rifiuta le funzioni non supportate', async () => {
    const adapter = fakeAdapter({ registerPasskey: undefined })
    const controller = createAuthController(adapter, { autoInit: false })
    await controller.init()
    await expect(controller.registerPasskey({ label: 'Telefono' })).rejects.toMatchObject({ code: 'UNSUPPORTED' })
  })

  it('registrazione: sessione immediata oppure verifica email richiesta', async () => {
    const register = vi.fn(async () => ({ status: 'authenticated' as const, session }))
    const adapter = fakeAdapter({ register, capabilities: () => ({ ...capabilities, registration: true }) })
    const controller = createAuthController(adapter, { autoInit: false })
    await controller.init()
    const result = await controller.register({ email: 'a@example.org', password: 'pw', displayName: 'Anna' })
    expect(result.status).toBe('authenticated')
    expect(register).toHaveBeenCalledWith({ email: 'a@example.org', password: 'pw', displayName: 'Anna' })
    expect(controller.getState()).toMatchObject({ status: 'authenticated', pendingVerification: false })

    const verifyAdapter = fakeAdapter({
      register: vi.fn(async () => ({ status: 'verification_required' as const })),
      capabilities: () => ({ ...capabilities, registration: true }),
    })
    const second = createAuthController(verifyAdapter, { autoInit: false })
    await second.init()
    await second.register({ email: 'b@example.org', password: 'pw' })
    expect(second.getState()).toMatchObject({
      status: 'anonymous',
      pendingVerification: true,
      pendingTotp: false,
      error: null,
    })
  })

  it('registrazione non supportata se manca il metodo o la capability', async () => {
    const controller = createAuthController(fakeAdapter(), { autoInit: false })
    await controller.init()
    await expect(controller.register({ email: 'a@b.it', password: 'pw' })).rejects.toMatchObject({
      code: 'UNSUPPORTED',
    })
  })

  it("cancelTotp annulla anche lo stato in sospeso dell'adapter", async () => {
    const cancelPendingAuth = vi.fn()
    const adapter = fakeAdapter({
      loginWithPassword: vi.fn(async () => ({ status: 'totp_required' as const })),
      cancelPendingAuth,
    })
    const controller = createAuthController(adapter, { autoInit: false })
    await controller.init()
    await controller.loginWithPassword('a@example.org', 'pw')
    expect(controller.getState().pendingTotp).toBe(true)
    await controller.cancelTotp()
    expect(cancelPendingAuth).toHaveBeenCalled()
    expect(controller.getState()).toMatchObject({ pendingTotp: false, pendingVerification: false, error: null })
  })

  it('init usa restore(): sessione aal1 con TOTP → pending, non autenticato', async () => {
    const submitTotp = vi.fn(async () => ({ status: 'authenticated' as const, session }))
    const adapter = fakeAdapter({
      restore: vi.fn(async () => ({ status: 'totp_required' as const })),
      getSession: vi.fn(async () => session),
      submitTotp,
    })
    const controller = createAuthController(adapter, { autoInit: false })
    await controller.init()
    expect(adapter.getSession).not.toHaveBeenCalled()
    expect(controller.getState()).toMatchObject({
      status: 'anonymous',
      user: null,
      session: null,
      pendingTotp: true,
      initialized: true,
      loading: false,
    })
    await controller.submitTotp('123456')
    expect(controller.getState()).toMatchObject({ status: 'authenticated', pendingTotp: false })
  })

  it('init usa restore(): sessione autenticata o nulla', async () => {
    const authAdapter = fakeAdapter({
      restore: vi.fn(async () => ({ status: 'authenticated' as const, session })),
    })
    const authController = createAuthController(authAdapter, { autoInit: false })
    await authController.init()
    expect(authController.getState()).toMatchObject({ status: 'authenticated', initialized: true })

    const anonAdapter = fakeAdapter({ restore: vi.fn(async () => null) })
    const anonController = createAuthController(anonAdapter, { autoInit: false })
    await anonController.init()
    expect(anonController.getState()).toMatchObject({
      status: 'anonymous',
      pendingTotp: false,
      initialized: true,
      loading: false,
    })
  })

  it('restore con TOTP: pendingOrigin restore + identity; cancel azzera e chiude', async () => {
    const cancelPendingAuth = vi.fn(async () => undefined)
    const adapter = fakeAdapter({
      restore: vi.fn(async () => ({
        status: 'totp_required' as const,
        identity: 'a@example.org',
      })),
      cancelPendingAuth,
    })
    const controller = createAuthController(adapter, { autoInit: false })
    await controller.init()
    expect(controller.getState()).toMatchObject({
      status: 'anonymous',
      phase: 'awaiting_totp_restore',
      pendingTotp: true,
      pendingOrigin: 'restore',
      pendingIdentity: 'a@example.org',
      initialized: true,
    })
    await controller.cancelTotp()
    expect(cancelPendingAuth).toHaveBeenCalledTimes(1)
    expect(controller.getState()).toMatchObject({
      status: 'anonymous',
      phase: 'anonymous',
      pendingTotp: false,
      pendingOrigin: null,
      pendingIdentity: null,
    })
  })

  it('login con TOTP: pendingOrigin login e identity; la sessione del provider non bypassa il TOTP', async () => {
    let emit: ((value: AuthSession | null) => void) | null = null
    const submitTotp = vi.fn(async () => ({ status: 'authenticated' as const, session }))
    const adapter = fakeAdapter({
      loginWithPassword: vi.fn(async () => ({ status: 'totp_required' as const })),
      submitTotp,
      onAuthStateChange: vi.fn(listener => {
        emit = listener
        return () => undefined
      }),
    })
    const controller = createAuthController(adapter, { autoInit: false })
    await controller.init()
    await controller.loginWithPassword('a@example.org', 'pw')
    expect(controller.getState()).toMatchObject({
      phase: 'awaiting_totp_login',
      pendingTotp: true,
      pendingOrigin: 'login',
      pendingIdentity: 'a@example.org',
    })
    // Evento provider (es. refresh token aal1) durante il pending: ignorato.
    ;(emit as unknown as (value: AuthSession | null) => void)(session)
    expect(controller.getState()).toMatchObject({
      status: 'anonymous',
      phase: 'awaiting_totp_login',
      pendingTotp: true,
    })
    // Un secondo login è rifiutato finché non si annulla/cambia account.
    await expect(controller.loginWithPassword('b@example.org', 'pw')).rejects.toMatchObject({
      code: 'FORBIDDEN',
    })
    await controller.submitTotp('123456')
    expect(controller.getState()).toMatchObject({
      status: 'authenticated',
      phase: 'authenticated',
      pendingTotp: false,
      pendingOrigin: null,
      pendingIdentity: null,
    })
  })

  it('restore sessione completa: login automatico silenzioso in authenticated', async () => {
    const adapter = fakeAdapter({
      restore: vi.fn(async () => ({ status: 'authenticated' as const, session })),
    })
    const controller = createAuthController(adapter, { autoInit: false })
    await controller.init()
    expect(controller.getState()).toMatchObject({
      status: 'authenticated',
      phase: 'authenticated',
      user: { email: 'a@example.org' },
    })
    expect(controller.getState().pendingTotp).toBe(false)
  })

  it('registrazione in verifica conserva identity; cancelPendingAuth la annulla', async () => {
    const adapter = fakeAdapter({
      register: vi.fn(async () => ({ status: 'verification_required' as const })),
      cancelPendingAuth: vi.fn(async () => undefined),
      capabilities: () => ({ ...capabilities, registration: true }),
    })
    const controller = createAuthController(adapter, { autoInit: false })
    await controller.init()
    await controller.register({ email: 'nuova@example.org', password: 'pw' })
    expect(controller.getState()).toMatchObject({
      phase: 'pending_verification',
      pendingVerification: true,
      pendingIdentity: 'nuova@example.org',
    })
    await controller.cancelTotp()
    expect(controller.getState()).toMatchObject({
      phase: 'anonymous',
      pendingVerification: false,
      pendingIdentity: null,
    })
  })

  it('propaga gli eventi del provider tramite onAuthStateChange', async () => {
    let emit: ((value: AuthSession | null) => void) | null = null
    const adapter = fakeAdapter({
      onAuthStateChange: vi.fn(listener => {
        emit = listener
        return () => undefined
      }),
    })
    const controller = createAuthController(adapter, { autoInit: false })
    await controller.init()
    const fire = emit as unknown as (value: AuthSession | null) => void
    fire(session)
    expect(controller.getState().status).toBe('authenticated')
    fire(null)
    expect(controller.getState().status).toBe('anonymous')
  })
})
