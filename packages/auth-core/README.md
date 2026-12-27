# @prinapo/auth-core

Core framework-agnostico di Prinapo Auth.

- Contratto `AuthAdapter` e `AuthCapabilities`.
- `createAuthController(adapter)` con stato osservabile (`status`, `user`, `pendingTotp`, `pendingVerification`, `error`, ...) e azioni `loginWithPassword`, `register`, `submitTotp`, `loginWithPasskey`, `cancelTotp`, `logout`, TOTP/passkey management.
- `register` restituisce `authenticated`, `totp_required` o `verification_required`; `cancelPendingAuth` nell'adapter azzera credenziali/challenge in sospeso.
- `AuthError` con codici normalizzati (credenziali, email non confermata, account disabilitato, email già in uso, TOTP, passkey, rate limit, rete, sessione, ...).
- Helper: `resolveSafeRedirect`, `currentInternalPath`, `decodeJwtPayload`, `isTokenExpiring`, `createSingleFlight`, `withCrossTabLock`.

Nessuna dipendenza da Vue, Quasar o Pinia. Vedi il README principale per l'architettura.
