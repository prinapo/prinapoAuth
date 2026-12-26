# @prinapo/directus-webauthn

Estensione endpoint Directus 11 per passkey WebAuthn.

## Installazione

Copiare la cartella in `directus/extensions/prinapo-auth-webauthn`, eseguire `npm install --omit=dev`, riavviare Directus.

Variabili:

```dotenv
WEBAUTHN_ALLOWED_ORIGINS=https://app.example.org   # oppure CORS_ORIGIN
REFRESH_TOKEN_COOKIE_SECURE=true
REFRESH_TOKEN_COOKIE_SAME_SITE=lax
REFRESH_TOKEN_TTL=7d
# opzionali: WEBAUTHN_SECRET, WEBAUTHN_RP_NAME, WEBAUTHN_SESSION_TTL
```

Endpoint (sotto `/webauthn`):

| Metodo | Path                | Auth            | Note                                                    |
| ------ | ------------------- | --------------- | ------------------------------------------------------- |
| POST   | `/register/options` | utente Directus | opzioni + challenge monouso                             |
| POST   | `/register/verify`  | utente Directus | salva credenziale residente                             |
| POST   | `/login/options`    | pubblico        | discoverable, `allowCredentials: []`, risposta uniforme |
| POST   | `/login/verify`     | pubblico        | verifica, crea sessione, imposta cookie httpOnly        |
| GET    | `/credentials`      | utente Directus | elenco passkey senza chiave pubblica                    |
| DELETE | `/credentials/:id`  | utente Directus | rimozione                                               |

Limiti noti: store challenge in memoria del processo; ricerca credenziale discoverable via scansione di `auth_data`; passkey legate al dominio.
