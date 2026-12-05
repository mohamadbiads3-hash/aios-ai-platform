import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'

// auth.js reads process.env on every call (no caching of the config), so
// these tests can mutate env between cases. jose is the only import.

const ENV_KEYS = [
  'AUTH_JWKS_URL', 'AUTH_ISSUER', 'AUTH_AUDIENCE', 'LLM_ALLOWED_SUBJECTS',
  'SUPABASE_URL', 'VITE_SUPABASE_URL',
  'SUPABASE_PUBLISHABLE_KEY', 'VITE_SUPABASE_PUBLISHABLE_KEY',
  'SUPABASE_ANON_KEY', 'VITE_SUPABASE_ANON_KEY', 'NODE_ENV',
]
const saved = {}
function clearEnv() {
  for (const key of ENV_KEYS) {
    saved[key] = process.env[key]
    delete process.env[key]
  }
}
function restoreEnv() {
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key]
    else process.env[key] = saved[key]
  }
}

function mockRes() {
  return {
    statusCode: null,
    body: null,
    status(code) { this.statusCode = code; return this },
    json(body) { this.body = body; return this },
  }
}

beforeEach(clearEnv)
afterEach(restoreEnv)

test('Manus auth fails closed (503) when nothing is configured', async () => {
  const { authenticateRequest } = await import('../server/auth.js')
  const res = mockRes()
  let nextCalled = false
  await authenticateRequest({ headers: {} }, res, () => { nextCalled = true })
  assert.equal(nextCalled, false)
  assert.equal(res.statusCode, 503)
  assert.equal(res.body.error.code, 'AUTH_NOT_CONFIGURED')
})

test('Supabase URL + allowlist derives the JWT contract (401 without token, not 503)', async () => {
  const { authenticateRequest } = await import('../server/auth.js')
  process.env.SUPABASE_URL = 'https://example.supabase.co'
  process.env.LLM_ALLOWED_SUBJECTS = '11111111-2222-3333-4444-555555555555'
  const res = mockRes()
  let nextCalled = false
  await authenticateRequest({ headers: {} }, res, () => { nextCalled = true })
  assert.equal(nextCalled, false)
  assert.equal(res.statusCode, 401)
  assert.equal(res.body.error.code, 'AUTH_REQUIRED')
})

test('Supabase URL without an allowlist still fails closed (503)', async () => {
  const { authenticateRequest } = await import('../server/auth.js')
  process.env.SUPABASE_URL = 'https://example.supabase.co'
  const res = mockRes()
  await authenticateRequest({ headers: {} }, res, () => assert.fail('next must not run'))
  assert.equal(res.statusCode, 503)
  assert.equal(res.body.error.code, 'AUTH_NOT_CONFIGURED')
})

test('supabaseConfig validates project URL + public key', async () => {
  const { supabaseConfig } = await import('../server/supabase-auth.js')
  assert.equal(supabaseConfig(), null)
  process.env.SUPABASE_URL = 'https://example.supabase.co'
  assert.equal(supabaseConfig(), null, 'key is required')
  process.env.SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test'
  assert.deepEqual(supabaseConfig(), {
    url: 'https://example.supabase.co',
    publicKey: 'sb_publishable_test',
  })
  process.env.SUPABASE_URL = 'https://example.com'
  assert.equal(supabaseConfig(), null, 'non-supabase host is rejected')
  process.env.SUPABASE_URL = 'http://example.supabase.co'
  assert.equal(supabaseConfig(), null, 'plain http is rejected')
})
