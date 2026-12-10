/**
 * وكيل تصفح ذاتي عبر Google فقط: النموذج نفسه (محلي Ollama أو سحابي بمفتاح
 * المستخدم) يقرر متى يبحث، وبأي استعلام، وأي رابط يفتح — والنظام ينفّذ فقط:
 *   بحث Google ← عرض النتائج على النموذج ← فتح الصفحة وقراءة نصها الكامل
 *   ← تكرار حتى يقرر النموذج الإنهاء بإجابة مستشهدة بالصفحات المفتوحة فقط.
 * أداة البحث هنا Google حصرًا بثلاث قنوات رسمية:
 * 1) عنصر Programmable Search داخل الصفحة نفسها (يعمل من المتصفح بلا مفتاح
 *    بمعرّف جوجل التجريبي المعلن في وثائقها، أو بمعرّف المستخدم CX إن ضبطه)،
 * 2) Custom Search JSON API بمفتاح الخادم GOOGLE_CSE_API_KEY/CX إن ضُبط،
 * 3) أخبار Google RSS خادميًا.
 * جلب google.com/search مباشرة محجوب آليًا (صفحة إعادة توجيه JS بلا نتائج —
 * مُتحقق منه حيًّا في كل الصيغ) وباك-إند العنصر يتطلب توكن جلسة، فلا يُكشط.
 * لا تُقبل روابط مختلقة: الفتح مقيد بما ظهر في نتائج بحث الوكيل نفسه،
 * والمصادر المعروضة هي الصفحات المفتوحة والمقروءة فعليًا حصرًا.
 */
import { http } from './http.js'
import { fetchUrlText, normAr, keywordTokens } from '../weblive.js'
import { sanitizeSearchQuery, conceptCoverageScore, extractEvidence } from './searchEngine.js'

function apiBase() {
  return globalThis.__AIOS_API_BASE__ ?? (typeof location !== 'undefined' ? location.origin : 'http://127.0.0.1:8787')
}

function hostOf(url) {
  try { return new URL(String(url || '')).hostname.replace(/^www\./, '') } catch { return '' }
}

/**
 * يحلّل رد النموذج إلى إجراء منظم (search/open/finish) أو null.
 * متسامح مع النماذج المحلية الضعيفة: JSON (بقيم عربية أيضًا) أو صيغ نصية
 * مثل «بحث: ...» و«فتح https://...» — والتحقق من الرابط يتم في الحلقة نفسها.
 */
export function parseAgentAction(text) {
  const raw = String(text || '').trim()
  if (!raw) return null
  const m = raw.match(/\{[\s\S]*\}/)
  if (m) {
    try {
      const j = JSON.parse(m[0])
      let action = String(j?.action || '').trim().toLowerCase()
      if (action === 'بحث') action = 'search'
      else if (action === 'فتح' || action === 'افتح') action = 'open'
      else if (action === 'إنهاء' || action === 'انهاء' || action === 'إجابة') action = 'finish'
      if (['search', 'open', 'finish'].includes(action)) {
        return {
          action,
          query: String(j.query || j.q || '').trim(),
          url: String(j.url || '').trim(),
          answer: String(j.answer || '').trim(),
        }
      }
    } catch { /* جرّب الصيغ النصية أدناه */ }
  }
  const urlMatch = raw.match(/https?:\/\/[^\s"'<>)\]}]+/)
  if (/(?:open|فتح|افتح|رابط)/i.test(raw) && urlMatch) {
    return { action: 'open', query: '', url: urlMatch[0].replace(/[.,;:]+$/, ''), answer: '' }
  }
  const searchM = raw.match(/(?:search|بحث)\s*[:：]\s*(.+)/i)
  if (searchM && !/https?:\/\//.test(searchM[1])) {
    return { action: 'search', query: searchM[1].trim().slice(0, 200), url: '', answer: '' }
  }
  // نثر عربي شائع من النماذج المحلية: «سأبحث عن ...»
  const proseSearch = raw.match(/(?:سأبحث|سابحث|ابحث|بحث)\s+(?:الآن\s+|أيضًا\s+|أيضا\s+)?(?:عن\s+)?([^\n]{3,200})/i)
  if (proseSearch && !urlMatch) {
    return { action: 'search', query: proseSearch[1].replace(/[.!؟]+$/, '').trim().slice(0, 200), url: '', answer: '' }
  }
  const finishM = raw.match(/(?:finish|إنهاء|انهاء|إجابة)\s*[:：]\s*([\s\S]+)/i)
  if (finishM) {
    return { action: 'finish', query: '', url: '', answer: finishM[1].trim() }
  }
  // أي رابط في الرد بلا سياق بحث: مرشح فتح (الحلقة تتحقق منه ضد النتائج المعروضة)
  // — النماذج المحلية تكتب فقرات شرح مع الرابط بلا كلمة «افتح» ولا قصر طول.
  if (urlMatch && !/^\s*(?:fit|إجابة|إجابه|finish|answer)\b/i.test(raw)) {
    return { action: 'open', query: '', url: urlMatch[0].replace(/[.,;:]+$/, ''), answer: '' }
  }
  // إجابة نثرية باستشهادات مرقمة من نموذج فتح صفحات فعلًا
  if (/\[\d+\]/.test(raw) && raw.length > 60) {
    return { action: 'finish', query: '', url: '', answer: raw }
  }
  return null
}

/**
 * تحميل عنصر Google CSE بالواجهة الحديثة الموثقة حيًّا في المتصفح:
 * التحليل التلقائي للوسوم (gcse:*) لم يعد يُسجّل عناصر، والطريق العامل هو
 * google.search.cse.element.render({divContainer, tag:'searchresults-only'})
 * ثم getElement(<الاسم المسجل searchresults-only<N>).execute(query)،
 * والنتائج تُرندر DOM داخليًا (a.gs-title) قابلًا للقراءة — مُتحقق منه حيًّا.
 * السكربت يُحمّل CX واحدًا لكل صفحة؛ تغييره لاحقًا يتطلب تحديث الصفحة.
 */
export const GOOGLE_DEMO_CX = '000888210889775888983:3gepro1fol8'
let cseState = null

function cseApi() {
  try { return window.google?.search?.cse?.element || null } catch { return null }
}

function registeredCseNames(api) {
  try {
    const all = api?.getAllElements?.()
    if (all && typeof all === 'object') return Object.keys(all)
  } catch { /* ignore */ }
  return []
}

async function loadCseScript(cx) {
  if (cseApi()?.render) return true
  return new Promise((resolve) => {
    let done = false
    const finish = (v) => { if (!done) { done = true; resolve(v) } }
    try {
      const prev = window.__gcse || {}
      window.__gcse = { ...prev, callback: () => finish(!!cseApi()?.render) }
    } catch { /* ignore */ }
    const s = document.createElement('script')
    s.id = 'aios-cse-element'
    s.async = true
    s.src = `https://cse.google.com/cse.js?cx=${encodeURIComponent(cx)}`
    s.onload = () => setTimeout(() => finish(!!cseApi()?.render), 500)
    s.onerror = () => finish(false)
    setTimeout(() => finish(!!cseApi()?.render), 15000)
    document.head.appendChild(s)
  })
}

/** حاوية مخفية + عنصر searchresults-only مُرندر — يُنشأ مرة واحدة لكل صفحة.
 *  الحاوية يجب أن تحمل كلاس gcse-searchresults-only وتُوجد قبل تحميل السكربت:
 *  اكتشاف حيًّا أن render() لا يُسجّل أي عنصر لحاوية أُنشئت بعد التحميل أو بلا الكلاس. */
async function ensureCseControl(cx) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null
  if (cseState?.promise) return cseState.promise
  const promise = (async () => {
    let box = document.getElementById('aios-cse-box')
    if (!box) {
      // غلاف خارج الشاشة مقصوص الارتفاع: جوجل قد يصفّر position/left للحاوية
      // المدّعاة نفسها (شوهِدت تغطي الصفحة)، فلا يُترك لها أي منفذ بصري.
      const wrap = document.createElement('div')
      wrap.id = 'aios-cse-wrap'
      wrap.setAttribute('aria-hidden', 'true')
      wrap.style.cssText = 'position:fixed;left:-9999px;top:-9999px;width:900px;height:0;overflow:hidden;pointer-events:none'
      document.body.appendChild(wrap)
      box = document.createElement('div')
      box.id = 'aios-cse-box'
      box.className = 'gcse-searchresults-only'
      box.setAttribute('aria-hidden', 'true')
      box.style.cssText = 'width:900px;background:#fff'
      wrap.appendChild(box)
    }
    const loaded = await loadCseScript(cx).catch(() => false)
    if (!loaded) return null
    const api = cseApi()
    if (!api?.render) return null
    const before = new Set(registeredCseNames(api))
    try { api.render({ divContainer: box, tag: 'searchresults-only' }) } catch { /* رُندر مسبقًا */ }
    let names = registeredCseNames(api).filter((n) => n.startsWith('searchresults-only'))
    let elName = names.find((n) => !before.has(n)) || names[names.length - 1] || ''
    let el = null
    try { el = elName ? api.getElement(elName) : null } catch { el = null }
    // التسجيل قد يتأخر ثوانٍ (بطء شبكة/باك-إند جوجل): محاولات متكررة حتى ~10 ثوانٍ
    for (let attempt = 0; attempt < 4 && !el?.execute; attempt += 1) {
      // eslint-disable-next-line no-await-in-loop
      await new Promise((r) => setTimeout(r, 2500))
      try { api.render({ divContainer: box, tag: 'searchresults-only' }) } catch { /* ignore */ }
      names = registeredCseNames(api).filter((n) => n.startsWith('searchresults-only'))
      elName = names.find((n) => !before.has(n)) || names[names.length - 1] || elName
      try { el = elName ? api.getElement(elName) : null } catch { el = null }
    }
    if (!el?.execute) return null
    return { box, elName, el, api }
  })()
  cseState = { promise }
  const settled = await promise
  if (!settled) cseState = null
  return settled
}

export function readCseAnchors(box) {
  const seen = new Set()
  const out = []
  for (const a of [...box.querySelectorAll('a.gs-title')]) {
    const url = a.href || ''
    if (!/^https?:\/\//i.test(url)) continue
    const key = url.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    const resEl = a.closest('.gsc-result') || a.parentElement
    out.push({
      title: (a.textContent || '').trim().slice(0, 220),
      url,
      snippet: (resEl?.querySelector('.gs-snippet')?.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 420),
      host: hostOf(url),
      via: 'googlecse-dom',
    })
  }
  return out
}

/**
 * بحث Google عبر العنصر الرسمي المضمّن بالواجهة الحديثة (render+execute):
 * يُطلق الاستعلام على العنصر المُرندر ويقرأ روابط النتائج من DOM نفسه.
 */
export async function googleCseDomSearch(q, { signal, googleCseCx } = {}) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return []
  const term = sanitizeSearchQuery(q)
  if (!term) return []
  const cx = String(googleCseCx || '').trim() || GOOGLE_DEMO_CX
  const ctl = await ensureCseControl(cx).catch(() => null)
  if (!ctl || signal?.aborted) return []
  const prevSig = readCseAnchors(ctl.box).slice(0, 5).map((x) => x.url).join('|')
  try { ctl.el.clearAllResults?.() } catch { /* ignore */ }
  let executedAt = Date.now()
  try { ctl.el.execute(term) } catch { return [] }
  const deadline = Date.now() + 45000
  let reExecuted = false
  while (Date.now() < deadline) {
    if (signal?.aborted) return []
    const items = readCseAnchors(ctl.box)
    const sig = items.slice(0, 5).map((x) => x.url).join('|')
    if (items.length >= 2 && (sig !== prevSig || Date.now() - executedAt > 10000)) return items.slice(0, 20)
    if (!items.length && !reExecuted && Date.now() - executedAt > 18000) {
      reExecuted = true
      executedAt = Date.now()
      try { ctl.el.execute(term) } catch { /* ignore */ }
    }
    // eslint-disable-next-line no-await-in-loop
    await new Promise((r) => setTimeout(r, 600))
  }
  return readCseAnchors(ctl.box).slice(0, 20)
}

/** مفتاح Google Custom Search API الاختياري: يُحفظ في متصفح المستخدم فقط. */
function storedGoogleCseApiKey() {
  try { return String(localStorage.getItem('aios_google_cse_key_v1') || '').trim() } catch { return '' }
}

/** بحث Google JSON API الرسمي بمفتاح المستخدم وCX المضبوط (عند توفرهما). */
async function googleCseApiSearch(term, cx, signal) {
  const apiKey = storedGoogleCseApiKey()
  const engineId = String(cx || '').trim()
  if (!apiKey || !engineId) return []
  const url = `https://www.googleapis.com/customsearch/v1?key=${encodeURIComponent(apiKey)}&cx=${encodeURIComponent(engineId)}&q=${encodeURIComponent(term)}&num=10&hl=ar`
  const res = await http.fetch(url, { signal, timeoutMs: 15000 })
  if (!res || res.status < 200 || res.status >= 300) return []
  let data = null
  try { data = typeof res.body === 'string' ? JSON.parse(res.body) : res.body } catch { return [] }
  const items = Array.isArray(data?.items) ? data.items : []
  return items.map((it) => ({
    title: String(it.title || it.link || ''),
    url: String(it.link || ''),
    snippet: String(it.snippet || ''),
    host: hostOf(it.link || ''),
    via: 'googlecse-key',
  })).filter((it) => /^https?:\/\//i.test(it.url))
}

/** أداة بحث الوكيل: Google فقط — عنصر CSE المضمّن + CSE API (إن ضُبط مفتاحه) + أخبار Google. */
async function searchWebRaw(q, signal, googleCseCx) {
  const term = sanitizeSearchQuery(q)
  if (!term) return []
  const fetchEngine = async (engine) => {
    const data = await http.getJSON(
      `${apiBase()}/api/search?q=${encodeURIComponent(term)}&engine=${engine}&lang=ar`,
      { signal, timeoutMs: 30000 },
    )
    return (Array.isArray(data?.items) ? data.items : []).map((it) => ({
      title: String(it.title || it.url || ''),
      url: String(it.url || ''),
      snippet: String(it.snippet || ''),
      host: String(it.host || hostOf(it.url || '')),
      via: it.via || engine,
    })).filter((it) => /^https?:\/\//i.test(it.url))
  }
  const domP = googleCseDomSearch(term, { signal, googleCseCx }).catch(() => [])
  const [cseSettled, cseClientSettled, newsSettled] = await Promise.all([
    fetchEngine('googlecse').then((v) => ({ ok: true, v })).catch(() => ({ ok: false, v: [] })),
    googleCseApiSearch(term, googleCseCx, signal).then((v) => ({ ok: true, v })).catch(() => ({ ok: false, v: [] })),
    fetchEngine('googlenews').then((v) => ({ ok: true, v })).catch(() => ({ ok: false, v: [] })),
  ])
  // DOM جوجل قد يتأخر عشرات الثوانٍ على بعض الشبكات: إن أعادت المحركات السريعة
  // نتائج لا ننتظره، وإن كانت فارغة ننتظره كاملًا (هو أملنا الوحيد غالبًا).
  let domItems = await Promise.race([
    domP,
    new Promise((r) => setTimeout(() => r([]), 12000)),
  ])
  if (!domItems.length && !cseSettled.v.length && !cseClientSettled.v.length && !newsSettled.v.length && !signal?.aborted) {
    domItems = await domP.catch(() => [])
  }
  const seen = new Set()
  const out = []
  const isNewsStubUrl = (u) => { try { return new URL(u).hostname === 'news.google.com' } catch { return false } }
  for (const list of [domItems, cseClientSettled.v, cseSettled.v, newsSettled.v]) {
    for (const it of list || []) {
      if (!it?.url || !/^https?:\/\//i.test(it.url)) continue
      const key = it.url.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      out.push(it)
    }
  }
  // روابط news.google.com التحويلية قشرية لا تُجلب: تُحذف عندما توجد بدائل
  // مباشرة، وتبقى إن كانت وحدها (أفضل من صفر نتائج) أو عند قصد إخباري.
  const newsyTerm = /أخبار|اخبار|عاجل|اليوم|آخر|اخر|أحدث|احدث|latest|breaking|news|today/i.test(term)
  const directOut = out.filter((it) => !isNewsStubUrl(it.url))
  const merged = (!newsyTerm && directOut.length) ? directOut : out
  // إعادة ترتيب خفيفة بمفاهيم الاستعلام نفسه: ما يطابق كلمات بحث النموذج
  // يتقدم (يساعد النماذج الضعيفة على اختيار الفتح الصحيح)، مع بقاء Google أولًا.
  const toks = keywordTokens(term)
  if (toks.length && merged.length > 1) {
    return merged
      .map((it, i) => ({
        it,
        s: conceptCoverageScore(`${it.title} ${it.snippet}`, toks) * 1.5
          + ((it.via === 'googlecse-dom' || it.via === 'googlecse' || it.via === 'googlecse-key') ? 0.35 : 0)
          // روابط أخبار جوجل التحويلية لا تُجلب صفحاتها فعليًا: تتأخر خلف الروابط المباشرة لغير الأخبار
          + (!newsyTerm && (it.via === 'googlenews' || it.via === 'bingnews') ? -0.35 : 0)
          - i * 0.01,
      }))
      .sort((a, b) => b.s - a.s)
      .map((x) => x.it)
  }
  return merged
}

async function callModel(askModel, sys, usr, timeoutMs = 45000, outerSignal) {
  const ctl = new AbortController()
  const onOuter = () => { try { ctl.abort() } catch { /* ignore */ } }
  if (outerSignal) {
    if (outerSignal.aborted) onOuter()
    else { try { outerSignal.addEventListener?.('abort', onOuter, { once: true }) } catch { /* ignore */ } }
  }
  let timer = null
  const timeoutP = new Promise((_, reject) => {
    timer = setTimeout(() => {
      try { ctl.abort() } catch { /* ignore */ }
      reject(new Error('agent-model-timeout'))
    }, timeoutMs)
    try { timer?.unref?.() } catch { /* متصفح: مؤقت رقمي بلا unref */ }
  })
  try {
    // الإشارة تُلغي طلب النموذج فعليًا عند المهلة (يحرر وحدة المعالجة المحلية
    // من توليد يتيم يحجز النموذج للنداءات التالية)؛ والسباق احتياطي لمن يتجاهلها.
    return await Promise.race([askModel(sys, usr, ctl.signal), timeoutP])
  } finally {
    if (timer) clearTimeout(timer)
    try { outerSignal?.removeEventListener?.('abort', onOuter) } catch { /* ignore */ }
  }
}

const AGENT_SYSTEM = `أنت وكيل بحث يتصفح الويب بنفسه عبر أدوات نظام تمنحك نتائج بحث وصفحات مفتوحة.
أجب دائمًا بـ JSON واحد فقط دون أي شرح خارجه، بأحد الأشكال:
{"action":"search","query":"استعلام بحث قصير بصياغة محرك بحث"}
{"action":"open","url":"الرابط الحرفي من آخر نتائج البحث المعروضة"}
{"action":"finish","answer":"إجابة كاملة بالعربية مستشهدة بأرقام الصفحات المفتوحة [1] [2] عند كل ادعاء"}
مثال: إن ظهرت نتائج جاهزة وأقربها مقال السؤال نفسه افتح رابطه مباشرة: {"action":"open","url":"https://..."}
وإن تعذّر عليك JSON فاكتب سطرًا واحدًا فقط بإحدى الصيغ: «بحث: <الاستعلام>» أو «فتح: <الرابط>» أو «إجابة: <النص>».
قواعد صارمة:
- لا تخترع روابط أبدًا: الفتح فقط لروابط ظهرت حرفيًا في آخر نتائج البحث (انسخ الرابط كما هو تمامًا).
- إن وُجدت نتائج بحث جاهزة افتح أقربها للسؤال مباشرة بدل بحث جديد مكرر.
- ابحث بلغات وصياغات متنوعة عند الحاجة (عربي/إنجليزي، مرادفات، أسماء رسمية).
- افتح المصادر الأصلية والرسمية أولًا، وقارن بين الصفحات عند التعارض.
- لا تنهِ قبل فتح صفحة واحدة على الأقل تقرأها فعليًا.
- إجابتك النهائية من الصفحات المفتوحة فقط، مع استشهاد [رقم] لكل معلومة.`

/** مطابقة رابط اختاره النموذج مع نتائج البحث: حرفية أولًا ثم متسامحة
 *  (بروتوكول/www/شرطة أخيرة) — النماذج الضعيفة تنسخ الروابط بلا دقة كاملة. */
function findPresented(presented, rawUrl) {
  const t = String(rawUrl || '').trim().toLowerCase()
  if (!t) return null
  if (presented.has(t)) return presented.get(t)
  const norm = (u) => {
    try {
      const x = new URL(u)
      return `${x.hostname.replace(/^www\./, '')}${x.pathname.replace(/\/+$/, '')}`.toLowerCase()
    } catch { return '' }
  }
  const n = norm(t)
  if (!n) return null
  const hits = [...presented.values()].filter((r) => norm(r.url) === n)
  return hits.length === 1 ? hits[0] : null
}

/**
 * حلقة التصفح الذاتي. يعيد { answer, notes, sources, visitedCount, searches }
 * حيث sources هي الصفحات المفتوحة فعليًا فقط، أو null عند تعذر النموذج/عدم فتح شيء.
 */
export async function agentBrowseSearch(query, { askModel, signal, onStep, maxSteps = 10, maxSearches = 4, maxOpens = 5, googleCseCx, modelTimeoutMs = 60000 } = {}) {
  if (typeof askModel !== 'function') return null
  const question = sanitizeSearchQuery(query)
  if (!question) return null
  const qTokens = keywordTokens(question)
  // النماذج المحلية أبطأ وأضعف التزامًا: سياق أصغر يقلل المهلات والأخطاء
  const slimLocal = modelTimeoutMs >= 90000
  const resultsLimit = slimLocal ? 12 : 30
  const evidenceChars = slimLocal ? 700 : 1200
  const visited = []
  const openedUrls = new Set()
  const presented = new Map()
  const searchesDone = []
  let lastResults = []
  let searches = 0
  let badResponses = 0
  let feedback = ''
  let answer = ''
  const step = (line, host) => { try { onStep?.(line, host) } catch { /* ignore */ } }
  const evidenceOf = (v, maxChars = evidenceChars) => extractEvidence(v.text, qTokens, [], maxChars)
  const presentResults = (list) => {
    // تراكمي: نتائج التمهيد تبقى قابلة للفتح حتى بعد بحث النموذج اللاحق
    for (const r of list.slice(0, resultsLimit)) presented.set(r.url.toLowerCase(), r)
    while (presented.size > 40) presented.delete(presented.keys().next().value)
    return list.slice(0, resultsLimit)
  }

  // تمهيد: بحث Google أولي بصيغة السؤال نفسه قبل أول قرار للنموذج، حتى النماذج
  // الضعيفة تبدأ من نتائج جاهزة تفتح منها مباشرة (لا يُحتسب من بحثات النموذج).
  if (!signal?.aborted) {
    try {
      const primed = await searchWebRaw(question, signal, googleCseCx).catch(() => [])
      if (primed.length) {
        searchesDone.push(question)
        lastResults = presentResults(primed)
        step(`بحثتُ في Google عن: ${question} — وجدت ${lastResults.length} نتيجة`)
        feedback = `لديك ${lastResults.length} نتيجة جاهزة في القائمة بالأسفل: افتح أقرب رابط مباشر بـ{"action":"open","url":"<الرابط>"} دون بحث جديد، إلا إن كانت كلها غير مناسبة.`
      }
    } catch { /* النموذج سيبحث بنفسه */ }
  }

  for (let stepIdx = 0; stepIdx < maxSteps && !answer; stepIdx += 1) {
    if (signal?.aborted) return null
    const visitedText = visited.length
      ? visited.map((v, i) => `[${i + 1}] ${v.title} (${v.url})\n${evidenceOf(v)}`).join('\n\n')
      : '(لم تُفتح أي صفحة بعد)'
    const resultsText = lastResults.length
      ? lastResults.map((r, i) => `${i + 1}. [${r.host}] ${r.title} — ${r.snippet.slice(0, 150)}\n   ${r.url}`).join('\n')
      : '(لا نتائج بحث حالية — ابحث أولًا)'
    const usr = `السؤال: ${question}\n\nعمليات بحث سابقة: ${searchesDone.join(' | ') || 'لا شيء'}\n\nالصفحات المفتوحة والمقروءة:\n${visitedText}\n\nآخر نتائج البحث المرشحة للفتح:\n${resultsText}\n\n${feedback ? `ملاحظة تنفيذية: ${feedback}\n` : ''}اختر الخطوة التالية بـJSON واحد فقط.`
    let action = null
    try {
      // eslint-disable-next-line no-await-in-loop
      const text = await callModel(askModel, AGENT_SYSTEM, usr, modelTimeoutMs, signal)
      action = parseAgentAction(text)
    } catch (e) {
      if (signal?.aborted) return null
      // تحديد معدل المزود: إعادة المحاولة تحرق الحصة — اقطع للتوليف/البديل فورًا
      if (/429|rate.?limit|too many|تجاوزت الحد|request.?limit/i.test(String(e?.message || ''))) break
      badResponses += 1
      feedback = `تعذّر استدعاء النموذج (${e?.message || 'خطأ'}). حاول خطوة أبسط أو أنهِ إن كانت لديك صفحات مفتوحة.`
      if (badResponses >= 3) break
      continue
    }
    if (!action) {
      badResponses += 1
      feedback = 'ردك السابق لم يكن إجراءً صالحًا. أعد الرد بـJSON واحد فقط كما في التعليمات: {"action":"search","query":"..."} أو {"action":"open","url":"..."} أو {"action":"finish","answer":"..."}.'
      if (badResponses >= 3) break
      // eslint-disable-next-line no-continue
      continue
    }
    badResponses = 0

    if (action.action === 'finish') {
      if (!visited.length) {
        feedback = 'لا يمكنك الإنهاء قبل فتح صفحة واحدة على الأقل وقراءتها.'
        continue
      }
      if (!String(action.answer || '').trim() || String(action.answer).trim().length < 20) {
        feedback = 'إجابتك النهائية فارغة أو قصيرة جدًا. اكتب إجابة كاملة من الصفحات المفتوحة مستشهدًا بأرقامها [1].'
        continue
      }
      answer = action.answer
      break
    }

    if (action.action === 'search') {
      const q2 = sanitizeSearchQuery(action.query)
      if (!q2) { feedback = 'استعلام البحث فارغ. اكتب استعلامًا محددًا.'; continue }
      if (searches >= maxSearches) { feedback = `بلغت حد البحث (${maxSearches}). افتح من النتائج الحالية أو أنهِ بـfinish.`; continue }
      // منع تكرار دلالي: تطبيع الرموز (تجريد واو العطف وكلمات السؤال) ثم تشابه مجموعات
      const DEDUP_STOP = new Set(['كم', 'عدد', 'ما', 'هو', 'هي', 'هل', 'في', 'من', 'الى', 'على', 'عن', 'ان', 'مع', 'بين', 'كان', 'يكون', 'هذا', 'هذه', 'ذلك', 'التي', 'الذي', 'اي', 'the', 'a', 'an', 'of', 'and', 'is', 'how', 'many', 'what'])
      const tokSet = (s) => new Set(keywordTokens(s).map((t) => t.replace(/^و(?=\S)/, '')).filter((t) => !DEDUP_STOP.has(t)))
      const isDupOf = searchesDone.find((s) => {
        if (normAr(s) === normAr(q2)) return true
        const a = tokSet(s); const b = tokSet(q2)
        if (!a.size || !b.size) return false
        let inter = 0
        for (const t of b) if (a.has(t)) inter += 1
        return inter / (a.size + b.size - inter) >= 0.7
      })
      if (isDupOf) {
        feedback = normAr(isDupOf) === normAr(question)
          ? `هذا الاستعلام نفسه الذي جلب النتائج الجاهزة أمامك. افتح أقرب رابط منها مباشرة بـ{"action":"open","url":"<الرابط>"} بدل بحث جديد.`
          : 'كررت نفس الاستعلام. جرّب صياغة أو زاوية مختلفة.'
        continue
      }
      // بحثان دون أي فتح والنتائج جاهزة: البحث الثالث محظور — افتح الآن قسرًا
      if (searches >= 2 && !visited.length && presented.size >= 3) {
        feedback = 'توقف عن البحث: لديك نتائج كافية معروضة. افتح الآن أحد روابطها مباشرة بـ{"action":"open","url":"<الرابط>"} — لا تقبل أي خطوة أخرى قبل الفتح.'
        continue
      }
      searches += 1
      searchesDone.push(q2)
      step(`بحثتُ (بقرار النموذج) عن: ${q2}`)
      // eslint-disable-next-line no-await-in-loop
      lastResults = await searchWebRaw(q2, signal, googleCseCx).catch(() => [])
      lastResults = presentResults(lastResults)
      step(`وجدت ${lastResults.length} نتيجة — أقرأ العناوين لاختيار ما أفتحه`)
      feedback = lastResults.length ? '' : 'البحث لم يعد نتائج؛ جرّب صياغة أخرى.'
      continue
    }

    // action === 'open'
    const known = findPresented(presented, action.url)
    if (!known) {
      feedback = 'الرابط المطلوب ليس من آخر نتائج البحث المعروضة. انسخ رابطه حرفيًا من القائمة.'
      continue
    }
    if (openedUrls.has(known.url.toLowerCase())) {
      feedback = 'فتحت هذا الرابط من قبل وقرأته. افتح رابطًا آخر أو أنهِ.'
      continue
    }
    if (visited.length >= maxOpens) {
      feedback = `بلغت حد الصفحات المفتوحة (${maxOpens}). أنهِ الإجابة الآن بـfinish.`
      continue
    }
    step(`فتحتُ ${known.host} — ${known.title}`, known.host)
    // eslint-disable-next-line no-await-in-loop
    const page = await fetchUrlText(known.url, { signal }).catch(() => null)
    if (!page?.notes) {
      feedback = 'تعذّر فتح الصفحة أو قراءتها. اختر رابطًا آخر.'
      step(`تعذّر فتح ${known.host} — أجرّب رابطًا آخر`, known.host)
      continue
    }
    // صفحة شبه فارغة (روابط أخبار جوجل التحويلية تعود عناوين بلا محتوى):
    // تُرفض ولا تُحتسب مقروءة حتى لا تُسمم التوليف النهائي.
    if (String(page.notes).replace(/\s+/g, ' ').trim().length < 250) {
      openedUrls.add(known.url.toLowerCase())
      const alts = [...presented.values()]
        .filter((r) => !openedUrls.has(r.url.toLowerCase()))
        .slice(0, 3)
        .map((r) => `${r.host}: ${r.url}`)
        .join(' | ')
      feedback = `الصفحة التي فتحتها عادت شبه فارغة بلا محتوى مقروء (رابط تحويلي غالبًا). افتح رابطًا مباشرًا آخر من النتائج الجاهزة${alts ? ` مثل: ${alts}` : ''} بدل بحث جديد.`
      step(`صفحة ${known.host} فارغة تقريبًا — أجرّب رابطًا آخر`, known.host)
      continue
    }
    openedUrls.add(known.url.toLowerCase())
    visited.push({
      url: known.url,
      title: String(page.title || known.title || known.host),
      host: known.host,
      text: String(page.notes).slice(0, 9000),
    })
    const ev = evidenceOf(visited[visited.length - 1], 500)
    feedback = ev ? `قرأت الصفحة. أبرز ما ورد فيها: ${ev}` : ''
  }

  if (!visited.length) return null
  if (!answer) {
    // توليف نهائي واحد من الصفحات المفتوحة فقط (عند نفاد الخطوات أو إنهاء فارغ)
    try {
      const visitedText = visited.map((v, i) => `[${i + 1}] ${v.title} (${v.url})\n${evidenceOf(v, slimLocal ? 1000 : 1600)}`).join('\n\n')
      const text = await callModel(
        askModel,
        'أنت باحث. أجب عن السؤال من الصفحات المفتوحة التالية فقط، مستشهدًا بأرقامها [1] [2] عند كل ادعاء، وصارح بما لا تغطيه الصفحات. لا تخترع أي معلومة أو رابط.',
        `السؤال: ${question}\n\nالصفحات المفتوحة:\n${visitedText}\n\nأعد الإجابة النهائية فقط.`,
        modelTimeoutMs,
        signal,
      )
      answer = String(text || '').trim()
    } catch { /* answer يبقى فارغًا وسيُبنى البديل المنظم أدناه */ }
  }
  // بديل أخير منظم: أدلة مستخرجة مرقمة بروابطها بدل تفريغ النصوص الخام
  if (!String(answer || '').trim() || String(answer).trim().length < 20) {
    answer = visited
      .map((v, i) => `**${i + 1}. [${v.title}](${v.url})** (${v.host})\n${evidenceOf(v, 900)}`)
      .join('\n\n')
  }

  return {
    answer,
    notes: visited.map((v, i) => `[${i + 1}] ${v.title} (${v.url})\n${v.text.slice(0, 3000)}`).join('\n\n'),
    evidence: visited.map((v) => ({ title: v.title, url: v.url, host: v.host, text: evidenceOf(v, 900) })),
    sources: visited.map((v) => ({ title: v.title, url: v.url, host: v.host })),
    visitedCount: visited.length,
    searches,
  }
}
