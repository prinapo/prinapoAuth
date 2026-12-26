/**
 * Accetta solo percorsi interni. Rifiuta URL assoluti, protocol-relative
 * (`//host`), backslash, schemi (`javascript:`) e caratteri di controllo.
 * È la difesa contro gli open redirect dopo il login.
 */
export function resolveSafeRedirect(candidate: unknown, fallback = '/'): string {
  if (typeof candidate !== 'string') return fallback
  const value = candidate.trim()
  if (!value) return fallback
  if (!value.startsWith('/')) return fallback
  if (value.startsWith('//') || value.includes('\\')) return fallback
  // eslint-disable-next-line no-control-regex -- rifiutiamo intenzionalmente caratteri di controllo
  if (/[\u0000-\u001f\u007f]/.test(value)) return fallback
  if (/^\/[a-z][a-z0-9+.-]*:/i.test(value)) return fallback
  return value
}

/** Restituisce il path interno corrente (pathname + search + hash) o null se non sicuro. */
export function currentInternalPath(
  location: { pathname?: string; search?: string; hash?: string } | null | undefined,
): string | null {
  if (!location?.pathname?.startsWith('/')) return null
  const candidate = `${location.pathname}${location.search ?? ''}${location.hash ?? ''}`
  return resolveSafeRedirect(candidate, '') || null
}
