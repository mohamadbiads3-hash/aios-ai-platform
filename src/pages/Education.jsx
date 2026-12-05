import { useEffect, useMemo, useRef, useState } from 'react'
import Icon from '../components/Icon'
import Markdown from '../components/Markdown'
import { useApp } from '../hooks/useAppState'
import { ollamaChat, cloudChat, keyedCloudChat } from '../engine'
import { saveTextFile } from '../fileExport'

const STORAGE_KEY = 'aios_education_sets_v1'
const LETTERS = ['أ', 'ب', 'ج', 'د', 'هـ']

const QUESTION_TYPES = [
  { id: 'mcq', label: 'اختيارات متعددة' },
  { id: 'tf', label: 'صح وخطأ' },
  { id: 'mixed', label: 'مختلط (متعدد + صح/خطأ)' },
  { id: 'cloze', label: 'إكمال فراغات' },
  { id: 'open', label: 'أسئلة مفتوحة (مقالية)' },
]
const DIFFICULTIES = ['سهل', 'متوسط', 'صعب', 'متدرج']
const COUNTS = [5, 10, 15, 20, 30, 50, 75, 100]

function uid() {
  try { return crypto.randomUUID() } catch { return `edu_${Date.now()}_${Math.random().toString(16).slice(2, 8)}` }
}
function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}
function fileName(title, ext) {
  const clean = String(title || 'تعليم').replace(/[\\/:*?"<>|]/g, '-').trim().slice(0, 60) || 'تعليم'
  return `${clean}.${ext}`
}
function loadSets() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]')
    return Array.isArray(parsed) ? parsed : []
  } catch { return [] }
}
function parseJsonObject(text) {
  if (!text) return null
  const s = String(text).indexOf('{')
  const e = String(text).lastIndexOf('}')
  if (s < 0 || e <= s) return null
  try { return JSON.parse(String(text).slice(s, e + 1)) } catch { return null }
}
function normalizeQuestions(data, fallbackType) {
  const list = Array.isArray(data?.questions) ? data.questions : []
  return list.map((raw, i) => {
    let type = ['mcq', 'tf', 'open', 'cloze'].includes(raw?.type) ? raw.type : (fallbackType === 'mixed' ? 'mcq' : fallbackType)
    const question = String(raw?.question || raw?.text || '').trim()
    if (!question) return null
    let options = Array.isArray(raw?.options) ? raw.options.map((o) => String(o)) : []
    let answerIndex = Number.isInteger(raw?.answerIndex) ? raw.answerIndex : -1
    if (answerIndex < 0 && typeof raw?.answer === 'string') {
      const t = raw.answer.trim()
      if (type === 'tf') answerIndex = /خطأ|غلط|false/i.test(t) ? 1 : 0
      else { const ix = options.findIndex((o) => o.trim() === t); if (ix >= 0) answerIndex = ix }
    }
    if (type === 'tf') options = ['صح', 'خطأ']
    if ((type === 'mcq' || type === 'cloze') && options.length < 2) return null
    if (type !== 'open' && answerIndex < 0) answerIndex = 0
    return {
      id: `q${i}`,
      type,
      question,
      options: type === 'open' ? [] : options.slice(0, 5),
      answerIndex,
      answer: String(raw?.answer || options[answerIndex] || ''),
      explanation: String(raw?.explanation || ''),
    }
  }).filter(Boolean)
}

/* ── مولّد أسئلة رياضيات/هندسة برمجي دقيق (حتى 100 سؤال مختلف) ── */
function fmtNum(n) {
  if (!Number.isFinite(n)) return '—'
  return String(Math.round(Number(n) * 100) / 100)
}
function shuffleArr(a) {
  const x = [...a]
  for (let i = x.length - 1; i > 0; i -= 1) { const j = Math.floor(Math.random() * (i + 1)); [x[i], x[j]] = [x[j], x[i]] }
  return x
}
function pickArr(a) { return a[Math.floor(Math.random() * a.length)] }
function ri(min, max) { return Math.floor(Math.random() * (max - min + 1)) + min }
function wrongValue(v) {
  const cands = [v + 1, v - 1, v + 2, v - 2, Math.round(v * 1.1), Math.round(v * 0.9), Math.round(v * 1.25), Math.round(v * 0.75), v + 10, v - 10].filter((x) => x !== v && x >= 0)
  return cands.length ? pickArr(cands) : v + 1
}
function numericOptions(correct) {
  const set = new Set([correct])
  const cand = shuffleArr([correct + 1, correct - 1, correct + 2, correct - 2, Math.round(correct * 1.1), Math.round(correct * 0.9), Math.round(correct * 1.25), Math.round(correct * 0.75), correct + 10, correct - 10])
  for (const c of cand) { if (c >= 0 && !set.has(c)) set.add(c); if (set.size >= 4) break }
  let g = 3
  while (set.size < 4) { set.add(correct + g); g += 3 }
  return shuffleArr([...set])
}

function finalizeMath(t, pref) {
  const unit = t.unit || ''
  if (t.rawOptions) {
    if (pref === 'tf') {
      const wrongs = t.rawOptions.filter((x) => x !== t.correctText)
      const stated = Math.random() < 0.5 ? t.correctText : pickArr(wrongs)
      return { type: 'tf', question: t.statement ? t.statement(stated) : `${t.question} الإجابة: ${stated}`, options: ['صح', 'خطأ'], answerIndex: stated === t.correctText ? 0 : 1, explanation: `${t.explanation} الصواب: ${t.correctText}.`, shape: t.shape || null }
    }
    if (pref === 'open') return { type: 'open', question: t.question, options: [], answer: t.correctText, explanation: t.explanation, shape: t.shape || null }
    const opts = shuffleArr(t.rawOptions)
    return { type: 'mcq', question: t.question, options: opts, answerIndex: opts.indexOf(t.correctText), explanation: t.explanation, shape: t.shape || null }
  }
  if (pref === 'tf') {
    const stated = Math.random() < 0.5 ? t.correct : wrongValue(t.correct)
    const question = t.statement ? t.statement(stated) : `${t.question.replace(/؟\s*$/, '')} — الناتج ${fmtNum(stated)}${unit ? ` ${unit}` : ''} (صح أم خطأ؟)`
    return { type: 'tf', question, options: ['صح', 'خطأ'], answerIndex: stated === t.correct ? 0 : 1, explanation: `${t.explanation} الصواب: ${fmtNum(t.correct)}${unit ? ` ${unit}` : ''}.`, shape: t.shape || null }
  }
  if (pref === 'open') {
    return { type: 'open', question: t.question, options: [], answer: `${fmtNum(t.correct)}${unit ? ` ${unit}` : ''}`, explanation: t.explanation, shape: t.shape || null }
  }
  const opts = numericOptions(t.correct)
  return { type: 'mcq', question: t.question, options: opts.map((v) => `${fmtNum(v)}${unit ? ` ${unit}` : ''}`), answerIndex: opts.indexOf(t.correct), explanation: t.explanation, shape: t.shape || null }
}

const MATH_TEMPLATES = [
  { tags: ['tri', 'geometry'], make: (d) => {
    const base = pickArr([[3, 4, 5], [5, 12, 13], [6, 8, 10], [8, 15, 17], [7, 24, 25], [9, 12, 15], [12, 16, 20]])
    const k = d === 'سهل' ? 1 : ri(1, d === 'صعب' ? 5 : 3)
    const sides = shuffleArr(base.map((x) => x * k))
    const correct = sides[0] + sides[1] + sides[2]
    const list = sides.join('، ')
    return { question: `ما محيط مثلث أطوال أضلاعه ${list} سم؟`, statement: (v) => `محيط مثلث أطوال أضلاعه ${list} سم يساوي ${fmtNum(v)} سم.`, correct, unit: 'سم', explanation: `المحيط = مجموع أطوال الأضلاع = ${sides.join(' + ')} = ${correct} سم.`, shape: { kind: 'triangle', sides } }
  } },
  { tags: ['tri', 'geometry'], make: (d) => {
    const [a0, b0, h0] = pickArr([[3, 4, 5], [6, 8, 10], [5, 12, 13], [8, 15, 17], [9, 12, 15], [7, 24, 25]])
    const k = d === 'سهل' ? 1 : ri(1, d === 'صعب' ? 4 : 2)
    const a = a0 * k; const b = b0 * k; const h = h0 * k
    const correct = (a * b) / 2
    return { question: `ما مساحة مثلث قائم الزاوية طولا قائمتيه ${a} سم و${b} سم؟`, statement: (v) => `مساحة مثلث قائم الزاوية طولا قائمتيه ${a} و${b} سم تساوي ${fmtNum(v)} سم².`, correct, unit: 'سم²', explanation: `المساحة = (القائمة × القائمة الأخرى) ÷ 2 = (${a} × ${b}) ÷ 2 = ${fmtNum(correct)} سم².`, shape: { kind: 'triangle', sides: [a, h, b] } }
  } },
  { tags: ['tri', 'geometry'], make: (d) => {
    const [a0, b0, c0, area0] = pickArr([[3, 4, 5, 6], [5, 5, 6, 12], [5, 5, 8, 12], [6, 8, 10, 24], [13, 14, 15, 84], [9, 10, 17, 36], [7, 15, 20, 42], [10, 13, 13, 60], [11, 13, 20, 66]])
    const k = d === 'سهل' ? 1 : ri(1, d === 'صعب' ? 3 : 2)
    const sides = shuffleArr([a0 * k, b0 * k, c0 * k])
    const per = sides[0] + sides[1] + sides[2]
    const area = area0 * k * k
    const list = sides.join('، ')
    if (Math.random() < 0.55) {
      return { question: `ما مساحة مثلث أطوال أضلاعه ${list} سم؟`, statement: (v) => `مساحة مثلث أطوال أضلاعه ${list} سم تساوي ${fmtNum(v)} سم².`, correct: area, unit: 'سم²', explanation: `بقانون هيرون: نصف المحيط = ${fmtNum(per / 2)}، والمساحة = √(نصف المحيط × (نصف المحيط − كل ضلع)) = ${area} سم².`, shape: { kind: 'triangle', sides } }
    }
    return { question: `ما محيط مثلث أطوال أضلاعه ${list} سم؟`, statement: (v) => `محيط مثلث أطوال أضلاعه ${list} سم يساوي ${fmtNum(v)} سم.`, correct: per, unit: 'سم', explanation: `المحيط = ${sides.join(' + ')} = ${per} سم.`, shape: { kind: 'triangle', sides } }
  } },
  { tags: ['tri', 'geometry'], make: (d) => {
    const s = d === 'سهل' ? ri(3, 12) : d === 'صعب' ? ri(15, 60) : ri(6, 30)
    const askArea = Math.random() < 0.5
    const correct = askArea ? Math.round(((Math.sqrt(3) / 4) * s * s) * 100) / 100 : 3 * s
    return {
      question: askArea ? `ما مساحة مثلث متساوي الأضلاع طول ضلعه ${s} سم؟` : `ما محيط مثلث متساوي الأضلاع طول ضلعه ${s} سم؟`,
      statement: (v) => `${askArea ? 'مساحة' : 'محيط'} مثلث متساوي الأضلاع طول ضلعه ${s} سم يساوي ${fmtNum(v)} ${askArea ? 'سم²' : 'سم'}.`,
      correct, unit: askArea ? 'سم²' : 'سم',
      explanation: askArea ? `المساحة = (√3 ÷ 4) × ${s}² = ${fmtNum(correct)} سم².` : `المحيط = 3 × ${s} = ${correct} سم.`,
      shape: { kind: 'triangle', sides: [s, s, s] },
    }
  } },
  { tags: ['tri', 'geometry'], make: (d) => {
    const [a0, b0, h0] = pickArr([[5, 6, 4], [5, 8, 3], [13, 10, 12], [10, 12, 8], [15, 18, 12], [13, 24, 5]])
    const k = d === 'سهل' ? 1 : ri(1, d === 'صعب' ? 4 : 2)
    const a = a0 * k; const b = b0 * k; const h = h0 * k
    const askArea = Math.random() < 0.55
    const correct = askArea ? (b * h) / 2 : 2 * a + b
    return {
      question: askArea ? `مثلث متساوي الساقين ساقاه ${a} سم وقاعدته ${b} سم وارتفاعه ${h} سم. ما مساحته؟` : `ما محيط مثلث متساوي الساقين ساقاه ${a} سم وقاعدته ${b} سم؟`,
      statement: (v) => `${askArea ? 'مساحة' : 'محيط'} مثلث متساوي الساقين ساقاه ${a} سم وقاعدته ${b} سم يساوي ${fmtNum(v)} ${askArea ? 'سم²' : 'سم'}.`,
      correct, unit: askArea ? 'سم²' : 'سم',
      explanation: askArea ? `المساحة = (القاعدة × الارتفاع) ÷ 2 = (${b} × ${h}) ÷ 2 = ${fmtNum(correct)} سم².` : `المحيط = ${a} + ${a} + ${b} = ${correct} سم.`,
      shape: { kind: 'triangle', sides: [a, b, a] },
    }
  } },
  { tags: ['rect', 'geometry'], make: (d) => {
    const l = ri(d === 'سهل' ? 4 : 8, d === 'صعب' ? 80 : 30)
    const w = ri(3, Math.max(4, l - 1))
    const askArea = Math.random() < 0.5
    const correct = askArea ? l * w : 2 * (l + w)
    return {
      question: `ما ${askArea ? 'مساحة' : 'محيط'} مستطيل طوله ${l} سم وعرضه ${w} سم؟`,
      statement: (v) => `${askArea ? 'مساحة' : 'محيط'} مستطيل طوله ${l} سم وعرضه ${w} سم يساوي ${fmtNum(v)} ${askArea ? 'سم²' : 'سم'}.`,
      correct, unit: askArea ? 'سم²' : 'سم',
      explanation: askArea ? `المساحة = الطول × العرض = ${l} × ${w} = ${correct} سم².` : `المحيط = 2 × (الطول + العرض) = 2 × (${l} + ${w}) = ${correct} سم.`,
      shape: { kind: 'rectangle', length: l, width: w },
    }
  } },
  { tags: ['rect', 'geometry'], make: (d) => {
    const s = ri(d === 'سهل' ? 3 : 6, d === 'صعب' ? 40 : 20)
    const askArea = Math.random() < 0.5
    const correct = askArea ? s * s : 4 * s
    return {
      question: `ما ${askArea ? 'مساحة' : 'محيط'} مربع طول ضلعه ${s} سم؟`,
      statement: (v) => `${askArea ? 'مساحة' : 'محيط'} مربع طول ضلعه ${s} سم يساوي ${fmtNum(v)} ${askArea ? 'سم²' : 'سم'}.`,
      correct, unit: askArea ? 'سم²' : 'سم',
      explanation: askArea ? `المساحة = الضلع × الضلع = ${s} × ${s} = ${correct} سم².` : `المحيط = 4 × ${s} = ${correct} سم.`,
      shape: { kind: 'square', side: s },
    }
  } },
  { tags: ['circle', 'geometry'], make: (d) => {
    const r = ri(2, d === 'سهل' ? 10 : d === 'صعب' ? 30 : 20)
    const askArea = Math.random() < 0.5
    const correct = Math.round((askArea ? 3.14 * r * r : 2 * 3.14 * r) * 100) / 100
    return {
      question: `ما ${askArea ? 'مساحة' : 'محيط'} دائرة نصف قطرها ${r} سم؟ (استعمل π = 3.14)`,
      statement: (v) => `${askArea ? 'مساحة' : 'محيط'} دائرة نصف قطرها ${r} سم يساوي ${fmtNum(v)} ${askArea ? 'سم²' : 'سم'} (π = 3.14).`,
      correct, unit: askArea ? 'سم²' : 'سم',
      explanation: askArea ? `المساحة = π × نق² = 3.14 × ${r}² = ${fmtNum(correct)} سم².` : `المحيط = 2 × π × نق = 2 × 3.14 × ${r} = ${fmtNum(correct)} سم.`,
      shape: { kind: 'circle', radius: r },
    }
  } },
  { tags: ['tri', 'geometry'], make: () => {
    const a = ri(20, 110)
    const b = ri(20, Math.max(25, 170 - a))
    const correct = 180 - a - b
    return {
      question: `في مثلث، قياس زاويتين هو ${a}° و${b}°. ما قياس الزاوية الثالثة؟`,
      statement: (v) => `إذا كانت زاويتان في مثلث قياسهما ${a}° و${b}°، فالزاوية الثالثة تساوي ${fmtNum(v)}°.`,
      correct, unit: '°',
      explanation: `مجموع زوايا المثلث = 180°، إذن الثالثة = 180 − ${a} − ${b} = ${correct}°.`,
      shape: { kind: 'triangle', sides: [5, 5, 6], labelMode: 'points' },
    }
  } },
  { tags: ['arith'], make: (d) => {
    const lvl = d === 'سهل' ? 0 : d === 'صعب' ? 2 : 1
    const op = pickArr(lvl === 0 ? ['+', '-'] : lvl === 2 ? ['×', '÷', '+', '-'] : ['+', '-', '×', '÷'])
    let a; let b; let correct
    if (op === '+') { a = ri(7, lvl === 2 ? 500 : lvl === 1 ? 200 : 99); b = ri(3, lvl === 2 ? 400 : lvl === 1 ? 150 : 80); correct = a + b }
    else if (op === '-') { a = ri(20, lvl === 2 ? 900 : lvl === 1 ? 300 : 120); b = ri(3, a - 1); correct = a - b }
    else if (op === '×') { a = ri(lvl === 0 ? 2 : lvl === 1 ? 3 : 11, lvl === 0 ? 9 : lvl === 1 ? 12 : 29); b = ri(2, lvl === 0 ? 9 : lvl === 1 ? 9 : 15); correct = a * b }
    else { b = ri(2, lvl === 0 ? 9 : 12); correct = ri(2, lvl === 0 ? 9 : 15); a = b * correct }
    const expr = `${a} ${op} ${b}`
    return { question: `احسب: ${expr} = ؟`, statement: (v) => `ناتج ${expr} يساوي ${fmtNum(v)}.`, correct, unit: '', explanation: `${expr} = ${correct}.` }
  } },
  { tags: ['fraction'], make: (d) => {
    const den = pickArr([2, 3, 4, 5, 6, 8, 10])
    const num = ri(1, den - 1)
    const mult = ri(2, d === 'صعب' ? 30 : 12)
    const total = den * mult
    const correct = num * mult
    return { question: `ما قيمة ${num}/${den} من ${total}؟`, statement: (v) => `قيمة ${num}/${den} من ${total} تساوي ${fmtNum(v)}.`, correct, unit: '', explanation: `${total} ÷ ${den} = ${mult}، ثم ${mult} × ${num} = ${correct}.` }
  } },
  { tags: ['fraction'], make: (d) => {
    const [b, c] = pickArr([[1, 2], [1, 3], [2, 3], [1, 4], [3, 4], [1, 5], [2, 5], [3, 5], [1, 6], [5, 6], [1, 8], [3, 8], [1, 10], [3, 10], [4, 5], [5, 8]])
    const k = ri(2, d === 'صعب' ? 9 : 5)
    const num = b * k; const den = c * k
    const correctText = `${b}/${c}`
    const rawOptions = [...new Set([correctText, `${b + 1}/${c}`, `${b}/${c + 1}`, `${b + 2}/${c}`, `${b}/${c + 2}`])].filter((x) => x !== correctText).slice(0, 3)
    return { question: `بسّط الكسر ${num}/${den} إلى أبسط صورة:`, statement: (v) => `أبسط صورة للكسر ${num}/${den} هي ${v}.`, correct: 0, correctText, rawOptions: [correctText, ...rawOptions], unit: '', explanation: `نقسم البسط والمقام على ${k}: ${num}÷${k}=${b} و${den}÷${k}=${c}، فالناتج ${correctText}.` }
  } },
  { tags: ['percent'], make: () => {
    const [p, n] = pickArr([[10, 200], [15, 80], [20, 150], [25, 200], [30, 300], [40, 250], [50, 120], [60, 200], [75, 80], [5, 300], [35, 200], [45, 200], [80, 150], [90, 200]])
    const correct = (p * n) / 100
    return { question: `ما قيمة ${p}% من ${n}؟`, statement: (v) => `قيمة ${p}% من ${n} تساوي ${fmtNum(v)}.`, correct, unit: '', explanation: `${n} × ${p} ÷ 100 = ${correct}.` }
  } },
  { tags: ['algebra'], make: (d) => {
    const x = ri(2, d === 'صعب' ? 30 : d === 'سهل' ? 12 : 20)
    const a = ri(2, 12); const b = ri(1, 20); const c = a * x + b
    return { question: `أوجد قيمة س التي تحقق: ${a}س + ${b} = ${c}`, statement: (v) => `حل المعادلة ${a}س + ${b} = ${c} هو س = ${fmtNum(v)}.`, correct: x, unit: '', explanation: `س = (${c} − ${b}) ÷ ${a} = ${x}.` }
  } },
  { tags: ['power'], make: (d) => {
    if (Math.random() < 0.5) {
      const base = ri(2, d === 'سهل' ? 6 : 9)
      const exp = ri(2, d === 'سهل' ? 3 : 4)
      const correct = base ** exp
      return { question: `ما قيمة ${base} أس ${exp}؟`, statement: (v) => `قيمة ${base} أس ${exp} تساوي ${fmtNum(v)}.`, correct, unit: '', explanation: `${base} أس ${exp} = ${Array(exp).fill(base).join(' × ')} = ${correct}.` }
    }
    const n = ri(3, d === 'سهل' ? 12 : 20)
    return { question: `ما الجذر التربيعي لـ${n * n}؟`, statement: (v) => `الجذر التربيعي لـ${n * n} يساوي ${fmtNum(v)}.`, correct: n, unit: '', explanation: `${n} × ${n} = ${n * n}، إذن الجذر التربيعي = ${n}.` }
  } },
]

function generateMathQuestions(count, difficulty, pref, topicText) {
  const t = String(topicText || '')
  let pool = MATH_TEMPLATES
  if (/مثلث/.test(t)) pool = MATH_TEMPLATES.filter((x) => x.tags.includes('tri'))
  else if (/مستطيل|مربع/.test(t)) pool = MATH_TEMPLATES.filter((x) => x.tags.includes('rect'))
  else if (/دائر|محيط|مساح|هندس/.test(t)) pool = MATH_TEMPLATES.filter((x) => x.tags.includes('geometry'))
  if (!pool.length) pool = MATH_TEMPLATES
  const seen = new Set()
  const out = []
  let attempts = 0
  while (out.length < count && attempts < count * 40 + 40) {
    attempts += 1
    let raw = null
    try { raw = pickArr(pool).make(difficulty) } catch { raw = null }
    if (!raw) continue
    const effectivePref = pref === 'cloze' ? 'mcq' : pref === 'mixed' ? (Math.random() < 0.75 ? 'mcq' : 'tf') : pref
    const q = finalizeMath(raw, effectivePref)
    if (seen.has(q.question)) continue
    seen.add(q.question)
    out.push({ id: `mq${out.length}`, ...q })
  }
  return out
}

function isMathTopic(text) {
  return /رياضيات|هندس|مثلث|مربع|مستطيل|دائر|محيط|مساح|كسور|نسبة مئوية|معادل|جذر|زوايا|حساب|جمع|طرح|ضرب|قسمه|قسمة/.test(String(text || ''))
}

function triangleLayout(sides) {
  const [ab, bc, ca] = sides
  const x = (ab * ab + ca * ca - bc * bc) / (2 * ab)
  const y = Math.sqrt(Math.max(0, ca * ca - x * x))
  const raw = [[0, 0], [ab, 0], [x, y]]
  const maxX = Math.max(...raw.map((p) => p[0]), 0.001)
  const maxY = Math.max(...raw.map((p) => p[1]), 0.001)
  const scale = Math.min(220 / maxX, 128 / maxY)
  return raw.map(([px, py]) => [36 + px * scale, 166 - py * scale])
}
function rectLayout(shape) {
  const l = shape.length || shape.side || 4
  const w = shape.width || shape.side || 3
  const scale = Math.min(220 / l, 126 / w)
  const width = l * scale
  const height = w * scale
  return { x: (300 - width) / 2, y: (190 - height) / 2, width, height, l, w }
}
function circleLayout(shape) {
  const r = shape.radius || 5
  const R = Math.min(70, Math.max(26, r * 7))
  return { cx: 150, cy: 95, R, r }
}

function ShapeFigure({ shape, theme = 'dark' }) {
  if (!shape) return null
  const sideFill = theme === 'print' ? '#065f46' : '#a7f3d0'
  const pointFill = theme === 'print' ? '#111827' : '#f1f5f9'
  if (shape.kind === 'triangle') {
    const pts = triangleLayout(shape.sides || [3, 4, 5])
    const letters = ['أ', 'ب', 'ج']
    const mids = [
      [(pts[0][0] + pts[1][0]) / 2, pts[0][1] + 18],
      [(pts[1][0] + pts[2][0]) / 2 + 18, (pts[1][1] + pts[2][1]) / 2],
      [(pts[0][0] + pts[2][0]) / 2 - 18, (pts[0][1] + pts[2][1]) / 2],
    ]
    return (
      <svg viewBox="0 0 300 190" className="mx-auto h-auto w-full max-w-[320px]" role="img" aria-label="شكل مثلث" direction="ltr">
        <polygon points={pts.map((p) => p.join(',')).join(' ')} fill="rgba(52,211,153,0.12)" stroke="#34d399" strokeWidth="2.5" />
        {shape.labelMode !== 'points' && (shape.sides || []).map((s, i) => (
          <text key={i} x={mids[i][0]} y={mids[i][1]} textAnchor="middle" fill={sideFill} fontSize="13" fontWeight="700">{s} سم</text>
        ))}
        {pts.map((p, i) => (
          <text key={i} x={p[0] + [-8, 8, 0][i]} y={p[1] + [16, 16, -8][i]} textAnchor="middle" fill={pointFill} fontSize="14" fontWeight="800">{letters[i]}</text>
        ))}
      </svg>
    )
  }
  if (shape.kind === 'rectangle' || shape.kind === 'square') {
    const r = rectLayout(shape)
    return (
      <svg viewBox="0 0 300 190" className="mx-auto h-auto w-full max-w-[320px]" role="img" aria-label="شكل رباعي" direction="ltr">
        <rect x={r.x} y={r.y} width={r.width} height={r.height} fill="rgba(52,211,153,0.12)" stroke="#34d399" strokeWidth="2.5" />
        <text x={r.x + r.width / 2} y={r.y - 8} textAnchor="middle" fill={sideFill} fontSize="13" fontWeight="700">{r.l} سم</text>
        <text x={r.x - 8} y={r.y + r.height / 2} textAnchor="middle" fill={sideFill} fontSize="13" fontWeight="700" transform={`rotate(-90 ${r.x - 8} ${r.y + r.height / 2})`}>{r.w} سم</text>
      </svg>
    )
  }
  if (shape.kind === 'circle') {
    const c = circleLayout(shape)
    return (
      <svg viewBox="0 0 300 190" className="mx-auto h-auto w-full max-w-[320px]" role="img" aria-label="شكل دائرة" direction="ltr">
        <circle cx={c.cx} cy={c.cy} r={c.R} fill="rgba(52,211,153,0.12)" stroke="#34d399" strokeWidth="2.5" />
        <line x1={c.cx} y1={c.cy} x2={c.cx + c.R} y2={c.cy} stroke="#34d399" strokeWidth="2" />
        <circle cx={c.cx} cy={c.cy} r="3" fill={pointFill} />
        <text x={c.cx + c.R / 2} y={c.cy - 8} textAnchor="middle" fill={sideFill} fontSize="13" fontWeight="700">نق = {c.r} سم</text>
      </svg>
    )
  }
  return null
}

function shapeSvgString(shape) {
  if (!shape) return ''
  if (shape.kind === 'triangle') {
    const pts = triangleLayout(shape.sides || [3, 4, 5])
    const letters = ['أ', 'ب', 'ج']
    const mids = [
      [(pts[0][0] + pts[1][0]) / 2, pts[0][1] + 18],
      [(pts[1][0] + pts[2][0]) / 2 + 18, (pts[1][1] + pts[2][1]) / 2],
      [(pts[0][0] + pts[2][0]) / 2 - 18, (pts[0][1] + pts[2][1]) / 2],
    ]
    const sideLabels = shape.labelMode === 'points' ? '' : (shape.sides || []).map((s, i) => `<text x="${mids[i][0]}" y="${mids[i][1]}" text-anchor="middle" fill="#065f46" font-size="13" font-weight="bold">${s} سم</text>`).join('')
    const pointLabels = pts.map((p, i) => `<text x="${p[0] + [-8, 8, 0][i]}" y="${p[1] + [16, 16, -8][i]}" text-anchor="middle" fill="#111827" font-size="14" font-weight="bold">${letters[i]}</text>`).join('')
    return `<svg class="shape" viewBox="0 0 300 190" direction="ltr"><polygon points="${pts.map((p) => p.join(',')).join(' ')}" fill="rgba(5,150,105,0.10)" stroke="#059669" stroke-width="2.5"/>${sideLabels}${pointLabels}</svg>`
  }
  if (shape.kind === 'rectangle' || shape.kind === 'square') {
    const r = rectLayout(shape)
    return `<svg class="shape" viewBox="0 0 300 190" direction="ltr"><rect x="${r.x}" y="${r.y}" width="${r.width}" height="${r.height}" fill="rgba(5,150,105,0.10)" stroke="#059669" stroke-width="2.5"/><text x="${r.x + r.width / 2}" y="${r.y - 8}" text-anchor="middle" fill="#065f46" font-size="13" font-weight="bold">${r.l} سم</text><text x="${r.x - 8}" y="${r.y + r.height / 2}" text-anchor="middle" fill="#065f46" font-size="13" font-weight="bold" transform="rotate(-90 ${r.x - 8} ${r.y + r.height / 2})">${r.w} سم</text></svg>`
  }
  if (shape.kind === 'circle') {
    const c = circleLayout(shape)
    return `<svg class="shape" viewBox="0 0 300 190" direction="ltr"><circle cx="${c.cx}" cy="${c.cy}" r="${c.R}" fill="rgba(5,150,105,0.10)" stroke="#059669" stroke-width="2.5"/><line x1="${c.cx}" y1="${c.cy}" x2="${c.cx + c.R}" y2="${c.cy}" stroke="#059669" stroke-width="2"/><text x="${c.cx + c.R / 2}" y="${c.cy - 8}" text-anchor="middle" fill="#065f46" font-size="13" font-weight="bold">نق = ${c.r} سم</text></svg>`
  }
  return ''
}

function buildExamHtml(title, questions) {
  const qHtml = questions.map((q, i) => {
    let body = ''
    if (q.type === 'open') {
      body = '<div class="lines"><div></div><div></div><div></div></div>'
    } else {
      body = `<div class="opts">${q.options.map((o, oi) => `<div><span class="box"></span> ${esc(LETTERS[oi] || oi + 1)}- ${esc(o)}</div>`).join('')}</div>`
    }
    return `<section class="q"><h3>س${i + 1}: ${esc(q.question)}</h3>${q.shape ? shapeSvgString(q.shape) : ''}${body}</section>`
  }).join('')
  const keyHtml = questions.map((q, i) => {
    const correct = q.type === 'open' ? q.answer : `${LETTERS[q.answerIndex] || ''}- ${q.options[q.answerIndex] || q.answer}`
    return `<tr><td>${i + 1}</td><td>${esc(correct)}</td><td>${esc(q.explanation)}</td></tr>`
  }).join('')
  return `<!doctype html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>${esc(title)} — امتحان جاهز للطباعة</title>
<style>
@page { margin: 14mm; }
body { font-family: Tahoma, Arial, sans-serif; color:#111; margin:0; }
header { border:2px solid #111; padding:14px; text-align:center; margin-bottom:16px; }
header h1 { margin:0 0 8px; font-size:22px; }
.fields { display:flex; gap:18px; justify-content:space-between; font-size:13px; flex-wrap:wrap; }
.field { border-bottom:1px solid #111; min-width:130px; display:inline-block; }
.q { margin:0 0 18px; page-break-inside:avoid; }
.q h3 { font-size:15px; margin:0 0 8px; }
.shape { width:260px; max-width:80%; display:block; margin:6px auto 10px; }
.opts { display:grid; grid-template-columns:1fr 1fr; gap:6px 22px; font-size:14px; }
.box { display:inline-block; width:12px; height:12px; border:1.5px solid #111; vertical-align:-2px; }
.lines div { border-bottom:1px solid #999; height:30px; }
table { border-collapse:collapse; width:100%; font-size:13px; }
th,td { border:1px solid #333; padding:6px 8px; text-align:right; vertical-align:top; }
.keypage { page-break-before:always; }
.small { color:#444; font-size:12px; }
</style></head><body>
<header><h1>${esc(title)}</h1><div class="fields">
<span>المادة/الموضوع: <span class="field">&nbsp;</span></span>
<span>اسم الطالب: <span class="field">&nbsp;</span></span>
<span>الصف: <span class="field">&nbsp;</span></span>
<span>التاريخ: <span class="field">&nbsp;</span></span>
<span>الدرجة: <span class="field">&nbsp;</span></span>
</div><p class="small">عدد الأسئلة: ${questions.length} — أجب عن كل سؤال في المكان المخصص له.</p></header>
${qHtml}
<div class="keypage"><h2>مفتاح الإجابة (لا يُطبع مع ورقة الامتحان للطلاب)</h2>
<table><thead><tr><th>السؤال</th><th>الإجابة الصحيحة</th><th>التعليل</th></tr></thead><tbody>${keyHtml}</tbody></table></div>
</body></html>`
}

function buildSlidesHtml(title, slides) {
  const slidesHtml = slides.map((s, i) => `
<section class="slide" data-slide>
  <div class="num">${i + 1} / ${slides.length}</div>
  <h1>${esc(s.title)}</h1>
  <ul>${(s.bullets || []).map((b) => `<li>${esc(b)}</li>`).join('')}</ul>
</section>`).join('')
  return `<!doctype html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} — شرائح</title>
<style>
* { box-sizing: border-box; }
body { margin:0; font-family: Tahoma, Arial, sans-serif; background:#070a12; color:#f1f5f9; }
.deck { height:100vh; height:100dvh; overflow-y:auto; scroll-snap-type:y mandatory; }
.slide { min-height:100vh; min-height:100dvh; scroll-snap-align:start; display:flex; flex-direction:column; justify-content:center; padding:6vh 8vw; background:radial-gradient(ellipse 700px 400px at 50% 0%, rgba(52,211,153,.18), transparent 70%), #0b0f16; border-bottom:1px solid rgba(255,255,255,.08); }
.slide h1 { font-size:clamp(26px,5vw,52px); margin:0 0 22px; line-height:1.25; }
.slide ul { font-size:clamp(16px,2.4vw,24px); line-height:1.9; margin:0; padding-right:22px; }
.num { color:#34d399; font-size:13px; font-weight:bold; margin-bottom:14px; }
.controls { position:fixed; bottom:14px; left:14px; display:flex; gap:8px; z-index:5; }
.controls button { background:#10b981; color:#052e22; border:0; border-radius:10px; padding:8px 14px; font-weight:bold; cursor:pointer; font-family:inherit; }
.hint { position:fixed; bottom:14px; right:14px; color:#94a3b8; font-size:12px; z-index:5; }
@media print { .controls,.hint { display:none; } .slide { page-break-after:always; min-height:auto; } .deck { overflow:visible; height:auto; } }
</style></head><body>
<main class="deck" id="deck">${slidesHtml}</main>
<div class="controls"><button onclick="nav(-1)">السابق</button><button onclick="nav(1)">التالي</button></div>
<div class="hint">استخدم الأسهم أو مسافة للتنقل — وللطباعة PDF: Ctrl+P</div>
<script>
var slides = Array.prototype.slice.call(document.querySelectorAll('[data-slide]'));
var idx = 0;
function go(i){ idx = Math.max(0, Math.min(slides.length-1, i)); slides[idx].scrollIntoView({behavior:'smooth'}); }
function nav(d){ go(idx+d); }
document.addEventListener('keydown', function(e){ if(e.key==='ArrowLeft'||e.key===' '){ e.preventDefault(); nav(1);} if(e.key==='ArrowRight'){ nav(-1);} });
var obs = new IntersectionObserver(function(es){ es.forEach(function(en){ if(en.isIntersecting) idx = slides.indexOf(en.target); }); }, {threshold:.55});
slides.forEach(function(s){ obs.observe(s); });
</script></body></html>`
}

export default function Education() {
  const { settings, pushToast } = useApp()
  const [tab, setTab] = useState('exam')

  const [topic, setTopic] = useState('')
  const [sourceText, setSourceText] = useState('')
  const [qType, setQType] = useState('mixed')
  const [eduMode, setEduMode] = useState('auto')
  const [qCount, setQCount] = useState(10)
  const [difficulty, setDifficulty] = useState('متوسط')
  const [examTitle, setExamTitle] = useState('')
  const [questions, setQuestions] = useState([])

  const [qIndex, setQIndex] = useState(0)
  const [answers, setAnswers] = useState({})
  const [revealed, setRevealed] = useState({})
  const [openSelf, setOpenSelf] = useState({})
  const [openDraft, setOpenDraft] = useState({})
  const [finished, setFinished] = useState(false)
  const [elapsed, setElapsed] = useState(0)

  const [cardCount, setCardCount] = useState(15)
  const [cards, setCards] = useState([])
  const [cardIndex, setCardIndex] = useState(0)
  const [cardFlipped, setCardFlipped] = useState(false)
  const [knownIds, setKnownIds] = useState([])
  const [unknownIds, setUnknownIds] = useState([])

  const [studyMode, setStudyMode] = useState('summarize')
  const [studyLevel, setStudyLevel] = useState('طالب مدرسة')
  const [studyDays, setStudyDays] = useState(7)
  const [studyOutput, setStudyOutput] = useState('')
  const [studyTitle, setStudyTitle] = useState('')

  const [busy, setBusy] = useState(false)
  const [busyLabel, setBusyLabel] = useState('')
  const [errorText, setErrorText] = useState('')
  const [sets, setSets] = useState(loadSets)
  const abortRef = useState(() => ({ current: null }))[0]

  useEffect(() => {
    if (!questions.length || finished || busy) return undefined
    const t = setInterval(() => setElapsed((s) => s + 1), 1000)
    return () => clearInterval(t)
  }, [questions.length, finished, busy])

  const persistSets = (next) => {
    setSets(next)
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next.slice(0, 30))) } catch { /* quota */ }
  }

  const missingModelToast = () => {
    if (settings.provider === 'local' && !settings.localModel) { pushToast('اختر نموذجاً محلياً أولاً من الإعدادات', 'warn'); return true }
    if (settings.provider === 'cloudkey' && !settings.cloudModel) { pushToast('اختر مزوّداً ونموذجاً سحابياً من الإعدادات أولاً', 'warn'); return true }
    if (settings.provider === 'cloud' && !settings.cloudModel) { pushToast('اختر نموذج Manus من إعدادات النماذج أولاً', 'warn'); return true }
    return false
  }

  const callAI = async (system, user) => {
    const ctl = new AbortController()
    abortRef.current = ctl
    if (settings.provider === 'local') {
      return await ollamaChat({
        model: settings.localModel,
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
        temperature: 0.4,
        numCtx: Math.max(settings.numCtx || 8192, 16384),
        signal: ctl.signal,
      })
    }
    if (settings.provider === 'cloudkey') {
      return await keyedCloudChat({
        provider: settings.cloudProvider, model: settings.cloudModel, system,
        messages: [{ role: 'user', content: user }], signal: ctl.signal,
      })
    }
    return await cloudChat({
      model: settings.cloudModel, system,
      messages: [{ role: 'user', content: user }], profile: settings.cloudProfile, signal: ctl.signal,
    })
  }

  const stopBusy = () => { try { abortRef.current?.abort() } catch { /* ignore */ } }

  const runGenerate = async (label, fn, opts = {}) => {
    if (busy) return
    if (!opts.skipModelCheck && missingModelToast()) return
    setBusy(true)
    setBusyLabel(label)
    setErrorText('')
    try {
      await fn()
    } catch (err) {
      if (err?.name === 'AbortError' || abortRef.current?.signal?.aborted) pushToast('تم الإيقاف', 'info')
      else {
        setErrorText(String(err?.message || err?.say || 'تعذّر التوليد'))
        pushToast(`تعذّر التوليد: ${err?.message || err?.say || 'خطأ'}`, 'warn')
      }
    } finally {
      setBusy(false)
      abortRef.current = null
    }
  }

  const resetPlayer = () => {
    setQIndex(0); setAnswers({}); setRevealed({}); setOpenSelf({}); setOpenDraft({}); setFinished(false); setElapsed(0)
  }

  const generateExam = () => {
    const skipModel = eduMode === 'math' || (eduMode === 'auto' && isMathTopic(`${topic} ${sourceText}`))
    return runGenerate('يُنشئ الاختبار والأسئلة…', async () => {
    const topicText = topic.trim()
    const source = sourceText.trim()
    if (!topicText && !source) { pushToast('اكتب موضوع الاختبار أو الصق نص الدرس أولاً', 'warn'); return }
    const useMath = eduMode === 'math' || (eduMode === 'auto' && isMathTopic(`${topicText} ${source}`))
    if (useMath) {
      const generated = generateMathQuestions(qCount, difficulty, qType, topicText || source)
      if (!generated.length) throw new Error('تعذّر توليد أسئلة رياضيات — جرّب عددًا أقل أو مستوى آخر')
      setQuestions(generated)
      setExamTitle(topicText ? `اختبار رياضيات: ${topicText}`.slice(0, 90) : 'اختبار رياضيات وهندسة')
      resetPlayer()
      pushToast(`أُنشئ ${generated.length} سؤال رياضيات/هندسة بأشكال وحسابات دقيقة`, 'ok')
      return
    }
    const typeLabel = QUESTION_TYPES.find((t) => t.id === qType)?.label || qType
    const system = 'أنت مدرس خبير يضع اختبارات تفاعلية دقيقة بالعربية. أعد JSON فقط بلا أي نص خارجي بهذا الشكل حصرًا:\n{"title":"عنوان الاختبار","questions":[{"type":"mcq","question":"...","options":["خيار١","خيار٢","خيار٣","خيار٤"],"answerIndex":0,"explanation":"تعليل قصير"},{"type":"tf","question":"...","options":["صح","خطأ"],"answerIndex":0,"explanation":"تعليل"},{"type":"cloze","question":"... أكمل: الفراغ ...","options":["أ","ب","ج","د"],"answerIndex":1,"explanation":"تعليل"},{"type":"open","question":"...","answer":"الإجابة النموذجية","explanation":"معيار تصحيح مختصر"}]}\nقواعد: إجابات صحيحة واحدة ومؤكدة، تعليل لكل سؤال، لا أسئلة مكررة، رتّب من الأسهل إلى الأصعب عند اختيار "متدرج". العدد المطلوب لكل دفعة مكتوب في الطلب.'
    const baseUser = [
      `الموضوع: ${topicText || '(من النص المرفق)'}`,
      `نوع الأسئلة: ${typeLabel}`,
      `المستوى: ${difficulty}`,
      source ? `نص الدرس/المصدر — ابنِ الأسئلة منه حصرًا:\n${source.slice(0, 12000)}` : 'ابنِ أسئلة عامة صحيحة حول الموضوع.',
    ].join('\n\n')
    const batchSize = 15
    const all = []
    let firstTitle = ''
    let lastRaw = ''
    for (let start = 0; start < qCount; start += batchSize) {
      const n = Math.min(batchSize, qCount - start)
      const text = await callAI(system, `${baseUser}\n\nهذه الدفعة: أنشئ ${n} سؤالاً فقط مختلفة كليًا عن أي أسئلة سابقة حول الموضوع.`)
      lastRaw = String(text || '')
      const data = parseJsonObject(text)
      const normalized = normalizeQuestions(data, qType)
      if (!normalized.length && !all.length) throw new Error(`لم يستطع النموذج إنتاج أسئلة صالحة. ردّ النموذج بدأ بـ: ${lastRaw.slice(0, 180) || 'فارغ'}`)
      if (!firstTitle) firstTitle = String(data?.title || '')
      all.push(...normalized)
      if (abortRef.current?.signal?.aborted) break
    }
    const finalQuestions = all.slice(0, qCount)
    if (!finalQuestions.length) throw new Error('لم تُنتج أسئلة صالحة بعد كل الدفعات')
    setQuestions(finalQuestions)
    setExamTitle((firstTitle || topicText || 'اختبار').slice(0, 90))
    resetPlayer()
    pushToast(`أُنشئ الاختبار: ${finalQuestions.length} أسئلة${finalQuestions.length < qCount ? ` (طلبت ${qCount})` : ''}`, 'ok')
    }, { skipModelCheck: skipModel })
  }

  const generateCards = () => runGenerate('يُنشئ بطاقات الحفظ…', async () => {
    const topicText = topic.trim()
    const source = sourceText.trim()
    if (!topicText && !source) { pushToast('اكتب موضوع البطاقات أو الصق نص الدرس أولاً', 'warn'); return }
    const system = 'أنت مدرس يصنع بطاقات حفظ (Flashcards) بالعربية. أعد JSON فقط بلا أي نص خارجي:\n{"cards":[{"front":"السؤال أو المصطلح","back":"الإجابة المختصرة"}]}\nقواعد: كل بطاقة معلومة واحدة مستقلة، الوجه قصير والظهر قصير وواضح، بلا تكرار، العدد المطلوب بالضبط.'
    const user = [`الموضوع: ${topicText || '(من النص المرفق)'}`, `عدد البطاقات: ${cardCount}`, source ? `النص:\n${source.slice(0, 12000)}` : ''].filter(Boolean).join('\n\n')
    const text = await callAI(system, user)
    const data = parseJsonObject(text)
    const list = (Array.isArray(data?.cards) ? data.cards : [])
      .map((c) => ({ id: uid(), front: String(c?.front || '').trim(), back: String(c?.back || '').trim() }))
      .filter((c) => c.front && c.back)
    if (!list.length) throw new Error(`لم تُنتج بطاقات صالحة. ردّ النموذج بدأ بـ: ${String(text || '').slice(0, 180) || 'فارغ'}`)
    setCards(list); setCardIndex(0); setCardFlipped(false); setKnownIds([]); setUnknownIds([])
    pushToast(`أُنشئت ${list.length} بطاقات`, 'ok')
  })

  const generateStudy = () => runGenerate('يُجهّز مادة التعلم…', async () => {
    const topicText = topic.trim()
    const source = sourceText.trim()
    let system = 'أنت مدرس عربي ممتاز. اكتب بالعربية الفصحى المبسطة بتنسيق Markdown (عناوين وقوائم). لا تخترع معلومات غير موجودة في النص إن وُجد نص مصدر.'
    let user = ''
    let title = topicText || 'مادة تعلم'
    if (studyMode === 'summarize') {
      if (!source) { pushToast('الصق نص الدرس في خانة «نص الدرس/المصدر» أولاً', 'warn'); return }
      user = `لخّص النص التالي في: عنوان، ملخص في 3-5 أسطر، نقاط رئيسية مرقمة، مصطلحات مهمة مع تعريف كل منها، و3 أسئلة مراجعة سريعة بإجاباتها أسفل مخفية في قسم «الإجابات».\n\nالنص:\n${source.slice(0, 16000)}`
      title = topicText || 'ملخص الدرس'
    } else if (studyMode === 'explain') {
      if (!topicText && !source) { pushToast('اكتب ما تريد شرحه أولاً', 'warn'); return }
      user = `اشرح الموضوع التالي بمستوى «${studyLevel}»: ابدأ بفكرة واحدة بسيطة، ثم شرح متدرج بأمثلة واقعية، ثم أخطاء شائعة يجب تجنبها، ثم تمرين قصير واحد مع حله في النهاية.\n\nالموضوع: ${topicText}${source ? `\n\nاعتمد على النص:\n${source.slice(0, 12000)}` : ''}`
    } else {
      if (!topicText) { pushToast('اكتب موضوع خطة المذاكرة أولاً', 'warn'); return }
      user = `ضع خطة مذاكرة عملية لمدة ${studyDays} يوم لموضوع: ${topicText}، بمستوى ${studyLevel}. لكل يوم: هدف اليوم، مهام محددة بوقت تقريبي، وطريقة تحقق قصيرة (اختبار ذاتي). رتّبها من الأساسيات إلى التطبيقات، وخصص اليوم الأخير للمراجعة الشاملة واختبار محاكاة.`
      title = `خطة مذاكرة: ${topicText}`
    }
    const text = await callAI(system, user)
    if (!String(text || '').trim()) throw new Error('ردّ النموذج فارغًا — حاول مرة أخرى')
    setStudyOutput(String(text))
    setStudyTitle(title)
    pushToast('جهزت المادة', 'ok')
  })

  const saveCurrentSet = (kind) => {
    if (kind === 'exam' && !questions.length) return
    if (kind === 'cards' && !cards.length) return
    const entry = kind === 'exam'
      ? { id: uid(), kind, title: examTitle || topic || 'اختبار', at: Date.now(), payload: { title: examTitle, questions } }
      : { id: uid(), kind, title: topic || 'بطاقات حفظ', at: Date.now(), payload: { cards } }
    persistSets([entry, ...sets])
    pushToast('حُفظ في مكتبة التعليم على جهازك', 'ok')
  }

  const openSet = (entry) => {
    if (entry.kind === 'exam') {
      setQuestions(entry.payload?.questions || [])
      setExamTitle(entry.payload?.title || entry.title)
      resetPlayer()
      setTab('exam')
    } else {
      setCards(entry.payload?.cards || [])
      setCardIndex(0); setCardFlipped(false); setKnownIds([]); setUnknownIds([])
      setTab('cards')
    }
  }

  const downloadExamHtml = async () => {
    if (!questions.length) return
    await saveTextFile(buildExamHtml(examTitle || topic || 'امتحان', questions), fileName(examTitle || topic || 'امتحان', 'html'), 'text/html;charset=utf-8')
    pushToast('نُزّل ملف الامتحان (جاهز للطباعة مع مفتاح إجابة في آخره)', 'ok')
  }

  const downloadStudy = async () => {
    if (!studyOutput) return
    await saveTextFile(`# ${studyTitle}\n\n${studyOutput}\n`, fileName(studyTitle, 'md'), 'text/markdown;charset=utf-8')
    pushToast('نُزّلت المادة كملف Markdown', 'ok')
  }

  const score = useMemo(() => questions.reduce((sum, q, i) => {
    if (q.type === 'open') return sum + (openSelf[i] ? 1 : 0)
    return sum + (answers[i] === q.answerIndex ? 1 : 0)
  }, 0), [questions, answers, openSelf])

  const current = questions[qIndex]
  const clock = `${String(Math.floor(elapsed / 60)).padStart(2, '0')}:${String(elapsed % 60).padStart(2, '0')}`

  const chooseOption = (optIdx) => {
    if (!current || revealed[qIndex]) return
    setAnswers((a) => ({ ...a, [qIndex]: optIdx }))
    setRevealed((r) => ({ ...r, [qIndex]: true }))
  }

  const nextQuestion = () => {
    if (qIndex >= questions.length - 1) setFinished(true)
    else { setQIndex(qIndex + 1) }
  }

  const markCard = (known) => {
    const card = cards[cardIndex]
    if (!card) return
    if (known) { setKnownIds((p) => [...new Set([...p, card.id])]); setUnknownIds((p) => p.filter((x) => x !== card.id)) }
    else { setUnknownIds((p) => [...new Set([...p, card.id])]); setKnownIds((p) => p.filter((x) => x !== card.id)) }
    setCardFlipped(false)
    setCardIndex((i) => Math.min(i + 1, cards.length - 1))
  }

  const shuffleCards = () => {
    const shuffled = [...cards]
    for (let i = shuffled.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]
    }
    setCards(shuffled); setCardIndex(0); setCardFlipped(false)
  }

  /* أدوات تعلم إضافية: ملخص صوتي، شرائح، خريطة ذهنية، مخطط بياني، تقارير (بلا فيديو) */
  const [audioText, setAudioText] = useState('')
  const [speaking, setSpeaking] = useState(false)
  const [slides, setSlides] = useState([])
  const [deckTitle, setDeckTitle] = useState('')
  const [slideIndex, setSlideIndex] = useState(0)
  const [mindmap, setMindmap] = useState(null)
  const [chartBars, setChartBars] = useState([])
  const [chartTitle, setChartTitle] = useState('')
  const [chartUnit, setChartUnit] = useState('')
  const [chartSource, setChartSource] = useState('ai')
  const [chartRaw, setChartRaw] = useState('')
  const [reportText, setReportText] = useState('')
  const [reportTitle, setReportTitle] = useState('')
  const [reportType, setReportType] = useState('بحثي')
  const mindmapRef = useRef(null)
  const chartRef = useRef(null)

  useEffect(() => () => { try { window.speechSynthesis?.cancel() } catch { /* ignore */ } }, [])

  const stopSpeech = () => {
    try { window.speechSynthesis?.cancel() } catch { /* ignore */ }
    setSpeaking(false)
  }

  const playAudio = () => {
    if (!audioText || !('speechSynthesis' in window)) { pushToast('التلقيم الصوتي غير متاح في هذا المتصفح', 'warn'); return }
    stopSpeech()
    const utterance = new SpeechSynthesisUtterance(audioText)
    utterance.lang = 'ar-SA'
    utterance.rate = 0.95
    const voice = window.speechSynthesis.getVoices().find((v) => String(v.lang || '').toLowerCase().startsWith('ar'))
    if (voice) utterance.voice = voice
    utterance.onend = () => setSpeaking(false)
    utterance.onerror = () => setSpeaking(false)
    setSpeaking(true)
    window.speechSynthesis.speak(utterance)
  }

  const normalizeMind = (node, depth = 0) => {
    if (!node || typeof node !== 'object' || depth > 3) return null
    const title = String(node.title || node.label || '').trim()
    if (!title) return null
    const children = (Array.isArray(node.children) ? node.children : []).slice(0, 6).map((c) => normalizeMind(c, depth + 1)).filter(Boolean)
    return { title, children }
  }

  const mindOutline = (node, depth = 0) => {
    if (!node) return ''
    const pad = '  '.repeat(depth)
    return `${pad}- ${node.title}\n${(node.children || []).map((c) => mindOutline(c, depth + 1)).join('')}`
  }

  const mindLayout = useMemo(() => {
    if (!mindmap) return null
    const nodes = []
    let leaf = 0
    const walk = (node, depth, parent) => {
      const idx = nodes.length
      nodes.push({ title: node.title, depth, x: 24 + depth * 218, y: 0, parent })
      const kids = node.children || []
      if (!kids.length) {
        nodes[idx].y = 34 + leaf * 48
        leaf += 1
      } else {
        const ys = kids.map((k) => walk(k, depth + 1, idx))
        nodes[idx].y = (ys[0] + ys[ys.length - 1]) / 2
      }
      return nodes[idx].y
    }
    walk(mindmap, 0, -1)
    const links = []
    nodes.forEach((n, i) => { if (n.parent >= 0) links.push({ x1: nodes[n.parent].x + 202, y1: nodes[n.parent].y, x2: n.x, y2: n.y }) })
    const maxDepth = Math.max(0, ...nodes.map((n) => n.depth))
    return { nodes, links, width: 250 + maxDepth * 218, height: Math.max(leaf * 48 + 70, 230), leafCount: leaf }
  }, [mindmap])

  const downloadSvg = async (ref, title) => {
    const svg = ref.current?.querySelector('svg')
    if (!svg) return
    const clone = svg.cloneNode(true)
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
    await saveTextFile(`<?xml version="1.0" encoding="UTF-8"?>\n${clone.outerHTML}`, fileName(title, 'svg'), 'image/svg+xml;charset=utf-8')
    pushToast('نُزّل ملف SVG', 'ok')
  }

  const generateAudio = () => runGenerate('يُجهّز الملخص الصوتي…', async () => {
    const topicText = topic.trim()
    const source = sourceText.trim()
    if (!topicText && !source) { pushToast('اكتب الموضوع أو الصق الدرس أولاً', 'warn'); return }
    const text = await callAI(
      'أنت مدرس يكتب ملخصًا صوتيًا يُقرأ بصوت مسموع. اكتب بالعربية الفصحى البسيطة فقرات قصيرة طبيعية (180-260 كلمة)، بلا Markdown ولا قوائم ولا علامات ترقيم غريبة، وقدم بجملة جذابة واختم بخلاصة سريعة.',
      `الموضوع: ${topicText || '(من النص المرفق)'}\n\n${source ? `اعتمد على النص:\n${source.slice(0, 12000)}` : 'لخّص الموضوع العام بدقة.'}`,
    )
    if (!String(text || '').trim()) throw new Error('ردّ النموذج فارغًا — حاول مرة أخرى')
    stopSpeech()
    setAudioText(String(text).trim())
    pushToast('جهز الملخص الصوتي — اضغط تشغيل للاستماع', 'ok')
  })

  const generateSlides = () => runGenerate('يُنشئ الشرائح…', async () => {
    const topicText = topic.trim()
    const source = sourceText.trim()
    if (!topicText && !source) { pushToast('اكتب موضوع الشرائح أو الصق مصدرها أولاً', 'warn'); return }
    const text = await callAI(
      'أنت مصمم عروض تقديمية تعليمية. أعد JSON فقط بلا أي نص خارجي:\n{"title":"عنوان العرض","slides":[{"title":"عنوان الشريحة","bullets":["نقطة قصيرة","نقطة قصيرة"]}]}\nقواعد: 6 إلى 10 شرائح، أول شريحة عنوان وهدف العرض، كل شريحة 3-5 نقاط قصيرة واضحة، الأخيرة خلاصة وأسئلة نقاش.',
      `الموضوع: ${topicText || '(من النص المرفق)'}\n\n${source ? `المصدر — ابنِ الشرائح منه:\n${source.slice(0, 12000)}` : ''}`,
    )
    const data = parseJsonObject(text)
    const list = (Array.isArray(data?.slides) ? data.slides : [])
      .map((s) => ({ title: String(s?.title || '').trim(), bullets: (Array.isArray(s?.bullets) ? s.bullets : []).map((b) => String(b).trim()).filter(Boolean).slice(0, 6) }))
      .filter((s) => s.title)
      .slice(0, 12)
    if (!list.length) throw new Error(`لم تُنتج شرائح صالحة. ردّ النموذج بدأ بـ: ${String(text || '').slice(0, 180) || 'فارغ'}`)
    setSlides(list)
    setDeckTitle(String(data?.title || topicText || 'عرض تقديمي').slice(0, 90))
    setSlideIndex(0)
    pushToast(`أُنشئ عرض من ${list.length} شرائح`, 'ok')
  })

  const generateMindmap = () => runGenerate('يرسم الخريطة الذهنية…', async () => {
    const topicText = topic.trim()
    const source = sourceText.trim()
    if (!topicText && !source) { pushToast('اكتب موضوع الخريطة أو الصق مصدرها أولاً', 'warn'); return }
    const text = await callAI(
      'أنت مدرس يرسم خرائط ذهنية. أعد JSON شجرة فقط بلا أي نص خارجي:\n{"title":"الموضوع الرئيسي","children":[{"title":"فرع","children":[{"title":"فرع فرعي"}]}]}\nقواعد: عمق 3 مستويات كحد أقصى، 4-6 فروع رئيسية، عناوين قصيرة جدًا بلا جمل كاملة.',
      `الموضوع: ${topicText || '(من النص المرفق)'}\n\n${source ? `المصدر:\n${source.slice(0, 12000)}` : ''}`,
    )
    const tree = normalizeMind(parseJsonObject(text))
    if (!tree) throw new Error(`لم تُنتج خريطة صالحة. ردّ النموذج بدأ بـ: ${String(text || '').slice(0, 180) || 'فارغ'}`)
    setMindmap(tree)
    pushToast('رُسمت الخريطة الذهنية', 'ok')
  })

  const generateChart = () => runGenerate('يُنشئ المخطط البياني…', async () => {
    let bars = []
    let title = chartTitle.trim() || topic.trim() || 'مخطط بياني'
    let unit = chartUnit.trim()
    if (chartSource === 'paste') {
      bars = chartRaw.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
        const parts = l.split(/[,،:\t]/).map((x) => x.trim()).filter(Boolean)
        const value = parseFloat(String(parts[parts.length - 1] || '').replace(/[^0-9.\-]/g, ''))
        return { label: parts.slice(0, -1).join(' ') || l, value }
      }).filter((b) => b.label && Number.isFinite(b.value))
      if (bars.length < 2) { pushToast('الصق سطرين على الأقل بصيغة: التسمية، القيمة', 'warn'); return }
    } else {
      const topicText = topic.trim()
      const source = sourceText.trim()
      if (!topicText && !source) { pushToast('اكتب موضوع المخطط أو الصق بيانات/نصًا أولاً', 'warn'); return }
      const text = await callAI(
        'أنت محلل بيانات تعليمي. أعد JSON فقط بلا أي نص خارجي:\n{"title":"عنوان المخطط","unit":"الوحدة إن وُجدت","bars":[{"label":"فئة","value":12}]}\nقواعد: 3 إلى 8 أزواج (تسمية، قيمة رقمية) واقعية ومتسقة مع المصدر، بلا تكرار.',
        `الموضوع: ${topicText || '(من النص المرفق)'}\n\n${source ? `المصدر/البيانات:\n${source.slice(0, 12000)}` : ''}`,
      )
      const data = parseJsonObject(text)
      bars = (Array.isArray(data?.bars) ? data.bars : []).map((b) => ({ label: String(b?.label || '').trim(), value: Number(b?.value) })).filter((b) => b.label && Number.isFinite(b.value)).slice(0, 10)
      title = String(data?.title || title).slice(0, 90)
      unit = String(data?.unit || unit)
      if (bars.length < 2) throw new Error(`لم تُنتج بيانات مخطط صالحة. ردّ النموذج بدأ بـ: ${String(text || '').slice(0, 180) || 'فارغ'}`)
    }
    setChartBars(bars)
    setChartTitle(title)
    setChartUnit(unit)
    pushToast(`أُنشئ المخطط: ${bars.length} أعمدة`, 'ok')
  })

  const generateReport = () => runGenerate('يُنشئ التقرير…', async () => {
    const topicText = topic.trim()
    const source = sourceText.trim()
    if (!topicText && !source) { pushToast('اكتب موضوع التقرير أو الصق مصدره أولاً', 'warn'); return }
    const text = await callAI(
      'أنت كاتب تقارير محترف بالعربية. اكتب تقريرًا منظمًا بتنسيق Markdown: عنوان رئيسي، ملخص تنفيذي قصير، مقدمة، تحليل بأقسام فرعية، جدول مقارنة إن ناسب الموضوع، ثم توصيات وخاتمة. استند إلى المصدر المرفق إن وُجد ولا تخترع أرقامًا.',
      `نوع التقرير: ${reportType}\nالموضوع: ${topicText || '(من النص المرفق)'}\n\n${source ? `المصدر:\n${source.slice(0, 14000)}` : ''}`,
    )
    if (!String(text || '').trim()) throw new Error('ردّ النموذج فارغًا — حاول مرة أخرى')
    setReportText(String(text).trim())
    setReportTitle(`${reportType}: ${topicText || 'تقرير'}`.slice(0, 90))
    pushToast('جهز التقرير', 'ok')
  })

  const chartMax = Math.max(1, ...chartBars.map((b) => Math.abs(b.value)))

  const downloadSlidesHtml = async () => {
    if (!slides.length) return
    await saveTextFile(buildSlidesHtml(deckTitle || topic || 'شرائح', slides), fileName(deckTitle || topic || 'شرائح', 'html'), 'text/html;charset=utf-8')
    pushToast('نُزّل ملف الشرائح (يُفتح في المتصفح للعرض، ويُطبع PDF من Ctrl+P)', 'ok')
  }

  const fieldCls = 'field w-full rounded-xl px-3 py-2 text-[12px] text-slate-100 outline-none'
  const labelCls = 'mb-1 block text-[11px] font-bold text-slate-300'
  const primaryBtn = 'inline-flex items-center gap-1.5 rounded-xl bg-emerald-400 px-4 py-2 text-[12px] font-extrabold text-[#052e22] shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-300 disabled:opacity-40'
  const ghostBtn = 'inline-flex items-center gap-1.5 rounded-xl border border-white/[0.09] bg-white/[0.03] px-3 py-1.5 text-[11px] font-semibold text-slate-200 transition hover:bg-white/[0.06] disabled:opacity-40'

  return (
    <div className="h-full min-h-0 overflow-y-auto scroll-thin">
      <style>{`
        .edu-sheet { display: none; }
        @media print {
          body * { visibility: hidden !important; }
          .edu-sheet, .edu-sheet * { visibility: visible !important; }
          .edu-sheet { display: block !important; position: absolute; top: 0; right: 0; left: 0; width: 100%; padding: 20px; color: #000; background: #fff; }
        }
      `}</style>
      <div className="mx-auto w-full max-w-6xl px-4 py-6 pb-16">
        <header className="flex items-start gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-400 text-[#052e22] shadow-lg shadow-emerald-500/25">
            <Icon name="GraduationCap" size={22} strokeWidth={2.2} />
          </span>
          <div className="min-w-0">
            <h1 className="text-[20px] font-black text-white">قسم التعليم</h1>
            <p className="mt-0.5 text-[12px] leading-relaxed text-slate-400">اختبارات تفاعلية، امتحانات جاهزة للطباعة كملف، بطاقات تعليمية، ملخص صوتي، شرائح، خريطة ذهنية، مخطط بياني، تقارير، تلخيص وخطط — بالنموذج الذي اخترته في الإعدادات.</p>
          </div>
        </header>

        <div className="mt-4 flex flex-wrap gap-1.5" role="tablist" aria-label="أدوات التعليم">
          {[
            { id: 'exam', label: 'اختبارات وامتحانات', icon: 'ListChecks' },
            { id: 'cards', label: 'بطاقات تعليمية', icon: 'Layers' },
            { id: 'audio', label: 'ملخص صوتي', icon: 'Mic' },
            { id: 'slides', label: 'مجموعة شرائح', icon: 'Presentation' },
            { id: 'mindmap', label: 'خريطة ذهنية', icon: 'Brain' },
            { id: 'chart', label: 'مخطط بياني', icon: 'BarChart3' },
            { id: 'reports', label: 'تقارير', icon: 'FileText', badge: 'جديد' },
            { id: 'study', label: 'تلخيص وشرح وخطة', icon: 'BookOpen' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[11.5px] font-bold transition ${tab === t.id ? 'bg-emerald-400 text-[#052e22] shadow-lg shadow-emerald-500/20' : 'border border-white/[0.09] bg-white/[0.03] text-slate-300 hover:text-white'}`}
            >
              <Icon name={t.icon} size={13} /> {t.label}
              {t.badge && <span className="rounded-full bg-rose-500 px-1.5 py-0.5 text-[8px] font-black text-white">{t.badge}</span>}
            </button>
          ))}
          {busy && (
            <button type="button" onClick={stopBusy} className="ms-auto inline-flex items-center gap-1.5 rounded-full border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-[11px] font-bold text-rose-200">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-rose-300" /> {busyLabel} — إيقاف
            </button>
          )}
        </div>

        {errorText && (
          <div className="mt-3 flex items-start gap-2 rounded-2xl border border-rose-400/25 bg-rose-500/[0.08] px-3.5 py-2.5" role="alert">
            <Icon name="AlertTriangle" size={14} className="mt-0.5 shrink-0 text-rose-300" />
            <p className="min-w-0 flex-1 break-words text-[11.5px] leading-relaxed text-rose-100">{errorText}</p>
            <button type="button" onClick={() => setErrorText('')} aria-label="إغلاق التنبيه" className="shrink-0 text-rose-300 hover:text-white"><Icon name="X" size={13} /></button>
          </div>
        )}

        {tab === 'exam' && (
          <div className="mt-4 grid gap-4 lg:grid-cols-[360px_1fr]">
            <section className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4" aria-label="إعداد الاختبار">
              <h2 className="text-[13px] font-extrabold text-white">إنشاء اختبار / امتحان</h2>
              <div className="mt-3 space-y-3">
                <div>
                  <label htmlFor="edu-topic" className={labelCls}>موضوع الاختبار</label>
                  <input id="edu-topic" value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="مثال: الخلية ووظائفها — علوم ثانوي" className={fieldCls} />
                </div>
                <div>
                  <label htmlFor="edu-source" className={labelCls}>نص الدرس / المصدر (اختياري)</label>
                  <textarea id="edu-source" value={sourceText} onChange={(e) => setSourceText(e.target.value)} rows={5} placeholder="الصق نص الدرس هنا ليبني النموذج الأسئلة منه حصرًا…" className={`${fieldCls} resize-y`} />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="edu-qtype" className={labelCls}>نوع الأسئلة</label>
                    <select id="edu-qtype" value={qType} onChange={(e) => setQType(e.target.value)} className={fieldCls}>
                      {QUESTION_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="edu-count" className={labelCls}>عدد الأسئلة</label>
                    <select id="edu-count" value={qCount} onChange={(e) => setQCount(Number(e.target.value))} className={fieldCls}>
                      {COUNTS.map((n) => <option key={n} value={n}>{n} أسئلة</option>)}
                    </select>
                  </div>
                  <div className="col-span-2">
                    <label htmlFor="edu-diff" className={labelCls}>المستوى</label>
                    <select id="edu-diff" value={difficulty} onChange={(e) => setDifficulty(e.target.value)} className={fieldCls}>
                      {DIFFICULTIES.map((d) => <option key={d} value={d}>{d}</option>)}
                    </select>
                  </div>
                  <div className="col-span-2">
                    <label htmlFor="edu-mode" className={labelCls}>طريقة إنشاء الأسئلة</label>
                    <select id="edu-mode" value={eduMode} onChange={(e) => setEduMode(e.target.value)} className={fieldCls}>
                      <option value="auto">تلقائي — رياضيات وهندسة برمجيًا بدقة، وغيرها بالذكاء الاصطناعي</option>
                      <option value="math">رياضيات وهندسة — توليد برمجي فوري بأشكال وحسابات (حتى 100 سؤال)</option>
                      <option value="ai">ذكاء اصطناعي فقط</option>
                    </select>
                  </div>
                </div>
                <button type="button" onClick={generateExam} disabled={busy} className={`${primaryBtn} w-full justify-center`}>
                  <Icon name="Sparkles" size={14} /> {busy ? 'جارٍ الإنشاء…' : 'أنشئ الاختبار'}
                </button>
                <p className="text-[10px] leading-relaxed text-slate-500">يُولّد بالنموذج النشط الحالي ({settings.provider === 'local' ? (settings.localModel || '—') : 'سحابي'}). بعد الإنشاء: العب تفاعليًا، أو اطبع الامتحان، أو نزّله ملف HTML جاهزًا.</p>
              </div>
            </section>

            <section className="min-w-0" aria-label="الاختبار التفاعلي">
              {!questions.length && !busy && (
                <div className="flex h-full min-h-[260px] flex-col items-center justify-center rounded-2xl border border-dashed border-white/[0.12] bg-white/[0.015] p-6 text-center">
                  <Icon name="ListChecks" size={34} className="text-slate-600" />
                  <p className="mt-3 text-[13px] font-bold text-slate-200">لا اختبار بعد</p>
                  <p className="mt-1 max-w-sm text-[11px] leading-relaxed text-slate-500">اكتب الموضوع (أو الصق درسًا) ثم اضغط «أنشئ الاختبار» — ستظهر الأسئلة هنا قابلة للعب والطباعة والتنزيل.</p>
                </div>
              )}
              {busy && (
                <div className="flex h-full min-h-[260px] flex-col items-center justify-center rounded-2xl border border-white/[0.08] bg-white/[0.02] p-6 text-center" aria-busy="true">
                  <Icon name="Loader2" size={26} className="animate-spin text-emerald-300" />
                  <p className="mt-3 text-[12px] font-semibold text-slate-200">{busyLabel || 'جارٍ التوليد…'}</p>
                </div>
              )}
              {!!questions.length && !finished && current && (
                <div className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[12px] font-extrabold text-white">{examTitle || 'اختبار'}</span>
                    <span className="rounded-full bg-white/[0.05] px-2 py-0.5 text-[10px] font-bold text-slate-300">سؤال {qIndex + 1} من {questions.length}</span>
                    <span className="rounded-full bg-emerald-400/10 px-2 py-0.5 text-[10px] font-bold text-emerald-200">النقاط: {score}</span>
                    <span className="rounded-full bg-white/[0.05] px-2 py-0.5 font-mono text-[10px] text-slate-300" dir="ltr">{clock}</span>
                    <span className="ms-auto flex gap-1">
                      <button type="button" onClick={() => saveCurrentSet('exam')} className={ghostBtn}><Icon name="Save" size={11} /> حفظ</button>
                      <button type="button" onClick={() => window.print()} className={ghostBtn}><Icon name="Printer" size={11} /> طباعة</button>
                      <button type="button" onClick={downloadExamHtml} className={ghostBtn}><Icon name="Download" size={11} /> تنزيل HTML</button>
                    </span>
                  </div>
                  <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/[0.06]" role="progressbar" aria-valuenow={qIndex + 1} aria-valuemax={questions.length}>
                    <div className="h-full rounded-full bg-emerald-400 transition-all" style={{ width: `${((qIndex + 1) / questions.length) * 100}%` }} />
                  </div>

                  <p className="mt-4 text-[14px] font-bold leading-relaxed text-slate-100">{current.question}</p>
                  {current.shape && (
                    <div className="mx-auto mt-3 w-full max-w-[340px] rounded-xl border border-white/[0.08] bg-white/[0.02] p-2">
                      <ShapeFigure shape={current.shape} />
                    </div>
                  )}

                  {current.type === 'open' ? (
                    <div className="mt-3 space-y-2">
                      <textarea
                        value={openDraft[qIndex] || ''}
                        onChange={(e) => setOpenDraft((d) => ({ ...d, [qIndex]: e.target.value }))}
                        rows={3}
                        placeholder="اكتب إجابتك أولاً…"
                        aria-label="إجابتك عن السؤال المفتوح"
                        className={`${fieldCls} resize-y`}
                      />
                      {!revealed[qIndex] ? (
                        <button type="button" onClick={() => setRevealed((r) => ({ ...r, [qIndex]: true }))} className={ghostBtn}><Icon name="Eye" size={12} /> إظهار الإجابة النموذجية</button>
                      ) : (
                        <>
                          <div className="rounded-xl border border-emerald-300/25 bg-emerald-400/[0.07] p-3 text-[12px] leading-relaxed text-emerald-50">
                            <p className="font-bold">الإجابة النموذجية: {current.answer}</p>
                            {current.explanation && <p className="mt-1 text-emerald-100/80">{current.explanation}</p>}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[11px] font-bold text-slate-300">قيّم نفسك:</span>
                            <button type="button" onClick={() => setOpenSelf((s) => ({ ...s, [qIndex]: true }))} className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold ${openSelf[qIndex] === true ? 'bg-emerald-400 text-[#052e22]' : 'border border-white/10 text-slate-300'}`}><Icon name="Check" size={11} /> إجابتي صحيحة</button>
                            <button type="button" onClick={() => setOpenSelf((s) => ({ ...s, [qIndex]: false }))} className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold ${openSelf[qIndex] === false ? 'bg-rose-500 text-white' : 'border border-white/10 text-slate-300'}`}><Icon name="X" size={11} /> إجابتي خاطئة</button>
                          </div>
                        </>
                      )}
                    </div>
                  ) : (
                    <div className="mt-3 grid gap-1.5 sm:grid-cols-2">
                      {current.options.map((opt, oi) => {
                        const isChosen = answers[qIndex] === oi
                        const isCorrect = oi === current.answerIndex
                        const showState = revealed[qIndex]
                        const cls = showState && isCorrect
                          ? 'border-emerald-300/50 bg-emerald-400/[0.14] text-emerald-100'
                          : showState && isChosen && !isCorrect
                            ? 'border-rose-400/50 bg-rose-500/[0.12] text-rose-100'
                            : isChosen
                              ? 'border-white/30 bg-white/[0.1] text-white'
                              : 'border-white/[0.09] bg-white/[0.03] text-slate-200 hover:bg-white/[0.06]'
                        return (
                          <button
                            key={oi}
                            type="button"
                            onClick={() => chooseOption(oi)}
                            disabled={!!revealed[qIndex]}
                            aria-pressed={isChosen}
                            className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-right text-[12px] font-semibold transition ${cls}`}
                          >
                            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-white/[0.07] text-[11px] font-black">{LETTERS[oi] || oi + 1}</span>
                            <span className="min-w-0 flex-1">{opt}</span>
                            {showState && isCorrect && <Icon name="Check" size={14} className="shrink-0 text-emerald-300" />}
                            {showState && isChosen && !isCorrect && <Icon name="X" size={14} className="shrink-0 text-rose-300" />}
                          </button>
                        )
                      })}
                    </div>
                  )}

                  {revealed[qIndex] && current.type !== 'open' && current.explanation && (
                    <div className="mt-3 rounded-xl border border-white/[0.08] bg-white/[0.03] p-3 text-[12px] leading-relaxed text-slate-200">
                      <span className="font-bold text-emerald-200">التعليل: </span>{current.explanation}
                    </div>
                  )}

                  <div className="mt-4 flex items-center gap-1.5">
                    <div className="flex flex-wrap gap-1">
                      {questions.map((q, i) => (
                        <button
                          key={q.id}
                          type="button"
                          onClick={() => setQIndex(i)}
                          aria-label={`السؤال ${i + 1}`}
                          className={`h-6 w-6 rounded-lg text-[10px] font-bold transition ${i === qIndex ? 'bg-emerald-400 text-[#052e22]' : revealed[i] ? 'bg-white/[0.14] text-white' : 'bg-white/[0.04] text-slate-400 hover:bg-white/[0.09]'}`}
                        >
                          {i + 1}
                        </button>
                      ))}
                    </div>
                    <button type="button" onClick={nextQuestion} disabled={current.type !== 'open' && !revealed[qIndex]} className={`${primaryBtn} ms-auto`}>
                      {qIndex >= questions.length - 1 ? 'إنهاء وعرض النتيجة' : 'السؤال التالي'} <Icon name="ArrowLeft" size={13} />
                    </button>
                  </div>
                </div>
              )}

              {!!questions.length && finished && (
                <div className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-400 text-[#052e22]">
                      <Icon name="Trophy" size={26} strokeWidth={2.2} />
                    </span>
                    <div>
                      <p className="text-[16px] font-black text-white">نتيجتك: {score} / {questions.length}</p>
                      <p className="text-[11.5px] text-slate-400">{Math.round((score / questions.length) * 100)}% — الوقت: <span dir="ltr" className="font-mono">{clock}</span></p>
                    </div>
                    <span className="ms-auto flex flex-wrap gap-1.5">
                      <button type="button" onClick={resetPlayer} className={primaryBtn}><Icon name="RotateCcw" size={12} /> العب مجددًا</button>
                      <button type="button" onClick={() => window.print()} className={ghostBtn}><Icon name="Printer" size={11} /> طباعة الامتحان</button>
                      <button type="button" onClick={downloadExamHtml} className={ghostBtn}><Icon name="Download" size={11} /> تنزيل كملف</button>
                      <button type="button" onClick={() => saveCurrentSet('exam')} className={ghostBtn}><Icon name="Save" size={11} /> حفظ</button>
                    </span>
                  </div>
                  <div className="mt-4 space-y-2">
                    {questions.map((q, i) => {
                      const ok = q.type === 'open' ? openSelf[i] === true : answers[i] === q.answerIndex
                      return (
                        <div key={q.id} className={`rounded-xl border p-3 text-[12px] leading-relaxed ${ok ? 'border-emerald-300/25 bg-emerald-400/[0.06]' : 'border-rose-400/25 bg-rose-500/[0.06]'}`}>
                          <p className="font-bold text-slate-100">{i + 1}. {q.question}</p>
                          <p className="mt-1 text-slate-300">
                            {q.type === 'open' ? `الإجابة النموذجية: ${q.answer}` : `إجابتك: ${answers[i] != null ? `${LETTERS[answers[i]] || ''}- ${q.options[answers[i]] || ''}` : '—'} · الصحيحة: ${LETTERS[q.answerIndex] || ''}- ${q.options[q.answerIndex] || q.answer}`}
                          </p>
                          {q.explanation && <p className="mt-0.5 text-slate-400">{q.explanation}</p>}
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}
            </section>
          </div>
        )}

        {tab === 'cards' && (
          <div className="mt-4 grid gap-4 lg:grid-cols-[360px_1fr]">
            <section className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4" aria-label="إعداد البطاقات">
              <h2 className="text-[13px] font-extrabold text-white">إنشاء بطاقات حفظ</h2>
              <div className="mt-3 space-y-3">
                <div>
                  <label htmlFor="edu-card-topic" className={labelCls}>الموضوع</label>
                  <input id="edu-card-topic" value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="مثال: مصطلحات الخلية" className={fieldCls} />
                </div>
                <div>
                  <label htmlFor="edu-card-source" className={labelCls}>نص الدرس (اختياري)</label>
                  <textarea id="edu-card-source" value={sourceText} onChange={(e) => setSourceText(e.target.value)} rows={5} placeholder="الصق الدرس لتوليد بطاقات منه…" className={`${fieldCls} resize-y`} />
                </div>
                <div>
                  <label htmlFor="edu-card-count" className={labelCls}>عدد البطاقات</label>
                  <select id="edu-card-count" value={cardCount} onChange={(e) => setCardCount(Number(e.target.value))} className={fieldCls}>
                    {[10, 15, 20, 30].map((n) => <option key={n} value={n}>{n} بطاقة</option>)}
                  </select>
                </div>
                <button type="button" onClick={generateCards} disabled={busy} className={`${primaryBtn} w-full justify-center`}><Icon name="Layers" size={14} /> {busy ? 'جارٍ الإنشاء…' : 'أنشئ البطاقات'}</button>
                <p className="text-[10px] leading-relaxed text-slate-500">اضغط البطاقة لقلبها ورؤية الإجابة، وعلّم ما تعرفه لمراجعة ما تبقى فقط.</p>
              </div>
            </section>
            <section className="min-w-0" aria-label="بطاقات الحفظ">
              {!cards.length && !busy && (
                <div className="flex h-full min-h-[260px] flex-col items-center justify-center rounded-2xl border border-dashed border-white/[0.12] bg-white/[0.015] p-6 text-center">
                  <Icon name="Layers" size={34} className="text-slate-600" />
                  <p className="mt-3 text-[13px] font-bold text-slate-200">لا بطاقات بعد</p>
                  <p className="mt-1 max-w-sm text-[11px] leading-relaxed text-slate-500">أنشئ بطاقات من أي موضوع أو درس، ثم راجعها بقلبها وتعليم ما تعرفه.</p>
                </div>
              )}
              {!!cards.length && cards[cardIndex] && (
                <div className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11.5px] font-bold text-slate-200">بطاقة {cardIndex + 1} من {cards.length}</span>
                    <span className="rounded-full bg-emerald-400/10 px-2 py-0.5 text-[10px] font-bold text-emerald-200">أعرف: {knownIds.length}</span>
                    <span className="rounded-full bg-rose-500/10 px-2 py-0.5 text-[10px] font-bold text-rose-200">أعيد: {unknownIds.length}</span>
                    <span className="ms-auto flex gap-1.5">
                      <button type="button" onClick={shuffleCards} className={ghostBtn}><Icon name="Shuffle" size={11} /> خلط</button>
                      <button type="button" onClick={() => saveCurrentSet('cards')} className={ghostBtn}><Icon name="Save" size={11} /> حفظ</button>
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCardFlipped((f) => !f)}
                    aria-label={cardFlipped ? 'إظهار السؤال' : 'إظهار الإجابة'}
                    className="mt-4 flex min-h-[210px] w-full flex-col items-center justify-center gap-2 rounded-2xl border border-emerald-300/20 bg-gradient-to-b from-emerald-400/[0.07] to-transparent p-6 text-center transition hover:border-emerald-300/40"
                  >
                    <span className="text-[10px] font-bold tracking-wide text-slate-500">{cardFlipped ? 'الإجابة' : 'السؤال / المصطلح — اضغط للقلب'}</span>
                    <span className={`max-w-xl text-[16px] font-extrabold leading-relaxed ${cardFlipped ? 'text-emerald-100' : 'text-white'}`}>{cardFlipped ? cards[cardIndex].back : cards[cardIndex].front}</span>
                  </button>
                  <div className="mt-3 flex flex-wrap items-center gap-1.5">
                    <button type="button" onClick={() => { setCardFlipped(false); setCardIndex((i) => Math.max(0, i - 1)) }} disabled={cardIndex === 0} className={ghostBtn}><Icon name="ArrowRight" size={11} /> السابق</button>
                    <button type="button" onClick={() => markCard(false)} className="inline-flex items-center gap-1 rounded-xl border border-rose-400/30 bg-rose-500/10 px-3 py-1.5 text-[11px] font-bold text-rose-200"><Icon name="RotateCcw" size={11} /> لا أعرف بعد</button>
                    <button type="button" onClick={() => markCard(true)} className="inline-flex items-center gap-1 rounded-xl bg-emerald-400 px-3 py-1.5 text-[11px] font-extrabold text-[#052e22]"><Icon name="Check" size={11} /> أعرفها</button>
                    <button type="button" onClick={() => { setCardFlipped(false); setCardIndex((i) => Math.min(i + 1, cards.length - 1)) }} disabled={cardIndex >= cards.length - 1} className={`${ghostBtn} ms-auto`}>التالي <Icon name="ArrowLeft" size={11} /></button>
                  </div>
                  {knownIds.length === cards.length && (
                    <p className="mt-3 rounded-xl border border-emerald-300/25 bg-emerald-400/[0.08] p-3 text-center text-[12px] font-bold text-emerald-100">أحسنت — تعرف كل البطاقات. جرّب الخلط أو أنشئ مجموعة جديدة.</p>
                  )}
                </div>
              )}
            </section>
          </div>
        )}

        {tab === 'study' && (
          <div className="mt-4 grid gap-4 lg:grid-cols-[360px_1fr]">
            <section className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4" aria-label="إعداد المادة التعليمية">
              <h2 className="text-[13px] font-extrabold text-white">تلخيص / شرح / خطة مذاكرة</h2>
              <div className="mt-3 space-y-3">
                <div>
                  <label htmlFor="edu-study-mode" className={labelCls}>الأداة</label>
                  <select id="edu-study-mode" value={studyMode} onChange={(e) => setStudyMode(e.target.value)} className={fieldCls}>
                    <option value="summarize">تلخيص درس (الصق النص)</option>
                    <option value="explain">شرح مبسط لموضوع</option>
                    <option value="plan">خطة مذاكرة بالأيام</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="edu-study-topic" className={labelCls}>الموضوع</label>
                  <input id="edu-study-topic" value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="مثال: الدوال المثلثية" className={fieldCls} />
                </div>
                <div>
                  <label htmlFor="edu-study-source" className={labelCls}>نص الدرس (للتلخيص والشرح)</label>
                  <textarea id="edu-study-source" value={sourceText} onChange={(e) => setSourceText(e.target.value)} rows={6} placeholder="الصق الدرس هنا…" className={`${fieldCls} resize-y`} />
                </div>
                {studyMode !== 'summarize' && (
                  <div>
                    <label htmlFor="edu-study-level" className={labelCls}>المستوى</label>
                    <select id="edu-study-level" value={studyLevel} onChange={(e) => setStudyLevel(e.target.value)} className={fieldCls}>
                      {['للمبتدئ تمامًا', 'طالب مدرسة', 'طالب جامعي', 'متخصص'].map((l) => <option key={l} value={l}>{l}</option>)}
                    </select>
                  </div>
                )}
                {studyMode === 'plan' && (
                  <div>
                    <label htmlFor="edu-study-days" className={labelCls}>مدة الخطة</label>
                    <select id="edu-study-days" value={studyDays} onChange={(e) => setStudyDays(Number(e.target.value))} className={fieldCls}>
                      {[3, 7, 14, 21, 30].map((d) => <option key={d} value={d}>{d} أيام</option>)}
                    </select>
                  </div>
                )}
                <button type="button" onClick={generateStudy} disabled={busy} className={`${primaryBtn} w-full justify-center`}><Icon name="BookOpen" size={14} /> {busy ? 'جارٍ التجهيز…' : 'جهّز المادة'}</button>
              </div>
            </section>
            <section className="min-w-0" aria-label="المادة التعليمية">
              {!studyOutput && !busy && (
                <div className="flex h-full min-h-[260px] flex-col items-center justify-center rounded-2xl border border-dashed border-white/[0.12] bg-white/[0.015] p-6 text-center">
                  <Icon name="BookOpen" size={34} className="text-slate-600" />
                  <p className="mt-3 text-[13px] font-bold text-slate-200">لا مادة بعد</p>
                  <p className="mt-1 max-w-sm text-[11px] leading-relaxed text-slate-500">اختر الأداة، املأ الموضوع أو الدرس، وستظهر المادة هنا قابلة للنسخ والتنزيل كملف.</p>
                </div>
              )}
              {!!studyOutput && (
                <div className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-[13px] font-extrabold text-white">{studyTitle}</span>
                    <button type="button" onClick={async () => { try { await navigator.clipboard.writeText(studyOutput); pushToast('نُسخت المادة', 'ok') } catch { pushToast('تعذّر النسخ في هذا المتصفح', 'warn') } }} className={ghostBtn}><Icon name="Copy" size={11} /> نسخ</button>
                    <button type="button" onClick={downloadStudy} className={ghostBtn}><Icon name="Download" size={11} /> تنزيل كملف</button>
                  </div>
                  <div className="mt-3 text-[12.5px] leading-7 text-slate-200">
                    <Markdown text={studyOutput} />
                  </div>
                </div>
              )}
            </section>
          </div>
        )}

        {tab === 'audio' && (
          <div className="mt-4 grid gap-4 lg:grid-cols-[360px_1fr]">
            <section className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4" aria-label="إعداد الملخص الصوتي">
              <h2 className="text-[13px] font-extrabold text-white">ملخص صوتي يُسمَع</h2>
              <div className="mt-3 space-y-3">
                <div>
                  <label htmlFor="edu-audio-topic" className={labelCls}>موضوع الملخص</label>
                  <input id="edu-audio-topic" value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="مثال: أسباب الثورة الفرنسية" className={fieldCls} />
                </div>
                <div>
                  <label htmlFor="edu-audio-source" className={labelCls}>نص الدرس (اختياري)</label>
                  <textarea id="edu-audio-source" value={sourceText} onChange={(e) => setSourceText(e.target.value)} rows={5} placeholder="الصق الدرس ليُلخّص صوتيًا منه…" className={`${fieldCls} resize-y`} />
                </div>
                <button type="button" onClick={generateAudio} disabled={busy} className={`${primaryBtn} w-full justify-center`}><Icon name="Mic" size={14} /> {busy ? 'جارٍ التجهيز…' : 'جهّز الملخص الصوتي'}</button>
                <p className="text-[10px] leading-relaxed text-slate-500">يُشغَّل النص بصوت المتصفح العربي فورًا — ولا يُنتج ملف MP3، لكن النص نفسه قابل للتنزيل.</p>
              </div>
            </section>
            <section className="min-w-0" aria-label="الملخص الصوتي">
              {!audioText && !busy && (
                <div className="flex h-full min-h-[260px] flex-col items-center justify-center rounded-2xl border border-dashed border-white/[0.12] bg-white/[0.015] p-6 text-center">
                  <Icon name="Volume2" size={34} className="text-slate-600" />
                  <p className="mt-3 text-[13px] font-bold text-slate-200">لا ملخص صوتي بعد</p>
                  <p className="mt-1 max-w-sm text-[11px] leading-relaxed text-slate-500">جهّز ملخصًا منطوقًا من أي موضوع أو درس واستمع إليه أثناء التنقل أو المراجعة.</p>
                </div>
              )}
              {!!audioText && (
                <div className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[12px] font-extrabold text-white">الملخص الصوتي</span>
                    <span className="ms-auto flex gap-1.5">
                      {speaking ? (
                        <button type="button" onClick={stopSpeech} className="inline-flex items-center gap-1.5 rounded-xl border border-rose-400/30 bg-rose-500/10 px-3 py-1.5 text-[11px] font-bold text-rose-200"><Icon name="Square" size={11} /> إيقاف</button>
                      ) : (
                        <button type="button" onClick={playAudio} className={primaryBtn}><Icon name="Play" size={12} /> تشغيل</button>
                      )}
                      <button type="button" onClick={async () => { await saveTextFile(audioText, fileName(topic || 'ملخص صوتي', 'txt'), 'text/plain;charset=utf-8'); pushToast('نُزّل نص الملخص الصوتي', 'ok') }} className={ghostBtn}><Icon name="Download" size={11} /> تنزيل النص</button>
                    </span>
                  </div>
                  <p className="mt-3 whitespace-pre-wrap text-[13px] leading-8 text-slate-200">{audioText}</p>
                </div>
              )}
            </section>
          </div>
        )}

        {tab === 'slides' && (
          <div className="mt-4 grid gap-4 lg:grid-cols-[360px_1fr]">
            <section className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4" aria-label="إعداد الشرائح">
              <h2 className="text-[13px] font-extrabold text-white">مجموعة شرائح من مصادرك</h2>
              <div className="mt-3 space-y-3">
                <div>
                  <label htmlFor="edu-slides-topic" className={labelCls}>موضوع العرض</label>
                  <input id="edu-slides-topic" value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="مثال: الجهاز الهضمي" className={fieldCls} />
                </div>
                <div>
                  <label htmlFor="edu-slides-source" className={labelCls}>المصدر (اختياري)</label>
                  <textarea id="edu-slides-source" value={sourceText} onChange={(e) => setSourceText(e.target.value)} rows={5} placeholder="الصق الدرس/المصدر ليُبنى العرض منه…" className={`${fieldCls} resize-y`} />
                </div>
                <button type="button" onClick={generateSlides} disabled={busy} className={`${primaryBtn} w-full justify-center`}><Icon name="Presentation" size={14} /> {busy ? 'جارٍ الإنشاء…' : 'أنشئ مجموعة الشرائح'}</button>
                <p className="text-[10px] leading-relaxed text-slate-500">يُبنى عرض كامل (عنوان، أقسام، خلاصة) يُعاين هنا ويُنزَّل كملف شرائح HTML يفتح في المتصفح ويُطبع PDF بشرائح منفصلة.</p>
              </div>
            </section>
            <section className="min-w-0" aria-label="معاينة الشرائح">
              {!slides.length && !busy && (
                <div className="flex h-full min-h-[260px] flex-col items-center justify-center rounded-2xl border border-dashed border-white/[0.12] bg-white/[0.015] p-6 text-center">
                  <Icon name="Presentation" size={34} className="text-slate-600" />
                  <p className="mt-3 text-[13px] font-bold text-slate-200">لا شرائح بعد</p>
                  <p className="mt-1 max-w-sm text-[11px] leading-relaxed text-slate-500">اكتب الموضوع أو الصق مصدرك وسيُنشأ عرض تقديمي كامل بالشرائح جاهزًا للعرض والتنزيل.</p>
                </div>
              )}
              {!!slides.length && slides[slideIndex] && (
                <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.025]">
                  <div className="flex aspect-[16/9] flex-col justify-center bg-[radial-gradient(ellipse_700px_400px_at_50%_0%,rgba(52,211,153,0.16),transparent_70%)] p-6 sm:p-10">
                    <span className="text-[11px] font-bold text-emerald-300">شريحة {slideIndex + 1} / {slides.length}</span>
                    <h3 className="mt-2 text-[22px] font-black leading-snug text-white sm:text-[28px]">{slides[slideIndex].title}</h3>
                    <ul className="mt-4 list-disc space-y-1.5 ps-5 text-[13px] leading-relaxed text-slate-200">
                      {slides[slideIndex].bullets.map((b, bi) => <li key={bi}>{b}</li>)}
                    </ul>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 border-t border-white/[0.07] p-3">
                    <button type="button" onClick={() => setSlideIndex((i) => Math.max(0, i - 1))} disabled={slideIndex === 0} className={ghostBtn}><Icon name="ArrowRight" size={11} /> السابق</button>
                    <button type="button" onClick={() => setSlideIndex((i) => Math.min(slides.length - 1, i + 1))} disabled={slideIndex >= slides.length - 1} className={ghostBtn}>التالي <Icon name="ArrowLeft" size={11} /></button>
                    <span className="ms-auto flex flex-wrap gap-1.5">
                      <button type="button" onClick={downloadSlidesHtml} className={primaryBtn}><Icon name="Download" size={12} /> تنزيل الشرائح HTML</button>
                      <button type="button" onClick={async () => { await saveTextFile(`# ${deckTitle || topic}\n\n${slides.map((s, i) => `## ${i + 1}. ${s.title}\n${(s.bullets || []).map((b) => `- ${b}`).join('\n')}`).join('\n\n')}\n`, fileName(deckTitle || topic || 'شرائح', 'md'), 'text/markdown;charset=utf-8'); pushToast('نُزّل مخطط الشرائح', 'ok') }} className={ghostBtn}>تنزيل المخطط</button>
                    </span>
                  </div>
                  <div className="flex gap-1.5 overflow-x-auto scroll-thin border-t border-white/[0.07] p-2">
                    {slides.map((s, i) => (
                      <button key={i} type="button" onClick={() => setSlideIndex(i)} aria-label={`الشريحة ${i + 1}: ${s.title}`} className={`w-32 shrink-0 truncate rounded-lg px-2 py-1.5 text-right text-[10px] font-bold transition ${i === slideIndex ? 'bg-emerald-400 text-[#052e22]' : 'bg-white/[0.04] text-slate-400 hover:bg-white/[0.09]'}`}>{i + 1}. {s.title}</button>
                    ))}
                  </div>
                </div>
              )}
            </section>
          </div>
        )}

        {tab === 'mindmap' && (
          <div className="mt-4 grid gap-4 lg:grid-cols-[360px_1fr]">
            <section className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4" aria-label="إعداد الخريطة الذهنية">
              <h2 className="text-[13px] font-extrabold text-white">خريطة ذهنية</h2>
              <div className="mt-3 space-y-3">
                <div>
                  <label htmlFor="edu-mind-topic" className={labelCls}>موضوع الخريطة</label>
                  <input id="edu-mind-topic" value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="مثال: الجهاز العصبي" className={fieldCls} />
                </div>
                <div>
                  <label htmlFor="edu-mind-source" className={labelCls}>المصدر (اختياري)</label>
                  <textarea id="edu-mind-source" value={sourceText} onChange={(e) => setSourceText(e.target.value)} rows={5} placeholder="الصق الدرس ليُرسم منه…" className={`${fieldCls} resize-y`} />
                </div>
                <button type="button" onClick={generateMindmap} disabled={busy} className={`${primaryBtn} w-full justify-center`}><Icon name="Brain" size={14} /> {busy ? 'جارٍ الرسم…' : 'ارسم الخريطة الذهنية'}</button>
                <p className="text-[10px] leading-relaxed text-slate-500">شجرة من ثلاثة مستويات تُرسم هنا وتُنزَّل كصورة SVG أو مخطط نصي.</p>
              </div>
            </section>
            <section className="min-w-0" aria-label="الخريطة الذهنية">
              {!mindmap && !busy && (
                <div className="flex h-full min-h-[260px] flex-col items-center justify-center rounded-2xl border border-dashed border-white/[0.12] bg-white/[0.015] p-6 text-center">
                  <Icon name="Brain" size={34} className="text-slate-600" />
                  <p className="mt-3 text-[13px] font-bold text-slate-200">لا خريطة بعد</p>
                  <p className="mt-1 max-w-sm text-[11px] leading-relaxed text-slate-500">أي موضوع أو درس يتحول إلى خريطة ذهنية متفرعة واضحة للحفظ والمراجعة.</p>
                </div>
              )}
              {!!mindmap && mindLayout && (
                <div className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-3">
                  <div ref={mindmapRef} className="overflow-x-auto scroll-thin rounded-xl bg-white/[0.02] p-2">
                    <svg viewBox={`0 0 ${mindLayout.width} ${mindLayout.height}`} className="min-w-[560px] w-full" role="img" aria-label={`خريطة ذهنية: ${mindmap.title}`} direction="ltr">
                      {mindLayout.links.map((l, i) => (
                        <path key={i} d={`M ${l.x1} ${l.y1} C ${l.x1 + 36} ${l.y1}, ${l.x2 - 36} ${l.y2}, ${l.x2} ${l.y2}`} fill="none" stroke="#475569" strokeWidth="2" />
                      ))}
                      {mindLayout.nodes.map((n, i) => (
                        <g key={i}>
                          <rect x={n.x} y={n.y - 17} width="202" height="34" rx="10" fill={['#059669', '#0284c7', '#9333ea', '#d97706'][n.depth] || '#059669'} />
                          <text x={n.x + 101} y={n.y + 4} textAnchor="middle" fill="#fff" fontSize="12" fontWeight="700">{n.title.length > 26 ? `${n.title.slice(0, 25)}…` : n.title}</text>
                        </g>
                      ))}
                    </svg>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    <button type="button" onClick={() => downloadSvg(mindmapRef, topic || 'خريطة ذهنية')} className={primaryBtn}><Icon name="Download" size={12} /> تنزيل SVG</button>
                    <button type="button" onClick={async () => { await saveTextFile(`# ${mindmap.title}\n\n${mindOutline(mindmap)}`, fileName(mindmap.title || 'خريطة ذهنية', 'md'), 'text/markdown;charset=utf-8'); pushToast('نُزّل المخطط النصي', 'ok') }} className={ghostBtn}>تنزيل مخطط نصي</button>
                  </div>
                </div>
              )}
            </section>
          </div>
        )}

        {tab === 'chart' && (
          <div className="mt-4 grid gap-4 lg:grid-cols-[360px_1fr]">
            <section className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4" aria-label="إعداد المخطط البياني">
              <h2 className="text-[13px] font-extrabold text-white">مخطط بياني</h2>
              <div className="mt-3 space-y-3">
                <div className="flex gap-1 rounded-xl border border-white/[0.08] bg-white/[0.02] p-1" role="group" aria-label="مصدر بيانات المخطط">
                  <button type="button" onClick={() => setChartSource('ai')} aria-pressed={chartSource === 'ai'} className={`flex-1 rounded-lg px-2 py-1.5 text-[11px] font-bold transition ${chartSource === 'ai' ? 'bg-emerald-400 text-[#052e22]' : 'text-slate-400 hover:text-white'}`}>بالذكاء الاصطناعي</button>
                  <button type="button" onClick={() => setChartSource('paste')} aria-pressed={chartSource === 'paste'} className={`flex-1 rounded-lg px-2 py-1.5 text-[11px] font-bold transition ${chartSource === 'paste' ? 'bg-emerald-400 text-[#052e22]' : 'text-slate-400 hover:text-white'}`}>بياناتي الخاصة</button>
                </div>
                <div>
                  <label htmlFor="edu-chart-title" className={labelCls}>عنوان المخطط</label>
                  <input id="edu-chart-title" value={chartTitle} onChange={(e) => setChartTitle(e.target.value)} placeholder="مثال: درجات الطلاب" className={fieldCls} />
                </div>
                {chartSource === 'ai' ? (
                  <>
                    <div>
                      <label htmlFor="edu-chart-topic" className={labelCls}>الموضوع</label>
                      <input id="edu-chart-topic" value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="مثال: عدد ساعات الدراسة لخمسة طلاب" className={fieldCls} />
                    </div>
                    <div>
                      <label htmlFor="edu-chart-source" className={labelCls}>بيانات/نص المصدر (اختياري)</label>
                      <textarea id="edu-chart-source" value={sourceText} onChange={(e) => setSourceText(e.target.value)} rows={4} placeholder="الصق أرقامًا أو جدولًا نصيًا…" className={`${fieldCls} resize-y`} />
                    </div>
                  </>
                ) : (
                  <div>
                    <label htmlFor="edu-chart-raw" className={labelCls}>البيانات (سطر لكل قيمة)</label>
                    <textarea id="edu-chart-raw" value={chartRaw} onChange={(e) => setChartRaw(e.target.value)} rows={6} placeholder={'أحمد، 85\nسارة، 92\nخالد، 78'} className={`${fieldCls} resize-y`} />
                    <p className="mt-1 text-[10px] text-slate-500">الصيغة: التسمية، القيمة — سطر لكل عمود.</p>
                  </div>
                )}
                <div>
                  <label htmlFor="edu-chart-unit" className={labelCls}>الوحدة (اختياري)</label>
                  <input id="edu-chart-unit" value={chartUnit} onChange={(e) => setChartUnit(e.target.value)} placeholder="مثال: درجة، طالب، ريال" className={fieldCls} />
                </div>
                <button type="button" onClick={generateChart} disabled={busy} className={`${primaryBtn} w-full justify-center`}><Icon name="BarChart3" size={14} /> {busy ? 'جارٍ الإنشاء…' : 'ارسم المخطط البياني'}</button>
              </div>
            </section>
            <section className="min-w-0" aria-label="المخطط البياني">
              {!chartBars.length && !busy && (
                <div className="flex h-full min-h-[260px] flex-col items-center justify-center rounded-2xl border border-dashed border-white/[0.12] bg-white/[0.015] p-6 text-center">
                  <Icon name="BarChart3" size={34} className="text-slate-600" />
                  <p className="mt-3 text-[13px] font-bold text-slate-200">لا مخطط بعد</p>
                  <p className="mt-1 max-w-sm text-[11px] leading-relaxed text-slate-500">حوّل أرقامك أو أي موضوع إلى مخطط أعمدة واضح قابل للتنزيل بصيغة SVG.</p>
                </div>
              )}
              {!!chartBars.length && (
                <div className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4">
                  <h3 className="text-center text-[14px] font-extrabold text-white">{chartTitle || 'مخطط بياني'}{chartUnit ? <span className="text-slate-400"> ({chartUnit})</span> : null}</h3>
                  <div ref={chartRef} className="mt-2 overflow-x-auto scroll-thin">
                    <svg viewBox="0 0 680 340" className="min-w-[540px] w-full" role="img" aria-label={`مخطط بياني: ${chartTitle}`} direction="ltr">
                      {[0, 0.25, 0.5, 0.75, 1].map((f) => {
                        const y = 280 - f * 220
                        return (
                          <g key={f}>
                            <line x1="50" y1={y} x2="650" y2={y} stroke="#1e293b" strokeWidth="1" />
                            <text x="44" y={y + 4} textAnchor="end" fill="#94a3b8" fontSize="10">{Math.round(chartMax * f)}</text>
                          </g>
                        )
                      })}
                      <line x1="50" y1="280" x2="650" y2="280" stroke="#475569" strokeWidth="2" />
                      {chartBars.map((b, i) => {
                        const slot = 600 / Math.max(1, chartBars.length)
                        const barW = Math.min(58, slot * 0.62)
                        const h = (Math.abs(b.value) / chartMax) * 220
                        const x = 50 + i * slot + (slot - barW) / 2
                        const y = b.value >= 0 ? 280 - h : 280
                        const fill = b.value >= 0 ? ['#34d399', '#38bdf8', '#a78bfa', '#fbbf24', '#fb7185', '#2dd4bf'][i % 6] : '#fb7185'
                        return (
                          <g key={i}>
                            <rect x={x} y={y} width={barW} height={Math.max(h, 2)} rx="5" fill={fill} />
                            <text x={x + barW / 2} y={b.value >= 0 ? y - 6 : y + h + 16} textAnchor="middle" fill="#e2e8f0" fontSize="12" fontWeight="700">{b.value}</text>
                            <text x={x + barW / 2} y="302" textAnchor="middle" fill="#cbd5e1" fontSize="11">{b.label.length > 16 ? `${b.label.slice(0, 15)}…` : b.label}</text>
                          </g>
                        )
                      })}
                    </svg>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    <button type="button" onClick={() => downloadSvg(chartRef, chartTitle || 'مخطط بياني')} className={primaryBtn}><Icon name="Download" size={12} /> تنزيل SVG</button>
                    <button type="button" onClick={async () => { await saveTextFile(`label,value\n${chartBars.map((b) => `"${String(b.label).replace(/"/g, '""')}",${b.value}`).join('\n')}\n`, fileName(chartTitle || 'مخطط بياني', 'csv'), 'text/csv;charset=utf-8'); pushToast('نُزّلت البيانات CSV', 'ok') }} className={ghostBtn}>تنزيل البيانات CSV</button>
                  </div>
                </div>
              )}
            </section>
          </div>
        )}

        {tab === 'reports' && (
          <div className="mt-4 grid gap-4 lg:grid-cols-[360px_1fr]">
            <section className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4" aria-label="إعداد التقرير">
              <h2 className="text-[13px] font-extrabold text-white">إنشاء تقرير <span className="ms-1 rounded-full bg-rose-500 px-1.5 py-0.5 text-[8px] font-black text-white">جديد</span></h2>
              <div className="mt-3 space-y-3">
                <div>
                  <label htmlFor="edu-report-type" className={labelCls}>نوع التقرير</label>
                  <select id="edu-report-type" value={reportType} onChange={(e) => setReportType(e.target.value)} className={fieldCls}>
                    {['بحثي', 'تحليلي', 'مدرسي', 'أعمال'].map((t) => <option key={t} value={t}>{t}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="edu-report-topic" className={labelCls}>موضوع التقرير</label>
                  <input id="edu-report-topic" value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="مثال: أثر الذكاء الاصطناعي في التعليم" className={fieldCls} />
                </div>
                <div>
                  <label htmlFor="edu-report-source" className={labelCls}>المصدر (اختياري)</label>
                  <textarea id="edu-report-source" value={sourceText} onChange={(e) => setSourceText(e.target.value)} rows={6} placeholder="الصق معلومات أو مراجع ليُبنى التقرير عليها…" className={`${fieldCls} resize-y`} />
                </div>
                <button type="button" onClick={generateReport} disabled={busy} className={`${primaryBtn} w-full justify-center`}><Icon name="FileText" size={14} /> {busy ? 'جارٍ كتابة التقرير…' : 'أنشئ التقرير'}</button>
                <p className="text-[10px] leading-relaxed text-slate-500">تقرير منظم بملخص تنفيذي وأقسام وتوصيات — يُنسخ أو يُنزَّل كملف Markdown.</p>
              </div>
            </section>
            <section className="min-w-0" aria-label="التقرير">
              {!reportText && !busy && (
                <div className="flex h-full min-h-[260px] flex-col items-center justify-center rounded-2xl border border-dashed border-white/[0.12] bg-white/[0.015] p-6 text-center">
                  <Icon name="FileText" size={34} className="text-slate-600" />
                  <p className="mt-3 text-[13px] font-bold text-slate-200">لا تقرير بعد</p>
                  <p className="mt-1 max-w-sm text-[11px] leading-relaxed text-slate-500">اختر نوع التقرير واكتب موضوعه (أو الصق مصدره) ليُكتب تقريرًا منظمًا جاهزًا.</p>
                </div>
              )}
              {!!reportText && (
                <div className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-[13px] font-extrabold text-white">{reportTitle}</span>
                    <button type="button" onClick={async () => { try { await navigator.clipboard.writeText(reportText); pushToast('نُسخ التقرير', 'ok') } catch { pushToast('تعذّر النسخ في هذا المتصفح', 'warn') } }} className={ghostBtn}><Icon name="Copy" size={11} /> نسخ</button>
                    <button type="button" onClick={async () => { await saveTextFile(`# ${reportTitle}\n\n${reportText}\n`, fileName(reportTitle, 'md'), 'text/markdown;charset=utf-8'); pushToast('نُزّل التقرير كملف', 'ok') }} className={ghostBtn}><Icon name="Download" size={11} /> تنزيل كملف</button>
                  </div>
                  <div className="mt-3 text-[12.5px] leading-7 text-slate-200">
                    <Markdown text={reportText} />
                  </div>
                </div>
              )}
            </section>
          </div>
        )}

        {!!sets.length && (
          <section className="mt-6" aria-label="مجموعات التعليم المحفوظة">
            <h2 className="text-[13px] font-extrabold text-white">مكتبة التعليم على جهازك</h2>
            <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {sets.map((s) => (
                <article key={s.id} className="flex items-center gap-2 rounded-2xl border border-white/[0.08] bg-white/[0.02] p-3">
                  <Icon name={s.kind === 'exam' ? 'ListChecks' : 'Layers'} size={16} className="shrink-0 text-emerald-300" />
                  <button type="button" onClick={() => openSet(s)} className="min-w-0 flex-1 text-right">
                    <span className="block truncate text-[12px] font-bold text-slate-100">{s.title}</span>
                    <span className="block text-[10px] text-slate-500">{s.kind === 'exam' ? 'اختبار/امتحان' : 'بطاقات'} · {new Date(s.at).toLocaleDateString('ar-EG-u-nu-latn')}</span>
                  </button>
                  <button type="button" onClick={() => persistSets(sets.filter((x) => x.id !== s.id))} aria-label={`حذف ${s.title}`} className="shrink-0 rounded-lg p-1.5 text-slate-500 transition hover:bg-rose-500/10 hover:text-rose-300"><Icon name="Trash2" size={13} /></button>
                </article>
              ))}
            </div>
          </section>
        )}
      </div>

      {!!questions.length && (
        <div className="edu-sheet" aria-hidden="true">
          <header style={{ border: '2px solid #111', padding: 14, textAlign: 'center', marginBottom: 16 }}>
            <h1 style={{ margin: '0 0 8px', fontSize: 22 }}>{examTitle || topic || 'امتحان'}</h1>
            <p style={{ fontSize: 13 }}>اسم الطالب: .................................... &nbsp; الصف: .......... &nbsp; التاريخ: ................ &nbsp; الدرجة: .......... / {questions.length}</p>
          </header>
          {questions.map((q, i) => (
            <section key={q.id} style={{ marginBottom: 18, pageBreakInside: 'avoid' }}>
              <h3 style={{ fontSize: 15, margin: '0 0 8px' }}>س{i + 1}: {q.question}</h3>
              {q.shape && <div style={{ width: 260, maxWidth: '80%', margin: '4px auto 10px' }}><ShapeFigure shape={q.shape} theme="print" /></div>}
              {q.type === 'open' ? (
                <div>{[0, 1, 2].map((n) => <div key={n} style={{ borderBottom: '1px solid #999', height: 30 }} />)}</div>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px 22px', fontSize: 14 }}>
                  {q.options.map((o, oi) => (
                    <div key={oi}><span style={{ display: 'inline-block', width: 12, height: 12, border: '1.5px solid #111', verticalAlign: -2 }} /> {LETTERS[oi] || oi + 1}- {o}</div>
                  ))}
                </div>
              )}
            </section>
          ))}
          <section style={{ pageBreakBefore: 'always' }}>
            <h2>مفتاح الإجابة (للمعلم — لا يطبع مع ورقة الطالب)</h2>
            <table style={{ borderCollapse: 'collapse', width: '100%', fontSize: 13 }}>
              <thead><tr><th style={{ border: '1px solid #333', padding: 6 }}>السؤال</th><th style={{ border: '1px solid #333', padding: 6 }}>الإجابة الصحيحة</th><th style={{ border: '1px solid #333', padding: 6 }}>التعليل</th></tr></thead>
              <tbody>
                {questions.map((q, i) => (
                  <tr key={q.id}>
                    <td style={{ border: '1px solid #333', padding: 6 }}>{i + 1}</td>
                    <td style={{ border: '1px solid #333', padding: 6 }}>{q.type === 'open' ? q.answer : `${LETTERS[q.answerIndex] || ''}- ${q.options[q.answerIndex] || q.answer}`}</td>
                    <td style={{ border: '1px solid #333', padding: 6 }}>{q.explanation}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>
      )}
    </div>
  )
}
