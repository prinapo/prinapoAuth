import { shallowRef, type ShallowRef } from 'vue'

export type AuthLocale = 'it' | 'en'

const it: Record<string, string> = {
  'login.title': 'Accedi',
  'login.subtitle': 'Inserisci le tue credenziali per continuare.',
  'login.email': 'Email',
  'login.password': 'Password',
  'login.submit': 'Entra',
  'login.submitting': 'Accesso in corso…',
  'login.totpTitle': 'Verifica in due passaggi',
  'login.totpHint': 'Inserisci il codice a 6 cifre della tua app di autenticazione.',
  'login.otp': 'Codice di verifica',
  'login.verify': 'Verifica',
  'login.verifying': 'Verifica in corso…',
  'login.back': 'Torna indietro',
  'login.passkey': 'Accedi con impronta / Face ID',
  'login.passkeyEmailRequired': 'Inserisci la tua email prima di usare la passkey.',
  'login.forgot': 'Password dimenticata?',
  'login.emailRequired': 'Inserisci la tua email.',
  'login.passwordRequired': 'Inserisci la password.',
  'login.otpRequired': 'Inserisci il codice di verifica.',
  'login.showPassword': 'Mostra password',
  'login.hidePassword': 'Nascondi password',
  'login.capsLock': 'Blocca maiuscolo attivo',
  'login.or': 'oppure',

  'forgot.title': 'Recupera la password',
  'forgot.subtitle': 'Ti invieremo un link per reimpostarla.',
  'forgot.submit': 'Invia il link',
  'forgot.sending': 'Invio in corso…',
  'forgot.sent': 'Se l’indirizzo è registrato, riceverai un’email con le istruzioni.',
  'forgot.back': 'Torna al login',

  'reset.title': 'Nuova password',
  'reset.subtitle': 'Scegli una password lunga e difficile da indovinare.',
  'reset.newPassword': 'Nuova password',
  'reset.confirmPassword': 'Conferma password',
  'reset.submit': 'Aggiorna password',
  'reset.saving': 'Aggiornamento in corso…',
  'reset.success': 'Password aggiornata. Ora puoi accedere.',
  'reset.back': 'Vai al login',
  'reset.missingToken': 'Il link di recupero non è valido o è scaduto.',
  'reset.passwordMismatch': 'Le due password non coincidono.',
  'reset.tooShort': 'La password deve avere almeno {min} caratteri.',
  'reset.invalid': 'Impossibile aggiornare la password.',

  'security.title': 'Sicurezza account',
  'security.subtitle': 'Gestisci password, verifica in due passaggi e passkey.',
  'security.passwordSection': 'Password',
  'security.currentPassword': 'Password attuale',
  'security.newPassword': 'Nuova password',
  'security.confirmPassword': 'Conferma nuova password',
  'security.changePassword': 'Cambia password',
  'security.passwordChanged': 'Password aggiornata.',
  'security.totpSection': 'Verifica in due passaggi (TOTP)',
  'security.totpHint': 'Aggiungi un’app di autenticazione come secondo fattore.',
  'security.totpManagedByBackend':
    'La verifica in due passaggi è gestita dal backend: chiedi a un amministratore per attivarla o disattivarla.',
  'security.enableTotp': 'Attiva TOTP',
  'security.disableTotp': 'Disattiva',
  'security.totpSecret': 'Chiave segreta',
  'security.totpQrAlt': 'Codice QR per configurare l’app di autenticazione',
  'security.totpCode': 'Codice a 6 cifre',
  'security.verify': 'Verifica e attiva',
  'security.totpEnabled': 'TOTP attivato.',
  'security.totpDisabled': 'TOTP disattivato.',
  'security.passkeysSection': 'Passkey',
  'security.passkeyLabel': 'Nome del dispositivo (facoltativo)',
  'security.addPasskey': 'Aggiungi passkey',
  'security.noPasskeys': 'Nessuna passkey registrata.',
  'security.remove': 'Rimuovi',
  'security.lastUsed': 'Ultimo utilizzo',
  'security.createdAt': 'Creata il',
  'security.passkeyAdded': 'Passkey aggiunta.',
  'security.passkeyRemoved': 'Passkey rimossa.',
  'security.logout': 'Esci',
  'security.loading': 'Caricamento…',
  'security.unsupported': 'Nessuna funzione di sicurezza disponibile per questo account.',

  'strength.label': 'Robustezza password',
  'strength.0': 'Molto debole',
  'strength.1': 'Debole',
  'strength.2': 'Media',
  'strength.3': 'Forte',
  'strength.4': 'Molto forte',

  'errors.INVALID_CREDENTIALS': 'Email o password non corrette.',
  'errors.TOTP_REQUIRED': 'Inserisci il codice di verifica.',
  'errors.TOTP_INVALID': 'Codice di verifica non valido o scaduto.',
  'errors.PASSKEY_UNAVAILABLE': 'Passkey non disponibili su questo dispositivo.',
  'errors.PASSKEY_CANCELLED': 'Operazione passkey annullata.',
  'errors.PASSKEY_FAILED': 'Accesso con passkey non riuscito. Riprova o usa la password.',
  'errors.PASSKEY_NOT_FOUND': 'Nessuna passkey trovata per questo account.',
  'errors.WEAK_PASSWORD': 'La password scelta è troppo debole.',
  'errors.RATE_LIMITED': 'Troppi tentativi. Attendi qualche minuto e riprova.',
  'errors.NETWORK': 'Impossibile contattare il server. Controlla la connessione e riprova.',
  'errors.SERVER_ERROR': 'Il server ha risposto con un errore. Riprova più tardi.',
  'errors.SESSION_EXPIRED': 'La sessione è scaduta. Accedi di nuovo.',
  'errors.INVALID_TOKEN': 'Link o token non validi o scaduti.',
  'errors.NOT_AUTHENTICATED': 'Devi accedere per continuare.',
  'errors.FORBIDDEN': 'Non hai i permessi per questa operazione.',
  'errors.UNSUPPORTED': 'Funzione non disponibile per questo tipo di account.',
  'errors.UNKNOWN': 'Si è verificato un errore. Riprova.',
}

const en: Record<string, string> = {
  'login.title': 'Sign in',
  'login.subtitle': 'Enter your credentials to continue.',
  'login.email': 'Email',
  'login.password': 'Password',
  'login.submit': 'Sign in',
  'login.submitting': 'Signing in…',
  'login.totpTitle': 'Two-step verification',
  'login.totpHint': 'Enter the 6-digit code from your authenticator app.',
  'login.otp': 'Verification code',
  'login.verify': 'Verify',
  'login.verifying': 'Verifying…',
  'login.back': 'Go back',
  'login.passkey': 'Sign in with fingerprint / Face ID',
  'login.passkeyEmailRequired': 'Enter your email before using a passkey.',
  'login.forgot': 'Forgot password?',
  'login.emailRequired': 'Enter your email.',
  'login.passwordRequired': 'Enter your password.',
  'login.otpRequired': 'Enter the verification code.',
  'login.showPassword': 'Show password',
  'login.hidePassword': 'Hide password',
  'login.capsLock': 'Caps Lock is on',
  'login.or': 'or',

  'forgot.title': 'Reset your password',
  'forgot.subtitle': 'We will email you a link to reset it.',
  'forgot.submit': 'Send link',
  'forgot.sending': 'Sending…',
  'forgot.sent': 'If the address is registered, you will receive an email with instructions.',
  'forgot.back': 'Back to sign in',

  'reset.title': 'New password',
  'reset.subtitle': 'Choose a long password that is hard to guess.',
  'reset.newPassword': 'New password',
  'reset.confirmPassword': 'Confirm password',
  'reset.submit': 'Update password',
  'reset.saving': 'Updating…',
  'reset.success': 'Password updated. You can now sign in.',
  'reset.back': 'Go to sign in',
  'reset.missingToken': 'The recovery link is invalid or expired.',
  'reset.passwordMismatch': 'The two passwords do not match.',
  'reset.tooShort': 'Password must be at least {min} characters long.',
  'reset.invalid': 'Could not update the password.',

  'security.title': 'Account security',
  'security.subtitle': 'Manage password, two-step verification and passkeys.',
  'security.passwordSection': 'Password',
  'security.currentPassword': 'Current password',
  'security.newPassword': 'New password',
  'security.confirmPassword': 'Confirm new password',
  'security.changePassword': 'Change password',
  'security.passwordChanged': 'Password updated.',
  'security.totpSection': 'Two-step verification (TOTP)',
  'security.totpHint': 'Add an authenticator app as a second factor.',
  'security.totpManagedByBackend':
    'Two-step verification is managed by the backend: ask an administrator to enable or disable it.',
  'security.enableTotp': 'Enable TOTP',
  'security.disableTotp': 'Disable',
  'security.totpSecret': 'Secret key',
  'security.totpQrAlt': 'QR code to configure your authenticator app',
  'security.totpCode': '6-digit code',
  'security.verify': 'Verify and enable',
  'security.totpEnabled': 'TOTP enabled.',
  'security.totpDisabled': 'TOTP disabled.',
  'security.passkeysSection': 'Passkeys',
  'security.passkeyLabel': 'Device name (optional)',
  'security.addPasskey': 'Add passkey',
  'security.noPasskeys': 'No passkey registered.',
  'security.remove': 'Remove',
  'security.lastUsed': 'Last used',
  'security.createdAt': 'Created on',
  'security.passkeyAdded': 'Passkey added.',
  'security.passkeyRemoved': 'Passkey removed.',
  'security.logout': 'Sign out',
  'security.loading': 'Loading…',
  'security.unsupported': 'No security feature available for this account.',

  'strength.label': 'Password strength',
  'strength.0': 'Very weak',
  'strength.1': 'Weak',
  'strength.2': 'Medium',
  'strength.3': 'Strong',
  'strength.4': 'Very strong',

  'errors.INVALID_CREDENTIALS': 'Incorrect email or password.',
  'errors.TOTP_REQUIRED': 'Enter the verification code.',
  'errors.TOTP_INVALID': 'Invalid or expired verification code.',
  'errors.PASSKEY_UNAVAILABLE': 'Passkeys are not available on this device.',
  'errors.PASSKEY_CANCELLED': 'Passkey operation cancelled.',
  'errors.PASSKEY_FAILED': 'Passkey sign-in failed. Try again or use your password.',
  'errors.PASSKEY_NOT_FOUND': 'No passkey found for this account.',
  'errors.WEAK_PASSWORD': 'The chosen password is too weak.',
  'errors.RATE_LIMITED': 'Too many attempts. Wait a few minutes and try again.',
  'errors.NETWORK': 'Cannot reach the server. Check your connection and try again.',
  'errors.SERVER_ERROR': 'The server returned an error. Try again later.',
  'errors.SESSION_EXPIRED': 'Your session has expired. Sign in again.',
  'errors.INVALID_TOKEN': 'Invalid or expired link or token.',
  'errors.NOT_AUTHENTICATED': 'You need to sign in to continue.',
  'errors.FORBIDDEN': 'You do not have permission for this operation.',
  'errors.UNSUPPORTED': 'Feature not available for this account type.',
  'errors.UNKNOWN': 'Something went wrong. Try again.',
}

const dictionaries: Record<AuthLocale, Record<string, string>> = { it, en }
const currentLocale = shallowRef<AuthLocale>('it')

export function setAuthLocale(locale: AuthLocale): void {
  currentLocale.value = locale
}

export function setAuthMessages(locale: AuthLocale, overrides: Record<string, string>): void {
  dictionaries[locale] = { ...dictionaries[locale], ...overrides }
}

export function useAuthI18n(): {
  locale: ShallowRef<AuthLocale>
  t: (key: string, params?: Record<string, string | number>) => string
} {
  const t = (key: string, params?: Record<string, string | number>): string => {
    const template = dictionaries[currentLocale.value][key] ?? it[key] ?? key
    if (!params) return template
    return template.replace(/\{(\w+)\}/g, (_match, name: string) => String(params[name] ?? `{${name}}`))
  }
  return { locale: currentLocale, t }
}

export function authErrorMessage(t: (key: string) => string, code: string | null | undefined): string {
  if (!code) return ''
  return t(`errors.${code}`)
}
