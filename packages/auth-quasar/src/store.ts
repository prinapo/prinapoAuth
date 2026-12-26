import { computed, reactive, toRefs } from 'vue'
import { defineStore, getActivePinia, type Pinia } from 'pinia'
import {
  createAuthController,
  type AuthAdapter,
  type AuthController,
  type AuthError,
  type AuthUser,
} from '@prinapo/auth-core'
import type { AuthLocale } from './i18n'
import type { PasswordPolicy } from './policy'

export interface PrinapoAuthOptions {
  adapter: AuthAdapter
  locale?: AuthLocale
  messages?: Record<string, string>
  autoInit?: boolean
  passwordPolicy?: Partial<PasswordPolicy>
}

let configuredOptions: PrinapoAuthOptions | null = null

export const STORE_ID = 'prinapo-auth'

export const useAuthStore = defineStore(STORE_ID, () => {
  if (!configuredOptions) {
    throw new Error('[prinapo-auth] Chiamare app.use(createPrinapoAuth({ adapter })) dopo app.use(pinia).')
  }
  const controller = createAuthController(configuredOptions.adapter, {
    autoInit: configuredOptions.autoInit !== false,
  })
  const state = reactive(controller.getState())
  controller.subscribe(next => {
    Object.assign(state, next)
  })

  const isAuthenticated = computed(() => state.status === 'authenticated')
  const user = computed<AuthUser | null>(() => state.user)

  return {
    ...toRefs(state),
    controller: controller satisfies AuthController,
    isAuthenticated,
    user,
    loginWithPassword: controller.loginWithPassword,
    register: controller.register,
    submitTotp: controller.submitTotp,
    cancelTotp: controller.cancelTotp,
    loginWithPasskey: controller.loginWithPasskey,
    refresh: controller.refresh,
    logout: controller.logout,
    requestPasswordReset: controller.requestPasswordReset,
    resetPassword: controller.resetPassword,
    changePassword: controller.changePassword,
    listPasskeys: controller.listPasskeys,
    registerPasskey: controller.registerPasskey,
    removePasskey: controller.removePasskey,
    listTotpFactors: controller.listTotpFactors,
    enrollTotp: controller.enrollTotp,
    verifyTotpEnrollment: controller.verifyTotpEnrollment,
    disableTotp: controller.disableTotp,
    clearError: controller.clearError,
  }
})

export type AuthStore = ReturnType<typeof useAuthStore>

/** Da usare solo nel plugin o nei test. */
export function configureAuth(options: PrinapoAuthOptions): void {
  configuredOptions = options
}

export function getAuthStore(pinia?: Pinia): AuthStore {
  return useAuthStore(pinia ?? getActivePinia() ?? undefined)
}

export function currentAuthError(store: AuthStore): AuthError | null {
  return store.error
}
