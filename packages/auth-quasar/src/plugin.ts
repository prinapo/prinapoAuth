import type { App } from 'vue'
import { getActivePinia, type Pinia } from 'pinia'
import { setAuthLocale, setAuthMessages } from './i18n'
import { configureAuth, useAuthStore, type AuthStore, type PrinapoAuthOptions } from './store'
import { setPasswordPolicy } from './policy'
import PasswordField from './components/PasswordField.vue'
import AuthLoginCard from './components/AuthLoginCard.vue'
import AuthForgotPasswordCard from './components/AuthForgotPasswordCard.vue'
import AuthResetPasswordCard from './components/AuthResetPasswordCard.vue'
import AccountSecurity from './components/AccountSecurity.vue'
import RegisterCard from './components/RegisterCard.vue'

export const PRINAPO_AUTH_KEY = Symbol('prinapo-auth')

export interface PrinapoAuthPlugin {
  install(app: App, pinia?: Pinia): void
}

/**
 * Plugin Vue/Pinia. Va installato dopo `app.use(pinia)`:
 *
 *   app.use(pinia)
 *   app.use(createPrinapoAuth({ adapter }))
 */
export function createPrinapoAuth(options: PrinapoAuthOptions): PrinapoAuthPlugin {
  return {
    install(app: App, pinia?: Pinia) {
      configureAuth(options)
      setAuthLocale(options.locale ?? 'it')
      if (options.messages) setAuthMessages(options.locale ?? 'it', options.messages)
      setPasswordPolicy(options.passwordPolicy)

      const targetPinia = pinia ?? getActivePinia() ?? (app.config.globalProperties.$pinia as Pinia | undefined)
      if (!targetPinia) {
        throw new Error('[prinapo-auth] Installare Pinia prima del plugin: app.use(pinia).')
      }
      const store: AuthStore = useAuthStore(targetPinia)
      app.provide(PRINAPO_AUTH_KEY, store)
      app.config.globalProperties.$auth = store

      app.component('PrinapoLoginCard', AuthLoginCard)
      app.component('PrinapoForgotPasswordCard', AuthForgotPasswordCard)
      app.component('PrinapoResetPasswordCard', AuthResetPasswordCard)
      app.component('PrinapoAccountSecurity', AccountSecurity)
      app.component('PrinapoRegisterCard', RegisterCard)
      app.component('PrinapoPasswordField', PasswordField)
    },
  }
}
