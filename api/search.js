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
// نسخ تحقق منها فعليًا أنها تعيد format=json (2026-12-08) — أولها يعمل حيًّا.
// القائمة ثابتة قصيرة للسرعة؛ وعند فشلها كلها نكتشف تلقائيًا من searx.space.
const SEARXNG_INSTANCES = [
  // تحقق حي 2026-12-08: lumy.live (66 نتيجة) وdresden.network (35 نتيجة)
  'https://search.lumy.live',
  'https://searx.dresden.network',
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

let discoveredCache = { at: 0, list: [] }

/** اكتشاف تلقائي: نسخ https ذات uptime يوم ≥95% من searx.space (بلا مفاتيح). */
async function discoverSearxngInstances(limit = 8) {
  if (discoveredCache.list.length && Date.now() - discoveredCache.at < 10 * 60 * 1000) return discoveredCache.list
  try {
    const res = await fetch('https://searx.space/data/instances.json', {
      headers: { 'User-Agent': UA, Accept: 'application/json' },
      signal: AbortSignal.timeout(12000),
    })
    if (!res.ok) return discoveredCache.list
    const data = await res.json()
    const rows = Object.entries(data?.instances || {})
      .map(([url, v]) => ({ url: String(url || '').replace(/\/+$/, ''), day: v?.uptime?.uptimeDay || 0, network: v?.network_type }))
      .filter((x) => /^https:\/\//i.test(x.url) && x.day >= 95 && x.network !== 'tor')
      .sort((a, b) => b.day - a.day)
      .slice(0, limit)
      .map((x) => x.url)
    discoveredCache = { at: Date.now(), list: rows }
    return rows
  } catch { return discoveredCache.list }
}

async function searxngSearch(q, lang = 'ar') {
  const bases = searxngBaseList()
  let lastError = null
  const tryBase = async (base) => {
    const url = `${base}/search?q=${encodeURIComponent(q)}&format=json&language=${lang === 'en' ? 'en' : 'ar'}&categories=general,news`
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, Accept: 'application/json' },
      signal: AbortSignal.timeout(12000),
      redirect: 'follow',
    })
    const ct = String(res.headers.get('content-type') || '')
    if (!res.ok || !/json/i.test(ct)) throw new Error(`SearXNG ${base} ${res.status} ${ct}`)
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
    if (!items.length) throw new Error(`SearXNG ${base} فارغ`)
    return { items, instance: base }
  }
  for (const base of bases) {
    try {
      // eslint-disable-next-line no-await-in-loop
      return await tryBase(base)
    } catch (e) { lastError = e }
  }
  // فشلت القائمة الثابتة: اكتشاف تلقائي من searx.space ثم المحاولة
  const discovered = await discoverSearxngInstances(8)
  for (const base of discovered) {
    if (bases.includes(base)) continue
    try {
      // eslint-disable-next-line no-await-in-loop
      return await tryBase(base)
    } catch (e) { lastError = e }
  }
  throw lastError || new Error('SearXNG unavailable')
}

/* ───────────── Bing News RSS (بحث عام لكل النطاقات، بلا مفتاح) ───────────── */
// تحقق حي (2026-12-08): يرجع نتائج عربية حقيقية لكل موضوع عبر RSS،
// بخلاف Bing HTML الذي يعيد نتائج غير مرتبطة حسب المنطقة. الروابط من نوع
// apiclick.aspx?url= تُفك إلى الوجهة الحقيقية (Reuters/Al Arabiya/Youm7...).
function decodeXmlText(s) {
  return String(s || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ').trim()
}

function unwrapBingLink(raw) {
  const s = String(raw || '').replace(/&amp;/g, '&')
  const m = s.match(/[?&](?:url|u|a1|rurl)=([^&]+)/i)
  if (m) {
    try {
      const decoded = decodeURIComponent(m[1].replace(/\+/g, ' '))
      if (/^https?:\/\//i.test(decoded)) return decoded
    } catch { /* keep original */ }
  }
  return s
}

async function bingNewsSearch(q, lang = 'ar') {
  const setlang = lang === 'en' ? 'en-US' : 'ar-EG'
  const cc = lang === 'en' ? 'US' : 'EG'
  const url = `https://www.bing.com/news/search?q=${encodeURIComponent(q)}&format=rss&setlang=${setlang}&cc=${cc}`
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, Accept: 'application/rss+xml, application/xml, text/xml' },
    signal: AbortSignal.timeout(15000),
  })
  if (!res.ok) throw new Error(`BingNews ${res.status}`)
  const xml = await res.text()
  const blocks = xml.match(/<item>[\s\S]*?<\/item>/gi) || []
  const items = []
  for (const b of blocks) {
    const title = decodeXmlText((/<title>([\s\S]*?)<\/title>/i.exec(b) || [])[1] || '')
    const linkRaw = decodeXmlText((/<link>([\s\S]*?)<\/link>/i.exec(b) || [])[1] || '')
    const desc = decodeXmlText((/<description>([\s\S]*?)<\/description>/i.exec(b) || [])[1] || '')
    const pub = decodeXmlText((/<pubDate>([\s\S]*?)<\/pubDate>/i.exec(b) || [])[1] || '')
    const source = decodeXmlText((/<source[^>]*>([\s\S]*?)<\/source>/i.exec(b) || [])[1] || 'Bing News')
    if (!title || !linkRaw) continue
    items.push({
      title: title.slice(0, 200),
      url: unwrapBingLink(linkRaw),
      snippet: desc.slice(0, 420),
      engine: source || 'Bing News',
      publishedDate: pub,
    })
    if (items.length >= 10) break
  }
  return items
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

/** GDELT Doc API — أخبار عالمية لكل النطاقات (rate limit صارم: طلب واحد/٥ ثوانٍ). */
let gdeltLastAt = 0
async function gdeltSearch(q) {
  const wait = Math.max(0, 5200 - (Date.now() - gdeltLastAt))
  if (wait > 0) await new Promise((r) => setTimeout(r, wait))
  gdeltLastAt = Date.now()
  const url = `https://api.gdeltproject.org/api/v2/doc/doc?query=${encodeURIComponent(q)}&mode=artlist&maxrecords=10&format=json&timespan=3months&sort=datedesc`
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, Accept: 'application/json' },
    signal: AbortSignal.timeout(20000),
  })
  if (!res.ok) throw new Error(`GDELT ${res.status}`)
  const data = await res.json().catch(() => null)
  const arts = Array.isArray(data?.articles) ? data.articles : []
  return arts
    .filter((a) => a?.url && /^https?:\/\//i.test(a.url))
    .map((a) => ({
      title: decodeHtml(a.title || a.url).slice(0, 200),
      url: String(a.url),
      snippet: decodeHtml(a.domain ? `${a.domain} — ${a.seendate || ''}` : (a.seendate || '')).slice(0, 300),
      engine: String(a.domain || 'gdelt'),
      publishedDate: a.seendate ? String(a.seendate) : '',
    }))
    .slice(0, 10)
}

/**
 * بحث موحّد لكل النطاقات: يجمع SearXNG + Bing News RSS + GDELT + Wikipedia + DDG
 * بالتوازي في الخادم، يزيل التكرار بالرابط، ويرتّب مع جزاء سيطرة النطاق الواحد
 * (لا تهيمن ويكيبيديا وحدها). هذا هو المسار الأساسي الجديد للعميل.
 * الفشل الجزئي مقبول: أي منصة فاشلة تُصفّر بلا إسقاط الباقي.
 */
async function unifiedSearch(q, lang = 'ar') {
  const jobs = [
    searxngSearch(q, lang).then((r) => ({ items: r.items, via: 'searxng' })).catch(() => ({ items: [], via: 'searxng' })),
    bingNewsSearch(q, lang).then((items) => ({ items, via: 'bingnews' })).catch(() => ({ items: [], via: 'bingnews' })),
    gdeltSearch(q).then((items) => ({ items, via: 'gdelt' })).catch(() => ({ items: [], via: 'gdelt' })),
    wikiSearch(q, lang).then((pages) => ({
      items: pages.map((p) => ({ title: p.title, url: p.url, snippet: String(p.extract || '').slice(0, 420), engine: 'wikipedia', publishedDate: '' })),
      via: 'wiki',
    })).catch(() => ({ items: [], via: 'wiki' })),
    ddgSearch(q).then((items) => ({ items, via: 'ddg' })).catch(() => ({ items: [], via: 'ddg' })),
  ]
  const settled = await Promise.all(jobs)
  const seen = new Set()
  const merged = []
  for (const job of settled) {
    for (const it of job.items || []) {
      const url = String(it.url || '').trim()
      if (!/^https?:\/\//i.test(url)) continue
      const key = url.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      merged.push({ ...it, via: job.via })
    }
  }
  // تنويع قسري: أول 3 لكل مضيف أولًا، ثم الباقي — لا تهيمن ويكيبيديا وحدها
  const hostCount = new Map()
  for (const m of merged) {
    let host = ''
    try { host = new URL(m.url).hostname } catch { host = '' }
    m.host = host
  }
  const diverse = []
  const rest = []
  for (const m of merged) {
    const c = hostCount.get(m.host) || 0
    if (c < 3) { hostCount.set(m.host, c + 1); diverse.push(m) } else rest.push(m)
  }
  return [...diverse, ...rest].slice(0, 14)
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
      // الأساسي: SearXNG؛ إن فشل (حظر/429) نرجع فورًا لبحث Bing News العام
      // حتى لا يتعطل السؤال — العميل يرى engine:'bingnews' بوضوح في الرد.
      try {
        const { items, instance } = await searxngSearch(q, lang)
        res.setHeader('Cache-Control', 'public, max-age=120, s-maxage=120')
        return res.status(200).json({ items, engine: 'searxng', instance })
      } catch {
        const items = await bingNewsSearch(q, lang)
        res.setHeader('Cache-Control', 'public, max-age=120, s-maxage=120')
        return res.status(200).json({ items, engine: 'bingnews' })
      }
    }
    if (engine === 'bingnews') {
      const lang = url.searchParams.get('lang') === 'en' ? 'en' : 'ar'
      const items = await bingNewsSearch(q, lang)
      res.setHeader('Cache-Control', 'public, max-age=120, s-maxage=120')
      return res.status(200).json({ items, engine: 'bingnews' })
    }
    if (engine === 'all') {
      const lang = url.searchParams.get('lang') === 'en' ? 'en' : 'ar'
      const items = await unifiedSearch(q, lang)
      res.setHeader('Cache-Control', 'public, max-age=120, s-maxage=120')
      return res.status(200).json({ items, engine: 'all' })
    }
    const items = await ddgSearch(q)
    res.setHeader('Cache-Control', 'public, max-age=120, s-maxage=120')
    return res.status(200).json({ items })
  } catch {
    return res.status(502).json({ error: { code: 'SEARCH_UPSTREAM_ERROR', message: 'تعذّر جلب نتائج البحث حاليًا.' }, items: [], pages: [] })
  }
}
