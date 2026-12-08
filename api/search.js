/**
 * بحث ويب من الخادم — SearXNG (الأصلي) + DuckDuckGo + ويكيبيديا (بلا مفاتيح).
 * المتصفح مقيد بـ CORS عن بعض المنصات، والخادم يجلب فعليًا ويعيد نتائج نظيفة.
 * GET /api/search?q=...&engine=searxng → { items: [{title, url, snippet, engine, publishedDate}], engine:'searxng', instance }
 * GET /api/search?q=...            → { items: [{title, url, snippet}] }  (DuckDuckGo احتياطي)
 * GET /api/search?q=...&engine=wiki&lang=ar|en → { pages: [{title, url, extract}] }
 *
 * SearXNG الأساسي: نسخة ذاتية عبر SEARXNG_URL (https عام، بلا أسرار في الرد)
 * أولًا، ثم نسخ عامة تتيح format=json. النسخ العامة المحمية بـ antibot/429
 * تُتخطى تلقائيًا — لا نعيد HTML كبجث. Gemini Grounding احتياطي في العميل
 * عند ضعف التغطية (راجع src/lib/searchEngine.js و src/pages/Chat.jsx).
 */
const UA = 'AIOS-WebSearch/1.0 (educational assistant; contact: mohamadbiadsy1@gmail.com)'

function decodeHtml(s) {
  return String(s || '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/\s+/g, ' ').trim()
}

/* ───────────── SearXNG (الأساسي) ───────────── */
const SEARXNG_INSTANCES = [
  'https://searx.be',
  'https://baresearch.org',
  'https://search.mdosch.de',
  'https://priv.au',
  'https://opnxng.com',
  'https://search.petit.io',
]

function searxngBaseList() {
  const env = String(process.env.SEARXNG_URL || '').trim().replace(/\/+$/, '')
  const fromEnv = /^https:\/\//i.test(env) ? [env] : []
  return [...new Set([...fromEnv, ...SEARXNG_INSTANCES])]
}

async function searxngSearch(q, lang = 'ar') {
  const bases = searxngBaseList()
  let lastError = null
  for (const base of bases) {
    const url = `${base}/search?q=${encodeURIComponent(q)}&format=json&language=${lang === 'en' ? 'en' : 'ar'}&categories=general,news`
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': UA, Accept: 'application/json' },
        signal: AbortSignal.timeout(12000),
        redirect: 'follow',
      })
      const ct = String(res.headers.get('content-type') || '')
      if (!res.ok || !/json/i.test(ct)) { lastError = new Error(`SearXNG ${base} ${res.status} ${ct}`); continue }
      const data = await res.json().catch(() => null)
      const results = Array.isArray(data?.results) ? data.results : []
      const items = []
      for (const r of results) {
        const urlStr = String(r.url || '').trim()
        if (!/^https?:\/\//i.test(urlStr)) continue
        items.push({
          title: decodeHtml(r.title || urlStr).slice(0, 200),
          url: urlStr,
          snippet: decodeHtml(r.content || r.snippet || '').slice(0, 420),
          engine: String(r.engine || ''),
          publishedDate: r.publishedDate ? String(r.publishedDate) : '',
        })
        if (items.length >= 10) break
      }
      if (items.length) return { items, instance: base }
      lastError = new Error(`SearXNG ${base} فارغ`)
    } catch (e) { lastError = e }
  }
  throw lastError || new Error('SearXNG unavailable')
}

async function ddgSearch(q) {
  const url = `https://api.duckduckgo.com/?q=${encodeURIComponent(q)}&format=json&no_html=1&skip_disambig=1`
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, Accept: 'application/json' },
    signal: AbortSignal.timeout(12000),
  })
  if (!res.ok) throw new Error(`DDG ${res.status}`)
  const data = await res.json()
  const items = []
  const push = (text, url) => {
    if (!text || items.length >= 8) return
    const t = decodeHtml(text)
    if (!t) return
    items.push({ title: t.slice(0, 160), url: String(url || ''), snippet: t.slice(0, 320) })
  }
  push(data?.AbstractText, data?.AbstractURL)
  push(data?.Answer, '')
  push(data?.Definition, data?.DefinitionURL)
  for (const r of Array.isArray(data?.Results) ? data.Results : []) push(r.Text || r.Name, r.FirstURL)
  for (const t of Array.isArray(data?.RelatedTopics) ? data.RelatedTopics : []) {
    if (t.Text) push(t.Text, t.FirstURL)
    if (Array.isArray(t.Topics)) for (const s of t.Topics.slice(0, 3)) push(s.Text, s.FirstURL)
    if (items.length >= 8) break
  }
  return items
}

async function wikiSearch(q, lang) {
  const host = lang === 'en' ? 'en.wikipedia.org' : 'ar.wikipedia.org'
  const api = `https://${host}/w/api.php`
  const searchUrl = `${api}?action=query&list=search&srsearch=${encodeURIComponent(q)}&srlimit=5&srprop=snippet&format=json&origin=*`
  const res = await fetch(searchUrl, { headers: { 'User-Agent': UA, 'Api-User-Agent': UA }, signal: AbortSignal.timeout(12000) })
  if (!res.ok) throw new Error(`Wiki ${res.status}`)
  const data = await res.json()
  const titles = (data?.query?.search || []).map((s) => s.title).filter(Boolean).slice(0, 3)
  if (!titles.length) return []
  const bodyUrl = `${api}?action=query&prop=extracts&exintro=1&explaintext=1&exlimit=3&titles=${encodeURIComponent(titles.join('|'))}&format=json&origin=*`
  const res2 = await fetch(bodyUrl, { headers: { 'User-Agent': UA, 'Api-User-Agent': UA }, signal: AbortSignal.timeout(12000) })
  if (!res2.ok) throw new Error(`Wiki body ${res2.status}`)
  const body = await res2.json()
  const pages = Object.values(body?.query?.pages || {})
  return pages.filter((p) => p.extract).map((p) => ({
    title: p.title,
    url: `https://${host}/wiki/${encodeURIComponent(String(p.title).replace(/ /g, '_'))}`,
    extract: String(p.extract).replace(/\s+/g, ' ').trim().slice(0, 1200),
  }))
}

export default async function searchApi(req, res) {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD')
    return res.status(405).json({ error: { code: 'METHOD_NOT_ALLOWED', message: 'طريقة غير مسموحة.' } })
  }
  try {
    const url = new URL(req.url || '/', 'http://aios.local')
    const q = (url.searchParams.get('q') || '').trim()
    const engine = (url.searchParams.get('engine') || 'ddg').toLowerCase()
    if (q.length < 2 || q.length > 300) {
      return res.status(400).json(engine === 'wiki' ? { pages: [] } : { items: [] })
    }
    if (engine === 'wiki') {
      const lang = url.searchParams.get('lang') === 'en' ? 'en' : 'ar'
      const pages = await wikiSearch(q, lang)
      res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=300')
      return res.status(200).json({ pages })
    }
    if (engine === 'searxng') {
      const lang = url.searchParams.get('lang') === 'en' ? 'en' : 'ar'
      const { items, instance } = await searxngSearch(q, lang)
      res.setHeader('Cache-Control', 'public, max-age=120, s-maxage=120')
      return res.status(200).json({ items, engine: 'searxng', instance })
    }
    const items = await ddgSearch(q)
    res.setHeader('Cache-Control', 'public, max-age=120, s-maxage=120')
    return res.status(200).json({ items })
  } catch {
    return res.status(502).json({ error: { code: 'SEARCH_UPSTREAM_ERROR', message: 'تعذّر جلب نتائج البحث حاليًا.' }, items: [], pages: [] })
  }
}
