# Prinapo Auth

Monorepo privato per l'autenticazione condivisa delle app Quasar: **una sola interfaccia** (login, recupero password, sicurezza account, TOTP, passkey) con adapter intercambiabili per **Directus** e **Supabase**.

Obiettivo: correggere una volta sola i problemi di sicurezza e UX dell'autenticazione e propagarli alle app tramite versione del pacchetto, senza riscrivere le pagine in ogni progetto.

> Stato: **0.1.0 — fondamenta**, repository pubblico, pacchetti configurati per la pubblicazione pubblica su npmjs. Le app esistenti non sono ancora migrate (vedi `ROADMAP.md`).

## Pacchetti

| Pacchetto                        | Cosa fa                                                                                                                                                                                                                                                            |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `@prinapo/auth-core`             | Contratto adapter, capacità, errori normalizzati, controller di sessione, refresh single-flight, lock tra schede, redirect sicuri. TypeScript puro, nessuna dipendenza da Vue.                                                                                     |
| `@prinapo/auth-quasar`           | Componenti Quasar + store Pinia: `PrinapoLoginCard`, `PrinapoForgotPasswordCard`, `PrinapoResetPasswordCard`, `PrinapoAccountSecurity`, `PrinapoPasswordField`. Mostra/nasconde password, Caps Lock, strength meter (`zxcvbn-ts` lazy), TOTP, passkey, i18n it/en. |
| `@prinapo/auth-adapter-directus` | Directus in `mode: 'cookie'` (refresh token solo in cookie httpOnly), TOTP, reset/cambio password, passkey tramite estensione. Single-flight + lock tra schede, errori transitori trattati correttamente.                                                          |
| `@prinapo/auth-adapter-supabase` | Supabase Auth: password, TOTP (login ed enrollment), passkey, reset. Non possiede RLS né sudo mode.                                                                                                                                                                |
| `@prinapo/directus-webauthn`     | Estensione endpoint Directus: WebAuthn con challenge **monouso**, login **discoverable** senza email, risposte anti-enumerazione, cookie httpOnly creato dopo la verifica.                                                                                         |
| `examples/auth-demo`             | App Quasar di prova con selettore adapter Directus/Supabase.                                                                                                                                                                                                       |

## Architettura

```
UI Quasar (@prinapo/auth-quasar)
        │  usa capacità + azioni normalizzate
        ▼
Controller / sessione (@prinapo/auth-core)
        │  AuthAdapter
        ├── @prinapo/auth-adapter-directus ──► Directus 11 (+ @prinapo/directus-webauthn)
        └── @prinapo/auth-adapter-supabase ──► Supabase Auth + RLS
```

- L'interfaccia si adatta alle **capacità** dichiarate dall'adapter: mostra il pulsante passkey solo se il backend la supporta, la sezione TOTP solo se supportata, ecc.
- **Autorizzazione**: resta nei backend (policy Directus, RLS Supabase). Il kit non la sostituisce.
- **Route guard**: restano nelle app, che leggono `useAuthStore().isAuthenticated` e i propri ruoli.

## Installazione nelle app

I pacchetti sono pubblici su npmjs: nessun `.npmrc`, token o secret da configurare nelle app.

```bash
npm install @prinapo/auth-quasar @prinapo/auth-adapter-directus @prinapo/auth-core
# oppure per Supabase
npm install @prinapo/auth-core @prinapo/auth-adapter-supabase
```

(La pubblicazione della versione 0.1.0 su npmjs richiede il secret `NPM_TOKEN` nel repository; vedi `ROADMAP.md`.)

Peer dependency di `@prinapo/auth-quasar`: `vue ^3.5`, `quasar ^2.24`, `pinia ^4`.

## Uso — Directus

```ts
// main.ts
import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { Quasar } from 'quasar'
import { createPrinapoAuth } from '@prinapo/auth-quasar'
import { createDirectusAdapter } from '@prinapo/auth-adapter-directus'
import '@prinapo/auth-quasar/style.css'
import App from './App.vue'

const adapter = createDirectusAdapter({
  apiUrl: import.meta.env.VITE_API_URL ?? '/api',
  // abilitare solo se l'estensione @prinapo/directus-webauthn è montata in Directus
  webauthn: { enabled: true, basePath: '/prinapo-auth-webauthn' },
})

const app = createApp(App)
app.use(createPinia())
app.use(Quasar)
app.use(createPrinapoAuth({ adapter, locale: 'it' }))
app.mount('#app')
```

```vue
<script setup lang="ts">
import { useRouter } from 'vue-router'
import { PrinapoLoginCard, useAuthStore } from '@prinapo/auth-quasar'

const router = useRouter()
const auth = useAuthStore()
</script>

<template>
  <PrinapoLoginCard forgot-password-href="/#/forgot-password" @authenticated="router.replace('/dashboard')" />
</template>
```

Per l'integrazione con l'interceptor Axios esistente dell'app:

```ts
import { createDirectusAdapter } from '@prinapo/auth-adapter-directus'

const adapter = createDirectusAdapter({ apiUrl: '/api' })

// nel response interceptor, su 401:
const newToken = await adapter.handleUnauthorized()
if (newToken) {
  original.headers.Authorization = `Bearer ${newToken}`
  return api(original)
}
// newToken === null → sessione definitivamente scaduta (redirect al login)
```

### Estensione WebAuthn Directus

1. Copiare `packages/directus-webauthn` in `directus/extensions/prinapo-auth-webauthn` (il nome cartella determina il mount path, default `/prinapo-auth-webauthn`).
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

## Uso — Supabase

```ts
import { createClient } from '@supabase/supabase-js'
import { createPrinapoAuth } from '@prinapo/auth-quasar'
import { createSupabaseAdapter } from '@prinapo/auth-adapter-supabase'

const supabase = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY)
const adapter = createSupabaseAdapter({
  client: supabase,
  resetRedirectTo: `${location.origin}/#/reset-password`,
})

app.use(createPrinapoAuth({ adapter }))
```

Note Supabase:

- la sessione di `supabase-js` resta in `localStorage` (limite noto delle SPA Supabase): la sicurezza reale è nelle RLS. Aggiungere una CSP rigorosa lato hosting;
- `resetPassword` funziona con la sessione temporanea creata dal link di recovery (nessun token da passare);
- `changePassword` non verifica la password attuale: Supabase può richiedere un login recente;
- MFA, passkey e RLS restano quelli del progetto Supabase.

## Demo

```bash
pnpm install
pnpm build            # i pacchetti workspace vengono costruiti in ordine
cp examples/auth-demo/.env.example examples/auth-demo/.env
pnpm demo:dev         # http://localhost:9080
```

- Directus: `VITE_AUTH_ADAPTER=directus`, `VITE_DIRECTUS_PROXY=http://127.0.0.1:8057` (proxy Vite di `/api`), `VITE_DIRECTUS_WEBAUTHN=1` se l'estensione è montata.
- Supabase: `VITE_AUTH_ADAPTER=supabase` + `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`.

## Sicurezza

- **Directus**: il refresh token non è mai in JavaScript (`mode: 'cookie'`), l'access token breve resta in storage; refresh single-flight, lock tra schede, errori transitori non sloggiano.
- **WebAuthn**: challenge firmate HMAC e consumate al primo verify; login discoverable senza email; risposte uniformi; dopo la verifica il refresh token viene impostato in cookie httpOnly e non torna nel body.
- **Supabase**: delega a `supabase-js`/GoTrue (PKCE, refresh rotation); `service_role` mai nel client.
- **Nessun segreto nei log**; gli errori sono normalizzati in codici.
- Dettagli e limiti noti in [SECURITY.md](./SECURITY.md).

## Sviluppo

```bash
pnpm install
pnpm lint
pnpm format:check
pnpm typecheck        # sequenziale (vue-tsc è pesante)
pnpm test             # Vitest: 62 test su core, adapter, store, webauthn
pnpm build
```

Pubblicazione: workflow `.github/workflows/release.yml` su tag `v*` o manuale, con `changeset publish` verso npmjs (`NPM_TOKEN`, provenienza npm abilitata).

Vedi anche:

- [ROADMAP.md](./ROADMAP.md) — fasi e migrazione delle app
- [SECURITY.md](./SECURITY.md) — modello di minaccia e limiti
- [docs/MIGRATION.md](./docs/MIGRATION.md) — come adottarlo in `volontari`, `banco`, `ricette`, `maigret`
