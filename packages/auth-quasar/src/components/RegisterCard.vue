<script setup lang="ts">
import { computed, ref } from 'vue'
import { QBanner, QBtn, QCard, QForm, QInput } from 'quasar'
import type { AuthLoginResult } from '@prinapo/auth-core'
import { authErrorMessage, useAuthI18n } from '../i18n'
import { getPasswordPolicy } from '../policy'
import { useAuthStore } from '../store'
import PasswordField from './PasswordField.vue'

interface Props {
  title?: string
  subtitle?: string
  showName?: boolean
  loginHref?: string
  hideLogin?: boolean
  submitDisabled?: boolean
  minLength?: number
}

const props = withDefaults(defineProps<Props>(), {
  title: '',
  subtitle: '',
  showName: true,
  loginHref: '',
  hideLogin: false,
  submitDisabled: false,
  minLength: undefined,
})

const emit = defineEmits<{
  registered: [result: AuthLoginResult]
  login: []
}>()

const { t } = useAuthI18n()
const store = useAuthStore()
const name = ref('')
const email = ref('')
const password = ref('')
const confirm = ref('')
const localError = ref('')
const success = ref(false)
const effectiveMinLength = computed(() => props.minLength ?? getPasswordPolicy().minLength)

const displayError = computed(() => {
  if (localError.value) return localError.value
  return store.error ? authErrorMessage(t, store.error.code) : ''
})

async function onSubmit(): Promise<void> {
  localError.value = ''
  if (props.showName && !name.value.trim()) {
    localError.value = t('register.nameRequired')
    return
  }
  if (!email.value.trim()) {
    localError.value = t('register.emailRequired')
    return
  }
  if (!password.value) {
    localError.value = t('register.passwordRequired')
    return
  }
  if (password.value.length < effectiveMinLength.value) {
    localError.value = t('register.tooShort', { min: effectiveMinLength.value })
    return
  }
  if (password.value !== confirm.value) {
    localError.value = t('register.passwordMismatch')
    return
  }
  try {
    const result = await store.register({
      email: email.value.trim().toLowerCase(),
      password: password.value,
      displayName: props.showName ? name.value.trim() || undefined : undefined,
    })
    if (result.status === 'verification_required') {
      success.value = true
    }
    emit('registered', result)
    if (result.status === 'authenticated') {
      password.value = ''
      confirm.value = ''
    }
  } catch {
    // l'errore normalizzato è già nello store
  }
}

function onLogin(): void {
  emit('login')
}
</script>

<template>
  <q-card flat bordered class="prinapo-auth-card q-pa-lg">
    <h1 class="prinapo-auth-card__title text-h5 text-weight-bold">
      {{ title || t('register.title') }}
    </h1>
    <p class="prinapo-auth-card__subtitle text-body2 text-grey-7 q-mt-xs q-mb-lg">
      {{ subtitle || t('register.subtitle') }}
    </p>

    <q-banner
      v-if="displayError"
      dense
      rounded
      class="bg-red-1 text-red-9 q-mb-md"
      role="alert"
      data-testid="register-error"
    >
      {{ displayError }}
    </q-banner>

    <template v-if="success">
      <q-banner dense rounded class="bg-green-1 text-green-9 q-mb-md" role="status" data-testid="register-success">
        {{ t('register.verificationSent') }}
      </q-banner>
      <div v-if="!hideLogin" class="text-center">
        <a v-if="loginHref" :href="loginHref" class="text-primary text-body2">{{ t('register.login') }}</a>
        <q-btn v-else flat dense no-caps color="primary" :label="t('register.login')" @click="onLogin" />
      </div>
    </template>

    <q-form v-else class="q-gutter-y-md" @submit.prevent="onSubmit">
      <q-input
        v-if="showName"
        v-model="name"
        :label="t('register.name')"
        autocomplete="name"
        outlined
        :disable="store.loading"
        data-testid="register-name"
      />
      <q-input
        v-model="email"
        type="email"
        :label="t('register.email')"
        autocomplete="email"
        inputmode="email"
        outlined
        :disable="store.loading"
        data-testid="register-email"
      />
      <PasswordField
        v-model="password"
        :label="t('register.password')"
        autocomplete="new-password"
        show-strength
        :disable="store.loading"
        test-id="register-password"
      />
      <PasswordField
        v-model="confirm"
        :label="t('register.confirmPassword')"
        autocomplete="new-password"
        :disable="store.loading"
        test-id="register-confirm"
      />

      <slot />

      <q-btn
        type="submit"
        color="primary"
        class="full-width"
        no-caps
        size="md"
        :loading="store.loading"
        :disable="store.loading || submitDisabled"
        :label="store.loading ? t('register.submitting') : t('register.submit')"
        data-testid="register-submit"
      />

      <div v-if="!hideLogin" class="text-center text-body2 text-grey-7">
        {{ t('register.haveAccount') }}
        <a v-if="loginHref" :href="loginHref" class="text-primary q-ml-xs">{{ t('register.login') }}</a>
        <q-btn
          v-else
          flat
          dense
          no-caps
          color="primary"
          :label="t('register.login')"
          data-testid="register-login"
          @click="onLogin"
        />
      </div>
    </q-form>
  </q-card>
</template>

<style scoped>
.prinapo-auth-card {
  width: 100%;
  max-width: 420px;
  border-radius: 16px;
}
</style>
