# @prinapo/auth-adapter-directus

Adapter Directus per Prinapo Auth.

- Login in `mode: 'cookie'`: il refresh token resta in cookie httpOnly; in storage solo l'access token.
- Refresh single-flight, lock tra schede, distinzione errori transitori/definitivi.
- TOTP nativo Directus (flusso `INVALID_OTP`), reset e cambio password.
- `cancelPendingAuth()` annulla il login TOTP in sospeso (credenziali temporanee in memoria).
- Passkey opzionali tramite l'estensione `@prinapo/directus-webauthn` (`webauthn.enabled`).
- Metodi extra per le app: `getAccessToken()`, `refreshAccessToken()`, `handleUnauthorized()`, `clearLocalSession()`.

Peer opzionale: `@simplewebauthn/browser` (solo se le passkey sono abilitate).
