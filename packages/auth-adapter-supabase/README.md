# @prinapo/auth-adapter-supabase

Adapter Supabase Auth per Prinapo Auth.

- Login email/password, registrazione (`signUp`, con `verification_required` se serve conferma email), TOTP (login ed enrollment), passkey, reset e cambio password.
- Mappatura errori GoTrue: credenziali, email non valida/non confermata, account disabilitato, email già in uso, rate limit, password debole, errori passkey.
- `cancelPendingAuth()` azzera il fattore TOTP in sospeso; durante il login non viene inoltrato il `SIGNED_IN` intermedio `aal1`.
- Usa il client `@supabase/supabase-js` fornito dall'app: nessuna seconda sessione.
- Non gestisce RLS, profili o sudo mode: restano nell'app.

```ts
const adapter = createSupabaseAdapter({
  client: supabase,
  resetRedirectTo: `${location.origin}/#/reset-password`,
})
```

Peer opzionale: `@supabase/supabase-js`.
