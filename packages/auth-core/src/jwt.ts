/**
 * Lettura NON verificata del payload JWT. Serve solo lato client per sapere
 * quando un access token sta per scadere: la validità è sempre decisa dal server.
 */
export function decodeJwtPayload(token: string | null | undefined): Record<string, unknown> | null {
  if (!token) return null
  try {
    const part = token.split('.', 2)[1]
    if (!part) return null
    const base64 = part.replaceAll('-', '+').replaceAll('_', '/')
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=')
    const parsed: unknown = JSON.parse(globalThis.atob(padded))
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null
  } catch {
    return null
  }
}

export function tokenExpiresAt(token: string | null | undefined): number | null {
  const exp = decodeJwtPayload(token)?.exp
  return typeof exp === 'number' ? exp * 1000 : null
}

/**
 * True se il token è scaduto o scade entro `leewayMs`. Un token non
 * decodificabile non è considerato in scadenza: decide il server.
 */
export function isTokenExpiring(token: string | null | undefined, leewayMs = 0, now = Date.now()): boolean {
  const expiresAt = tokenExpiresAt(token)
  if (expiresAt === null) return false
  return expiresAt - now <= leewayMs
}
