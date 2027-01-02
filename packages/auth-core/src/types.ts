export interface AuthUser {
  id: string
  email?: string | null
  firstName?: string | null
  lastName?: string | null
  displayName?: string | null
  role?: string | null
  emailVerified?: boolean
  [key: string]: unknown
}

export interface AuthCapabilities {
  passwordLogin: boolean
  totpLogin: boolean
  totpEnrollment: boolean
  passkeyLogin: boolean
  passkeyRegistration: boolean
  /** true se il login passkey funziona senza digitare l'email (credenziali discoverable). */
  discoverablePasskey: boolean
  passwordReset: boolean
  changePassword: boolean
  registration: boolean
}

export interface AuthSession {
  user: AuthUser | null
  expiresAt?: number | null
}

export type AuthLoginResult =
  | { status: 'authenticated'; session: AuthSession }
  | { status: 'totp_required'; identity?: string | null }
  | { status: 'verification_required'; identity?: string | null }

export interface PasskeyInfo {
  id: string
  label?: string | null
  createdAt?: string | null
  lastUsedAt?: string | null
}

export interface TotpFactor {
  id: string
  friendlyName?: string | null
  createdAt?: string | null
}

export interface TotpEnrollment {
  factorId: string
  secret: string
  uri: string
  qrCode?: string | null
}

export interface AuthAdapter {
  readonly id: string
  capabilities(): AuthCapabilities
  init?(): Promise<void>
  /** Ripristino all'avvio: può restituire totp_required se serve il secondo fattore. */
  restore?(): Promise<AuthLoginResult | null>
  getSession(): Promise<AuthSession | null>
  loginWithPassword(input: { email: string; password: string }): Promise<AuthLoginResult>
  register?(input: { email: string; password: string; displayName?: string }): Promise<AuthLoginResult>
  submitTotp?(input: { code: string }): Promise<AuthLoginResult>
  loginWithPasskey?(input?: { email?: string }): Promise<AuthLoginResult>
  requestPasswordReset(email: string, redirectTo?: string): Promise<void>
  resetPassword(input: { token?: string; password: string }): Promise<void>
  changePassword(input: { currentPassword?: string; newPassword: string }): Promise<void>
  logout(): Promise<void>
  /** Annulla credenziali/challenge di un login in sospeso (TOTP, passkey). */
  cancelPendingAuth?(): void | Promise<void>
  listPasskeys?(): Promise<PasskeyInfo[]>
  registerPasskey?(input?: { label?: string }): Promise<PasskeyInfo>
  removePasskey?(id: string): Promise<void>
  listTotpFactors?(): Promise<TotpFactor[]>
  enrollTotp?(): Promise<TotpEnrollment>
  verifyTotpEnrollment?(input: { factorId: string; code: string }): Promise<void>
  disableTotp?(factorId: string): Promise<void>
  refresh?(): Promise<AuthSession | null>
  onAuthStateChange?(listener: (session: AuthSession | null) => void): () => void
  destroy?(): void
}

import type { AuthPhase } from './machine'

export type PendingTotpOrigin = 'login' | 'restore'

export interface AuthControllerState {
  status: 'loading' | 'anonymous' | 'authenticated'
  /** Fase della macchina a stati (vedi @prinapo/auth-core/machine). */
  phase: AuthPhase
  user: AuthUser | null
  session: AuthSession | null
  capabilities: AuthCapabilities
  initialized: boolean
  pendingTotp: boolean
  /** Email/identità dell'accesso con secondo fattore in sospeso (se nota). */
  pendingIdentity: string | null
  /** Origine del pending TOTP: login appena tentato o sessione ripristinata. */
  pendingOrigin: PendingTotpOrigin | null
  pendingVerification: boolean
  loading: boolean
  error: import('./errors').AuthError | null
}
