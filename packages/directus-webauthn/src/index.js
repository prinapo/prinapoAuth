/**
 * Estensione endpoint Directus: passkey / WebAuthn per Prinapo Auth.
 *
 * - challenge firmate HMAC e MONOUSO (consumate al primo verify);
 * - login discoverable senza email e login classico con email, con risposte
 *   uniformi per non rivelare quali account hanno una passkey;
 * - dopo la verifica crea una riga in `directus_sessions` e imposta il cookie
 *   httpOnly `directus_refresh_token`: il refresh token NON torna mai nel body;
 * - credenziali salvate in `directus_users.auth_data.webauthn`.
 *
 * Montata da Directus su `/<nome-cartella>` (default `/prinapo-auth-webauthn`).
 */
import { randomBytes } from 'node:crypto'
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server'
import { createChallengeStore } from './challenges.js'
import {
  CHALLENGE_TTL_MS,
  challengeSecret,
  makeError,
  normalizeEmail,
  refreshCookieConfig,
  refreshCookieHeader,
  requestOrigin,
  rpIdFor,
  sessionTtlMs,
} from './config.js'
import {
  credentialsOf,
  findUserByCredentialId,
  findUserById,
  publicCredential,
  sanitizeLabel,
  saveCredentials,
} from './credentials.js'

const RP_NAME = 'Prinapo Auth'
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const MAX_CREDENTIALS = 10

function route(handler, logger) {
  return async (req, res) => {
    try {
      await handler(req, res)
    } catch (error) {
      const status = error.status || 500
      if (status >= 500) logger?.error?.(`[prinapo-auth-webauthn] ${error.message}`)
      res.status(status).json({ message: status >= 500 ? 'Errore interno del server.' : error.message })
    }
  }
}

function rpName() {
  return process.env.WEBAUTHN_RP_NAME || RP_NAME
}

function requireStaff(req, res) {
  const user = req.accountability?.user
  if (!user) {
    res.status(401).json({ message: 'Autenticazione richiesta.' })
    return null
  }
  return user
}

function assertActive(user) {
  if (!user || user.status !== 'active') throw makeError(403, 'Utente non attivo.')
}

export function registerWebAuthn(router, context, options = {}) {
  const challenges = createChallengeStore({
    secret: challengeSecret(),
    ttlMs: CHALLENGE_TTL_MS,
    now: options.now ?? (() => Date.now()),
  })
  const logger = options.logger ?? context.logger

  // ------------------------------------------------- registrazione (staff)
  router.post(
    '/webauthn/register/options',
    route(async (req, res) => {
      const userId = requireStaff(req, res)
      if (!userId) return
      const user = await findUserById(context, userId)
      assertActive(user)
      if (!user.email) throw makeError(400, 'Utente senza email.')

      const origin = requestOrigin(req)
      const rpID = rpIdFor(origin)
      const credentials = credentialsOf(user)
      const registrationOptions = await generateRegistrationOptions({
        rpName: rpName(),
        rpID,
        userID: Buffer.from(user.id),
        userName: user.email,
        userDisplayName: [user.first_name, user.last_name].filter(Boolean).join(' ') || user.email,
        attestationType: 'none',
        excludeCredentials: credentials.map(credential => ({
          id: credential.id,
          transports: credential.transports || [],
        })),
        authenticatorSelection: {
          residentKey: 'required',
          userVerification: 'required',
          authenticatorAttachment: 'platform',
        },
        timeout: 60_000,
      })

      const challengeToken = challenges.issue({
        ch: registrationOptions.challenge,
        u: user.id,
        t: 'reg',
        o: origin,
        r: rpID,
      })
      res.json({ options: registrationOptions, challengeToken })
    }, logger),
  )

  router.post(
    '/webauthn/register/verify',
    route(async (req, res) => {
      const userId = requireStaff(req, res)
      if (!userId) return
      const challenge = challenges.consume(req.body?.challengeToken)
      if (challenge.t !== 'reg' || challenge.u !== userId) {
        throw makeError(400, 'Challenge WebAuthn non valida.')
      }
      const user = await findUserById(context, userId)
      assertActive(user)

      const verification = await verifyRegistrationResponse({
        response: req.body?.response,
        expectedChallenge: challenge.ch,
        expectedOrigin: challenge.o,
        expectedRPID: challenge.r,
        requireUserVerification: true,
      }).catch(() => {
        throw makeError(400, 'Registrazione della passkey non valida.')
      })
      if (!verification.verified || !verification.registrationInfo) {
        throw makeError(400, 'Registrazione della passkey non valida.')
      }

      const { credential } = verification.registrationInfo
      const stored = {
        id: credential.id,
        publicKey: Buffer.from(credential.publicKey).toString('base64url'),
        counter: credential.counter || 0,
        transports: credential.transports || [],
        label: sanitizeLabel(req.body?.label, req),
        createdAt: new Date().toISOString(),
        lastUsedAt: null,
      }
      const credentials = credentialsOf(user).filter(item => item.id !== stored.id)
      if (credentials.length >= MAX_CREDENTIALS) {
        throw makeError(400, 'Troppi dispositivi registrati. Rimuovine uno prima di aggiungerne altri.')
      }
      credentials.push(stored)
      await saveCredentials(context, user, credentials)
      res.status(201).json({ credential: publicCredential(stored) })
    }, logger),
  )

  // ------------------------------------------------------- login (pubblico)
  router.post(
    '/webauthn/login/options',
    route(async (req, res) => {
      const rawEmail = req.body?.email
      if (rawEmail && !EMAIL.test(normalizeEmail(rawEmail))) throw makeError(400, 'Email non valida.')

      // Flusso discoverable: nessuna allowCredentials e nessuna ricerca utente.
      // La risposta è identica per qualunque email (o senza email), quindi non
      // rivela quali account esistono o hanno una passkey. Le passkey sono
      // registrate con residentKey 'required' e il browser mostra il selettore account.
      const origin = requestOrigin(req)
      const rpID = rpIdFor(origin)
      const authenticationOptions = await generateAuthenticationOptions({
        rpID,
        allowCredentials: [],
        userVerification: 'required',
        timeout: 60_000,
      })

      const challengeToken = challenges.issue({
        ch: authenticationOptions.challenge,
        t: 'auth',
        o: origin,
        r: rpID,
      })
      res.json({ options: authenticationOptions, challengeToken })
    }, logger),
  )

  router.post(
    '/webauthn/login/verify',
    route(async (req, res) => {
      const challenge = challenges.consume(req.body?.challengeToken)
      if (challenge.t !== 'auth') throw makeError(400, 'Challenge WebAuthn non valida.')

      const credentialId = String(req.body?.response?.id || '')
      if (!credentialId) throw makeError(401, 'Verifica della passkey non riuscita.')

      const user = await findUserByCredentialId(context, credentialId)
      if (!user || user.status !== 'active') {
        throw makeError(401, 'Verifica della passkey non riuscita.')
      }

      const credentials = credentialsOf(user)
      const stored = credentials.find(credential => credential.id === credentialId)
      if (!stored) throw makeError(401, 'Verifica della passkey non riuscita.')

      const verification = await verifyAuthenticationResponse({
        response: req.body?.response,
        expectedChallenge: challenge.ch,
        expectedOrigin: challenge.o,
        expectedRPID: challenge.r,
        credential: {
          id: stored.id,
          publicKey: Buffer.from(stored.publicKey, 'base64url'),
          counter: stored.counter || 0,
          transports: stored.transports || [],
        },
        requireUserVerification: true,
      }).catch(() => {
        throw makeError(401, 'Verifica della passkey non riuscita.')
      })
      if (!verification.verified) throw makeError(401, 'Verifica della passkey non riuscita.')

      stored.counter = verification.authenticationInfo.newCounter
      stored.lastUsedAt = new Date().toISOString()
      await saveCredentials(context, user, credentials)

      const ttlMs = sessionTtlMs()
      const refreshToken = randomBytes(32).toString('base64url')
      const expiresAt = new Date((options.now ?? Date.now)() + ttlMs)
      await context.database('directus_sessions').insert({
        token: refreshToken,
        user: user.id,
        expires: expiresAt,
        ip: req.ip ? String(req.ip).slice(0, 64) : null,
        user_agent: req.get('user-agent')?.slice(0, 1024) || null,
        origin: challenge.o,
      })

      const cookieConfig = refreshCookieConfig(process.env, req)
      res.setHeader(
        'Set-Cookie',
        refreshCookieHeader({
          ...cookieConfig,
          token: refreshToken,
          maxAgeSeconds: Math.floor(ttlMs / 1000),
        }),
      )
      res.json({
        verified: true,
        user: {
          id: user.id,
          email: user.email,
          first_name: user.first_name,
          last_name: user.last_name,
          role: user.role,
        },
      })
    }, logger),
  )

  // ------------------------------------------------- gestione dispositivi
  router.get(
    '/webauthn/credentials',
    route(async (req, res) => {
      const userId = requireStaff(req, res)
      if (!userId) return
      const user = await findUserById(context, userId)
      if (!user) throw makeError(404, 'Utente non trovato.')
      res.json({ credentials: credentialsOf(user).map(publicCredential) })
    }, logger),
  )

  router.delete(
    '/webauthn/credentials/:id',
    route(async (req, res) => {
      const userId = requireStaff(req, res)
      if (!userId) return
      const user = await findUserById(context, userId)
      if (!user) throw makeError(404, 'Utente non trovato.')
      const credentials = credentialsOf(user)
      const next = credentials.filter(credential => credential.id !== req.params.id)
      if (next.length === credentials.length) throw makeError(404, 'Passkey non trovata.')
      await saveCredentials(context, user, next)
      res.json({ removed: true })
    }, logger),
  )
}

export default function register(router, context) {
  registerWebAuthn(router, context)
}

export * from './challenges.js'
export * from './config.js'
export * from './credentials.js'
