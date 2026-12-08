import assert from 'node:assert/strict'
import { test } from 'node:test'

const mem = new Map()
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k),
}
globalThis.sessionStorage = {
  getItem: (k) => (mem.has(`ss:${k}`) ? mem.get(`ss:${k}`) : null),
  setItem: (k, v) => mem.set(`ss:${k}`, String(v)),
  removeItem: (k) => mem.delete(`ss:${k}`),
}

const { runPowerTool, getPersonalStylePrompt } = await import('../src/lib/chatPower.js')
const { extractImageTopic, shouldShowImages, fetchTopicImages } = await import('../src/lib/webImages.js')

const reset = () => mem.clear()

test('image topic extraction from Arabic questions', () => {
  assert.equal(extractImageTopic('ما هو لون التفاح؟'), 'التفاح')
  assert.equal(extractImageTopic('ما هو القرآن الكريم؟'), 'القرآن الكريم')
  assert.equal(extractImageTopic('اشرح لي الجاذبية'), 'الجاذبية')
  assert.equal(shouldShowImages('ما هو لون التفاح؟'), true)
  assert.equal(shouldShowImages('احسب 12*8'), false)
})

test('fetchTopicImages parses Wikimedia results', async () => {
  const fetchImpl = async () => ({
    ok: true,
    json: async () => ({
      query: {
        pages: {
          1: { title: 'File:Red apple.jpg', imageinfo: [{ thumburl: 'https://upload.wikimedia.org/apple.jpg', mime: 'image/jpeg', width: 800 }] },
          2: { title: 'File:Green apple.png', imageinfo: [{ thumburl: 'https://upload.wikimedia.org/green.png', mime: 'image/png', width: 640 }] },
        },
      },
    }),
  })
  const imgs = await fetchTopicImages('التفاح', 3, { fetchImpl })
  assert.equal(imgs.length, 2)
  assert.ok(imgs[0].url.includes('apple.jpg'))
})

test('calc expression and code runner execute deterministically', async () => {
  reset()
  const calc = await runPowerTool('احسب 12*8+5', {})
  assert.ok(calc && calc.includes('101'), calc)
  const code = await runPowerTool('شغّل الكود التالي:\n```js\nconsole.log(2 + 3)\n```', {})
  assert.ok(code && code.includes('5'), code)
})

test('voice mode toggle calls setSettings', async () => {
  reset()
  const calls = []
  const r = await runPowerTool('شغّل الوضع الصوتي', { setSettings: (p) => calls.push(p), settings: {} })
  assert.ok(r && r.includes('مفعّل'), r)
  assert.equal(calls[0]?.autoSpeak, true)
  const off = await runPowerTool('أوقف الوضع الصوتي', { setSettings: (p) => calls.push(p), settings: { autoSpeak: true } })
  assert.ok(off && off.includes('أُوقف'), off)
})

test('team room creation stores active room', async () => {
  reset()
  const r = await runPowerTool('أنشئ غرفة فريق: مشروع المتجر الإلكتروني', {})
  assert.ok(r && r.includes('مشروع المتجر الإلكتروني') && r.includes('كود الغرفة'), r)
  const room = JSON.parse(mem.get('aios_active_room_v1') || 'null')
  assert.equal(room?.title, 'مشروع المتجر الإلكتروني')
})

test('personal style profile builds from own messages', async () => {
  reset()
  localStorage.setItem('aios_original_local_records_v1', JSON.stringify({
    conversations: {
      c1: {
        title: 'محادثة',
        messages: [
          { role: 'user', content: 'اكتب لي خطة قصيرة للمذاكرة اليومية بتركيز واضح' },
          { role: 'user', content: 'ما هي خطة الدراسة الفعالة لهذا الأسبوع؟' },
          { role: 'user', content: 'لخص لي الدرس السابق في نقاط قصيرة واضحة' },
          { role: 'assistant', content: 'حاضر' },
        ],
      },
    },
  }))
  const r = await runPowerTool('حلّل أسلوبي وابنِ نموذجي الشخصي', {})
  assert.ok(r && r.includes('ملف أسلوبك الشخصي'), r)
  assert.ok(getPersonalStylePrompt().includes('متوسط طول رسائله'))
})

test('pc twin reports unreachable bridge honestly', async () => {
  const r = await runPowerTool('النوافذ المفتوحة على الكمبيوتر', { settings: { bridgeHost: 'http://127.0.0.1:59999' } })
  assert.ok(r && r.includes('تعذّر الاتصال بجسر الكمبيوتر'), r)
})
