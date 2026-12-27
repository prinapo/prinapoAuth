# Migrazione delle app a Prinapo Auth

Ordine consigliato: `volontari` → `banco` → `ricette` → `maigret`.

## Regole comuni

1. Installare i pacchetti da npmjs (`npm install @prinapo/...`): nessun token o `.npmrc` necessario.
2. Nel boot dell'app: `app.use(pinia)` poi `app.use(createPrinapoAuth({ adapter }))`.
3. Sostituire le pagine di login, forgot/reset password e sicurezza account con i componenti del kit.
4. **Non** spostare route guard e menu nel kit: restano nell'app e leggono `useAuthStore().isAuthenticated` e i ruoli dal proprio store/backend.
5. **Non** spostare l'autorizzazione: policy Directus, RLS Supabase, permessi file restano dove sono.
6. Rimuovere il codice duplicato solo dopo il collaudo dei flussi critici.

## `volontari` (pilot Directus)

- Sostituire `src/services/session.js` e la parte refresh di `src/services/api.js` con `createDirectusAdapter`: l'interceptor chiama `adapter.handleUnauthorized()` su 401.
- Sostituire `src/stores/auth.store.js` con `useAuthStore` del kit; i getter di ruolo (`canManager`, `canAdmin`) e il caricamento contatto restano nell'app o in uno store applicativo separato che ascolta `useAuthStore().user`.
- Sostituire `LoginPage` (password + OTP), `ResetPasswordPage`, cambio password e profilo sicurezza con i componenti del kit.
- Rimuovere `session-marker.js`, `session-log.js`, `jwt.js` se non più usati.
- Attenzione: `impersonazione` non fa parte del kit in 0.1.0; va rivista a parte.
- I 32 spec E2E esistenti sono la rete di sicurezza: aggiornare i selettori (`data-testid` del kit: `login-email`, `login-password`, `login-submit`, `login-otp`, `login-passkey`, `login-forgot`).

## `banco` (Directus + WebAuthn)

- Sostituire `directus/extensions/banco-api/src/webauthn.js` con l'estensione `@prinapo/directus-webauthn`; rimuovere la registrazione WebAuthn da `banco-api`.
- Configurare `webauthn: { enabled: true, basePath: '/prinapo-auth-webauthn' }` nell'adapter.
- Le vecchie credenziali hanno `residentKey: 'preferred'`; il nuovo login è discoverable. Verificare su un dispositivo reale che la passkey esistente sia selezionabile; in caso contrario l'utente la registra di nuovo.
- Sostituire `src/services/session.js`, `src/stores/auth.js`, le pagine Login/ChangePassword/Security con il kit.
- Il livello applicativo (`volontario`/`manager`/`admin`) resta nell'estensione `banco-api`: il kit fornisce solo l'identità.
- Da fare a parte (sicurezza): link pubblico senza email come credenziale.

## `ricette` (Directus)

- Aggiornare Pinia a 4.x e verificare Quasar >=2.24 (oggi 2.21) per rispettare i peer range.
- Sostituire `src/services/api.ts` (parte auth), `src/stores/auth.ts`, LoginPage, ResetPasswordPage, UserProfile (parte password) con il kit.
- Mantenere `publicApi` separata per le ricette pubbliche.
- La gestione membri/libri resta nell'app.
- Da fare a parte: cache PWA di dati privati, `directus_files`, whitelist gateway.

## `maigret` (Supabase)

- Sostituire `src/auth/authService.js` (parte sessioni/login), `src/pages/LoginPage.vue`, `ResetPasswordPage.vue`, `MfaVerifyPage.vue`, `UserProfilePage.vue` (parte sicurezza) con il kit.
- Passare a `createSupabaseAdapter` il client esistente; **non** toccare RLS, `profiles`, sudo mode (`admin_sessions` / `aal2`) che restano nell'app.
- La biometria Capacitor usa `@prinapo/auth-capacitor` (`configureBiometric({ storageKey: 'maigret.auth.biometric' })`, `useBiometricLock`, `PrinapoBiometricLock`, `useBiometricSettings`).
- La registrazione usa `PrinapoRegisterCard`; termini/privacy restano nell'app tramite slot.
- Attenzione: il kit mostra MFA/passkey solo se `capabilities` è true; il flusso di elevazione amministrativa resta separato.
