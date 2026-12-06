import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  composeHtml,
  extractPlan,
  getBoundaryWarnings,
  mergeProjectFiles,
  parseFiles,
  qualityGate,
  auditProject,
  buildDeploymentBundle,
  sanitizeFileName,
  validateProjectFiles,
} from '../src/lib/builder-protocol.js'

test('parseFiles reads <<<FILE>>> blocks and marks incomplete tail file', () => {
  const text = [
    '<<<FILE name="index.html">>>',
    '<html><body>hi</body></html>',
    '<<<END>>>',
    '<<<FILE name="app.js">>>',
    'console.log(1)',
  ].join('\n')
  const files = parseFiles(text)
  assert.equal(files.length, 2)
  assert.equal(files[0].name, 'index.html')
  assert.equal(files[0].complete, true)
  assert.equal(files[1].name, 'app.js')
  assert.equal(files[1].complete, false)
})

test('parseFiles falls back to fenced html and raw html when no markers', () => {
  const fenced = parseFiles('```html\n<html><body>x</body></html>\n```')
  assert.equal(fenced.length, 1)
  assert.equal(fenced[0].name, 'index.html')
  assert.equal(fenced[0].complete, true)
  const raw = parseFiles('<!DOCTYPE html><html></html>')
  assert.equal(raw.length, 1)
  assert.equal(raw[0].name, 'index.html')
  assert.deepEqual(parseFiles('just some prose without code'), [])
})

test('parseFiles sanitizes dangerous model-emitted file names and dedupes', () => {
  const text = [
    '<<<FILE name="../../evil.js">>>',
    'x',
    '<<<END>>>',
    '<<<FILE name="C:\\abs\\style.css">>>',
    'y',
    '<<<END>>>',
    '<<<FILE name="evil.js">>>',
    'newer',
    '<<<END>>>',
  ].join('\n')
  const files = parseFiles(text)
  assert.deepEqual(files.map((f) => f.name), ['evil.js', 'abs/style.css'])
  assert.equal(files[0].content.trim(), 'newer')
})

test('sanitizeFileName normalizes separators, spaces and dot segments', () => {
  assert.equal(sanitizeFileName('a/b/../c.js'), 'a/b/c.js')
  assert.equal(sanitizeFileName('my file.css'), 'my-file.css')
  assert.equal(sanitizeFileName(''), '')
  assert.equal(sanitizeFileName('...'), '')
})

test('composeHtml inlines linked css and js into the index document', () => {
  const html = composeHtml([
    { name: 'index.html', content: '<html><head><link rel="stylesheet" href="style.css"></head><body>x<script src="app.js"></script></body></html>' },
    { name: 'style.css', content: 'body{color:red}' },
    { name: 'app.js', content: 'console.log(1)' },
  ])
  assert.match(html, /body\{color:red\}/)
  assert.match(html, /console\.log\(1\)/)
  assert.doesNotMatch(html, /href="style\.css"/)
})

test('mergeProjectFiles applies differential edits and preserves untouched files', () => {
  const merged = mergeProjectFiles(
    [{ name: 'index.html', content: 'old' }, { name: 'style.css', content: 'keep' }],
    [{ name: 'INDEX.HTML', content: 'new' }, { name: 'app.js', content: 'added' }],
  )
  assert.deepEqual(merged.map((f) => [f.name, f.content]), [
    ['index.html', 'new'],
    ['style.css', 'keep'],
    ['app.js', 'added'],
  ])
})

test('validateProjectFiles warns on missing index, dangling refs, and JS syntax errors', () => {
  const issues = validateProjectFiles([
    { name: 'app.js', content: 'const broken = ;' },
    { name: 'page.html', content: '<html><head><link href="missing.css"></head><body><script>const also = ;</script></body></html>' },
  ], '')
  const texts = issues.map((i) => i.text).join('\n')
  assert.match(texts, /لا يوجد index\.html/)
  assert.match(texts, /missing\.css/)
  assert.match(texts, /خطأ صياغة في JavaScript/)
  assert.match(texts, /سكربت مضمّن به خطأ صياغة/)
})

test('validateProjectFiles accepts valid code (including module-style js skipped for syntax)', () => {
  const issues = validateProjectFiles([
    { name: 'index.html', content: '<html><head><link href="style.css"></head><body><script src="app.js"></script></body></html>' },
    { name: 'style.css', content: 'body{}' },
    { name: 'app.js', content: 'const x = 1;\nconsole.log(x)' },
    { name: 'mod.js', content: 'import foo from "foo"\nexport const y = foo' },
  ], '<html><body></body></html>')
  assert.deepEqual(issues, [])
})

test('validateProjectFiles matches css/js refs case-insensitively', () => {
  const issues = validateProjectFiles([
    { name: 'index.html', content: '<html><head><link href="STYLE.css"></head><body><script src="APP.js"></script></body></html>' },
    { name: 'style.css', content: 'body{}' },
    { name: 'app.js', content: 'console.log(1)' },
  ], '<html><body></body></html>')
  assert.deepEqual(issues, [])
})

test('extractPlan parses a JSON plan embedded in prose and rejects invalid input', () => {
  const plan = extractPlan('هنا الخطة:\n{"title":"تطبيق","steps":["أ","ب"],"files":["index.html"],"isEdit":true}\nانتهى')
  assert.equal(plan.title, 'تطبيق')
  assert.deepEqual(plan.steps, ['أ', 'ب'])
  assert.equal(plan.isEdit, true)
  assert.equal(extractPlan('no json here'), null)
  assert.equal(extractPlan('{"steps":[]}'), null)
})

test('getBoundaryWarnings flags external resources only when present', () => {
  assert.equal(getBoundaryWarnings([{ name: 'index.html', content: '<html></html>' }]).length, 0)
  const warnings = getBoundaryWarnings([{ name: 'index.html', content: '<script src="https://cdn.example.com/x.js"></script>' }])
  assert.equal(warnings.length, 1)
})

test('findMissingPlannedFiles matches case-insensitively and trims', async () => {
  const { findMissingPlannedFiles } = await import('../src/lib/builder-protocol.js')
  assert.deepEqual(findMissingPlannedFiles(['index.html', 'Style.CSS', ' app.js '], ['index.html', 'style.css']), [' app.js '])
  assert.deepEqual(findMissingPlannedFiles([], ['index.html']), [])
})

test('findIncompleteFiles lists started-but-unclosed files once', async () => {
  const { findIncompleteFiles } = await import('../src/lib/builder-protocol.js')
  const text = '<<<FILE name="index.html">>>\nx\n<<<END>>>\n<<<FILE name="style.css">>>\nbody{'
  assert.deepEqual(findIncompleteFiles(text), ['style.css'])
  assert.deepEqual(findIncompleteFiles('<<<FILE name="a.js">>>\nx\n<<<END>>>'), [])
})

test('validateProjectFiles catches missing element ids, duplicate ids, and undefined inline handlers', () => {
  const issues = validateProjectFiles([
    {
      name: 'index.html',
      content: '<html><body><div id="app"></div><div id="app"></div><button onclick="saveThing()">حفظ</button><script src="app.js"></script></body></html>',
    },
    { name: 'app.js', content: "const el = document.getElementById('missing-panel'); el.textContent = 'x';" },
  ], '<html><body></body></html>')
  const texts = issues.map((i) => i.text).join('\n')
  assert.match(texts, /معرّفًا مكررًا: app/)
  assert.match(texts, /#missing-panel غير موجود/)
  assert.match(texts, /saveThing\(\) من حدث مضمّن لكنها غير معرّفة/)
})

test('validateProjectFiles accepts a consistent app (ids exist, handlers defined)', () => {
  const issues = validateProjectFiles([
    {
      name: 'index.html',
      content: '<html><head><link href="style.css"></head><body><div id="app"></div><button id="go">ابدأ</button><script src="app.js"></script></body></html>',
    },
    { name: 'style.css', content: 'body{}' },
    { name: 'app.js', content: "function render() { document.getElementById('app').textContent = 'hi'; }\ndocument.getElementById('go').addEventListener('click', render);" },
  ], '<html><body></body></html>')
  assert.deepEqual(issues, [])
})

test('composeHtml adds document essentials (charset, viewport, lang, favicon) when missing', () => {
  const html = composeHtml([
    { name: 'index.html', content: '<html><head><title>t</title></head><body><div id="app"></div></body></html>' },
  ])
  assert.match(html, /<meta charset="UTF-8">/)
  assert.match(html, /name="viewport"/)
  assert.match(html, /<html lang="ar" dir="rtl">/)
  assert.match(html, /rel="icon"/)
})

test('composeHtml placeholders missing ids and stubs undefined inline handlers only', () => {
  const html = composeHtml([
    {
      name: 'index.html',
      content: '<html><head></head><body><div id="app"></div><button onclick="definedFn()">أ</button><button onclick="ghostFn()">ب</button><script src="app.js"></script></body></html>',
    },
    { name: 'app.js', content: "function definedFn() {}\ndocument.getElementById('missing-panel').textContent = 'x';" },
  ])
  assert.match(html, /id="missing-panel" hidden/)
  assert.match(html, /window\.ghostFn=function/)
  assert.doesNotMatch(html, /window\.definedFn=function/)
})

test('qualityGate passes a clean app and fails dirty patterns by check id', () => {
  const clean = qualityGate([
    { name: 'index.html', content: '<html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="description" content="Clean app"><title>Clean</title><link href="style.css" rel="stylesheet"></head><body><div id="app"></div><script src="app.js"></script></body></html>' },
    { name: 'style.css', content: '@media (max-width:600px){body{font-size:14px}}' },
    { name: 'app.js', content: "localStorage.setItem('k', '1'); const v = localStorage.getItem('k'); document.getElementById('app').textContent = v;" },
  ], '<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="description" content="Clean app"><title>Clean</title></head><body><div id="app"></div></body></html>')
  assert.equal(clean.ok, true)
  assert.equal(clean.okCount, clean.total)

  const dirty = qualityGate([
    {
      name: 'index.html',
      content: '<html><body><img src="https://via.placeholder.com/150"><button onclick="nope()">x</button><div id="app"></div><script src="app.js"></script></body></html>',
    },
    { name: 'app.js', content: "alert('hi'); const ghost = localStorage.getItem('never-written'); document.getElementById('app').textContent = ghost;" },
  ], '<html><body></body></html>')
  const failedIds = dirty.rows.filter((r) => !r.ok).map((r) => r.id)
  for (const id of ['no-fake-images', 'no-native-dialogs', 'no-inline-handlers', 'storage-keys']) {
    assert.ok(failedIds.includes(id), `expected gate check ${id} to fail`)
  }
})

test('auditProject flags accessibility, meta, and secret issues without echoing secrets', () => {
  const dirty = auditProject([
    { name: 'index.html', content: '<html><body><img src="x.png"><input id="name"><button></button><script>const api_key = "123456789012345";</script></body></html>' },
  ], '<html><body></body></html>')
  assert.equal(dirty.metrics.imagesWithoutAlt, 1)
  assert.equal(dirty.metrics.unlabeledControls, 1)
  assert.equal(dirty.metrics.emptyButtons, 1)
  assert.ok(dirty.metrics.secretHits >= 1)
  assert.equal(dirty.rows.find((r) => r.id === 'accessibility-basics').status, 'fail')
  assert.equal(dirty.rows.find((r) => r.id === 'seo-meta').status, 'fail')
  assert.equal(dirty.rows.find((r) => r.id === 'secrets-scan').status, 'fail')
  assert.doesNotMatch(JSON.stringify(dirty.rows), /123456789012345/)

  const clean = auditProject([
    { name: 'index.html', content: '<html><head><meta name="viewport" content="width=device-width"><meta name="description" content="x"><title>T</title></head><body><label for="n">الاسم</label><input id="n"><img src="x.png" alt="صورة"><button>حفظ</button></body></html>' },
    { name: 'style.css', content: 'body{width:min(90vw,900px)}' },
  ], '')
  assert.equal(clean.rows.find((r) => r.id === 'accessibility-basics').status, 'pass')
  assert.equal(clean.rows.find((r) => r.id === 'responsive-basics').status, 'pass')
  assert.equal(clean.rows.find((r) => r.id === 'seo-meta').status, 'pass')
})

test('buildDeploymentBundle adds only missing deploy essentials and a checksum manifest', () => {
  const bundle = buildDeploymentBundle([
    { name: 'index.html', content: '<html></html>' },
    { name: 'favicon.svg', content: '<svg>user</svg>' },
  ], { name: 'My App', exportedAt: '2026-01-01T00:00:00.000Z' })
  const names = bundle.files.map((f) => f.name)
  assert.ok(names.includes('README-AIOS.md'))
  assert.ok(names.includes('manifest.webmanifest'))
  assert.ok(names.includes('robots.txt'))
  assert.ok(names.includes('deploy-info.json'))
  assert.equal(bundle.files.find((f) => f.name === 'favicon.svg').content, '<svg>user</svg>')
  assert.equal(bundle.manifest.entry, 'index.html')
  assert.ok(bundle.manifest.files.every((f) => /^[0-9a-f]{8}$/.test(f.fnv1a)))
  assert.ok(bundle.files.find((f) => f.name === 'deploy-info.json').content.includes('"aios-deployment-bundle"'))
})
