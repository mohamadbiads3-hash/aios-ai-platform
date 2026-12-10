import { isPublicFeedUrl } from '../server/news.js'

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36'

/** هل تسمح توجيهات CSP frame-ancestors بموقعنا تحديدًا؟ null = لا توجيه أصلًا. */
function frameAncestorsAllows(csp, ourOrigin) {
  if (!csp) return null
  const m = /frame-ancestors\s+([^;]+)/i.exec(csp)
  if (!m) return null
  const tokens = m[1].trim().split(/\s+/).map((t) => t.trim().toLowerCase()).filter(Boolean)
  if (tokens.includes('*')) return true
  return tokens.some((t) => {
    if (t === ourOrigin) return true
    try { return new URL(t).origin === ourOrigin } catch { return false }
  })
}

/**
 * فحص قابلية التضمين لأي رابط قبل فتحه في متصفح المنصة:
 * يعيد { frameable, captcha, reason, status, finalUrl }.
 * - frameable=true: لا X-Frame-Options مانع ولا CSP يمنع أصلنا → يُفتح بإطار.
 * - frameable=false + captcha=true: الموقع يعرض تحققًا آليًا من هذه الشبكة.
 * - frameable=false بأسباب أخرى: يُعرض وضع القارئ (نص الصفحة) بدل الإطار الفارغ.
 */
export default async function framecheckApi(req, res) {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD')
    return res.status(405).json({ error: { code: 'METHOD_NOT_ALLOWED', message: 'طريقة غير مسموحة.' } })
  }
  let url = ''
  try {
    const parsed = new URL(req.url || '/', 'http://aios.local')
    url = parsed.searchParams.get('url') || ''
    if (!isPublicFeedUrl(url)) {
      return res.status(400).json({ frameable: false, blocked: true, reason: 'bad-url', finalUrl: '' })
    }
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').trim()
    const ourOrigin = host ? `https://${host}` : ''
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), 12000)
    let upstream
    try {
      upstream = await fetch(url, {
        signal: ctl.signal,
        redirect: 'follow',
        headers: { 'User-Agent': UA, Accept: 'text/html,*/*', 'Accept-Language': 'ar,en;q=0.9' },
      })
    } finally {
      clearTimeout(timer)
    }
    const finalUrl = String(upstream.url || url)
    if (!isPublicFeedUrl(finalUrl)) {
      return res.status(200).json({ frameable: false, blocked: true, reason: 'private-redirect', status: upstream.status, finalUrl })
    }
    const ct = String(upstream.headers.get('content-type') || '')
    let sample = ''
    if (/text\/html|application\/xhtml/i.test(ct)) {
      try {
        const reader = upstream.body?.getReader?.()
        if (reader) {
          let total = 0
          const dec = new TextDecoder()
          while (total < 256 * 1024) {
            // eslint-disable-next-line no-await-in-loop
            const { done, value } = await reader.read()
            if (done) break
            total += value.length
            sample += dec.decode(value, { stream: true })
            if (total >= 256 * 1024) { try { await reader.cancel() } catch { /* ignore */ } break }
          }
        } else {
          sample = (await upstream.text()).slice(0, 256 * 1024)
        }
      } catch { /* العينة اختيارية */ }
    }
    const status = upstream.status
    const captcha = /\/sorry\//i.test(finalUrl) || /unusual traffic|recaptcha|are you a robot|اختر|أنا لست برنامج/i.test(sample.slice(0, 30000))
    if (captcha) {
      return res.status(200).json({ frameable: false, captcha: true, reason: 'captcha', status, finalUrl })
    }
    const fa = frameAncestorsAllows(String(upstream.headers.get('content-security-policy') || ''), ourOrigin)
    if (fa === false) {
      return res.status(200).json({ frameable: false, reason: 'csp-frame-ancestors', status, finalUrl })
    }
    const xfo = String(upstream.headers.get('x-frame-options') || '').trim()
    if (xfo) {
      const v = xfo.toUpperCase()
      if (v === 'DENY') return res.status(200).json({ frameable: false, reason: 'xfo-deny', status, finalUrl })
      if (v === 'SAMEORIGIN') return res.status(200).json({ frameable: false, reason: 'xfo-sameorigin', status, finalUrl })
      if (v.startsWith('ALLOW-FROM')) {
        const uri = v.slice('ALLOW-FROM'.length).trim()
        return res.status(200).json({ frameable: uri === ourOrigin.toUpperCase(), reason: 'xfo-allow-from', status, finalUrl })
      }
    }
    if (fa === true) {
      return res.status(200).json({ frameable: true, reason: 'csp-allowed', status, finalUrl })
    }
    return res.status(200).json({
      frameable: status < 400,
      reason: status < 400 ? 'ok' : `http-${status}`,
      status,
      finalUrl,
    })
  } catch {
    // فشل الوصول من الخادم ليس «قابل للتضمين»: نرجع 200 بجواب صريح ليذهب العميل للقارئ
    return res.status(200).json({ frameable: false, reason: 'upstream-error', finalUrl: String(url || '') })
  }
}
