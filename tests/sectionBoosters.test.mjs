import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  toRoman, fromRoman, morseEncode, morseDecode, caesarCipher, convertBase,
  bmiCalculator, percentageCalc, splitBill, generatePassphrase,
  base32Encode, base32Decode, jsonPathGet, csvColumnStats, generateFakeRows, formatCountdown,
} from '../src/lib/toolkit.js'
import {
  estimateTokens, conversationStats, extractiveSummary, frequentWords,
  subnetInfo, passwordStrength, fileExtensionRisk, safeFileName,
  modelSizeGB, kvCacheGB, generationSeconds, cloudMonthlyCost, fitAssessment,
  parseHFModelRef, analyzeProjectFiles, minifyHtml, detectVideoEffect,
  comprehensionQuestions, definitionsFromText, timelineFromText, studyPlanDays,
  computeProjectScores,
} from '../src/lib/sectionBoosters.js'
import { BUILDER_TEMPLATES, DESIGN_PALETTES, generateDesignTokens, pickBuilderModel } from '../src/lib/builder-protocol.js'
import { PHONE_MODELS, recommendedPhoneModel } from '../src/lib/phoneModels.js'

test('roman numerals round-trip', () => {
  assert.equal(toRoman(2024), 'MMXXIV')
  assert.equal(fromRoman('MMXXIV'), 2024)
  assert.equal(fromRoman('XIV'), 14)
  assert.throws(() => toRoman(0))
  assert.throws(() => fromRoman('IIII'))
})

test('morse round-trip', () => {
  assert.equal(morseEncode('SOS'), '... --- ...')
  assert.equal(morseDecode('... --- ...'), 'SOS')
  assert.equal(morseDecode(morseEncode('HELLO WORLD')), 'HELLO WORLD')
})

test('caesar cipher', () => {
  assert.equal(caesarCipher('Abc', 3), 'Def')
  assert.equal(caesarCipher(caesarCipher('Hello', 5), 5, true), 'Hello')
  assert.equal(caesarCipher('Test', 26), 'Test')
})

test('convertBase', () => {
  assert.equal(convertBase('255', 10, 16), 'FF')
  assert.equal(convertBase('FF', 16, 10), '255')
  assert.equal(convertBase('1010', 2, 10), '10')
  assert.equal(convertBase('10', 8, 10), '8')
  assert.throws(() => convertBase('2', 2, 10))
})

test('bmi and percentage and bill', () => {
  const r = bmiCalculator(70, 175)
  assert.ok(r.bmi > 22 && r.bmi < 23.5)
  assert.equal(r.category, 'وزن صحي')
  assert.equal(percentageCalc('of', 10, 200).value, 20)
  assert.equal(percentageCalc('whatPercent', 50, 200).value, 25)
  assert.equal(percentageCalc('change', 150, 100).value, 50)
  const bill = splitBill(100, 10, 4)
  assert.equal(bill.grandTotal, 110)
  assert.equal(bill.perPerson, 27.5)
})

test('passphrase and fake rows and countdown', () => {
  const p = generatePassphrase({ words: 3, separator: '-', includeNumber: false })
  assert.equal(p.split('-').length, 3)
  const rows = generateFakeRows(3)
  assert.equal(rows.length, 3)
  assert.ok(rows[0].email.includes('@example.com'))
  assert.equal(formatCountdown(3661), '01:01:01')
  assert.equal(formatCountdown(65), '00:01:05')
})

test('base32 round-trip arabic', () => {
  assert.equal(base32Decode(base32Encode('مرحبا بالعالم')), 'مرحبا بالعالم')
  assert.equal(base32Decode(base32Encode('Hello 123')), 'Hello 123')
})

test('jsonPathGet and csv stats', () => {
  const got = jsonPathGet('{"a":{"b":[10,20,30]}}', 'a.b[1]')
  assert.deepEqual(got, [20])
  const stats = csvColumnStats('name,score\nأحمد,10\nسارة,20\nعمر,30')
  const score = stats.find((s) => s.name === 'score')
  assert.equal(score.avg, 20)
  assert.equal(score.max, 30)
})

test('tokens and conversation stats', () => {
  assert.ok(estimateTokens('مرحبا بالعالم هذا نص عربي طويل نسبيًا للاختبار') > 3)
  const stats = conversationStats([
    { role: 'user', content: 'ما هي الروابط؟' },
    { role: 'assistant', content: 'زر https://example.com/a\n```js\nconst x=1\n```\n- [ ] مهمة' },
  ])
  assert.equal(stats.userCount, 1)
  assert.equal(stats.links, 1)
  assert.equal(stats.codeBlocks, 1)
  assert.equal(stats.tasks, 1)
})

test('extractive summary picks key sentences', () => {
  const text = 'التعلم النشط يبني المعرفة عبر الممارسة المتكررة. النوم الكافي يقوي الذاكرة طويلة المدى أثناء المراجعة الليلية. الممارسة المتكررة للمعرفة تجعل التعلم النشط أعمق وأبقى، لذلك يكرر الطالب الممارسة للمعرفة يوميًا.'
  const summary = extractiveSummary(text, 2)
  assert.ok(summary.includes('التعلم النشط'))
  assert.ok(frequentWords('قطط قطط كلاب قطط طيور').length >= 1)
})

test('subnet info', () => {
  const s = subnetInfo('192.168.1.20', 24)
  assert.equal(s.network, '192.168.1.0')
  assert.equal(s.broadcast, '192.168.1.255')
  assert.equal(s.usableHosts, 254)
  assert.throws(() => subnetInfo('999.1.1.1', 24))
  assert.throws(() => subnetInfo('10.0.0.1', 40))
})

test('password strength and file risk', () => {
  assert.ok(passwordStrength('Xk9#mQ2$vL8pR5!z').score >= 4)
  assert.ok(passwordStrength('1234').score <= 1)
  assert.equal(fileExtensionRisk('photo.jpg').dangerous, false)
  assert.equal(fileExtensionRisk('invoice.pdf.exe').dangerous, true)
  assert.equal(fileExtensionRisk('a.pdf.exe').doubleExtension, true)
  assert.equal(safeFileName('a/b:c?.txt'), 'a-b-c-.txt')
})

test('model calculators', () => {
  assert.equal(modelSizeGB(7, 4), 3.5)
  assert.ok(kvCacheGB({ layers: 32, hiddenDim: 4096, contextTokens: 8192 }) > 1)
  assert.equal(generationSeconds(200, 50), 4)
  const cost = cloudMonthlyCost(0.1, 24)
  assert.equal(cost.perDay, 2.4)
  assert.equal(fitAssessment({ modelGB: 5, ramGB: 32, vramGB: 8 }).level, 'ideal')
  assert.equal(fitAssessment({ modelGB: 40, ramGB: 8, vramGB: 4 }).level, 'risk')
})

test('hf ref parse', () => {
  const r = parseHFModelRef('https://huggingface.co/Qwen/Qwen2.5-7B-Instruct-GGUF/resolve/main/qwen2.5-7b-q4_k_m.gguf')
  assert.equal(r.owner, 'Qwen')
  assert.equal(r.quantGuess, 'Q4')
  assert.equal(r.paramsGuess, '7B')
})

test('project analysis', () => {
  const a = analyzeProjectFiles([
    { name: 'index.html', content: '<html lang="ar"><head><title>تطبيق</title></head><body><h1>مرحبا</h1><img src="http://x.test/a.png"><a href="missing.html">رابط</a><script>const k="sk-1234567890abcdefghij"</script></body></html>' },
  ])
  assert.equal(a.totalFiles, 1)
  assert.equal(a.seo.hasTitle, true)
  assert.equal(a.seo.hasMetaDescription, false)
  assert.equal(a.insecure.length, 1)
  assert.ok(a.secretFindings.length >= 1)
  assert.ok(a.brokenInternal.includes('missing.html'))
  assert.equal(a.headings[0].text, 'مرحبا')
  assert.ok(minifyHtml('<div>  <p> x </p>  </div>').includes('<div><p>'))
})

test('video effect detection arabic', () => {
  assert.equal(detectVideoEffect('فيديو عن مطر غزير في المدينة'), 'rain')
  assert.equal(detectVideoEffect('أمواج البحر عند الغروب'), 'waves')
  assert.equal(detectVideoEffect('سماء مليئة بالنجوم ليلًا'), 'stars')
  assert.equal(detectVideoEffect('a calm product shot'), 'dust')
})

test('project scores from analysis', () => {
  const a = analyzeProjectFiles([{ name: 'index.html', content: '<html lang="ar"><head><title>تطبيق</title><meta name="viewport" content="width=device-width"></head><body><h1>مرحبا</h1></body></html>' }])
  const s = computeProjectScores(a)
  assert.equal(s.seo, 75)
  assert.equal(s.security, 100)
  assert.ok(s.overall >= 70 && s.overall <= 100)
})

test('builder templates produce runnable html', () => {
  assert.ok(BUILDER_TEMPLATES.length >= 4)
  for (const t of BUILDER_TEMPLATES) {
    const files = t.files()
    assert.ok(files.length >= 1)
    assert.ok(files[0].content.includes('<!doctype html>'), t.id)
    assert.ok(!files[0].content.includes('`'), t.id + ' must avoid nested backticks')
  }
})

test('design tokens use palette colors', () => {
  const { css, palette } = generateDesignTokens('ocean')
  assert.ok(css.includes(palette.primary))
  assert.ok(css.includes(':root'))
  assert.ok(DESIGN_PALETTES.length >= 6)
})

test('pickBuilderModel chooses strongest coder that fits', () => {
  const best = pickBuilderModel([
    { name: 'llama3:latest', size: 4.7e9 },
    { name: 'qwen2.5-coder:7b', size: 4.7e9 },
    { name: 'qwen3-coder:30b', size: 19e9 },
    { name: 'gemma4:26b', size: 17e9 },
  ], 32)
  assert.equal(best.name, 'qwen3-coder:30b')
  assert.equal(best.fits, true)
  assert.equal(pickBuilderModel([], 32), null)
})

test('phone models catalogue is well-formed', () => {
  assert.ok(PHONE_MODELS.length >= 3)
  const ids = new Set(PHONE_MODELS.map((m) => m.id))
  assert.equal(ids.size, PHONE_MODELS.length)
  for (const m of PHONE_MODELS) {
    assert.ok(m.repo.includes('onnx-community'))
    assert.ok(m.sizeWebGpuMB > 50 && m.sizeWasmMB > 50)
    assert.ok(m.minRamGB >= 1)
  }
  assert.equal(recommendedPhoneModel({ deviceMemoryGB: 2, storageEstimateMB: 2000 }).id, 'smollm2-135m')
  assert.equal(recommendedPhoneModel({ deviceMemoryGB: 8, storageEstimateMB: 5000 }).id, 'qwen2.5-0.5b')
})

test('study helpers', () => {
  const plan = studyPlanDays('الكسور')
  assert.equal(plan.length, 7)
  assert.ok(plan[0].tasks.join(' ').includes('الكسور'))
  const qs = comprehensionQuestions('التمثيل الضوئي يحول الضوء إلى طاقة في النبات. التمثيل الضوئي أساسي لحياة النبات والأكسجين.', 3)
  assert.ok(qs.length >= 1)
  const defs = definitionsFromText('الذرة: أصغر وحدة للمادة\nالجزيء: مجموعة ذرات مرتبطة')
  assert.equal(defs.length, 2)
  const tl = timelineFromText('حدث مهم في عام 1969 هبط الإنسان على القمر\nقبل ذلك 1950 بدأ عصر الفضاء')
  assert.equal(tl[0].year, '1950')
})
