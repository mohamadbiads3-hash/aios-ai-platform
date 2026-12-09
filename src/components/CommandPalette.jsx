import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import Icon from './Icon'
import { useApp } from '../hooks/useAppState'
import { searchCapabilities } from '../capabilities'
import { CLOUD_PROFILES } from '../engine'

const PAGES = [
  { label: 'لوحة القيادة', to: '/dashboard', icon: 'LayoutDashboard' },
  { label: 'المحادثة الذكية', to: '/chat', icon: 'MessageSquare' },
  { label: 'محرك البحث', to: '/search', icon: 'Search' },
  { label: 'استوديو بناء التطبيقات', to: '/builder', icon: 'LayoutTemplate' },
  { label: 'مركز التحكم بالكمبيوتر', to: '/pc', icon: 'Monitor' },
  { label: 'مركز النماذج المحلية', to: '/models', icon: 'HardDrive' },
  { label: 'مختبر النماذج والقياس', to: '/lab', icon: 'FlaskConical' },
  { label: 'لوحة التحكم الإدارية', to: '/admin', icon: 'Crown' },
  { label: 'دليل المنصة', to: '/guide', icon: 'BookOpen' },
  { label: 'مركز الاتصال والتشخيص', to: '/status', icon: 'Plug' },
  { label: 'مركز المساعدة', to: '/help', icon: 'CircleHelp' },
  { label: 'مركز الخصوصية والصلاحيات', to: '/privacy', icon: 'ShieldCheck' },
  { label: 'سجل نشاط الجلسة', to: '/activity', icon: 'History' },
  { label: 'التهيئة الأولية', to: '/setup', icon: 'Compass' },
]

export default function CommandPalette({ open, onOpenChange }) {
  const { settings, setSettings, conversations, setActiveId, createConversation, pushToast, workflows, lessons } = useApp()
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const inputRef = useRef(null)
  const listRef = useRef(null)

  useEffect(() => {
    if (!open) { setQuery(''); setIndex(0); return }
    setTimeout(() => inputRef.current?.focus(), 40)
  }, [open])

  const items = useMemo(() => {
    const q = query.trim().toLowerCase()
    const out = []

    // إجراءات
    const actions = [
      { kind: 'action', label: 'محادثة جديدة', hint: 'Ctrl+N', icon: 'Plus', run: () => { createConversation(); navigate('/chat') } },
      { kind: 'action', label: settings.provider === 'local' ? 'التبديل إلى الوضع السحابي' : 'التبديل إلى الوضع المحلي', icon: 'Cpu', run: () => setSettings({ provider: settings.provider === 'local' ? 'cloud' : 'local' }) },
      { kind: 'action', label: settings.webSearch ? 'إيقاف بحث الويب' : 'تفعيل بحث الويب', icon: 'Search', run: () => setSettings({ webSearch: !settings.webSearch }) },
      { kind: 'action', label: settings.showThinking === false ? 'إظهار التفكير الحيّ' : 'إخفاء التفكير الحيّ', icon: 'Brain', run: () => setSettings({ showThinking: settings.showThinking === false }) },
      { kind: 'action', label: settings.autoRoute === false ? 'تفعيل اختيار الأداة تلقائياً' : 'إيقاف اختيار الأداة تلقائياً', icon: 'Wand2', run: () => setSettings({ autoRoute: settings.autoRoute === false }) },
      { kind: 'action', label: 'إيقاف كل عمليات الكمبيوتر فورًا', hint: 'طوارئ', icon: 'OctagonX', run: () => { window.dispatchEvent(new Event('aios-stop-all')); pushToast('أُوقفت كل عمليات الكمبيوتر', 'warn') } },
      { kind: 'action', label: 'فتح مركز الكمبيوتر (المهمة العملاقة)', icon: 'Rocket', run: () => navigate('/pc') },
      { kind: 'action', label: 'أداة: كلمة مرور آمنة', icon: 'Key', run: () => { window.dispatchEvent(new CustomEvent('aios:prompt', { detail: { text: 'أنشئ كلمة مرور آمنة بطول 20 حرفًا' } })); navigate('/chat') } },
      { kind: 'action', label: 'أداة: منسق JSON', icon: 'Braces', run: () => { window.dispatchEvent(new CustomEvent('aios:prompt', { detail: { text: 'نسّق هذا JSON:' } })); navigate('/chat') } },
      { kind: 'action', label: 'أداة: بصمة SHA', icon: 'ShieldCheck', run: () => { window.dispatchEvent(new CustomEvent('aios:prompt', { detail: { text: 'احسب بصمة SHA-256 للنص:' } })); navigate('/chat') } },
      { kind: 'action', label: 'أداة: ألوان وتباين WCAG', icon: 'Palette', run: () => { window.dispatchEvent(new CustomEvent('aios:prompt', { detail: { text: 'حوّل هذا اللون واعرض تباينه: #3B82F6' } })); navigate('/chat') } },
      { kind: 'action', label: 'أداة: أرقام رومانية', icon: 'Type', run: () => { window.dispatchEvent(new CustomEvent('aios:prompt', { detail: { text: 'حوّل الرقم 2026 إلى روماني' } })); navigate('/chat') } },
      { kind: 'action', label: 'أداة: شفرة مورس', icon: 'Radio', run: () => { window.dispatchEvent(new CustomEvent('aios:prompt', { detail: { text: 'حوّل هذا النص إلى مورس: Hello World' } })); navigate('/chat') } },
      { kind: 'action', label: 'أداة: شفرة سيزار', icon: 'Lock', run: () => { window.dispatchEvent(new CustomEvent('aios:prompt', { detail: { text: 'شفّر هذا النص بسيزار إزاحة 3: Hello' } })); navigate('/chat') } },
      { kind: 'action', label: 'أداة: محول الأساس العددي', icon: 'Code2', run: () => { window.dispatchEvent(new CustomEvent('aios:prompt', { detail: { text: 'حوّل العدد 255 من عشري إلى ثنائي وست عشري' } })); navigate('/chat') } },
      { kind: 'action', label: 'أداة: عدّاد تنازلي', icon: 'Clock', run: () => { window.dispatchEvent(new CustomEvent('aios:prompt', { detail: { text: 'حوّل 3661 ثانية إلى عدّاد ساعات ودقائق وثوانٍ' } })); navigate('/chat') } },
      { kind: 'action', label: 'أداة: حاسبة BMI', icon: 'Heart', run: () => { window.dispatchEvent(new CustomEvent('aios:prompt', { detail: { text: 'احسب BMI لوزن 70 كغ وطول 175 سم' } })); navigate('/chat') } },
      { kind: 'action', label: 'أداة: حاسبة النسب', icon: 'Calculator', run: () => { window.dispatchEvent(new CustomEvent('aios:prompt', { detail: { text: 'ما نسبة 45 من 180؟' } })); navigate('/chat') } },
      { kind: 'action', label: 'أداة: تقسيم الفاتورة', icon: 'Wallet', run: () => { window.dispatchEvent(new CustomEvent('aios:prompt', { detail: { text: 'قسّم فاتورة 120 على 4 أشخاص مع بقشيش 10%' } })); navigate('/chat') } },
      { kind: 'action', label: 'أداة: عبارة مرور', icon: 'Key', run: () => { window.dispatchEvent(new CustomEvent('aios:prompt', { detail: { text: 'أنشئ عبارة مرور من 5 كلمات' } })); navigate('/chat') } },
      { kind: 'action', label: 'أداة: ترميز Base32', icon: 'FileCode2', run: () => { window.dispatchEvent(new CustomEvent('aios:prompt', { detail: { text: 'رمّز هذا النص بـ Base32: مرحبا بالعالم' } })); navigate('/chat') } },
      { kind: 'action', label: 'أداة: مستخرج مسار JSON', icon: 'Search', run: () => { window.dispatchEvent(new CustomEvent('aios:prompt', { detail: { text: 'استخرج قيمة JSONPath $.name من هذا JSON: {"name":"أحمد","age":30}' } })); navigate('/chat') } },
      { kind: 'action', label: 'أداة: إحصائيات أعمدة CSV', icon: 'BarChart3', run: () => { window.dispatchEvent(new CustomEvent('aios:prompt', { detail: { text: 'إحصائيات أعمدة CSV التالية:\nالاسم,العمر\nأحمد,30\nسارة,25' } })); navigate('/chat') } },
      { kind: 'action', label: 'أداة: بيانات وهمية عربية', icon: 'Users', run: () => { window.dispatchEvent(new CustomEvent('aios:prompt', { detail: { text: 'أنشئ 5 صفوف بيانات وهمية عربية' } })); navigate('/chat') } },
      { kind: 'action', label: 'أداة: مولّد لوحات ألوان', icon: 'Palette', run: () => { window.dispatchEvent(new CustomEvent('aios:prompt', { detail: { text: 'اقترح لوحة ألوان متناسقة من 5 ألوان لمتجر عصري' } })); navigate('/chat') } },
      { kind: 'action', label: 'أداة: روابط مشاركة واتساب وبريد', icon: 'Send', run: () => { window.dispatchEvent(new CustomEvent('aios:prompt', { detail: { text: 'اصنع رابط مشاركة واتساب لرقم 970599000000 ونص: مرحبًا' } })); navigate('/chat') } },
    ]
    for (const a of actions) {
      if (!q || a.label.toLowerCase().includes(q)) out.push(a)
    }

    // صفحات
    for (const p of PAGES) {
      if (!q || p.label.toLowerCase().includes(q)) {
        out.push({ kind: 'page', label: p.label, icon: p.icon, hint: 'انتقال', run: () => navigate(p.to) })
      }
    }

    // مسارات سحابية
    for (const p of CLOUD_PROFILES) {
      const label = `مسار سحابي: ${p.name}`
      if (q && !label.toLowerCase().includes(q) && !p.desc.toLowerCase().includes(q)) continue
      out.push({ kind: 'profile', label, icon: p.icon, hint: settings.cloudProfile === p.id ? 'نشط' : 'تبديل', run: () => setSettings({ cloudProfile: p.id, provider: 'cloud' }) })
    }

    // محادثات
    if (q) {
      for (const c of conversations.slice(0, 40)) {
        const matchingMessage = (c.messages || []).some((m) => String(m.content || '').toLowerCase().includes(q))
        if (!(c.title || '').toLowerCase().includes(q) && !matchingMessage) continue
        out.push({ kind: 'conv', label: c.title || 'محادثة', icon: 'MessageSquare', hint: matchingMessage ? 'مطابقة في الرسائل المحمّلة' : 'محادثة محفوظة', run: () => { setActiveId(c.id); navigate('/chat') } })
      }
      for (const cap of searchCapabilities(q, 30)) {
        out.push({
          kind: 'cap',
          label: cap.title,
          sub: cap.desc,
          icon: cap.icon,
          hint: 'قدرة',
          run: () => { createConversation({ title: `قدرة: ${cap.title}`, capabilityId: cap.id }); navigate('/chat') },
        })
      }
      for (const lesson of lessons) {
        if (`${lesson.lesson} ${lesson.mistake}`.toLowerCase().includes(q)) {
          out.push({ kind: 'lesson', label: lesson.lesson, sub: 'درس محفوظ — اسأل عنه في المحادثة', icon: 'GraduationCap', hint: 'درس', run: () => { window.dispatchEvent(new CustomEvent('aios:prompt', { detail: { text: 'اعرض دروسي المستفادة وملخص أخطائي وكيف أراجعها' } })); navigate('/chat') } })
        }
      }
    }

    return out.slice(0, 40)
  }, [query, settings, conversations, workflows, lessons, createConversation, navigate, setActiveId, setSettings])

  useEffect(() => { setIndex(0) }, [query])

  useEffect(() => {
    const el = listRef.current?.querySelector(`[data-idx="${index}"]`)
    if (el) el.scrollIntoView({ block: 'nearest' })
  }, [index])

  if (!open) return null
  const mount = document.getElementById('app-shell') || document.body

  const runItem = (item) => {
    try { item.run() } catch { pushToast('تعذّر تنفيذ الأمر', 'error') }
    onOpenChange(false)
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[92] bg-black/70 backdrop-blur-sm flex items-start justify-center px-3 pt-[12vh] anim-fade"
      style={{ height: 'var(--visual-height, 100dvh)' }}
      onClick={() => onOpenChange(false)}
    >
      <div
        className="w-full max-w-lg glass rounded-2xl overflow-hidden shadow-2xl shadow-black/70 anim-pop"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 px-3 py-2.5 border-b border-white/[0.07]">
          <Icon name="Command" size={14} className="text-indigo-300 shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') { e.preventDefault(); onOpenChange(false) }
              if (e.key === 'ArrowDown') { e.preventDefault(); setIndex((i) => Math.min(items.length - 1, i + 1)) }
              if (e.key === 'ArrowUp') { e.preventDefault(); setIndex((i) => Math.max(0, i - 1)) }
              if (e.key === 'Enter' && items[index]) { e.preventDefault(); runItem(items[index]) }
            }}
            placeholder="ابحث عن صفحة، محادثة، قدرة، أو أمر…"
            className="bg-transparent outline-none flex-1 text-[13px] text-slate-100 placeholder:text-slate-500"
          />
          <kbd className="hidden sm:block text-[9px] text-slate-500 border border-white/10 rounded px-1 py-0.5">Esc</kbd>
        </div>

        <div ref={listRef} className="max-h-[52vh] overflow-y-auto scroll-thin p-1.5">
          {items.length === 0 && (
            <p className="text-center text-[11px] text-slate-500 py-6">لا نتائج</p>
          )}
          {items.map((item, i) => (
            <button
              key={`${item.kind}_${item.label}_${i}`}
              data-idx={i}
              onMouseEnter={() => setIndex(i)}
              onClick={() => runItem(item)}
              className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-right transition-colors ${i === index ? 'bg-indigo-500/18 border border-indigo-400/25' : 'border border-transparent hover:bg-white/[0.05]'}`}
            >
              <Icon name={item.icon} size={12} className={i === index ? 'text-indigo-200' : 'text-slate-500'} />
              <span className="min-w-0 flex-1">
                <span className="block text-[11.5px] text-slate-100 truncate">{item.label}</span>
                {item.sub && <span className="block text-[9px] text-slate-500 truncate">{item.sub}</span>}
              </span>
              {item.hint && <span className="text-[9px] text-slate-500 shrink-0">{item.hint}</span>}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 px-3 py-1.5 border-t border-white/[0.06] text-[9px] text-slate-500">
          <span>↑↓ تنقّل</span>
          <span>·</span>
          <span>Enter تنفيذ</span>
          <span className="ms-auto">(Ctrl+Shift+P)</span>
        </div>
      </div>
    </div>,
    mount,
  )
}
