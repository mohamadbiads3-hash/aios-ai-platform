import { fetchRssFeed, isPublicFeedUrl } from '../server/news.js'

export default async function rssApi(req, res) {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD')
    return res.status(405).json({ error: { code: 'METHOD_NOT_ALLOWED', message: 'طريقة غير مسموحة.' } })
  }
  try {
    const url = new URL(req.url || '/', 'http://aios.local')
    const feed = url.searchParams.get('url') || ''
    if (!isPublicFeedUrl(feed)) {
      return res.status(400).json({ error: { code: 'BAD_FEED_URL', message: 'رابط الخلاصة يجب أن يكون https عامًا.' }, items: [] })
    }
    const items = await fetchRssFeed(feed)
    res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=300')
    return res.status(200).json({ items })
  } catch {
    return res.status(502).json({ error: { code: 'RSS_UPSTREAM_ERROR', message: 'تعذّر جلب الخلاصة حاليًا.' }, items: [] })
  }
}
