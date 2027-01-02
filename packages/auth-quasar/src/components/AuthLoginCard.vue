<script setup lang="ts">
import { QBanner, QBtn, QCard, QForm, QInput, QSeparator } from 'quasar'
import { computed, onMounted, ref, watch } from 'vue'
import { authErrorMessage, useAuthI18n } from '../i18n'
import { useAuthStore } from '../store'
import PasswordField from './PasswordField.vue'

interface Props {
  title?: string
  subtitle?: string
  forgotPasswordHref?: string
  hideForgot?: boolean
  showPasskey?: boolean
}

const props = withDefaults(defineProps<Props>(), {
  title: '',
  subtitle: '',
  forgotPasswordHref: '',
  hideForgot: false,
  showPasskey: true,
})

const emit = defineEmits<{
  authenticated: []
  'forgot-password': [email: string]
}>()

const { t } = useAuthI18n()
const store = useAuthStore()
const email = ref('')
const password = ref('')
const otp = ref('')
const localError = ref('')
const passkeySupported = ref(false)
const restoreConfirmed = ref(false)

onMounted(() => {
  passkeySupported.value =
    typeof window !== 'undefined' && 'PublicKeyCredential' in window && window.isSecureContext !== false
})

watch(
  () => store.pendingTotp,
  pending => {
    if (!pending) {
      otp.value = ''
      restoreConfirmed.value = false
    }
  },
)

const showRestoreConfirm = computed(
  () => store.pendingTotp && store.pendingOrigin === 'restore' && !restoreConfirmed.value,
)

function continueRestore(): void {
  localError.value = ''
  restoreConfirmed.value = true
}

async function changeAccount(): Promise<void> {
  localError.value = ''
  try {
    await store.cancelTotp()
  } finally {
    restoreConfirmed.value = false
    otp.value = ''
    password.value = ''
    email.value = ''
    store.clearError()
  }
}

const displayError = computed(() => {
  if (localError.value) return localError.value
  return store.error ? authErrorMessage(t, store.error.code) : ''
})

const showPasskeyButton = computed(
  () => props.showPasskey && passkeySupported.value && store.capabilities.passkeyLogin && !store.pendingTotp,
)

async function onSubmit(): Promise<void> {
  localError.value = ''
  if (store.pendingTotp) {
    if (!otp.value.trim()) {
      localError.value = t('login.otpRequired')
      return
    }
    try {
      const result = await store.submitTotp(otp.value.trim())
      if (result.status === 'authenticated') emit('authenticated')
    } catch {
      // l'errore normalizzato è già nello store
    }
    return
  }
  if (!email.value.trim()) {
    localError.value = t('login.emailRequired')
    return
  }
  if (!password.value) {
    localError.value = t('login.passwordRequired')
    return
  }
  try {
    const result = await store.loginWithPassword(email.value.trim().toLowerCase(), password.value)
    if (result.status === 'authenticated') emit('authenticated')
  } catch {
    // l'errore normalizzato è già nello store
  }
}

async function onPasskey(): Promise<void> {
  localError.value = ''
  if (!store.capabilities.discoverablePasskey && !email.value.trim()) {
    localError.value = t('login.passkeyEmailRequired')
    return
  }
  try {
    const input = store.capabilities.discoverablePasskey ? undefined : { email: email.value.trim().toLowerCase() }
    const result = await store.loginWithPasskey(input)
    if (result.status === 'authenticated') emit('authenticated')
  } catch {
    // l'errore normalizzato è già nello store
  }
}

async function onBack(): Promise<void> {
  localError.value = ''
  try {
    await store.cancelTotp?.()
  } finally {
    restoreConfirmed.value = false
    otp.value = ''
    store.clearError()
  }
}
</script>

<template>
  <q-card flat bordered class="prinapo-auth-card q-pa-lg">
    <div v-if="showRestoreConfirm">
      <h1 class="prinapo-auth-card__title text-h5 text-weight-bold">{{ t('login.resumeTitle') }}</h1>
      <p class="prinapo-auth-card__subtitle text-body2 text-grey-7 q-mt-xs q-mb-lg">
        {{ t('login.resumeHint', { email: store.pendingIdentity || '—' }) }}
      </p>
    </div>
    <div v-else-if="!store.pendingTotp">
      <h1 class="prinapo-auth-card__title text-h5 text-weight-bold">
        {{ title || t('login.title') }}
      </h1>
      <p class="prinapo-auth-card__subtitle text-body2 text-grey-7 q-mt-xs q-mb-lg">
        {{ subtitle || t('login.subtitle') }}
      </p>
    </div>
    <div v-else>
      <h1 class="prinapo-auth-card__title text-h5 text-weight-bold">{{ t('login.totpTitle') }}</h1>
      <p class="prinapo-auth-card__subtitle text-body2 text-grey-7 q-mt-xs q-mb-lg">
        {{ store.pendingIdentity ? t('login.totpFor', { email: store.pendingIdentity }) : t('login.totpHint') }}
      </p>
    </div>

    <q-banner
      v-if="displayError"
      dense
      rounded
      class="bg-red-1 text-red-9 q-mb-md"
      role="alert"
      data-testid="auth-error"
    >
      {{ displayError }}
    </q-banner>

    <q-form v-if="!store.pendingTotp" class="q-gutter-y-md" @submit.prevent="onSubmit">
      <q-input
        v-model="email"
        type="email"
        :label="t('login.email')"
        autocomplete="username"
        inputmode="email"
        outlined
        :disable="store.loading"
        data-testid="login-email"
      />
      <PasswordField
        v-model="password"
        :label="t('login.password')"
        autocomplete="current-password"
        :disable="store.loading"
        test-id="login-password"
      />

      <q-btn
        type="submit"
        color="primary"
        class="full-width"
        no-caps
        size="md"
        :loading="store.loading"
        :disable="store.loading"
        :label="store.loading ? t('login.submitting') : t('login.submit')"
        data-testid="login-submit"
      />

      <template v-if="showPasskeyButton">
        <div class="row items-center q-gutter-x-sm text-grey-6">
          <q-separator class="col" />
          <span class="text-caption text-uppercase">{{ t('login.or') }}</span>
          <q-separator class="col" />
        </div>
        <q-btn
          outline
          color="primary"
          class="full-width"
          no-caps
          icon="fingerprint"
          :loading="store.loading"
          :disable="store.loading"
          :label="t('login.passkey')"
          data-testid="login-passkey"
          @click="onPasskey"
        />
      </template>

      <div v-if="!hideForgot" class="text-center">
        <a v-if="forgotPasswordHref" :href="forgotPasswordHref" class="text-primary text-body2">{{
          t('login.forgot')
        }}</a>
        <q-btn
          v-else
          flat
          dense
          no-caps
          color="primary"
          :label="t('login.forgot')"
          data-testid="login-forgot"
          @click="emit('forgot-password', email.trim().toLowerCase())"
        />
      </div>
    </q-form>

    <div v-else-if="showRestoreConfirm" class="q-gutter-y-md" data-testid="login-resume">
      <q-btn
        color="primary"
        class="full-width"
        no-caps
        unelevated
        :label="t('login.resumeConfirm')"
        data-testid="login-resume-confirm"
        @click="continueRestore"
      />
      <q-btn
        flat
        class="full-width"
        no-caps
        color="primary"
        :label="t('login.changeAccount')"
        data-testid="login-change-account"
        @click="changeAccount"
      />
    </div>

    <q-form v-else class="q-gutter-y-md" @submit.prevent="onSubmit">
      <q-input
        v-model="otp"
        :label="t('login.otp')"
        inputmode="numeric"
        autocomplete="one-time-code"
        maxlength="8"
        outlined
        :disable="store.loading"
        data-testid="login-otp"
      />
      <q-btn
        type="submit"
        color="primary"
        class="full-width"
        no-caps
        size="md"
        :loading="store.loading"
        :disable="store.loading"
        :label="store.loading ? t('login.verifying') : t('login.verify')"
        data-testid="login-verify"
      />
      <q-btn
        flat
        class="full-width"
        no-caps
        :label="t('login.back')"
        :disable="store.loading"
        data-testid="login-back"
        @click="onBack"
      />
    </q-form>
  </q-card>
</template>

<style scoped>
.prinapo-auth-card {
  width: 100%;
  max-width: 420px;
  border-radius: 16px;
}

.prinapo-auth-card__title {
  line-height: 1.2;
}
</style>
