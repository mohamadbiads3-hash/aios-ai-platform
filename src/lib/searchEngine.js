/**
 * محرك بحث عميق ذاتي — يخطّط، يبحث في منصات متعددة، يتحقق من الصلة، ويعيد المحاولة.
 *
 * المنصات/المصادر (كلها بلا مفاتيح):
 *   • ويكيبيديا العربية والإنجليزية (بحث + ملخصات مصنّفة الصلة)
 *   • بحث أخبار Google عبر خادم التطبيق (/api/news) ثم مباشرة
 *   • DuckDuckGo Instant API (من المتصفح) + عبر خادم التطبيق (/api/search)
 *   • Open Library للكتب، وWikidata/المواقع الرسمية عند الحاجة
 *   • قراءة صفحات مختارة فعليًا عبر Jina Reader ثم وكيل الخادم (/api/fetch)
 *
 * الفكرة: السؤال يُفكَّك إلى أجزاء (مدن/كيانات/أحداث)، لكل جزء استعلامات بصياغات
 * متعددة (عربي/إنجليزي/أرقام/سنة)، تُجمع النتائج من كل المنصات، تُقيَّم بدرجة
 * تغطية (كم جزءًا من السؤال يغطيه المصدر فعلًا)، وتُعاد الصياغة عند ضعف الصلة.
 * الناتج حزمة مصادر مصنّفة مع خريطة تغطية تُحقن في سياق النموذج، فلا يمتنع
 * النموذج عن الإجابة لأنه وجد معلومة واحدة فقط.
 *
 * الحدود الصادقة: منصات تتطلب مفاتيح (Bing/Google Custom Search) أو تمنع الوصول
 * الآلي (Facebook/X/Instagram) لا تُقرأ؛ تُستخدم بدائلها العامة فقط. لا صفحة
 * محمية بكلمة مرور ولا بيانات خاصة تُجلب أبدًا — الروابط العامة فقط.
 */
import {
  normAr, cleanQuery, keywordTokens, keywordQuery, wantsTimeInfo, wantsCurrencyInfo,
  wantsNewsInfo, timeLookup, currencyLookup, weatherLookup, newsLookup, wikiLookup,
  fetchUrlText, ddgLookup,
} from '../weblive.js'
import { http } from './http.js'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const DEEP_SLEEP_MS = 250

/* ───────────── تخطيط الاستعلامات ───────────── */

/** كلمات دالة على «الأحدث/الأخير» — ترفع وزن الأخبار والتواريخ الحديثة. */
const FRESH_WORDS = /(اخير|اخر|احدث|اليوم|حاليا|الان|جديد|حديث|current|latest|recent|today)/

/** كلمات دالة على مقارنة/تعدد كيانات. */
const COMPARE_RE = /(قارن|مقارنه|بين|فرق|versus|vs\.?|compare)/

/** كلمات دالة على أرقام/سنوات مطلوبة صراحة في السؤال. */
const NUMERIC_RE = /(عدد|كم|سكان|سعر|وفيات|مصابين|اصابات|نتيجه|اهداف|تاريخ|متى|سنه|عام|year|population|price|score|death)/

/** كلمات دالة على سؤال رياضي/نتيجة مباراة. */
const SPORTS_RE = /(مباراه|مباره|ماتش|نتيجه|فاز|خسر|تعادل|اهداف|دوري|كاس|بطوله|منتخب)/

/** كلمات دالة على منتجات/إصدارات تقنية. */
const TECH_RE = /(ويندوز|اندرويد|ايفون|سامسونج|اصدار|نسخه|تحديث|نظام تشغيل|هاتف|windows|android|iphone|ios|release|version)/

/** كلمات دالة على كتب/مؤلفين. */
const BOOK_RE = /(روايه|كتاب|مؤلف|author|book|novel)/

/** كلمات دالة على زلازل/كوارث/أحداث تاريخية بأعداد. */
const EVENT_RE = /(زلزال|اعصار|فيضان|حريق|تفجير|earthquake|hurricane|flood)/

/** يفكّك السؤال إلى أجزاء قابلة للبحث المنفصل (مدن/كيانات/أحداث). */
export function planSubQueries(query) {
  const q = String(query || '').trim()
  if (!q) return []
  const clean = cleanQuery(q) || q
  const parts = new Set()
  const add = (t) => {
    const s = String(t || '').trim().replace(/[?؟.,:؛"«»()]+/g, ' ').replace(/\s+/g, ' ').trim()
    if (s.length >= 3) parts.add(s)
  }
  add(clean)
  // 1) فواصل صريحة: «،» و«؛» و«و» بين أسماء
  for (const seg of clean.split(/،|؛|;/)) add(seg)
  // 2) صيغ المقارنة: «بين X وY وZ» — تُفكَّك إلى كيان مستقل لكل مدينة/اسم.
  // «و» العربية تلتصق بالاسم التالي («وغزة»، «ونابلس») فلا يكفي التقسيم على « و » المنفصلة؛
  // نفكّك بالكلمات: كل كلمة تبدأ بـ«و» (وليست كلمة مفتاحية مثل «وفيات») تبدأ كيانًا جديدًا.
  const rawNorm = normAr(q).replace(/^(ابحث\s*(في الويب|لي|عن)?\s*)+/, '').replace(/\s+/g, ' ').trim()
  const cmp = `بين ${rawNorm}`.match(/(?:بين|قارن بين)\s+(.+)/) || clean.match(/(?:بين|قارن بين)\s+(.+)/)
  if (cmp) {
    const tail = cmp[1]
      .replace(/\s+مع\s+(ذكر|بيان|توضيح).*$/, '')
      .replace(/\s+لكل\s+(مدينه|مدينة).*$/, '')
      .trim()
    const CONJ_EXCEPT = new Set(['وفيات', 'ومتابعه', 'ومتابعة', 'ومتي', 'وما', 'وقع', 'وقعت', 'وسوريا'])
    const entities = []
    let cur = []
    for (const tok of tail.split(/\s+/).filter(Boolean)) {
      const attached = /^و[\u0600-\u06FF]{2,}$/.test(tok) && !CONJ_EXCEPT.has(tok)
      if (tok === 'و' || attached) {
        if (cur.length) entities.push(cur.join(' '))
        cur = tok === 'و' ? [] : [tok.slice(1)]
      } else {
        cur.push(tok)
      }
    }
    if (cur.length) entities.push(cur.join(' '))
    const cleanEntities = entities.map((e) => e.trim()).filter((e) => e.length >= 3)
    for (const e of cleanEntities) add(e)
    // بادئة مشتركة («عدد سكان») تُعاد إضافتها لكل كيان لاحق: «عدد سكان غزة»
    const headM = cleanEntities[0]?.match(/^(عدد سكان|سكان)\s+(.+)/)
    if (headM) {
      add(headM[2])
      for (const e of cleanEntities.slice(1)) add(`${headM[1]} ${e}`)
    }
  }
  // 3) «و» بين أسماء علم في سياق سكان/عدد/مقارنة — يُفكَّك السؤال الأصلي كاملًا أيضًا
  if (COMPARE_RE.test(normAr(clean)) || /(سكان|عدد)/.test(normAr(clean))) {
    const rawParts = rawNorm.split(/\s+و\s+/)
    if (rawParts.length > 1) {
      for (const seg of rawParts) add(seg)
      const headSeg = rawParts[0].replace(/^(قارن بين|بين|عدد سكان|سكان)\s*/, '').trim()
      const headTok = headSeg.split(/\s+/).filter((w) => w.length >= 3).slice(0, 2).join(' ')
      if (headTok.length >= 3) for (const seg of rawParts.slice(1)) add(`${headTok} ${seg.trim()}`.trim())
    }
    const segs = clean.split(/\s+و\s+/)
    if (segs.length > 1) {
      for (const seg of segs) add(seg)
      const head = segs[0].replace(/(عدد سكان|سكان|مقارنه|قارن بين|بين)\s*/g, '').trim()
      if (head.length >= 3) for (const seg of segs.slice(1)) add(`${head} ${seg}`.trim())
    }
  }
  // 4) اقتباسات «...» ككيانات مستقلة
  for (const m of q.matchAll(/«([^»]{3,80})»|"([^"]{3,80})"/g)) add(m[1] || m[2])
  // 5) اسم حدث مركّب: «زلزال تركيا وسوريا» داخل السؤال
  const ev = clean.match(/زلزال\s+[\u0600-\u06FFa-z\s]{3,60}/)
  if (ev) add(ev[0].trim())
  // 6) منتج/إصدار: «ويندوز» + «احدث اصدار»
  const tech = clean.match(/(ويندوز|اندرويد|ايفون|ios|windows|android|iphone)\b[^?؟]*/i)
  if (tech) add(tech[0].trim())
  return [...parts].slice(0, 4)
}

/** صياغات بحث بديلة لجزء واحد: أصلية، كلمات مفتاحية، رقم/سنة، إنجليزية تقريبية. */
export function queryVariants(part) {
  const p = String(part || '').trim()
  const out = []
  const push = (s) => { if (s && !out.includes(s)) out.push(s) }
  push(p)
  const kw = keywordQuery(p)
  if (kw && kw !== p) push(kw)
  // سنة مذكورة في السؤال → variant بالسنة
  const year = p.match(/\b(19|20)\d{2}\b/)
  if (year && !kw.includes(year[0])) push(`${kw} ${year[0]}`.trim())
  // عدد محدد مطلوب → variant بأرقام
  if (/عدد|كم|سكان/.test(normAr(p))) push(`${kw} عدد السكان`.trim())
  // نتيجة مباراة → variant رياضية
  if (SPORTS_RE.test(normAr(p))) {
    push(`${kw} النتيجة النهائية`.trim())
    push(`${kw} آخر مباراة`.trim())
  }
  // كتاب/مؤلف → variant بالعنوان
  if (BOOK_RE.test(normAr(p))) push(`${kw} مؤلف`.trim())
  // حدث كارثة → variant بأعداد الضحايا
  if (EVENT_RE.test(normAr(p))) {
    push(`${kw} عدد الوفيات والمصابين`.trim())
    push(`${kw} تاريخ الحدث`.trim())
  }
  // إصدار تقني → variant بتاريخ الإصدار
  if (TECH_RE.test(normAr(p))) push(`${kw} تاريخ الإصدار`.trim())
  return out.slice(0, 3)
}

/** تصنيف نية السؤال لتوجيه المنصات. */
export function classifyIntent(query) {
  const n = normAr(query)
  const intents = []
  if (wantsTimeInfo(query)) intents.push('time')
  if (wantsCurrencyInfo(query)) intents.push('currency')
  if (/(طقس|الجو|حرار|مطر|رياح|weather|forecast)/.test(n)) intents.push('weather')
  if (wantsNewsInfo(query) || /(اخبار|خبر|احدث|اخر)/.test(n)) intents.push('news')
  if (SPORTS_RE.test(n)) intents.push('sports')
  if (TECH_RE.test(n)) intents.push('tech')
  if (BOOK_RE.test(n)) intents.push('book')
  if (EVENT_RE.test(n)) intents.push('event')
  if (NUMERIC_RE.test(n)) intents.push('stats')
  if (COMPARE_RE.test(n)) intents.push('compare')
  if (FRESH_WORDS.test(n)) intents.push('fresh')
  if (!intents.length) intents.push('general')
  return intents
}

/* ───────────── تقييم الصلة والتغطية ───────────── */

function tokensOf(text) {
  return keywordTokens(text).map((w) => w.replace(/^(وال|فال|بال|كال|ال)/, '')).filter((w) => w.length >= 3)
}

/** هل يحتوي النص على رقم/سنة (مفيد للأسئلة الرقمية)؟ */
function hasNumber(text) {
  return /\d{3,}|\b\d{4}\b|\d+[.,]\d+/.test(String(text || ''))
}

/** درجة تغطية مصدر واحد: نسبة كلمات السؤال الموجودة فعليًا في عنوانه ونصّه. */
export function coverageScore(text, queryTokens) {
  const nt = normAr(text)
  if (!nt || !queryTokens?.length) return 0
  const ntStripped = nt.replace(/(^|\s)(وال|فال|بال|كال)/g, '$1')
  let hit = 0
  for (const t of queryTokens) {
    if (nt.includes(t) || ntStripped.includes(t)) hit += 1
  }
  return hit / queryTokens.length
}

/** درجة مصدر مرجّحة بالنوع والحداثة والسنة. */
function sourceWeight(source, queryTokens, intents) {
  let w = coverageScore(`${source.title || ''} ${source.notes || ''}`, queryTokens)
  // عنوان مطابق تمامًا لاسم الكيان («زلزال قهرمان مرعش 2023») يتفوّق على مقال عام («زلزال»)
  const titleTokens = tokensOf(source.title || '')
  const titleHit = queryTokens?.filter((t) => titleTokens.includes(t)).length || 0
  if (titleHit >= Math.max(2, Math.ceil((queryTokens?.length || 0) * 0.5))) w += 0.25
  else if (titleHit >= 2) w += 0.12
  const txt = normAr(`${source.title || ''} ${source.notes || ''}`)
  // مكافأة السنة الحديثة للأسئلة «الأخيرة»
  if (intents.includes('fresh') || intents.includes('sports') || intents.includes('news')) {
    if (/\b(202[4-9]|2026)\b/.test(txt)) w += 0.15
    if (/\b(19[0-4]\d)\b/.test(txt) && intents.includes('fresh')) w -= 0.1
  }
  // مكافأة الأرقام للأسئلة الرقمية
  if ((intents.includes('stats') || intents.includes('event')) && hasNumber(source.notes)) w += 0.1
  // مكافأة المواقع الرسمية/الموسوعات المعروفة قليلًا
  const official = /(^|\.)gov\.|\.gov\b|wikipedia\.org|britannica|un\.org|who\.int|worldbank\.org|pcbs\.gov/i.test(source.host || '')
  if (official) w += 0.05
  return Math.max(0, Math.min(1, w))
}

/** يدمج نتائج متعددة ويزيل التكرار حسب الرابط/العنوان، ويرتّب بالصلة. */
export function mergeSources(results, queryTokens, intents, limit = 8) {
  const seen = new Set()
  const merged = []
  for (const r of results || []) {
    if (!r) continue
    const key = String(r.url || r.title || '').trim().toLowerCase()
    if (!key || seen.has(key)) continue
    seen.add(key)
    merged.push({ ...r, score: sourceWeight(r, queryTokens, intents) })
  }
  merged.sort((a, b) => b.score - a.score)
  return merged.slice(0, limit)
}

/**
 * ضمان تغطية كل جزء: يحتفظ بأفضل مصدر لكل جزء من السؤال (مدينة/كيان) حتى لا
 * تطغى مقالات الجزء الأول على الباقي. مثلًا «عدد سكان القدس / غزة / نابلس»
 * يبقى أفضل مصدر لغزة ونابلس ضمن النتيجة النهائية ولو كانا أضعف صلة عامة.
 */
export function ensurePartCoverage(merged, partTokenLists, limit = 8) {
  if (!Array.isArray(merged) || !merged.length) return merged || []
  const byScore = [...merged].sort((a, b) => (b.score || 0) - (a.score || 0))
  const picked = []
  const seenUrls = new Set()
  const push = (m) => {
    if (!m) return false
    const key = String(m.url || m.title || '').toLowerCase()
    if (seenUrls.has(key)) return false
    seenUrls.add(key)
    picked.push(m)
    return true
  }
  for (const pt of partTokenLists || []) {
    if (!pt?.length) continue
    // أفضل مصدر يغطي هذا الجزء تحديدًا (عنوانه أو نصّه يحوي كلمات الجزء)
    let best = null
    let bestScore = -1
    for (const m of byScore) {
      const s = coverageScore(`${m.title || ''} ${m.notes || ''}`, pt)
      const total = s + (m.score || 0) * 0.3
      if (total > bestScore) { bestScore = total; best = m }
    }
    if (best && bestScore >= 0.35) push(best)
  }
  for (const m of byScore) {
    if (picked.length >= limit) break
    push(m)
  }
  picked.sort((a, b) => (b.score || 0) - (a.score || 0))
  return picked.slice(0, limit)
}

/* ───────────── منصات البحث ───────────── */

function apiBase() {
  return globalThis.__AIOS_API_BASE__ ?? (typeof location !== 'undefined' ? location.origin : 'http://127.0.0.1:8787')
}

/* ───────────── SearXNG (الأساسي): عبر الخادم ثم مباشرة من المتصفح ───────────── */
const SEARXNG_PUBLIC = [
  // تحقق حي (2026-12-08): lumy.live وdresden.network تعيدان format=json فعليًا
  'https://search.lumy.live', 'https://searx.dresden.network',
  'https://searx.be', 'https://baresearch.org', 'https://search.mdosch.de',
  'https://priv.au', 'https://opnxng.com',
]

/** بحث Bing News العام عبر الخادم — نتائج عربية حقيقية لكل النطاقات، بلا مفتاح. */
async function bingNewsViaServer(q, { signal } = {}) {
  const term = String(q || '').trim()
  if (!term) return null
  try {
    const data = await http.getJSON(`${apiBase()}/api/search?q=${encodeURIComponent(term)}&engine=bingnews&lang=ar`, { signal, timeoutMs: 15000 })
    const items = Array.isArray(data?.items) ? data.items : []
    if (!items.length) return null
    const lines = items.map((it) => `- ${it.title}${it.snippet ? ` — ${it.snippet}` : ''}${it.publishedDate ? ` (${it.publishedDate})` : ''} (${it.url})`)
    return {
      kind: 'bingnews',
      title: `نتائج Bing News — ${term}`.slice(0, 120),
      notes: lines.join('\n'),
      sources: items.map((it) => {
        let host = 'bing.com'
        try { host = new URL(it.url).hostname } catch { /* keep */ }
        return { title: it.title, url: it.url, host }
      }),
    }
  } catch { return null }
}

async function searxngViaServer(q, { signal } = {}) {
  const term = String(q || '').trim()
  if (!term) return null
  try {
    const data = await http.getJSON(`${apiBase()}/api/search?q=${encodeURIComponent(term)}&engine=searxng&lang=ar`, { signal, timeoutMs: 15000 })
    const items = Array.isArray(data?.items) ? data.items : []
    if (!items.length) return null
    const lines = items.map((it) => `- ${it.title}${it.snippet ? ` — ${it.snippet}` : ''}${it.engine ? ` [${it.engine}]` : ''} (${it.url})`)
    return {
      kind: 'searxng',
      title: `نتائج SearXNG — ${term}`.slice(0, 120),
      notes: lines.join('\n'),
      sources: items.map((it) => {
        let host = 'searxng'
        try { host = new URL(it.url).hostname } catch { /* keep */ }
        return { title: it.title, url: it.url, host }
      }),
    }
  } catch { return null }
}

async function searxngDirect(q, { signal } = {}) {
  const term = String(q || '').trim()
  if (!term) return null
  for (const base of SEARXNG_PUBLIC) {
    if (signal?.aborted) return null
    try {
      const url = `${base}/search?q=${encodeURIComponent(term)}&format=json&language=ar&categories=general,news`
      // eslint-disable-next-line no-await-in-loop
      const res = await http.fetch(url, { signal, timeoutMs: 12000, headers: { Accept: 'application/json' } })
      if (!/json/i.test(res.contentType || '')) continue
      const data = JSON.parse(res.body)
      const results = Array.isArray(data?.results) ? data.results : []
      const items = results.filter((r) => /^https?:\/\//i.test(String(r.url || ''))).slice(0, 10)
        .map((r) => ({ title: String(r.title || r.url), url: String(r.url), snippet: String(r.content || r.snippet || ''), engine: String(r.engine || '') }))
      if (!items.length) continue
      const lines = items.map((it) => `- ${it.title}${it.snippet ? ` — ${it.snippet}` : ''}${it.engine ? ` [${it.engine}]` : ''} (${it.url})`)
      return {
        kind: 'searxng',
        title: `نتائج SearXNG — ${term}`.slice(0, 120),
        notes: lines.join('\n'),
        sources: items.map((it) => {
          let host = base.replace(/^https?:\/\//, '')
          try { host = new URL(it.url).hostname } catch { /* keep */ }
          return { title: it.title, url: it.url, host }
        }),
      }
    } catch { /* جرّب النسخة التالية */ }
  }
  return null
}

/** بحث DuckDuckGo عبر خادم التطبيق (/api/search) — تجاوز CORS عند الحاجة. */
async function serverSearch(q, { signal } = {}) {
  const term = String(q || '').trim()
  if (!term) return null
  try {
    const data = await http.getJSON(`${apiBase()}/api/search?q=${encodeURIComponent(term)}`, { signal, timeoutMs: 15000 })
    const items = Array.isArray(data?.items) ? data.items : []
    if (!items.length) return null
    const lines = items.map((it) => `- ${it.title}${it.snippet ? ` — ${it.snippet}` : ''} (${it.url})`)
    return {
      kind: 'web',
      title: `نتائج بحث — ${term}`.slice(0, 120),
      notes: lines.join('\n'),
      sources: items.map((it) => {
        let host = 'duckduckgo.com'
        try { host = new URL(it.url).hostname } catch { /* keep */ }
        return { title: it.title, url: it.url, host }
      }),
    }
  } catch { return null }
}

/** Wikipedia عبر خادم التطبيق (/api/search?engine=wiki) عند توفّرها، وإلا مباشرة. */
async function wikiViaServer(term, lang) {
  try {
    const data = await http.getJSON(
      `${apiBase()}/api/search?q=${encodeURIComponent(term)}&engine=wiki&lang=${lang === 'en' ? 'en' : 'ar'}`,
      { timeoutMs: 15000 },
    )
    const pages = Array.isArray(data?.pages) ? data.pages : []
    // قبول مشروط: عنوان الصفحة يجب أن يطابق كلمة جوهرية من الاستعلام،
    // وإلا فالمقال عام («زلزال») ويُرفض لصالح بحث أكثر تحديدًا أدناه.
    const termTokens = tokensOf(term)
    const accepted = pages.filter((p) => {
      const tt = tokensOf(p.title || '')
      return termTokens.some((t) => tt.includes(t))
    })
    const usePages = accepted.length ? accepted : pages
    if (usePages.length) {
      const lines = usePages.map((p) => `- [${p.title}] ${String(p.extract || '').slice(0, 560)}`)
      return {
        kind: 'encyclopedia',
        title: term,
        notes: lines.join('\n'),
        sources: usePages.map((p) => ({
          title: `ويكيبيديا: ${p.title}`,
          url: p.url || `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(String(p.title).replace(/ /g, '_'))}`,
          host: `${lang}.wikipedia.org`,
        })),
      }
    }
  } catch { /* مباشر بالأسفل */ }
  return wikiLookup(term, lang)
}

/** بحث كتب عبر Open Library (OpenAPI مفتوح بلا مفتاح). */
async function bookLookup(part) {
  const q = cleanQuery(part) || part
  try {
    const data = await http.getJSON(
      `https://openlibrary.org/search.json?q=${encodeURIComponent(q)}&limit=4&fields=title,author_name,first_publish_year,key`,
    )
    const docs = Array.isArray(data?.docs) ? data.docs : []
    if (!docs.length) return null
    const lines = docs.map((d) => `- «${d.title}» — ${Array.isArray(d.author_name) ? d.author_name.join('، ') : ''}${d.first_publish_year ? ` (أول نشر ${d.first_publish_year})` : ''}`)
    return {
      kind: 'book',
      title: `كتب — ${q}`.slice(0, 120),
      notes: lines.join('\n'),
      sources: docs.map((d) => ({
        title: `Open Library: ${d.title}`,
        url: `https://openlibrary.org${d.key || ''}`,
        host: 'openlibrary.org',
      })),
    }
  } catch { return null }
}

/** مواقع رسمية/حكومية ذات صلة بالموضوع (بحث عام عبر الخادم مع تقييد النطاقات). */
const OFFICIAL_HINTS = [
  { re: /(فلسطين|غزه|نابلس|القدس|خليل|باقه)/, domains: ['pcbs.gov.ps', 'gov.ps'] },
  { re: /(مصر|قاهره)/, domains: ['capmas.gov.eg', 'egypt.gov.eg'] },
  { re: /(سعود|رياض)/, domains: ['stats.gov.sa', 'my.gov.sa'] },
]

async function officialLookup(part, intents) {
  const n = normAr(part)
  const hint = OFFICIAL_HINTS.find((h) => h.re.test(n))
  if (!hint) return null
  const q = `${cleanQuery(part) || part} ${hint.domains.map((d) => `site:${d}`).join(' ')}`
  const res = await serverSearch(q)
  return res
}

/** جلب صفحة ويب مختارة فعليًا (Jina ثم /api/fetch) — النص الكامل لا العنوان فقط. */
async function fetchPageText(url) {
  if (!url || !/^https:\/\//i.test(url)) return null
  return fetchUrlText(url)
}

/* ───────────── محرك البحث العميق ───────────── */

/**
 * بحث ويب شامل متعدد المنصات مع تخطيط ذاتي وإعادة صياغة.
 * يعيد { kind:'web-deep', title, notes, sources, coverage, plans } أو null.
 * options: { signal, deep?: boolean (جولات إضافية)، maxSources }
 */
export async function deepWebSearch(query, options = {}) {
  const { signal, deep = false, maxSources = 8 } = options
  const q = String(query || '').trim()
  if (!q) return null
  if (signal?.aborted) return null

  const intents = classifyIntent(q)
  const clean = cleanQuery(q) || q
  const parts = planSubQueries(q)
  const queryTokens = tokensOf(clean)
  const queryForTokens = queryTokens.length ? queryTokens : keywordTokens(clean)

  // مسارات مباشرة لا تحتاج بحثًا عامًا (وقت/عملات/طقس) — لكنها تُدمج مع باقي النتائج بدل إيقاف البحث
  const direct = []
  if (wantsTimeInfo(q)) { const t = await timeLookup(q).catch(() => null); if (t) direct.push(t) }
  if (wantsCurrencyInfo(q)) { const c = await currencyLookup(q).catch(() => null); if (c) direct.push(c) }
  if (/(طقس|الجو|حرار|مطر|رياح|weather|forecast)/.test(normAr(q))) {
    const w = await weatherLookup(q).catch(() => null)
    if (w) direct.push(w)
  }

  const collected = [...direct]
  const plansUsed = []

  // جولة أولى: بحث متوازٍ لكل جزء في المنصات المناسبة
  const searchPart = async (part) => {
    const variants = queryVariants(part).slice(0, deep ? 3 : 2)
    const jobs = variants.map(async (v) => {
      const tasks = []
      // Bing News أولًا: بحث عام عربي حقيقي لكل النطاقات (Reuters/الجزيرة/الأونروا...) بلا مفتاح
      tasks.push(bingNewsViaServer(v, { signal }).catch(() => null))
      // SearXNG عبر الخادم (مع احتياطي BingNews داخلي) ثم مباشرة من المتصفح
      tasks.push(searxngViaServer(v, { signal }).catch(() => null))
      tasks.push(searxngDirect(v, { signal }).catch(() => null))
      // ويكيبيديا عربي (عبر الخادم ثم مباشر) + إنجليزي عند غياب نية عربية واضحة أو ضعف التغطية لاحقًا
      tasks.push(wikiViaServer(v, 'ar').catch(() => null))
      tasks.push(wikiViaServer(v, 'en').catch(() => null))
      tasks.push(ddgLookup(v, { signal }).catch(() => null))
      tasks.push(serverSearch(v, { signal }).catch(() => null))
      if (intents.includes('book')) tasks.push(bookLookup(v).catch(() => null))
      if (intents.includes('news') || intents.includes('fresh') || intents.includes('sports') || intents.includes('event')) {
        tasks.push(newsLookup(v, { signal }).catch(() => null))
      }
      const settled = await Promise.all(tasks)
      for (const s of settled) if (s?.notes) collected.push(s)
      plansUsed.push(v)
      return settled.filter(Boolean)
    })
    await Promise.all(jobs)
  }

  // البحث الأساسي بالسؤال الكامل أولًا، ثم الأجزاء (لكل كيان استعلام مستقل)
  await searchPart(clean)
  if (signal?.aborted) return null
  // في أسئلة المقارنة، لكل مدينة/كيان بحث منفرد بالاستعلام الكامل تقريبًا لضمان تغطيتها
  const singleParts = intents.includes('compare')
    ? parts.filter((p) => p.split(/\s+/).length <= 4 && normAr(p) !== normAr(clean))
    : []
  for (const part of [...new Set([...singleParts, ...parts])]) {
    if (signal?.aborted) break
    if (part.toLowerCase() === clean.toLowerCase()) continue
    // eslint-disable-next-line no-await-in-loop
    await searchPart(part)
    // eslint-disable-next-line no-await-in-loop
    await sleep(DEEP_SLEEP_MS)
  }

  // مواقع رسمية حسب الموضوع
  if (!signal?.aborted) {
    const off = await officialLookup(clean, intents).catch(() => null)
    if (off?.notes) collected.push(off)
  }

  // تقييم الصلة: هل تغطي النتائج كل أجزاء السؤال؟
  // كل سطر نتيجة يُربط برابطه الخاص: نضغط الرابط الظاهر داخل السطر نفسه («(https://...)»)
  // وإلا نطابق عنوان السطر [العنوان] مع sources النتيجة، وإلا نأخذ أول مصدر —
  // وإلا انهار كل سطور النتيجة على رابط واحد وحُذفت البقية كتكرار.
  const flatten = (list) => {
    const out = []
    for (const r of list) {
      const noteLines = String(r.notes || '').split('\n').filter(Boolean)
      const srcs = Array.isArray(r.sources) ? r.sources : []
      for (const line of noteLines) {
        const cleanLine = line.replace(/^-\s*/, '')
        const urlInLine = cleanLine.match(/\((https?:\/\/[^)\s]+)\)/)?.[1] || ''
        const bracketTitle = cleanLine.match(/^\[([^\]]+)\]/)?.[1] || ''
        const matched = bracketTitle ? srcs.find((s) => normAr(s.title).includes(normAr(bracketTitle).replace(/^ويكيبيديا:\s*/, '')) || normAr(bracketTitle).includes(normAr(s.title).replace(/^ويكيبيديا:\s*/, ''))) : null
        const src = matched || srcs[0] || {}
        out.push({
          title: bracketTitle ? `ويكيبيديا: ${bracketTitle}` : r.title,
          url: urlInLine || src.url || '',
          host: src.host || (urlInLine ? (() => { try { return new URL(urlInLine).hostname } catch { return '' } })() : ''),
          notes: cleanLine,
          kind: r.kind,
        })
      }
      if (!noteLines.length && r.notes) out.push({ title: r.title, url: srcs[0]?.url || '', host: srcs[0]?.host || '', notes: r.notes, kind: r.kind })
    }
    return out
  }

  let merged = mergeSources(flatten(collected), queryForTokens, intents, maxSources)
  const partTokens = parts.map((p) => tokensOf(p)).filter((t) => t.length)
  merged = ensurePartCoverage(merged, partTokens, maxSources)
  let coveredParts = partTokens.filter((pt) => merged.some((m) => coverageScore(m.notes, pt) >= 0.5)).length
  let coverage = partTokens.length ? coveredParts / partTokens.length : (merged[0]?.score || 0)

  // جولة إعادة صياغة: إن كانت التغطية ضعيفة، جرّب صياغات إنجليزية/أرقام إضافية
  if (!signal?.aborted && coverage < 0.6) {
    const retries = []
    for (const part of parts.slice(0, 2)) {
      const kw = keywordQuery(part)
      if (kw) retries.push(`${kw} 2024 2025 2026`.trim())
      if (intents.includes('stats')) retries.push(`${kw} إحصاء رسمي`.trim())
      if (intents.includes('sports')) retries.push(`${kw} match result`.trim())
      if (intents.includes('event')) retries.push(`${kw} victims number`.trim())
    }
    for (const v of [...new Set(retries)].slice(0, 3)) {
      if (signal?.aborted) break
      // eslint-disable-next-line no-await-in-loop
      const jobs = await Promise.all([
        bingNewsViaServer(v, { signal }).catch(() => null),
        searxngViaServer(v, { signal }).catch(() => null),
        searxngDirect(v, { signal }).catch(() => null),
        ddgLookup(v, { signal }).catch(() => null),
        serverSearch(v, { signal }).catch(() => null),
        newsLookup(v, { signal }).catch(() => null),
      ])
      for (const s of jobs) if (s?.notes) collected.push(s)
      plansUsed.push(v)
      // eslint-disable-next-line no-await-in-loop
      await sleep(DEEP_SLEEP_MS)
    }
    merged = mergeSources(flatten(collected), queryForTokens, intents, maxSources)
    merged = ensurePartCoverage(merged, partTokens, maxSources)
    coveredParts = partTokens.filter((pt) => merged.some((m) => coverageScore(m.notes, pt) >= 0.5)).length
    coverage = partTokens.length ? coveredParts / partTokens.length : (merged[0]?.score || 0)
  }

  if (!merged.length) return null

  // جلب صفحات مختارة فعليًا من أفضل المصادر (نص كامل بدل سطر واحد) — بحد أقصى 3
  const fetched = []
  const topUrls = [...new Set(merged.map((m) => m.url).filter((u) => /^https:\/\//.test(u)))].slice(0, 2)
  for (const url of topUrls) {
    if (signal?.aborted) break
    // eslint-disable-next-line no-await-in-loop
    const page = await fetchPageText(url).catch(() => null)
    if (page?.notes) fetched.push(page)
  }

  const lines = []
  for (const m of merged) lines.push(`- ${m.notes}${m.url ? ` (${m.url})` : ''}`)
  for (const f of fetched) {
    const host = f.sources?.[0]?.host || ''
    lines.push(`\n[نص الصفحة الكامل: ${f.title} — ${host}]\n${String(f.notes).slice(0, 2500)}`)
  }

  const coverageText = partTokens.length
    ? `تغطية أجزاء السؤال: ${coveredParts}/${partTokens.length} جزءًا مغطى بمصدر ذي صلة.${coverage < 0.6 ? ' التغطية منخفضة — الاحتياطي (Gemini Grounding) سيتدخل عند الإجابة.' : ''}`
    : `أفضل مصدر يغطي ${Math.round((merged[0]?.score || 0) * 100)}% من كلمات السؤال.`

  return {
    kind: 'web-deep',
    title: `بحث شامل — ${clean}`.slice(0, 120),
    notes: lines.join('\n'),
    sources: merged.map((m) => ({ title: m.title, url: m.url, host: m.host, kind: m.kind })).filter((s) => s.url),
    coverage,
    plans: plansUsed,
    intents,
    coverageText,
  }
}
