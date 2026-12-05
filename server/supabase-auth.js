import { ProviderError } from './provider-llm.js'

const MAX_AUTH_TOKEN_LENGTH = 8192

function header(req, name) {
  const value = req.headers?.[name.toLowerCase()]
  return Array.isArray(value) ? value[0] : value
}

/**
 * Shared Supabase configuration for server routes.
 * Returns null unless a valid https://<ref>.supabase.co project URL and a
 * public (publishable/anon) key are configured. The service_role key is
 * never used here.
 */
export function supabaseConfig() {
  const url = String(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim().replace(/\/$/, '')
  const publicKey = String(
    process.env.SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '',
  ).trim()
  let parsed
  try { parsed = new URL(url) } catch { parsed = null }
  if (!parsed || parsed.protocol !== 'https:' || !publicKey || !parsed.hostname.endsWith('.supabase.co')) {
    return null
  }
  return { url, publicKey }
}

/**
 * Verify the caller's Supabase session token against Supabase Auth
 * (`GET /auth/v1/user`). Returns the user id (`sub`) on success and throws
 * a ProviderError with a safe Arabic message otherwise. Shared by the
 * Vercel handler and the Express server so both enforce identical rules.
 */
export async function verifySupabaseSession(req) {
  const authorization = String(header(req, 'authorization') || '')
  const match = /^Bearer\s+([^\s]+)$/i.exec(authorization)
  if (!match || match[1].length > MAX_AUTH_TOKEN_LENGTH) {
    throw new ProviderError('سجّل الدخول إلى حسابك لاستخدام موصل الاستدلال.', 'AUTH_REQUIRED', 401)
  }

  const config = supabaseConfig()
  if (!config) {
    throw new ProviderError('لم يكتمل إعداد مصادقة Supabase في بيئة الخادم.', 'AUTH_NOT_CONFIGURED', 503)
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 6000)
  try {
    const response = await fetch(`${config.url}/auth/v1/user`, {
      method: 'GET',
      headers: { apikey: config.publicKey, Authorization: `Bearer ${match[1]}`, Accept: 'application/json' },
      cache: 'no-store',
      signal: controller.signal,
    })
    const raw = await response.text()
    if (raw.length > 64 * 1024) throw new ProviderError('تعذّر التحقق من جلسة الدخول.', 'INVALID_SESSION', 401)
    let user
    try { user = raw ? JSON.parse(raw) : null } catch { user = null }
    if (!response.ok || typeof user?.id !== 'string' || !user.id) {
      throw new ProviderError('جلسة الدخول غير صالحة أو منتهية؛ سجّل الدخول مجدداً.', 'INVALID_SESSION', 401)
    }
    return user.id
  } catch (error) {
    if (error instanceof ProviderError) throw error
    if (error?.name === 'AbortError') throw new ProviderError('انتهت مهلة التحقق من جلسة الدخول.', 'AUTH_TIMEOUT', 504)
    throw new ProviderError('تعذّر التحقق من جلسة الدخول لدى Supabase.', 'AUTH_UNAVAILABLE', 503)
  } finally {
    clearTimeout(timer)
  }
}
