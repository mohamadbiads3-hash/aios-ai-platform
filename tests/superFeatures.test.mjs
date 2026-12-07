import { test } from 'node:test'
import assert from 'node:assert/strict'
import { extractMemories, mergeMemories, formatMemoryBlock, rememberFromText } from '../src/lib/memory.js'
import { encodeSharePayload, decodeSharePayload } from '../src/lib/shareLink.js'
import { loadOfflineQueue, enqueueOffline, dequeueOffline, clearOfflineQueue } from '../src/lib/offlineQueue.js'

function fakeStorage() {
  const m = new Map()
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  }
}

test('memory extraction from Arabic self-statements', () => {
  const found = extractMemories('اسمي أحمد، أعيش في القدس وعمري ٢٨ سنة. هدفي أن أتعلم البرمجة')
  const byKey = Object.fromEntries(found.map((f) => [f.key, f.value]))
  assert.equal(byKey.name, 'أحمد')
  assert.equal(byKey.city, 'القدس')
  assert.ok(found.some((f) => f.key === 'goal'))
})

test('memory extraction avoids false name from verbs', () => {
  const found = extractMemories('أنا أريد أن أتعلم الرياضيات')
  assert.ok(!found.some((f) => f.key === 'name'))
})

test('memory merge dedupes and formats block', () => {
  const merged = mergeMemories([{ key: 'name', label: 'الاسم', value: 'أحمد' }], [{ key: 'name', label: 'الاسم', value: 'أحمد' }, { key: 'city', label: 'مكان الإقامة', value: 'القدس' }])
  assert.equal(merged.length, 2)
  const block = formatMemoryBlock(merged)
  assert.ok(block.includes('أحمد'))
  assert.ok(block.includes('القدس'))
  assert.equal(formatMemoryBlock([]), '')
})

test('rememberFromText persists to storage', () => {
  const storage = fakeStorage()
  rememberFromText('أعمل في التعليم', storage)
  const loaded = JSON.parse(storage.getItem('aios_user_memory_v1'))
  assert.equal(loaded.length, 1)
  assert.equal(loaded[0].key, 'job')
})

test('share payload gzip roundtrip', async () => {
  const payload = { title: 'محادثة اختبار', messages: [{ role: 'user', content: 'مرحبا بالعالم — هذا نص عربي طويل للضغط' }, { role: 'assistant', content: 'أهلًا بك!' }] }
  const encoded = await encodeSharePayload(payload)
  assert.ok(encoded.startsWith('gz:') || encoded.startsWith('raw:'))
  const decoded = await decodeSharePayload(encoded)
  assert.equal(decoded.title, 'محادثة اختبار')
  assert.equal(decoded.messages[1].content, 'أهلًا بك!')
})

test('offline queue enqueue/dequeue with cap', () => {
  const storage = fakeStorage()
  enqueueOffline('أول رسالة', storage)
  enqueueOffline('ثاني رسالة', storage)
  assert.equal(loadOfflineQueue(storage).length, 2)
  const first = dequeueOffline(storage)
  assert.equal(first.text, 'أول رسالة')
  assert.equal(loadOfflineQueue(storage).length, 1)
  clearOfflineQueue(storage)
  assert.equal(loadOfflineQueue(storage).length, 0)
})
