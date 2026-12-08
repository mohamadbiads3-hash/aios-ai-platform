import { createRemoteJWKSet, jwtVerify } from 'jose'

let cachedJwksUrl = ''
let cachedJwks = null

function authConfig() {
  let jwksUrl = String(process.env.AUTH_JWKS_URL || '').trim()
  let issuer = String(process.env.AUTH_ISSUER || '').trim()
  let audience = String(process.env.AUTH_AUDIENCE || '').trim()

  // Supabase derivation: when a Supabase project URL is configured, the
  // standard Supabase JWT contract is derived automatically so deployments
  // only need SUPABASE_URL + LLM_ALLOWED_SUBJECTS. Explicit AUTH_* values
  // always win (for non-Supabase identity providers).
  const supabaseUrl = String(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim().replace(/\/$/, '')
  if (supabaseUrl) {
    if (!jwksUrl) jwksUrl = `${supabaseUrl}/auth/v1/.well-known/jwks.json`
    if (!issuer) issuer = `${supabaseUrl}/auth/v1`
    if (!audience) audience = 'authenticated'
  }
  const allowedSubjects = new Set(
    String(process.env.LLM_ALLOWED_SUBJECTS || '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean),
  )

  if (!jwksUrl || !issuer || !audience || allowedSubjects.size === 0) return null

  let parsed
  try { parsed = new URL(jwksUrl) } catch { return null }
  if (parsed.protocol !== 'https:' && process.env.NODE_ENV === 'production') return null
  if (parsed.protocol !== 'https:' && !['localhost', '127.0.0.1', '::1'].includes(parsed.hostname)) return null

  return { jwksUrl: parsed.href, issuer, audience, allowedSubjects }
}

function jwksFor(url) {
  if (cachedJwks && cachedJwksUrl === url) return cachedJwks
  cachedJwksUrl = url
  cachedJwks = createRemoteJWKSet(new URL(url), { timeoutDuration: 5000, cooldownDuration: 30_000 })
  return cachedJwks
}

export async function authenticateRequest(req, res, next) {
  const config = authConfig()
  if (!config) {
    return res.status(503).json({ error: { code: 'AUTH_NOT_CONFIGURED', message: 'تتطلب خدمة النماذج إعداد موفر مصادقة موثوق وقائمة مستخدمين مسموحين.' } })
  }

  const authorization = String(req.headers.authorization || '')
  const match = /^Bearer\s+([^\s]+)$/i.exec(authorization)
  if (!match) {
    return res.status(401).json({ error: { code: 'AUTH_REQUIRED', message: 'سجّل الدخول لاستخدام النماذج السحابية.' } })
  }

  try {
    const { payload } = await jwtVerify(match[1], jwksFor(config.jwksUrl), {
      issuer: config.issuer,
      audience: config.audience,
      algorithms: ['RS256', 'ES256'],
      clockTolerance: 5,
    })
    if (typeof payload.sub !== 'string' || !config.allowedSubjects.has(payload.sub)) {
      return res.status(403).json({ error: { code: 'USER_NOT_ALLOWED', message: 'هذا الحساب غير مخوّل لاستخدام النماذج السحابية في هذا التطبيق.' } })
    }
    req.llmUser = payload.sub
    return next()
  } catch {
    return res.status(401).json({ error: { code: 'INVALID_SESSION', message: 'جلسة الدخول غير صالحة لخدمة النماذج.' } })
  }
}
