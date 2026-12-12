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
 * 4) تخزين مؤقت قصير جدًا (10 ثوانٍ) حسب الاستعلام — لا يعيد نتائج قديمة لسؤال جديد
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
// كاش قصير جدًا (10 ثوانٍ) لالتقاط التكرار اللحظي فقط — كل سؤال جديد يبحث من جديد
const SEARCH_CACHE_TTL_MS = 10 * 1000
// حوض المرشحين قبل الاختيار: البحث يجمع مئات النتائج من كل المنصات بلا سقف ضيق،
// ثم يختار النموذج أفضل 5 منها (لا تُعرض النتائج الأولى كما هي).
const CANDIDATE_LIMIT = 500
const SELECTED_SOURCES_LIMIT = 5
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

/**
 * ينفّذ مهمة منصة مع circuit breaker خفيف: يتخطى الميتة 5–30 ثانية ثم يعيد المحاولة.
 * نتيجة فارغة لاستعلام واحد لا تُجمّد المنصة (قد تكون الصياغة ضعيفة لا المنصة ميتة) —
 * التجميد للاستثناءات الشبكية فقط، حتى لا تختفي منصات كاملة من أسئلة لاحقة.
 */
async function platformTask(kind, fn) {
  if (!platformAlive(kind)) return null
  try {
    const r = await fn()
    if (r) platformOk(kind)
    return r
  } catch {
    platformFail(kind)
    return null
  }
}

/**
 * لا قيود على النطاقات أبدًا في أي استعلام يُرسل لمحرك بحث: نزيل site: وdomain:
 * وinclude_domains وما شابه من كل الصياغات (بما فيها ما قد يكتبه مخطط النموذج)،
 * فيشمل البحث جميع مواقع الويب المفتوحة ثم تُنقّى النتائج بالصلة والتنويع لاحقًا.
 */
export function sanitizeSearchQuery(text) {
  return String(text || '')
    .replace(/-\s*site:[^\s]+/gi, ' ')
    .replace(/\bsite:[^\s]+/gi, ' ')
    .replace(/\b(include_domains|allowed_domains|exclude_domains|domains?)\s*[:=]\s*[^\s,;]+/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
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

/* ───────────── مطابقة دلالية بالمفاهيم (لا مطابقة حروف) ─────────────
 * البحث الحرفي يرفض مصادر صحيحة بصياغة مرادفة/إنجليزية («Gaza population»
 * لسؤال «عدد سكان غزة») ويقبل مصادر تحوي الكلمات دون المعنى. لذلك تُحوَّل
 * كلمات السؤال إلى مفاهيم لها مرادفات عربية/إنجليزية، وتُقيَّم المصادر
 * ونيّة التغطية على مستوى المفهوم لا الحرف. مخطّط النموذج يضيف مرادفات
 * وترجمات ديناميكية لأي موضوع خارج هذه القوائم الشائعة. */
const CONCEPT_GROUPS = [
  { id: 'windows', aliases: ['ويندوز', 'وندوز', 'windows', 'windows 11', 'windows 10', 'win11'] },
  { id: 'android', aliases: ['اندرويد', 'android'] },
  { id: 'iphone', aliases: ['ايفون', 'iphone', 'ios'] },
  { id: 'population', aliases: ['سكان', 'نسمة', 'نسمات', 'تعداد', 'إحصاء', 'إحصاءات', 'ديموغرافي', 'ديمغرافي', 'population', 'demographic', 'demographics', 'inhabitants', 'residents', 'census'] },
  { id: 'death', aliases: ['وفيات', 'وفاة', 'ضحايا', 'قتلى', 'قتيل', 'مصابين', 'إصابات', 'جرحى', 'deaths', 'death', 'death toll', 'fatalities', 'victims', 'killed', 'casualties', 'injured'] },
  { id: 'earthquake', aliases: ['زلزال', 'زلازل', 'earthquake', 'earthquakes', 'seismic', 'quake', 'tremor'] },
  { id: 'hurricane', aliases: ['إعصار', 'اعاصير', 'hurricane', 'cyclone', 'typhoon', 'storm'] },
  { id: 'latest', aliases: ['أحدث', 'آخر', 'أخير', 'حديث', 'جديد', 'latest', 'newest', 'recent', 'current'] },
  { id: 'release', aliases: ['إصدار', 'إصداره', 'نسخة', 'تحديث', 'إطلاق', 'release', 'released', 'version', 'launch', 'update'] },
  { id: 'date', aliases: ['تاريخ', 'متى', 'when', 'date'] },
  { id: 'price', aliases: ['سعر', 'أسعار', 'ثمن', 'price', 'cost', 'pricing', 'rate', 'rates'] },
  { id: 'restaurant', aliases: ['مطعم', 'مطاعم', 'مأكولات', 'أكل', 'طعام', 'مطبخ', 'restaurant', 'restaurants', 'food', 'cuisine'] },
  { id: 'flight', aliases: ['طيران', 'رحلات', 'تذاكر طيران', 'حجز طيران', 'flight', 'flights', 'airfare', 'plane ticket'] },
  { id: 'hotel', aliases: ['فندق', 'فنادق', 'إقامة', 'سكن سياحي', 'hotel', 'hotels', 'accommodation'] },
  { id: 'travel', aliases: ['سفر', 'سياحة', 'وجهات سياحية', 'travel', 'trip', 'tourism', 'destination', 'things to do'] },
  { id: 'rating', aliases: ['تقييم', 'تقييمات', 'آراء', 'مراجعات', 'الأفضل', 'rating', 'ratings', 'reviews', 'best rated', 'top rated'] },
  { id: 'gold', aliases: ['ذهب', 'الذهب', 'gold'] },
  { id: 'result', aliases: ['نتيجة', 'مباراة', 'نتيجة المباراة', 'result', 'score', 'match'] },
  { id: 'winner', aliases: ['فاز', 'فوز', 'بطولة', 'لقب', 'متوج', 'won', 'winner', 'champion', 'title', 'victory'] },
  { id: 'capital', aliases: ['عاصمة', 'عاصمتها', 'capital'] },
  { id: 'founded', aliases: ['تأسس', 'تأسست', 'أُسس', 'أنشئ', 'انشئ', 'founded', 'established', 'created'] },
  { id: 'geo-jerusalem', aliases: ['القدس', 'قدس', 'jerusalem'] },
  { id: 'geo-gaza', aliases: ['غزة', 'غزه', 'gaza'] },
  { id: 'geo-nablus', aliases: ['نابلس', 'nablus'] },
  { id: 'geo-hebron', aliases: ['الخليل', 'خليل', 'hebron'] },
  { id: 'geo-jenin', aliases: ['جنين', 'jenin'] },
  { id: 'geo-tulkarm', aliases: ['طولكرم', 'tulkarm'] },
  { id: 'geo-bethlehem', aliases: ['بيت لحم', 'bethlehem'] },
  { id: 'geo-palestine', aliases: ['فلسطين', 'فلسطيني', 'palestine', 'palestinian'] },
  { id: 'geo-egypt', aliases: ['مصر', 'مصري', 'egypt', 'egyptian'] },
  { id: 'geo-cairo', aliases: ['القاهرة', 'قاهره', 'cairo'] },
  { id: 'geo-turkey', aliases: ['تركيا', 'تركي', 'turkey', 'turkiye', 'turkish'] },
  { id: 'geo-syria', aliases: ['سوريا', 'سوري', 'syria', 'syrian'] },
  { id: 'geo-damascus', aliases: ['دمشق', 'damascus'] },
  { id: 'geo-jordan', aliases: ['الأردن', 'اردن', 'jordan', 'jordanian'] },
  { id: 'geo-amman', aliases: ['عمان', 'amman'] },
  { id: 'geo-lebanon', aliases: ['لبنان', 'لبناني', 'lebanon', 'lebanese'] },
  { id: 'geo-beirut', aliases: ['بيروت', 'beirut'] },
  { id: 'geo-saudi', aliases: ['السعودية', 'سعودي', 'saudi arabia', 'saudi'] },
  { id: 'geo-riyadh', aliases: ['الرياض', 'riyadh'] },
  { id: 'geo-emirates', aliases: ['الإمارات', 'امارات', 'uae', 'emirates'] },
  { id: 'geo-dubai', aliases: ['دبي', 'dubai'] },
  { id: 'geo-qatar', aliases: ['قطر', 'قطري', 'qatar', 'qatari'] },
  { id: 'geo-doha', aliases: ['الدوحة', 'دوحه', 'doha'] },
  { id: 'geo-kuwait', aliases: ['الكويت', 'كويت', 'kuwait'] },
  { id: 'geo-iraq', aliases: ['العراق', 'عراقي', 'iraq', 'iraqi'] },
  { id: 'geo-baghdad', aliases: ['بغداد', 'baghdad'] },
  { id: 'geo-yemen', aliases: ['اليمن', 'يمني', 'yemen', 'yemeni'] },
  { id: 'geo-iran', aliases: ['إيران', 'ايران', 'iran', 'iranian'] },
  { id: 'geo-america', aliases: ['أمريكا', 'امريكا', 'امريكي', 'america', 'usa', 'american'] },
  { id: 'geo-europe', aliases: ['أوروبا', 'اوروبا', 'europe', 'european'] },
  { id: 'geo-china', aliases: ['الصين', 'صيني', 'china', 'chinese'] },
  { id: 'geo-russia', aliases: ['روسيا', 'روسي', 'russia', 'russian'] },
  { id: 'geo-britain', aliases: ['بريطانيا', 'بريطاني', 'britain', 'uk', 'british'] },
  { id: 'geo-france', aliases: ['فرنسا', 'فرنسي', 'france', 'french'] },
  { id: 'geo-germany', aliases: ['ألمانيا', 'المانيا', 'germany', 'german'] },
  { id: 'geo-japan', aliases: ['اليابان', 'ياباني', 'japan', 'japanese'] },
  { id: 'geo-india', aliases: ['الهند', 'هندي', 'india', 'indian'] },
  { id: 'geo-pakistan', aliases: ['باكستان', 'باكستاني', 'pakistan', 'pakistani'] },
  { id: 'geo-morocco', aliases: ['المغرب', 'مغربي', 'morocco', 'moroccan'] },
  { id: 'geo-algeria', aliases: ['الجزائر', 'جزائري', 'algeria', 'algerian'] },
  { id: 'geo-tunisia', aliases: ['تونس', 'تونسي', 'tunisia', 'tunisian'] },
  { id: 'geo-libya', aliases: ['ليبيا', 'ليبي', 'libya', 'libyan'] },
  { id: 'geo-sudan', aliases: ['السودان', 'سوداني', 'sudan', 'sudanese'] },
]

function baseToken(t) {
  const s = String(t || '')
  const long = s.replace(/^(وال|فال|بال|كال|ال)/, '')
  if (long !== s) return long || s
  // واو العطف المفردة تُجرّد فقط إن بقيت كلمة ذات معنى (≥3 أحرف): «وقع» لا تصبح «قع»
  return s.startsWith('و') && s.length > 3 ? s.slice(1) : s
}

const CONCEPT_TOKEN_TO_ID = new Map()
const CONCEPT_TERMS = new Map()
for (const g of CONCEPT_GROUPS) {
  const terms = [...new Set((g.aliases || []).map((a) => normAr(String(a).trim())).filter(Boolean))]
  CONCEPT_TERMS.set(g.id, terms)
  for (const term of terms) {
    if (!term.includes(' ')) {
      CONCEPT_TOKEN_TO_ID.set(term, g.id)
      CONCEPT_TOKEN_TO_ID.set(baseToken(term), g.id)
    }
  }
}

/** مفتاح مفهوم لكلمة: مرادفاتها كلها تعود لنفس المفهوم. */
function conceptKeyForToken(t) {
  const raw = String(t || '')
  const b = baseToken(raw)
  return CONCEPT_TOKEN_TO_ID.get(b) || CONCEPT_TOKEN_TO_ID.get(raw) || b
}

function conceptKeysForTokens(tokens) {
  return [...new Set((tokens || []).map((t) => conceptKeyForToken(t)).filter((k) => k && k.length >= 2))]
}

/** هل يذكر النص هذا المفهوم بأي مرادف عربي/إنجليزي له؟ */
function textHasConcept(text, key) {
  const nt = normAr(text)
  if (!nt || !key) return false
  const stripped = nt.replace(/(^|\s)(وال|فال|بال|كال|ال)/g, '$1')
  const aliases = CONCEPT_TERMS.get(key) || [key]
  return aliases.some((a) => {
    const aa = normAr(a)
    return nt.includes(aa) || stripped.includes(aa) || (aa.length >= 4 && nt.includes(baseToken(aa)))
  })
}

/**
 * تغطية دلالية: نسبة مفاهيم السؤال المميزة التي يذكرها النص بأي مرادف لها.
 * المفاهيم العامة (أحدث/إصدار/تاريخ/سكان كنية) تُستبعد من المقام حتى لا
 * ترفع درجةَ مصدرٍ لا يذكر الكيان نفسه — ويبقى احتياطيًا إن لم يبقَ غيرها.
 */
export function conceptCoverageScore(text, queryTokens) {
  const allKeys = conceptKeysForTokens(queryTokens)
  const distinctive = allKeys.filter((k) => !GENERIC_CONCEPTS.has(k) && !GENERIC_intent_TOKENS.has(k) && !GENERIC_intent_TOKENS.has(baseToken(k)) && !GENERIC_intent_TOKENS.has(`ال${k}`))
  const keys = distinctive.length ? distinctive : allKeys
  if (!keys.length) return 0
  let hit = 0
  for (const k of keys) if (textHasConcept(text, k)) hit += 1
  return hit / keys.length
}

/**
 * توسعات دلالية تُحقن في الصياغات الأولى حتى تعمل المنصات بلا نموذج:
 * استعلام إنجليزي كامل بالكيان نفسه («Nablus population census statistics»)
 * لا خليط عربي/إنجليزي يربك المحركات، وعند غياب ترجمة الكيان يُبقى الأصلي معها.
 */
function semanticExpansionTerms(part, kwInput) {
  const kw = kwInput || keywordQuery(part)
  const keys = conceptKeysForTokens(tokensOf(part))
  const keySet = new Set(keys)
  const enFor = (id) => (CONCEPT_TERMS.get(id) || []).find((a) => /[a-z]/i.test(a)) || ''
  const geoEn = [...new Set(keys.filter((k) => k.startsWith('geo-')).map(enFor).filter(Boolean))]
  const out = []
  const add = (s) => { const clean = String(s || '').trim(); if (clean && !out.includes(clean)) out.push(clean) }
  if (keySet.has('windows')) add('Windows latest version release date official')
  if (keySet.has('android')) add('Android latest version release date official')
  if (keySet.has('iphone')) add('iPhone latest version release date official')
  if (keySet.has('population')) add(geoEn.length ? `${geoEn.join(' ')} population census statistics` : `${kw} population census statistics official`)
  if (keySet.has('earthquake')) add(geoEn.length ? `${geoEn.join(' ')} earthquake death toll casualties date` : `${kw} earthquake death toll casualties`)
  else if (keySet.has('hurricane')) add(geoEn.length ? `${geoEn.join(' ')} hurricane deaths casualties date` : `${kw} hurricane deaths casualties`)
  if (keySet.has('death') && !keySet.has('earthquake') && !keySet.has('hurricane')) add(`${kw} death toll victims injured`)
  if (keySet.has('gold')) add(geoEn.length ? `${geoEn.join(' ')} gold price today` : `${kw} gold price today`)
  else if (keySet.has('price')) add(geoEn.length ? `${geoEn.join(' ')} price today` : `${kw} price today official`)
  if (keySet.has('result')) add(geoEn.length ? `${geoEn.join(' ')} match result score` : `${kw} match result score`)
  if (keySet.has('capital')) add(geoEn.length ? `${geoEn.join(' ')} capital city` : `${kw} capital city`)
  if (keySet.has('founded')) add(geoEn.length ? `${geoEn.join(' ')} founded established date` : `${kw} founded established date`)
  if (keySet.has('latest') && keySet.has('release') && !keySet.has('windows') && !keySet.has('android') && !keySet.has('iphone')) add(`${kw} latest version release date`)
  if (keySet.has('restaurant')) add(geoEn.length ? `${geoEn.join(' ')} best restaurants reviews ratings` : `${kw} أفضل المطاعم تقييمات وآراء الزوار`)
  if (keySet.has('flight')) add(geoEn.length ? `cheap flights to ${geoEn.join(' ')} booking price comparison` : `${kw} حجز طيران بأرخص الأسعار مقارنة شاملة`)
  if (keySet.has('hotel')) add(geoEn.length ? `${geoEn.join(' ')} best hotels reviews booking prices` : `${kw} أفضل الفنادق تقييمات الزوار وحجز`)
  if (keySet.has('travel') && !keySet.has('flight') && !keySet.has('hotel')) add(geoEn.length ? `${geoEn.join(' ')} travel guide best places to visit itinerary` : `${kw} دليل سفر أفضل الأماكن والأنشطة`)
  return out
}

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
  // لا حد مصطنع ضيق: حتى 10 أجزاء (مدن/كيانات) بدل 4 — كلها بلا قيود نطاقات
  return [...parts].map((p) => sanitizeSearchQuery(p)).filter((p) => p.length >= 3).slice(0, 10)
}

/** صياغات بحث بديلة لجزء واحد: أصلية، كلمات مفتاحية، رقم/سنة، إنجليزية تقريبية. */
export function queryVariants(part) {
  const p = sanitizeSearchQuery(part)
  const out = []
  const push = (s) => {
    const clean = sanitizeSearchQuery(s)
    if (clean && !out.includes(clean)) out.push(clean)
  }
  push(p)
  const kw = keywordQuery(p)
  // صياغات دلالية مرادفة/إنجليزية أولًا: المنصات تفهم المعنى لا حروف السؤال فقط
  for (const exp of semanticExpansionTerms(p, kw)) push(exp)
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
  // حتى 6 صياغات: أصلية + دلالية إنجليزية + عربية (تُستخدم الأولى في البحث العادي)
  return out.slice(0, 6)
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

/** درجة مصدر مرجّحة بالنوع والحداثة والسنة — بالمفاهيم ومرادفاتها لا بالحروف. */
export function sourceWeightForTest(source, queryTokens, intents) { return sourceWeight(source, queryTokens, intents) }
function sourceWeight(source, queryTokens, intents) {
  let w = conceptCoverageScore(`${source.title || ''} ${source.notes || ''}`, queryTokens)
  // عنوان يذكر مفاهيم السؤال (بأي لغة/مرادف) يتفوّق على مقال عام («زلزال»)
  const queryKeys = conceptKeysForTokens(queryTokens || [])
  const titleHit = queryKeys.filter((k) => textHasConcept(source.title || '', k)).length
  if (titleHit >= Math.max(2, Math.ceil(queryKeys.length * 0.5))) w += 0.25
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
  // ويكيبيديا بعنوان لا يطابق أي كلمة من السؤال («القرن 21» لزلزال) تُعاقب بشدة
  // حتى لا تتصدر مقالات غريبة نتائجَ مواقعَ حقيقية مطابقة
  const isWiki = /wikipedia\.org/i.test(source.host || '') || source.kind === 'encyclopedia'
  if (isWiki && !titleHit) w -= 0.6
  // فيديو (يوتيوب/تيك توك...) لا يبنى عليه اقتباس: يتأخر بشدة أمام الصفحات النصية
  if (/(^|\.)(youtube\.com|youtu\.be|tiktok\.com|instagram\.com|facebook\.com|vimeo\.com)$/i.test(source.host || '')) w -= 0.35
  // مكافأة المواقع الرسمية/الموسوعات المعروفة قليلًا (ويكيبيديا فقط عند مطابقة العنوان)
  const official = /(^|\.)gov\.|\.gov\b|wikipedia\.org|britannica|un\.org|who\.int|worldbank\.org|pcbs\.gov/i.test(source.host || '')
  if (official && (!isWiki || titleHit > 0)) w += 0.05
  // جوجل افتراضيًا أولًا: نتائج Google (CSE الرسمي/الأخبار/عنصر الصفحة) تتقدم عند تساوي الصلة
  if (source.kind === 'googlecse' || source.kind === 'googlecse-dom') w += 0.12
  else if (source.kind === 'googlenews' && (intents.includes('news') || intents.includes('fresh'))) w += 0.12
  return Math.max(0, Math.min(1, w))
}

const GENERIC_intent_TOKENS = new Set([
  'احدث', 'اخر', 'اخير', 'اصدار', 'اصداره', 'نسخه', 'تاريخ', 'متي', 'وقع', 'وقعت', 'عدد', 'سكان', 'كم', 'سعر', 'اسعار',
  'نتيجه', 'فاز', 'خسر', 'تعادل', 'اهداف', 'مباراه', 'اليوم', 'الان', 'حاليا', 'جديد', 'حديث', 'الفرق', 'مقارنه', 'بين',
  'قارن', 'ما', 'هو', 'هي', 'من', 'في', 'علي', 'عن', 'الي', 'سبب', 'اسباب', 'تعريف', 'اهميه', 'انواع', 'خصائص', 'معلومات', 'بحث',
  'رسمي', 'رسميه', 'يقطن', 'يقطنون', 'يسكن', 'يسكنون', 'يعيش', 'يعيشون', 'يقيم', 'يقيمون', 'تقطن', 'تسكن', 'تعيش', 'وفق', 'حسب',
  'مصدر', 'تفاصيل', 'تطورات', 'اخبار', 'خبر', 'ارقام', 'بيانات', 'وجهات', 'متعارضه', 'جوانب',
  'statistics', 'census', 'official', 'data', 'information', 'overview', 'facts', 'history', 'background',
])

const GENERIC_CONCEPTS = new Set(['latest', 'release', 'date', 'population', 'price', 'death', 'result', 'rating', 'restaurant', 'flight', 'hotel', 'travel'])

/** المفاهيم المميزة في الاستعلام (بلد/مدينة/منتج/اسم) دون مفاهيم النية العامة. */
export function distinctiveConceptKeys(tokens) {
  return conceptKeysForTokens(tokens || []).filter((k) => !GENERIC_CONCEPTS.has(k) && !GENERIC_intent_TOKENS.has(k) && !GENERIC_intent_TOKENS.has(baseToken(k)) && !GENERIC_intent_TOKENS.has(`ال${k}`))
}

/**
 * عتبة قبول دلالية: يشترط أن يذكر المصدر مفهومًا مميزًا من السؤال الفعلي
 * (مدينة/منتج/اسم) **بأي مرادف أو ترجمة له** — لا الحروف نفسها. «Gaza
 * population» تفي سؤال «عدد سكان غزة»، و«Windows release» تفي «أحدث إصدار
 * ويندوز»، بينما أخبار iOS (بلا مفهوم ويندوز) ومدينة أخرى (بلا مفهوم نابلس)
 * تُرفض. `gateTokens` (افتراضيًا queryTokens) هي كلمات السؤال الأصلي التي
 * تُبنى عليها البوابة، بينما تُقيَّم الدرجة بـqueryTokens الموسّعة دلاليًا.
 */
export function passesRelevance(source, queryTokens, intents, minScore = 0.12, gateTokens) {
  // مصادر مباشرة (طقس/عملات/وقت) تُقبل دائمًا
  if (['weather', 'currency', 'time'].includes(source.kind)) return true
  const text = `${source.title || ''} ${source.notes || ''}`
  const gateKeys = conceptKeysForTokens(gateTokens || queryTokens || [])
  const namedKeys = gateKeys.filter((k) => k.startsWith('geo-') || (!CONCEPT_TERMS.has(k) && !GENERIC_intent_TOKENS.has(k)))
  const topicKeys = gateKeys.filter((k) => CONCEPT_TERMS.has(k) && !GENERIC_CONCEPTS.has(k))
  // عند وجود كيان جغرافي/منتج صريح يجب ذكره نفسه — لا تفي كلمات عامة مضافة
  // («أحدث التطورات»، «تفاصيل»، «مصدر») بوابةَ سؤالٍ عن نابلس مثلًا.
  const tier1Keys = gateKeys.filter((k) => k.startsWith('geo-') || k === 'windows' || k === 'android' || k === 'iphone')
  const requiredKeys = tier1Keys.length ? tier1Keys : (namedKeys.length ? namedKeys : topicKeys)
  if (requiredKeys.length && !requiredKeys.some((k) => textHasConcept(text, k))) return false
  // ويكيبيديا تحديدًا: عند وجود مكان/منتج في السؤال يجب أن يظهر مفهومه في
  // عنوان المقال نفسه — مقال «القرن 21» يذكر سوريا في متنه لكنه ليس مصدرًا عنها
  const isWikiSrc = /wikipedia\.org/i.test(source.host || '') || source.kind === 'encyclopedia'
  if (isWikiSrc && tier1Keys.length && !gateKeys.some((k) => textHasConcept(source.title || '', k))) return false
  const score = sourceWeight(source, queryTokens, intents)
  return score >= minScore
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
    // أفضل مصدر يغطي هذا الجزء تحديدًا بمفاهيمه ومرادفاتها (عنوانه أو نصّه)
    let best = null
    let bestScore = -1
    for (const m of byScore) {
      const s = conceptCoverageScore(`${m.title || ''} ${m.notes || ''}`, pt)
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

/**
 * استخراج أدلة مركزة من نص صفحة مجلوبة: أفضل الجمل/الفقرات بمفاهيم السؤال
 * (وبأرقامها عند الأسئلة الرقمية) بدل أول النص الذي قد لا يحوي الجواب أصلًا.
 */
export function extractEvidence(text, queryTokens, intents = [], maxChars = 900) {
  const raw = String(text || '')
  if (!raw.trim()) return ''
  const chunks = raw.split(/(?<=[.!؟?\n])\s+|\n+/).map((s) => s.replace(/\s+/g, ' ').trim()).filter((s) => s.length >= 25)
  if (!chunks.length) return raw.replace(/\s+/g, ' ').trim().slice(0, maxChars)
  const scored = chunks.map((c, i) => {
    let s = conceptCoverageScore(c, queryTokens) * 2
    if ((intents.includes('stats') || intents.includes('event')) && (hasNumber(c) || extractNumbersDates(c).dates.length)) s += 0.6
    return { c, i, s }
  }).filter((x) => x.s > 0)
  const pool = (scored.length ? scored : chunks.map((c, i) => ({ c, i, s: 0 })))
    .sort((a, b) => b.s - a.s || a.i - b.i).slice(0, 3).sort((a, b) => a.i - b.i)
  let out = ''
  for (const x of pool) {
    const piece = out ? `${out} ${x.c}` : x.c
    if (piece.length > maxChars) break
    out = piece
  }
  return (out || pool[0]?.c || '').slice(0, maxChars)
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
  const term = sanitizeSearchQuery(q)
  if (!term) return null
  try {
    const data = await http.getJSON(`${apiBase()}/api/search?q=${encodeURIComponent(term)}&engine=all&lang=ar`, { signal, timeoutMs: 30000 })
    const items = Array.isArray(data?.items) ? data.items : []
    if (!items.length) return null
    const lines = items.map((it) => `- ${it.title}${it.snippet ? ` — ${it.snippet}` : ''}${it.publishedDate ? ` (${it.publishedDate})` : ''} (${it.url})`)
    return {
      kind: 'web-all',
      title: `بحث شامل — ${term}`.slice(0, 120),
      notes: lines.join('\n'),
      sources: items.map((it) => {
        let host = String(it.host || '').trim()
        if (!host) { try { host = new URL(it.url).hostname } catch { host = 'web' } }
        return { title: it.title, url: it.url, host, via: it.via || it.engine || '' }
      }),
    }
  } catch { return null }
}

/** بحث Bing News العام عبر الخادم — نتائج عربية حقيقية لكل النطاقات، بلا مفتاح. */
async function bingNewsViaServer(q, { signal } = {}) {
  const term = sanitizeSearchQuery(q)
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
        let host = String(it.host || '').trim()
        if (!host) { try { host = new URL(it.url).hostname } catch { host = 'bing.com' } }
        return { title: it.title, url: it.url, host }
      }),
    }
  } catch { return null }
}

async function searxngViaServer(q, { signal } = {}) {
  const term = sanitizeSearchQuery(q)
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
        let host = String(it.host || '').trim()
        if (!host) { try { host = new URL(it.url).hostname } catch { host = 'searxng' } }
        return { title: it.title, url: it.url, host }
      }),
    }
  } catch { return null }
}

export async function searxngDirect(q, { signal } = {}) {
  const term = sanitizeSearchQuery(q)
  if (!term) return null
  const fetchBase = async (base) => {
    if (signal?.aborted) return []
    // صفحات 1..3 بالتوازي من نفس النسخة (بلا سقف صفحة أولى) مع إزالة التكرار
    const fetchPage = async (pageno) => {
      try {
        // categories=general فقط: فئة news معطلة في نسخ كثيرة فترجع فارغة رغم عمل النسخة
        const url = `${base}/search?q=${encodeURIComponent(term)}&format=json&language=ar&categories=general&pageno=${pageno}`
        const res = await http.fetch(url, { signal, timeoutMs: 9000, headers: { Accept: 'application/json' } })
        if (!/json/i.test(res.contentType || '')) return []
        const data = JSON.parse(res.body)
        const results = Array.isArray(data?.results) ? data.results : []
        return results.filter((r) => /^https?:\/\//i.test(String(r.url || ''))).slice(0, 25)
          .map((r) => ({ title: String(r.title || r.url), url: String(r.url), snippet: String(r.content || r.snippet || ''), engine: String(r.engine || '') }))
      } catch { return [] }
    }
    const pages = await Promise.all([1, 2, 3].map((p) => fetchPage(p)))
    const seen = new Set()
    const merged = []
    for (const page of pages) {
      for (const it of page) {
        const key = it.url.toLowerCase()
        if (seen.has(key)) continue
        seen.add(key)
        merged.push(it)
        if (merged.length >= 60) return merged
      }
    }
    return merged
  }
  // عدة نسخ بالتوازي ودمج بالتناوب: نسخ مختلفة بمحركات داخلية مختلفة ونطاقات مختلفة
  const collect = async (bases) => {
    const sets = (await Promise.all(bases.map(fetchBase))).filter((a) => a.length)
    const seen = new Set()
    const items = []
    const maxLen = sets.reduce((m, a) => Math.max(m, a.length), 0)
    for (let rank = 0; rank < maxLen; rank++) {
      for (const set of sets) {
        const it = set[rank]
        const key = String(it?.url || '').trim().toLowerCase()
        if (!it || !key || seen.has(key)) continue
        seen.add(key)
        items.push(it)
      }
    }
    return items
  }
  let items = await collect(SEARXNG_PUBLIC.slice(0, 4))
  if (items.length < 3 && SEARXNG_PUBLIC.length > 4) {
    const rest = await collect(SEARXNG_PUBLIC.slice(4))
    const seen = new Set(items.map((it) => it.url.toLowerCase()))
    items = [...items, ...rest.filter((it) => !seen.has(it.url.toLowerCase()))]
  }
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
}

/**
 * بحث ويب عام عبر خادم التطبيق: DuckDuckGo Lite أولًا (فهرس ويب حقيقي لكل النطاقات
 * والمواضيع)، ثم DuckDuckGo Instant احتياطًا — تجاوز CORS عند الحاجة.
 */
async function serverSearch(q, { signal } = {}) {
  const term = sanitizeSearchQuery(q)
  if (!term) return null
  const fetchItems = async (engineParam) => {
    const suffix = engineParam ? `&engine=${engineParam}` : ''
    const data = await http.getJSON(`${apiBase()}/api/search?q=${encodeURIComponent(term)}${suffix}&lang=ar`, { signal, timeoutMs: 18000 })
    return Array.isArray(data?.items) ? data.items.filter((it) => /^https?:\/\//i.test(String(it?.url || ''))) : []
  }
  let items = []
  try { items = await fetchItems('ddglite') } catch { /* جرّب Instant أدناه */ }
  if (!items.length) {
    try { items = await fetchItems('') } catch { return null }
  }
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
}

/**
 * DuckDuckGo Lite مباشرة من المتصفح (شبكة المستخدم المنزلية أقل حظرًا من مراكز
 * البيانات): فهرس ويب حقيقي لكل النطاقات مع فك روابط uddg إلى وجهتها الحقيقية.
 * عند حظر CORS أو تحدي الروبوت يعود null بصمت وتكمل بقية المنصات.
 */
export async function ddgLiteDirect(q, { signal } = {}) {
  const term = sanitizeSearchQuery(q)
  if (!term) return null
  try {
    const items = []
    const seen = new Set()
    const parseHtml = (html) => {
    const anchorRe = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi
    let m
    // eslint-disable-next-line no-cond-assign
    while ((m = anchorRe.exec(html)) && items.length < 60) {
      if (!/result-link/i.test(m[0])) continue
      const title = String(m[2] || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim().slice(0, 200)
      let realUrl = String(m[1] || '').replace(/&amp;/g, '&').trim()
      try {
        const u = new URL(realUrl, 'https://lite.duckduckgo.com')
        const uddg = u.searchParams.get('uddg')
        if (uddg) {
          const decoded = decodeURIComponent(uddg)
          if (/^https?:\/\//i.test(decoded)) realUrl = decoded
        }
      } catch { /* keep original */ }
      if (!title || !/^https?:\/\//i.test(realUrl)) continue
      let host = ''
      try { host = new URL(realUrl).hostname } catch { continue }
      if (!host || /(^|\.)duckduckgo\.com$/i.test(host)) continue
      const key = realUrl.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      const tail = html.slice(anchorRe.lastIndex, anchorRe.lastIndex + 700)
      const snippet = String((/<td[^>]*class=["'][^"']*result-snippet[^"']*["'][^>]*>([\s\S]*?)<\/td>/i.exec(tail) || [])[1] || '')
        .replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim().slice(0, 420)
      items.push({ title, url: realUrl, snippet, host })
    }
    }
    // صفحات lite متعددة بالتوازي (بلا سقف صفحة أولى) مع إزالة التكرار بينها
    const fetchPage = async (offset) => {
      const suffix = offset > 0 ? `&s=${offset}` : ''
      const res = await http.fetch(`https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(term)}${suffix}`, {
        signal, timeoutMs: 12000, headers: { Accept: 'text/html,*/*' },
      })
      const html = String(res.body || '')
      if (res.status === 202 || /Unfortunately, bots use DuckDuckGo|complete the following challenge/i.test(html)) return ''
      if (res.status < 200 || res.status >= 300 || !html) return ''
      return html
    }
    const settled = await Promise.allSettled([0, 10, 20].map((o) => fetchPage(o)))
    for (const s of settled) {
      if (s.status === 'fulfilled' && s.value) parseHtml(s.value)
    }
    if (!items.length) return null
    const lines = items.map((it) => `- ${it.title}${it.snippet ? ` — ${it.snippet}` : ''} (${it.url})`)
    return {
      kind: 'web',
      title: `نتائج DuckDuckGo — ${term}`.slice(0, 120),
      notes: lines.join('\n'),
      sources: items.map((it) => ({ title: it.title, url: it.url, host: it.host })),
    }
  } catch { return null }
}

/**
 * روابط ويكيبيديا الخارجية للمقالات المطابقة: طريقة موثوقة لجلب المواقع الرسمية
 * (بلدية نابلس، الجهاز المركزي للإحصاء، صفحات الدعم الرسمية...) التي لا تظهر
 * غالبًا في نتائج محركات الأخبار العامة. تُستبعد الشبكات الاجتماعية.
 */
export async function wikiExternalLinksLookup(rawTerm, lang) {
  const term = sanitizeSearchQuery(rawTerm)
  if (!term) return null
  const api = `https://${lang === 'en' ? 'en' : 'ar'}.wikipedia.org/w/api.php`
  const kw = keywordQuery(term) || term
  const search = await http.getJSON(
    `${api}?action=query&list=search&srsearch=${encodeURIComponent(kw)}&srlimit=3&format=json&origin=*`,
    { timeoutMs: 12000 },
  ).catch(() => null)
  const titles = (Array.isArray(search?.query?.search) ? search.query.search : []).map((s) => s.title).filter(Boolean)
  if (!titles.length) return null
  const termTokens = tokensOf(term)
  const relevant = titles.filter((t) => termTokens.some((tok) => textHasConcept(t, conceptKeyForToken(tok))))
  const chosen = (relevant.length ? relevant : titles.slice(0, 1)).slice(0, 2)
  const data = await http.getJSON(
    `${api}?action=query&prop=extlinks&ellimit=200&titles=${encodeURIComponent(chosen.join('|'))}&format=json&origin=*`,
    { timeoutMs: 15000 },
  ).catch(() => null)
  const pages = Object.values(data?.query?.pages || {})
  const items = []
  const seen = new Set()
  const skipHost = /(^|\.)(wikipedia|wikimedia)\.org$|(^|\.)(facebook|twitter|x|instagram|youtube|linkedin|tiktok)\.com$|^www\.google\./i
  for (const page of pages) {
    for (const link of page?.extlinks || []) {
      const url = String(link?.['*'] || link?.url || '').trim()
      if (!/^https?:\/\//i.test(url)) continue
      let host = ''
      try { host = new URL(url).hostname } catch { continue }
      if (!host || skipHost.test(host)) continue
      const key = url.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      let label = host
      try {
        const path = decodeURIComponent(new URL(url).pathname).replace(/\/+$/, '')
        const last = path.split('/').filter(Boolean).slice(-2).join(' ')
        if (last) label = last.replace(/[_-]+/g, ' ').replace(/\.(php|asp|aspx|html?|htm)$/i, '').trim() || host
      } catch { /* keep host */ }
      if (label.length < 3) label = host
      items.push({
        title: `${page.title}: ${label}`.slice(0, 200),
        url,
        host,
        pageTitle: String(page.title || ''),
        label,
      })
      if (items.length >= 30) break
    }
    if (items.length >= 30) break
  }
  if (!items.length) return null
  const lines = items.map((it) => `- [${it.pageTitle}] رابط خارجي: ${it.label} (${it.url})`)
  return {
    kind: 'web',
    title: `روابط رسمية — ${term}`.slice(0, 120),
    notes: lines.join('\n'),
    sources: items.map((it) => ({ title: it.title, url: it.url, host: it.host })),
  }
}

/**
 * Wikipedia عبر الخادم ثم مباشرة: قبول مشروط بعنوان يطابق كلمة جوهرية من الاستعلام.
 * إن كان رد الخادم قويًا (صفحتان مطابقتان+) يُكتفى به؛ وإلا يُكمل بالبحث المباشر
 * الغني بالجمل ذات الصلة — ولا تُقبل أبدًا صفحات لا يطابق عنوانها السؤال
 * (كان غياب أي بديل يجعل مقالات غريبة مثل «القرن 21» نتائجَ زلزال).
 */
async function wikiViaServer(rawTerm, lang) {
  const term = sanitizeSearchQuery(rawTerm)
  const pageUrl = (p) => p.url || `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(String(p.title).replace(/ /g, '_'))}`
  const toResult = (pages) => ({
    kind: 'encyclopedia',
    title: term,
    notes: pages.map((p) => `- [${p.title}] ${String(p.extract || '').slice(0, 560)}`).join('\n'),
    sources: pages.map((p) => ({ title: `ويكيبيديا: ${p.title}`, url: pageUrl(p), host: `${lang}.wikipedia.org` })),
  })
  let accepted = []
  try {
    const data = await http.getJSON(
      `${apiBase()}/api/search?q=${encodeURIComponent(term)}&engine=wiki&lang=${lang === 'en' ? 'en' : 'ar'}`,
      { timeoutMs: 15000 },
    )
    const pages = Array.isArray(data?.pages) ? data.pages : []
    const termTokens = tokensOf(term)
    const isRelevantTitle = (p) => {
      const tt = tokensOf(p.title || '')
      // مطابقة مفاهيم: عنوان إنجليزي («Gaza») يفي كلمة عربية («غزة») والعكس
      return termTokens.some((t) => textHasConcept(p.title || '', conceptKeyForToken(t)) || tt.includes(t) || tt.some((x) => x.includes(t) || t.includes(x)))
    }
    // بلا إسقاط: كل الصفحات تدخل الحوض، والمطابقة عنوانيًا تُقدَّم أولًا فقط
    accepted = [...pages.filter(isRelevantTitle), ...pages.filter((p) => !isRelevantTitle(p))]
  } catch { /* مباشر بالأسفل */ }
  if (accepted.length >= 2) return toResult(accepted)
  const direct = await wikiLookup(term, lang).catch(() => null)
  if (direct?.notes) {
    if (!accepted.length) return direct
    const seen = new Set((direct.sources || []).map((s) => String(s.url || '').toLowerCase()))
    const extraPages = accepted.filter((p) => !seen.has(pageUrl(p).toLowerCase()))
    if (!extraPages.length) return direct
    return {
      kind: 'encyclopedia',
      title: term,
      notes: [direct.notes, ...extraPages.map((p) => `- [${p.title}] ${String(p.extract || '').slice(0, 560)}`)].join('\n'),
      sources: [...(direct.sources || []), ...extraPages.map((p) => ({ title: `ويكيبيديا: ${p.title}`, url: pageUrl(p), host: `${lang}.wikipedia.org` }))],
    }
  }
  return accepted.length ? toResult(accepted) : null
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
      .map((l) => sanitizeSearchQuery(l.replace(/^[-•*\d.)\s"]+/, '').replace(/["«»]+$/, '').trim()))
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
      const base = conceptCoverageScore(text, pt) >= 0.5
      if (!base) return false
      if (entityTokens.length) {
        // الكيان بمفهومه ومرادفاته/ترجمته لا بحروفه: Nablus تفي «نابلس»
        const hasEntity = entityTokens.some((t) => textHasConcept(text, conceptKeyForToken(t)))
        if (!hasEntity) return false
      }
      if (needNumber) {
        const numeric = hasNumber(m.notes) || extractNumbersDates(m.notes).dates.length > 0
        if (!numeric) return false
        // الرقم وحده لا يكفي: يجب أن يقع في سياق المفهوم المطلوب
        // (عدد سكان بجانب الرقم لأسئلة الإحصاء، لا سنة تاريخية عابرة في قرية مجاورة)
        if (intents?.includes('stats')) return textHasConcept(text, 'population')
        if (intents?.includes('event')) return textHasConcept(text, 'earthquake') || textHasConcept(text, 'death') || textHasConcept(text, 'hurricane')
        return true
      }
      return true
    })
    if (!hit) uncovered.push(idx)
  })
  return uncovered
}

/** هل يغطي هذا المصدر جزءًا محددًا من السؤال بمفهومه وسياقه الرقمي عند الحاجة؟ */
function sourceCoversPart(m, pt, intents) {
  const text = `${m.title || ''} ${m.notes || ''}`
  if (conceptCoverageScore(text, pt) < 0.5) return false
  const entityTokens = (pt || []).filter((t) => t.length >= 3 && !GENERIC_intent_TOKENS.has(baseToken(t)))
  if (entityTokens.length && !entityTokens.some((t) => textHasConcept(text, conceptKeyForToken(t)))) return false
  if (intents?.includes('stats') || intents?.includes('event')) {
    const numeric = hasNumber(m.notes) || extractNumbersDates(m.notes).dates.length > 0
    if (!numeric) return false
    if (intents.includes('stats')) return textHasConcept(text, 'population')
    return textHasConcept(text, 'earthquake') || textHasConcept(text, 'death') || textHasConcept(text, 'hurricane')
  }
  return true
}

/** أفضل N مصادر حتميًا: بالدرجة مع تنويع المضيفين (واحد لكل مضيف أولًا). */
function topDiverseSources(candidates, limit = SELECTED_SOURCES_LIMIT) {
  const sorted = [...(candidates || [])].sort((a, b) => (b.score || 0) - (a.score || 0))
  const picked = []
  const seen = new Set()
  const hostCount = new Map()
  const tryTake = (m, maxPerHost) => {
    const key = String(m.url || m.title || '').toLowerCase()
    if (!key || seen.has(key)) return
    const h = (m.host || 'unknown').toLowerCase()
    if ((hostCount.get(h) || 0) >= maxPerHost) return
    seen.add(key)
    hostCount.set(h, (hostCount.get(h) || 0) + 1)
    picked.push(m)
  }
  for (const maxPerHost of [1, 2, Infinity]) {
    for (const m of sorted) {
      if (picked.length >= limit) break
      tryTake(m, maxPerHost)
    }
    if (picked.length >= limit) break
  }
  return picked.slice(0, limit)
}

/**
 * اختيار أفضل 5 مصادر من حوض المرشحين الكبير: يعرضها النموذج الحالي (محلي/سحابي)
 * فيختار بالمعنى وتغطية الأجزاء والموثوقية، مع إصلاح حتمي لأي جزء غير مغطى
 * واحتياطي حتمي (الأعلى درجة بتنويع المضيفين) عند غياب النموذج أو بطئه.
 */
export async function selectBestFiveSources(candidates, { query, askModel, signal, timeoutMs = 20000, partTokens = [], intents = [], selectionLimit = 120 } = {}) {
  const pool = Array.isArray(candidates) ? candidates : []
  if (!pool.length) return []
  let selected = topDiverseSources(pool, SELECTED_SOURCES_LIMIT)
  if (typeof askModel === 'function' && pool.length > SELECTED_SOURCES_LIMIT && !signal?.aborted) {
    try {
      const list = pool.slice(0, Math.max(SELECTED_SOURCES_LIMIT, selectionLimit || 120))
      const lines = list.map((m, i) => {
        const snippet = String(m.notes || '').replace(/\s+/g, ' ').trim().slice(0, 110)
        return `${i + 1}. [${m.host || 'web'}] ${String(m.title || '').replace(/\s+/g, ' ').slice(0, 120)} — ${snippet}`
      })
      const sys = 'أنت محرّر أبحاث. اختر أفضل المصادر للإجابة عن سؤال المستخدم من القائمة المرقمة. فضّل المصادر الأصلية والرسمية والحديثة ذات الصلة المباشرة، وتجنّب التكرار والمضيف نفسه ما أمكن، وغطِّ كل أجزاء السؤال. أعد فقط أرقام الاختيارات مرتبة من الأفضل إلى الأضعف (حتى 5 أرقام)، دون أي شرح.'
      const usr = `السؤال: ${String(query || '').slice(0, 400)}\n\nالمصادر المرشحة:\n${lines.join('\n')}\n\nأعد أرقام أفضل ${SELECTED_SOURCES_LIMIT} مصادر فقط.`
      const text = await Promise.race([
        askModel(sys, usr),
        new Promise((_, reject) => setTimeout(() => reject(new Error('select-timeout')), timeoutMs)),
      ])
      if (signal?.aborted) throw new Error('aborted')
      const picks = []
      for (const mm of String(text || '').matchAll(/\d{1,3}/g)) {
        const c = list[Number(mm[0]) - 1]
        if (c && !picks.includes(c)) picks.push(c)
        if (picks.length >= SELECTED_SOURCES_LIMIT) break
      }
      if (picks.length) selected = picks
    } catch { /* احتياطي حتمي أدناه */ }
  }
  // إصلاح تغطية: أي جزء من السؤال لا تغطيه الاختيارات يُستبدل به أفضل مرشح له
  if (partTokens.length && selected.length) {
    const uncovered = findUncoveredParts(selected, partTokens, intents)
    for (const idx of uncovered) {
      const pt = partTokens[idx]
      const sortedPool = [...pool].sort((a, b) => (b.score || 0) - (a.score || 0))
      const best = sortedPool.find((c) => !selected.includes(c) && sourceCoversPart(c, pt, intents))
      if (!best) continue
      if (selected.length < SELECTED_SOURCES_LIMIT) selected.push(best)
      else selected[selected.length - 1] = best
    }
  }
  if (selected.length < SELECTED_SOURCES_LIMIT) {
    for (const c of topDiverseSources(pool, SELECTED_SOURCES_LIMIT * 2)) {
      if (!selected.includes(c)) selected.push(c)
      if (selected.length >= SELECTED_SOURCES_LIMIT) break
    }
  }
  return selected.slice(0, SELECTED_SOURCES_LIMIT)
}

/**
 * يفكّك حزم المنصات إلى مصادر منفردة بروابطها الحقيقية: كل سطر يُربط بمصدره
 * بسطره بالمطابقة بالرابط داخل النص أولًا، ثم بالعنوان بين قوسين (ويكيبيديا)،
 * ثم بترتيب السطر في الحزمة. المضيف يُشتق دائمًا من الرابط نفسه — كان كل سطر
 * يُنسب لأول مصدر في الحزمة فتُحسب نطاقات مختلفة مضيفًا واحدًا وتُسقط روابطها.
 */
export function flattenCollectedResults(list) {
  const out = []
  for (const r of list || []) {
    if (!r) continue
    const srcs = Array.isArray(r.sources) ? r.sources : []
    const byUrl = new Map()
    for (const s of srcs) if (s?.url) byUrl.set(String(s.url).toLowerCase(), s)
    const noteLines = String(r.notes || '').split('\n').filter(Boolean)
    const isDirect = ['weather', 'time', 'currency'].includes(r.kind)
    noteLines.forEach((line, idx) => {
      const cleanLine = line.replace(/^-\s*/, '')
      const urlInLine = cleanLine.match(/\((https?:\/\/[^)\s]+)\)/)?.[1] || ''
      const bracketTitle = cleanLine.match(/^\[([^\]]+)\]/)?.[1] || ''
      const normBracket = bracketTitle ? normAr(bracketTitle).replace(/^ويكيبيديا:\s*/, '') : ''
      const matched = bracketTitle ? srcs.find((s) => {
        const st = normAr(s.title || '').replace(/^ويكيبيديا:\s*/, '')
        return st && normBracket && (st.includes(normBracket) || normBracket.includes(st))
      }) : null
      const byLineUrl = urlInLine ? byUrl.get(urlInLine.toLowerCase()) : null
      const src = byLineUrl || matched || (urlInLine ? {} : (isDirect ? srcs[0] : srcs[idx])) || {}
      let title = ''
      if (bracketTitle) title = src.title || `ويكيبيديا: ${bracketTitle}`
      else if (byLineUrl?.title) title = byLineUrl.title
      else if (matched?.title) title = matched.title
      else {
        const prefix = cleanLine.split(/\s+—\s+/)[0].trim()
        title = (prefix && prefix.length < 180 && prefix !== cleanLine) ? prefix : (r.title || prefix)
      }
      const url = urlInLine || src.url || ''
      let host = ''
      // مضيف المصدر المطابق أولًا (اسم ناشر أخبار Google مثلًا بدل news.google.com)
      if (byLineUrl?.host) host = byLineUrl.host
      else if (url) { try { host = new URL(url).hostname } catch { host = src.host || '' } } else host = src.host || ''
      out.push({
        title: String(title || r.title || host || 'مصدر ويب').slice(0, 220),
        url,
        host,
        notes: cleanLine,
        kind: byLineUrl?.via || src?.via || r.kind,
      })
    })
    if (!noteLines.length && r.notes) {
      out.push({ title: r.title, url: srcs[0]?.url || '', host: srcs[0]?.host || '', notes: r.notes, kind: r.kind })
    }
  }
  return out
}

export async function deepWebSearch(query, options = {}) {
  const { signal, deep = false, maxSources = 16, askModel, selectionLimit = 120 } = options
  const q = sanitizeSearchQuery(query)
  if (!q) return null
  if (signal?.aborted) return null

  // كاش لحظي فقط (10 ثوانٍ): نفس الاستعلام حرفيًا خلال لحظات يرجع فورًا بلا شبكة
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

  // تفكيك النتائج إلى مصادر منفردة بروابطها الحقيقية: flattenCollectedResults (أعلاه)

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
      // منصات متميزة فقط (الموحّد خادميًا يضم Bing/SearXNG/DDG/Lite داخليًا،
      // فلا نكرر نداءات الخادم لكل صياغة ونخنق المحركات) + مباشر من المتصفح
      const tasks = [
        platformTask('web-all', () => unifiedViaServer(v, { signal })),
        platformTask('searxng-direct', () => searxngDirect(v, { signal })),
        platformTask('ddglite-direct', () => ddgLiteDirect(v, { signal })),
        platformTask('wiki-ar', () => wikiViaServer(v, 'ar')),
        platformTask('wiki-en', () => wikiViaServer(v, 'en')),
        platformTask('wiki-ext-ar', () => wikiExternalLinksLookup(v, 'ar')),
        platformTask('wiki-ext-en', () => wikiExternalLinksLookup(v, 'en')),
        platformTask('ddg', () => ddgLookup(v, { signal })),
      ]
      if (intents.includes('book')) tasks.push(platformTask('books', () => bookLookup(v)))
      if (intents.includes('news') || intents.includes('fresh') || intents.includes('sports') || intents.includes('event')) {
        tasks.push(platformTask('news', () => newsLookup(v, { signal })))
      }
      const settled = await Promise.all(tasks)
      for (const s of settled) if (s?.notes) collected.push(s)
    }))
  }

  // مخطّط النموذج الذاتي: يبدأ فورًا بالتوازي مع بحث أجزاء السؤال الفعلي (لا يعطّل
  // البحث ولا يحتكر البداية) — سؤال المستخدم الحقيقي يُبحث أولًا دائمًا، ثم تُضاف
  // استعلامات النموذج الديناميكية (محليًا كان النموذج أم سحابيًا) لنفس الجولة.
  const directOnly = isWeatherQ || wantsTimeInfo(q) || wantsCurrencyInfo(q)
  const modelPlansPromise = directOnly
    ? Promise.resolve([])
    : planWithModel(q, askModel, { signal, timeoutMs: deep ? 18000 : 12000 }).catch(() => [])
  const deterministicParts = [...new Set([clean, ...parts].map((p) => sanitizeSearchQuery(p)).filter(Boolean))]
  if (directOnly) {
    const direct = await directPromise
    if (direct.length) {
      for (const d of direct) collected.push(d)
      const flat = flattenCollectedResults(collected)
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
    ...deterministicParts.map((p) => searchPart(p)),
  ])
  if (signal?.aborted) return null

  // استعلامات النموذج (محلي/سحابي) تُضاف الآن بنفس المنصات — ديناميكية من السؤال الفعلي
  const modelPlans = await modelPlansPromise
  for (const mp of modelPlans) plansUsed.push(mp)
  const extraModelParts = [...new Set(modelPlans.map((p) => sanitizeSearchQuery(p)).filter(Boolean))]
    .filter((p) => !deterministicParts.includes(p))
  if (extraModelParts.length && !budgetExceeded() && !signal?.aborted) {
    await Promise.all(extraModelParts.map((p) => searchPart(p)))
  }
  if (signal?.aborted) return null

  // التقييم الدلالي: كلمات السؤال الأصلي + أجزائه + استعلامات النموذج (مرادفات/
  // ترجمات ديناميكية) — تُقيَّم بها الدرجة، وتبقى البوابة على كلمات السؤال الأصلي
  // بمفاهيمها حتى لا تمرّر كلمات مخطط عامة مصدرًا لا علاقة له بالسؤال.
  const semanticTokens = [...new Set([
    ...queryForTokens,
    ...parts.flatMap((p) => tokensOf(p)),
    ...modelPlans.flatMap((p) => tokensOf(p)),
  ])]

  // مواقع رسمية حسب الموضوع (بالتوازي مع ما سبق عبر officialLookup الخفيفة)
  if (!budgetExceeded() && !signal?.aborted) {
    const off = await officialLookup(clean, intents).catch(() => null)
    if (off?.notes) collected.push(off)
  }

  // تقييم الصلة: هل تغطي النتائج كل أجزاء السؤال؟ (flatten معرّفة أعلاه)

  let merged = mergeSources(flattenCollectedResults(collected), semanticTokens, intents, CANDIDATE_LIMIT)
  // فلترة دقة: حذف الضجيج دون عتبة الصلة (مع بقاء المباشر دائمًا)
  // بلا فلترة مطابقة حرفية: كل المرشحين يبقون في الحوض مرتّبين بالدرجة،
  // والنموذج يختار منهم بالمعنى — الفلترة القديمة كانت تسقط نتائج صحيحة كثيرة.
  const partTokens = parts.map((p) => tokensOf(p)).filter((t) => t.length)
  merged = ensurePartCoverage(merged, partTokens, CANDIDATE_LIMIT)
  let coveredParts = partTokens.filter((pt) => merged.some((m) => conceptCoverageScore(m.notes, pt) >= 0.5)).length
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
        platformTask('wiki-ar', () => wikiViaServer(v, 'ar')),
        platformTask('wiki-ext-ar', () => wikiExternalLinksLookup(v, 'ar')),
        platformTask('ddglite-direct', () => ddgLiteDirect(v, { signal })),
        platformTask('news', () => newsLookup(v, { signal })),
      ])
      for (const s of jobs) if (s?.notes) collected.push(s)
    }))
    merged = mergeSources(flattenCollectedResults(collected), semanticTokens, intents, CANDIDATE_LIMIT)
    // بلا فلترة مطابقة حرفية: كل المرشحين يبقون في الحوض مرتّبين بالدرجة،
  // والنموذج يختار منهم بالمعنى — الفلترة القديمة كانت تسقط نتائج صحيحة كثيرة.
    merged = ensurePartCoverage(merged, partTokens, CANDIDATE_LIMIT)
    coveredParts = partTokens.filter((pt) => merged.some((m) => conceptCoverageScore(m.notes, pt) >= 0.5)).length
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
        platformTask('searxng-direct', () => searxngDirect(v, { signal })),
        platformTask('ddglite-direct', () => ddgLiteDirect(v, { signal })),
        platformTask('wiki-ext-en', () => wikiExternalLinksLookup(v, 'en')),
        platformTask('ddg', () => ddgLookup(v, { signal })),
        platformTask('news', () => newsLookup(v, { signal })),
      ])
      for (const s of jobs) if (s?.notes) collected.push(s)
    }))
    merged = mergeSources(flattenCollectedResults(collected), semanticTokens, intents, CANDIDATE_LIMIT)
    // بلا فلترة مطابقة حرفية: كل المرشحين يبقون في الحوض مرتّبين بالدرجة،
  // والنموذج يختار منهم بالمعنى — الفلترة القديمة كانت تسقط نتائج صحيحة كثيرة.
    merged = ensurePartCoverage(merged, partTokens, CANDIDATE_LIMIT)
    coveredParts = partTokens.filter((pt) => merged.some((m) => conceptCoverageScore(m.notes, pt) >= 0.5)).length
    coverage = partTokens.length ? coveredParts / partTokens.length : (merged[0]?.score || 0)
  }

  if (!merged.length) return null

  // الاختيار النهائي: النموذج يختار أفضل 5 مصادر من حوض المرشحين الكبير
  // (مع إصلاح تغطية الأجزاء واحتياطي حتمي)، ثم تُجلب نصوصها الكاملة ويُبنى عليها التفكير.
  const candidatePool = merged
  const selectedSources = await selectBestFiveSources(candidatePool, {
    query: clean,
    askModel: budgetExceeded() || signal?.aborted ? undefined : askModel,
    signal,
    timeoutMs: deep ? 25000 : 18000,
    partTokens,
    intents,
    selectionLimit,
  }).catch(() => candidatePool.slice(0, SELECTED_SOURCES_LIMIT))
  const finalSources = (selectedSources.length ? selectedSources : candidatePool.slice(0, SELECTED_SOURCES_LIMIT)).filter((m) => m.url)

  // تصفح فعلي: نص الصفحات المختارة كاملة بالتوازي وضمن المهلة (لا العناوين فقط)
  const fetchedPairs = []
  if (!signal?.aborted && !budgetExceeded() && finalSources.length) {
    const pages = await Promise.all(finalSources.map((m) => fetchPageText(m.url).catch(() => null)))
    finalSources.forEach((source, i) => { if (pages[i]?.notes) fetchedPairs.push({ source, page: pages[i] }) })
  }

  const lines = []
  for (const m of finalSources) {
    let noteText = String(m.notes || '')
    if (m.url) {
      const suffix = `(${m.url})`
      const at = noteText.lastIndexOf(suffix)
      if (at >= 0) noteText = noteText.slice(0, at).trim()
    }
    lines.push(`- ${noteText}${m.url ? ` (${m.url})` : ''}`)
  }
  // أدلة مركزة من الصفحات المفتوحة أولًا: الجمل المجيبة فعليًا عن السؤال
  const evidence = []
  for (const { source, page } of fetchedPairs) {
    const ev = extractEvidence(page.notes, semanticTokens, intents)
    if (ev) evidence.push({ title: source.title, url: source.url, host: source.host, text: ev })
  }
  for (const m of finalSources) {
    if (!fetchedPairs.some((p) => p.source === m)) {
      const ev = extractEvidence(m.notes, semanticTokens, intents)
      if (ev) evidence.push({ title: m.title, url: m.url, host: m.host, text: ev })
    }
  }
  evidence.forEach((ev, i) => {
    lines.push(`\n[دليل ${i + 1} — ${ev.title} (${ev.host})]\n${ev.text} (${ev.url})`)
  })
  for (const { source, page } of fetchedPairs) {
    const host = page.sources?.[0]?.host || source.host || ''
    lines.push(`\n[نص الصفحة الكامل: ${page.title} — ${host}]\n${String(page.notes).slice(0, 2500)}`)
  }

  const selectedCovered = partTokens.length
    ? partTokens.filter((pt) => finalSources.some((m) => sourceCoversPart(m, pt, intents))).length
    : coveredParts
  const selectionNote = `اخترت أفضل ${finalSources.length} مصادر من ${candidatePool.length} مرشحًا بعد البحث والترتيب، وجلبت نصوصها الكاملة للتحقق.`
  const coverageText = partTokens.length
    ? `تغطية أجزاء السؤال في المصادر المختارة: ${selectedCovered}/${partTokens.length} جزءًا مغطى بمصدر ذي صلة. ${selectionNote}${(partTokens.length && selectedCovered / partTokens.length < 0.6) ? ' التغطية منخفضة — الاحتياطي (Gemini Grounding) سيتدخل عند الإجابة.' : ''}`
    : selectionNote

  const result = {
    kind: 'web-deep',
    title: `بحث شامل — ${clean}`.slice(0, 120),
    notes: lines.join('\n'),
    sources: finalSources.map((m) => ({ title: m.title, url: m.url, host: m.host, kind: m.kind })).filter((s) => s.url),
    evidence,
    coverage: partTokens.length ? selectedCovered / partTokens.length : coverage,
    candidateCount: candidatePool.length,
    selectedCount: finalSources.length,
    plans: plansUsed,
    intents,
    coverageText,
    elapsedMs: Date.now() - startedAt,
  }
  cacheSet(q, result)
  return result
}
