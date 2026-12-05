import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  ALL_CAPABILITIES,
  CAPABILITY_COUNT,
  CAPABILITY_TABS,
  findCapability,
  needsFreshInfo,
  routeCapabilities,
} from '../src/capabilities.js'

test('capability catalogue has 163 unique, well-formed entries', () => {
  assert.equal(CAPABILITY_COUNT, 163)
  assert.equal(ALL_CAPABILITIES.length, 163)
  const ids = new Set(ALL_CAPABILITIES.map((c) => c.id))
  assert.equal(ids.size, ALL_CAPABILITIES.length, 'capability ids must be unique')
  for (const cap of ALL_CAPABILITIES) {
    assert.ok(cap.id && cap.title && cap.icon && cap.sys, `capability ${cap.id} is incomplete`)
  }
  const tabTotal = CAPABILITY_TABS.reduce((n, t) => n + t.items.length, 0)
  assert.equal(tabTotal, 163)
})

test('findCapability resolves known ids and rejects unknown ones', () => {
  const quiz = findCapability('quiz-maker')
  assert.equal(quiz.mode, 'quiz')
  assert.equal(findCapability('__does-not-exist__'), null)
})

test('keyword routing (Arabic) picks the intended capability first', () => {
  assert.equal(routeCapabilities('اصنع لي اختبار من هذا النص')[0]?.id, 'quiz-maker')
  assert.equal(routeCapabilities('ترجم هذا النص إلى الإنجليزية')[0]?.id, 'translate')
  assert.deepEqual(routeCapabilities('hi'), [])
})

test('fresh-info detection flags weather/news and not plain math', () => {
  assert.equal(needsFreshInfo('ما طقس القاهرة اليوم؟'), true)
  assert.equal(needsFreshInfo('كم نتيجة مباراة الأمس؟'), true)
  assert.equal(needsFreshInfo('ما هو مجموع 2 + 2؟'), false)
})
