import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { AuthAdapter, AuthCapabilities, AuthSession } from '@prinapo/auth-core'
import { configureAuth, useAuthStore } from '../src/store'

const capabilities: AuthCapabilities = {
  passwordLogin: true,
  totpLogin: true,
  totpEnrollment: false,
  passkeyLogin: false,
  passkeyRegistration: false,
  discoverablePasskey: false,
  passwordReset: true,
  changePassword: true,
  registration: false,
}

const session: AuthSession = { user: { id: 'u1', email: 'a@example.org', displayName: 'Anna' } }

function fakeAdapter(): AuthAdapter {
  return {
    id: 'fake',
    capabilities: () => capabilities,
    getSession: vi.fn(async () => null),
    loginWithPassword: vi.fn(async () => ({ status: 'authenticated' as const, session })),
    requestPasswordReset: vi.fn(async () => undefined),
    resetPassword: vi.fn(async () => undefined),
    changePassword: vi.fn(async () => undefined),
    logout: vi.fn(async () => undefined),
  }
}

describe('store Quasar', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('espone stato reattivo e azioni del controller', async () => {
    configureAuth({ adapter: fakeAdapter(), autoInit: false })
    const store = useAuthStore()
    expect(store.status).toBe('loading')
    expect(store.capabilities.totpEnrollment).toBe(false)
    await store.controller.init()
    expect(store.status).toBe('anonymous')
    await store.loginWithPassword('a@example.org', 'pw')
    expect(store.isAuthenticated).toBe(true)
    expect(store.user?.displayName).toBe('Anna')
    await store.logout()
    expect(store.isAuthenticated).toBe(false)
  })

  it('cancelTotp azzera lo stato TOTP in sospeso', async () => {
    const adapter = fakeAdapter()
    vi.mocked(adapter.loginWithPassword).mockResolvedValue({ status: 'totp_required' })
    configureAuth({ adapter, autoInit: false })
    const store = useAuthStore()
    await store.controller.init()
    await store.loginWithPassword('a@example.org', 'pw')
    expect(store.pendingTotp).toBe(true)
    expect(store.pendingOrigin).toBe('login')
    expect(store.pendingIdentity).toBe('a@example.org')
    await store.cancelTotp()
    expect(store.pendingTotp).toBe(false)
    expect(store.pendingOrigin).toBeNull()
    expect(store.pendingIdentity).toBeNull()
  })
})
