import { completeWithUserKey, listUserKeyModels, ProviderError } from './provider-llm.js'

const MAX_BODY_BYTES = 96 * 1024
const MAX_AUTH_TOKEN_LENGTH = 8192
const RATE_LIMIT_PER_MINUTE = 8
const IP_LIMIT_PER_MINUTE = 20
const rateBuckets = new Map()

function header(req, name) {
  const value = req.headers?.[name.toLowerCase()]
  return Array.isArray(value) ? value[0] : value
}

function setBaseHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('Cache-Control', 'no-store')
}

function sendJson(res, status, body) {
  return res.status(status).json(body)
}

function configuredOrigins() {
  const values = String(process.env.APP_ORIGINS || '')
    .split(',')
    .map((value) => value.trim().replace(/\/$/, ''))
    .filter(Boolean)
  for (const name of ['VERCEL_URL', 'VERCEL_PROJECT_PRODUCTION_URL']) {
    const value = String(process.env[name] || '').trim()
    if (value) values.push(`https://${value.replace(/^https?:\/\//i, '').replace(/\/$/, '')}`)
  }
  return new Set(values)
}

function originAllowed(req, origin) {
  if (!origin || origin === 'null') return false
  let parsed
  try { parsed = new URL(origin) } catch { return false }
  const isLocal = process.env.NODE_ENV !== 'production' && ['localhost', '127.0.0.1'].includes(parsed.hostname)
  if (parsed.protocol !== 'https:' && !(isLocal && parsed.protocol === 'http:')) return false

  const configured = configuredOrigins()
  if (configured.has(parsed.origin)) return true

  // Vercel terminates TLS before invoking the function. Restrict browser calls
  // to the exact host serving this function; never reflect an arbitrary Origin.
  const forwardedHost = String(header(req, 'x-forwarded-host') || header(req, 'host') || '').split(',')[0].trim().toLowerCase()
  return Boolean(forwardedHost && parsed.host.toLowerCase() === forwardedHost)
}

function takeRateLimit(key, limit) {
  const now = Date.now()
  let bucket = rateBuckets.get(key)
  if (!bucket || now - bucket.startedAt >= 60_000) {
    bucket = { startedAt: now, count: 0 }
    rateBuckets.set(key, bucket)
  }
  if (bucket.count >= limit) return false
  bucket.count += 1
  if (rateBuckets.size > 5000) {
    for (const [bucketKey, value] of rateBuckets) {
      if (now - value.startedAt >= 60_000) rateBuckets.delete(bucketKey)
    }
  }
  return true
}

function parseBody(req) {
  const declaredLength = Number(header(req, 'content-length') || 0)
  if (declaredLength > MAX_BODY_BYTES) throw new ProviderError('حجم الطلب أكبر من الحد المسموح.', 'BODY_TOO_LARGE', 413)

  let body = req.body
  if (Buffer.isBuffer(body)) {
    if (body.byteLength > MAX_BODY_BYTES) throw new ProviderError('حجم الطلب أكبر من الحد المسموح.', 'BODY_TOO_LARGE', 413)
    try { body = JSON.parse(body.toString('utf8')) } catch { throw new ProviderError('صيغة الطلب غير صالحة.', 'INVALID_JSON', 400) }
  } else if (typeof body === 'string') {
    if (Buffer.byteLength(body, 'utf8') > MAX_BODY_BYTES) throw new ProviderError('حجم الطلب أكبر من الحد المسموح.', 'BODY_TOO_LARGE', 413)
    try { body = JSON.parse(body) } catch { throw new ProviderError('صيغة الطلب غير صالحة.', 'INVALID_JSON', 400) }
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new ProviderError('صيغة الطلب غير صالحة.', 'INVALID_JSON', 400)
  }
  if (Buffer.byteLength(JSON.stringify(body), 'utf8') > MAX_BODY_BYTES) {
    throw new ProviderError('حجم الطلب أكبر من الحد المسموح.', 'BODY_TOO_LARGE', 413)
  }
  return body
}

async function verifySupabaseSession(req) {
  const authorization = String(header(req, 'authorization') || '')
  const match = /^Bearer\s+([^\s]+)$/i.exec(authorization)
  if (!match || match[1].length > MAX_AUTH_TOKEN_LENGTH) {
    throw new ProviderError('سجّل الدخول إلى حسابك لاستخدام موصل الاستدلال.', 'AUTH_REQUIRED', 401)
  }

  const supabaseUrl = String(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim().replace(/\/$/, '')
  const publicKey = String(
    process.env.SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '',
  ).trim()
  let parsedUrl
  try { parsedUrl = new URL(supabaseUrl) } catch { parsedUrl = null }
  if (!parsedUrl || parsedUrl.protocol !== 'https:' || !publicKey || !parsedUrl.hostname.endsWith('.supabase.co')) {
    throw new ProviderError('لم يكتمل إعداد مصادقة Supabase في بيئة الخادم.', 'AUTH_NOT_CONFIGURED', 503)
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 6000)
  try {
    const response = await fetch(`${supabaseUrl}/auth/v1/user`, {
      method: 'GET',
      headers: { apikey: publicKey, Authorization: `Bearer ${match[1]}`, Accept: 'application/json' },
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

function reportError(res, error) {
  if (error instanceof ProviderError) {
    return sendJson(res, error.status, { error: { code: error.code, message: error.message } })
  }
  // Never log request bodies, Authorization headers, provider keys, or upstream bodies.
  return sendJson(res, 502, { error: { code: 'PROVIDER_UPSTREAM_ERROR', message: 'تعذّر إكمال طلب المزوّد؛ لم تُسجّل بيانات المفتاح.' } })
}

export async function handleProviderApi(req, res, action) {
  setBaseHeaders(res)
  const origin = String(header(req, 'origin') || '')
  if (!originAllowed(req, origin)) {
    return sendJson(res, 403, { error: { code: 'ORIGIN_DENIED', message: 'هذا النطاق غير مصرح له بالاتصال بالخادم.' } })
  }
  res.setHeader('Access-Control-Allow-Origin', origin)
  res.setHeader('Vary', 'Origin')
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type')
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
  res.setHeader('Access-Control-Max-Age', '600')

  if (req.method === 'OPTIONS') return res.status(204).end()
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST, OPTIONS')
    return sendJson(res, 405, { error: { code: 'METHOD_NOT_ALLOWED', message: 'الطريقة غير مدعومة.' } })
  }

  const forwardedFor = String(header(req, 'x-forwarded-for') || '').split(',')[0].trim()
  const ipKey = forwardedFor || String(req.socket?.remoteAddress || 'unknown')
  if (!takeRateLimit(`ip:${ipKey}`, IP_LIMIT_PER_MINUTE)) {
    return sendJson(res, 429, { error: { code: 'RATE_LIMITED', message: 'تجاوزت الحد القصير لطلبات المزوّد؛ انتظر دقيقة ثم أعد المحاولة.' } })
  }

  try {
    const body = parseBody(req)
    const userId = await verifySupabaseSession(req)
    if (!takeRateLimit(`user:${userId}`, RATE_LIMIT_PER_MINUTE)) {
      return sendJson(res, 429, { error: { code: 'RATE_LIMITED', message: 'تجاوزت الحد القصير لطلبات المزوّد لهذا الحساب.' } })
    }

    if (action === 'models') {
      const models = await listUserKeyModels({ provider: body.provider, apiKey: body.apiKey, origin })
      return sendJson(res, 200, { models })
    }
    if (action === 'chat') {
      const result = await completeWithUserKey({
        provider: body.provider,
        apiKey: body.apiKey,
        model: body.model,
        system: body.system,
        messages: body.messages,
        origin,
      })
      return sendJson(res, 200, result)
    }
    return sendJson(res, 404, { error: { code: 'NOT_FOUND', message: 'مسار خدمة النماذج غير معروف.' } })
  } catch (error) {
    return reportError(res, error)
  }
}
