import { describe, expect, it } from 'vitest'
import {
  AUTH_EVENTS as E,
  AUTH_PHASES as P,
  authMachine,
  isAuthEventAllowed,
  transitionAuthPhase,
  type AuthEventType,
  type AuthPhase,
} from '../src/machine'

const ALL_EVENTS = Object.values(E) as AuthEventType[]
const ALL_PHASES = Object.values(P) as AuthPhase[]

describe('authMachine — matrice stati × eventi', () => {
  it('parte da initializing', () => {
    expect(authMachine.initialState.value).toBe(P.Initializing)
  })

  it('initializing accetta solo gli esiti del restore', () => {
    expect(transitionAuthPhase(P.Initializing, E.RestoreNone)).toMatchObject({
      phase: P.Anonymous,
      changed: true,
      allowed: true,
    })
    expect(transitionAuthPhase(P.Initializing, E.RestoreFailed).phase).toBe(P.Anonymous)
    expect(transitionAuthPhase(P.Initializing, E.RestoreAuthenticated).phase).toBe(P.Authenticated)
    expect(transitionAuthPhase(P.Initializing, E.RestorePendingTotp).phase).toBe(P.AwaitingTotpRestore)
    expect(transitionAuthPhase(P.Initializing, E.LoginSuccess).allowed).toBe(false)
    expect(transitionAuthPhase(P.Initializing, E.LoginTotpRequired).allowed).toBe(false)
  })

  it('anonymous: login, TOTP, registrazione e sessione provider', () => {
    expect(transitionAuthPhase(P.Anonymous, E.LoginSuccess).phase).toBe(P.Authenticated)
    expect(transitionAuthPhase(P.Anonymous, E.LoginTotpRequired).phase).toBe(P.AwaitingTotpLogin)
    expect(transitionAuthPhase(P.Anonymous, E.RegisterVerificationRequired).phase).toBe(P.PendingVerification)
    expect(transitionAuthPhase(P.Anonymous, E.SessionActive).phase).toBe(P.Authenticated)
    expect(transitionAuthPhase(P.Anonymous, E.RestorePendingTotp).allowed).toBe(false)
  })

  it('TOTP in sospeso: nessuna scorciatoia per sessioni/eventi del provider', () => {
    for (const phase of [P.AwaitingTotpLogin, P.AwaitingTotpRestore]) {
      expect(transitionAuthPhase(phase, E.TotpSuccess).phase).toBe(P.Authenticated)
      expect(transitionAuthPhase(phase, E.CancelPending).phase).toBe(P.Anonymous)
      expect(transitionAuthPhase(phase, E.Logout).phase).toBe(P.Anonymous)
      expect(transitionAuthPhase(phase, E.SessionExpired).phase).toBe(P.Anonymous)
      // Bypass del secondo fattore: mai consentito.
      expect(transitionAuthPhase(phase, E.SessionActive).allowed).toBe(false)
      expect(transitionAuthPhase(phase, E.LoginSuccess).allowed).toBe(false)
      expect(transitionAuthPhase(phase, E.RestoreAuthenticated).allowed).toBe(false)
    }
  })

  it('pendingVerification e authenticated', () => {
    expect(transitionAuthPhase(P.PendingVerification, E.SessionActive).phase).toBe(P.Authenticated)
    expect(transitionAuthPhase(P.PendingVerification, E.LoginTotpRequired).phase).toBe(P.AwaitingTotpLogin)
    expect(transitionAuthPhase(P.PendingVerification, E.CancelPending).phase).toBe(P.Anonymous)
    expect(transitionAuthPhase(P.Authenticated, E.Logout).phase).toBe(P.Anonymous)
    expect(transitionAuthPhase(P.Authenticated, E.SessionExpired).phase).toBe(P.Anonymous)
    expect(transitionAuthPhase(P.Authenticated, E.SessionActive).phase).toBe(P.Authenticated)
  })

  it('ogni combinazione fase/evento è deterministica (allowed coerente, mai throw)', () => {
    for (const phase of ALL_PHASES) {
      for (const event of ALL_EVENTS) {
        const result = transitionAuthPhase(phase, event)
        expect(result.allowed).toBe(isAuthEventAllowed(phase, event))
        expect(ALL_PHASES).toContain(result.phase)
        if (!result.allowed) {
          expect(result.phase).toBe(phase)
          expect(result.changed).toBe(false)
        }
      }
    }
  })
})
