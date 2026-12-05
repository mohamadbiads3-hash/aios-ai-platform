import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { cleanQuery, currencyLookup, fetchUrlText, placeCandidates, timeLookup, wantsCurrencyInfo, wantsTimeInfo, webResearch } from '../src/weblive.js'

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
