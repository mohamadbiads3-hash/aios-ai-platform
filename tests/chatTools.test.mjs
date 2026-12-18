import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runLocalTool } from '../src/lib/chatTools.js'
import { cleanWebNotesForProvider } from '../src/context-clean.js'

test('cleanWebNotesForProvider replaces giant news.google redirect URLs but keeps real links', () => {
  const giant = 'https://news.google.com/rss/articles/CBMi' + 'A'.repeat(400) + '?oc=5'
  const notes = `- خبر مهم اليوم (https://example.com/news/1)\n- خبر آخر (${giant})`
  const cleaned = cleanWebNotesForProvider(notes)
  assert.ok(!cleaned.includes('news.google.com/rss'), 'redirect token removed')
  assert.ok(cleaned.includes('رابط أخبار جوجل'), 'replacement marker present')
  assert.ok(cleaned.includes('https://example.com/news/1'), 'real short link kept')
})

test('chat tool: secure password with requested length', async () => {
  const r = await runLocalTool('أنشئ كلمة مرور آمنة بطول 20 حرفًا')
  assert.ok(r && r.includes('كلمة مرور'))
  const m = r.match(/```\n([^\n]+)\n```/)
  assert.ok(m, 'password code block present')
  assert.equal([...m[1]].length, 20)
})

test('chat tool: base64 encodes Arabic text (UTF-8)', async () => {
  const r = await runLocalTool('رمّز هذا النص بـ Base64: مرحبا')
  const expected = Buffer.from('مرحبا', 'utf8').toString('base64')
  assert.ok(r && r.includes(expected), `expected ${expected} in ${r}`)
})

test('chat tool: unit conversion km to m', async () => {
  const r = await runLocalTool('حوّل 5 كم إلى متر')
  assert.ok(r && r.includes('5000'), r)
})

test('chat tool: roman numerals', async () => {
  const r = await runLocalTool('حوّل الرقم 14 إلى روماني')
  assert.ok(r && r.includes('XIV'), r)
})

test('chat tool: percentage what-percent', async () => {
  const r = await runLocalTool('ما نسبة 45 من 180؟')
  assert.ok(r && r.includes('25%'), r)
})

test('chat tool: SHA-256 hash of abc', async () => {
  const r = await runLocalTool('احسب بصمة SHA-256 للنص: abc')
  assert.ok(r && r.includes('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'), r)
})

test('chat tool: morse encode SOS', async () => {
  const r = await runLocalTool('حوّل هذا النص إلى مورس: SOS')
  assert.ok(r && r.includes('... --- ...'), r)
})

test('chat tool: tools list intent', async () => {
  const r = await runLocalTool('ما الأدوات التي يمكنك تنفيذها هنا مباشرة؟')
  assert.ok(r && r.includes('كلمة مرور'), r)
})

test('chat tool: JSON formatting', async () => {
  const r = await runLocalTool('نسّق هذا JSON: {"b":1,"a":2}')
  assert.ok(r && r.includes('{\n  "b": 1,'), r)
})

test('chat tool: word count', async () => {
  const r = await runLocalTool('عدّ كلمات النص التالي: مرحبا بالعالم مرحبا')
  assert.ok(r && r.includes('**الكلمات:** 3'), r)
})

test('chat tool: ordinary question is not intercepted', async () => {
  const r = await runLocalTool('اشرح لي كيف تعمل الجاذبية على الأرض')
  assert.equal(r, null)
})
