/**
 * الميزات الخارقة العشر مدمجة في المحادثة بصمت —
 * وكيل ذاتي، توأم رقمي للكمبيوتر، فيلم تعليمي من رابط، بناء ذاتي الإصلاح،
 * ذاكرة خارقة، نموذج شخصي، وضع صوتي، أفعال حية، استوديو إنتاج، ومساحة فريق.
 * تُستدعى من Chat بعد الأدوات الحتمية والتعليمية وقبل النموذج الرئيسي.
 */
import { splitLessonToScenes, srtFromScenes } from './educationLab.js'
import { fetchTopicImages } from './webImages.js'
import { encodeSharePayload, decodeSharePayload } from './shareLink.js'
import { generateWanFromChat } from './chatEducation.js'

const mem = new Map()
const store = {
  get(k, fb) {
    try {
      if (typeof localStorage !== 'undefined') {
        const v = localStorage.getItem(k)
        return v ? JSON.parse(v) : fb
      }
    } catch { /* ignore */ }
    return mem.has(k) ? mem.get(k) : fb
  },
  set(k, v) {
    mem.set(k, v)
    try { if (typeof localStorage !== 'undefined') localStorage.setItem(k, JSON.stringify(v)) } catch { /* quota */ }
  },
  del(k) {
    mem.delete(k)
    try { if (typeof localStorage !== 'undefined') localStorage.removeItem(k) } catch { /* ignore */ }
  },
}

const ROOM_KEY = 'aios_active_room_v1'
const STYLE_KEY = 'aios_personal_style_v1'

const normDigits = (s) => String(s || '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
const afterColon = (s) => { const i = String(s).indexOf(':'); return i >= 0 ? String(s).slice(i + 1).trim() : '' }
const afterFirstLine = (s) => { const i = String(s).indexOf('\n'); return i >= 0 ? String(s).slice(i + 1).trim() : '' }
const stripWords = (s, words) => {
  let out = String(s || '')
  for (const w of words) out = out.split(w).join(' ')
  return out.replace(/\s+/g, ' ').trim()
}
const codeBlock = (lang, content) => `\`\`\`${lang}\n${String(content).slice(0, 14000)}\n\`\`\``

async function askJsonDep(deps, system, user) {
  if (!deps.ask) return null
  try {
    const raw = await deps.ask(system, user)
    const sStr = String(raw || '')
    const s = sStr.indexOf('{'); const e = sStr.lastIndexOf('}')
    if (s < 0 || e <= s) return null
    return JSON.parse(sStr.slice(s, e + 1))
  } catch { return null }
}

/* ── النموذج الشخصي (أسلوبك) ─────────────────────────────────── */
export function getPersonalStylePrompt() {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STYLE_KEY) : null
    const p = raw ? JSON.parse(raw) : store.get(STYLE_KEY, null)
    if (!p?.summary) return ''
    return `\n\n[أسلوب المستخدم الشخصي المستفاد من رسائله: ${p.summary}]`
  } catch { return '' }
}

async function loadAllConversations() {
  try {
    const mod = await import('../lib/db.js')
    const rows = await mod.db.select('conversations', {}, { order: '-touchedAt', limit: 60 })
    if (Array.isArray(rows) && rows.length) return rows
  } catch { /* fallback للمخزن المحلي */ }
  try {
    const raw = JSON.parse(localStorage.getItem('aios_original_local_records_v1') || '{}')
    const convs = raw.conversations || {}
    return Object.values(convs).map((v) => ({ title: v.title, messages: v.messages || [], touchedAt: v.touchedAt || v.updatedAt }))
  } catch { return [] }
}

function buildStyleProfile(convs) {
  const mine = []
  for (const c of convs || []) {
    for (const m of c.messages || []) {
      if (m.role === 'user' && String(m.content || '').trim().length >= 8) mine.push(String(m.content).trim())
    }
  }
  const sample = mine.slice(-80)
  if (sample.length < 3) return null
  const wordCounts = sample.map((t) => t.split(/\s+/).filter(Boolean).length)
  const avgWords = Math.round(wordCounts.reduce((a, b) => a + b, 0) / sample.length)
  const avgChars = Math.round(sample.reduce((a, t) => a + t.length, 0) / sample.length)
  const qCount = sample.filter((t) => t.includes('؟') || t.includes('?')).length
  const starters = new Map()
  for (const t of sample) {
    const w = t.split(/\s+/)[0]
    if (w && w.length >= 2) starters.set(w, (starters.get(w) || 0) + 1)
  }
  const topStarters = [...starters.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([w]) => w)
  const summary = `متوسط طول رسائله ${avgWords} كلمة (${avgChars} حرفًا)، يبدأ غالبًا بـ (${topStarters.join('، ')})، ونسبة أسئلته ${Math.round((qCount / sample.length) * 100)}%. اكتب بأسلوب قريب من هذا: مباشر وبنفس طوله المعتاد دون إطالة أو حشو.`
  return { ready: true, summary, stats: { count: sample.length, avgWords, avgChars, questions: qCount }, at: Date.now() }
}

/* ── جسر الكمبيوتر (التوأم الرقمي) ───────────────────────────── */
function bridgeToken() {
  try {
    return sessionStorage.getItem('aios.bridge-token.session.v1')
      || localStorage.getItem('aios.bridge-token.session.v1')
      || localStorage.getItem('aios_bridge_token') || ''
  } catch { return '' }
}

async function bridgeCall(deps, path, bodyObj) {
  const base = String(deps.settings?.bridgeHost || 'http://localhost:8090').replace(/\/+$/, '')
  const token = bridgeToken()
  const ctl = new AbortController()
  const to = setTimeout(() => ctl.abort(), 20000)
  let res
  try {
    res = await fetch(`${base}${path}`, {
      method: bodyObj ? 'POST' : 'GET',
      signal: ctl.signal,
      headers: {
        ...(bodyObj ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { 'x-aios-bridge-token': token } : {}),
      },
      body: bodyObj ? JSON.stringify(bodyObj) : undefined,
    })
  } finally { clearTimeout(to) }
  const data = await res.json().catch(() => ({}))
  if (!res.ok || data.ok === false) throw new Error(data.error || `HTTP ${res.status}`)
  return data
}
const bridgeDo = (deps, payload) => bridgeCall(deps, '/api/pc/do', payload)
const bridgeFail = (deps, e) => `⚠️ تعذّر الاتصال بجسر الكمبيوتر على ${deps.settings?.bridgeHost || 'http://localhost:8090'}: ${e?.message || 'خطأ'} — شغّل الجسر على كمبيوترك وتأكد من التوكن (نفس الجهاز/الشبكة).`

/* ── مشغّل كود (عامل ويب مع مهلة) ───────────────────────────── */
function runJsSnippet(code) {
  return new Promise((resolve) => {
    const outputs = []
    try {
      if (typeof Worker !== 'undefined' && typeof Blob !== 'undefined') {
        const src = [
          'const logs=[];',
          'const console={log:(...a)=>logs.push(a.map(x=>typeof x==="string"?x:JSON.stringify(x)).join(" ")),error:(...a)=>logs.push(a.map(x=>typeof x==="string"?x:JSON.stringify(x)).join(" ")),warn:(...a)=>logs.push(a.map(x=>typeof x==="string"?x:JSON.stringify(x)).join(" "))};',
          'try{',
          code,
          'postMessage({ok:true,logs});',
          '}catch(e){ postMessage({ok:false,logs,error:String(e&&e.message||e)}); }',
        ].join('\n')
        const w = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })))
        const to = setTimeout(() => { w.terminate(); resolve({ ok: false, outputs, error: 'انتهت مهلة التنفيذ (3 ثوانٍ) — الكود قد يحتوي حلقة لا تنتهي' }) }, 3000)
        w.onmessage = (e) => { clearTimeout(to); w.terminate(); resolve({ ok: !!e.data.ok, outputs: e.data.logs || [], error: e.data.error }) }
        w.onerror = (e) => { clearTimeout(to); resolve({ ok: false, outputs, error: String(e.message || 'خطأ في العامل') }) }
        return
      }
      const fakeConsole = {
        log: (...a) => outputs.push(a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ')),
        error: (...a) => outputs.push(a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ')),
        warn: (...a) => outputs.push(a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ')),
      }
      // eslint-disable-next-line no-new-func
      new Function('console', `"use strict";\n${code}`)(fakeConsole)
      resolve({ ok: true, outputs })
    } catch (e) {
      resolve({ ok: false, outputs, error: String(e?.message || e) })
    }
  })
}

function validateHtml(html) {
  const issues = []
  const s = String(html || '')
  if (!/<html[\s>]/i.test(s)) issues.push('وسم <html> مفقود')
  if (!/<\/html>/i.test(s)) issues.push('إغلاق </html> مفقود')
  const openScript = (s.match(/<script[\s>]/gi) || []).length
  const closeScript = (s.match(/<\/script>/gi) || []).length
  if (openScript !== closeScript) issues.push(`وسوم script غير متوازنة (${openScript} فتح / ${closeScript} إغلاق)`)
  const openStyle = (s.match(/<script[\s>]/gi) || []).length
  const openStyleTag = (s.match(/<style[\s>]/gi) || []).length
  const closeStyle = (s.match(/<\/style>/gi) || []).length
  if (openStyleTag !== closeStyle) issues.push(`وسوم style غير متوازنة (${openStyleTag} فتح / ${closeStyle} إغلاق)`)
  void openStyle
  if (s.length < 300) issues.push('المحتوى قصير جدًا — يبدو ناقصًا')
  return issues
}

function extractHtml(raw) {
  const s = String(raw || '')
  const fenced = s.match(/```(?:html|xml)?\n([\s\S]*?)```/)
  if (fenced) return fenced[1].trim()
  const start = s.search(/<!doctype html/i)
  const end = s.toLowerCase().lastIndexOf('</html>')
  if (start >= 0 && end > start) return s.slice(start, end + 7).trim()
  return ''
}

export async function runPowerTool(rawText, deps = {}) {
  const text = String(rawText || '').trim()
  if (!text) return null
  const tn = normDigits(text)

  /* 1) الوضع الصوتي */
  if (/(شغّل|فعّل|ابدأ).*(الوضع الصوتي|الصوت التلقائي|voice)/i.test(text) || /voice mode on/i.test(text)) {
    deps.setSettings?.({ autoSpeak: true })
    return '🔊 **الوضع الصوتي مفعّل** — من الآن ستُقرأ ردودي صوتيًا تلقائيًا فور وصولها. تحدث معي وسأنفّذ (بناء، شرح، تحكم بالكمبيوتر، بحث) عبر الأوامر الصوتية أو الكتابية. قل «أوقف الوضع الصوتي» للإيقاف.'
  }
  if (/(أوقف|كتم).*(الوضع الصوتي|الصوت التلقائي|voice)/i.test(text) || /voice mode off/i.test(text)) {
    deps.setSettings?.({ autoSpeak: false })
    return '🔇 **أُوقف الوضع الصوتي** — الردود نصية فقط الآن.'
  }
  if (/(هل الوضع الصوتي|حالة الصوت|هل الصوت مفعّل)/.test(text)) {
    return deps.settings?.autoSpeak ? '🔊 الوضع الصوتي **مفعّل** حاليًا — ردودي تُقرأ تلقائيًا.' : '🔇 الوضع الصوتي **متوقف** حاليًا. قل «شغّل الوضع الصوتي» لتفعيله.'
  }

  /* 10) مساحة فريق */
  if (/(أنشئ|اعمل|ابدأ).*(غرفة|مساحة فريق|مساحة عمل مشتركة|فريق)/i.test(text)) {
    const title = afterColon(text) || stripWords(text, ['أنشئ', 'اعمل', 'ابدأ', 'غرفة', 'مساحة فريق', 'مساحة عمل مشتركة', 'لفريق', 'لمشروع']) || 'مساحة فريق'
    const payload = { kind: 'aios-room', roomId: (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : String(Date.now()), title, createdAt: Date.now() }
    store.set(ROOM_KEY, payload)
    let code = ''
    try { code = await encodeSharePayload(payload) } catch { /* ignore */ }
    const origin = (typeof window !== 'undefined' && window.location.origin) || ''
    return `### 👥 مساحة الفريق جاهزة: ${title}\n\nكود الغرفة:\n\n${codeBlock('', code)}\n\nأو الرابط المباشر:\n${origin}/#/chat?room=${encodeURIComponent(code)}\n\n_أي شخص يلصق هذا الكود في محادثته («انضم للغرفة: …») يدخل نفس سياق المشروع وتتذكر المحادثة عنوانه وهدفه. المزامنة الحية الفورية بين الجميع تحتاج خادم بث — هذا الكود يفتح نفس السياق المشترك فورًا._`
  }
  if (/(انضم|ادخل|افتح).*(غرفة|مساحة|فريق)/i.test(text)) {
    const tokens = [...text.matchAll(/[A-Za-z0-9\-_]{30,}/g)].map((m) => m[0])
    for (const tok of tokens) {
      try {
        const payload = await decodeSharePayload(tok)
        if (payload?.kind === 'aios-room') {
          store.set(ROOM_KEY, payload)
          return `✓ **انضممت إلى مساحة الفريق: ${payload.title}**\n\nمن الآن أتذكر سياق هذا المشروع في ردودي. اكتب طلبك وسيُبنى على سياق الفريق.`
        }
      } catch { /* جرّب الرمز التالي */ }
    }
    return 'لم أجد كود غرفة صالحًا في رسالتك — الصق كود الغرفة كاملًا بعد «انضم للغرفة:».'
  }
  if (/(غرفتي|المساحة النشطة|أي غرفة|غرفتنا)/.test(text)) {
    const room = store.get(ROOM_KEY, null)
    return room ? `👥 مساحتك النشطة: **${room.title}** (أُنشئت ${new Date(room.createdAt).toLocaleDateString('ar-EG-u-nu-latn')}). سياقها يُحقن في ردود المحادثة.` : 'لا مساحة فريق نشطة حاليًا — قل «أنشئ غرفة فريق: مشروع كذا» للبدء.'
  }

  /* 6) النموذج الشخصي */
  if (/(ابنِ|حلّل|استخرج|درّب).*(أسلوبي|بصمتك|بصمتي|نموذجي الشخصي)|نسختك مني|تعلّم أسلوبي/i.test(text)) {
    const convs = await loadAllConversations()
    const profile = buildStyleProfile(convs)
    if (!profile) return 'لم أجد رسائل كافية منك بعد لبناء ملف الأسلوب (تحتاج 3 رسائل على الأقل من محادثاتك) — تحدث معي قليلًا ثم أعد الطلب.'
    store.set(STYLE_KEY, profile)
    try { localStorage.setItem(STYLE_KEY, JSON.stringify(profile)) } catch { /* ignore */ }
    return `### 🧬 ملف أسلوبك الشخصي جاهز\n\n${profile.summary}\n\n_بُني من ${profile.stats.count} رسالة من رسائلك. من الآن: مهام الصياغة الجانبية تكتب بأسلوبك، ويمكنك طلب أي نص «بأسلوبي: …» وسأكتبه بنفس نبرتك وطولك المعتاد._`
  }
  if (/بأسلوبي|بصوتي|على طريقتي/.test(text)) {
    const content = afterColon(text) || afterFirstLine(text) || text
    if (!deps.ask) return null
    try {
      const out = await deps.ask(`اكتب المطلوب التالي بأسلوب المستخدم نفسه (نبرته وطوله المعتاد):${getPersonalStylePrompt()}`, content)
      return out ? `### ✍️ بأسلوبك\n\n${out}` : null
    } catch { return null }
  }

  /* 5) الذاكرة الخارقة */
  if (/(ماذا قلت|ذاكرتك|ذاكرة خارقة|ابحث في محادثاتي|في تاريخي|ملخص محادثاتي|ماذا اتفقنا|second brain|ما آخر ما|تذكر.*(محادثة|قلت|اتفقنا))/i.test(text)) {
    const query = afterColon(text) || stripWords(text, ['ماذا قلت', 'ابحث في محادثاتي', 'في تاريخي', 'ذاكرتك', 'ذاكرة خارقة', 'ملخص محادثاتي', 'ماذا اتفقنا', 'عن', 'حول'])
    const convs = await loadAllConversations()
    const words = query.toLowerCase().split(/\s+/).filter((w) => w.length >= 3)
    const hits = []
    for (const c of convs) {
      for (const m of c.messages || []) {
        const body = String(m.content || '')
        const score = words.filter((w) => body.toLowerCase().includes(w)).length
        if (score > 0) hits.push({ title: c.title || 'محادثة', role: m.role, snippet: body.slice(0, 220), score, at: c.touchedAt || '' })
      }
    }
    hits.sort((a, b) => b.score - a.score)
    const top = hits.slice(0, 6)
    if (!top.length) return `لم أجد في محفوظاتك شيئًا عن «${query}» — جرّب كلمات مفتاحية أدق من رسائلك الأصلية.`
    let synthesis = ''
    if (deps.ask) {
      try {
        synthesis = await deps.ask('أنت ذاكرة المستخدم. من المقتطفات التالية فقط أجب عن سؤاله باختصار واذكر عنوان المحادثة لكل معلومة. لا تخترع شيئًا.', `السؤال: ${query}\n\n${top.map((h, i) => `[${h.title}] ${h.role === 'user' ? 'المستخدم' : 'المساعد'}: ${h.snippet}`).join('\n')}`)
      } catch { synthesis = '' }
    }
    return `### 🧠 من ذاكرتي عن «${query}»\n\n${synthesis ? `${synthesis}\n\n` : ''}**المصادر من محفوظاتك:**\n${top.map((h) => `- [${h.title}] ${h.role === 'user' ? 'أنت' : 'أنا'}: ${h.snippet}…`).join('\n')}`
  }

  /* 2) التوأم الرقمي للكمبيوتر */
  if (/(لقطة|صورة للشاشة|التقط الشاشة|screenshot)/i.test(text)) {
    try {
      const o = await bridgeDo(deps, { op: 'shot.capture' })
      if (o.dataUrl) return `### 📸 شاشة الكمبيوتر الآن\n\n![شاشة الكمبيوتر](${o.dataUrl})`
      return `⚠️ ${o.note || 'الصورة كبيرة جدًا للعرض هنا — جرّب لقطة منطقة أصغر من قسم الكمبيوتر.'}`
    } catch (e) { return bridgeFail(deps, e) }
  }
  if (/(النوافذ المفتوحة|قائمة النوافذ|ما النوافذ)/.test(text)) {
    try {
      const o = await bridgeDo(deps, { op: 'window.list' })
      const wins = o.windows || []
      if (!wins.length) return 'لا نوافذ مفتوحة على الكمبيوتر حاليًا.'
      return `### 🪟 النوافذ المفتوحة على كمبيوترك (${wins.length})\n\n${wins.map((w) => `- **${w.app || 'تطبيق'}** — ${w.title || ''}`).join('\n')}`
    } catch (e) { return bridgeFail(deps, e) }
  }
  const clickMatch = tn.match(/انقر عند\s*(\d+)\s*[,،]\s*(\d+)/)
  if (clickMatch) {
    try {
      await bridgeDo(deps, { op: 'mouse.click', x: Number(clickMatch[1]), y: Number(clickMatch[2]) })
      return `✓ نُقر عند (${clickMatch[1]}، ${clickMatch[2]}) على الكمبيوتر.`
    } catch (e) { return bridgeFail(deps, e) }
  }
  if (/(اكتب في الكمبيوتر|اطبع في الكمبيوتر)/.test(text)) {
    const toType = afterColon(text) || stripWords(text, ['اكتب في الكمبيوتر', 'اطبع في الكمبيوتر'])
    if (!toType) return 'اكتب النص بعد «:» مثل: اكتب في الكمبيوتر: مرحبا بالعالم'
    try {
      const o = await bridgeDo(deps, { op: 'key.type', text: toType })
      return `✓ كُتب على الكمبيوتر (${o.typed ?? toType.length} حرفًا) — تأكد أن النافذة المستهدفة في المقدمة.`
    } catch (e) { return bridgeFail(deps, e) }
  }
  const openSiteMatch = text.match(/(يوتيوب|youtube|جوجل|google|جي ميل|gmail|github|فيسبوك|facebook|منصة|الموقع)/i)
  if (/(افتح|شغّل|شغل).*(في الكمبيوتر|على الكمبيوتر|يوتيوب|جوجل|جي ميل|gmail|github)/i.test(text) || (/^(افتح|شغّل)\s+/i.test(text) && openSiteMatch)) {
    const sites = { يوتيوب: 'https://www.youtube.com', youtube: 'https://www.youtube.com', جوجل: 'https://www.google.com', google: 'https://www.google.com', 'جي ميل': 'https://mail.google.com', gmail: 'https://mail.google.com', github: 'https://github.com', فيسبوك: 'https://www.facebook.com', facebook: 'https://www.facebook.com' }
    const key = Object.keys(sites).find((k) => text.toLowerCase().includes(k.toLowerCase())) || (/منصة|الموقع/.test(text) ? (typeof window !== 'undefined' ? window.location.origin : '') : null)
    try {
      const steps = []
      if (key && sites[key]) {
        await bridgeDo(deps, { op: 'app.launch', name: sites[key] })
        steps.push(`فُتح ${key} في الكمبيوتر`)
      } else {
        const appName = (afterColon(text) || stripWords(text, ['افتح', 'شغّل', 'شغل', 'تطبيق', 'برنامج', 'في الكمبيوتر', 'على الكمبيوتر'])).trim()
        if (!appName) return 'حدّد التطبيق أو الموقع: افتح تطبيق كروم في الكمبيوتر'
        await bridgeDo(deps, { op: 'app.launch', name: appName })
        steps.push(`طُلب تشغيل «${appName}» على الكمبيوتر`)
      }
      const typeMatch = text.match(/(?:واكتب|ثم اكتب|وابحث عن|بحث عن)\s*[:：]?\s*(.+)$/)
      if (typeMatch) {
        await new Promise((r) => setTimeout(r, 1800))
        await bridgeDo(deps, { op: 'key.type', text: typeMatch[1].trim() })
        steps.push(`وكُتب: ${typeMatch[1].trim().slice(0, 60)}`)
      }
      return `✓ ${steps.join(' — ')}.`
    } catch (e) { return bridgeFail(deps, e) }
  }

  /* 8) أفعال حية: تشغيل كود وحساب */
  const codeFence = text.match(/```(?:js|javascript)?\n([\s\S]*?)```/)
  if (codeFence && /(شغّل|نفّذ|run|جرّب)/i.test(text)) {
    const r = await runJsSnippet(codeFence[1])
    return r.ok
      ? `### ▶️ نتيجة التشغيل\n\n${codeBlock('text', r.outputs.length ? r.outputs.join('\n') : '(لا مخرجات)')}`
      : `### ⚠️ خطأ في التشغيل\n\n${codeBlock('text', [...r.outputs, r.error || 'خطأ غير معروف'].join('\n'))}`
  }
  if (/^(احسب|ما ناتج|ناتج)\s*[:：]?\s*[\d\s\+\-\*\/\(\)\.\%]+$/.test(tn.trim())) {
    try {
      const expr = tn.replace(/^(احسب|ما ناتج|ناتج)\s*[:：]?\s*/, '').replace(/(\d+(?:\.\d+)?)%/g, '($1/100)')
      if (!/^[\d\s\+\-\*\/\(\)\.\/]+$/.test(expr)) return null
      // eslint-disable-next-line no-new-func
      const v = new Function(`return (${expr})`)()
      if (typeof v !== 'number' || !Number.isFinite(v)) return 'نتيجة غير عددية.'
      return `### 🧮 ${expr} = **${Math.round(v * 1e10) / 1e10}**`
    } catch { return '⚠️ تعبير حسابي غير صالح.' }
  }

  /* 4) بناء ذاتي الإصلاح داخل المحادثة */
  if (/(ابنِ|أنشئ|اصنع|ابني).*(تطبيق|موقع|صفحة|أداة)/i.test(text) && !/(فيديو|مقطع)/i.test(text)) {
    if (!deps.ask) return null
    const idea = afterColon(text) || stripWords(text, ['ابنِ', 'أنشئ', 'اصنع', 'ابني', 'تطبيق', 'موقع', 'صفحة', 'أداة'])
    let html = ''
    let issues = []
    let attempts = 0
    for (attempts = 1; attempts <= 2; attempts += 1) {
      try {
        // eslint-disable-next-line no-await-in-loop
        const raw = await deps.ask(
          attempts === 1
            ? 'أنت مهندس واجهات. أعد ملف HTML واحدًا كاملًا فقط داخل كتلة ```html دون أي نص حوله: صفحة عربية RTL عاملة بالكامل بكل CSS/JS مضمنة.'
            : 'أنت مصحح أخطاء HTML. أعد الملف كاملًا مصححًا داخل كتلة ```html فقط دون نص حوله.',
          attempts === 1 ? `ابنِ: ${idea || 'تطبيقًا مفيدًا'}` : `المشاكل المكتشفة:\n${issues.join('\n')}\n\nالملف:\n${html.slice(0, 12000)}`,
        )
        html = extractHtml(raw) || html
      } catch { break }
      issues = validateHtml(html)
      if (!issues.length) break
    }
    if (!html) return '⚠️ لم يرجع النموذج ملف HTML صالحًا — جرّب وصفًا أبسط.'
    try { sessionStorage.setItem('aios_dropped_text', JSON.stringify({ name: 'تطبيق-من-المحادثة.html', text: html })) } catch { /* ignore */ }
    const checks = [
      ['بنية HTML كاملة ومغلقة', !/<\/html>/i.test(html) ? 'ناقص' : 'سليمة'],
      ['وسوم script متوازنة', issues.some((x) => x.includes('script')) ? 'فيها خلل' : 'سليمة'],
      ['وسوم style متوازنة', issues.some((x) => x.includes('style')) ? 'فيها خلل' : 'سليمة'],
      ['حجم المحتوى', `${(html.length / 1024).toFixed(1)}KB`],
    ]
    return `### 🛠️ تطبيق مولّد وفحص ذاتي (${attempts} محاولة)\n\n${checks.map(([k, v]) => `- **${k}:** ${v}`).join('\n')}${issues.length ? `\n- **ملاحظات متبقية:** ${issues.join('؛ ')}` : '\n- **النتيجة:** اجتاز الفحص البنيوي ✓'}\n\nأُرسل الملف أيضًا إلى **الاستوديو** كمشروع جاهز (افتحه من القائمة الجانبية) وهذه نسخته:\n\n${codeBlock('html', html.slice(0, 14000))}`
  }

  /* 1) الوكيل الذاتي الكامل */
  if (/(وكيل|agent|نفّذ المهمة|مهمة كاملة|من البداية للنهاية|autonom)/i.test(text)) {
    const goal = afterColon(text) || stripWords(text, ['وكيل', 'agent', 'نفذ المهمة', 'نفّذ المهمة', 'مهمة كاملة', 'من البداية للنهاية', 'نفذ لي', 'نفّذ لي'])
    if (!goal) return 'اكتب هدف الوكيل بعد «:» مثل: وكيل: ابنِ صفحة منتج، اكتب وصفها، وولّد صورة غلافها'
    let steps = null
    const plan = await askJsonDep(deps, 'أنت مخطط وكيل ذاتي. أعد JSON فقط {"steps":[{"title":"","action":"search|write|image|video|code","detail":""}]} خطوات تنفيذية (3-5) لتحقيق الهدف.', `الهدف: ${goal}`)
    if (Array.isArray(plan?.steps) && plan.steps.length) steps = plan.steps.slice(0, 5)
    if (!steps?.length) {
      steps = [
        { title: 'بحث وجمع معلومات', action: 'search', detail: goal },
        { title: 'صياغة المخرج الأساسي', action: 'write', detail: goal },
      ]
    }
    const results = []
    for (const step of steps) {
      const title = String(step.title || step.action || 'خطوة')
      const detail = String(step.detail || goal)
      try {
        if (step.action === 'search') {
          const { webResearch } = await import('../weblive.js')
          const look = await webResearch(detail).catch(() => null)
          results.push({ title, body: look?.notes ? String(look.notes).slice(0, 1400) : 'لم تتوفر نتائج بحث — تابع بصياغة المخرج من معرفة النموذج.' })
        } else if (step.action === 'image') {
          const imgs = await fetchTopicImages(detail, 2)
          results.push({ title, body: imgs.length ? imgs.map((im) => `![${im.title || detail}](${im.url})`).join('\n') : `صورة مقترحة: https://image.pollinations.ai/prompt/${encodeURIComponent(detail)}?width=1024&height=576&nologo=true` })
        } else if (step.action === 'video') {
          const url = await generateWanFromChat(detail, deps)
          results.push({ title, body: `[مشاهدة وتحميل المقطع](${url})\n${url}` })
        } else if (step.action === 'code') {
          const out = deps.ask ? await deps.ask('أنت مهندس برمجيات. اكتب الكود المطلوب كاملًا داخل كتلة كود واحدة مع شرح سطرين قبله فقط.', detail) : null
          results.push({ title, body: out ? String(out).slice(0, 4000) : 'النموذج غير متاح لكتابة الكود حاليًا.' })
        } else {
          const out = deps.ask ? await deps.ask('أنت وكيل تنفيذ. أنجز هذه الخطوة كاملة بصيغة Markdown واضحة ومفيدة دون مقدمات.', detail) : null
          results.push({ title, body: out ? String(out).slice(0, 2500) : 'تعذّر تنفيذ خطوة الكتابة دون نموذج متاح.' })
        }
      } catch (e) {
        results.push({ title, body: `⚠️ خطوة لم تتم: ${e?.message || 'خطأ'} — تابعت باقي الخطوات.` })
      }
    }
    return `## 🤖 تقرير الوكيل الذاتي\n\n**الهدف:** ${goal}\n\n${results.map((r, i) => `### ${i + 1}. ${r.title}\n\n${r.body}`).join('\n\n')}\n\n---\n_نُفّذت ${results.length} خطوات عبر أدوات المنصة الحقيقية (بحث، كتابة، صور، فيديو)._`
  }

  /* 3) فيلم تعليمي من رابط/نص */
  if (/(فيلم تعليمي|حوّل.*(النص|الرابط|المقال|هذا).*فيديو|فيديو.*من (هذا|النص|الرابط|المقال)|من رابط.*فيديو)/i.test(text)) {
    let source = afterColon(text) || afterFirstLine(text)
    const urlMatch = text.match(/https?:\/\/[^\s<>"')]+/)
    if (urlMatch && /(رابط|مقال|صفحة|من)/.test(text)) {
      try {
        const { fetchUrlText } = await import('../weblive.js')
        const fetched = await fetchUrlText(urlMatch[0])
        if (fetched?.notes) source = fetched.notes
      } catch { /* fallback للنص */ }
    }
    if (!source || source.length < 40) return 'الصق نص الدرس بعد «:» أو رابط مقال كامل لصنع الفيلم التعليمي منه.'
    let scenes = null
    const data = await askJsonDep(deps, 'أنت كاتب سيناريو فيديو تعليمي. أعد JSON فقط {"scenes":[{"promptEn":"English video prompt","narrationAr":"تعليق عربي قصير","durSec":6}]} من 3 مشاهد متسلسلة.', `حوّل الدرس التالي لفيلم تعليمي من 3 مشاهد:\n\n${String(source).slice(0, 10000)}`)
    if (Array.isArray(data?.scenes) && data.scenes.length) {
      scenes = data.scenes.slice(0, 3).map((s) => ({ promptEn: String(s.promptEn || s.narrationAr || ''), narration: String(s.narrationAr || s.promptEn || ''), durSec: Math.max(3, Number(s.durSec) || 6) }))
    } else {
      scenes = splitLessonToScenes(source, 3).map((s) => ({ promptEn: s.narration, narration: s.narration, durSec: 6 }))
    }
    const clips = []
    for (let i = 0; i < scenes.length; i += 1) {
      try {
        // eslint-disable-next-line no-await-in-loop
        const url = await generateWanFromChat(scenes[i].promptEn || scenes[i].narration, deps)
        clips.push({ i, url, narration: scenes[i].narration })
      } catch (e) {
        clips.push({ i, error: e?.message || 'خطأ' })
      }
    }
    let quizText = ''
    const quiz = await askJsonDep(deps, 'أنت واضع اختبارات. أعد JSON فقط {"questions":[{"q":"","options":["","","",""],"answerIndex":0,"explanation":""}]} 3 أسئلة من محتوى الفيديو التالي.', scenes.map((s, i) => `مشهد ${i + 1}: ${s.narration}`).join('\n'))
    if (Array.isArray(quiz?.questions) && quiz.questions.length) {
      quizText = `\n\n### 📝 اختبار الفيلم\n\n${quiz.questions.map((q, qi) => `${qi + 1}. ${q.q}\n${(q.options || []).map((o, oi) => `   ${'أبجد'.charAt(oi)}. ${o}`).join('\n')}\n   **الإجابة:** ${String.fromCharCode(0x627 + (q.answerIndex || 0))} — ${q.explanation || ''}`).join('\n')}`
    }
    const srt = srtFromScenes(scenes.map((s, i) => ({ narration: s.narration, startSec: i * 6, endSec: i * 6 + (s.durSec || 6) })))
    return `### 🎓 فيلمك التعليمي جاهز\n\n${clips.map((c) => c.url ? `**المشهد ${c.i + 1}:** ${scenes[c.i].narration}\n[مشاهدة وتحميل](${c.url})\n${c.url}` : `**المشهد ${c.i + 1}:** ${scenes[c.i].narration}\n_تعذّر توليد هذا المشهد: ${c.error}_`).join('\n\n')}${quizText}\n\n### 📄 ملف الترجمة (SRT)\n\n${codeBlock('text', srt)}\n\n_وُلّدت المشاهد بنموذج Wan على كرت جهازك — نزّل كل مقطع لحفظه، وملف SRT يركّب كترجمة في أي محرر فيديو._`
  }

  /* 9) استوديو إنتاج كامل من جملة واحدة */
  if (/(إعلان|فيديو متكامل|محتوى متكامل|جاهز للنشر|من جملة واحدة)/i.test(text) && /(اصنع|أنشئ|اعمل|ولّد|جهز)/i.test(text)) {
    const idea = afterColon(text) || stripWords(text, ['اصنع', 'أنشئ', 'اعمل', 'ولّد', 'جهز', 'إعلان', 'فيديو متكامل', 'محتوى متكامل', 'جاهز للنشر', 'من جملة واحدة'])
    if (!idea) return 'اكتب فكرة الإعلان بعد «:» مثل: اصنع إعلانًا متكاملًا: عطر شرقي فاخر للشباب'
    let scenes = null
    const data = await askJsonDep(deps, 'أنت منتج محتوى. أعد JSON فقط {"title":"","posterPromptEn":"","scenes":[{"promptEn":"","narrationAr":"","imagePromptEn":"","durSec":5}]} 4 مشاهد إعلانية متسلسلة.', `اصنع إعلانًا متكاملًا عن: ${idea}`)
    if (Array.isArray(data?.scenes) && data.scenes.length) {
      scenes = data.scenes.slice(0, 4).map((s) => ({ promptEn: String(s.promptEn || ''), narration: String(s.narrationAr || ''), imagePrompt: String(s.imagePromptEn || s.promptEn || ''), durSec: Math.max(3, Number(s.durSec) || 5) }))
    } else {
      scenes = splitLessonToScenes(idea, 4).map((s) => ({ promptEn: s.narration, narration: s.narration, imagePrompt: s.narration, durSec: 5 }))
    }
    const poster = `https://image.pollinations.ai/prompt/${encodeURIComponent(data?.posterPromptEn || `${idea}, premium advertising poster, cinematic product photography`)}?width=1280&height=720&nologo=true`
    let videoLine = '_تعذّر توليد مقطع الفيديو الآن (تحقق من ComfyUI على 8188) — المشاهد والملصق جاهزان أدناه._'
    try {
      const url = await generateWanFromChat(scenes[0]?.promptEn || idea, deps)
      videoLine = `[مشاهدة وتحميل مقطع الإعلان](${url})\n${url}`
    } catch (e) {
      videoLine = `_تعذّر توليد المقطع الآن: ${e?.message || 'خطأ'} — جرّب مجددًا بعد تشغيل ComfyUI._`
    }
    const blocks = []
    for (let i = 0; i < scenes.length; i += 1) {
      const s = scenes[i]
      const imgs = await fetchTopicImages(s.imagePrompt || idea, 1).catch(() => [])
      const imgUrl = imgs[0]?.url || `https://image.pollinations.ai/prompt/${encodeURIComponent(s.imagePrompt || idea)}?width=1280&height=720&nologo=true`
      blocks.push(`**المشهد ${i + 1}:** ${s.narration}\n![${idea}](${imgUrl})`)
    }
    const srt = srtFromScenes(scenes.map((s, i) => ({ narration: s.narration, startSec: i * 5, endSec: i * 5 + (s.durSec || 5) })))
    return `### 🎬 حزمة الإعلان المتكاملة: ${data?.title || idea}\n\n**ملصق الإعلان:**\n![ملصق](${poster})\n\n**مقطع الفيديو:**\n${videoLine}\n\n${blocks.join('\n\n')}\n\n### 📄 الترجمة (SRT)\n\n${codeBlock('text', srt)}\n\n### 🚀 جاهز للنشر\n\n- يوتيوب/فيسبوك: الفيديو أعلاه بدقة أفقية + SRT\n- ريلز/تيك توك: قص أول 30 ثانية عموديًا من المقطع\n- الملصق والمشاهد أعلاه صالحة للمنشورات والقصص`
  }

  return null
}
