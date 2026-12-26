import { describe, expect, it, vi } from 'vitest'
import { createSingleFlight, withCrossTabLock } from '../src/async'
import { decodeJwtPayload, isTokenExpiring, tokenExpiresAt } from '../src/jwt'

function fakeJwt(payload: Record<string, unknown>): string {
  const encode = (value: unknown) =>
    btoa(JSON.stringify(value)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(payload)}.firma`
}

describe('jwt helpers', () => {
  it('decodifica il payload senza verificare la firma', () => {
    const token = fakeJwt({ sub: 'u1', role: 'admin', exp: 2_000_000_000 })
    expect(decodeJwtPayload(token)).toMatchObject({ sub: 'u1', role: 'admin' })
    expect(tokenExpiresAt(token)).toBe(2_000_000_000_000)
  })

  it('isTokenExpiring rispetta il leeway', () => {
    const now = 1_000_000
    const token = fakeJwt({ exp: Math.floor((now + 60_000) / 1000) })
    expect(isTokenExpiring(token, 120_000, now)).toBe(true)
    expect(isTokenExpiring(token, 30_000, now)).toBe(false)
  })

  it('un token non decodificabile non è considerato in scadenza', () => {
    expect(isTokenExpiring('token-statico', 60_000, 0)).toBe(false)
    expect(decodeJwtPayload('')).toBeNull()
    expect(decodeJwtPayload('a.b.c')).toBeNull()
  })
})

describe('async helpers', () => {
  it('createSingleFlight condivide la stessa promise tra chiamate concorrenti', async () => {
    const task = vi.fn(async () => {
      await Promise.resolve()
      return 'ok'
    })
    const run = createSingleFlight(task)
    const [a, b] = await Promise.all([run(), run()])
    expect(a).toBe('ok')
    expect(b).toBe('ok')
    expect(task).toHaveBeenCalledTimes(1)
    await run()
    expect(task).toHaveBeenCalledTimes(2)
  })

  it('withCrossTabLock usa il lock manager quando disponibile', async () => {
    const request = vi.fn(async (_name: string, callback: () => Promise<unknown>) => callback())
    const locks = { request: request as unknown as <T>(name: string, callback: () => Promise<T>) => Promise<T> }
    await expect(withCrossTabLock(locks, 'auth-refresh', async () => 42)).resolves.toBe(42)
    expect(request).toHaveBeenCalledWith('auth-refresh', expect.any(Function))
    await expect(withCrossTabLock(null, 'auth-refresh', async () => 'senza-lock')).resolves.toBe('senza-lock')
  })
})
