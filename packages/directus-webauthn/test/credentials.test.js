import { describe, expect, it } from 'vitest'
import {
  credentialsOf,
  findUserByCredentialId,
  parseAuthData,
  publicCredential,
  sanitizeLabel,
} from '../src/credentials.js'

function fakeContext(users) {
  return {
    database(table) {
      if (table !== 'directus_users') throw new Error(`tabella inattesa: ${table}`)
      return {
        select() {
          const builder = {
            whereNotNull() {
              return Promise.resolve(users.filter(user => user.auth_data != null))
            },
          }
          return builder
        },
      }
    },
  }
}

describe('credentials helpers', () => {
  it('parseAuthData gestisce null, stringhe JSON e oggetti', () => {
    expect(parseAuthData(null)).toEqual({})
    expect(parseAuthData('{"webauthn":[]}')).toEqual({ webauthn: [] })
    expect(parseAuthData('non-json')).toEqual({})
    expect(parseAuthData({ a: 1 })).toEqual({ a: 1 })
  })

  it("credentialsOf estrae solo l'array webauthn", () => {
    expect(credentialsOf({ auth_data: { webauthn: [{ id: 'a' }] } })).toEqual([{ id: 'a' }])
    expect(credentialsOf({ auth_data: { webauthn: 'x' } })).toEqual([])
    expect(credentialsOf(null)).toEqual([])
  })

  it('sanitizeLabel usa il dispositivo dal user-agent o il fallback', () => {
    const req = { get: name => (name === 'user-agent' ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' : '') }
    expect(sanitizeLabel('', req)).toBe('iPhone / iPad')
    expect(sanitizeLabel('  Il mio telefono  ', req)).toBe('Il mio telefono')
    expect(sanitizeLabel('x'.repeat(100), req)).toHaveLength(60)
  })

  it('publicCredential non espone la chiave pubblica', () => {
    const out = publicCredential({ id: 'c1', publicKey: 'segreta', counter: 3, label: 'Mac', transports: ['internal'] })
    expect(out).toEqual({ id: 'c1', label: 'Mac', createdAt: null, lastUsedAt: null, transports: ['internal'] })
    expect(JSON.stringify(out)).not.toContain('segreta')
  })

  it("findUserByCredentialId trova l'utente proprietario della passkey", async () => {
    const users = [
      { id: 'u1', status: 'active', auth_data: { webauthn: [{ id: 'cred-1' }] } },
      { id: 'u2', status: 'active', auth_data: { webauthn: [{ id: 'cred-2' }] } },
      { id: 'u3', status: 'active', auth_data: null },
    ]
    const context = fakeContext(users)
    expect((await findUserByCredentialId(context, 'cred-2'))?.id).toBe('u2')
    expect(await findUserByCredentialId(context, 'sconosciuta')).toBeUndefined()
  })
})
