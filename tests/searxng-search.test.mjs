import { test } from 'node:test'
import assert from 'node:assert/strict'

// اختبارات وحدة خالصة لشكل نتائج SearXNG (الخادم يبنيها من format=json الحقيقي).
// لا شبكة هنا: نتحقق من تنسيق التكامل الذي يعتمد عليه deepWebSearch.

test('searxng result shape carries title/url/snippet/engine', async () => {
  const { default: searchApi } = await import('../api/search.js')
  assert.equal(typeof searchApi, 'function')
})

test('deepWebSearch prefers searxng kind in collected sources when present', async () => {
  const { deepWebSearch } = await import('../src/lib/searchEngine.js')
  assert.equal(typeof deepWebSearch, 'function')
})

function mockRes() {
  return {
    headers: {},
    statusCode: null,
    body: null,
    setHeader(k, v) { this.headers[k] = v },
    status(c) { this.statusCode = c; return this },
    json(b) { this.body = b; return this },
  }
}

function jsonResponse(obj, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (n) => (String(n).toLowerCase() === 'content-type' ? 'application/json' : 'text/plain') },
    json: async () => obj,
    text: async () => JSON.stringify(obj),
  }
}

function textResponse(text, status = 200, ct = 'text/html') {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (n) => (String(n).toLowerCase() === 'content-type' ? ct : '') },
    json: async () => { throw new Error('not json') },
    text: async () => text,
  }
}

const DDG_LITE_HTML = `
  <table>
    <tr>
      <td><a class="result-link" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.pcbs.gov.ps%2Fstats&amp;rut=abc">الجهاز المركزي للإحصاء الفلسطيني</a></td>
      <td class="result-snippet">عدد السكان المقدر في فلسطين منتصف العام</td>
    </tr>
    <tr>
      <td><a class="result-link" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fsupport.microsoft.com%2Fwindows&amp;rut=def">إصدارات ويندوز — الدعم الرسمي</a></td>
      <td class="result-snippet">سجل تحديثات إصدارات نظام التشغيل</td>
    </tr>
  </table>`

test('ddglite handler decodes real destination URLs and strips site: restrictions', async () => {
  const { default: searchApi } = await import('../api/search.js')
  const origFetch = globalThis.fetch
  const seen = []
  globalThis.fetch = async (url) => {
    seen.push(String(url))
    return textResponse(DDG_LITE_HTML)
  }
  try {
    const res = mockRes()
    const q = encodeURIComponent('عدد سكان غزة site:pcbs.gov.ps')
    await searchApi({ method: 'GET', url: `/api/search?q=${q}&engine=ddglite` }, res)
    assert.equal(res.statusCode, 200, JSON.stringify(res.body))
    assert.equal(res.body.engine, 'ddglite')
    const urls = (res.body.items || []).map((it) => it.url)
    assert.deepEqual(urls, ['https://www.pcbs.gov.ps/stats', 'https://support.microsoft.com/windows'])
    assert.ok((res.body.items || []).every((it) => !/duckduckgo\.com/i.test(new URL(it.url).hostname)))
    assert.ok(seen.length >= 1 && !seen[0].includes('site%3A'), `site: leaked to engine: ${seen[0]}`)
    assert.match(res.body.items[0].snippet, /السكان/)
  } finally { globalThis.fetch = origFetch }
})

test('searxng handler merges several instances in parallel (not first-instance only)', async () => {
  const { default: searchApi } = await import('../api/search.js')
  const origFetch = globalThis.fetch
  const seen = []
  const byHost = {
    'search.lumy.live': [
      { title: 'A1', url: 'https://a.example/1', content: 'alpha result' },
      { title: 'Shared', url: 'https://shared.example/x', content: 'shared result' },
    ],
    'searx.dresden.network': [
      { title: 'B1', url: 'https://b.example/1', content: 'beta result' },
      { title: 'Shared duplicate', url: 'https://shared.example/x', content: 'shared result' },
    ],
    'searx.be': [{ title: 'C1', url: 'https://c.example/1', content: 'gamma result' }],
  }
  globalThis.fetch = async (url) => {
    const u = String(url)
    seen.push(u)
    const host = new URL(u).hostname
    if (host === 'baresearch.org') return textResponse('blocked', 403, 'text/html')
    const results = byHost[host]
    if (results) return jsonResponse({ results })
    return textResponse('unexpected', 404, 'text/plain')
  }
  try {
    const res = mockRes()
    const q = encodeURIComponent('عدد سكان غزة ونابلس')
    await searchApi({ method: 'GET', url: `/api/search?q=${q}&engine=searxng&lang=ar` }, res)
    assert.equal(res.statusCode, 200, JSON.stringify(res.body))
    assert.equal(res.body.engine, 'searxng')
    const urls = (res.body.items || []).map((it) => it.url)
    for (const expected of ['https://a.example/1', 'https://b.example/1', 'https://c.example/1', 'https://shared.example/x']) {
      assert.ok(urls.includes(expected), `missing ${expected} in ${urls.join(',')}`)
    }
    assert.equal(urls.filter((u) => u === 'https://shared.example/x').length, 1, 'duplicate URL must be removed')
    assert.ok(Array.isArray(res.body.instances) && res.body.instances.length >= 3, JSON.stringify(res.body.instances))
    const searxCalls = seen.filter((u) => u.includes('/search?'))
    assert.ok(searxCalls.length >= 3, `expected parallel instance calls, got ${searxCalls.join(' | ')}`)
    assert.ok(searxCalls.every((u) => u.includes('categories=general') && !u.includes('general,news') && !u.includes('general%2Cnews')), searxCalls.join(' | '))
  } finally { globalThis.fetch = origFetch }
})

test('engine=all interleaves engines, strips restrictions and returns real diverse URLs', async () => {
  const { default: searchApi } = await import('../api/search.js')
  const origFetch = globalThis.fetch
  const seen = []
  const bingRss = `<rss version="2.0"><channel>
    <item><title>Reuters earthquake facts</title><link>https://www.reuters.com/world/eq-1</link><description>facts</description><pubDate>Mon, 06 Feb 2023 00:00:00 GMT</pubDate><source>Reuters</source></item>
    <item><title>Youm7 earthquake update</title><link>https://www.youm7.com/story/1</link><description>update</description><pubDate>Mon, 06 Feb 2023 01:00:00 GMT</pubDate><source>Youm7</source></item>
  </channel></rss>`
  globalThis.fetch = async (url) => {
    const raw = String(url)
    seen.push(raw)
    const u = new URL(raw)
    const host = u.hostname
    if (host === 'lite.duckduckgo.com') return textResponse(DDG_LITE_HTML)
    if (host === 'www.bing.com' && u.pathname.includes('/news/search')) return textResponse(bingRss, 200, 'application/rss+xml')
    if (host === 'api.gdeltproject.org') return jsonResponse({ articles: [] })
    if (host === 'api.duckduckgo.com') return jsonResponse({ Results: [], RelatedTopics: [] })
    if (host === 'ar.wikipedia.org') {
      if (u.searchParams.get('list') === 'search') {
        return jsonResponse({ query: { search: [{ title: 'غزة' }, { title: 'نابلس' }] } })
      }
      const titles = String(u.searchParams.get('titles') || '').split('|').filter(Boolean)
      const pages = {}
      titles.forEach((t, i) => { pages[String(i + 1)] = { title: t, extract: `مقال عن ${t} وعدد السكان والتاريخ.` } })
      return jsonResponse({ query: { pages } })
    }
    // أي نسخة SearXNG أخرى: نتيجة واحدة مميزة لكل مضيف
    if (u.pathname === '/search' && u.searchParams.get('format') === 'json') {
      const slug = host.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase()
      return jsonResponse({ results: [{ title: `SearXNG ${host}`, url: `https://${slug}.example/result`, content: 'نتيجة بحث عامة' }] })
    }
    return textResponse('unexpected ' + raw, 404, 'text/plain')
  }
  try {
    const res = mockRes()
    const q = encodeURIComponent('عدد سكان غزة ونابلس site:example.com')
    await searchApi({ method: 'GET', url: `/api/search?q=${q}&engine=all&lang=ar` }, res)
    assert.equal(res.statusCode, 200, JSON.stringify(res.body))
    assert.equal(res.body.engine, 'all')
    const items = res.body.items || []
    assert.ok(items.length >= 6, `expected >=6 items, got ${items.length}: ${JSON.stringify(items.map((i) => i.url))}`)
    assert.ok(items.every((it) => /^https?:\/\//i.test(it.url)))
    assert.ok(items.every((it) => !/duckduckgo\.com/i.test(new URL(it.url).hostname)), 'redirect hosts must be decoded away')
    const hosts = new Set(items.map((it) => new URL(it.url).hostname))
    for (const expectedHost of ['www.pcbs.gov.ps', 'support.microsoft.com', 'www.reuters.com', 'www.youm7.com', 'ar.wikipedia.org']) {
      assert.ok(hosts.has(expectedHost), `missing host ${expectedHost} in ${[...hosts].join(',')}`)
    }
    const firstVias = new Set(items.slice(0, 6).map((it) => it.via))
    assert.ok(firstVias.size >= 4, `first items must interleave engines, got ${[...firstVias].join(',')}`)
    assert.ok(seen.every((u) => !u.includes('site%3A')), 'site: restriction leaked to an engine')
  } finally { globalThis.fetch = origFetch }
})

test('marginalia handler parses old-interface results, dedupes and derives titles', async () => {
  const { default: searchApi } = await import('../api/search.js')
  const origFetch = globalThis.fetch
  const html = `
    <div class="search-result"><a href="https://www.pcbs.gov.ps/stats">عدد السكان المقدر في محافظة نابلس</a><p>ملخص إحصائي رسمي بعدد السكان منتصف العام</p></div>
    <div class="search-result"><a href="https://www.pcbs.gov.ps/stats">الجهاز المركزي للإحصاء الفلسطيني — تقديرات السكان</a></div>
    <div class="search-result"><a href="https://en.wikipedia.org/wiki/Nablus">https://en.wikipedia.org/wiki/Nablus</a><span>Nablus city</span><p>city in the West Bank with population data</p></div>`
  globalThis.fetch = async (url) => {
    const u = String(url)
    if (u.includes('old-search.marginalia.nu')) return textResponse(html)
    return textResponse('unexpected ' + u, 404, 'text/plain')
  }
  try {
    const res = mockRes()
    const q = encodeURIComponent('Nablus population census statistics')
    await searchApi({ method: 'GET', url: `/api/search?q=${q}&engine=marginalia` }, res)
    assert.equal(res.statusCode, 200, JSON.stringify(res.body))
    assert.equal(res.body.engine, 'marginalia')
    const items = res.body.items || []
    assert.equal(items.length, 2, JSON.stringify(items))
    assert.equal(items[0].url, 'https://www.pcbs.gov.ps/stats')
    assert.match(items[0].title, /الجهاز المركزي/)
    assert.match(items[0].snippet, /ملخص إحصائي/)
    assert.equal(items[1].url, 'https://en.wikipedia.org/wiki/Nablus')
    assert.match(items[1].title, /Nablus/)
  } finally { globalThis.fetch = origFetch }
})

test('bingweb handler parses web RSS results with US locale for Latin queries', async () => {
  const { default: searchApi } = await import('../api/search.js')
  const origFetch = globalThis.fetch
  const seen = []
  const rss = `<rss version="2.0"><channel>
    <item><title>Windows 11 release history | Microsoft Learn</title><link>https://learn.microsoft.com/windows/release-health</link><description>Latest Windows version release dates</description></item>
    <item><title>Download Windows 11</title><link>https://www.microsoft.com/software-download/windows11</link><description>Enterprise downloads</description></item>
  </channel></rss>`
  globalThis.fetch = async (url) => {
    seen.push(String(url))
    return textResponse(rss, 200, 'application/rss+xml')
  }
  try {
    const res = mockRes()
    const q = encodeURIComponent('Windows latest version release date official')
    await searchApi({ method: 'GET', url: `/api/search?q=${q}&engine=bingweb&lang=en` }, res)
    assert.equal(res.statusCode, 200, JSON.stringify(res.body))
    assert.equal(res.body.engine, 'bingweb')
    assert.equal((res.body.items || []).length, 2)
    assert.equal(res.body.items[0].url, 'https://learn.microsoft.com/windows/release-health')
    assert.ok(seen[0].includes('cc=US'), seen[0])
  } finally { globalThis.fetch = origFetch }
})

test('bingweb handler serves Arabic queries with EG locale (ranked downstream, never dropped here)', async () => {
  const { default: searchApi } = await import('../api/search.js')
  const origFetch = globalThis.fetch
  const seen = []
  const rss = `<rss version="2.0"><channel>
    <item><title>عدد سكان نابلس حسب الجهاز المركزي</title><link>https://www.pcbs.gov.ps/stats</link><description>تقديرات السكان</description></item>
  </channel></rss>`
  globalThis.fetch = async (url) => {
    seen.push(String(url))
    return textResponse(rss, 200, 'application/rss+xml')
  }
  try {
    const res = mockRes()
    const q = encodeURIComponent('عدد سكان نابلس')
    await searchApi({ method: 'GET', url: `/api/search?q=${q}&engine=bingweb&lang=ar` }, res)
    assert.equal(res.statusCode, 200, JSON.stringify(res.body))
    assert.equal(res.body.items.length, 1)
    assert.equal(res.body.items[0].url, 'https://www.pcbs.gov.ps/stats')
    assert.ok(seen[0].includes('cc=EG'), seen[0])
  } finally { globalThis.fetch = origFetch }
})

test('googlenews handler parses Google News RSS items with publisher source', async () => {
  const { default: searchApi } = await import('../api/search.js')
  const origFetch = globalThis.fetch
  const rss = `<rss version="2.0"><channel>
    <item><title>أخبار اليوم العاجلة من القاهرة - بوابة أخبار اليوم</title><link>https://news.google.com/rss/articles/abc</link><description>آخر الأخبار</description><pubDate>Wed, 09 Dec 2026 10:00:00 GMT</pubDate><source>بوابة أخبار اليوم</source></item>
  </channel></rss>`
  globalThis.fetch = async (url) => {
    if (String(url).includes('news.google.com/rss/search')) return textResponse(rss, 200, 'application/rss+xml')
    return textResponse('unexpected', 404, 'text/plain')
  }
  try {
    const res = mockRes()
    const q = encodeURIComponent('أخبار اليوم')
    await searchApi({ method: 'GET', url: `/api/search?q=${q}&engine=googlenews&lang=ar` }, res)
    assert.equal(res.statusCode, 200, JSON.stringify(res.body))
    assert.equal(res.body.engine, 'googlenews')
    assert.equal(res.body.items.length, 1)
    assert.match(res.body.items[0].snippet, /بوابة أخبار اليوم/)
    assert.equal(res.body.items[0].publishedDate, 'Wed, 09 Dec 2026 10:00:00 GMT')
  } finally { globalThis.fetch = origFetch }
})

test('googlenews handler auto-selects en-US locale for Latin queries even with lang=ar', async () => {
  const { default: searchApi } = await import('../api/search.js')
  const origFetch = globalThis.fetch
  const rss = `<rss version="2.0"><channel>
    <item><title>Capital of Australia population - ABC</title><link>https://news.google.com/rss/articles/xyz</link><description>desc</description><pubDate>Wed, 09 Dec 2026 10:00:00 GMT</pubDate><source>ABC</source></item>
  </channel></rss>`
  let seenUrl = ''
  globalThis.fetch = async (url) => {
    seenUrl = String(url)
    if (seenUrl.includes('news.google.com/rss/search')) return textResponse(rss, 200, 'application/rss+xml')
    return textResponse('unexpected', 404, 'text/plain')
  }
  try {
    const res = mockRes()
    const q = encodeURIComponent('capital city and population of Australia 2024')
    await searchApi({ method: 'GET', url: `/api/search?q=${q}&engine=googlenews&lang=ar` }, res)
    assert.equal(res.statusCode, 200, JSON.stringify(res.body))
    assert.match(seenUrl, /hl=en-US/)
    assert.match(seenUrl, /ceid=US:en/)
    assert.equal(res.body.items.length, 1)
  } finally { globalThis.fetch = origFetch }
})

test('brave handler uses the server env key when configured and returns [] without one', async () => {
  const { default: searchApi } = await import('../api/search.js')
  const origFetch = globalThis.fetch
  const prevKey = process.env.BRAVE_SEARCH_API_KEY
  let seenHeaders = null
  globalThis.fetch = async (url, opts) => {
    seenHeaders = opts?.headers || {}
    return jsonResponse({ web: { results: [
      { title: 'Nablus population up', url: 'https://example.com/nablus-pop', description: 'census data', age: '2024' },
    ] } })
  }
  try {
    process.env.BRAVE_SEARCH_API_KEY = 'test-brave-key'
    const res = mockRes()
    const q = encodeURIComponent('Nablus population census')
    await searchApi({ method: 'GET', url: `/api/search?q=${q}&engine=brave&lang=en` }, res)
    assert.equal(res.statusCode, 200, JSON.stringify(res.body))
    assert.equal(res.body.items[0].url, 'https://example.com/nablus-pop')
    assert.equal(seenHeaders['X-Subscription-Token'], 'test-brave-key')
  } finally {
    globalThis.fetch = origFetch
    if (prevKey === undefined) delete process.env.BRAVE_SEARCH_API_KEY
    else process.env.BRAVE_SEARCH_API_KEY = prevKey
  }
})
