import express from 'express'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { existsSync } from 'node:fs'
import { authenticateRequest } from './auth.js'
import { completeChat, listAllowedModels, streamCompleteChat } from './llm.js'
import { handleProviderApi } from './vercel-provider-handler.js'
import { completeWithUserKey, listUserKeyModels, ProviderError } from './provider-llm.js'
import { supabaseConfig, verifySupabaseSession } from './supabase-auth.js'
import { fetchNewsItems, fetchRssFeed, isPublicFeedUrl } from './news.js'

// Local development: pick up .env.server.local / .env.server / .env.local
// when present. Values already set by the hosting platform always win.
for (const envFile of ['.env.server.local', '.env.server', '.env.local']) {
  try {
    if (existsSync(envFile) && typeof process.loadEnvFile === 'function') process.loadEnvFile(envFile)
  } catch { /* optional files */ }
}

const here = path.dirname(fileURLToPath(import.meta.url))
const appRoot = path.resolve(here, '..')
const app = express()
const port = Number.parseInt(process.env.PORT || '8787', 10)
const isProduction = process.env.NODE_ENV === 'production'
const allowedOrigins = new Set(
  String(process.env.APP_ORIGINS || '')
    .split(',')
    .map((value) => value.trim().replace(/\/$/, ''))
    .filter(Boolean),
)

app.disable('x-powered-by')
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('Cache-Control', 'no-store')
  const origin = req.get('Origin')
  if (origin) {
    const devOrigins = !isProduction && new Set(['http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:4173'])
    if (!allowedOrigins.has(origin) && !(devOrigins && devOrigins.has(origin))) {
      return res.status(403).json({ error: { code: 'ORIGIN_DENIED', message: 'هذا النطاق غير مصرح له بالاتصال بالخادم.' } })
    }
    res.setHeader('Access-Control-Allow-Origin', origin)
    res.setHeader('Vary', 'Origin')
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type')
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
    res.setHeader('Access-Control-Max-Age', '600')
  }
  if (req.method === 'OPTIONS') return res.status(204).end()
  next()
})

app.use(express.json({ limit: '96kb', strict: true }))

// Health reveals no key, model list, issuer, or deployment configuration.
app.get('/healthz', (_req, res) => res.status(200).json({ ok: true }))

const minuteBuckets = new Map()
const dailyBuckets = new Map()
const ipBuckets = new Map()
const minuteLimit = Math.max(1, Math.min(Number.parseInt(process.env.LLM_USER_MINUTE_LIMIT || '8', 10) || 8, 30))
const dailyLimit = Math.max(1, Math.min(Number.parseInt(process.env.LLM_USER_DAILY_LIMIT || '40', 10) || 40, 200))
const ipMinuteLimit = Math.max(1, Math.min(Number.parseInt(process.env.LLM_IP_MINUTE_LIMIT || '20', 10) || 20, 60))

function consume(bucket, key, windowMs, limit) {
  const now = Date.now()
  const current = bucket.get(key)
  if (!current || now - current.startedAt >= windowMs) {
    bucket.set(key, { startedAt: now, count: 1 })
    return true
  }
  if (current.count >= limit) return false
  current.count += 1
  return true
}

function cleanupBuckets() {
  if (minuteBuckets.size + dailyBuckets.size + ipBuckets.size < 5000) return
  const now = Date.now()
  for (const [key, value] of minuteBuckets) if (now - value.startedAt > 60_000) minuteBuckets.delete(key)
  for (const [key, value] of dailyBuckets) if (now - value.startedAt > 86_400_000) dailyBuckets.delete(key)
  for (const [key, value] of ipBuckets) if (now - value.startedAt > 60_000) ipBuckets.delete(key)
}

function rateLimit(req, res, next) {
  cleanupBuckets()
  const minuteKey = `${req.llmUser}:${Math.floor(Date.now() / 60_000)}`
  const dayKey = `${req.llmUser}:${new Date().toISOString().slice(0, 10)}`
  // Do not trust X-Forwarded-For unless the deployment explicitly configures
  // Express's trusted proxy count. req.ip is used as a secondary coarse guard.
  const ipKey = String(req.ip || req.socket.remoteAddress || 'unknown')
  if (!consume(ipBuckets, ipKey, 60_000, ipMinuteLimit)) {
    return res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'تجاوزت حد الطلبات القصير؛ انتظر دقيقة ثم أعد المحاولة.' } })
  }
  if (!consume(minuteBuckets, minuteKey, 60_000, minuteLimit)) {
    return res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'تجاوزت حد الطلبات القصير لهذا الحساب.' } })
  }
  if (!consume(dailyBuckets, dayKey, 86_400_000, dailyLimit)) {
    return res.status(429).json({ error: { code: 'DAILY_LIMIT', message: 'وصل هذا الحساب إلى الحد اليومي لطلبات Manus.' } })
  }
  next()
}

function providerRateLimit(req, res, next) {
  cleanupBuckets()
  const ipKey = `provider:${String(req.ip || req.socket.remoteAddress || 'unknown')}`
  if (!consume(ipBuckets, ipKey, 60_000, 20)) {
    return res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'تجاوزت الحد القصير لطلبات المزوّد؛ انتظر دقيقة ثم أعد المحاولة.' } })
  }
  next()
}

// Provider routes accept the caller's own provider API key per request.
// When Supabase is configured on the server, a valid Supabase session is
// required too (same rule as the Vercel handler); without Supabase config
// the routes stay usable for keyless local development only.
async function requireProviderSession(req, res, next) {
  if (!supabaseConfig()) return next()
  try {
    req.providerUser = await verifySupabaseSession(req)
    return next()
  } catch (error) {
    if (error instanceof ProviderError) {
      return res.status(error.status).json({ error: { code: error.code, message: error.message } })
    }
    return res.status(502).json({ error: { code: 'AUTH_UNAVAILABLE', message: 'تعذّر التحقق من جلسة الدخول لدى Supabase.' } })
  }
}

function sendSafeError(res, error) {
  const code = error?.code || 'MANUS_UPSTREAM_ERROR'
  if (code === 'MANUS_NOT_CONFIGURED') return res.status(503).json({ error: { code, message: 'لم يكتمل إعداد خدمة Manus أو قائمة النماذج في الخادم.' } })
  if (code === 'MANUS_USAGE_EXHAUSTED') return res.status(402).json({ error: { code, message: 'توقفت خدمة Manus بسبب حد الاستخدام أو الرصيد؛ راجع رصيد المشروع قبل المتابعة.' } })
  if (['BAD_MESSAGES', 'MESSAGE_LIMIT', 'MODEL_REQUIRED', 'MODEL_NOT_ALLOWED'].includes(code)) {
    const status = code === 'MODEL_NOT_ALLOWED' ? 403 : 400
    return res.status(status).json({ error: { code, message: error.message } })
  }
  if (code === 'MANUS_TIMEOUT') return res.status(504).json({ error: { code, message: error.message } })
  if (code === 'EMPTY_COMPLETION') return res.status(502).json({ error: { code, message: error.message } })
  // Never return upstream bodies or log headers: provider responses can contain
  // deployment details, and Authorization values must never enter logs.
  console.error('[llm] upstream request failed', { code, status: error?.status || 0 })
  return res.status(502).json({ error: { code: 'MANUS_UPSTREAM_ERROR', message: 'تعذّر إكمال الطلب عبر Manus؛ حاول لاحقاً أو راجع إعداد الخادم.' } })
}

app.get('/api/llm/models', authenticateRequest, async (_req, res) => {
  try {
    const models = await listAllowedModels()
    if (!models.length) return res.status(503).json({ error: { code: 'NO_ALLOWED_MODELS', message: 'لم يتم تفعيل أي نموذج مسموح على الخادم.' } })
    return res.json({ models })
  } catch (error) {
    return sendSafeError(res, error)
  }
})

app.post('/api/llm/chat', authenticateRequest, rateLimit, async (req, res) => {
  try {
    const result = await completeChat({ model: req.body?.model, messages: req.body?.messages })
    return res.json(result)
  } catch (error) {
    return sendSafeError(res, error)
  }
})

function sendProviderError(res, error) {
  if (error instanceof ProviderError) {
    return res.status(error.status).json({ error: { code: error.code, message: error.message } })
  }
  console.error('[provider] request failed', { code: error?.code || 'PROVIDER_INTERNAL_ERROR' })
  return res.status(502).json({ error: { code: 'PROVIDER_UPSTREAM_ERROR', message: 'تعذّر إكمال طلب المزوّد؛ لم تُسجّل بيانات المفتاح.' } })
}

// User-supplied provider keys are accepted only in the request body, used for
// this upstream call, and never stored or included in logs or error responses.
app.post('/api/llm/provider/models', requireProviderSession, providerRateLimit, async (req, res) => {
  try {
    const models = await listUserKeyModels({ provider: req.body?.provider, apiKey: req.body?.apiKey, origin: req.get('Origin') || '' })
    return res.json({ models })
  } catch (error) {
    return sendProviderError(res, error)
  }
})

app.post('/api/llm/provider/chat', requireProviderSession, providerRateLimit, async (req, res) => {
  try {
    const result = await completeWithUserKey({
      provider: req.body?.provider,
      apiKey: req.body?.apiKey,
      model: req.body?.model,
      system: req.body?.system,
      messages: req.body?.messages,
      origin: req.get('Origin') || '',
    })
    return res.json(result)
  } catch (error) {
    return sendProviderError(res, error)
  }
})

// Streaming provider chat: same auth/origin/rate rules as the Vercel
// handler (shared implementation), emitting SSE `data: {"text": ...}`.
app.post('/api/llm/provider/chat/stream', (req, res) => handleProviderApi(req, res, 'stream'))

app.post('/api/llm/chat/stream', authenticateRequest, rateLimit, async (req, res) => {
  let started = false
  const streamHeaders = {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
  }
  try {
    await streamCompleteChat({
      model: req.body?.model,
      messages: req.body?.messages,
      onChunk: (text) => {
        if (!started) {
          res.writeHead(200, streamHeaders)
          started = true
        }
        res.write(`data: ${JSON.stringify({ text })}\n\n`)
      },
    })
    if (!started) res.writeHead(200, streamHeaders)
    res.write('data: [DONE]\n\n')
    return res.end()
  } catch (error) {
    if (!started) return sendSafeError(res, error)
    try {
      res.write(`data: ${JSON.stringify({ error: { code: error?.code || 'MANUS_STREAM_ERROR', message: error?.message || 'فشل بث النموذج' } })}\n\n`)
    } catch { /* response already gone */ }
    try { res.end() } catch { /* ignore */ }
    return undefined
  }
})

// أخبار حديثة عبر وكيل خادم (Google News RSS محجوب CORS عن المتصفح).
// عام بلا أسرار، لكن bounded: استعلام قصير + حد معدل لكل IP + تخزين مؤقت قصير.
const newsBuckets = new Map()
app.get('/api/news', async (req, res) => {
  const q = String(req.query?.q || '').trim()
  const hl = String(req.query?.hl || 'ar') === 'en' ? 'en' : 'ar'
  if (q.length < 2 || q.length > 220) {
    return res.status(400).json({ error: { code: 'BAD_QUERY', message: 'استعلام البحث قصير جدًا أو طويل جدًا.' }, items: [] })
  }
  const key = req.ip || 'local'
  const now = Date.now()
  const bucket = newsBuckets.get(key) || []
  const recent = bucket.filter((t) => now - t < 60000)
  if (recent.length >= 30) {
    return res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'طلبات أخبار كثيرة — حاول بعد قليل.' }, items: [] })
  }
  recent.push(now)
  newsBuckets.set(key, recent)
  try {
    const items = await fetchNewsItems(q, hl)
    res.setHeader('Cache-Control', 'public, max-age=300')
    return res.json({ items })
  } catch {
    return res.status(502).json({ error: { code: 'NEWS_UPSTREAM_ERROR', message: 'تعذّر جلب الأخبار حاليًا.' }, items: [] })
  }
})

// قارئ خلاصات RSS عام (https فقط، بلا مضيفين خاصين) — الجلب من الخادم يتجاوز CORS.
app.get('/api/rss', async (req, res) => {
  const url = String(req.query?.url || '').trim()
  if (!isPublicFeedUrl(url)) {
    return res.status(400).json({ error: { code: 'BAD_FEED_URL', message: 'رابط الخلاصة يجب أن يكون https عامًا.' }, items: [] })
  }
  const key = req.ip || 'local'
  const now = Date.now()
  const recent = (newsBuckets.get(key) || []).filter((t) => now - t < 60000)
  if (recent.length >= 30) {
    return res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'طلبات كثيرة — حاول بعد قليل.' }, items: [] })
  }
  recent.push(now)
  newsBuckets.set(key, recent)
  try {
    const items = await fetchRssFeed(url)
    res.setHeader('Cache-Control', 'public, max-age=300')
    return res.json({ items })
  } catch {
    return res.status(502).json({ error: { code: 'RSS_UPSTREAM_ERROR', message: 'تعذّر جلب الخلاصة حاليًا.' }, items: [] })
  }
})

// قارئ صفحات عام: يجلب أي صفحة https عامة ويحوّلها نصًا (تجاوز CORS) — نفس حارس RSS + حد معدل وحجم.
app.get('/api/fetch', async (req, res) => {
  const url = String(req.query?.url || '').trim()
  if (!isPublicFeedUrl(url)) {
    return res.status(400).json({ error: { code: 'BAD_URL', message: 'الرابط يجب أن يكون https عامًا.' } })
  }
  const key = req.ip || 'local'
  const now = Date.now()
  const recent = (newsBuckets.get(key) || []).filter((t) => now - t < 60000)
  if (recent.length >= 30) {
    return res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'طلبات جلب كثيرة — حاول بعد قليل.' } })
  }
  recent.push(now)
  newsBuckets.set(key, recent)
  try {
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), 15000)
    let upstream
    try {
      upstream = await fetch(url, { signal: ctl.signal, redirect: 'follow', headers: { 'User-Agent': 'Mozilla/5.0 (compatible; AIOS-Reader/1.0)', Accept: 'text/html,text/plain;q=0.9' } })
    } finally {
      clearTimeout(timer)
    }
    if (!upstream.ok) return res.status(502).json({ error: { code: 'UPSTREAM_ERROR', message: `تعذر جلب الصفحة (${upstream.status}).` } })
    if (!isPublicFeedUrl(upstream.url)) return res.status(400).json({ error: { code: 'BAD_REDIRECT', message: 'الرابط حوّل إلى موقع خاص.' } })
    const ct = String(upstream.headers.get('content-type') || '')
    if (!/text\/html|text\/plain|application\/xhtml/i.test(ct)) return res.status(415).json({ error: { code: 'UNSUPPORTED_TYPE', message: 'ليس صفحة HTML/نصية.' } })
    const reader = upstream.body.getReader()
    let total = 0
    const chunks = []
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.length
      if (total > 2 * 1024 * 1024) { try { await reader.cancel() } catch { /* ignore */ } break }
      chunks.push(Buffer.from(value))
    }
    const html = Buffer.concat(chunks).toString('utf8')
    const titleM = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)
    const title = titleM ? titleM[1].replace(/\s+/g, ' ').trim().slice(0, 160) : ''
    const text = html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
      .replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n\n').trim().slice(0, 12000)
    res.setHeader('Cache-Control', 'public, max-age=300')
    return res.json({ title, text, url: upstream.url })
  } catch {
    return res.status(502).json({ error: { code: 'FETCH_UPSTREAM_ERROR', message: 'تعذّر جلب الصفحة حاليًا.' } })
  }
})

app.use('/api/llm', (_req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: 'مسار خدمة النماذج غير معروف.' } }))

// A single Node deployment can serve the built Vite app and its API under one
// origin. For split hosting, serve `dist/` separately and route `/api/llm/*`
// to this service; do not copy runtime secrets into Vite build-time variables.
const distDir = path.join(appRoot, 'dist')
app.use(express.static(distDir, { index: false, dotfiles: 'deny', fallthrough: true }))
app.use((req, res, next) => {
  if (req.method !== 'GET') return next()
  if (req.path.startsWith('/api/')) return next()
  return res.sendFile(path.join(distDir, 'index.html'), (error) => error && next(error))
})

app.use((error, _req, res, _next) => {
  if (error?.type === 'entity.too.large') {
    return res.status(413).json({ error: { code: 'BODY_TOO_LARGE', message: 'حجم الطلب أكبر من الحد المسموح.' } })
  }
  if (error instanceof SyntaxError && Object.hasOwn(error, 'body')) {
    return res.status(400).json({ error: { code: 'INVALID_JSON', message: 'صيغة الطلب غير صالحة.' } })
  }
  console.error('[server] request failed', { name: error?.name || 'Error' })
  return res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'حدث خطأ داخلي في الخادم.' } })
})

app.listen(port, '0.0.0.0', () => {
  console.log(`[server] listening on ${port}; Manus credentials remain server-side`)
})
