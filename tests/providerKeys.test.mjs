import { test } from 'node:test'
import assert from 'node:assert/strict'

// محاكاة localStorage في Node لاختبار الحفظ الدائم
const mem = new Map()
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k),
}

const { readProviderKey, writeProviderKey, clearProviderKey, hasProviderKey } = await import('../src/lib/provider-key-store.js')

test('keys persist across reads (not erased on reload)', () => {
  mem.clear()
  writeProviderKey('puter', 'tok-puter-123')
  assert.equal(readProviderKey('puter'), 'tok-puter-123')
  assert.equal(hasProviderKey('puter'), true)
  // قراءة ثانية تحاكي تحديث الصفحة (نفس التخزين)
  assert.equal(readProviderKey('puter'), 'tok-puter-123')
})

test('keys are isolated per provider and clearable individually', () => {
  mem.clear()
  writeProviderKey('cerebras', 'cer-1')
  writeProviderKey('openai', 'oai-1')
  assert.equal(readProviderKey('cerebras'), 'cer-1')
  assert.equal(readProviderKey('openai'), 'oai-1')
  clearProviderKey('cerebras')
  assert.equal(readProviderKey('cerebras'), '')
  assert.equal(readProviderKey('openai'), 'oai-1')
})

test('writeProviderKey validates provider and length', () => {
  assert.throws(() => writeProviderKey('', 'x'))
  assert.throws(() => writeProviderKey('puter', ''))
  assert.throws(() => writeProviderKey('puter', 'x'.repeat(9000)))
})
