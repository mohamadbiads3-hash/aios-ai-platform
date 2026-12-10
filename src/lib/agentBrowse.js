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
import { fetchUrlText, normAr } from '../weblive.js'
import { sanitizeSearchQuery } from './searchEngine.js'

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
  // إجابة نثرية باستشهادات مرقمة من نموذج فتح صفحات فعلًا
  if (/\[\d+\]/.test(raw) && raw.length > 60) {
    return { action: 'finish', query: '', url: '', answer: raw }
  }
  // رد قصير يحوي رابطًا فقط: يُعامل كاختيار فتح له (الحلقة تتحقق منه ضد النتائج)
  if (urlMatch && raw.length < 300) {
    return { action: 'open', query: '', url: urlMatch[0].replace(/[.,;:]+$/, ''), answer: '' }
  }
  return null
}

/** معرّف محرك جوجل التجريبي المعلن رسميًا في وثائق Programmable Search (بحث ويب كامل). */
const GOOGLE_DEMO_CX = '000888210889775888983:3gepro1fol8'
let cseLoadPromise = null

async function ensureCseScript(cx) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false
  if (window.google?.search?.cse?.element?.go) return true
  if (cseLoadPromise) return cseLoadPromise
  cseLoadPromise = new Promise((resolve) => {
    let done = false
    const finish = (v) => { if (!done) { done = true; resolve(v) } }
    try {
      const prev = window.__gcse || {}
      window.__gcse = { ...prev, callback: () => finish(true) }
    } catch { /* ignore */ }
    const s = document.createElement('script')
    s.id = 'aios-cse-element'
    s.async = true
    s.src = `https://cse.google.com/cse.js?cx=${encodeURIComponent(cx)}`
    s.onload = () => setTimeout(() => finish(!!window.google?.search?.cse?.element?.go), 600)
    s.onerror = () => finish(false)
    setTimeout(() => finish(!!window.google?.search?.cse?.element?.go), 15000)
    document.head.appendChild(s)
  })
  return cseLoadPromise
}

function cseContainer() {
  let box = document.getElementById('aios-cse-box')
  if (!box) {
    box = document.createElement('div')
    box.id = 'aios-cse-box'
    box.className = 'gcse-searchresults-only'
    box.style.cssText = 'position:absolute;left:-9999px;top:-9999px;width:900px;height:10px;overflow:hidden'
    document.body.appendChild(box)
  }
  return box
}

/**
 * بحث Google عبر العنصر الرسمي المضمّن داخل الصفحة نفسها: يُحمّل cse.js
 * بمعرّف المحرك (CX المستخدم إن ضُبط وإلا التجريبي الرسمي)، يطلق الاستعلام،
 * ويقرأ روابط النتائج من DOM العنصر — بلا كشط لصفحات بحث جوجل المحجوبة.
 */
export async function googleCseDomSearch(q, { signal, googleCseCx } = {}) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return []
  const term = sanitizeSearchQuery(q)
  if (!term) return []
  const cx = String(googleCseCx || '').trim() || GOOGLE_DEMO_CX
  const loaded = await ensureCseScript(cx).catch(() => false)
  if (!loaded || signal?.aborted) return []
  const box = cseContainer()
  let lastGoAt = 0
  const deadline = Date.now() + 12000
  while (Date.now() < deadline) {
    if (signal?.aborted) return []
    if (Date.now() - lastGoAt > 900) {
      try { window.google?.search?.cse?.element?.go('searchresults-only', { query: term }) } catch { /* العنصر لم يُحلَّل بعد */ }
      lastGoAt = Date.now()
    }
    const anchors = [...box.querySelectorAll('a.gs-title')]
    if (anchors.length >= 2) {
      const seen = new Set()
      const out = []
      for (const a of anchors) {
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
      if (out.length) return out
    }
    // eslint-disable-next-line no-await-in-loop
    await new Promise((r) => setTimeout(r, 600))
  }
  return []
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
  const [domItems, cseSettled, newsSettled] = await Promise.all([
    googleCseDomSearch(term, { signal, googleCseCx }).catch(() => []),
    fetchEngine('googlecse').then((v) => ({ ok: true, v })).catch(() => ({ ok: false, v: [] })),
    fetchEngine('googlenews').then((v) => ({ ok: true, v })).catch(() => ({ ok: false, v: [] })),
  ])
  const seen = new Set()
  const out = []
  for (const list of [domItems, cseSettled.v, newsSettled.v]) {
    for (const it of list || []) {
      if (!it?.url || !/^https?:\/\//i.test(it.url)) continue
      const key = it.url.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      out.push(it)
    }
  }
  return out
}

async function callModel(askModel, sys, usr, timeoutMs = 45000) {
  return Promise.race([
    askModel(sys, usr),
    new Promise((_, reject) => {
      const timer = setTimeout(() => reject(new Error('agent-model-timeout')), timeoutMs)
      try { timer?.unref?.() } catch { /* متصفح: مؤقت رقمي بلا unref */ }
    }),
  ])
}

const AGENT_SYSTEM = `أنت وكيل بحث يتصفح الويب بنفسه عبر أدوات نظام تمنحك نتائج بحث وصفحات مفتوحة.
أجب دائمًا بـ JSON واحد فقط دون أي شرح خارجه، بأحد الأشكال:
{"action":"search","query":"استعلام بحث قصير بصياغة محرك بحث"}
{"action":"open","url":"الرابط الحرفي من آخر نتائج البحث المعروضة"}
{"action":"finish","answer":"إجابة كاملة بالعربية مستشهدة بأرقام الصفحات المفتوحة [1] [2] عند كل ادعاء"}
وإن تعذّر عليك JSON فاكتب سطرًا واحدًا فقط بإحدى الصيغ: «بحث: <الاستعلام>» أو «فتح: <الرابط>» أو «إجابة: <النص>».
قواعد صارمة:
- لا تخترع روابط أبدًا: الفتح فقط لروابط ظهرت حرفيًا في آخر نتائج البحث.
- ابحث بلغات وصياغات متنوعة عند الحاجة (عربي/إنجليزي، مرادفات، أسماء رسمية).
- افتح المصادر الأصلية والرسمية أولًا، وقارن بين الصفحات عند التعارض.
- لا تنهِ قبل فتح صفحة واحدة على الأقل تقرأها فعليًا.
- إجابتك النهائية من الصفحات المفتوحة فقط، مع استشهاد [رقم] لكل معلومة.`

/**
 * حلقة التصفح الذاتي. يعيد { answer, notes, sources, visitedCount, searches }
 * حيث sources هي الصفحات المفتوحة فعليًا فقط، أو null عند تعذر النموذج/عدم فتح شيء.
 */
export async function agentBrowseSearch(query, { askModel, signal, onStep, maxSteps = 10, maxSearches = 4, maxOpens = 5, googleCseCx } = {}) {
  if (typeof askModel !== 'function') return null
  const question = sanitizeSearchQuery(query)
  if (!question) return null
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

  for (let stepIdx = 0; stepIdx < maxSteps && !answer; stepIdx += 1) {
    if (signal?.aborted) return null
    const visitedText = visited.length
      ? visited.map((v, i) => `[${i + 1}] ${v.title} (${v.url})\n${v.text.slice(0, 2500)}`).join('\n\n')
      : '(لم تُفتح أي صفحة بعد)'
    const resultsText = lastResults.length
      ? lastResults.map((r, i) => `${i + 1}. [${r.host}] ${r.title} — ${r.snippet.slice(0, 150)}\n   ${r.url}`).join('\n')
      : '(لا نتائج بحث حالية — ابحث أولًا)'
    const usr = `السؤال: ${question}\n\nعمليات بحث سابقة: ${searchesDone.join(' | ') || 'لا شيء'}\n\nالصفحات المفتوحة والمقروءة:\n${visitedText}\n\nآخر نتائج البحث المرشحة للفتح:\n${resultsText}\n\n${feedback ? `ملاحظة تنفيذية: ${feedback}\n` : ''}اختر الخطوة التالية بـJSON واحد فقط.`
    let action = null
    try {
      // eslint-disable-next-line no-await-in-loop
      const text = await callModel(askModel, AGENT_SYSTEM, usr, 45000)
      action = parseAgentAction(text)
    } catch (e) {
      if (signal?.aborted) return null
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
      answer = action.answer
      break
    }

    if (action.action === 'search') {
      const q2 = sanitizeSearchQuery(action.query)
      if (!q2) { feedback = 'استعلام البحث فارغ. اكتب استعلامًا محددًا.'; continue }
      if (searches >= maxSearches) { feedback = `بلغت حد البحث (${maxSearches}). افتح من النتائج الحالية أو أنهِ بـfinish.`; continue }
      if (searchesDone.some((s) => normAr(s) === normAr(q2))) { feedback = 'كررت نفس الاستعلام. جرّب صياغة أو زاوية مختلفة.'; continue }
      searches += 1
      searchesDone.push(q2)
      step(`بحثتُ (بقرار النموذج) عن: ${q2}`)
      // eslint-disable-next-line no-await-in-loop
      lastResults = await searchWebRaw(q2, signal, googleCseCx).catch(() => [])
      presented.clear()
      for (const r of lastResults.slice(0, 30)) presented.set(r.url.toLowerCase(), r)
      lastResults = lastResults.slice(0, 30)
      step(`وجدت ${lastResults.length} نتيجة — أقرأ العناوين لاختيار ما أفتحه`)
      feedback = lastResults.length ? '' : 'البحث لم يعد نتائج؛ جرّب صياغة أخرى.'
      continue
    }

    // action === 'open'
    const known = presented.get(String(action.url || '').trim().toLowerCase())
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
    openedUrls.add(known.url.toLowerCase())
    visited.push({
      url: known.url,
      title: String(page.title || known.title || known.host),
      host: known.host,
      text: String(page.notes).slice(0, 9000),
    })
    feedback = ''
  }

  if (!visited.length) return null
  if (!answer) {
    // توليف نهائي واحد من الصفحات المفتوحة فقط (عند نفاد الخطوات أو إنهاء فارغ)
    try {
      const visitedText = visited.map((v, i) => `[${i + 1}] ${v.title} (${v.url})\n${v.text.slice(0, 3000)}`).join('\n\n')
      const text = await callModel(
        askModel,
        'أنت باحث. أجب عن السؤال من الصفحات المفتوحة التالية فقط، مستشهدًا بأرقامها [1] [2] عند كل ادعاء، وصارح بما لا تغطيه الصفحات. لا تخترع أي معلومة أو رابط.',
        `السؤال: ${question}\n\nالصفحات المفتوحة:\n${visitedText}\n\nأعد الإجابة النهائية فقط.`,
        45000,
      )
      answer = String(text || '').trim()
    } catch { /* answer يبقى فارغًا وسيعرض العميل النصوص نفسها */ }
  }

  return {
    answer,
    notes: visited.map((v, i) => `[${i + 1}] ${v.title} (${v.url})\n${v.text.slice(0, 3000)}`).join('\n\n'),
    sources: visited.map((v) => ({ title: v.title, url: v.url, host: v.host })),
    visitedCount: visited.length,
    searches,
  }
}
