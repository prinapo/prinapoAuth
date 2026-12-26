<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import {
  PrinapoAccountSecurity,
  PrinapoForgotPasswordCard,
  PrinapoLoginCard,
  PrinapoResetPasswordCard,
  useAuthStore,
} from '@prinapo/auth-quasar'
import { adapterKind, resetRedirectTo } from './auth'

type View = 'login' | 'forgot' | 'reset' | 'security'

const store = useAuthStore()
const params = new URLSearchParams(location.search)
const view = ref<View>(params.get('view') === 'reset' ? 'reset' : 'login')
const resetToken = params.get('token') ?? ''

const adapterLabel = computed(() => (adapterKind === 'directus' ? 'Directus' : 'Supabase'))

function go(next: View): void {
  view.value = next
  if (next === 'login' && location.search) history.replaceState({}, '', location.pathname)
}

function onAuthenticated(): void {
  go('security')
}

function onLoggedOut(): void {
  go('login')
}

onMounted(() => {
  if (store.isAuthenticated) view.value = 'security'
})

watch(
  () => store.isAuthenticated,
  authenticated => {
    if (authenticated) view.value = 'security'
    else if (view.value === 'security') view.value = 'login'
  },
)
</script>

<template>
  <q-layout view="lHh Lpr lFf">
    <q-page-container>
      <q-page class="demo-page">
        <div class="demo-shell">
          <header class="demo-header">
            <div>
              <div class="text-overline text-primary">Prinapo Auth</div>
              <h1 class="text-h6 text-weight-bold q-my-none">Demo login condiviso</h1>
            </div>
            <q-badge color="primary" outline :label="adapterLabel" />
          </header>

          <PrinapoLoginCard v-if="view === 'login'" @authenticated="onAuthenticated" @forgot-password="go('forgot')" />
          <PrinapoForgotPasswordCard
            v-else-if="view === 'forgot'"
            :reset-redirect-to="resetRedirectTo"
            @back="go('login')"
          />
          <PrinapoResetPasswordCard
            v-else-if="view === 'reset'"
            :token="resetToken"
            :token-required="adapterKind === 'directus'"
            @back="go('login')"
          />
          <PrinapoAccountSecurity v-else @logged-out="onLoggedOut" />

          <p class="demo-footer text-caption text-grey-7">
            Account demo: configura il backend con le variabili VITE_* (vedi README).
          </p>
        </div>
      </q-page>
    </q-page-container>
  </q-layout>
</template>

<style scoped>
.demo-page {
  min-height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px 16px;
  background:
    radial-gradient(circle at top left, rgba(56, 142, 60, 0.14), transparent 42%),
    radial-gradient(circle at bottom right, rgba(25, 118, 210, 0.12), transparent 46%), #f6f7f4;
}

.demo-shell {
  width: 100%;
  max-width: 680px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 16px;
}

.demo-header {
  width: 100%;
  max-width: 640px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.demo-footer {
  text-align: center;
  margin: 0;
}
</style>
