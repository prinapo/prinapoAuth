export { createPrinapoAuth, PRINAPO_AUTH_KEY, type PrinapoAuthPlugin } from './plugin'
export {
  configureAuth,
  currentAuthError,
  getAuthStore,
  STORE_ID,
  useAuthStore,
  type AuthStore,
  type PrinapoAuthOptions,
} from './store'
export { authErrorMessage, setAuthLocale, setAuthMessages, useAuthI18n, type AuthLocale } from './i18n'
export {
  estimatePasswordStrength,
  passwordScoreLabelKey,
  type PasswordScore,
  type PasswordStrength,
} from './passwordStrength'

export { default as PrinapoPasswordField } from './components/PasswordField.vue'
export { default as PrinapoLoginCard } from './components/AuthLoginCard.vue'
export { default as PrinapoForgotPasswordCard } from './components/AuthForgotPasswordCard.vue'
export { default as PrinapoResetPasswordCard } from './components/AuthResetPasswordCard.vue'
export { default as PrinapoAccountSecurity } from './components/AccountSecurity.vue'
export { default as PrinapoRegisterCard } from './components/RegisterCard.vue'

export {
  AuthError,
  isAuthError,
  resolveSafeRedirect,
  currentInternalPath,
  type AuthAdapter,
  type AuthCapabilities,
  type AuthErrorCode,
  type AuthLoginResult,
  type AuthSession,
  type AuthUser,
} from '@prinapo/auth-core'
