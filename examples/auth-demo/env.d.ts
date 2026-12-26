/// <reference types="vite/client" />

declare module '*.vue' {
  import type { DefineComponent } from 'vue'
  const component: DefineComponent<Record<string, unknown>, Record<string, unknown>, unknown>
  export default component
}

interface ImportMetaEnv {
  readonly VITE_AUTH_ADAPTER?: 'directus' | 'supabase'
  readonly VITE_DIRECTUS_URL?: string
  readonly VITE_DIRECTUS_WEBAUTHN?: string
  readonly VITE_WEBAUTHN_BASE?: string
  readonly VITE_SUPABASE_URL?: string
  readonly VITE_SUPABASE_ANON_KEY?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
