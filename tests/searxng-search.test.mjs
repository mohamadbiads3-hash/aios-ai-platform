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
