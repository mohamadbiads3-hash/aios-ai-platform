import { test } from 'node:test'
import assert from 'node:assert/strict'
import { inferProjectStructure, professionalBuildInstructions } from '../src/lib/builder-protocol.js'
import { planSubQueries, queryVariants } from '../src/lib/searchEngine.js'

test('builder structure has no small file cap (up to 24)', () => {
  const p = 'متجر مع بحث وحجز وتواصل وحساب وإعدادات ودفع ورسوم واختبارات وتقويم وفواتير وصور وصوت'
  const s = inferProjectStructure(p)
  assert.ok(s.files.length >= 8, JSON.stringify(s.files))
  assert.ok(s.files.length <= 24)
  assert.ok(s.files.includes('checkout.js'))
  assert.ok(s.files.includes('booking.js'))
})

test('builder instructions state no file/color limits', () => {
  const text = professionalBuildInstructions(inferProjectStructure('متجر'))
  assert.match(text, /لا حد على عدد الملفات/)
  assert.match(text, /لا لوحة مفروضة|بحرية كاملة/)
})

test('search planner allows up to 10 parts and 6 variants (incl. semantic formulation)', () => {
  const parts = planSubQueries('قارن بين عدد سكان القدس وغزة ونابلس والخليل ورام الله وجنين وطولكرم وبيت لحم والبيرة وقلقيلية مع ذكر السنة')
  assert.ok(parts.length >= 3 && parts.length <= 10, JSON.stringify(parts))
  const variants = queryVariants('عدد سكان القدس اليوم')
  assert.ok(variants.length >= 3 && variants.length <= 6, JSON.stringify(variants))
})
