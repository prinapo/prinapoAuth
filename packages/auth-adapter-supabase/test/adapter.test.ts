import { describe, expect, it, vi } from 'vitest'
import {
  createSupabaseAdapter,
  mapSupabaseError,
  type SupabaseAuthLike,
  type SupabaseClientLike,
  type SupabaseSessionLike,
} from '../src/index'

const user = {
  id: 'u1',
  email: 'collezionista@example.org',
  email_confirmed_at: '2026-01-01T00:00:00.000Z',
  user_metadata: { full_name: 'Mario Rossi' },
}

const session: SupabaseSessionLike = { user, expires_at: 2_000_000_000 }

function fakeAuth(overrides: Partial<SupabaseAuthLike> = {}) {
  let authListener: ((event: string, session: SupabaseSessionLike | null) => void) | null = null
  const unsubscribe = vi.fn()
  const auth: SupabaseAuthLike = {
    signInWithPassword: vi.fn(async () => ({ data: { user, session }, error: null })),
    signUp: vi.fn(async () => ({ data: { user, session }, error: null })),
    signOut: vi.fn(async () => ({ error: null })),
    getSession: vi.fn(async () => ({ data: { session }, error: null })),
    refreshSession: vi.fn(async () => ({ data: { session }, error: null })),
    onAuthStateChange: vi.fn(callback => {
      authListener = callback
      return { data: { subscription: { unsubscribe } } }
    }),
    resetPasswordForEmail: vi.fn(async () => ({ error: null })),
    updateUser: vi.fn(async () => ({ error: null })),
    mfa: {
      listFactors: vi.fn(async () => ({ data: { all: [], totp: [] }, error: null })),
      getAuthenticatorAssuranceLevel: vi.fn(async () => ({
        data: { currentLevel: 'aal1' as const, nextLevel: 'aal1' as const },
        error: null,
      })),
      challenge: vi.fn(async () => ({ data: { id: 'challenge-1' }, error: null })),
      verify: vi.fn(async () => ({ data: {}, error: null })),
      challengeAndVerify: vi.fn(async () => ({ data: {}, error: null })),
      enroll: vi.fn(async () => ({
        data: {
          id: 'factor-new',
          totp: { secret: 'SECRET', uri: 'otpauth://totp/x', qr_code: 'data:image/svg+xml;base64,xx' },
        },
        error: null,
      })),
      unenroll: vi.fn(async () => ({ data: {}, error: null })),
    },
    passkey: {
      list: vi.fn(async () => ({
        data: [{ id: 'pk1', name: 'Portatile', createdAt: '2026-02-01T00:00:00.000Z' }],
        error: null,
      })),
      delete: vi.fn(async () => ({ data: {}, error: null })),
    },
    registerPasskey: vi.fn(async () => ({ data: { id: 'pk1' }, error: null })),
    signInWithPasskey: vi.fn(async () => ({ data: { session }, error: null })),
    ...overrides,
  }
  const client: SupabaseClientLike = { auth }
  return {
    client,
    auth,
    unsubscribe,
    emit: (event: string, next: SupabaseSessionLike | null) => authListener?.(event, next),
  }
}

describe('Supabase adapter', () => {
  it('espone le capacità in base alle API passkey disponibili', () => {
    const { client } = fakeAuth()
    const adapter = createSupabaseAdapter({ client })
    expect(adapter.capabilities()).toMatchObject({
      passwordLogin: true,
      totpLogin: true,
      totpEnrollment: true,
      passkeyLogin: true,
      passkeyRegistration: true,
      discoverablePasskey: true,
    })
    const { client: noPasskey } = fakeAuth({
      passkey: undefined,
      signInWithPasskey: undefined,
      registerPasskey: undefined,
    })
    expect(createSupabaseAdapter({ client: noPasskey }).capabilities().passkeyLogin).toBe(false)
  })

  it('login senza MFA restituisce la sessione mappata', async () => {
    const { client, auth } = fakeAuth()
    const adapter = createSupabaseAdapter({ client })
    const result = await adapter.loginWithPassword({ email: 'collezionista@example.org', password: 'pw' })
    expect(auth.signInWithPassword).toHaveBeenCalledWith({ email: 'collezionista@example.org', password: 'pw' })
    expect(result).toMatchObject({
      status: 'authenticated',
      session: { user: { id: 'u1', displayName: 'Mario Rossi', emailVerified: true }, expiresAt: 2_000_000_000_000 },
    })
  })

  it('login con TOTP attivo richiede il codice e poi verifica challenge', async () => {
    const { client, auth } = fakeAuth()
    vi.mocked(auth.mfa.listFactors).mockResolvedValue({
      data: { all: [{ id: 'f1', factor_type: 'totp', status: 'verified' }], totp: [] },
      error: null,
    })
    const adapter = createSupabaseAdapter({ client })
    const first = await adapter.loginWithPassword({ email: 'collezionista@example.org', password: 'pw' })
    expect(first).toMatchObject({ status: 'totp_required', identity: 'collezionista@example.org' })
    expect(auth.mfa.challenge).not.toHaveBeenCalled()
    const second = await adapter.submitTotp?.({ code: '123456' })
    expect(auth.mfa.challenge).toHaveBeenCalledWith({ factorId: 'f1' })
    expect(auth.mfa.verify).toHaveBeenCalledWith({ factorId: 'f1', challengeId: 'challenge-1', code: '123456' })
    expect(second?.status).toBe('authenticated')
  })

  it('TOTP errato: errore normalizzato e fattore ancora in sospeso', async () => {
    const { client, auth } = fakeAuth()
    vi.mocked(auth.mfa.listFactors).mockResolvedValue({
      data: { all: [{ id: 'f1', factor_type: 'totp', status: 'verified' }], totp: [] },
      error: null,
    })
    vi.mocked(auth.mfa.verify).mockResolvedValue({
      data: {},
      error: { code: 'mfa_verification_failed', message: 'Invalid TOTP code entered', status: 400 },
    })
    const adapter = createSupabaseAdapter({ client })
    await adapter.loginWithPassword({ email: 'a@b.it', password: 'pw' })
    await expect(adapter.submitTotp?.({ code: '000000' })).rejects.toMatchObject({ code: 'TOTP_INVALID' })
    await expect(adapter.submitTotp?.({ code: '000000' })).rejects.toMatchObject({ code: 'TOTP_INVALID' })
    expect(auth.mfa.challenge).toHaveBeenCalledTimes(2)
  })

  it('non inoltra il SIGNED_IN intermedio (aal1) durante il login con TOTP', async () => {
    let authListener: ((event: string, session: SupabaseSessionLike | null) => void) | null = null
    const { client, auth } = fakeAuth()
    vi.mocked(auth.onAuthStateChange).mockImplementation(callback => {
      authListener = callback
      return { data: { subscription: { unsubscribe: vi.fn() } } }
    })
    vi.mocked(auth.mfa.listFactors).mockResolvedValue({
      data: { all: [{ id: 'f1', factor_type: 'totp', status: 'verified' }], totp: [] },
      error: null,
    })
    vi.mocked(auth.signInWithPassword).mockImplementation(async () => {
      // Comportamento reale di supabase-js: evento prima che la promise risolva.
      authListener?.('SIGNED_IN', session)
      return { data: { user, session }, error: null }
    })
    const adapter = createSupabaseAdapter({ client })
    await adapter.init?.()
    const listener = vi.fn()
    adapter.onAuthStateChange?.(listener)

    const result = await adapter.loginWithPassword({ email: 'collezionista@example.org', password: 'pw' })

    expect(result).toMatchObject({ status: 'totp_required', identity: 'collezionista@example.org' })
    expect(listener).not.toHaveBeenCalled()

    // Anche dopo il login parziale, mentre il TOTP è in sospeso, un refresh
    // del token aal1 non deve inoltrare una sessione (bypass del 2° fattore).
    const emitAuth = authListener as unknown as (event: string, nextSession: SupabaseSessionLike | null) => void
    emitAuth('TOKEN_REFRESHED', session)
    emitAuth('SIGNED_IN', session)
    expect(listener).not.toHaveBeenCalled()

    await adapter.cancelPendingAuth?.()
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
  })

  it('durante il login non emette il SIGNED_IN intermedio (nessun doppio evento)', async () => {
    let authListener: ((event: string, session: SupabaseSessionLike | null) => void) | null = null
    const { client, auth } = fakeAuth()
    vi.mocked(auth.onAuthStateChange).mockImplementation(callback => {
      authListener = callback
      return { data: { subscription: { unsubscribe: vi.fn() } } }
    })
    vi.mocked(auth.signInWithPassword).mockImplementation(async () => {
      authListener?.('SIGNED_IN', session)
      return { data: { user, session }, error: null }
    })
    const adapter = createSupabaseAdapter({ client })
    await adapter.init?.()
    const listener = vi.fn()
    adapter.onAuthStateChange?.(listener)

    const result = await adapter.loginWithPassword({ email: 'collezionista@example.org', password: 'pw' })

    expect(result.status).toBe('authenticated')
    expect(listener).not.toHaveBeenCalled()
  })

  it('credenziali errate e rate limit sono mappati', async () => {
    const { client, auth } = fakeAuth()
    vi.mocked(auth.signInWithPassword).mockResolvedValue({
      data: { user: null, session: null },
      error: { code: 'invalid_credentials', message: 'Invalid login credentials', status: 400 },
    })
    const adapter = createSupabaseAdapter({ client })
    await expect(adapter.loginWithPassword({ email: 'a@b.it', password: 'x' })).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
    })
    expect(mapSupabaseError({ message: 'Email rate limit exceeded', status: 429 })).toMatchObject({
      code: 'RATE_LIMITED',
    })
  })

  it('registrazione: con sessione immediata restituisce autenticato, senza sessione chiede verifica email', async () => {
    const { client, auth } = fakeAuth()
    const adapter = createSupabaseAdapter({ client })
    const immediate = await adapter.register?.({
      email: 'nuovo@example.org',
      password: 'Password-lunga-2026!',
      displayName: 'Nuovo Utente',
    })
    expect(auth.signUp).toHaveBeenCalledWith({
      email: 'nuovo@example.org',
      password: 'Password-lunga-2026!',
      options: { data: { full_name: 'Nuovo Utente' } },
    })
    expect(immediate).toMatchObject({ status: 'authenticated', session: { user: { id: 'u1' } } })

    vi.mocked(auth.signUp).mockResolvedValue({ data: { user, session: null }, error: null })
    const pending = await adapter.register?.({ email: 'altro@example.org', password: 'Password-lunga-2026!' })
    expect(pending).toEqual({ status: 'verification_required', identity: 'altro@example.org' })
  })

  it('mappa errori di registrazione e account', () => {
    expect(mapSupabaseError({ code: 'email_exists', message: 'User already registered' })).toMatchObject({
      code: 'EMAIL_IN_USE',
    })
    expect(mapSupabaseError({ code: 'email_not_confirmed', message: 'Email not confirmed' })).toMatchObject({
      code: 'EMAIL_NOT_CONFIRMED',
    })
    expect(mapSupabaseError({ code: 'user_banned', message: 'User is banned' })).toMatchObject({
      code: 'ACCOUNT_DISABLED',
    })
    expect(
      mapSupabaseError({ code: 'invalid_email', message: 'Unable to validate email address: invalid format' }),
    ).toMatchObject({ code: 'INVALID_EMAIL' })
  })

  it('cancelPendingAuth azzera il fattore TOTP in sospeso', async () => {
    const { client, auth } = fakeAuth()
    vi.mocked(auth.mfa.listFactors).mockResolvedValue({
      data: { all: [{ id: 'f1', factor_type: 'totp', status: 'verified' }], totp: [] },
      error: null,
    })
    const adapter = createSupabaseAdapter({ client })
    await adapter.loginWithPassword({ email: 'a@b.it', password: 'pw' })
    await adapter.cancelPendingAuth?.()
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
    await expect(adapter.submitTotp?.({ code: '123456' })).rejects.toMatchObject({ code: 'TOTP_INVALID' })
    expect(auth.mfa.challenge).not.toHaveBeenCalled()
  })

  it('restore con TOTP attivo e sessione aal1: richiede il codice e non emette sessioni intermedie', async () => {
    let authListener: ((event: string, session: SupabaseSessionLike | null) => void) | null = null
    const { client, auth } = fakeAuth()
    vi.mocked(auth.onAuthStateChange).mockImplementation(callback => {
      authListener = callback
      return { data: { subscription: { unsubscribe: vi.fn() } } }
    })
    vi.mocked(auth.mfa.listFactors).mockResolvedValue({
      data: { all: [{ id: 'f1', factor_type: 'totp', status: 'verified' }], totp: [] },
      error: null,
    })
    vi.mocked(auth.getSession).mockImplementation(async () => {
      // supabase-js può notificare INITIAL_SESSION durante il ripristino.
      authListener?.('INITIAL_SESSION', session)
      return { data: { session }, error: null }
    })
    const adapter = createSupabaseAdapter({ client })
    await adapter.init?.()
    const listener = vi.fn()
    adapter.onAuthStateChange?.(listener)

    await expect(adapter.restore?.()).resolves.toEqual({
      status: 'totp_required',
      identity: 'collezionista@example.org',
    })
    expect(listener).not.toHaveBeenCalled()

    // Dopo il restore il fattore è in sospeso: il codice completa il login.
    const second = await adapter.submitTotp?.({ code: '123456' })
    expect(second?.status).toBe('authenticated')
    expect(auth.mfa.challenge).toHaveBeenCalledWith({ factorId: 'f1' })
  })

  it('restore con sessione aal2 o senza TOTP restituisce la sessione autenticata', async () => {
    const { client, auth } = fakeAuth()
    vi.mocked(auth.mfa.listFactors).mockResolvedValue({
      data: { all: [{ id: 'f1', factor_type: 'totp', status: 'verified' }], totp: [] },
      error: null,
    })
    vi.mocked(auth.mfa.getAuthenticatorAssuranceLevel).mockResolvedValue({
      data: { currentLevel: 'aal2', nextLevel: 'aal2' },
      error: null,
    })
    const adapter = createSupabaseAdapter({ client })
    await expect(adapter.restore?.()).resolves.toMatchObject({
      status: 'authenticated',
      session: { user: { id: 'u1' } },
    })
    // Sessione già aal2: inutile interrogare la rete per i fattori.
    expect(auth.mfa.listFactors).not.toHaveBeenCalled()

    const { client: clientNoMfa, auth: authNoMfa } = fakeAuth()
    const adapterNoMfa = createSupabaseAdapter({ client: clientNoMfa })
    await expect(adapterNoMfa.restore?.()).resolves.toMatchObject({ status: 'authenticated' })

    vi.mocked(authNoMfa.getSession).mockResolvedValue({ data: { session: null }, error: null })
    await expect(adapterNoMfa.restore?.()).resolves.toBeNull()
  })

  it('restore offline o con listFactors lento: non perde la sessione e non blocca il boot', async () => {
    // Rete assente: listFactors fallisce.
    const { client, auth } = fakeAuth()
    vi.mocked(auth.mfa.listFactors).mockRejectedValueOnce(new Error('Failed to fetch'))
    const adapter = createSupabaseAdapter({ client })
    await expect(adapter.restore?.()).resolves.toMatchObject({
      status: 'authenticated',
      session: { user: { id: 'u1' } },
    })

    // Rete appesa: il timeout mfaTimeoutMs sblocca il restore.
    const { client: clientSlow, auth: authSlow } = fakeAuth()
    vi.mocked(authSlow.mfa.listFactors).mockImplementationOnce(() => new Promise(() => {}))
    const timeoutAdapter = createSupabaseAdapter({ client: clientSlow, mfaTimeoutMs: 15 })
    await expect(timeoutAdapter.restore?.()).resolves.toMatchObject({
      status: 'authenticated',
      session: { user: { id: 'u1' } },
    })
  })

  it('passkey: login, elenco, registrazione, rimozione', async () => {
    const { client, auth } = fakeAuth()
    const adapter = createSupabaseAdapter({ client })
    expect(await adapter.loginWithPasskey?.()).toMatchObject({ status: 'authenticated' })
    expect(auth.signInWithPasskey).toHaveBeenCalled()
    const list = await adapter.listPasskeys?.()
    expect(list).toEqual([{ id: 'pk1', label: 'Portatile', createdAt: '2026-02-01T00:00:00.000Z', lastUsedAt: null }])
    const created = await adapter.registerPasskey?.({ label: 'Portatile' })
    expect(created?.id).toBe('pk1')
    expect(auth.registerPasskey).toHaveBeenCalled()
    await adapter.removePasskey?.('pk1')
    expect(auth.passkey?.delete).toHaveBeenCalledWith({ passkeyId: 'pk1' })
  })

  it('passkey annullata dal browser: errore normalizzato', async () => {
    const { client, auth } = fakeAuth()
    vi.mocked(auth.signInWithPasskey!).mockResolvedValue({
      data: null,
      error: { code: 'passkey_authentication_error', message: 'Passkey authentication cancelled', status: 400 },
    })
    const adapter = createSupabaseAdapter({ client })
    await expect(adapter.loginWithPasskey?.()).rejects.toMatchObject({ code: 'PASSKEY_CANCELLED' })
  })

  it('TOTP management: elenco, enrollment, verifica, disattivazione', async () => {
    const { client, auth } = fakeAuth()
    vi.mocked(auth.mfa.listFactors).mockResolvedValue({
      data: {
        all: [
          {
            id: 'f1',
            factor_type: 'totp',
            status: 'verified',
            friendly_name: 'Telefono',
            created_at: '2026-01-02T00:00:00.000Z',
          },
          { id: 'f2', factor_type: 'totp', status: 'unverified' },
          { id: 'p1', factor_type: 'phone', status: 'verified' },
        ],
      },
      error: null,
    })
    const adapter = createSupabaseAdapter({ client })
    expect(await adapter.listTotpFactors?.()).toEqual([
      { id: 'f1', friendlyName: 'Telefono', createdAt: '2026-01-02T00:00:00.000Z' },
      { id: 'f2', friendlyName: null, createdAt: null },
    ])
    const enrollment = await adapter.enrollTotp?.()
    expect(enrollment).toEqual({
      factorId: 'factor-new',
      secret: 'SECRET',
      uri: 'otpauth://totp/x',
      qrCode: 'data:image/svg+xml;base64,xx',
    })
    await adapter.verifyTotpEnrollment?.({ factorId: 'factor-new', code: '123456' })
    expect(auth.mfa.challengeAndVerify).toHaveBeenCalledWith({ factorId: 'factor-new', code: '123456' })
    await adapter.disableTotp?.('f1')
    expect(auth.mfa.unenroll).toHaveBeenCalledWith({ factorId: 'f1' })
  })

  it('reset password usa redirectTo e updateUser; cambio password mappa weak password', async () => {
    const { client, auth } = fakeAuth()
    const adapter = createSupabaseAdapter({ client, resetRedirectTo: 'https://app.example.org/#/reset' })
    await adapter.requestPasswordReset('a@b.it')
    expect(auth.resetPasswordForEmail).toHaveBeenCalledWith('a@b.it', { redirectTo: 'https://app.example.org/#/reset' })
    await adapter.resetPassword({ password: 'nuova-password' })
    expect(auth.updateUser).toHaveBeenCalledWith({ password: 'nuova-password' })
    vi.mocked(auth.updateUser).mockResolvedValue({
      error: { code: 'weak_password', message: 'Weak password', status: 422 },
    })
    await expect(adapter.changePassword({ newPassword: 'x' })).rejects.toMatchObject({ code: 'WEAK_PASSWORD' })
  })

  it('onAuthStateChange inoltra sessioni e SIGNED_OUT, destroy disiscrive', async () => {
    const { client, emit, unsubscribe } = fakeAuth()
    const adapter = createSupabaseAdapter({ client })
    const listener = vi.fn()
    adapter.onAuthStateChange?.(listener)
    emit('TOKEN_REFRESHED', session)
    expect(listener).toHaveBeenLastCalledWith(expect.objectContaining({ user: expect.objectContaining({ id: 'u1' }) }))
    emit('SIGNED_OUT', null)
    expect(listener).toHaveBeenLastCalledWith(null)
    adapter.destroy?.()
    expect(unsubscribe).toHaveBeenCalled()
  })

  it('refresh restituisce la sessione aggiornata', async () => {
    const { client, auth } = fakeAuth()
    const adapter = createSupabaseAdapter({ client })
    const refreshed = await adapter.refresh?.()
    expect(refreshed?.user?.id).toBe('u1')
    expect(auth.refreshSession).toHaveBeenCalled()
  })
})
