# @prinapo/auth-adapter-supabase

Adapter Supabase Auth per Prinapo Auth.

- Login email/password, TOTP (login ed enrollment), passkey, reset e cambio password.
- Usa il client `@supabase/supabase-js` fornito dall'app: nessuna seconda sessione.
- Non gestisce RLS, profili o sudo mode: restano nell'app.

```ts
const adapter = createSupabaseAdapter({
  client: supabase,
  resetRedirectTo: `${location.origin}/#/reset-password`,
})
```

Peer opzionale: `@supabase/supabase-js`.
