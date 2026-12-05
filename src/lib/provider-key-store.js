const MAX_KEY_LENGTH = 4096
const providerKeys = new Map()

export function readProviderKey(providerId) {
  return providerKeys.get(providerId) || ''
}

export function writeProviderKey(providerId, value) {
  if (!providerId) throw new Error('المزوّد غير صالح.')
  const key = String(value || '').trim()
  if (!key || key.length > MAX_KEY_LENGTH) throw new Error('أدخل مفتاحاً صالحاً لا يتجاوز 4096 حرفاً.')
  providerKeys.set(providerId, key)
}

export function clearProviderKey(providerId) {
  if (!providerId) return
  providerKeys.delete(providerId)
}
