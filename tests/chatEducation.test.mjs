import assert from 'node:assert/strict'
import { test } from 'node:test'

const mem = new Map()
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k),
}

const { runEducationTool } = await import('../src/lib/chatEducation.js')

const readKey = (k) => JSON.parse(mem.get(k) || 'null')
const reset = () => mem.clear()

test('math quiz runs statefully inside chat by letter answers', async () => {
  reset()
  const deps = { ask: async () => { throw new Error('should not be called') } }
  const first = await runEducationTool('أنشئ اختبار رياضيات 3 أسئلة', deps)
  assert.ok(first && first.includes('السؤال 1 من 3'), first)
  const pending = readKey('aios_chat_quiz_v1')
  assert.ok(pending && pending.questions.length === 3)
  const letter = ['أ', 'ب', 'ج', 'د'][pending.questions[0].answerIndex]
  const second = await runEducationTool(letter, deps)
  assert.ok(second && second.includes('السؤال 2 من 3'), second)
  const stopped = await runEducationTool('أوقف الاختبار', deps)
  assert.ok(stopped && stopped.includes('تم إيقاف'))
  assert.equal(readKey('aios_chat_quiz_v1'), null)
})

test('model quiz generation formats first question', async () => {
  reset()
  const ask = async () => JSON.stringify({
    questions: [
      { q: 'ما وحدة القوة؟', options: ['نيوتن', 'جول', 'واط'], answerIndex: 0, explanation: 'وحدة القوة هي نيوتن', topic: 'فيزياء' },
      { q: 'ما سرعة الضوء؟', options: ['300 كم/ث', '300 ألف كم/ث', '150 ألف كم/ث'], answerIndex: 1, explanation: 'نحو 300 ألف كم/ث', topic: 'فيزياء' },
    ],
  })
  const r = await runEducationTool('أنشئ اختبار فيزياء 2 أسئلة', { ask })
  assert.ok(r && r.includes('السؤال 1 من 2') && r.includes('ما وحدة القوة؟'), r)
})

test('fsrs cards can be added and reviewed statefully in chat', async () => {
  reset()
  const added = await runEducationTool('أضف بطاقة: ما عاصمة مصر؟ | القاهرة', {})
  assert.ok(added && added.includes('أُضيفت البطاقة'), added)
  const review = await runEducationTool('راجع بطاقاتي', {})
  assert.ok(review && review.includes('ما عاصمة مصر'), review)
  const done = await runEducationTool('صح', {})
  assert.ok(done && done.includes('انتهت جلسة المراجعة'), done)
})

test('study plan, cloze and karnaugh run deterministically', async () => {
  reset()
  const plan = await runEducationTool('خطة مذاكرة حتى 2026-02-01: الخلية، الوراثة', {})
  assert.ok(plan && plan.includes('خطة المذاكرة حتى 2026-02-01') && plan.includes('الخلية'), plan)
  const cloze = await runEducationTool('أكمل الفراغات: تحدث عملية التمثيل الضوئي في البلاستيدات الخضراء وتحتاج البلاستيدات الخضراء إلى ضوء الشمس', {})
  assert.ok(cloze && cloze.includes('_____'), cloze)
  const kar = await runEducationTool('جدول كارنوف 2 متغيرات: 1,3', {})
  assert.ok(kar && kar.includes('كارنوف') && kar.includes('| 0 | 0 | 1 |'), kar)
})

test('speed race and geo quiz state machines', async () => {
  reset()
  const raceStart = await runEducationTool('ابدأ سباق حساب', {})
  assert.ok(raceStart && raceStart.includes('سباق الحساب'), raceStart)
  const race = readKey('aios_chat_race_v1')
  assert.ok(race?.current)
  const raceReply = await runEducationTool(String(race.current.ans), {})
  assert.ok(raceReply && raceReply.includes('صح'), raceReply)
  await runEducationTool('أوقف السباق', {})

  reset()
  const geoStart = await runEducationTool('اختبرني في العواصم', {})
  assert.ok(geoStart && geoStart.includes('ما عاصمة'), geoStart)
  const geo = readKey('aios_chat_geo_v1')
  const answer = await runEducationTool(geo.items[0].capital, {})
  assert.ok(answer && answer.includes('صح'), answer)
})

test('dictation grades the typed sentence', async () => {
  reset()
  const sentence = 'العلم في الصغر كالنقش على الحجر'
  const start = await runEducationTool(`ابدأ إملاء: ${sentence}`, {})
  assert.ok(start && start.includes('تدريب إملاء'), start)
  const graded = await runEducationTool(sentence, {})
  assert.ok(graded && graded.includes('نتيجة الإملاء: 100%'), graded)
})

test('certificate and lessons report from chat attempts', async () => {
  reset()
  const cert = await runEducationTool('أنشئ شهادة باسم أحمد في دورة الرياضيات', {})
  assert.ok(cert && cert.includes('أحمد') && cert.includes('دورة الرياضيات'), cert)
  const report = await runEducationTool('أوقف الاختبار', {})
  assert.ok(report && report.includes('تم إيقاف'), report)
})
