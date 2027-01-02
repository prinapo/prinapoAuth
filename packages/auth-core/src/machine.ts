import { createMachine } from '@xstate/fsm'

/**
 * Fasi del ciclo di autenticazione (macchina a stati finiti).
 *
 * La macchina descrive SOLO le transizioni valide tra fasi di sessione:
 * non esegue I/O e non possiede adapter, token o rete. Il controller traduce
 * i risultati dell'adapter in eventi e applica la transizione; `loading` ed
 * `error` restano campi ortogonali dello stato del controller.
 */
export const AUTH_PHASES = {
  Initializing: 'initializing',
  Anonymous: 'anonymous',
  PendingVerification: 'pending_verification',
  AwaitingTotpLogin: 'awaiting_totp_login',
  AwaitingTotpRestore: 'awaiting_totp_restore',
  Authenticated: 'authenticated',
} as const

export type AuthPhase = (typeof AUTH_PHASES)[keyof typeof AUTH_PHASES]

export const AUTH_EVENTS = {
  RestoreNone: 'RESTORE_NONE',
  RestoreFailed: 'RESTORE_FAILED',
  RestoreAuthenticated: 'RESTORE_AUTHENTICATED',
  RestorePendingTotp: 'RESTORE_PENDING_TOTP',
  LoginSuccess: 'LOGIN_SUCCESS',
  LoginTotpRequired: 'LOGIN_TOTP_REQUIRED',
  RegisterVerificationRequired: 'REGISTER_VERIFICATION_REQUIRED',
  TotpSuccess: 'TOTP_SUCCESS',
  CancelPending: 'CANCEL_PENDING',
  Logout: 'LOGOUT',
  SessionActive: 'SESSION_ACTIVE',
  SessionExpired: 'SESSION_EXPIRED',
} as const

export type AuthEventType = (typeof AUTH_EVENTS)[keyof typeof AUTH_EVENTS]

type AuthMachineContext = Record<string, never>
type AuthMachineEvent = { type: AuthEventType }
type AuthMachineStateConfig = {
  value: AuthPhase
  context: AuthMachineContext
}

const E = AUTH_EVENTS
const P = AUTH_PHASES

export const authMachine = createMachine<AuthMachineContext, AuthMachineEvent>({
  id: 'prinapo-auth',
  initial: P.Initializing,
  context: {},
  states: {
    [P.Initializing]: {
      on: {
        [E.RestoreNone]: P.Anonymous,
        [E.RestoreFailed]: P.Anonymous,
        [E.RestoreAuthenticated]: P.Authenticated,
        [E.RestorePendingTotp]: P.AwaitingTotpRestore,
      },
    },
    [P.Anonymous]: {
      on: {
        [E.LoginSuccess]: P.Authenticated,
        [E.LoginTotpRequired]: P.AwaitingTotpLogin,
        [E.RegisterVerificationRequired]: P.PendingVerification,
        [E.SessionActive]: P.Authenticated,
        [E.CancelPending]: P.Anonymous,
        [E.Logout]: P.Anonymous,
      },
    },
    [P.PendingVerification]: {
      on: {
        [E.LoginSuccess]: P.Authenticated,
        [E.LoginTotpRequired]: P.AwaitingTotpLogin,
        [E.RegisterVerificationRequired]: P.PendingVerification,
        [E.SessionActive]: P.Authenticated,
        [E.CancelPending]: P.Anonymous,
        [E.Logout]: P.Anonymous,
        [E.SessionExpired]: P.Anonymous,
      },
    },
    [P.AwaitingTotpLogin]: {
      on: {
        // Nessuna scorciatoia: solo TOTP_SUCCESS (o cancel/logout/expire)
        // completa un login TOTP in sospeso. SESSION_ACTIVE e LOGIN_SUCCESS
        // qui NON sono transizioni valide (evita bypass del secondo fattore).
        [E.TotpSuccess]: P.Authenticated,
        [E.CancelPending]: P.Anonymous,
        [E.Logout]: P.Anonymous,
        [E.SessionExpired]: P.Anonymous,
      },
    },
    [P.AwaitingTotpRestore]: {
      on: {
        [E.TotpSuccess]: P.Authenticated,
        [E.CancelPending]: P.Anonymous,
        [E.Logout]: P.Anonymous,
        [E.SessionExpired]: P.Anonymous,
      },
    },
    [P.Authenticated]: {
      on: {
        [E.SessionActive]: P.Authenticated,
        [E.LoginSuccess]: P.Authenticated,
        [E.TotpSuccess]: P.Authenticated,
        [E.Logout]: P.Anonymous,
        [E.SessionExpired]: P.Anonymous,
      },
    },
  },
})

/** True se l'evento è dichiarato per la fase corrente nella macchina. */
export function isAuthEventAllowed(phase: AuthPhase, event: AuthEventType): boolean {
  return Boolean(authMachine.config.states[phase]?.on?.[event])
}

/**
 * Calcola la fase successiva. Non lancia mai per transizioni non previste:
 * l'evento viene ignorato (`changed: false`, fase invariata). I test della
 * matrice verificano che ogni evento sia dichiarato/negato come previsto.
 */
export function transitionAuthPhase(
  phase: AuthPhase,
  event: AuthEventType,
): { phase: AuthPhase; changed: boolean; allowed: boolean } {
  const allowed = isAuthEventAllowed(phase, event)
  if (!allowed) {
    return { phase, changed: false, allowed: false }
  }
  const next = authMachine.transition(phase, { type: event })
  const nextPhase = next.value as AuthPhase
  return {
    phase: nextPhase,
    changed: nextPhase !== phase,
    allowed: true,
  }
}

/** Etichette pubbliche per gli stati derivati (usate dal controller). */
export function isTotpPhase(phase: AuthPhase): phase is typeof P.AwaitingTotpLogin | typeof P.AwaitingTotpRestore {
  return phase === P.AwaitingTotpLogin || phase === P.AwaitingTotpRestore
}

export type { AuthMachineStateConfig }
