import { describe, expect, it } from 'vitest'
import { currentInternalPath, resolveSafeRedirect } from '../src/redirect'

describe('resolveSafeRedirect', () => {
  it('accetta percorsi interni', () => {
    expect(resolveSafeRedirect('/dashboard')).toBe('/dashboard')
    expect(resolveSafeRedirect('/ricette/12?tab=passi#ingredienti')).toBe('/ricette/12?tab=passi#ingredienti')
  })

  it('rifiuta URL esterni, protocol-relative e schemi', () => {
    expect(resolveSafeRedirect('https://evil.example/phish')).toBe('/')
    expect(resolveSafeRedirect('//evil.example/phish')).toBe('/')
    expect(resolveSafeRedirect('/\\evil.example')).toBe('/')
    expect(resolveSafeRedirect('javascript:alert(1)')).toBe('/')
    expect(resolveSafeRedirect('/\n/evil.example')).toBe('/')
  })

  it('usa il fallback per valori non validi', () => {
    expect(resolveSafeRedirect(null, '/home')).toBe('/home')
    expect(resolveSafeRedirect('', '/home')).toBe('/home')
    expect(resolveSafeRedirect({ path: '/' }, '/home')).toBe('/home')
  })
})

describe('currentInternalPath', () => {
  it('ricostruisce path, query e hash', () => {
    expect(currentInternalPath({ pathname: '/famiglie', search: '?page=2', hash: '#top' })).toBe('/famiglie?page=2#top')
  })

  it('scarta path non interni', () => {
    expect(currentInternalPath({ pathname: '//evil.example' })).toBeNull()
    expect(currentInternalPath(null)).toBeNull()
  })
})
