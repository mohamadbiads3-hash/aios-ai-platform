/**
 * أخبار حديثة عبر Google News RSS من الخادم (المتصفح محجوب CORS عن هذا النطاق).
 * يعيد عناوين حقيقية حديثة مع روابطها وتاريخ نشرها — بلا مفاتيح.
 */

function decodeXml(text) {
  return String(text || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .trim()
}

function tag(block, name) {
  const m = new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, 'i').exec(block)
  // فك CDATA أولاً ثم تجريد أي وسوم متبقية (التجريد أولاً يلتهم محتوى CDATA)
  return m ? decodeXml(m[1]).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : ''
}

export function parseNewsRss(xml, limit = 8) {
  const items = []
  const blocks = String(xml || '').match(/<(item|entry)>[\s\S]*?<\/\1>/gi) || []
  for (const block of blocks.slice(0, limit * 2)) {
    const title = tag(block, 'title')
    let link = tag(block, 'link')
    if (!link) {
      const href = /<link[^>]*\bhref=["']([^"']+)["']/i.exec(block)
      if (href) link = decodeXml(href[1])
    }
    if (!title || !link || title.includes('أخبار Google') || title.includes('Google News')) continue
    const sourceMatch = /<source[^>]*>([\s\S]*?)<\/source>/i.exec(block)
    items.push({
      title: title.replace(/\s+/g, ' ').slice(0, 220),
      link,
      pubDate: tag(block, 'pubDate') || tag(block, 'published') || tag(block, 'updated'),
      source: sourceMatch ? decodeXml(sourceMatch[1]).replace(/<[^>]+>/g, ' ').trim() : 'Google News',
    })
    if (items.length >= limit) break
  }
  return items
}

/** حماية SSRF أساسية لعناوين الخلاصات العامة: https فقط، بلا مضيفين محليين/خاصين. */
export function isPublicFeedUrl(raw) {
  let u
  try { u = new URL(String(raw || '')) } catch { return false }
  if (u.protocol !== 'https:') return false
  const h = u.hostname.toLowerCase()
  if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return false
  if (/^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|0\.)/.test(h)) return false
  if (h === '::1' || h.startsWith('[')) return false
  return true
}

/** جلب خلاصة RSS/Atom عامة من الخادم (كثير منها يمنع CORS عن المتصفح). */
export async function fetchRssFeed(rawUrl, limit = 12) {
  if (!isPublicFeedUrl(rawUrl)) throw new Error('Feed URL must be a public https URL')
  const res = await fetch(String(rawUrl), {
    headers: { 'User-Agent': 'AIOS-RSS-Reader/1.0 (feed reader)', Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml' },
    signal: AbortSignal.timeout(15000),
    redirect: 'follow',
  })
  if (!res.ok) throw new Error(`Feed upstream ${res.status}`)
  const declared = Number(res.headers.get('content-length') || 0)
  if (declared > 2 * 1024 * 1024) throw new Error('Feed too large')
  const xml = (await res.text()).slice(0, 2 * 1024 * 1024)
  return parseNewsRss(xml, limit)
}

export async function fetchNewsItems(query, hl = 'ar') {
  const q = String(query || '').trim()
  if (q.length < 2 || q.length > 220) return []
  const lang = hl === 'en' ? 'en' : 'ar'
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=${lang}&gl=EG&ceid=EG:${lang}`
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0 Safari/537.36', Accept: 'application/rss+xml, application/xml, text/xml' },
    signal: AbortSignal.timeout(15000),
  })
  if (!res.ok) throw new Error(`News upstream ${res.status}`)
  const xml = await res.text()
  return parseNewsRss(xml, 20)
}
