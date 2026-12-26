import { describe, expect, it } from 'vitest'
import { estimatePasswordStrength, passwordScoreLabelKey } from '../src/passwordStrength'

describe('estimatePasswordStrength', () => {
  it('password vuota: punteggio 0', async () => {
    await expect(estimatePasswordStrength('')).resolves.toMatchObject({ score: 0, guesses: null })
  })

  it('password banale e password lunga casuale hanno punteggi diversi', async () => {
    const weak = await estimatePasswordStrength('password')
    const strong = await estimatePasswordStrength('cavallo-batteria-graffetta-luna-2026!')
    expect(weak.score).toBeLessThanOrEqual(1)
    expect(strong.score).toBeGreaterThanOrEqual(3)
    expect(passwordScoreLabelKey(strong.score)).toMatch(/^strength\.[0-4]$/)
  })
})
