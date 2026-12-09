import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  planSubQueries, queryVariants, classifyIntent, coverageScore, mergeSources, ensurePartCoverage,
  passesRelevance, extractNumbersDates, findUncoveredParts, planWithModel, deepWebSearch,
} from '../src/lib/searchEngine.js'
import { keywordTokens } from '../src/weblive.js'

test('planSubQueries splits comparisons into per-city parts', () => {
  const parts = planSubQueries('قارن بين عدد سكان القدس وغزة ونابلس مع ذكر سنة الإحصاء')
  assert.ok(parts.length >= 2, `expected >=2 parts, got ${JSON.stringify(parts)}`)
  const joined = parts.join(' ')
  assert.match(joined, /القدس/)
  assert.match(joined, /غزة|غزه/)
  assert.match(joined, /نابلس/)
})

test('weather questions short-circuit to direct weather with no encyclopedia spam', async () => {
  const origFetch = globalThis.fetch
  globalThis.fetch = async (url) => {
    const u = String(url)
    if (u.includes('geocoding-api.open-meteo.com')) {
      return { ok: true, status: 200, headers: { get: () => 'application/json' }, text: async () => JSON.stringify({ results: [{ name: 'القدس', admin1: 'منطقة القدس', country: 'إسرائيل', latitude: 31.77, longitude: 35.21 }] }) }
    }
    if (u.includes('api.open-meteo.com')) {
      return { ok: true, status: 200, headers: { get: () => 'application/json' }, text: async () => JSON.stringify({ timezone: 'Asia/Jerusalem', current: { temperature_2m: 18, apparent_temperature: 17, relative_humidity_2m: 60, weather_code: 1, wind_speed_10m: 12, time: '2026-12-08T12:00' }, daily: { time: ['2026-12-08'], temperature_2m_max: [21], temperature_2m_min: [13], precipitation_probability_max: [10] } }) }
    }
    throw new Error('unexpected url ' + u)
  }
  try {
    const res = await deepWebSearch('ما حالة الطقس اليوم في القدس؟')
    assert.ok(res, 'expected a direct weather result')
    assert.equal(res.kind, 'weather')
    assert.match(res.notes, /القدس/)
    assert.match(res.notes, /18/)
    // لا مصادر موسوعية في النتيجة المباشرة
    assert.ok(res.sources.every((s) => !/wikipedia/i.test(s.host || '')), JSON.stringify(res.sources))
  } finally { globalThis.fetch = origFetch }
})

test('planSubQueries keeps event phrases whole and single questions intact', () => {
  const ev = planSubQueries('متى وقع زلزال تركيا وسوريا الكبير؟ وما عدد الوفيات؟')
  assert.ok(ev.some((p) => /زلزال/.test(p)), JSON.stringify(ev))
  const single = planSubQueries('ما عاصمة أستراليا؟')
  assert.ok(single.length >= 1)
})

test('planSubQueries splits attached-waw city lists (وغزة، ونابلس)', () => {
  const parts = planSubQueries('ابحث في الويب عن: قارن بين عدد سكان القدس وعدد سكان غزة ونابلس')
  const joined = parts.join(' | ')
  assert.match(joined, /عدد سكان غزه/)
  assert.match(joined, /نابلس/)
  assert.ok(parts.some((p) => p.trim() === 'نابلس' || p.includes('نابلس')), joined)
})

test('queryVariants adds numeric/year/retry forms', () => {
  const stats = queryVariants('كم عدد سكان مدينة القدس اليوم؟')
  assert.ok(stats.some((v) => /عدد|سكان/.test(v)), JSON.stringify(stats))
  const sports = queryVariants('ما نتيجة مباراة فلسطين الأخيرة؟')
  assert.ok(sports.some((v) => /النتيجة|مباراة/.test(v)), JSON.stringify(sports))
  const ev = queryVariants('زلزال تركيا وسوريا')
  assert.ok(ev.some((v) => /الوفيات|المصابين/.test(v)), JSON.stringify(ev))
})

test('classifyIntent detects sports, stats, tech, compare and fresh intents', () => {
  assert.ok(classifyIntent('ما نتيجة مباراة فلسطين الأخيرة؟').includes('sports'))
  assert.ok(classifyIntent('ما نتيجة مباراة فلسطين الأخيرة؟').includes('fresh'))
  assert.ok(classifyIntent('كم عدد سكان القدس؟').includes('stats'))
  assert.ok(classifyIntent('ما أحدث إصدار من ويندوز؟').includes('tech'))
  assert.ok(classifyIntent('قارن بين سكان القدس وغزة').includes('compare'))
})

test('coverageScore rewards sources containing the asked tokens', () => {
  const tokens = keywordTokens('عدد سكان باقة الغربية نهاية 2021')
  const good = coverageScore('باقة الغربية عدد سكانها 30000 نسمة نهاية 2021', tokens)
  const bad = coverageScore('زلزال كوتاهية عام 2011 وفيات 3', tokens)
  assert.ok(good > bad, `good=${good} bad=${bad}`)
  assert.ok(good >= 0.5, `good coverage ${good}`)
})

test('ensurePartCoverage keeps the best source for every city part', () => {
  const merged = [
    { title: 'القدس', url: 'https://ar.wikipedia.org/wiki/القدس', host: 'ar.wikipedia.org', notes: 'عدد سكان القدس الشرقية 595000 نسمة سنة 2020', score: 0.95 },
    { title: 'أخبار', url: 'https://example.com/a', host: 'example.com', notes: 'طقس اليوم مشمس وحار في المنطقة', score: 0.4 },
    { title: 'غزة', url: 'https://www.albawaba.com/gaza', host: 'www.albawaba.com', notes: 'عدد سكان غزة انخفض خلال عامين حسب الجهاز المركزي للإحصاء الفلسطيني', score: 0.5 },
    { title: 'نابلس', url: 'https://www.wafa.ps/nablus', host: 'www.wafa.ps', notes: 'عدد سكان نابلس في الضفة الغربية حسب الإحصاء الفلسطيني', score: 0.45 },
  ]
  const parts = [keywordTokens('عدد سكان القدس'), keywordTokens('عدد سكان غزة'), keywordTokens('عدد سكان نابلس')]
  const out = ensurePartCoverage(merged, parts, 8)
  const urls = out.map((m) => m.url)
  assert.ok(urls.some((u) => u.includes('القدس')), urls.join(','))
  assert.ok(urls.some((u) => u.includes('albawaba')), urls.join(','))
  assert.ok(urls.some((u) => u.includes('wafa')), urls.join(','))
})

test('passesRelevance rejects off-topic noise but keeps direct results', () => {
  const tokens = keywordTokens('عدد سكان غزة')
  const noise = { title: 'طقس اليوم', url: 'https://example.com/w', host: 'example.com', notes: 'مشمس وحار ورطوبة عالية ورياح قوية', kind: 'web' }
  const good = { title: 'سكان غزة', url: 'https://example.com/g', host: 'example.com', notes: 'عدد سكان غزة انخفض بنحو 254 ألف نسمة', kind: 'web' }
  const direct = { title: 'طقس غزة', url: 'https://open-meteo.com', host: 'open-meteo.com', notes: 'مشمس', kind: 'weather' }
  assert.equal(passesRelevance(noise, tokens, ['stats']), false)
  assert.equal(passesRelevance(good, tokens, ['stats']), true)
  assert.equal(passesRelevance(direct, tokens, ['stats']), true)
})

test('extractNumbersDates pulls figures and dates from snippets', () => {
  const out = extractNumbersDates('انخفض عدد السكان بنحو 254,000 نسمة في 6 فبراير 2023 وبلغ 1.98 مليون')
  assert.ok(out.nums.length >= 1, JSON.stringify(out))
  assert.ok(out.dates.length >= 1, JSON.stringify(out))
})

test('findUncoveredParts flags a city with no numeric source (Nablus case)', () => {
  const merged = [
    { title: 'القدس', url: 'https://ar.wikipedia.org/wiki/القدس', host: 'ar.wikipedia.org', notes: 'عدد سكان القدس الشرقية 595000 نسمة سنة 2020', score: 0.9 },
    { title: 'غزة', url: 'https://example.com/gaza', host: 'example.com', notes: 'عدد سكان غزة انخفض بنحو 254 ألف نسمة', score: 0.6 },
  ]
  const parts = [keywordTokens('عدد سكان القدس'), keywordTokens('عدد سكان غزة'), keywordTokens('عدد سكان نابلس')]
  const uncovered = findUncoveredParts(merged, parts, ['stats'])
  assert.deepEqual(uncovered, [2])
  // عند توفر رقم نابلس تنتهي الفجوة
  const withNablus = [...merged, { title: 'نابلس', url: 'https://ar.wikipedia.org/wiki/نابلس', host: 'ar.wikipedia.org', notes: 'يُقدّر عدد سكانها بقرابة 388,321 نسمة حسب إحصاءات عام 2017', score: 0.8 }]
  assert.deepEqual(findUncoveredParts(withNablus, parts, ['stats']), [])
})

test('official multi-domain hint has no site: restriction in code path', async () => {
  const src = await import('node:fs').then((fs) => fs.readFileSync(new URL('../src/lib/searchEngine.js', import.meta.url), 'utf8'))
  assert.ok(!src.includes("site:${"), 'site: domain restriction must be gone')
  assert.match(src, /موقع رسمي إحصاءات/)
})

test('cache TTL is short (<=60s) so repeated questions re-search fresh', async () => {
  const src = await import('node:fs').then((fs) => fs.readFileSync(new URL('../src/lib/searchEngine.js', import.meta.url), 'utf8'))
  const m = src.match(/SEARCH_CACHE_TTL_MS = ([\d_ ]+)/)
  assert.ok(m, 'cache TTL constant exists')
  const ms = Number(m[1].replace(/[_\s]/g, ''))
  assert.ok(ms <= 60_000, `TTL ${ms}ms too long`)
})

test('planWithModel parses model-written search queries', async () => {
  const ask = async () => 'عدد سكان القدس 2020\nعدد سكان غزة إحصاء رسمي\n- عدد سكان نابلس 2017\n'
  const plans = await planWithModel('قارن سكان القدس وغزة ونابلس', ask)
  assert.ok(plans.length >= 3, JSON.stringify(plans))
  assert.ok(plans.some((p) => /نابلس/.test(p)))
  assert.deepEqual(await planWithModel('x', async () => { throw new Error('down') }), [])
})

test('mergeSources dedupes by url and ranks relevant first', () => {
  const tokens = keywordTokens('عدد سكان القدس')
  const merged = mergeSources([
    { title: 'أخبار', url: 'https://example.com/a', host: 'example.com', notes: 'طقس اليوم مشمس وحار' },
    { title: 'القدس', url: 'https://ar.wikipedia.org/wiki/القدس', host: 'ar.wikipedia.org', notes: 'عدد سكان القدس 595000 نسمة سنة 2020' },
    { title: 'القدس مكرر', url: 'https://ar.wikipedia.org/wiki/القدس', host: 'ar.wikipedia.org', notes: 'عدد سكان القدس 595000 نسمة' },
  ], tokens, ['stats'])
  assert.equal(merged.length, 2)
  assert.match(merged[0].url, /wikipedia/)
})
