# @prinapo/auth-quasar

Componenti Quasar e store Pinia di Prinapo Auth.

## Installazione

```ts
import { createPinia } from 'pinia'
import { createPrinapoAuth } from '@prinapo/auth-quasar'
import '@prinapo/auth-quasar/style.css'

app.use(createPinia())
app.use(createPrinapoAuth({ adapter, locale: 'it' }))
```

Il plugin va installato **dopo** Pinia. Registra globalmente:

- `PrinapoLoginCard`
- `PrinapoRegisterCard`
- `PrinapoForgotPasswordCard`
- `PrinapoResetPasswordCard`
- `PrinapoAccountSecurity`
- `PrinapoPasswordField`

e fornisce `useAuthStore()`. I componenti mostrano solo le funzioni dichiarate nelle `capabilities` dell'adapter.

Opzioni utili del plugin: `locale` (`it`/`en`), `messages` (override etichette), `passwordPolicy: { minLength }` (default 12, usata da registrazione/reset/cambio password), `autoInit`.

Dopo il login navigare osservando `useAuthStore().isAuthenticated` (e `pendingTotp` per la pagina MFA): la card viene smontata dalla `v-if` quando lo stato cambia. Vedi il README principale per l'esempio completo.

Peer dependency: `vue ^3.5`, `quasar ^2.24`, `pinia ^4`.
