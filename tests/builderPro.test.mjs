import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  inferProjectStructure, professionalBuildInstructions, extendedQualityGate, ensureSeoPwaFiles,
} from '../src/lib/builder-protocol.js'

test('inferProjectStructure proposes multi-file structure for store requests', () => {
  const s = inferProjectStructure('ابنِ متجر إلكتروني لبيع العطور مع سلة شراء ومنتجات وأسعار وتواصل')
  assert.ok(s.files.includes('index.html'))
  assert.ok(s.files.includes('style.css'))
  assert.ok(s.files.includes('app.js'))
  assert.ok(s.files.includes('data.js'))
  assert.equal(s.multiPage, true)
  assert.equal(s.rtl, true)
})

test('inferProjectStructure keeps single page for simple requests', () => {
  const s = inferProjectStructure('آلة حاسبة بسيطة')
  assert.ok(s.files.includes('index.html'))
  assert.ok(s.files.length >= 2)
})

test('professionalBuildInstructions mentions structure, SEO and PWA', () => {
  const text = professionalBuildInstructions(inferProjectStructure('متجر عطور'))
  assert.match(text, /index\.html/)
  assert.match(text, /Open Graph/)
  assert.match(text, /manifest/)
  assert.match(text, /data\.js/)
})

test('extendedQualityGate checks SEO/PWA/viewport/semantics', () => {
  const files = [{
    name: 'index.html',
    content: '<!doctype html><html lang="ar"><head><title>متجري</title><meta name="description" content="x"><meta name="viewport" content="width=device-width"></head><body><header>H</header><main>M</main></body></html>',
  }]
  const gate = extendedQualityGate(files, files[0].content)
  const byId = Object.fromEntries(gate.rows.map((r) => [r.id, r]))
  assert.equal(byId['title-meta']?.ok, true)
  assert.equal(byId.viewport?.ok, true)
  assert.equal(byId.semantic?.ok, true)
  assert.ok(gate.total >= 8)
})

test('ensureSeoPwaFiles adds missing files without overwriting user files', () => {
  const input = [{ name: 'index.html', content: '<title>x</title>' }, { name: 'manifest.webmanifest', content: '{}' }]
  const out = ensureSeoPwaFiles(input, { name: 'متجر العطور' })
  const names = out.map((f) => f.name)
  assert.ok(names.includes('favicon.svg'))
  assert.ok(names.includes('sw.js'))
  assert.ok(names.includes('robots.txt'))
  assert.equal(out.find((f) => f.name === 'manifest.webmanifest').content, '{}')
})
