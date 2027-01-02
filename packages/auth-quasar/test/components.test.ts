// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { Quasar } from 'quasar'
import { AuthError, type AuthAdapter, type AuthCapabilities, type AuthSession } from '@prinapo/auth-core'
import { configureAuth, useAuthStore } from '../src/store'
import { setAuthLocale } from '../src/i18n'
import AccountSecurity from '../src/components/AccountSecurity.vue'
import AuthLoginCard from '../src/components/AuthLoginCard.vue'
import RegisterCard from '../src/components/RegisterCard.vue'
import PasswordField from '../src/components/PasswordField.vue'

const capabilities: AuthCapabilities = {
  passwordLogin: true,
  totpLogin: true,
  totpEnrollment: true,
  passkeyLogin: true,
  passkeyRegistration: true,
  discoverablePasskey: true,
  passwordReset: true,
  changePassword: true,
  registration: true,
}

const session: AuthSession = { user: { id: 'u1', email: 'anna@example.org', displayName: 'Anna' } }

function fakeAdapter(overrides: Partial<AuthAdapter> = {}): AuthAdapter {
  return {
    id: 'fake',
    capabilities: () => capabilities,
    getSession: vi.fn(async () => null),
    loginWithPassword: vi.fn(async () => ({ status: 'authenticated' as const, session })),
    submitTotp: vi.fn(async () => ({ status: 'authenticated' as const, session })),
    register: vi.fn(async () => ({ status: 'authenticated' as const, session })),
    cancelPendingAuth: vi.fn(),
    requestPasswordReset: vi.fn(async () => undefined),
    resetPassword: vi.fn(async () => undefined),
    changePassword: vi.fn(async () => undefined),
    logout: vi.fn(async () => undefined),
    listPasskeys: vi.fn(async () => []),
    registerPasskey: vi.fn(async () => ({ id: 'pk1', label: 'Telefono' })),
    removePasskey: vi.fn(async () => undefined),
    listTotpFactors: vi.fn(async () => []),
    enrollTotp: vi.fn(async () => ({ factorId: 'f1', secret: 'SECRET', uri: 'otpauth://totp/x' })),
    verifyTotpEnrollment: vi.fn(async () => undefined),
    disableTotp: vi.fn(async () => undefined),
    ...overrides,
  }
}

async function prepare(overrides: Partial<AuthAdapter> = {}) {
  setActivePinia(createPinia())
  setAuthLocale('it')
  const adapter = fakeAdapter(overrides)
  configureAuth({ adapter, locale: 'it', autoInit: false })
  const store = useAuthStore()
  await store.controller.init()
  return adapter
}

function inputField(wrapper: VueWrapper, testId: string) {
  const direct = wrapper.find(`input[data-testid="${testId}"]`)
  if (direct.exists()) return direct
  const nested = wrapper.find(`[data-testid="${testId}"] input`)
  if (nested.exists()) return nested
  return wrapper.find(`[data-testid="${testId}"]`)
}

const mounted: VueWrapper[] = []

function mountComponent(component: Parameters<typeof mount>[0], props: Record<string, unknown> = {}) {
  const wrapper = mount(component, {
    props,
    attachTo: document.body,
    global: { plugins: [Quasar] },
  })
  mounted.push(wrapper)
  return wrapper
}

beforeEach(() => {
  document.body.innerHTML = ''
})

afterEach(() => {
  for (const wrapper of mounted.splice(0)) wrapper.unmount()
  document.body.innerHTML = ''
})

describe('AccountSecurity — passkey', () => {
  it("usa l'icona fingerprint e mostra l'errore inline se la passkey viene annullata", async () => {
    const registerPasskey = vi.fn(async () => {
      throw new AuthError('PASSKEY_CANCELLED', 'annullata')
    })
    const adapter = await prepare({ registerPasskey })
    const wrapper = mountComponent(AccountSecurity, { showLogout: false })
    await flushPromises()

    const addButton = wrapper.find('[data-testid="passkey-add"]')
    expect(addButton.exists()).toBe(true)
    const icon = addButton.find('.q-icon')
    expect(icon.exists()).toBe(true)
    expect(icon.text()).toBe('fingerprint')
    expect(addButton.text()).not.toContain('>passkey<')

    await inputField(wrapper, 'passkey-label').setValue('Telefono')
    await wrapper.find('[data-testid="passkey-add"]').trigger('click')
    await flushPromises()

    expect(adapter.registerPasskey).toHaveBeenCalledWith({ label: 'Telefono' })
    const inlineError = wrapper.find('[data-testid="passkey-error"]')
    expect(inlineError.exists()).toBe(true)
    expect(inlineError.text()).toContain('Operazione passkey annullata.')
  })

  it('dopo una registrazione riuscita aggiorna la lista e mostra il messaggio', async () => {
    let passkeys: Array<{ id: string; label: string; createdAt: string | null; lastUsedAt: string | null }> = []
    const registerPasskey = vi.fn(async () => {
      passkeys = [{ id: 'pk1', label: 'Telefono', createdAt: '2026-01-02T00:00:00.000Z', lastUsedAt: null }]
      return passkeys[0]!
    })
    await prepare({
      registerPasskey,
      listPasskeys: vi.fn(async () => passkeys),
    })
    const wrapper = mountComponent(AccountSecurity, { showLogout: false })
    await flushPromises()

    await inputField(wrapper, 'passkey-label').setValue('Telefono')
    await wrapper.find('[data-testid="passkey-add"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="passkeys-list"]').text()).toContain('Telefono')
    expect(wrapper.find('[data-testid="security-message"]').text()).toContain('Passkey aggiunta.')
    expect(wrapper.find('[data-testid="passkey-error"]').exists()).toBe(false)
  })
})

describe('AuthLoginCard — flusso TOTP', () => {
  it('dopo password + TOTP richiesto mostra lo step OTP e completa il login', async () => {
    const submitTotp = vi.fn(async () => ({ status: 'authenticated' as const, session }))
    const adapter = await prepare({
      loginWithPassword: vi.fn(async () => ({ status: 'totp_required' as const })),
      submitTotp,
    })
    const wrapper = mountComponent(AuthLoginCard)

    await inputField(wrapper, 'login-email').setValue('anna@example.org')
    await inputField(wrapper, 'login-password').setValue('segreta')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(adapter.loginWithPassword).toHaveBeenCalledWith({ email: 'anna@example.org', password: 'segreta' })
    const otpInput = inputField(wrapper, 'login-otp')
    expect(otpInput.exists()).toBe(true)

    await otpInput.setValue('123456')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(submitTotp).toHaveBeenCalledWith({ code: '123456' })
    expect(wrapper.emitted('authenticated')).toBeTruthy()
  })

  it('TOTP ripristinato: chiede conferma prima del codice e permette di cambiare account', async () => {
    const cancelPendingAuth = vi.fn(async () => undefined)
    await prepare({
      restore: vi.fn(async () => ({
        status: 'totp_required' as const,
        identity: 'anna@example.org',
      })),
      cancelPendingAuth,
    })
    const wrapper = mountComponent(AuthLoginCard)
    await flushPromises()

    // Non mostra direttamente il campo OTP: prima la conferma.
    expect(wrapper.find('[data-testid="login-resume"]').exists()).toBe(true)
    expect(inputField(wrapper, 'login-otp').exists()).toBe(false)
    expect(wrapper.text()).toContain('anna@example.org')

    await wrapper.find('[data-testid="login-resume-confirm"]').trigger('click')
    await flushPromises()
    expect(inputField(wrapper, 'login-otp').exists()).toBe(true)

    await wrapper.find('[data-testid="login-back"]').trigger('click')
    await flushPromises()
    expect(cancelPendingAuth).toHaveBeenCalledTimes(1)
    expect(inputField(wrapper, 'login-email').exists()).toBe(true)
  })

  it('TOTP ripristinato: Cambia account annulla la sessione in sospeso', async () => {
    const cancelPendingAuth = vi.fn(async () => undefined)
    await prepare({
      restore: vi.fn(async () => ({
        status: 'totp_required' as const,
        identity: 'anna@example.org',
      })),
      cancelPendingAuth,
    })
    const wrapper = mountComponent(AuthLoginCard)
    await flushPromises()
    await wrapper.find('[data-testid="login-change-account"]').trigger('click')
    await flushPromises()
    expect(cancelPendingAuth).toHaveBeenCalledTimes(1)
    expect(inputField(wrapper, 'login-email').exists()).toBe(true)
    expect((inputField(wrapper, 'login-email').element as HTMLInputElement).value).toBe('')
  })

  it("il pulsante indietro annulla anche il login in sospeso nell'adapter", async () => {
    const cancelPendingAuth = vi.fn()
    await prepare({
      loginWithPassword: vi.fn(async () => ({ status: 'totp_required' as const })),
      cancelPendingAuth,
    })
    const wrapper = mountComponent(AuthLoginCard)

    await inputField(wrapper, 'login-email').setValue('anna@example.org')
    await inputField(wrapper, 'login-password').setValue('segreta')
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(inputField(wrapper, 'login-otp').exists()).toBe(true)

    await wrapper.find('[data-testid="login-back"]').trigger('click')
    await flushPromises()

    expect(cancelPendingAuth).toHaveBeenCalled()
    expect(inputField(wrapper, 'login-email').exists()).toBe(true)
  })
})

describe('RegisterCard', () => {
  it("invia nome, email, password e displayName all'adapter", async () => {
    const register = vi.fn(async () => ({ status: 'authenticated' as const, session }))
    await prepare({ register })
    const wrapper = mountComponent(RegisterCard)

    await inputField(wrapper, 'register-name').setValue('Anna Rossi')
    await inputField(wrapper, 'register-email').setValue('Anna@Example.org')
    await inputField(wrapper, 'register-password').setValue('Password-lunga-2026!')
    await inputField(wrapper, 'register-confirm').setValue('Password-lunga-2026!')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(register).toHaveBeenCalledWith({
      email: 'anna@example.org',
      password: 'Password-lunga-2026!',
      displayName: 'Anna Rossi',
    })
    expect(wrapper.emitted('registered')?.[0]?.[0]).toMatchObject({ status: 'authenticated' })
  })

  it('con verifica email richiesta mostra il messaggio dedicato', async () => {
    await prepare({ register: vi.fn(async () => ({ status: 'verification_required' as const })) })
    const wrapper = mountComponent(RegisterCard)

    await inputField(wrapper, 'register-name').setValue('Anna Rossi')
    await inputField(wrapper, 'register-email').setValue('anna@example.org')
    await inputField(wrapper, 'register-password').setValue('Password-lunga-2026!')
    await inputField(wrapper, 'register-confirm').setValue('Password-lunga-2026!')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(wrapper.find('[data-testid="register-success"]').text()).toContain('email di verifica')
  })

  it("password troppo corta: errore locale senza chiamare l'adapter", async () => {
    const register = vi.fn()
    await prepare({ register })
    const wrapper = mountComponent(RegisterCard)

    await inputField(wrapper, 'register-name').setValue('Anna Rossi')
    await inputField(wrapper, 'register-email').setValue('anna@example.org')
    await inputField(wrapper, 'register-password').setValue('corta')
    await inputField(wrapper, 'register-confirm').setValue('corta')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(register).not.toHaveBeenCalled()
    expect(wrapper.find('[data-testid="register-error"]').text()).toContain('almeno 12 caratteri')
  })
})

describe('PasswordField', () => {
  it('mostra/nasconde la password', async () => {
    const wrapper = mountComponent(PasswordField, { modelValue: 'segreta', label: 'Password' })
    const input = wrapper.find('input')
    expect(input.attributes('type')).toBe('password')
    await wrapper.find('button').trigger('click')
    expect(wrapper.find('input').attributes('type')).toBe('text')
  })
})
