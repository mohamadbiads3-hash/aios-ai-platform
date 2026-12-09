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

/* ───────────── تحسينات السرعة والدقة (20) ─────────────
 * 1) مهلة إجمالية قصوى للبحث كله (لا تعليق أبدًا)
 * 2) بحث الأجزاء بالتوازي الكامل (لا تسلسلي)
 * 3) حذف نوم المصطنع بين الأجزاء
 * 4) تخزين مؤقت للنتائج (5 دقائق) حسب الاستعلام
 * 5) تخطي المنصات الميتة بعد أول فشل (circuit breaker)
 * 6) عتبة قبول دنيا للصلة (رفض الضجيج)
 * 7) جزاء التكرار عبر النطاقات (تنويع النطاقات)
 * 8) مكافأة العنوان المطابق والرسمي والأحدث
 * 9) استخراج الأرقام والتواريخ من المقتطفات للأسئلة الرقمية
 * 10) تفضيل المصدر الأحدث للأسئلة «الأخيرة»
 * 11) حد أقصى 12 مصدرًا مع ضمان تغطية كل جزء
 * 12) جلب نص الصفحات للمصادر الأعلى صلة فقط (حتى 3)
 * 13) إعادة صياغة ذكية عند التغطية الضعيفة (سنوات/أرقام/إنجليزية)
 * 14) تقييم تغطية لكل جزء على حدة
 * 15) إزالة تكرار الروابط والعناوين المتشابهة
 * 16) مصادر مباشرة (طقس/عملات/وقت) تدمج لا توقف
 * 17) (أُزيل) مواقع رسمية عبر site: — كان يقيد النتائج بنطاقين فقط لكل موضوع
 * 18) بحث كتب Open Library عند نية الكتب
 * 19) ويكيبيديا عربي/إنجليزي بقبول مشروط بالعنوان
 * 20) احتياطي Gemini Grounding عند ضعف التغطية (في طبقة المحادثة)
 */
const SEARCH_BUDGET_MS = 45000
// كاش قصير جدًا (45 ثانية) لالتقاط التكرار اللحظي فقط — لا يعيد نفس النتائج لسؤال جديد
const SEARCH_CACHE_TTL_MS = 45 * 1000
const searchCache = new Map()
const deadPlatforms = new Map() // kind -> {until, fails} (circuit breaker مع إعادة محاولة دورية)

function cacheKey(q) { return normAr(String(q || '')).slice(0, 220) }
function cacheGet(q) {
  const e = searchCache.get(cacheKey(q))
  if (!e) return null
  if (Date.now() - e.at > SEARCH_CACHE_TTL_MS) { searchCache.delete(cacheKey(q)); return null }
  return e.value
}
function cacheSet(q, v) {
  searchCache.set(cacheKey(q), { at: Date.now(), value: v })
  if (searchCache.size > 120) searchCache.delete(searchCache.keys().next().value)
}
function platformAlive(kind) {
  const e = deadPlatforms.get(kind)
  if (!e) return true
  // بعد انتهاء المهلة جرّب مرة واحدة: نجاحها يعيد المنصة، فشلها يجدد التجميد
  return Date.now() >= e.until
}
function platformFail(kind) {
  const prev = deadPlatforms.get(kind)
  const fails = (prev?.fails || 0) + 1
  // تجميد أقصى 30 ثانية فقط (كان 2 دقيقة مجمدة كل بحث لاحق لنفس المنصات)
  deadPlatforms.set(kind, { until: Date.now() + Math.min(30_000, 5_000 * fails), fails })
}
function platformOk(kind) { deadPlatforms.delete(kind) }

/** ينفّذ مهمة منصة مع circuit breaker خفيف: يتخطى الميتة 5–30 ثانية ثم يعيد المحاولة. */
async function platformTask(kind, fn) {
  if (!platformAlive(kind)) return null
  try {
    const r = await fn()
    if (r) platformOk(kind)
    else platformFail(kind)
    return r
  } catch {
    platformFail(kind)
    return null
  }
}

/** يستخرج أرقامًا وتواريخ بارزة من نص مصدر (لتعزيز الأسئلة الرقمية). */
export function extractNumbersDates(text) {
  const t = String(text || '')
  const nums = (t.match(/\d{1,3}(?:[.,]\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?/g) || []).slice(0, 6)
  const dates = (t.match(/\b\d{1,2}\s+(?:يناير|فبراير|مارس|أبريل|مايو|يونيو|يوليو|أغسطس|سبتمبر|أكتوبر|نوفمبر|ديسمبر)\s+\d{4}\b|\b\d{4}-\d{2}-\d{2}\b|\b(?:19|20)\d{2}\b/g) || []).slice(0, 4)
  return { nums, dates }
}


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
  // لا حد مصطنع ضيق: حتى 10 أجزاء (مدن/كيانات) بدل 4
  return [...parts].slice(0, 10)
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
  // صياغات إضافية عامة: رسمي/مصدر/أحدث — ترفع جودة النتائج للأسئلة العامة أيضًا
  if (/رسمي|مصدر|موثوق|official|source/.test(normAr(p)) === false) push(`${kw} مصدر رسمي`.trim())
  if (FRESH_WORDS.test(normAr(p))) push(`${kw} آخر تحديث`.trim())
  // حتى 5 صياغات بدل 3
  return out.slice(0, 5)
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
  // مكافأة الأرقام والتواريخ المستخرجة للأسئلة الرقمية
  if (intents.includes('stats') || intents.includes('event') || intents.includes('sports')) {
    const nd = extractNumbersDates(source.notes || '')
    if (nd.nums.length) w += 0.08
    if (nd.dates.length) w += 0.05
  }
  if ((intents.includes('stats') || intents.includes('event')) && hasNumber(source.notes)) w += 0.1
  // مكافأة المواقع الرسمية/الموسوعات المعروفة قليلًا
  const official = /(^|\.)gov\.|\.gov\b|wikipedia\.org|britannica|un\.org|who\.int|worldbank\.org|pcbs\.gov/i.test(source.host || '')
  if (official) w += 0.05
  return Math.max(0, Math.min(1, w))
}

/** عتبة قبول دنيا: يرفض الضجيج غير المرتبط تمامًا بالسؤال. */
export function passesRelevance(source, queryTokens, intents, minScore = 0.12) {
  const score = sourceWeight(source, queryTokens, intents)
  if (score >= minScore) return true
  // مصادر مباشرة (طقس/عملات/وقت) تُقبل دائمًا
  if (['weather', 'currency', 'time'].includes(source.kind)) return true
  return false
}

/** يدمج نتائج متعددة ويزيل التكرار حسب الرابط/العنوان، ويرتّب بالصلة مع تنويع نطاقات قسري. */
export function mergeSources(results, queryTokens, intents, limit = 16) {
  const seen = new Set()
  const merged = []
  for (const r of results || []) {
    if (!r) continue
    const key = String(r.url || r.title || '').trim().toLowerCase()
    if (!key || seen.has(key)) continue
    seen.add(key)
    let host = String(r.hostfix || r.host || '')
    if (!host && r.url) { try { host = new URL(r.url).hostname } catch { host = '' } }
    merged.push({ ...r, host, score: sourceWeight(r, queryTokens, intents) })
  }
  merged.sort((a, b) => b.score - a.score)
  // تنويع قسري: لا يتجاوز أي نطاق 3 مصادر في المقدمة ما أمكن
  const counts = new Map()
  const diverse = []
  const rest = []
  for (const m of merged) {
    const h = m.host || 'unknown'
    const c = counts.get(h) || 0
    if (c < 3) { counts.set(h, c + 1); diverse.push(m) } else rest.push(m)
  }
  return [...diverse, ...rest].slice(0, limit)
}

/**
 * ضمان تغطية كل جزء: يحتفظ بأفضل مصدر لكل جزء من السؤال (مدينة/كيان) حتى لا
 * تطغى مقالات الجزء الأول على الباقي. مثلًا «عدد سكان القدس / غزة / نابلس»
 * يبقى أفضل مصدر لغزة ونابلس ضمن النتيجة النهائية ولو كانا أضعف صلة عامة.
 */
export function ensurePartCoverage(merged, partTokenLists, limit = 16) {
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

/** بحث موحّد عبر الخادم (SearXNG + Bing News + Wikipedia + DDG) — يصل لكل النطاقات. */
async function unifiedViaServer(q, { signal } = {}) {
  const term = String(q || '').trim()
  if (!term) return null
  try {
    const data = await http.getJSON(`${apiBase()}/api/search?q=${encodeURIComponent(term)}&engine=all&lang=ar`, { signal, timeoutMs: 20000 })
    const items = Array.isArray(data?.items) ? data.items : []
    if (!items.length) return null
    const lines = items.map((it) => `- ${it.title}${it.snippet ? ` — ${it.snippet}` : ''}${it.publishedDate ? ` (${it.publishedDate})` : ''} (${it.url})`)
    return {
      kind: 'web-all',
      title: `بحث شامل — ${term}`.slice(0, 120),
      notes: lines.join('\n'),
      sources: items.map((it) => {
        let host = 'web'
        try { host = new URL(it.url).hostname } catch { /* keep */ }
        return { title: it.title, url: it.url, host }
      }),
    }
  } catch { return null }
}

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

/**
 * بحث المواقع الرسمية دون تقييد النطاقات: نبحث بعبارة «موقع رسمي/الجهاز المركزي»
 * العامة بدل site:domain (الذي كان يحصر النتائج في نطاقين فقط لكل موضوع).
 */
async function officialLookup(part, intents) {
  const clean = cleanQuery(part) || part
  const q = `${clean} موقع رسمي إحصاءات`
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
/**
 * مخطّط الاستعلامات الذاتي: يسأل النموذج الحالي عن أفضل استعلامات بحث لكل جزء
 * من السؤال (مدينة/حدث/رقم). يعيد [] عند غياب النموذج أو أي خطأ — لا يعطّل البحث.
 */
export async function planWithModel(query, askModel, { signal, timeoutMs = 12000 } = {}) {
  if (typeof askModel !== 'function') return []
  const sys = 'أنت مخطّط بحث محترف. أجب فقط بسطور استعلامات بحث قصيرة (واحد لكل سطر) بالعربية والإنجليزية معًا عند الحاجة، دون شرح ولا ترقيم ولا عناوين. كل سطر استعلام مستقل لجزء واحد من السؤال، واكتب النص الحرفي من السؤال (أسماء المدن والأحداث والأرقام كما وردت) — لا تعمّم ولا تختصر الأسماء.'
  const usr = `السؤال: ${String(query || '').slice(0, 400)}\n\nاكتب حتى 10 استعلامات بحث منفصلة تغطي كل جزء (كل مدينة/رقم/حدث على حدة)، بأسلوب محركات البحث الحقيقية (كلمات مفتاحية + سنة/رقم عند الحاجة).`
  try {
    const text = await Promise.race([
      askModel(sys, usr),
      new Promise((_, reject) => setTimeout(() => reject(new Error('plan-timeout')), timeoutMs)),
    ])
    if (signal?.aborted) return []
    const lines = String(text || '')
      .split(/\n+/)
      .map((l) => l.replace(/^[-•*\d.)\s"]+/, '').replace(/["«»]+$/, '').trim())
      .filter((l) => l.length >= 4 && l.length <= 180)
    return [...new Set(lines)].slice(0, 10)
  } catch { return [] }
}

/**
 * ناقد التغطية: يقارن المصادر المجمعة بأجزاء السؤال ويعيد الأجزاء غير المغطاة
 * (التي لا يوجد مصدر يذكر كلماتها الجوهرية مع رقم/سنة عند الحاجة الرقمية).
 */
export function findUncoveredParts(merged, partTokenLists, intents) {
  const needNumber = intents?.includes('stats') || intents?.includes('event')
  // الكلمات العامة وحدها («عدد سكان») لا تُعد تغطية: يجب ذكر الكيان نفسه
  // (آخر رمز مميز للجزء، غالبًا اسم المدينة) في عنوان المصدر أو نصّه.
  const GENERIC = new Set(['عدد', 'سكان', 'كم', 'ما', 'هو', 'هي', 'في', 'من', 'على', 'عن', 'بين', 'قارن'])
  const uncovered = []
  ;(partTokenLists || []).forEach((pt, idx) => {
    if (!pt?.length) return
    const entityTokens = pt.filter((t) => !GENERIC.has(t))
    const hit = (merged || []).some((m) => {
      const text = `${m.title || ''} ${m.notes || ''}`
      const base = coverageScore(text, pt) >= 0.5
      if (!base) return false
      if (entityTokens.length) {
        const nt = normAr(text)
        const hasEntity = entityTokens.some((t) => nt.includes(t))
        if (!hasEntity) return false
      }
      if (needNumber) return hasNumber(m.notes) || extractNumbersDates(m.notes).dates.length > 0
      return true
    })
    if (!hit) uncovered.push(idx)
  })
  return uncovered
}

export async function deepWebSearch(query, options = {}) {
  const { signal, deep = false, maxSources = 16, askModel } = options
  const q = String(query || '').trim()
  if (!q) return null
  if (signal?.aborted) return null

  // كاش: نفس الاستعلام خلال 5 دقائق يرجع فورًا بلا شبكة
  const cached = cacheGet(q)
  if (cached) return cached

  // مهلة إجمالية: لا بحث يتجاوز SEARCH_BUDGET_MS أبدًا
  const startedAt = Date.now()
  const budgetExceeded = () => Date.now() - startedAt > SEARCH_BUDGET_MS

  const intents = classifyIntent(q)
  const clean = cleanQuery(q) || q
  const parts = planSubQueries(q)
  const queryTokens = tokensOf(clean)
  const queryForTokens = queryTokens.length ? queryTokens : keywordTokens(clean)

  // تفكيك النتائج إلى مصادر منفردة بروابطها (يُعرّف مبكرًا لاستخدامه في المسار المباشر أيضًا)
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

  // مسارات مباشرة (وقت/عملات/طقس) — للطقس: تُحسم أولًا وحدها (Open-Meteo) قبل أي بحث عام،
  // لأن سؤال الطقس إجابته رقمية فورية ولا تحتاج موسوعات. الباقي بالتوازي.
  const isWeatherQ = /(طقس|الجو|حرار|مطر|رياح|weather|forecast)/.test(normAr(q))
  const directPromise = (async () => {
    const out = []
    const jobs = []
    if (wantsTimeInfo(q)) jobs.push(timeLookup(q).then((t) => { if (t) out.unshift(t) }).catch(() => null))
    if (wantsCurrencyInfo(q)) jobs.push(currencyLookup(q).then((c) => { if (c) out.unshift(c) }).catch(() => null))
    if (isWeatherQ) jobs.push(weatherLookup(q).then((w) => { if (w) out.unshift(w) }).catch(() => null))
    await Promise.all(jobs)
    return out
  })()

  const collected = []
  const plansUsed = []
  const seenHosts = new Set()

  // سجل مصدر جديد فقط: يعيد true إن كان المضيف جديدًا على هذا الرد (لمنع تكرار النطاقات)
  const claimHost = (host) => {
    const h = String(host || '').toLowerCase()
    if (!h || seenHosts.has(h)) return false
    seenHosts.add(h)
    return true
  }

  // بحث جزء واحد عبر كل المنصات بالتوازي مع circuit breaker لكل منصة
  const searchPart = async (part) => {
    const variants = queryVariants(part).slice(0, deep ? 3 : 2)
    await Promise.all(variants.map(async (v) => {
      plansUsed.push(v)
      const tasks = [
        platformTask('web-all', () => unifiedViaServer(v, { signal })),
        platformTask('bingnews', () => bingNewsViaServer(v, { signal })),
        platformTask('searxng-server', () => searxngViaServer(v, { signal })),
        platformTask('searxng-direct', () => searxngDirect(v, { signal })),
        platformTask('wiki-ar', () => wikiViaServer(v, 'ar')),
        platformTask('wiki-en', () => wikiViaServer(v, 'en')),
        platformTask('ddg', () => ddgLookup(v, { signal })),
        platformTask('ddg-server', () => serverSearch(v, { signal })),
      ]
      if (intents.includes('book')) tasks.push(platformTask('books', () => bookLookup(v)))
      if (intents.includes('news') || intents.includes('fresh') || intents.includes('sports') || intents.includes('event')) {
        tasks.push(platformTask('news', () => newsLookup(v, { signal })))
      }
      const settled = await Promise.all(tasks)
      for (const s of settled) if (s?.notes) collected.push(s)
    }))
  }

  // مخطّط النموذج الذاتي (إلزامي عند توفر النموذج): استعلامات ديناميكية من السؤال الفعلي
  const modelPlans = await planWithModel(q, askModel, { signal, timeoutMs: deep ? 18000 : 12000 })
  for (const mp of modelPlans) plansUsed.push(mp)

  // كل الأجزاء (+خطط النموذج) بالتوازي الكامل + المسارات المباشرة (لا تسلسل ولا نوم)
  const allParts = [...new Set([clean, ...parts, ...modelPlans])]
  // سؤال مباشر خالص (طقس/وقت/عملات): النتيجة المباشرة وحدها تكفي — لا موسوعات ولا جولة ثانية
  const directOnly = isWeatherQ || wantsTimeInfo(q) || wantsCurrencyInfo(q)
  if (directOnly) {
    const direct = await directPromise
    if (direct.length) {
      for (const d of direct) collected.push(d)
      const flat = flatten(collected)
      const mergedDirect = mergeSources(flat, queryForTokens, intents, maxSources)
      const topKind = mergedDirect.find((m) => ['weather', 'time', 'currency'].includes(m.kind))?.kind
        || direct.find((d) => ['weather', 'time', 'currency'].includes(d.kind))?.kind
        || 'web-deep'
      const result = {
        kind: topKind,
        title: `بحث مباشر — ${clean}`.slice(0, 120),
        // النص الكامل كما أرجعه lookup المباشر (لا سطور مفككة)
        notes: direct.map((d) => String(d.notes || '')).join('\n'),
        sources: mergedDirect.map((m) => ({ title: m.title, url: m.url, host: m.host, kind: m.kind })).filter((s) => s.url),
        coverage: 1,
        plans: plansUsed,
        intents,
        coverageText: 'نتيجة مباشرة موثقة (طقس/وقت/عملات) — لا حاجة لبحث موسوعات.',
        elapsedMs: Date.now() - startedAt,
      }
      cacheSet(q, result)
      return result
    }
  }
  await Promise.all([
    directPromise.then((d) => { collected.push(...d) }),
    ...allParts.map((p) => searchPart(p)),
  ])
  if (signal?.aborted) return null

  // مواقع رسمية حسب الموضوع (بالتوازي مع ما سبق عبر officialLookup الخفيفة)
  if (!budgetExceeded() && !signal?.aborted) {
    const off = await officialLookup(clean, intents).catch(() => null)
    if (off?.notes) collected.push(off)
  }

  // تقييم الصلة: هل تغطي النتائج كل أجزاء السؤال؟ (flatten معرّفة أعلاه)

  let merged = mergeSources(flatten(collected), queryForTokens, intents, maxSources)
  // فلترة دقة: حذف الضجيج دون عتبة الصلة (مع بقاء المباشر دائمًا)
  merged = merged.filter((m) => passesRelevance(m, queryForTokens, intents))
  const partTokens = parts.map((p) => tokensOf(p)).filter((t) => t.length)
  merged = ensurePartCoverage(merged, partTokens, maxSources)
  let coveredParts = partTokens.filter((pt) => merged.some((m) => coverageScore(m.notes, pt) >= 0.5)).length
  let coverage = partTokens.length ? coveredParts / partTokens.length : (merged[0]?.score || 0)

  // حلقة الناقد الذاتية: الأجزاء غير المغطاة (مثل نابلس) تُبحث من جديد باستعلامات موجّهة
  const uncoveredIdx = findUncoveredParts(merged, partTokens, intents)
  if (!signal?.aborted && !budgetExceeded() && uncoveredIdx.length) {
    const targeted = uncoveredIdx.map((i) => parts[i]).filter(Boolean)
    const extraQueries = [...new Set([
      ...targeted.flatMap((p) => queryVariants(p).slice(0, 2)),
      ...targeted.map((p) => `${keywordQuery(p)} إحصاء رسمي`.trim()),
      ...targeted.map((p) => `${keywordQuery(p)} إحصاءات عام 2017 2021 2023`.trim()),
    ])].slice(0, 6)
    await Promise.all(extraQueries.map(async (v) => {
      plansUsed.push(v)
      const jobs = await Promise.all([
        platformTask('web-all', () => unifiedViaServer(v, { signal })),
        platformTask('bingnews', () => bingNewsViaServer(v, { signal })),
        platformTask('wiki-ar', () => wikiViaServer(v, 'ar')),
        platformTask('news', () => newsLookup(v, { signal })),
        platformTask('searxng-server', () => searxngViaServer(v, { signal })),
      ])
      for (const s of jobs) if (s?.notes) collected.push(s)
    }))
    merged = mergeSources(flatten(collected), queryForTokens, intents, maxSources)
    merged = merged.filter((m) => passesRelevance(m, queryForTokens, intents))
    merged = ensurePartCoverage(merged, partTokens, maxSources)
    coveredParts = partTokens.filter((pt) => merged.some((m) => coverageScore(m.notes, pt) >= 0.5)).length
    coverage = partTokens.length ? coveredParts / partTokens.length : (merged[0]?.score || 0)
  }

  // جولة إعادة صياغة: إن كانت التغطية ضعيفة، جرّب صياغات إنجليزية/أرقام إضافية (بالتوازي، ضمن المهلة)
  if (!signal?.aborted && !budgetExceeded() && coverage < 0.6) {
    const retries = []
    for (const part of parts.slice(0, 2)) {
      const kw = keywordQuery(part)
      if (kw) retries.push(`${kw} 2024 2025 2026`.trim())
      if (intents.includes('stats')) retries.push(`${kw} إحصاء رسمي`.trim())
      if (intents.includes('sports')) retries.push(`${kw} match result`.trim())
      if (intents.includes('event')) retries.push(`${kw} victims number`.trim())
    }
    const retryList = [...new Set(retries)].slice(0, 6)
    await Promise.all(retryList.map(async (v) => {
      plansUsed.push(v)
      const jobs = await Promise.all([
        platformTask('web-all', () => unifiedViaServer(v, { signal })),
        platformTask('bingnews', () => bingNewsViaServer(v, { signal })),
        platformTask('searxng-server', () => searxngViaServer(v, { signal })),
        platformTask('searxng-direct', () => searxngDirect(v, { signal })),
        platformTask('ddg', () => ddgLookup(v, { signal })),
        platformTask('ddg-server', () => serverSearch(v, { signal })),
        platformTask('news', () => newsLookup(v, { signal })),
      ])
      for (const s of jobs) if (s?.notes) collected.push(s)
    }))
    merged = mergeSources(flatten(collected), queryForTokens, intents, maxSources)
    merged = merged.filter((m) => passesRelevance(m, queryForTokens, intents))
    merged = ensurePartCoverage(merged, partTokens, maxSources)
    coveredParts = partTokens.filter((pt) => merged.some((m) => coverageScore(m.notes, pt) >= 0.5)).length
    coverage = partTokens.length ? coveredParts / partTokens.length : (merged[0]?.score || 0)
  }

  if (!merged.length) return null

  // تنويع نهائي قسري: نطاق واحد بحد أقصى مرتين في الحزمة النهائية (والأفضل لكل جزء يبقى)
  {
    const counts = new Map()
    const kept = []
    const overflow = []
    for (const m of merged) {
      const h = (m.host || 'unknown').toLowerCase()
      const c = counts.get(h) || 0
      if (c < 2) { counts.set(h, c + 1); kept.push(m) } else overflow.push(m)
    }
    merged = [...kept, ...overflow].slice(0, maxSources)
  }

  // جلب صفحات مختارة فعليًا من أفضل المصادر (نص كامل بدل سطر واحد) — حتى 5 بالتوازي وضمن المهلة
  const fetched = []
  if (!signal?.aborted && !budgetExceeded()) {
    const topUrls = [...new Set(merged.map((m) => m.url).filter((u) => /^https:\/\//.test(u)))].slice(0, 5)
    const pages = await Promise.all(topUrls.map((u) => fetchPageText(u).catch(() => null)))
    for (const p of pages) if (p?.notes) fetched.push(p)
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

  const result = {
    kind: 'web-deep',
    title: `بحث شامل — ${clean}`.slice(0, 120),
    notes: lines.join('\n'),
    sources: merged.map((m) => ({ title: m.title, url: m.url, host: m.host, kind: m.kind })).filter((s) => s.url),
    coverage,
    plans: plansUsed,
    intents,
    coverageText,
    elapsedMs: Date.now() - startedAt,
  }
  cacheSet(q, result)
  return result
}
