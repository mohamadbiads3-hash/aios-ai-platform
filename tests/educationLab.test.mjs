import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  fsrsSchedule, buildStudyPlan, clozeFromText, weaknessRadar, computeBadges,
  karnaughGrid, dictationDiff, srtFromScenes, generateCrossword, estimateLongVideo,
} from '../src/lib/educationLab.js'

test('fsrs: first good review schedules tomorrow, again resets to 10 minutes', () => {
  const now = 1000000
  const good = fsrsSchedule({}, 2, now)
  assert.equal(good.reps, 1)
  assert.equal(good.interval, 1)
  assert.equal(good.due, now + 86400000)
  const again = fsrsSchedule({ reps: 3, interval: 6, ease: 2.5 }, 0, now)
  assert.equal(again.reps, 0)
  assert.equal(again.interval, 0)
  assert.equal(again.due, now + 10 * 60 * 1000)
})

test('study plan distributes topics and spaced reviews before the exam', () => {
  const plan = buildStudyPlan({ examISO: '2026-01-07', todayISO: '2026-01-01', topics: ['الخلية', 'الوراثة'], minutesPerDay: 60 })
  assert.equal(plan.totalDays, 7)
  assert.ok(plan.days.length >= 2)
  assert.ok(plan.days.flatMap((d) => d.items).some((it) => it.topic === 'الخلية' && it.kind === 'جديد'))
  assert.ok(plan.days.flatMap((d) => d.items).some((it) => it.kind === 'مراجعة'))
  assert.ok(plan.days.every((d) => d.date <= '2026-01-07'))
})

test('cloze blanks content words and returns answers', () => {
  const r = clozeFromText('تحدث عملية التمثيل الضوئي في البلاستيدات الخضراء وتحتاج البلاستيدات إلى ضوء الشمس', 2)
  assert.ok(r.text.includes('_____'))
  assert.equal(r.answers.length, 2)
  assert.ok(r.answers.every((a) => a.word.length >= 4))
})

test('weakness radar computes per-topic accuracy sorted weakest first', () => {
  const rows = weaknessRadar([
    { topic: 'جبر', ok: true }, { topic: 'جبر', ok: false },
    { topic: 'هندسة', ok: true }, { topic: 'هندسة', ok: true },
  ])
  assert.equal(rows[0].topic, 'جبر')
  assert.equal(rows[0].accuracy, 50)
  assert.equal(rows[1].accuracy, 100)
})

test('badges unlock from stats thresholds', () => {
  const badges = computeBadges({ reviews: 1, perfectQuizzes: 1, quizzes: 1 })
  assert.equal(badges.find((b) => b.id === 'first-review').unlocked, true)
  assert.equal(badges.find((b) => b.id === 'perfect').unlocked, true)
  assert.equal(badges.find((b) => b.id === 'review-50').unlocked, false)
})

test('karnaugh grid places minterms in gray-code cells', () => {
  const g = karnaughGrid(2, [1, 3])
  assert.deepEqual(g.cells, [[0, 1], [0, 1]])
})

test('dictation diff scores exact and partial matches', () => {
  assert.equal(dictationDiff('العلم نور', 'العلم نور').percent, 100)
  assert.equal(dictationDiff('العلم نور', 'العلم ظلام').percent, 50)
})

test('srt builder formats timestamps', () => {
  const srt = srtFromScenes([{ narration: 'أهلا بالعالم', startSec: 0, endSec: 6 }])
  assert.ok(srt.includes('00:00:00,000 --> 00:00:06,000'))
  assert.ok(srt.includes('أهلا بالعالم'))
})

test('crossword places crossing words', () => {
  const cw = generateCrossword([
    { word: 'CAT', clue: 'قطة' },
    { word: 'CAR', clue: 'سيارة' },
  ])
  assert.ok(cw.placed.every((p) => !p.unplaced), JSON.stringify(cw.placed))
  assert.ok(cw.cells.length >= 5)
})

test('long video estimate scales with segments', () => {
  const profile = { frames: 49, width: 512, height: 288, fps: 16, estMinPerSeg: 1.2 }
  const a = estimateLongVideo(5, profile)
  const b = estimateLongVideo(20, profile)
  assert.ok(b.minutes > a.minutes)
  assert.ok(b.sizeMb > a.sizeMb)
})
