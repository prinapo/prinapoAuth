# @prinapo/auth-core

Core framework-agnostico di Prinapo Auth.

- Contratto `AuthAdapter` e `AuthCapabilities`.
- `createAuthController(adapter)` con stato osservabile (`status`, `user`, `pendingTotp`, `error`, ...).
- `AuthError` con codici normalizzati.
- Helper: `resolveSafeRedirect`, `currentInternalPath`, `decodeJwtPayload`, `isTokenExpiring`, `createSingleFlight`, `withCrossTabLock`.

Nessuna dipendenza da Vue, Quasar o Pinia. Vedi il README principale per l'architettura.
