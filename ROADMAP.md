# Roadmap

## 0.1.0 — Fondamenta (fatto)

- [x] Monorepo pnpm, TypeScript, changesets, CI, CodeQL, release workflow.
- [x] `@prinapo/auth-core`: contratto adapter, capacità, errori, controller, refresh helper, redirect sicuri.
- [x] `@prinapo/auth-adapter-directus`: cookie mode, single-flight + lock tra schede, errori transitori, TOTP, reset, passkey opzionali.
- [x] `@prinapo/auth-adapter-supabase`: password, TOTP login/enrollment, passkey, reset, cambio password.
- [x] `@prinapo/auth-quasar`: login, forgot/reset, sicurezza account, password field con mostra/nascondi, Caps Lock, strength meter, i18n it/en.
- [x] `@prinapo/directus-webauthn`: estrazione da `banco` con challenge monouso, discoverable, anti-enumerazione, cookie httpOnly.
- [x] Demo Quasar con i due adapter.
- [x] 62 test unitari (core, adapter, store, webauthn).

## 0.2.0 — Pilot e hardening (prossimo)

- [x] Pubblicare `0.1.0` su GitHub Packages (workflow release, tag `v0.1.0`).
- [ ] Pubblicare `0.1.0` su npmjs: aggiungere il secret `NPM_TOKEN` (granular token con **Bypass two-factor authentication** e permesso _Read and write (publish and stage)_), poi lanciare il workflow Release su `main`.
- [x] `auth-core`/`auth-quasar` 0.2.1, `auth-adapter-supabase` 0.2.2, `auth-adapter-directus` 0.2.0, nuovo `@prinapo/auth-capacitor` 0.1.0.
- [x] Fix TOTP al reload (`restore()`), icona fingerprint e feedback inline passkey, 92 test unitari/componenti (login TOTP, register, passkey, password field).
- [x] `restore()` resiliente offline/timeout sul controllo MFA (0.2.2), sessione locale preservata, 93 test.
- [x] Registrazione (`PrinapoRegisterCard` + `adapter.register`), mappatura errori GoTrue completa, `cancelPendingAuth`, `passwordPolicy` condivisa, sblocco biometrico locale estratto in `@prinapo/auth-capacitor`.
- [ ] Test E2E della demo contro Directus 11 (Docker) e Supabase locale (Playwright).
- [ ] Test di integrazione WebAuthn con autenticatore virtuale Chromium (login discoverable, registrazione, replay challenge).
- [ ] Test di concorrenza refresh tra due schede sul browser.
- [ ] Verificare il mount path dell'estensione Directus (`@prinapo/directus-webauthn` in cartella `prinapo-auth-webauthn`).
- [ ] Migrazione pilot di `volontari`: sostituire `src/stores/auth.store.js`, `src/services/session.js`, `src/services/api.js` e le pagine Login/Reset/ChangePassword/Impostazioni sicurezza.
- [ ] Documentare la CSP consigliata per le app.

## 0.3.0 — Macchina a stati e flussi di login (fatto)

- [x] Macchina a stati `@xstate/fsm` in `auth-core` (fasi `initializing`, `anonymous`, `pending_verification`, `awaiting_totp_login`, `awaiting_totp_restore`, `authenticated`) + test matrice stati × eventi.
- [x] `pendingIdentity` e `pendingOrigin` nello stato; `AuthLoginResult` con `identity` opzionale.
- [x] `cancelPendingAuth()` asincrono che chiude davvero la sessione locale (`signOut({ scope: 'local' })` Supabase; clear sessione/pending Directus); eventi provider ignorati durante TOTP in sospeso.
- [x] `PrinapoLoginCard`: conferma “Accesso in sospeso” per TOTP ripristinato con Continua / Cambia account e “Torna indietro” asincrono.
- [x] Documento [`docs/auth-flows.md`](./docs/auth-flows.md) con albero decisionale, transizioni e politiche UX/sicurezza.
- [x] Pubblicazione `auth-core`/`auth-quasar`/`auth-adapter-supabase` 0.3.0 e `auth-adapter-directus` 0.2.1.

## 0.3.0 — Adozione Directus

- [ ] `banco`: installare `@prinapo/directus-webauthn`, rimuovere il WebAuthn custom da `banco-api`, sostituire le pagine auth; valutare TOTP per admin.
- [ ] `ricette`: allineare Pinia 4 (e Quasar se necessario), sostituire le pagine auth.
- [ ] Ritirare i moduli duplicati nelle app.

## 0.4.0 — Adozione Supabase

- [x] `maigret` (pilot anticipato, 2026-12-26): boot `prinapoAuth`, adapter Supabase, Login/Forgot/Reset/MFA/Sicurezza account con il kit; RLS, sudo mode, registrazione e biometria restano nell'app.
- [x] `maigret` aggiornata a `@prinapo/auth-quasar@0.2.0`, `@prinapo/auth-adapter-supabase@0.2.0`, `@prinapo/auth-core@0.2.0` e `@prinapo/auth-capacitor@0.1.0` (registrazione e sblocco biometrico dal kit).
- [ ] Valutare un helper opzionale per il blocco biometrico Capacitor.

## Futuro

- [ ] Adapter OIDC (`oidc-client-ts`) per Zitadel/Authentik/Keycloak/Auth0, in modalità redirect.
- [ ] Componente registrazione opt-in.
- [ ] Storybook o pagina demo componenti.
- [ ] Pubblicazione automatica su tag con changesets.
