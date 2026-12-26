<script setup lang="ts">
import { QBanner, QBtn, QCard, QForm, QInput } from 'quasar'
import { computed, ref } from 'vue'
import { authErrorMessage, useAuthI18n } from '../i18n'
import { useAuthStore } from '../store'

interface Props {
  resetRedirectTo?: string
  backHref?: string
  initialEmail?: string
}

const props = withDefaults(defineProps<Props>(), {
  resetRedirectTo: '',
  backHref: '',
  initialEmail: '',
})

const emit = defineEmits<{ back: [] }>()

const { t } = useAuthI18n()
const store = useAuthStore()
const email = ref(props.initialEmail)
const localError = ref('')
const sent = ref(false)

const displayError = computed(() => {
  if (localError.value) return localError.value
  return store.error ? authErrorMessage(t, store.error.code) : ''
})

async function onSubmit(): Promise<void> {
  localError.value = ''
  if (!email.value.trim()) {
    localError.value = t('login.emailRequired')
    return
  }
  try {
    await store.requestPasswordReset(email.value.trim().toLowerCase(), props.resetRedirectTo || undefined)
    sent.value = true
  } catch {
    // errore normalizzato nello store
  }
}
</script>

<template>
  <q-card flat bordered class="prinapo-auth-card q-pa-lg">
    <h1 class="text-h5 text-weight-bold">{{ t('forgot.title') }}</h1>
    <p class="text-body2 text-grey-7 q-mt-xs q-mb-lg">{{ t('forgot.subtitle') }}</p>

    <q-banner
      v-if="displayError"
      dense
      rounded
      class="bg-red-1 text-red-9 q-mb-md"
      role="alert"
      data-testid="forgot-error"
    >
      {{ displayError }}
    </q-banner>

    <template v-if="sent">
      <q-banner dense rounded class="bg-green-1 text-green-9 q-mb-md" role="status" data-testid="forgot-sent">
        {{ t('forgot.sent') }}
      </q-banner>
      <a v-if="backHref" :href="backHref" class="text-primary text-body2">{{ t('forgot.back') }}</a>
      <q-btn v-else flat no-caps color="primary" class="full-width" :label="t('forgot.back')" @click="emit('back')" />
    </template>

    <q-form v-else class="q-gutter-y-md" @submit.prevent="onSubmit">
      <q-input
        v-model="email"
        type="email"
        :label="t('login.email')"
        autocomplete="email"
        inputmode="email"
        outlined
        :disable="store.loading"
        data-testid="forgot-email"
      />
      <q-btn
        type="submit"
        color="primary"
        class="full-width"
        no-caps
        size="md"
        :loading="store.loading"
        :disable="store.loading"
        :label="store.loading ? t('forgot.sending') : t('forgot.submit')"
        data-testid="forgot-submit"
      />
      <a v-if="backHref" :href="backHref" class="text-primary text-body2 block text-center">{{ t('forgot.back') }}</a>
      <q-btn v-else flat no-caps color="primary" class="full-width" :label="t('forgot.back')" @click="emit('back')" />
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
