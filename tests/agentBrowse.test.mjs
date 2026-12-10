import { test } from 'node:test'
import assert from 'node:assert/strict'
import { agentBrowseSearch, parseAgentAction } from '../src/lib/agentBrowse.js'

function fakeResponse(body, contentType = 'application/json') {
  return {
    status: 200,
    headers: { get: (n) => (String(n).toLowerCase() === 'content-type' ? contentType : '0') },
    text: async () => body,
  }
}

function stubWeb() {
  globalThis.fetch = async (url) => {
    const u = String(url)
    if (u.includes('/api/search')) {
      return fakeResponse(JSON.stringify({
        items: [
          { title: 'نابلس', url: 'https://ar.wikipedia.org/wiki/Nablus', snippet: 'مدينة فلسطينية كبيرة', host: 'ar.wikipedia.org', via: 'wiki' },
          { title: 'طقس نابلس اليوم', url: 'https://example.com/weather', snippet: 'أمطار', host: 'example.com', via: 'bingnews' },
          { title: 'خبر نابلس العاجل', url: 'https://tiny.example/news-stub', snippet: 'آخر أخبار نابلس', host: 'tiny.example', via: 'googlenews' },
          { title: 'نابلس اليوم عاجل', url: 'https://news.google.com/rss/articles/TOKEN', snippet: 'آخر تطورات نابلس', host: 'news.google.com', via: 'googlenews' },
        ],
      }))
    }
    if (u.includes('lite.duckduckgo.com')) return fakeResponse('<html></html>', 'text/html')
    if (u.includes('format=json')) return fakeResponse(JSON.stringify({ results: [] }))
    if (u.includes('r.jina.ai')) {
      if (u.includes('tiny.example')) return fakeResponse('Title: Google News\n\nGoogle News', 'text/plain')
      return fakeResponse('Title: نابلس\n\nنابلس مدينة فلسطينية كبيرة تقع في شمال الضفة الغربية ويبلغ عدد سكانها مئات الآلاف. تُعد نابلس مركزًا تجاريًا وثقافيًا مهمًا في المنطقة منذ مئات السنين وتشتهر بأسواقها القديمة. يُقدّر عدد سكان نابلس بقرابة 388,321 نسمة حسب إحصاءات عام 2017 الرسمية. تضم المدينة جامعات ومعالم تاريخية كثيرة يقصدها الزوار من كل مكان. وتتميز بجبالها المحيطة وأجوائها المعتدلة في معظم فصول السنة.', 'text/plain')
    }
    return fakeResponse(JSON.stringify({}))
  }
}

test('parseAgentAction extracts JSON actions and rejects prose', () => {
  assert.deepEqual(parseAgentAction('{"action":"search","query":"عدد سكان نابلس"}'), {
    action: 'search', query: 'عدد سكان نابلس', url: '', answer: '',
  })
  assert.deepEqual(parseAgentAction('سأبحث الآن عن نابلس'), {
    action: 'search', query: 'نابلس', url: '', answer: '',
  })
  assert.equal(parseAgentAction('{"action":"guess"}'), null)
  assert.equal(parseAgentAction('prefix {"action":"open","url":"https://x.example/a"} suffix').action, 'open')
  // صيغ نصية متسامحة للنماذج المحلية الضعيفة JSON
  assert.deepEqual(parseAgentAction('بحث: عدد سكان نابلس إحصاء رسمي'), {
    action: 'search', query: 'عدد سكان نابلس إحصاء رسمي', url: '', answer: '',
  })
  assert.equal(parseAgentAction('{"action":"بحث","query":"نابلس"}').action, 'search')
  assert.equal(parseAgentAction('سأفتح الرابط https://ar.wikipedia.org/wiki/Nablus الآن').action, 'open')
  assert.equal(parseAgentAction('إجابة: الجواب هو كذا [1]').action, 'finish')
  assert.deepEqual(parseAgentAction('سأبحث عن عدد سكان نابلس الآن'), {
    action: 'search', query: 'عدد سكان نابلس الآن', url: '', answer: '',
  })
  assert.equal(parseAgentAction('العدد هو 388,321 نسمة حسب الإحصاءات الرسمية لعام 2017 وهذا موثق في المصدر [1]').action, 'finish')
  assert.equal(parseAgentAction('https://ar.wikipedia.org/wiki/Nablus').action, 'open')
  // نثر طويل مع رابط بلا كلمة فتح: يُصنّف فتحًا (التحقق في الحلقة ضد المعروض)
  assert.equal(parseAgentAction('سأطّلع على المقال الموجود على الرابط التالي لمعرفة التفاصيل الكاملة https://ar.wikipedia.org/wiki/Nablus حيث ستجد المعلومات المطلوبة عن المدينة').action, 'open')
  assert.equal(parseAgentAction('سأفتح الرابط التالي https://example.com/nablus لقراءته').action, 'open')
})

test('agent loop: model searches, opens a real result, answers citing visited page only', async () => {
  const origFetch = globalThis.fetch
  stubWeb()
  const steps = []
  const queue = [
    '{"action":"search","query":"عدد سكان نابلس إحصاء رسمي"}',
    '{"action":"open","url":"https://ar.wikipedia.org/wiki/Nablus"}',
    '{"action":"finish","answer":"عدد سكان نابلس 388,321 نسمة حسب إحصاءات 2017 [1]."}',
  ]
  const askModel = async () => queue.shift() || '{"action":"finish","answer":""}'
  try {
    const res = await agentBrowseSearch('كم عدد سكان نابلس؟', {
      askModel,
      onStep: (line) => steps.push(line),
    })
    assert.ok(res, 'expected agent result')
    assert.equal(res.visitedCount, 1)
    assert.equal(res.searches, 1)
    assert.deepEqual(res.sources.map((s) => s.url), ['https://ar.wikipedia.org/wiki/Nablus'])
    assert.match(res.answer, /388,321/)
    assert.match(res.notes, /388,321/)
    assert.ok(steps.some((s) => /بحثتُ/.test(s)), steps.join(' | '))
    assert.ok(steps.some((s) => /فتحتُ/.test(s)), steps.join(' | '))
  } finally { globalThis.fetch = origFetch }
})

test('agent loop rejects hallucinated URLs not present in search results', async () => {
  const origFetch = globalThis.fetch
  stubWeb()
  const queue = [
    '{"action":"search","query":"عدد سكان نابلس"}',
    '{"action":"open","url":"https://invented.example/fake-page"}',
    '{"action":"open","url":"https://ar.wikipedia.org/wiki/Nablus"}',
    '{"action":"finish","answer":"الجواب [1]"}',
  ]
  const askModel = async () => queue.shift() || '{"action":"finish","answer":""}'
  try {
    const res = await agentBrowseSearch('عدد سكان نابلس', { askModel })
    assert.ok(res)
    assert.deepEqual(res.sources.map((s) => s.url), ['https://ar.wikipedia.org/wiki/Nablus'])
  } finally { globalThis.fetch = origFetch }
})

test('agent opens from primed Google results with a fuzzy-copied URL and no model search', async () => {
  const origFetch = globalThis.fetch
  stubWeb()
  const queue = [
    '{"action":"open","url":"http://www.ar.wikipedia.org/wiki/Nablus/"}',
    '{"action":"finish","answer":"عدد سكان نابلس 388,321 نسمة [1]."}',
  ]
  const askModel = async () => queue.shift() || '{"action":"finish","answer":""}'
  try {
    const res = await agentBrowseSearch('عدد سكان نابلس', { askModel })
    assert.ok(res)
    assert.equal(res.searches, 0)
    assert.deepEqual(res.sources.map((s) => s.url), ['https://ar.wikipedia.org/wiki/Nablus'])
  } finally { globalThis.fetch = origFetch }
})

test('agent rejects stub-empty pages and empty finishes, then answers from a real page', async () => {
  const origFetch = globalThis.fetch
  stubWeb()
  const queue = [
    '{"action":"search","query":"عدد سكان نابلس إحصاء رسمي"}',
    '{"action":"open","url":"https://news.google.com/rss/articles/TOKEN"}',
    '{"action":"open","url":"https://tiny.example/news-stub"}',
    '{"action":"open","url":"https://ar.wikipedia.org/wiki/Nablus"}',
    '{"action":"finish","answer":""}',
    '{"action":"finish","answer":"عدد سكان نابلس 388,321 نسمة حسب إحصاءات 2017 [1]."}',
  ]
  const askModel = async () => queue.shift() || '{"action":"finish","answer":""}'
  try {
    const res = await agentBrowseSearch('كم عدد سكان نابلس؟', { askModel })
    assert.ok(res)
    assert.deepEqual(res.sources.map((s) => s.url), ['https://ar.wikipedia.org/wiki/Nablus'])
    assert.match(res.answer, /388,321/)
    assert.ok(res.evidence?.length >= 1 && res.evidence.some((e) => /388,321/.test(e.text)), JSON.stringify(res.evidence))
  } finally { globalThis.fetch = origFetch }
})

test('agent breaks fast on provider rate-limit and answers from evidence of visited page', async () => {
  const origFetch = globalThis.fetch
  stubWeb()
  let calls = 0
  const askModel = async () => {
    calls += 1
    if (calls === 1) return '{"action":"open","url":"https://ar.wikipedia.org/wiki/Nablus"}'
    throw new Error('429 rate limit exceeded')
  }
  try {
    const res = await agentBrowseSearch('عدد سكان نابلس', { askModel })
    assert.ok(res)
    assert.deepEqual(res.sources.map((s) => s.url), ['https://ar.wikipedia.org/wiki/Nablus'])
    assert.match(res.answer, /388,321/)
    assert.ok(calls <= 3, `expected fast break, got ${calls} model calls`)
  } finally { globalThis.fetch = origFetch }
})

test('agent dedupes rephrased repeat of the primed query by token set', async () => {
  const origFetch = globalThis.fetch
  stubWeb()
  const queue = [
    '{"action":"search","query":"ما هي عدد سكان نابلس"}',
    '{"action":"open","url":"https://ar.wikipedia.org/wiki/Nablus"}',
    '{"action":"finish","answer":"عدد سكان نابلس 388,321 نسمة [1]."}',
  ]
  const askModel = async () => queue.shift() || '{"action":"finish","answer":""}'
  try {
    const res = await agentBrowseSearch('كم عدد سكان نابلس؟', { askModel })
    assert.ok(res)
    assert.equal(res.searches, 0)
    assert.deepEqual(res.sources.map((s) => s.url), ['https://ar.wikipedia.org/wiki/Nablus'])
  } finally { globalThis.fetch = origFetch }
})

test('agent dedupes near-identical rephrases of the primed query (Jaccard)', async () => {
  const origFetch = globalThis.fetch
  stubWeb()
  const queue = [
    '{"action":"search","query":"عاصمة أستراليا وعدد السكان الحالي"}',
    '{"action":"open","url":"https://ar.wikipedia.org/wiki/Nablus"}',
    '{"action":"finish","answer":"الجواب من المصدر [1] بمعلومات موثقة كاملة هنا."}',
  ]
  const askModel = async () => queue.shift() || '{"action":"finish","answer":""}'
  try {
    const res = await agentBrowseSearch('ما عاصمة أستراليا وعدد السكان؟', { askModel })
    assert.ok(res)
    assert.equal(res.searches, 0)
  } finally { globalThis.fetch = origFetch }
})

test('agent keeps news redirect results when they are the only results available', async () => {
  const origFetch = globalThis.fetch
  globalThis.fetch = async (url) => {
    const u = String(url)
    if (u.includes('/api/search')) {
      return fakeResponse(JSON.stringify({
        items: [
          { title: 'خبر أستراليا', url: 'https://news.google.com/rss/articles/TOKEN', snippet: 'عاصمة أستراليا', host: 'news.google.com', via: 'googlenews' },
        ],
      }))
    }
    if (u.includes('r.jina.ai')) {
      return fakeResponse(`Title: خبر\n\n${'نص مقال كامل عن عاصمة أستراليا وعدد سكانها حسب المصادر الرسمية الموثوقة. '.repeat(6)}`, 'text/plain')
    }
    if (u.includes('lite.duckduckgo.com')) return fakeResponse('<html></html>', 'text/html')
    return fakeResponse(JSON.stringify({}))
  }
  const queue = [
    '{"action":"open","url":"https://news.google.com/rss/articles/TOKEN"}',
    '{"action":"finish","answer":"عاصمة أستراليا هي المعنية في هذا الخبر [1] بمعلومات كاملة."}',
  ]
  const askModel = async () => queue.shift() || '{"action":"finish","answer":""}'
  try {
    const res = await agentBrowseSearch('ما عاصمة أستراليا؟', { askModel })
    assert.ok(res)
    assert.deepEqual(res.sources.map((s) => s.url), ['https://news.google.com/rss/articles/TOKEN'])
  } finally { globalThis.fetch = origFetch }
})

test('agent dedupes the exact live rephrase (primed وكم/عدد variants)', async () => {
  const origFetch = globalThis.fetch
  stubWeb()
  const queue = [
    '{"action":"search","query":"عاصمة أستراليا وعدد سكانها"}',
    '{"action":"open","url":"https://ar.wikipedia.org/wiki/Nablus"}',
    '{"action":"finish","answer":"الجواب من المصدر [1] بمعلومات موثقة كاملة هنا."}',
  ]
  const askModel = async () => queue.shift() || '{"action":"finish","answer":""}'
  try {
    const res = await agentBrowseSearch('ما عاصمة أستراليا وكم عدد سكانها؟', { askModel })
    assert.ok(res)
    assert.equal(res.searches, 0)
  } finally { globalThis.fetch = origFetch }
})

test('agent forces an open after two searches without any visit', async () => {
  const origFetch = globalThis.fetch
  stubWeb()
  const queue = [
    '{"action":"search","query":"عدد سكان نابلس التعداد الرسمي الأخير"}',
    '{"action":"search","query":"نابلس عدد السكان إحصاء 2017"}',
    '{"action":"search","query":"مدينة نابلس سكانها كم"}',
    '{"action":"open","url":"https://ar.wikipedia.org/wiki/Nablus"}',
    '{"action":"finish","answer":"عدد سكان نابلس 388,321 نسمة حسب إحصاءات 2017 [1]."}',
  ]
  const askModel = async () => queue.shift() || '{"action":"finish","answer":""}'
  try {
    const res = await agentBrowseSearch('كم عدد سكان نابلس؟', { askModel })
    assert.ok(res)
    assert.equal(res.searches, 2)
    assert.deepEqual(res.sources.map((s) => s.url), ['https://ar.wikipedia.org/wiki/Nablus'])
  } finally { globalThis.fetch = origFetch }
})

test('agent aborts the model signal on timeout (no orphaned local generation)', async () => {
  const origFetch = globalThis.fetch
  stubWeb()
  const seenSignals = []
  const askModel = async (sys, usr, signal) => {
    seenSignals.push(signal)
    return new Promise((resolve, reject) => {
      signal?.addEventListener?.('abort', () => reject(new Error('aborted')), { once: true })
    })
  }
  try {
    const res = await agentBrowseSearch('عدد سكان نابلس', { askModel, modelTimeoutMs: 60 })
    assert.equal(res, null)
    assert.ok(seenSignals.length >= 1 && seenSignals.some((s) => s?.aborted), 'expected an aborted signal to reach the model')
  } finally { globalThis.fetch = origFetch }
})

test('agent loop returns null when the model is unavailable (caller falls back)', async () => {
  const origFetch = globalThis.fetch
  stubWeb()
  try {
    const res = await agentBrowseSearch('عدد سكان نابلس', {
      askModel: async () => { throw new Error('model down') },
    })
    assert.equal(res, null)
    assert.equal(await agentBrowseSearch('عدد سكان نابلس', {}), null)
  } finally { globalThis.fetch = origFetch }
})
