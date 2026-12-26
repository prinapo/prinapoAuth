<script setup lang="ts">
import { QBanner, QBtn, QCard, QForm } from 'quasar'
import { computed, ref } from 'vue'
import { authErrorMessage, useAuthI18n } from '../i18n'
import { useAuthStore } from '../store'
import { getPasswordPolicy } from '../policy'
import PasswordField from './PasswordField.vue'

interface Props {
  token?: string
  tokenRequired?: boolean
  minLength?: number
  backHref?: string
}

const props = withDefaults(defineProps<Props>(), {
  token: '',
  tokenRequired: false,
  minLength: undefined,
  backHref: '',
})

const emit = defineEmits<{ back: []; done: [] }>()

const { t } = useAuthI18n()
const store = useAuthStore()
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
  if (props.tokenRequired && !props.token) {
    localError.value = t('reset.missingToken')
    return
  }
  if (password.value.length < effectiveMinLength.value) {
    localError.value = t('reset.tooShort', { min: effectiveMinLength.value })
    return
  }
  if (password.value !== confirm.value) {
    localError.value = t('reset.passwordMismatch')
    return
  }
  try {
    await store.resetPassword({ token: props.token || undefined, password: password.value })
    success.value = true
    password.value = ''
    confirm.value = ''
    emit('done')
  } catch {
    // errore normalizzato nello store
  }
}
</script>

<template>
  <q-card flat bordered class="prinapo-auth-card q-pa-lg">
    <h1 class="text-h5 text-weight-bold">{{ t('reset.title') }}</h1>
    <p class="text-body2 text-grey-7 q-mt-xs q-mb-lg">{{ t('reset.subtitle') }}</p>

    <q-banner
      v-if="displayError"
      dense
      rounded
      class="bg-red-1 text-red-9 q-mb-md"
      role="alert"
      data-testid="reset-error"
    >
      {{ displayError }}
    </q-banner>

    <template v-if="success">
      <q-banner dense rounded class="bg-green-1 text-green-9 q-mb-md" role="status" data-testid="reset-success">
        {{ t('reset.success') }}
      </q-banner>
      <a v-if="backHref" :href="backHref" class="text-primary text-body2">{{ t('reset.back') }}</a>
      <q-btn v-else flat no-caps color="primary" class="full-width" :label="t('reset.back')" @click="emit('back')" />
    </template>

    <q-form v-else class="q-gutter-y-md" @submit.prevent="onSubmit">
      <PasswordField
        v-model="password"
        :label="t('reset.newPassword')"
        autocomplete="new-password"
        show-strength
        :disable="store.loading"
        test-id="reset-password"
      />
      <PasswordField
        v-model="confirm"
        :label="t('reset.confirmPassword')"
        autocomplete="new-password"
        :disable="store.loading"
        test-id="reset-confirm"
      />
      <q-btn
        type="submit"
        color="primary"
        class="full-width"
        no-caps
        size="md"
        :loading="store.loading"
        :disable="store.loading"
        :label="store.loading ? t('reset.saving') : t('reset.submit')"
        data-testid="reset-submit"
      />
      <a v-if="backHref" :href="backHref" class="text-primary text-body2 block text-center">{{ t('reset.back') }}</a>
      <q-btn v-else flat no-caps color="primary" class="full-width" :label="t('reset.back')" @click="emit('back')" />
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
