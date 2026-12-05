import { useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Icon from '../components/Icon'
import { useApp } from '../hooks/useAppState'
import { useLive } from '../lib/useLive'
import { db } from '../lib/db'
import { saveTextFile } from '../fileExport'

const PACKS = [
  { id: 'p1', cat: 'تحليل', icon: 'Book', title: 'تلخيص نص طويل', text: 'لخّص النص التالي في ٧ نقاط عملية، ثم اذكر أهم رقم أو حقيقة وردت فيه، وأخيراً ما الذي لم يقله النص ويجب البحث عنه:\n\n' },
  { id: 'p2', cat: 'برمجة', icon: 'Code2', title: 'مراجعة كود وإصلاح الأخطاء', text: 'راجع الكود التالي كمراجع خبير: اذكر الأخطاء الحقيقية أولاً بالأولوية، ثم اقترح نسخة مصحّحة كاملة، واشرح كل تعديل في سطر واحد:\n\n' },
  { id: 'p3', cat: 'كتابة', icon: 'PenTool', title: 'كتابة إعلان مقنع', text: 'اكتب ٣ نسخ إعلانية مختلفة (فصحى، بسيطة، جسورة) لمنتج: {المنتج}. كل نسخة في ٣٠ كلمة كحد أقصى، مع عنوان جاذب ودعوة واضحة للشراء.' },
  { id: 'p4', cat: 'شرح', icon: 'Lightbulb', title: 'اشرح كأني مبتدئ تماماً', text: 'اشرح لي {الموضوع} كأني لم أسمع عنه شيئاً: تشبيه من الحياة اليومية، ثم المفهوم الحقيقي، ثم مثال عملي، ثم خطأ شائع يقع فيه المبتدئون.' },
  { id: 'p5', cat: 'أعمال', icon: 'Briefcase', title: 'خطة عمل ٣٠ يوماً', text: 'ابنِ لي خطة عمل من ٣٠ يوماً لـ {الهدف}: أسبوع لكل مرحلة، مهام يومية قصيرة قابلة للتنفيذ، ومقياس واحد يخبرني إن كنت أتقدّم فعلاً. اعرضها في جدول.' },
  { id: 'p6', cat: 'دراسة', icon: 'GraduationCap', title: 'اختبار تدريبي من ٦ أسئلة', text: 'اصنع اختباراً تفاعلياً من ٦ أسئلة متعددة الخيارات في {المادة}، درجات مختلفة الصعوبة، وأجبني بالأجوبة الصحيحة مع شرح قصير لكل خيار.' },
  { id: 'p7', cat: 'تحليل', icon: 'BarChart3', title: 'حلّل جدول بيانات', text: 'حلّل الأرقام التالية: اذكر أهم ٣ اتجاهات، رقم واحد غير متوقع، وما القرار الذي تنصح به بناءً على ذلك. لا تخترع أرقاماً غير موجودة:\n\n' },
  { id: 'p8', cat: 'مهارات', icon: 'UserCheck', title: 'حسّن سيرتي الذاتية', text: 'أعد كتابة سيرتي بشكل قوي ومختصر لوظيفة {الوظيفة}: ابدأ بإنجازات قابلة للقياس، احذف الحشو، واذكر ما ينقص السيرة في ٣ نقاط.' },
  { id: 'p9', cat: 'كتابة', icon: 'Mail', title: 'رد مهني على رسالة صعبة', text: 'اكتب رداً مهنياً هادئاً وحاسماً على الرسالة التالية: {الرسالة}. الرد قصير، يحفظ العلاقة، ويحدد الخطوة التالية بوضوح.' },
  { id: 'p10', cat: 'ترجمة', icon: 'Languages', title: 'ترجمة وتوطين لا حرفية', text: 'ترجم النص التالي إلى العربية الفصحى المبسطة مع توطين المصطلحات (لا ترجمة حرفية)، وحافظ على المصطلحات التقنية بالإنجليزية بين قوسين:\n\n' },
  { id: 'p11', cat: 'صور', icon: 'Image', title: 'وصف صورة سينمائية', text: 'حوّل فكرتي إلى وصف صورة احترافي بالإنجليزية (prompt) جاهز للتوليد: موضوع، إضاءة، زاوية، خامة، ومزاج. الفكرة: {الفكرة}' },
  { id: 'p12', cat: 'مقارنة', icon: 'GitCompare', title: 'قرار بين خيارين', text: 'قارن بين {أ} و{ب} في جدول: السعر، الوقت، المخاطر، من يناسبه. ثم قل كلمة واحدة: أيّهما تختار ولماذا في سطرين.' },
]

const CATS = ['الكل', ...Array.from(new Set(PACKS.map((p) => p.cat)))]

function normalizeSearch(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .toLocaleLowerCase('ar')
}

function normalizeLesson(lesson) {
  if (!lesson || typeof lesson !== 'object' || typeof lesson.id !== 'string' || !lesson.id.trim() || typeof lesson.lesson !== 'string' || !lesson.lesson.trim()) return null
  return {
    id: lesson.id,
    mistake: typeof lesson.mistake === 'string' ? lesson.mistake.slice(0, 300) : '',
    lesson: lesson.lesson.trim().slice(0, 600),
    source: lesson.source === 'feedback' ? 'feedback' : 'manual',
    createdAt: typeof lesson.createdAt === 'string' ? lesson.createdAt : '',
  }
}

const TABS = [
  { id: 'packs', label: 'قوالب جاهزة', icon: 'Sparkles' },
  { id: 'mine', label: 'أوامري', icon: 'Bookmark' },
  { id: 'snippets', label: 'مقاطع نصية', icon: 'Files' },
  { id: 'lessons', label: 'دروس مستفادة', icon: 'GraduationCap' },
  { id: 'backup', label: 'نسخ واستيراد', icon: 'Database' },
]

function sendToChat(text, capabilityId) {
  window.dispatchEvent(new CustomEvent('aios:prompt', { detail: { text, capabilityId: capabilityId || null } }))
}

export default function Library() {
  const { pushToast, conversations, lessons, addLesson, removeLesson } = useApp()
  const navigate = useNavigate()
  const { data: prompts } = useLive('prompts', { order: '-createdAt' })
  const { data: snippets } = useLive('snippets', { order: '-createdAt' })

  const [tab, setTab] = useState('packs')
  const [query, setQuery] = useState('')
  const [cat, setCat] = useState('الكل')
  const [form, setForm] = useState({ title: '', body: '', category: 'عام' })
  const [snipForm, setSnipForm] = useState({ title: '', body: '' })
  const [lessonDraft, setLessonDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [exportPreview, setExportPreview] = useState(null)
  const [markdownPreview, setMarkdownPreview] = useState(null)
  const [importPreview, setImportPreview] = useState(null)
  const importRef = useRef(null)

  const q = normalizeSearch(query.trim())
  const validLessons = useMemo(() => (Array.isArray(lessons) ? lessons : []).map(normalizeLesson).filter(Boolean), [lessons])

  const packs = useMemo(() => PACKS.filter((p) => {
    if (cat !== 'الكل' && p.cat !== cat) return false
    if (!q) return true
    return [p.title, p.cat, p.text].some((value) => normalizeSearch(value).includes(q))
  }), [cat, q])

  const myPrompts = useMemo(() => (prompts || []).filter((p) => !q || [p.title, p.body, p.category].some((value) => normalizeSearch(value).includes(q))), [prompts, q])
  const mySnippets = useMemo(() => (snippets || []).filter((s) => !q || [s.title, s.body].some((value) => normalizeSearch(value).includes(q))), [snippets, q])
  const shownLessons = useMemo(() => validLessons.filter((l) => !q || [l.lesson, l.mistake].some((value) => normalizeSearch(value).includes(q))), [validLessons, q])

  const copy = async (text, okMsg = 'تم النسخ') => {
    try { await navigator.clipboard.writeText(text); pushToast(okMsg, 'ok') } catch { pushToast('تعذّر النسخ — حدّد النص يدوياً', 'warn') }
  }

  const useInChat = (text) => {
    if (!text || !String(text).trim()) { pushToast('لا يوجد نص لإرساله', 'warn'); return }
    sendToChat(text)
    navigate('/chat')
    pushToast('وُضع النص في المحادثة — عدّله ثم أرسله', 'ok')
  }

  const savePrompt = async () => {
    if (!form.title.trim() || !form.body.trim()) { pushToast('اكتب عنواناً ونصاً للأمر', 'warn'); return }
    setBusy(true)
    try {
      await db.insert('prompts', {
        title: form.title.trim().slice(0, 90),
        body: form.body.trim().slice(0, 6000),
        category: (form.category || 'عام').trim().slice(0, 24),
        createdAt: new Date().toISOString(),
      })
      setForm({ title: '', body: '', category: 'عام' })
      pushToast('حُفظ الأمر في مكتبتك', 'ok')
    } catch (err) {
      pushToast(err?.say || 'تعذّر حفظ الأمر', 'error')
    } finally { setBusy(false) }
  }

  const saveSnippet = async () => {
    if (!snipForm.title.trim() || !snipForm.body.trim()) { pushToast('اكتب عنواناً ونصاً للمقطع', 'warn'); return }
    setBusy(true)
    try {
      await db.insert('snippets', {
        title: snipForm.title.trim().slice(0, 90),
        body: snipForm.body.trim().slice(0, 12000),
        createdAt: new Date().toISOString(),
      })
      setSnipForm({ title: '', body: '' })
      pushToast('حُفظ المقطع', 'ok')
    } catch (err) {
      pushToast(err?.say || 'تعذّر حفظ المقطع', 'error')
    } finally { setBusy(false) }
  }

  const prepareExport = async () => {
    setExportPreview(null)
    setBusy(true)
    try {
      const [allConversations, allPrompts, allSnippets, allLessons] = await Promise.all([
        db.selectAll('conversations'),
        db.selectAll('prompts'),
        db.selectAll('snippets'),
        db.selectAll('lessons'),
      ])
      const source = Array.isArray(allConversations) ? allConversations : conversations
      const promptRows = Array.isArray(allPrompts) ? allPrompts : (prompts || [])
      const snippetRows = Array.isArray(allSnippets) ? allSnippets : (snippets || [])
      const lessonRows = (Array.isArray(allLessons) ? allLessons : validLessons).map(normalizeLesson).filter(Boolean)
      const payload = {
        app: 'AI Operating System',
        exportedAt: new Date().toISOString(),
        counts: {
          conversations: source.length,
          prompts: promptRows.length,
          snippets: snippetRows.length,
          lessons: lessonRows.length,
        },
        conversations: source.map((c) => ({ title: c.title, touchedAt: c.touchedAt, messages: c.messages })),
        prompts: promptRows,
        snippets: snippetRows,
        lessons: lessonRows,
      }
      setExportPreview(payload)
    } catch (err) {
      pushToast(err?.say || err?.message || 'تعذّر تجهيز معاينة النسخة', 'error')
    } finally { setBusy(false) }
  }

  const downloadExport = async () => {
    if (!exportPreview) return
    setBusy(true)
    try {
      await saveTextFile(JSON.stringify(exportPreview, null, 2), `ai-os-backup-${new Date().toISOString().slice(0, 10)}.json`, 'application/json')
      pushToast('تم تنزيل النسخة الشاملة', 'ok')
    } catch (err) {
      pushToast(err?.say || 'تعذّر تنزيل النسخة', 'error')
    } finally { setBusy(false) }
  }

  const prepareMarkdown = async () => {
    setMarkdownPreview(null)
    setBusy(true)
    try {
      const all = await db.selectAll('conversations').catch(() => null)
      const source = Array.isArray(all) ? all : conversations
      if (!source.length) { pushToast('لا محادثات للتصدير', 'warn'); return }
      const body = source.map((c) => {
        const msgs = (c.messages || []).map((m) => `**${m.role === 'user' ? 'أنا' : 'المساعد'}:**\n\n${m.content || ''}`).join('\n\n')
        return `# ${c.title || 'محادثة'}\n\n_${c.touchedAt || ''}_\n\n${msgs}`
      }).join('\n\n---\n\n')
      setMarkdownPreview({ body, count: source.length })
    } catch (err) {
      pushToast(err?.say || 'تعذّر تجهيز معاينة Markdown', 'error')
    } finally { setBusy(false) }
  }

  const downloadMarkdown = async () => {
    if (!markdownPreview) return
    setBusy(true)
    try {
      await saveTextFile(markdownPreview.body, `conversations-${new Date().toISOString().slice(0, 10)}.md`, 'text/markdown')
      pushToast('تم تصدير كل المحادثات بصيغة Markdown', 'ok')
    } catch (err) {
      pushToast(err?.say || 'تعذّر التصدير', 'error')
    } finally { setBusy(false) }
  }

  const inspectImport = async (file) => {
    if (!file) return
    setImportPreview(null)
    try {
      if (file.size > 10 * 1024 * 1024) throw new Error('الملف أكبر من الحد المسموح (10 ميغابايت)')
      const parsed = JSON.parse(await file.text())
      const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.conversations) ? parsed.conversations : [parsed]
      const candidates = list.slice(0, 20).map((item, conversationIndex) => {
        if (!item || typeof item !== 'object' || !Array.isArray(item.messages)) return null
        const batchId = `${Date.now()}_${Math.random().toString(36).slice(2)}`
        const messages = item.messages.slice(0, 60)
          .filter((message) => message && typeof message.content === 'string')
          .map((message, messageIndex) => ({
            id: `imp_${batchId}_${conversationIndex}_${messageIndex}`,
            role: message.role === 'assistant' ? 'assistant' : 'user',
            content: message.content.slice(0, 16000),
            images: Array.isArray(message.images) ? message.images.filter((image) => typeof image === 'string').slice(0, 4) : [],
          }))
        return messages.length ? { title: String(item.title || 'محادثة مستوردة').slice(0, 90), messages, omittedMessages: Math.max(0, item.messages.length - 60) } : null
      }).filter(Boolean)
      if (!candidates.length) {
        pushToast('لم أجد محادثات صالحة؛ يلزم وجود مصفوفة رسائل فيها محتوى نصي', 'warn')
      } else {
        setImportPreview({
          fileName: file.name,
          candidates,
          rejected: Math.max(0, Math.min(list.length, 20) - candidates.length),
          omitted: Math.max(0, list.length - 20),
          omittedMessages: candidates.reduce((sum, item) => sum + item.omittedMessages, 0),
        })
      }
    } catch (err) {
      pushToast(err?.message || 'الملف غير صالح — يجب أن يكون JSON صالحاً', 'error')
    } finally {
      if (importRef.current) importRef.current.value = ''
    }
  }

  const confirmImport = async () => {
    if (!importPreview?.candidates?.length) return
    setBusy(true)
    let added = 0
    try {
      for (const item of importPreview.candidates) {
        await db.insert('conversations', { title: item.title, messages: item.messages, pinned: false, touchedAt: new Date().toISOString() })
        added += 1
      }
      setImportPreview(null)
      pushToast(`استُوردت ${added} محادثة — أعد تحميل الصفحة لتظهر في القائمة`, 'ok')
    } catch (err) {
      setImportPreview(null)
      pushToast(err?.say || `تعذّر الاستيراد بعد إضافة ${added} من ${importPreview.candidates.length}`, 'error')
    } finally { setBusy(false) }
  }

  return (
    <div className="h-full overflow-y-auto scroll-thin">
      <div className="max-w-6xl mx-auto px-3 md:px-6 py-4 pb-[calc(env(safe-area-inset-bottom,0px)+34px)]">

        <div className="flex flex-wrap items-center gap-2 mb-3">
          <div className="min-w-0 flex-1">
            <h1 className="text-lg md:text-xl font-extrabold text-white flex items-center gap-2">
              <span className="w-8 h-8 rounded-xl grad-primary flex items-center justify-center shrink-0">
                <Icon name="Bookmark" size={15} className="text-white" />
              </span>
              المكتبة والمعرفة
            </h1>
            <p className="text-[11px] text-slate-400 mt-1.5">أوامر جاهزة، مقاطع تحفظها، ودروس يتعلّمها المساعد منك — كلها في مكان واحد.</p>
          </div>
          <div className="field rounded-lg flex items-center gap-1.5 px-2 py-1.5 w-full sm:w-[240px]">
            <Icon name="Search" size={12} className="text-slate-500 shrink-0" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="ابحث في المكتبة…"
              aria-label="ابحث في محتوى المكتبة"
              className="bg-transparent outline-none w-full text-[11.5px] text-slate-200 placeholder:text-slate-500"
            />
            {query && <button onClick={() => setQuery('')} aria-label="مسح البحث" className="text-slate-500 hover:text-slate-300"><Icon name="X" size={12} /></button>}
          </div>
        </div>
        {query && <p className="sr-only" role="status" aria-live="polite">عدد النتائج المعروضة: {tab === 'packs' ? packs.length : tab === 'mine' ? myPrompts.length : tab === 'snippets' ? mySnippets.length : tab === 'lessons' ? shownLessons.length : 'تصفية المعاينة غير مطبقة'}</p>}

        <div className="tabs-x mb-3">
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              aria-pressed={tab === t.id}
              className={`shrink-0 flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1.5 rounded-xl border transition-colors ${tab === t.id ? 'border-indigo-400/40 bg-indigo-500/15 text-indigo-100' : 'border-white/[0.07] text-slate-400 hover:bg-white/[0.05]'}`}
            >
              <Icon name={t.icon} size={12} /> {t.label}
              {t.id === 'mine' && (prompts || []).length > 0 && <span className="text-[9px] opacity-70">{(prompts || []).length}</span>}
              {t.id === 'snippets' && (snippets || []).length > 0 && <span className="text-[9px] opacity-70">{(snippets || []).length}</span>}
              {t.id === 'lessons' && validLessons.length > 0 && <span className="text-[9px] opacity-70">{validLessons.length}</span>}
            </button>
          ))}
        </div>

        {/* قوالب جاهزة */}
        {tab === 'packs' && (
          <>
            <div className="tabs-x mb-2.5">
              {CATS.map((c) => (
                <button
                  key={c}
                  onClick={() => setCat(c)}
                  aria-pressed={cat === c}
                  className={`shrink-0 text-[10px] px-2 py-1 rounded-lg border transition-colors ${cat === c ? 'border-indigo-400/40 bg-indigo-500/15 text-indigo-200' : 'border-white/[0.07] text-slate-400 hover:bg-white/[0.05]'}`}
                >
                  {c}
                </button>
              ))}
            </div>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {packs.map((p, i) => (
                <div key={p.id} className="card p-3 anim-fade-up flex flex-col" style={{ animationDelay: `${i * 30}ms` }}>
                  <div className="flex items-center gap-1.5 mb-1.5">
                    <span className="w-7 h-7 rounded-lg bg-indigo-500/15 border border-indigo-400/20 flex items-center justify-center text-indigo-300 shrink-0">
                      <Icon name={p.icon} size={13} />
                    </span>
                    <span className="text-[11.5px] font-bold text-slate-100 flex-1 min-w-0 truncate">{p.title}</span>
                    <span className="chip">{p.cat}</span>
                  </div>
                  <p className="text-[10px] text-slate-400 leading-relaxed line-clamp-3 flex-1" dir="auto">{p.text}</p>
                  <div className="flex gap-1.5 mt-2">
                    <button onClick={() => useInChat(p.text)} className="flex-1 btn-primary text-white text-[10.5px] font-semibold py-1.5 rounded-lg flex items-center justify-center gap-1">
                      <Icon name="Send" size={11} /> استخدمه
                    </button>
                    <button onClick={() => copy(p.text)} className="px-2 py-1.5 rounded-lg border border-white/[0.09] text-slate-400 hover:text-slate-100 hover:bg-white/[0.05]" title="نسخ" aria-label={`نسخ القالب: ${p.title}`}>
                      <Icon name="Copy" size={11} />
                    </button>
                    <button
                      onClick={async () => {
                        try {
                          await db.insert('prompts', { title: p.title, body: p.text, category: p.cat, createdAt: new Date().toISOString() })
                          pushToast('أُضيف إلى أوامري', 'ok')
                        } catch { pushToast('تعذّر الحفظ', 'error') }
                      }}
                      className="px-2 py-1.5 rounded-lg border border-white/[0.09] text-slate-400 hover:text-amber-300 hover:bg-amber-400/10"
                      title="احفظه في أوامري"
                      aria-label={`احفظ القالب في أوامري: ${p.title}`}
                    >
                      <Icon name="Plus" size={11} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
            {packs.length === 0 && <p className="text-[11px] text-slate-500 text-center py-6">لا قوالب تطابق بحثك</p>}
          </>
        )}

        {/* أوامري */}
        {tab === 'mine' && (
          <div className="grid lg:grid-cols-3 gap-3">
            <div className="lg:col-span-2 space-y-2">
              {myPrompts.length === 0 && (
                <div className="card p-6 text-center">
                  <Icon name="Bookmark" size={22} className="mx-auto text-slate-600 mb-2" />
                  <p className="text-[11.5px] text-slate-300 font-semibold">مكتبتك فارغة</p>
                  <p className="text-[10px] text-slate-500 mt-1">أضف أمرك المتكرر مرة واحدة، واستخدمه بضغطة في أي محادثة.</p>
                </div>
              )}
              {myPrompts.map((p) => (
                <div key={p.id} className="card p-3">
                  <div className="flex items-center gap-1.5 mb-1">
                    <span className="text-[11.5px] font-bold text-slate-100 flex-1 min-w-0 truncate">{p.title}</span>
                    <span className="chip">{p.category || 'عام'}</span>
                  </div>
                  <p className="text-[10px] text-slate-400 leading-relaxed line-clamp-3 whitespace-pre-wrap" dir="auto">{p.body}</p>
                  <div className="flex gap-1.5 mt-2">
                    <button onClick={() => useInChat(p.body)} className="flex-1 btn-primary text-white text-[10.5px] font-semibold py-1.5 rounded-lg flex items-center justify-center gap-1">
                      <Icon name="Send" size={11} /> استخدمه
                    </button>
                    <button onClick={() => copy(p.body)} className="px-2 py-1.5 rounded-lg border border-white/[0.09] text-slate-400 hover:text-slate-100" title="نسخ" aria-label={`نسخ الأمر: ${p.title}`}>
                      <Icon name="Copy" size={11} />
                    </button>
                    <button
                      onClick={async () => {
                        try { await db.delete('prompts', p.id); pushToast('حُذف الأمر', 'ok') } catch { pushToast('تعذّر الحذف', 'error') }
                      }}
                      className="px-2 py-1.5 rounded-lg border border-white/[0.09] text-slate-400 hover:text-rose-300 hover:bg-rose-500/10"
                      title="حذف"
                      aria-label={`حذف الأمر: ${p.title}`}
                    >
                      <Icon name="Trash2" size={11} />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="card p-3.5 h-fit">
              <h2 className="text-[12px] font-bold text-slate-100 mb-2 flex items-center gap-1.5">
                <Icon name="Plus" size={13} className="text-indigo-300" /> أمر جديد
              </h2>
              <div className="space-y-2">
                <input
                  value={form.title}
                  onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                  placeholder="العنوان — مثال: مراجعة قرار شراء"
                  className="field rounded-lg px-2.5 py-2 w-full text-[11.5px] text-slate-100 outline-none"
                />
                <input
                  value={form.category}
                  onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
                  placeholder="التصنيف — عام"
                  className="field rounded-lg px-2.5 py-2 w-full text-[11.5px] text-slate-100 outline-none"
                />
                <textarea
                  value={form.body}
                  onChange={(e) => setForm((f) => ({ ...f, body: e.target.value }))}
                  rows={6}
                  placeholder="نص الأمر الكامل… يمكنك استخدام {متغيّر} لتعدله لاحقاً"
                  className="field rounded-lg px-2.5 py-2 w-full text-[11.5px] text-slate-100 outline-none resize-none scroll-thin"
                />
                <button onClick={savePrompt} disabled={busy} className="w-full btn-primary text-white text-[11.5px] font-semibold py-2 rounded-lg disabled:opacity-50">
                  حفظ في المكتبة
                </button>
              </div>
            </div>
          </div>
        )}

        {/* مقاطع نصية */}
        {tab === 'snippets' && (
          <div className="grid lg:grid-cols-3 gap-3">
            <div className="lg:col-span-2 space-y-2">
              {mySnippets.length === 0 && (
                <div className="card p-6 text-center">
                  <Icon name="Files" size={22} className="mx-auto text-slate-600 mb-2" />
                  <p className="text-[11.5px] text-slate-300 font-semibold">لا مقاطع بعد</p>
                  <p className="text-[10px] text-slate-500 mt-1">احفظ هنا ما تنسخه دائماً: بياناتك، توقيعك، أوامر الطرفية، أكواد متكررة.</p>
                </div>
              )}
              {mySnippets.map((s) => (
                <div key={s.id} className="card p-3">
                  <div className="flex items-center gap-1.5 mb-1.5">
                    <Icon name="FileText" size={12} className="text-sky-300 shrink-0" />
                    <span className="text-[11.5px] font-bold text-slate-100 flex-1 min-w-0 truncate">{s.title}</span>
                    <button onClick={() => copy(s.body, 'نُسخ المقطع')} className="p-1 rounded text-slate-500 hover:text-slate-100" title="نسخ" aria-label={`نسخ المقطع: ${s.title}`}>
                      <Icon name="Copy" size={11} />
                    </button>
                    <button
                      onClick={async () => { try { await db.delete('snippets', s.id); pushToast('حُذف المقطع', 'ok') } catch { pushToast('تعذّر الحذف', 'error') } }}
                      className="p-1 rounded text-slate-500 hover:text-rose-300"
                      title="حذف"
                      aria-label={`حذف المقطع: ${s.title}`}
                    >
                      <Icon name="Trash2" size={11} />
                    </button>
                  </div>
                  <pre className="codeblock text-[10.5px] text-slate-300 bg-[#04060C] border border-white/[0.07] rounded-lg p-2 overflow-x-auto scroll-thin max-h-[160px] whitespace-pre-wrap" dir="auto">{s.body}</pre>
                </div>
              ))}
            </div>

            <div className="card p-3.5 h-fit">
              <h2 className="text-[12px] font-bold text-slate-100 mb-2 flex items-center gap-1.5">
                <Icon name="Plus" size={13} className="text-sky-300" /> مقطع جديد
              </h2>
              <div className="space-y-2">
                <input
                  value={snipForm.title}
                  onChange={(e) => setSnipForm((f) => ({ ...f, title: e.target.value }))}
                  placeholder="العنوان — مثال: توقيعي المهني"
                  className="field rounded-lg px-2.5 py-2 w-full text-[11.5px] text-slate-100 outline-none"
                />
                <textarea
                  value={snipForm.body}
                  onChange={(e) => setSnipForm((f) => ({ ...f, body: e.target.value }))}
                  rows={7}
                  placeholder="النص الذي تنسخه كثيراً…"
                  className="field rounded-lg px-2.5 py-2 w-full text-[11.5px] text-slate-100 outline-none resize-none scroll-thin"
                />
                <button onClick={saveSnippet} disabled={busy} className="w-full btn-primary text-white text-[11.5px] font-semibold py-2 rounded-lg disabled:opacity-50">
                  حفظ المقطع
                </button>
              </div>
            </div>
          </div>
        )}

        {/* الدروس */}
        {tab === 'lessons' && (
          <div className="grid lg:grid-cols-3 gap-3">
            <div className="lg:col-span-2 space-y-2">
              {shownLessons.length === 0 && (
                <div className="card p-6 text-center">
                  <Icon name="GraduationCap" size={22} className="mx-auto text-slate-600 mb-2" />
                  <p className="text-[11.5px] text-slate-300 font-semibold">لا دروس بعد</p>
                  <p className="text-[10px] text-slate-500 mt-1">كل درس تكتبه هنا يُحقن في بداية كل محادثة، فلا يتكرر الخطأ.</p>
                </div>
              )}
              {shownLessons.map((l) => (
                <div key={l.id} className="card p-3 flex items-start gap-2">
                  <Icon name="Sparkles" size={12} className="text-amber-300 mt-0.5 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[11.5px] text-slate-200 leading-relaxed">{l.lesson}</p>
                    <div className="flex items-center gap-2 mt-1">
                      <span className="chip">{l.source === 'feedback' ? 'من تقييم رد' : 'يدوي'}</span>
                      {l.mistake && <span className="text-[9px] text-slate-500 truncate">سياق: {l.mistake}</span>}
                    </div>
                  </div>
                  <button onClick={() => removeLesson(l.id)} className="p-1 rounded text-slate-500 hover:text-rose-300 shrink-0" title="حذف" aria-label="حذف الدرس">
                    <Icon name="Trash2" size={12} />
                  </button>
                </div>
              ))}
            </div>
            <div className="card p-3.5 h-fit">
              <h2 className="text-[12px] font-bold text-slate-100 mb-2 flex items-center gap-1.5">
                <Icon name="Plus" size={13} className="text-amber-300" /> درس جديد
              </h2>
              <textarea
                value={lessonDraft}
                onChange={(e) => setLessonDraft(e.target.value)}
                rows={5}
                maxLength={600}
                aria-label="نص الدرس الجديد"
                placeholder="مثال: استخدم دائماً التاريخ الهجري إلى جانب الميلادي"
                className="field rounded-lg px-2.5 py-2 w-full text-[11.5px] text-slate-100 outline-none resize-none scroll-thin"
              />
              <button
                onClick={async () => {
                  if (!lessonDraft.trim()) { pushToast('اكتب الدرس أولاً', 'warn'); return }
                  const ok = await addLesson({ lesson: lessonDraft, source: 'manual' })
                  if (ok) { setLessonDraft(''); pushToast('أُضيف الدرس', 'ok') } else pushToast('تعذّر الحفظ', 'error')
                }}
                disabled={busy}
                className="w-full mt-2 btn-primary text-white text-[11.5px] font-semibold py-2 rounded-lg"
              >
                حفظ الدرس
              </button>
              <p className="text-[9.5px] text-slate-500 mt-2 leading-relaxed">
                يُحقن أول ٦ دروس في كل محادثة جديدة. احتفظ بالأهم في الأعلى بحذف الأقدم.
              </p>
            </div>
          </div>
        )}

        {/* نسخ واستيراد */}
        {tab === 'backup' && (
          <div className="grid sm:grid-cols-2 gap-3">
            <div className="card p-3.5">
              <h2 className="text-[12px] font-bold text-slate-100 mb-1.5 flex items-center gap-1.5">
                <Icon name="Database" size={13} className="text-emerald-300" /> نسخة شاملة (JSON)
              </h2>
              <p className="text-[10.5px] text-slate-400 leading-relaxed mb-2">
                كل محادثاتك وأوامرك ومقاطعك ودروسك في ملف واحد — للاحتفاظ به أو نقله لجهاز آخر.
              </p>
              <div className="flex flex-wrap gap-1.5 mb-2" aria-label="أعداد عناصر النسخة">
                <span className="chip"><Icon name="MessageSquare" size={8} /> {exportPreview ? exportPreview.counts.conversations : conversations.length} {exportPreview ? 'محادثة' : 'محادثة محمّلة'}</span>
                <span className="chip"><Icon name="Bookmark" size={8} /> {exportPreview ? exportPreview.counts.prompts : (prompts || []).length} {exportPreview ? 'أمر' : 'أمر محمّل'}</span>
                <span className="chip"><Icon name="Files" size={8} /> {exportPreview ? exportPreview.counts.snippets : (snippets || []).length} {exportPreview ? 'مقطع' : 'مقطع محمّل'}</span>
                <span className="chip"><Icon name="GraduationCap" size={8} /> {exportPreview ? exportPreview.counts.lessons : validLessons.length} {exportPreview ? 'درس' : 'درس صالح محمّل'}</span>
              </div>
              <button onClick={prepareExport} disabled={busy} className="w-full btn-primary text-white text-[11.5px] font-semibold py-2 rounded-lg disabled:opacity-50 flex items-center justify-center gap-1.5">
                <Icon name="Eye" size={12} /> معاينة النسخة الشاملة
              </button>
              {exportPreview && (
                <div className="mt-3 rounded-lg border border-emerald-400/20 bg-emerald-500/[0.06] p-3" role="region" aria-label="معاينة محتويات النسخة">
                  <p className="text-[10.5px] font-semibold text-slate-100">ستتضمن النسخة هذه البيانات:</p>
                  <p className="text-[10px] text-slate-300 mt-1">{exportPreview.counts.conversations} محادثة، {exportPreview.counts.prompts} أمر، {exportPreview.counts.snippets} مقطع، {exportPreview.counts.lessons} درساً. ستُحفظ كملف JSON على جهازك فقط.</p>
                  <div className="flex flex-wrap gap-2 mt-3">
                    <button onClick={downloadExport} disabled={busy} className="btn-primary px-3 py-1.5 rounded-lg text-[10.5px] text-white font-semibold disabled:opacity-50">تنزيل هذه النسخة</button>
                    <button onClick={() => setExportPreview(null)} disabled={busy} className="px-3 py-1.5 rounded-lg border border-white/10 text-[10.5px] text-slate-300 disabled:opacity-50">إلغاء</button>
                  </div>
                </div>
              )}
            </div>

            <div className="card p-3.5">
              <h2 className="text-[12px] font-bold text-slate-100 mb-1.5 flex items-center gap-1.5">
                <Icon name="FileText" size={13} className="text-sky-300" /> المحادثات كملف نصي
              </h2>
              <p className="text-[10.5px] text-slate-400 leading-relaxed mb-2">
                ملف Markdown مقروء يمكن نسخه أو فتحه بعد ذلك في المحرر أو الطباعة.
              </p>
              <button onClick={prepareMarkdown} disabled={busy} className="w-full px-3 py-2 rounded-lg border border-sky-400/25 bg-sky-500/10 text-sky-200 text-[11.5px] font-semibold disabled:opacity-50 flex items-center justify-center gap-1.5">
                <Icon name="Eye" size={12} /> معاينة Markdown
              </button>
              {markdownPreview && (
                <div className="mt-3 rounded-lg border border-sky-400/20 bg-sky-500/[0.06] p-3" role="region" aria-label="معاينة تصدير Markdown">
                  <p className="text-[10px] text-slate-300">سيُصدّر {markdownPreview.count} محادثة إلى ملف Markdown على جهازك. المعاينة مقتطف من البداية:</p>
                  <pre className="mt-2 max-h-36 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-[#04060C] p-2 text-[9.5px] text-slate-400" dir="auto">{markdownPreview.body.slice(0, 2500)}{markdownPreview.body.length > 2500 ? '\n… (بقية الملف غير معروضة في المعاينة)' : ''}</pre>
                  <div className="flex flex-wrap gap-2 mt-3">
                    <button onClick={downloadMarkdown} disabled={busy} className="px-3 py-1.5 rounded-lg border border-sky-400/25 bg-sky-500/10 text-[10.5px] text-sky-100 font-semibold disabled:opacity-50">تنزيل Markdown</button>
                    <button onClick={() => setMarkdownPreview(null)} disabled={busy} className="px-3 py-1.5 rounded-lg border border-white/10 text-[10.5px] text-slate-300 disabled:opacity-50">إلغاء</button>
                  </div>
                </div>
              )}
            </div>

            <div className="card p-3.5 sm:col-span-2">
              <h2 className="text-[12px] font-bold text-slate-100 mb-1.5 flex items-center gap-1.5">
                <Icon name="UploadCloud" size={13} className="text-violet-300" /> استيراد محادثة
              </h2>
              <p className="text-[10.5px] text-slate-400 leading-relaxed mb-2">
                اختر ملف JSON من نسخة سابقة أو من تصدير محادثة واحدة. تُضاف المحادثات ولا تُحذف القديمة.
              </p>
              <input
                ref={importRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                aria-label="اختر ملف نسخة JSON للاستيراد"
                onChange={(e) => inspectImport(e.target.files?.[0])}
              />
              <button
                onClick={() => importRef.current?.click()}
                disabled={busy}
                className="px-3 py-2 rounded-lg border border-violet-400/25 bg-violet-500/10 text-violet-200 text-[11.5px] font-semibold disabled:opacity-50 flex items-center gap-1.5"
              >
                <Icon name="FolderOpen" size={12} /> اختر ملفاً للاستيراد
              </button>
              {importPreview && (
                <div className="mt-3 rounded-lg border border-violet-400/20 bg-violet-500/[0.06] p-3" role="region" aria-label="معاينة الاستيراد">
                  <p className="text-[11px] font-semibold text-slate-100">معاينة: {importPreview.fileName}</p>
                  <p className="text-[10px] text-slate-300 mt-1">
                    سيُضاف {importPreview.candidates.length} محادثة ({importPreview.candidates.reduce((sum, item) => sum + item.messages.length, 0)} رسالة).
                    {importPreview.rejected > 0 && ` مستبعدة لعدم صلاحيتها: ${importPreview.rejected}.`}
                    {importPreview.omitted > 0 && ` لم تُفحص محادثات تتجاوز الحد (20): ${importPreview.omitted}.`}
                    {importPreview.omittedMessages > 0 && ` اقتصر سجل ${importPreview.omittedMessages} رسالة على أول 60 رسالة في المحادثة.`}
                    {' '}لا تُحذف بيانات موجودة.
                  </p>
                  <ul className="mt-2 max-h-28 overflow-y-auto space-y-1" aria-label="المحادثات التي ستُضاف">
                    {importPreview.candidates.map((item, index) => (
                      <li key={`${item.title}-${index}`} className="text-[9.5px] text-slate-400 truncate">
                        {item.title} — {item.messages.length} رسالة
                      </li>
                    ))}
                  </ul>
                  <div className="flex gap-2 mt-3">
                    <button onClick={confirmImport} disabled={busy} className="btn-primary px-3 py-1.5 rounded-lg text-[10.5px] text-white font-semibold disabled:opacity-50">
                      تأكيد الاستيراد
                    </button>
                    <button onClick={() => setImportPreview(null)} disabled={busy} className="px-3 py-1.5 rounded-lg border border-white/10 text-[10.5px] text-slate-300 disabled:opacity-50">
                      إلغاء
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
