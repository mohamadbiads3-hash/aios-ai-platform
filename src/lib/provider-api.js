import { supabase, supabaseConfigured } from './supabaseClient'
import { sseDataPayload } from './http'

const API_BASE = String(import.meta.env.VITE_LLM_API_BASE || '').trim().replace(/\/$/, '')

async function sessionToken() {
  if (!supabaseConfigured || !supabase) {
    const error = new Error('يلزم إعداد Supabase وتسجيل الدخول قبل استخدام مزود الاستدلال.')
    error.code = 'AUTH_REQUIRED'
    throw error
  }
  const { data, error: sessionError } = await supabase.auth.getSession()
  const accessToken = data?.session?.access_token
  if (sessionError || !accessToken) {
    const error = new Error('انتهت جلسة الدخول؛ سجّل الدخول مجدداً قبل إرسال طلب الاستدلال.')
    error.code = 'AUTH_REQUIRED'
    throw error
  }
  return accessToken
}

async function providerRequest(path, payload, signal) {
  const accessToken = await sessionToken()

  let response
  try {
    response = await fetch(`${API_BASE}/api/llm/provider/${path}`, {
      method: 'POST',
      signal,
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      cache: 'no-store',
      body: JSON.stringify(payload),
    })
  } catch {
    const error = new Error('تعذّر الوصول إلى خادم النماذج؛ تحقق من نشر وظائف API وإعداد النطاق.')
    error.code = 'PROVIDER_SERVER_UNREACHABLE'
    throw error
  }
  const result = await response.json().catch(() => ({}))
  if (!response.ok) {
    const detail = result?.error || {}
    const error = new Error(detail.message || `رفض خادم النماذج الطلب (${response.status}).`)
    error.code = detail.code || `HTTP_${response.status}`
    error.status = response.status
    throw error
  }
  return result
}

export async function fetchProviderModels(provider, apiKey) {
  const data = await providerRequest('models', { provider, apiKey })
  return Array.isArray(data?.models) ? data.models : []
}

export async function completeWithProvider({ providerId, apiKey, model, system, messages, signal, grounding }) {
  const data = await providerRequest('chat', { provider: providerId, apiKey, model, system, messages, grounding: grounding === true }, signal)
  if (typeof data?.text !== 'string' || !data.text.trim()) {
    const error = new Error('لم يُرجع خادم النماذج إجابة نصية.')
    error.code = 'EMPTY_REPLY'
    throw error
  }
  // Grounding: أرفق المصادر والاستعلامات بغلاف نصي قابل للقراءة من المستدعي
  if (Array.isArray(data.sources) && data.sources.length) {
    data.text += `\n\nالمصادر (بحث جوجل):\n${data.sources.map((s) => `- ${s.title}: ${s.url}`).join('\n')}`
  }
  return data.text
}

/**
 * Streaming variant: emits each text delta via onToken as the provider
 * streams it (SSE from /api/llm/provider/chat/stream) and resolves with
 * the complete accumulated text.
 */
export async function completeWithProviderStream({ providerId, apiKey, model, system, messages, signal, onToken, grounding }) {
  const accessToken = await sessionToken()
  let response
  try {
    response = await fetch(`${API_BASE}/api/llm/provider/chat/stream`, {
      method: 'POST',
      signal,
      headers: { Accept: 'text/event-stream', 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ provider: providerId, apiKey, model, system, messages, grounding: grounding === true }),
    })
  } catch {
    const error = new Error('تعذّر الوصول إلى خادم النماذج؛ تحقق من نشر وظائف API وإعداد النطاق.')
    error.code = 'PROVIDER_SERVER_UNREACHABLE'
    throw error
  }
  if (!response.ok) {
    const data = await response.json().catch(() => ({}))
    const detail = data?.error || {}
    const error = new Error(detail.message || `رفض خادم النماذج الطلب (${response.status}).`)
    error.code = detail.code || `HTTP_${response.status}`
    error.status = response.status
    throw error
  }
  if (!response.body) {
    const error = new Error('لم يُرجع خادم النماذج بثًا قابلًا للقراءة.')
    error.code = 'EMPTY_REPLY'
    throw error
  }
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let full = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() || ''
    for (const line of lines) {
      const payload = sseDataPayload(line)
      if (!payload) continue
      if (payload.done) return full
      // حدث Grounding: المصادر والاستعلامات التي كتبها النموذج في بحث جوجل
      if (payload.value?.grounding) {
        const g = payload.value.grounding
        if (Array.isArray(g.sources) && g.sources.length) {
          full += `\n\nالمصادر (بحث جوجل):\n${g.sources.map((s) => `- ${s.title}: ${s.url}`).join('\n')}`
        }
        continue
      }
      if (payload.value?.error) {
        const detail = payload.value.error
        const error = new Error(detail.message || 'فشل بث المزوّد.')
        error.code = detail.code || 'PROVIDER_STREAM_ERROR'
        throw error
      }
      const text = payload.value?.text
      if (typeof text === 'string' && text) {
        full += text
        onToken?.(text)
      }
    }
  }
  return full
}
