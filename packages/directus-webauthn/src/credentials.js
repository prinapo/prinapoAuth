const MAX_LABEL = 60

export const USER_FIELDS = ['id', 'email', 'first_name', 'last_name', 'role', 'status', 'auth_data']

export function parseAuthData(value) {
  if (!value) return {}
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value)
      return parsed && typeof parsed === 'object' ? parsed : {}
    } catch {
      return {}
    }
  }
  return typeof value === 'object' ? value : {}
}

export function credentialsOf(user) {
  const authData = parseAuthData(user?.auth_data)
  return Array.isArray(authData.webauthn) ? authData.webauthn : []
}

export function deviceLabel(req) {
  const ua = String(req?.get?.('user-agent') || '')
  if (/iPhone|iPad|iPod/i.test(ua)) return 'iPhone / iPad'
  if (/Android/i.test(ua)) return 'Android'
  if (/Macintosh|Mac OS X/i.test(ua)) return 'Mac'
  if (/Windows/i.test(ua)) return 'Windows'
  if (/Linux/i.test(ua)) return 'Linux'
  return 'Dispositivo'
}

export function sanitizeLabel(value, req) {
  const label = String(value ?? '')
    .trim()
    .slice(0, MAX_LABEL)
  return label || deviceLabel(req)
}

export function publicCredential(credential) {
  return {
    id: credential.id,
    label: credential.label || 'Dispositivo',
    createdAt: credential.createdAt || null,
    lastUsedAt: credential.lastUsedAt || null,
    transports: credential.transports || [],
  }
}

export async function findUserByEmail(context, email) {
  return context
    .database('directus_users')
    .select(...USER_FIELDS)
    .whereRaw('lower(email) = ?', [email])
    .first()
}

export async function findUserById(context, id) {
  return context
    .database('directus_users')
    .select(...USER_FIELDS)
    .where({ id })
    .first()
}

/**
 * Ricerca per credenziale (login discoverable senza email). Le credenziali
 * sono in `auth_data.webauthn`: per un numero contenuto di utenti staff la
 * scansione è accettabile; con grandi basi utenti conviene una tabella dedicata.
 */
export async function findUserByCredentialId(context, credentialId) {
  const rows = await context
    .database('directus_users')
    .select(...USER_FIELDS)
    .whereNotNull('auth_data')
  return rows.find(row => credentialsOf(row).some(credential => credential.id === credentialId))
}

export async function saveCredentials(context, user, credentials) {
  const authData = { ...parseAuthData(user.auth_data), webauthn: credentials }
  await context.database('directus_users').where({ id: user.id }).update({ auth_data: authData })
}
