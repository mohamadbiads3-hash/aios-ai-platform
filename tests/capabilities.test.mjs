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

test('capability catalogue has 233 unique, well-formed entries', () => {
  assert.equal(CAPABILITY_COUNT, 233)
  assert.equal(ALL_CAPABILITIES.length, 233)
  const ids = new Set(ALL_CAPABILITIES.map((c) => c.id))
  assert.equal(ids.size, ALL_CAPABILITIES.length, 'capability ids must be unique')
  for (const cap of ALL_CAPABILITIES) {
    assert.ok(cap.id && cap.title && cap.icon && cap.sys, `capability ${cap.id} is incomplete`)
  }
  const tabTotal = CAPABILITY_TABS.reduce((n, t) => n + t.items.length, 0)
  assert.equal(tabTotal, 233)
})

test('new silent capabilities route by everyday intent', () => {
  assert.equal(routeCapabilities('خطط رحلة لثلاثة أيام في إسطنبول')[0]?.id, 'travel-planner')
  assert.equal(routeCapabilities('اكتب لي وصفة كيكة شوكولاتة سهلة')[0]?.id, 'cooking-recipes')
  assert.equal(routeCapabilities('ساعدني أكتب سيرة ذاتية قوية لوظيفة محاسب')[0]?.id, 'resume-writer')
  assert.equal(routeCapabilities('الإسعافات الأولية للحروق: ماذا أفعل فورًا؟')[0]?.id, 'first-aid')
  assert.equal(routeCapabilities('اكتب reels عن الطبخ')[0]?.id, 'reels-script')
  assert.ok(findCapability('rag-guide'))
  assert.ok(findCapability('ebook-outliner'))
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

test('routing covers everyday build/image/search intents (incl. dialect phrasing)', () => {
  assert.equal(routeCapabilities('انشا لعبة اكس او')[0]?.id, 'web-app')
  assert.equal(routeCapabilities('أنشئ لعبة تفاعلية للأطفال')[0]?.id, 'web-app')
  assert.equal(routeCapabilities('create a game of tic tac toe')[0]?.id, 'web-app')
  assert.equal(routeCapabilities('ارسم لي صورة عن مدينة عربية وقت الغروب')[0]?.id, 'image-gen')
  assert.equal(routeCapabilities('ابحث عن أخبار اليوم')[0]?.id, 'web-search')
  assert.ok(routeCapabilities('لخص لي هذا الرابط https://example.com/post').some((c) => c.id === 'web-search'))
  assert.ok(routeCapabilities('احسب ناتج 15 في 3')[0]?.id === 'math-solver' || routeCapabilities('احسب ناتج هذا المجموع').some((c) => c.id === 'math-solver'))
})

test('fresh-info detection flags weather/news and not plain math', () => {
  assert.equal(needsFreshInfo('ما طقس القاهرة اليوم؟'), true)
  assert.equal(needsFreshInfo('كم نتيجة مباراة الأمس؟'), true)
  assert.equal(needsFreshInfo('ما هو مجموع 2 + 2؟'), false)
  assert.equal(needsFreshInfo('ابحث في الويب عن آخر المستجدات'), true)
  assert.equal(needsFreshInfo('كم الساعة حسب الموقع؟'), true)
  assert.equal(needsFreshInfo('كم ساعة في القدس؟'), true)
  assert.equal(routeCapabilities('ابحث في الويب عن سعر الذهب اليوم')[0]?.id, 'web-search')
})
