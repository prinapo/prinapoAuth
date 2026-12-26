export type AuthErrorCode =
  | 'INVALID_CREDENTIALS'
  | 'INVALID_EMAIL'
  | 'EMAIL_NOT_CONFIRMED'
  | 'ACCOUNT_DISABLED'
  | 'EMAIL_IN_USE'
  | 'TOTP_REQUIRED'
  | 'TOTP_INVALID'
  | 'PASSKEY_UNAVAILABLE'
  | 'PASSKEY_CANCELLED'
  | 'PASSKEY_FAILED'
  | 'PASSKEY_NOT_FOUND'
  | 'WEAK_PASSWORD'
  | 'RATE_LIMITED'
  | 'NETWORK'
  | 'SERVER_ERROR'
  | 'SESSION_EXPIRED'
  | 'INVALID_TOKEN'
  | 'NOT_AUTHENTICATED'
  | 'FORBIDDEN'
  | 'UNSUPPORTED'
  | 'UNKNOWN'

export interface AuthErrorOptions {
  status?: number
  cause?: unknown
  retryable?: boolean
}

/** Errore normalizzato: la UI gestisce codici, non messaggi nativi dei provider. */
export class AuthError extends Error {
  readonly code: AuthErrorCode
  readonly status?: number
  readonly retryable: boolean
  override readonly cause?: unknown

  constructor(code: AuthErrorCode, message?: string, options: AuthErrorOptions = {}) {
    super(message ?? code)
    this.name = 'AuthError'
    this.code = code
    this.status = options.status
    this.retryable = options.retryable ?? (code === 'NETWORK' || code === 'SERVER_ERROR')
    this.cause = options.cause
  }
}

export function isAuthError(error: unknown): error is AuthError {
  return error instanceof AuthError
}

/** Converte qualunque errore in AuthError, preservando la causa. */
export function toAuthError(error: unknown, fallback: AuthErrorCode = 'UNKNOWN'): AuthError {
  if (error instanceof AuthError) return error
  const message =
    error instanceof Error ? error.message : typeof error === 'string' ? error : 'Errore di autenticazione'
  return new AuthError(fallback, message, { cause: error })
}

export function unsupported(feature: string): AuthError {
  return new AuthError('UNSUPPORTED', `Funzione non supportata dal provider: ${feature}`)
}
