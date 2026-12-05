import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { sseDataPayload } from '../src/lib/http.js'
import { streamWithUserKey } from '../server/provider-llm.js'

const originalFetch = globalThis.fetch
const originalEnv = process.env.PROVIDER_MAX_OUTPUT_TOKENS

afterEach(() => {
  globalThis.fetch = originalFetch
  if (originalEnv === undefined) delete process.env.PROVIDER_MAX_OUTPUT_TOKENS
  else process.env.PROVIDER_MAX_OUTPUT_TOKENS = originalEnv
})

function streamResponse(lines) {
  const encoder = new TextEncoder()
  const body = new ReadableStream({
    start(controller) {
      for (const line of lines) controller.enqueue(encoder.encode(line))
      controller.close()
    },
  })
  return { ok: true, status: 200, body }
}

test('sseDataPayload parses data lines, [DONE], and ignores other lines', () => {
  assert.deepEqual(sseDataPayload('data: {"text":"hi"}'), { done: false, value: { text: 'hi' } })
  assert.deepEqual(sseDataPayload('data: [DONE]'), { done: true })
  assert.equal(sseDataPayload(': keepalive'), null)
  assert.equal(sseDataPayload('event: message'), null)
  assert.equal(sseDataPayload('data: not-json'), null)
})

test('streamWithUserKey yields deltas from an OpenAI-compatible SSE provider', async () => {
  let captured = null
  globalThis.fetch = async (url, init) => {
    captured = { url: String(url), body: JSON.parse(init.body) }
    return streamResponse([
      'data: {"choices":[{"delta":{"content":"Hel"}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"lo"}}]}\n\n',
      'data: {"choices":[{"delta":{"content":" world"}}]}\n\n',
      'data: [DONE]\n\n',
    ])
  }
  const parts = []
  for await (const text of streamWithUserKey({
    provider: 'groq',
    apiKey: 'test-key',
    model: 'test-model',
    system: 'sys',
    messages: [{ role: 'user', content: 'hi' }],
  })) {
    parts.push(text)
  }
  assert.deepEqual(parts, ['Hel', 'lo', ' world'])
  assert.equal(captured.body.stream, true)
  assert.equal(captured.body.max_tokens, 32768)
})

test('streamWithUserKey yields deltas from Gemini alt=sse', async () => {
  globalThis.fetch = async (url) => {
    assert.match(String(url), /streamGenerateContent\?alt=sse/)
    return streamResponse([
      'data: {"candidates":[{"content":{"parts":[{"text":"Gemini "}]}}]}\n\n',
      'data: {"candidates":[{"content":{"parts":[{"text":"stream"}]}}]}\n\n',
    ])
  }
  const parts = []
  for await (const text of streamWithUserKey({
    provider: 'gemini',
    apiKey: 'test-key',
    model: 'gemini-test',
    messages: [{ role: 'user', content: 'hi' }],
  })) {
    parts.push(text)
  }
  assert.deepEqual(parts, ['Gemini ', 'stream'])
})
