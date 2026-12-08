import { supabase, supabaseConfigured } from './supabaseClient'

const listeners = new Set()
const recoveryListeners = new Set()
let currentUser = null
let currentToken = null
let ready = false
let authSubscription = null
let passwordRecoveryPending = false

function mapUser(user) {
  if (!user) return null
  const metadata = user.user_metadata || {}
  return {
    id: user.id,
    email: user.email || '',
    displayName: metadata.display_name || metadata.full_name || metadata.name || user.email || 'مستخدم',
    avatarUrl: metadata.avatar_url || '',
  }
}

function notify() {
  for (const callback of listeners) {
    try { callback(currentUser) } catch (error) { console.error('[auth] listener error', error) }
  }
}

const readyPromise = (async () => {
  if (!supabase) { ready = true; return null }
  const { data: subscriptionData } = supabase.auth.onAuthStateChange((event, session) => {
    currentUser = mapUser(session?.user)
    currentToken = session?.access_token || null
    ready = true
    notify()
    if (event === 'PASSWORD_RECOVERY') {
      if (recoveryListeners.size) {
        for (const callback of recoveryListeners) {
          try { callback() } catch (error) { console.error('[auth] recovery listener error', error) }
        }
        passwordRecoveryPending = false
      } else {
        passwordRecoveryPending = true
      }
    }
  })
  authSubscription = subscriptionData?.subscription || null
  try {
    const { data, error } = await supabase.auth.getSession()
    if (error) throw error
    currentUser = mapUser(data?.session?.user)
    currentToken = data?.session?.access_token || null
  } catch (error) {
    console.warn('[auth] session could not be restored', error?.message || error)
  }
  ready = true
  notify()
  return currentUser
})()

export const auth = {
  ready: () => readyPromise,
  isConfigured: () => supabaseConfigured,
  isReady: () => ready,
  getCurrentUser: () => currentUser,
  isAuthenticated: () => Boolean(currentUser?.id),
  getToken: () => currentToken,
  isAppOwner: () => {
    const ownerId = String(import.meta.env.VITE_APP_OWNER_ID || '').trim()
    return Boolean(ownerId && currentUser?.id && currentUser.id === ownerId)
  },
  onAuthChange(callback) {
    listeners.add(callback)
    try { callback(currentUser) } catch (error) { console.error('[auth] initial listener error', error) }
    return () => listeners.delete(callback)
  },
  async signIn({ email, password } = {}) {
    await readyPromise
    if (!supabase) throw new Error('مصادقة Supabase غير مُعدّة بعد. أضف عنوان مشروع Supabase والمفتاح العام.')
    if (email && password) {
      const { data, error } = await supabase.auth.signInWithPassword({ email: String(email).trim(), password })
      if (error) throw error
      currentUser = mapUser(data?.user || data?.session?.user)
      currentToken = data?.session?.access_token || currentToken
      notify()
      return currentUser
    }
    if (currentUser) return currentUser
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('aios:open-cloud-account'))
    return null
  },
  async signInWithGoogle() {
    await readyPromise
    if (!supabase) throw new Error('مصادقة Supabase غير مُعدّة بعد. أضف عنوان مشروع Supabase والمفتاح العام.')
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: typeof window !== 'undefined' ? `${window.location.origin}/` : undefined,
        queryParams: { access_type: 'offline', prompt: 'consent' },
      },
    })
    if (error) throw error
  },
  async signUp({ email, password, displayName = '' } = {}) {
    await readyPromise
    if (!supabase) throw new Error('مصادقة Supabase غير مُعدّة بعد. أضف عنوان مشروع Supabase والمفتاح العام.')
    const { data, error } = await supabase.auth.signUp({
      email: String(email || '').trim(),
      password,
      options: {
        data: { display_name: String(displayName || '').trim().slice(0, 80) },
        emailRedirectTo: typeof window !== 'undefined' ? window.location.origin : undefined,
      },
    })
    if (error) throw error
    currentUser = data?.session ? mapUser(data.session.user || data.user) : null
    currentToken = data?.session?.access_token || null
    notify()
    return { user: mapUser(data?.user), needsEmailConfirmation: Boolean(data?.user && !data?.session) }
  },
  async resetPassword(email) {
    await readyPromise
    if (!supabase) throw new Error('مصادقة Supabase غير مُعدّة بعد.')
    const { error } = await supabase.auth.resetPasswordForEmail(String(email || '').trim(), {
      redirectTo: typeof window !== 'undefined' ? `${window.location.origin}/#/settings` : undefined,
    })
    if (error) throw error
  },
  async updatePassword(password) {
    await readyPromise
    if (!supabase) throw new Error('مصادقة Supabase غير مُعدّة بعد.')
    if (typeof password !== 'string' || password.length < 8) throw new Error('كلمة المرور الجديدة يجب أن تكون 8 أحرف على الأقل.')
    const { data, error } = await supabase.auth.updateUser({ password })
    if (error) throw error
    currentUser = mapUser(data?.user || currentUser)
    notify()
    return currentUser
  },
  onPasswordRecovery(callback) {
    if (typeof callback !== 'function') return () => {}
    recoveryListeners.add(callback)
    if (passwordRecoveryPending) {
      passwordRecoveryPending = false
      try { callback() } catch (error) { console.error('[auth] recovery listener error', error) }
    }
    return () => recoveryListeners.delete(callback)
  },
  async signOut() {
    await readyPromise
    if (supabase) {
      const { error } = await supabase.auth.signOut()
      if (error) throw error
    }
    currentUser = null
    currentToken = null
    notify()
  },
}

// Sessions issued by the previous hosting platform are not accepted as Supabase credentials.
export function adoptSession() {
  console.warn('[auth] ignored a non-Supabase session; sign in through the cloud account panel')
  return null
}

export function closeAuthSubscription() {
  authSubscription?.unsubscribe?.()
  authSubscription = null
}
