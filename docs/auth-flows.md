# Flussi e albero delle possibilità del login

> Ultimo aggiornamento: 2027-01-02.

Questo documento è la fonte di verità del ciclo di autenticazione del kit.
La macchina a stati finiti in `packages/auth-core/src/machine.ts` (basata su
`@xstate/fsm`) codifica le fasi e le transizioni ammesse; il controller
(`packages/auth-core/src/controller.ts`) esegue l'I/O tramite l'adapter e
traduce i risultati in eventi. La macchina **non** fa I/O e non possiede
token: `loading` ed `error` restano campi ortogonali.

## Fasi della sessione

| Fase                    | Significato                                            | `status`        | Flag                             |
| ----------------------- | ------------------------------------------------------ | --------------- | -------------------------------- |
| `initializing`          | boot: ripristino sessione in corso                     | `loading`       | `initialized: false`             |
| `anonymous`             | nessuna sessione completa                              | `anonymous`     | —                                |
| `pending_verification`  | registrazione in attesa di conferma email              | `anonymous`     | `pendingVerification`            |
| `awaiting_totp_login`   | password/passkey accettati, serve il codice TOTP       | `anonymous`     | `pendingTotp`, origine `login`   |
| `awaiting_totp_restore` | sessione `aal1` + TOTP ritrovata al boot               | `anonymous`     | `pendingTotp`, origine `restore` |
| `authenticated`         | sessione completa (nessun TOTP richiesto o già `aal2`) | `authenticated` | —                                |

Campi aggiuntivi in `AuthControllerState`:

- `pendingIdentity`: email/identità dell'accesso in sospeso (permostrare “Accesso in sospeso per …” e il TOTP per quell'account);
- `pendingOrigin`: `login` (tentativo appena fatto) o `restore` (sessione `aal1` ritrovata al boot).

## Transizioni

| Da                                                     | Evento                             | A                       | Note                                                  |
| ------------------------------------------------------ | ---------------------------------- | ----------------------- | ----------------------------------------------------- |
| `initializing`                                         | `RESTORE_NONE` / `RESTORE_FAILED`  | `anonymous`             | nessuna sessione o restore fallito                    |
| `initializing`                                         | `RESTORE_AUTHENTICATED`            | `authenticated`         | **login automatico silenzioso** per sessione completa |
| `initializing`                                         | `RESTORE_PENDING_TOTP`             | `awaiting_totp_restore` | serve conferma + TOTP                                 |
| `anonymous`                                            | `LOGIN_SUCCESS`                    | `authenticated`         | login password/passkey senza TOTP                     |
| `anonymous`                                            | `LOGIN_TOTP_REQUIRED`              | `awaiting_totp_login`   | password/passkey con TOTP attivo                      |
| `anonymous`                                            | `REGISTER_VERIFICATION_REQUIRED`   | `pending_verification`  | conferma email                                        |
| `anonymous` / `pending_verification` / `authenticated` | `SESSION_ACTIVE`                   | `authenticated`         | evento del provider (deep-link, altra scheda)         |
| `pending_verification` / `awaiting_totp_*`             | `CANCEL_PENDING`                   | `anonymous`             | annulla e chiude la sessione in sospeso               |
| `awaiting_totp_login` / `awaiting_totp_restore`        | `TOTP_SUCCESS`                     | `authenticated`         | unico esito che completa il TOTP                      |
| `awaiting_totp_*`                                      | `SESSION_ACTIVE` / `LOGIN_SUCCESS` | —                       | **negati**: nessun bypass del secondo fattore         |
| `*`                                                    | `LOGOUT`                           | `anonymous`             | logout esplicito                                      |
| `*` (non `initializing`/`anonymous`)                   | `SESSION_EXPIRED`                  | `anonymous`             | provider senza sessione / refresh definitivo fallito  |

Le transizioni non dichiarate vengono ignorate dalla macchina (`allowed: false`);
la matrice `stati × eventi` è verificata in `packages/auth-core/test/machine.test.ts`.

## Politiche UX e di sicurezza

1. **Sessione completa al boot**: login automatico silenzioso. Quando l'utente
   apre `/login` da autenticato vede l'account corrente con “Vai all'app” e
   “Esci e cambia account”. Nel menu dell'app la voce **Login non deve mai
   comparire** durante il caricamento né con una sessione completa (si mostra
   solo dopo restore concluso senza sessione).
2. **Sessione `aal1` + TOTP al boot**: non si entra automaticamente in `/mfa`.
   La schermata di login mostra “Accesso in sospeso per {email}” con:
   - **Continua con il codice** → mostra il campo TOTP;
   - **Cambia account** → `cancelTotp()`: l'adapter chiude anche la sessione
     locale `aal1` (Supabase `signOut({ scope: 'local' })`; Directus pulisce
     sessione/pending), si torna al form login vuoto.
3. **TOTP appena tentato (login)**: il passaggio al codice è immediato; anche
   qui `pendingIdentity` mostra l'account e “Torna indietro/Cambia account”
   annulla chiudendo la sessione parziale.
4. **Eventi provider durante TOTP in sospeso**: l'adapter non inoltra sessioni
   `aal1`/refresh e il controller ignora `SESSION_ACTIVE`; solo `TOTP_SUCCESS`
   autentica.
5. **Logout**: `LOGOUT` vale da ogni fase attiva; `cancelTotp()` non tocca una
   sessione già completa (guardia nel controller).
6. **Offline / timeout**: `restore()` Supabase ha timeout sul controllo MFA e
   preserva la sessione locale; il server resta l'autorità per `aal2`.
7. **Biometria (Capacitor)**: gate locale sopra una sessione completa, non un
   fattore di autenticazione; se la sessione è scaduta si torna al login.

## Responsabilità adapter

- `restore()` può restituire `totp_required` con `identity` (email) per la
  conferma; `loginWithPassword`/`loginWithPasskey`/`register` possono allegare
  `identity` a `totp_required`/`verification_required`.
- `cancelPendingAuth()` deve essere **asincrono** e rimuovere davvero la
  sessione parziale locale, non solo azzerare lo stato interno: altrimenti un
  reload ritroverebbe il pending TOTP e “Cambia account” sarebbe un vicolo cieco.
- Durante un TOTP in sospeso l'adapter non deve emettere `onAuthStateChange`
  con una sessione `aal1` (bypass del secondo fattore).
