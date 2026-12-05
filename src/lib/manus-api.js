import { auth } from './auth'

const API_BASE = String(import.meta.env.VITE_LLM_API_BASE || '').trim().replace(/\/$/, '')

function apiError(data, status) {
  const detail = data?.error || {}
  const authMessage = detail.code === 'AUTH_NOT_CONFIGURED'
      ? 'خادم Manus غير مهيأ بعد: يلزم إعداد موفر هوية موثوق وقائمة الحسابات المسموحة على الخادم.'
      : detail.code === 'USER_NOT_ALLOWED'
        ? 'جلسة الدخول الحالية ليست ضمن الحسابات المسموح لها باستخدام نماذج Manus على الخادم.'
        : (status === 401 || status === 403)
        ? 'لم يقبل خادم Manus جلسة الهوية الحالية. يلزم إعداد موفر هوية موثوق وقائمة الحسابات المسموحة على الخادم.'
        : ''
  const error = new Error(authMessage || detail.message || `تعذّر الاتصال بخدمة النماذج (${status}).`)
  error.code = detail.code || `HTTP_${status}`
  error.status = status
  return error
}

async function request(path, init = {}) {
  const token = auth.getToken()
  if (!token) {
    const error = new Error('لا توجد جلسة هوية لخدمة Manus. يلزم أن يهيّئ مالك الخادم موفر هوية موثوقاً قبل إتاحة هذه النماذج.')
    error.code = 'AUTH_REQUIRED'
    throw error
  }

  let response
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...init.headers,
      },
      cache: 'no-store',
    })
  } catch {
    const error = new Error('تعذّر الوصول إلى خادم Manus؛ تحقق من رابط الخادم وإعداد CORS.')
    error.code = 'NETWORK'
    throw error
  }

  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw apiError(data, response.status)
  return data
}

export async function listManusModels({ signal } = {}) {
  const data = await request('/api/llm/models', { signal })
  return Array.isArray(data?.models) ? data.models : []
}

export async function manusChat({ model, messages, signal }) {
  const data = await request('/api/llm/chat', {
    method: 'POST',
    signal,
    body: JSON.stringify({ model, messages }),
  })
  if (typeof data?.text !== 'string' || !data.text.trim()) {
    const error = new Error('لم يُرجع خادم Manus نصاً صالحاً.')
    error.code = 'EMPTY_REPLY'
    throw error
  }
  return data
}
