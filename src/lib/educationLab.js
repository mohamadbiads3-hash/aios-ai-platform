/**
 * مختبر التعلم الذكي — دوال نقية لاقتراحات قسم التعليم والفيديو.
 * كلها تعمل محليًا في المتصفح دون شبكة: جدولة مراجعة، خطط مذاكرة، Cloze،
 * رادار ضعف، شارات، كارنوف، مقارنة إملاء، ترجمة SRT، تقدير فيديو طويل.
 */

const DAY = 86400000
const dateKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const parseDay = (iso) => {
  const [y, m, d] = String(iso || '').split('-').map(Number)
  return new Date(y, (m || 1) - 1, d || 1)
}

/** جدولة مراجعة متباعدة مبسطة (SM-2): grade 0 نسيت، 1 صعب، 2 جيد، 3 سهل. */
export function fsrsSchedule(card = {}, grade = 2, now = Date.now()) {
  let ease = Number(card.ease) || 2.5
  let interval = Number(card.interval) || 0
  let reps = Number(card.reps) || 0
  if (grade === 0) {
    ease = Math.max(1.3, ease - 0.2)
    return { ease: Math.round(ease * 100) / 100, interval: 0, reps: 0, due: now + 10 * 60 * 1000, lastGrade: 0 }
  }
  reps += 1
  if (reps === 1) interval = 1
  else if (reps === 2) interval = 6
  else {
    const base = grade === 1 ? interval * 1.2 : grade === 3 ? interval * ease * 1.5 : interval * ease
    interval = Math.max(1, Math.round(base))
  }
  if (grade === 1) ease = Math.max(1.3, ease - 0.15)
  if (grade === 3) ease = Math.min(2.8, ease + 0.15)
  return { ease: Math.round(ease * 100) / 100, interval, reps, due: now + interval * DAY, lastGrade: grade }
}

/** منحنى النسيان الأسي الأسي التقريبي: احتفاظ % بعد d يوم (ثابت ذاكرة 2 يوم). */
export function ebbinghausPoints(maxDay = 30, memoryDays = 2) {
  const out = []
  for (let d = 0; d <= maxDay; d += 1) {
    out.push({ day: d, retention: Math.round(100 * Math.exp(-d / memoryDays)) })
  }
  return out
}

/** خطة مذاكرة عكسية من موعد الامتحان: مواضيع جديدة + مراجعات متباعدة 1-3-7-21. */
export function buildStudyPlan({ examISO, topics = [], minutesPerDay = 60, todayISO } = {}) {
  const cleanTopics = [...new Set((topics || []).map((t) => String(t).trim()).filter(Boolean))].slice(0, 40)
  if (!cleanTopics.length) return { days: [], totalDays: 0 }
  const start = todayISO ? parseDay(todayISO) : new Date()
  start.setHours(0, 0, 0, 0)
  const exam = examISO ? parseDay(examISO) : new Date(start.getTime() + 14 * DAY)
  exam.setHours(0, 0, 0, 0)
  const horizon = Math.max(1, Math.round((exam - start) / DAY) + 1)
  const byDay = new Map()
  const add = (offset, topic, kind) => {
    if (offset < 0 || offset >= horizon) return
    const d = new Date(start.getTime() + offset * DAY)
    const k = dateKey(d)
    if (!byDay.has(k)) byDay.set(k, { date: k, items: [] })
    const items = byDay.get(k).items
    if (items.some((it) => it.topic === topic && it.kind === kind)) return
    items.push({ topic, kind })
  }
  cleanTopics.forEach((topic, i) => {
    const primary = Math.min(horizon - 1, Math.floor((i * horizon) / cleanTopics.length))
    add(primary, topic, 'جديد')
    for (const off of [1, 3, 7, 21]) add(primary + off, topic, 'مراجعة')
  })
  const perDay = Math.max(15, Math.min(480, Number(minutesPerDay) || 60))
  const days = [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date)).map((d) => {
    const news = d.items.filter((it) => it.kind === 'جديد').length || 1
    d.items = d.items.map((it) => ({
      ...it,
      minutes: it.kind === 'مراجعة' ? 10 : Math.max(15, Math.round(perDay / news)),
    }))
    return d
  })
  return { days, totalDays: horizon, examDate: dateKey(exam) }
}

/** توليد Cloze: فراغات على كلمات محتوى طويلة مميزة في النص. */
export function clozeFromText(text, blankCount = 5) {
  const source = String(text || '')
  const stop = new Set(['التي', 'الذي', 'على', 'إلى', 'من', 'في', 'أن', 'إن', 'ما', 'هو', 'هي', 'هذا', 'هذه', 'كان', 'مع', 'عن', 'بعد', 'قبل', 'عند', 'لدى', 'بين', 'غير', 'أيضًا', 'the', 'and', 'for', 'with', 'that', 'this', 'from'])
  const words = [...new Set((source.match(/[\p{L}]{4,}/gu) || []).filter((w) => w.length >= 4 && !stop.has(w)))]
  const picked = words.sort((a, b) => b.length - a.length).slice(0, Math.max(1, blankCount))
  let out = source
  const answers = picked.map((word, i) => {
    const re = new RegExp(`(?<![\\p{L}])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}])`, 'gu')
    out = out.replace(re, `_____(${i + 1})`)
    return { blank: i + 1, word }
  })
  return { text: out, answers }
}

/** رادار نقاط الضعف من محاولات مسجلة [{topic, ok}]. */
export function weaknessRadar(attempts = []) {
  const map = new Map()
  for (const a of attempts || []) {
    const topic = String(a?.topic || 'عام').trim() || 'عام'
    const row = map.get(topic) || { topic, total: 0, correct: 0 }
    row.total += 1
    if (a?.ok) row.correct += 1
    map.set(topic, row)
  }
  return [...map.values()]
    .map((r) => ({ ...r, accuracy: r.total ? Math.round((r.correct / r.total) * 100) : 0 }))
    .sort((a, b) => a.accuracy - b.accuracy || b.total - a.total)
}

/** شارات إنجاز XP من إحصائيات النشاط المحلية. */
export function computeBadges(stats = {}) {
  const s = {
    reviews: Number(stats.reviews) || 0,
    quizzes: Number(stats.quizzes) || 0,
    perfectQuizzes: Number(stats.perfectQuizzes) || 0,
    pomo: Number(stats.pomo) || 0,
    plans: Number(stats.plans) || 0,
    streakBest: Number(stats.streakBest) || 0,
  }
  const defs = [
    { id: 'first-review', title: 'أول مراجعة', desc: 'راجع بطاقة واحدة متباعدة', target: s.reviews, goal: 1 },
    { id: 'review-50', title: 'مثابر المراجعة', desc: '50 مراجعة متباعدة', target: s.reviews, goal: 50 },
    { id: 'review-200', title: 'ذاكرة حديدية', desc: '200 مراجعة متباعدة', target: s.reviews, goal: 200 },
    { id: 'first-quiz', title: 'أول اختبار', desc: 'أنهِ اختبارًا تدريبيًا واحدًا', target: s.quizzes, goal: 1 },
    { id: 'quiz-10', title: 'بطل الاختبارات', desc: 'أنهِ 10 اختبارات', target: s.quizzes, goal: 10 },
    { id: 'perfect', title: 'علامة كاملة', desc: 'اختبار واحد بلا أي خطأ', target: s.perfectQuizzes, goal: 1 },
    { id: 'perfect-5', title: 'لا يخطئ', desc: '5 اختبارات كاملة العلامة', target: s.perfectQuizzes, goal: 5 },
    { id: 'pomo-5', title: 'تركيز عميق', desc: '5 جلسات تركيز مكتملة', target: s.pomo, goal: 5 },
    { id: 'planner', title: 'المخطط الذكي', desc: 'أنشئ خطة مذاكرة عكسية', target: s.plans, goal: 1 },
    { id: 'streak-7', title: 'سلسلة أسبوع', desc: '7 أيام متتالية من النشاط', target: s.streakBest, goal: 7 },
  ]
  return defs.map((d) => ({ ...d, unlocked: d.target >= d.goal }))
}

const gray = (i) => i ^ (i >> 1)

/** شبكة كارنوف: متغيرات صفوف أولًا ثم أعمدة بترتيب جراي كود. */
export function karnaughGrid(varCount = 3, minterms = []) {
  const n = Math.max(2, Math.min(4, Math.trunc(Number(varCount) || 3)))
  const rowBits = Math.ceil(n / 2)
  const colBits = n - rowBits
  const set = new Set((minterms || []).map((m) => Number(m)).filter((m) => Number.isInteger(m) && m >= 0 && m < 2 ** n))
  const rows = Array.from({ length: 2 ** rowBits }, (_, i) => ({ bits: gray(i).toString(2).padStart(rowBits, '0'), gray: gray(i) }))
  const cols = Array.from({ length: 2 ** colBits }, (_, i) => ({ bits: gray(i).toString(2).padStart(colBits, '0'), gray: gray(i) }))
  const cells = rows.map((r) => cols.map((c) => {
    const idx = (r.gray << colBits) | c.gray
    return set.has(idx) ? 1 : 0
  }))
  const varNames = ['A', 'B', 'C', 'D'].slice(0, n)
  return { n, rowVars: varNames.slice(0, rowBits), colVars: varNames.slice(rowBits), rows, cols, cells }
}

/** مقارنة إملاء كلمةً بكلمة (محاذاة بالترتيب). */
export function dictationDiff(target, typed) {
  const norm = (s) => String(s || '').replace(/[ً-ٟ]/g, '').replace(/[إأآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').trim().split(/\s+/).filter(Boolean)
  const a = norm(target)
  const b = norm(typed)
  const out = []
  const max = Math.max(a.length, b.length)
  for (let i = 0; i < max; i += 1) {
    if (i >= b.length) out.push({ word: a[i], status: 'missing' })
    else if (i >= a.length) out.push({ word: b[i], status: 'extra' })
    else out.push({ word: a[i], typed: b[i], status: a[i] === b[i] ? 'ok' : 'wrong' })
  }
  const correct = out.filter((x) => x.status === 'ok').length
  return { words: out, correct, total: a.length, percent: a.length ? Math.round((correct / a.length) * 100) : 0 }
}

const srtTime = (sec) => {
  const s = Math.max(0, Number(sec) || 0)
  const hh = String(Math.floor(s / 3600)).padStart(2, '0')
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0')
  const ss = String(Math.floor(s % 60)).padStart(2, '0')
  const ms = String(Math.round((s - Math.floor(s)) * 1000)).padStart(3, '0')
  return `${hh}:${mm}:${ss},${ms}`
}

/** بناء ملف ترجمة SRT من مشاهد [{narration, startSec, endSec}]. */
export function srtFromScenes(scenes = []) {
  return (scenes || []).map((sc, i) => {
    const start = Number(sc.startSec) || 0
    const end = Number(sc.endSec) > start ? Number(sc.endSec) : start + 4
    return `${i + 1}\n${srtTime(start)} --> ${srtTime(end)}\n${String(sc.narration || sc.prompt || '').trim()}\n`
  }).join('\n')
}

/** تقسيم نص درس إلى مشاهد (احتياطي حتمي عند غياب نموذج التخطيط). */
export function splitLessonToScenes(text, maxScenes = 8) {
  const sentences = String(text || '').split(/(?<=[.!?؟])\s+|\n+/).map((s) => s.trim()).filter((s) => s.length >= 12)
  const list = sentences.length ? sentences : [String(text || '').trim()].filter(Boolean)
  const n = Math.max(1, Math.min(20, Math.trunc(Number(maxScenes) || 8)))
  const per = Math.max(1, Math.ceil(list.length / n))
  const out = []
  for (let i = 0; i < list.length && out.length < n; i += per) {
    const chunk = list.slice(i, i + per).join(' ')
    out.push({ narration: chunk, prompt: chunk })
  }
  return out
}

/** تقدير زمن وحجم فيديو طويل من بروفايل LONG_PROFILES. */
export function estimateLongVideo(segCount, profile = {}) {
  const segs = Math.max(1, Math.trunc(Number(segCount) || 1))
  const minutes = Math.round(segs * (Number(profile.estMinPerSeg) || 1.2) * 10) / 10
  const frames = Number(profile.frames) || 49
  const pixels = (Number(profile.width) || 512) * (Number(profile.height) || 288)
  const sizeMb = Math.round(((segs * frames * pixels * 0.04) / 1048576) * 10) / 10
  return { minutes, sizeMb: Math.max(0.1, sizeMb) }
}

/** توليد كلمات متقاطعة: وضع الكلمات متقاطعة عند أحرف مشتركة حيث أمكن. */
export function generateCrossword(words = []) {
  const items = (words || []).map((w) => ({
    word: String(w?.word || '').trim().toUpperCase().replace(/[^A-Z\u0600-\u06FF]/g, ''),
    clue: String(w?.clue || ''),
  })).filter((w) => w.word.length >= 3)
  const grid = new Map()
  const placed = []
  const key = (x, y) => `${x},${y}`
  const canPlace = (word, x, y, dir) => {
    let crosses = 0
    for (let i = 0; i < word.length; i += 1) {
      const cx = dir === 'across' ? x + i : x
      const cy = dir === 'across' ? y : y + i
      const existing = grid.get(key(cx, cy))
      if (existing && existing !== word[i]) return -1
      if (existing) crosses += 1
      const beside = dir === 'across' ? grid.get(key(cx, cy - 1)) || grid.get(key(cx, cy + 1)) : grid.get(key(cx - 1, cy)) || grid.get(key(cx + 1, cy))
      if (beside && !existing) return -1
    }
    return crosses
  }
  const put = (word, x, y, dir, clue) => {
    for (let i = 0; i < word.length; i += 1) {
      grid.set(key(dir === 'across' ? x + i : x, dir === 'across' ? y : y + i), word[i])
    }
    placed.push({ word, clue, x, y, dir })
  }
  const sorted = [...items].sort((a, b) => b.word.length - a.word.length)
  sorted.forEach((item, idx) => {
    if (idx === 0) { put(item.word, 0, 0, 'across', item.clue); return }
    let best = null
    for (const p of placed) {
      for (let wi = 0; wi < item.word.length; wi += 1) {
        for (let pi = 0; pi < p.word.length; pi += 1) {
          if (item.word[wi] !== p.word[pi]) continue
          const dir = p.dir === 'across' ? 'down' : 'across'
          const x = dir === 'across' ? p.x : p.x + pi - wi
          const y = dir === 'across' ? p.y + pi - wi : p.y
          const crosses = canPlace(item.word, x, y, dir)
          if (crosses > 0 && (!best || crosses > best.crosses)) best = { x, y, dir, crosses }
        }
      }
    }
    if (best) put(item.word, best.x, best.y, best.dir, item.clue)
    else placed.push({ word: item.word, clue: item.clue, x: 0, y: 0, dir: 'across', unplaced: true })
  })
  const cells = [...grid.entries()].map(([k, ch]) => {
    const [x, y] = k.split(',').map(Number)
    return { x, y, ch }
  })
  return { cells, placed }
}

export function formatArDuration(totalSeconds) {
  const s = Math.max(0, Math.floor(Number(totalSeconds) || 0))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  return [h ? `${h} ساعة` : '', m ? `${m} دقيقة` : '', !h && !m ? `${sec} ثانية` : sec ? `${sec} ثانية` : ''].filter(Boolean).join(' و') || '0 ثانية'
}
