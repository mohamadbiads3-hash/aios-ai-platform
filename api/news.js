import { fetchNewsItems } from '../server/news.js'

export default async function newsApi(req, res) {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD')
    return res.status(405).json({ error: { code: 'METHOD_NOT_ALLOWED', message: 'طريقة غير مسموحة.' } })
  }
  try {
    const url = new URL(req.url || '/', 'http://aios.local')
    const q = url.searchParams.get('q') || ''
    const hl = url.searchParams.get('hl') || 'ar'
    if (q.trim().length < 2 || q.length > 220) {
      return res.status(400).json({ error: { code: 'BAD_QUERY', message: 'استعلام البحث قصير جدًا أو طويل جدًا.' }, items: [] })
    }
    const items = await fetchNewsItems(q, hl)
    res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=300')
    return res.status(200).json({ items })
  } catch {
    return res.status(502).json({ error: { code: 'NEWS_UPSTREAM_ERROR', message: 'تعذّر جلب الأخبار حاليًا.' }, items: [] })
  }
}
