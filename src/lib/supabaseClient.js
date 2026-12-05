import { createClient } from '@supabase/supabase-js'

const rawUrl = String(import.meta.env.VITE_SUPABASE_URL || '').trim()
const publicKey = String(
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY || '',
).trim()

function validProjectUrl(value) {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !/(^|\.)whacka\.app$/i.test(url.hostname)
  } catch {
    return false
  }
}

export const supabaseConfigured = Boolean(validProjectUrl(rawUrl) && publicKey && !/placeholder|your[_-]/i.test(publicKey))
export const supabase = supabaseConfigured
  ? createClient(rawUrl.replace(/\/$/, ''), publicKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: 'pkce',
      },
      realtime: { params: { eventsPerSecond: 8 } },
    })
  : null

export function getSupabaseConfigStatus() {
  return supabaseConfigured ? 'ready' : 'missing'
}
