# Sicurezza di Prinapo Auth

## Cosa copre il pacchetto

- Gestione della sessione lato client: storage dell'access token, refresh, logout, distinzione tra errori definitivi e transitori.
- Normalizzazione degli errori di autenticazione.
- Interfaccia di login, recupero password, sicurezza account, TOTP, passkey.
- Estensione server WebAuthn per Directus (challenge, verifica, sessione).
- Difese contro open redirect, enumerazione degli account nei flussi passkey, challenge riutilizzabili.

## Cosa NON copre

- **Autorizzazione applicativa**: policy Directus, RLS Supabase, permessi su file/Storage, logica di dominio. Restano nei backend e nelle app.
- **Sicurezza dell'hosting**: CSP, header HTTP, TLS, rate limiting perimetrale. Il kit può documentarli ma non li impone.
- **Sudo mode / elevazione** (`maigret`): resta specifico dell'app.
- **Sblocco biometrico locale Capacitor**: coperto da `@prinapo/auth-capacitor`, ma non è autenticazione: è un gate locale su una sessione già valida; non sostituisce MFA/TOTP e non salva segreti.

## Modello di sessione

### Directus

- Login/refresh/logout in `mode: 'cookie'`: il refresh token è impostato da Directus (o dall'estensione WebAuthn) in cookie `HttpOnly`, `SameSite=Lax`, `Secure` in produzione.
- L'access token (15 minuti consigliati) è l'unico token in `localStorage`.
- Refresh single-flight per scheda e serializzato tra schede con `navigator.locks` quando disponibile.
- Solo 400/401 sul refresh sono definitivi; rete, timeout e 5xx non sloggiano.
- Al logout lo stato locale viene azzerato anche se la revoca server fallisce.

### Supabase

- Sessione persistita da `supabase-js` (default `localStorage`): un XSS può rubare la sessione. La mitigazione è CSP rigorosa + RLS strette.
- PKCE e refresh token rotation sono delegati a Supabase Auth.
- `service_role` non deve mai essere usata nel client.

## Registrazione e account

- `register` delega al provider (Supabase `signUp`); non crea utenti Directus (registration=false).
- Con conferma email richiesta lo stato è `verification_required`, senza sessione.
- Gli errori GoTrue sono mappati in codici stabili senza esporre messaggi grezzi non tradotti.
- La `passwordPolicy` del kit è un'aiuto UX: il server deve applicare la propria policy.

## WebAuthn (estensione Directus)

- Challenge firmate HMAC con `jti` consumato atomicamente al primo `verify` (store in memoria del processo).
- `userVerification: 'required'`, `residentKey: 'required'`, `authenticatorAttachment: 'platform'`.
- Login discoverable: `allowCredentials: []`, nessuna ricerca utente in `login/options`, risposta identica per qualsiasi email.
- Messaggi di verifica generici (nessuna enumerazione account).
- Contatore aggiornato, massimo 10 credenziali per utente.
- Le credenziali sono in `directus_users.auth_data.webauthn`, leggibili solo da chi ha accesso admin al DB.
- Dopo la verifica viene creata una riga in `directus_sessions` e impostato il cookie di refresh Directus; il refresh token non è restituito nel body.

### Limiti noti

- Lo store delle challenge è in memoria: con più repliche Directus serve uno store condiviso (Redis/DB) o session affinity.
- La ricerca per credenziale discoverable scorre gli utenti con `auth_data` valorizzato: adatto a poche centinaia di utenti staff, da sostituire con tabella indice su basi grandi.
- Passkey legate al dominio: vanno registrate di nuovo se cambia dominio.
- Non è supportato il login con account chooser su browser che non espongono credenziali residenti; resta il fallback password.

## Segnalazioni

Aprire un issue privato o contattare i manutentori. Non pubblicare dettagli di vulnerabilità in issue pubbliche.

## Dipendenze e supply chain

- CI: lint, typecheck, test, build, `pnpm audit --audit-level high`, CodeQL, Dependabot.
- Pubblicazione solo tramite workflow GitHub Actions con secret `NPM_TOKEN` a permessi minimi; se il token è stage-only le versioni vanno approvate su npmjs → Staged Packages con 2FA. Abilitare 2FA obbligatoria sugli account npm e GitHub.
- Repository e pacchetti sono pubblici (licenza MIT); eventuali segnalazioni di sicurezza vanno gestite in privato prima della divulgazione.
