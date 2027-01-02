# Prinapo Auth

Autenticazione condivisa per app **Quasar + Vue 3**: una sola interfaccia (login, registrazione, recupero password, sicurezza account, TOTP, passkey, sblocco biometrico locale) con adapter intercambiabili per **Directus** e **Supabase**.

Obiettivo: correggere una volta sola i problemi di sicurezza e UX dell'autenticazione, pubblicare i pacchetti su npm e propagare le correzioni alle app tramite versione della dipendenza, senza riscrivere le pagine in ogni progetto.

> **Stato (dicembre 2026)** — pubblicati su npmjs:
> `@prinapo/auth-core` **0.3.0**, `@prinapo/auth-quasar` **0.3.0**, `@prinapo/auth-adapter-supabase` **0.3.0**, `@prinapo/auth-adapter-directus` **0.2.1**, `@prinapo/auth-capacitor` **0.1.0**, `@prinapo/directus-webauthn` **0.1.0**.
> `maigret` è la prima app integrata; le altre sono da migrare (vedi [ROADMAP.md](./ROADMAP.md)).

## Pacchetti

| Pacchetto                        | Cosa fa                                                                                                                                                                                                                                                                                                                  |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `@prinapo/auth-core`             | Contratto adapter, capacità, errori normalizzati, controller di sessione, refresh single-flight, lock tra schede, redirect sicuri. TypeScript puro, nessuna dipendenza da Vue.                                                                                                                                           |
| `@prinapo/auth-quasar`           | Componenti Quasar + store Pinia: `PrinapoLoginCard`, `PrinapoRegisterCard`, `PrinapoForgotPasswordCard`, `PrinapoResetPasswordCard`, `PrinapoAccountSecurity`, `PrinapoPasswordField`. Mostra/nasconde password, Caps Lock, strength meter (`zxcvbn-ts` lazy), TOTP, passkey, i18n it/en, policy password configurabile. |
| `@prinapo/auth-adapter-directus` | Directus in `mode: 'cookie'` (refresh token solo in cookie httpOnly), TOTP, reset/cambio password, passkey tramite estensione. Single-flight + lock tra schede, errori transitori trattati correttamente.                                                                                                                |
| `@prinapo/auth-adapter-supabase` | Supabase Auth: password, **registrazione**, TOTP (login ed enrollment), passkey, reset, cambio password, mappatura completa degli errori GoTrue. Non possiede RLS né sudo mode.                                                                                                                                          |
| `@prinapo/auth-capacitor`        | **Sblocco biometrico locale** per app Capacitor: gate (impronta/Face ID) su una sessione esistente, non un fattore di autenticazione. Composable, componenti e persistenza del flag nelle Preferences native; nessun segreto salvato.                                                                                    |
| `@prinapo/directus-webauthn`     | Estensione endpoint Directus: WebAuthn con challenge **monouso**, login **discoverable** senza email, risposte anti-enumerazione, cookie httpOnly creato dopo la verifica.                                                                                                                                               |
| `examples/auth-demo`             | App Quasar di prova con selettore adapter Directus/Supabase.                                                                                                                                                                                                                                                             |

## Architettura

```
UI Quasar (@prinapo/auth-quasar)          Sblocco biometrico locale (@prinapo/auth-capacitor)
        │  capacità + azioni normalizzate            │  gate locale sulla sessione
        ▼                                             ▼
Controller / sessione (@prinapo/auth-core) ◄── store Pinia dell'app
        │  AuthAdapter
        ├── @prinapo/auth-adapter-directus ──► Directus 11 (+ @prinapo/directus-webauthn)
        └── @prinapo/auth-adapter-supabase ──► Supabase Auth + RLS
```

- L'interfaccia si adatta alle **capacità** dichiarate dall'adapter: mostra il pulsante passkey solo se il backend la supporta, la sezione TOTP solo se supportata, `PrinapoRegisterCard` solo se `registration` è disponibile.
- **Autorizzazione**: resta nei backend (policy Directus, RLS Supabase). Il kit non la sostituisce.
- **Route guard**: restano nelle app, che leggono `useAuthStore().isAuthenticated` e i propri ruoli.
- **Biometria**: il gate Capacitor non è MFA e non sostituisce passkey/TOTP; se la sessione è scaduta si torna al login normale.

## Installazione

I pacchetti sono pubblici su npmjs: nessun `.npmrc`, token o secret da configurare nelle app.

```bash
# Directus
npm install @prinapo/auth-core @prinapo/auth-quasar @prinapo/auth-adapter-directus

# Supabase
npm install @prinapo/auth-core @prinapo/auth-quasar @prinapo/auth-adapter-supabase

# Solo per app Capacitor che vogliono lo sblocco biometrico locale
npm install @prinapo/auth-capacitor

# Estensione server Directus (opzionale, per le passkey)
npm install @prinapo/directus-webauthn
```

Peer dependency di `@prinapo/auth-quasar`: `vue ^3.5`, `quasar ^2.24`, `pinia ^4`.
`@prinapo/auth-capacitor` richiede `@capacitor/core`, `@capacitor/preferences`, `@aparajita/capacitor-biometric-auth` e `vue`.

## Uso base — Supabase

```ts
// main.ts
import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { Quasar } from 'quasar'
import { createClient } from '@supabase/supabase-js'
import { createPrinapoAuth } from '@prinapo/auth-quasar'
import { createSupabaseAdapter } from '@prinapo/auth-adapter-supabase'
import '@prinapo/auth-quasar/style.css'
import App from './App.vue'

const supabase = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY)

const adapter = createSupabaseAdapter({
  client: supabase,
  resetRedirectTo: `${location.origin}/#/reset-password`,
})

const app = createApp(App)
app.use(createPinia())
app.use(Quasar)
app.use(
  createPrinapoAuth({
    adapter,
    locale: 'it',
    passwordPolicy: { minLength: 12 },
    // messages: { 'login.submit': 'Entra' } // override etichette (opzionale)
  }),
)
app.mount('#app')
```

### Navigazione dopo il login: osservare lo store

Quando il login riesce, lo store diventa `isAuthenticated` e la card può essere smontata dalla `v-if` del genitore. Per questo la navigazione va guidata dallo **stato dello store**, non solo dall'evento del componente:

```vue
<script setup lang="ts">
import { watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { PrinapoLoginCard, useAuthStore } from '@prinapo/auth-quasar'
import { resolveSafeRedirect } from '@prinapo/auth-core'

const auth = useAuthStore()
const route = useRoute()
const router = useRouter()
let done = false

watch(
  () => [auth.isAuthenticated, auth.pendingTotp, auth.pendingOrigin] as const,
  ([authenticated, pending, origin]) => {
    if (done) return
    // Sessione aal1 + TOTP ritrovata al boot: NON navigare a /mfa, la
    // PrinapoLoginCard mostra la conferma "Accesso in sospeso" con
    // Continua / Cambia account. Il redirect automatico vale solo per un
    // login appena tentato (origine 'login').
    if (pending && !authenticated && origin === 'login') {
      done = true
      router.replace({ name: 'mfa', query: { redirect: resolveSafeRedirect(route.query.redirect) } })
    } else if (authenticated) {
      done = true
      router.replace(resolveSafeRedirect(route.query.redirect))
    }
  },
)
</script>

<template>
  <PrinapoLoginCard @forgot-password="router.push('/forgot-password')" />
</template>
```

Per una pagina `/mfa` dedicata (come in `maigret`) il route guard deve consentire l'accesso quando `authStore.pendingTotp` è vero, perché durante il login TOTP lo stato è ancora `anonymous`.

### Albero dei flussi di login

La macchina a stati (`@xstate/fsm`) e la matrice completa di stati/eventi sono
descritte in [`docs/auth-flows.md`](./docs/auth-flows.md). In sintesi:

- **sessione completa al boot** → login automatico silenzioso; da `/login` si vede l'account corrente con “Esci e cambia account”;
- **sessione `aal1` + TOTP al boot** → `pendingTotp` con `pendingOrigin: 'restore'` e `pendingIdentity`: la card chiede conferma (“Continua con il codice” / “Cambia account”), niente redirect automatico a `/mfa`;
- **TOTP appena tentato** → `pendingOrigin: 'login'`, passo OTP immediato con possibilità di tornare indietro;
- **Cambia account / Torna indietro** → `cancelTotp()` annulla il pending e chiude la sessione parziale locale (nuovo `cancelPendingAuth()` asincrono degli adapter);
- **eventi provider durante TOTP** → ignorati: solo `submitTotp` autentica.

### Altre pagine

```vue
<!-- Registrazione (se l'adapter dichiara registration) -->
<PrinapoRegisterCard :submit-disabled="!acceptTerms" @login="router.push('/login')">
  <q-checkbox v-model="acceptTerms">Accetto i termini</q-checkbox>
</PrinapoRegisterCard>

<!-- Recupero password -->
<PrinapoForgotPasswordCard :initial-email="emailFromQuery" @back="router.push('/login')" />

<!-- Reset password (dopo il link di recovery) -->
<PrinapoResetPasswordCard @done="router.push('/')" />

<!-- Sicurezza account: cambio password, TOTP, passkey -->
<PrinapoAccountSecurity :show-logout="false" />
```

- `PrinapoRegisterCard` emette `registered` con `{ status: 'authenticated' }` (conferma email disattivata) oppure `{ status: 'verification_required' }` (mostra da sola il messaggio “controlla la tua email”).
- `PrinapoForgotPasswordCard` accetta `initialEmail`, `resetRedirectTo` e `backHref`.
- `PrinapoResetPasswordCard` emette `done` dopo il reset riuscito.
- `PrinapoAccountSecurity` mostra solo le sezioni supportate dalle capacità (`changePassword`, `totpEnrollment`, `passkeyRegistration`).

### Errori normalizzati

`AuthError.code` è stabile su tutti gli adapter: `INVALID_CREDENTIALS`, `INVALID_EMAIL`, `EMAIL_NOT_CONFIRMED`, `ACCOUNT_DISABLED`, `EMAIL_IN_USE`, `TOTP_REQUIRED`, `TOTP_INVALID`, `PASSKEY_CANCELLED`, `PASSKEY_FAILED`, `PASSKEY_UNAVAILABLE`, `WEAK_PASSWORD`, `RATE_LIMITED`, `NETWORK`, `SERVER_ERROR`, `SESSION_EXPIRED`, `INVALID_TOKEN`, `FORBIDDEN`, `UNSUPPORTED`, `UNKNOWN`. I componenti del kit li traducono già (it/en).

### Policy password

```ts
createPrinapoAuth({ adapter, passwordPolicy: { minLength: 12 } })
```

La policy è usata da registrazione, reset e cambio password ed è esportata (`getPasswordPolicy`, `setPasswordPolicy`, `DEFAULT_PASSWORD_POLICY`). **Il backend resta l'autorità**: configurare la stessa policy in Supabase Auth / Directus.

## Sblocco biometrico locale (Capacitor)

Non è un metodo di login: è un gate locale sopra una sessione già valida. Utile per “aprire l'app e sbloccare con impronta/Face ID”; sul web non fa nulla e resta il login con password o passkey.

```ts
// main.ts (solo build Capacitor)
import { configureBiometric } from '@prinapo/auth-capacitor'

configureBiometric({
  storageKey: 'maigret.auth.biometric', // opzionale; default: prinapo.auth.biometric
  allowDeviceCredential: true, // consente anche PIN/password del dispositivo nello sblocco
})
```

Gate all'avvio (nel layout autenticato):

```ts
import { computed } from 'vue'
import { PrinapoBiometricLock, useBiometricLock } from '@prinapo/auth-capacitor'

const { locked, unlocking, error, unlock } = useBiometricLock({
  isAuthenticated: computed(() => authStore.isAuthenticated),
  uid: computed(() => userStore.user?.uid ?? null),
})
```

```vue
<PrinapoBiometricLock
  v-if="locked"
  :error="error"
  :unlocking="unlocking"
  title="Sblocco biometrico"
  @unlock="unlock"
  @logout="logout"
/>
```

Toggle nel profilo:

```ts
import { useBiometricSettings } from '@prinapo/auth-capacitor'

const { available, enabled, enable, disable } = useBiometricSettings(() => user.value?.uid ?? null)
// available: false su web; enabled: flag salvato nelle Preferences native
```

Caratteristiche:

- il flag è salvato nelle **Preferences native** come `{ enabled, uid }` e sopravvive agli aggiornamenti dell'app;
- nessun token o segreto viene memorizzato per la biometria;
- l'attivazione richiede un prompt riuscito del dispositivo;
- se le biometrie spariscono dal dispositivo, il gate si disabilita da solo;
- il componente `PrinapoBiometricLock` non dipende da Quasar e accetta uno slot per personalizzare la UI;
- se la sessione server è scaduta, l'utente deve rifare il login: la biometria locale non rinnova la sessione.

## Uso — Directus

```ts
// main.ts
import { createPrinapoAuth } from '@prinapo/auth-quasar'
import { createDirectusAdapter } from '@prinapo/auth-adapter-directus'

const adapter = createDirectusAdapter({
  apiUrl: import.meta.env.VITE_API_URL ?? '/api',
  // abilitare solo se l'estensione @prinapo/directus-webauthn è montata in Directus
  webauthn: { enabled: true, basePath: '/prinapo-auth-webauthn' },
})

app.use(createPinia())
app.use(Quasar)
app.use(createPrinapoAuth({ adapter, locale: 'it' }))
```

Integrazione con l'interceptor Axios dell'app:

```ts
// nel response interceptor, su 401:
const newToken = await adapter.handleUnauthorized()
if (newToken) {
  original.headers.Authorization = `Bearer ${newToken}`
  return api(original)
}
// newToken === null → sessione definitivamente scaduta (redirect al login)
```

### Estensione WebAuthn Directus

1. Copiare `packages/directus-webauthn` in `directus/extensions/prinapo-auth-webauthn`.
2. Eseguire `npm install --omit=dev` nella cartella dell'estensione.
3. Riavviare Directus e configurare:

```dotenv
WEBAUTHN_ALLOWED_ORIGINS=https://app.example.org
# oppure CORS_ORIGIN
REFRESH_TOKEN_COOKIE_SECURE=true
REFRESH_TOKEN_COOKIE_SAME_SITE=lax
# opzionali
WEBAUTHN_SECRET=<uguale a SECRET o segreto dedicato>
WEBAUTHN_RP_NAME=Nome applicazione
REFRESH_TOKEN_TTL=7d
```

Endpoint sotto `/webauthn`: `register/options`, `register/verify`, `login/options`, `login/verify`, `credentials` (GET), `credentials/:id` (DELETE).

## Note Supabase

- la sessione di `supabase-js` resta in `localStorage` (limite noto delle SPA Supabase): la sicurezza reale è nelle RLS. Aggiungere una CSP rigorosa lato hosting;
- `resetPassword` funziona con la sessione temporanea creata dal link di recovery (nessun token da passare);
- `changePassword` non verifica la password attuale: Supabase può richiedere un login recente;
- la registrazione richiede che in Supabase sia configurato il flusso email desiderato: con conferma disattivata restituisce una sessione, altrimenti `verification_required`;
- al ripristino di una sessione `aal1` con TOTP attivo l'adapter restituisce `totp_required` (`restore()`): un reload durante `/mfa` non fa entrare senza secondo fattore;
- `restore()` è resiliente offline/timeout: il controllo fattori MFA è timeboxed (default 1.5s, opzione `mfaTimeoutMs`), le sessioni `aal2` saltano la chiamata di rete e in assenza di rete si preserva la sessione locale senza bloccare il boot;
- TOTP, passkey, MFA e RLS restano quelli del progetto Supabase.

## Demo

```bash
pnpm install
pnpm build            # i pacchetti workspace vengono costruiti in ordine
cp examples/auth-demo/.env.example examples/auth-demo/.env
pnpm demo:dev         # http://localhost:9080
```

- Directus: `VITE_AUTH_ADAPTER=directus`, `VITE_DIRECTUS_PROXY=http://127.0.0.1:8057`, `VITE_DIRECTUS_WEBAUTHN=1` se l'estensione è montata.
- Supabase: `VITE_AUTH_ADAPTER=supabase` + `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`.

## Sicurezza

- **Directus**: il refresh token non è mai in JavaScript (`mode: 'cookie'`), l'access token breve resta in storage; refresh single-flight, lock tra schede, errori transitori non sloggiano.
- **WebAuthn**: challenge firmate HMAC e consumate al primo verify; login discoverable senza email; risposte uniformi; dopo la verifica il refresh token viene impostato in cookie httpOnly e non torna nel body.
- **Supabase**: delega a `supabase-js`/GoTrue (PKCE, refresh rotation); `service_role` mai nel client.
- **Biometria locale**: solo gate UI su sessione esistente; nessun segreto salvato; non è MFA né sostituisce TOTP/passkey.
- **Nessun segreto nei log**; gli errori sono normalizzati in codici.
- Dettagli e limiti noti in [SECURITY.md](./SECURITY.md).

## Sviluppo

```bash
pnpm install
pnpm lint
pnpm format:check
pnpm typecheck        # sequenziale (vue-tsc è pesante)
pnpm test             # Vitest: core, adapter, store, componenti, webauthn, capacitor
pnpm build
```

Pubblicazione: workflow `.github/workflows/release.yml` su tag `v*` o manuale, con `changeset publish` verso npmjs (`NPM_TOKEN`). Le versioni pubblicate con token stage-only vanno approvate da npmjs → Staged Packages.

Vedi anche:

- [ROADMAP.md](./ROADMAP.md) — fasi e migrazione delle app
- [SECURITY.md](./SECURITY.md) — modello di minaccia e limiti
- [docs/MIGRATION.md](./docs/MIGRATION.md) — come adottarlo in `volontari`, `banco`, `ricette`, `maigret`
