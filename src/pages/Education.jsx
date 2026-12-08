import { useEffect, useMemo, useRef, useState } from 'react'
import Icon from '../components/Icon'
import Markdown from '../components/Markdown'
import { EducationBoosters } from '../components/boosters/BuilderEduBoost'
import { detectVideoEffect } from '../lib/sectionBoosters'
import { buildWanWorkflow, composeWanPrompt, findVideoOutput, wanViewUrl, WAN_MODEL, WAN_NEGATIVE, WAN_STYLES, WAN_TEMPLATES, WAN_RESOLUTIONS, planLongVideo, buildLongScenes, LONG_PROFILES } from '../lib/videoStudio'
import { useApp } from '../hooks/useAppState'
import { ollamaChat, cloudChat, cloudVision, keyedCloudChat, comfyGenerate, comfyPing, fileToBase64 } from '../engine'
import EducationLab from '../components/EducationLab'
import VideoPlus from '../components/VideoPlus'
import { storage } from '../lib/storage'
import { estimateLongVideo } from '../lib/educationLab'
import { webResearch } from '../weblive'
import { saveTextFile, saveBlobFile } from '../fileExport'
import { db } from '../lib/db'
import JSZip from 'jszip'

const STORAGE_KEY = 'aios_education_sets_v1'
const LETTERS = ['أ', 'ب', 'ج', 'د', 'هـ']
const MIND_COLORS = ['#059669', '#0284c7', '#9333ea', '#d97706', '#e11d48', '#0891b2']
const SLIDE_THEMES = { emerald: '#10b981', ocean: '#0284c7', sunset: '#f97316', mono: '#64748b' }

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
const BANK_KEY = 'aios_edu_bank_v1'
const ATTEMPTS_KEY = 'aios_edu_attempts_v1'
const SRS_KEY = 'aios_edu_srs_v1'
const GOAL_KEY = 'aios_edu_goal_v1'
function loadJson(key, fallback) {
  try {
    const v = JSON.parse(localStorage.getItem(key) || 'null')
    return v ?? fallback
  } catch { return fallback }
}
function saveJson(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* quota */ }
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
    let type = ['mcq', 'tf', 'open', 'cloze', 'multi', 'match', 'order'].includes(raw?.type) ? raw.type : (fallbackType === 'mixed' ? 'mcq' : fallbackType)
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
    if (type === 'multi') {
      const idxs = (Array.isArray(raw.answerIndexes) ? raw.answerIndexes : []).filter((x) => Number.isInteger(x) && x >= 0 && x < options.length)
      if (options.length < 2 || !idxs.length) return null
      return { id: `q${i}`, type, question, options: options.slice(0, 6), answerIndexes: [...new Set(idxs)], answerIndex: idxs[0], answer: idxs.map((x) => options[x]).join('، '), explanation: String(raw?.explanation || '') }
    }
    if (type === 'match') {
      const pairs = (Array.isArray(raw.pairs) ? raw.pairs : []).map((p) => ({ left: String(p?.left || '').trim(), right: String(p?.right || '').trim() })).filter((p) => p.left && p.right)
      if (pairs.length < 2) return null
      const shuffledRights = pairs.map((p, pi) => ({ text: p.right, pair: pi })).sort(() => Math.random() - 0.5)
      return { id: `q${i}`, type, question, options: [], answerIndex: 0, answer: pairs.map((p) => `${p.left} ← ${p.right}`).join('؛ '), explanation: String(raw?.explanation || ''), pairs, shuffledRights }
    }
    if (type === 'order') {
      const items = (Array.isArray(raw.items) ? raw.items : []).map((x) => String(x).trim()).filter(Boolean)
      if (items.length < 3) return null
      const shuffledItems = items.map((text, oi) => ({ text, correctIndex: oi })).sort(() => Math.random() - 0.5)
      return { id: `q${i}`, type, question, options: [], answerIndex: 0, answer: items.join(' ← '), explanation: String(raw?.explanation || ''), items, shuffledItems }
    }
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
  { tags: ['3d', 'geometry'], make: (d) => {
    const s = ri(d === 'سهل' ? 2 : 4, d === 'صعب' ? 25 : 15)
    const vol = Math.random() < 0.55
    const correct = vol ? s * s * s : 6 * s * s
    return {
      question: vol ? `ما حجم مكعب طول حرفه ${s} سم؟` : `ما المساحة الكلية لسطح مكعب طول حرفه ${s} سم؟`,
      statement: (v) => `${vol ? 'حجم' : 'المساحة الكلية لسطح'} مكعب طول حرفه ${s} سم يساوي ${fmtNum(v)} ${vol ? 'سم³' : 'سم²'}.`,
      correct, unit: vol ? 'سم³' : 'سم²',
      explanation: vol ? `الحجم = الحرف³ = ${s}³ = ${correct} سم³.` : `المساحة الكلية = 6 × الحرف² = 6 × ${s * s} = ${correct} سم².`,
      shape: { kind: 'cube', side: s },
    }
  } },
  { tags: ['3d', 'geometry'], make: (d) => {
    const l = ri(d === 'سهل' ? 4 : 8, d === 'صعب' ? 30 : 18)
    const w = ri(3, Math.max(4, l - 1))
    const h = ri(2, d === 'صعب' ? 20 : 12)
    const vol = Math.random() < 0.55
    const correct = vol ? l * w * h : 2 * (l * w + l * h + w * h)
    return {
      question: vol ? `ما حجم متوازي مستطيلات أبعاده ${l} سم و${w} سم و${h} سم؟` : `ما المساحة الكلية لسطح متوازي مستطيلات أبعاده ${l} سم و${w} سم و${h} سم؟`,
      statement: (v) => `${vol ? 'حجم' : 'المساحة الكلية لسطح'} متوازي مستطيلات أبعاده ${l}×${w}×${h} سم يساوي ${fmtNum(v)} ${vol ? 'سم³' : 'سم²'}.`,
      correct, unit: vol ? 'سم³' : 'سم²',
      explanation: vol ? `الحجم = الطول × العرض × الارتفاع = ${l} × ${w} × ${h} = ${correct} سم³.` : `المساحة الكلية = 2 × (lw + lh + wh) = 2 × (${l * w} + ${l * h} + ${w * h}) = ${correct} سم².`,
      shape: { kind: 'cuboid', length: l, width: w, height: h },
    }
  } },
  { tags: ['3d', 'geometry'], make: (d) => {
    const r = ri(2, d === 'صعب' ? 20 : 12)
    const h = ri(3, d === 'صعب' ? 30 : 18)
    const vol = Math.random() < 0.6
    const correct = Math.round((vol ? 3.14 * r * r * h : 2 * 3.14 * r * (r + h)) * 100) / 100
    return {
      question: vol ? `ما حجم أسطوانة نصف قطر قاعدتها ${r} سم وارتفاعها ${h} سم؟ (π = 3.14)` : `ما المساحة الكلية لسطح أسطوانة نصف قطرها ${r} سم وارتفاعها ${h} سم؟ (π = 3.14)`,
      statement: (v) => `${vol ? 'حجم' : 'المساحة الكلية لسطح'} أسطوانة نصف قطرها ${r} سم وارتفاعها ${h} سم يساوي ${fmtNum(v)} ${vol ? 'سم³' : 'سم²'}.`,
      correct, unit: vol ? 'سم³' : 'سم²',
      explanation: vol ? `الحجم = π × نق² × الارتفاع = 3.14 × ${r}² × ${h} = ${fmtNum(correct)} سم³.` : `المساحة الكلية = 2π نق (نق + الارتفاع) = 2 × 3.14 × ${r} × (${r} + ${h}) = ${fmtNum(correct)} سم².`,
      shape: { kind: 'cylinder', radius: r, height: h },
    }
  } },
  { tags: ['3d', 'geometry'], make: (d) => {
    const r = ri(2, d === 'صعب' ? 18 : 12)
    const h = ri(3, d === 'صعب' ? 24 : 16)
    const correct = Math.round(((1 / 3) * 3.14 * r * r * h) * 100) / 100
    return {
      question: `ما حجم مخروط نصف قطر قاعدته ${r} سم وارتفاعه ${h} سم؟ (π = 3.14)`,
      statement: (v) => `حجم مخروط نصف قطر قاعدته ${r} سم وارتفاعه ${h} سم يساوي ${fmtNum(v)} سم³.`,
      correct, unit: 'سم³',
      explanation: `الحجم = (1/3) × π × نق² × الارتفاع = (1/3) × 3.14 × ${r}² × ${h} = ${fmtNum(correct)} سم³.`,
      shape: { kind: 'cone', radius: r, height: h },
    }
  } },
  { tags: ['3d', 'geometry'], make: (d) => {
    const r = ri(2, d === 'صعب' ? 15 : 10)
    const correct = Math.round(((4 / 3) * 3.14 * r * r * r) * 100) / 100
    return {
      question: `ما حجم كرة نصف قطرها ${r} سم؟ (π = 3.14)`,
      statement: (v) => `حجم كرة نصف قطرها ${r} سم يساوي ${fmtNum(v)} سم³.`,
      correct, unit: 'سم³',
      explanation: `الحجم = (4/3) × π × نق³ = (4/3) × 3.14 × ${r}³ = ${fmtNum(correct)} سم³.`,
      shape: { kind: 'sphere', radius: r },
    }
  } },
  { tags: ['function', 'arith'], make: () => {
    const a = pickArr([1, 2, 3, 4, 5, -1, -2])
    const b = ri(-5, 10)
    const bs = b >= 0 ? `+ ${b}` : `- ${Math.abs(b)}`
    const xs = [-2, -1, 0, 1, 2, 3]
    const xq = pickArr([2, 3, 4, 5])
    const correct = a * xq + b
    const pts = xs.map((x) => [x, a * x + b])
    return {
      question: `الدالة ص = ${a}س ${bs} ممثلة في الشكل المجاور. ما قيمة ص عندما س = ${xq}؟`,
      statement: (v) => `عندما س = ${xq} في الدالة ص = ${a}س ${bs} تكون ص = ${fmtNum(v)}.`,
      correct, unit: '',
      explanation: `ص = ${a} × ${xq} ${bs} = ${correct}.`,
      shape: { kind: 'function', points: pts },
    }
  } },
  { tags: ['word'], make: (d) => {
    const kind = pickArr(['shop', 'travel', 'share'])
    if (kind === 'shop') {
      const price = ri(3, d === 'صعب' ? 95 : 30)
      const qty = ri(2, d === 'صعب' ? 15 : 9)
      const total = price * qty
      const paid = pickArr([50, 100, 200, 500].filter((x) => x >= total)) || 500
      const correct = paid - total
      return {
        question: `اشترى سامي ${qty} دفاتر بسعر ${price} شيكل للدفتر الواحد، ودفع ${paid} شيكل. كم الباقي معه؟`,
        statement: (v) => `الباقي عند شراء ${qty} دفاتر بسعر ${price} شيكل والدفع بـ${paid} شيكل هو ${fmtNum(v)} شيكل.`,
        correct, unit: 'شيكل',
        explanation: `الثمن الكلي = ${qty} × ${price} = ${total} شيكل، والباقي = ${paid} − ${total} = ${correct} شيكل.`,
      }
    }
    if (kind === 'travel') {
      const speed = ri(40, d === 'صعب' ? 120 : 90)
      const time = ri(2, 6)
      const correct = speed * time
      return {
        question: `قطار يسير بسرعة ${speed} كم/ساعة. كم كيلومترًا يقطع في ${time} ساعات؟`,
        statement: (v) => `يقطع قطار بسرعة ${speed} كم/ساعة في ${time} ساعات مسافة ${fmtNum(v)} كم.`,
        correct, unit: 'كم',
        explanation: `المسافة = السرعة × الزمن = ${speed} × ${time} = ${correct} كم.`,
      }
    }
    const people = ri(3, 9)
    const per = ri(4, d === 'صعب' ? 25 : 15)
    const total = people * per
    return {
      question: `قُسّم مبلغ ${total} شيكل بالتساوي على ${people} أشخاص. كم نصيب كل شخص؟`,
      statement: (v) => `نصيب كل شخص عند تقسيم ${total} على ${people} يساوي ${fmtNum(v)} شيكل.`,
      correct: per, unit: 'شيكل',
      explanation: `${total} ÷ ${people} = ${per} شيكل لكل شخص.`,
    }
  } },
  { tags: ['arith', 'numberline'], make: () => {
    const min = ri(-10, 0)
    const max = min + ri(10, 20)
    const point = ri(min + 1, max - 1)
    return {
      question: 'ما العدد الممثل بالنقطة الحمراء على خط الأعداد؟',
      statement: (v) => `العدد الممثل بالنقطة على خط الأعداد (${min} إلى ${max}) هو ${fmtNum(v)}.`,
      correct: point, unit: '',
      explanation: `النقطة تقع عند العدد ${point} على خط الأعداد.`,
      shape: { kind: 'numberline', min, max, point },
    }
  } },
  { tags: ['arith', 'grid'], make: () => {
    const x = ri(1, 8); const y = ri(1, 8)
    const correctText = `(${x}، ${y})`
    const wrongs = new Set()
    let guard = 0
    while (wrongs.size < 3 && guard < 40) { guard += 1; const t = `(${ri(1, 9)}، ${ri(1, 9)})`; if (t !== correctText) wrongs.add(t) }
    return {
      question: 'ما إحداثيات النقطة الحمراء في الشكل؟ (س، ص)',
      statement: (v) => `إحداثيات النقطة الحمراء هي ${v}.`,
      correct: 0, correctText, rawOptions: [correctText, ...[...wrongs].slice(0, 3)], unit: '',
      explanation: `النقطة عند س = ${x} وص = ${y}، فإحداثياتها (${x}، ${y}).`,
      shape: { kind: 'grid', points: [[x, y]] },
    }
  } },
  { tags: ['arith'], make: (d) => {
    const kind = pickArr(['len', 'mass', 'time'])
    const v = ri(2, d === 'صعب' ? 25 : 12)
    if (kind === 'len') {
      const [val, from, to, correct] = pickArr([[v, 'م', 'سم', v * 100], [v * 100, 'سم', 'م', v], [v, 'كم', 'م', v * 1000], [v * 1000, 'م', 'كم', v]])
      return { question: `حوّل إلى ${to}: ${val} ${from} = كم ${to}؟`, statement: (val2) => `${val} ${from} يساوي ${fmtNum(val2)} ${to}.`, correct, unit: to, explanation: `${val} ${from} = ${correct} ${to}.` }
    }
    if (kind === 'mass') {
      const [val, from, to, correct] = pickArr([[v, 'كغ', 'غ', v * 1000], [v * 1000, 'غ', 'كغ', v]])
      return { question: `حوّل إلى ${to}: ${val} ${from} = كم ${to}؟`, statement: (val2) => `${val} ${from} يساوي ${fmtNum(val2)} ${to}.`, correct, unit: to, explanation: `${val} ${from} = ${correct} ${to}.` }
    }
    const [val, from, to, correct] = pickArr([[v, 'ساعة', 'دقيقة', v * 60], [v * 60, 'دقيقة', 'ثانية', v * 60], [v, 'دقيقة', 'ثانية', v * 60]])
    return { question: `حوّل إلى ${to}: ${val} ${from} = كم ${to}؟`, statement: (val2) => `${val} ${from} يساوي ${fmtNum(val2)} ${to}.`, correct, unit: to, explanation: `${val} ${from} = ${correct} ${to}.` }
  } },
  { tags: ['arith'], make: (d) => {
    if (Math.random() < 0.5) {
      const a = ri(1, 20); const diff = ri(2, d === 'صعب' ? 9 : 6); const n = ri(5, 12)
      const correct = a + (n - 1) * diff
      const first4 = [0, 1, 2, 3].map((i) => a + i * diff).join('، ')
      return { question: `متتالية حسابية حدودها: ${first4}، ... ما الحد رقم ${n}؟`, statement: (v) => `الحد رقم ${n} في المتتالية الحسابية ${first4}، ... هو ${fmtNum(v)}.`, correct, unit: '', explanation: `الحد النوني = الأول + (ن − 1) × الأساس = ${a} + (${n} − 1) × ${diff} = ${correct}.` }
    }
    const a = ri(2, 9); const r = pickArr([2, 3]); const n = ri(5, 8)
    const correct = a * (r ** (n - 1))
    const first4 = [0, 1, 2, 3].map((i) => a * (r ** i)).join('، ')
    return { question: `متتالية هندسية حدودها: ${first4}، ... ما الحد رقم ${n}؟`, statement: (v) => `الحد رقم ${n} في المتتالية الهندسية ${first4}، ... هو ${fmtNum(v)}.`, correct, unit: '', explanation: `الحد النوني = الأول × النسبة^(ن−1) = ${a} × ${r}^${n - 1} = ${correct}.` }
  } },
  { tags: ['rect', 'tri', 'geometry'], make: () => {
    const l = ri(6, 15); const w = ri(4, 10); const h = ri(3, 8)
    const correct = l * w + (l * h) / 2
    return {
      question: `شكل مركب: مستطيل طوله ${l} سم وارتفاعه ${w} سم، وفوقه مثلث قاعدته ${l} سم وارتفاعه ${h} سم، ويشتركان في القاعدة العلوية للمستطيل. ما المساحة الكلية؟`,
      statement: (v) => `المساحة الكلية للشكل المركب (مستطيل ${l}×${w} تعلوه مثلث قاعدته ${l} وارتفاعه ${h}) تساوي ${fmtNum(v)} سم².`,
      correct, unit: 'سم²',
      explanation: `مساحة المستطيل = ${l} × ${w} = ${l * w}، ومساحة المثلث = (${l} × ${h}) ÷ 2 = ${fmtNum((l * h) / 2)}، والمجموع = ${fmtNum(correct)} سم².`,
      shape: { kind: 'composite', length: l, width: w, triHeight: h },
    }
  } },
]

function generateMathQuestions(count, difficulty, pref, topicText) {
  const t = String(topicText || '')
  let pool = MATH_TEMPLATES
  if (/حجم|مجسم|أسطوان|اسطوان|مخروط|كره|كرة|مكعب/.test(t)) pool = MATH_TEMPLATES.filter((x) => x.tags.includes('3d'))
  else if (/دالة|داله/.test(t)) pool = MATH_TEMPLATES.filter((x) => x.tags.includes('function'))
  else if (/مسأله|مسألة|كلاميه|كلامية|حياتيه|حياتية/.test(t)) pool = MATH_TEMPLATES.filter((x) => x.tags.includes('word'))
  else if (/مثلث/.test(t)) pool = MATH_TEMPLATES.filter((x) => x.tags.includes('tri'))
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
  const R = Math.min(70, Math.max(44, r * 7))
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
        <polygon className="edu-shape-anim" points={pts.map((p) => p.join(',')).join(' ')} fill="rgba(52,211,153,0.12)" stroke="#34d399" strokeWidth="2.5" />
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
        <circle className="edu-shape-anim" cx={c.cx} cy={c.cy} r={c.R} fill="rgba(52,211,153,0.12)" stroke="#34d399" strokeWidth="2.5" />
        <line x1={c.cx} y1={c.cy} x2={c.cx + c.R} y2={c.cy} stroke="#34d399" strokeWidth="2" />
        <circle cx={c.cx} cy={c.cy} r="3" fill={pointFill} />
        <text x={c.cx + c.R / 2} y={c.cy - 8} textAnchor="middle" fill={sideFill} fontSize="13" fontWeight="700">نق = {c.r} سم</text>
      </svg>
    )
  }
  if (shape.kind === 'cube' || shape.kind === 'cuboid') {
    const l = shape.length || shape.side || 4
    const w = shape.width || shape.side || 4
    const h = shape.height || shape.side || 4
    const scale = Math.min(150 / l, 105 / w)
    const fw = Math.max(40, l * scale)
    const fh = Math.max(34, w * scale)
    const dx = 34; const dy = -30
    const x = (300 - fw - dx) / 2 + 10
    const y = (190 - fh - dy) / 2 + 18
    const c1 = [x, y]; const c2 = [x + fw, y]; const c3 = [x + fw, y + fh]; const c4 = [x, y + fh]
    const b1 = [x + dx, y + dy]; const b2 = [x + dx + fw, y + dy]; const b3 = [x + dx + fw, y + dy + fh]; const b4 = [x + dx, y + dy + fh]
    const poly = (pts) => pts.map((p) => p.join(',')).join(' ')
    return (
      <svg viewBox="0 0 300 190" className="mx-auto h-auto w-full max-w-[320px]" role="img" aria-label="شكل ثلاثي الأبعاد" direction="ltr">
        <polygon points={poly([c4, c3, b3, b4])} fill="rgba(52,211,153,0.20)" stroke="#34d399" strokeWidth="2" />
        <polygon points={poly([c2, c3, b3, b2])} fill="rgba(56,189,248,0.18)" stroke="#38bdf8" strokeWidth="2" />
        <polygon points={poly([c1, c2, b2, b1])} fill="rgba(167,139,250,0.18)" stroke="#a78bfa" strokeWidth="2" />
        <rect x={c1[0]} y={c1[1]} width={fw} height={fh} fill="rgba(52,211,153,0.10)" stroke="#34d399" strokeWidth="2.5" />
        <line x1={c1[0]} y1={c1[1]} x2={b1[0]} y2={b1[1]} stroke="#34d399" strokeWidth="2" />
        <line x1={c2[0]} y1={c2[1]} x2={b2[0]} y2={b2[1]} stroke="#34d399" strokeWidth="2" />
        <text x={x + fw / 2} y={c3[1] + 18} textAnchor="middle" fill={sideFill} fontSize="13" fontWeight="700">{l} سم</text>
        <text x={x - 8} y={y + fh / 2} textAnchor="middle" fill={sideFill} fontSize="13" fontWeight="700" transform={`rotate(-90 ${x - 8} ${y + fh / 2})`}>{w} سم</text>
        <text x={(c2[0] + b2[0]) / 2 + 4} y={(c2[1] + b2[1]) / 2 - 6} textAnchor="middle" fill={sideFill} fontSize="12" fontWeight="700">{h} سم</text>
      </svg>
    )
  }
  if (shape.kind === 'cylinder') {
    const c = circleLayout(shape)
    const H = Math.min(120, Math.max(48, (shape.height || 6) * 5))
    const topY = 95 - H / 2
    const botY = 95 + H / 2
    return (
      <svg viewBox="0 0 300 190" className="mx-auto h-auto w-full max-w-[320px]" role="img" aria-label="أسطوانة" direction="ltr">
        <path d={`M ${c.cx - c.R} ${topY} L ${c.cx - c.R} ${botY} A ${c.R} ${c.R * 0.32} 0 0 0 ${c.cx + c.R} ${botY} L ${c.cx + c.R} ${topY}`} fill="rgba(52,211,153,0.12)" stroke="#34d399" strokeWidth="2.5" />
        <ellipse cx={c.cx} cy={topY} rx={c.R} ry={c.R * 0.32} fill="rgba(56,189,248,0.20)" stroke="#38bdf8" strokeWidth="2" />
        <ellipse cx={c.cx} cy={botY} rx={c.R} ry={c.R * 0.32} fill="none" stroke="#34d399" strokeWidth="2" />
        <line x1={c.cx} y1={topY} x2={c.cx + c.R} y2={topY} stroke="#38bdf8" strokeWidth="2" />
        <text x={c.cx + c.R / 2} y={topY - 8} textAnchor="middle" fill={sideFill} fontSize="12" fontWeight="700">نق = {shape.radius} سم</text>
        <text x={c.cx + c.R + 18} y={95} textAnchor="middle" fill={sideFill} fontSize="12" fontWeight="700" transform={`rotate(-90 ${c.cx + c.R + 18} 95)`}>{shape.height} سم</text>
      </svg>
    )
  }
  if (shape.kind === 'cone') {
    const c = circleLayout(shape)
    return (
      <svg viewBox="0 0 300 190" className="mx-auto h-auto w-full max-w-[320px]" role="img" aria-label="مخروط" direction="ltr">
        <path d={`M ${c.cx} 42 L ${c.cx - c.R} 140 A ${c.R} ${c.R * 0.3} 0 0 0 ${c.cx + c.R} 140 Z`} fill="rgba(52,211,153,0.12)" stroke="#34d399" strokeWidth="2.5" />
        <ellipse cx={c.cx} cy="140" rx={c.R} ry={c.R * 0.3} fill="rgba(56,189,248,0.16)" stroke="#38bdf8" strokeWidth="2" />
        <line x1={c.cx} y1="42" x2={c.cx} y2="140" stroke="#38bdf8" strokeWidth="1.8" strokeDasharray="5 4" />
        <text x={c.cx - 10} y="92" textAnchor="end" fill={sideFill} fontSize="12" fontWeight="700">الارتفاع = {shape.height} سم</text>
        <text x={c.cx} y="168" textAnchor="middle" fill={sideFill} fontSize="12" fontWeight="700">نق = {shape.radius} سم</text>
      </svg>
    )
  }
  if (shape.kind === 'sphere') {
    const c = circleLayout(shape)
    return (
      <svg viewBox="0 0 300 190" className="mx-auto h-auto w-full max-w-[320px]" role="img" aria-label="كرة" direction="ltr">
        <circle className="edu-shape-anim" cx={c.cx} cy={c.cy} r={c.R} fill="rgba(52,211,153,0.12)" stroke="#34d399" strokeWidth="2.5" />
        <ellipse cx={c.cx} cy={c.cy} rx={c.R} ry={c.R * 0.3} fill="none" stroke="#38bdf8" strokeWidth="1.8" />
        <line x1={c.cx} y1={c.cy} x2={c.cx + c.R} y2={c.cy} stroke="#38bdf8" strokeWidth="2" />
        <text x={c.cx + c.R / 2} y={c.cy - 8} textAnchor="middle" fill={sideFill} fontSize="12" fontWeight="700">نق = {shape.radius} سم</text>
      </svg>
    )
  }
  if (shape.kind === 'function') {
    const pts = shape.points || []
    const ox = 150; const oy = 150; const sx = 30; const sy = 20
    const px = (x) => ox + x * sx
    const py = (y) => oy - y * sy
    const line = pts.map(([x, y]) => `${px(x)},${py(y)}`).join(' ')
    return (
      <svg viewBox="0 0 300 190" className="mx-auto h-auto w-full max-w-[320px]" role="img" aria-label="رسم دالة" direction="ltr">
        <line x1="18" y1={oy} x2="292" y2={oy} stroke="#64748b" strokeWidth="2" />
        <line x1={ox} y1="12" x2={ox} y2="182" stroke="#64748b" strokeWidth="2" />
        <text x="286" y={oy - 8} fill={pointFill} fontSize="12" fontWeight="700">س</text>
        <text x={ox + 8} y="24" fill={pointFill} fontSize="12" fontWeight="700">ص</text>
        <polyline points={line} fill="none" stroke="#34d399" strokeWidth="2.5" />
        {pts.map(([x, y], i) => (
          <g key={i}>
            <circle cx={px(x)} cy={py(y)} r="4" fill="#fb7185" />
            <text x={px(x) + 7} y={py(y) - 7} fill={sideFill} fontSize="11" fontWeight="700">{`(${x}، ${y})`}</text>
          </g>
        ))}
      </svg>
    )
  }
  if (shape.kind === 'numberline') {
    const { min, max, point } = shape
    const scale = 260 / Math.max(1, max - min)
    const x0 = 20
    const px = (v) => x0 + (v - min) * scale
    const ticks = []
    for (let v = min; v <= max; v += 1) ticks.push(v)
    return (
      <svg viewBox="0 0 300 190" className="mx-auto h-auto w-full max-w-[340px]" role="img" aria-label="خط أعداد" direction="ltr">
        <line x1="16" y1="95" x2="288" y2="95" stroke="#64748b" strokeWidth="2.5" />
        {ticks.map((v) => (
          <g key={v}>
            <line x1={px(v)} y1="88" x2={px(v)} y2="102" stroke="#64748b" strokeWidth="1.6" />
            <text x={px(v)} y="122" textAnchor="middle" fill={pointFill} fontSize="11">{v}</text>
          </g>
        ))}
        <circle cx={px(point)} cy="95" r="7" fill="#fb7185" stroke="#fff" strokeWidth="2" />
        <text x={px(point)} y="70" textAnchor="middle" fill="#fb7185" fontSize="13" fontWeight="800">؟</text>
      </svg>
    )
  }
  if (shape.kind === 'grid') {
    const ox = 52; const oy = 158; const unit = 25
    const lines = []
    for (let i = 0; i <= 9; i += 1) lines.push(<line key={`v${i}`} x1={ox + i * unit} y1="18" x2={ox + i * unit} y2={oy} stroke="#1e293b" strokeWidth="1" />)
    for (let j = 0; j <= 6; j += 1) lines.push(<line key={`h${j}`} x1={ox} y1={oy - j * unit} x2={ox + 9 * unit} y2={oy - j * unit} stroke="#1e293b" strokeWidth="1" />)
    return (
      <svg viewBox="0 0 300 190" className="mx-auto h-auto w-full max-w-[320px]" role="img" aria-label="شبكة إحداثيات" direction="ltr">
        {lines}
        <line x1={ox} y1={oy} x2={ox + 9 * unit} y2={oy} stroke="#64748b" strokeWidth="2" />
        <line x1={ox} y1={oy} x2={ox} y2="12" stroke="#64748b" strokeWidth="2" />
        <text x={ox + 9 * unit - 4} y={oy + 18} textAnchor="end" fill={pointFill} fontSize="12" fontWeight="700">س</text>
        <text x={ox + 10} y="20" fill={pointFill} fontSize="12" fontWeight="700">ص</text>
        {(shape.points || []).map(([x, y], i) => (
          <g key={i}>
            <circle cx={ox + x * unit} cy={oy - y * unit} r="6" fill="#fb7185" stroke="#fff" strokeWidth="2" />
            <text x={ox + x * unit} y={oy - y * unit - 10} textAnchor="middle" fill="#fb7185" fontSize="12" fontWeight="800">؟</text>
          </g>
        ))}
      </svg>
    )
  }
  if (shape.kind === 'composite') {
    const r = rectLayout({ length: shape.length, width: shape.width })
    const triH = Math.min(70, Math.max(30, (shape.triHeight || 4) * 9))
    const apexX = 150
    const points = `${r.x},${r.y + r.height} ${r.x + r.width},${r.y + r.height} ${r.x + r.width},${r.y} ${apexX},${r.y - triH} ${r.x},${r.y}`
    return (
      <svg viewBox="0 0 300 190" className="mx-auto h-auto w-full max-w-[320px]" role="img" aria-label="شكل مركب" direction="ltr">
        <polygon points={points} fill="rgba(52,211,153,0.12)" stroke="#34d399" strokeWidth="2.5" />
        <line x1={r.x} y1={r.y} x2={r.x + r.width} y2={r.y} stroke="#38bdf8" strokeWidth="2" />
        <line x1={apexX} y1={r.y - triH} x2={apexX} y2={r.y} stroke="#38bdf8" strokeWidth="1.8" strokeDasharray="5 4" />
        <text x={150} y={r.y + r.height + 18} textAnchor="middle" fill={sideFill} fontSize="13" fontWeight="700">{shape.length} سم</text>
        <text x={r.x - 8} y={r.y + r.height / 2} textAnchor="middle" fill={sideFill} fontSize="13" fontWeight="700" transform={`rotate(-90 ${r.x - 8} ${r.y + r.height / 2})`}>{shape.width} سم</text>
        <text x={apexX + 10} y={(r.y + r.y - triH) / 2} fill={sideFill} fontSize="12" fontWeight="700">{shape.triHeight} سم</text>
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
  if (shape.kind === 'cube' || shape.kind === 'cuboid') {
    const l = shape.length || shape.side || 4
    const w = shape.width || shape.side || 4
    const h = shape.height || shape.side || 4
    const scale = Math.min(150 / l, 105 / w)
    const fw = Math.max(40, l * scale)
    const fh = Math.max(34, w * scale)
    const dx = 34; const dy = -30
    const x = (300 - fw - dx) / 2 + 10
    const y = (190 - fh - dy) / 2 + 18
    const c1 = [x, y]; const c2 = [x + fw, y]; const c3 = [x + fw, y + fh]; const c4 = [x, y + fh]
    const b1 = [x + dx, y + dy]; const b2 = [x + dx + fw, y + dy]; const b3 = [x + dx + fw, y + dy + fh]; const b4 = [x + dx, y + dy + fh]
    const poly = (pts) => pts.map((p) => p.join(',')).join(' ')
    return `<svg class="shape" viewBox="0 0 300 190" direction="ltr"><polygon points="${poly([c4, c3, b3, b4])}" fill="rgba(5,150,105,0.10)" stroke="#059669" stroke-width="2"/><polygon points="${poly([c2, c3, b3, b2])}" fill="rgba(2,132,199,0.10)" stroke="#0284c7" stroke-width="2"/><polygon points="${poly([c1, c2, b2, b1])}" fill="rgba(147,51,234,0.10)" stroke="#9333ea" stroke-width="2"/><rect x="${c1[0]}" y="${c1[1]}" width="${fw}" height="${fh}" fill="rgba(5,150,105,0.08)" stroke="#059669" stroke-width="2.5"/><text x="${x + fw / 2}" y="${c3[1] + 18}" text-anchor="middle" fill="#065f46" font-size="13" font-weight="bold">${l} سم</text><text x="${(c2[0] + b2[0]) / 2 + 4}" y="${(c2[1] + b2[1]) / 2 - 6}" text-anchor="middle" fill="#065f46" font-size="12" font-weight="bold">${h} سم</text></svg>`
  }
  if (shape.kind === 'cylinder') {
    const c = circleLayout(shape)
    const H = Math.min(120, Math.max(48, (shape.height || 6) * 5))
    const topY = 95 - H / 2
    const botY = 95 + H / 2
    return `<svg class="shape" viewBox="0 0 300 190" direction="ltr"><path d="M ${c.cx - c.R} ${topY} L ${c.cx - c.R} ${botY} A ${c.R} ${c.R * 0.32} 0 0 0 ${c.cx + c.R} ${botY} L ${c.cx + c.R} ${topY}" fill="rgba(5,150,105,0.08)" stroke="#059669" stroke-width="2.5"/><ellipse cx="${c.cx}" cy="${topY}" rx="${c.R}" ry="${c.R * 0.32}" fill="rgba(2,132,199,0.10)" stroke="#0284c7" stroke-width="2"/><text x="${c.cx + c.R / 2}" y="${topY - 8}" text-anchor="middle" fill="#065f46" font-size="12" font-weight="bold">نق = ${shape.radius} سم</text></svg>`
  }
  if (shape.kind === 'cone') {
    const c = circleLayout(shape)
    return `<svg class="shape" viewBox="0 0 300 190" direction="ltr"><path d="M ${c.cx} 42 L ${c.cx - c.R} 140 A ${c.R} ${c.R * 0.3} 0 0 0 ${c.cx + c.R} 140 Z" fill="rgba(5,150,105,0.08)" stroke="#059669" stroke-width="2.5"/><line x1="${c.cx}" y1="42" x2="${c.cx}" y2="140" stroke="#0284c7" stroke-width="1.8" stroke-dasharray="5 4"/><text x="${c.cx - 10}" y="92" text-anchor="end" fill="#065f46" font-size="12" font-weight="bold">الارتفاع = ${shape.height} سم</text><text x="${c.cx}" y="168" text-anchor="middle" fill="#065f46" font-size="12" font-weight="bold">نق = ${shape.radius} سم</text></svg>`
  }
  if (shape.kind === 'sphere') {
    const c = circleLayout(shape)
    return `<svg class="shape" viewBox="0 0 300 190" direction="ltr"><circle cx="${c.cx}" cy="${c.cy}" r="${c.R}" fill="rgba(5,150,105,0.08)" stroke="#059669" stroke-width="2.5"/><ellipse cx="${c.cx}" cy="${c.cy}" rx="${c.R}" ry="${c.R * 0.3}" fill="none" stroke="#0284c7" stroke-width="1.8"/><text x="${c.cx + c.R / 2}" y="${c.cy - 8}" text-anchor="middle" fill="#065f46" font-size="12" font-weight="bold">نق = ${shape.radius} سم</text></svg>`
  }
  if (shape.kind === 'function') {
    const pts = shape.points || []
    const ox = 150; const oy = 150; const sx = 30; const sy = 20
    const px = (x) => ox + x * sx
    const py = (y) => oy - y * sy
    const line = pts.map(([x, y]) => `${px(x)},${py(y)}`).join(' ')
    const dots = pts.map(([x, y]) => `<circle cx="${px(x)}" cy="${py(y)}" r="4" fill="#e11d48"/><text x="${px(x) + 7}" y="${py(y) - 7}" fill="#065f46" font-size="11" font-weight="bold">(${x}، ${y})</text>`).join('')
    return `<svg class="shape" viewBox="0 0 300 190" direction="ltr"><line x1="18" y1="${oy}" x2="292" y2="${oy}" stroke="#64748b" stroke-width="2"/><line x1="${ox}" y1="12" x2="${ox}" y2="182" stroke="#64748b" stroke-width="2"/><polyline points="${line}" fill="none" stroke="#059669" stroke-width="2.5"/>${dots}</svg>`
  }
  if (shape.kind === 'numberline') {
    const { min, max, point } = shape
    const scale = 260 / Math.max(1, max - min)
    const x0 = 20
    const px = (v) => x0 + (v - min) * scale
    let ticks = ''
    for (let v = min; v <= max; v += 1) ticks += `<line x1="${px(v)}" y1="88" x2="${px(v)}" y2="102" stroke="#64748b" stroke-width="1.6"/><text x="${px(v)}" y="122" text-anchor="middle" fill="#111827" font-size="11">${v}</text>`
    return `<svg class="shape" viewBox="0 0 300 190" direction="ltr"><line x1="16" y1="95" x2="288" y2="95" stroke="#64748b" stroke-width="2.5"/>${ticks}<circle cx="${px(point)}" cy="95" r="7" fill="#e11d48" stroke="#fff" stroke-width="2"/><text x="${px(point)}" y="70" text-anchor="middle" fill="#e11d48" font-size="13" font-weight="bold">؟</text></svg>`
  }
  if (shape.kind === 'grid') {
    const ox = 52; const oy = 158; const unit = 25
    let grid = ''
    for (let i = 0; i <= 9; i += 1) grid += `<line x1="${ox + i * unit}" y1="18" x2="${ox + i * unit}" y2="${oy}" stroke="#cbd5e1" stroke-width="1"/>`
    for (let j = 0; j <= 6; j += 1) grid += `<line x1="${ox}" y1="${oy - j * unit}" x2="${ox + 9 * unit}" y2="${oy - j * unit}" stroke="#cbd5e1" stroke-width="1"/>`
    const dots = (shape.points || []).map(([x, y]) => `<circle cx="${ox + x * unit}" cy="${oy - y * unit}" r="6" fill="#e11d48" stroke="#fff" stroke-width="2"/><text x="${ox + x * unit}" y="${oy - y * unit - 10}" text-anchor="middle" fill="#e11d48" font-size="12" font-weight="bold">؟</text>`).join('')
    return `<svg class="shape" viewBox="0 0 300 190" direction="ltr">${grid}<line x1="${ox}" y1="${oy}" x2="${ox + 9 * unit}" y2="${oy}" stroke="#64748b" stroke-width="2"/><line x1="${ox}" y1="${oy}" x2="${ox}" y2="12" stroke="#64748b" stroke-width="2"/>${dots}</svg>`
  }
  if (shape.kind === 'composite') {
    const r = rectLayout(shape)
    const triH = Math.min(70, Math.max(30, (shape.triHeight || 4) * 9))
    const points = `${r.x},${r.y + r.height} ${r.x + r.width},${r.y + r.height} ${r.x + r.width},${r.y} 150,${r.y - triH} ${r.x},${r.y}`
    return `<svg class="shape" viewBox="0 0 300 190" direction="ltr"><polygon points="${points}" fill="rgba(5,150,105,0.08)" stroke="#059669" stroke-width="2.5"/><text x="150" y="${r.y + r.height + 18}" text-anchor="middle" fill="#065f46" font-size="13" font-weight="bold">${shape.length} سم</text><text x="162" y="${(r.y + r.y - triH) / 2}" fill="#065f46" font-size="12" font-weight="bold">${shape.triHeight} سم</text></svg>`
  }
  return ''
}

function buildExamHtml(title, questions, scalePx = 16) {
  const qHtml = questions.map((q, i) => {
    let body = ''
    if (q.type === 'open') {
      body = '<div class="lines"><div></div><div></div><div></div></div>'
    } else if (q.type === 'match') {
      body = `<div class="opts"><div>${(q.pairs || []).map((p, pi) => `<div>${pi + 1}- ${esc(p.left)}</div>`).join('')}</div><div>${(q.shuffledRights || []).map((r, ri) => `<div>${String.fromCharCode(65 + ri)}- ${esc(r.text)}</div>`).join('')}</div></div><p class="small">صِل كل عنصر في العمود الأول بما يقابله في الثاني.</p>`
    } else if (q.type === 'order') {
      body = `<ol>${(q.shuffledItems || []).map((it) => `<li>${esc(it.text)} <span class="small">( )</span></li>`).join('')}</ol><p class="small">رتّب الأحداث بالأرقام الصحيحة.</p>`
    } else {
      body = `<div class="opts">${q.options.map((o, oi) => `<div><span class="box"></span> ${esc(LETTERS[oi] || oi + 1)}- ${esc(o)}</div>`).join('')}</div>`
    }
    return `<section class="q"><h3>س${i + 1}: ${esc(q.question)}</h3>${q.shape ? shapeSvgString(q.shape) : ''}${body}</section>`
  }).join('')
  const keyHtml = questions.map((q, i) => {
    const correct = q.type === 'open' || q.type === 'match' || q.type === 'order' ? q.answer : q.type === 'multi' ? (q.answerIndexes || []).map((x) => `${LETTERS[x] || ''}- ${q.options[x] || ''}`).join('، ') : `${LETTERS[q.answerIndex] || ''}- ${q.options[q.answerIndex] || q.answer}`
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
.q h3 { font-size:1.05em; margin:0 0 8px; }
.shape { width:260px; max-width:80%; display:block; margin:6px auto 10px; }
.opts { display:grid; grid-template-columns:1fr 1fr; gap:6px 22px; font-size:0.95em; }
.box { display:inline-block; width:12px; height:12px; border:1.5px solid #111; vertical-align:-2px; }
.lines div { border-bottom:1px solid #999; height:30px; }
table { border-collapse:collapse; width:100%; font-size:13px; }
th,td { border:1px solid #333; padding:6px 8px; text-align:right; vertical-align:top; }
.keypage { page-break-before:always; }
.small { color:#444; font-size:0.8em; }
</style></head><body style="font-size:${scalePx}px">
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

function pptxPara(text, size, bold, color, bullet) {
  const fill = color ? `<a:solidFill><a:srgbClr val="${color}"/></a:solidFill>` : ''
  return `<a:p><a:pPr marL="171450" indent="-171450"${bullet ? '><a:buChar char="•"/></a:pPr>' : '><a:buNone/></a:pPr>'}<a:r><a:rPr lang="ar-SA" sz="${size}"${bold ? ' b="1"' : ''}>${fill}</a:rPr><a:t>${esc(text)}</a:t></a:r></a:p>`
}

function pptxSlideXml(slide, idx, total, accent) {
  const bullets = (slide.bullets || []).map((b) => pptxPara(b, 2200, false, '1E293B', true)).join('')
  const titlePara = pptxPara(slide.title, 3600, true, '0F172A', false)
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr><p:sp><p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="457200" y="274638"/><a:ext cx="10972800" cy="1100000"/></a:xfrm></p:spPr><p:txBody><a:bodyPr wrap="square"><a:normAutofit/></a:bodyPr><a:lstStyle/>${titlePara}</p:txBody></p:sp><p:sp><p:nvSpPr><p:cNvPr id="3" name="Accent"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="457200" y="1450000"/><a:ext cx="10972800" cy="90000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="${accent}"/></a:solidFill><a:ln><a:noFill/></a:ln></p:spPr></p:sp><p:sp><p:nvSpPr><p:cNvPr id="4" name="Body"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="457200" y="1750000"/><a:ext cx="10972800" cy="4400000"/></a:xfrm></p:spPr><p:txBody><a:bodyPr wrap="square"><a:normAutofit/></a:bodyPr><a:lstStyle/>${bullets}</p:txBody></p:sp><p:sp><p:nvSpPr><p:cNvPr id="5" name="PageNum"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="10500000" y="6400000"/><a:ext cx="900000" cy="300000"/></a:xfrm></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/>${pptxPara(`${idx + 1} / ${total}`, 1400, false, '64748B', false)}</p:txBody></p:sp></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`
}

async function buildPptxBlob(slides, title, theme = 'emerald') {
  const accent = (SLIDE_THEMES[theme] || SLIDE_THEMES.emerald).replace('#', '').toUpperCase()
  const zip = new JSZip()
  const slideOverrides = slides.map((_, i) => `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`).join('')
  zip.file('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/><Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/><Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>${slideOverrides}</Types>`)
  zip.file('_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>`)
  zip.file('docProps/core.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${esc(title || 'عرض تقديمي')}</dc:title><dc:creator>AIOS Education</dc:creator></cp:coreProperties>`)
  zip.file('docProps/app.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>AIOS Education</Application><Slides>${slides.length}</Slides></Properties>`)
  const slideIdList = slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${2 + i}"/>`).join('')
  zip.file('ppt/presentation.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:notesMasterIdLst/><p:sldIdLst>${slideIdList}</p:sldIdLst><p:sldSz cx="12192000" cy="6858000" type="screen16x9"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`)
  const presRels = [`<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>`,
    ...slides.map((_, i) => `<Relationship Id="rId${2 + i}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${i + 1}.xml"/>`),
    `<Relationship Id="rId${2 + slides.length}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="theme/theme1.xml"/>`].join('')
  zip.file('ppt/_rels/presentation.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${presRels}</Relationships>`)
  zip.file('ppt/slideMasters/slideMaster1.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle><a:lvl1pPr algn="r"><a:defRPr sz="3600"/></a:lvl1pPr></p:titleStyle><p:bodyStyle><a:lvl1pPr algn="r"><a:defRPr sz="2200"/></a:lvl1pPr></p:bodyStyle><p:otherStyle><a:lvl1pPr algn="r"><a:defRPr sz="1800"/></a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>`)
  zip.file('ppt/slideMasters/_rels/slideMaster1.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/></Relationships>`)
  zip.file('ppt/slideLayouts/slideLayout1.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:sldLayout type="blank" preserve="1" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld name="Blank"><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`)
  zip.file('ppt/slideLayouts/_rels/slideLayout1.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/></Relationships>`)
  zip.file('ppt/theme/theme1.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="AIOS"><a:themeElements><a:clrScheme name="AIOS"><a:dk1><a:srgbClr val="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="1F497D"/></a:dk2><a:lt2><a:srgbClr val="EEECE1"/></a:lt2><a:accent1><a:srgbClr val="${accent}"/></a:accent1><a:accent2><a:srgbClr val="4F81BD"/></a:accent2><a:accent3><a:srgbClr val="9BBB59"/></a:accent3><a:accent4><a:srgbClr val="8064A2"/></a:accent4><a:accent5><a:srgbClr val="4BACC6"/></a:accent5><a:accent6><a:srgbClr val="F79646"/></a:accent6><a:hlink><a:srgbClr val="0000FF"/></a:hlink><a:folHlink><a:srgbClr val="800080"/></a:folHlink></a:clrScheme><a:fontScheme name="Office"><a:majorFont><a:latin typeface="Calibri"/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/></a:minorFont></a:fontScheme><a:fmtScheme name="Office"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`)
  slides.forEach((s, i) => {
    zip.file(`ppt/slides/slide${i + 1}.xml`, pptxSlideXml(s, i, slides.length, accent))
    zip.file(`ppt/slides/_rels/slide${i + 1}.xml.rels`, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/></Relationships>`)
  })
  return await zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' })
}

function buildRevisionHtml(title, questions) {
  const items = questions.map((q, i) => {
    const a = q.type === 'open' || q.type === 'match' || q.type === 'order' ? q.answer : q.type === 'multi' ? (q.answerIndexes || []).map((x) => q.options[x]).join('، ') : (q.options[q.answerIndex] || q.answer)
    return `<section class="q"><h3>س${i + 1}: ${esc(q.question)}</h3>${q.shape ? shapeSvgString(q.shape) : ''}<details open><summary>الإجابة</summary><p class="a">${esc(a)}</p>${q.explanation ? `<p class="e">${esc(q.explanation)}</p>` : ''}</details></section>`
  }).join('')
  return `<!doctype html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>${esc(title)} — نشرة مراجعة</title>
<style>
@page { margin: 14mm; }
body { font-family: Tahoma, Arial, sans-serif; color:#111; margin:0; font-size:16px; }
h1 { text-align:center; border:2px solid #111; padding:12px; }
.q { margin:0 0 16px; page-break-inside:avoid; }
.q h3 { font-size:1.05em; margin:0 0 6px; }
details { border:1px solid #059669; border-radius:10px; padding:10px 14px; background:#ecfdf5; }
summary { cursor:pointer; font-weight:bold; color:#065f46; }
.a { font-weight:bold; margin:8px 0 4px; }
.e { color:#334155; margin:0; }
.shape { width:260px; max-width:80%; display:block; margin:6px auto 10px; }
</style></head><body>
<h1>نشرة مراجعة — ${esc(title)}</h1>
<p>أسئلة سريعة بإجاباتها: راجع كل سؤال وحاول الإجابة قبل فتح إجابته.</p>
${items}
</body></html>`
}

function buildSlidesHtml(title, slides, theme = 'emerald') {
  const accent = SLIDE_THEMES[theme] || SLIDE_THEMES.emerald
  const slidesHtml = slides.map((s, i) => `
<section class="slide" data-slide>
  <div class="num">${i + 1} / ${slides.length}</div>
  <h1>${esc(s.title)}</h1>
  <ul>${(s.bullets || []).map((b) => `<li>${esc(b)}</li>`).join('')}</ul>
  ${s.notes ? `<div class="notes">ملاحظات المقدّم: ${esc(s.notes)}</div>` : ''}
</section>`).join('')
  return `<!doctype html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} — شرائح</title>
<style>
* { box-sizing: border-box; }
body { margin:0; font-family: Tahoma, Arial, sans-serif; background:#070a12; color:#f1f5f9; }
.deck { height:100vh; height:100dvh; overflow-y:auto; scroll-snap-type:y mandatory; }
.slide { min-height:100vh; min-height:100dvh; scroll-snap-align:start; display:flex; flex-direction:column; justify-content:center; padding:6vh 8vw; background:radial-gradient(ellipse 700px 400px at 50% 0%, ${accent}30, transparent 70%), #0b0f16; border-bottom:1px solid rgba(255,255,255,.08); }
.slide h1 { font-size:clamp(26px,5vw,52px); margin:0 0 22px; line-height:1.25; }
.slide ul { font-size:clamp(16px,2.4vw,24px); line-height:1.9; margin:0; padding-right:22px; }
.num { color:${accent}; font-size:13px; font-weight:bold; margin-bottom:14px; }
.notes { margin-top:18px; font-size:clamp(13px,1.6vw,18px); color:#cbd5e1; border-right:4px solid ${accent}; padding:10px 14px; background:rgba(255,255,255,.04); border-radius:10px; line-height:1.8; }
.controls { position:fixed; bottom:14px; left:14px; display:flex; gap:8px; z-index:5; }
.controls button { background:${accent}; color:#fff; border:0; border-radius:10px; padding:8px 14px; font-weight:bold; cursor:pointer; font-family:inherit; }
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
  const [duelMode, setDuelMode] = useState(false)
  const [webSources, setWebSources] = useState(false)
  const [pomo, setPomo] = useState({ phase: 'work', secLeft: 25 * 60, running: false })
  const [examMinutes, setExamMinutes] = useState(0)
  const [silentMode, setSilentMode] = useState(() => { try { return localStorage.getItem('aios_edu_silent') === '1' } catch { return false } })
  const [qMarks, setQMarks] = useState(1)
  const [chapters, setChapters] = useState('')
  const [numStyle, setNumStyle] = useState('western')
  const [eduLang, setEduLang] = useState('ar')
  const [printScale, setPrintScale] = useState('md')
  const [printMode, setPrintMode] = useState('exam')
  const [bank, setBank] = useState(() => loadJson(BANK_KEY, []))
  const [attempts, setAttempts] = useState(() => loadJson(ATTEMPTS_KEY, []))
  const [dailyGoal, setDailyGoal] = useState(() => loadJson(GOAL_KEY, 20))
  const [srs, setSrs] = useState(() => loadJson(SRS_KEY, {}))
  const [dueOnly, setDueOnly] = useState(false)
  const [audioMode, setAudioMode] = useState('summary')
  const [slideTheme, setSlideTheme] = useState('emerald')
  const [timelineEvents, setTimelineEvents] = useState([])
  const [timelineTitle, setTimelineTitle] = useState('')
  const [vennData, setVennData] = useState(null)
  const [execSummary, setExecSummary] = useState('')
  const [weakText, setWeakText] = useState('')
  const [eduImage, setEduImage] = useState('')
  const [multiPicks, setMultiPicks] = useState({})
  const [matchPicks, setMatchPicks] = useState({})
  const [matchSelLeft, setMatchSelLeft] = useState(null)
  const [orderPicks, setOrderPicks] = useState({})
  const [importText, setImportText] = useState('')
  const savedAttemptRef = useRef(false)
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

  useEffect(() => {
    if (!pomo.running) return undefined
    const t = setInterval(() => {
      setPomo((p) => {
        if (p.secLeft <= 1) {
          try { if ('Notification' in window && Notification.permission === 'granted') new Notification('انتهت جلسة المذاكرة', { body: p.phase === 'work' ? 'خذ استراحة 5 دقائق' : 'عد للمذاكرة' }) } catch { /* ignore */ }
          return { phase: p.phase === 'work' ? 'break' : 'work', secLeft: p.phase === 'work' ? 5 * 60 : 25 * 60, running: false }
        }
        return { ...p, secLeft: p.secLeft - 1 }
      })
    }, 1000)
    return () => clearInterval(t)
  }, [pomo.running])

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

  const askVisionEdu = async (prompt, b64) => {
    if (settings.provider === 'local' && settings.localModel) {
      return await ollamaChat({
        model: settings.localModel,
        messages: [{ role: 'user', content: prompt, images: [b64] }],
        temperature: 0.3,
        numCtx: Math.max(settings.numCtx || 8192, 16384),
      })
    }
    return cloudVision({ prompt, imageUrls: [`data:image/png;base64,${b64}`] })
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
    setMultiPicks({}); setMatchPicks({}); setMatchSelLeft(null); setOrderPicks({}); setPrintMode('exam')
    savedAttemptRef.current = false
  }

  const generateExam = (diffOverride) => {
    const skipModel = eduMode === 'math' || (eduMode === 'auto' && isMathTopic(`${topic} ${sourceText}`))
    return runGenerate('يُنشئ الاختبار والأسئلة…', async () => {
    const topicText = topic.trim()
    const source = sourceText.trim()
    if (!topicText && !source) { pushToast('اكتب موضوع الاختبار أو الصق نص الدرس أولاً', 'warn'); return }
    const useMath = eduMode === 'math' || (eduMode === 'auto' && isMathTopic(`${topicText} ${source}`))
    const effDiff = diffOverride || difficulty
    if (useMath) {
      const generated = generateMathQuestions(qCount, effDiff, qType, topicText || source)
      if (!generated.length) throw new Error('تعذّر توليد أسئلة رياضيات — جرّب عددًا أقل أو مستوى آخر')
      setQuestions(generated)
      setExamTitle(topicText ? `اختبار رياضيات: ${topicText}`.slice(0, 90) : 'اختبار رياضيات وهندسة')
      resetPlayer()
      pushToast(`أُنشئ ${generated.length} سؤال رياضيات/هندسة بأشكال وحسابات دقيقة`, 'ok')
      return
    }
    const typeLabel = QUESTION_TYPES.find((t) => t.id === qType)?.label || qType
    const system = 'أنت مدرس خبير يضع اختبارات تفاعلية دقيقة بالعربية. أعد JSON فقط بلا أي نص خارجي بهذا الشكل حصرًا:\n{"title":"عنوان الاختبار","questions":[{"type":"mcq","question":"...","options":["خيار١","خيار٢","خيار٣","خيار٤"],"answerIndex":0,"explanation":"تعليل قصير"},{"type":"tf","question":"...","options":["صح","خطأ"],"answerIndex":0,"explanation":"تعليل"},{"type":"cloze","question":"... أكمل: الفراغ ...","options":["أ","ب","ج","د"],"answerIndex":1,"explanation":"تعليل"},{"type":"open","question":"...","answer":"الإجابة النموذجية","explanation":"معيار تصحيح مختصر"}]}\nقواعد: إجابات صحيحة واحدة ومؤكدة، تعليل لكل سؤال، لا أسئلة مكررة، رتّب من الأسهل إلى الأصعب عند اختيار "متدرج". العدد المطلوب لكل دفعة مكتوب في الطلب. أنواع إضافية مسموحة عند ملاءمتها: "multi" مع حقل answerIndexes (مصفوفة أرقام الخيارات الصحيحة)، و"match" مع حقل pairs على شكل [{"left":"...","right":"..."}]، و"order" مع حقل items مرتبة بالترتيب الصحيح.'
    const baseUser = [
      `الموضوع: ${topicText || '(من النص المرفق)'}`,
      `نوع الأسئلة: ${typeLabel}`,
      `المستوى: ${effDiff}`,
      source ? `نص الدرس/المصدر — ابنِ الأسئلة منه حصرًا:\n${source.slice(0, 12000)}` : 'ابنِ أسئلة عامة صحيحة حول الموضوع.',
      webNotes ? `نتائج بحث ويب حقيقية — اعتمدها واذكر مصدرها:\n${webNotes.slice(0, 5000)}` : '',
      chapters.trim() ? `الفصول المطلوبة حصرًا: ${chapters.trim()}` : '',
      eduLang === 'en' ? 'Write all questions, options and explanations in English.' : '',
    ].filter(Boolean).join('\n\n')
    let webNotes = ''
    if (webSources && topicText) {
      try { const wr = await webResearch(topicText); if (wr?.notes) webNotes = wr.notes } catch { /* البحث اختياري */ }
    }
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

  const generateStudy = (levelOverride) => runGenerate('يُجهّز مادة التعلم…', async () => {
    const topicText = topic.trim()
    let source = sourceText.trim()
    const level = levelOverride || studyLevel
    if (studyMode === 'url') {
      const url = (source || topicText).trim()
      if (!/^https?:\/\//i.test(url)) { pushToast('الصق رابط صفحة ويب كامل (يبدأ بـ https) في خانة النص أو الموضوع', 'warn'); return }
      const res = await webResearch(url)
      if (!res?.notes) throw new Error('تعذّر قراءة الصفحة — جرّب رابطًا آخر أو الصق النص يدويًا')
      source = `[محتوى الصفحة: ${res.title}]\n${res.notes}`
    }
    let system = 'أنت مدرس عربي ممتاز. اكتب بالعربية الفصحى المبسطة بتنسيق Markdown (عناوين وقوائم). لا تخترع معلومات غير موجودة في النص إن وُجد نص مصدر.'
    let user = ''
    let title = topicText || 'مادة تعلم'
    if (studyMode === 'summarize') {
      if (!source) { pushToast('الصق نص الدرس في خانة «نص الدرس/المصدر» أولاً', 'warn'); return }
      user = `لخّص النص التالي في: عنوان، ملخص في 3-5 أسطر، نقاط رئيسية مرقمة، مصطلحات مهمة مع تعريف كل منها، و3 أسئلة مراجعة سريعة بإجاباتها أسفل مخفية في قسم «الإجابات».\n\nالنص:\n${source.slice(0, 16000)}`
      title = topicText || 'ملخص الدرس'
    } else if (studyMode === 'explain') {
      if (!topicText && !source) { pushToast('اكتب ما تريد شرحه أولاً', 'warn'); return }
      user = `اشرح الموضوع التالي بمستوى «${level}»: ابدأ بفكرة واحدة بسيطة، ثم شرح متدرج بأمثلة واقعية، ثم أخطاء شائعة يجب تجنبها، ثم تمرين قصير واحد مع حله في النهاية.\n\nالموضوع: ${topicText}${source ? `\n\nاعتمد على النص:\n${source.slice(0, 12000)}` : ''}`
    } else if (studyMode === 'compare') {
      if (!topicText) { pushToast('اكتب الموضوعين مفصولين بـ «ضد» — مثال: التمثيل الضوئي ضد التنفس الخلوي', 'warn'); return }
      user = `قارن بين الموضوعين التاليين في جدول Markdown واضح (وجوه المقارنة: التعريف، الآلية أو الخصائص، الأهمية، أوجه التشابه، أوجه الاختلاف)، ثم فقرة خلاصة قصيرة.\n\nالموضوعان: ${topicText}${source ? `\n\nاعتمد على النص:\n${source.slice(0, 12000)}` : ''}`
      title = `مقارنة: ${topicText}`
    } else if (studyMode === 'glossary') {
      if (!topicText && !source) { pushToast('اكتب الموضوع أو الصق النص أولاً', 'warn'); return }
      user = `استخرج مسرد مصطلحات من الموضوع/النص التالي في جدول Markdown بعمودين: المصطلح | التعريف المبسط. اختر أهم 8-15 مصطلحًا بلا تكرار.\n\nالموضوع: ${topicText}${source ? `\n\nالنص:\n${source.slice(0, 14000)}` : ''}`
      title = topicText || 'مسرد المصطلحات'
    } else if (studyMode === 'questions') {
      if (!source) { pushToast('الصق نص الدرس أولاً لتوليد أسئلة فهم منه', 'warn'); return }
      const text = await callAI(
        'أنت مدرس يضع أسئلة فهم من نص. أعد JSON فقط بلا أي نص خارجي:\n{"title":"أسئلة فهم","questions":[{"type":"mcq","question":"...","options":["أ","ب","ج","د"],"answerIndex":0,"explanation":"تعليل"}]}\nعدد الأسئلة: 5 اختيار متعدد فقط، من النص حصرًا.',
        `النص:\n${source.slice(0, 14000)}`,
      )
      const qs = normalizeQuestions(parseJsonObject(text), 'mcq').filter((q) => q.type === 'mcq')
      if (qs.length < 3) throw new Error(`لم تُنتج أسئلة فهم كافية. ردّ النموذج بدأ بـ: ${String(text || '').slice(0, 150) || 'فارغ'}`)
      setQuestions(qs)
      setExamTitle(topicText ? `أسئلة فهم: ${topicText}`.slice(0, 90) : 'أسئلة فهم من النص')
      resetPlayer()
      setTab('exam')
      pushToast(`جهزت ${qs.length} أسئلة فهم — جرّبها في تبويب الاختبارات`, 'ok')
      return
    } else if (studyMode === 'termplan') {
      if (!topicText) { pushToast('اكتب مواد الخطة (افصل بينها بفاصلة) أولاً', 'warn'); return }
      user = `ضع خطة فصل دراسية كاملة لمدة ${studyDays} أسبوع للمواد التالية: ${topicText}. اعرضها جدول Markdown بأعمدة: الأسبوع | المواد والمهام | مراجعة | اختبار نهاية الأسبوع. وزّع المواد بالتناوب، وخصص الأسبوع الأخير للمراجعة الشاملة والاختبار المحاكي. المستوى: ${level}.`
      title = `خطة فصل: ${topicText}`
    } else if (studyMode === 'url') {
      user = `اشرح ولخّص محتوى الصفحة التالية في درس منظم: عنوان، فكرة رئيسية في فقرة، نقاط رئيسية، مصطلحات مهمة، و3 أسئلة مراجعة سريعة.\n\n${source.slice(0, 14000)}`
      title = topicText || 'درس من رابط'
    } else if (studyMode === 'cram') {
      if (!topicText && !source) { pushToast('اكتب المادة أو الصق الدرس أولاً لخطة ليلة الامتحان', 'warn'); return }
      user = `ضع خطة مراجعة ليلة الامتحان (ليلة واحدة مركزة) من المادة التالية: أهم النقاط التي لا تُفوَّت مرتبة بالأولوية، أخطاء شائعة يجب تجنبها، أسئلة متوقعة بإجاباتها المختصرة، وجدول زمني بالساعات لليلة.\n\nالموضوع: ${topicText}${source ? `\n\nالمادة:\n${source.slice(0, 14000)}` : ''}`
      title = topicText ? `مراجعة ليلة الامتحان: ${topicText}` : 'مراجعة ليلة الامتحان'
    } else {
      if (!topicText) { pushToast('اكتب موضوع خطة المذاكرة أولاً', 'warn'); return }
      user = `ضع خطة مذاكرة عملية لمدة ${studyDays} يوم لموضوع: ${topicText}، بمستوى ${level}. لكل يوم: هدف اليوم، مهام محددة بوقت تقريبي، وطريقة تحقق قصيرة (اختبار ذاتي). رتّبها من الأساسيات إلى التطبيقات، وخصص اليوم الأخير للمراجعة الشاملة واختبار محاكاة.`
      title = `خطة مذاكرة: ${topicText}`
    }
    const text = await callAI(system, user)
    if (!String(text || '').trim()) throw new Error('ردّ النموذج فارغًا — حاول مرة أخرى')
    setStudyOutput(String(text))
    setStudyTitle(title)
    pushToast('جهزت المادة', 'ok')
  })

  const quickQuizFromStudy = () => runGenerate('يُنشئ الاختبار السريع…', async () => {
    const src = (studyOutput || sourceText).trim()
    if (!src) { pushToast('جهّز مادة أولًا أو الصق نص الدرس', 'warn'); return }
    const text = await callAI(
      'أنت مدرس يضع اختبارًا سريعًا. أعد JSON فقط بلا أي نص خارجي:\n{"title":"اختبار سريع","questions":[{"type":"mcq","question":"...","options":["أ","ب","ج","د"],"answerIndex":0,"explanation":"تعليل"}]}\n٥ أسئلة اختيار متعدد فقط من المادة.',
      `المادة:\n${src.slice(0, 14000)}`,
    )
    const qs = normalizeQuestions(parseJsonObject(text), 'mcq').filter((q) => q.type === 'mcq')
    if (qs.length < 3) throw new Error('لم تُنتج أسئلة كافية — حاول مرة أخرى')
    setQuestions(qs.slice(0, 5))
    setExamTitle(`اختبار سريع: ${topic.trim() || 'من النص'}`.slice(0, 90))
    resetPlayer()
    setTab('exam')
    pushToast(`جهز اختبار سريع من ${Math.min(5, qs.length)} أسئلة`, 'ok')
  })

  const generateEduImage = () => runGenerate('يولّد الصورة التوضيحية على جهازك…', async () => {
    const promptText = (topic.trim() || studyTitle || 'رسم توضيحي تعليمي')
    const ok = await comfyPing().catch(() => false)
    if (!ok) { pushToast('ComfyUI غير متصل على جهازك — شغّله أولًا (راجع مركز الاتصال والتشخيص) ثم أعد المحاولة', 'warn'); return }
    const url = await comfyGenerate(`clear educational illustration about ${promptText}, labeled diagram style, clean background`, { signal: abortRef.current?.signal })
    setEduImage(url)
    pushToast('وُلّدت الصورة التوضيحية بموديل جهازك المحلي', 'ok')
  })

  const ocrFromImage = async (file) => {
    if (!file) return
    if (settings.provider !== 'local') { pushToast('استخراج النص من الصورة يحتاج نموذج رؤية محليًا (Ollama) — بدّل المحرك إلى «محلي» أولًا', 'warn'); return }
    if (!settings.localModel) { pushToast('اختر نموذج Ollama أولًا من الإعدادات', 'warn'); return }
    setBusy(true)
    setBusyLabel('يقرأ النص من الصورة…')
    setErrorText('')
    try {
      const objectUrl = URL.createObjectURL(file)
      const b64 = await fileToBase64(objectUrl)
      URL.revokeObjectURL(objectUrl)
      const text = await ollamaChat({
        model: settings.localModel,
        messages: [{ role: 'user', content: 'استخرج كل النص المكتوب في هذه الصورة حرفيًا كما هو، بلا أي تعليق أو شرح إضافي.', images: [b64] }],
        temperature: 0.1,
        numCtx: 8192,
      })
      if (!String(text || '').trim()) throw new Error('لم يُقرأ أي نص — جرّب صورة أوضح أو نموذجًا يدعم الرؤية')
      setSourceText(String(text).trim())
      pushToast('استُخرج النص — راجعه في خانة المصدر ثم جهّز المادة', 'ok')
    } catch (err) {
      pushToast(`تعذّر قراءة الصورة: ${err?.message || 'خطأ'} — تأكد أن النموذج المحلي يدعم الصور (مثل gemma4-omni)`, 'warn')
    } finally {
      setBusy(false)
    }
  }

  const saveCurrentSet = (kind) => {
    if (kind === 'exam' && !questions.length) return
    if (kind === 'cards' && !cards.length) return
    const entry = kind === 'exam'
      ? { id: uid(), kind, title: examTitle || topic || 'اختبار', at: Date.now(), payload: { title: examTitle, questions } }
      : { id: uid(), kind, title: topic || 'بطاقات حفظ', at: Date.now(), payload: { cards } }
    persistSets([entry, ...sets])
    db.upsert('eduSets', entry, entry.id).catch(() => {})
    pushToast('حُفظ في مكتبة التعليم (جهازك وحسابك إن سجّلت الدخول)', 'ok')
  }

  const sharePayload = async (obj) => {
    try {
      const b64 = btoa(unescape(encodeURIComponent(JSON.stringify(obj))))
      const url = `${window.location.origin}${window.location.pathname}#/education?share=${b64}`
      await navigator.clipboard.writeText(url)
      pushToast('نُسخ رابط المشاركة', 'ok')
    } catch { pushToast('تعذّر نسخ الرابط في هذا المتصفح', 'warn') }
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
    const exported = numStyle === 'eastern'
      ? questions.map((q) => ({ ...q, question: dn(q.question), options: (q.options || []).map(dn), answer: dn(q.answer), explanation: dn(q.explanation) }))
      : questions
    const scalePx = printScale === 'lg' ? 18 : printScale === 'sm' ? 14 : 16
    await saveTextFile(buildExamHtml(examTitle || topic || 'امتحان', exported, scalePx), fileName(examTitle || topic || 'امتحان', 'html'), 'text/html;charset=utf-8')
    pushToast('نُزّل ملف الامتحان (جاهز للطباعة مع مفتاح إجابة في آخره)', 'ok')
  }

  const downloadStudy = async () => {
    if (!studyOutput) return
    await saveTextFile(`# ${studyTitle}\n\n${studyOutput}\n`, fileName(studyTitle, 'md'), 'text/markdown;charset=utf-8')
    pushToast('نُزّلت المادة كملف Markdown', 'ok')
  }

  const score = useMemo(() => questions.reduce((sum, q, i) => {
    if (q.type === 'open') return sum + (openSelf[i] ? 1 : 0)
    if (q.type === 'multi') {
      const picks = new Set(multiPicks[i] || [])
      const targets = q.answerIndexes || []
      return sum + (picks.size === targets.length && targets.every((x) => picks.has(x)) ? 1 : 0)
    }
    if (q.type === 'match' || q.type === 'order') return sum + (answers[i] === 1 ? 1 : 0)
    return sum + (answers[i] === q.answerIndex ? 1 : 0)
  }, 0), [questions, answers, openSelf, multiPicks])

  const duelScores = useMemo(() => {
    const per = [0, 0]
    questions.forEach((q, i) => {
      let ok = false
      if (q.type === 'open') ok = !!openSelf[i]
      else if (q.type === 'multi') { const p = new Set(multiPicks[i] || []); const tg = q.answerIndexes || []; ok = p.size === tg.length && tg.every((x) => p.has(x)) }
      else if (q.type === 'match' || q.type === 'order') ok = answers[i] === 1
      else ok = answers[i] === q.answerIndex
      if (ok) per[i % 2] += 1
    })
    return per
  }, [questions, answers, openSelf, multiPicks])

  const wrongQuestions = useMemo(() => questions.filter((q, i) => {
    if (q.type === 'open') return !openSelf[i]
    if (q.type === 'multi') { const p = new Set(multiPicks[i] || []); const tg = q.answerIndexes || []; return !(p.size === tg.length && tg.every((x) => p.has(x))) }
    if (q.type === 'match' || q.type === 'order') return answers[i] !== 1
    return answers[i] !== q.answerIndex
  }), [questions, answers, openSelf, multiPicks])

  const current = questions[qIndex]
  const clock = `${String(Math.floor(elapsed / 60)).padStart(2, '0')}:${String(elapsed % 60).padStart(2, '0')}`
  const dn = (s) => (numStyle === 'eastern' ? String(s ?? '').replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[+d]) : String(s ?? ''))
  const totalMarks = questions.length * qMarks
  const points = score * qMarks
  const remainSec = examMinutes > 0 ? Math.max(0, examMinutes * 60 - elapsed) : null
  const remainClock = remainSec == null ? null : `${String(Math.floor(remainSec / 60)).padStart(2, '0')}:${String(remainSec % 60).padStart(2, '0')}`

  useEffect(() => {
    if (examMinutes > 0 && questions.length && !finished && elapsed >= examMinutes * 60) setFinished(true)
  }, [elapsed, examMinutes, questions.length, finished])

  useEffect(() => {
    if (!finished || !questions.length || savedAttemptRef.current) return
    savedAttemptRef.current = true
    const wrong = questions.filter((q, i) => {
      if (q.type === 'open') return !openSelf[i]
      if (q.type === 'multi') { const p = new Set(multiPicks[i] || []); const tg = q.answerIndexes || []; return !(p.size === tg.length && tg.every((x) => p.has(x))) }
      if (q.type === 'match' || q.type === 'order') return answers[i] !== 1
      return answers[i] !== q.answerIndex
    }).map((q) => q.question)
    const entry = { id: uid(), at: Date.now(), title: examTitle || topic || 'اختبار', total: questions.length, correct: score, durationSec: elapsed, wrong }
    const next = [entry, ...attempts].slice(0, 100)
    setAttempts(next)
    saveJson(ATTEMPTS_KEY, next)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finished])

  useEffect(() => {
    let cancelled = false
    db.selectAll('eduSets', {}, { order: '-updatedAt' }).then((rows) => {
      if (cancelled || !Array.isArray(rows) || !rows.length) return
      setSets((prev) => {
        const byId = new Map(prev.map((s) => [s.id, s]))
        for (const row of rows) {
          const existing = byId.get(row.id)
          if (!existing || (Date.parse(row.updatedAt || row.at || 0) >= Date.parse(existing.updatedAt || existing.at || 0))) byId.set(row.id, row)
        }
        const merged = [...byId.values()].sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, 30)
        saveJson(STORAGE_KEY, merged)
        return merged
      })
    }).catch(() => {})
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    try {
      const m = window.location.hash.match(/[?&]share=([^&]+)/)
      if (!m) return
      const obj = JSON.parse(decodeURIComponent(escape(atob(m[1]))))
      if (obj.kind === 'exam' && Array.isArray(obj.questions) && obj.questions.length) {
        setQuestions(obj.questions)
        setExamTitle(obj.title || 'امتحان مشارك')
        resetPlayer()
        setTab('exam')
        pushToast('فُتح الامتحان المشارك', 'ok')
      } else if (obj.kind === 'cards' && Array.isArray(obj.cards) && obj.cards.length) {
        setCards(obj.cards)
        setCardIndex(0)
        setCardFlipped(false)
        setTab('cards')
        pushToast('فُتحت البطاقات المشاركة', 'ok')
      }
    } catch { /* رابط مشاركة غير صالح */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const chooseOption = (optIdx) => {
    if (!current || revealed[qIndex]) return
    setAnswers((a) => ({ ...a, [qIndex]: optIdx }))
    if (!silentMode) setRevealed((r) => ({ ...r, [qIndex]: true }))
  }

  const nextQuestion = () => {
    if (qIndex >= questions.length - 1) setFinished(true)
    else { setQIndex(qIndex + 1) }
  }

  const checkMulti = () => { if (!silentMode) setRevealed((r) => ({ ...r, [qIndex]: true })) }

  const checkMatch = () => {
    if (!current) return
    const picks = matchPicks[qIndex] || {}
    const ok = (current.pairs || []).every((p, pi) => picks[pi] === (current.shuffledRights || []).findIndex((r) => r.pair === pi))
    setAnswers((a) => ({ ...a, [qIndex]: ok ? 1 : 0 }))
    if (!silentMode) setRevealed((r) => ({ ...r, [qIndex]: true }))
  }

  const checkOrder = () => {
    if (!current) return
    const seq = orderPicks[qIndex] || []
    const ok = seq.length === (current.items || []).length && seq.every((v, i) => v === i)
    setAnswers((a) => ({ ...a, [qIndex]: ok ? 1 : 0 }))
    if (!silentMode) setRevealed((r) => ({ ...r, [qIndex]: true }))
  }

  const speakText = (text) => {
    if (!('speechSynthesis' in window)) { pushToast('التلقيم الصوتي غير متاح في هذا المتصفح', 'warn'); return }
    try { window.speechSynthesis.cancel() } catch { /* ignore */ }
    const utterance = new SpeechSynthesisUtterance(String(text || ''))
    utterance.lang = 'ar-SA'
    utterance.rate = 0.95
    const voice = window.speechSynthesis.getVoices().find((v) => String(v.lang || '').toLowerCase().startsWith('ar'))
    if (voice) utterance.voice = voice
    utterance.onend = () => setSpeaking(false)
    utterance.onerror = () => setSpeaking(false)
    setSpeaking(true)
    window.speechSynthesis.speak(utterance)
  }

  const makeVariantB = () => {
    if (!questions.length) return
    const variant = shuffleArr(questions.map((q) => {
      const copy = { ...q }
      if (q.type === 'mcq' || q.type === 'cloze') {
        const order = shuffleArr(q.options.map((_, oi) => oi))
        copy.options = order.map((oi) => q.options[oi])
        copy.answerIndex = order.indexOf(q.answerIndex)
      } else if (q.type === 'multi') {
        const order = shuffleArr(q.options.map((_, oi) => oi))
        copy.options = order.map((oi) => q.options[oi])
        copy.answerIndexes = (q.answerIndexes || []).map((x) => order.indexOf(x))
        copy.answerIndex = copy.answerIndexes[0]
      } else if (q.type === 'match') {
        copy.shuffledRights = shuffleArr((q.pairs || []).map((p, pi) => ({ text: p.right, pair: pi })))
      } else if (q.type === 'order') {
        copy.shuffledItems = shuffleArr((q.items || []).map((text, oi) => ({ text, correctIndex: oi })))
      }
      return copy
    }))
    setQuestions(variant)
    setExamTitle((t) => {
      const letters = ['أ', 'ب', 'ج', 'د', 'هـ']
      const cur = String(t || 'اختبار')
      const m = cur.match(/ — نموذج ([أبجد])$/)
      const base = cur.replace(/ — نموذج [أبجد]$/, '')
      const next = m ? letters[(letters.indexOf(m[1]) + 1) % letters.length] : 'ب'
      return `${base} — نموذج ${next}`
    })
    resetPlayer()
    pushToast('أُنشئ نموذج ب مختلف الترتيب والخيارات', 'ok')
  }

  const addToBank = () => {
    if (!questions.length) return
    const existing = new Set(bank.map((x) => x.question))
    const fresh = questions.filter((q) => !existing.has(q.question))
    if (!fresh.length) { pushToast('كل أسئلة الاختبار موجودة أصلًا في البنك', 'warn'); return }
    const next = [...fresh.map((q) => ({ ...q, id: uid() })), ...bank].slice(0, 500)
    setBank(next)
    saveJson(BANK_KEY, next)
    pushToast(`أُضيف ${fresh.length} سؤالًا إلى بنك الأسئلة (الإجمالي ${next.length})`, 'ok')
  }

  /* بطاقات إكمال فورية من النص الملصق (بلا نموذج): يحذف أطول كلمة في كل جملة طويلة ويجعلها الإجابة */
  const clozeCardsFromText = () => {
    const text = String(sourceText || '').trim()
    if (!text) { pushToast('الصق نص الدرس أولاً في حقل «نص الدرس» أعلاه', 'warn'); return }
    const sentences = text.replace(/\s+/g, ' ').split(/(?<=[.!؟?])\s+/).map((s) => s.trim()).filter((s) => s.length >= 40)
    const out = []
    for (const s of sentences) {
      const words = s.split(/\s+/).filter((w) => w.replace(/[^\p{L}\p{N}]/gu, '').length >= 5)
      if (!words.length) continue
      const target = [...words].sort((a, b) => b.length - a.length)[0]
      const answer = target.replace(/[^\p{L}\p{N}]/gu, '')
      if (!answer) continue
      out.push({ id: uid(), front: s.replace(target, '……'), back: answer })
    }
    if (!out.length) { pushToast('النص قصير — الصق فقرات أطول (جمل من 40 حرفًا فأكثر)', 'warn'); return }
    const list = out.slice(0, 60)
    setCards(list); setCardIndex(0); setCardFlipped(false); setKnownIds([]); setUnknownIds([])
    pushToast(`أُنشئت ${list.length} بطاقة إكمال فورية من نصك (بلا نموذج)`, 'ok')
  }

  const exportBankCsv = async () => {
    if (!bank.length) return
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const rows = [['السؤال', 'الخيارات', 'الإجابة الصحيحة', 'النوع', 'التعليل']]
    for (const q of bank) {
      const answer = q.type === 'multi' ? (q.answerIndexes || []).map((i) => (q.options || [])[i] || '').join(' | ') : (q.options || [])[q.answerIndex] || q.answer || ''
      rows.push([q.question || '', (q.options || []).join(' | '), answer, q.type || '', q.explanation || ''])
    }
    const csv = '﻿' + rows.map((r) => r.map(esc).join(',')).join('\r\n')
    await saveTextFile(csv, `question-bank-${new Date().toISOString().slice(0, 10)}.csv`, 'text/csv;charset=utf-8')
    pushToast(`نُزّل بنك الأسئلة كاملًا (${bank.length} سؤالًا) كملف CSV`, 'ok')
  }

  const createFromBank = () => {
    if (!bank.length) { pushToast('بنك الأسئلة فارغ — أضف أسئلة الاختبار الحالي أولاً', 'warn'); return }
    const picked = shuffleArr(bank).slice(0, Math.min(qCount, bank.length))
    setQuestions(picked.map((q, i) => ({ ...q, id: `bank${i}` })))
    setExamTitle('اختبار من بنك الأسئلة')
    resetPlayer()
    pushToast(`أُنشئ اختبار من البنك: ${picked.length} أسئلة مخلوطة`, 'ok')
  }

  const parseImportQuestions = () => {
    const qs = []
    importText.split('\n').map((l) => l.trim()).filter(Boolean).forEach((line, li) => {
      const parts = line.split('|').map((x) => x.trim())
      if (parts.length < 4) return
      const correctIdx = parseInt(parts[parts.length - 1], 10) - 1
      const opts = parts.slice(1, -1)
      if (correctIdx < 0 || correctIdx >= opts.length) return
      qs.push({ id: `imp${li}`, type: 'mcq', question: parts[0], options: opts, answerIndex: correctIdx, answer: opts[correctIdx], explanation: '' })
    })
    if (qs.length < 2) { pushToast('لم تُقرأ أسئلة صالحة — الصيغة: السؤال | خيار | خيار | خيار | خيار | رقم الصحيح (1-4)، سطر لكل سؤال', 'warn'); return }
    setQuestions(qs)
    setExamTitle(topic.trim() || 'أسئلة مستوردة')
    resetPlayer()
    setImportText('')
    pushToast(`استُوردت ${qs.length} أسئلة — جاهزة للعب والطباعة`, 'ok')
  }

  const placementTest = () => runGenerate('يُنشئ اختبار تحديد المستوى…', async () => {
    const text = await callAI(
      'أنت مدرس يضع اختبار تحديد مستوى. أعد JSON فقط بلا أي نص خارجي:\n{"title":"اختبار تحديد المستوى","questions":[{"type":"mcq","question":"...","options":["أ","ب","ج","د"],"answerIndex":0,"explanation":"تعليل قصير"}]}\nقواعد: ١٢ سؤال اختيار متعدد فقط تغطي أساسيات الحساب واللغة والعلوم العامة، متدرجة من الأسهل إلى الأصعب، بلا تكرار.',
      'أنشئ اختبار تحديد مستوى من 12 سؤالًا فقط.',
    )
    const data = parseJsonObject(text)
    const qs = normalizeQuestions(data, 'mcq').filter((q) => q.type === 'mcq')
    if (qs.length < 6) throw new Error(`لم يُنتج أسئلة كافية. ردّ النموذج بدأ بـ: ${String(text || '').slice(0, 150) || 'فارغ'}`)
    setQuestions(qs)
    setExamTitle('اختبار تحديد المستوى')
    resetPlayer()
    pushToast(`جهز اختبار تحديد المستوى: ${qs.length} أسئلة`, 'ok')
  })

  const dailyChallenge = () => {
    const dayTopics = ['المحيط والمساحة', 'الكسور والنسب', 'العمليات الحسابية', 'الزوايا والمثلثات', 'المعادلات والجذور']
    const d = new Date()
    const topicPick = dayTopics[(d.getDate() + d.getMonth()) % dayTopics.length]
    const qs = generateMathQuestions(5, difficulty, 'mcq', topicPick)
    if (!qs.length) { pushToast('تعذّر توليد تحدي اليوم', 'warn'); return }
    setQuestions(qs.map((q, i) => ({ ...q, id: `daily${i}` })))
    setExamTitle(`تحدي اليوم — ${topicPick}`)
    resetPlayer()
    setTab('exam')
    pushToast('بدأ تحدي اليوم: 5 أسئلة رياضيات', 'ok')
  }

  const viewCards = dueOnly ? cards.filter((c) => { const s = srs[c.id]; return !s || !s.due || s.due <= Date.now() }) : cards
  const dueCount = cards.filter((c) => { const s = srs[c.id]; return !s || !s.due || s.due <= Date.now() }).length
  const persistSrs = (next) => { setSrs(next); saveJson(SRS_KEY, next) }

  const markCard = (known) => {
    const card = viewCards[cardIndex] || cards[cardIndex]
    if (!card) return
    const prev = srs[card.id] || { reps: 0 }
    if (known) {
      const interval = [1, 3, 7, 14, 30][Math.min(prev.reps || 0, 4)]
      persistSrs({ ...srs, [card.id]: { reps: (prev.reps || 0) + 1, intervalDays: interval, due: Date.now() + interval * 86400000 } })
      setKnownIds((p) => [...new Set([...p, card.id])]); setUnknownIds((p) => p.filter((x) => x !== card.id))
    } else {
      persistSrs({ ...srs, [card.id]: { reps: 0, intervalDays: 0, due: Date.now() } })
      setUnknownIds((p) => [...new Set([...p, card.id])]); setKnownIds((p) => p.filter((x) => x !== card.id))
    }
    setCardFlipped(false)
    setCardIndex((i) => Math.min(i + 1, Math.max(0, viewCards.length - 1)))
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
  const [slideSize, setSlideSize] = useState('standard')
  const [editingSlide, setEditingSlide] = useState(false)
  const [presenting, setPresenting] = useState(false)
  const [autoPlay, setAutoPlay] = useState(false)
  const [videoPrompt, setVideoPrompt] = useState('')
  const [videoBusy, setVideoBusy] = useState(false)
  const [videoUrl, setVideoUrl] = useState('')
  const [videoProgress, setVideoProgress] = useState('')
  const [videoScenes, setVideoScenes] = useState(4)
  const [videoMotion, setVideoMotion] = useState('dynamic')
  const [videoInfo, setVideoInfo] = useState(null)
  const [videoSource, setVideoSource] = useState('ai')
  const [videoEffect, setVideoEffect] = useState('auto')
  const [videoRes, setVideoRes] = useState('1280x720')
  const [videoFps, setVideoFps] = useState(30)
  const [videoUploads, setVideoUploads] = useState([])
  const [videoEndCard, setVideoEndCard] = useState(true)
  /* استوديو الفيديو الحقيقي (Wan على ComfyUI) */
  const [wanPrompt, setWanPrompt] = useState('A young anime girl in a school uniform happily runs through a blooming cherry blossom park, petals floating in the air, tracking camera follows her from the side, joyful dynamic motion')
  const [wanStyle, setWanStyle] = useState('anime')
  const [wanNegative, setWanNegative] = useState(WAN_NEGATIVE)
  const [wanRes, setWanRes] = useState('832x480')
  const [wanFrames, setWanFrames] = useState(81)
  const [wanFps, setWanFps] = useState(24)
  const [wanSteps, setWanSteps] = useState(25)
  const [wanCfg, setWanCfg] = useState(6)
  const [wanSeed, setWanSeed] = useState('')
  const [wanBusy, setWanBusy] = useState(false)
  const [wanProgress, setWanProgress] = useState('')
  const [wanModelReady, setWanModelReady] = useState(null)
  const [wanClips, setWanClips] = useState([])
  const [wanPreview, setWanPreview] = useState(null)
  const [wanStartImage, setWanStartImage] = useState(null)
  const [longDuration, setLongDuration] = useState(60)
  const [longProfile, setLongProfile] = useState('fast')
  const [longChain, setLongChain] = useState(true)
  const [longTitle, setLongTitle] = useState('')
  const [longScenesOverride, setLongScenesOverride] = useState(null)
  const [longCharLock, setLongCharLock] = useState(false)
  const [longCharDesc, setLongCharDesc] = useState('')
  const [longDelayMin, setLongDelayMin] = useState(0)
  const [brandText, setBrandText] = useState('AIOS')
  const [capOverlay, setCapOverlay] = useState(true)
  const wanAbortRef = useRef(false)
  const comfyBase = String(settings.comfyHost || 'http://127.0.0.1:8188').replace(/\/+$/, '')
  const checkWanModel = async () => {
    try {
      const r = await fetch(`${comfyBase}/object_info/UNETLoader`)
      if (!r.ok) throw new Error(`http ${r.status}`)
      const j = await r.json()
      const list = j?.UNETLoader?.input?.required?.unet_name?.[0] || []
      const ready = list.includes(WAN_MODEL)
      setWanModelReady(ready)
      return ready
    } catch {
      setWanModelReady(false)
      return false
    }
  }
  useEffect(() => { if (tab === 'videostudio') checkWanModel() }, [tab]) // eslint-disable-line react-hooks/exhaustive-deps
  const pollWanPrompt = async (promptId) => {
    while (!wanAbortRef.current) {
      await new Promise((r) => window.setTimeout(r, 3000))
      const hr = await fetch(`${comfyBase}/history/${promptId}`).catch(() => null)
      if (!hr?.ok) continue
      const hj = await hr.json()
      const entry = hj[promptId]
      if (!entry) continue
      if (entry.status?.status_str === 'error') {
        throw new Error(`فشل التوليد داخل ComfyUI: ${JSON.stringify(entry.status?.messages || '').slice(0, 240)}`)
      }
      const found = findVideoOutput(entry)
      if (found) return found
      if (entry.status?.status_str === 'success') return null
    }
    return null
  }
  const generateWanVideo = async (promptOverride) => {
    const baseP = String(promptOverride || wanPrompt).trim()
    if (!baseP) { pushToast('اكتب وصف المقطع أولًا (بالإنجليزية أفضل نتائج)', 'warn'); return }
    const promptText = composeWanPrompt(baseP, wanStyle)
    setWanBusy(true)
    wanAbortRef.current = false
    const t0 = Date.now()
    const tick = window.setInterval(() => {
      if (!wanAbortRef.current) setWanProgress(`يولّد نموذج Wan المقطع على كرت الشاشة… ${Math.round((Date.now() - t0) / 1000)} ثانية — الدقة والطول الأعلى يأخذان وقتًا أطول`)
    }, 1000)
    try {
      setWanProgress('يتحقق من نموذج Wan على ComfyUI…')
      const ready = await checkWanModel()
      if (!ready) throw new Error('نموذج Wan غير متاح على خادم ComfyUI (شغّل ComfyUI على 8188 ونزّل ملفات Wan) — أو استخدم «تحريك الصور» السريع بالأسفل')
      let startImageName = null
      if (wanStartImage?.file) {
        setWanProgress('يرفع صورة البداية إلى ComfyUI…')
        const form = new FormData()
        form.append('image', wanStartImage.file, wanStartFileSafeName(wanStartImage.file))
        form.append('overwrite', 'true')
        const up = await fetch(`${comfyBase}/upload/image`, { method: 'POST', body: form })
        if (!up.ok) throw new Error(`فشل رفع صورة البداية (${up.status})`)
        const uj = await up.json()
        startImageName = uj.name
      }
      const res = WAN_RESOLUTIONS[wanRes] || WAN_RESOLUTIONS['832x480']
      const seed = wanSeed === '' ? Math.floor(Math.random() * 1000000000) : Math.trunc(Number(wanSeed)) || 0
      const workflow = buildWanWorkflow({
        prompt: promptText, negative: wanNegative, width: res.width, height: res.height,
        frames: wanFrames, fps: wanFps, steps: wanSteps, cfg: wanCfg, seed, startImageName,
        filenamePrefix: 'aios/wan-video',
      })
      setWanProgress('يُرسل الطلب إلى ComfyUI ويبدأ التوليد الحقيقي…')
      const pr = await fetch(`${comfyBase}/prompt`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: workflow, client_id: 'aios-video-studio' }) })
      if (!pr.ok) throw new Error(`رفض ComfyUI الطلب (${pr.status}): ${(await pr.text()).slice(0, 180)}`)
      const pj = await pr.json()
      const promptId = pj.prompt_id
      if (!promptId) throw new Error('لم يُرجع ComfyUI معرّف مهمة')
      const found = await pollWanPrompt(promptId)
      if (found) {
        const clip = {
          id: promptId, url: wanViewUrl(comfyBase, found), prompt: baseP, fullPrompt: promptText,
          style: wanStyle, seed, at: new Date().toLocaleString('ar'), frames: wanFrames, fps: wanFps, res: wanRes, startImage: Boolean(startImageName),
        }
        setWanClips((prev) => [clip, ...prev].slice(0, 24))
        setWanPreview(clip)
        pushToast('اكتمل توليد المقطع الحقيقي بنموذج Wan', 'ok')
      }
      if (wanAbortRef.current) pushToast('توقف الانتظار — قد يكمل ComfyUI التوليد في الخلفية', 'warn')
    } catch (e) {
      pushToast(`تعذّر توليد الفيديو: ${e?.message || 'خطأ'}`, 'warn')
    } finally {
      window.clearInterval(tick)
      setWanBusy(false)
      if (!wanAbortRef.current) setWanProgress('')
    }
  }
  const wanStartFileSafeName = (file) => String(file?.name || 'start.png').replace(/[^\w.\-]+/g, '_') || 'start.png'
  const sendWanClipToChat = async (clip) => {
    try {
      const resp = await fetch(clip.url)
      if (!resp.ok) throw new Error(`http ${resp.status}`)
      const blob = await resp.blob()
      if (blob.size > 4200000) { pushToast('المقطع كبير على النقل المباشر للمحادثة — نزّله أولًا ثم أرفقه يدويًا من زر الإرفاق', 'warn'); return }
      const dataUrl = await new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = reject; r.readAsDataURL(blob) })
      sessionStorage.setItem('aios_pending_chat_video', JSON.stringify({ name: 'aios-wan-video.webm', dataUrl: String(dataUrl), label: clip.prompt || '' }))
      try { window.dispatchEvent(new Event('aios-pending-chat-video')) } catch { /* ignore */ }
      pushToast('نُقل المقطع إلى المحادثة — أكمل الإرسال من هناك', 'ok')
      window.location.hash = '#/chat'
    } catch (e) {
      pushToast(`تعذّر نقل المقطع للمحادثة: ${e?.message || 'خطأ'}`, 'warn')
    }
  }
  const mergeClipList = async (clips, labelText) => {
    setWanProgress('يدمج المقاطع في فيلم واحد مع تعليقات لكل مشهد…')
      const loadVideo = (src) => new Promise((resolve, reject) => {
        const v = document.createElement('video')
        v.crossOrigin = 'anonymous'; v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = src
        v.onloadedmetadata = () => resolve(v)
        v.onerror = () => reject(new Error('تعذّر تحميل مقطع للدمج'))
        window.setTimeout(() => reject(new Error('انتهت مهلة تحميل مقطع')), 60000)
      })
      const first = await loadVideo(clips[0].url)
      const W = first.videoWidth || 832
      const H = first.videoHeight || 480
      const cv = document.createElement('canvas')
      cv.width = W; cv.height = H
      const cx = cv.getContext('2d')
      const stream = cv.captureStream(30)
      const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9') ? 'video/webm;codecs=vp9' : 'video/webm'
      const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 4000000 })
      const chunks = []
      rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data) }
      const doneRec = new Promise((res) => { rec.onstop = res })
      rec.start(200)
      for (let ci = 0; ci < clips.length; ci += 1) {
        if (wanAbortRef.current) break
        const clip = clips[ci]
        const v = ci === 0 ? first : await loadVideo(clip.url)
        v.muted = true
        setWanProgress(`يدمج المشهد ${ci + 1}/${clips.length}…`)
        await v.play().catch(() => {})
        await new Promise((resolve) => {
          const draw = () => {
            if (wanAbortRef.current || v.ended) { resolve(); return }
            const scale = Math.max(W / (v.videoWidth || W), H / (v.videoHeight || H))
            const dw = (v.videoWidth || W) * scale
            const dh = (v.videoHeight || H) * scale
            cx.fillStyle = '#000'; cx.fillRect(0, 0, W, H)
            cx.drawImage(v, (W - dw) / 2, (H - dh) / 2, dw, dh)
            const grad = cx.createLinearGradient(0, H - 100, 0, H)
            grad.addColorStop(0, 'rgba(0,0,0,0)'); grad.addColorStop(1, 'rgba(0,0,0,0.8)')
            cx.fillStyle = grad; cx.fillRect(0, H - 100, W, 100)
            cx.fillStyle = 'rgba(255,255,255,.96)'
            cx.font = `700 ${Math.round(W * 0.03)}px Tahoma, Arial`
            cx.textAlign = 'center'
            try { cx.direction = 'rtl' } catch { /* ignore */ }
            cx.fillText(`مشهد ${ci + 1}: ${String(clip.prompt || '').slice(0, 80)}`, W / 2, H - 30, W - 80)
            window.requestAnimationFrame(draw)
          }
          v.onended = () => resolve()
          draw()
          window.setTimeout(() => { if (!v.ended) { try { v.pause() } catch { /* ignore */ } resolve() } }, 30000)
        })
        try { v.pause(); v.removeAttribute('src'); v.load() } catch { /* ignore */ }
      }
      rec.stop()
      await doneRec
      const blob = new Blob(chunks, { type: 'video/webm' })
      if (!blob.size) throw new Error('أنتج الدمج ملفًا فارغًا')
      const clip = {
        id: `merged_${Date.now()}`, url: URL.createObjectURL(blob), prompt: labelText || `فيلم مدمج من ${clips.length} مقاطع`, fullPrompt: '',
        style: 'merged', seed: 0, at: new Date().toLocaleString('ar'), frames: 0, fps: 30, res: `${W}×${H}`, startImage: false, merged: true,
      }
    return clip
  }
  const mergeWanClips = async () => {
    if (wanBusy || wanClips.length < 2) return
    setWanBusy(true)
    wanAbortRef.current = false
    try {
      const clip = await mergeClipList([...wanClips].reverse())
      if (clip) {
        setWanClips((prev) => [clip, ...prev].slice(0, 24))
        setWanPreview(clip)
        pushToast('اكتمل دمج المقاطع في فيلم واحد', 'ok')
      }
    } catch (e) {
      pushToast(`تعذّر الدمج: ${e?.message || 'خطأ'}`, 'warn')
    } finally {
      setWanBusy(false)
      setWanProgress('')
    }
  }
  const extractLastFrameFile = async (url) => {
    const v = document.createElement('video')
    v.crossOrigin = 'anonymous'; v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url
    await new Promise((resolve, reject) => {
      v.onloadedmetadata = () => resolve()
      v.onerror = () => reject(new Error('تعذّر تحميل المقطع السابق لاستخراج آخر إطار'))
      window.setTimeout(() => reject(new Error('انتهت مهلة استخراج آخر إطار')), 45000)
    })
    const target = Math.max(0, (v.duration || 0) - 0.15)
    await new Promise((resolve) => { v.onseeked = resolve; v.currentTime = target })
    const cv = document.createElement('canvas')
    cv.width = v.videoWidth || 832; cv.height = v.videoHeight || 480
    cv.getContext('2d').drawImage(v, 0, 0)
    const blob = await new Promise((resolve) => cv.toBlob(resolve, 'image/png'))
    if (!blob) throw new Error('تعذّر التقاط آخر إطار')
    return new File([blob], 'aios-prev-last-frame.png', { type: 'image/png' })
  }
  const captureClipThumb = async (clip) => {
    try {
      const v = document.createElement('video')
      v.crossOrigin = 'anonymous'; v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = clip.url
      await new Promise((resolve, reject) => { v.onloadedmetadata = resolve; v.onerror = reject; window.setTimeout(() => reject(new Error('انتهت مهلة تحميل المقطع')), 30000) })
      const target = Math.min(Math.max(0, (v.duration || 2) * 0.3), Math.max(0, (v.duration || 2) - 0.1))
      await new Promise((resolve) => { v.onseeked = resolve; v.currentTime = target })
      const cv = document.createElement('canvas')
      cv.width = v.videoWidth || 832; cv.height = v.videoHeight || 480
      cv.getContext('2d').drawImage(v, 0, 0)
      const blob = await new Promise((resolve) => cv.toBlob(resolve, 'image/png'))
      if (!blob) throw new Error('تعذّر التقاط الإطار')
      await saveBlobFile(blob, 'غلاف-الفيديو.png')
      pushToast('نُزّلت صورة الغلاف', 'ok')
    } catch (e) {
      pushToast(`تعذّر التقاط الغلاف: ${e?.message || 'خطأ'} — قد يمنع CORS قراءة إطار المقطع البعيد`, 'warn')
    }
  }
  const speakStudioText = (text) => {
    try {
      window.speechSynthesis?.cancel()
      const chunks = String(text || '').match(/[^.!?؟\n]{1,180}(?:[.!?؟]|$)/g) || [String(text || '')]
      let i = 0
      const next = () => {
        if (i >= chunks.length) return
        const u = new SpeechSynthesisUtterance(chunks[i]); i += 1
        u.lang = 'ar-SA'
        const v = window.speechSynthesis.getVoices().find((x) => (x.lang || '').startsWith('ar'))
        if (v) u.voice = v
        u.onend = next; u.onerror = next
        window.speechSynthesis.speak(u)
      }
      next()
    } catch { /* ignore */ }
  }
  const notifyVideoDone = (msg) => {
    try { if ('Notification' in window && Notification.permission === 'granted') new Notification('AIOS — اكتمل الفيديو', { body: msg }) } catch { /* ignore */ }
  }
  const shareWanClip = async (clip) => {
    try {
      const resp = await fetch(clip.url)
      if (!resp.ok) throw new Error(`http ${resp.status}`)
      const blob = await resp.blob()
      const file = new File([blob], 'aios-video.webm', { type: blob.type || 'video/webm' })
      const uploaded = await storage.upload(file, file.name)
      try { await navigator.clipboard.writeText(uploaded.url) } catch { /* ignore */ }
      pushToast('نُسخ رابط المشاركة العام للفيديو', 'ok')
    } catch (e) {
      pushToast(`تعذّر الرفع للمشاركة: ${e?.message || 'خطأ'} — سجّل الدخول أولًا أو نزّل المقطع وشاركه بنفسك`, 'warn')
    }
  }
  const downloadLessonPack = async (clip) => {
    try {
      const zip = new JSZip()
      zip.file('README.txt', `حزمة درس فيديو AIOS\n\nالمقطع: ${clip.prompt || ''}\nالوصف الكامل: ${clip.fullPrompt || ''}\n\nالمشاهد:\n${(longScenesOverride || []).map((s, i) => `${i + 1}. ${s.prompt}`).join('\n') || '(مشاهد تلقائية من الوصف)'}\n\nللاختبار من الفيديو: افتح «مختبر الفيديو+» في قسم التعليم وولّد سيناريو من نص الدرس ثم «اختبار من الفيديو».`)
      try {
        const resp = await fetch(clip.url)
        if (resp.ok) zip.file('الفيديو.webm', await resp.blob())
      } catch { /* المقطع البعيد قد يمنع CORS — الحزمة تبقى بالمشاهد */ }
      const blob = await zip.generateAsync({ type: 'blob' })
      await saveBlobFile(blob, 'حزمة-درس-فيديو.zip')
      pushToast('نُزّلت حزمة الدرس (فيديو إن أمكن + المشاهد)', 'ok')
    } catch (e) {
      pushToast(`تعذّر إنشاء الحزمة: ${e?.message || 'خطأ'}`, 'warn')
    }
  }
  const storyboardScenes = () => longScenesOverride || buildLongScenes(
    wanPrompt.trim() || 'a continuously flowing cinematic scene',
    planLongVideo({ durationSec: longDuration, frames: (LONG_PROFILES[longProfile] || LONG_PROFILES.fast).frames, fps: (LONG_PROFILES[longProfile] || LONG_PROFILES.fast).fps }).segCount,
    wanStyle,
  )
  const setStoryboard = (fn) => setLongScenesOverride(fn([...storyboardScenes()]))
  const generateLongVideo = async () => {
    const basePrompt = wanPrompt.trim()
    if (!basePrompt) { pushToast('اكتب وصف الفيديو الطويل أولًا', 'warn'); return }
    if (wanBusy) return
    try { if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {}) } catch { /* ignore */ }
    if (longDelayMin > 0) {
      const mins = longDelayMin
      setLongDelayMin(0)
      pushToast(`مجدول: سيبدأ توليد الفيديو الطويل بعد ${mins} دقيقة — أبقِ هذه الصفحة مفتوحة`, 'info')
      setWanProgress(`مجدول: يبدأ التوليد بعد ${mins} دقيقة…`)
      window.setTimeout(() => generateLongVideo(), mins * 60000)
      return
    }
    const profile = LONG_PROFILES[longProfile] || LONG_PROFILES.fast
    const plan = planLongVideo({ durationSec: longDuration, frames: profile.frames, fps: profile.fps })
    let scenes = longScenesOverride?.length ? longScenesOverride.map((s, i) => ({ index: i, prompt: s.prompt })) : buildLongScenes(basePrompt, plan.segCount, wanStyle)
    if (longCharLock && longCharDesc.trim()) {
      scenes = scenes.map((s) => ({ ...s, prompt: `${s.prompt}, consistent character: ${longCharDesc.trim()}, same face, hairstyle and outfit in every scene` }))
    }
    const res = { width: profile.width, height: profile.height }
    setWanBusy(true)
    wanAbortRef.current = false
    const t0 = Date.now()
    const tick = window.setInterval(() => {
      if (!wanAbortRef.current) setWanProgress(`يولّد الفيديو الطويل… ${Math.round((Date.now() - t0) / 1000)} ثانية`)
    }, 1000)
    const made = []
    let prevClip = null
    let chainWarned = false
    try {
      const ready = await checkWanModel()
      if (!ready) throw new Error('نموذج Wan غير متاح على ComfyUI — شغّله على 8188 أولًا')
      for (let i = 0; i < scenes.length; i += 1) {
        if (wanAbortRef.current) break
        const scene = scenes[i]
        setWanProgress(`المشهد ${i + 1}/${scenes.length} من الفيديو الطويل (~${plan.totalSec} ثانية) — يُولّد على كرت الشاشة…`)
        let startImageName = null
        if (longChain && prevClip) {
          try {
            const frameFile = await extractLastFrameFile(prevClip.url)
            const form = new FormData()
            form.append('image', frameFile, frameFile.name)
            form.append('overwrite', 'true')
            const up = await fetch(`${comfyBase}/upload/image`, { method: 'POST', body: form })
            if (!up.ok) throw new Error(`upload ${up.status}`)
            startImageName = (await up.json()).name
          } catch {
            if (!chainWarned) { chainWarned = true; pushToast('تعذّرت سلسلة آخر إطار — ستُولّد المشاهد التالية مستقلة', 'warn') }
          }
        }
        const seed = Math.floor(Math.random() * 1000000000)
        const workflow = buildWanWorkflow({
          prompt: scene.prompt, negative: wanNegative, width: res.width, height: res.height,
          frames: profile.frames, fps: profile.fps, steps: profile.steps, cfg: profile.cfg, seed, startImageName,
          filenamePrefix: 'aios/wan-long',
        })
        const pr = await fetch(`${comfyBase}/prompt`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: workflow, client_id: 'aios-video-studio' }) })
        if (!pr.ok) throw new Error(`رفض ComfyUI المشهد ${i + 1} (${pr.status})`)
        const promptId = (await pr.json()).prompt_id
        if (!promptId) throw new Error('لم يُرجع ComfyUI معرّف مهمة')
        const found = await pollWanPrompt(promptId)
        if (!found) break
        const clip = {
          id: promptId, url: wanViewUrl(comfyBase, found), prompt: longTitle.trim() || basePrompt, fullPrompt: scene.prompt,
          style: wanStyle, seed, at: new Date().toLocaleString('ar'), frames: profile.frames, fps: profile.fps, res: `${profile.width}x${profile.height}`, startImage: Boolean(startImageName), longSeg: i + 1,
        }
        made.push(clip)
        prevClip = clip
        setWanClips((prev) => [clip, ...prev].slice(0, 24))
      }
      if (made.length >= 2 && !wanAbortRef.current) {
        setWanProgress(`اكتملت ${made.length} مقاطع — يدمجها في فيديو طويل واحد (~${plan.totalSec} ثانية)…`)
        const merged = await mergeClipList(made, longTitle.trim() || `فيديو طويل: ${basePrompt.slice(0, 60)}`)
        if (merged) {
          setWanClips((prev) => [merged, ...prev].slice(0, 24))
          setWanPreview(merged)
          pushToast(`اكتمل الفيديو الطويل: ${made.length} مقاطع مدمجة (~${plan.totalSec} ثانية)`, 'ok')
          notifyVideoDone(`اكتمل الفيديو الطويل: ${made.length} مقاطع (~${plan.totalSec} ثانية) جاهز في الاستوديو`)
        }
      } else if (made.length === 1) {
        setWanPreview(made[0])
      }
      if (wanAbortRef.current) pushToast(`توقف عند ${made.length} مقاطع — يمكنك دمجها يدويًا من زر «دمج الكل»`, 'warn')
    } catch (e) {
      pushToast(`توقف الفيديو الطويل: ${e?.message || 'خطأ'} — المقاطع المنجزة محفوظة في السجل`, 'warn')
    } finally {
      window.clearInterval(tick)
      setWanBusy(false)
      if (!wanAbortRef.current) setWanProgress('')
    }
  }
  const onVideoUploads = async (fileList) => {
    const files = [...(fileList || [])].filter((f) => f.type.startsWith('image/')).slice(0, 8)
    const loaded = []
    for (const file of files) {
      const url = URL.createObjectURL(file)
      try {
        const el = await new Promise((resolve, reject) => { const im = new Image(); im.onload = () => resolve(im); im.onerror = reject; im.src = url })
        loaded.push({ el, name: file.name, url })
      } catch { try { URL.revokeObjectURL(url) } catch { /* ignore */ } }
    }
    if (loaded.length) {
      setVideoUploads((prev) => { prev.forEach((p) => { try { URL.revokeObjectURL(p.url) } catch { /* ignore */ } }); return loaded })
      setVideoSource('upload')
      pushToast(`حُمّلت ${loaded.length} صورة — ستُحرّك الآن كمشاهد فيديو`, 'ok')
    } else {
      pushToast('لم تُحمّل أي صورة صالحة', 'warn')
    }
  }
  const [mindmap, setMindmap] = useState(null)
  const [mindOffsets, setMindOffsets] = useState({})
  const [mindCollapsed, setMindCollapsed] = useState([])
  const [mindColors, setMindColors] = useState({})
  const mindDragRef = useRef(null)
  const [chartBars, setChartBars] = useState([])
  const [chartTitle, setChartTitle] = useState('')
  const [chartUnit, setChartUnit] = useState('')
  const [chartSource, setChartSource] = useState('ai')
  const [chartRaw, setChartRaw] = useState('')
  const [reportText, setReportText] = useState('')
  const [reportTitle, setReportTitle] = useState('')
  const [reportType, setReportType] = useState('بحثي')
  const mindmapRef = useRef(null)
  const cardsImportRef = useRef(null)
  const chartRef = useRef(null)

  useEffect(() => () => { try { window.speechSynthesis?.cancel() } catch { /* ignore */ } }, [])

  /* وضع العرض ملء الشاشة: تنقّل بالأسهم + تشغيل تلقائي اختياري */
  useEffect(() => {
    if (!presenting) return
    const onKey = (e) => {
      if (e.key === 'Escape') setPresenting(false)
      else if (e.key === 'ArrowLeft') setSlideIndex((i) => Math.min(slides.length - 1, i + 1))
      else if (e.key === 'ArrowRight') setSlideIndex((i) => Math.max(0, i - 1))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [presenting, slides.length])

  useEffect(() => {
    if (!presenting || !autoPlay || slides.length < 2) return undefined
    const t = setInterval(() => setSlideIndex((i) => (i + 1) % slides.length), 6000)
    return () => clearInterval(t)
  }, [presenting, autoPlay, slides.length])

  const stopSpeech = () => {
    try { window.speechSynthesis?.cancel() } catch { /* ignore */ }
    setSpeaking(false)
  }

  const playAudio = () => {
    if (!audioText || !('speechSynthesis' in window)) { pushToast('التلقيم الصوتي غير متاح في هذا المتصفح', 'warn'); return }
    stopSpeech()
    const voices = window.speechSynthesis.getVoices().filter((v) => String(v.lang || '').toLowerCase().startsWith('ar'))
    const dialogueLines = audioText.split('\n').map((l) => l.trim()).filter((l) => /^(مقدم|مذيع|خبير|ضيف|سائل|مجاوب)\s*:/.test(l))
    setSpeaking(true)
    if (dialogueLines.length >= 2) {
      dialogueLines.forEach((line, idx) => {
        const utterance = new SpeechSynthesisUtterance(line.replace(/^(مقدم|مذيع|خبير|ضيف|سائل|مجاوب)\s*:\s*/, ''))
        utterance.lang = 'ar-SA'
        utterance.rate = 0.95
        utterance.pitch = idx % 2 === 0 ? 1 : 0.85
        const voice = voices.length ? voices[idx % voices.length] : null
        if (voice) utterance.voice = voice
        if (idx === dialogueLines.length - 1) {
          utterance.onend = () => setSpeaking(false)
          utterance.onerror = () => setSpeaking(false)
        }
        window.speechSynthesis.speak(utterance)
      })
      return
    }
    const utterance = new SpeechSynthesisUtterance(audioText)
    utterance.lang = 'ar-SA'
    utterance.rate = 0.95
    if (voices[0]) utterance.voice = voices[0]
    utterance.onend = () => setSpeaking(false)
    utterance.onerror = () => setSpeaking(false)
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
    const walk = (node, depth, parent, path) => {
      const idx = nodes.length
      nodes.push({ title: node.title, depth, x: 24 + depth * 218, y: 0, parent, path, hasChildren: (node.children || []).length > 0 })
      const kids = mindCollapsed.includes(path) ? [] : (node.children || [])
      if (!kids.length) {
        nodes[idx].y = 34 + leaf * 48
        leaf += 1
      } else {
        const ys = kids.map((k) => walk(k, depth + 1, idx, `${path}/${k.title}`))
        nodes[idx].y = (ys[0] + ys[ys.length - 1]) / 2
      }
      return nodes[idx].y
    }
    walk(mindmap, 0, -1, mindmap.title)
    const links = []
    nodes.forEach((n, i) => { if (n.parent >= 0) links.push({ from: n.parent, to: i }) })
    const maxDepth = Math.max(0, ...nodes.map((n) => n.depth))
    return { nodes, links, width: 250 + maxDepth * 218, height: Math.max(leaf * 48 + 70, 230), leafCount: leaf }
  }, [mindmap, mindCollapsed])

  const downloadSvg = async (ref, title) => {
    const svg = ref.current?.querySelector('svg')
    if (!svg) return
    const clone = svg.cloneNode(true)
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
    await saveTextFile(`<?xml version="1.0" encoding="UTF-8"?>\n${clone.outerHTML}`, fileName(title, 'svg'), 'image/svg+xml;charset=utf-8')
    pushToast('نُزّل ملف SVG', 'ok')
  }

  const downloadPng = async (ref, title) => {
    const svg = ref.current?.querySelector('svg')
    if (!svg) return
    try {
      const clone = svg.cloneNode(true)
      clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
      const xml = new XMLSerializer().serializeToString(clone)
      const url = URL.createObjectURL(new Blob([xml], { type: 'image/svg+xml;charset=utf-8' }))
      const img = new Image()
      await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url })
      const scale = 2
      const cv = document.createElement('canvas')
      cv.width = Math.max(1, Math.round((svg.viewBox?.baseVal?.width || svg.clientWidth || 800) * scale))
      cv.height = Math.max(1, Math.round((svg.viewBox?.baseVal?.height || svg.clientHeight || 600) * scale))
      const cx2 = cv.getContext('2d')
      cx2.fillStyle = '#0b0f16'
      cx2.fillRect(0, 0, cv.width, cv.height)
      cx2.drawImage(img, 0, 0, cv.width, cv.height)
      URL.revokeObjectURL(url)
      const blob = await new Promise((res) => cv.toBlob(res, 'image/png'))
      if (blob) { await saveBlobFile(blob, fileName(title, 'png')); pushToast('نُزّلت الخريطة PNG', 'ok') }
    } catch { pushToast('تعذّر تحويل PNG', 'warn') }
  }

  const generateAudio = () => runGenerate('يُجهّز الملخص الصوتي…', async () => {
    const topicText = topic.trim()
    const source = sourceText.trim()
    if (!topicText && !source) { pushToast('اكتب الموضوع أو الصق الدرس أولاً', 'warn'); return }
    const text = await callAI(
      audioMode === 'dialogue'
        ? 'أنت معد برنامج تعليمي صوتي. اكتب حوارًا قصيرًا طبيعيًا بين «مقدم» يسأل و«خبير» يشرح: كل سطر يبدأ باسم المتحدث متبوعًا بنقطتين رأسيتين (مقدم: ... / خبير: ...)، من 8 إلى 12 تبادلًا، بالعربية الفصحى المبسطة، بلا Markdown ولا قوائم.'
        : 'أنت مدرس يكتب ملخصًا صوتيًا يُقرأ بصوت مسموع. اكتب بالعربية الفصحى البسيطة فقرات قصيرة طبيعية (180-260 كلمة)، بلا Markdown ولا قوائم ولا علامات ترقيم غريبة، وقدم بجملة جذابة واختم بخلاصة سريعة.',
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
    const sizeRule = slideSize === 'short' ? '5 إلى 7 شرائح' : slideSize === 'deep' ? '13 إلى 18 شريحة مع فواصل قسمية منظمة' : '8 إلى 12 شريحة'
    const text = await callAI(
      'أنت مصمم عروض تقديمية تعليمية محترف. أعد JSON فقط بلا أي نص خارجي:\n{"title":"عنوان العرض","slides":[{"type":"title|section|content|summary|qa","title":"عنوان الشريحة","bullets":["نقطة قصيرة تبدأ بكلمة مفتاحية","نقطة"],"notes":"ملاحظة مقدّم من جملة إلى جملتين تشرح كيف يقدّم هذه الشريحة"}]}\nقواعد: ' + sizeRule + '، أول شريحة type=title وفيها هدف العرض كنقطة أولى، شرائح type=section عناوين أقسام بنقاط قليلة جدًا، كل شريحة content فيها 3-5 نقاط قصيرة واضحة مع أمثلة وأرقام حيث يناسب، notes لكل شريحة، الأخيرة type=summary أو qa بخلاصة وأسئلة نقاش.',
      `الموضوع: ${topicText || '(من النص المرفق)'}\n\n${source ? `المصدر — ابنِ الشرائح منه:\n${source.slice(0, 12000)}` : ''}`,
    )
    const data = parseJsonObject(text)
    const TYPES = ['title', 'section', 'content', 'summary', 'qa']
    const list = (Array.isArray(data?.slides) ? data.slides : [])
      .map((s) => ({
        type: TYPES.includes(s?.type) ? s.type : 'content',
        title: String(s?.title || '').trim(),
        bullets: (Array.isArray(s?.bullets) ? s.bullets : []).map((b) => String(b).trim()).filter(Boolean).slice(0, 6),
        notes: String(s?.notes || '').trim().slice(0, 400),
      }))
      .filter((s) => s.title)
      .slice(0, 20)
    if (!list.length) throw new Error(`لم تُنتج شرائح صالحة. ردّ النموذج بدأ بـ: ${String(text || '').slice(0, 180) || 'فارغ'}`)
    setSlides(list)
    setDeckTitle(String(data?.title || topicText || 'عرض تقديمي').slice(0, 90))
    setSlideIndex(0)
    pushToast(`أُنشئ عرض من ${list.length} شرائح`, 'ok')
  })

  /* توليد فيديو مجاني لامحدود: صور مولّدة (Pollinations بلا مفتاح) + تحريك Ken Burns + تسجيل Canvas/WebM محليًا */
  const generateVideo = async () => {
    const basePrompt = videoPrompt.trim() || topic.trim()
    if (videoSource === 'upload' && !videoUploads.length) { pushToast('ارفع صورك أولاً من زر رفع الصور', 'warn'); return }
    if (!basePrompt && videoSource !== 'upload') { pushToast('اكتب وصف الفيديو أولاً', 'warn'); return }
    setVideoBusy(true)
    if (videoUrl) { try { URL.revokeObjectURL(videoUrl) } catch { /* ignore */ } }
    setVideoUrl('')
    setVideoInfo(null)
    try {
      let scenePrompts = []
      let sceneCaptions = []
      if (videoSource === 'upload') {
        const promptLines = basePrompt.split('\n').map((s) => s.trim()).filter(Boolean)
        const wantedUpload = Math.max(1, Math.min(8, Number(videoScenes) || 4))
        sceneCaptions = Array.from({ length: wantedUpload }, (_, i) => promptLines[i] || (basePrompt ? `مشهد ${i + 1}: ${basePrompt.slice(0, 60)}` : `مشهد تعليمي ${i + 1}`))
      }
      try {
        if (videoSource === 'upload') throw new Error('مصدر الصور المرفوعة — بلا توليد خارجي')
        const txt = await callAI('أنت مخرج فيديو. أعد JSON فقط بهذا الشكل: {"scenes":[{"prompt":"rich English visual description for image generation, one distinct cinematic shot","caption":"تعليق عربي قصير يظهر أسفل المشهد"}]}\nقواعد: عدد المشاهد المطلوب بالضبط، لقطات متنوعة متسلسلة لقصة واحدة متماسكة بنفس الموضوع والشخصية والملابس والبيئة والأسلوب في كل المشاهد (لقطة واسعة، قريبة، منخفضة، علوية، متتبعة...)، كل prompt يذكر الموضوع الرئيسي صراحة، بلا نصوص أو حروف أو أرقام أو شعارات داخل الصور، والتعليقات عربية قصيرة.', `الفكرة: ${basePrompt}\nعدد المشاهد: ${videoScenes}`)
        const data = parseJsonObject(txt)
        const rawScenes = Array.isArray(data?.scenes) ? data.scenes : []
        scenePrompts = rawScenes.map((s) => String(typeof s === 'string' ? s : s?.prompt || '').trim()).filter(Boolean).slice(0, 8)
        sceneCaptions = rawScenes.map((s) => String(typeof s === 'object' ? s?.caption || '' : '').trim()).slice(0, 8)
      } catch { /* احتياطي تلقائي */ }
      const wantedScenes = Math.max(1, Math.min(8, Number(videoScenes) || 4))
      if (scenePrompts.length < wantedScenes) {
        const shots = ['wide establishing shot', 'close cinematic shot', 'low angle tracking shot', 'high angle revealing shot', 'dramatic push-in shot', 'side tracking shot', 'aerial sweeping shot', 'final hero shot']
        for (let i = scenePrompts.length; i < wantedScenes; i += 1) scenePrompts.push(`${basePrompt}, ${shots[i % shots.length]}, scene ${i + 1} of ${wantedScenes}, dynamic cinematic composition, vivid colors`)
      }
      scenePrompts = scenePrompts.slice(0, wantedScenes).map((prompt) => videoEffect === 'whiteboard'
        ? `${prompt}, hand-drawn whiteboard explanation, marker sketches and simple diagrams drawn on a clean white board, educational explainer style, consistent handwriting style, no watermark, no logo`
        : `${prompt}, same main subject and consistent style in every scene, photorealistic cinematic film still, coherent story, no text, no letters, no numbers, no watermark, no logo, no signs`)
      const captionPool = [`بداية الرحلة: ${basePrompt}`, 'تقترب الكاميرا من قلب الحدث', 'تتسع اللقطة ويظهر المشهد كاملًا', 'لحظة الذروة في القصة', 'تغيّر سريع في زاوية النظر', 'نتتبع الحركة من الجانب', 'منظر شامل يكشف الاتساع', 'خاتمة بصرية قوية']
      sceneCaptions = Array.from({ length: wantedScenes }, (_, i) => sceneCaptions[i] || String(captionPool[i] || basePrompt).slice(0, 110))
      const resParts = String(videoRes || '1280x720').split('x').map((n) => Number(n))
      const W = resParts[0] >= 360 ? resParts[0] : 1280
      const H = resParts[1] >= 360 ? resParts[1] : 720
      const imgs = []
      let fallbackScenes = 0
      const loadGeneratedImage = (src) => new Promise((resolve, reject) => {
        const img = new Image()
        img.crossOrigin = 'anonymous'
        const timer = window.setTimeout(() => reject(new Error('انتهت مهلة تحميل صورة')), 45000)
        img.onload = () => { window.clearTimeout(timer); resolve(img) }
        img.onerror = () => { window.clearTimeout(timer); reject(new Error('تعذّر تحميل صورة')) }
        img.src = src
      })
      const makeFallbackScene = (idx) => {
        const fc = document.createElement('canvas')
        fc.width = W
        fc.height = H
        const f = fc.getContext('2d')
        const palettes = [['#0f2027', '#2c5364', '#f59e0b'], ['#13073a', '#5b2ee5', '#22d3ee'], ['#06281e', '#0f766e', '#facc15'], ['#2b0a12', '#9d174d', '#fb923c']]
        const pal = palettes[idx % palettes.length]
        const grad = f.createLinearGradient(0, 0, W, H)
        grad.addColorStop(0, pal[0]); grad.addColorStop(0.55, pal[1]); grad.addColorStop(1, pal[2])
        f.fillStyle = grad
        f.fillRect(0, 0, W, H)
        f.globalAlpha = 0.5
        for (let k = 0; k < 46; k += 1) {
          const rnd = Math.sin((idx + 1) * 999 + k * 77) * 10000
          const frac = rnd - Math.floor(rnd)
          f.fillStyle = k % 3 ? 'rgba(255,255,255,.65)' : 'rgba(255,255,255,.25)'
          f.beginPath()
          f.arc(frac * W, ((frac * 7.13) % 1) * H, 1 + (k % 5), 0, Math.PI * 2)
          f.fill()
        }
        f.globalAlpha = 0.16
        f.fillStyle = '#fff'
        f.beginPath(); f.arc(W * 0.72, H * 0.32, 150, 0, Math.PI * 2); f.fill()
        f.globalAlpha = 1
        f.fillStyle = 'rgba(255,255,255,.92)'
        f.font = '800 54px Tahoma, Arial'
        f.textAlign = 'center'
        f.fillText(String(idx + 1), W / 2, H / 2 + 18)
        return fc
      }
      const videoSeed = 1000 + Math.floor(Math.random() * 8000)
      const sleepMs = (ms) => new Promise((res) => window.setTimeout(res, ms))
      const acceptedHashes = []
      const imageFingerprint = (im) => {
        try {
          const sample = document.createElement('canvas')
          sample.width = 32; sample.height = 18
          const sctx = sample.getContext('2d')
          sctx.drawImage(im, 0, 0, sample.width, sample.height)
          const pixels = sctx.getImageData(0, 0, sample.width, sample.height).data
          let white = 0
          let bottomWhite = 0
          let bottomTotal = 0
          let luminanceSum = 0
          const luminance = []
          for (let y = 0; y < sample.height; y += 1) {
            for (let x = 0; x < sample.width; x += 1) {
              const p = (y * sample.width + x) * 4
              const r = pixels[p]; const g = pixels[p + 1]; const b = pixels[p + 2]
              const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
              luminance.push(lum)
              luminanceSum += lum
              const isWhite = r > 205 && g > 205 && b > 205 && Math.max(r, g, b) - Math.min(r, g, b) < 42
              if (isWhite) white += 1
              if (y >= Math.floor(sample.height * 0.62)) {
                bottomTotal += 1
                if (isWhite) bottomWhite += 1
              }
            }
          }
          const mean = luminanceSum / Math.max(1, luminance.length)
          const hash = luminance.map((v) => (v >= mean ? '1' : '0')).join('')
          const hamming = (a, b) => [...a].reduce((sum, ch, idx) => sum + (ch !== b[idx] ? 1 : 0), 0)
          const duplicate = acceptedHashes.some((prev) => hamming(prev, hash) <= 4)
          const looksLikeLimitCard = bottomTotal > 0 && bottomWhite / bottomTotal > 0.65 && white / Math.max(1, luminance.length) > 0.22
          return { hash, placeholder: looksLikeLimitCard || duplicate }
        } catch {
          return { hash: '', placeholder: false }
        }
      }
      if (videoSource === 'upload' && videoUploads.length) {
        for (let i = 0; i < scenePrompts.length; i++) imgs.push(videoUploads[i % videoUploads.length].el)
        setVideoProgress('يحرّك صورك المرفوعة بحركة كاميرا وتأثيرات حية لكل مشهد…')
      } else for (let i = 0; i < scenePrompts.length; i++) {
        // الخدمة المجانية المجهولة تُرجع صورة "حد الاستخدام" عند الطلبات السريعة المتتالية؛ الإيقاع القصير يتجنبها.
        if (i > 0) {
          setVideoProgress(`يولّد المشهد ${i + 1}/${scenePrompts.length}… (انتظار ~45 ثانية لتجنب حد الخدمة المجانية)`)
          await sleepMs(46000)
        } else {
          setVideoProgress(`يولّد المشهد ${i + 1}/${scenePrompts.length}…`)
        }
        let loadedImg = null
        for (let attempt = 0; attempt < 3 && !loadedImg; attempt += 1) {
          try {
            const seed = videoSeed + i * 101 + attempt * 7919
            const src = `https://image.pollinations.ai/prompt/${encodeURIComponent(scenePrompts[i])}?width=${W}&height=${H}&seed=${seed}&nologo=true&enhance=false`
            const candidate = await loadGeneratedImage(src)
            const fingerprint = imageFingerprint(candidate)
            if (fingerprint.placeholder) throw new Error('صورة حد استخدام الخدمة')
            if (fingerprint.hash) acceptedHashes.push(fingerprint.hash)
            loadedImg = candidate
          } catch {
            if (attempt < 2) await sleepMs(45000)
          }
        }
        if (!loadedImg) { loadedImg = makeFallbackScene(i); fallbackScenes += 1 }
        imgs.push(loadedImg)
      }
      if (videoEndCard) {
        const ec = document.createElement('canvas')
        ec.width = W; ec.height = H
        const g = ec.getContext('2d')
        const ecGrad = g.createLinearGradient(0, 0, W, H)
        ecGrad.addColorStop(0, '#052e22'); ecGrad.addColorStop(1, '#0f2027')
        g.fillStyle = ecGrad; g.fillRect(0, 0, W, H)
        g.textAlign = 'center'
        try { g.direction = 'rtl' } catch { /* ignore */ }
        g.fillStyle = 'rgba(255,255,255,.96)'
        g.font = `800 ${Math.round(W * 0.045)}px Tahoma, Arial`
        g.fillText('الخلاصة', W / 2, H * 0.40)
        g.font = `600 ${Math.round(W * 0.027)}px Tahoma, Arial`
        const ecLines = String(basePrompt || topic || 'درس تعليمي').split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 3)
        ecLines.forEach((line, li) => g.fillText(line.slice(0, 72), W / 2, H * 0.52 + li * Math.round(H * 0.075), W - Math.round(W * 0.12)))
        g.font = `700 ${Math.round(W * 0.023)}px Tahoma, Arial`
        g.fillStyle = 'rgba(52,211,153,.95)'
        g.fillText('انتهى الدرس — راجع النقاط الأساسية مرة أخرى', W / 2, H * 0.88)
        imgs.push(ec)
        sceneCaptions.push('')
      }
      setVideoProgress('يركّب الفيديو — حركة كاميرا حقيقية وتأثيرات حية لكل مشهد وتسجيل حي…')
      const cv = document.createElement('canvas')
      cv.width = W
      cv.height = H
      const cx = cv.getContext('2d')
      const stream = cv.captureStream(Math.max(12, Math.min(60, Number(videoFps) || 30)))
      const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9') ? 'video/webm;codecs=vp9' : MediaRecorder.isTypeSupported('video/webm;codecs=vp8') ? 'video/webm;codecs=vp8' : 'video/webm'
      const estimatedSeconds = imgs.length * (videoMotion === 'calm' ? 5.2 : videoMotion === 'cinematic' ? 4.6 : 4.2)
      const resFactor = Math.max(0.7, Math.min(2.4, (W * H) / (1280 * 720)))
      const videoBitsPerSecond = Math.max(1200000, Math.min(9000000, Math.round(((3800000 * 8) / Math.max(1, estimatedSeconds)) * resFactor)))
      const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond })
      const chunks = []
      rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data) }
      const doneRec = new Promise((res) => { rec.onstop = res })
      const motionStrength = videoMotion === 'calm' ? 0.5 : videoMotion === 'cinematic' ? 0.85 : 1.25
      const perScene = videoMotion === 'calm' ? 5200 : videoMotion === 'cinematic' ? 4600 : 4200
      const fadeMs = 550
      const smooth = (p) => { const x = Math.max(0, Math.min(1, p)); return x * x * (3 - 2 * x) }
      const lerp = (a, b, p) => a + (b - a) * p
      // مسارات كاميرا مختلفة لكل مشهد حتى لا تبدو اللقطات نسخاً ثابتة.
      const cameraPaths = [
        { s0: 1.08, s1: 1.52, x0: 55, x1: -70, y0: -18, y1: 28, r0: -0.014, r1: 0.016 },
        { s0: 1.34, s1: 1.42, x0: -150, x1: 150, y0: 14, y1: -22, r0: 0.012, r1: -0.014 },
        { s0: 1.58, s1: 1.14, x0: 80, x1: -45, y0: 38, y1: -24, r0: 0.016, r1: -0.01 },
        { s0: 1.4, s1: 1.3, x0: 150, x1: -150, y0: -20, y1: 18, r0: -0.012, r1: 0.014 },
        { s0: 1.16, s1: 1.56, x0: -45, x1: 65, y0: 45, y1: -35, r0: -0.034, r1: 0.026 },
        { s0: 1.5, s1: 1.2, x0: -70, x1: 55, y0: 85, y1: -55, r0: 0.02, r1: -0.018 },
        { s0: 1.22, s1: 1.46, x0: 0, x1: -95, y0: -65, y1: 35, r0: 0.026, r1: -0.022 },
        { s0: 1.46, s1: 1.18, x0: 95, x1: 0, y0: -30, y1: 15, r0: -0.02, r1: 0.012 },
      ]
      // غبار ضوئي متحرك يعطي عمقاً وحركة حتى على الصور الثابتة.
      const particles = Array.from({ length: 80 }, (_, i) => {
        const rnd = (n) => { const v = Math.sin((i + 1) * 127.1 + n * 311.7) * 43758.5453; return v - Math.floor(v) }
        return { x: rnd(1) * W, y: rnd(2) * H, r: 0.8 + rnd(3) * 2.6, speed: 8 + rnd(4) * 34, drift: (rnd(5) - 0.35) * 30, phase: rnd(6) * Math.PI * 2 }
      })
      // تأثيرات حية متحركة لكل مشهد (مطر/ثلج/أمواج/نجوم/أوراق/يراعات/غبار) تُرسم فوق الصورة أثناء التسجيل.
      const prand = (i, n) => { const v = Math.sin(i * 127.1 + n * 311.7) * 43758.5453; return v - Math.floor(v) }
      const drawDepthLayer = (t, local) => {
        const drift = (0.5 - local) * W * 0.06 + Math.sin(t * 0.35) * 7
        const layer = (baseY, amp, driftMul, alpha, phase) => {
          cx.beginPath()
          cx.moveTo(-40, H)
          for (let x = -40; x <= W + 40; x += 32) {
            const y = H * baseY + Math.sin((x + drift * driftMul) * 0.008 + phase) * amp + Math.sin((x + drift * driftMul) * 0.021 + phase + 1.7) * amp * 0.45 + Math.sin(t * 0.8 + x * 0.01) * 2
            cx.lineTo(x, y)
          }
          cx.lineTo(W + 40, H)
          cx.closePath()
          cx.fillStyle = `rgba(3,10,8,${alpha})`
          cx.fill()
        }
        layer(0.84, 20, 0.6, 0.16, 2.1)
        layer(0.90, 15, 1.4, 0.28, 0.4)
      }
      const drawLiveEffect = (effect, t) => {
        if (!effect || effect === 'none') return
        cx.save()
        if (effect === 'rain') {
          cx.strokeStyle = 'rgba(174,216,255,.55)'
          cx.lineWidth = 2
          cx.lineCap = 'round'
          cx.beginPath()
          for (let i = 0; i < 120; i += 1) {
            const speed = 780 + prand(i, 1) * 420
            const x = ((i * 149 + t * 150) % (W + 160)) - 80
            const y = ((i * 211 + t * speed) % (H + 80)) - 40
            cx.moveTo(x + 10, y)
            cx.lineTo(x, y + 26)
          }
          cx.stroke()
          cx.fillStyle = 'rgba(190,225,255,.45)'
          for (let i = 0; i < 24; i += 1) {
            const phase = (t * 1.3 + i * 0.37) % 1
            cx.beginPath()
            cx.ellipse(prand(i, 5) * W, H - 10 - phase * 12, 4 + phase * 11, 1.6 + phase * 2.4, 0, 0, Math.PI * 2)
            cx.fill()
          }
        } else if (effect === 'snow') {
          cx.fillStyle = '#fff'
          for (let i = 0; i < 90; i += 1) {
            const speed = 55 + prand(i, 2) * 110
            const baseX = prand(i, 3) * (W + 60) - 30
            const x = baseX + Math.sin(t * (0.7 + prand(i, 4)) + i) * 34
            const y = ((prand(i, 5) * H + t * speed) % (H + 30)) - 15
            cx.globalAlpha = 0.35 + prand(i, 6) * 0.6
            cx.beginPath(); cx.arc(x, y, 1.4 + prand(i, 7) * 3, 0, Math.PI * 2); cx.fill()
          }
        } else if (effect === 'waves') {
          for (let layer = 0; layer < 3; layer += 1) {
            cx.beginPath()
            cx.moveTo(0, H)
            for (let x = 0; x <= W; x += 24) {
              const y = H * (0.76 + layer * 0.07) + Math.sin(x * 0.012 + t * (1.1 + layer * 0.5) + layer * 2) * 11 + Math.sin(x * 0.03 - t * 0.8) * 4
              cx.lineTo(x, y)
            }
            cx.lineTo(W, H)
            cx.closePath()
            cx.fillStyle = `rgba(14,116,144,${0.22 + layer * 0.16})`
            cx.fill()
          }
          cx.strokeStyle = 'rgba(255,255,255,.35)'
          cx.lineWidth = 1.6
          for (let i = 0; i < 14; i += 1) {
            const y = H * 0.8 + prand(i, 8) * H * 0.18
            const x = ((prand(i, 9) * W + t * (60 + prand(i, 10) * 90)) % (W + 140)) - 70
            cx.beginPath(); cx.arc(x, y, 10 + prand(i, 11) * 18, Math.PI * 1.05, Math.PI * 1.95); cx.stroke()
          }
        } else if (effect === 'stars') {
          cx.fillStyle = '#fff'
          for (let i = 0; i < 140; i += 1) {
            const x = prand(i, 1) * W
            const y = prand(i, 2) * H * 0.85
            const tw = 0.25 + 0.75 * Math.abs(Math.sin(t * (1 + prand(i, 3) * 2) + i * 1.7))
            cx.globalAlpha = tw
            const r = 0.8 + prand(i, 4) * 2.4
            cx.beginPath(); cx.arc(x, y, r, 0, Math.PI * 2); cx.fill()
            if (i % 18 === 0) {
              cx.globalAlpha = tw * 0.8
              cx.strokeStyle = '#fff'; cx.lineWidth = 1.2
              const s = 5 + tw * 6
              cx.beginPath()
              cx.moveTo(x - s, y); cx.lineTo(x + s, y); cx.moveTo(x, y - s); cx.lineTo(x, y + s)
              cx.stroke()
            }
          }
        } else if (effect === 'leaves') {
          for (let i = 0; i < 42; i += 1) {
            const speed = 38 + prand(i, 2) * 70
            const x = prand(i, 3) * (W + 80) - 40 + Math.sin(t * (0.5 + prand(i, 4)) + i * 2.1) * 46
            const y = ((prand(i, 5) * (H + 60) + t * speed) % (H + 70)) - 35
            const rot = t * (0.6 + prand(i, 6) * 1.4) + i
            const colors = ['rgba(74,222,128,.85)', 'rgba(163,230,53,.85)', 'rgba(251,191,36,.85)', 'rgba(34,197,94,.85)']
            cx.save()
            cx.translate(x, y)
            cx.rotate(rot)
            cx.fillStyle = colors[i % colors.length]
            cx.beginPath(); cx.ellipse(0, 0, 7 + prand(i, 7) * 6, 3.5 + prand(i, 8) * 3, 0, 0, Math.PI * 2); cx.fill()
            cx.restore()
          }
        } else if (effect === 'fireflies') {
          for (let i = 0; i < 36; i += 1) {
            const sx = 0.22 + prand(i, 1) * 0.4
            const sy = 0.18 + prand(i, 2) * 0.35
            const x = W / 2 + Math.sin(t * sx + i * 1.93) * W * 0.42
            const y = H / 2 + Math.cos(t * sy + i * 2.47) * H * 0.34
            const glow = 0.3 + 0.7 * Math.abs(Math.sin(t * 1.4 + i * 2.3))
            cx.globalAlpha = 0.16 * glow
            cx.fillStyle = '#fde68a'
            cx.beginPath(); cx.arc(x, y, 9, 0, Math.PI * 2); cx.fill()
            cx.globalAlpha = 0.85 * glow
            cx.beginPath(); cx.arc(x, y, 2.2, 0, Math.PI * 2); cx.fill()
          }
        } else {
          // dust — غبار ضوئي
          for (const pt of particles) {
            const px = ((pt.x + t * pt.drift) % (W + 30) + W + 30) % (W + 30) - 15
            const py = ((pt.y + t * pt.speed) % (H + 30) + H + 30) % (H + 30) - 15
            const tw = 0.35 + 0.65 * Math.abs(Math.sin(t * 1.7 + pt.phase))
            cx.globalAlpha = 0.5 * tw
            cx.fillStyle = '#fff'
            cx.beginPath(); cx.arc(px, py, pt.r, 0, Math.PI * 2); cx.fill()
          }
        }
        cx.restore()
        cx.globalAlpha = 1
      }
      const vignette = cx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.38, W / 2, H / 2, Math.max(W, H) * 0.72)
      vignette.addColorStop(0, 'rgba(0,0,0,0)')
      vignette.addColorStop(1, 'rgba(0,0,0,0.34)')
      const drawScene = (sceneIdx, progRaw, alpha) => {
        const im = imgs[sceneIdx]
        if (!im) return
        const p = smooth(progRaw)
        const cam = cameraPaths[sceneIdx % cameraPaths.length]
        const rawScale = lerp(cam.s0, cam.s1, p)
        const scale = 1 + (rawScale - 1) * motionStrength
        const iw = im.naturalWidth || im.width || W
        const ih = im.naturalHeight || im.height || H
        const cover = Math.max(W / iw, H / ih) * scale
        const dw = iw * cover
        const dh = ih * cover
        const cxp = W / 2 + lerp(cam.x0, cam.x1, p) * motionStrength
        const cyp = H / 2 + lerp(cam.y0, cam.y1, p) * motionStrength
        const rot = lerp(cam.r0, cam.r1, p) * motionStrength
        cx.save()
        cx.globalAlpha = alpha
        cx.translate(cxp, cyp)
        cx.rotate(rot)
        cx.drawImage(im, -dw / 2, -dh / 2, dw, dh)
        cx.restore()
        cx.globalAlpha = 1
        if (brandText.trim()) {
          try {
            cx.save()
            cx.globalAlpha = Math.max(0.15, Math.min(1, alpha))
            cx.font = `800 ${Math.round(W * 0.028)}px Tahoma, Arial`
            cx.textAlign = 'left'
            const tw = cx.measureText(brandText.trim()).width
            cx.fillStyle = 'rgba(0,0,0,.45)'
            cx.beginPath(); cx.roundRect(14, 14, tw + 26, 40, 10); cx.fill()
            cx.fillStyle = '#fff'
            cx.fillText(brandText.trim(), 27, 42)
            cx.restore()
            cx.globalAlpha = 1
          } catch { /* ignore */ }
        }
      }
      const renderAt = (el) => {
        const clamped = Math.max(0, Math.min(total - 1, el))
        const idx = Math.min(imgs.length - 1, Math.floor(clamped / perScene))
        const local = (clamped - idx * perScene) / perScene
        cx.fillStyle = '#000'
        cx.fillRect(0, 0, W, H)
        drawScene(idx, Math.min(1, local), 1)
        if (idx + 1 < imgs.length && local > 1 - fadeMs / perScene) {
          drawScene(idx + 1, 0, (local - (1 - fadeMs / perScene)) / (fadeMs / perScene))
        }
        // مسح ضوئي متحرك خفيف فوق المشهد.
        const sweepX = -W * 0.35 + smooth(local) * W * 1.7
        const sweep = cx.createLinearGradient(sweepX - 180, 0, sweepX + 180, 0)
        sweep.addColorStop(0, 'rgba(255,255,255,0)')
        sweep.addColorStop(0.5, 'rgba(255,255,255,0.10)')
        sweep.addColorStop(1, 'rgba(255,255,255,0)')
        cx.fillStyle = sweep
        cx.fillRect(0, 0, W, H)
        // تأثير حي متحرك حسب وصف المشهد + طبقة عمق أمامية تتحرك عكس الكاميرا.
        const elapsedSec = clamped / 1000
        const sceneEffect = videoEffect === 'auto'
          ? detectVideoEffect(`${scenePrompts[idx] || ''} ${sceneCaptions[idx] || ''} ${basePrompt}`)
          : videoEffect === 'whiteboard' ? 'none' : videoEffect
        if (sceneEffect !== 'none') drawDepthLayer(elapsedSec, local)
        drawLiveEffect(sceneEffect, elapsedSec)
        cx.fillStyle = vignette
        cx.fillRect(0, 0, W, H)
        // شريط التعليق العربي + رقم المشهد وشريط التقدم.
        const capGrad = cx.createLinearGradient(0, H - 118, 0, H)
        capGrad.addColorStop(0, 'rgba(0,0,0,0)')
        capGrad.addColorStop(1, 'rgba(0,0,0,0.78)')
        cx.fillStyle = capGrad
        cx.fillRect(0, H - 118, W, 118)
        cx.fillStyle = 'rgba(255,255,255,.96)'
        cx.font = '700 27px Tahoma, Arial'
        cx.textAlign = 'center'
        try { cx.direction = 'rtl' } catch { /* ignore */ }
        const capWords = String(sceneCaptions[idx] || '').slice(0, 100).split(/\s+/).filter(Boolean)
        const capReveal = capWords.length ? Math.max(1, Math.ceil(capWords.length * Math.min(1, local * 1.15))) : 0
        const capShown = capWords.slice(0, capReveal).join(' ')
        const capIn = smooth(Math.min(1, local * 2.6))
        cx.globalAlpha = capIn
        cx.fillText(capShown, W / 2, H - 34 + (1 - capIn) * 16, W - 90)
        cx.globalAlpha = 1
        try { cx.direction = 'ltr' } catch { /* ignore */ }
        cx.fillStyle = 'rgba(255,255,255,.92)'
        cx.font = '700 19px Tahoma, Arial'
        cx.textAlign = 'left'
        cx.fillText(`${idx + 1}/${imgs.length}`, 24, 38)
        cx.fillStyle = 'rgba(255,255,255,.25)'
        cx.fillRect(24, H - 14, W - 48, 5)
        cx.fillStyle = '#34d399'
        cx.fillRect(24, H - 14, (W - 48) * Math.max(0, Math.min(1, clamped / total)), 5)
      }
      const t0 = performance.now()
      const total = perScene * imgs.length
      renderAt(0)
      rec.start(100)
      await new Promise((resolve) => {
        let timer = null
        const frame = () => {
          const el = performance.now() - t0
          if (el >= total) { renderAt(total); if (timer) window.clearInterval(timer); resolve(); return }
          renderAt(el)
          setVideoProgress(`يركّب الفيديو… المشهد ${Math.min(imgs.length, Math.floor(el / perScene) + 1)}/${imgs.length} · ${Math.round((el / total) * 100)}%`)
        }
        // مؤقت ثابت (لا requestAnimationFrame) حتى يستمر التسجيل حتى لو جُمّدت رسوم التبويب غير النشطة.
        timer = window.setInterval(frame, 16)
        frame()
      })
      rec.stop()
      await doneRec
      const blob = new Blob(chunks, { type: 'video/webm' })
      if (!blob.size) throw new Error('أنتج المسجّل ملفاً فارغاً')
      setVideoUrl(URL.createObjectURL(blob))
      setVideoInfo({
        scenes: imgs.length - (videoEndCard ? 1 : 0),
        effect: videoEffect === 'auto' ? 'تلقائي حسب المشهد' : videoEffect,
        res: `${W}×${H}`,
        durationSec: Math.round(total / 1000),
        sizeMb: (blob.size / 1048576).toFixed(2),
        motion: videoMotion === 'calm' ? 'هادئة' : videoMotion === 'cinematic' ? 'سينمائية' : 'ديناميكية',
      })
      setVideoProgress(fallbackScenes ? `اكتمل الفيديو — استُبدل ${fallbackScenes} مشهد تعذّر توليده بمشهد مولّد محلياً` : '')
      pushToast(fallbackScenes ? 'اكتمل توليد الفيديو مع مشهد احتياطي واحد على الأقل' : 'اكتمل توليد الفيديو بحركة كاميرا واضحة', fallbackScenes ? 'warn' : 'ok')
    } catch (e) {
      setVideoProgress('')
      pushToast(`تعذّر توليد الفيديو: ${e?.message || 'خطأ'}`, 'warn')
    } finally {
      setVideoBusy(false)
    }
  }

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
    if (chartSource === 'venn') {
      const topicText = topic.trim()
      const source = sourceText.trim()
      if (!topicText && !source) { pushToast('اكتب الموضوعين للمقارنة أولًا (مثال: التمثيل الضوئي ضد التنفس الخلوي)', 'warn'); return }
      const text = await callAI(
        'أنت مدرس يقارن بين مفهومين. أعد JSON فقط بلا أي نص خارجي:\n{"a":{"title":"المفهوم الأول","items":["نقطة قصيرة"]},"b":{"title":"المفهوم الثاني","items":["نقطة قصيرة"]},"both":["نقطة مشتركة"]}\nقواعد: 3-5 نقاط قصيرة لكل جانب، ونقاط مشتركة حقيقية فقط.',
        `قارن المخطط: ${topicText}${source ? `\n\nالمصدر:\n${source.slice(0, 12000)}` : ''}`,
      )
      const data = parseJsonObject(text)
      const normSide = (s) => ({ title: String(s?.title || '').trim(), items: (Array.isArray(s?.items) ? s.items : []).map((x) => String(x).trim()).filter(Boolean).slice(0, 5) })
      const vd = { a: normSide(data?.a), b: normSide(data?.b), both: (Array.isArray(data?.both) ? data.both : []).map((x) => String(x).trim()).filter(Boolean).slice(0, 5) }
      if (!vd.a.title || !vd.b.title || (!vd.a.items.length && !vd.b.items.length)) throw new Error('لم يُنتج مخطط مقارنة صالحًا — وضّح الموضوعين وحاول مجددًا')
      setVennData(vd)
      setChartBars([])
      setChartTitle(topicText || 'مخطط مقارنة')
      pushToast('أُنشئ مخطط المقارنة (Venn)', 'ok')
      return
    }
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
    setVennData(null)
    setChartBars(bars)
    setChartTitle(title)
    setChartUnit(unit)
    pushToast(`أُنشئ المخطط: ${bars.length} أعمدة`, 'ok')
  })

  const generateTimeline = () => runGenerate('يرسم الخط الزمني…', async () => {
    const topicText = topic.trim()
    const source = sourceText.trim()
    if (!topicText && !source) { pushToast('اكتب موضوع الخط الزمني أو الصق مصدره أولاً', 'warn'); return }
    const text = await callAI(
      'أنت مؤرخ ومدرس. أعد JSON فقط بلا أي نص خارجي:\n{"title":"عنوان الخط الزمني","events":[{"year":"السنة أو العصر","label":"الحدث","desc":"شرح قصير سطر واحد"}]}\nقواعد: 6 إلى 12 حدثًا مرتبة زمنيًا من الأقدم إلى الأحدث، تواريخ دقيقة حيث أمكن.',
      `الموضوع: ${topicText || '(من النص المرفق)'}\n\n${source ? `المصدر — ابنِ الأحداث منه:\n${source.slice(0, 12000)}` : ''}`,
    )
    const data = parseJsonObject(text)
    const events = (Array.isArray(data?.events) ? data.events : [])
      .map((e) => ({ year: String(e?.year || e?.date || '').trim(), label: String(e?.label || e?.title || '').trim(), desc: String(e?.desc || e?.description || '').trim() }))
      .filter((e) => e.year && e.label)
      .slice(0, 20)
    if (events.length < 3) throw new Error(`لم تُنتج أحداثًا كافية. ردّ النموذج بدأ بـ: ${String(text || '').slice(0, 150) || 'فارغ'}`)
    setTimelineEvents(events)
    setTimelineTitle(String(data?.title || topicText || 'خط زمني').slice(0, 90))
    pushToast(`رُسم خط زمني من ${events.length} أحداث`, 'ok')
  })

  const generateReport = () => runGenerate('يُنشئ التقرير…', async () => {
    const topicText = topic.trim()
    const source = sourceText.trim()
    if (!topicText && !source) { pushToast('اكتب موضوع التقرير أو الصق مصدره أولاً', 'warn'); return }
    let webNotes = ''
    try {
      const wr = topicText ? await webResearch(topicText) : null
      if (wr?.notes) webNotes = wr.notes
    } catch { /* البحث اختياري هنا */ }
    const text = await callAI(
      'أنت كاتب تقارير محترف بالعربية. اكتب تقريرًا منظمًا بتنسيق Markdown: عنوان رئيسي، ملخص تنفيذي قصير، مقدمة، تحليل بأقسام فرعية، جدول مقارنة إن ناسب الموضوع، ثم توصيات وخاتمة وقسم «المراجع» من نتائج البحث المرفقة إن وُجدت. استند إلى المصدر ونتائج البحث المرفقة ولا تخترع أرقامًا.',
      `نوع التقرير: ${reportType}\nالموضوع: ${topicText || '(من النص المرفق)'}\n\n${source ? `المصدر:\n${source.slice(0, 14000)}` : ''}${webNotes ? `\n\nنتائج بحث ويب حقيقية — اعتمدها واذكر مصادرها في قسم المراجع:\n${webNotes.slice(0, 6000)}` : ''}`,
    )
    if (!String(text || '').trim()) throw new Error('ردّ النموذج فارغًا — حاول مرة أخرى')
    setReportText(String(text).trim())
    setReportTitle(`${reportType}: ${topicText || 'تقرير'}`.slice(0, 90))
    pushToast('جهز التقرير', 'ok')
  })

  const generateExecSummary = () => runGenerate('يلخّص تنفيذيًا…', async () => {
    if (!reportText) return
    const text = await callAI(
      'لخّص التقرير التالي في ملخص تنفيذي من صفحة واحدة: أهم 5 نقاط مرقمة ثم خلاصة في سطر واحد. بالعربية وبتنسيق Markdown مختصر.',
      reportText.slice(0, 14000),
    )
    if (!String(text || '').trim()) throw new Error('ردّ النموذج فارغًا — حاول مرة أخرى')
    setExecSummary(String(text).trim())
    pushToast('جهز الملخص التنفيذي', 'ok')
  })

  const chartMax = Math.max(1, ...chartBars.map((b) => Math.abs(b.value)))

  const attemptsStats = useMemo(() => {
    const dayKey = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}` }
    const days = new Set(attempts.map((a) => dayKey(a.at)))
    let streak = 0
    const cursor = new Date()
    if (!days.has(dayKey(cursor.getTime()))) cursor.setDate(cursor.getDate() - 1)
    while (days.has(dayKey(cursor.getTime()))) { streak += 1; cursor.setDate(cursor.getDate() - 1) }
    const totalQ = attempts.reduce((s, a) => s + (a.total || 0), 0)
    const totalMin = Math.round(attempts.reduce((s, a) => s + (a.durationSec || 0), 0) / 60)
    const todayKey = dayKey(Date.now())
    const todayQ = attempts.filter((a) => dayKey(a.at) === todayKey).reduce((s, a) => s + (a.total || 0), 0)
    const badges = [
      { label: 'أول اختبار', ok: attempts.length >= 1 },
      { label: '٥ اختبارات', ok: attempts.length >= 5 },
      { label: 'علامة كاملة', ok: attempts.some((a) => a.total && a.correct === a.total) },
      { label: 'سلسلة ٣ أيام', ok: streak >= 3 },
      { label: 'سلسلة ٧ أيام', ok: streak >= 7 },
      { label: '١٠٠ سؤال منجز', ok: totalQ >= 100 },
    ]
    return { totalQ, totalMin, streak, todayQ, badges }
  }, [attempts])

  const analyzeWeakness = () => runGenerate('يحلّل نقاط الضعف…', async () => {
    const wrongs = [...new Set(attempts.flatMap((a) => a.wrong || []))].slice(-25)
    if (!wrongs.length) { pushToast('لا أخطاء مسجلة بعد — أنجز اختبارًا أولًا', 'warn'); return }
    const text = await callAI(
      'أنت مرشد تعليمي. حلّل أسئلة أخطأ فيها الطالب: حدّد أنماط الأخطاء المشتركة (مفاهيم ناقصة)، ثم اقترح خطة مراجعة محددة بترتيب الأولوية. بالعربية وبتنسيق Markdown مختصر.',
      `أسئلة أخطأ فيها الطالب:\n${wrongs.map((w, i) => `${i + 1}. ${w}`).join('\n')}`,
    )
    if (!String(text || '').trim()) throw new Error('ردّ النموذج فارغًا — حاول مرة أخرى')
    setWeakText(String(text).trim())
    pushToast('جهز تحليل نقاط الضعف', 'ok')
  })

  const downloadSlidesHtml = async () => {
    if (!slides.length) return
    await saveTextFile(buildSlidesHtml(deckTitle || topic || 'شرائح', slides, slideTheme), fileName(deckTitle || topic || 'شرائح', 'html'), 'text/html;charset=utf-8')
    pushToast('نُزّل ملف الشرائح (يُفتح في المتصفح للعرض، ويُطبع PDF من Ctrl+P)', 'ok')
  }

  const downloadPptx = async () => {
    if (!slides.length) return
    try {
      const blob = await buildPptxBlob(slides, deckTitle || topic || 'شرائح', slideTheme)
      await saveBlobFile(blob, fileName(deckTitle || topic || 'شرائح', 'pptx'))
      pushToast('نُزّل ملف PowerPoint (.pptx)', 'ok')
    } catch (err) {
      pushToast(`تعذّر إنشاء ملف PowerPoint: ${err?.message || 'خطأ'}`, 'warn')
    }
  }

  const downloadRevision = async () => {
    if (!questions.length) return
    const title = examTitle || topic || 'مراجعة'
    await saveTextFile(buildRevisionHtml(title, questions), fileName(`${title} — نشرة مراجعة`, 'html'), 'text/html;charset=utf-8')
    pushToast('نُزّلت نشرة المراجعة (أسئلة بإجاباتها)', 'ok')
  }

  const fieldCls = 'field w-full rounded-xl px-3 py-2 text-[12px] text-slate-100 outline-none'
  const labelCls = 'mb-1 block text-[11px] font-bold text-slate-300'
  const primaryBtn = 'inline-flex items-center gap-1.5 rounded-xl bg-emerald-400 px-4 py-2 text-[12px] font-extrabold text-[#052e22] shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-300 disabled:opacity-40'
  const ghostBtn = 'inline-flex items-center gap-1.5 rounded-xl border border-white/[0.09] bg-white/[0.03] px-3 py-1.5 text-[11px] font-semibold text-slate-200 transition hover:bg-white/[0.06] disabled:opacity-40'

  return (
    <div className="h-full min-h-0 overflow-y-auto scroll-thin">
      <style>{`
        .edu-sheet { display: none; }
        @keyframes edu-dash { to { stroke-dashoffset: -24; } }
        @keyframes edu-confetti-fall { 0% { transform: translateY(0) rotate(0deg); opacity: 1; } 100% { transform: translateY(420px) rotate(340deg); opacity: 0; } }
        .edu-confetti { position: absolute; top: -12px; width: 8px; height: 14px; border-radius: 2px; opacity: 0; animation-name: edu-confetti-fall; animation-timing-function: linear; animation-iteration-count: infinite; pointer-events: none; }
        .edu-shape-anim { stroke-dasharray: 7 5; animation: edu-dash 1.4s linear infinite; }
        @media (prefers-reduced-motion: reduce) { .edu-shape-anim { animation: none; } }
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
            { id: 'video', label: 'فيديو ذكاء اصطناعي', icon: 'Clapperboard' },
            { id: 'videostudio', label: 'استوديو فيديو حقيقي', icon: 'Film' },
            { id: 'videolab', label: 'مختبر فيديو+', icon: 'Wand2' },
            { id: 'mindmap', label: 'خريطة ذهنية', icon: 'Brain' },
            { id: 'chart', label: 'مخطط بياني', icon: 'BarChart3' },
            { id: 'timeline', label: 'خط زمني', icon: 'History' },
            { id: 'reports', label: 'تقارير', icon: 'FileText', badge: 'جديد' },
            { id: 'study', label: 'تلخيص وشرح وخطة', icon: 'BookOpen' },
            { id: 'boost', label: 'أدوات مذاكرة ذكية', icon: 'Sparkles' },
            { id: 'edulab', label: 'مختبر التعلم الذكي', icon: 'FlaskConical' },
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
          <button type="button" onClick={dailyChallenge} disabled={busy} className={`${busy ? '' : 'ms-auto '}inline-flex items-center gap-1.5 rounded-full border border-amber-300/35 bg-amber-400/10 px-3 py-2 text-[11px] font-extrabold text-amber-100 transition hover:bg-amber-400/20 disabled:opacity-40`}>
            <Icon name="Zap" size={12} /> تحدي اليوم (5 أسئلة)
          </button>
        </div>

        {errorText && (
          <div className="mt-3 flex items-start gap-2 rounded-2xl border border-rose-400/25 bg-rose-500/[0.08] px-3.5 py-2.5" role="alert">
            <Icon name="AlertTriangle" size={14} className="mt-0.5 shrink-0 text-rose-300" />
            <p className="min-w-0 flex-1 break-words text-[11.5px] leading-relaxed text-rose-100">{errorText}</p>
            <button type="button" onClick={() => setErrorText('')} aria-label="إغلاق التنبيه" className="shrink-0 text-rose-300 hover:text-white"><Icon name="X" size={13} /></button>
          </div>
        )}

        {tab === 'edulab' && (
          <EducationLab ask={callAI} askVision={askVisionEdu} pushToast={pushToast} topic={topic} sourceText={sourceText} />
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
                <div>
                  <label htmlFor="edu-chapters" className={labelCls}>الفصول المطلوبة (اختياري)</label>
                  <input id="edu-chapters" value={chapters} onChange={(e) => setChapters(e.target.value)} placeholder="مثال: الوحدة الأولى، الدرس الثاني والثالث" className={fieldCls} />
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
                  <div className="col-span-2 flex flex-wrap gap-1.5">
                    <button type="button" onClick={() => setDuelMode((v) => !v)} aria-pressed={duelMode} className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[10.5px] font-bold transition ${duelMode ? 'bg-emerald-400 text-[#052e22]' : 'border border-white/10 text-slate-300 hover:bg-white/[0.06]'}`}><Icon name="Users" size={11} /> لاعبان على نفس الجهاز</button>
                    <button type="button" onClick={() => setWebSources((v) => !v)} aria-pressed={webSources} className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[10.5px] font-bold transition ${webSources ? 'bg-emerald-400 text-[#052e22]' : 'border border-white/10 text-slate-300 hover:bg-white/[0.06]'}`}><Icon name="Globe" size={11} /> مصادر ويب عند التوليد</button>
                    <button type="button" onClick={() => { const next = !silentMode; setSilentMode(next); try { localStorage.setItem('aios_edu_silent', next ? '1' : '0') } catch { /* ignore */ } }} aria-pressed={silentMode} className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[10.5px] font-bold transition ${silentMode ? 'bg-amber-400 text-[#451a03]' : 'border border-white/10 text-slate-300 hover:bg-white/[0.06]'}`}><Icon name="EyeOff" size={11} /> وضع الامتحان الصامت (بلا تصحيح فوري)</button>
                  </div>
                  <div>
                    <label htmlFor="edu-minutes" className={labelCls}>مؤقّت الامتحان</label>
                    <select id="edu-minutes" value={examMinutes} onChange={(e) => setExamMinutes(Number(e.target.value))} className={fieldCls}>
                      <option value={0}>بدون مؤقّت</option>
                      {[5, 10, 15, 30, 60].map((n) => <option key={n} value={n}>{n} دقائق</option>)}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="edu-marks" className={labelCls}>درجة كل سؤال</label>
                    <select id="edu-marks" value={qMarks} onChange={(e) => setQMarks(Number(e.target.value))} className={fieldCls}>
                      {[1, 2, 5].map((n) => <option key={n} value={n}>{n} {n === 1 ? 'درجة' : 'درجات'}</option>)}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="edu-numstyle" className={labelCls}>نوع الأرقام</label>
                    <select id="edu-numstyle" value={numStyle} onChange={(e) => setNumStyle(e.target.value)} className={fieldCls}>
                      <option value="western">غربية (123)</option>
                      <option value="eastern">مشرقية (١٢٣)</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="edu-lang" className={labelCls}>لغة الأسئلة</label>
                    <select id="edu-lang" value={eduLang} onChange={(e) => setEduLang(e.target.value)} className={fieldCls}>
                      <option value="ar">العربية</option>
                      <option value="en">English</option>
                    </select>
                  </div>
                  <div className="col-span-2">
                    <label htmlFor="edu-printscale" className={labelCls}>حجم خط ورقة الطباعة</label>
                    <select id="edu-printscale" value={printScale} onChange={(e) => setPrintScale(e.target.value)} className={fieldCls}>
                      <option value="sm">صغير (أسئلة أكثر في الصفحة)</option>
                      <option value="md">متوسط</option>
                      <option value="lg">كبير (قراءة أسهل)</option>
                    </select>
                  </div>
                </div>
                <button type="button" onClick={generateExam} disabled={busy} className={`${primaryBtn} w-full justify-center`}>
                  <Icon name="Sparkles" size={14} /> {busy ? 'جارٍ الإنشاء…' : 'أنشئ الاختبار'}
                </button>
                <button type="button" onClick={placementTest} disabled={busy} className={`${ghostBtn} w-full justify-center`}><Icon name="Target" size={12} /> اختبار تحديد المستوى (12 سؤالًا)</button>
                <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-2.5">
                  <label htmlFor="edu-import" className={labelCls}>أو استورد أسئلة جاهزة من نص</label>
                  <textarea id="edu-import" value={importText} onChange={(e) => setImportText(e.target.value)} rows={4} placeholder={'سطر لكل سؤال بالصيغة:\nالسؤال | خيار1 | خيار2 | خيار3 | خيار4 | رقم الصحيح 1-4'} className={`${fieldCls} resize-y`} />
                  <button type="button" onClick={parseImportQuestions} disabled={!importText.trim()} className={`${ghostBtn} mt-2 w-full justify-center`}><Icon name="UploadCloud" size={12} /> استورد الأسئلة</button>
                </div>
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
                    <span className="rounded-full bg-emerald-400/10 px-2 py-0.5 text-[10px] font-bold text-emerald-200">{duelMode ? `اللاعب 1: ${dn(duelScores[0])} · اللاعب 2: ${dn(duelScores[1])}` : `النقاط: ${dn(points)} / ${dn(totalMarks)}`}</span>
                    {duelMode && <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] font-bold text-slate-200">دور اللاعب {dn((qIndex % 2) + 1)}</span>}
                    <span className="rounded-full bg-white/[0.05] px-2 py-0.5 font-mono text-[10px] text-slate-300" dir="ltr">{clock}</span>
                    {remainSec != null && (
                      <span className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ${remainSec < 60 ? 'bg-rose-500/20 text-rose-200' : 'bg-amber-400/10 text-amber-200'}`} dir="ltr" aria-label="الوقت المتبقي">⏱ {remainClock}</span>
                    )}
                    <span className="ms-auto flex flex-wrap gap-1">
                      <button type="button" onClick={() => speakText(current.question)} className={ghostBtn}><Icon name="Volume2" size={11} /> استمع</button>
                      <button type="button" onClick={makeVariantB} className={ghostBtn}><Icon name="Repeat" size={11} /> نموذج مختلف</button>
                      <button type="button" onClick={addToBank} className={ghostBtn}><Icon name="Database" size={11} /> أضف للبنك</button>
                      <button type="button" onClick={() => saveCurrentSet('exam')} className={ghostBtn}><Icon name="Save" size={11} /> حفظ</button>
                      <button type="button" onClick={() => { setPrintMode('exam'); window.setTimeout(() => window.print(), 80) }} className={ghostBtn}><Icon name="Printer" size={11} /> طباعة</button>
                      <button type="button" onClick={() => { setPrintMode('answers'); window.setTimeout(() => window.print(), 80) }} className={ghostBtn}><Icon name="BookOpen" size={11} /> دفتر الإجابة</button>
                      <button type="button" onClick={() => sharePayload({ kind: 'exam', title: examTitle || topic || 'اختبار', questions })} className={ghostBtn}><Icon name="Link2" size={11} /> مشاركة</button>
                      <button type="button" onClick={downloadExamHtml} className={ghostBtn}><Icon name="Download" size={11} /> تنزيل HTML</button>
                    </span>
                  </div>
                  <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/[0.06]" role="progressbar" aria-valuenow={qIndex + 1} aria-valuemax={questions.length}>
                    <div className="h-full rounded-full bg-emerald-400 transition-all" style={{ width: `${((qIndex + 1) / questions.length) * 100}%` }} />
                  </div>

                  <p className="mt-4 text-[14px] font-bold leading-relaxed text-slate-100">{dn(current.question)}</p>
                  {current.shape && (
                    <div className="mx-auto mt-3 w-full max-w-[340px] rounded-xl border border-white/[0.08] bg-white/[0.02] p-2">
                      <ShapeFigure shape={current.shape} />
                    </div>
                  )}

                  {current.type === 'multi' ? (
                    <div className="mt-3 space-y-2">
                      <p className="text-[11px] font-bold text-slate-400">اختر كل الإجابات الصحيحة ثم تحقق:</p>
                      <div className="grid gap-1.5 sm:grid-cols-2">
                        {current.options.map((opt, oi) => {
                          const picks = multiPicks[qIndex] || []
                          const isChosen = picks.includes(oi)
                          const isCorrect = (current.answerIndexes || []).includes(oi)
                          const showState = revealed[qIndex]
                          const cls = showState && isCorrect
                            ? 'border-emerald-300/50 bg-emerald-400/[0.14] text-emerald-100'
                            : showState && isChosen && !isCorrect
                              ? 'border-rose-400/50 bg-rose-500/[0.12] text-rose-100'
                              : isChosen
                                ? 'border-white/30 bg-white/[0.1] text-white'
                                : 'border-white/[0.09] bg-white/[0.03] text-slate-200 hover:bg-white/[0.06]'
                          return (
                            <button key={oi} type="button" disabled={!!revealed[qIndex]} aria-pressed={isChosen}
                              onClick={() => setMultiPicks((m) => { const cur = m[qIndex] || []; return { ...m, [qIndex]: cur.includes(oi) ? cur.filter((x) => x !== oi) : [...cur, oi] } })}
                              className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-right text-[12px] font-semibold transition ${cls}`}>
                              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-white/[0.07] text-[11px] font-black">{LETTERS[oi] || oi + 1}</span>
                              <span className="min-w-0 flex-1">{dn(opt)}</span>
                              {showState && isCorrect && <Icon name="Check" size={14} className="shrink-0 text-emerald-300" />}
                              {showState && isChosen && !isCorrect && <Icon name="X" size={14} className="shrink-0 text-rose-300" />}
                            </button>
                          )
                        })}
                      </div>
                      {!revealed[qIndex] && <button type="button" onClick={checkMulti} disabled={!(multiPicks[qIndex]?.length)} className={ghostBtn}>تحقق من اختياراتي</button>}
                    </div>
                  ) : current.type === 'match' ? (
                    <div className="mt-3 space-y-1.5">
                      <p className="text-[11px] font-bold text-slate-400">صِل كل عنصر في العمود الأول بما يقابله: اضغط العنصر ثم مقابله.</p>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="space-y-1.5">
                          {(current.pairs || []).map((p, pi) => {
                            const paired = (matchPicks[qIndex] || {})[pi]
                            return (
                              <button key={pi} type="button" disabled={!!revealed[qIndex]} onClick={() => setMatchSelLeft(pi)} aria-pressed={matchSelLeft === pi}
                                className={`flex w-full items-center gap-2 rounded-xl border px-3 py-2 text-right text-[12px] font-semibold transition ${matchSelLeft === pi ? 'border-emerald-300/50 bg-emerald-400/[0.12] text-white' : 'border-white/[0.09] bg-white/[0.03] text-slate-200 hover:bg-white/[0.06]'}`}>
                                <span className="min-w-0 flex-1">{dn(p.left)}</span>
                                {paired != null && <span className="shrink-0 text-[11px] text-emerald-300">← {dn(current.shuffledRights[paired]?.text)}</span>}
                              </button>
                            )
                          })}
                        </div>
                        <div className="space-y-1.5">
                          {(current.shuffledRights || []).map((r, ri2) => {
                            const usedBy = Object.entries(matchPicks[qIndex] || {}).find(([, v]) => v === ri2)
                            const isRight = usedBy && r.pair === Number(usedBy[0])
                            const cls = revealed[qIndex] && usedBy
                              ? (isRight ? 'border-emerald-300/50 bg-emerald-400/[0.14] text-emerald-100' : 'border-rose-400/50 bg-rose-500/[0.12] text-rose-100')
                              : usedBy ? 'border-white/25 bg-white/[0.08] text-white' : 'border-white/[0.09] bg-white/[0.03] text-slate-200 hover:bg-white/[0.06]'
                            return (
                              <button key={ri2} type="button" disabled={!!revealed[qIndex]} onClick={() => { if (matchSelLeft == null) return; setMatchPicks((m) => ({ ...m, [qIndex]: { ...(m[qIndex] || {}), [matchSelLeft]: ri2 } })); setMatchSelLeft(null) }}
                                className={`w-full rounded-xl border px-3 py-2 text-right text-[12px] font-semibold transition ${cls}`}>{dn(r.text)}</button>
                            )
                          })}
                        </div>
                      </div>
                      {!revealed[qIndex] ? (
                        <button type="button" onClick={checkMatch} disabled={Object.keys(matchPicks[qIndex] || {}).length < (current.pairs || []).length} className={ghostBtn}>تحقق من التوصيل</button>
                      ) : (
                        <p className={`text-[12px] font-bold ${answers[qIndex] === 1 ? 'text-emerald-200' : 'text-rose-200'}`}>{answers[qIndex] === 1 ? 'توصيل صحيح بالكامل' : 'بعض التوصيلات خاطئة — راجع الألوان والتعليل'}</p>
                      )}
                    </div>
                  ) : current.type === 'order' ? (
                    <div className="mt-3 space-y-2">
                      <p className="text-[11px] font-bold text-slate-400">اضغط الأحداث بالترتيب الصحيح من الأول إلى الأخير:</p>
                      <div className="flex flex-wrap gap-1.5">
                        {(current.shuffledItems || []).map((it, si) => {
                          const seq = orderPicks[qIndex] || []
                          const pos = seq.indexOf(it.correctIndex)
                          const used = pos >= 0
                          return (
                            <button key={si} type="button" disabled={used || !!revealed[qIndex]} onClick={() => setOrderPicks((o) => ({ ...o, [qIndex]: [...(o[qIndex] || []), it.correctIndex] }))}
                              className={`rounded-full border px-3 py-1.5 text-[12px] font-bold transition ${used ? 'border-white/20 bg-white/[0.08] text-slate-400' : 'border-white/[0.12] bg-white/[0.04] text-slate-100 hover:bg-white/[0.09]'}`}>
                              {used ? `${pos + 1}. ` : ''}{dn(it.text)}
                            </button>
                          )
                        })}
                      </div>
                      {!revealed[qIndex] ? (
                        <div className="flex gap-1.5">
                          <button type="button" onClick={checkOrder} disabled={(orderPicks[qIndex] || []).length < (current.items || []).length} className={ghostBtn}>تحقق من الترتيب</button>
                          <button type="button" onClick={() => setOrderPicks((o) => ({ ...o, [qIndex]: (o[qIndex] || []).slice(0, -1) }))} disabled={!(orderPicks[qIndex]?.length)} className={ghostBtn}>تراجع</button>
                        </div>
                      ) : (
                        <p className={`text-[12px] font-bold ${answers[qIndex] === 1 ? 'text-emerald-200' : 'text-rose-200'}`}>{answers[qIndex] === 1 ? 'ترتيب صحيح' : `الترتيب الصحيح: ${(current.items || []).map(dn).join(' ← ')}`}</p>
                      )}
                    </div>
                  ) : current.type === 'open' ? (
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
                            <p className="font-bold">الإجابة النموذجية: {dn(current.answer)}</p>
                            {current.explanation && <p className="mt-1 text-emerald-100/80">{dn(current.explanation)}</p>}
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
                            <span className="min-w-0 flex-1">{dn(opt)}</span>
                            {showState && isCorrect && <Icon name="Check" size={14} className="shrink-0 text-emerald-300" />}
                            {showState && isChosen && !isCorrect && <Icon name="X" size={14} className="shrink-0 text-rose-300" />}
                          </button>
                        )
                      })}
                    </div>
                  )}

                  {revealed[qIndex] && current.type !== 'open' && current.explanation && (
                    <div className="mt-3 rounded-xl border border-white/[0.08] bg-white/[0.03] p-3 text-[12px] leading-relaxed text-slate-200">
                      <span className="font-bold text-emerald-200">التعليل: </span>{dn(current.explanation)}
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
                <div className="relative overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4">
                  {questions.length > 0 && (score / questions.length) >= 0.8 && Array.from({ length: 18 }).map((_, i) => (
                    <span key={i} aria-hidden="true" className="edu-confetti" style={{ left: `${(i * 53) % 100}%`, background: ['#34d399', '#38bdf8', '#fbbf24', '#fb7185'][i % 4], animationDelay: `${(i % 7) * 0.18}s`, animationDuration: `${2.4 + (i % 5) * 0.4}s` }} />
                  ))}
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-400 text-[#052e22]">
                      <Icon name="Trophy" size={26} strokeWidth={2.2} />
                    </span>
                    <div>
                      <p className="text-[16px] font-black text-white">نتيجتك: {dn(points)} / {dn(totalMarks)}</p>
                      <p className="text-[11.5px] text-slate-400">{dn(Math.round((score / questions.length) * 100))}% — الوقت: <span dir="ltr" className="font-mono">{clock}</span></p>
                      {duelMode && <p className="text-[11.5px] font-bold text-slate-200">اللاعب 1: {dn(duelScores[0] * qMarks)} — اللاعب 2: {dn(duelScores[1] * qMarks)} {duelScores[0] === duelScores[1] ? '· تعادل!' : duelScores[0] > duelScores[1] ? '· فاز اللاعب 1' : '· فاز اللاعب 2'}</p>}
                      <button
                        type="button"
                        onClick={() => {
                          const order = ['سهل', 'متوسط', 'صعب', 'متدرج']
                          const pct = questions.length ? score / questions.length : 0
                          const idx = Math.max(0, order.indexOf(difficulty))
                          const next = pct >= 0.8 ? order[Math.min(order.length - 1, idx + 1)] : pct < 0.4 ? order[Math.max(0, idx - 1)] : difficulty
                          setDifficulty(next)
                          generateExam(next)
                        }}
                        className="mt-1 inline-flex items-center gap-1 rounded-lg border border-emerald-300/30 bg-emerald-400/10 px-2.5 py-1 text-[10.5px] font-bold text-emerald-100"
                      >
                        <Icon name="TrendingUp" size={11} /> {(score / Math.max(1, questions.length)) >= 0.8 ? 'أكمل بمستوى أصعب' : (score / Math.max(1, questions.length)) < 0.4 ? 'أعد بمستوى أسهل يناسبك' : 'تابع بنفس المستوى'}
                      </button>
                      {(() => {
                        const same = attempts.filter((a) => a.title === (examTitle || topic || 'اختبار'))
                        if (!same.length) return null
                        const best = Math.max(...same.map((a) => (a.total ? Math.round((a.correct / a.total) * 100) : 0)))
                        return <p className="text-[11px] font-bold text-amber-200">أفضل نتيجة مسجلة لهذا الاختبار: {dn(best)}%</p>
                      })()}
                      {String(examTitle || '').includes('تحديد المستوى') && (
                        <p className="text-[11.5px] font-bold text-emerald-200">مستواك التقديري: {(score / questions.length) >= 0.8 ? 'متقدم' : (score / questions.length) >= 0.5 ? 'متوسط' : 'مبتدئ — ابدأ من الأساسيات ثم أعد المحاولة'}</p>
                      )}
                    </div>
                    <span className="ms-auto flex flex-wrap gap-1.5">
                      {!!wrongQuestions.length && (
                        <button type="button" onClick={() => { setQuestions(wrongQuestions.map((q) => ({ ...q }))); setExamTitle(`${examTitle || 'اختبار'} — إعادة الأسئلة الخاطئة`); resetPlayer(); pushToast(`بدأت إعادة ${wrongQuestions.length} سؤالًا خاطئًا فقط`, 'ok') }} className="inline-flex items-center gap-1.5 rounded-xl bg-rose-400 px-3 py-2 text-[11.5px] font-extrabold text-[#4c0519]"><Icon name="RotateCcw" size={12} /> أعد الأسئلة الخاطئة فقط ({wrongQuestions.length})</button>
                      )}
                      <button type="button" onClick={resetPlayer} className={primaryBtn}><Icon name="RotateCcw" size={12} /> العب مجددًا</button>
                      <button type="button" onClick={() => window.print()} className={ghostBtn}><Icon name="Printer" size={11} /> طباعة الامتحان</button>
                      <button type="button" onClick={downloadExamHtml} className={ghostBtn}><Icon name="Download" size={11} /> تنزيل كملف</button>
                      <button type="button" onClick={downloadRevision} className={ghostBtn}><Icon name="FileText" size={11} /> نشرة مراجعة</button>
                      <button type="button" onClick={() => saveCurrentSet('exam')} className={ghostBtn}><Icon name="Save" size={11} /> حفظ</button>
                    </span>
                  </div>
                  <div className="mt-4 space-y-2">
                    {questions.map((q, i) => {
                      const ok = q.type === 'open'
                        ? openSelf[i] === true
                        : q.type === 'multi'
                          ? (() => { const p = new Set(multiPicks[i] || []); const tg = q.answerIndexes || []; return p.size === tg.length && tg.every((x) => p.has(x)) })()
                          : (q.type === 'match' || q.type === 'order')
                            ? answers[i] === 1
                            : answers[i] === q.answerIndex
                      return (
                        <div key={q.id} className={`rounded-xl border p-3 text-[12px] leading-relaxed ${ok ? 'border-emerald-300/25 bg-emerald-400/[0.06]' : 'border-rose-400/25 bg-rose-500/[0.06]'}`}>
                          <p className="font-bold text-slate-100">{i + 1}. {dn(q.question)}</p>
                          <p className="mt-1 text-slate-300">
                            {q.type === 'open'
                              ? `الإجابة النموذجية: ${dn(q.answer)}`
                              : q.type === 'multi'
                                ? `إجابتك: ${(multiPicks[i] || []).map((x) => `${LETTERS[x] || ''}-${dn(q.options[x] || '')}`).join('، ') || '—'} · الصحيحة: ${(q.answerIndexes || []).map((x) => `${LETTERS[x] || ''}-${dn(q.options[x] || '')}`).join('، ')}`
                                : (q.type === 'match' || q.type === 'order')
                                  ? `الصحيحة: ${dn(q.answer)}`
                                  : `إجابتك: ${answers[i] != null ? `${LETTERS[answers[i]] || ''}- ${dn(q.options[answers[i]] || '')}` : '—'} · الصحيحة: ${LETTERS[q.answerIndex] || ''}- ${dn(q.options[q.answerIndex] || q.answer)}`}
                          </p>
                          {q.explanation && <p className="mt-0.5 text-slate-400">{dn(q.explanation)}</p>}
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
                <button type="button" onClick={clozeCardsFromText} className={`${ghostBtn} w-full justify-center`}><Icon name="Zap" size={13} /> بطاقات إكمال فورية من النص (بلا نموذج)</button>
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
              {!!viewCards.length && viewCards[cardIndex] && (
                <div className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11.5px] font-bold text-slate-200">بطاقة {cardIndex + 1} من {viewCards.length}</span>
                    <span className="rounded-full bg-emerald-400/10 px-2 py-0.5 text-[10px] font-bold text-emerald-200">أعرف: {knownIds.length}</span>
                    <span className="rounded-full bg-rose-500/10 px-2 py-0.5 text-[10px] font-bold text-rose-200">أعيد: {unknownIds.length}</span>
                    <span className="rounded-full bg-amber-400/10 px-2 py-0.5 text-[10px] font-bold text-amber-200">مستحقة اليوم: {dueCount}</span>
                    <span className="ms-auto flex flex-wrap gap-1.5">
                      <button type="button" onClick={() => { if (!dueOnly && dueCount === 0) { pushToast('لا بطاقات مستحقة اليوم — أحسنت! راجع الكل للتمرين', 'ok'); return } setDueOnly((v) => !v); setCardIndex(0); setCardFlipped(false) }} className={dueOnly ? primaryBtn : ghostBtn}>{dueOnly ? 'عرض الكل' : 'المستحقة فقط'}</button>
                      <button type="button" onClick={shuffleCards} className={ghostBtn}><Icon name="Shuffle" size={11} /> خلط</button>
                      <button type="button" onClick={() => saveCurrentSet('cards')} className={ghostBtn}><Icon name="Save" size={11} /> حفظ</button>
                      <button type="button" onClick={async () => { const tsv = cards.map((c) => `${String(c.front || '').replace(/[\t\r\n]/g, ' ')}\t${String(c.back || '').replace(/[\t\r\n]/g, ' ')}`).join('\n'); await saveTextFile(tsv, fileName(topic || 'بطاقات', 'txt'), 'text/plain;charset=utf-8'); pushToast('نُزّلت البطاقات (TSV متوافق مع Anki)', 'ok') }} className={ghostBtn}><Icon name="Download" size={11} /> تصدير</button>
                      <button type="button" onClick={() => cardsImportRef.current?.click()} className={ghostBtn}><Icon name="Upload" size={11} /> استيراد</button>
                      <input ref={cardsImportRef} type="file" accept=".txt,.tsv,.csv" className="hidden" aria-label="استيراد بطاقات من ملف" onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; try { const txt = await f.text(); const parsed = txt.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => { const ti = l.indexOf('\t'); if (ti > 0) return { front: l.slice(0, ti).trim(), back: l.slice(ti + 1).trim() }; const ci = l.indexOf(','); return ci > 0 ? { front: l.slice(0, ci).trim(), back: l.slice(ci + 1).trim() } : null }).filter((c) => c && c.front); if (!parsed.length) { pushToast('لم أجد بطاقات صالحة في الملف (الصيغة: سؤال ثم فاصلة وفقرة جديدة لكل بطاقة)', 'warn'); return } setCards((prev) => [...prev, ...parsed.map((c) => ({ id: uid(), ...c }))]); setCardIndex(0); pushToast(`استُوردت ${parsed.length} بطاقة`, 'ok') } catch { pushToast('تعذّر قراءة ملف البطاقات', 'warn') } e.target.value = '' }} />
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCardFlipped((f) => !f)}
                    aria-label={cardFlipped ? 'إظهار السؤال' : 'إظهار الإجابة'}
                    className="mt-4 flex min-h-[210px] w-full flex-col items-center justify-center gap-2 rounded-2xl border border-emerald-300/20 bg-gradient-to-b from-emerald-400/[0.07] to-transparent p-6 text-center transition hover:border-emerald-300/40"
                  >
                    <span className="text-[10px] font-bold tracking-wide text-slate-500">{cardFlipped ? 'الإجابة' : 'السؤال / المصطلح — اضغط للقلب'}</span>
                    <span className={`max-w-xl text-[16px] font-extrabold leading-relaxed ${cardFlipped ? 'text-emerald-100' : 'text-white'}`}>{cardFlipped ? viewCards[cardIndex].back : viewCards[cardIndex].front}</span>
                  </button>
                  <div className="mt-3 flex flex-wrap items-center gap-1.5">
                    <button type="button" onClick={() => { setCardFlipped(false); setCardIndex((i) => Math.max(0, i - 1)) }} disabled={cardIndex === 0} className={ghostBtn}><Icon name="ArrowRight" size={11} /> السابق</button>
                    <button type="button" onClick={() => markCard(false)} className="inline-flex items-center gap-1 rounded-xl border border-rose-400/30 bg-rose-500/10 px-3 py-1.5 text-[11px] font-bold text-rose-200"><Icon name="RotateCcw" size={11} /> لا أعرف بعد</button>
                    <button type="button" onClick={() => markCard(true)} className="inline-flex items-center gap-1 rounded-xl bg-emerald-400 px-3 py-1.5 text-[11px] font-extrabold text-[#052e22]"><Icon name="Check" size={11} /> أعرفها</button>
                    <button type="button" onClick={() => { setCardFlipped(false); setCardIndex((i) => Math.min(i + 1, Math.max(0, viewCards.length - 1))) }} disabled={cardIndex >= viewCards.length - 1} className={`${ghostBtn} ms-auto`}>التالي <Icon name="ArrowLeft" size={11} /></button>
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
                    <option value="cram">مراجعة ليلة الامتحان</option>
                    <option value="compare">مقارنة بين موضوعين</option>
                    <option value="glossary">مسرد مصطلحات</option>
                    <option value="questions">أسئلة فهم من النص</option>
                    <option value="url">درس من رابط ويب</option>
                    <option value="termplan">خطة فصل كاملة بالأسابيع</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="edu-study-topic" className={labelCls}>الموضوع</label>
                  <input id="edu-study-topic" value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="مثال: الدوال المثلثية" className={fieldCls} />
                </div>
                <div>
                  <label htmlFor="edu-study-source" className={labelCls}>{studyMode === 'url' ? 'رابط الدرس على الويب' : 'نص الدرس (للتلخيص والشرح)'}</label>
                  <textarea id="edu-study-source" value={sourceText} onChange={(e) => setSourceText(e.target.value)} rows={6} placeholder={studyMode === 'url' ? 'الصق رابط الصفحة https://… هنا' : 'الصق الدرس هنا…'} className={`${fieldCls} resize-y`} />
                </div>
                <div>
                  <label htmlFor="edu-ocr" className={labelCls}>أو استخرج نص الدرس من صورة (OCR محلي)</label>
                  <input id="edu-ocr" type="file" accept="image/*" aria-label="استيراد نص من صورة" onChange={(e) => { ocrFromImage(e.target.files?.[0]); e.target.value = '' }} className={`${fieldCls} cursor-pointer`} />
                  <p className="mt-1 text-[10px] text-slate-500">يحتاج نموذج رؤية محليًا (Ollama) — يُملأ النص المستخرج في الخانة أعلاه.</p>
                </div>
                {studyMode === 'url' && (
                  <p className="text-[10px] leading-relaxed text-slate-500">روابط الصفحات وفيديوهات يوتيوب تُقرأ نصيًا عبر خدمة القراءة (Jina) — إن لم يتوفر نص مكتوب للفيديو قد يقتصر الملخص على الوصف المتاح في الصفحة.</p>
                )}
                {['explain', 'plan', 'termplan'].includes(studyMode) && (
                  <div>
                    <label htmlFor="edu-study-level" className={labelCls}>المستوى</label>
                    <select id="edu-study-level" value={studyLevel} onChange={(e) => setStudyLevel(e.target.value)} className={fieldCls}>
                      {['للمبتدئ تمامًا', 'طالب مدرسة', 'طالب جامعي', 'متخصص'].map((l) => <option key={l} value={l}>{l}</option>)}
                    </select>
                  </div>
                )}
                {['plan', 'termplan'].includes(studyMode) && (
                  <div>
                    <label htmlFor="edu-study-days" className={labelCls}>{studyMode === 'termplan' ? 'عدد أسابيع الفصل' : 'مدة الخطة'}</label>
                    <select id="edu-study-days" value={studyDays} onChange={(e) => setStudyDays(Number(e.target.value))} className={fieldCls}>
                      {[3, 7, 14, 21, 30].map((d) => <option key={d} value={d}>{studyMode === 'termplan' ? `${d} أسبوع` : `${d} أيام`}</option>)}
                    </select>
                  </div>
                )}
                <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-3">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-extrabold text-slate-200">مؤقّت تركيز (Pomodoro)</span>
                    <span className={`rounded-full px-2 py-0.5 font-mono text-[12px] font-black ${pomo.phase === 'work' ? 'bg-emerald-400/15 text-emerald-200' : 'bg-sky-400/15 text-sky-200'}`} dir="ltr">{`${String(Math.floor(pomo.secLeft / 60)).padStart(2, '0')}:${String(pomo.secLeft % 60).padStart(2, '0')}`}</span>
                    <span className="text-[10px] text-slate-500">{pomo.phase === 'work' ? 'جلسة تركيز' : 'استراحة'}</span>
                  </div>
                  <div className="mt-2 flex gap-1.5">
                    <button type="button" onClick={() => setPomo((p) => ({ ...p, running: !p.running }))} className={ghostBtn}><Icon name={pomo.running ? 'Square' : 'Play'} size={11} /> {pomo.running ? 'إيقاف مؤقت' : 'ابدأ'}</button>
                    <button type="button" onClick={() => setPomo({ phase: 'work', secLeft: 25 * 60, running: false })} className={ghostBtn}>إعادة 25د</button>
                    <button type="button" onClick={() => setPomo({ phase: 'break', secLeft: 5 * 60, running: false })} className={ghostBtn}>استراحة 5د</button>
                  </div>
                </div>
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
                    <button type="button" onClick={quickQuizFromStudy} disabled={busy} className={ghostBtn}><Icon name="Zap" size={11} /> اختبار سريع</button>
                    <button type="button" onClick={generateEduImage} disabled={busy} className={ghostBtn}><Icon name="Image" size={11} /> صورة توضيحية</button>
                    <button type="button" onClick={async () => { try { await navigator.clipboard.writeText(studyOutput); pushToast('نُسخت المادة', 'ok') } catch { pushToast('تعذّر النسخ في هذا المتصفح', 'warn') } }} className={ghostBtn}><Icon name="Copy" size={11} /> نسخ</button>
                    <button type="button" onClick={downloadStudy} className={ghostBtn}><Icon name="Download" size={11} /> تنزيل كملف</button>
                  </div>
                  {studyMode === 'explain' && (
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <span className="text-[10.5px] font-bold text-slate-400">اشرح لي بمستوى:</span>
                      {[{ v: 'للمبتدئ تمامًا', l: 'مبسط' }, { v: 'طالب مدرسة', l: 'متوسط' }, { v: 'طالب جامعي', l: 'متقدم' }].map((lv) => (
                        <button key={lv.v} type="button" disabled={busy} onClick={() => { setStudyLevel(lv.v); generateStudy(lv.v) }} className={`rounded-full px-2.5 py-1 text-[10px] font-bold transition ${studyLevel === lv.v ? 'bg-emerald-400 text-[#052e22]' : 'border border-white/10 text-slate-300 hover:bg-white/[0.06]'}`}>{lv.l}</button>
                      ))}
                    </div>
                  )}
                  {!!eduImage && <img src={eduImage} alt="صورة توضيحية مولدة على جهازك" className="mt-3 w-full rounded-xl border border-white/10" />}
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
                <div className="flex gap-1 rounded-xl border border-white/[0.08] bg-white/[0.02] p-1" role="group" aria-label="نوع الملخص الصوتي">
                  <button type="button" onClick={() => setAudioMode('summary')} aria-pressed={audioMode === 'summary'} className={`flex-1 rounded-lg px-2 py-1.5 text-[11px] font-bold transition ${audioMode === 'summary' ? 'bg-emerald-400 text-[#052e22]' : 'text-slate-400 hover:text-white'}`}>ملخص منطوق</button>
                  <button type="button" onClick={() => setAudioMode('dialogue')} aria-pressed={audioMode === 'dialogue'} className={`flex-1 rounded-lg px-2 py-1.5 text-[11px] font-bold transition ${audioMode === 'dialogue' ? 'bg-emerald-400 text-[#052e22]' : 'text-slate-400 hover:text-white'}`}>حوار ثنائي (بودكاست)</button>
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
                <div>
                  <label htmlFor="edu-slide-theme" className={labelCls}>قالب الألوان</label>
                  <select id="edu-slide-theme" value={slideTheme} onChange={(e) => setSlideTheme(e.target.value)} className={fieldCls}>
                    <option value="emerald">زمردي</option>
                    <option value="ocean">محيطي أزرق</option>
                    <option value="sunset">غروب برتقالي</option>
                    <option value="mono">رمادي أحادي</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="edu-slide-size" className={labelCls}>حجم العرض</label>
                  <select id="edu-slide-size" value={slideSize} onChange={(e) => setSlideSize(e.target.value)} className={fieldCls}>
                    <option value="short">قصير (5-7 شرائح)</option>
                    <option value="standard">قياسي (8-12 شريحة)</option>
                    <option value="deep">عميق (13-18 شريحة بأقسام)</option>
                  </select>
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
                  <div className="flex aspect-[16/9] flex-col justify-center p-6 sm:p-10" style={{ background: `radial-gradient(ellipse 700px 400px at 50% 0%, ${(SLIDE_THEMES[slideTheme] || SLIDE_THEMES.emerald)}2E, transparent 70%)` }}>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-bold text-emerald-300">شريحة {slideIndex + 1} / {slides.length}</span>
                      <span className="rounded-full border border-emerald-300/25 bg-emerald-300/[0.08] px-2 py-0.5 text-[10px] font-bold text-emerald-200">{{ title: 'عنوان', section: 'قسم', content: 'محتوى', summary: 'خلاصة', qa: 'أسئلة ونقاش' }[slides[slideIndex].type] || 'محتوى'}</span>
                    </div>
                    {editingSlide ? (
                      <div className="mt-3 space-y-2">
                        <input value={slides[slideIndex].title} onChange={(e) => setSlides((prev) => prev.map((s, i) => (i === slideIndex ? { ...s, title: e.target.value } : s)))} className={fieldCls} aria-label="عنوان الشريحة" />
                        <textarea value={(slides[slideIndex].bullets || []).join('\n')} onChange={(e) => setSlides((prev) => prev.map((s, i) => (i === slideIndex ? { ...s, bullets: e.target.value.split('\n') } : s)))} rows={5} className={`${fieldCls} resize-y`} aria-label="نقاط الشريحة (كل نقطة في سطر)" />
                        <textarea value={slides[slideIndex].notes || ''} onChange={(e) => setSlides((prev) => prev.map((s, i) => (i === slideIndex ? { ...s, notes: e.target.value } : s)))} rows={2} placeholder="ملاحظات المقدّم…" className={`${fieldCls} resize-y`} aria-label="ملاحظات المقدّم" />
                      </div>
                    ) : (
                      <>
                        <h3 className="mt-2 text-[22px] font-black leading-snug text-white sm:text-[28px]">{slides[slideIndex].title}</h3>
                        <ul className="mt-4 list-disc space-y-1.5 ps-5 text-[13px] leading-relaxed text-slate-200">
                          {slides[slideIndex].bullets.map((b, bi) => <li key={bi}>{b}</li>)}
                        </ul>
                        {slides[slideIndex].notes ? <p className="mt-4 max-w-2xl rounded-xl border-r-4 border-emerald-400/70 bg-white/[0.04] px-3 py-2 text-[12px] leading-relaxed text-slate-300">📝 ملاحظات المقدّم: {slides[slideIndex].notes}</p> : null}
                      </>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 border-t border-white/[0.07] p-3">
                    <button type="button" onClick={() => setSlideIndex((i) => Math.max(0, i - 1))} disabled={slideIndex === 0} className={ghostBtn}><Icon name="ArrowRight" size={11} /> السابق</button>
                    <button type="button" onClick={() => setSlideIndex((i) => Math.min(slides.length - 1, i + 1))} disabled={slideIndex >= slides.length - 1} className={ghostBtn}>التالي <Icon name="ArrowLeft" size={11} /></button>
                    <button type="button" onClick={() => setEditingSlide((v) => !v)} className={ghostBtn}><Icon name="Pencil" size={11} /> {editingSlide ? 'إنهاء التعديل' : 'تعديل الشريحة'}</button>
                    <button type="button" onClick={() => setPresenting(true)} className={ghostBtn}><Icon name="Play" size={11} /> عرض ملء الشاشة</button>
                    <button type="button" onClick={() => setSlides((prev) => { const next = [...prev]; const [one] = next.splice(slideIndex, 1); next.splice(Math.min(next.length, slideIndex + 1), 0, { ...one, title: `${one.title} (نسخة)` }); return next })} className={ghostBtn}><Icon name="Copy" size={11} /> تكرار</button>
                    <button type="button" disabled={slideIndex === 0} onClick={() => setSlides((prev) => { const next = [...prev]; const [one] = next.splice(slideIndex, 1); next.splice(slideIndex - 1, 0, one); return next })} className={ghostBtn}>تقديم ‹</button>
                    <button type="button" disabled={slideIndex >= slides.length - 1} onClick={() => setSlides((prev) => { const next = [...prev]; const [one] = next.splice(slideIndex, 1); next.splice(slideIndex + 1, 0, one); return next })} className={ghostBtn}>تأخير ›</button>
                    <button type="button" disabled={slides.length <= 1} onClick={() => { setSlides((prev) => prev.filter((_, i) => i !== slideIndex)); setSlideIndex((i) => Math.max(0, i - 1)); setEditingSlide(false) }} className={ghostBtn}><Icon name="Trash2" size={11} /> حذف الشريحة</button>
                    <span className="ms-auto flex flex-wrap gap-1.5">
                      <button type="button" onClick={downloadSlidesHtml} className={primaryBtn}><Icon name="Download" size={12} /> تنزيل الشرائح HTML</button>
                      <button type="button" onClick={downloadPptx} className={ghostBtn}><Icon name="Presentation" size={11} /> تنزيل PowerPoint</button>
                      <button type="button" onClick={async () => { await saveTextFile(`# ${deckTitle || topic}\n\n${slides.map((s, i) => `## ${i + 1}. ${s.title} [${s.type || 'content'}]\n${(s.bullets || []).map((b) => `- ${b}`).join('\n')}${s.notes ? `\n> ملاحظات المقدّم: ${s.notes}` : ''}`).join('\n\n')}\n`, fileName(deckTitle || topic || 'شرائح', 'md'), 'text/markdown;charset=utf-8'); pushToast('نُزّل مخطط الشرائح', 'ok') }} className={ghostBtn}>تنزيل المخطط</button>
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

        {tab === 'boost' && (
          <div className="mt-4">
            <EducationBoosters />
          </div>
        )}

        {tab === 'videostudio' && (
          <div className="mt-4 space-y-3">
            <section className="rounded-2xl border border-emerald-300/20 bg-gradient-to-l from-emerald-500/[0.08] to-transparent p-4" aria-label="حالة نموذج الفيديو">
              <div className="flex flex-wrap items-center gap-2">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-400 text-[#052e22]"><Icon name="Film" size={19} /></span>
                <div className="min-w-0 flex-1">
                  <h2 className="text-[14px] font-extrabold text-white">استوديو الفيديو الحقيقي — Wan2.1 على كرت جهازك</h2>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">توليد مقاطع متحركة فعليًا (شخصيات تمشي وتتحدث وتتحرك، أنمي، لقطات تعليمية) بنموذج Wan عبر ComfyUI على <span dir="ltr">127.0.0.1:8188</span> — لا صور ثابتة. كل مقطع يُولّد كاملًا على كرت الشاشة ثم يُعرض هنا.</p>
                </div>
                <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-extrabold ${wanModelReady === true ? 'bg-emerald-400/15 text-emerald-200' : wanModelReady === false ? 'bg-rose-500/15 text-rose-200' : 'bg-white/[0.06] text-slate-300'}`}>
                  <span className={`h-2 w-2 rounded-full ${wanModelReady === true ? 'bg-emerald-400' : wanModelReady === false ? 'bg-rose-400' : 'bg-slate-400'}`} />
                  {wanModelReady === true ? 'نموذج Wan جاهز' : wanModelReady === false ? 'النموذج غير متاح' : 'لم يُفحص بعد'}
                </span>
                <button type="button" onClick={() => checkWanModel()} className={ghostBtn}><Icon name="RefreshCw" size={12} /> فحص النموذج</button>
              </div>
              {wanModelReady === false ? (
                <p className="mt-2 rounded-xl border border-amber-300/25 bg-amber-400/[0.07] px-3 py-2 text-[11px] leading-relaxed text-amber-100">
                  شغّل ComfyUI على المنفذ 8188 وضع هذه الملفات في مجلدات النماذج: <span dir="ltr" className="font-mono">wan2.1_t2v_1.3B_bf16.safetensors</span> في <span dir="ltr" className="font-mono">models/diffusion_models</span>، و<span dir="ltr" className="font-mono">umt5_xxl_int8_convrot.safetensors</span> في <span dir="ltr" className="font-mono">models/text_encoders</span>، و<span dir="ltr" className="font-mono">wan_2.1_vae.safetensors</span> في <span dir="ltr" className="font-mono">models/vae</span> (من مستودع Comfy-Org/Wan_2.1_ComfyUI_Repackaged على HuggingFace). حتى تجهّزه، «تحريك الصور» في تبويب الفيديو يعمل فورًا.
                </p>
              ) : null}
            </section>

            <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-sky-300/20 bg-sky-400/[0.06] p-3.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-400 text-[#082f49]"><Icon name="Cloud" size={17} /></span>
              <p className="min-w-0 flex-1 text-[11.5px] leading-relaxed text-sky-100">حاسوبك ممتلئ بالنماذج؟ بديل سحابي مجاني بلا بطاقة: نواة <b dir="ltr">aios-wan-cloud-video</b> على Kaggle GPU ‏T4 (‏16GB) في مجلد <span dir="ltr" className="font-mono">kaggle/wan-cloud</span> بالمستودع — نفس Wan يولّد سحابيًا ثم تنزّل المقطع. التفاصيل والبدائل في <span dir="ltr" className="font-mono">docs/CLOUD-MODELS-AR.md</span>.</p>
              <a href="https://www.kaggle.com/code/mohamadbiadsy/aios-wan-cloud-video" target="_blank" rel="noreferrer" className={ghostBtn}><Icon name="ExternalLink" size={12} /> نواة Kaggle السحابية</a>
            </div>

            <div className="grid gap-4 lg:grid-cols-[380px_1fr] items-start">
              <section className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4" aria-label="إعدادات توليد المقطع">
                <h3 className="text-[12.5px] font-extrabold text-white">وصف المقطع</h3>
                <div className="mt-2 flex flex-wrap gap-1.5" aria-label="أنماط بصرية">
                  {WAN_STYLES.map((s) => (
                    <button key={s.id} type="button" onClick={() => setWanStyle(s.id)} className={wanStyle === s.id ? primaryBtn : ghostBtn}>{s.label}</button>
                  ))}
                </div>
                <div className="mt-3">
                  <label htmlFor="edu-wan-prompt" className={labelCls}>الوصف (الإنجليزية أدقّ مع النموذج)</label>
                  <textarea id="edu-wan-prompt" value={wanPrompt} onChange={(e) => setWanPrompt(e.target.value)} rows={4} className={`${fieldCls} resize-y`} dir="auto" placeholder="مثال: a cat playing with yarn in a sunny room, tracking camera…" />
                </div>
                <div className="mt-3">
                  <span className={labelCls}>قوالب جاهزة — انقر لاستخدامها</span>
                  <div className="flex flex-wrap gap-1.5">
                    {WAN_TEMPLATES.map((t) => (
                      <button key={t.id} type="button" className={ghostBtn} onClick={() => { setWanPrompt(t.prompt); pushToast(`حُمّل قالب: ${t.label}`, 'ok') }}>{t.label}</button>
                    ))}
                  </div>
                </div>
                <div className="mt-3">
                  <label htmlFor="edu-wan-negative" className={labelCls}>السلبيات (ما يجب تجنّبه)</label>
                  <input id="edu-wan-negative" value={wanNegative} onChange={(e) => setWanNegative(e.target.value)} className={fieldCls} dir="ltr" />
                </div>
                <div className="mt-3">
                  <label htmlFor="edu-wan-start" className={labelCls}>صورة بداية اختيارية (تحريك من صورة I2V)</label>
                  <input id="edu-wan-start" type="file" accept="image/*" className={fieldCls} onChange={(e) => {
                    const file = e.target.files?.[0]
                    if (file) setWanStartImage({ file, url: URL.createObjectURL(file) })
                    e.target.value = ''
                  }} />
                  {wanStartImage ? (
                    <div className="mt-2 flex items-center gap-2">
                      <img src={wanStartImage.url} alt="صورة البداية" className="h-12 w-20 rounded-lg border border-white/10 object-cover" />
                      <span className="min-w-0 flex-1 truncate text-[10.5px] text-slate-400" dir="ltr">{wanStartImage.file.name}</span>
                      <button type="button" className={ghostBtn} onClick={() => { try { URL.revokeObjectURL(wanStartImage.url) } catch { /* ignore */ } setWanStartImage(null) }}>إزالة</button>
                    </div>
                  ) : <p className="mt-1 text-[10px] leading-relaxed text-slate-500">إذا أرفقت صورة، سيبدأ المقطع منها ويحرّك محتواها حسب الوصف.</p>}
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="edu-wan-res" className={labelCls}>الدقة</label>
                    <select id="edu-wan-res" value={wanRes} onChange={(e) => setWanRes(e.target.value)} className={fieldCls}>
                      {Object.entries(WAN_RESOLUTIONS).map(([key, r]) => <option key={key} value={key}>{r.label}</option>)}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="edu-wan-frames" className={labelCls}>طول المقطع (إطارات)</label>
                    <select id="edu-wan-frames" value={wanFrames} onChange={(e) => setWanFrames(Number(e.target.value))} className={fieldCls}>
                      <option value={49}>49 إطارًا (~ثانيتان)</option>
                      <option value={81}>81 إطارًا (~3.4 ثانية)</option>
                      <option value={97}>97 إطارًا (~4 ثوانٍ)</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="edu-wan-fps" className={labelCls}>سرعة التشغيل</label>
                    <select id="edu-wan-fps" value={wanFps} onChange={(e) => setWanFps(Number(e.target.value))} className={fieldCls}>
                      <option value={16}>16 إطارًا/ثانية (أبطأ حركة)</option>
                      <option value={24}>24 إطارًا/ثانية (سلاسة سينمائية)</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="edu-wan-steps" className={labelCls}>خطوات الجودة</label>
                    <select id="edu-wan-steps" value={wanSteps} onChange={(e) => setWanSteps(Number(e.target.value))} className={fieldCls}>
                      <option value={20}>20 — أسرع</option>
                      <option value={25}>25 — متوازن</option>
                      <option value={30}>30 — أجود (أبطأ)</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="edu-wan-cfg" className={labelCls}>الالتزام بالوصف CFG</label>
                    <input id="edu-wan-cfg" type="number" min="1" max="12" step="0.5" value={wanCfg} onChange={(e) => setWanCfg(e.target.value)} className={fieldCls} dir="ltr" />
                  </div>
                  <div>
                    <label htmlFor="edu-wan-seed" className={labelCls}>البذرة (فارغ = عشوائي)</label>
                    <input id="edu-wan-seed" type="number" value={wanSeed} onChange={(e) => setWanSeed(e.target.value)} className={fieldCls} dir="ltr" placeholder="عشوائي" />
                  </div>
                </div>
                <button type="button" onClick={generateWanVideo} disabled={wanBusy} className={`${primaryBtn} mt-3 w-full justify-center`}>
                  <Icon name="Film" size={14} /> {wanBusy ? 'جارٍ التوليد على كرت الشاشة…' : wanStartImage ? `ولّد مقطعًا من الصورة (${Math.round((wanFrames / wanFps) * 10) / 10} ثانية)` : `ولّد مقطعًا قصيرًا (${Math.round((wanFrames / wanFps) * 10) / 10} ثانية) — للدقيقة استخدم البطاقة بالأسفل`}
                </button>
                {wanBusy ? (
                  <button type="button" onClick={() => { wanAbortRef.current = true }} className={`${ghostBtn} mt-1.5 w-full justify-center`}><Icon name="StopCircle" size={12} /> إيقاف الانتظار (قد يكمل الخادم في الخلفية)</button>
                ) : null}
                {wanProgress ? <p className="mt-2 text-center text-[11px] font-bold text-emerald-200" role="status">{wanProgress}</p> : null}
                <div className="mt-3 rounded-xl border border-emerald-300/20 bg-emerald-400/[0.05] p-3">
                  <p className="flex items-center gap-1.5 text-[12px] font-extrabold text-emerald-100"><Icon name="Film" size={14} /> فيديو طويل حتى دقيقة وأكثر</p>
                  <p className="mt-1 text-[10.5px] leading-relaxed text-slate-400">يولّد مقاطع متسلسلة بنموذج Wan ثم يدمجها تلقائيًا في فيلم واحد. مع «سلسلة آخر إطار» يبدأ كل مشهد من آخر إطار للسابق فتبقى الحركة والشخصية مستمرة.</p>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <div>
                      <label htmlFor="edu-wan-longdur" className={labelCls}>المدة المستهدفة</label>
                      <select id="edu-wan-longdur" value={longDuration} onChange={(e) => setLongDuration(Number(e.target.value))} className={fieldCls}>
                        <option value={30}>30 ثانية</option>
                        <option value={60}>دقيقة كاملة (60 ثانية)</option>
                        <option value={120}>دقيقتان (120 ثانية)</option>
                        <option value={180}>3 دقائق (180 ثانية)</option>
                        <option value={300}>5 دقائق (300 ثانية)</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="edu-wan-longprofile" className={labelCls}>ملف السرعة/الجودة</label>
                      <select id="edu-wan-longprofile" value={longProfile} onChange={(e) => setLongProfile(e.target.value)} className={fieldCls}>
                        {Object.values(LONG_PROFILES).map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                      </select>
                    </div>
                    <div className="col-span-2">
                      <label htmlFor="edu-wan-longtitle" className={labelCls}>عنوان الفيديو (للتعليقات)</label>
                      <input id="edu-wan-longtitle" value={longTitle} onChange={(e) => setLongTitle(e.target.value)} className={fieldCls} placeholder="اختياري — يظهر في الدمج" />
                    </div>
                  </div>
                  <label className="mt-2 flex items-center gap-2 text-[11.5px] font-bold text-slate-300">
                    <input type="checkbox" checked={longChain} onChange={(e) => setLongChain(e.target.checked)} className="h-4 w-4 accent-emerald-400" />
                    سلسلة مستمرة: كل مشهد يبدأ من آخر إطار للسابق
                  </label>
                  <p className="mt-1.5 text-[10px] leading-relaxed text-slate-500" role="status">
                    الخطة: {planLongVideo({ durationSec: longDuration, frames: (LONG_PROFILES[longProfile] || LONG_PROFILES.fast).frames, fps: (LONG_PROFILES[longProfile] || LONG_PROFILES.fast).fps }).segCount} مقاطع × ~{planLongVideo({ durationSec: longDuration, frames: (LONG_PROFILES[longProfile] || LONG_PROFILES.fast).frames, fps: (LONG_PROFILES[longProfile] || LONG_PROFILES.fast).fps }).segSec} ثانية = ~{planLongVideo({ durationSec: longDuration, frames: (LONG_PROFILES[longProfile] || LONG_PROFILES.fast).frames, fps: (LONG_PROFILES[longProfile] || LONG_PROFILES.fast).fps }).totalSec} ثانية في ملف واحد مدمج. الزمن التقديري بالملف المختار: نحو {Math.round(planLongVideo({ durationSec: longDuration, frames: (LONG_PROFILES[longProfile] || LONG_PROFILES.fast).frames, fps: (LONG_PROFILES[longProfile] || LONG_PROFILES.fast).fps }).segCount * (LONG_PROFILES[longProfile] || LONG_PROFILES.fast).estMinPerSeg)} دقائق توليد على RTX 4060 (قياس فعلي: المقطع السريع الأول 36 ثانية) — يمكنك الإيقاف في أي وقت والمقاطع المنجزة تبقى في السجل للدمج اليدوي أو المتابعة لاحقًا.
                  </p>
                  <div className="mt-3 rounded-xl border border-white/[0.08] bg-black/20 p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-[11.5px] font-extrabold text-white">لوحة القصة — عدّل المشاهد قبل التوليد</p>
                      <span className="ms-auto text-[10px] text-slate-400">{storyboardScenes().length} مشهد · ~{estimateLongVideo(storyboardScenes().length, LONG_PROFILES[longProfile] || LONG_PROFILES.fast).minutes} دقيقة · ~{estimateLongVideo(storyboardScenes().length, LONG_PROFILES[longProfile] || LONG_PROFILES.fast).sizeMb}MB</span>
                    </div>
                    <div className="mt-2 space-y-1.5 max-h-60 overflow-y-auto scroll-thin pe-1">
                      {storyboardScenes().map((s, i) => (
                        <div key={i} className="flex items-start gap-1.5">
                          <span className="mt-1.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-indigo-500/20 text-[10px] font-black text-indigo-100">{i + 1}</span>
                          <textarea dir="ltr" rows={2} value={s.prompt} aria-label={`وصف المشهد ${i + 1}`} onChange={(e) => setStoryboard((base) => base.map((x, xi) => xi === i ? { ...x, prompt: e.target.value } : x))} className="flex-1 rounded-lg border border-white/[0.08] bg-black/25 px-2 py-1.5 text-[10.5px] leading-relaxed text-slate-100 outline-none resize-y" />
                          <div className="flex flex-col gap-1">
                            <button type="button" aria-label="تقديم المشهد" disabled={i === 0} onClick={() => setStoryboard((base) => { const n = [...base]; const t = n[i - 1]; n[i - 1] = n[i]; n[i] = t; return n })} className="rounded-md border border-white/10 px-1.5 py-0.5 text-[10px] text-slate-300 disabled:opacity-30">↑</button>
                            <button type="button" aria-label="تأخير المشهد" disabled={i === storyboardScenes().length - 1} onClick={() => setStoryboard((base) => { const n = [...base]; const t = n[i + 1]; n[i + 1] = n[i]; n[i] = t; return n })} className="rounded-md border border-white/10 px-1.5 py-0.5 text-[10px] text-slate-300 disabled:opacity-30">↓</button>
                            <button type="button" aria-label="حذف المشهد" onClick={() => setStoryboard((base) => base.filter((_, xi) => xi !== i))} className="rounded-md border border-white/10 px-1.5 py-0.5 text-[10px] text-rose-300">×</button>
                          </div>
                        </div>
                      ))}
                    </div>
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      <button type="button" className={ghostBtn} onClick={() => setStoryboard((base) => [...base, { prompt: '' }])}>+ مشهد جديد</button>
                      {longScenesOverride && <button type="button" className={ghostBtn} onClick={() => setLongScenesOverride(null)}>استعادة المشاهد التلقائية</button>}
                    </div>
                    <label className="mt-3 flex items-center gap-2 text-[11.5px] font-bold text-slate-300">
                      <input type="checkbox" checked={longCharLock} onChange={(e) => setLongCharLock(e.target.checked)} className="h-4 w-4 accent-emerald-400" />
                      شخصية ثابتة عبر كل المشاهد (قفل الشخصية)
                    </label>
                    {longCharLock && <input dir="ltr" value={longCharDesc} onChange={(e) => setLongCharDesc(e.target.value)} placeholder="Character in English: a young girl with long black hair, school uniform" className={`${fieldCls} mt-1.5 text-left`} aria-label="وصف الشخصية الثابت بالإنجليزية" />}
                    <div className="grid grid-cols-2 gap-2 mt-3">
                      <div>
                        <label htmlFor="edu-long-delay" className={labelCls}>بدء التوليد بعد (دقائق)</label>
                        <input id="edu-long-delay" type="number" min="0" max="180" value={longDelayMin} onChange={(e) => setLongDelayMin(Math.max(0, Number(e.target.value) || 0))} className={fieldCls} />
                        <p className="text-[9.5px] text-slate-500 mt-1">0 = فورًا — للجدولة أبقِ الصفحة مفتوحة</p>
                      </div>
                      <div>
                        <label htmlFor="edu-brand" className={labelCls}>شعار يظهر فوق المعاينة</label>
                        <input id="edu-brand" value={brandText} onChange={(e) => setBrandText(e.target.value)} className={fieldCls} placeholder="AIOS" />
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 mt-3">
                      <span className="text-[10.5px] font-bold text-slate-400">إضاءة:</span>
                      {[['سينمائي دافئ', 'cinematic warm golden lighting'], ['نهار مشرق', 'bright daylight, soft natural light'], ['ليلي درامي', 'dramatic night lighting, moody atmosphere']].map(([l, s]) => (
                        <button key={l} type="button" className="rounded-full border border-white/[0.09] bg-white/[0.03] px-2.5 py-2 text-[10.5px] font-bold text-slate-200 hover:text-white" onClick={() => setWanPrompt((p) => p.trim() ? `${p}, ${s}` : s)}>{l}</button>
                      ))}
                      <label className="ms-auto flex items-center gap-1.5 text-[11px] font-bold text-slate-300"><input type="checkbox" checked={capOverlay} onChange={(e) => setCapOverlay(e.target.checked)} className="h-4 w-4 accent-emerald-400" /> ترجمة فوق المعاينة</label>
                    </div>
                  </div>
                  <button type="button" onClick={generateLongVideo} disabled={wanBusy} className={`${primaryBtn} mt-2 w-full justify-center`}>
                    <Icon name="Film" size={14} /> {wanBusy ? 'جارٍ التوليد الطويل…' : `ولّد فيديو طويلًا (${longDuration} ثانية)`}
                  </button>
                </div>
                <p className="mt-2 text-[10px] leading-relaxed text-slate-500">التوليد على جهازك (RTX 4060): المقطع القصير يأخذ عادة ١–٥ دقائق حسب الدقة والخطوات. النتيجة WebM حقيقية بلا حدود استخدام.</p>
              </section>

              <section className="min-w-0 space-y-3" aria-label="معاينة وسجل المقاطع">
                <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4">
                  {wanPreview ? (
                    <div>
                      <div className="relative">
                        <video key={wanPreview.id} src={wanPreview.url} controls playsInline className="w-full rounded-xl bg-black" />
                        {brandText.trim() && <span className="absolute top-2.5 start-2.5 rounded-lg bg-black/55 px-2 py-1 text-[11px] font-black text-white backdrop-blur pointer-events-none">{brandText}</span>}
                        {capOverlay && <span className="absolute bottom-12 inset-x-3 text-center text-[13px] font-bold text-white [text-shadow:0_1px_8px_rgba(0,0,0,.95)] line-clamp-2 pointer-events-none">{wanPreview.fullPrompt || wanPreview.prompt}</span>}
                      </div>
                      <p className="mt-2 text-[10.5px] leading-relaxed text-slate-400" dir="auto">{wanPreview.prompt}{wanPreview.res ? ` · ${wanPreview.res}` : ''}{wanPreview.frames ? ` · ${wanPreview.frames} إطارًا` : ''} · {wanPreview.at}</p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        <a href={wanPreview.url} download="aios-wan-video.webm" className={primaryBtn}><Icon name="Download" size={12} /> تنزيل المقطع</a>
                        <button type="button" onClick={() => sendWanClipToChat(wanPreview)} className={ghostBtn}><Icon name="Send" size={12} /> إرسال إلى المحادثة</button>
                        <button type="button" onClick={() => speakStudioText(wanPreview.fullPrompt || wanPreview.prompt)} className={ghostBtn}><Icon name="Volume2" size={12} /> نطق الوصف</button>
                        <button type="button" onClick={() => captureClipThumb(wanPreview)} className={ghostBtn}><Icon name="Image" size={12} /> لقطة مصغرة</button>
                        <button type="button" onClick={() => shareWanClip(wanPreview)} className={ghostBtn}><Icon name="Share2" size={12} /> رابط مشاركة</button>
                        <button type="button" onClick={() => downloadLessonPack(wanPreview)} className={ghostBtn}><Icon name="Download" size={12} /> حزمة الدرس ZIP</button>
                      </div>
                      <p className="mt-1.5 text-[9.5px] text-slate-500">الشعار والترجمة يظهران فوق المعاينة هنا — ملف المقطع نفسه يبقى كما ولّده النموذج دون حرق بصري.</p>
                    </div>
                  ) : (
                    <div className="flex min-h-[220px] flex-col items-center justify-center p-6 text-center">
                      <Icon name="Film" size={34} className="text-slate-600" />
                      <p className="mt-3 text-[13px] font-bold text-slate-200">لا مقطع بعد</p>
                      <p className="mt-1 max-w-sm text-[11px] leading-relaxed text-slate-500">اختر نمطًا أو قالبًا، اكتب وصف الحركة، ثم ولّد — سيظهر المقطع الحقيقي هنا للتشغيل والتنزيل والإرسال للمحادثة.</p>
                    </div>
                  )}
                </div>

                <div className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-[12.5px] font-extrabold text-white">مقاطعك المولّدة ({wanClips.length})</h3>
                    <span className="ms-auto flex gap-1.5">
                      <button type="button" disabled={wanBusy || wanClips.length < 2} onClick={mergeWanClips} className={primaryBtn}><Icon name="Layers" size={12} /> دمج الكل في فيلم واحد</button>
                    </span>
                  </div>
                  {wanClips.length ? (
                    <div className="mt-3 grid gap-2 sm:grid-cols-2">
                      {wanClips.map((clip) => (
                        <article key={clip.id} className="overflow-hidden rounded-xl border border-white/[0.08] bg-black/20">
                          <video src={clip.url} muted playsInline preload="metadata" className="h-28 w-full bg-black object-cover" />
                          <div className="p-2.5">
                            <p className="line-clamp-2 text-[11px] leading-relaxed text-slate-200" dir="auto">{clip.prompt}</p>
                            <p className="mt-0.5 text-[9.5px] text-slate-500">{WAN_STYLES.find((s) => s.id === clip.style)?.label || clip.style} · {clip.res} · {clip.at}</p>
                            <div className="mt-1.5 flex flex-wrap gap-1">
                              <button type="button" onClick={() => setWanPreview(clip)} className={ghostBtn}>عرض</button>
                              <a href={clip.url} download="aios-wan-video.webm" className={ghostBtn}><Icon name="Download" size={11} /> تنزيل</a>
                              <button type="button" onClick={() => sendWanClipToChat(clip)} className={ghostBtn}><Icon name="Send" size={11} /> للمحادثة</button>
                              <button type="button" disabled={wanBusy || !clip.fullPrompt} onClick={() => generateWanVideo(clip.fullPrompt)} className={ghostBtn} title="أعد توليد هذا المقطع وحده بوصفه الكامل"><Icon name="RefreshCw" size={11} /> إعادة توليد</button>
                              <button type="button" onClick={() => captureClipThumb(clip)} className={ghostBtn} title="تنزيل إطار كغلاف"><Icon name="Image" size={11} /> لقطة</button>
                              <button type="button" onClick={() => shareWanClip(clip)} className={ghostBtn} title="رفع ونسخ رابط مشاركة عام"><Icon name="Share2" size={11} /> مشاركة</button>
                              <button type="button" aria-label="حذف من القائمة" onClick={() => { setWanClips((prev) => prev.filter((c) => c.id !== clip.id)); if (wanPreview?.id === clip.id && !String(clip.url).startsWith('blob:')) setWanPreview(null) }} className={ghostBtn}><Icon name="Trash2" size={11} /></button>
                            </div>
                          </div>
                        </article>
                      ))}
                    </div>
                  ) : <p className="mt-2 text-[11px] leading-relaxed text-slate-500">ستظهر مقاطعك هنا بعد أول توليد — جرّب قالب «أنمي: فتاة تركض» أو اكتب وصف شخصية تتحرك.</p>}
                  <p className="mt-2 text-[10px] leading-relaxed text-slate-500">«دمج الكل» يركّب المقاطع متسلسلة في فيلم واحد مع تعليق «مشهد N» أسفل كل مقطع. المقاطع المدمجة (blob) تعمل داخل الجلسة؛ نزّلها لحفظها.</p>
                </div>
              </section>
            </div>
          </div>
        )}

        {tab === 'videolab' && (
          <VideoPlus
            ask={callAI}
            pushToast={pushToast}
            onUseScenes={(scenes) => { setLongScenesOverride(scenes.map((s) => ({ prompt: s.promptEn || s.narration || '' }))); setTab('videostudio'); pushToast('نُقلت المشاهد إلى لوحة قصة الاستوديو الحقيقي — عدّلها ثم ولّد', 'ok') }}
            onShortPlan={(scenes) => { setLongDuration(30); setLongScenesOverride(scenes.slice(0, 4).map((s) => ({ prompt: s.promptEn || s.narration || '' }))); setTab('videostudio'); pushToast('خطة النسخة المختصرة 30 ثانية جاهزة في الاستوديو', 'ok') }}
          />
        )}

        {tab === 'video' && (
          <div className="mt-4 space-y-3">
            <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-emerald-300/25 bg-emerald-400/[0.07] px-4 py-3">
              <Icon name="Film" size={18} className="text-emerald-300" />
              <p className="min-w-0 flex-1 text-[12px] leading-relaxed text-emerald-100">تريد مقاطع حقيقية بشخصيات متحركة وأنمي وتعليمي بنموذج فيديو؟ جرّب <b>استوديو الفيديو الحقيقي</b> (Wan على كرت جهازك) — هذا القسم أدناه تحريك صور سريع فقط.</p>
              <button type="button" onClick={() => setTab('videostudio')} className={primaryBtn}>افتح الاستوديو الحقيقي</button>
            </div>
            <div className="grid gap-4 lg:grid-cols-[360px_1fr]">
            <section className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4" aria-label="إعداد توليد الفيديو">
              <h2 className="text-[13px] font-extrabold text-white">توليد فيديو بالذكاء الاصطناعي</h2>
              <div className="mt-3 space-y-3">
                <div>
                  <label htmlFor="edu-video-prompt" className={labelCls}>وصف الفيديو</label>
                  <textarea id="edu-video-prompt" value={videoPrompt} onChange={(e) => setVideoPrompt(e.target.value)} rows={4} placeholder="مثال: رحلة رائد فضاء في مدينة مستقبلية عند الغروب، لقطات سينمائية متتابعة…" className={`${fieldCls} resize-y`} />
                </div>
                <div>
                  <label htmlFor="edu-video-scenes" className={labelCls}>عدد المشاهد</label>
                  <select id="edu-video-scenes" value={videoScenes} onChange={(e) => setVideoScenes(Number(e.target.value))} className={fieldCls}>
                    <option value={3}>3 مشاهد</option>
                    <option value={4}>4 مشاهد</option>
                    <option value={6}>6 مشاهد</option>
                    <option value={8}>8 مشاهد</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="edu-video-motion" className={labelCls}>حركة الكاميرا</label>
                  <select id="edu-video-motion" value={videoMotion} onChange={(e) => setVideoMotion(e.target.value)} className={fieldCls}>
                    <option value="dynamic">ديناميكية — زوم وبان ودوران واضح</option>
                    <option value="cinematic">سينمائية — حركة متوسطة سلسة</option>
                    <option value="calm">هادئة — اقتراب خفيف فقط</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="edu-video-source" className={labelCls}>مصدر مشاهد الصور</label>
                  <select id="edu-video-source" value={videoSource} onChange={(e) => setVideoSource(e.target.value)} className={fieldCls}>
                    <option value="ai">ذكاء اصطناعي — صور مولّدة لكل مشهد</option>
                    <option value="upload">صورك المرفوعة — تُحرّك كما هي</option>
                  </select>
                </div>
                {videoSource === 'upload' ? (
                  <div>
                    <label htmlFor="edu-video-upload" className={labelCls}>ارفع صور المشاهد (حتى 8)</label>
                    <input id="edu-video-upload" type="file" accept="image/*" multiple className={fieldCls} onChange={(e) => { onVideoUploads(e.target.files); e.target.value = '' }} />
                    {videoUploads.length ? (
                      <div className="mt-2">
                        <div className="flex flex-wrap gap-1.5">
                          {videoUploads.map((u, i) => (
                            <img key={i} src={u.url} alt={u.name} className="h-11 w-16 rounded-lg border border-white/10 object-cover" />
                          ))}
                        </div>
                        <div className="mt-1.5 flex items-center gap-2">
                          <span className="text-[10px] text-slate-400">{videoUploads.length} صورة جاهزة للتحريك</span>
                          <button type="button" className={ghostBtn} onClick={() => { videoUploads.forEach((u) => { try { URL.revokeObjectURL(u.url) } catch { /* ignore */ } }); setVideoUploads([]) }}>مسح الكل</button>
                        </div>
                      </div>
                    ) : <p className="mt-1 text-[10px] leading-relaxed text-slate-500">ارفع صور الدرس وسيحرّكها المحرك بحركة كاميرا وتأثيرات حية وتعليقات متتابعة.</p>}
                  </div>
                ) : null}
                <div>
                  <label htmlFor="edu-video-effect" className={labelCls}>تأثير حي لكل مشهد</label>
                  <select id="edu-video-effect" value={videoEffect} onChange={(e) => setVideoEffect(e.target.value)} className={fieldCls}>
                    <option value="auto">تلقائي — حسب وصف كل مشهد (مطر/ثلج/أمواج…)</option>
                    <option value="rain">مطر</option>
                    <option value="snow">ثلج</option>
                    <option value="waves">أمواج</option>
                    <option value="stars">نجوم متلألئة</option>
                    <option value="leaves">أوراق متساقطة</option>
                    <option value="fireflies">يراعات مضيئة</option>
                    <option value="dust">غبار ضوئي</option>
                    <option value="whiteboard">سبورة بيضاء — صور شرح مرسومة كتابةً على سبورة</option>
                    <option value="none">بلا تأثير — حركة كاميرا فقط</option>
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="edu-video-res" className={labelCls}>الدقة</label>
                    <select id="edu-video-res" value={videoRes} onChange={(e) => setVideoRes(e.target.value)} className={fieldCls}>
                      <option value="1280x720">720p أفقي 1280×720</option>
                      <option value="1920x1080">1080p أفقي 1920×1080</option>
                      <option value="720x1280">عمودي 720×1280</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="edu-video-fps" className={labelCls}>الإطارات</label>
                    <select id="edu-video-fps" value={videoFps} onChange={(e) => setVideoFps(Number(e.target.value))} className={fieldCls}>
                      <option value={30}>30 إطارًا/ثانية</option>
                      <option value={60}>60 إطارًا/ثانية</option>
                    </select>
                  </div>
                </div>
                <label className="flex items-center gap-2 text-[11.5px] font-bold text-slate-300">
                  <input type="checkbox" checked={videoEndCard} onChange={(e) => setVideoEndCard(e.target.checked)} className="h-4 w-4 accent-emerald-400" />
                  بطاقة خلاصة ختامية في نهاية الفيديو
                </label>
                <div>
                  <label htmlFor="edu-video-brand" className={labelCls}>شعار القناة/المدرسة (يُطبع داخل كل مشهد)</label>
                  <input id="edu-video-brand" value={brandText} onChange={(e) => setBrandText(e.target.value)} className={fieldCls} placeholder="AIOS" />
                </div>
                <button type="button" onClick={generateVideo} disabled={videoBusy} className={`${primaryBtn} w-full justify-center`}><Icon name="Clapperboard" size={14} /> {videoBusy ? 'جارٍ التوليد…' : 'ولّد الفيديو'}</button>
                {videoProgress ? <p className="text-center text-[11px] font-bold text-emerald-200" role="status">{videoProgress}</p> : null}
                <p className="text-[10px] leading-relaxed text-slate-500">مشاهد متحركة حقيقية: صور مولّدة أو صورك + حركة كاميرا متنوعة (زوم وبان وميلان) + طبقة عمق أمامية متحركة + تأثير حي لكل مشهد يُختار من وصفه (مطر متساقط بقطرات ودوائر ماء، ثلج يتمايل، أمواج متداخلة، نجوم متلألئة، أوراق دوّارة، يراعات مضيئة) + تعليقات عربية تظهر كلمةً كلمة أثناء الشرح + بطاقة خلاصة ختامية — وتسجيل محلي WebM في متصفحك بلا خادم وبلا مفتاح.</p>
              </div>
            </section>
            <section className="min-w-0" aria-label="معاينة الفيديو">
              {!videoUrl && !videoBusy && (
                <div className="flex h-full min-h-[260px] flex-col items-center justify-center rounded-2xl border border-dashed border-white/[0.12] bg-white/[0.015] p-6 text-center">
                  <Icon name="Clapperboard" size={34} className="text-slate-600" />
                  <p className="mt-3 text-[13px] font-bold text-slate-200">لا فيديو بعد</p>
                  <p className="mt-1 max-w-sm text-[11px] leading-relaxed text-slate-500">صف الفكرة وسيُنتج الذكاء مشاهد مصورة متحركة كفيديو قابل للتنزيل.</p>
                </div>
              )}
              {!!videoUrl && (
                <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4">
                  <video src={videoUrl} controls playsInline className="w-full rounded-xl bg-black" />
                  {videoInfo ? <p className="mt-2 text-[10.5px] leading-relaxed text-slate-400">{videoInfo.scenes} مشهدًا · {videoInfo.durationSec} ثانية · {videoInfo.sizeMb}MB · حركة {videoInfo.motion}{videoInfo.res ? ` · دقة ${videoInfo.res}` : ''}{videoInfo.effect ? ` · تأثير ${videoInfo.effect}` : ''}</p> : null}
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    <a href={videoUrl} download="aios-video.webm" className={primaryBtn}><Icon name="Download" size={12} /> تنزيل الفيديو WebM</a>
                    <button type="button" onClick={generateVideo} disabled={videoBusy} className={ghostBtn}><Icon name="RefreshCw" size={11} /> إعادة توليد</button>
                  </div>
                </div>
              )}
            </section>
            </div>
          </div>
        )}

        {presenting && slides[slideIndex] && (
          <div className="fixed inset-0 z-[90] flex flex-col bg-[#05070d]/[.98] p-6 sm:p-10" role="dialog" aria-label="وضع العرض ملء الشاشة">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-bold text-emerald-300">شريحة {slideIndex + 1} / {slides.length} — {deckTitle || topic}</span>
              <div className="flex gap-1.5">
                <button type="button" onClick={() => setAutoPlay((v) => !v)} className={autoPlay ? primaryBtn : ghostBtn}>{autoPlay ? 'إيقاف التشغيل التلقائي' : 'تشغيل تلقائي'}</button>
                <button type="button" onClick={() => setPresenting(false)} className={ghostBtn}>إغلاق (Esc)</button>
              </div>
            </div>
            <div className="flex flex-1 flex-col justify-center">
              <h3 className="text-[34px] font-black leading-snug text-white sm:text-[52px]">{slides[slideIndex].title}</h3>
              <ul className="mt-6 list-disc space-y-3 ps-6 text-[17px] leading-relaxed text-slate-100 sm:text-[22px]">
                {slides[slideIndex].bullets.map((b, bi) => <li key={bi}>{b}</li>)}
              </ul>
              {slides[slideIndex].notes ? <p className="mt-8 max-w-3xl rounded-xl border-r-4 border-emerald-400 bg-white/[0.04] px-4 py-3 text-[14px] leading-relaxed text-slate-300">ملاحظات المقدّم: {slides[slideIndex].notes}</p> : null}
            </div>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => setSlideIndex((i) => Math.max(0, i - 1))} disabled={slideIndex === 0} className={ghostBtn}>السابق</button>
              <button type="button" onClick={() => setSlideIndex((i) => Math.min(slides.length - 1, i + 1))} disabled={slideIndex >= slides.length - 1} className={ghostBtn}>التالي</button>
              <span className="ms-auto text-[11px] text-slate-500">الأسهم للتنقل · Esc للإغلاق</span>
            </div>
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
                <p className="text-[10px] leading-relaxed text-slate-500">شجرة من ثلاثة مستويات: اسحب العقد لترتيبها، انقرها لطي الفروع أو فتحها، وانقر نقرًا مزدوجًا لتلوينها — ثم نزّلها SVG أو مخططًا نصيًا.</p>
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
                      {mindLayout.links.map((l, i) => {
                        const a = mindLayout.nodes[l.from]
                        const b = mindLayout.nodes[l.to]
                        const ao = mindOffsets[a.path] || { x: 0, y: 0 }
                        const bo = mindOffsets[b.path] || { x: 0, y: 0 }
                        const x1 = a.x + 202 + ao.x; const y1 = a.y + ao.y
                        const x2 = b.x + bo.x; const y2 = b.y + bo.y
                        return <path key={i} d={`M ${x1} ${y1} C ${x1 + 36} ${y1}, ${x2 - 36} ${y2}, ${x2} ${y2}`} fill="none" stroke="#475569" strokeWidth="2" />
                      })}
                      {mindLayout.nodes.map((n, i) => {
                        const off = mindOffsets[n.path] || { x: 0, y: 0 }
                        const fill = mindColors[n.path] != null ? MIND_COLORS[mindColors[n.path] % MIND_COLORS.length] : (['#059669', '#0284c7', '#9333ea', '#d97706'][n.depth] || '#059669')
                        const collapsed = mindCollapsed.includes(n.path)
                        return (
                          <g
                            key={i}
                            transform={`translate(${off.x} ${off.y})`}
                            style={{ cursor: 'grab' }}
                            onPointerDown={(e) => { mindDragRef.current = { path: n.path, startX: e.clientX, startY: e.clientY, orig: off, moved: false }; e.currentTarget.setPointerCapture?.(e.pointerId) }}
                            onPointerMove={(e) => {
                              const d = mindDragRef.current
                              if (!d || d.path !== n.path) return
                              const rect = e.currentTarget.ownerSVGElement?.getBoundingClientRect()
                              const ratio = rect ? mindLayout.width / rect.width : 1
                              if (Math.abs(e.clientX - d.startX) + Math.abs(e.clientY - d.startY) > 4) d.moved = true
                              setMindOffsets((o) => ({ ...o, [n.path]: { x: d.orig.x + (e.clientX - d.startX) * ratio, y: d.orig.y + (e.clientY - d.startY) * ratio } }))
                            }}
                            onPointerUp={() => { const d = mindDragRef.current; mindDragRef.current = null; if (d && !d.moved && n.hasChildren) setMindCollapsed((c) => (c.includes(n.path) ? c.filter((x) => x !== n.path) : [...c, n.path])) }}
                            onDoubleClick={() => setMindColors((c) => ({ ...c, [n.path]: ((c[n.path] ?? -1) + 1) }))}
                          >
                            <rect x={n.x} y={n.y - 17} width="202" height="34" rx="10" fill={fill} />
                            <text x={n.x + 101} y={n.y + 4} textAnchor="middle" fill="#fff" fontSize="12" fontWeight="700" pointerEvents="none">{`${n.title.length > 24 ? `${n.title.slice(0, 23)}…` : n.title}${n.hasChildren ? (collapsed ? ' [+]' : ' [−]') : ''}`}</text>
                          </g>
                        )
                      })}
                    </svg>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    <button type="button" onClick={() => downloadSvg(mindmapRef, topic || 'خريطة ذهنية')} className={primaryBtn}><Icon name="Download" size={12} /> تنزيل SVG</button>
                    <button type="button" onClick={() => downloadPng(mindmapRef, topic || 'خريطة ذهنية')} className={ghostBtn}><Icon name="Image" size={12} /> تنزيل PNG</button>
                    <button type="button" onClick={() => { const converted = [{ title: mindmap.title, bullets: (mindmap.children || []).map((c) => c.title) }, ...(mindmap.children || []).map((ch) => ({ title: ch.title, bullets: (ch.children || []).map((g) => g.title) }))]; setSlides(converted); setDeckTitle(mindmap.title); setSlideIndex(0); setTab('slides'); pushToast('حُوّلت الخريطة إلى شرائح', 'ok') }} className={ghostBtn}><Icon name="Presentation" size={11} /> حوّل إلى شرائح</button>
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
                  <button type="button" onClick={() => setChartSource('venn')} aria-pressed={chartSource === 'venn'} className={`flex-1 rounded-lg px-2 py-1.5 text-[11px] font-bold transition ${chartSource === 'venn' ? 'bg-emerald-400 text-[#052e22]' : 'text-slate-400 hover:text-white'}`}>مقارنة Venn</button>
                </div>
                <div>
                  <label htmlFor="edu-chart-title" className={labelCls}>عنوان المخطط</label>
                  <input id="edu-chart-title" value={chartTitle} onChange={(e) => setChartTitle(e.target.value)} placeholder="مثال: درجات الطلاب" className={fieldCls} />
                </div>
                {chartSource !== 'paste' ? (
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
              {!!vennData && (
                <div className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4">
                  <h3 className="text-center text-[14px] font-extrabold text-white">{chartTitle || 'مخطط مقارنة'}</h3>
                  <div ref={chartRef} className="mt-2 overflow-x-auto scroll-thin">
                    <svg viewBox="0 0 680 340" className="min-w-[540px] w-full" role="img" aria-label="مخطط مقارنة" direction="ltr">
                      <circle cx="255" cy="170" r="118" fill="rgba(52,211,153,0.20)" stroke="#34d399" strokeWidth="2.5" />
                      <circle cx="425" cy="170" r="118" fill="rgba(56,189,248,0.20)" stroke="#38bdf8" strokeWidth="2.5" />
                      <text x="185" y="92" textAnchor="middle" fill="#a7f3d0" fontSize="16" fontWeight="800">{vennData.a.title}</text>
                      {vennData.a.items.map((it, i) => <text key={i} x="185" y={120 + i * 24} textAnchor="middle" fill="#e2e8f0" fontSize="12">{it.length > 20 ? `${it.slice(0, 19)}…` : it}</text>)}
                      <text x="495" y="92" textAnchor="middle" fill="#bae6fd" fontSize="16" fontWeight="800">{vennData.b.title}</text>
                      {vennData.b.items.map((it, i) => <text key={i} x="495" y={120 + i * 24} textAnchor="middle" fill="#e2e8f0" fontSize="12">{it.length > 20 ? `${it.slice(0, 19)}…` : it}</text>)}
                      <text x="340" y="120" textAnchor="middle" fill="#fde68a" fontSize="13" fontWeight="800">مشترك</text>
                      {vennData.both.map((it, i) => <text key={i} x="340" y={146 + i * 24} textAnchor="middle" fill="#fef3c7" fontSize="12">{it.length > 18 ? `${it.slice(0, 17)}…` : it}</text>)}
                    </svg>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    <button type="button" onClick={() => downloadSvg(chartRef, chartTitle || 'مقارنة')} className={primaryBtn}><Icon name="Download" size={12} /> تنزيل SVG</button>
                  </div>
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

        {tab === 'timeline' && (
          <div className="mt-4 grid gap-4 lg:grid-cols-[360px_1fr]">
            <section className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4" aria-label="إعداد الخط الزمني">
              <h2 className="text-[13px] font-extrabold text-white">خط زمني للأحداث</h2>
              <div className="mt-3 space-y-3">
                <div>
                  <label htmlFor="edu-timeline-topic" className={labelCls}>الموضوع</label>
                  <input id="edu-timeline-topic" value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="مثال: تاريخ الدولة الأموية" className={fieldCls} />
                </div>
                <div>
                  <label htmlFor="edu-timeline-source" className={labelCls}>المصدر (اختياري)</label>
                  <textarea id="edu-timeline-source" value={sourceText} onChange={(e) => setSourceText(e.target.value)} rows={5} placeholder="الصق نصًا تاريخيًا ليُرسم منه…" className={`${fieldCls} resize-y`} />
                </div>
                <button type="button" onClick={generateTimeline} disabled={busy} className={`${primaryBtn} w-full justify-center`}><Icon name="History" size={14} /> {busy ? 'جارٍ الرسم…' : 'ارسم الخط الزمني'}</button>
                <p className="text-[10px] leading-relaxed text-slate-500">يُرتّب الأحداث زمنيًا من الأقدم إلى الأحدث مع شرح قصير لكل حدث.</p>
              </div>
            </section>
            <section className="min-w-0" aria-label="الخط الزمني">
              {!timelineEvents.length && !busy && (
                <div className="flex h-full min-h-[260px] flex-col items-center justify-center rounded-2xl border border-dashed border-white/[0.12] bg-white/[0.015] p-6 text-center">
                  <Icon name="History" size={34} className="text-slate-600" />
                  <p className="mt-3 text-[13px] font-bold text-slate-200">لا خط زمني بعد</p>
                  <p className="mt-1 max-w-sm text-[11px] leading-relaxed text-slate-500">أي فترة تاريخية أو تطور لموضوع يتحول إلى خط زمني واضح بالسنوات والأحداث.</p>
                </div>
              )}
              {!!timelineEvents.length && (
                <div className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-[13px] font-extrabold text-white">{timelineTitle}</span>
                    <button type="button" onClick={async () => { await saveTextFile(`# ${timelineTitle}\n\n${timelineEvents.map((e) => `- **${e.year}** — ${e.label}${e.desc ? `: ${e.desc}` : ''}`).join('\n')}\n`, fileName(timelineTitle || 'خط زمني', 'md'), 'text/markdown;charset=utf-8'); pushToast('نُزّل الخط الزمني كملف', 'ok') }} className={ghostBtn}><Icon name="Download" size={11} /> تنزيل كملف</button>
                  </div>
                  <div className="relative mt-4 space-y-4 border-r-2 border-white/10 ps-6">
                    {timelineEvents.map((e, i) => (
                      <div key={i} className="relative">
                        <span className="absolute -right-[31px] top-1 h-3 w-3 rounded-full border-2 border-emerald-300 bg-[#0b0f16]" />
                        <span className="inline-block rounded-full bg-emerald-400/15 px-2 py-0.5 text-[11px] font-black text-emerald-200">{e.year}</span>
                        <p className="mt-1 text-[13px] font-bold text-white">{e.label}</p>
                        {e.desc && <p className="mt-0.5 text-[12px] leading-relaxed text-slate-400">{e.desc}</p>}
                      </div>
                    ))}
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
                    <button type="button" onClick={generateExecSummary} disabled={busy} className={ghostBtn}><Icon name="Sparkles" size={11} /> ملخص تنفيذي</button>
                    <button type="button" onClick={async () => { await saveTextFile(`# ${reportTitle}\n\n${reportText}\n`, fileName(reportTitle, 'md'), 'text/markdown;charset=utf-8'); pushToast('نُزّل التقرير كملف', 'ok') }} className={ghostBtn}><Icon name="Download" size={11} /> تنزيل كملف</button>
                  </div>
                  {!!execSummary && (
                    <div className="mt-3 rounded-xl border border-emerald-300/25 bg-emerald-400/[0.06] p-3">
                      <div className="flex items-center gap-2">
                        <span className="flex-1 text-[12px] font-extrabold text-emerald-100">الملخص التنفيذي (صفحة واحدة)</span>
                        <button type="button" onClick={async () => { await saveTextFile(`# ملخص تنفيذي — ${reportTitle}\n\n${execSummary}\n`, fileName(`${reportTitle} — ملخص تنفيذي`, 'md'), 'text/markdown;charset=utf-8'); pushToast('نُزّل الملخص التنفيذي', 'ok') }} className={ghostBtn}><Icon name="Download" size={11} /> تنزيل الملخص</button>
                      </div>
                      <div className="mt-2 text-[12px] leading-6 text-slate-100"><Markdown text={execSummary} /></div>
                    </div>
                  )}
                  <div className="mt-3 text-[12.5px] leading-7 text-slate-200">
                    <Markdown text={reportText} />
                  </div>
                </div>
              )}
            </section>
          </div>
        )}

        {!!bank.length && (
          <section className="mt-6 rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4" aria-label="بنك الأسئلة">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="flex items-center gap-1.5 text-[13px] font-extrabold text-white"><Icon name="Database" size={14} className="text-emerald-300" /> بنك الأسئلة ({bank.length})</h2>
              <span className="ms-auto flex gap-1.5">
                <button type="button" onClick={createFromBank} className={primaryBtn}><Icon name="Sparkles" size={12} /> إنشاء اختبار من البنك</button>
                <button type="button" onClick={exportBankCsv} className={ghostBtn}><Icon name="Download" size={12} /> تنزيل البنك CSV</button>
                <button type="button" onClick={() => { setBank([]); saveJson(BANK_KEY, []); pushToast('فُرّغ بنك الأسئلة', 'info') }} className={ghostBtn}>تفريغ البنك</button>
              </span>
            </div>
            <ul className="mt-2 space-y-1 text-[11.5px] leading-relaxed text-slate-400">
              {bank.slice(0, 6).map((q) => <li key={q.id} className="truncate">• {dn(q.question)}</li>)}
              {bank.length > 6 && <li className="text-slate-500">… و{dn(bank.length - 6)} أسئلة أخرى</li>}
            </ul>
          </section>
        )}

        {!!attempts.length && (
          <section className="mt-4 rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4" aria-label="سجل النتائج والتقدم">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="flex items-center gap-1.5 text-[13px] font-extrabold text-white"><Icon name="Trophy" size={14} className="text-amber-300" /> سجل النتائج والتقدم</h2>
              <span className="ms-auto flex flex-wrap gap-1.5">
                <button type="button" onClick={analyzeWeakness} disabled={busy} className={ghostBtn}><Icon name="Target" size={11} /> حلّل نقاط ضعفي</button>
              </span>
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5 text-[11px] font-bold">
              <span className="rounded-full bg-white/[0.05] px-2.5 py-1 text-slate-200">اختبارات منجزة: {dn(attempts.length)}</span>
              <span className="rounded-full bg-white/[0.05] px-2.5 py-1 text-slate-200">أسئلة منجزة: {dn(attemptsStats.totalQ)}</span>
              <span className="rounded-full bg-white/[0.05] px-2 py-0.5 text-slate-200">وقت مذاكرة: {dn(attemptsStats.totalMin)} دقيقة</span>
              <span className="rounded-full bg-amber-400/10 px-2.5 py-1 text-amber-200">🔥 سلسلة {dn(attemptsStats.streak)} يوم</span>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {attemptsStats.badges.map((b) => (
                <span key={b.label} className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold ${b.ok ? 'bg-amber-400/15 text-amber-200 border border-amber-300/30' : 'bg-white/[0.03] text-slate-500 border border-white/[0.07]'}`}>
                  <Icon name={b.ok ? 'Trophy' : 'Lock'} size={10} /> {b.label}
                </span>
              ))}
            </div>
            {(() => {
              const days = Array.from({ length: 7 }, (_, i) => {
                const d = new Date(Date.now() - i * 86400000)
                const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
                const total = attempts.filter((a) => { const ad = new Date(a.at); return `${ad.getFullYear()}-${String(ad.getMonth() + 1).padStart(2, '0')}-${String(ad.getDate()).padStart(2, '0')}` === key }).reduce((s, a) => s + (a.total || 0), 0)
                return { key, total, label: new Intl.DateTimeFormat('ar-EG-u-nu-latn', { weekday: 'short' }).format(d) }
              }).reverse()
              const max = Math.max(1, ...days.map((d) => d.total))
              return (
                <div className="mt-3 rounded-xl border border-white/[0.07] bg-black/20 p-3">
                  <p className="text-[11px] font-extrabold text-slate-100">نشاط آخر 7 أيام (أسئلة منجزة)</p>
                  <div className="mt-2 flex items-end gap-1.5 h-24" role="img" aria-label={`رسم نشاط أسبوعي: ${days.map((d) => `${d.label} ${d.total}`).join('، ')}`}>
                    {days.map((d) => (
                      <div key={d.key} className="flex-1 flex flex-col items-center gap-1">
                        <span className="text-[9px] font-bold text-slate-300">{dn(d.total)}</span>
                        <div className="w-full rounded-t-md bg-emerald-400/70" style={{ height: `${Math.max(4, Math.round((d.total / max) * 64))}px` }} />
                        <span className="text-[8.5px] text-slate-500">{d.label}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )
            })()}
            {(() => {
              const counts = new Map()
              attempts.forEach((a) => (a.wrong || []).forEach((w) => counts.set(w, (counts.get(w) || 0) + 1)))
              const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8)
              if (!top.length) return null
              return (
                <div className="mt-3 rounded-xl border border-rose-400/20 bg-rose-500/[0.05] p-3">
                  <p className="text-[11px] font-extrabold text-rose-100">دفتر الأخطاء — الأكثر تكرارًا</p>
                  <ul className="mt-1.5 space-y-1 text-[11px] leading-relaxed text-slate-300">
                    {top.map(([w, c]) => <li key={w} className="flex items-start gap-1.5"><span className="mt-0.5 shrink-0 rounded-full bg-rose-500/20 px-1.5 py-px text-[9px] font-black text-rose-200">×{dn(c)}</span><span className="min-w-0">{dn(w)}</span></li>)}
                  </ul>
                </div>
              )
            })()}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <label htmlFor="edu-goal" className="text-[11px] font-bold text-slate-300">هدف اليوم (أسئلة)</label>
              <input
                id="edu-goal"
                type="number"
                min="1"
                max="500"
                value={dailyGoal}
                onChange={(e) => { const v = Math.max(1, Number(e.target.value) || 1); setDailyGoal(v); saveJson(GOAL_KEY, v) }}
                className="field w-24 rounded-lg px-2 py-1.5 text-[12px] text-slate-100 outline-none"
              />
              <span className="text-[11px] text-slate-400">أنجزت اليوم: {dn(attemptsStats.todayQ)} / {dn(dailyGoal)}</span>
              <button
                type="button"
                onClick={async () => {
                  try {
                    if (!('Notification' in window)) { pushToast('الإشعارات غير متاحة في هذا المتصفح', 'warn'); return }
                    const perm = await Notification.requestPermission()
                    if (perm !== 'granted') { pushToast('لم يُمنح إذن الإشعارات', 'warn'); return }
                    window.setTimeout(() => { try { new Notification('وقت المذاكرة', { body: `هدف اليوم: ${dailyGoal} أسئلة — أنجزت ${attemptsStats.todayQ} حتى الآن. أكمل!` }) } catch { /* ignore */ } }, 60 * 60 * 1000)
                    pushToast('سيصلك تذكير بعد ساعة (طالما بقيت الصفحة مفتوحة)', 'ok')
                  } catch { pushToast('تعذّر التذكير في هذا المتصفح', 'warn') }
                }}
                className={ghostBtn}
              >
                <Icon name="Clock" size={11} /> ذكّرني بعد ساعة
              </button>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/[0.06]" role="progressbar" aria-valuenow={Math.min(100, Math.round((attemptsStats.todayQ / Math.max(1, dailyGoal)) * 100))} aria-valuemax={100}>
              <div className="h-full rounded-full bg-emerald-400 transition-all" style={{ width: `${Math.min(100, (attemptsStats.todayQ / Math.max(1, dailyGoal)) * 100)}%` }} />
            </div>
            <div className="mt-3 space-y-1.5">
              {attempts.slice(0, 8).map((a) => {
                const pct = a.total ? Math.round((a.correct / a.total) * 100) : 0
                return (
                  <div key={a.id} className="flex items-center gap-2 text-[11px]">
                    <span className="min-w-0 flex-1 truncate text-slate-300">{a.title}</span>
                    <span className="h-2 w-28 shrink-0 overflow-hidden rounded-full bg-white/[0.07]"><span className="block h-full rounded-full bg-emerald-400" style={{ width: `${pct}%` }} /></span>
                    <span className="shrink-0 font-bold text-slate-200">{dn(pct)}%</span>
                    <span className="shrink-0 text-slate-500">{new Date(a.at).toLocaleDateString('ar-EG-u-nu-latn')}</span>
                  </div>
                )
              })}
            </div>
            {!!weakText && (
              <div className="mt-3 rounded-xl border border-amber-300/25 bg-amber-400/[0.06] p-3">
                <p className="text-[12px] font-extrabold text-amber-100">تحليل نقاط الضعف وخطة المراجعة</p>
                <div className="mt-2 text-[12px] leading-6 text-slate-100"><Markdown text={weakText} /></div>
              </div>
            )}
          </section>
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
                  <button type="button" onClick={() => sharePayload({ kind: s.kind, title: s.title, questions: s.payload?.questions, cards: s.payload?.cards })} aria-label={`مشاركة ${s.title}`} className="shrink-0 rounded-lg p-1.5 text-slate-500 transition hover:bg-emerald-500/10 hover:text-emerald-300"><Icon name="Link2" size={13} /></button>
                  <button type="button" onClick={() => { persistSets(sets.filter((x) => x.id !== s.id)); db.delete('eduSets', s.id).catch(() => {}) }} aria-label={`حذف ${s.title}`} className="shrink-0 rounded-lg p-1.5 text-slate-500 transition hover:bg-rose-500/10 hover:text-rose-300"><Icon name="Trash2" size={13} /></button>
                </article>
              ))}
            </div>
          </section>
        )}
      </div>

      {!!questions.length && (
        <div className="edu-sheet" aria-hidden="true" style={printScale === 'lg' ? { zoom: 1.2 } : printScale === 'sm' ? { zoom: 0.85 } : undefined}>
          {printMode === 'answers' ? (
            <div>
              <header style={{ border: '2px solid #111', padding: 14, textAlign: 'center', marginBottom: 16 }}>
                <h1 style={{ margin: '0 0 8px', fontSize: 22 }}>دفتر الإجابة — {examTitle || topic || 'امتحان'}</h1>
                <p style={{ fontSize: 13 }}>اسم الطالب: .................................... &nbsp; الصف: .......... &nbsp; الدرجة: .......... / {totalMarks}</p>
              </header>
              {questions.map((q, i) => (
                <section key={q.id} style={{ marginBottom: 16, pageBreakInside: 'avoid' }}>
                  <p style={{ fontWeight: 'bold', margin: '0 0 4px' }}>س{i + 1}: اكتب إجابتك هنا</p>
                  <p style={{ fontSize: 11, color: '#555', margin: '0 0 6px' }}>{dn(q.question)}</p>
                  {[0, 1, 2].map((n) => <div key={n} style={{ borderBottom: '1px solid #999', height: 30 }} />)}
                </section>
              ))}
            </div>
          ) : (
          <>
          <header style={{ border: '2px solid #111', padding: 14, textAlign: 'center', marginBottom: 16 }}>
            <h1 style={{ margin: '0 0 8px', fontSize: 22 }}>{examTitle || topic || 'امتحان'}</h1>
            <p style={{ fontSize: 13 }}>اسم الطالب: .................................... &nbsp; الصف: .......... &nbsp; التاريخ: ................ &nbsp; الدرجة: .......... / {totalMarks}</p>
          </header>
          {questions.map((q, i) => (
            <section key={q.id} style={{ marginBottom: 18, pageBreakInside: 'avoid' }}>
              <h3 style={{ fontSize: 15, margin: '0 0 8px' }}>س{i + 1}: {dn(q.question)}</h3>
              {q.shape && <div style={{ width: 260, maxWidth: '80%', margin: '4px auto 10px' }}><ShapeFigure shape={q.shape} theme="print" /></div>}
              {q.type === 'open' ? (
                <div>{[0, 1, 2].map((n) => <div key={n} style={{ borderBottom: '1px solid #999', height: 30 }} />)}</div>
              ) : q.type === 'match' ? (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px 22px', fontSize: 14 }}>
                  <div>{(q.pairs || []).map((p, pi) => <div key={pi}>{pi + 1}- {dn(p.left)}</div>)}</div>
                  <div>{(q.shuffledRights || []).map((r, ri) => <div key={ri}>{String.fromCharCode(65 + ri)}- {dn(r.text)}</div>)}</div>
                </div>
              ) : q.type === 'order' ? (
                <div style={{ fontSize: 14 }}>
                  {(q.shuffledItems || []).map((it, ii) => <div key={ii}>{ii + 1}- {dn(it.text)} <span style={{ color: '#999' }}>← ( )</span></div>)}
                </div>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px 22px', fontSize: 14 }}>
                  {q.options.map((o, oi) => (
                    <div key={oi}><span style={{ display: 'inline-block', width: 12, height: 12, border: '1.5px solid #111', verticalAlign: -2 }} /> {LETTERS[oi] || oi + 1}- {dn(o)}</div>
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
                    <td style={{ border: '1px solid #333', padding: 6 }}>{q.type === 'open' || q.type === 'match' || q.type === 'order' ? dn(q.answer) : q.type === 'multi' ? (q.answerIndexes || []).map((x) => `${LETTERS[x] || ''}- ${dn(q.options[x] || '')}`).join('، ') : `${LETTERS[q.answerIndex] || ''}- ${dn(q.options[q.answerIndex] || q.answer)}`}</td>
                    <td style={{ border: '1px solid #333', padding: 6 }}>{dn(q.explanation)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          </>
          )}
        </div>
      )}
    </div>
  )
}
