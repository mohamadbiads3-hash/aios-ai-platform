const MODEL_CACHE_MS = 5 * 60_000
let modelCache = { expiresAt: 0, models: [] }

function requiredRuntime() {
  const base = String(process.env.BUILT_IN_FORGE_API_URL || '').trim().replace(/\/+$/, '')
  const key = String(process.env.BUILT_IN_FORGE_API_KEY || '').trim()
  if (!base || !key) {
    const err = new Error('خدمة Manus غير مكتملة الإعداد على الخادم.')
    err.code = 'MANUS_NOT_CONFIGURED'
    throw err
  }
  let parsed
  try { parsed = new URL(base) } catch { parsed = null }
  if (!parsed || (parsed.protocol !== 'https:' && process.env.NODE_ENV === 'production')) {
    const err = new Error('عنوان خدمة Manus غير صالح.')
    err.code = 'MANUS_NOT_CONFIGURED'
    throw err
  }
  return { base, key }
}

async function upstream(path, init = {}) {
  const { base, key } = requiredRuntime()
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 120_000)
  try {
    const response = await fetch(`${base}/v1/${path}`, {
      ...init,
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${key}`,
        Accept: 'application/json',
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...init.headers,
      },
    })
    const raw = await response.text()
    if (raw.length > 1_000_000) {
      const err = new Error('رد خدمة Manus أكبر من الحد المسموح.')
      err.code = 'UPSTREAM_TOO_LARGE'
      throw err
    }
    let data = {}
    try { data = raw ? JSON.parse(raw) : {} } catch {
      const err = new Error('رد خدمة Manus ليس JSON صالحاً.')
      err.code = 'UPSTREAM_INVALID_RESPONSE'
      throw err
    }
    if (!response.ok || data?.error) {
      const err = new Error('رفضت خدمة Manus الطلب.')
      err.status = response.status
      err.code = [402, 412].includes(response.status) ? 'MANUS_USAGE_EXHAUSTED' : 'MANUS_UPSTREAM_ERROR'
      throw err
    }
    return data
  } catch (error) {
    if (error?.name === 'AbortError') {
      const err = new Error('انتهت مهلة استجابة خدمة Manus.')
      err.code = 'MANUS_TIMEOUT'
      throw err
    }
    throw error
  } finally {
    clearTimeout(timeout)
  }
}

export async function listAllowedModels() {
  requiredRuntime()
  if (modelCache.expiresAt > Date.now()) {
    return modelCache.models
  }

  const data = await upstream('models')
  const items = Array.isArray(data?.data) ? data.data : []
  const models = items
    .filter((model) => typeof model?.id === 'string' && model.id)
    .map((model) => ({
      id: model.id,
      name: model.display_name || model.name || model.id,
      provider: model.owned_by || '',
      description: typeof model.description === 'string' ? model.description.slice(0, 1600) : '',
      pricing: model.pricing && typeof model.pricing === 'object' ? model.pricing : null,
      capabilities: model.capabilities && typeof model.capabilities === 'object'
        ? { supports_vision: !!model.capabilities.supports_vision }
        : {},
    }))
  modelCache = { expiresAt: Date.now() + MODEL_CACHE_MS, models }
  return models
}

function normalizeMessages(input) {
  if (!Array.isArray(input) || input.length < 1 || input.length > 24) {
    const err = new Error('أرسل من رسالة واحدة إلى 24 رسالة.')
    err.code = 'BAD_MESSAGES'
    throw err
  }
  const messages = []
  let totalChars = 0
  for (const item of input) {
    if (!item || !['system', 'user', 'assistant'].includes(item.role) || typeof item.content !== 'string') {
      const err = new Error('صيغة الرسائل غير مدعومة؛ يُقبل نص عادي فقط.')
      err.code = 'BAD_MESSAGES'
      throw err
    }
    const content = item.content.trim()
    totalChars += content.length
    if (!content || content.length > 24_000 || totalChars > 48_000) {
      const err = new Error('تجاوزت المحادثة حدّ الحجم المسموح.')
      err.code = 'MESSAGE_LIMIT'
      throw err
    }
    messages.push({ role: item.role, content })
  }
  if (!messages.some((message) => message.role === 'user')) {
    const err = new Error('تتطلب المحادثة رسالة مستخدم واحدة على الأقل.')
    err.code = 'BAD_MESSAGES'
    throw err
  }
  return messages
}

async function selectAllowedModel(model) {
  if (typeof model !== 'string' || !model.trim()) {
    const err = new Error('اختر نموذجاً من قائمة Manus المتاحة.')
    err.code = 'MODEL_REQUIRED'
    throw err
  }
  const allowed = await listAllowedModels()
  const selected = allowed.find((item) => item.id === model)
  if (!selected) {
    const err = new Error('هذا النموذج غير مفعّل لهذا الخادم.')
    err.code = 'MODEL_NOT_ALLOWED'
    throw err
  }
  return selected
}

function buildChatPayload(selected, cleanMessages, stream) {
  const configuredMax = Number.parseInt(process.env.MANUS_MAX_OUTPUT_TOKENS || '1024', 10)
  const maxTokens = Math.max(128, Math.min(Number.isFinite(configuredMax) ? configuredMax : 1024, 32768))
  const isOpenAi = /(?:^|\/)gpt(?:[-/]|$)/i.test(selected.id) || /openai/i.test(selected.provider)
  return {
    model: selected.id,
    messages: cleanMessages,
    stream,
    ...(isOpenAi ? { max_completion_tokens: maxTokens } : { max_tokens: maxTokens }),
  }
}

export async function completeChat({ model, messages }) {
  const selected = await selectAllowedModel(model)
  const cleanMessages = normalizeMessages(messages)
  const payload = buildChatPayload(selected, cleanMessages, false)
  const response = await upstream('chat/completions', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
  const text = response?.choices?.[0]?.message?.content
  if (typeof text !== 'string' || !text.trim()) {
    const err = new Error('لم يُرجع نموذج Manus نصاً قابلاً للاستخدام.')
    err.code = 'EMPTY_COMPLETION'
    throw err
  }
  return { text, model: selected.id, usage: response.usage || null }
}

async function upstreamResponse(path, init = {}) {
  const { base, key } = requiredRuntime()
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 600_000)
  try {
    const response = await fetch(`${base}/v1/${path}`, {
      ...init,
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${key}`,
        Accept: 'text/event-stream',
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...init.headers,
      },
    })
    if (!response.ok) {
      await response.text().catch(() => '')
      const err = new Error('رفضت خدمة Manus الطلب.')
      err.status = response.status
      err.code = [402, 412].includes(response.status) ? 'MANUS_USAGE_EXHAUSTED' : 'MANUS_UPSTREAM_ERROR'
      throw err
    }
    return { response, clearTimer: () => clearTimeout(timeout) }
  } catch (error) {
    clearTimeout(timeout)
    if (error?.name === 'AbortError') {
      const err = new Error('انتهت مهلة استجابة خدمة Manus.')
      err.code = 'MANUS_TIMEOUT'
      throw err
    }
    throw error
  }
}

/** Streaming variant of completeChat: forwards text deltas via onChunk. */
export async function streamCompleteChat({ model, messages, onChunk }) {
  const selected = await selectAllowedModel(model)
  const cleanMessages = normalizeMessages(messages)
  const payload = buildChatPayload(selected, cleanMessages, true)
  const { response, clearTimer } = await upstreamResponse('chat/completions', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
  try {
    if (!response.body) {
      const err = new Error('لم يُرجع نموذج Manus نصاً قابلاً للاستخدام.')
      err.code = 'EMPTY_COMPLETION'
      throw err
    }
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    let full = ''
    let total = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.length
      if (total > 5_000_000) {
        const err = new Error('رد خدمة Manus أكبر من الحد المسموح.')
        err.code = 'UPSTREAM_TOO_LARGE'
        throw err
      }
      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() || ''
      for (const rawLine of lines) {
        const line = rawLine.trim()
        if (!line.startsWith('data:')) continue
        const data = line.slice(5).trim()
        if (data === '[DONE]') break
        let parsed
        try { parsed = JSON.parse(data) } catch { continue }
        const choice = parsed?.choices?.[0]
        const content = choice?.message?.content ?? choice?.delta?.content
        const text = typeof content === 'string' ? content : Array.isArray(content) ? content.map((part) => part?.text || '').join('') : ''
        if (text) {
          full += text
          onChunk?.(text)
        }
      }
    }
    if (!full.trim()) {
      const err = new Error('لم يُرجع نموذج Manus نصاً قابلاً للاستخدام.')
      err.code = 'EMPTY_COMPLETION'
      throw err
    }
    return { text: full, model: selected.id }
  } finally {
    clearTimer()
  }
}
