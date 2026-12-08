import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  BUILDER_TEMPLATES, buildStoreTemplate, buildToolsTemplate, extendedQualityGate, functionalGate, composeHtml,
  parseFiles, autoCloseTruncated,
} from '../src/lib/builder-protocol.js'

function syntaxOk(code) {
  try { new Function(code); return true } catch { return false }
}

test('store template is multi-file, functional and alert-free', () => {
  const files = buildStoreTemplate({ shopName: 'متجر العطور', currency: '₪' })
  const names = files.map((f) => f.name)
  assert.deepEqual(names, ['index.html', 'style.css', 'data.js', 'app.js'])
  const all = files.map((f) => f.content).join('\n')
  assert.doesNotMatch(all, /\b(alert|confirm|prompt)\s*\(/)
  assert.match(all, /addEventListener/)
  assert.match(all, /localStorage/)
  // لا منتجات وهمية: القائمة الافتراضية فارغة
  assert.match(all, /DEFAULT_PRODUCTS = \[\]/)
  const app = files.find((f) => f.name === 'app.js').content
  assert.equal(syntaxOk(app), true, 'app.js must parse')
  const data = files.find((f) => f.name === 'data.js').content
  assert.equal(syntaxOk(data), true, 'data.js must parse')
  const gate = functionalGate(files, composeHtml(files))
  const byId = Object.fromEntries(gate.rows.map((r) => [r.id, r]))
  assert.equal(byId['no-dead-buttons']?.ok, true, JSON.stringify(gate.rows))
  assert.equal(byId['no-native-dialogs-strict']?.ok, true)
  assert.equal(byId['scripts-exist']?.ok, true)
})

test('tools template calculator and converter work logically', () => {
  const files = buildToolsTemplate()
  const app = files.find((f) => f.name === 'app.js').content
  assert.equal(syntaxOk(app), true)
  // محاكاة منطق التحويل: 1 كم = 1000 م
  assert.match(app, /km: \['length', 1000\]/)
  assert.doesNotMatch(app, /\balert\s*\(/)
  const gate = functionalGate(files, composeHtml(files))
  assert.equal(gate.ok, true, JSON.stringify(gate.rows.filter((r) => !r.ok)))
})

test('extended gate flags dead buttons and dialogs in broken apps', () => {
  const broken = [{
    name: 'index.html',
    content: '<!doctype html><html><head><title>x</title></head><body><button id="b1">زر ميت</button><script>document.getElementById("b1"); alert("x")</script></body></html>',
  }]
  const gate = extendedQualityGate(broken, broken[0].content)
  const ids = gate.rows.map((r) => r.id)
  assert.ok(ids.includes('no-dead-buttons'))
  assert.ok(ids.includes('no-native-dialogs'))
  const dead = gate.rows.find((r) => r.id === 'no-dead-buttons')
  assert.equal(dead.ok, false)
})

test('parseFiles recovers truncated files instead of dropping them', () => {
  const truncated = '<<<FILE name="app.js">>>\nfunction hi() { return "x"\n'
  const parsed = parseFiles(truncated)
  assert.equal(parsed.length, 1)
  assert.equal(parsed[0].truncated, true)
  assert.equal(parsed[0].complete, false)
  assert.ok(parsed[0].content.includes('function hi'))
  // الإغلاق التلقائي يجعل الصياغة سليمة
  assert.equal(syntaxOk(parsed[0].content), true, parsed[0].content)
  const htmlTrunc = '<<<FILE name="index.html">>>\n<html><body><p>hi</p>'
  const hp = parseFiles(htmlTrunc)
  assert.match(hp[0].content, /<\/html>/)
})

test('autoCloseTruncated closes braces and strings', () => {
  assert.equal(syntaxOk(autoCloseTruncated('function f() { return [1, 2', 'x.js')), true)
  assert.match(autoCloseTruncated('<html><body>x', 'index.html'), /<\/html>/)
})

test('templates include SEO/PWA files via BUILDER_TEMPLATES', () => {
  const store = BUILDER_TEMPLATES.find((t) => t.id === 'store')
  const files = store.files()
  const names = files.map((f) => f.name)
  assert.ok(names.includes('manifest.webmanifest'))
  assert.ok(names.includes('favicon.svg'))
  assert.ok(names.includes('sw.js'))
})
