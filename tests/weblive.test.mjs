import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { cleanQuery, currencyLookup, fetchUrlText, newsLookup, placeCandidates, timeLookup, wantsCurrencyInfo, wantsNewsInfo, wantsTimeInfo, webResearch, wikiLookup, weatherLookup } from '../src/weblive.js'
import { parseNewsRss } from '../server/news.js'

const originalFetch = globalThis.fetch

function fakeResponse(body, contentType = 'application/json', status = 200) {
  return {
    status,
    headers: {
      get(name) {
        const key = String(name).toLowerCase()
        if (key === 'content-type') return contentType
        if (key === 'content-length') return String(body.length)
        return null
      },
    },
    text: async () => body,
  }
}

afterEach(() => {
  globalThis.fetch = originalFetch
})

test('fetchUrlText falls through short Jina stub responses to the server fetch fallback', async () => {
  globalThis.fetch = async (url) => {
    const u = String(url)
    if (u.includes('r.jina.ai')) return fakeResponse('Title: Google News\n\nGoogle News', 'text/plain')
    if (u.includes('/api/fetch')) {
      return fakeResponse(JSON.stringify({
        title: 'مقال حقيقي',
        text: 'عدد سكان أستراليا يتجاوز 28 مليون نسمة حسب المكتب الأسترالي للإحصاءات. '.repeat(8),
      }))
    }
    return fakeResponse(JSON.stringify({}))
  }
  const res = await fetchUrlText('https://news.google.com/rss/articles/TOKEN123')
  assert.ok(res, 'expected a page result')
  assert.match(res.notes, /28 مليون نسمة/)
  assert.ok(res.notes.length >= 250, `expected long rescued text, got ${res.notes.length} chars`)
})

test('placeCandidates ignores source-request words (لا يلتقط «المصدر» كمكان)', () => {
  const candidates = placeCandidates('ما حالة الطقس اليوم في القدس؟ واذكر المصدر.')
  assert.ok(candidates[0].includes('القدس'), `first candidate should be القدس, got: ${candidates[0]}`)
  assert.ok(!candidates.some((c) => /\bالمصدر\b/.test(c) && !c.includes('القدس')), JSON.stringify(candidates))
})

test('weatherLookup resolves القدس (not المصدر) via geocoding order', async () => {
  const calls = []
  globalThis.fetch = async (url) => {
    const u = String(url)
    calls.push(u)
    if (u.includes('geocoding-api.open-meteo.com')) {
      const name = new URL(u).searchParams.get('name') || ''
      if (name.includes('القدس')) {
        return fakeResponse(JSON.stringify({ results: [{ name: 'القدس', admin1: 'منطقة القدس', country: 'إسرائيل', timezone: 'Asia/Jerusalem', latitude: 31.77, longitude: 35.21 }] }))
      }
      return fakeResponse(JSON.stringify({ results: [{ name: 'مدينة أخرى', latitude: 0, longitude: 0 }] }))
    }
    if (u.includes('api.open-meteo.com')) {
      return fakeResponse(JSON.stringify({ timezone: 'Asia/Jerusalem', current: { temperature_2m: 18, apparent_temperature: 17, relative_humidity_2m: 60, weather_code: 1, wind_speed_10m: 12, time: '2026-12-08T12:00' }, daily: { time: ['2026-12-08'], temperature_2m_max: [21], temperature_2m_min: [13], precipitation_probability_max: [10] } }))
    }
    throw new Error('unexpected url ' + u)
  }
  const result = await weatherLookup('ما حالة الطقس اليوم في القدس؟ واذكر المصدر.')
  assert.ok(result, 'expected weather result')
  assert.match(result.notes, /القدس/)
  assert.match(result.notes, /18°م/)
})

test('placeCandidates preserves the original ة spelling first (باقة الغربية لا تصبح باقه)', () => {
  const candidates = placeCandidates('طقس باقة الغربية')
  assert.equal(candidates[0], 'باقة الغربية')
  assert.ok(candidates.includes('باقه الغربيه'), 'normalized form kept only as fallback')
  assert.ok(candidates.indexOf('باقة الغربية') < candidates.indexOf('باقه الغربيه'))
})

test('weatherLookup resolves باقة الغربية by best geocoding match, not first result', async () => {
  const calls = []
  globalThis.fetch = async (url) => {
    const u = String(url)
    calls.push(u)
    if (u.includes('geocoding-api.open-meteo.com')) {
      const name = new URL(u).searchParams.get('name') || ''
      if (name === 'باقة الغربية') {
        return fakeResponse(JSON.stringify({ results: [
          { name: 'باقة الحطب', admin1: 'الضفة الغربية', latitude: 32.2, longitude: 35.11, timezone: 'Asia/Hebron' },
          { name: 'باقة الغربية‎', admin1: 'منطقة حيفا', country: 'إسرائيل', latitude: 32.42, longitude: 35.04, timezone: 'Asia/Jerusalem' },
        ] }))
      }
      return fakeResponse(JSON.stringify({ results: [] }))
    }
    if (u.includes('api.open-meteo.com')) {
      return fakeResponse(JSON.stringify({ timezone: 'Asia/Jerusalem', current: { temperature_2m: 21, apparent_temperature: 20, relative_humidity_2m: 55, weather_code: 2, wind_speed_10m: 9, time: '2026-12-09T12:00' }, daily: { time: ['2026-12-09'], temperature_2m_max: [24], temperature_2m_min: [15], precipitation_probability_max: [20] } }))
    }
    throw new Error('unexpected url ' + u)
  }
  const result = await weatherLookup('طقس باقة الغربية')
  assert.ok(result, 'expected weather result for Baqa al-Gharbiyye')
  assert.match(result.notes, /باقة الغربية/)
  assert.match(result.notes, /21°م/)
  assert.equal(result.data?.current?.temp, 21)
  assert.match(result.data?.place || '', /باقة الغربية/)
  assert.doesNotMatch(result.notes, /باقة الحطب/)
  const firstGeo = calls.find((u) => u.includes('geocoding-api'))
  assert.equal(new URL(firstGeo).searchParams.get('name'), 'باقة الغربية')
})

test('placeCandidates keeps the user-written place name first (القدس لا تصبح قدس)', () => {
  const candidates = placeCandidates('ما الطقس اليوم في القدس؟')
  assert.ok(candidates[0].includes('القدس'), `first candidate should keep القدس as written, got: ${candidates[0]}`)
})

test('wantsTimeInfo detects clock questions in Arabic and English', () => {
  assert.equal(wantsTimeInfo('كم الساعة حسب الموقع؟'), true)
  assert.equal(wantsTimeInfo('كم ساعة في القدس؟'), true)
  assert.equal(wantsTimeInfo('ما الوقت الآن؟'), true)
  assert.equal(wantsTimeInfo('what time is it in Cairo?'), true)
  assert.equal(wantsTimeInfo('ما هو مجموع 2 + 2؟'), false)
  assert.equal(placeCandidates('كم الساعة حسب الموقع؟').includes('صقر'), false)
})

test('timeLookup uses the named city timezone from geocoding', async () => {
  globalThis.fetch = async (url) => {
    const u = String(url)
    if (u.includes('geocoding-api.open-meteo.com')) {
      return fakeResponse(JSON.stringify({ results: [{ name: 'القدس', admin1: 'منطقة القدس', country: 'إسرائيل', timezone: 'Asia/Jerusalem', latitude: 31.77, longitude: 35.21 }] }))
    }
    throw new Error('unexpected url ' + u)
  }
  const result = await timeLookup('كم الساعة في القدس؟')
  assert.equal(result.kind, 'time')
  assert.equal(result.data.timezone, 'Asia/Jerusalem')
  assert.match(result.notes, /الوقت الآن:/)
  assert.match(result.data.timeText, /^\d{2}:\d{2}:\d{2}$/)
})

test('cleanQuery strips search filler so results stay on-topic', () => {
  const cleaned = cleanQuery('ابحث لي عن آخر أخبار التقنية')
  assert.ok(!cleaned.startsWith('ابحث'), cleaned)
  assert.match(cleaned, /اخبار/)
  assert.equal(cleanQuery('ما هو الذكاء الاصطناعي؟'), 'الذكاء الاصطناعي'.replace('الذكاء', 'الذكاء'))
})

test('currencyLookup returns Frankfurter rates keyed by the asked currency', async () => {
  assert.equal(wantsCurrencyInfo('ما سعر الدولار اليوم مقابل الشيكل؟'), true)
  assert.equal(wantsCurrencyInfo('ما هو مجموع 2 + 2؟'), false)
  let seenUrl = ''
  globalThis.fetch = async (url) => {
    seenUrl = String(url)
    return fakeResponse(JSON.stringify([
      { date: '2026-12-05', base: 'USD', quote: 'ILS', rate: 3.278 },
      { date: '2026-12-05', base: 'USD', quote: 'EGP', rate: 53.95 },
    ]))
  }
  const result = await currencyLookup('ما سعر الدولار اليوم مقابل الشيكل؟')
  assert.equal(result.kind, 'currency')
  assert.equal(result.data.base, 'USD')
  assert.ok(seenUrl.includes('base=USD'))
  assert.match(result.notes, /1 USD = 3\.278 ILS/)
})

test('fetchUrlText reads a page through Jina Reader', async () => {
  globalThis.fetch = async (url) => {
    assert.match(String(url), /r\.jina\.ai/)
    return fakeResponse('Title: Fetch API\n\nURL Source: https://developer.mozilla.org/docs\n\nBody content here', 'text/plain')
  }
  const page = await fetchUrlText('https://developer.mozilla.org/docs')
  assert.equal(page.kind, 'page')
  assert.equal(page.title, 'Fetch API')
  assert.match(page.notes, /Body content here/)
})

test('webResearch returns DuckDuckGo instant answers for general queries', async () => {
  globalThis.fetch = async (url) => {
    const u = String(url)
    if (u.includes('duckduckgo.com')) {
      return fakeResponse(JSON.stringify({
        Heading: 'Fetch API',
        AbstractText: 'The Fetch API provides an interface for fetching resources.',
        AbstractURL: 'https://developer.mozilla.org/fetch',
        RelatedTopics: [],
      }))
    }
    throw new Error('unexpected url ' + u)
  }
  const result = await webResearch('JavaScript fetch API')
  assert.equal(result.kind, 'web')
  assert.match(result.notes, /Fetch API provides/)
  assert.equal(result.sources[0].host, 'developer.mozilla.org')
})

test('wantsCurrencyInfo ignores بين/ين and interest-rate/gold news phrasing', () => {
  assert.equal(wantsCurrencyInfo('ما العلاقة بين سعر الفائدة والتضخم ولماذا ترفع البنوك المركزية أسعار الفائدة عند التضخم المرتفع؟'), false)
  assert.equal(wantsCurrencyInfo('ما سبب ارتفاع سعر الذهب اليوم؟'), false)
  assert.equal(wantsCurrencyInfo('ما سعر الين الياباني مقابل الدولار؟'), true)
  assert.equal(wantsCurrencyInfo('قارن بين الدولار واليورو'), false)
})

test('wantsNewsInfo detects latest-release and today-price questions', () => {
  assert.equal(wantsNewsInfo('ما أحدث إصدار من نظام أندرويد؟'), true)
  assert.equal(wantsNewsInfo('ما سبب ارتفاع سعر الذهب اليوم؟'), true)
  assert.equal(wantsNewsInfo('من هو ابن سينا؟'), false)
  assert.equal(wantsNewsInfo('قارن بين التمثيل الضوئي والتنفس الخلوي'), false)
})

test('wikiLookup rejects irrelevant titles (no more Windows for Android queries)', async () => {
  globalThis.fetch = async (url) => {
    const u = String(url)
    if (u.includes('list=search')) {
      return fakeResponse(JSON.stringify({ query: { search: [{ title: 'مايكروسوفت ويندوز' }] } }))
    }
    return fakeResponse(JSON.stringify({ query: { pages: { 1: { title: 'مايكروسوفت ويندوز', extract: 'نظام تشغيل من إنتاج مايكروسوفت صدر عام 1985.' } } } }))
  }
  const result = await wikiLookup('ما أحدث إصدار من نظام أندرويد؟', 'ar')
  assert.equal(result, null)
})

test('wikiLookup picks the capital sentence from the extract', async () => {
  globalThis.fetch = async (url) => {
    const u = String(url)
    if (u.includes('list=search')) {
      return fakeResponse(JSON.stringify({ query: { search: [{ title: 'أستراليا' }] } }))
    }
    return fakeResponse(JSON.stringify({
      query: {
        pages: {
          1: {
            title: 'أستراليا',
            extract: 'أستراليا دولة ذات سيادة تضم البر الرئيسي للقارة الأسترالية. تقع أستراليا في نصف الكرة الجنوبي بين المحيطين الهندي والهادئ. عاصمة أستراليا هي كانبرا، وهي مدينة مخططة بُنيت خصيصًا لتكون العاصمة.',
          },
        },
      },
    }))
  }
  const result = await wikiLookup('ما عاصمة أستراليا؟', 'ar')
  assert.equal(result.kind, 'encyclopedia')
  assert.match(result.notes, /كانبرا/)
})

test('newsLookup reads items from the /api/news server proxy', async () => {
  globalThis.fetch = async (url) => {
    assert.match(String(url), /\/api\/news\?q=/)
    return fakeResponse(JSON.stringify({
      items: [
        { title: 'غوغل تبدأ اختبار أندرويد 18', link: 'https://news.google.com/rss/articles/x', pubDate: 'Sat, 05 Dec 2026 10:00:00 GMT', source: 'العين الإخبارية' },
      ],
    }))
  }
  const result = await newsLookup('ما أحدث إصدار من نظام أندرويد؟')
  assert.equal(result.kind, 'news')
  assert.match(result.notes, /أندرويد 18/)
  assert.equal(result.sources[0].host, 'news.google.com')
})

test('parseNewsRss extracts real items and skips the channel title', () => {
  const xml = `<rss><channel><title>أخبار Google</title>
    <item><title>ارتفاع الذهب لليوم الثاني - اليوم السابع</title><link>https://news.google.com/rss/articles/abc</link><pubDate>Sat, 05 Dec 2026 09:00:00 GMT</pubDate><source url="https://example.com">اليوم السابع</source></item>
    <item><title><![CDATA[أسعار الذهب اليوم]]></title><link>https://news.google.com/rss/articles/def</link><pubDate>Sat, 05 Dec 2026 08:00:00 GMT</pubDate></item>
  </channel></rss>`
  const items = parseNewsRss(xml)
  assert.equal(items.length, 2)
  assert.match(items[0].title, /ارتفاع الذهب/)
  assert.equal(items[1].title, 'أسعار الذهب اليوم')
})

test('webResearch returns null when every source is empty', async () => {
  globalThis.fetch = async (url) => {
    const u = String(url)
    if (u.includes('wikipedia.org')) return fakeResponse(JSON.stringify({ query: { search: [] } }))
    if (u.includes('duckduckgo.com')) return fakeResponse(JSON.stringify({ RelatedTopics: [] }))
    return fakeResponse(JSON.stringify({}))
  }
  const result = await webResearch('xyzzy nonexistent quantum flux capacitor')
  assert.equal(result, null)
})
