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
- `PrinapoForgotPasswordCard`
- `PrinapoResetPasswordCard`
- `PrinapoAccountSecurity`
- `PrinapoPasswordField`

e fornisce `useAuthStore()`. I componenti mostrano solo le funzioni dichiarate nelle `capabilities` dell'adapter.

Peer dependency: `vue ^3.5`, `quasar ^2.24`, `pinia ^4`.
