# @prinapo/auth-capacitor

Sblocco biometrico **locale** per app Capacitor. Non è un fattore di autenticazione: aggiunge un gate (impronta/Face ID) sopra una sessione già esistente.

- Funzioni: `biometricAvailable`, `isBiometricEnabled`, `enableBiometric`, `disableBiometric`, `unlockWithBiometric`.
- Composable: `useBiometricLock({ isAuthenticated, uid })` e `useBiometricSettings(uid)`.
- Componente senza dipendenze Quasar: `PrinapoBiometricLock` (overlay, slot personalizzabile).
- Nessun segreto salvato: nelle Preferences native vive solo `{ enabled, uid }`.

Vedi il README principale per l'uso completo.
