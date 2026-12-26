import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_PASSWORD_POLICY, getPasswordPolicy, setPasswordPolicy } from '../src/policy'

describe('password policy', () => {
  afterEach(() => setPasswordPolicy())

  it('default: minimo 12 caratteri', () => {
    expect(getPasswordPolicy()).toEqual(DEFAULT_PASSWORD_POLICY)
    expect(getPasswordPolicy().minLength).toBe(12)
  })

  it('setPasswordPolicy applica override parziali e reset', () => {
    setPasswordPolicy({ minLength: 16 })
    expect(getPasswordPolicy().minLength).toBe(16)
    setPasswordPolicy()
    expect(getPasswordPolicy().minLength).toBe(12)
  })
})
