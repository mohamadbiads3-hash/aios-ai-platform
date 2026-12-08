import { completeWithUserKey, listUserKeyModels, streamWithUserKey, ProviderError } from './provider-llm.js'
import { verifySupabaseSession } from './supabase-auth.js'

const MAX_BODY_BYTES = 96 * 1024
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

function reportError(res, error) {
  if (error instanceof ProviderError) {
    return sendJson(res, error.status, { error: { code: error.code, message: error.message } })
  }
  // Never log request bodies, Authorization headers, provider keys, or upstream bodies.
  return sendJson(res, 502, { error: { code: 'PROVIDER_UPSTREAM_ERROR', message: 'تعذّر إكمال طلب المزوّد؛ لم تُسجّل بيانات المفتاح.' } })
}

const SSE_HEADERS = {
  'Content-Type': 'text/event-stream; charset=utf-8',
  'Cache-Control': 'no-cache, no-transform',
  Connection: 'keep-alive',
}

async function writeProviderStream(res, params) {
  let started = false
  try {
    for await (const chunk of streamWithUserKey(params)) {
      if (!started) {
        res.writeHead(200, SSE_HEADERS)
        started = true
      }
      // حدث Grounding الخاص بالمصادر: { __grounding: { sources, queries } }
      if (chunk && typeof chunk === 'object' && chunk.__grounding) {
        res.write(`data: ${JSON.stringify({ grounding: chunk.__grounding })}\n\n`)
      } else {
        res.write(`data: ${JSON.stringify({ text: String(chunk ?? '') })}\n\n`)
      }
    }
    if (!started) res.writeHead(200, SSE_HEADERS)
    res.write('data: [DONE]\n\n')
    return res.end()
  } catch (error) {
    if (!started) return reportError(res, error)
    try {
      const code = error?.code || 'PROVIDER_STREAM_ERROR'
      const message = error?.message || 'فشل بث المزوّد'
      res.write(`data: ${JSON.stringify({ error: { code, message } })}\n\n`)
    } catch { /* response already gone */ }
    try { res.end() } catch { /* ignore */ }
    return undefined
  }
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

    if (action === 'stream') {
      return writeProviderStream(res, {
        provider: body.provider,
        apiKey: body.apiKey,
        model: body.model,
        system: body.system,
        messages: body.messages,
        origin,
        grounding: body.grounding === true,
      })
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
        grounding: body.grounding === true,
      })
      return sendJson(res, 200, result)
    }
    return sendJson(res, 404, { error: { code: 'NOT_FOUND', message: 'مسار خدمة النماذج غير معروف.' } })
  } catch (error) {
    return reportError(res, error)
  }
}
