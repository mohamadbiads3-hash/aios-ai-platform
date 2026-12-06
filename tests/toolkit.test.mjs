import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  analyzeText,
  transformText,
  slugify,
  generatePassword,
  createUuids,
  formatJson,
  encodeBase64,
  decodeBase64,
  parseUrlTool,
  csvToJson,
  jsonToCsv,
  regexTest,
  diffLines,
  hexToRgb,
  parseColor,
  rgbToHsl,
  contrastRatio,
  convertUnits,
  loanCalculator,
  investmentCalculator,
  ageOn,
  addToDate,
  generateLorem,
  markdownToHtml,
  quantizeColors,
  pickRandomItems,
} from '../src/lib/toolkit.js'

test('analyzeText counts words, sentences, reading time, and top words', () => {
  const stats = analyzeText('التعليم يبني العقل. التعليم الجيد يبني المستقبل! هل التعلم متعة؟', { wordsPerMinute: 100 })
  assert.equal(stats.words, 10)
  assert.equal(stats.sentences, 3)
  assert.equal(stats.topWords[0].word, 'التعليم')
  assert.ok(stats.readingMinutes > 0)
})

test('transformText handles cases, slugs, and line operations', () => {
  assert.equal(transformText('Hello World Test', 'snake'), 'hello_world_test')
  assert.equal(transformText('Hello World Test', 'camel'), 'helloWorldTest')
  assert.equal(transformText('Hello World Test', 'pascal'), 'HelloWorldTest')
  assert.equal(slugify('عنوان عربي 2026!'), 'عنوان-عربي-2026')
  assert.equal(transformText('b\na\nb', 'uniqueLines'), 'b\na')
  assert.equal(transformText('b\na', 'sortLines'), 'a\nb')
})

test('password and UUID generators respect constraints', () => {
  const result = generatePassword({ length: 18, symbols: false })
  assert.equal(result.password.length, 18)
  assert.doesNotMatch(result.password, /[^A-Za-z0-9]/)
  assert.ok(result.entropyBits > 80)
  const ids = createUuids(10)
  assert.equal(new Set(ids).size, 10)
  for (const id of ids) assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i)
})

test('formatJson can sort keys and minify', () => {
  assert.equal(formatJson('{"b":1,"a":{"y":2,"x":3}}', { sortKeys: true, minify: true }).output, '{"a":{"x":3,"y":2},"b":1}')
  assert.throws(() => formatJson('{bad json'), SyntaxError)
})

test('Base64 preserves Arabic and emoji through UTF-8', () => {
  const source = 'مرحبا بالعالم 🌍'
  assert.equal(decodeBase64(encodeBase64(source)), source)
})

test('URL tool parses components and round-trips encoding', () => {
  const parsed = parseUrlTool('https://example.com/a/b?q=السلام&page=2#top')
  assert.equal(parsed.hostname, 'example.com')
  assert.equal(parsed.pathname, '/a/b')
  assert.equal(parsed.params.q, 'السلام')
  assert.equal(parseUrlTool('a b&c', 'encode'), 'a%20b%26c')
  assert.equal(parseUrlTool('a%20b%26c', 'decode'), 'a b&c')
})

test('CSV and JSON conversions handle quotes, commas, and duplicate headers', () => {
  const rows = csvToJson('name,name,note\nسارة,سارة,"أهلا, بالعالم"\nليان,أخرى,"قال ""مرحبا"""')
  assert.equal(rows[0].name, 'سارة')
  assert.equal(rows[0].name_2, 'سارة')
  assert.equal(rows[0].note, 'أهلا, بالعالم')
  assert.equal(rows[1].note, 'قال "مرحبا"')
  const csv = jsonToCsv(rows)
  assert.match(csv, /"أهلا, بالعالم"/)
  assert.equal(csvToJson(csv)[0].note, 'أهلا, بالعالم')
})

test('regex tester returns matches and groups', () => {
  const matches = regexTest('abc123 def456', '([a-z]+)(\\d+)')
  assert.equal(matches.length, 2)
  assert.deepEqual(matches[0].groups, ['abc', '123'])
  assert.equal(matches[1].index, 7)
})

test('diffLines reports added, removed, and unchanged lines', () => {
  const diff = diffLines('أ\nب\nج', 'أ\nx\nج')
  assert.equal(diff.added, 1)
  assert.equal(diff.removed, 1)
  assert.equal(diff.unchanged, 2)
})

test('color helpers convert and evaluate contrast', () => {
  assert.deepEqual(hexToRgb('#ff8000'), { r: 255, g: 128, b: 0 })
  assert.deepEqual(parseColor('rgb(255, 128, 0)'), { r: 255, g: 128, b: 0 })
  assert.deepEqual(rgbToHsl({ r: 255, g: 0, b: 0 }), { h: 0, s: 100, l: 50 })
  assert.equal(contrastRatio('#000000', '#ffffff').ratio, 21)
  assert.equal(contrastRatio('#000000', '#ffffff').aaaNormal, true)
  assert.equal(contrastRatio('#ffffff', '#ffffff').aaLarge, false)
})

test('unit converters cover linear units and temperature', () => {
  assert.equal(convertUnits('length', 1, 'km', 'm'), 1000)
  assert.equal(convertUnits('temperature', 100, 'c', 'f'), 212)
  assert.equal(convertUnits('temperature', 32, 'f', 'c'), 0)
  assert.equal(convertUnits('data', 1, 'MiB', 'KiB'), 1024)
})

test('loan and investment calculators handle zero rates', () => {
  const loan = loanCalculator({ principal: 1200, annualRatePercent: 0, months: 12 })
  assert.equal(loan.monthlyPayment, 100)
  assert.equal(loan.totalInterest, 0)
  const inv = investmentCalculator({ principal: 1000, monthly: 100, annualReturnPercent: 0, years: 1 })
  assert.equal(inv.futureValue, 2200)
  assert.equal(inv.earnings, 0)
})

test('date helpers compute age and add days across month boundaries', () => {
  assert.deepEqual(ageOn('2000-01-15', '2026-02-20'), { years: 26, months: 1, days: 5, totalDays: 9533 })
  assert.equal(addToDate('2026-01-30', 3).toISOString().slice(0, 10), '2026-02-02')
})

test('lorem generator returns exact requested sentence or word counts', () => {
  assert.equal(generateLorem({ language: 'ar', unit: 'sentences', count: 3 }).split('.').filter(Boolean).length, 3)
  assert.equal(generateLorem({ language: 'en', unit: 'words', count: 7 }).split(/\s+/).length, 7)
})

test('markdown converter escapes scripts and renders safe subset', () => {
  const html = markdownToHtml('# عنوان\n\n<script>alert(1)</script>\n\n**قوي** و[رابط](https://example.com)\n\n- واحد\n- اثنان')
  assert.doesNotMatch(html, /<script>/)
  assert.match(html, /&lt;script&gt;/)
  assert.match(html, /<strong>قوي<\/strong>/)
  assert.match(html, /<a href="https:\/\/example.com"/)
  assert.match(html, /<li>واحد<\/li>/)
})

test('palette quantization groups frequent colors and picker returns unique items', () => {
  const pixels = new Uint8ClampedArray([
    255, 0, 0, 255, 250, 5, 5, 255, 0, 0, 255, 255, 0, 10, 250, 255,
  ])
  const palette = quantizeColors(pixels, 2)
  assert.equal(palette[0].hex, '#FD0303')
  const picked = pickRandomItems(['أ', 'ب', 'ج'], 2, true)
  assert.equal(picked.length, 2)
  assert.equal(new Set(picked).size, 2)
})
