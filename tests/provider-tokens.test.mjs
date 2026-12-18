import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { completeWithUserKey, maxOutputTokens } from '../server/provider-llm.js'

const originalFetch = globalThis.fetch
const originalEnv = process.env.PROVIDER_MAX_OUTPUT_TOKENS

afterEach(() => {
  globalThis.fetch = originalFetch
  if (originalEnv === undefined) delete process.env.PROVIDER_MAX_OUTPUT_TOKENS
  else process.env.PROVIDER_MAX_OUTPUT_TOKENS = originalEnv
})

test('maxOutputTokens defaults to 4096 and clamps to 1024..32768', () => {
  delete process.env.PROVIDER_MAX_OUTPUT_TOKENS
  assert.equal(maxOutputTokens(), 4096)
  process.env.PROVIDER_MAX_OUTPUT_TOKENS = '12345'
  assert.equal(maxOutputTokens(), 12345)
  process.env.PROVIDER_MAX_OUTPUT_TOKENS = '999999'
  assert.equal(maxOutputTokens(), 32768)
  process.env.PROVIDER_MAX_OUTPUT_TOKENS = 'not-a-number'
  assert.equal(maxOutputTokens(), 4096)
})

test('provider rejection surfaces the upstream reason in the error message', async () => {
  globalThis.fetch = async () => ({
    ok: false,
    status: 400,
    headers: { get: () => 'application/json' },
    text: async () => JSON.stringify({ error: { message: 'max_tokens must be <= 8192 for this model' } }),
  })
  await assert.rejects(
    () => completeWithUserKey({ provider: 'sambanova', apiKey: 'test-key', model: 'GLM-5.3', messages: [{ role: 'user', content: 'مرحبا، ما عاصمة أستراليا؟' }] }),
    (err) => {
      assert.match(err.message, /max tokens must be <= 8192/)
      assert.equal(err.code, 'PROVIDER_REJECTED')
      return true
    },
  )
})

test('server GEMINI_API_KEY env is used when no user key is supplied', async () => {
  process.env.GEMINI_API_KEY = 'env-gemini-key'
  let capturedKey = null
  globalThis.fetch = async (url, init) => {
    capturedKey = init.headers['x-goog-api-key']
    return {
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      text: async () => JSON.stringify({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] }),
    }
  }
  try {
    const result = await completeWithUserKey({
      provider: 'gemini',
      apiKey: '',
      model: 'gemini-test',
      messages: [{ role: 'user', content: 'hi' }],
    })
    assert.deepEqual(result, { text: 'ok', sources: [], queries: [] })
    assert.equal(capturedKey, 'env-gemini-key')
  } finally {
    delete process.env.GEMINI_API_KEY
  }
})

test('completeWithUserKey sends the configured max_tokens to the provider', async () => {
  process.env.PROVIDER_MAX_OUTPUT_TOKENS = '12345'
  let capturedBody = null
  globalThis.fetch = async (url, init) => {
    capturedBody = JSON.parse(init.body)
    return {
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      text: async () => JSON.stringify({ choices: [{ message: { content: 'ok' } }] }),
    }
  }
  const result = await completeWithUserKey({
    provider: 'groq',
    apiKey: 'test-key',
    model: 'test-model',
    system: 'sys',
    messages: [{ role: 'user', content: 'hi' }],
  })
  assert.deepEqual(result, { text: 'ok' })
  assert.equal(capturedBody.max_tokens, 12345)
})
