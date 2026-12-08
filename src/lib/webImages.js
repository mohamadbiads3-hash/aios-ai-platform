/**
 * صور توضيحية حقيقية من الويب — تُستخرج عند سؤال المستخدم عن شيء مرئي
 * (ما هو لون التفاح؟ ما هو القرآن الكريم؟) فيُثرى الجواب بصور فعلية
 * من Wikimedia Commons ثم Openverse، لا بصور مولّدة.
 */

function withTimeout(ms) {
  const ctl = new AbortController()
  const t = setTimeout(() => ctl.abort(), ms)
  return { signal: ctl.signal, done: () => clearTimeout(t) }
}

/** استخراج موضوع الصورة من نص السؤال. */
export function extractImageTopic(text) {
  let t = String(text || '').trim().replace(/[؟?]\s*$/, '').trim()
  const prefixes = [
    /^ما هو لون\s+/i, /^ما هو شكل\s+/i, /^ما لون\s+/i, /^ما شكل\s+/i,
    /^(ما هو|ما هي|من هو|من هي|ما|من)\s+/i,
    /^(أين تقع|أين يوجد|أين توجد)\s+/i,
    /^(كيف يبدو|كيف تبدو|كيف هو|كيف هي)\s+/i,
    /^(اشرح(?: لي)?|علمني(?: عن| حول)?|حدثني عن|تكلم عن|تحدث عن|عرف بـ|عرّف بـ|عرف|اوصف|وصف)\s+/i,
    /^(describe|tell me about|what is|who is|show me|ارني|أرني)\s+/i,
  ]
  let changed = true
  let guard = 0
  while (changed && guard++ < 4) {
    changed = false
    for (const re of prefixes) {
      if (re.test(t)) { t = t.replace(re, '').trim(); changed = true }
    }
  }
  t = t.replace(/\s+(شكله|لونه|حقائق|تفاصيل|بالتفصيل)$/i, '').trim()
  const words = t.split(/\s+/).filter(Boolean)
  return words.slice(0, 6).join(' ')
}

/** هل يستحق هذا السؤال إثراءً بصور؟ */
export function shouldShowImages(text) {
  const t = String(text || '').trim()
  if (t.length < 6 || t.length > 220) return false
  if (/(احسب|ما ناتج|حل المعادلة|اكتب كود|شغّل الكود|ترجم إلى|لخص النص التالي)/i.test(t)) return false
  if (extractImageTopic(t).length < 2) return false
  return /^(ما|من|أين|كيف|لماذا|علمني|اشرح|حدثني|عرف|ارني|أرني|show|describe|tell|what|who|where)/i.test(t) || /[؟?]\s*$/.test(t)
}

async function wikimediaImages(topic, count, fetchImpl) {
  const query = new URLSearchParams({
    action: 'query', generator: 'search', gsrsearch: `${topic} filetype:bitmap`,
    gsrnamespace: '6', gsrlimit: '12', prop: 'imageinfo', iiprop: 'url|size|mime',
    iiurlwidth: '800', format: 'json', origin: '*',
  })
  const { signal, done } = withTimeout(7000)
  try {
    const r = await fetchImpl(`https://commons.wikimedia.org/w/api.php?${query}`, { signal })
    if (!r.ok) return []
    const data = await r.json()
    const pages = Object.values(data?.query?.pages || {})
    const out = []
    for (const page of pages) {
      const info = page.imageinfo?.[0]
      const src = info?.thumburl || info?.url
      if (!src) continue
      if (!/^image\/(jpeg|png|webp)$/i.test(info.mime || '')) continue
      if ((info.width || 0) < 300) continue
      out.push({ url: src, title: String(page.title || topic).replace(/^File:/i, '').replace(/\.[a-z0-9]+$/i, '').replace(/_/g, ' ') })
      if (out.length >= count) break
    }
    return out
  } catch {
    return []
  } finally { done() }
}

async function openverseImages(topic, count, fetchImpl) {
  const { signal, done } = withTimeout(7000)
  try {
    const r = await fetchImpl(`https://api.openverse.org/v1/images/?q=${encodeURIComponent(topic)}&license_type=all&page_size=12`, { signal, headers: { Accept: 'application/json' } })
    if (!r.ok) return []
    const data = await r.json()
    return (data.results || [])
      .filter((x) => x.url && /\.(jpe?g|png|webp)(\?.*)?$/i.test(x.url))
      .slice(0, count)
      .map((x) => ({ url: x.url, title: String(x.title || topic).slice(0, 80) }))
  } catch {
    return []
  } finally { done() }
}

const EN_MAP = {
  'تفاح': 'apple', 'قرآن': 'Quran', 'سيارة': 'car', 'قطة': 'cat', 'كلب': 'dog',
  'حصان': 'horse', 'أسد': 'lion', 'نسر': 'eagle', 'بحر': 'sea', 'جبل': 'mountain',
  'مدينة': 'city', 'شجرة': 'tree', 'زهرة': 'flower', 'قمر': 'moon', 'شمس': 'sun',
  'أرض': 'earth', 'فضاء': 'space', 'روبوت': 'robot', 'حاسوب': 'computer', 'هاتف': 'smartphone',
  'كتاب': 'book', 'مدرسة': 'school', 'طائرة': 'airplane', 'سفينة': 'ship', 'قطار': 'train',
  'برج': 'tower', 'قلعة': 'castle', 'جسر': 'bridge', 'نهر': 'river', 'غابة': 'forest',
  'صحراء': 'desert', 'بركان': 'volcano', 'ثلج': 'snow', 'مطر': 'rain',
}

/** صور حقيقية من الويب عن الموضوع: Wikimedia أولًا (بعربيته ثم بمرادفه الإنجليزي) ثم Openverse. */
export async function fetchTopicImages(topic, count = 3, { fetchImpl } = {}) {
  const f = fetchImpl || ((...args) => fetch(...args))
  const clean = String(topic || '').trim()
  if (!clean) return []
  const enMatch = Object.entries(EN_MAP).find(([ar]) => clean.includes(ar))?.[1]
  const queries = enMatch ? [enMatch, clean] : [clean]
  const merged = []
  for (const q of queries) {
    // eslint-disable-next-line no-await-in-loop
    const wiki = await wikimediaImages(q, count, f)
    for (const im of wiki) {
      if (!merged.some((x) => x.url === im.url)) merged.push(im)
      if (merged.length >= count) break
    }
    if (merged.length >= count) break
  }
  if (merged.length >= Math.min(count, 2)) return merged.slice(0, count)
  const extra = await openverseImages(clean, count, f)
  for (const im of extra) {
    if (!merged.some((x) => x.url === im.url)) merged.push(im)
    if (merged.length >= count) break
  }
  return merged.slice(0, count)
}
