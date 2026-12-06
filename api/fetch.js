import { isPublicFeedUrl } from '../server/news.js'

export default async function fetchApi(req, res) {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD')
    return res.status(405).json({ error: { code: 'METHOD_NOT_ALLOWED', message: 'طريقة غير مسموحة.' } })
  }
  try {
    const parsed = new URL(req.url || '/', 'http://aios.local')
    const url = parsed.searchParams.get('url') || ''
    if (!isPublicFeedUrl(url)) {
      return res.status(400).json({ error: { code: 'BAD_URL', message: 'الرابط يجب أن يكون https عامًا.' } })
    }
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
    res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=300')
    return res.status(200).json({ title, text, url: upstream.url })
  } catch {
    return res.status(502).json({ error: { code: 'FETCH_UPSTREAM_ERROR', message: 'تعذّر جلب الصفحة حاليًا.' } })
  }
}
