/**
 * أخبار حديثة عبر Google News RSS من الخادم (المتصفح محجوب CORS عن هذا النطاق).
 * يعيد عناوين حقيقية حديثة مع روابطها وتاريخ نشرها — بلا مفاتيح.
 */

function decodeXml(text) {
  return String(text || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .trim()
}

function tag(block, name) {
  const m = new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, 'i').exec(block)
  // فك CDATA أولاً ثم تجريد أي وسوم متبقية (التجريد أولاً يلتهم محتوى CDATA)
  return m ? decodeXml(m[1]).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : ''
}

export function parseNewsRss(xml, limit = 8) {
  const items = []
  const blocks = String(xml || '').match(/<item>[\s\S]*?<\/item>/gi) || []
  for (const block of blocks.slice(0, limit * 2)) {
    const title = tag(block, 'title')
    const link = tag(block, 'link')
    if (!title || !link || title.includes('أخبار Google') || title.includes('Google News')) continue
    const sourceMatch = /<source[^>]*>([\s\S]*?)<\/source>/i.exec(block)
    items.push({
      title: title.replace(/\s+/g, ' ').slice(0, 220),
      link,
      pubDate: tag(block, 'pubDate'),
      source: sourceMatch ? decodeXml(sourceMatch[1]).replace(/<[^>]+>/g, ' ').trim() : 'Google News',
    })
    if (items.length >= limit) break
  }
  return items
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
  return parseNewsRss(xml)
}
