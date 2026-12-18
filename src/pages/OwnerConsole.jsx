import { useCallback, useEffect, useState } from 'react'
import Icon from '../components/Icon'
import Markdown from '../components/Markdown'
import { useApp } from '../hooks/useAppState'
import { ollamaChat, cloudChat, keyedCloudChat } from '../engine'
import { webResearch, wikiLookup, weatherLookup, currencyLookup, timeLookup, newsLookup, wantsNewsInfo, wantsTimeInfo, wantsCurrencyInfo, cleanQuery } from '../weblive'
import { db } from '../lib/db'
import { saveTextFile } from '../fileExport'

const OWNER_EMAIL = 'mohamadbiadsy1@gmail.com'
const PRESET_QUESTIONS = [
  'كم الساعة في لندن؟',
  'ما الطقس اليوم في القدس؟',
  'ما سعر الدولار اليوم مقابل الشيكل؟',
  'من هو ابن سينا؟',
  'ما عاصمة أستراليا؟',
  'كم عدد سكان اليابان؟',
  'ما أحدث إصدار من نظام أندرويد؟',
  'ما سبب ارتفاع سعر الذهب اليوم؟',
  'قارن بين التمثيل الضوئي والتنفس الخلوي',
  'ما العلاقة بين سعر الفائدة والتضخم ولماذا ترفع البنوك المركزية أسعار الفائدة عند التضخم المرتفع؟',
]

async function academicLookup(query) {
  // OpenAlex أولاً (بلا مفتاح ويعمل من المتصفح)، وSemantic Scholar احتياطًا عند توفر حصته.
  try {
    const res = await fetch(`https://api.openalex.org/works?search=${encodeURIComponent(query)}&per-page=5&select=title,publication_year,doi`)
    if (res.ok) {
      const data = await res.json()
      const works = Array.isArray(data?.results) ? data.results : []
      const usable = works.filter((w) => w?.title)
      if (usable.length) {
        return {
          kind: 'academic',
          title: query,
          notes: usable.map((w) => `- ${w.title}${w.publication_year ? ` (${w.publication_year})` : ''}`).join('\n'),
          sources: usable.map((w) => ({ title: w.title, url: w.doi ? `https://doi.org/${String(w.doi).replace(/^https?:\/\/doi\.org\//, '')}` : 'https://openalex.org/', host: w.doi ? 'doi.org' : 'openalex.org' })),
        }
      }
    }
  } catch { /* تابع للاحتياط */ }
  const res = await fetch(`https://api.semanticscholar.org/graph/v1/paper/search?query=${encodeURIComponent(query)}&limit=5&fields=title,abstract,year,url`)
  if (!res.ok) throw new Error(`Academic ${res.status}`)
  const data = await res.json()
  const papers = Array.isArray(data?.data) ? data.data : []
  if (!papers.length) return null
  return {
    kind: 'academic',
    title: query,
    notes: papers.map((p) => `- ${p.title}${p.year ? ` (${p.year})` : ''}${p.abstract ? `: ${String(p.abstract).slice(0, 280)}` : ''}`).join('\n'),
    sources: papers.map((p) => ({ title: p.title, url: p.url || 'https://www.semanticscholar.org/', host: 'semanticscholar.org' })),
  }
}

const ROADMAP = [
  { group: 'المحادثة الذكية', items: [
    ['ذاكرة سياق مضغوطة للمحادثات الطويلة', true], ['وضع صوتي تفاعلي مستمر', true], ['إعادة توليد من رسالة محددة', true],
    ['اقتراحات متابعة بعد الرد', true], ['تثبيت الرسائل المهمة', true], ['بحث داخل كل المحادثات (موجود في الشريط)', true],
    ['مقارنة نموذجين بالأمر /قارن', true], ['تنزيل الردود الطويلة كملفات', true], ['ترجمة أي رد بضغطة', true], ['مشاركة مقتطف كصورة', true],
  ] },
  { group: 'التعليم', items: [
    ['رفع الصعوبة التكيفي بعد الإتقان', true], ['مؤقّت تركيز Pomodoro', true], ['أسئلة من رابط فيديو/صفحة', true], ['دفتر أخطاء مجمّع', true],
    ['تحدي يومي من 5 أسئلة', true], ['وضع لاعبَين محلي', true], ['مؤثرات إنجاز بصرية', true], ['مصادر ويب لكل اختبار (اختياري)', true],
    ['نسخ امتحان متعددة بالأحرف أ ب ج', true], ['خطة مراجعة ليلة الامتحان', true],
  ] },
  { group: 'الاستوديو', items: [
    ['معاينة Vite حقيقية داخل الخادم', false], ['بناء APK عبر GitHub Actions', false], ['قاعدة Supabase مخصصة لكل تطبيق مولّد', false],
    ['معرض قوالب تطبيقات جاهزة', true], ['تراجع/إعادة واستعادة نسخ', true], ['نشر على Vercel/Netlify', false],
    ['فحص تلقائي لروابط وأزرار التطبيق', false], ['إعدادات داخل التطبيق المولّد (موجود بالتوجيه)', true],
    ['تصدير المشروع إلى GitHub', true], ['رابط مشاركة/نشر المشروع', true],
  ] },
  { group: 'النماذج', items: [
    ['ساحة مقارنة النماذج', false], ['مدير تنزيل Ollama بواجهة (موجود جزئيًا)', true], ['تقدير الذاكرة قبل التنزيل', true],
    ['اختيار النموذج حسب المهمة', false], ['بحث دلالي بالملفات (Embeddings)', false], ['قياس سرعة النماذج tokens/sec', false],
    ['مكتبة أوامر جاهزة مصنّفة', false], ['استيراد/تصدير إعدادات النماذج', true], ['مراقبة GPU أثناء التوليد', false], ['نماذج صوتية محلية (تفريغ)', false],
  ] },
  { group: 'التحكم بالكمبيوتر', items: [
    ['مسجّل ماكرو للإجراءات', false], ['تقسيم وترتيب النوافذ', true], ['سجل الحافظة', true], ['مهام مجدولة (إيقاف/فتح بوقت)', true],
    ['Wake-on-LAN', true], ['مراقبة صحة القرص والحرارة', false], ['أوضاع العمل/اللعب الجاهزة', true], ['تحكم من الهاتف باللمس', false],
    ['بحث شامل في الملفات', true], ['نسخ احتياطي مجدول للمجلدات', true],
  ] },
  { group: 'بحث الويب', items: [
    ['نشرة صباحية يومية', true], ['تنبيهات أسعار العملات والذهب', true], ['بحث أكاديمي Semantic Scholar', true], ['قارئ RSS', false],
    ['مراقبة تغيّر صفحة ويب', false], ['استخراج جداول الصفحات CSV', false], ['حفظ ملخص رابط بالمكتبة', true], ['تقويم أحداث حسب الاهتمامات', false],
    ['بحث بصورة مشابهة', false], ['أرشيف صفحات دون اتصال', false],
  ] },
  { group: 'الصور والصوت والوسائط', items: [
    ['مكتبة Workflows لـ ComfyUI', false], ['ترقية دقة الصور Upscale', false], ['إزالة خلفية الصور', false], ['أنماط فنية للصور', false],
    ['أصوات عربية متعددة للتلقيم', true], ['تفريغ الاجتماعات بتمييز المتحدثين', false], ['صورة مصغرة تلقائية للدروس', true],
    ['قص ودمج المقاطع الصوتية', false], ['مكتبة مؤثرات صوتية', false], ['عرض متحرك من القصص المصورة', false],
  ] },
  { group: 'لوحة القيادة والمكتبة', items: [
    ['صفحة يومية مجمّعة (صباح الخير)', true], ['إحصاءات الاستعمال الرسومية', true], ['لوحة أوامر ذكية سياقية (موجودة)', true],
    ['مجلدات وعلامات للعناصر', false], ['بحث شامل عبر الأقسام (موجود جزئيًا)', true], ['مركز إشعارات داخلي موحّد', false],
    ['اختصارات مخصصة لكل قسم', false], ['جولة تعريفية أولى', true], ['وضع تركيز موسّع (موجود)', true], ['مساعدة مصوّرة لكل قسم', false],
  ] },
  { group: 'الحساب والأمان', items: [
    ['إدارة الجلسات والأجهزة', false], ['تصدير كل البيانات', true], ['سجل نشاط قابل للبحث', false], ['لوحة تكاليف المزودين', true],
    ['قفل PIN للتطبيق', true], ['نسخ احتياطي مشفّر', false], ['إخفاء أقسام بـ PIN', false], ['تحقق بخطوتين 2FA', false],
    ['وضع زائر مقيّد (موجود محليًا)', true], ['تقرير خصوصية المزودين', true],
  ] },
  { group: 'تجربة الاستخدام والهاتف', items: [
    ['تثبيت PWA على الهاتف', true], ['عمل دون اتصال أساسي', true], ['إيماءات لمسية للهاتف', false], ['Widgets للشاشة الرئيسية', false],
    ['دعم قارئ شاشة وتنقل لوحة مفاتيح موسّع', true], ['ثيمات وخطوط عربية إضافية', false], ['وضع اقتصادي للبيانات', true],
    ['تسريع الإقلاع والتخزين المؤقت', false], ['إشعارات Push عند اكتمال التوليد', false], ['صفحة «ما الجديد» هنا', true],
  ] },
]

export default function OwnerConsole() {
  const { user, settings, conversations, ollama, services, checkServices, pushToast } = useApp()
  const isOwner = String(user?.email || '').toLowerCase() === OWNER_EMAIL
  const [query, setQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const [answer, setAnswer] = useState('')
  const [sources, setSources] = useState([])
  const [sourceRuns, setSourceRuns] = useState([])
  const [stats, setStats] = useState(null)
  const [pinInput, setPinInput] = useState('')

  const loadStats = useCallback(async () => {
    const count = async (table) => {
      try { const rows = await db.selectAll(table, {}, { max: 20000 }); return Array.isArray(rows) ? rows.length : 0 } catch { return 0 }
    }
    const [projects, eduSets] = await Promise.all([count('projects'), count('eduSets')])
    setStats({ projects, eduSets, conversations: (conversations || []).length })
  }, [conversations])

  useEffect(() => { if (isOwner) loadStats() }, [isOwner, loadStats])

  const callModel = async (system, userText) => {
    if (settings.provider === 'local') {
      if (!settings.localModel) return null
      return await ollamaChat({ model: settings.localModel, messages: [{ role: 'system', content: system }, { role: 'user', content: userText }], temperature: 0.3, numCtx: Math.max(settings.numCtx || 8192, 8192) })
    }
    if (settings.provider === 'cloudkey') {
      if (!settings.cloudModel) return null
      return await keyedCloudChat({ provider: settings.cloudProvider, model: settings.cloudModel, system, messages: [{ role: 'user', content: userText }] })
    }
    if (!settings.cloudModel) return null
    return await cloudChat({ provider: settings.cloudProvider, model: settings.cloudModel, system, messages: [{ role: 'user', content: userText }], profile: settings.cloudProfile })
  }

  const runSearch = async (preset) => {
    const text = String(preset ?? query).trim()
    if (!text || searching) return
    setQuery(text)
    setSearching(true)
    setAnswer('')
    setSources([])
    setSourceRuns([])
    const clean = cleanQuery(text) || text
    const tasks = []
    const add = (label, fn) => tasks.push([label, fn])
    const hasDirect = wantsTimeInfo(text) || wantsCurrencyInfo(text) || /طقس|الجو|حراره|حرارة|مطر|رياح|weather/i.test(text)
    if (wantsTimeInfo(text)) add('الوقت', () => timeLookup(text))
    if (wantsCurrencyInfo(text)) add('العملات', () => currencyLookup(text))
    if (/طقس|الجو|حراره|حرارة|مطر|رياح|weather/i.test(text)) add('الطقس', () => weatherLookup(text))
    if (wantsNewsInfo(text)) add('أخبار حديثة', () => newsLookup(text))
    add('بحث ويب عام', () => webResearch(clean))
    if (!hasDirect) {
      add('ويكيبيديا عربية', () => wikiLookup(clean, 'ar'))
      add('ويكيبيديا إنجليزية', () => wikiLookup(clean, 'en'))
    }
    add('أكاديمي', () => academicLookup(clean))
    const settled = await Promise.all(tasks.map(async ([label, fn]) => {
      try { return { label, ok: true, value: await fn() } } catch (e) { return { label, ok: false, error: e?.message || String(e) } }
    }))
    const runs = settled.map((r) => ({ label: r.label, ok: r.ok && Boolean(r.value?.notes), error: r.ok ? null : r.error, notes: r.value?.notes || '', kind: r.value?.kind || null }))
    setSourceRuns(runs)
    const seen = new Set()
    const mergedSources = []
    for (const r of settled) {
      for (const s of r.value?.sources || []) {
        if (s?.url && !seen.has(s.url)) { seen.add(s.url); mergedSources.push(s) }
      }
    }
    setSources(mergedSources.slice(0, 12))
    const notes = runs.filter((r) => r.notes).map((r) => `[${r.label}]\n${r.notes}`).join('\n\n')
    try {
      if (!notes) {
        setAnswer('لم تُرجع أي من المصادر نتائج قابلة للاستخدام لهذا السؤال. جرّب إعادة الصياغة أو سؤالًا آخر من الأزرار التجريبية أعلاه.')
      } else {
        const aiText = await callModel(
          'أنت باحث دقيق. أجب عن سؤال المستخدم اعتمادًا على نتائج البحث المرفقة فقط، اذكر المصادر بأرقامها بين قوسين مثل [1] عند استخدام معلومة منها، وصرّح عند غياب المعلومة في النتائج بدل التخمين. بالعربية وبتنسيق Markdown واضح.',
          `سؤال المستخدم: ${text}\n\nنتائج البحث:\n${notes.slice(0, 12000)}\n\nالمصادر:\n${mergedSources.map((s, i) => `[${i + 1}] ${s.title} — ${s.url}`).join('\n')}`,
        )
        if (aiText && String(aiText).trim()) {
          setAnswer(String(aiText).trim())
        } else {
          setAnswer(`### نتائج البحث المجمعة\n\n${runs.filter((r) => r.notes).map((r) => `#### ${r.label}\n${r.notes}`).join('\n\n')}\n\n_عُرضت النتائج الخام لعدم توفر نموذج مختار حاليًا — اختر نموذجًا من الإعدادات للحصول على إجابة محلّلة._`)
        }
      }
    } catch (err) {
      setAnswer(`### نتائج البحث المجمعة\n\n${notes || 'لا نتائج.'}\n\n_تعذّر التحليل بالذكاء الاصطناعي (${err?.message || 'خطأ'}) — هذه النتائج الخام من المصادر._`)
    } finally {
      setSearching(false)
    }
  }

  const exportAllData = async () => {
    const dump = { exportedAt: new Date().toISOString(), settings: { provider: settings.provider, cloudProvider: settings.cloudProvider, cloudModel: settings.cloudModel, localModel: settings.localModel }, conversations: (conversations || []).length }
    try { dump.projects = await db.selectAll('projects', {}, { max: 20000 }) } catch { dump.projects = 'unavailable' }
    try { dump.eduSets = await db.selectAll('eduSets', {}, { max: 20000 }) } catch { dump.eduSets = 'unavailable' }
    const keys = {}
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i)
      if (k && !/sb-|token/i.test(k)) { try { keys[k] = JSON.parse(localStorage.getItem(k)) } catch { keys[k] = String(localStorage.getItem(k)).slice(0, 2000) } }
    }
    dump.localStorage = keys
    await saveTextFile(JSON.stringify(dump, null, 2), 'aios-my-data.json', 'application/json;charset=utf-8')
    pushToast('نُزّل ملف بياناتك كاملًا', 'ok')
  }

  const savePin = async () => {
    const pin = pinInput.trim()
    if (pin.length < 4) { pushToast('الرمز يجب أن يكون 4 أرقام على الأقل', 'warn'); return }
    try {
      const hashBuf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(pin))
      const hash = [...new Uint8Array(hashBuf)].map((b) => b.toString(16).padStart(2, '0')).join('')
      localStorage.setItem('aios_pin_hash', hash)
      window.dispatchEvent(new Event('aios-pin-changed'))
      sessionStorage.setItem('aios_pin_unlocked', '1')
      setPinInput('')
      pushToast('حُفظ رمز قفل التطبيق على هذا الجهاز', 'ok')
    } catch { pushToast('تعذّر حفظ الرمز في هذا المتصفح', 'warn') }
  }

  if (!isOwner) {
    return (
      <main className="flex h-full items-center justify-center p-5">
        <div className="w-full max-w-md rounded-2xl border border-rose-400/25 bg-rose-500/[0.06] p-6 text-center">
          <Icon name="Lock" size={30} className="mx-auto text-rose-600" />
          <h1 className="mt-3 text-[16px] font-black text-slate-900">قسم خاص بالمالك</h1>
          <p className="mt-2 text-[12px] leading-relaxed text-slate-700">هذا القسم مخفي ومسموح الدخول له فقط لمالك المنصة. سجّل الدخول بالحساب المالك ثم أعد فتح الرابط.</p>
          <p className="mt-3 font-mono text-[11px] text-slate-500" dir="ltr">#/owner</p>
        </div>
      </main>
    )
  }

  const doneCount = ROADMAP.reduce((s, g) => s + g.items.filter((i) => i[1]).length, 0)
  const totalCount = ROADMAP.reduce((s, g) => s + g.items.length, 0)

  return (
    <main className="h-full min-h-0 overflow-y-auto scroll-thin" aria-label="غرفة المالك">
      <div className="mx-auto w-full max-w-6xl px-4 py-6 pb-16">
        <header className="flex items-start gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-amber-400 text-[#3a2a00] shadow-lg shadow-amber-500/25">
            <Icon name="Crown" size={22} strokeWidth={2.2} />
          </span>
          <div className="min-w-0">
            <h1 className="text-[20px] font-black text-slate-900">غرفة المالك</h1>
            <p className="mt-0.5 text-[12px] leading-relaxed text-slate-500">قسم خفي لا يظهر في التنقل — الدخول لهذا الحساب المالك فقط. محرك بحث ويب مدمج يزود الذكاء الاصطناعي بالمصادر الحقيقية قبل الإجابة.</p>
          </div>
        </header>

        <section className="mt-5 rounded-2xl border border-black/[0.08] bg-white/[0.025] p-4" aria-label="محرك بحث الويب">
          <h2 className="flex items-center gap-1.5 text-[14px] font-extrabold text-slate-900"><Icon name="Search" size={15} className="text-emerald-700" /> محرك بحث الويب — يجلب ويحلل</h2>
          <p className="mt-1 text-[11.5px] leading-relaxed text-slate-500">يبحث بالتوازي في: الوقت والعملات والطقس (حسب نوع السؤال) + أخبار حديثة + بحث ويب عام + ويكيبيديا عربية وإنجليزية + أبحاث أكاديمية، ثم يجيب النموذج النشط معتمدًا على النتائج مع ترقيم المصادر.</p>
          <div className="mt-3 flex flex-wrap gap-1.5">
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') runSearch() }}
              placeholder="اسأل أي سؤال يحتاج بحثًا حقيقيًا…"
              aria-label="سؤال البحث"
              className="field min-w-[240px] flex-1 rounded-xl px-3 py-2.5 text-[13px] text-slate-900 outline-none"
            />
            <button type="button" onClick={() => runSearch()} disabled={searching || !query.trim()} className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-400 px-4 py-2.5 text-[12px] font-extrabold text-[#052e22] shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-300 disabled:opacity-40">
              <Icon name={searching ? 'Loader2' : 'Search'} size={13} className={searching ? 'animate-spin' : ''} /> {searching ? 'جارٍ البحث…' : 'ابحث بالذكاء'}
            </button>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <span className="text-[10.5px] font-bold text-slate-500">أسئلة اختبار جاهزة:</span>
            {PRESET_QUESTIONS.map((p) => (
              <button key={p} type="button" disabled={searching} onClick={() => runSearch(p)} className="rounded-full border border-black/[0.08] bg-black/[0.05] px-2.5 py-1 text-[10.5px] font-semibold text-slate-700 transition hover:border-emerald-300/30 hover:text-emerald-700 disabled:opacity-40">{p}</button>
            ))}
          </div>

          {!!sourceRuns.length && (
            <div className="mt-3 flex flex-wrap gap-1.5" aria-live="polite">
              {sourceRuns.map((r) => (
                <span key={r.label} className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold ${r.ok ? 'bg-emerald-400/15 text-emerald-700' : 'bg-rose-500/10 text-rose-600'}`}>
                  <Icon name={r.ok ? 'Check' : 'X'} size={10} /> {r.label}{r.ok ? '' : `: ${String(r.error || 'لا نتائج').slice(0, 60)}`}
                </span>
              ))}
            </div>
          )}

          {!!answer && (
            <div className="mt-3 rounded-2xl border border-emerald-300/20 bg-emerald-400/[0.04] p-4">
              <div className="text-[13px] leading-7 text-slate-900"><Markdown text={answer} /></div>
            </div>
          )}

          {!!sources.length && (
            <div className="mt-3">
              <p className="text-[11px] font-extrabold text-slate-700">المصادر ({sources.length})</p>
              <div className="mt-1.5 grid gap-1.5 sm:grid-cols-2">
                {sources.map((s, i) => (
                  <a key={`${s.url}-${i}`} href={s.url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 rounded-xl border border-black/[0.08] bg-black/[0.05] px-3 py-2 transition hover:border-emerald-300/30">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-emerald-400/15 text-[10px] font-black text-emerald-700">{i + 1}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[11.5px] font-bold text-slate-900">{s.title}</span>
                      <span className="block truncate font-mono text-[9.5px] text-slate-500" dir="ltr">{s.host || s.url}</span>
                    </span>
                    <Icon name="ExternalLink" size={11} className="shrink-0 text-slate-500" />
                  </a>
                ))}
              </div>
            </div>
          )}

          {sourceRuns.some((r) => r.notes) && (
            <div className="mt-3 space-y-1.5">
              {sourceRuns.filter((r) => r.notes).map((r) => (
                <details key={r.label} className="rounded-xl border border-black/[0.08] bg-slate-100 px-3 py-2">
                  <summary className="cursor-pointer text-[11.5px] font-bold text-slate-800">النتيجة الخام — {r.label}</summary>
                  <pre dir="auto" className="mt-2 max-h-52 overflow-y-auto scroll-thin whitespace-pre-wrap break-words text-[11px] leading-relaxed text-slate-500">{r.notes}</pre>
                </details>
              ))}
            </div>
          )}
        </section>

        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <section className="rounded-2xl border border-black/[0.08] bg-white/[0.025] p-4" aria-label="صحة النظام">
            <h2 className="flex items-center gap-1.5 text-[13px] font-extrabold text-slate-900"><Icon name="Activity" size={14} className="text-emerald-700" /> صحة النظام والبيانات</h2>
            <div className="mt-3 flex flex-wrap gap-1.5 text-[11px] font-bold">
              <span className="rounded-full bg-black/[0.05] px-2.5 py-1 text-slate-800">مشاريع الاستوديو: {stats ? stats.projects : '…'}</span>
              <span className="rounded-full bg-black/[0.05] px-2.5 py-1 text-slate-800">محادثات: {stats ? stats.conversations : '…'}</span>
              <span className="rounded-full bg-black/[0.05] px-2.5 py-1 text-slate-800">مجموعات تعليم محفوظة: {stats ? stats.eduSets : '…'}</span>
              <span className="rounded-full bg-black/[0.05] px-2.5 py-1 text-slate-800">المزود الحالي: {settings.provider === 'local' ? `محلي (${settings.localModel || '—'})` : settings.provider === 'cloudkey' ? `${settings.cloudProvider} (${settings.cloudModel || '—'})` : `سحابي (${settings.cloudProvider || '—'})`}</span>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] font-bold">
              <span className={`rounded-full px-2.5 py-1 ${services?.ollama ? 'bg-emerald-400/15 text-emerald-700' : 'bg-rose-500/10 text-rose-600'}`}>Ollama {services?.ollama ? 'متصل' : 'غير متصل'}</span>
              <span className={`rounded-full px-2.5 py-1 ${services?.comfy ? 'bg-emerald-400/15 text-emerald-700' : 'bg-rose-500/10 text-rose-600'}`}>ComfyUI {services?.comfy ? 'متصل' : 'غير متصل'}</span>
              <span className={`rounded-full px-2.5 py-1 ${services?.pc ? 'bg-emerald-400/15 text-emerald-700' : 'bg-rose-500/10 text-rose-600'}`}>جسر الكمبيوتر {services?.pc ? 'متصل' : 'غير متصل'}</span>
              <button type="button" onClick={() => { checkServices?.(); loadStats() }} className="rounded-full border border-black/10 px-2.5 py-1 text-slate-800 hover:bg-black/[0.05]">إعادة الفحص</button>
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              <button type="button" onClick={exportAllData} className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-400 px-3 py-2 text-[11.5px] font-extrabold text-[#052e22]"><Icon name="Download" size={12} /> تصدير كل بياناتي (JSON)</button>
            </div>
            <p className="mt-2 text-[10.5px] leading-relaxed text-slate-500">التصدير يشمل الإعدادات (دون مفاتيح المزودين — لا تُحفظ أصلًا) والمشاريع والمحادثات ومكتبة التعليم. المفاتيح الشخصية تبقى في ذاكرة الصفحة فقط ولا تدخل أي ملف.</p>
          </section>

          <section className="rounded-2xl border border-black/[0.08] bg-white/[0.025] p-4" aria-label="الأمان والخصوصية">
            <h2 className="flex items-center gap-1.5 text-[13px] font-extrabold text-slate-900"><Icon name="ShieldCheck" size={14} className="text-emerald-700" /> الأمان والخصوصية</h2>
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              <input
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value.replace(/[^\d]/g, '').slice(0, 12))}
                placeholder="رمز PIN جديد (4 أرقام على الأقل)"
                aria-label="رمز PIN جديد"
                inputMode="numeric"
                type="password"
                className="field min-w-[200px] flex-1 rounded-xl px-3 py-2 text-[12px] text-slate-900 outline-none"
              />
              <button type="button" onClick={savePin} className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-3 py-2 text-[11.5px] font-extrabold text-[#3a2a00]"><Icon name="Lock" size={12} /> حفظ رمز القفل</button>
              <button
                type="button"
                onClick={() => { localStorage.removeItem('aios_pin_hash'); sessionStorage.removeItem('aios_pin_unlocked'); pushToast('أُزيل رمز قفل التطبيق من هذا الجهاز', 'ok') }}
                className="rounded-xl border border-black/[0.08] bg-black/[0.05] px-3 py-2 text-[11.5px] font-semibold text-rose-600"
              >
                إزالة الرمز
              </button>
            </div>
            <p className="mt-2 text-[10.5px] leading-relaxed text-slate-500">عند حفظ رمز، سيُطلب عند كل فتح للتطبيق على هذا الجهاز (يُخزّن مهشوم SHA-256 محليًا فقط، ولا يغني عن كلمة مرور الحساب).</p>
            <div className="mt-3 rounded-xl border border-black/[0.08] bg-slate-100 p-3 text-[11px] leading-relaxed text-slate-700">
              <p className="font-bold text-slate-900">ما الذي يخرج من جهازك وإلى أين؟</p>
              <ul className="mt-1 list-disc space-y-1 ps-5">
                <li><b>Ollama/ComfyUI/الجسر:</b> محلي على جهازك فقط — لا يغادر.</li>
                <li><b>بحث الويب:</b> نص سؤالك فقط إلى DuckDuckGo وويكيبيديا وOpen-Meteo وFrankfurter وJina، والأخبار عبر وكيل خادم التطبيق (/api/news) إلى Google News RSS.</li>
                <li><b>Puter/Groq/OpenRouter/Gemini/Cerebras/SambaNova/OpenAI:</b> محتوى المحادثة عبر خادم التطبيق إلى المزود المختار فقط.</li>
                <li><b>Supabase:</b> بيانات حسابك المحفوظة (محادثات/مشاريع/تعليم) لحسابك أنت فقط.</li>
              </ul>
            </div>
          </section>
        </div>

        <section className="mt-4 rounded-2xl border border-black/[0.08] bg-white/[0.025] p-4" aria-label="خارطة طريق الميزات">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="flex items-center gap-1.5 text-[13px] font-extrabold text-slate-900"><Icon name="Sparkles" size={14} className="text-amber-700" /> خارطة طريق المنصة — الاقتراحات المئة</h2>
            <span className="rounded-full bg-emerald-400/15 px-2.5 py-1 text-[10.5px] font-black text-emerald-700">{doneCount} / {totalCount} منفّذة</span>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {ROADMAP.map((g) => (
              <div key={g.group} className="rounded-xl border border-black/[0.08] bg-slate-100 p-3">
                <p className="text-[11.5px] font-extrabold text-slate-900">{g.group}</p>
                <ul className="mt-1.5 space-y-1">
                  {g.items.map(([label, done]) => (
                    <li key={label} className={`flex items-start gap-1.5 text-[11px] leading-relaxed ${done ? 'text-slate-800' : 'text-slate-500'}`}>
                      <Icon name={done ? 'Check' : 'Clock'} size={11} className={`mt-0.5 shrink-0 ${done ? 'text-emerald-700' : 'text-slate-600'}`} />
                      <span className={done ? '' : 'line-through decoration-slate-700'}>{label}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <p className="mt-2 text-[10.5px] text-slate-500">العناصر غير المنفذة تحتاج بنية خادم أو قرارات خارجية (بناء APK فعلي، معاينة Vite حقيقية، مزامنة سحابية موسعة) — تُنفّذ تباعًا عند توفر البنية، ولا تُعرض للمستخدم كأنها جاهزة.</p>
        </section>
      </div>
    </main>
  )
}
