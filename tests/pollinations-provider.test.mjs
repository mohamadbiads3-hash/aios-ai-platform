import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { completeWithUserKey, listUserKeyModels } from '../server/provider-llm.js'

const originalFetch = globalThis.fetch

function fakeJsonResponse(body) {
  return {
    ok: true,
    status: 200,
    headers: { get: () => null },
    text: async () => JSON.stringify(body),
  }
}

afterEach(() => {
  globalThis.fetch = originalFetch
})

test('pollinations provider completes a chat without any API key', async () => {
  let seenUrl = ''
  let seenHeaders = null
  globalThis.fetch = async (url, init) => {
    seenUrl = String(url)
    seenHeaders = init?.headers || {}
    return fakeJsonResponse({ choices: [{ message: { content: 'مرحبا' } }] })
  }
  const result = await completeWithUserKey({
    provider: 'pollinations',
    apiKey: '',
    model: 'openai-fast',
    messages: [{ role: 'user', content: 'قل مرحبا' }],
  })
  assert.equal(result.text, 'مرحبا')
  assert.match(seenUrl, /text\.pollinations\.ai\/openai/)
  assert.equal(seenHeaders.Authorization, undefined)
})

test('pollinations model list works without a key', async () => {
  globalThis.fetch = async () => fakeJsonResponse({ data: [{ id: 'openai-fast' }] })
  const models = await listUserKeyModels({ provider: 'pollinations', apiKey: '' })
  assert.deepEqual(models.map((m) => m.id), ['openai-fast'])
})
