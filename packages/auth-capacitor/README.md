# @prinapo/auth-capacitor

Sblocco biometrico **locale** per app Capacitor. Non è un fattore di autenticazione: aggiunge un gate (impronta/Face ID) sopra una sessione già esistente.

- Funzioni: `biometricAvailable`, `isBiometricEnabled`, `enableBiometric`, `disableBiometric`, `unlockWithBiometric`, `watchBiometricChange`.
- Configurazione: `configureBiometric({ storageKey, allowDeviceCredential })`.
- Composable: `useBiometricLock({ isAuthenticated, uid })` e `useBiometricSettings(uid)`.
- Componente senza dipendenze Quasar: `PrinapoBiometricLock` (overlay, slot personalizzabile).
- Nessun segreto salvato: nelle Preferences native vive solo `{ enabled, uid }`.
- Su web tutte le funzioni sono no-op e `isBiometricPlatform()` è `false`.

```ts
import {
  configureBiometric,
  useBiometricLock,
  useBiometricSettings,
  PrinapoBiometricLock,
} from '@prinapo/auth-capacitor'

configureBiometric({ storageKey: 'miaapp.auth.biometric' })

const lock = useBiometricLock({
  isAuthenticated: computed(() => authStore.isAuthenticated),
  uid: computed(() => userStore.user?.uid ?? null),
})

const bio = useBiometricSettings(() => userStore.user?.uid ?? null)
```

È un gate locale: la sessione server deve essere già valida; se è scaduta si rifà il login normale. Non è MFA e non sostituisce TOTP/passkey. Vedi il README principale per l'uso completo.
