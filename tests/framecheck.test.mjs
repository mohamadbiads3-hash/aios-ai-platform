import { test } from 'node:test'
import assert from 'node:assert/strict'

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

function htmlResponse(body, { status = 200, url = '', headers = {} } = {}) {
  const encoder = new TextEncoder()
  let sent = false
  return {
    ok: status >= 200 && status < 300,
    status,
    url,
    headers: {
      get: (n) => {
        const key = String(n).toLowerCase()
        if (key === 'content-type') return 'text/html; charset=utf-8'
        return headers[key] ?? null
      },
    },
    body: {
      getReader: () => ({
        read: async () => {
          if (sent) return { done: true }
          sent = true
          return { done: false, value: encoder.encode(body) }
        },
        cancel: async () => {},
      }),
    },
    text: async () => body,
  }
}

async function runFramecheck(upstream, targetUrl = 'https://example.com/page') {
  const { default: framecheckApi } = await import('../api/framecheck.js')
  const origFetch = globalThis.fetch
  globalThis.fetch = async (url) => upstream(String(url))
  try {
    const res = mockRes()
    await framecheckApi(
      { method: 'GET', headers: { host: 'mohamad-aios-platform-gamma.vercel.app' }, url: `/api/framecheck?url=${encodeURIComponent(targetUrl)}` },
      res,
    )
    return res
  } finally { globalThis.fetch = origFetch }
}

test('framecheck: no blocking headers -> frameable', async () => {
  const res = await runFramecheck(async (u) => htmlResponse('<html><body>ok</body></html>', { url: u }))
  assert.equal(res.statusCode, 200, JSON.stringify(res.body))
  assert.equal(res.body.frameable, true)
  assert.equal(res.body.reason, 'ok')
})

test('framecheck: X-Frame-Options SAMEORIGIN -> not frameable (reader fallback)', async () => {
  const res = await runFramecheck(async (u) => htmlResponse('<html>pcbs</html>', { url: u, headers: { 'x-frame-options': 'SAMEORIGIN' } }), 'https://www.pcbs.gov.ps/')
  assert.equal(res.body.frameable, false)
  assert.equal(res.body.reason, 'xfo-sameorigin')
})

test('framecheck: DENY and CSP frame-ancestors self -> not frameable', async () => {
  const deny = await runFramecheck(async (u) => htmlResponse('<html>x</html>', { url: u, headers: { 'x-frame-options': 'DENY' } }))
  assert.equal(deny.body.frameable, false)
  assert.equal(deny.body.reason, 'xfo-deny')
  const csp = await runFramecheck(async (u) => htmlResponse('<html>x</html>', { url: u, headers: { 'content-security-policy': "default-src 'self'; frame-ancestors 'self'" } }))
  assert.equal(csp.body.frameable, false)
  assert.equal(csp.body.reason, 'csp-frame-ancestors')
})

test('framecheck: sorry/captcha redirect -> captcha reason (never bypassed)', async () => {
  const res = await runFramecheck(async () => htmlResponse('<html>unusual traffic recaptcha</html>', {
    url: 'https://www.google.com/sorry/index?continue=https://www.google.com/search',
  }))
  assert.equal(res.body.frameable, false)
  assert.equal(res.body.captcha, true)
  assert.equal(res.body.reason, 'captcha')
})

test('framecheck: private/non-https URLs are blocked before fetching', async () => {
  const res = await runFramecheck(async () => { throw new Error('must not fetch') }, 'http://localhost:8090/admin')
  assert.equal(res.statusCode, 400, JSON.stringify(res.body))
  assert.equal(res.body.frameable, false)
})
