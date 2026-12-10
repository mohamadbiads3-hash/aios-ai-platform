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

/**
 * لا قيود على النطاقات أبدًا: نزيل أي site:/domain:/include_domains من الاستعلام
 * قبل إرساله لأي محرك، حتى يبحث في الويب المفتوح كله لا في نطاقات محددة سلفًا.
 */
function stripDomainRestrictions(q) {
  return String(q || '')
    .replace(/-\s*site:[^\s]+/gi, ' ')
    .replace(/\bsite:[^\s]+/gi, ' ')
    .replace(/\b(include_domains|allowed_domains|exclude_domains|domains?)\s*[:=]\s*[^\s,;]+/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function hostOf(url) {
  try { return new URL(String(url || '')).hostname } catch { return '' }
}

/** تنويع قسري: أول N لكل مضيف أولًا ثم الباقي — لا تهيمن ويكيبيديا أو نطاق واحد. */
function diversifyItems(items, perHost = 2, limit = 16) {
  const counts = new Map()
  const first = []
  const rest = []
  for (const it of items || []) {
    const h = (hostOf(it.url) || 'unknown').toLowerCase()
    const c = counts.get(h) || 0
    if (c < perHost) { counts.set(h, c + 1); first.push(it) } else rest.push(it)
  }
  return [...first, ...rest].slice(0, limit)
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
      signal: AbortSignal.timeout(6000),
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

async function trySearxngBase(base, q, lang = 'ar', timeoutMs = 7000) {
  // categories=general فقط: نسخ كثيرة تعطل فئة news فترجع 400 بلا نتائج رغم عملها.
  // صفحات متعددة بالتوازي (pageno 1..3) بلا سقف صفحة أولى — كجوجل يعمّق النتائج.
  const fetchPage = async (pageno) => {
    const url = `${base}/search?q=${encodeURIComponent(q)}&format=json&language=${lang === 'en' ? 'en' : 'ar'}&categories=general&pageno=${pageno}`
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, Accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
      redirect: 'follow',
    })
    const ct = String(res.headers.get('content-type') || '')
    if (!res.ok || !/json/i.test(ct)) throw new Error(`SearXNG ${base} p${pageno} ${res.status} ${ct}`)
    const data = await res.json().catch(() => null)
    const results = Array.isArray(data?.results) ? data.results : []
    const pageItems = []
    for (const r of results) {
      const urlStr = String(r.url || '').trim()
      if (!/^https?:\/\//i.test(urlStr)) continue
      pageItems.push({
        title: decodeHtml(r.title || urlStr).slice(0, 200),
        url: urlStr,
        snippet: decodeHtml(r.content || r.snippet || '').slice(0, 420),
        engine: String(r.engine || ''),
        publishedDate: r.publishedDate ? String(r.publishedDate) : '',
      })
      if (pageItems.length >= 25) break
    }
    return pageItems
  }
  const settled = await Promise.allSettled([1, 2, 3].map((p) => fetchPage(p)))
  const items = []
  const seen = new Set()
  for (const s of settled) {
    if (s.status !== 'fulfilled') continue
    for (const it of s.value) {
      const key = it.url.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      items.push(it)
      if (items.length >= 50) break
    }
    if (items.length >= 50) break
  }
  if (!items.length) throw new Error(`SearXNG ${base} فارغ`)
  return { items, instance: base }
}

/** يدمج نتائج عدة نسخ بالتناوب حسب الرتبة (لا نسخة واحدة تفرض نتائجها) مع إزالة التكرار. */
function interleaveSearxngSets(successes, limit = 60) {
  const sets = (successes || []).map((s) => s.items || []).filter((a) => a.length)
  if (!sets.length) return []
  const seen = new Set()
  const merged = []
  const maxLen = Math.max(...sets.map((a) => a.length))
  for (let rank = 0; rank < maxLen; rank++) {
    for (const set of sets) {
      const it = set[rank]
      if (!it) continue
      const key = String(it.url || '').trim().toLowerCase()
      if (!key || seen.has(key)) continue
      seen.add(key)
      merged.push(it)
    }
  }
  return diversifyItems(merged, 3, limit)
}

/**
 * بحث SearXNG متعدد النسخ بالتوازي: نسخ مختلفة تستعمل محركات داخلية مختلفة
 * (Bing/Google/DDG/Brave...) فتتنوع النطاقات من نفس الاستعلام — لا أول نسخة فقط.
 */
async function searxngSearch(q, lang = 'ar') {
  const query = stripDomainRestrictions(q)
  const bases = searxngBaseList()
  const attempt = async (list, timeoutMs = 7000) => {
    const settled = await Promise.allSettled(list.map((b) => trySearxngBase(b, query, lang, timeoutMs)))
    return settled.filter((s) => s.status === 'fulfilled' && s.value?.items?.length).map((s) => s.value)
  }
  let successes = await attempt(bases.slice(0, 4))
  let merged = interleaveSearxngSets(successes)
  if (merged.length >= 4) return { items: merged, instance: successes[0].instance, instances: successes.map((s) => s.instance) }
  if (bases.length > 4) {
    successes = [...successes, ...(await attempt(bases.slice(4)))]
    merged = interleaveSearxngSets(successes)
    if (merged.length) return { items: merged, instance: successes[0]?.instance || bases[0], instances: successes.map((s) => s.instance) }
  }
  // فشلت القائمة الثابتة: اكتشاف تلقائي من searx.space ثم المحاولة بالتوازي أيضًا
  const discovered = (await discoverSearxngInstances(8)).filter((b) => !bases.includes(b))
  if (discovered.length) {
    successes = [...successes, ...(await attempt(discovered, 6000))]
    merged = interleaveSearxngSets(successes)
  }
  if (!merged.length) throw new Error('SearXNG unavailable')
  return { items: merged, instance: successes[0]?.instance || bases[0], instances: successes.map((s) => s.instance) }
}

/* ───────────── Bing News RSS (بحث عام لكل النطاقات، بلا مفتاح) ───────────── */
// تحقق حي (2026-12-08): يرجع نتائج عربية حقيقية لكل موضوع عبر RSS،
// بخلاف Bing HTML الذي يعيد نتائج غير مرتبطة حسب المنطقة. الروابط من نوع
// apiclick.aspx?url= تُفك إلى الوجهة الحقيقية (Reuters/Al Arabiya/Youm7...).
function decodeXmlText(s) {
  // فك الكيانات أولًا ثم تجريد الوسوم: أوصاف RSS تحمل وسومًا مقنّعة (&lt;a href&gt;)
  // فالتجريد قبل الفك يعيد إحياءها كنص خام في المقتطفات.
  return String(s || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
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
    if (items.length >= 20) break
  }
  return items
}

/**
 * Bing Web RSS (نتائج ويب عامة لا أخبار فقط) — للاستعلامات اللاتينية الدلالية أساسًا
 * (المنطقة العربية تعيد قناة فارغة غالبًا فتُصفّر بهدوء). الروابط حقيقية مباشرة.
 */
async function bingWebSearch(q, lang = 'ar') {
  const query = stripDomainRestrictions(q)
  const latin = /[a-z]/i.test(query) && !/[\u0600-\u06FF]/.test(query)
  // بلا حجب حسب اللغة: العربية بمعاملات EG والإنجليزية بمعاملات US؛
  // الترتيب الدلالي في العميل يقدّم المطابق ويؤخّر الباقي بدل حذفه هنا.
  const setlang = latin || lang === 'en' ? 'en-US' : 'ar-EG'
  const cc = latin || lang === 'en' ? 'US' : 'EG'
  const url = `https://www.bing.com/search?q=${encodeURIComponent(query)}&format=rss&setlang=${setlang}&cc=${cc}`
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, Accept: 'application/rss+xml, application/xml, text/xml' },
    signal: AbortSignal.timeout(15000),
  })
  if (!res.ok) throw new Error(`BingWeb ${res.status}`)
  const xml = await res.text()
  const blocks = xml.match(/<item>[\s\S]*?<\/item>/gi) || []
  const items = []
  for (const b of blocks) {
    const title = decodeXmlText((/<title>([\s\S]*?)<\/title>/i.exec(b) || [])[1] || '')
    const linkRaw = decodeXmlText((/<link>([\s\S]*?)<\/link>/i.exec(b) || [])[1] || '')
    const desc = decodeXmlText((/<description>([\s\S]*?)<\/description>/i.exec(b) || [])[1] || '')
    if (!title || !linkRaw) continue
    const urlStr = unwrapBingLink(linkRaw)
    if (!/^https?:\/\//i.test(urlStr)) continue
    items.push({
      title: title.slice(0, 200),
      url: urlStr,
      snippet: desc.slice(0, 420),
      engine: 'bing-web',
      publishedDate: '',
    })
    if (items.length >= 20) break
  }
  // relevancy guard: Bing RSS بالعربية يعيد صفحات لا علاقة لها بالاستعلام
  // (محولات/خرائط) — يُبقى فقط ما يشارك الاستعلام كلمة جوهرية واحدة على الأقل.
  const qTokens = query.toLowerCase().split(/[^a-z0-9\u0600-\u06FF]+/i).filter((t) => t.length >= 3)
  if (!qTokens.length) return items
  return items.filter((it) => {
    const hay = `${it.title} ${it.snippet}`.toLowerCase()
    return qTokens.some((t) => hay.includes(t))
  })
}

/**
 * محركات بمفاتيح خادم اختيارية (تُضبط في بيئة Vercel): Brave Search API وGoogle
 * Custom Search. بلا مفتاح تعود فارغة فورًا — وتعمل تلقائيًا فور ضبطها،
 * فتمنح حوضًا بجودة Google/Brave دون أي قيد نطاقات داخلي.
 */
async function braveSearch(q, lang = 'ar') {
  const key = String(process.env.BRAVE_SEARCH_API_KEY || '').trim()
  if (!key) return []
  const query = stripDomainRestrictions(q)
  const country = lang === 'en' ? 'US' : 'EG'
  const slang = lang === 'en' ? 'en' : 'ar'
  const url = `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=20&country=${country}&search_lang=${slang}&safesearch=moderate`
  const res = await fetch(url, {
    headers: { 'X-Subscription-Token': key, Accept: 'application/json', 'Accept-Language': slang },
    signal: AbortSignal.timeout(15000),
  })
  if (!res.ok) throw new Error(`Brave ${res.status}`)
  const data = await res.json().catch(() => null)
  const results = Array.isArray(data?.web?.results) ? data.web.results : []
  return results
    .filter((r) => r?.url && /^https?:\/\//i.test(String(r.url)))
    .map((r) => ({
      title: decodeHtml(r.title || r.url).slice(0, 200),
      url: String(r.url),
      snippet: decodeHtml(r.description || '').slice(0, 420),
      engine: 'brave',
      publishedDate: r.age ? String(r.age) : '',
    }))
    .slice(0, 20)
}

async function googleCseSearch(q, lang = 'ar') {
  const key = String(process.env.GOOGLE_CSE_API_KEY || '').trim()
  const cx = String(process.env.GOOGLE_CSE_CX || '').trim()
  if (!key || !cx) return []
  const query = stripDomainRestrictions(q)
  const url = `https://www.googleapis.com/customsearch/v1?key=${encodeURIComponent(key)}&cx=${encodeURIComponent(cx)}&q=${encodeURIComponent(query)}&num=10&hl=${lang === 'en' ? 'en' : 'ar'}`
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, Accept: 'application/json' },
    signal: AbortSignal.timeout(15000),
  })
  if (!res.ok) throw new Error(`GoogleCSE ${res.status}`)
  const data = await res.json().catch(() => null)
  const items = Array.isArray(data?.items) ? data.items : []
  return items
    .filter((r) => r?.link && /^https?:\/\//i.test(String(r.link)))
    .map((r) => ({
      title: decodeHtml(r.title || r.link).slice(0, 200),
      url: String(r.link),
      snippet: decodeHtml(r.htmlSnippet || r.snippet || '').slice(0, 420),
      engine: 'google-cse',
      publishedDate: '',
    }))
    .slice(0, 10)
}

async function ddgSearch(q) {
  const url = `https://api.duckduckgo.com/?q=${encodeURIComponent(q)}&format=json&no_html=1`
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

/* ───────────── DuckDuckGo Lite (بحث ويب عام لكل النطاقات) ───────────── */
// Instant API تعيد ملخصًا واحدًا فقط وغالبًا فارغة للأسئلة العامة؛ Lite تعيد
// فهرس ويب حقيقيًا (مواقع رسمية وأخبار وصفحات منتجات). الروابط تُفك من
// uddg= إلى الوجهة الحقيقية حتى تظهر للمستخدم روابط المصادر نفسها لا إعادة توجيه.
function decodeDuckDuckGoUrl(href) {
  const s = String(href || '').replace(/&amp;/g, '&').trim()
  try {
    const u = new URL(s, 'https://lite.duckduckgo.com')
    const uddg = u.searchParams.get('uddg')
    if (uddg) {
      const decoded = decodeURIComponent(uddg)
      if (/^https?:\/\//i.test(decoded)) return decoded
    }
    if (/^https?:\/\//i.test(s)) return s
  } catch { /* keep original below */ }
  return s
}

async function ddgLiteSearch(q) {
  const query = stripDomainRestrictions(q)
  const headers = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36',
    Accept: 'text/html,application/xhtml+xml,*/*',
    'Accept-Language': 'ar,en-US;q=0.9',
  }
  const fetchPage = async (offset) => {
    const suffix = offset > 0 ? `&s=${offset}` : ''
    const url = `https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(query)}${suffix}`
    const res = await fetch(url, {
      headers,
      signal: AbortSignal.timeout(12000),
      redirect: 'follow',
    })
    const html = await res.text()
    if (res.status === 202 || /Unfortunately, bots use DuckDuckGo|complete the following challenge/i.test(html)) {
      throw new Error('DDG Lite challenge')
    }
    if (!res.ok) throw new Error(`DDG Lite ${res.status}`)
    return html
  }
  const items = []
  const seen = new Set()
  const parseHtml = (html) => {
    const anchorRe = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi
    let m
    // eslint-disable-next-line no-cond-assign
    while ((m = anchorRe.exec(html)) && items.length < 60) {
      if (!/result-link/i.test(m[0])) continue
      const title = decodeHtml(m[2]).slice(0, 200)
      const realUrl = decodeDuckDuckGoUrl(m[1])
      if (!title || !/^https?:\/\//i.test(realUrl)) continue
      let host = ''
      try { host = new URL(realUrl).hostname } catch { continue }
      if (!host || /(^|\.)duckduckgo\.com$/i.test(host)) continue
      const key = realUrl.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      const tail = html.slice(anchorRe.lastIndex, anchorRe.lastIndex + 700)
      const snippet = decodeHtml((/<td[^>]*class=["'][^"']*result-snippet[^"']*["'][^>]*>([\s\S]*?)<\/td>/i.exec(tail) || [])[1] || '').slice(0, 420)
      items.push({ title, url: realUrl, snippet, engine: 'duckduckgo-lite', publishedDate: '' })
    }
  }
  // صفحات lite متعددة بالتوازي (s=0,10,20) مع إزالة التكرار بينها
  const settled = await Promise.allSettled([0, 10, 20].map((o) => fetchPage(o)))
  let anyOk = false
  for (const s of settled) {
    if (s.status === 'fulfilled') { anyOk = true; parseHtml(s.value) }
  }
  if (!anyOk) throw new Error('DDG Lite unavailable')
  return items
}

/* ───────────── Marginalia (واجهة قديمة بخادم-رندر، فهرس ويب مستقل) ───────────── */
// الواجهة الجديدة JS-only؛ القديمة تعيد HTML كاملًا بلا كلمة سر. فهرسها إنجليزي
// أساسًا فيخدم الاستعلامات الدلالية الإنجليزية (Nablus population census...) ويوسّع الحوض.
async function marginaliaSearch(q) {
  const query = stripDomainRestrictions(q)
  const url = `https://old-search.marginalia.nu/search?query=${encodeURIComponent(query)}`
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, Accept: 'text/html,*/*' },
    signal: AbortSignal.timeout(15000),
    redirect: 'follow',
  })
  const html = await res.text()
  if (!res.ok) throw new Error(`Marginalia ${res.status}`)
  if (/No search results found|Showing 0 search results/i.test(html)) return []
  const byUrl = new Map()
  const anchorRe = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi
  let m
  // eslint-disable-next-line no-cond-assign
  while ((m = anchorRe.exec(html)) && byUrl.size < 25) {
    const href = m[1].replace(/&amp;/g, '&').trim()
    if (!/^https?:\/\//i.test(href)) continue
    let host = ''
    try { host = new URL(href).hostname } catch { continue }
    if (!host || /marginalia/i.test(host)) continue
    let title = decodeHtml(m[2]).slice(0, 200)
    const isUrlText = !title || /^https?:\/\//i.test(title)
    if (isUrlText) {
      let fallback = host
      try { fallback = decodeURIComponent(new URL(href).pathname.split('/').filter(Boolean).pop() || host).replace(/[_-]+/g, ' ').trim() || host } catch { /* keep host */ }
      title = fallback
    }
    const key = href.toLowerCase()
    const prev = byUrl.get(key)
    if (prev) {
      const prevIsUrl = /^https?:\/\//i.test(prev.title) || prev.title === prev.host
      if ((prevIsUrl && !isUrlText) || title.length > prev.title.length) prev.title = title.slice(0, 200)
      continue
    }
    const tail = html.slice(anchorRe.lastIndex, anchorRe.lastIndex + 900)
    const snippet = decodeHtml((/<p[^>]*>([\s\S]*?)<\/p>/i.exec(tail) || [])[1] || tail).slice(0, 420)
    byUrl.set(key, { title: title || host, url: href, host, snippet, engine: 'marginalia', publishedDate: '' })
  }
  return [...byUrl.values()]
}

const WIKI_STOPWORDS = new Set(['ما', 'هو', 'هي', 'هل', 'كيف', 'كم', 'متى', 'من', 'في', 'على', 'عن', 'إلى', 'الي', 'مع', 'بين', 'قارن', 'كان', 'يكون', 'what', 'is', 'the', 'how', 'when', 'who', 'where', 'many', 'much'])

function wikiTokens(s) {
  return String(s || '')
    .normalize('NFKC')
    .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
    .toLowerCase()
    .replace(/[?؟!.,:؛"«»()\[\]-]/g, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/^(وال|فال|بال|كال|ال)/, '') || w)
    .filter((w) => w.length >= 3 && !WIKI_STOPWORDS.has(w))
}

/* مطابقة عنوان ويكيبيديا بالمفهوم: مرادفات عربي/إنجليزي شائعة حتى يفي
   «Gaza» في العنوان سؤالَ «غزة» دون اشتراط الحروف نفسها. */
const WIKI_SYNONYMS = [
  ['ويندوز', 'windows'],
  ['سكان', 'population'],
  ['زلزال', 'earthquake'],
  ['غزه', 'gaza'],
  ['قدس', 'jerusalem'],
  ['نابلس', 'nablus'],
  ['تركيا', 'turkey', 'turkiye'],
  ['سوريا', 'syria'],
  ['وفيات', 'ضحايا', 'deaths', 'victims'],
  ['عاصمه', 'capital'],
  ['مصر', 'egypt'],
  ['القاهره', 'cairo'],
]
const WIKI_SYN_CANON = new Map()
WIKI_SYNONYMS.forEach((group, idx) => {
  for (const w of group) WIKI_SYN_CANON.set(w, String(idx))
})
function wikiCanon(w) {
  return WIKI_SYN_CANON.get(w) ?? w
}

function wikiTitleRelevant(title, query) {
  const tt = wikiTokens(title)
  const qt = wikiTokens(query)
  if (!tt.length || !qt.length) return false
  return tt.some((t) => qt.some((x) => wikiCanon(x) === wikiCanon(t) || x === t || x.includes(t) || t.includes(x)))
}

async function wikiSearchOnce(term, host, api) {
  const searchUrl = `${api}?action=query&list=search&srsearch=${encodeURIComponent(term)}&srlimit=50&srprop=snippet&format=json&origin=*`
  const res = await fetch(searchUrl, { headers: { 'User-Agent': UA, 'Api-User-Agent': UA }, signal: AbortSignal.timeout(12000) })
  if (!res.ok) throw new Error(`Wiki ${res.status}`)
  const data = await res.json()
  const hits = (data?.query?.search || []).filter((s) => s.title)
  if (!hits.length) return []
  const snippetByTitle = new Map(hits.map((s) => [String(s.title), decodeHtml(s.snippet || '').slice(0, 600)]))
  const titles = hits.map((s) => s.title).slice(0, 10)
  const wikiPageUrl = (title) => `https://${host}/wiki/${encodeURIComponent(String(title).replace(/ /g, '_'))}`
  const bodyUrl = `${api}?action=query&prop=extracts&exintro=1&explaintext=1&exlimit=10&titles=${encodeURIComponent(titles.join('|'))}&format=json&origin=*`
  const res2 = await fetch(bodyUrl, { headers: { 'User-Agent': UA, 'Api-User-Agent': UA }, signal: AbortSignal.timeout(12000) })
  if (!res2.ok) throw new Error(`Wiki body ${res2.status}`)
  const body = await res2.json()
  const pages = Object.values(body?.query?.pages || {})
  const withExtracts = pages.filter((p) => p.extract).map((p) => ({
    title: p.title,
    url: wikiPageUrl(p.title),
    extract: String(p.extract).replace(/\s+/g, ' ').trim().slice(0, 1200),
  }))
  const haveExtract = new Set(withExtracts.map((p) => String(p.title).toLowerCase()))
  // بقية نتائج البحث (حتى 50) بمقتطفاتها كما هي — بلا إسقاط، الترتيب في العميل
  const snippetOnly = hits
    .map((s) => s.title)
    .filter((t) => !haveExtract.has(String(t).toLowerCase()))
    .map((t) => ({ title: t, url: wikiPageUrl(t), extract: snippetByTitle.get(String(t)) || '' }))
  return [...withExtracts, ...snippetOnly]
}

/**
 * ويكيبيديا خادميًا بلا إسقاط: نبحث بالعبارة الكاملة ثم بالكلمات الجوهرية،
 * وتعود كل النتائج (حتى 50) مع تقديم ما يطابق عنوانه السؤال أولًا في الترتيب
 * — لا حذف من الخادم، والترتيب الدلالي الكامل في العميل.
 */
async function wikiSearch(q, lang) {
  const clean = stripDomainRestrictions(q)
  const host = lang === 'en' ? 'en.wikipedia.org' : 'ar.wikipedia.org'
  const api = `https://${host}/w/api.php`
  const keywordTerm = [...new Set(wikiTokens(clean))].join(' ')
  const terms = [...new Set([clean, keywordTerm].filter(Boolean))]
  const pages = []
  const seenTitles = new Set()
  let lastError = null
  for (const term of terms) {
    try {
      // eslint-disable-next-line no-await-in-loop
      const found = await wikiSearchOnce(term, host, api)
      for (const p of found) {
        const key = String(p.title || '').toLowerCase()
        if (!key || seenTitles.has(key)) continue
        seenTitles.add(key)
        pages.push(p)
      }
      if (pages.length >= 25) break
    } catch (e) { lastError = e }
  }
  if (!pages.length && lastError && terms.length === 1) throw lastError
  const relevantFirst = [
    ...pages.filter((p) => wikiTitleRelevant(p.title, clean)),
    ...pages.filter((p) => !wikiTitleRelevant(p.title, clean)),
  ]
  return relevantFirst.slice(0, 50)
}

/**
 * أخبار Google RSS خادميًا (نفس مصدر /api/news): تعمل من مراكز البيانات لكل
 * الاستعلامات وتوسّع الحوض بمقالات حقيقية من ناشرين متنوعين حتى للأسئلة الخالدة.
 * الروابط روابط Google News التي تحيل للناشر الأصلي كما أرجعها المحرك.
 */
async function googleNewsSearch(q, lang = 'ar') {
  const query = stripDomainRestrictions(q)
  // لغة الاستعلام نفسها تحسم locale: استعلام لاتيني بـ hl=ar يعيد صفر نتائج
  // (مُتحقق حيًّا) — النماذج المحلية تبحث بالإنجليزية غالبًا.
  const latinCount = (query.match(/[a-zA-Z]/g) || []).length
  const arabicCount = (query.match(/[\u0600-\u06FF]/g) || []).length
  const useEn = lang === 'en' || (latinCount > arabicCount && arabicCount < 3)
  const hl = useEn ? 'en-US' : 'ar'
  const gl = useEn ? 'US' : 'EG'
  const ceid = useEn ? 'US:en' : 'EG:ar'
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=${hl}&gl=${gl}&ceid=${ceid}`
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, Accept: 'application/rss+xml, application/xml, text/xml' },
    signal: AbortSignal.timeout(15000),
    redirect: 'follow',
  })
  if (!res.ok) throw new Error(`GoogleNews ${res.status}`)
  const xml = await res.text()
  const blocks = xml.match(/<item>[\s\S]*?<\/item>/gi) || []
  const items = []
  for (const b of blocks) {
    const title = decodeXmlText((/<title>([\s\S]*?)<\/title>/i.exec(b) || [])[1] || '')
    const link = decodeXmlText((/<link>([\s\S]*?)<\/link>/i.exec(b) || [])[1] || '')
    if (!title || !link || /اخبار جوجل|google news/i.test(title)) continue
    const desc = decodeXmlText((/<description>([\s\S]*?)<\/description>/i.exec(b) || [])[1] || '')
    const pub = decodeXmlText((/<pubDate>([\s\S]*?)<\/pubDate>/i.exec(b) || [])[1] || '')
    const source = decodeXmlText((/<source[^>]*>([\s\S]*?)<\/source>/i.exec(b) || [])[1] || '')
    if (!/^https?:\/\//i.test(link)) continue
    items.push({
      title: title.slice(0, 220),
      url: link,
      host: source || 'news.google.com',
      snippet: (source ? `${source} — ` : '') + desc.slice(0, 420),
      engine: source || 'google-news',
      publishedDate: pub,
    })
    if (items.length >= 50) break
  }
  return items
}

/** GDELT Doc API — أخبار عالمية لكل النطاقات (rate limit صارم: طلب واحد/٥ ثوانٍ). */
let gdeltLastAt = 0
async function gdeltSearch(q) {
  const wait = Math.max(0, 5200 - (Date.now() - gdeltLastAt))
  if (wait > 0) await new Promise((r) => setTimeout(r, wait))
  gdeltLastAt = Date.now()
  // سنة صريحة في السؤال → نطاق تلك السنة كاملًا (timespan=3months كان يحجب أحداثًا قديمة)
  const yearM = String(q).match(/\b(19|20)\d{2}\b/)
  const range = yearM ? `&startdatetime=${yearM[0]}0101000000&enddatetime=${yearM[0]}1231235959` : '&timespan=3months'
  const url = `https://api.gdeltproject.org/api/v2/doc/doc?query=${encodeURIComponent(stripDomainRestrictions(q))}&mode=artlist&maxrecords=100&format=json${range}&sort=datedesc`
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
    .slice(0, 100)
}

/**
 * بحث موحّد لكل النطاقات: يجمع SearXNG (عدة نسخ) + DuckDuckGo Lite + Bing News RSS
 * + GDELT + Wikipedia + DDG Instant بالتوازي في الخادم، يزيل التكرار بالرابط،
 * ويدمج بالتناوب حسب الرتبة مع جزاء سيطرة النطاق الواحد (لا تهيمن ويكيبيديا وحدها).
 * هذا هو المسار الأساسي للعميل. الفشل الجزئي مقبول: أي منصة فاشلة تُصفّر بلا إسقاط الباقي.
 */
async function unifiedSearch(q, lang = 'ar') {
  const query = stripDomainRestrictions(q)
  const jobs = [
    // جوجل أولًا دائمًا: CSE الرسمي (إن ضُبط مفتاحه) ثم أخبار جوجل، والباقي احتياطي
    googleCseSearch(query, lang).then((items) => ({ items, via: 'googlecse' })).catch(() => ({ items: [], via: 'googlecse' })),
    googleNewsSearch(query, lang).then((items) => ({ items, via: 'googlenews' })).catch(() => ({ items: [], via: 'googlenews' })),
    searxngSearch(query, lang).then((r) => ({ items: r.items, via: 'searxng' })).catch(() => ({ items: [], via: 'searxng' })),
    ddgLiteSearch(query).then((items) => ({ items, via: 'ddglite' })).catch(() => ({ items: [], via: 'ddglite' })),
    marginaliaSearch(query).then((items) => ({ items, via: 'marginalia' })).catch(() => ({ items: [], via: 'marginalia' })),
    bingNewsSearch(query, lang).then((items) => ({ items, via: 'bingnews' })).catch(() => ({ items: [], via: 'bingnews' })),
    bingWebSearch(query, lang).then((items) => ({ items, via: 'bingweb' })).catch(() => ({ items: [], via: 'bingweb' })),
    braveSearch(query, lang).then((items) => ({ items, via: 'brave' })).catch(() => ({ items: [], via: 'brave' })),
    gdeltSearch(query).then((items) => ({ items, via: 'gdelt' })).catch(() => ({ items: [], via: 'gdelt' })),
    wikiSearch(query, lang).then((pages) => ({
      items: pages.map((p) => ({ title: p.title, url: p.url, snippet: String(p.extract || '').slice(0, 420), engine: 'wikipedia', publishedDate: '' })),
      via: 'wiki',
    })).catch(() => ({ items: [], via: 'wiki' })),
    ddgSearch(query).then((items) => ({ items, via: 'ddg' })).catch(() => ({ items: [], via: 'ddg' })),
  ]
  const settledRaw = await Promise.all(jobs)
  // أخبار جوجل ثانيًا فقط عند القصد الإخباري؛ في الأسئلة الخالدة (إحصاء/تعريف)
  // تتأخر بعد ويكيبيديا حتى لا تتصدر أخبار الحوادث الجارية نتائجَ مطابقة مباشرة.
  const newsy = /أخبار|اخبار|عاجل|اليوم|آخر|اخر|أحدث|احدث|latest|breaking|news/i.test(query)
  let settled = settledRaw
  if (!newsy) {
    const gnIdx = settledRaw.findIndex((j) => j.via === 'googlenews')
    if (gnIdx >= 0) {
      settled = [...settledRaw]
      const [gn] = settled.splice(gnIdx, 1)
      const wi = settled.findIndex((j) => j.via === 'wiki')
      settled.splice(wi >= 0 ? wi + 1 : settled.length, 0, gn)
    }
  }
  // دمج بالتناوب حسب الرتبة داخل كل محرك: أول نتيجة من كل محرك، ثم الثانية...
  // (كان كل محرك يفرش نتائجه العشر أولًا فيقصي الباقين من سقف 14)
  const seen = new Set()
  const merged = []
  const maxLen = Math.max(0, ...settled.map((j) => (j.items || []).length))
  for (let rank = 0; rank < maxLen; rank++) {
    for (const job of settled) {
      const it = (job.items || [])[rank]
      if (!it) continue
      const url = String(it.url || '').trim()
      if (!/^https?:\/\//i.test(url)) continue
      const key = url.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      // روابط أخبار Google كلها news.google.com ظاهريًا: المضيف المعروض هو الناشر نفسه
      const publisherHost = job.via === 'googlenews' && it.engine && it.engine !== 'google-news' ? String(it.engine) : ''
      merged.push({ ...it, url, host: publisherHost || hostOf(url), via: job.via })
    }
  }
  // تنويع قسري: أول نتيجتين لكل مضيف أولًا، ثم الباقي — لا تهيمن ويكيبيديا وحدها.
  // الحوض واسع بلا سقف عملي ضيق (حتى 200 من الخادم وحده) ليختار النموذج منه أفضل 5 لاحقًا في العميل.
  return diversifyItems(merged, 2, 200)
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
    const q = stripDomainRestrictions(url.searchParams.get('q') || '')
    const engine = (url.searchParams.get('engine') || 'ddg').toLowerCase()
    if (q.length < 2 || q.length > 1000) {
      return res.status(400).json(engine === 'wiki' ? { pages: [] } : { items: [] })
    }
    if (engine === 'wiki') {
      const lang = url.searchParams.get('lang') === 'en' ? 'en' : 'ar'
      const pages = await wikiSearch(q, lang)
      res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=60')
      return res.status(200).json({ pages })
    }
    if (engine === 'searxng') {
      const lang = url.searchParams.get('lang') === 'en' ? 'en' : 'ar'
      // الأساسي: SearXNG متعدد النسخ؛ إن فشل كليًا (حظر/429) نرجع لبحث ويب عام
      // (DuckDuckGo Lite ثم Bing News) حتى لا يتعطل السؤال ولا تنحصر النتائج.
      try {
        const { items, instance, instances } = await searxngSearch(q, lang)
        res.setHeader('Cache-Control', 'public, max-age=15, s-maxage=15')
        return res.status(200).json({ items, engine: 'searxng', instance, instances: instances || [instance] })
      } catch {
        try {
          const lite = await ddgLiteSearch(q)
          if (lite.length) {
            res.setHeader('Cache-Control', 'public, max-age=15, s-maxage=15')
            return res.status(200).json({ items: lite, engine: 'ddglite' })
          }
        } catch { /* جرّب Bing News أدناه */ }
        const items = await bingNewsSearch(q, lang)
        res.setHeader('Cache-Control', 'public, max-age=15, s-maxage=15')
        return res.status(200).json({ items, engine: 'bingnews' })
      }
    }
    if (engine === 'ddglite') {
      const items = await ddgLiteSearch(q)
      res.setHeader('Cache-Control', 'public, max-age=15, s-maxage=15')
      return res.status(200).json({ items, engine: 'ddglite' })
    }
    if (engine === 'marginalia') {
      const items = await marginaliaSearch(q)
      res.setHeader('Cache-Control', 'public, max-age=15, s-maxage=15')
      return res.status(200).json({ items, engine: 'marginalia' })
    }
    if (engine === 'bingweb') {
      const lang = url.searchParams.get('lang') === 'en' ? 'en' : 'ar'
      const items = await bingWebSearch(q, lang)
      res.setHeader('Cache-Control', 'public, max-age=15, s-maxage=15')
      return res.status(200).json({ items, engine: 'bingweb' })
    }
    if (engine === 'brave') {
      const lang = url.searchParams.get('lang') === 'en' ? 'en' : 'ar'
      const items = await braveSearch(q, lang)
      res.setHeader('Cache-Control', 'public, max-age=15, s-maxage=15')
      return res.status(200).json({ items, engine: 'brave' })
    }
    if (engine === 'googlecse') {
      const lang = url.searchParams.get('lang') === 'en' ? 'en' : 'ar'
      const items = await googleCseSearch(q, lang)
      res.setHeader('Cache-Control', 'public, max-age=15, s-maxage=15')
      return res.status(200).json({ items, engine: 'googlecse' })
    }
    if (engine === 'googlenews') {
      const lang = url.searchParams.get('lang') === 'en' ? 'en' : 'ar'
      const items = await googleNewsSearch(q, lang)
      res.setHeader('Cache-Control', 'public, max-age=15, s-maxage=15')
      return res.status(200).json({ items, engine: 'googlenews' })
    }
    if (engine === 'bingnews') {
      const lang = url.searchParams.get('lang') === 'en' ? 'en' : 'ar'
      const items = await bingNewsSearch(q, lang)
      res.setHeader('Cache-Control', 'public, max-age=15, s-maxage=15')
      return res.status(200).json({ items, engine: 'bingnews' })
    }
    if (engine === 'all') {
      const lang = url.searchParams.get('lang') === 'en' ? 'en' : 'ar'
      const items = await unifiedSearch(q, lang)
      res.setHeader('Cache-Control', 'public, max-age=15, s-maxage=15')
      return res.status(200).json({ items, engine: 'all' })
    }
    const items = await ddgSearch(q)
    res.setHeader('Cache-Control', 'public, max-age=15, s-maxage=15')
    return res.status(200).json({ items })
  } catch {
    return res.status(502).json({ error: { code: 'SEARCH_UPSTREAM_ERROR', message: 'تعذّر جلب نتائج البحث حاليًا.' }, items: [], pages: [] })
  }
}
