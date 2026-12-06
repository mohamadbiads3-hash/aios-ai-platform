/**
 * Platform Toolkit — deterministic, browser-local helpers.
 * No network calls: text transformations and calculators run on the device.
 */

const clamp = (value, min, max) => Math.max(min, Math.min(max, Number.isFinite(Number(value)) ? Number(value) : min, max))

export function analyzeText(text, { wordsPerMinute = 200 } = {}) {
  const source = String(text || '')
  const words = source.match(/[\p{L}\p{N}]+(?:['’’-][\p{L}\p{N}]+)*/gu) || []
  const nonEmptyLines = source.split(/\n/).filter((l) => l.trim())
  const sentences = source.split(/[.!?؟۔…]+/).map((s) => s.trim()).filter(Boolean)
  const stop = new Set(['في', 'من', 'إلى', 'على', 'عن', 'أن', 'إن', 'ما', 'هو', 'هي', 'هل', 'كيف', 'the', 'a', 'an', 'and', 'or', 'of', 'to', 'in', 'is', 'are', 'was', 'were'])
  const counts = new Map()
  for (const raw of words) {
    const word = raw.toLocaleLowerCase('ar')
    if (word.length < 3 || stop.has(word)) continue
    counts.set(word, (counts.get(word) || 0) + 1)
  }
  const wpm = clamp(wordsPerMinute, 30, 1000) || 200
  return {
    characters: [...source].length,
    charactersNoSpaces: [...source.replace(/\s/g, '')].length,
    words: words.length,
    lines: source ? source.split(/\n/).length : 0,
    paragraphs: nonEmptyLines.length ? source.split(/\n\s*\n/).filter((p) => p.trim()).length : 0,
    sentences: sentences.length,
    uniqueWords: new Set(words.map((w) => w.toLocaleLowerCase('ar'))).size,
    readingMinutes: words.length ? Math.ceil((words.length / wpm) * 10) / 10 : 0,
    speakingMinutes: words.length ? Math.ceil((words.length / 130) * 10) / 10 : 0,
    averageSentenceWords: sentences.length ? Math.round((words.length / sentences.length) * 10) / 10 : 0,
    topWords: [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 12).map(([word, count]) => ({ word, count })),
  }
}

function wordsForCase(text) {
  return String(text || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[^A-Za-z0-9\u0600-\u06FF]+/)
    .map((w) => w.trim())
    .filter(Boolean)
}

export function slugify(text) {
  const slug = wordsForCase(text).map((w) => w.toLocaleLowerCase('en')).join('-').replace(/^-+|-+$/g, '')
  return slug || 'text'
}

export function transformText(text, mode) {
  const source = String(text || '')
  const lines = source.split(/\n/)
  switch (mode) {
    case 'upper': return source.toUpperCase()
    case 'lower': return source.toLowerCase()
    case 'title': return source.replace(/\p{L}[\p{L}\p{M}'’-]*/gu, (w) => w.charAt(0).toLocaleUpperCase('ar') + w.slice(1).toLocaleLowerCase('ar'))
    case 'sentence': return source.replace(/(^\s*\p{L}|[.!?؟]\s*\p{L})/gu, (m) => m.charAt(0) + m.slice(1).replace(/\p{L}/u, (c) => c.toLocaleUpperCase('ar')))
    case 'snake': return wordsForCase(source).map((w) => w.toLocaleLowerCase('en')).join('_')
    case 'kebab': return wordsForCase(source).map((w) => w.toLocaleLowerCase('en')).join('-')
    case 'camel': return wordsForCase(source).map((w, i) => i ? w.charAt(0).toUpperCase() + w.slice(1).toLocaleLowerCase('en') : w.toLocaleLowerCase('en')).join('')
    case 'pascal': return wordsForCase(source).map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLocaleLowerCase('en')).join('')
    case 'slug': return slugify(source)
    case 'trimLines': return lines.map((l) => l.trim()).join('\n')
    case 'uniqueLines': return [...new Set(lines.map((l) => l.trim()).filter(Boolean))].join('\n')
    case 'sortLines': return [...lines].sort((a, b) => a.localeCompare(b, 'ar')).join('\n')
    case 'reverseLines': return [...lines].reverse().join('\n')
    default: return source
  }
}

const randomInt = (max) => {
  const cryptoObj = globalThis.crypto
  if (cryptoObj?.getRandomValues) {
    const arr = new Uint32Array(1)
    cryptoObj.getRandomValues(arr)
    return arr[0] % max
  }
  return Math.floor(Math.random() * max)
}

export function generatePassword({ length = 16, uppercase = true, lowercase = true, digits = true, symbols = true, avoidAmbiguous = false } = {}) {
  const sets = []
  const clean = (chars) => avoidAmbiguous ? chars.replace(/[Il1O0]/g, '') : chars
  if (uppercase) sets.push(clean('ABCDEFGHIJKLMNOPQRSTUVWXYZ'))
  if (lowercase) sets.push(clean('abcdefghijklmnopqrstuvwxyz'))
  if (digits) sets.push(clean('0123456789'))
  if (symbols) sets.push(clean('!@#$%^&*()-_=+[]{}<>?'))
  const pool = sets.filter(Boolean).join('')
  if (!pool) throw new Error('اختر نوعاً واحداً على الأقل من الحروف')
  const size = Math.round(clamp(length, 4, 128))
  const chars = sets.filter(Boolean).map((set) => set[randomInt(set.length)])
  while (chars.length < size) chars.push(pool[randomInt(pool.length)])
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1)
    ;[chars[i], chars[j]] = [chars[j], chars[i]]
  }
  const password = chars.join('')
  const entropyBits = Math.round(size * Math.log2(pool.length))
  const strength = entropyBits < 40 ? 'ضعيفة' : entropyBits < 60 ? 'متوسطة' : entropyBits < 90 ? 'قوية' : 'ممتازة'
  return { password, entropyBits, strength, poolSize: pool.length }
}

export function createUuids(count = 5) {
  const total = Math.round(clamp(count, 1, 100))
  return Array.from({ length: total }, () => {
    if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
    const bytes = new Uint8Array(16)
    globalThis.crypto?.getRandomValues?.(bytes)
    for (let i = 0; i < 16; i += 1) if (!bytes[i]) bytes[i] = Math.floor(Math.random() * 256)
    bytes[6] = (bytes[6] & 0x0f) | 0x40
    bytes[8] = (bytes[8] & 0x3f) | 0x80
    const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
  })
}

function sortJsonValue(value) {
  if (Array.isArray(value)) return value.map(sortJsonValue)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, sortJsonValue(value[key])]))
  }
  return value
}

export function formatJson(text, { indent = 2, sortKeys = false, minify = false } = {}) {
  const parsed = JSON.parse(String(text || ''))
  const value = sortKeys ? sortJsonValue(parsed) : parsed
  return {
    output: minify ? JSON.stringify(value) : JSON.stringify(value, null, indent === 'tab' ? '\t' : clamp(indent, 0, 8)),
    value,
  }
}

export function encodeBase64(text) {
  const bytes = new TextEncoder().encode(String(text || ''))
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  return btoa(binary)
}

export function decodeBase64(text) {
  const binary = atob(String(text || '').replace(/\s/g, ''))
  const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0))
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
}

export function parseUrlTool(text, mode = 'parse') {
  const input = String(text || '').trim()
  if (mode === 'encode') return encodeURIComponent(input)
  if (mode === 'decode') return decodeURIComponent(input)
  const url = new URL(input)
  return {
    href: url.href,
    protocol: url.protocol,
    host: url.host,
    hostname: url.hostname,
    port: url.port,
    pathname: url.pathname,
    search: url.search,
    hash: url.hash,
    origin: url.origin,
    params: Object.fromEntries(url.searchParams.entries()),
  }
}

export function detectDelimiter(text) {
  const first = String(text || '').split(/\n/).find((l) => l.trim()) || ''
  const candidates = [',', ';', '\t', '|']
  return candidates.sort((a, b) => first.split(b).length - first.split(a).length)[0] || ','
}

export function parseCsv(text, delimiter = ',') {
  const source = String(text || '').replace(/^\uFEFF/, '')
  const rows = []
  let row = []
  let field = ''
  let quoted = false
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i]
    if (quoted) {
      if (ch === '"' && source[i + 1] === '"') { field += '"'; i += 1 }
      else if (ch === '"') quoted = false
      else field += ch
    } else if (ch === '"' && field === '') quoted = true
    else if (ch === delimiter) { row.push(field); field = '' }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && source[i + 1] === '\n') i += 1
      row.push(field); field = ''
      if (row.some((v) => v !== '')) rows.push(row)
      row = []
    } else field += ch
  }
  if (field !== '' || row.length) { row.push(field); if (row.some((v) => v !== '')) rows.push(row) }
  return rows
}

function uniqueHeaders(headers) {
  const seen = new Map()
  return headers.map((header, index) => {
    const base = String(header || '').trim() || `column_${index + 1}`
    const count = (seen.get(base) || 0) + 1
    seen.set(base, count)
    return count === 1 ? base : `${base}_${count}`
  })
}

export function csvToJson(text, delimiter = 'auto') {
  const delim = delimiter === 'auto' ? detectDelimiter(text) : delimiter
  const rows = parseCsv(text, delim)
  if (rows.length < 2) throw new Error('يحتاج CSV إلى صف عناوين وصف بيانات واحد على الأقل')
  const headers = uniqueHeaders(rows[0])
  return rows.slice(1).map((row) => Object.fromEntries(headers.map((h, i) => [h, row[i] ?? ''])))
}

function csvCell(value) {
  const text = value == null ? '' : String(value)
  return /[",\n\r;\t|]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export function jsonToCsv(data, delimiter = ',') {
  const value = typeof data === 'string' ? JSON.parse(data) : data
  if (!Array.isArray(value) || !value.length) throw new Error('يحتاج التحويل إلى مصفوفة غير فارغة')
  if (Array.isArray(value[0])) {
    return value.map((row) => row.map(csvCell).join(delimiter)).join('\n')
  }
  const headers = []
  for (const item of value) if (item && typeof item === 'object') for (const key of Object.keys(item)) if (!headers.includes(key)) headers.push(key)
  if (!headers.length) throw new Error('لا توجد حقول قابلة للتصدير')
  return [headers.map(csvCell).join(delimiter), ...value.map((item) => headers.map((h) => csvCell(item?.[h] ?? '')).join(delimiter))].join('\n')
}

export function regexTest(text, pattern, flags = 'g') {
  const source = String(text || '')
  const baseFlags = [...new Set(String(flags || '').replace(/[^gimsuy]/g, '').split(''))].join('')
  const re = new RegExp(pattern, baseFlags.includes('g') ? baseFlags : `${baseFlags}g`)
  const matches = []
  for (const m of source.matchAll(re)) {
    matches.push({ match: m[0], index: m.index, groups: m.slice(1).map((g) => g ?? null), named: m.groups || null })
    if (matches.length >= 200) break
    if (m[0] === '') re.lastIndex += 1
  }
  return matches
}

export function diffLines(beforeText, afterText) {
  const a = String(beforeText || '').split(/\n/)
  const b = String(afterText || '').split(/\n/)
  if (a.length * b.length > 1000000) throw new Error('النصوص كبيرة جداً للمقارنة — قلّلها إلى أقل من 1000 سطر تقريباً')
  const dp = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1))
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
    }
  }
  const ops = []
  let i = 0
  let j = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { ops.push({ type: 'same', line: a[i] }); i += 1; j += 1 }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { ops.push({ type: 'removed', line: a[i] }); i += 1 }
    else { ops.push({ type: 'added', line: b[j] }); j += 1 }
  }
  while (i < a.length) { ops.push({ type: 'removed', line: a[i] }); i += 1 }
  while (j < b.length) { ops.push({ type: 'added', line: b[j] }); j += 1 }
  return {
    ops,
    added: ops.filter((o) => o.type === 'added').length,
    removed: ops.filter((o) => o.type === 'removed').length,
    unchanged: ops.filter((o) => o.type === 'same').length,
  }
}

export function hexToRgb(hex) {
  let value = String(hex || '').trim().replace(/^#/, '')
  if (/^[0-9a-f]{3}$/i.test(value)) value = value.split('').map((c) => c + c).join('')
  if (!/^[0-9a-f]{6}$/i.test(value)) throw new Error('لون HEX غير صالح — استخدم #RRGGBB')
  return { r: parseInt(value.slice(0, 2), 16), g: parseInt(value.slice(2, 4), 16), b: parseInt(value.slice(4, 6), 16) }
}

export function rgbToHex({ r, g, b }) {
  const part = (v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')
  return `#${part(r)}${part(g)}${part(b)}`.toUpperCase()
}

export function rgbToHsl({ r, g, b }) {
  const rn = r / 255; const gn = g / 255; const bn = b / 255
  const max = Math.max(rn, gn, bn); const min = Math.min(rn, gn, bn)
  const lightness = (max + min) / 2
  if (max === min) return { h: 0, s: 0, l: Math.round(lightness * 100) }
  const delta = max - min
  const saturation = lightness > 0.5 ? delta / (2 - max - min) : delta / (max + min)
  let hue = 0
  if (max === rn) hue = ((gn - bn) / delta + (gn < bn ? 6 : 0)) * 60
  else if (max === gn) hue = ((bn - rn) / delta + 2) * 60
  else hue = ((rn - gn) / delta + 4) * 60
  return { h: Math.round(hue), s: Math.round(saturation * 100), l: Math.round(lightness * 100) }
}

export function hslToRgb({ h, s, l }) {
  const hue = ((Number(h) % 360) + 360) % 360 / 360
  const sat = clamp(s, 0, 100) / 100
  const light = clamp(l, 0, 100) / 100
  if (!sat) { const v = Math.round(light * 255); return { r: v, g: v, b: v } }
  const q = light < 0.5 ? light * (1 + sat) : light + sat - light * sat
  const p = 2 * light - q
  const channel = (t) => {
    let x = t
    if (x < 0) x += 1
    if (x > 1) x -= 1
    if (x < 1 / 6) return p + (q - p) * 6 * x
    if (x < 1 / 2) return q
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6
    return p
  }
  return { r: Math.round(channel(hue + 1 / 3) * 255), g: Math.round(channel(hue) * 255), b: Math.round(channel(hue - 1 / 3) * 255) }
}

export function parseColor(input) {
  const value = String(input || '').trim()
  if (/^#/.test(value)) return hexToRgb(value)
  const rgb = value.match(/^rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)(?:\s*,\s*[\d.]+\s*)?\)$/i)
  if (rgb) return { r: Number(rgb[1]), g: Number(rgb[2]), b: Number(rgb[3]) }
  const hsl = value.match(/^hsla?\(\s*(\d+(?:\.\d+)?)(?:deg)?\s*,\s*(\d+(?:\.\d+)?)%\s*,\s*(\d+(?:\.\d+)?)%(?:\s*,\s*[\d.]+\s*)?\)$/i)
  if (hsl) return hslToRgb({ h: Number(hsl[1]), s: Number(hsl[2]), l: Number(hsl[3]) })
  throw new Error('صيغة لون غير مدعومة — جرّب #RRGGBB أو rgb(...) أو hsl(...)')
}

function luminance({ r, g, b }) {
  const channel = (v) => {
    const x = v / 255
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

export function contrastRatio(fgInput, bgInput) {
  const fg = fgInput && typeof fgInput === 'object' ? fgInput : parseColor(fgInput)
  const bg = bgInput && typeof bgInput === 'object' ? bgInput : parseColor(bgInput)
  const l1 = luminance(fg); const l2 = luminance(bg)
  const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
  return {
    ratio: Math.round(ratio * 100) / 100,
    aaNormal: ratio >= 4.5,
    aaLarge: ratio >= 3,
    aaaNormal: ratio >= 7,
    aaaLarge: ratio >= 4.5,
  }
}

export const UNIT_CATEGORIES = {
  length: { label: 'الأطوال', units: { mm: 0.001, cm: 0.01, m: 1, km: 1000, in: 0.0254, ft: 0.3048, yd: 0.9144, mi: 1609.344 } },
  mass: { label: 'الكتلة', units: { g: 1, kg: 1000, lb: 453.59237, oz: 28.349523125, t: 1000000 } },
  data: { label: 'بيانات ثنائية', units: { B: 1, KiB: 1024, MiB: 1024 ** 2, GiB: 1024 ** 3, TiB: 1024 ** 4 } },
  time: { label: 'الزمن', units: { ms: 0.001, s: 1, min: 60, h: 3600, day: 86400, week: 604800 } },
}

export function convertUnits(category, value, from, to) {
  const amount = Number(value)
  if (!Number.isFinite(amount)) throw new Error('أدخل قيمة رقمية صحيحة')
  if (category === 'temperature') {
    const toCelsius = (v, unit) => unit === 'c' ? v : unit === 'f' ? (v - 32) * 5 / 9 : unit === 'k' ? v - 273.15 : NaN
    const c = toCelsius(amount, from)
    if (!Number.isFinite(c)) throw new Error('وحدة حرارة غير صالحة')
    return to === 'c' ? c : to === 'f' ? c * 9 / 5 + 32 : to === 'k' ? c + 273.15 : NaN
  }
  const units = UNIT_CATEGORIES[category]?.units
  if (!units || !(from in units) || !(to in units)) throw new Error('فئة أو وحدة غير صالحة')
  return amount * units[from] / units[to]
}

export function loanCalculator({ principal = 0, annualRatePercent = 0, months = 12, extraMonthly = 0 } = {}) {
  const amount = Math.max(0, Number(principal) || 0)
  const periods = Math.round(clamp(months, 1, 1200))
  const monthlyRate = clamp(Number(annualRatePercent) || 0, 0, 100) / 100 / 12
  const regular = monthlyRate === 0 ? amount / periods : amount * monthlyRate / (1 - (1 + monthlyRate) ** -periods)
  const extra = Math.max(0, Number(extraMonthly) || 0)
  let balance = amount
  let payoffMonths = 0
  let totalInterest = 0
  while (balance > 0.005 && payoffMonths < 1200) {
    const interest = balance * monthlyRate
    const payment = Math.min(balance + interest, regular + extra)
    balance -= payment - interest
    totalInterest += interest
    payoffMonths += 1
  }
  return {
    monthlyPayment: Math.round(regular * 100) / 100,
    extraMonthly: extra,
    payoffMonths,
    totalInterest: Math.round(totalInterest * 100) / 100,
    totalPaid: Math.round((amount + totalInterest) * 100) / 100,
  }
}

export function investmentCalculator({ principal = 0, monthly = 0, annualReturnPercent = 0, years = 1 } = {}) {
  const periods = Math.round(clamp(Number(years) * 12, 1, 1200))
  const monthlyRate = clamp(Number(annualReturnPercent) || 0, -50, 100) / 100 / 12
  const start = Math.max(0, Number(principal) || 0)
  const contribution = Math.max(0, Number(monthly) || 0)
  const growth = (1 + monthlyRate) ** periods
  const future = monthlyRate === 0
    ? start + contribution * periods
    : start * growth + contribution * ((growth - 1) / monthlyRate)
  const contributed = start + contribution * periods
  return {
    futureValue: Math.round(future * 100) / 100,
    contributed: Math.round(contributed * 100) / 100,
    earnings: Math.round((future - contributed) * 100) / 100,
    periods,
  }
}

function dateOnly(value) {
  const d = value instanceof Date ? new Date(value) : new Date(value)
  if (Number.isNaN(d.getTime())) throw new Error('تاريخ غير صالح')
  return d
}

export function dateDifference(startInput, endInput) {
  const start = dateOnly(startInput)
  const end = dateOnly(endInput)
  const diffMs = end.getTime() - start.getTime()
  const absolute = Math.abs(diffMs)
  return {
    direction: diffMs >= 0 ? 'بعد' : 'قبل',
    totalMs: diffMs,
    days: Math.floor(absolute / 86400000),
    hours: Math.floor(absolute / 3600000),
    minutes: Math.floor(absolute / 60000),
    seconds: Math.floor(absolute / 1000),
  }
}

export function ageOn(birthInput, onInput) {
  const birth = dateOnly(birthInput)
  const on = dateOnly(onInput)
  if (on < birth) throw new Error('تاريخ الحساب قبل تاريخ الميلاد')
  let years = on.getFullYear() - birth.getFullYear()
  let months = on.getMonth() - birth.getMonth()
  let days = on.getDate() - birth.getDate()
  if (days < 0) { months -= 1; days += new Date(on.getFullYear(), on.getMonth(), 0).getDate() }
  if (months < 0) { years -= 1; months += 12 }
  return { years, months, days, totalDays: Math.floor((on - birth) / 86400000) }
}

export function addToDate(input, days) {
  const d = dateOnly(input)
  d.setDate(d.getDate() + Math.round(clamp(Number(days) || 0, -100000, 100000)))
  return d
}

const LOREM_AR = [
  'تتطور الأفكار الجيدة عندما تُختبر على أرض الواقع وتُقاس نتائجها بهدوء.',
  'الوضوح في الهدف يجعل الخطوات التالية أبسط وأكثر قابلية للتنفيذ.',
  'العمل المنتظم لوقت قصير كل يوم يبني عادات قوية تدوم طويلاً.',
  'التعلم الفعال يحتاج إلى مراجعة متكررة وربط المعلومات الجديدة بما سبق معرفته.',
  'التصميم الجيد يوازن بين الجمال وسهولة الاستخدام واحترام وقت المستخدم.',
  'النجاح غالباً نتيجة قرارات صغيرة صحيحة تتكرر باستمرار.',
]
const LOREM_EN = [
  'Clear goals make the next steps easier to plan and measure.',
  'Small, consistent progress repeated every day creates lasting results.',
  'Good design balances beauty, clarity, and ease of use.',
  'Learning becomes stronger when new ideas are reviewed and practiced.',
  'Reliable systems depend on simple feedback loops and honest measurement.',
  'A thoughtful question often leads to a better solution than a fast answer.',
]

export function generateLorem({ language = 'ar', unit = 'sentences', count = 3 } = {}) {
  const pool = language === 'en' ? LOREM_EN : LOREM_AR
  const total = Math.round(clamp(count, 1, 100))
  const piece = () => pool[randomInt(pool.length)]
  if (unit === 'words') {
    const words = []
    while (words.length < total) words.push(...piece().replace(/[.!؟?]/g, '').split(/\s+/).filter(Boolean))
    return words.slice(0, total).join(' ')
  }
  if (unit === 'paragraphs') {
    return Array.from({ length: total }, () => Array.from({ length: 3 }, piece).join(' ')).join('\n\n')
  }
  return Array.from({ length: total }, piece).join(' ')
}

export function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function safeUrl(url) {
  const value = String(url || '').trim()
  return /^(https?:\/\/|mailto:|\/|#)/i.test(value) ? value : '#'
}

function mdInline(text) {
  const codeSpans = []
  let out = String(text || '').replace(/`([^`]+)`/g, (_, code) => {
    codeSpans.push(`<code>${escapeHtml(code)}</code>`)
    return `\u0000${codeSpans.length - 1}\u0000`
  })
  out = escapeHtml(out)
  out = out.replace(/!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)/g, (_, alt, url) => `<img alt="${alt}" src="${escapeHtml(url)}" loading="lazy">`)
  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, url) => `<a href="${escapeHtml(safeUrl(url))}" target="_blank" rel="noopener noreferrer">${label}</a>`)
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  out = out.replace(/__([^_]+)__/g, '<strong>$1</strong>')
  out = out.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
  out = out.replace(/(^|[^_])_([^_\n]+)_/g, '$1<em>$2</em>')
  out = out.replace(/~~([^~]+)~~/g, '<del>$1</del>')
  return out.replace(/\u0000(\d+)\u0000/g, (_, i) => codeSpans[Number(i)] || '')
}

export function markdownToHtml(markdown) {
  const lines = String(markdown || '').replace(/\r\n?/g, '\n').split('\n')
  const html = []
  let inCode = false
  let codeBuffer = []
  let listType = null
  const closeList = () => { if (listType) { html.push(`</${listType}>`); listType = null } }
  for (const line of lines) {
    if (/^```/.test(line.trim())) {
      if (inCode) { html.push(`<pre><code>${escapeHtml(codeBuffer.join('\n'))}</code></pre>`); codeBuffer = []; inCode = false }
      else { closeList(); inCode = true }
      continue
    }
    if (inCode) { codeBuffer.push(line); continue }
    const heading = line.match(/^(#{1,6})\s+(.+)$/)
    if (heading) { closeList(); const level = heading[1].length; html.push(`<h${level}>${mdInline(heading[2].trim())}</h${level}>`); continue }
    if (/^\s*(---|\*\*\*|___)\s*$/.test(line)) { closeList(); html.push('<hr>'); continue }
    const quote = line.match(/^>\s?(.*)$/)
    if (quote) { closeList(); html.push(`<blockquote>${mdInline(quote[1])}</blockquote>`); continue }
    const ul = line.match(/^\s*[-*+]\s+(.+)$/)
    if (ul) {
      if (listType !== 'ul') { closeList(); html.push('<ul>'); listType = 'ul' }
      html.push(`<li>${mdInline(ul[1])}</li>`)
      continue
    }
    const ol = line.match(/^\s*\d+[.)]\s+(.+)$/)
    if (ol) {
      if (listType !== 'ol') { closeList(); html.push('<ol>'); listType = 'ol' }
      html.push(`<li>${mdInline(ol[1])}</li>`)
      continue
    }
    if (!line.trim()) { closeList(); continue }
    closeList()
    html.push(`<p>${mdInline(line.trim())}</p>`)
  }
  if (inCode && codeBuffer.length) html.push(`<pre><code>${escapeHtml(codeBuffer.join('\n'))}</code></pre>`)
  closeList()
  return html.join('\n')
}

export function quantizeColors(pixels, maxColors = 8) {
  const buckets = new Map()
  const limit = Math.round(clamp(maxColors, 2, 16))
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    const alpha = pixels[i + 3]
    if (alpha < 200) continue
    const r = pixels[i]; const g = pixels[i + 1]; const b = pixels[i + 2]
    const key = `${Math.round(r / 32)}-${Math.round(g / 32)}-${Math.round(b / 32)}`
    const current = buckets.get(key) || { r: 0, g: 0, b: 0, count: 0 }
    current.r += r; current.g += g; current.b += b; current.count += 1
    buckets.set(key, current)
  }
  return [...buckets.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, limit)
    .map((item) => {
      const rgb = { r: Math.round(item.r / item.count), g: Math.round(item.g / item.count), b: Math.round(item.b / item.count) }
      return { ...rgb, hex: rgbToHex(rgb), count: item.count }
    })
}

export function pickRandomItems(items, count = 1, unique = true) {
  const source = (Array.isArray(items) ? items : []).map((item) => String(item).trim()).filter(Boolean)
  if (!source.length) return []
  const total = Math.round(clamp(count, 1, unique ? Math.min(source.length, 1000) : 1000))
  if (!unique) return Array.from({ length: total }, () => source[randomInt(source.length)])
  const copy = [...source]
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1)
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy.slice(0, total)
}

export function shuffleList(items) {
  return pickRandomItems(items, Array.isArray(items) ? items.filter((x) => String(x).trim()).length : 0, true)
}
