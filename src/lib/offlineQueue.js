/* طابور رسائل دون اتصال: تُحفظ الرسائل المكتوبة أثناء الانقطاع وتُرسل تلقائيًا عند عودة الاتصال. */

const STORE_KEY = 'aios_offline_queue_v1'
const MAX_ITEMS = 10

export function loadOfflineQueue(storage) {
  try {
    const arr = JSON.parse((storage || localStorage).getItem(STORE_KEY) || '[]')
    return Array.isArray(arr) ? arr.filter((q) => q && typeof q.text === 'string' && q.text.trim()) : []
  } catch {
    return []
  }
}

export function saveOfflineQueue(list, storage) {
  try { (storage || localStorage).setItem(STORE_KEY, JSON.stringify(list)) } catch { /* ignore */ }
}

export function enqueueOffline(text, storage) {
  const q = loadOfflineQueue(storage)
  q.push({ text: String(text), at: Date.now() })
  const trimmed = q.slice(-MAX_ITEMS)
  saveOfflineQueue(trimmed, storage)
  return trimmed.length
}

export function dequeueOffline(storage) {
  const q = loadOfflineQueue(storage)
  const first = q.shift() || null
  saveOfflineQueue(q, storage)
  return first
}

export function clearOfflineQueue(storage) {
  saveOfflineQueue([], storage)
}
