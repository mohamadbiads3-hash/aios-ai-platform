import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { http } from '../src/lib/http.js'
import { BRIDGE_FILENAME, BRIDGE_SCRIPT, BRIDGE_VERSION } from '../src/bridgeScript.js'

test('http.getJSON parses a direct-fetch JSON response (no platform proxy)', async () => {
  const original = globalThis.fetch
  globalThis.fetch = async () => ({
    status: 200,
    headers: { get: () => 'application/json' },
    text: async () => JSON.stringify({ city: 'Cairo', temp: 30 }),
  })
  try {
    const data = await http.getJSON('https://example.invalid/weather')
    assert.deepEqual(data, { city: 'Cairo', temp: 30 })
  } finally {
    globalThis.fetch = original
  }
})

test('http.fetch resolves any upstream status instead of throwing', async () => {
  const original = globalThis.fetch
  globalThis.fetch = async () => ({
    status: 503,
    headers: { get: () => 'text/plain' },
    text: async () => 'down',
  })
  try {
    const res = await http.fetch('https://example.invalid/x')
    assert.equal(res.status, 503)
    assert.equal(res.body, 'down')
  } finally {
    globalThis.fetch = original
  }
})

test('http.fetch maps aborts to a TIMEOUT-coded error', async () => {
  const original = globalThis.fetch
  globalThis.fetch = (url, init) => new Promise((_resolve, reject) => {
    init.signal.addEventListener('abort', () => {
      const err = new Error('aborted')
      err.name = 'AbortError'
      reject(err)
    })
  })
  try {
    await assert.rejects(
      http.fetch('https://example.invalid/slow', { timeoutMs: 10 }),
      (err) => err.code === 'TIMEOUT',
    )
  } finally {
    globalThis.fetch = original
  }
})

test('bridge script stays at v10 with the expected identity', () => {
  assert.equal(BRIDGE_VERSION, 10)
  assert.equal(BRIDGE_FILENAME, 'bridge-v10.cjs')
  assert.match(BRIDGE_SCRIPT, /AIOS-BRIDGE-V10/)
})

test('regression: ModelFoundry declares ragWorkspace before its first use', () => {
  const src = readFileSync(new URL('../src/pages/ModelFoundry.jsx', import.meta.url), 'utf8')
  const declarations = src.match(/const ragWorkspace/g) || []
  assert.equal(declarations.length, 1, 'ragWorkspace must be declared exactly once')
  const declaredAt = src.indexOf('const ragWorkspace')
  const firstUseAt = src.indexOf('[tab, user?.id, ragWorkspace]')
  assert.ok(declaredAt !== -1 && firstUseAt !== -1)
  assert.ok(declaredAt < firstUseAt, 'ragWorkspace declaration must precede the useEffect dependency array (TDZ regression)')
})
