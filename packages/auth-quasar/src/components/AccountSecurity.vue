<script setup lang="ts">
import { QBanner, QBtn, QCard, QForm, QImg, QInput, QSeparator } from 'quasar'
import { computed, onMounted, ref } from 'vue'
import type { PasskeyInfo, TotpEnrollment, TotpFactor } from '@prinapo/auth-core'
import { authErrorMessage, useAuthI18n } from '../i18n'
import { useAuthStore } from '../store'
import { getPasswordPolicy } from '../policy'
import PasswordField from './PasswordField.vue'

interface Props {
  minPasswordLength?: number
  showLogout?: boolean
  title?: string
  subtitle?: string
}

const props = withDefaults(defineProps<Props>(), {
  minPasswordLength: undefined,
  showLogout: true,
  title: '',
  subtitle: '',
})

const emit = defineEmits<{ 'logged-out': [] }>()

const { t, locale } = useAuthI18n()
const store = useAuthStore()

const message = ref('')
const errorText = ref('')
const errorSource = ref<'password' | 'totp' | 'passkey' | null>(null)
const busy = ref(false)

const currentPassword = ref('')
const newPassword = ref('')
const confirmPassword = ref('')

const totpFactors = ref<TotpFactor[]>([])
const enrollment = ref<TotpEnrollment | null>(null)
const totpCode = ref('')

const passkeys = ref<PasskeyInfo[]>([])
const passkeyLabel = ref('')

const canChangePassword = computed(() => store.capabilities.changePassword)
const canTotpEnroll = computed(() => store.capabilities.totpEnrollment)
const canTotpLogin = computed(() => store.capabilities.totpLogin)
const canPasskeys = computed(() => store.capabilities.passkeyRegistration)
const effectiveMinPasswordLength = computed(() => props.minPasswordLength ?? getPasswordPolicy().minLength)
const hasAnyFeature = computed(() => canChangePassword.value || canTotpEnroll.value || canPasskeys.value)

function clearFeedback(): void {
  message.value = ''
  errorText.value = ''
  errorSource.value = null
}

function setError(text: string, source: 'password' | 'totp' | 'passkey'): void {
  errorText.value = text
  errorSource.value = source
}

function showStoreError(source: 'password' | 'totp' | 'passkey'): void {
  setError(authErrorMessage(t, store.error?.code ?? 'UNKNOWN'), source)
}

function formatDate(value: string | null | undefined): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleDateString(locale.value === 'it' ? 'it-IT' : 'en-US')
}

async function changePassword(): Promise<void> {
  clearFeedback()
  if (newPassword.value.length < effectiveMinPasswordLength.value) {
    setError(t('reset.tooShort', { min: effectiveMinPasswordLength.value }), 'password')
    return
  }
  if (newPassword.value !== confirmPassword.value) {
    setError(t('reset.passwordMismatch'), 'password')
    return
  }
  busy.value = true
  try {
    await store.changePassword({
      currentPassword: currentPassword.value || undefined,
      newPassword: newPassword.value,
    })
    currentPassword.value = ''
    newPassword.value = ''
    confirmPassword.value = ''
    message.value = t('security.passwordChanged')
  } catch {
    showStoreError('password')
  } finally {
    busy.value = false
  }
}

async function loadTotp(): Promise<void> {
  if (!canTotpEnroll.value) return
  try {
    totpFactors.value = await store.listTotpFactors()
  } catch {
    showStoreError('totp')
  }
}

async function loadPasskeys(): Promise<void> {
  if (!canPasskeys.value) return
  try {
    passkeys.value = await store.listPasskeys()
  } catch {
    showStoreError('passkey')
  }
}

function startTotpEnrollment(): void {
  clearFeedback()
  enrollment.value = null
  totpCode.value = ''
  busy.value = true
  store
    .enrollTotp()
    .then(result => {
      enrollment.value = result
    })
    .catch(() => showStoreError('totp'))
    .finally(() => {
      busy.value = false
    })
}

function cancelTotpEnrollment(): void {
  enrollment.value = null
  totpCode.value = ''
  clearFeedback()
}

async function verifyTotpEnrollment(): Promise<void> {
  clearFeedback()
  if (!enrollment.value) return
  const code = totpCode.value.trim()
  if (!code) {
    setError(t('login.otpRequired'), 'totp')
    return
  }
  busy.value = true
  try {
    await store.verifyTotpEnrollment({ factorId: enrollment.value.factorId, code })
    enrollment.value = null
    totpCode.value = ''
    message.value = t('security.totpEnabled')
    await loadTotp()
  } catch {
    showStoreError('totp')
  } finally {
    busy.value = false
  }
}

async function disableTotp(factorId: string): Promise<void> {
  clearFeedback()
  busy.value = true
  try {
    await store.disableTotp(factorId)
    message.value = t('security.totpDisabled')
    await loadTotp()
  } catch {
    showStoreError('totp')
  } finally {
    busy.value = false
  }
}

async function addPasskey(): Promise<void> {
  clearFeedback()
  busy.value = true
  try {
    await store.registerPasskey({ label: passkeyLabel.value.trim() || undefined })
    passkeyLabel.value = ''
    message.value = t('security.passkeyAdded')
    await loadPasskeys()
  } catch {
    showStoreError('passkey')
  } finally {
    busy.value = false
  }
}

async function removePasskey(id: string): Promise<void> {
  clearFeedback()
  busy.value = true
  try {
    await store.removePasskey(id)
    message.value = t('security.passkeyRemoved')
    await loadPasskeys()
  } catch {
    showStoreError('passkey')
  } finally {
    busy.value = false
  }
}

async function logout(): Promise<void> {
  busy.value = true
  try {
    await store.logout()
  } catch {
    // il logout locale è già avvenuto
  } finally {
    busy.value = false
    emit('logged-out')
  }
}

onMounted(async () => {
  await Promise.all([loadTotp(), loadPasskeys()])
})
</script>

<template>
  <q-card flat bordered class="prinapo-security-card q-pa-lg">
    <h1 class="text-h5 text-weight-bold">{{ title || t('security.title') }}</h1>
    <p class="text-body2 text-grey-7 q-mt-xs q-mb-lg">{{ subtitle || t('security.subtitle') }}</p>

    <q-banner
      v-if="errorText"
      dense
      rounded
      class="bg-red-1 text-red-9 q-mb-md"
      role="alert"
      data-testid="security-error"
    >
      {{ errorText }}
    </q-banner>
    <q-banner
      v-if="message"
      dense
      rounded
      class="bg-green-1 text-green-9 q-mb-md"
      role="status"
      data-testid="security-message"
    >
      {{ message }}
    </q-banner>

    <template v-if="canChangePassword">
      <section aria-labelledby="prinapo-security-password">
        <h2 id="prinapo-security-password" class="text-subtitle1 text-weight-medium q-mb-sm">
          {{ t('security.passwordSection') }}
        </h2>
        <q-form class="q-gutter-y-sm" @submit.prevent="changePassword">
          <PasswordField
            v-model="currentPassword"
            :label="t('security.currentPassword')"
            autocomplete="current-password"
            :disable="busy"
            test-id="security-current-password"
          />
          <PasswordField
            v-model="newPassword"
            :label="t('security.newPassword')"
            autocomplete="new-password"
            show-strength
            :disable="busy"
            test-id="security-new-password"
          />
          <PasswordField
            v-model="confirmPassword"
            :label="t('security.confirmPassword')"
            autocomplete="new-password"
            :disable="busy"
            test-id="security-confirm-password"
          />
          <q-btn
            type="submit"
            color="primary"
            no-caps
            :loading="busy"
            :disable="busy"
            :label="t('security.changePassword')"
            data-testid="security-change-password"
          />
        </q-form>
      </section>
      <q-separator class="q-my-lg" />
    </template>

    <template v-if="canTotpEnroll || canTotpLogin">
      <section aria-labelledby="prinapo-security-totp">
        <h2 id="prinapo-security-totp" class="text-subtitle1 text-weight-medium q-mb-xs">
          {{ t('security.totpSection') }}
        </h2>
        <template v-if="canTotpEnroll">
          <p class="text-body2 text-grey-7 q-mb-sm">{{ t('security.totpHint') }}</p>

          <div v-if="totpFactors.length" class="q-gutter-y-sm q-mb-md" data-testid="totp-factors">
            <div
              v-for="factor in totpFactors"
              :key="factor.id"
              class="row items-center justify-between q-pa-sm bg-grey-1 rounded-borders"
            >
              <div>
                <div class="text-body2 text-weight-medium">{{ factor.friendlyName || 'TOTP' }}</div>
                <div class="text-caption text-grey-7">
                  {{ t('security.createdAt') }}: {{ formatDate(factor.createdAt) }}
                </div>
              </div>
              <q-btn
                flat
                dense
                no-caps
                color="negative"
                :disable="busy"
                :label="t('security.disableTotp')"
                data-testid="totp-disable"
                @click="disableTotp(factor.id)"
              />
            </div>
          </div>

          <div v-if="enrollment" class="q-gutter-y-sm q-pa-md bg-grey-1 rounded-borders" data-testid="totp-enrollment">
            <q-img
              v-if="enrollment.qrCode"
              :src="enrollment.qrCode"
              :alt="t('security.totpQrAlt')"
              style="max-width: 220px"
              class="q-mx-auto"
              fit="contain"
            />
            <div class="text-body2">
              <span class="text-grey-7">{{ t('security.totpSecret') }}:</span>
              <code class="q-ml-xs" data-testid="totp-secret">{{ enrollment.secret }}</code>
            </div>
            <q-input
              v-model="totpCode"
              :label="t('security.totpCode')"
              inputmode="numeric"
              autocomplete="one-time-code"
              maxlength="8"
              outlined
              dense
              :disable="busy"
              data-testid="totp-code"
            />
            <div class="row q-gutter-sm">
              <q-btn
                color="primary"
                no-caps
                :loading="busy"
                :disable="busy"
                :label="t('security.verify')"
                data-testid="totp-verify"
                @click="verifyTotpEnrollment"
              />
              <q-btn flat no-caps :disable="busy" :label="t('login.back')" @click="cancelTotpEnrollment" />
            </div>
          </div>

          <q-btn
            v-else-if="!totpFactors.length"
            color="primary"
            no-caps
            :loading="busy"
            :disable="busy"
            :label="t('security.enableTotp')"
            data-testid="totp-enable"
            @click="startTotpEnrollment"
          />
          <div
            v-if="errorText && errorSource === 'totp'"
            class="text-negative text-body2 q-mt-sm"
            role="alert"
            data-testid="totp-error"
          >
            {{ errorText }}
          </div>
        </template>
        <p v-else class="text-body2 text-grey-7">{{ t('security.totpManagedByBackend') }}</p>
      </section>
      <q-separator class="q-my-lg" />
    </template>

    <template v-if="canPasskeys">
      <section aria-labelledby="prinapo-security-passkeys">
        <h2 id="prinapo-security-passkeys" class="text-subtitle1 text-weight-medium q-mb-sm">
          {{ t('security.passkeysSection') }}
        </h2>
        <p v-if="!passkeys.length" class="text-body2 text-grey-7 q-mb-sm" data-testid="passkeys-empty">
          {{ t('security.noPasskeys') }}
        </p>
        <div v-else class="q-gutter-y-sm q-mb-md" data-testid="passkeys-list">
          <div
            v-for="passkey in passkeys"
            :key="passkey.id"
            class="row items-center justify-between q-pa-sm bg-grey-1 rounded-borders"
          >
            <div>
              <div class="text-body2 text-weight-medium">{{ passkey.label || passkey.id }}</div>
              <div class="text-caption text-grey-7">
                {{ t('security.createdAt') }}: {{ formatDate(passkey.createdAt) }}
                <template v-if="passkey.lastUsedAt">
                  · {{ t('security.lastUsed') }}: {{ formatDate(passkey.lastUsedAt) }}
                </template>
              </div>
            </div>
            <q-btn
              flat
              dense
              no-caps
              color="negative"
              :disable="busy"
              :label="t('security.remove')"
              data-testid="passkey-remove"
              @click="removePasskey(passkey.id)"
            />
          </div>
        </div>
        <q-form class="row q-col-gutter-sm items-start" @submit.prevent="addPasskey">
          <q-input
            v-model="passkeyLabel"
            :label="t('security.passkeyLabel')"
            outlined
            dense
            class="col-12 col-sm"
            :disable="busy"
            data-testid="passkey-label"
          />
          <q-btn
            type="submit"
            color="primary"
            no-caps
            icon="fingerprint"
            :loading="busy"
            :disable="busy"
            :label="t('security.addPasskey')"
            data-testid="passkey-add"
          />
        </q-form>
        <div
          v-if="errorText && errorSource === 'passkey'"
          class="text-negative text-body2 q-mt-sm"
          role="alert"
          data-testid="passkey-error"
        >
          {{ errorText }}
        </div>
      </section>
      <q-separator class="q-my-lg" />
    </template>

    <p v-if="!hasAnyFeature" class="text-body2 text-grey-7">{{ t('security.unsupported') }}</p>

    <div v-if="showLogout && store.isAuthenticated">
      <q-btn
        flat
        no-caps
        color="negative"
        icon="logout"
        :loading="busy"
        :disable="busy"
        :label="t('security.logout')"
        data-testid="security-logout"
        @click="logout"
      />
    </div>
  </q-card>
</template>

<style scoped>
.prinapo-security-card {
  width: 100%;
  max-width: 640px;
  border-radius: 16px;
}
</style>
