import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  planSubQueries, queryVariants, classifyIntent, coverageScore, mergeSources, ensurePartCoverage,
  passesRelevance, extractNumbersDates, findUncoveredParts, planWithModel, deepWebSearch,
  sanitizeSearchQuery, flattenCollectedResults, conceptCoverageScore, selectBestFiveSources,
  ddgLiteDirect, wikiExternalLinksLookup, distinctiveConceptKeys, extractEvidence, sourceWeightForTest,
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

test('passesRelevance requires a distinctive entity token, not generic words only', () => {
  const winTokens = keywordTokens('ما أحدث إصدار من ويندوز وتاريخ إصداره؟')
  const iosNews = { title: 'آبل توقف إصدار iOS 18.6.2 وتحذر من الترقية', url: 'https://example.com/ios', host: 'example.com', notes: 'أحدث إصدار وتاريخ الإصدار الجديد من نظام التشغيل', kind: 'web' }
  const windowsNews = { title: 'إصدارات ويندوز 11 — سجل التحديثات', url: 'https://example.com/win', host: 'example.com', notes: 'آخر تحديث لإصدار ويندوز وتاريخ إصداره', kind: 'web' }
  assert.equal(passesRelevance(iosNews, winTokens, ['tech']), false)
  assert.equal(passesRelevance(windowsNews, winTokens, ['tech']), true)
  const cityTokens = keywordTokens('عدد سكان نابلس')
  const otherCity = { title: 'عدد سكان القاهرة اليوم', url: 'https://example.com/cairo', host: 'example.com', notes: 'عدد سكان المدينة وفق آخر إحصاء رسمي', kind: 'web' }
  assert.equal(passesRelevance(otherCity, cityTokens, ['stats']), false)
})

test('distinctiveConceptKeys isolates place/product concepts from generic intent words', () => {
  assert.deepEqual(distinctiveConceptKeys(keywordTokens('عدد سكان نابلس')), ['geo-nablus'])
  assert.deepEqual(distinctiveConceptKeys(keywordTokens('ما أحدث إصدار من ويندوز وتاريخ إصداره؟')), ['windows'])
  assert.deepEqual(distinctiveConceptKeys(keywordTokens('أخبار اليوم')), [])
  assert.deepEqual(distinctiveConceptKeys(keywordTokens('زلزال تركيا وسوريا وعدد الوفيات')).sort(), ['earthquake', 'geo-syria', 'geo-turkey'])
})

test('conceptCoverageScore matches meaning across languages/synonyms, not letters', () => {
  const winTokens = keywordTokens('ما أحدث إصدار من ويندوز وتاريخ إصداره؟')
  const english = conceptCoverageScore('Windows 11 latest version release date official', winTokens)
  const iosOnly = conceptCoverageScore('iOS latest release date update', winTokens)
  assert.ok(english >= 0.99, `english=${english}`)
  // iOS يطابق المفاهيم العامة (latest/release/date) لكن لا يطابق مفهوم windows:
  // التغطية وحدها لا تكفي — بوابة passesRelevance هي التي ترفضه لغياب الكيان.
  assert.ok(iosOnly < english, `iosOnly=${iosOnly} english=${english}`)
  assert.equal(passesRelevance({ title: 'iOS release', url: 'https://example.com/ios', host: 'example.com', notes: 'latest release date update', kind: 'web' }, winTokens, ['tech']), false)
  const popTokens = keywordTokens('عدد سكان غزة')
  assert.ok(conceptCoverageScore('Gaza population census 2141000 inhabitants 2023', popTokens) >= 0.99)
  assert.equal(conceptCoverageScore('tents winter suffering needs aid', popTokens), 0)
})

test('passesRelevance accepts an English source for an Arabic question by concept', () => {
  const winTokens = keywordTokens('ما أحدث إصدار من ويندوز وتاريخ إصداره؟')
  const englishWindows = { title: 'Windows 11 release history', url: 'https://example.com/win11', host: 'example.com', notes: 'Latest Windows version and its release date', kind: 'web' }
  assert.equal(passesRelevance(englishWindows, winTokens, ['tech']), true)
  const popTokens = keywordTokens('عدد سكان نابلس')
  const englishNablus = { title: 'Nablus population', url: 'https://example.com/nablus', host: 'example.com', notes: 'The population of Nablus was 388321 in the 2017 census', kind: 'web' }
  assert.equal(passesRelevance(englishNablus, popTokens, ['stats']), true)
  const englishCairo = { title: 'Cairo population', url: 'https://example.com/cairo', host: 'example.com', notes: 'Population statistics and census data', kind: 'web' }
  assert.equal(passesRelevance(englishCairo, popTokens, ['stats']), false)
  // سؤال بصياغة مرادفة: كلمات «رسمي/يقطن» العامة لا تفي بوابة الكيان — تعداد دولة أخرى يُرفض
  const synonymTokens = keywordTokens('كم نسمة يقطن نابلس وفق أحدث تعداد رسمي؟')
  const canadaCensus = { title: 'الكنديون مدعوون لملء استمارة التعداد السكاني الرسمي', url: 'https://example.com/canada', host: 'example.com', notes: 'بدأ الكنديون بتلقي استمارة التعداد السكاني الرسمي لعام 2026', kind: 'web' }
  assert.equal(passesRelevance(canadaCensus, synonymTokens, ['stats']), false)
  // جولة ثانية بصياغة نظام مضافة («أحدث التطورات وتفاصيل»): يجب ذكر الكيان نفسه
  const secondRoundTokens = keywordTokens('كم نسمة يقطن نابلس وفق أحدث تعداد رسمي؟ — أرقام وتفاصيل رسمية وأحدث التطورات ووجهات نظر متعارضة')
  const healthNews = { title: 'آخر تطورات الحالة الصحية لمحمد منير.. مصدر بوزارة الصحة يكشف تفاصيل جديدة', url: 'https://example.com/health', host: 'example.com', notes: 'آخر التطورات الصحية خلال الساعات الأخيرة وتفاصيل جديدة من مصدر مسؤول', kind: 'web' }
  assert.equal(passesRelevance(healthNews, secondRoundTokens, ['stats']), false)
})

test('queryVariants includes semantic English formulations for stats and tech questions', () => {
  const stats = queryVariants('كم عدد سكان مدينة القدس اليوم؟')
  assert.ok(stats.some((v) => /population census statistics/i.test(v)), JSON.stringify(stats))
  const tech = queryVariants('ما أحدث إصدار من ويندوز وتاريخ إصداره؟')
  assert.ok(tech.some((v) => /Windows latest version release date/i.test(v)), JSON.stringify(tech))
  const ev = queryVariants('زلزال تركيا وسوريا وعدد الوفيات')
  assert.ok(ev.some((v) => /earthquake death toll/i.test(v)), JSON.stringify(ev))
  // صياغة بمرادفات عربية خالصة تتحول لاستعلام إنجليزي كامل بالكيان نفسه
  const synonymQ = queryVariants('كم نسمة يقطن نابلس وفق أحدث تعداد رسمي؟')
  assert.ok(synonymQ.some((v) => v.toLowerCase() === 'nablus population census statistics'), JSON.stringify(synonymQ))
  const winSyn = queryVariants('ما آخر نسخة ويندوز ومتى نزلت؟')
  assert.ok(winSyn.some((v) => v === 'Windows latest version release date official'), JSON.stringify(winSyn))
  const restQ = queryVariants('أفضل مطعم في نابلس')
  assert.ok(restQ.some((v) => /best restaurants reviews ratings/i.test(v)), JSON.stringify(restQ))
  const flightQ = queryVariants('أرخص طيران إلى دبي')
  assert.ok(flightQ.some((v) => /cheap flights to Dubai/i.test(v)), JSON.stringify(flightQ))
  const capQ = queryVariants('ما عاصمة أستراليا؟')
  assert.ok(capQ.some((v) => /capital city/i.test(v)), JSON.stringify(capQ))
})

test('extractEvidence picks the answering sentence (entity + number) over filler', () => {
  const text = 'نابلس مدينة فلسطينية تقع في الضفة الغربية ويزورها السياح كثيرًا. يُقدّر عدد سكان نابلس بقرابة 388,321 نسمة حسب إحصاءات عام 2017. الطقس اليوم مشمس والأسواق مفتوحة حتى المساء.'
  const ev = extractEvidence(text, keywordTokens('عدد سكان نابلس'), ['stats'])
  assert.match(ev, /388,321/)
  assert.doesNotMatch(ev, /الطقس اليوم مشمس/)
})

test('findUncoveredParts treats an English population source as covering an Arabic part', () => {
  const parts = [keywordTokens('عدد سكان نابلس')]
  const merged = [{ title: 'Nablus population', url: 'https://example.com/nablus', host: 'example.com', notes: 'The population of Nablus was 388321 in the 2017 census', score: 0.8 }]
  assert.deepEqual(findUncoveredParts(merged, parts, ['stats']), [])
  const uncovered = [{ title: 'Nablus weather', url: 'https://example.com/w', host: 'example.com', notes: 'sunny and warm today', score: 0.4 }]
  assert.deepEqual(findUncoveredParts(uncovered, parts, ['stats']), [0])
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

test('sanitizeSearchQuery removes every domain restriction (site:, include_domains)', () => {
  assert.equal(sanitizeSearchQuery('عدد سكان غزة site:pcbs.gov.ps'), 'عدد سكان غزة')
  assert.equal(sanitizeSearchQuery('أحدث إصدار ويندوز -site:microsoft.com include_domains=bbc.com'), 'أحدث إصدار ويندوز')
  assert.equal(sanitizeSearchQuery('windows 11 latest release'), 'windows 11 latest release')
  const variants = queryVariants('عدد سكان غزة site:example.com')
  assert.ok(variants.every((v) => !/site:/i.test(v)), JSON.stringify(variants))
  assert.ok(variants.some((v) => /غزة|غزه/.test(v)), JSON.stringify(variants))
})

test('planWithModel strips domain restrictions from model-written queries', async () => {
  const ask = async () => 'عدد سكان غزة site:pcbs.gov.ps\nأحدث إصدار ويندوز include_domains=microsoft.com\n'
  const plans = await planWithModel('عدد سكان غزة وأحدث إصدار ويندوز', ask)
  assert.equal(plans.length, 2, JSON.stringify(plans))
  assert.ok(plans.every((p) => !/site:|include_domains/i.test(p)), JSON.stringify(plans))
  assert.ok(plans.some((p) => /غزة|غزه/.test(p)), JSON.stringify(plans))
})

test('flattenCollectedResults binds each line to its own real URL, title and host', () => {
  const flat = flattenCollectedResults([{
    kind: 'web-all',
    title: 'بحث شامل — عدد سكان غزة',
    notes: '- الجهاز المركزي للإحصاء الفلسطيني — عدد السكان المقدر (https://www.pcbs.gov.ps/stats)\n- إصدارات ويندوز — الدعم الرسمي (https://support.microsoft.com/win)\n- مقال غزة — ويكيبيديا (https://ar.wikipedia.org/wiki/غزة)',
    sources: [
      { title: 'الجهاز المركزي للإحصاء الفلسطيني', url: 'https://www.pcbs.gov.ps/stats', host: 'www.pcbs.gov.ps' },
      { title: 'إصدارات ويندوز', url: 'https://support.microsoft.com/win', host: 'support.microsoft.com' },
      { title: 'ويكيبيديا: غزة', url: 'https://ar.wikipedia.org/wiki/غزة', host: 'ar.wikipedia.org' },
    ],
  }])
  assert.equal(flat.length, 3, JSON.stringify(flat))
  assert.deepEqual(flat.map((f) => f.host), ['www.pcbs.gov.ps', 'support.microsoft.com', 'ar.wikipedia.org'])
  assert.deepEqual(flat.map((f) => f.url), ['https://www.pcbs.gov.ps/stats', 'https://support.microsoft.com/win', 'https://ar.wikipedia.org/wiki/غزة'])
  assert.match(flat[0].title, /المركزي/)
  assert.match(flat[1].title, /ويندوز/)
})

test('deepWebSearch executes model-planned queries and returns their real sources', async () => {
  const origFetch = globalThis.fetch
  const seen = []
  let plannerPrompt = ''
  const json = (obj) => ({ ok: true, status: 200, headers: { get: () => 'application/json' }, text: async () => JSON.stringify(obj) })
  globalThis.fetch = async (url) => {
    const u = String(url)
    seen.push(u)
    const parsed = new URL(u)
    if (parsed.hostname === '127.0.0.1' && parsed.pathname === '/api/search') {
      const engine = parsed.searchParams.get('engine') || ''
      const q = parsed.searchParams.get('q') || ''
      if (engine === 'all') {
        return json(q.includes('نابلس')
          ? { items: [{ title: 'سكان نابلس الرسمي', url: 'https://wafa.example/population', snippet: 'عدد سكان نابلس 388321 نسمة حسب إحصاءات 2017', engine: 'test' }] }
          : { items: [] })
      }
      if (engine === 'wiki') {
        return json({ pages: [
          { title: 'نابلس', url: 'https://ar.wikipedia.org/wiki/نابلس', extract: 'عدد سكان نابلس 388321 نسمة حسب إحصاءات عام 2017' },
          { title: 'عدد سكان نابلس', url: 'https://ar.wikipedia.org/wiki/عدد_سكان_نابلس', extract: 'يبلغ عدد سكان نابلس نحو 388321 نسمة وفق إحصاء 2017' },
        ] })
      }
      return json({ items: [] })
    }
    if (parsed.pathname === '/api/news') return json({ items: [] })
    if (parsed.hostname === 'api.duckduckgo.com') return json({})
    if (parsed.hostname === 'r.jina.ai') {
      return { ok: true, status: 200, headers: { get: () => 'text/plain' }, text: async () => 'Title: سكان نابلس\n\nعدد سكان نابلس 388321 نسمة حسب إحصاءات 2017.' }
    }
    if (u.includes('format=json')) return json({ results: [] }) // SearXNG direct: فارغ هنا
    return json({})
  }
  try {
    const ask = async (sys, usr) => {
      plannerPrompt = usr
      return 'نابلس 388321 إحصاء شامل site:wafa.example\n'
    }
    const res = await deepWebSearch('كم عدد سكان نابلس؟', { askModel: ask, deep: false })
    assert.ok(res, 'expected deep search result')
    assert.match(plannerPrompt, /نابلس/)
    const decodedSeen = seen.map((u) => { try { return decodeURIComponent(u) } catch { return u } })
    assert.ok(decodedSeen.some((u) => u.includes('نابلس 388321 إحصاء شامل')), decodedSeen.join('\n'))
    assert.ok(decodedSeen.every((u) => !u.includes('site:')), 'site: restriction leaked into a search request')
    assert.ok(res.sources.some((s) => s.url === 'https://wafa.example/population' && s.host === 'wafa.example'), JSON.stringify(res.sources))
    assert.ok(res.plans.some((p) => /388321/.test(p) && !/site:/i.test(p)), JSON.stringify(res.plans))
    assert.ok(res.evidence?.length >= 1 && res.evidence.some((e) => /388321/.test(e.text)), JSON.stringify(res.evidence))
  } finally { globalThis.fetch = origFetch }
})

test('selectBestFiveSources uses the model ranking when available', async () => {
  const cand = (i) => ({ title: `مصدر ${i}`, url: `https://h${i}.example/${i}`, host: `h${i}.example`, notes: `نتيجة بحث رقم ${i} عن غزة`, kind: 'web', score: 1 - i * 0.05 })
  const pool = [1, 2, 3, 4, 5, 6, 7, 8].map(cand)
  let selectionPrompt = ''
  const ask = async (sys, usr) => { selectionPrompt = usr; return '3\n1\n7\n2\n5\n' }
  const selected = await selectBestFiveSources(pool, { query: 'عدد سكان غزة', askModel: ask, partTokens: [], intents: ['stats'] })
  assert.match(selectionPrompt, /1\. \[h1\.example\]/)
  assert.deepEqual(selected.map((s) => s.url), [
    'https://h3.example/3', 'https://h1.example/1', 'https://h7.example/7', 'https://h2.example/2', 'https://h5.example/5',
  ])
})

test('selectBestFiveSources falls back to diverse deterministic top five without a model', async () => {
  const cand = (i, host, score) => ({ title: `مصدر ${i}`, url: `https://example.com/${i}`, host, notes: 'محتوى', kind: 'web', score })
  const pool = [
    cand(1, 'a.example', 0.9), cand(2, 'a.example', 0.85), cand(3, 'b.example', 0.8),
    cand(4, 'c.example', 0.7), cand(5, 'a.example', 0.65), cand(6, 'd.example', 0.6), cand(7, 'e.example', 0.5),
  ]
  const selected = await selectBestFiveSources(pool, { query: 'سؤال', partTokens: [], intents: [] })
  assert.equal(selected.length, 5)
  assert.deepEqual(selected.map((s) => s.url), [
    'https://example.com/1', 'https://example.com/3', 'https://example.com/4', 'https://example.com/6', 'https://example.com/7',
  ])
})

test('selectBestFiveSources repairs coverage for a part the model ranking missed', async () => {
  const gaza = (i) => ({ title: `غزة ${i}`, url: `https://g${i}.example/gaza`, host: `g${i}.example`, notes: 'عدد سكان غزة 2141000 نسمة عام 2023 حسب الإحصاء', kind: 'web', score: 0.9 - i * 0.05 })
  const nablus = { title: 'نابلس', url: 'https://n.example/nablus', host: 'n.example', notes: 'عدد سكان نابلس 388321 نسمة حسب إحصاءات عام 2017', kind: 'web', score: 0.5 }
  const pool = [gaza(1), gaza(2), gaza(3), gaza(4), nablus]
  const ask = async () => '1\n2\n3\n4\n'
  const parts = [keywordTokens('عدد سكان غزة'), keywordTokens('عدد سكان نابلس')]
  const selected = await selectBestFiveSources(pool, { query: 'عدد سكان غزة ونابلس', askModel: ask, partTokens: parts, intents: ['stats'] })
  assert.ok(selected.some((s) => s.url === 'https://n.example/nablus'), JSON.stringify(selected.map((s) => s.url)))
  assert.equal(selected.length, 5)
})

test('ddgLiteDirect decodes redirect links to real destinations', async () => {
  const origFetch = globalThis.fetch
  const html = `<table><tr><td><a class="result-link" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.pcbs.gov.ps%2Fstats&amp;rut=x">الجهاز المركزي للإحصاء الفلسطيني</a></td><td class="result-snippet">عدد السكان المقدر في محافظة نابلس</td></tr></table>`
  globalThis.fetch = async () => ({
    ok: true, status: 200,
    headers: { get: (n) => (String(n).toLowerCase() === 'content-type' ? 'text/html' : '0') },
    text: async () => html,
  })
  try {
    const res = await ddgLiteDirect('عدد سكان نابلس')
    assert.ok(res, 'expected ddg lite result')
    assert.equal(res.sources[0].url, 'https://www.pcbs.gov.ps/stats')
    assert.equal(res.sources[0].host, 'www.pcbs.gov.ps')
    assert.match(res.notes, /pcbs\.gov\.ps/)
  } finally { globalThis.fetch = origFetch }
})

test('wikiExternalLinksLookup surfaces official sites from the matched article and skips socials', async () => {
  const origFetch = globalThis.fetch
  const json = (obj) => ({
    ok: true, status: 200,
    headers: { get: (n) => (String(n).toLowerCase() === 'content-type' ? 'application/json' : '0') },
    text: async () => JSON.stringify(obj),
  })
  globalThis.fetch = async (url) => {
    const u = new URL(String(url))
    if (u.searchParams.get('list') === 'search') {
      return json({ query: { search: [{ title: 'نابلس' }, { title: 'صرة (نابلس)' }] } })
    }
    if (u.searchParams.get('prop') === 'extlinks') {
      return json({ query: { pages: { 1: { title: 'نابلس', extlinks: [
        { '*': 'https://www.nablus.org/index.php' },
        { '*': 'https://www.facebook.com/nablus' },
        { '*': 'https://www.pcbs.gov.ps/stats?table=1' },
      ] } } } })
    }
    return json({})
  }
  try {
    const res = await wikiExternalLinksLookup('عدد سكان نابلس', 'ar')
    assert.ok(res, 'expected external links result')
    const urls = res.sources.map((s) => s.url)
    assert.ok(urls.includes('https://www.nablus.org/index.php'), urls.join(','))
    assert.ok(urls.includes('https://www.pcbs.gov.ps/stats?table=1'), urls.join(','))
    assert.ok(!urls.some((u) => /facebook\.com/.test(u)), urls.join(','))
    assert.match(res.notes, /نابلس/)
  } finally { globalThis.fetch = origFetch }
})

test('sourceWeight penalizes video-host sources so text pages win selection', () => {
  const textSrc = { title: 'عدد سكان نابلس إحصاء رسمي', notes: 'يُقدّر عدد سكان نابلس بقرابة 388,321 نسمة حسب إحصاءات 2017 الرسمية', host: 'pcbs.gov.ps', kind: 'web' }
  const videoSrc = { title: 'عدد سكان نابلس فيديو', notes: 'شاهد عدد سكان نابلس في هذا الفيديو المصور من المدينة القديمة', host: 'www.youtube.com', kind: 'web' }
  const toks = keywordTokens('عدد سكان نابلس')
  const textW = sourceWeightForTest(textSrc, toks, ['stats'])
  const videoW = sourceWeightForTest(videoSrc, toks, ['stats'])
  assert.ok(textW > videoW, `text ${textW} should beat video ${videoW}`)
})

test('passesRelevance rejects a Wikipedia page whose title does not match the question', () => {
  const tokens = keywordTokens('متى وقع زلزال تركيا وسوريا 2023 وعدد الوفيات')
  const stray = { title: 'ويكيبيديا: القرن 21', url: 'https://ar.wikipedia.org/wiki/القرن_21', host: 'ar.wikipedia.org', notes: 'أحداث عام 2023 في العالم وسوريا وغيرها', kind: 'encyclopedia' }
  const relevant = { title: 'ويكيبيديا: زلزال قهرمان مرعش 2023', url: 'https://ar.wikipedia.org/wiki/زلزال_قهرمان_مرعش_2023', host: 'ar.wikipedia.org', notes: 'وقع الزلزال في تركيا وسوريا عام 2023 وبلغ عدد الوفيات عشرات الآلاف', kind: 'encyclopedia' }
  assert.equal(passesRelevance(stray, tokens, ['event']), false)
  assert.equal(passesRelevance(relevant, tokens, ['event']), true)
})
