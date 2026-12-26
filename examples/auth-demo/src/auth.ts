import { createClient } from '@supabase/supabase-js'
import type { AuthAdapter } from '@prinapo/auth-core'
import { createDirectusAdapter } from '@prinapo/auth-adapter-directus'
import { createSupabaseAdapter } from '@prinapo/auth-adapter-supabase'

export const adapterKind: 'directus' | 'supabase' =
  import.meta.env.VITE_AUTH_ADAPTER === 'supabase' ? 'supabase' : 'directus'

export const resetRedirectTo = `${location.origin}${location.pathname}?view=reset`

export function createDemoAdapter(): AuthAdapter {
  if (adapterKind === 'supabase') {
    const url = import.meta.env.VITE_SUPABASE_URL
    const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY
    if (!url || !anonKey) {
      throw new Error('Configura VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY per la demo Supabase.')
    }
    const client = createClient(url, anonKey)
    return createSupabaseAdapter({
      client,
      resetRedirectTo,
    })
  }
  return createDirectusAdapter({
    apiUrl: import.meta.env.VITE_DIRECTUS_URL ?? '/api',
    webauthn: {
      enabled: import.meta.env.VITE_DIRECTUS_WEBAUTHN === '1',
      basePath: import.meta.env.VITE_WEBAUTHN_BASE ?? '/prinapo-auth-webauthn',
    },
  })
}
