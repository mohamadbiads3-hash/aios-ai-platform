import { auth } from './auth'

const STORAGE_KEY = 'aios_original_guest_id_v1'

function randomUuid() {
  try { return crypto.randomUUID() } catch { return `guest_${Date.now()}_${Math.random().toString(16).slice(2)}` }
}

export function getAppUserId() {
  const user = auth.getCurrentUser()
  if (user?.id) return user.id
  try {
    let id = localStorage.getItem(STORAGE_KEY)
    if (!id) { id = randomUuid(); localStorage.setItem(STORAGE_KEY, id) }
    return id
  } catch { return 'guest-session' }
}

export function startFreshAnonymousId() {
  const id = randomUuid()
  try { localStorage.setItem(STORAGE_KEY, id) } catch { /* page-only fallback */ }
  return id
}

export function getAnonymousId() {
  try { return localStorage.getItem(STORAGE_KEY) || null } catch { return null }
}
