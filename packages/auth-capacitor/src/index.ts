// Sblocco biometrico LOCALE per app Capacitor.
//
// Non è un fattore di autenticazione: la sessione server (Supabase/Directus)
// esiste già; qui si aggiunge solo un gate locale che chiede impronta/Face ID
// all'apertura dell'app. Nessun segreto viene salvato: nelle Preferences
// native vive solo { enabled, uid }. Se la sessione è scaduta, l'app usa il
// normale flusso di login (password/passkey/TOTP).
import { Capacitor } from '@capacitor/core'
import { Preferences } from '@capacitor/preferences'
import { BiometricAuth } from '@aparajita/capacitor-biometric-auth'
import { computed, defineComponent, h, onMounted, onUnmounted, ref, toValue, type MaybeRefOrGetter } from 'vue'

export interface BiometricOptions {
  /** Chiave nelle Preferences native (default: prinapo.auth.biometric). */
  storageKey?: string
  /** true (default) consente anche il PIN/password del dispositivo come fallback. */
  allowDeviceCredential?: boolean
}

let storageKey = 'prinapo.auth.biometric'
let allowDeviceCredential = true

/** Configurazione applicativa (opzionale), da chiamare prima dell'uso. */
export function configureBiometric(options: BiometricOptions = {}): void {
  if (options.storageKey) storageKey = options.storageKey
  if (typeof options.allowDeviceCredential === 'boolean') {
    allowDeviceCredential = options.allowDeviceCredential
  }
}

export function isBiometricPlatform(): boolean {
  try {
    return Capacitor.isNativePlatform()
  } catch {
    return false
  }
}

interface StoredPreference {
  enabled: boolean
  uid: string | null
}

async function readPref(): Promise<StoredPreference> {
  try {
    const { value } = await Preferences.get({ key: storageKey })
    if (!value) return { enabled: false, uid: null }
    const parsed = JSON.parse(value) as Partial<StoredPreference>
    return {
      enabled: parsed.enabled === true,
      uid: typeof parsed.uid === 'string' ? parsed.uid : null,
    }
  } catch {
    return { enabled: false, uid: null }
  }
}

async function writePref(enabled: boolean, uid: string | null): Promise<void> {
  await Preferences.set({
    key: storageKey,
    value: JSON.stringify({ enabled, uid }),
  })
}

function isCancelled(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code ?? ''
  const message = String((error as { message?: string } | null)?.message ?? '')
  return /userCancel|userFallback|cancel/i.test(`${code} ${message}`)
}

/** Biometria disponibile e attiva sul dispositivo (no-op su web). */
export async function biometricAvailable(): Promise<boolean> {
  if (!isBiometricPlatform()) return false
  try {
    const info = await BiometricAuth.checkBiometry()
    return info.isAvailable === true
  } catch {
    return false
  }
}

/** Lo sblocco biometrico è abilitato per questo utente? */
export async function isBiometricEnabled(uid?: string | null): Promise<boolean> {
  const pref = await readPref()
  return pref.enabled && (!uid || pref.uid === uid)
}

/**
 * Abilita lo sblocco biometrico dopo un prompt di conferma del dispositivo.
 * Lancia in caso di errore/annullamento: in quel caso non viene salvato nulla.
 */
export async function enableBiometric(
  uid: string | null,
  reason = 'Autenticati per abilitare lo sblocco biometrico',
): Promise<boolean> {
  if (!isBiometricPlatform()) return false
  await BiometricAuth.authenticate({ reason, allowDeviceCredential: false })
  await writePref(true, uid ?? null)
  return true
}

export async function disableBiometric(): Promise<void> {
  await writePref(false, null)
}

/**
 * Chiede lo sblocco biometrico. Restituisce true se superato; lancia con
 * `code` (es. biometryLockout, userCancel) in caso di errore o annullamento.
 * Il chiamante decide se restare bloccato o uscire.
 */
export async function unlockWithBiometric(reason = 'Sblocca l’app'): Promise<true> {
  if (!isBiometricPlatform()) throw new Error('biometricNotAvailable')
  try {
    await BiometricAuth.authenticate({
      reason,
      allowDeviceCredential,
      cancelTitle: 'Annulla',
    })
  } catch (error) {
    if (isCancelled(error)) throw error
    throw error
  }
  return true
}

/**
 * Se le biometrie spariscono mentre l'app è attiva (nuova registrazione,
 * rimozione impronte), disabilita lo sblocco per non lasciare l'app bloccata.
 */
export async function watchBiometricChange(onChange?: (changed: boolean) => void): Promise<unknown> {
  if (!isBiometricPlatform()) return null
  try {
    return await BiometricAuth.addResumeListener(info => {
      if (info.isAvailable !== true) {
        disableBiometric().catch(() => {})
        onChange?.(true)
      }
    })
  } catch {
    return null
  }
}

export interface UseBiometricLockOptions {
  /** true se la sessione auth è valida (es. authStore.isAuthenticated). */
  isAuthenticated: MaybeRefOrGetter<boolean>
  /** uid/id dell'utente corrente (es. userStore.user?.uid). */
  uid: MaybeRefOrGetter<string | null | undefined>
  /** Forza il comportamento nativo nei test; default: Capacitor.isNativePlatform(). */
  native?: boolean
}

/**
 * Gate locale: restituisce `locked=true` se all'apertura la sessione è attiva
 * e l'utente ha abilitato la biometria. Va montato con overlay di blocco.
 */
export function useBiometricLock(options: UseBiometricLockOptions) {
  const native = options.native ?? isBiometricPlatform()
  const locked = ref(false)
  const unlocking = ref(false)
  const error = ref('')
  const isAuthenticated = computed(() => toValue(options.isAuthenticated))
  const uid = computed(() => toValue(options.uid) ?? null)

  async function shouldLock(): Promise<boolean> {
    if (!native) return false
    if (!isAuthenticated.value || !uid.value) return false
    return isBiometricEnabled(uid.value)
  }

  async function maybeLock(): Promise<void> {
    try {
      locked.value = await shouldLock()
    } catch {
      locked.value = false
    }
  }

  async function unlock(): Promise<void> {
    if (unlocking.value) return
    unlocking.value = true
    error.value = ''
    try {
      await unlockWithBiometric()
      locked.value = false
    } catch (e) {
      error.value = (e as { message?: string } | null)?.message ?? String(e)
    } finally {
      unlocking.value = false
    }
  }

  function lockNow(): void {
    locked.value = native && isAuthenticated.value && Boolean(uid.value)
  }

  let handle: unknown = null
  onMounted(() => {
    void maybeLock()
    if (native) {
      watchBiometricChange(() => {
        locked.value = false
      }).then(h => {
        handle = h
      })
    }
  })
  onUnmounted(() => {
    const maybeRemovable = handle as { remove?: () => void } | null
    maybeRemovable?.remove?.()
  })

  return { locked, unlocking, error, maybeLock, unlock, lockNow }
}

/** Stato e azioni per il toggle "Sblocco biometrico" nel profilo. */
export function useBiometricSettings(uid: MaybeRefOrGetter<string | null | undefined>) {
  const available = ref(isBiometricPlatform())
  const enabled = ref(false)
  const busy = ref(false)
  const error = ref('')
  const uidRef = computed(() => toValue(uid) ?? null)

  async function refresh(): Promise<void> {
    if (!available.value) return
    enabled.value = await isBiometricEnabled(uidRef.value)
  }

  async function enable(): Promise<void> {
    busy.value = true
    error.value = ''
    try {
      const ok = await enableBiometric(uidRef.value)
      enabled.value = ok
      if (!ok) error.value = 'biometricUnavailable'
    } catch (e) {
      error.value = (e as { message?: string } | null)?.message ?? String(e)
      throw e
    } finally {
      busy.value = false
    }
  }

  async function disable(): Promise<void> {
    busy.value = true
    error.value = ''
    try {
      await disableBiometric()
      enabled.value = false
    } finally {
      busy.value = false
    }
  }

  onMounted(() => {
    void refresh()
  })

  return { available, enabled, busy, error, refresh, enable, disable }
}

const overlayStyle =
  'position:fixed;inset:0;z-index:10000;background:#121212;color:#fff;display:flex;align-items:center;justify-content:center;padding:24px;'
const cardStyle = 'max-width:320px;width:100%;text-align:center;font-family:system-ui,sans-serif;'
const titleStyle = 'font-size:1.25rem;font-weight:600;margin:0 0 8px;'
const textStyle = 'font-size:0.95rem;opacity:0.8;margin:0 0 16px;'
const buttonStyle =
  'display:block;width:100%;border:0;border-radius:10px;padding:12px 16px;font-size:1rem;font-weight:600;cursor:pointer;margin-top:10px;'
const primaryStyle = `${buttonStyle}background:#1976d2;color:#fff;`
const secondaryStyle = `${buttonStyle}background:transparent;color:#bdbdbd;`

/**
 * Overlay di blocco biometrico (senza dipendenze Quasar). Usa lo slot
 * default per personalizzare la UI; altrimenti mostra il layout di default.
 */
export const PrinapoBiometricLock = defineComponent({
  name: 'PrinapoBiometricLock',
  props: {
    title: { type: String, default: 'Sblocco biometrico' },
    subtitle: { type: String, default: 'Autenticati con impronta o volto per continuare.' },
    unlockLabel: { type: String, default: 'Sblocca' },
    unlockingLabel: { type: String, default: 'Verifica in corso…' },
    logoutLabel: { type: String, default: 'Esci' },
    error: { type: String, default: '' },
    unlocking: { type: Boolean, default: false },
    showLogout: { type: Boolean, default: true },
  },
  emits: ['unlock', 'logout'],
  setup(props, { emit, slots }) {
    return () => {
      if (slots.default) {
        return slots.default({
          unlock: () => emit('unlock'),
          logout: () => emit('logout'),
          error: props.error,
          unlocking: props.unlocking,
        })
      }
      return h(
        'div',
        {
          role: 'dialog',
          'aria-modal': 'true',
          'aria-label': props.title,
          style: overlayStyle,
          'data-testid': 'biometric-lock',
        },
        [
          h('div', { style: cardStyle }, [
            h('h2', { style: titleStyle }, props.title),
            h('p', { style: textStyle }, props.subtitle),
            props.error ? h('p', { role: 'alert', style: 'color:#ff8a80;margin:0 0 12px;' }, props.error) : null,
            h(
              'button',
              {
                type: 'button',
                style: primaryStyle,
                disabled: props.unlocking,
                'data-testid': 'biometric-unlock',
                onClick: () => emit('unlock'),
              },
              props.unlocking ? props.unlockingLabel : props.unlockLabel,
            ),
            props.showLogout
              ? h(
                  'button',
                  {
                    type: 'button',
                    style: secondaryStyle,
                    'data-testid': 'biometric-logout',
                    onClick: () => emit('logout'),
                  },
                  props.logoutLabel,
                )
              : null,
          ]),
        ],
      )
    }
  },
})
