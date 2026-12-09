import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import Icon from '../components/Icon'
import { http } from '../lib/http'
import {
  weatherLookup, timeLookup, currencyLookup, wikiLookup,
  wantsTimeInfo, wantsCurrencyInfo, wantsNewsInfo, keywordTokens, normAr,
} from '../weblive'
import {
  deepWebSearch, ddgLiteDirect, searxngDirect, wikiExternalLinksLookup,
  conceptCoverageScore, distinctiveConceptKeys,
} from '../lib/searchEngine'
import { useApp } from '../hooks/useAppState'
import { ollamaChat, keyedCloudChat, cloudChat } from '../engine'
import { agentBrowseSearch } from '../lib/agentBrowse'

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
  const corePhrases = tokens
    .filter((t) => distinctiveConceptKeys([t]).length)
    .map((t) => normAr(t).replace(/[^\u0600-\u06FFa-z0-9 ]/gi, ' ').trim())
    .filter(Boolean)
  const cleanTitle = (t) => normAr(t).replace(/\(.*?\)/g, ' ').replace(/[^\u0600-\u06FFa-z0-9 ]/gi, ' ').replace(/\s+/g, ' ').trim()
  const scored = (items || []).map((it, i) => {
    let score = conceptCoverageScore(`${it.title} ${it.snippet}`, tokens) * 2 - i * 0.01
    if (newsy && (it.via === 'news' || it.via === 'googlenews' || it.via === 'bingnews' || it.via === 'gdelt')) score += 1.0
    if (newsy && it.via === 'wiki') score -= 0.15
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
      <span className="w-6 h-6 rounded-full bg-white/[0.07] border border-white/10 flex items-center justify-center text-[10px] font-bold text-slate-300 shrink-0" aria-hidden="true">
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
  const [directCard, setDirectCard] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [elapsed, setElapsed] = useState(0)
  const [history, setHistory] = useState(loadHistory)
  const [deepLoading, setDeepLoading] = useState(false)
  const [deepResult, setDeepResult] = useState(null)
  const [deepError, setDeepError] = useState('')
  const [agentTrace, setAgentTrace] = useState([])
  const abortRef = useRef(null)
  const deepAbortRef = useRef(null)
  const startedRef = useRef(false)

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
    setLoading(true)
    setError('')
    setDirectCard(null)
    setDeepResult(null)
    setDeepError('')
    setSearchParams(q ? { q } : {}, { replace: true })
    remember(q)
    const startedAt = Date.now()
    const cardPromise = (useMode === 'all' || useMode === 'web') ? directCardFor(q) : Promise.resolve(null)
    try {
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

  useEffect(() => {
    if (startedRef.current) return
    startedRef.current = true
    const initial = String(searchParams.get('q') || '').trim()
    if (initial) runSearch(initial, 'all')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const switchMode = (next) => {
    setMode(next)
    if (activeQuery) runSearch(activeQuery, next)
  }

  // نموذج الوكيل لتصفح Google بنفسه (محلي/سحابي بمفتاح المستخدم) — يحتاج تسجيل دخول
  const askAgentModel = async (sys, usr) => {
    if (!user) throw new Error('تسجيل الدخول مطلوب لتصفح الذكاء بنفسه')
    if (settings.provider === 'local') {
      if (!settings.localModel) throw new Error('اختر نموذجًا محليًا أولًا')
      return await ollamaChat({
        model: settings.localModel,
        messages: [{ role: 'system', content: sys }, { role: 'user', content: usr }],
        temperature: 0.2,
        numCtx: Math.max(settings.numCtx || 8192, 8192),
      })
    }
    if (settings.provider === 'cloudkey') {
      if (!settings.cloudModel) throw new Error('اختر نموذج المزود أولًا من الإعدادات')
      return await keyedCloudChat({ provider: settings.cloudProvider, model: settings.cloudModel, system: sys, messages: [{ role: 'user', content: usr }] })
    }
    if (!settings.cloudModel) throw new Error('اختر نموذجًا سحابيًا أولًا من الإعدادات')
    return await cloudChat({ provider: settings.cloudProvider, model: settings.cloudModel, system: sys, messages: [{ role: 'user', content: usr }] })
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
          maxSteps: settings.provider === 'local' ? 6 : 10,
          maxSearches: settings.provider === 'local' ? 3 : 4,
          maxOpens: 5,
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
          <div className="text-center mb-6">
            <div className="mx-auto w-14 h-14 rounded-2xl grad-primary flex items-center justify-center shadow-[0_10px_30px_-10px_rgba(59,130,246,.9)]">
              <Icon name="Search" size={26} className="text-white" strokeWidth={2.4} />
            </div>
            <h1 className="mt-4 text-[26px] font-black text-white leading-tight">محرك البحث</h1>
            <p className="mt-1.5 text-[13px] text-slate-400 leading-relaxed">
              بحث في الويب المفتوح كله — أخبار ومواقع رسمية وموسوعات — بصياغتك الطبيعية أو بكلمات بحث قصيرة.
            </p>
          </div>
        )}

        <form onSubmit={submit} role="search" className="flex items-center gap-2">
          <label className="flex-1 flex items-center gap-2.5 min-h-[54px] px-4 rounded-2xl glass focus-within:border-indigo-400/40 transition-colors">
            <Icon name="Search" size={19} className="text-slate-400 shrink-0" />
            <span className="sr-only">ابحث في الويب</span>
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="ابحث هنا… مثال: أخبار اليوم"
              className="flex-1 min-w-0 bg-transparent outline-none text-[15px] text-slate-100 placeholder:text-slate-500"
              autoFocus={!hasResults}
            />
            {!!input && (
              <button
                type="button"
                onClick={() => setInput('')}
                aria-label="مسح النص"
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-200 hover:bg-white/[0.06] transition-colors shrink-0"
              >
                <Icon name="X" size={16} />
              </button>
            )}
          </label>
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="btn-primary min-h-[54px] px-5 rounded-2xl text-white text-[14px] font-bold disabled:opacity-40 shrink-0"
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
                  className="min-h-[40px] px-3.5 rounded-full glass text-[12.5px] font-semibold text-slate-300 hover:text-white hover:border-indigo-400/40 transition-colors"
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
                      className="min-h-[38px] px-3 rounded-full bg-white/[0.04] border border-white/[0.07] text-[12px] text-slate-400 hover:text-slate-100 hover:bg-white/[0.07] transition-colors"
                    >
                      {h}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => { setHistory([]); try { localStorage.removeItem(HISTORY_KEY) } catch { /* ignore */ } }}
                    className="min-h-[38px] px-3 rounded-full text-[12px] text-slate-500 hover:text-rose-300 transition-colors"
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
            <div className="mt-4 flex flex-wrap items-center gap-1.5 border-b border-white/[0.07] pb-3" role="tablist" aria-label="نوع النتائج">
              {TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={mode === t.id}
                  onClick={() => switchMode(t.id)}
                  disabled={loading}
                  className={[
                    'min-h-[42px] px-4 rounded-full text-[13px] font-bold transition-colors disabled:opacity-40',
                    mode === t.id ? 'bg-indigo-500/20 text-indigo-100 border border-indigo-400/30' : 'text-slate-400 hover:text-slate-100 bg-white/[0.03] border border-transparent',
                  ].join(' ')}
                >
                  {t.label}
                </button>
              ))}
              <button
                type="button"
                onClick={runDeep}
                disabled={deepLoading || loading}
                className="min-h-[42px] px-4 rounded-full btn-primary text-white text-[13px] font-bold disabled:opacity-40 flex items-center gap-1.5"
              >
                <Icon name="Brain" size={15} />
                {deepLoading ? 'جارٍ التصفح العميق…' : 'بحث عميق: تصفح أفضل المصادر'}
              </button>
            </div>

            <p className="mt-3 text-[11.5px] text-slate-500">
              {loading
                ? `جارٍ البحث عن «${activeQuery}» في كل المحركات…`
                : `${results.length} نتيجة عن «${activeQuery}» خلال ${elapsed.toFixed(1)} ثانية`}
            </p>

            {/* بطاقة مباشرة: طقس/وقت/عملات */}
            {directCard && (
              <article className="mt-4 rounded-2xl glass p-4 border-emerald-400/20">
                <h2 className="text-[14px] font-extrabold text-emerald-100 flex items-center gap-2">
                  <Icon name="Zap" size={15} className="text-emerald-300" /> {directCard.title}
                </h2>
                <div className="mt-2 space-y-1 text-[13px] leading-relaxed text-slate-300">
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
                        className="min-h-[36px] inline-flex items-center gap-1.5 px-3 rounded-full bg-white/[0.05] border border-white/[0.08] text-[11.5px] font-semibold text-sky-300 hover:bg-white/[0.09] transition-colors"
                      >
                        <Favicon host={s.host || hostOf(s.url)} /> {s.host || hostOf(s.url)}
                      </a>
                    ))}
                  </div>
                )}
              </article>
            )}

            {loading && (
              <div className="mt-8 flex items-center justify-center gap-2 text-[13px] text-slate-400" role="status">
                <span className="h-5 w-5 animate-spin rounded-full border-2 border-indigo-400/30 border-t-indigo-300" />
                نبحث في الويب المفتوح ونرتّب النتائج…
              </div>
            )}

            {!loading && !!error && (
              <div className="mt-6 rounded-2xl border border-rose-400/25 bg-rose-500/[0.08] p-4 text-[13px] leading-relaxed text-rose-100" role="alert">
                {error}
              </div>
            )}

            {!loading && !error && !results.length && !directCard && (
              <div className="mt-10 text-center">
                <Icon name="Search" size={30} className="mx-auto text-slate-600" />
                <p className="mt-3 text-[13px] text-slate-400 leading-relaxed">
                  لا نتائج مطابقة لـ«{activeQuery}». جرّب كلمات أقل أو صياغة أخرى — البحث دلالي ويفهم المرادفات.
                </p>
              </div>
            )}

            {/* النتائج */}
            <ol className="mt-5 space-y-6 list-none p-0">
              {results.slice(0, visibleCount).map((r) => (
                <li key={r.url}>
                  <article>
                    <div className="flex items-center gap-2">
                      <Favicon host={r.host} />
                      <span className="text-[12px] font-semibold text-slate-300 truncate">{r.host}</span>
                      {!!r.via && <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-white/[0.06] text-slate-400">{ENGINE_LABELS[r.via] || r.via}</span>}
                      {!!r.publishedDate && <span className="text-[10.5px] text-slate-600 truncate">{String(r.publishedDate).slice(0, 25)}</span>}
                    </div>
                    <h3 className="mt-1.5 text-[17px] leading-snug font-semibold">
                      <a href={r.url} target="_blank" rel="noopener noreferrer" className="text-sky-300 hover:underline underline-offset-4">
                        {r.title}
                      </a>
                    </h3>
                    <p dir="ltr" className="mt-0.5 text-left text-[11px] text-slate-600 truncate">{r.url}</p>
                    {!!r.snippet && <p className="mt-1 text-[13px] leading-7 text-slate-400">{r.snippet}</p>}
                  </article>
                </li>
              ))}
            </ol>
            {visibleCount < results.length && (
              <div className="mt-7 text-center">
                <button
                  type="button"
                  onClick={() => setVisibleCount((c) => c + 20)}
                  className="min-h-[46px] px-6 rounded-full glass text-[13px] font-bold text-slate-200 hover:text-white hover:border-indigo-400/40 transition-colors"
                >
                  عرض المزيد من النتائج ({results.length - visibleCount} متبقية)
                </button>
              </div>
            )}

            {/* البحث العميق: أفضل المصادر المتصفحَة */}
            {!!deepError && (
              <div className="mt-6 rounded-2xl border border-amber-400/25 bg-amber-500/[0.08] p-4 text-[13px] leading-relaxed text-amber-100" role="alert">
                {deepError}
              </div>
            )}
            {!!deepResult && (
              <section aria-label="البحث العميق" className="mt-8 rounded-2xl glass p-4">
                <h2 className="text-[15px] font-extrabold text-white flex items-center gap-2">
                  <Icon name="Brain" size={17} className="text-indigo-300" />
                  البحث العميق — أفضل المصادر المتصفحَة
                </h2>
                <p className="mt-1.5 text-[12px] leading-relaxed text-slate-400">
                  {deepResult.coverageText || ''}
                  {typeof deepResult.candidateCount === 'number' && ` (من ${deepResult.candidateCount} مرشحًا)`}
                </p>
                {!!agentTrace.length && (
                  <ul className="mt-2.5 space-y-1 list-none p-0" aria-label="خطوات تصفح النموذج">
                    {agentTrace.map((line, i) => (
                      <li key={`${i}-${line}`} className="text-[11.5px] leading-relaxed text-slate-500 flex items-start gap-1.5">
                        <Icon name="Search" size={12} className="mt-0.5 shrink-0 text-indigo-300" />
                        <span>{line}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {!!deepResult.answer && (
                  <p className="mt-3 rounded-xl bg-black/25 border border-white/[0.07] p-3.5 text-[13px] leading-7 text-slate-200 whitespace-pre-wrap">
                    {deepResult.answer}
                  </p>
                )}
                <ol className="mt-3 space-y-2 list-none p-0">
                  {(deepResult.sources || []).map((s, i) => (
                    <li key={s.url} className="flex items-start gap-2.5">
                      <span className="mt-0.5 w-6 h-6 rounded-full grad-primary text-white text-[11px] font-black flex items-center justify-center shrink-0">{i + 1}</span>
                      <div className="min-w-0 flex-1">
                        <a href={s.url} target="_blank" rel="noopener noreferrer" className="text-[13.5px] font-semibold text-sky-300 hover:underline underline-offset-4 leading-snug block">
                          {s.title}
                        </a>
                        <span className="text-[11px] text-slate-500">{s.host}</span>
                      </div>
                    </li>
                  ))}
                </ol>
                <details className="mt-4">
                  <summary className="cursor-pointer text-[12.5px] font-bold text-indigo-200 hover:text-white transition-colors py-2">
                    نصوص الصفحات الكاملة التي بُني عليها التحقق
                  </summary>
                  <pre className="mt-2 max-h-96 overflow-y-auto scroll-thin whitespace-pre-wrap rounded-xl bg-black/30 border border-white/[0.07] p-3.5 text-[11.5px] leading-relaxed text-slate-300">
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
