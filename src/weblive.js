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
  // كلمات طلب المصدر/الإجراء — ليست أسماء أماكن أبدًا
  'المصدر', 'مصدر', 'مصادر', 'اذكر', 'واذكر', 'اذكري', 'اكتب', 'واكتب', 'قل', 'اخبرني', 'أخبرني',
  'what', 'is', 'the', 'weather', 'today', 'now', 'in', 'temperature', 'forecast', 'tomorrow', 'like',
])

/**
 * يستخرج أسماء أماكن محتملة من سؤال عربي/إنجليزي.
 * مهم: المرشحات الأولى من النص الأصلي كما كتبه المستخدم (بالتاء المربوطة مثلًا:
 * «باقة الغربية») لأن التطبيع (ة←ه) يجعل Open-Meteo يعيد صفر نتائج لأسماء كثيرة،
 * والنسخ المطبّعة تأتي أخيرًا كاحتياط فقط.
 */
export function placeCandidates(query) {
  const raw = String(query || '').replace(/[?؟،,.!:؛"'()]/g, ' ')
  const words = raw.split(/\s+/).filter(Boolean)
  const kept = []
  const keptStripped = []
  for (const w of words) {
    const nw = normAr(w)
    if (!nw || DROP.has(nw) || DROP.has(w) || WEATHER_RE.test(nw)) continue
    kept.push(w)
    const stripped = w.replace(/^(بال|ب|فى|في|ل|ال)/, '') || w
    if (!DROP.has(normAr(stripped)) && !DROP.has(stripped)) keptStripped.push(stripped)
  }
  const out = []
  if (kept.length) out.push(kept.join(' '))
  if (keptStripped.length) out.push(keptStripped.join(' '))
  for (let i = kept.length - 1; i >= 0; i--) out.push(kept[i])
  for (let i = keptStripped.length - 1; i >= 0; i--) out.push(keptStripped[i])
  const normKept = normAr(kept.join(' '))
  if (normKept) out.push(normKept)
  for (const w of kept) out.push(normAr(w))
  const seen = new Set()
  return out.filter((x) => {
    if (!x || seen.has(x)) return false
    seen.add(x)
    return true
  })
}

function geoNormName(s) {
  return normAr(String(s || ''))
    .replace(/[^\u0600-\u06FFa-z0-9 ]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.replace(/^(وال|فال|بال|كال|ال)/, '') || w)
    .join(' ')
}

/**
 * يختار نتيجة التحديد الجغرافي الأقرب لاسم المرشح لا الأولى دائمًا
 * (بحث «باقة» وحده يعيد باقة الحطب أولًا قبل باقة الغربية).
 */
function pickGeocodingResult(results, candidate) {
  const list = Array.isArray(results) ? results.filter((r) => r && typeof r.latitude === 'number' && typeof r.longitude === 'number') : []
  if (!list.length) return null
  const cand = geoNormName(candidate)
  const candTokens = new Set(cand.split(/\s+/).filter(Boolean))
  let best = null
  let bestScore = -1
  for (const r of list) {
    const name = geoNormName(r.name)
    const toks = new Set(name.split(/\s+/).filter(Boolean))
    let score = 0
    if (name && name === cand) score = 100
    else {
      let overlap = 0
      for (const t of candTokens) if (toks.has(t)) overlap += 1
      score = overlap * 20 + (toks.size && [...toks].every((t) => candTokens.has(t)) ? 15 : 0)
    }
    if (score > bestScore) { bestScore = score; best = r }
  }
  return best || list[0]
}

function cleanPlaceName(s) {
  return String(s || '').replace(/[\u200e\u200f]+/g, '').replace(/[,\s]+$/, '').trim()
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
        `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(place)}&count=5&language=ar&format=json`,
      )
      const city = pickGeocodingResult(geo?.results, place)
      if (!city) continue
      const cityName = cleanPlaceName(city.name)
      const data = await http.getJSON(
        `https://api.open-meteo.com/v1/forecast?latitude=${city.latitude}&longitude=${city.longitude}` +
          '&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m' +
          '&hourly=temperature_2m,precipitation_probability,weather_code' +
          '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max' +
          '&timezone=auto&forecast_days=7',
      )
      const cur = data?.current
      if (!cur) continue
      const label = [cityName, city.admin1, city.country].filter(Boolean).join('، ')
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
      // بيانات منظمة لبطاقة الطقس على نمط جوجل (ساعات وأيام) دون تغيير النص أعلاه
      let hourly = []
      const hourlyRaw = data?.hourly
      if (Array.isArray(hourlyRaw?.time) && hourlyRaw.time.length) {
        const nowIso = String(cur.time || '')
        let startIdx = hourlyRaw.time.findIndex((t) => String(t) >= nowIso)
        if (startIdx < 0) startIdx = 0
        hourly = hourlyRaw.time.slice(startIdx, startIdx + 12).map((t, j) => ({
          time: t,
          temp: round(hourlyRaw.temperature_2m?.[startIdx + j]),
          pop: round(hourlyRaw.precipitation_probability?.[startIdx + j] ?? 0),
          code: hourlyRaw.weather_code?.[startIdx + j],
        }))
      }
      return {
        kind: 'weather',
        title: `الطقس — ${cityName}`,
        notes: lines.join('\n'),
        data: {
          place: label,
          timezone: data.timezone || '',
          current: {
            temp: round(cur.temperature_2m),
            feels: round(cur.apparent_temperature),
            humidity: round(cur.relative_humidity_2m),
            wind: round(cur.wind_speed_10m),
            code: cur.weather_code,
            time: cur.time || '',
            text: codeText(cur.weather_code),
          },
          daily: daily?.time?.length ? {
            time: daily.time,
            code: daily.weather_code || [],
            min: daily.temperature_2m_min || [],
            max: daily.temperature_2m_max || [],
            pop: daily.precipitation_probability_max || [],
          } : null,
          hourly,
        },
        sources: [
          { title: `توقّعات Open-Meteo لـ${cityName}`, url: 'https://open-meteo.com/', host: 'open-meteo.com' },
          { title: `ويكيبيديا: ${cityName}`, url: `https://ar.wikipedia.org/wiki/${encodeURIComponent(cityName)}`, host: 'ar.wikipedia.org' },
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
        `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(p)}&count=5&language=ar&format=json`,
      )
      const city = pickGeocodingResult(geo?.results, p)
      if (city?.timezone) {
        place = city
        tz = city.timezone
        label = [cleanPlaceName(city.name), city.admin1, city.country].filter(Boolean).join('، ')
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

/** ملخصات ويكيبيديا — مصادر نصية حقيقية، مع حارس صلة مُسجَّل بالنقاط على العنوان. */
export async function wikiLookup(query, lang = 'ar') {
  const api = `https://${lang}.wikipedia.org/w/api.php`
  const keywords = keywordTokens(query)
  if (!keywords.length) return null
  const qNorm = normAr(query)
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const wikiHeaders = { 'User-Agent': 'AIOS-WebSearch/1.0 (educational assistant; contact: mohamadbiadsy1@gmail.com)', 'Api-User-Agent': 'AIOS-WebSearch/1.0' }
  const getJSONRetry = async (url) => {
    let lastErr
    // تقييد مؤقت من ويكيبيديا (429) أو خطأ عابر: حتى 4 محاولات بتراجع زمني متصاعد.
    // وكيل وصفي ثابت يقلل التقييد المفروض على وكلاء Node الافتراضيين (يُتجاهل في المتصفح بأمان).
    for (const delay of [0, 1200, 3000, 6000]) {
      if (delay) await sleep(delay)
      try {
        return await http.getJSON(url, { headers: wikiHeaders })
      } catch (err) {
        lastErr = err
        if (err?.code === 'HOST_NOT_APPROVED' || err?.code === 'SECRET_MISSING' || err?.code === 'QUOTA_EXCEEDED') throw err
      }
    }
    throw lastErr
  }
  const scored = [] // { title, score, order }
  const seenTitles = new Set()
  let orderCounter = 0
  const collect = (hits) => {
    for (const h of hits || []) {
      if (!h?.title || seenTitles.has(normAr(h.title))) continue
      const { score, matched } = titleMatchInfo(h.title, keywords)
      if (!score) continue
      // سؤال طويل + مطابقة كلمة عامة واحدة («العلاقه» ← مسلسل) لا تكفي
      if (score < 2 && keywords.length > 4 && matched.every((m) => GENERIC_TOKENS.has(m))) continue
      seenTitles.add(normAr(h.title))
      scored.push({ title: h.title, score, order: orderCounter++ })
    }
  }
  const searchTerm = async (term, limit) => {
    if (!term) return
    try {
      const data = await getJSONRetry(
        `${api}?action=query&list=search&srsearch=${encodeURIComponent(term)}&srlimit=${limit}&srprop=snippet&format=json&origin=*`,
      )
      collect(data?.query?.search || [])
    } catch { /* عبارة بحث فاشلة لا تُسقط الباقي */ }
  }
  const topScore = () => scored.reduce((m, s) => Math.max(m, s.score), 0)
  // 1) العبارة الكاملة، 2) ثنائيات متجاورة («سعر الفائدة»)، 3) أجزاء مركّبة، 4) كلمات مفردة
  await searchTerm(keywordQuery(query) || query, 5)
  if (topScore() < 2) {
    const pairs = []
    for (let i = 0; i + 1 < keywords.length; i++) pairs.push(`${keywords[i]} ${keywords[i + 1]}`)
    for (const pair of [...new Set(pairs)].slice(0, 7)) {
      await searchTerm(pair, 3)
      if (scored.length >= 3 && topScore() >= 2) break
      await sleep(300)
    }
  }
  if (scored.length < 2) {
    for (const sub of splitCompound(query)) {
      const st = keywordQuery(sub)
      if (st && st !== keywordQuery(query)) await searchTerm(st, 3)
      if (scored.length >= 3) break
    }
  }
  if (!scored.length && keywords.length > 1) {
    for (const kw of keywords.slice(0, 3)) {
      await searchTerm(kw, 3)
      if (scored.length) break
    }
    if (!scored.length) await searchTerm(keywords[keywords.length - 1], 3)
  }
  if (!scored.length) return null
  scored.sort((a, b) => (b.score - a.score) || (a.order - b.order))
  const chosenTitles = scored.slice(0, 3).map((s) => s.title)
  const titlesParam = chosenTitles.join('|')
  const body = await getJSONRetry(
    `${api}?action=query&prop=extracts&exintro=1&explaintext=1&exlimit=3&titles=${encodeURIComponent(titlesParam)}&format=json&origin=*`,
  )
  const pages = Object.values(body?.query?.pages || {})
  const lines = []
  const sources = []
  for (const p of pages) {
    const extract = String(p.extract || '').trim()
    if (!extract) continue
    lines.push(`- [${p.title}] ${relevantSentences(extract, keywords, qNorm)}`)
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
  const cleanedLen = (s) => String(s || '').replace(/\s+/g, ' ').trim().length
  let jinaResult = null
  try {
    const res = await http.fetch(`https://r.jina.ai/${target.href}`, { signal, timeoutMs: 30000 })
    if (res.status >= 200 && res.status < 300 && String(res.body || '').trim()) {
      const body = String(res.body)
      const titleLine = body.split('\n').find((l) => l.startsWith('Title:'))
      const title = titleLine ? titleLine.replace(/^Title:\s*/, '').trim().slice(0, 160) : target.hostname
      jinaResult = { kind: 'page', title, notes: body.slice(0, 9000), sources: [{ title, url: target.href, host: target.hostname }] }
      // نص قصير من Jina (صفحات تحويلية كروابط أخبار جوجل): لا يُعتمد فورًا — جرّب الخادم
      if (cleanedLen(body) >= 250) return jinaResult
    }
  } catch { /* احتياط عبر خادمنا أدناه */ }
  /* احتياط: وكيل الخادم /api/fetch (نفس حارس الروابط العامة) عندما يفشل Jina أو يقصر */
  try {
    const data = await http.getJSON(`/api/fetch?url=${encodeURIComponent(target.href)}`, { signal, timeoutMs: 20000 })
    if (data?.text) {
      const title = String(data.title || target.hostname).slice(0, 160)
      const serverResult = { kind: 'page', title, notes: String(data.text).slice(0, 9000), sources: [{ title, url: target.href, host: target.hostname }] }
      if (cleanedLen(data.text) >= 250 || !jinaResult) return serverResult
    }
  } catch { /* ignore */ }
  return jinaResult
}

/** بحث عام عبر DuckDuckGo Instant API (بلا مفتاح) — ملخصات ونتائج ذات صلة. */
export async function ddgLookup(query, { signal } = {}) {
  const q = String(query || '').trim()
  if (!q) return null
  try {
    const data = await http.getJSON(`https://api.duckduckgo.com/?q=${encodeURIComponent(q)}&format=json&no_html=1&skip_disambig=1`, { signal, timeoutMs: 9000 })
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

const SEARCH_STOPWORDS = new Set(['ما', 'هو', 'هي', 'هل', 'كيف', 'كم', 'عدد', 'في', 'من', 'إلى', 'الي', 'على', 'عن', 'أن', 'إن', 'لماذا', 'قارن', 'بين', 'مع', 'كان', 'يكون', 'تكون', 'تم', 'يتم', 'هذا', 'هذه', 'ذلك', 'التي', 'الذي', 'أو', 'ثم', 'بعد', 'قبل', 'حول', 'عند', 'لدى', 'غير', 'كل', 'أي', 'اي', 'what', 'is', 'the', 'how', 'many', 'who', 'when', 'why', 'does', 'did', 'are', 'was', 'were', 'and', 'for', 'with', 'between', 'compare', 'of', 'in', 'on', 'a', 'an'])

/** كلمات البحث الجوهرية من السؤال (بلا أدوات وحروف جر) — لرفع صلة ويكيبيديا والبحث العام. */
export function keywordTokens(text) {
  return [...new Set(normAr(text).replace(/[?؟!.,:؛"«»()]/g, ' ').split(/\s+/).filter((w) => w.length >= 3 && !SEARCH_STOPWORDS.has(w)))]
}

export function keywordQuery(text) {
  return keywordTokens(text).join(' ')
}

/** يجرّد أداة التعريف Δ من الكلمة للمطابقة («التمثيل» ≈ «تمثيل»). */
function stripArticle(w) {
  return String(w || '').replace(/^(وال|فال|بال|كال|لـ|ال)/, '') || String(w || '')
}

const GENERIC_TOKENS = new Set(['العلاقه', 'علاقه', 'سعر', 'اسعار', 'عدد', 'سبب', 'اسباب', 'تعريف', 'اهميه', 'انواع', 'خصائص', 'تاريخ', 'معلومات', 'بحث', 'مقال', 'الفرق', 'مقارنه'])

/* مرادفات شائعة عربي/إنجليزي لمطابقة عنوان ويكيبيديا بالمفهوم لا بالحروف:
   «Gaza» في العنوان تفي كلمة «غزة» في السؤال، و«Windows» تفي «ويندوز». */
const TITLE_SYNONYMS = [
  ['ويندوز', 'وندوز', 'windows'],
  ['اندرويد', 'android'],
  ['ايفون', 'iphone', 'ios'],
  ['سكان', 'population', 'demographic'],
  ['زلزال', 'earthquake', 'seismic'],
  ['غزة', 'غزه', 'gaza'],
  ['القدس', 'قدس', 'jerusalem'],
  ['نابلس', 'nablus'],
  ['الخليل', 'hebron'],
  ['فلسطين', 'palestine'],
  ['مصر', 'egypt'],
  ['القاهرة', 'cairo'],
  ['تركيا', 'turkey', 'turkiye'],
  ['سوريا', 'syria'],
  ['دمشق', 'damascus'],
  ['الأردن', 'jordan'],
  ['لبنان', 'lebanon'],
  ['السعودية', 'saudi'],
  ['الإمارات', 'uae', 'emirates'],
  ['العراق', 'iraq'],
  ['اليمن', 'yemen'],
  ['وفيات', 'ضحايا', 'قتلى', 'deaths', 'victims', 'killed'],
  ['عاصمة', 'عاصمتها', 'capital'],
  ['تأسس', 'تأسست', 'founded', 'established'],
]
const TITLE_SYN_CANON = new Map()
TITLE_SYNONYMS.forEach((group, idx) => {
  for (const w of group) TITLE_SYN_CANON.set(normAr(w), String(idx))
})
function titleCanon(w) {
  const s = normAr(w)
  return TITLE_SYN_CANON.get(s) ?? TITLE_SYN_CANON.get(stripArticle(s)) ?? s
}

function titleMatchInfo(title, keywords) {
  const nt = normAr(title)
  const titleWords = nt.split(/\s+/).map(stripArticle).filter(Boolean)
  const titleStripped = titleWords.join(' ')
  const matched = []
  for (const k of keywords || []) {
    const sk = stripArticle(k)
    if (sk.length < 3) continue
    const sameConcept = titleWords.some((tw) => String(titleCanon(tw)) === String(titleCanon(sk)))
    if (sameConcept || titleStripped.includes(sk) || titleWords.some((tw) => tw.length >= 3 && (sk.startsWith(tw) || tw.startsWith(sk)) && Math.min(sk.length, tw.length) >= 4)) matched.push(sk)
  }
  return { score: matched.length, matched }
}

function titleMatches(title, keywords) {
  return titleMatchInfo(title, keywords).score > 0
}

function relevantSentences(text, keywords, queryNorm = '') {
  const clean = String(text || '').replace(/\s+/g, ' ').trim()
  const sentences = clean.split(/(?<=[.!؟?])\s+/).map((s) => s.trim()).filter((s) => s.length > 15)
  if (!sentences.length) return clean.slice(0, 420)
  const q = String(queryNorm || '')
  const scored = sentences.map((s, idx) => {
    const ns = normAr(s)
    let score = 0
    const nsStripped = ns.replace(/(^|\s)(وال|فال|بال|كال|ال)/g, '$1')
    for (const k of keywords || []) { if (ns.includes(k) || (stripArticle(k).length >= 3 && nsStripped.includes(stripArticle(k)))) score += 2 }
    // قصد السؤال يقود اختيار الجملة الحاسمة (عاصمة/سكان/إصدار…)
    if (/عاصم/.test(q) && /عاصم/.test(ns)) score += 6
    if (/(سكان|سكاني)/.test(q) && /(نسمة|سكان|مليون|الف )/.test(ns)) score += 6
    if (/(احدث|اخر).*(اصدار|نسخه)/.test(q) && /(اصدار|نسخه|version)/.test(ns)) score += 5
    if (/متى تاسس|تاسيس|تأسس/.test(q) && /(تاسس|اسس|انشئ|عام \d)/.test(ns)) score += 5
    if (/عاصم|سكان|نسمة|تأسس|ولد|اشتهر|يقع|تقع|عدد/.test(ns)) score += 1
    // جملة رقمية بسنة («388,321 نسمة حسب إحصاءات عام 2017») حاسمة للأسئلة الرقمية
    const hasPopNumber = /(نسمة|سكان)/.test(ns) && /\d[\d.,]*\s*(نسمة|نس|مليون|ألف|الف)?/.test(s) && /\b\d{3,}\b/.test(s.replace(/\s/g, ''))
    if (hasPopNumber) score += 5
    return { s, score, idx }
  }).sort((a, b) => (b.score - a.score) || (a.idx - b.idx))
  const chosen = scored.filter((x) => x.score > 0).slice(0, 3)
  const picked = (chosen.length ? chosen : [{ s: sentences[0], idx: 0 }]).sort((a, b) => a.idx - b.idx).map((x) => x.s).join(' ')
  return picked.slice(0, 800)
}

/** يفكّك سؤالًا مركّبًا («قارن بين X وY»، «ما عاصمة X ولماذا…») إلى عبارات بحث فرعية. */
function splitCompound(query) {
  const out = []
  const s = String(query || '')
  for (const part of s.split(/\s+بين\s+|\s+و\s+|\s+وال(?=[\u0600-\u06FF])|،|؛|,|\s+ولماذا\s+/)) {
    const t = part.trim().replace(/[?؟]+$/, '')
    if (t && keywordQuery(t)) out.push(t)
  }
  return [...new Set(out)].slice(0, 3)
}

/** ينظّف صياغة السؤال إلى كلمات بحث (يحذف «ابحث لي عن»، «ما هو»…) لتحسين صلة النتائج. */
export function cleanQuery(text) {
  let s = normAr(text).replace(/[?؟!.,:؛"«»()]/g, ' ').replace(/\s+/g, ' ').trim()
  s = s.replace(/\s+(في الويب|في الانترنت|علي الويب|عبر الانترنت)\b/g, ' ')
  const prefixes = ['ابحث لي عن', 'ابحث في الويب عن', 'ابحث في الانترنت عن', 'ابحث عن', 'ابحث لي', 'ابحث', 'بحث عن', 'بحث في الويب', 'اخبرني عن', 'أخبرني عن', 'قارن بين', 'قارن', 'اشرح لي', 'اشرح', 'عرف', 'عرّف', 'ما سبب', 'ما أسباب', 'أسباب', 'سبب', 'ما هو', 'ما هي', 'من هو', 'من هي', 'كم', 'ما', 'هل', 'عن']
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
  ['درهم اماراتي', 'AED'], ['دينار كويتي', 'KWD'], ['شيكل', 'ILS'], ['شيقل', 'ILS'], ['ين ياباني', 'JPY'],
  ['دولار', 'USD'], ['يورو', 'EUR'], ['جنيه', 'EGP'], ['استرليني', 'GBP'], ['ريال', 'SAR'],
  ['درهم', 'AED'], ['دينار', 'KWD'], ['ليره', 'TRY'], ['يوان', 'CNY'], ['فرنك', 'CHF'], ['كرونه', 'SEK'], ['روبل', 'RUB'],
]

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** مطابقة كلمة عملة كاملة (لا جزءًا من كلمة مثل «بين» ← «ين») مع قبول «ال» ملتصقة («الدولار»). */
function currencyWordMatchAt(qNorm, word) {
  const tokens = normAr(word).split(/\s+/).filter(Boolean).map(escapeRegExp)
  if (!tokens.length) return -1
  // «ال» ملتصقة مقبولة قبل كل كلمة («الين الياباني» ← «ين ياباني»)
  const phrase = tokens.join('\\s+(?:وال|فال|بال|كال|ال)?')
  const re = new RegExp(`(^|[^\\u0600-\\u06FFa-z0-9])(?:وال|فال|بال|كال|ال)?${phrase}(?![\\u0600-\\u06FFa-z0-9])`)
  const m = re.exec(qNorm)
  return m ? m.index + m[1].length : -1
}

function hasCurrencyWord(text) {
  const q = normAr(text)
  return CURRENCY_WORDS.some(([w]) => currencyWordMatchAt(q, w) >= 0) || /\b(usd|eur|gbp|egp|ils|sar|aed|jod|kwd|jpy|cny)\b/i.test(String(text || ''))
}

export function wantsCurrencyInfo(text) {
  const q = normAr(text)
  if (!hasCurrencyWord(text)) return false
  if (!/(سعر|اسعار|تحويل|صرف|مقابل|exchange|rate|convert)/.test(q)) return false
  // «سعر الذهب/الفائدة» أخبار/اقتصاد لا أسعار صرف — إلا بطلب تحويل صريح
  if (/(ذهب|نفط|فائده|تضخم)/.test(q) && !/(مقابل|تحويل|صرف)/.test(q)) return false
  return true
}

/** أسعار صرف حقيقية عبر Frankfurter (بلا مفتاح): 1 أساس = أسعار العملات الأخرى. */
export async function currencyLookup(query) {
  const q = normAr(query)
  const found = []
  for (const [word, code] of CURRENCY_WORDS) {
    const idx = currencyWordMatchAt(q, word)
    if (idx >= 0 && !found.some((f) => f.code === code)) found.push({ code, idx })
  }
  if (!found.length) {
    const codeMatch = /\b(USD|EUR|GBP|EGP|ILS|SAR|AED|JOD|KWD|JPY|CNY)\b/i.exec(String(query || ''))
    if (codeMatch) found.push({ code: codeMatch[1].toUpperCase(), idx: codeMatch.index })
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

/** هل السؤال يحتاج خبرًا حديثًا (أحدث إصدار، أسباب حركة سعر اليوم، آخر الأخبار…)؟ */
export function wantsNewsInfo(text) {
  const q = normAr(text)
  if (q.length < 4) return false
  return (
    /(اخبار|احدث|اخر اصدار|اخر تحديث|اخر الاخبار|سبب ارتفاع|سبب انخفاض|ارتفاع سعر|انخفاض سعر)/.test(q) ||
    (/(اليوم|هذا الاسبوع|هذا الشهر|حاليا)/.test(q) && /(سعر|ذهب|نفط|اقتصاد|سهم|عمله|دولار|فاز|نتيجه|مباراه|انتخابات|اصدار)/.test(q)) ||
    /\b(latest|breaking|news|today'?s)\b/i.test(String(text || ''))
  )
}

function decodeXmlText(text) {
  return String(text || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function parseGoogleNewsRss(xml, limit = 8) {
  const items = []
  const blocks = String(xml || '').match(/<item>[\s\S]*?<\/item>/gi) || []
  for (const block of blocks) {
    const title = decodeXmlText((/<title>([\s\S]*?)<\/title>/i.exec(block) || [])[1] || '')
    const link = decodeXmlText((/<link>([\s\S]*?)<\/link>/i.exec(block) || [])[1] || '')
    if (!title || !link || /اخبار جوجل|google news/i.test(title)) continue
    const pub = decodeXmlText((/<pubDate>([\s\S]*?)<\/pubDate>/i.exec(block) || [])[1] || '')
    const src = decodeXmlText((/<source[^>]*>([\s\S]*?)<\/source>/i.exec(block) || [])[1] || 'Google News')
    items.push({ title: title.slice(0, 220), link, pubDate: pub, source: src })
    if (items.length >= limit) break
  }
  return items
}

/**
 * أخبار حديثة: أولاً عبر وكيل خادم التطبيق /api/news (Google News RSS يُحجب CORS
 * عن المتصفح)، ثم محاولة مباشرة (تنجح خارج المتصفح/عند توفر CORS).
 */
export async function newsLookup(query, { signal } = {}) {
  const q = String(query || '').trim()
  if (!q) return null
  const term = cleanQuery(q) || q
  let items = []
  const apiBase = globalThis.__AIOS_API_BASE__ ?? (typeof location !== 'undefined' ? location.origin : 'http://127.0.0.1:8787')
  try {
    const data = await http.getJSON(`${apiBase}/api/news?q=${encodeURIComponent(term.slice(0, 220))}&hl=ar`, { signal, timeoutMs: 20000 })
    items = Array.isArray(data?.items) ? data.items : []
  } catch { /* جرّب المباشر */ }
  if (!items.length) {
    try {
      const url = `https://news.google.com/rss/search?q=${encodeURIComponent(term)}&hl=ar&gl=EG&ceid=EG:ar`
      const res = await http.fetch(url, { signal, timeoutMs: 20000 })
      if (res.status >= 200 && res.status < 300) items = parseGoogleNewsRss(res.body)
    } catch { /* لا أخبار */ }
  }
  if (!items.length) return null
  const lines = items.map((it) => `- ${it.title}${it.source ? ` — ${it.source}` : ''}${it.pubDate ? ` (${it.pubDate})` : ''}`)
  return {
    kind: 'news',
    title: `أخبار حديثة — ${term}`.slice(0, 120),
    notes: lines.join('\n'),
    sources: items.map((it) => {
      let host = 'news.google.com'
      try { host = new URL(it.link).hostname } catch { /* keep */ }
      return { title: it.title, url: it.link, host }
    }),
  }
}

/**
 * قراءة خلاصة RSS/Atom عامة: أولاً عبر وكيل الخادم ‎/api/rss‎ (يتجاوز CORS)،
 * ثم محاولة مباشرة من المتصفح. يعيد { items } أو null عند الفشل.
 */
export async function rssLookup(feedUrl, { signal } = {}) {
  const url = String(feedUrl || '').trim()
  if (!/^https:\/\//i.test(url) || url.length > 600) return null
  const apiBase = globalThis.__AIOS_API_BASE__ ?? (typeof location !== 'undefined' ? location.origin : 'http://127.0.0.1:8787')
  try {
    const data = await http.getJSON(`${apiBase}/api/rss?url=${encodeURIComponent(url)}`, { signal, timeoutMs: 20000 })
    if (Array.isArray(data?.items) && data.items.length) return { kind: 'rss', title: url, items: data.items }
    if (Array.isArray(data?.items)) return { kind: 'rss', title: url, items: [] }
  } catch { /* جرّب المباشر */ }
  try {
    const res = await http.fetch(url, { signal, timeoutMs: 20000 })
    if (res.status >= 200 && res.status < 300) {
      const items = parseGoogleNewsRss(res.body, 12)
      return { kind: 'rss', title: url, items }
    }
  } catch { /* لا خلاصة */ }
  return null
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
  if (wantsNewsInfo(q)) {
    try {
      const news = await newsLookup(q, { signal })
      if (news) return news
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
