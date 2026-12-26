// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'

const prefs = vi.hoisted(() => new Map<string, string>())
const biometric = vi.hoisted(() => ({
  isAvailable: true,
  checkBiometry: vi.fn(async () => ({ isAvailable: true })),
  authenticate: vi.fn(async () => undefined),
  addResumeListener: vi.fn(() => ({ remove: vi.fn() })),
}))
const native = vi.hoisted(() => ({ value: true }))

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => native.value },
}))
vi.mock('@capacitor/preferences', () => ({
  Preferences: {
    get: vi.fn(async ({ key }: { key: string }) => ({ value: prefs.get(key) ?? null })),
    set: vi.fn(async ({ key, value }: { key: string; value: string }) => {
      prefs.set(key, value)
    }),
  },
}))
vi.mock('@aparajita/capacitor-biometric-auth', () => ({ BiometricAuth: biometric }))

import { createApp, defineComponent, h, nextTick, ref } from 'vue'
import {
  PrinapoBiometricLock,
  biometricAvailable,
  configureBiometric,
  disableBiometric,
  enableBiometric,
  isBiometricEnabled,
  isBiometricPlatform,
  unlockWithBiometric,
  useBiometricLock,
} from '../src/index'

function flush(): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, 0))
}

describe('@prinapo/auth-capacitor — funzioni', () => {
  beforeEach(() => {
    prefs.clear()
    native.value = true
    biometric.authenticate.mockReset()
    biometric.authenticate.mockResolvedValue(undefined)
    configureBiometric({ storageKey: 'test.biometric' })
  })

  it('su web non fa nulla e non risulta disponibile', async () => {
    native.value = false
    expect(isBiometricPlatform()).toBe(false)
    expect(await biometricAvailable()).toBe(false)
    expect(await enableBiometric('u1')).toBe(false)
    await expect(unlockWithBiometric()).rejects.toThrow('biometricNotAvailable')
    expect(biometric.authenticate).not.toHaveBeenCalled()
  })

  it("abilita solo dopo il prompt del dispositivo e lega il flag all'utente", async () => {
    expect(await isBiometricEnabled('u1')).toBe(false)
    expect(await enableBiometric('u1')).toBe(true)
    expect(biometric.authenticate).toHaveBeenCalledWith(expect.objectContaining({ allowDeviceCredential: false }))
    expect(prefs.get('test.biometric')).toBe('{"enabled":true,"uid":"u1"}')
    expect(await isBiometricEnabled('u1')).toBe(true)
    expect(await isBiometricEnabled('u2')).toBe(false)
    await disableBiometric()
    expect(await isBiometricEnabled('u1')).toBe(false)
  })

  it('se il prompt di attivazione fallisce non salva nulla', async () => {
    biometric.authenticate.mockRejectedValueOnce(Object.assign(new Error('annullato'), { code: 'userCancel' }))
    await expect(enableBiometric('u1')).rejects.toThrow('annullato')
    expect(await isBiometricEnabled()).toBe(false)
  })

  it('unlockWithBiometric consente anche il credenziale del dispositivo', async () => {
    await expect(unlockWithBiometric('Sblocca')).resolves.toBe(true)
    expect(biometric.authenticate).toHaveBeenCalledWith(
      expect.objectContaining({ reason: 'Sblocca', allowDeviceCredential: true }),
    )
  })
})

describe('useBiometricLock', () => {
  beforeEach(() => {
    prefs.clear()
    native.value = true
    biometric.authenticate.mockReset()
    biometric.authenticate.mockResolvedValue(undefined)
    configureBiometric({ storageKey: 'test.lock.biometric' })
  })

  it("si blocca all'avvio se l'utente ha attivato la biometria, poi si sblocca", async () => {
    prefs.set('test.lock.biometric', JSON.stringify({ enabled: true, uid: 'u1' }))
    let api: ReturnType<typeof useBiometricLock> | null = null
    const Comp = defineComponent({
      setup() {
        api = useBiometricLock({ isAuthenticated: () => true, uid: () => 'u1', native: true })
        return () => h('div')
      },
    })
    const el = document.createElement('div')
    const app = createApp(Comp)
    app.mount(el)
    await flush()
    await nextTick()
    expect(api!.locked.value).toBe(true)
    await api!.unlock()
    expect(api!.locked.value).toBe(false)
    expect(biometric.authenticate).toHaveBeenCalledWith(expect.objectContaining({ allowDeviceCredential: true }))
    app.unmount()
  })

  it("non si blocca se non c'è sessione o l'utente è diverso", async () => {
    prefs.set('test.lock.biometric', JSON.stringify({ enabled: true, uid: 'u1' }))
    let api: ReturnType<typeof useBiometricLock> | null = null
    const authenticated = ref(false)
    const Comp = defineComponent({
      setup() {
        api = useBiometricLock({ isAuthenticated: authenticated, uid: () => 'u1', native: true })
        return () => h('div')
      },
    })
    const app = createApp(Comp)
    app.mount(document.createElement('div'))
    await flush()
    expect(api!.locked.value).toBe(false)
    app.unmount()
  })
})

describe('PrinapoBiometricLock', () => {
  it('mostra titolo/errore e emette unlock/logout', async () => {
    const onUnlock = vi.fn()
    const onLogout = vi.fn()
    const el = document.createElement('div')
    const app = createApp(() =>
      h(PrinapoBiometricLock, {
        title: 'Sblocco biometrico',
        error: 'Errore biometrico',
        onUnlock,
        onLogout,
      }),
    )
    app.mount(el)
    expect(el.textContent).toContain('Sblocco biometrico')
    expect(el.textContent).toContain('Errore biometrico')
    ;(el.querySelector('[data-testid="biometric-unlock"]') as HTMLButtonElement).click()
    ;(el.querySelector('[data-testid="biometric-logout"]') as HTMLButtonElement).click()
    expect(onUnlock).toHaveBeenCalledTimes(1)
    expect(onLogout).toHaveBeenCalledTimes(1)
    app.unmount()
  })
})
