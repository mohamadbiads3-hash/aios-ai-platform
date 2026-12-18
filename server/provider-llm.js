const PROVIDERS = {
  openrouter: {
    name: 'OpenRouter',
    modelsUrl: 'https://openrouter.ai/api/v1/models?output_modalities=text&endpoints=%2Fapi%2Fv1%2Fchat%2Fcompletions&limit=200',
    chatUrl: 'https://openrouter.ai/api/v1/chat/completions',
    family: 'openai',
  },
  groq: {
    name: 'Groq',
    modelsUrl: 'https://api.groq.com/openai/v1/models',
    chatUrl: 'https://api.groq.com/openai/v1/chat/completions',
    family: 'openai',
  },
  gemini: {
    name: 'Google Gemini',
    modelsUrl: 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000',
    family: 'gemini',
  },
  cerebras: {
    name: 'Cerebras',
    modelsUrl: 'https://api.cerebras.ai/v1/models',
    chatUrl: 'https://api.cerebras.ai/v1/chat/completions',
    family: 'openai',
  },
  puter: {
    // Puter: مسار drivers/call الحقيقي (تحقق حي 2026-12-08):
    //   POST https://api.puter.com/drivers/call
    //   Authorization: Bearer <auth_token_v2>
    //   { interface: 'puter-chat-completion', method: 'complete', version: 'v1',
    //     args: { model, messages } }
    // الرد: { success, result: { message: { content } } }
    // list-models غير موجود على هذا الدرايفر — قائمة النماذج ثابتة معروفة أدناه.
    name: 'Puter',
    modelsUrl: 'https://api.puter.com/drivers/call',
    chatUrl: 'https://api.puter.com/drivers/call',
    family: 'puter',
  },
  sambanova: {
    name: 'SambaNova',
    modelsUrl: 'https://api.sambanova.ai/v1/models',
    chatUrl: 'https://api.sambanova.ai/v1/chat/completions',
    family: 'openai',
  },
  openai: {
    name: 'OpenAI',
    modelsUrl: 'https://api.openai.com/v1/models',
    chatUrl: 'https://api.openai.com/v1/chat/completions',
    family: 'openai',
  },
}

const MAX_KEY_LENGTH = 4096
const MAX_RESPONSE_LENGTH = 1_000_000

// Output cap for user-key providers, configurable via
// PROVIDER_MAX_OUTPUT_TOKENS (default 4096, clamped 1024..32768). The old
// 32768 default made SambaNova-class endpoints (small per-model output caps)
// reject EVERY request with a generic 400 (verified live). Generated-app
// builds that truly need huge outputs should set the env explicitly.
export function maxOutputTokens() {
  const configured = Number.parseInt(process.env.PROVIDER_MAX_OUTPUT_TOKENS || '4096', 10)
  return Math.max(1024, Math.min(Number.isFinite(configured) ? configured : 4096, 32768))
}

export class ProviderError extends Error {
  constructor(message, code, status = 400) {
    super(message)
    this.name = 'ProviderError'
    this.code = code
    this.status = status
  }
}

function credentials(providerId, apiKey) {
  const provider = PROVIDERS[providerId]
  let key = typeof apiKey === 'string' ? apiKey.trim() : ''
  if (!provider) throw new ProviderError('المزوّد المحدد غير مدعوم.', 'PROVIDER_NOT_ALLOWED', 400)
  // Server-side Gemini key (GEMINI_API_KEY env) is an alternative to a
  // per-request user key: the secret never reaches the browser.
  if (!key && providerId === 'gemini') {
    key = String(process.env.GEMINI_API_KEY || '').trim()
  }
  if (!key && provider.keyless) key = 'anonymous'
  if (!key || key.length > MAX_KEY_LENGTH) throw new ProviderError('أدخل مفتاحاً صالحاً للمزوّد.', 'KEY_REQUIRED', 400)
  return { provider, key }
}

async function requestJson(url, init, provider, timeoutMs = 20_000) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(url, { ...init, signal: controller.signal, cache: 'no-store' })
    const raw = await response.text()
    if (raw.length > MAX_RESPONSE_LENGTH) throw new ProviderError('رد المزوّد أكبر من الحد المسموح.', 'PROVIDER_RESPONSE_TOO_LARGE', 502)
    let data = {}
    try { data = raw ? JSON.parse(raw) : {} } catch {
      throw new ProviderError('أعاد المزوّد استجابة غير صالحة.', 'PROVIDER_BAD_RESPONSE', 502)
    }
    if (!response.ok || data?.error) {
      const detail = providerDetailFrom(data)
      const status = response.status === 401 || response.status === 403 ? 401
        : response.status === 429 ? 429
          : response.status >= 500 ? 502 : 400
      const base = status === 401 ? 'رفض المزوّد المفتاح أو الصلاحيات.'
        : status === 429 ? 'فرض المزوّد حداً مؤقتاً للطلبات.'
          : 'رفض المزوّد الطلب؛ تحقق من المفتاح والنموذج.'
      throw new ProviderError(detail ? `${base} (${detail})` : base, 'PROVIDER_REJECTED', status)
    }
    return data
  } catch (error) {
    if (error instanceof ProviderError) throw error
    if (error?.name === 'AbortError') throw new ProviderError('انتهت مهلة الاتصال بالمزوّد.', 'PROVIDER_TIMEOUT', 504)
    throw new ProviderError('تعذّر الاتصال بالمزوّد من الخادم.', 'PROVIDER_UNREACHABLE', 502)
  } finally {
    clearTimeout(timer)
  }
}

/** نماذج Puter المتاحة عبر درايفر المحادثة (لا يوجد list-models على الدرايفر). */
const PUTER_MODELS = [
  { id: 'gpt-4o-mini', name: 'GPT-4o Mini (Puter)' },
  { id: 'gpt-4o', name: 'GPT-4o (Puter)' },
  { id: 'claude-3-5-sonnet-20241022', name: 'Claude 3.5 Sonnet (Puter)' },
  { id: 'gemini-2.0-flash', name: 'Gemini 2.0 Flash (Puter)' },
]

export async function listUserKeyModels({ provider: providerId, apiKey, origin = '' }) {
  const { provider, key } = credentials(providerId, apiKey)
  if (provider.family === 'puter') {
    // تحقق صامت بالتوكن عبر أصغر محادثة ممكنة ثم أعد القائمة الثابتة
    await requestJson(provider.chatUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}`, Accept: 'application/json' },
      body: JSON.stringify({ interface: 'puter-chat-completion', method: 'complete', version: 'v1', args: { model: 'gpt-4o-mini', messages: [{ role: 'user', content: 'hi' }] } }),
    }, provider.name, 30_000)
    return PUTER_MODELS
  }
  const headers = provider.family === 'gemini'
    ? { 'x-goog-api-key': key, Accept: 'application/json' }
    : provider.keyless
      ? { Accept: 'application/json' }
      : { Authorization: `Bearer ${key}`, Accept: 'application/json' }
  if (providerId === 'openrouter' && origin) {
    headers['HTTP-Referer'] = origin
    headers['X-Title'] = 'AI Operating System'
  }
  const data = await requestJson(provider.modelsUrl, { headers }, provider.name)
  if (provider.family === 'gemini') {
    return (data?.models || [])
      .filter((model) => (model.supportedGenerationMethods || []).includes('generateContent'))
      .map((model) => ({ id: String(model.name || '').replace(/^models\//, ''), name: model.displayName || model.name || '' }))
      .filter((model) => model.id)
      .slice(0, 200)
  }
  const raw = Array.isArray(data?.data) ? data.data : []
  return raw
    .filter((model) => {
      if (!model?.id) return false
      if (providerId === 'groq' && /(whisper|speech|audio|tts|transcri|embed|orpheus|guard|safeguard)/i.test(model.id)) return false
      const modalities = model?.architecture?.output_modalities
      return !Array.isArray(modalities) || modalities.includes('text')
    })
    .map((model) => ({ id: String(model.id), name: String(model.name || model.id), pricing: model.pricing || null }))
    .slice(0, 200)
}

function cleanMessages(system, input) {
  if (!Array.isArray(input) || input.length < 1 || input.length > 24) {
    throw new ProviderError('أرسل من رسالة واحدة إلى 24 رسالة.', 'BAD_MESSAGES', 400)
  }
  const messages = []
  let totalChars = 0
  if (system != null && system !== '') {
    if (typeof system !== 'string') throw new ProviderError('تعليمات النظام يجب أن تكون نصًا.', 'BAD_MESSAGES', 400)
    // حد أعلى سخي للمنشئ (تعليمات + سياق ملفات) مع قصّ آمن بدل الرفض القاسي
    const cappedSystem = system.length > 32_000 ? `${system.slice(0, 31_500)}\n[تم اقتطاع بقية تعليمات النظام لحد الحجم]`.slice(0, 32_000) : system
    messages.push({ role: 'system', content: cappedSystem })
    totalChars += cappedSystem.length
  }
  for (const item of input) {
    if (!item || !['user', 'assistant'].includes(item.role) || typeof item.content !== 'string') {
      throw new ProviderError('صيغة الرسائل غير مدعومة؛ يُقبل نص عادي فقط.', 'BAD_MESSAGES', 400)
    }
    const content = item.content.trim()
    totalChars += content.length
    if (!content || content.length > 24_000 || totalChars > 64_000) throw new ProviderError('تجاوزت المحادثة حدّ الحجم المسموح.', 'MESSAGE_LIMIT', 400)
    messages.push({ role: item.role, content })
  }
  if (!messages.some((message) => message.role === 'user')) throw new ProviderError('تتطلب المحادثة رسالة مستخدم واحدة على الأقل.', 'BAD_MESSAGES', 400)
  return messages
}

const PROVIDER_DETAIL_MAX = 220

/** سبب رفض المزود الحقيقي (مقصوص آمنًا) — لرسائل خطأ قابلة للتشخيص بدل الغموض. */
function providerDetailFrom(data) {
  const candidates = [
    data?.error?.message,
    data?.error?.code,
    data?.message,
    typeof data?.error === 'string' ? data.error : '',
    data?.detail,
  ]
  for (const c of candidates) {
    const s = String(c || '').trim()
    if (s && s.length >= 8) return s.replace(/[\s_]+/g, ' ').slice(0, PROVIDER_DETAIL_MAX)
  }
  return ''
}

async function providerErrorFromResponse(response) {
  const raw = await response.text().catch(() => '')
  if (raw.length > MAX_RESPONSE_LENGTH) return new ProviderError('رد المزوّد أكبر من الحد المسموح.', 'PROVIDER_RESPONSE_TOO_LARGE', 502)
  let detail = ''
  try { detail = providerDetailFrom(raw ? JSON.parse(raw) : {}) } catch { detail = '' }
  const status = response.status === 401 || response.status === 403 ? 401
    : response.status === 429 ? 429
      : response.status >= 500 ? 502 : 400
  const base = status === 401 ? 'رفض المزوّد المفتاح أو الصلاحيات.'
    : status === 429 ? 'فرض المزوّد حداً مؤقتاً للطلبات.'
      : 'رفض المزوّد الطلب؛ تحقق من المفتاح والنموذج.'
  return new ProviderError(detail ? `${base} (${detail})` : base, 'PROVIDER_REJECTED', status)
}

async function* readSseTexts(body, extract) {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.length
    if (total > MAX_RESPONSE_LENGTH * 5) throw new ProviderError('رد المزوّد أكبر من الحد المسموح.', 'PROVIDER_RESPONSE_TOO_LARGE', 502)
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() || ''
    for (const rawLine of lines) {
      const line = rawLine.trim()
      if (!line.startsWith('data:')) continue
      const data = line.slice(5).trim()
      if (data === '[DONE]') return
      let parsed
      try { parsed = JSON.parse(data) } catch { continue }
      const text = extract(parsed)
      if (text) yield text
    }
  }
}

/**
 * Streaming variant of completeWithUserKey: yields text deltas as the
 * provider emits them (OpenAI-compatible SSE or Gemini alt=sse).
 */
/**
 * استخراج مصادر Grounding من رد Gemini: chunks مع روابطها، واستعلامات البحث
 * التي كتبها النموذج بنفسه (webSearchQueries). تُرجع [] عند غياب التأريض.
 */
export function extractGroundingSources(data) {
  const meta = data?.candidates?.[0]?.groundingMetadata
  if (!meta) return { sources: [], queries: [] }
  const chunks = Array.isArray(meta.groundingChunks) ? meta.groundingChunks : []
  const sources = chunks
    .map((c) => {
      const web = c?.web
      if (!web?.uri) return null
      let host = ''
      try { host = new URL(web.uri).hostname } catch { host = '' }
      return { title: String(web.title || web.uri), url: String(web.uri), host }
    })
    .filter(Boolean)
  const queries = Array.isArray(meta.webSearchQueries) ? meta.webSearchQueries.map(String) : []
  return { sources, queries }
}

/** نموذج يدعم Grounding؟ Gemini 1.5+/2.x+ تدعم google_search؛ الأسماء القديمة قد ترفضه. */
export function geminiSupportsGrounding(model) {
  const m = String(model || '').toLowerCase()
  return /gemini-(1\.5|2\.|2\.5|3\.)/.test(m) || /gemini.*flash|gemini.*pro/.test(m)
}

export async function* streamWithUserKey({ provider: providerId, apiKey, model, system, messages, origin = '', grounding = false }) {
  const { provider, key } = credentials(providerId, apiKey)
  if (typeof model !== 'string' || !model.trim() || model.length > 250) throw new ProviderError('اختر نموذجاً صالحاً.', 'MODEL_REQUIRED', 400)
  const clean = cleanMessages(system, messages)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 10 * 60 * 1000)
  try {
    if (provider.family === 'gemini') {
      const contents = clean
        .filter((message) => message.role !== 'system')
        .map((message) => ({ role: message.role === 'assistant' ? 'model' : 'user', parts: [{ text: message.content }] }))
      const systemText = clean.find((message) => message.role === 'system')?.content
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key, Accept: 'text/event-stream' },
          body: JSON.stringify({
            ...(systemText ? { systemInstruction: { parts: [{ text: systemText }] } } : {}),
            contents,
            ...(grounding && geminiSupportsGrounding(model) ? { tools: [{ google_search: {} }] } : {}),
            generationConfig: { maxOutputTokens: maxOutputTokens() },
          }),
          signal: controller.signal,
          cache: 'no-store',
        },
      )
      if (!response.ok || !response.body) throw await providerErrorFromResponse(response)
      // البث: النص فقط عبر SSE؛ المصادر تصل مع آخر قطعة (groundingMetadata) وتُمرَّر كحدث خاص
      let lastMeta = null
      for await (const text of readSseTexts(response.body, (data) => {
        if (data?.candidates?.[0]?.groundingMetadata) lastMeta = data.candidates[0].groundingMetadata
        return (data?.candidates?.[0]?.content?.parts || []).map((part) => part?.text || '').join('')
      })) {
        yield text
      }
      if (lastMeta) {
        const { sources, queries } = extractGroundingSources({ candidates: [{ groundingMetadata: lastMeta }] })
        if (sources.length || queries.length) yield { __grounding: { sources, queries } }
      }
      return
    }

    if (provider.family === 'puter') {
      // الدرايفر لا يبث SSE — نطلب الرد الكامل ونمرّره كقطعة واحدة
      const pdata = await requestJson(provider.chatUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}`, Accept: 'application/json' },
        body: JSON.stringify({
          interface: 'puter-chat-completion',
          method: 'complete',
          version: 'v1',
          args: { model: model || 'gpt-4o-mini', messages: clean },
        }),
      }, provider.name, 90_000)
      const ptext = extractPuterText(pdata)
      if (!ptext.trim()) throw new ProviderError('لم يُرجع Puter إجابة نصية.', 'EMPTY_REPLY', 502)
      yield ptext
      return
    }

    const headers = { ...(provider.keyless ? {} : { Authorization: `Bearer ${key}` }), 'Content-Type': 'application/json', Accept: 'text/event-stream' }
    if (providerId === 'openrouter' && origin) {
      headers['HTTP-Referer'] = origin
      headers['X-Title'] = 'AI Operating System'
    }
    const response = await fetch(provider.chatUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({ model, messages: clean, stream: true, max_tokens: maxOutputTokens() }),
      signal: controller.signal,
      cache: 'no-store',
    })
    if (!response.ok || !response.body) throw await providerErrorFromResponse(response)
    yield* readSseTexts(response.body, (data) => {
      const content = data?.choices?.[0]?.delta?.content ?? data?.choices?.[0]?.message?.content
      if (typeof content === 'string') return content
      if (Array.isArray(content)) return content.map((part) => part?.text || '').join('')
      return extractOpenAIText(data)
    })
  } catch (error) {
    if (error instanceof ProviderError) throw error
    if (error?.name === 'AbortError') throw new ProviderError('انتهت مهلة الاتصال بالمزوّد.', 'PROVIDER_TIMEOUT', 504)
    throw new ProviderError('تعذّر الاتصال بالمزوّد من الخادم.', 'PROVIDER_UNREACHABLE', 502)
  } finally {
    clearTimeout(timer)
  }
}

function extractOpenAIText(data) {
  const content = data?.choices?.[0]?.message?.content
  if (typeof content === 'string') return content
  if (Array.isArray(content)) return content.map((part) => part?.text || '').join('')
  return ''
}

/** نص رد Puter: { success, result: { message: { content } } } (تحقق حي). */
function extractPuterText(data) {
  const content =
    data?.result?.message?.content ??
    data?.choices?.[0]?.message?.content ??
    data?.message?.content
  if (typeof content === 'string') return content
  if (Array.isArray(content)) return content.map((part) => part?.text || '').join('')
  return ''
}

export async function completeWithUserKey({ provider: providerId, apiKey, model, system, messages, origin = '', grounding = false }) {
  const { provider, key } = credentials(providerId, apiKey)
  if (typeof model !== 'string' || !model.trim() || model.length > 250) throw new ProviderError('اختر نموذجاً صالحاً.', 'MODEL_REQUIRED', 400)
  const clean = cleanMessages(system, messages)
  let data
  if (provider.family === 'gemini') {
    const contents = clean
      .filter((message) => message.role !== 'system')
      .map((message) => ({ role: message.role === 'assistant' ? 'model' : 'user', parts: [{ text: message.content }] }))
    const systemText = clean.find((message) => message.role === 'system')?.content
    data = await requestJson(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key, Accept: 'application/json' },
        body: JSON.stringify({
          ...(systemText ? { systemInstruction: { parts: [{ text: systemText }] } } : {}),
          contents,
          ...(grounding && geminiSupportsGrounding(model) ? { tools: [{ google_search: {} }] } : {}),
          generationConfig: { maxOutputTokens: maxOutputTokens() },
        }),
      },
      provider.name,
      90_000,
    )
    const text = (data?.candidates?.[0]?.content?.parts || []).map((part) => part?.text || '').join('')
    if (!text.trim()) throw new ProviderError('لم يُرجع المزوّد إجابة نصية.', 'EMPTY_REPLY', 502)
    const { sources, queries } = extractGroundingSources(data)
    return { text, sources, queries }
  }

  if (provider.family === 'puter') {
    const pdata = await requestJson(provider.chatUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}`, Accept: 'application/json' },
      body: JSON.stringify({
        interface: 'puter-chat-completion',
        method: 'complete',
        version: 'v1',
        args: { model: model || 'gpt-4o-mini', messages: clean },
      }),
    }, provider.name, 90_000)
    const ptext = extractPuterText(pdata)
    if (!ptext.trim()) throw new ProviderError('لم يُرجع Puter إجابة نصية.', 'EMPTY_REPLY', 502)
    return { text: ptext }
  }

  const headers = { ...(provider.keyless ? {} : { Authorization: `Bearer ${key}` }), 'Content-Type': 'application/json', Accept: 'application/json' }
  if (providerId === 'openrouter' && origin) {
    headers['HTTP-Referer'] = origin
    headers['X-Title'] = 'AI Operating System'
  }
  data = await requestJson(provider.chatUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify({ model, messages: clean, stream: false, max_tokens: maxOutputTokens() }),
  }, provider.name, 90_000)
  const text = extractOpenAIText(data)
  if (!text.trim()) throw new ProviderError('لم يُرجع المزوّد إجابة نصية.', 'EMPTY_REPLY', 502)
  return { text }
}
