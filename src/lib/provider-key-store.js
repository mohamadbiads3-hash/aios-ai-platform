/**
 * مخزن مفاتيح المزوّدات — دائم في متصفح المستخدم (localStorage)،
 * لا يُمحى عند تحديث الصفحة. كل مفتاح تحت مفتاح مستقل قابل للحذف يدويًا.
 * الخطر المقبول: أي سكربت في نفس الأصل يستطيع قراءته (نفس نموذج أي موقع
 * يخزّن مفاتيح محليًا) — لذلك لا تُرفع المفاتيح لأي خادم إلا عند الطلب
 * الفعلي للمزوّد نفسه، ولا تُسجّل أبدًا في السجلات.
 */
const MAX_KEY_LENGTH = 8192
const STORAGE_PREFIX = 'aios_provider_key_v1:'

function storageKey(providerId) {
  return `${STORAGE_PREFIX}${String(providerId || '').trim().toLowerCase()}`
}

export function readProviderKey(providerId) {
  if (!providerId) return ''
  try {
    const raw = localStorage.getItem(storageKey(providerId))
    if (!raw) return ''
    try {
      const parsed = JSON.parse(raw)
      return String(parsed?.key || '').trim()
    } catch {
      return String(raw).trim()
    }
  } catch {
    return ''
  }
}

export function writeProviderKey(providerId, value) {
  if (!providerId) throw new Error('المزوّد غير صالح.')
  const key = String(value || '').trim()
  if (!key || key.length > MAX_KEY_LENGTH) throw new Error('أدخل مفتاحاً صالحاً لا يتجاوز 8192 حرفاً.')
  try {
    localStorage.setItem(storageKey(providerId), JSON.stringify({ key, savedAt: Date.now() }))
  } catch {
    // مساحة التخزين ممتلئة/محظورة — يبقى المفتاح في الذاكرة لهذه الجلسة فقط
  }
}

export function clearProviderKey(providerId) {
  if (!providerId) return
  try { localStorage.removeItem(storageKey(providerId)) } catch { /* ignore */ }
}

export function hasProviderKey(providerId) {
  return readProviderKey(providerId).length > 0
}
