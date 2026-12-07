/* الذاكرة الذكية للمستخدم: استخراج حقائق ثابتة من رسائل المستخدم وحقنها في سياق الردود. */

const STORE_KEY = 'aios_user_memory_v1'
const NAME_BLOCKLIST = new Set(['أريد', 'اريد', 'أحب', 'احب', 'أفضل', 'افضل', 'أعمل', 'اعمل', 'أسكن', 'اسكن', 'أعيش', 'اعيش', 'مهتم', 'أبحث', 'ابحث'])

const PATTERNS = [
  { key: 'name', label: 'الاسم', re: /(?:اسمي|أنا اسمي)\s+([^\s.,،؛:\n]{2,30})/ },
  { key: 'name', label: 'الاسم', re: /^أنا\s+([^\s.,،؛:\n]{2,30})/ },
  { key: 'age', label: 'العمر', re: /(?:عمري|عندي)\s+(\d{1,3})\s*(?:سنة|سنوات|سنه)?/ },
  { key: 'job', label: 'العمل', re: /(?:أعمل|اعمل|مهنتي|وظيفتي)\s+(?:في|كـ|بصفتي)?\s*([^\n.,،؛:]{3,60})/ },
  { key: 'city', label: 'مكان الإقامة', re: /(?:أعيش في|أسكن في|اسكن في)\s+([^\s.,،؛:\n]{2,30})/ },
  { key: 'likes', label: 'يفضّل', re: /(?:أفضل|أحب|احب|يعجبني)\s+([^\n.,،؛:]{3,60})/ },
  { key: 'goal', label: 'الهدف', re: /(?:هدفي|أطمح|أريد أن|اريد ان)\s+([^\n.,،؛:]{3,80})/ },
]

export function extractMemories(text) {
  const t = String(text || '')
  const out = []
  for (const p of PATTERNS) {
    const m = t.match(p.re)
    if (!m || !m[1]) continue
    const value = m[1].trim().replace(/\s+/g, ' ').slice(0, 80)
    if (!value) continue
    if (p.key === 'name' && NAME_BLOCKLIST.has(value.split(' ')[0])) continue
    if (p.key === 'age' && !/^\d+$/.test(value)) continue
    out.push({ key: p.key, label: p.label, value })
  }
  return out
}

export function mergeMemories(existing, incoming) {
  const map = new Map()
  for (const m of [...(existing || []), ...(incoming || [])]) {
    if (m?.key && m?.value) map.set(`${m.key}:${String(m.value).trim().toLowerCase()}`, m)
  }
  return [...map.values()].slice(-40)
}

export function formatMemoryBlock(memories) {
  const list = (memories || []).filter((m) => m?.value)
  if (!list.length) return ''
  return `[معلومات موثقة عن المستخدم من محادثات سابقة — استخدمها عند المناسبة ولا تسأله عنها]\n${list.map((m) => `- ${m.label}: ${m.value}`).join('\n')}`
}

export function loadMemories(storage) {
  try {
    const raw = (storage || localStorage).getItem(STORE_KEY)
    const arr = JSON.parse(raw || '[]')
    return Array.isArray(arr) ? arr.filter((m) => m && m.key && m.value) : []
  } catch {
    return []
  }
}

export function saveMemories(list, storage) {
  try { (storage || localStorage).setItem(STORE_KEY, JSON.stringify(list)) } catch { /* ignore */ }
}

export function rememberFromText(text, storage) {
  const found = extractMemories(text)
  if (!found.length) return loadMemories(storage)
  const merged = mergeMemories(loadMemories(storage), found)
  saveMemories(merged, storage)
  return merged
}
