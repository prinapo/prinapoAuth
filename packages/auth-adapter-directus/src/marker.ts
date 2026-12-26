export interface SessionMarker {
  mark(): void
  clear(): void
  has(): boolean
}

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

export const DEFAULT_MARKER_NAME = 'prinapo_auth_session'

/**
 * Marker non-httpOnly ("in questo browser esiste una sessione") usato solo per
 * decidere se tentare il ripristino dal cookie di refresh quando l'access token
 * manca. Non contiene segreti: se il cookie non c'è, il refresh fallisce in modo innocuo.
 */
export function createCookieSessionMarker(
  name = DEFAULT_MARKER_NAME,
  options: { maxAgeSeconds?: number; documentRef?: Document | null; locationRef?: Location | null } = {},
): SessionMarker {
  const maxAge = options.maxAgeSeconds ?? 60 * 60 * 24 * 30
  const getDocument = () => options.documentRef ?? (typeof document === 'undefined' ? null : document)
  const getLocation = () => options.locationRef ?? (typeof location === 'undefined' ? null : location)
  const secure = () => (getLocation()?.protocol === 'https:' ? '; Secure' : '')

  return {
    mark() {
      const doc = getDocument()
      if (!doc) return
      doc.cookie = `${name}=1; Max-Age=${maxAge}; Path=/; SameSite=Lax${secure()}`
    },
    clear() {
      const doc = getDocument()
      if (!doc) return
      doc.cookie = `${name}=; Max-Age=0; Path=/; SameSite=Lax${secure()}`
    },
    has() {
      const cookie = getDocument()?.cookie ?? ''
      return cookie.split(';').some(item => item.trimStart().startsWith(`${name}=1`))
    },
  }
}

export function createMemoryMarker(): SessionMarker {
  let active = false
  return {
    mark: () => {
      active = true
    },
    clear: () => {
      active = false
    },
    has: () => active,
  }
}
