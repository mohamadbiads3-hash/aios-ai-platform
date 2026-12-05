/**
 * بحث ويب حقيقي — يجلب معلومات من الشبكة فعلياً (لا توليد تخميني).
 *
 * المصادر كلها عامة وبلا مفاتيح:
 *   • ويكيبيديا العربية/الإنجليزية — ملخصات مقالات كمصادر نصية.
 *   • Open-Meteo — طقس حقيقي لأي مدينة (تحديد الموقع ثم التوقّع).
 *
 * كل نداء يُرجع أيضاً روابط حقيقية تُعرض للمستخدم كمصادر قابلة للنقر.
 * عند تعذّر الوصول (منشأ غير موافَق عليه أو انقطاع) نُرجع null ليتحول
 * المحرّك إلى البديل، ولا نخترع نتيجة.
 */
import { http } from './lib/http.js'

const DIACRITICS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g

export function normAr(s) {
  return String(s || '')
    .replace(DIACRITICS, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .toLowerCase()
    .trim()
}

const WEATHER_RE = /(طقس|الجو|حراره|حرارة|مطر|امطار|رياح|رطوبه|رطوبة|ثلج|صقيع|شمس|weather|forecast|temperature)/

const DROP = new Set([
  'ما', 'ماذا', 'هل', 'كيف', 'كم', 'هو', 'هي', 'الجو', 'جو', 'الطقس', 'طقس', 'حاله', 'حالة',
  'اليوم', 'غدا', 'غداً', 'بكره', 'بكرة', 'الان', 'الآن', 'حاليا', 'حالياً', 'درجه', 'درجة',
  'حراره', 'حرارة', 'الرطوبه', 'الرطوبة', 'في', 'فى', 'ب', 'عند', 'مدينه', 'مدينة', 'منطقه', 'منطقة',
  'الليله', 'الليلة', 'صباحا', 'صباحاً', 'مساء', 'الساعه', 'ساعه', 'الوقت', 'وقت', 'حسب', 'الموقع', 'موقعي', 'هنا', 'عندي', 'الاسبوع', 'الأسبوع', 'بمئويه', 'مئويه', 'مئوية',
  'what', 'is', 'the', 'weather', 'today', 'now', 'in', 'temperature', 'forecast', 'tomorrow', 'like',
])

/** يستخرج أسماء أماكن محتملة من سؤال عربي/إنجليزي. */
export function placeCandidates(query) {
  let s = normAr(query)
  s = s.replace(WEATHER_RE, ' ')
  s = s.replace(/[?؟،,.!:؛"'()]/g, ' ')
  const words = s.split(/\s+/).filter(Boolean)
  const kept = []
  const keptStripped = []
  for (const w of words) {
    if (DROP.has(w)) continue
    kept.push(w)
    const stripped = w.replace(/^(بال|ب|فى|في|ل|ال)/, '') || w
    if (!DROP.has(stripped)) keptStripped.push(stripped)
  }
  const out = []
  /* الاسم كما كتبه المستخدم أولاً (القدس ≠ قدس في البحث الجغرافي)، ثم المجرّدة كاحتياط */
  if (kept.length) out.push(kept.join(' '))
  if (keptStripped.length) out.push(keptStripped.join(' '))
  for (let i = kept.length - 1; i >= 0; i--) out.push(kept[i])
  for (let i = keptStripped.length - 1; i >= 0; i--) out.push(keptStripped[i])
  const seen = new Set()
  return out.filter((x) => {
    if (!x || seen.has(x)) return false
    seen.add(x)
    return true
  })
}

const WEATHER_CODES = {
  0: 'سماء صافية', 1: 'صافٍ غالباً', 2: 'غائم جزئياً', 3: 'غائم',
  45: 'ضباب', 48: 'ضباب متجمّد', 51: 'رذاذ خفيف', 53: 'رذاذ', 55: 'رذاذ كثيف',
  56: 'رذاذ متجمّد', 57: 'رذاذ متجمّد كثيف', 61: 'مطر خفيف', 63: 'مطر', 65: 'مطر غزير',
  66: 'مطر متجمّد', 67: 'مطر متجمّد غزير', 71: 'ثلج خفيف', 73: 'ثلج', 75: 'ثلج كثيف',
  77: 'حبيبات ثلج', 80: 'زخّات مطر خفيفة', 81: 'زخّات مطر', 82: 'زخّات غزيرة',
  85: 'زخّات ثلج', 86: 'زخّات ثلج كثيفة', 95: 'عاصفة رعدية', 96: 'عاصفة رعدية مع برَد',
  99: 'عاصفة رعدية شديدة مع برَد',
}

function codeText(c) {
  return WEATHER_CODES[c] || `حالة جوية رقم ${c}`
}

function round(n) {
  return Math.round(Number(n))
}

/** طقس حقيقي لمدينة مذكورة في السؤال. يعيد null إن لم يجد المدينة. */
export async function weatherLookup(query) {
  const places = placeCandidates(query).slice(0, 4)
  if (!places.length) return null
  let lastErr = null
  for (const place of places) {
    try {
      const geo = await http.getJSON(
        `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(place)}&count=1&language=ar&format=json`,
      )
      const city = geo?.results?.[0]
      if (!city) continue
      const data = await http.getJSON(
        `https://api.open-meteo.com/v1/forecast?latitude=${city.latitude}&longitude=${city.longitude}` +
          '&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m' +
          '&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max' +
          '&timezone=auto&forecast_days=3',
      )
      const cur = data?.current
      if (!cur) continue
      const label = [city.name, city.admin1, city.country].filter(Boolean).join('، ')
      const lines = [
        `- المدينة: ${label} (${round(city.latitude)}°، ${round(city.longitude)}°)`,
        `- الآن: ${codeText(cur.weather_code)} · الحرارة ${round(cur.temperature_2m)}°م (محسوسة ${round(cur.apparent_temperature)}°م)`,
        `- الرطوبة ${round(cur.relative_humidity_2m)}% · الرياح ${round(cur.wind_speed_10m)} كم/س`,
      ]
      const daily = data?.daily
      if (daily?.time?.length) {
        for (let i = 0; i < Math.min(3, daily.time.length); i++) {
          const day = i === 0 ? 'اليوم' : i === 1 ? 'غداً' : 'بعد غد'
          lines.push(
            `- ${day} (${daily.time[i]}): من ${round(daily.temperature_2m_min[i])}° إلى ${round(daily.temperature_2m_max[i])}° · احتمال المطر ${round(daily.precipitation_probability_max?.[i] ?? 0)}%`,
          )
        }
      }
      lines.push(`- وقت القياس: ${cur.time || new Date().toISOString()} (توقيت ${data.timezone || 'المدينة'})`)
      return {
        kind: 'weather',
        title: `الطقس — ${city.name}`,
        notes: lines.join('\n'),
        sources: [
          { title: `توقّعات Open-Meteo لـ${city.name}`, url: 'https://open-meteo.com/', host: 'open-meteo.com' },
          { title: `ويكيبيديا: ${city.name}`, url: `https://ar.wikipedia.org/wiki/${encodeURIComponent(city.name)}`, host: 'ar.wikipedia.org' },
        ],
      }
    } catch (err) {
      lastErr = err
      if (err?.code === 'HOST_NOT_APPROVED' || err?.code === 'SECRET_MISSING' || err?.code === 'QUOTA_EXCEEDED') throw err
    }
  }
  if (lastErr && lastErr?.code) {
    // مشكلة شبكة/منشأ: نُعلم الأعلى ليتحول إلى البديل أو يعرض السبب
    throw lastErr
  }
  return null
}

/** هل السؤال عن الوقت الحالي (حسب الموقع أو مدينة مذكورة)؟ */
export function wantsTimeInfo(text) {
  const q = normAr(text)
  return /(كم (الساعه|ساعه)|الساعه (الان|كم)|ما الوقت|الوقت (الان|حسب)|ساعه (الان|حسب)|what time|current time|time now|time in)/.test(q)
}

/**
 * الوقت الآن حقيقيًا: بمنطقة المستخدم الزمنية من المتصفح عند غياب مدينة،
 * أو بالمنطقة الزمنية للمدينة المذكورة عبر Open-Meteo Geocoding.
 */
export async function timeLookup(query) {
  const q = String(query || '').trim()
  if (!q) return null
  const places = placeCandidates(q).slice(0, 4)
  let place = null
  let tz = ''
  let label = ''
  for (const p of places) {
    try {
      const geo = await http.getJSON(
        `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(p)}&count=1&language=ar&format=json`,
      )
      const city = geo?.results?.[0]
      if (city?.timezone) {
        place = city
        tz = city.timezone
        label = [city.name, city.admin1, city.country].filter(Boolean).join('، ')
        break
      }
    } catch { /* جرّب المرشح التالي، وإلا منطقة المتصفح الزمنية */ }
  }
  if (!place) {
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '' } catch { tz = '' }
    if (!tz) return null
    label = 'موقعك الحالي'
  }
  const now = new Date()
  const fmt = (opts) => new Intl.DateTimeFormat('ar-EG-u-nu-latn', { timeZone: tz, ...opts }).format(now)
  let offset = ''
  try {
    offset = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'longOffset' })
      .formatToParts(now).find((part) => part.type === 'timeZoneName')?.value || ''
  } catch { /* offset اختياري */ }
  const timeText = fmt({ hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
  const dateText = fmt({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  const notes = [
    `- المكان: ${label}`,
    `- المنطقة الزمنية: ${tz}${offset ? ` (${offset})` : ''}`,
    `- الوقت الآن: ${timeText}`,
    `- التاريخ: ${dateText}`,
  ].join('\n')
  return {
    kind: 'time',
    title: `الوقت — ${place ? place.name : 'موقعي'}`,
    notes,
    data: { place: label, timezone: tz, offset, timeText, dateText },
    sources: [
      { title: `المنطقة الزمنية ${tz}`, url: 'https://www.timeanddate.com/worldclock/', host: 'timeanddate.com' },
      ...(place ? [{ title: `Open-Meteo Geocoding: ${place.name}`, url: 'https://open-meteo.com/', host: 'open-meteo.com' }] : []),
    ],
  }
}

/** ملخصات ويكيبيديا — مصادر نصية حقيقية. */
export async function wikiLookup(query, lang = 'ar') {
  const api = `https://${lang}.wikipedia.org/w/api.php`
  const search = await http.getJSON(
    `${api}?action=query&list=search&srsearch=${encodeURIComponent(query)}&srlimit=3&srprop=snippet&format=json&origin=*`,
  )
  const hits = search?.query?.search || []
  if (!hits.length) return null
  const titles = hits.map((h) => h.title).slice(0, 3).join('|')
  const body = await http.getJSON(
    `${api}?action=query&prop=extracts&exintro=1&explaintext=1&exlimit=3&titles=${encodeURIComponent(titles)}&format=json&origin=*`,
  )
  const pages = Object.values(body?.query?.pages || {})
  const lines = []
  const sources = []
  for (const p of pages) {
    const extract = String(p.extract || '').trim()
    if (!extract) continue
    const first = extract.split(/\n\n/)[0].slice(0, 420)
    lines.push(`- [${p.title}] ${first}`)
    sources.push({
      title: `ويكيبيديا: ${p.title}`,
      url: `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(String(p.title).replace(/ /g, '_'))}`,
      host: `${lang}.wikipedia.org`,
    })
    if (lines.length >= 3) break
  }
  if (!lines.length) return null
  return { kind: 'encyclopedia', title: query, notes: lines.join('\n'), sources }
}

/** هل السؤال يحتاج معلومة حديثة؟ */
export function needsLiveInfo(text) {
  const q = normAr(text)
  if (q.length < 4) return false
  return (
    /(طقس|الجو|حراره|حرارة|امطار|مطر|رياح|رطوبه|رطوبة)/.test(q) ||
    /(اليوم|الان|حاليا|هذا الاسبوع|هذا الشهر|سعر|اسعار|سهم|عمله|دولار|يورو|ذهب|نتيجه|مباراه|اخبار|خبر|من هو|من هي|ما هي عاصمه|كم عدد|متى|اين تقع|تعريف|بحث عن|حدث|زلزال|انتخابات|اسمنت)/.test(q) ||
    /(price|weather|news|score|who is|what is|when did|latest|current)/.test(q)
  )
}

/**
 * بحث ويب عام: يجرّب الطقس إن كان السؤال عنه، ثم ويكيبيديا عربية ثم إنجليزية.
 * يعيد { kind, title, notes, sources } أو null.
 */
export async function liveSearch(query) {
  const q = String(query || '').trim()
  if (!q) return null
  const wantsWeather = WEATHER_RE.test(normAr(q))

  if (wantsWeather) {
    try {
      const w = await weatherLookup(q)
      if (w) return w
    } catch (err) {
      if (err?.code === 'HOST_NOT_APPROVED' || err?.code === 'SECRET_MISSING' || err?.code === 'QUOTA_EXCEEDED') throw err
    }
  }

  const attempts = [['ar', q]]
  if (wantsWeather) {
    const places = placeCandidates(q)
    if (places[0]) attempts.push(['ar', places[0]])
  }
  for (const [lang, term] of attempts) {
    try {
      const res = await wikiLookup(term, lang)
      if (res) return res
    } catch (err) {
      if (err?.code === 'HOST_NOT_APPROVED' || err?.code === 'SECRET_MISSING' || err?.code === 'QUOTA_EXCEEDED') throw err
    }
  }
  try {
    const en = await wikiLookup(q, 'en')
    if (en) return en
  } catch (err) {
    if (err?.code === 'HOST_NOT_APPROVED' || err?.code === 'SECRET_MISSING' || err?.code === 'QUOTA_EXCEEDED') throw err
  }
  return null
}

/** جلب نص صفحة عامة عبر Jina Reader (بلا مفتاح) — للروابط والوثائق. */
export async function fetchUrlText(rawUrl, { signal } = {}) {
  let target
  try { target = new URL(String(rawUrl || '').trim()) } catch { return null }
  if (target.protocol !== 'https:' && target.protocol !== 'http:') return null
  try {
    const res = await http.fetch(`https://r.jina.ai/${target.href}`, { signal, timeoutMs: 30000 })
    if (res.status < 200 || res.status >= 300 || !String(res.body || '').trim()) return null
    const body = String(res.body)
    const titleLine = body.split('\n').find((l) => l.startsWith('Title:'))
    const title = titleLine ? titleLine.replace(/^Title:\s*/, '').trim().slice(0, 160) : target.hostname
    return { kind: 'page', title, notes: body.slice(0, 9000), sources: [{ title, url: target.href, host: target.hostname }] }
  } catch {
    return null
  }
}

/** بحث عام عبر DuckDuckGo Instant API (بلا مفتاح) — ملخصات ونتائج ذات صلة. */
export async function ddgLookup(query, { signal } = {}) {
  const q = String(query || '').trim()
  if (!q) return null
  try {
    const data = await http.getJSON(`https://api.duckduckgo.com/?q=${encodeURIComponent(q)}&format=json&no_html=1&skip_disambig=1`, { signal, timeoutMs: 20000 })
    const lines = []
    const sources = []
    const push = (text, url) => {
      if (!text || lines.length >= 6) return
      const clean = String(text).replace(/<[^>]+>/g, '').trim()
      if (!clean) return
      lines.push(`- ${clean.slice(0, 300)}${url ? ` (${url})` : ''}`)
      if (url) {
        try { sources.push({ title: clean.slice(0, 80), url, host: new URL(url).hostname }) } catch { /* skip bad url */ }
      }
    }
    push(data?.AbstractText, data?.AbstractURL)
    push(data?.Answer, '')
    push(data?.Definition, data?.DefinitionURL)
    for (const item of Array.isArray(data?.Results) ? data.Results : []) push(item.Text || item.Name, item.FirstURL)
    for (const topic of Array.isArray(data?.RelatedTopics) ? data.RelatedTopics : []) {
      if (topic.Text) push(topic.Text, topic.FirstURL)
      if (Array.isArray(topic.Topics)) for (const item of topic.Topics.slice(0, 3)) push(item.Text, item.FirstURL)
      if (lines.length >= 6) break
    }
    if (!lines.length) return null
    return { kind: 'web', title: String(data.Heading || q).slice(0, 120), notes: lines.join('\n'), sources }
  } catch {
    return null
  }
}

/** ينظّف صياغة السؤال إلى كلمات بحث (يحذف «ابحث لي عن»، «ما هو»…) لتحسين صلة النتائج. */
export function cleanQuery(text) {
  let s = normAr(text).replace(/[?؟!.,:؛"«»()]/g, ' ').replace(/\s+/g, ' ').trim()
  s = s.replace(/\s+(في الويب|في الانترنت|علي الويب|عبر الانترنت)\b/g, ' ')
  const prefixes = ['ابحث لي عن', 'ابحث في الويب عن', 'ابحث في الانترنت عن', 'ابحث عن', 'ابحث لي', 'ابحث', 'بحث عن', 'بحث في الويب', 'اخبرني عن', 'أخبرني عن', 'ما هو', 'ما هي', 'من هو', 'من هي', 'ما', 'هل', 'عن']
  let changed = true
  while (changed && s) {
    changed = false
    for (const p of prefixes) {
      const np = normAr(p)
      if (s === np) { s = ''; changed = true; break }
      if (s.startsWith(`${np} `)) { s = s.slice(np.length).trim(); changed = true; break }
    }
  }
  return s.replace(/\s+/g, ' ').trim()
}

const CURRENCY_WORDS = [
  ['جنيه مصري', 'EGP'], ['جنيه استرليني', 'GBP'], ['دولار امريكي', 'USD'], ['ريال سعودي', 'SAR'],
  ['درهم اماراتي', 'AED'], ['دينار كويتي', 'KWD'], ['شيكل', 'ILS'], ['شيقل', 'ILS'],
  ['دولار', 'USD'], ['يورو', 'EUR'], ['جنيه', 'EGP'], ['استرليني', 'GBP'], ['ريال', 'SAR'],
  ['درهم', 'AED'], ['دينار', 'KWD'], ['ليره', 'TRY'], ['ين', 'JPY'], ['يوان', 'CNY'], ['فرنك', 'CHF'], ['كرونه', 'SEK'], ['روبل', 'RUB'],
]

export function wantsCurrencyInfo(text) {
  const q = normAr(text)
  const hasWord = CURRENCY_WORDS.some(([w]) => q.includes(normAr(w))) || /\b(usd|eur|gbp|egp|ils|sar|aed|jod|kwd)\b/i.test(String(text || ''))
  return hasWord && /(سعر|اسعار|تحويل|صرف|مقابل|exchange|rate|convert)/.test(q)
}

/** أسعار صرف حقيقية عبر Frankfurter (بلا مفتاح): 1 أساس = أسعار العملات الأخرى. */
export async function currencyLookup(query) {
  const q = normAr(query)
  const found = []
  for (const [word, code] of CURRENCY_WORDS) {
    const idx = q.indexOf(normAr(word))
    if (idx >= 0 && !found.some((f) => f.code === code)) found.push({ code, idx })
  }
  found.sort((a, b) => a.idx - b.idx)
  const base = found[0]?.code || 'USD'
  const defaults = ['EGP', 'ILS', 'SAR', 'AED', 'JOD', 'KWD', 'EUR', 'USD', 'GBP']
  const quotes = [...new Set([...found.slice(1).map((f) => f.code), ...defaults])].filter((c) => c !== base)
  let data
  try {
    data = await http.getJSON(`https://api.frankfurter.dev/v2/rates?base=${base}&quotes=${quotes.join(',')}`)
  } catch { return null }
  const rows = (Array.isArray(data) ? data : []).map((r) => ({ code: r.quote, rate: r.rate, date: r.date })).filter((r) => r.code && Number.isFinite(Number(r.rate)))
  if (!rows.length) return null
  const date = rows[0].date || ''
  const notes = rows.map((r) => `- 1 ${base} = ${r.rate} ${r.code}`).join('\n')
  return {
    kind: 'currency',
    title: `أسعار الصرف — ${base} (${date})`,
    notes,
    data: { base, date, rates: rows.map((r) => ({ code: r.code, rate: r.rate })) },
    sources: [{ title: `Frankfurter — أسعار الصرف ${date}`, url: 'https://www.frankfurter.dev', host: 'frankfurter.dev' }],
  }
}

/**
 * بحث ويب عام للمنشئ والمحادثة: روابط صريحة عبر Jina، ثم DuckDuckGo،
 * ثم الموسوعات/الطقس عبر liveSearch. يعيد null عند عدم العثور على شيء.
 */
export async function webResearch(query, { signal } = {}) {
  const q = String(query || '').trim()
  if (!q) return null
  const urls = q.match(/https?:\/\/[^\s]+/g) || []
  for (const rawUrl of urls) {
    const page = await fetchUrlText(rawUrl.replace(/[.,;:!?)\]]+$/, ''), { signal })
    if (page) return page
  }
  if (wantsTimeInfo(q)) {
    const time = await timeLookup(q)
    if (time) return time
  }
  if (wantsCurrencyInfo(q)) {
    const currency = await currencyLookup(q)
    if (currency) return currency
  }
  if (WEATHER_RE.test(normAr(q))) {
    try {
      const weather = await weatherLookup(q)
      if (weather) return weather
    } catch { /* أكمل بالبحث العام */ }
  }
  const clean = cleanQuery(q) || q
  const ddg = await ddgLookup(clean, { signal })
  if (ddg) return ddg
  try {
    return await liveSearch(clean)
  } catch {
    return null
  }
}

/** نص مرجعي جاهز للضخّ في سياق النموذج المحلي. */
export function contextBlock(result) {
  if (!result?.notes) return ''
  const sources = (result.sources || []).map((s) => `${s.title}: ${s.url}`).join('\n')
  return `[معلومات حقيقية من الويب — ${new Date().toLocaleString('ar-EG-u-nu-latn')}]\n${result.notes}${sources ? `\nالمصادر:\n${sources}` : ''}\n[/معلومات من الويب]`
}
