import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import Icon from '../components/Icon'
import { http } from '../lib/http'
import {
  weatherLookup, timeLookup, currencyLookup, wikiLookup, fetchUrlText,
  wantsTimeInfo, wantsCurrencyInfo, wantsNewsInfo, keywordTokens, normAr,
} from '../weblive'
import {
  deepWebSearch, ddgLiteDirect, searxngDirect, wikiExternalLinksLookup,
  conceptCoverageScore, distinctiveConceptKeys,
} from '../lib/searchEngine'
import { useApp } from '../hooks/useAppState'
import { ollamaChat, keyedCloudChat, cloudChat } from '../engine'
import { agentBrowseSearch, googleCseDomSearch, readCseAnchors } from '../lib/agentBrowse'

const HISTORY_KEY = 'aios_websearch_history'
const SUGGESTIONS = [
  'أخبار اليوم',
  'طقس باقة الغربية',
  'سعر الذهب اليوم في مصر',
  'عدد سكان نابلس',
  'أحدث إصدار ويندوز وتاريخ إصداره',
  'من فاز بدوري أبطال أوروبا الأخير',
]
const TABS = [
  { id: 'all', label: 'الكل' },
  { id: 'google', label: 'Google' },
  { id: 'chrome', label: 'كروم' },
  { id: 'news', label: 'أخبار' },
  { id: 'web', label: 'ويب' },
  { id: 'wiki', label: 'موسوعة' },
]
const ENGINE_LABELS = {
  searxng: 'SearXNG', ddglite: 'DuckDuckGo', ddg: 'DuckDuckGo', marginalia: 'Marginalia',
  bingnews: 'Bing News', bingweb: 'Bing', brave: 'Brave', googlecse: 'Google',
  gdelt: 'GDELT', wiki: 'ويكيبيديا', 'wiki-ext': 'رابط رسمي', news: 'أخبار Google', googlenews: 'أخبار Google', 'ddglite-direct': 'DuckDuckGo',
}

function apiBase() {
  return globalThis.__AIOS_API_BASE__ ?? (typeof location !== 'undefined' ? location.origin : 'http://127.0.0.1:8787')
}

function hostOf(url) {
  try { return new URL(String(url || '')).hostname.replace(/^www\./, '') } catch { return '' }
}

function normalizeItem(it, via) {
  const url = String(it?.url || it?.link || '').trim()
  if (!/^https?:\/\//i.test(url)) return null
  const title = String(it?.title || '').trim() || url
  return {
    title: title.slice(0, 240),
    url,
    snippet: String(it?.snippet || it?.description || it?.content || '').replace(/\s+/g, ' ').trim().slice(0, 420),
    host: String(it?.host || hostOf(url)).replace(/^www\./, ''),
    via: it?.via || it?.engine || via || '',
    publishedDate: String(it?.publishedDate || it?.pubDate || '').trim(),
  }
}

function mergeItems(lists) {
  const seen = new Set()
  const out = []
  for (const list of lists || []) {
    for (const it of list || []) {
      if (!it) continue
      const key = it.url.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      out.push(it)
    }
  }
  return out
}

/** يفكك حزمة منصّة (notes + sources) إلى عناصر نتائج قابلة للعرض. */
function itemsFromPlatform(res, via) {
  if (!res) return []
  const sources = Array.isArray(res.sources) ? res.sources : []
  const byUrl = new Map(sources.map((s) => [String(s.url || '').toLowerCase(), s]))
  const lines = String(res.notes || '').split('\n').filter(Boolean)
  const items = []
  for (const line of lines) {
    const clean = line.replace(/^-\s*/, '').trim()
    if (!clean) continue
    const urlInLine = clean.match(/\((https?:\/\/[^)\s]+)\)/)?.[1] || ''
    const bracket = clean.match(/^\[([^\]]+)\]/)?.[1] || ''
    let src = urlInLine ? byUrl.get(urlInLine.toLowerCase()) : null
    if (!src && bracket) {
      const nb = normAr(bracket).replace(/^ويكيبيديا:\s*/, '')
      src = sources.find((s) => {
        const st = normAr(s.title || '').replace(/^ويكيبيديا:\s*/, '')
        return st && (st.includes(nb) || nb.includes(st))
      })
    }
    const url = urlInLine || src?.url || ''
    if (!url) continue
    const body = clean.replace(/\s*\((https?:\/\/[^)\s]+)\)\s*$/, '').trim()
    let title = src?.title || ''
    let snippet = ''
    const noBracket = body.replace(/^\[[^\]]+\]\s*/, '')
    if (!title) {
      const idx = noBracket.indexOf(' — ')
      title = idx > 0 ? noBracket.slice(0, idx) : noBracket
      snippet = idx > 0 ? noBracket.slice(idx + 3) : ''
    } else {
      snippet = noBracket.startsWith(title) ? noBracket.slice(title.length).replace(/^\s*—\s*/, '') : noBracket
    }
    const item = normalizeItem({ title, url, snippet: snippet.slice(0, 420), host: src?.host }, via)
    if (item) items.push(item)
  }
  return items
}

/**
 * ترتيب نتائج الصفحة بلا أي إسقاط: ترتيب المحركات نفسها هو الأساس (كجوجل)،
 * وتُضاف فقط تعزيزات خفيفة: تطابق دلالي بالمفاهيم، وتقديم الأخبار عند القصد
 * الإخباري. لا تُحذف أي نتيجة جلبها محرك — تعرض كلها مرتبة.
 */
function rankSerpItems(items, q) {
  const tokens = keywordTokens(q)
  const newsy = wantsNewsInfo(q)
  const qNorm = normAr(q)
  // عقوبات نية: من لا يذكر مفهوم الجواب نفسه (سكان/عاصمة/مخترع) يتأخر كثيرًا
  const intentChecks = []
  if (/سكان|تعداد|نسمة|population|census/.test(qNorm)) intentChecks.push(['سكان', 'population', 'census'])
  if (/عاصمة|عاصمه|capital/.test(qNorm)) intentChecks.push(['عاصمة', 'capital'])
  if (/مخترع|اخترع|invent/.test(qNorm)) intentChecks.push(['مخترع', 'اخترع', 'inventor', 'invented'])
  if (/مطعم|مطاعم|restaurant/.test(qNorm)) intentChecks.push(['مطعم', 'مطاعم', 'أكل', 'مأكولات', 'restaurant', 'restaurants', 'food'])
  if (/طيران|flight|airfare/.test(qNorm)) intentChecks.push(['طيران', 'تذاكر', 'رحلات', 'flight', 'flights', 'airfare', 'airline'])
  if (/فندق|فنادق|hotel/.test(qNorm)) intentChecks.push(['فندق', 'فنادق', 'إقامة', 'hotel', 'hotels'])
  if (/سياح|سفر|travel|tourism/.test(qNorm)) intentChecks.push(['سياح', 'سفر', 'أماكن', 'travel', 'tourism', 'places', 'attractions', 'guide'])
  const corePhrases = tokens
    .filter((t) => distinctiveConceptKeys([t]).length)
    .map((t) => normAr(t).replace(/[^\u0600-\u06FFa-z0-9 ]/gi, ' ').trim())
    .filter(Boolean)
  const cleanTitle = (t) => normAr(t).replace(/\(.*?\)/g, ' ').replace(/[^\u0600-\u06FFa-z0-9 ]/gi, ' ').replace(/\s+/g, ' ').trim()
  const scored = (items || []).map((it, i) => {
    let score = conceptCoverageScore(`${it.title} ${it.snippet}`, tokens) * 2 - i * 0.01
    if (newsy && (it.via === 'news' || it.via === 'googlenews' || it.via === 'bingnews' || it.via === 'gdelt')) score += 1.0
    if (it.via === 'googlecse') score += 1.5 // نتائج Google الرسمية أولًا عند تفعيل مفتاحها
    for (const toks of intentChecks) {
      if (conceptCoverageScore(`${it.title} ${it.snippet}`, toks) === 0) score -= 0.8
    }
    if (newsy && it.via === 'wiki') score -= 0.15
    // نتائج فيديو (يوتيوب...) تتأخر خلف الصفحات النصية دون حذفها
    if (/(^|\.)(youtube\.com|youtu\.be|tiktok\.com|instagram\.com|facebook\.com|vimeo\.com)$/i.test(it.host || (() => { try { return new URL(it.url).hostname } catch { return '' } })())) score -= 0.6
    // عنوان مطابق تمامًا لكيان السؤال («نابلس») قبل عناوين تحويه عرضًا (قرى نابلس)
    const ct = cleanTitle(it.title)
    if (corePhrases.some((p) => ct === p || ct.startsWith(`${p} `) || ct.startsWith(`${p}:`))) score += 0.5
    return { ...it, _score: score, _i: i }
  })
  return scored
    .sort((a, b) => (b._score - a._score) || (a._i - b._i))
    .map(({ _score, _i, ...rest }) => rest)
}

async function serverSearchItems(q, engine, signal) {
  const data = await http.getJSON(
    `${apiBase()}/api/search?q=${encodeURIComponent(q)}&engine=${engine}&lang=ar`,
    { signal, timeoutMs: 30000 },
  )
  if (engine === 'wiki') {
    return (Array.isArray(data?.pages) ? data.pages : [])
      .map((p) => normalizeItem({ title: p.title, url: p.url, snippet: String(p.extract || '').slice(0, 420) }, 'wiki'))
      .filter(Boolean)
  }
  return (Array.isArray(data?.items) ? data.items : [])
    .map((it) => normalizeItem(it, it.via || engine))
    .filter(Boolean)
}

async function newsItems(q, signal) {
  const data = await http.getJSON(
    `${apiBase()}/api/news?q=${encodeURIComponent(q)}&hl=ar`,
    { signal, timeoutMs: 20000 },
  )
  return (Array.isArray(data?.items) ? data.items : [])
    .map((it) => normalizeItem({
      title: it.title,
      url: it.link,
      snippet: it.source ? `مصدر: ${it.source}` : '',
      publishedDate: it.pubDate,
    }, 'news'))
    .filter(Boolean)
}

async function directCardFor(q) {
  let job = null
  if (wantsTimeInfo(q)) job = timeLookup(q)
  else if (wantsCurrencyInfo(q)) job = currencyLookup(q)
  else if (/(طقس|الجو|حرارة|حراره|مطر|رياح|weather|forecast)/i.test(normAr(q))) job = weatherLookup(q)
  if (!job) return null
  try { return await job } catch { return null }
}

function Favicon({ host }) {
  const [failed, setFailed] = useState(false)
  if (!host || failed) {
    return (
      <span className="w-6 h-6 rounded-full bg-black/[0.05] border border-black/10 flex items-center justify-center text-[10px] font-bold text-slate-700 shrink-0" aria-hidden="true">
        {(host || '?').charAt(0).toUpperCase()}
      </span>
    )
  }
  return (
    <img
      src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=64`}
      alt=""
      width={24}
      height={24}
      loading="lazy"
      onError={() => setFailed(true)}
      className="w-6 h-6 rounded-full bg-white shrink-0 object-contain"
    />
  )
}

const WEATHER_ICONS = {
  0: '☀️', 1: '🌤️', 2: '⛅', 3: '☁️', 45: '🌫️', 48: '🌫️', 51: '🌦️', 53: '🌦️', 55: '🌦️',
  56: '🌧️', 57: '🌧️', 61: '🌦️', 63: '🌧️', 65: '🌧️', 66: '🌧️', 67: '🌧️', 71: '❄️', 73: '❄️',
  75: '❄️', 77: '🌨️', 80: '🌦️', 81: '🌧️', 82: '🌧️', 85: '🌨️', 86: '🌨️', 95: '⛈️', 96: '⛈️', 99: '⛈️',
}
function weatherIcon(code) { return WEATHER_ICONS[code] || '🌤️' }

/** بطاقة طقس على نمط Google: حرارة كبيرة الآن + ساعات قادمة + أيام، من Open-Meteo. */
function WeatherWidget({ card, onEnter }) {
  const d = card.data || {}
  const cur = d.current
  if (!cur) return null
  const dayName = (iso) => {
    try { return new Intl.DateTimeFormat('ar-EG-u-nu-latn', { weekday: 'long' }).format(new Date(`${String(iso).slice(0, 10)}T12:00:00`)) } catch { return String(iso || '') }
  }
  return (
    <article className="mt-4 rounded-3xl glass p-5 border-black/10" aria-label={card.title}>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-[15px] font-bold text-slate-900 truncate">{d.place || card.title}</h2>
          <p className="mt-0.5 text-[12px] text-slate-500">
            {cur.text}{cur.time ? ` · ${String(cur.time).replace('T', ' ').slice(0, 16)}` : ''}
          </p>
        </div>
        <div className="shrink-0 flex items-center gap-2" dir="ltr">
          <span className="text-[26px] leading-none">{weatherIcon(cur.code)}</span>
          <span className="text-[44px] leading-none font-light text-slate-900">{cur.temp}°</span>
        </div>
      </div>
      <p className="mt-2 text-[12px] text-slate-500">
        محسوسة {cur.feels}° · الرطوبة {cur.humidity}% · الرياح {cur.wind} كم/س
        {typeof d.daily?.pop?.[0] === 'number' ? ` · مطر اليوم ${Math.round(d.daily.pop[0])}%` : ''}
      </p>
      {!!d.hourly?.length && (
        <div className="mt-4 flex gap-4 overflow-x-auto scroll-thin pb-1" aria-label="طقس الساعات القادمة">
          {d.hourly.map((h, i) => (
            <div key={`${h.time}-${i}`} className="flex flex-col items-center gap-1 shrink-0 min-w-[54px]">
              <span className="text-[10.5px] text-slate-500" dir="ltr">{String(h.time).slice(11, 16)}</span>
              <span className="text-[19px]">{weatherIcon(h.code)}</span>
              <span className="text-[12px] font-bold text-slate-900">{h.temp}°</span>
              {!!h.pop && <span className="text-[9.5px] text-sky-700">💧{h.pop}%</span>}
            </div>
          ))}
        </div>
      )}
      {!!d.daily?.time?.length && (
        <div className="mt-4 pt-3 border-t border-black/[0.08] flex gap-5 overflow-x-auto scroll-thin pb-1" aria-label="طقس الأيام القادمة">
          {d.daily.time.map((t, i) => (
            <div key={t} className="flex flex-col items-center gap-1 shrink-0 min-w-[58px]">
              <span className="text-[11px] font-semibold text-slate-700">{i === 0 ? 'اليوم' : dayName(t)}</span>
              <span className="text-[19px]">{weatherIcon(d.daily.code?.[i])}</span>
              <span className="text-[11.5px] text-slate-700">
                <b className="text-slate-900">{Math.round(d.daily.max?.[i] ?? 0)}°</b>{' '}
                <span className="text-slate-500">{Math.round(d.daily.min?.[i] ?? 0)}°</span>
              </span>
            </div>
          ))}
        </div>
      )}
      {!!card.sources?.length && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {card.sources.map((s) => (
            <a
              key={s.url}
              href={s.url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => { if (!onEnter || e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); onEnter(s.url) }}
              className="min-h-[36px] inline-flex items-center gap-1.5 px-3 rounded-full bg-black/[0.05] border border-black/[0.08] text-[11.5px] font-semibold text-sky-700 hover:bg-black/[0.05] transition-colors"
            >
              <Favicon host={s.host || hostOf(s.url)} /> {s.host || hostOf(s.url)}
            </a>
          ))}
        </div>
      )}
    </article>
  )
}

function loadHistory() {
  try {
    const raw = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]')
    return Array.isArray(raw) ? raw.filter((x) => typeof x === 'string' && x.trim()).slice(0, 8) : []
  } catch { return [] }
}

export default function WebSearch() {
  const { user, settings } = useApp()
  const [searchParams, setSearchParams] = useSearchParams()
  const [input, setInput] = useState('')
  const [activeQuery, setActiveQuery] = useState('')
  const [mode, setMode] = useState('all')
  const [results, setResults] = useState([])
  const [visibleCount, setVisibleCount] = useState(20)
  const [chromeAddr, setChromeAddr] = useState('')
  const [chromeView, setChromeView] = useState('frame') // frame | checking | reader
  const [chromeReader, setChromeReader] = useState(null)
  const [chromeNote, setChromeNote] = useState('')
  const [directCard, setDirectCard] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [elapsed, setElapsed] = useState(0)
  const [history, setHistory] = useState(loadHistory)
  const [deepLoading, setDeepLoading] = useState(false)
  const [deepResult, setDeepResult] = useState(null)
  const [deepError, setDeepError] = useState('')
  const [agentTrace, setAgentTrace] = useState([])
  const [listening, setListening] = useState(false)
  const [speechSupported] = useState(() => typeof window !== 'undefined' && !!(window.SpeechRecognition || window.webkitSpeechRecognition))
  const recogRef = useRef(null)
  const abortRef = useRef(null)
  const deepAbortRef = useRef(null)
  const lastAutoQRef = useRef('')
  const [googleCseItems, setGoogleCseItems] = useState([])
  const lastGoogleCseQRef = useRef('')

  const remember = (q) => {
    setHistory((prev) => {
      const next = [q, ...prev.filter((x) => x !== q)].slice(0, 8)
      try { localStorage.setItem(HISTORY_KEY, JSON.stringify(next)) } catch { /* ignore */ }
      return next
    })
  }

  const runSearch = async (rawQuery, modeArg) => {
    const q = String(rawQuery || '').trim()
    if (!q) return
    const useMode = modeArg || mode
    abortRef.current?.abort()
    deepAbortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    const { signal } = controller
    setInput(q)
    setActiveQuery(q)
    lastAutoQRef.current = q
    setLoading(true)
    setError('')
    setDirectCard(null)
    setDeepResult(null)
    setDeepError('')
    setSearchParams(q ? { q } : {}, { replace: true })
    remember(q)
    // رابط مباشر مكتوب في خانة البحث = دخول للموقع داخل المنصة بدل بحث نصي عنه
    if (useMode !== 'chrome' && isUrlLike(q)) {
      setMode('chrome')
      setResults([])
      setDirectCard(null)
      setDeepResult(null)
      setDeepError('')
      setLoading(false)
      setElapsed(0)
      openChromeAddr(q)
      return
    }
    const startedAt = Date.now()
    const cardPromise = (useMode === 'all' || useMode === 'web') ? directCardFor(q) : Promise.resolve(null)
    try {
      // وضع Google: الصفحة الرسمية نفسها داخل إطار (لا جلب نتائج عندنا)
      if (useMode === 'google' || useMode === 'chrome') {
        setResults([])
        setDirectCard(null)
        setElapsed(0)
        return
      }
      let items = []
      if (useMode === 'news') {
        const settled = await Promise.allSettled([
          newsItems(q, signal),
          serverSearchItems(q, 'bingnews', signal),
        ])
        items = mergeItems(settled.map((s) => (s.status === 'fulfilled' ? s.value : [])))
      } else if (useMode === 'wiki') {
        const [serverWiki, directWiki] = await Promise.allSettled([
          serverSearchItems(q, 'wiki', signal),
          wikiLookup(q, 'ar').catch(() => null),
        ])
        items = mergeItems([
          serverWiki.status === 'fulfilled' ? serverWiki.value : [],
          directWiki.status === 'fulfilled' ? itemsFromPlatform(directWiki.value, 'wiki') : [],
        ])
      } else {
        // أخبار Google صارت محركًا خادميًا داخل الموحّد نفسه (googlenews) فلا تكرار
        const jobs = [
          { p: serverSearchItems(q, 'all', signal), via: 'server' },
          { p: ddgLiteDirect(q, { signal }), via: 'ddglite-direct' },
          { p: searxngDirect(q, { signal }), via: 'searxng' },
          { p: wikiExternalLinksLookup(q, 'ar').catch(() => null), via: 'wiki-ext' },
        ]
        const settled = await Promise.allSettled(jobs.map((j) => j.p))
        const lists = settled.map((s, i) => {
          if (s.status !== 'fulfilled') return []
          if (jobs[i].via === 'server') return s.value
          return itemsFromPlatform(s.value, jobs[i].via)
        })
        items = mergeItems(lists)
      }
      if (signal.aborted) return
      const card = await cardPromise
      if (signal.aborted) return
      if (useMode !== 'news') items = rankSerpItems(items, q)
      setResults(items)
      setVisibleCount(20)
      setDirectCard(card || null)
      setElapsed((Date.now() - startedAt) / 1000)
      if (!items.length && !card) {
        setError('لم تُرجع المحركات نتائج لهذا الاستعلام. جرّب صياغة أقصر أو كلمات مختلفة.')
      }
    } catch (err) {
      if (!signal.aborted) setError(`تعذّر إتمام البحث (${err?.message || 'خطأ غير معروف'}). حاول مجددًا بعد لحظات.`)
    } finally {
      if (abortRef.current === controller) setLoading(false)
    }
  }

  // الصفحة محفوظة حيّة (keep-alive): الاستعلام في الرابط قد يتغير دون إعادة تركيب،
  // فنعيد التشغيل عند تغيره فقط (بحث يدوي يحدّث المرجع نفسه فلا تكرار).
  useEffect(() => {
    const q = String(searchParams.get('q') || '').trim()
    if (q && q !== lastAutoQRef.current) {
      lastAutoQRef.current = q
      runSearch(q, 'all')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams])

  // نتائج Google الرسمية عبر العنصر المشترك نفسه الذي يستخدمه وكيل التصفح
  // (render()+execute من agentBrowse): صفحة واحدة لا تسمح إلا بعنصر جوجل واحد
  // مُسجّل قبل التحميل. نُطلق البحث مرة ثم نستطلع DOM العنصر المخفي مباشرة
  // حتى تصل النتائج (باك-إند جوجل قد يتأخر عشرات الثوانٍ على بعض الشبكات)،
  // ونعرضها بقوالبنا — نفس نتائج جوجل بلا تضارب عناصر.
  useEffect(() => {
    const query = String(activeQuery || '').trim()
    if (!query) return undefined
    if (lastGoogleCseQRef.current === query) return undefined
    lastGoogleCseQRef.current = query
    let cancelled = false
    const kick = () => { googleCseDomSearch(query, { googleCseCx: settings.googleCseCx || undefined }).catch(() => {}) }
    kick()
    const started = Date.now()
    let lastKick = started
    const timer = setInterval(() => {
      if (cancelled) { clearInterval(timer); return }
      const box = document.getElementById('aios-cse-box')
      const items = box ? readCseAnchors(box) : []
      if (items.length >= 2) {
        // احذف فيديو/روابط منصات فيسبوك... وأعد رتب دون سكان: نتائج جوجل الحقيقية فقط
        const filtered = items.filter((it) => !/(^|\.)(youtube\.com|youtu\.be|tiktok\.com|instagram\.com|facebook\.com|vimeo\.com)$/i.test(it.host || ''))
        if (filtered.length >= 1) {
          setGoogleCseItems(filtered.slice(0, 10))
          clearInterval(timer)
          return
        }
      }
      if (Date.now() - lastKick > 30000 && Date.now() - started < 90000) { lastKick = Date.now(); kick() }
      if (Date.now() - started > 120000) clearInterval(timer)
    }, 2500)
    return () => { cancelled = true; clearInterval(timer) }
  }, [settings.googleCseCx, activeQuery])

  const switchMode = (next) => {
    setMode(next)
    if (activeQuery) runSearch(activeQuery, next)
  }

  // نموذج الوكيل لتصفح Google بنفسه (محلي/سحابي بمفتاح المستخدم) — يحتاج تسجيل دخول
  const askAgentModel = async (sys, usr, signal) => {
    if (!user) throw new Error('تسجيل الدخول مطلوب لتصفح الذكاء بنفسه')
    if (settings.provider === 'local') {
      if (!settings.localModel) throw new Error('اختر نموذجًا محليًا أولًا')
      return await ollamaChat({
        model: settings.localModel,
        messages: [{ role: 'system', content: sys }, { role: 'user', content: usr }],
        temperature: 0.2,
        numCtx: Math.max(settings.numCtx || 8192, 8192),
        signal,
      })
    }
    if (settings.provider === 'cloudkey') {
      if (!settings.cloudModel) throw new Error('اختر نموذج المزود أولًا من الإعدادات')
      return await keyedCloudChat({ provider: settings.cloudProvider, model: settings.cloudModel, system: sys, messages: [{ role: 'user', content: usr }], signal })
    }
    if (!settings.cloudModel) throw new Error('اختر نموذجًا سحابيًا أولًا من الإعدادات')
    return await cloudChat({ provider: settings.cloudProvider, model: settings.cloudModel, system: sys, messages: [{ role: 'user', content: usr }], signal })
  }

  const runDeep = async () => {
    const q = activeQuery.trim()
    if (!q || deepLoading) return
    deepAbortRef.current?.abort()
    const controller = new AbortController()
    deepAbortRef.current = controller
    setDeepLoading(true)
    setDeepError('')
    setDeepResult(null)
    setAgentTrace([])
    try {
      // أولًا: النموذج يتصفح بنفسه عبر Google (يبحث ويفتح ويقرأ ويستشهد بالمفتوح فقط)
      let agentRes = null
      try {
        agentRes = await agentBrowseSearch(q, {
          askModel: askAgentModel,
          signal: controller.signal,
          onStep: (line) => setAgentTrace((prev) => [...prev, line].slice(-30)),
          maxSteps: settings.provider === 'local' ? 10 : 12,
          maxSearches: settings.provider === 'local' ? 3 : 4,
          maxOpens: 5,
          googleCseCx: settings.googleCseCx || undefined,
          modelTimeoutMs: settings.provider === 'local' ? 120000 : 60000,
        })
      } catch { agentRes = null }
      if (controller.signal.aborted) return
      if (agentRes?.sources?.length) {
        setDeepResult({
          ...agentRes,
          coverageText: `بحث النموذج بنفسه عبر Google: ${agentRes.searches} عمليات بحث — فتح وقرأ ${agentRes.sources.length} صفحة، وهي وحدها مصادر الإجابة أدناه.`,
        })
        return
      }
      // احتياطي: البحث العميق الحتمي الحالي (بلا نموذج) عند غياب نموذج/مفتاح Google
      const res = await deepWebSearch(q, { signal: controller.signal, deep: true })
      if (controller.signal.aborted) return
      if (res?.notes) setDeepResult(res)
      else setDeepError('لم يجمع البحث العميق مصادر كافية لهذا الاستعلام. جرّب صياغة أخرى أو ابحث في النتائج العامة أعلاه.')
    } catch {
      if (!controller.signal.aborted) setDeepError('توقف البحث العميق قبل اكتماله. حاول مجددًا.')
    } finally {
      if (!controller.signal.aborted) setDeepLoading(false)
    }
  }

  const toggleMic = () => {
    if (listening) {
      try { recogRef.current?.stop() } catch { /* ignore */ }
      return
    }
    const SR = typeof window !== 'undefined' ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null
    if (!SR) return
    const rec = new SR()
    rec.lang = 'ar-SA'
    rec.interimResults = false
    rec.onresult = (ev) => {
      const transcript = ev.results?.[0]?.[0]?.transcript || ''
      if (transcript.trim()) {
        setInput(transcript.trim())
        runSearch(transcript.trim(), mode)
      }
    }
    rec.onend = () => setListening(false)
    rec.onerror = () => setListening(false)
    recogRef.current = rec
    setListening(true)
    try { rec.start() } catch { setListening(false) }
  }

  const openChromeAddr = async (raw) => {
    const t = String(raw || '').trim()
    if (!t) return
    let url
    if (/^https?:\/\//i.test(t)) url = t
    else if (!/\s/.test(t) && t.includes('.') && !/[\u0600-\u06FF]/.test(t)) url = `https://${t}`
    else url = `https://www.google.com/search?q=${encodeURIComponent(t)}&igu=1&hl=ar&gl=EG`
    setChromeAddr(url)
    setChromeReader(null)
    setChromeNote('')
    setChromeView('checking')
    let check = null
    try {
      check = await http.getJSON(`${apiBase()}/api/framecheck?url=${encodeURIComponent(url)}`, { timeoutMs: 20000 })
      if (check?.finalUrl && check.finalUrl !== url) setChromeAddr(check.finalUrl)
      if (check?.frameable) {
        setChromeView('frame')
        return
      }
      // ممنوع التضمين أو تحقق آلي: اعرض نص الصفحة الكامل بالقارئ الداخلي بدل إطار فارغ
      const page = await fetchUrlText(check?.finalUrl || url).catch(() => null)
      if (page?.notes) {
        setChromeReader({ title: page.title || check?.finalUrl || url, text: page.notes, url: check?.finalUrl || url })
        setChromeView('reader')
        setChromeNote(check?.captcha
          ? 'هذا الموقع يعرض تحققًا آليًا (كابتشا) من هذه الشبكة — هذا نص صفحته الكامل أدناه، أو افتحه في Chrome وحلّ التحقق بنفسك.'
          : 'هذا الموقع يمنع التضمين في إطارات (X-Frame-Options)، فنعرض نص صفحته الكامل هنا بدل إطار فارغ.')
      } else {
        setChromeView('reader')
        setChromeNote(check?.captcha
          ? 'هذا الموقع يعرض تحققًا آليًا (كابتشا) من هذه الشبكة ولا يمكن جلب نصه آليًا — افتحه بزر «في Chrome» وحلّ التحقق بنفسك.'
          : 'تعذّر تضمين هذا الموقع وجلب نصه — افتحه بزر «في Chrome» أعلاه.')
      }
    } catch {
      // فشل الفحص نفسه (شبكة/مهلة): لا نرجع لإطار أعمى — جرّب القارئ النصي أولًا
      const page = await fetchUrlText(check?.finalUrl || url).catch(() => null)
      if (page?.notes) {
        setChromeReader({ title: page.title || check?.finalUrl || url, text: page.notes, url: check?.finalUrl || url })
        setChromeView('reader')
        setChromeNote('تعذّر فحص إمكانية التضمين من الخادم — هذا نص الصفحة الكامل هنا، أو افتحها بزر «في Chrome».')
      } else {
        setChromeView('frame')
        setChromeNote('تعذّر فحص التضمين وجلب النص — يُعرض الإطار، وزر «في Chrome» يفتح الصفحة مباشرة.')
      }
    }
  }

  const isUrlLike = (t) => /^(https?:\/\/)?[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(String(t || '').trim()) && !/[\u0600-\u06FF]/.test(t)
  // الدخول لموقع من أي نتيجة: يبدّل لتبويب كروم الداخلي ويفتحه بفحص التضمين/القارئ
  const enterSite = (url) => { setMode('chrome'); openChromeAddr(url) }

  useEffect(() => {
    if (mode === 'chrome' && activeQuery && !chromeAddr) {
      setChromeAddr(`https://www.google.com/search?q=${encodeURIComponent(activeQuery)}&igu=1&hl=ar&gl=EG`)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, activeQuery])

  const submit = (e) => {
    e.preventDefault()
    runSearch(input, mode)
  }

  const pickSuggestion = (text) => {
    setInput(text)
    runSearch(text, mode)
  }

  const hasResults = !!activeQuery

  return (
    <div className="h-full overflow-y-auto scroll-thin">
      <div className={`mx-auto w-full max-w-3xl px-4 pb-16 ${hasResults ? 'pt-5' : 'pt-[12vh]'}`}>
        {/* الترويسة والبحث */}
        {!hasResults && (
          <div className="text-center mb-7">
            <h1 dir="ltr" aria-label="Google — محرك البحث" className="text-[76px] leading-none font-black tracking-tight select-none">
              <span style={{ color: '#4285F4' }}>G</span><span style={{ color: '#EA4335' }}>o</span><span style={{ color: '#FBBC05' }}>o</span><span style={{ color: '#4285F4' }}>g</span><span style={{ color: '#34A853' }}>l</span><span style={{ color: '#EA4335' }}>e</span>
            </h1>
            <p className="mt-3 text-[13px] text-slate-500 leading-relaxed">
              بحث في الويب المفتوح كله — أخبار ومواقع رسمية وموسوعات — بصياغتك الطبيعية أو بكلمات بحث قصيرة.
            </p>
          </div>
        )}

        <form onSubmit={submit} role="search" className="flex items-center gap-2">
          <label className="flex-1 flex items-center gap-2.5 min-h-[56px] px-5 rounded-full glass shadow-[0_2px_18px_rgba(0,0,0,0.35)] focus-within:border-indigo-400/40 transition-colors">
            <Icon name="Search" size={19} className="text-slate-500 shrink-0" />
            <span className="sr-only">ابحث في الويب</span>
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="ابحث هنا… مثال: أخبار اليوم"
              className="flex-1 min-w-0 bg-transparent outline-none text-[15px] text-slate-900 placeholder:text-slate-500"
              autoFocus={!hasResults}
            />
            {!!input && (
              <button
                type="button"
                onClick={() => setInput('')}
                aria-label="مسح النص"
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-black/[0.05] transition-colors shrink-0"
              >
                <Icon name="X" size={16} />
              </button>
            )}
            {speechSupported && (
              <button
                type="button"
                onClick={toggleMic}
                aria-label={listening ? 'إيقاف الاستماع' : 'بحث صوتي'}
                aria-pressed={listening}
                className={`p-2 rounded-full transition-colors shrink-0 ${listening ? 'text-rose-600 bg-rose-500/15' : 'text-slate-500 hover:text-slate-900 hover:bg-black/[0.05]'}`}
              >
                <Icon name="Mic" size={18} />
              </button>
            )}
          </label>
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="btn-primary min-h-[54px] px-6 rounded-full text-slate-900 text-[14px] font-bold disabled:opacity-40 shrink-0"
          >
            {loading ? 'جارٍ البحث…' : 'بحث'}
          </button>
        </form>

        {!hasResults && (
          <>
            <div className="mt-5 flex flex-wrap justify-center gap-2" aria-label="اقتراحات بحث">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => pickSuggestion(s)}
                  className="min-h-[40px] px-3.5 rounded-full glass text-[12.5px] font-semibold text-slate-700 hover:text-slate-900 hover:border-indigo-400/40 transition-colors"
                >
                  {s}
                </button>
              ))}
            </div>
            {!!history.length && (
              <div className="mt-8">
                <h2 className="text-[11px] font-bold text-slate-500 flex items-center gap-1.5">
                  <Icon name="History" size={13} /> عمليات بحث سابقة
                </h2>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {history.map((h) => (
                    <button
                      key={h}
                      type="button"
                      onClick={() => pickSuggestion(h)}
                      className="min-h-[38px] px-3 rounded-full bg-black/[0.05] border border-black/[0.08] text-[12px] text-slate-500 hover:text-slate-900 hover:bg-black/[0.05] transition-colors"
                    >
                      {h}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => { setHistory([]); try { localStorage.removeItem(HISTORY_KEY) } catch { /* ignore */ } }}
                    className="min-h-[38px] px-3 rounded-full text-[12px] text-slate-500 hover:text-rose-600 transition-colors"
                  >
                    مسح السجل
                  </button>
                </div>
              </div>
            )}
            <p className="mt-10 text-center text-[11px] leading-relaxed text-slate-600">
              التصفح مجاني للجميع. أسئلة الطقس والوقت والعملات تُحسم من مصادرها المباشرة الموثقة،
              والبحث العميق يختار أفضل المصادر ويتصفح نصوصها الكاملة قبل التفكير.
            </p>
          </>
        )}

        {hasResults && (
          <section aria-label="نتائج البحث">
            {/* التبويبات */}
            <div className="mt-4 flex flex-wrap items-center gap-1 border-b border-black/[0.08]" role="tablist" aria-label="نوع النتائج">
              {TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={mode === t.id}
                  onClick={() => switchMode(t.id)}
                  disabled={loading}
                  className={[
                    'min-h-[44px] px-3.5 -mb-px border-b-[3px] text-[13px] font-bold transition-colors disabled:opacity-40',
                    mode === t.id ? 'text-slate-900 border-sky-300' : 'text-slate-500 hover:text-slate-900 border-transparent',
                  ].join(' ')}
                >
                  {t.label}
                </button>
              ))}
              <button
                type="button"
                onClick={runDeep}
                disabled={deepLoading || loading}
                className="min-h-[42px] px-4 rounded-full btn-primary text-slate-900 text-[13px] font-bold disabled:opacity-40 flex items-center gap-1.5"
              >
                <Icon name="Brain" size={15} />
                {deepLoading ? 'جارٍ التصفح العميق…' : 'بحث عميق: تصفح أفضل المصادر'}
              </button>
              <a
                href={`https://www.google.com/search?q=${encodeURIComponent(activeQuery)}&hl=ar&gl=EG`}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[42px] px-4 rounded-full bg-black/[0.05] border border-black/10 text-slate-900 text-[13px] font-bold flex items-center gap-1.5 hover:bg-black/[0.08] transition-colors"
              >
                <Icon name="ExternalLink" size={15} />
                فتح في Google Chrome
              </a>
            </div>

            <p className="mt-3 text-[11.5px] text-slate-500">
              {mode === 'chrome'
                ? 'متصفح كروم داخل المنصة — اكتب عنوانًا أو ابحث، وتصفّح هنا مباشرة'
                : mode === 'google'
                ? `نتائج Google الحقيقية عن «${activeQuery}» — مضمّنة داخل الصفحة`
                : loading
                  ? `جارٍ البحث عن «${activeQuery}» في كل المحركات…`
                  : `${results.length} نتيجة عن «${activeQuery}» خلال ${elapsed.toFixed(1)} ثانية`}
            </p>

            {/* Google نفسه مضمّنًا: صفحة بحث جوجل الرسمية داخل إطار */}
            {mode === 'google' && (
              <section aria-label="بحث Google" className="mt-4">
                <iframe
                  title={`نتائج Google عن ${activeQuery}`}
                  src={`https://www.google.com/search?q=${encodeURIComponent(activeQuery)}&igu=1&hl=ar&gl=EG`}
                  className="w-full h-[72vh] rounded-2xl bg-white border border-black/10"
                  loading="lazy"
                />
                <p className="mt-2 text-[11px] text-slate-500 leading-relaxed">
                  هذه صفحة بحث Google الحقيقية داخل منصتك. إن ظهرت صفحة تحقق من Google فذلك بسبب قيود Google على شبكتك — جرّب زر «فتح في Google Chrome».
                </p>
              </section>
            )}

            {/* متصفح كروم المصغّر داخل المنصة: شريط عنوان + إطار تصفح حقيقي */}
            {mode === 'chrome' && (
              <section aria-label="متصفح كروم" className="mt-4">
                <form
                  onSubmit={(e) => { e.preventDefault(); openChromeAddr(chromeAddr) }}
                  className="flex items-center gap-2"
                >
                  <label className="flex-1 flex items-center gap-2 min-h-[48px] px-4 rounded-full glass focus-within:border-indigo-400/40 transition-colors">
                    <Icon name="Globe" size={16} className="text-slate-500 shrink-0" />
                    <span className="sr-only">عنوان الموقع أو استعلام بحث</span>
                    <input
                      dir="ltr"
                      value={chromeAddr}
                      onChange={(e) => setChromeAddr(e.target.value)}
                      placeholder="https://example.com — أو اكتب بحثًا ليصبح بحث جوجل"
                      className="flex-1 min-w-0 bg-transparent outline-none text-[13px] text-slate-900 placeholder:text-slate-500 text-left"
                    />
                  </label>
                  <button type="submit" className="btn-primary min-h-[48px] px-5 rounded-full text-slate-900 text-[13px] font-bold shrink-0">
                    فتح
                  </button>
                  <a
                    href={chromeAddr || `https://www.google.com/search?q=${encodeURIComponent(activeQuery)}&igu=1&hl=ar&gl=EG`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[48px] px-4 rounded-full bg-black/[0.05] border border-black/10 text-slate-900 text-[13px] font-bold flex items-center gap-1.5 hover:bg-black/[0.08] transition-colors shrink-0"
                  >
                    <Icon name="ExternalLink" size={15} />
                    في Chrome
                  </a>
                </form>
                <div className="mt-2.5 flex flex-wrap gap-1.5" aria-label="اختصارات المتصفح">
                  {[
                    { label: 'بحث جوجل', url: `https://www.google.com/search?q=${encodeURIComponent(activeQuery)}&igu=1&hl=ar&gl=EG` },
                    { label: 'ويكيبيديا', url: 'https://ar.wikipedia.org' },
                    { label: 'بوابة أخبار اليوم', url: 'https://akhbarelyom.com/' },
                    { label: 'الجهاز المركزي للإحصاء', url: 'https://www.pcbs.gov.ps/' },
                  ].map((s) => (
                    <button
                      key={s.label}
                      type="button"
                      onClick={() => openChromeAddr(s.url)}
                      className="min-h-[38px] px-3.5 rounded-full glass text-[12px] font-semibold text-slate-700 hover:text-slate-900 transition-colors"
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
                {chromeView === 'checking' && (
                  <div className="mt-3 h-[72vh] rounded-2xl glass flex items-center justify-center gap-2 text-[13px] text-slate-500" role="status">
                    <span className="h-5 w-5 animate-spin rounded-full border-2 border-indigo-400/30 border-t-indigo-300" />
                    جارٍ فحص إمكانية فتح الصفحة وتضمينها…
                  </div>
                )}
                {chromeView === 'reader' && chromeReader && (
                  <article className="mt-3 h-[72vh] overflow-y-auto scroll-thin rounded-2xl glass p-5" aria-label="نص الصفحة (وضع القارئ)">
                    <h3 className="text-[15px] font-bold text-slate-900 leading-snug">{chromeReader.title}</h3>
                    <p className="mt-1 text-[11px] text-slate-500 break-all" dir="ltr">{chromeReader.url}</p>
                    <pre className="mt-3 whitespace-pre-wrap font-sans text-[12.5px] leading-7 text-slate-700">{chromeReader.text}</pre>
                  </article>
                )}
                {chromeView === 'frame' && (
                  <iframe
                    key={chromeAddr}
                    title="متصفح كروم"
                    src={chromeAddr || `https://www.google.com/search?q=${encodeURIComponent(activeQuery)}&igu=1&hl=ar&gl=EG`}
                    className="mt-3 w-full h-[72vh] rounded-2xl bg-white border border-black/10"
                    loading="lazy"
                  />
                )}
                <p className="mt-2 text-[11px] text-slate-500 leading-relaxed">
                  {chromeNote || 'متصفح مصغّر داخل المنصة: المواقع القابلة للتضمين تُفتح بإطار حقيقي، والممنوعة منه تُعرض بنصها الكامل هنا، وزر «في Chrome» يفتح أي صفحة في كروم الحقيقي.'}
                </p>
              </section>
            )}

            {/* نتائج Google الرسمية من العنصر المضمّن المشترك (نفس نتائج الوكيل) */}
            {mode !== 'chrome' && googleCseItems.length > 0 && (
              <section aria-label="نتائج Google الرسمية" className="mt-4 rounded-2xl glass p-4 overflow-hidden">
                <h2 className="text-[14px] font-extrabold text-slate-900 flex items-center gap-2">
                  <Icon name="Globe" size={16} className="text-sky-700" /> نتائج Google الرسمية — مضمّنة
                </h2>
                <div className="mt-2 space-y-3">
                  {googleCseItems.map((it) => (
                    <article key={it.url}>
                      <p className="text-[11px] text-slate-500">{it.host}</p>
                      <a href={it.url} target="_blank" rel="noopener noreferrer" onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); enterSite(it.url) }} className="text-[14px] font-semibold text-sky-700 hover:underline underline-offset-4 leading-snug block">
                        {it.title}
                      </a>
                      {it.snippet && <p className="text-[12.5px] text-slate-500 leading-relaxed line-clamp-2">{it.snippet}</p>}
                    </article>
                  ))}
                </div>
              </section>
            )}

            {/* بطاقة مباشرة: طقس/وقت/عملات */}
            {directCard?.kind === 'weather' && directCard.data?.current ? (
              <WeatherWidget card={directCard} onEnter={enterSite} />
            ) : directCard ? (
              <article className="mt-4 rounded-2xl glass p-4 border-emerald-400/20">
                <h2 className="text-[14px] font-extrabold text-emerald-700 flex items-center gap-2">
                  <Icon name="Zap" size={15} className="text-emerald-700" /> {directCard.title}
                </h2>
                <div className="mt-2 space-y-1 text-[13px] leading-relaxed text-slate-700">
                  {String(directCard.notes || '').split('\n').filter(Boolean).map((line, i) => (
                    <p key={i}>{line.replace(/^-\s*/, '')}</p>
                  ))}
                </div>
                {!!directCard.sources?.length && (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {directCard.sources.map((s) => (
                      <a
                        key={s.url}
                        href={s.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); enterSite(s.url) }}
                        className="min-h-[36px] inline-flex items-center gap-1.5 px-3 rounded-full bg-black/[0.05] border border-black/[0.08] text-[11.5px] font-semibold text-sky-700 hover:bg-black/[0.05] transition-colors"
                      >
                        <Favicon host={s.host || hostOf(s.url)} /> {s.host || hostOf(s.url)}
                      </a>
                    ))}
                  </div>
                )}
              </article>
            ) : null}

            {loading && (
              <div className="mt-8 flex items-center justify-center gap-2 text-[13px] text-slate-500" role="status">
                <span className="h-5 w-5 animate-spin rounded-full border-2 border-indigo-400/30 border-t-indigo-300" />
                نبحث في الويب المفتوح ونرتّب النتائج…
              </div>
            )}

            {!loading && !!error && (
              <div className="mt-6 rounded-2xl border border-rose-400/25 bg-rose-500/[0.08] p-4 text-[13px] leading-relaxed text-rose-600" role="alert">
                {error}
              </div>
            )}

            {mode !== 'google' && mode !== 'chrome' && !loading && !error && !results.length && !directCard && (
              <div className="mt-10 text-center">
                <Icon name="Search" size={30} className="mx-auto text-slate-600" />
                <p className="mt-3 text-[13px] text-slate-500 leading-relaxed">
                  لا نتائج مطابقة لـ«{activeQuery}». جرّب كلمات أقل أو صياغة أخرى — البحث دلالي ويفهم المرادفات.
                </p>
              </div>
            )}

            {/* النتائج */}
            {mode !== 'google' && mode !== 'chrome' && (<ol className="mt-5 space-y-6 list-none p-0">
              {results.slice(0, visibleCount).map((r) => (
                <li key={r.url}>
                  <article>
                    <div className="flex items-center gap-2">
                      <Favicon host={r.host} />
                      <span className="text-[12px] font-semibold text-slate-700 truncate">{r.host}</span>
                      {!!r.via && <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-black/[0.05] text-slate-500">{ENGINE_LABELS[r.via] || r.via}</span>}
                      {!!r.publishedDate && <span className="text-[10.5px] text-slate-600 truncate">{String(r.publishedDate).slice(0, 25)}</span>}
                    </div>
                    <h3 className="mt-1.5 text-[17px] leading-snug font-semibold">
                      <a href={r.url} target="_blank" rel="noopener noreferrer" onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); enterSite(r.url) }} className="text-sky-700 hover:underline underline-offset-4">
                        {r.title}
                      </a>
                      <a href={r.url} target="_blank" rel="noopener noreferrer" aria-label="فتح في Chrome في تبويب جديد" title="فتح في Chrome" className="inline-flex align-middle ms-1.5 p-1 rounded-md text-slate-500 hover:text-sky-700 transition-colors">
                        <Icon name="ExternalLink" size={14} />
                      </a>
                    </h3>
                    <p dir="ltr" className="mt-0.5 text-left text-[11px] text-slate-600 truncate">{r.url}</p>
                    {!!r.snippet && <p className="mt-1 text-[13px] leading-7 text-slate-500">{r.snippet}</p>}
                  </article>
                </li>
              ))}
            </ol>)}

            {visibleCount < results.length && (
              <div className="mt-7 text-center">
                <button
                  type="button"
                  onClick={() => setVisibleCount((c) => c + 20)}
                  className="min-h-[46px] px-6 rounded-full glass text-[13px] font-bold text-slate-800 hover:text-slate-900 hover:border-indigo-400/40 transition-colors"
                >
                  عرض المزيد من النتائج ({results.length - visibleCount} متبقية)
                </button>
              </div>
            )}

            {/* البحث العميق: أفضل المصادر المتصفحَة */}
            {!!deepError && (
              <div className="mt-6 rounded-2xl border border-amber-400/25 bg-amber-500/[0.08] p-4 text-[13px] leading-relaxed text-amber-700" role="alert">
                {deepError}
              </div>
            )}
            {!!deepResult && (
              <section aria-label="البحث العميق" className="mt-8 rounded-2xl glass p-4">
                <h2 className="text-[15px] font-extrabold text-slate-900 flex items-center gap-2">
                  <Icon name="Brain" size={17} className="text-indigo-700" />
                  البحث العميق — أفضل المصادر المتصفحَة
                </h2>
                <p className="mt-1.5 text-[12px] leading-relaxed text-slate-500">
                  {deepResult.coverageText || ''}
                  {typeof deepResult.candidateCount === 'number' && ` (من ${deepResult.candidateCount} مرشحًا)`}
                </p>
                {!!agentTrace.length && (
                  <ul className="mt-2.5 space-y-1 list-none p-0" aria-label="خطوات تصفح النموذج">
                    {agentTrace.map((line, i) => (
                      <li key={`${i}-${line}`} className="text-[11.5px] leading-relaxed text-slate-500 flex items-start gap-1.5">
                        <Icon name="Search" size={12} className="mt-0.5 shrink-0 text-indigo-700" />
                        <span>{line}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {!!deepResult.answer && (
                  <p className="mt-3 rounded-xl bg-slate-100 border border-black/[0.08] p-3.5 text-[13px] leading-7 text-slate-800 whitespace-pre-wrap">
                    {deepResult.answer}
                  </p>
                )}
                <ol className="mt-3 space-y-2 list-none p-0">
                  {(deepResult.sources || []).map((s, i) => (
                    <li key={s.url} className="flex items-start gap-2.5">
                      <span className="mt-0.5 w-6 h-6 rounded-full grad-primary text-slate-900 text-[11px] font-black flex items-center justify-center shrink-0">{i + 1}</span>
                      <div className="min-w-0 flex-1">
                        <a href={s.url} target="_blank" rel="noopener noreferrer" onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); enterSite(s.url) }} className="text-[13.5px] font-semibold text-sky-700 hover:underline underline-offset-4 leading-snug block">
                          {s.title}
                        </a>
                        <span className="text-[11px] text-slate-500">{s.host}</span>
                      </div>
                    </li>
                  ))}
                </ol>
                <details className="mt-4">
                  <summary className="cursor-pointer text-[12.5px] font-bold text-indigo-700 hover:text-slate-900 transition-colors py-2">
                    نصوص الصفحات الكاملة التي بُني عليها التحقق
                  </summary>
                  <pre className="mt-2 max-h-96 overflow-y-auto scroll-thin whitespace-pre-wrap rounded-xl bg-slate-100 border border-black/[0.08] p-3.5 text-[11.5px] leading-relaxed text-slate-700">
                    {String(deepResult.notes || '')}
                  </pre>
                </details>
              </section>
            )}
          </section>
        )}
      </div>
    </div>
  )
}
