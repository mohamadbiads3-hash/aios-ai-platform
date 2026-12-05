/**
 * Outbound HTTP — call real third-party REST APIs directly from the browser.
 *
 * This client was rewritten for the standalone deployment: the previous
 * version proxied every request through the former hosting platform
 * (`/api/app/<project>/http/fetch`), which does not exist here, so web
 * lookups (Wikipedia / Open-Meteo in `weblive.js`) could never succeed.
 *
 * Direct browser fetch is used instead. Callers must only target public
 * APIs that allow CORS (Wikipedia and Open-Meteo both do). No platform
 * secrets are involved, and nothing is sent to any app server.
 *
 * Limits: 2MB response max, 30s client timeout (override with `timeoutMs`).
 */

const MAX_RESPONSE_BYTES = 2 * 1024 * 1024
const DEFAULT_TIMEOUT_MS = 30_000

function codedError(message, code) {
  const err = new Error(message)
  err.code = code
  return err
}

export const http = {
  /**
   * Make an outbound HTTP request directly.
   *
   * @param {string} url - Full https URL.
   * @param {object} [options]
   * @param {string} [options.method] - GET (default), POST, PUT, PATCH, DELETE, HEAD
   * @param {object} [options.headers] - Request headers.
   * @param {string|FormData} [options.body] - Raw request body.
   * @param {AbortSignal} [options.signal] - Caller cancellation signal.
   * @param {number} [options.timeoutMs] - Client timeout (default 30s).
   * @returns {Promise<{ status: number, contentType: string, body: string }>}
   *   Resolves for ANY upstream status — check `status` yourself.
   *   Throws with `.code`: 'TIMEOUT' | 'NETWORK' | 'RESPONSE_TOO_LARGE'.
   */
  async fetch(url, { method = 'GET', headers, body, signal, timeoutMs } = {}) {
    if (!url) throw new Error('http.fetch: "url" is required')
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs || DEFAULT_TIMEOUT_MS)
    const onAbort = () => controller.abort()
    if (signal) {
      if (signal.aborted) controller.abort()
      else signal.addEventListener('abort', onAbort, { once: true })
    }
    try {
      const res = await fetch(url, { method, headers, body, signal: controller.signal })
      const declared = Number(res.headers.get('content-length') || 0)
      if (declared > MAX_RESPONSE_BYTES) {
        throw codedError('تجاوز رد الخادم الخارجي الحد المسموح (2MB).', 'RESPONSE_TOO_LARGE')
      }
      const text = await res.text()
      if (text.length > MAX_RESPONSE_BYTES) {
        throw codedError('تجاوز رد الخادم الخارجي الحد المسموح (2MB).', 'RESPONSE_TOO_LARGE')
      }
      return { status: res.status, contentType: res.headers.get('content-type') || '', body: text }
    } catch (err) {
      if (err?.code === 'RESPONSE_TOO_LARGE') throw err
      if (err?.name === 'AbortError') {
        if (signal?.aborted) throw err
        throw codedError('انتهت مهلة الاتصال بالخدمة الخارجية.', 'TIMEOUT')
      }
      const wrapped = codedError(err?.message || 'تعذّر الاتصال بالخدمة الخارجية.', 'NETWORK')
      wrapped.cause = err
      throw wrapped
    } finally {
      clearTimeout(timer)
      if (signal) signal.removeEventListener('abort', onAbort)
    }
  },

  /**
   * GET a JSON endpoint and return the parsed object.
   * Throws when the upstream status is not 2xx (error has `.status`).
   */
  async getJSON(url, options = {}) {
    const res = await this.fetch(url, { ...options, method: options.method || 'GET' })
    return parseJsonResult(res)
  },
}

/**
 * Parse one SSE line (`data: ...`) from our streaming LLM endpoints.
 * Returns { done: true } for [DONE], { done: false, value } for JSON
 * payloads, and null for comments/blank/other lines.
 */
export function sseDataPayload(line) {
  const text = String(line || '').trim()
  if (!text.startsWith('data:')) return null
  const data = text.slice(5).trim()
  if (data === '[DONE]') return { done: true }
  try {
    return { done: false, value: JSON.parse(data) }
  } catch {
    return null
  }
}

function parseJsonResult(res) {
  if (res.status < 200 || res.status >= 300) {
    const err = new Error(`Upstream returned ${res.status}`)
    err.status = res.status
    err.body = res.body
    throw err
  }
  try {
    return JSON.parse(res.body)
  } catch {
    throw new Error('Upstream response is not valid JSON')
  }
}
