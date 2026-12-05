import { useMemo, useRef, useState } from 'react'
import Icon from '../../components/Icon'

const TEMPLATES = [
  { id: 'scratch', label: 'من الصفر', prompt: '' },
  {
    id: 'landing',
    label: 'قالب صفحة تعريفية',
    prompt: 'أنشئ صفحة هبوط تعريفية احترافية: قسم بطل بخلفية متدرجة وعنوان جذاب وزر دعوة رئيسي، أقسام مميزات وأسعار وآراء عملاء وأسئلة شائعة، ونموذج تواصل بتحقق كامل وحالات نجاح وخطأ، بتصميم داكن أنيق متجاوب.',
  },
  {
    id: 'dashboard',
    label: 'قالب لوحة تحكم',
    prompt: 'أنشئ لوحة تحكم إدارية حديثة: شريط جانبي للتنقل، بطاقات مؤشرات رئيسية، جدول بيانات ببحث فوري وفلترة وترتيب، ورسم بياني SVG من بيانات حقيقية يدخلها المستخدم، مع حفظ كل شيء في localStorage.',
  },
  { id: 'store', label: 'قالب متجر', prompt: 'أنشئ متجرًا إلكترونيًا مصغرًا كاملًا: شبكة منتجات بصور مولدة بـ CSS/SVG، بحث وتصنيفات، صفحة منتج، سلة مشتريات وإتمام طلب وهمي، وحفظ السلة والطلبات في localStorage.' },
  { id: 'tasks', label: 'قالب مهام', prompt: 'أنشئ تطبيق إدارة مهام عربيًا: إضافة وتعديل وإتمام وحذف، أولويات وتواريخ استحقاق، تصفية حسب الحالة، إحصاءات أسبوعية، وحفظ في localStorage.' },
  { id: 'invoice', label: 'قالب فواتير', prompt: 'أنشئ نظام فواتير: إنشاء فاتورة ببنود متعددة، حساب الإجمالي والضريبة والخصم، معاينة قابلة للطباعة، وسجل فواتير محفوظ في localStorage.' },
  { id: 'quiz', label: 'قالب اختبارات', prompt: 'أنشئ تطبيق اختبارات تفاعليًا: بنك أسئلة، مؤقّت، تصحيح فوري مع تعليل، نتيجة ومراجعة إجابات، وحفظ أفضل النتائج في localStorage.' },
  { id: 'portfolio', label: 'قالب أعمال', prompt: 'أنشئ صفحة محفظة أعمال احترافية: قسم بطل، نبذة، مهارات، معرض مشاريع بتصفية حسب النوع، آراء عملاء، ونموذج تواصل بتحقق كامل.' },
  { id: 'booking', label: 'قالب حجوزات', prompt: 'أنشئ نظام حجوزات: قائمة خدمات/مواعيد، نموذج حجز باختيار التاريخ والوقت، تأكيد الحجز، وإدارة حجوزاتي المحفوظة في localStorage.' },
]

const QUICK_IDEAS = [
  { icon: 'ListChecks', title: 'تطبيق مهام', text: 'ابنِ تطبيق إدارة مهام عربي كامل: إضافة، تعديل، إتمام، حذف، تصفية، وحفظ في المتصفح.' },
  { icon: 'Receipt', title: 'نظام فواتير', text: 'ابنِ تطبيق فواتير: إضافة بنود، حساب الإجمالي والضريبة، وطباعة الفاتورة.' },
  { icon: 'BarChart3', title: 'لوحة تحليلات', text: 'ابنِ لوحة تحليلات بمخططات حقيقية من بيانات تجريبية قابلة للتعديل، مع فلاتر.' },
  { icon: 'Layout', title: 'صفحة هبوط', text: 'ابنِ صفحة هبوط لشركة استشارات تقنية مع أقسام وأسعار ونموذج تواصل يعمل.' },
  { icon: 'Calculator', title: 'آلة حاسبة علمية', text: 'ابنِ آلة حاسبة علمية تعمل بلوحة المفاتيح وتاريخ عمليات.' },
]

const QUICK_TEMPLATES = [
  { label: 'لوحة تحكم', icon: 'Layout', text: 'ابنِ لوحة تحكم عربية RTL: شريط جانبي، بطاقات مؤشرات، مخطط أعمدة، وجدول أحدث الطلبات بمنطق فلترة حقيقي.' },
  { label: 'متجر', icon: 'Store', text: 'ابنِ متجر إلكتروني مصغّر: شبكة منتجات، بحث، سلة، وحساب إجمالي مع حفظ السلة في المتصفح.' },
  { label: 'حاسبة', icon: 'Calculator', text: 'ابنِ آلة حاسبة علمية: دعم لوحة المفاتيح، تاريخ العمليات، ونسخ النتيجة.' },
  { label: 'مؤقت بومودورو', icon: 'Clock', text: 'ابنِ مؤقت بومودورو: جلسات عمل/راحة، إشعار صوتي، إحصاء جلسات اليوم، وحفظ الحالة.' },
  { label: 'اختبار', icon: 'ListChecks', text: 'ابنِ تطبيق اختبار: أسئلة اختيار متعدد وصح/خطأ، تصحيح فوري، درجة نهائية، وإعادة المحاولة.' },
  { label: 'دفتر ملاحظات', icon: 'FileText', text: 'ابنِ دفتر ملاحظات: إضافة/حذف/بحث، وسوم، وتصدير الملاحظات كملف نصي.' },
  { label: 'معرض صور', icon: 'Image', text: 'ابنِ معرض صور بسيط: إضافة صور برابط، عرض شبكي، ونافذة عرض كاملة مع تنقّل.' },
  { label: 'محفظة أعمال', icon: 'Frame', text: 'ابنِ صفحة محفظة أعمال: نبذة، مشاريع، مهارات، ونموذج تواصل يتحقق من المدخلات.' },
]

const QUICK_GAMES = [
  { label: 'لعبة منصات 2D', icon: 'Puzzle', text: 'أنشئ لعبة منصات احترافية ثنائية الأبعاد باستخدام Phaser 3: شخصية أصلية تتحرك وتقفز، مستويات قابلة للعب، منصات وتصادمات صحيحة، عناصر جمع، أعداء، نقاط وصحة، قائمة بداية وإيقاف مؤقت وإعادة تشغيل، وتحكم بلوحة المفاتيح واللمس. اجعلها متجاوبة ولا تستخدم بيانات أو صوراً وهمية من API.' },
  { label: 'لعبة فضاء 2D', icon: 'Puzzle', text: 'أنشئ لعبة فضاء احترافية قابلة للعب باستخدام Phaser 3: حركة سفينة سلسة، إطلاق وتصادمات، موجات أعداء متدرجة، نقاط وصحة، مؤثرات مرئية مولدة برمجياً، شاشة بداية ونهاية وإعادة تشغيل، ودعم الهاتف واللمس ولوحة المفاتيح.' },
  { label: 'لعبة 3D', icon: 'Boxes', text: 'أنشئ لعبة استكشاف ثلاثية الأبعاد باستخدام Three.js: مشهد 3D حقيقي بكاميرا وإضاءة وظلال وأهداف تفاعلية وحركة، واجهة HUD، تعليمات وتحكم لوحة مفاتيح ولمس، ومستويات أداء مناسبة للهاتف. استخدم أشكالاً وخامات مولدة برمجياً ولا تدّعِ وجود أصول غير موجودة.' },
]

function timeAgo(iso) {
  if (!iso) return ''
  const delta = Date.now() - new Date(iso).getTime()
  if (!Number.isFinite(delta) || delta < 0) return ''
  const minutes = Math.floor(delta / 60000)
  if (minutes < 1) return 'الآن'
  if (minutes < 60) return `منذ ${minutes} دقيقة`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return hours === 1 ? 'منذ ساعة' : `منذ ${hours} ساعة`
  const days = Math.floor(hours / 24)
  if (days === 1) return 'منذ يوم'
  return `منذ ${days} أيام`
}

/**
 * Builder home: hero prompt box + templates + the user's separate
 * projects grid. Background stays the host app's dark sections theme
 * (Shell atmosphere/grid show through); the emerald accent of the
 * reference design is used for hero, primary action, and badges.
 */
export default function HomeView({ projects, loaded, onOpen, onNew, onDelete, onRename, onStart, onGoDashboard, onGoSettings }) {
  const [query, setQuery] = useState('')
  const [promptText, setPromptText] = useState('')
  const [target, setTarget] = useState('web')
  const [template, setTemplate] = useState('scratch')
  const [menuId, setMenuId] = useState(null)
  const promptRef = useRef(null)

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return projects
    return projects.filter((p) => `${p.title} ${p.snippet || ''}`.toLowerCase().includes(q))
  }, [projects, query])

  const start = () => {
    const templatePrompt = TEMPLATES.find((t) => t.id === template)?.prompt || ''
    const text = promptText.trim()
    if (!templatePrompt && !text) { onNew(); return }
    onStart({ promptText: text, target, templatePrompt })
  }

  const pickPrompt = (text) => {
    setTemplate('scratch')
    setPromptText(text)
    promptRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    window.setTimeout(() => promptRef.current?.focus({ preventScroll: true }), 350)
  }

  const handleMenuRename = (project) => {
    setMenuId(null)
    const next = window.prompt('اسم المشروع الجديد', project.title)
    if (next && next.trim() && next.trim() !== project.title) onRename(project.id, next.trim())
  }

  const handleMenuDelete = (project) => {
    setMenuId(null)
    if (window.confirm(`حذف مشروع «${project.title}» نهائيًا؟`)) onDelete(project.id)
  }

  return (
    <div className="relative h-full min-h-0 overflow-y-auto scroll-thin">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[430px]"
        style={{ background: 'radial-gradient(ellipse 640px 320px at 50% 0%, rgba(52,211,153,0.16), transparent 70%)' }}
      />

      {/* شريط التنقل */}
      <header className="sticky top-0 z-30 border-b border-white/[0.06] bg-[#070A12]/85 backdrop-blur-xl">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-2 px-4">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-400 to-teal-500 shadow-lg shadow-emerald-500/20">
            <Icon name="Sparkles" size={15} className="text-[#052e22]" strokeWidth={2.2} />
          </span>
          <span className="text-[13px] font-extrabold text-slate-100">منشئ التطبيقات</span>
          <nav className="ms-3 hidden items-center gap-1 sm:flex" aria-label="التنقل الرئيسي للمنشئ">
            <span className="rounded-lg bg-emerald-400/10 px-2.5 py-1 text-[11px] font-bold text-emerald-300">مشاريعي</span>
            <button type="button" onClick={onNew} className="rounded-lg px-2.5 py-1 text-[11px] font-semibold text-slate-300 transition hover:bg-white/[0.06] hover:text-white">
              مشروع جديد
            </button>
          </nav>
          <div className="ms-auto flex items-center gap-1">
            <button type="button" onClick={onGoDashboard} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-slate-300 transition hover:bg-white/[0.06] hover:text-white">
              <Icon name="LayoutDashboard" size={13} /> لوحة القيادة
            </button>
            <button type="button" onClick={onGoSettings} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-slate-300 transition hover:bg-white/[0.06] hover:text-white">
              <Icon name="Settings" size={13} /> الإعدادات
            </button>
          </div>
        </div>
      </header>

      <main className="relative mx-auto w-full max-w-6xl px-4 pb-14">
        {/* البطل + بطاقة الإنشاء */}
        <section className="pb-10 pt-14 text-center sm:pt-20">
          <h1
            className="mx-auto max-w-2xl text-4xl font-black leading-tight sm:text-5xl"
            style={{ backgroundImage: 'linear-gradient(90deg,#6ee7b7,#34d399,#2dd4bf)', WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent' }}
          >
            منشئ التطبيقات بالذكاء الاصطناعي
          </h1>
          <p className="mt-3 text-[13px] text-slate-400 sm:text-sm">صف فكرتك واحصل على تطبيق حقيقي يعمل — ويب متجاوب أو واجهة جوال.</p>

          <div className="mx-auto mt-8 w-full max-w-2xl rounded-2xl border border-white/[0.09] bg-[#0B0F16]/90 p-3 text-right shadow-2xl shadow-black/50">
            <textarea
              ref={promptRef}
              value={promptText}
              onChange={(e) => setPromptText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); start() } }}
              rows={3}
              placeholder="مثال: متجر إلكتروني للأجهزة مع صفحات منتجات وسلة مشتريات ودفع…"
              aria-label="وصف التطبيق الجديد"
              className="w-full resize-none bg-transparent px-2 py-1 text-[13px] leading-relaxed text-slate-100 outline-none placeholder:text-slate-500"
            />
            <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-white/[0.06] pt-2.5">
              <div className="flex items-center gap-1 rounded-xl border border-white/[0.08] bg-white/[0.02] p-1" role="group" aria-label="منصة التطبيق">
                <button
                  type="button"
                  onClick={() => setTarget('web')}
                  aria-pressed={target === 'web'}
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[10.5px] font-semibold transition ${target === 'web' ? 'bg-white/[0.09] text-white' : 'text-slate-400 hover:text-slate-200'}`}
                >
                  <Icon name="Globe" size={12} /> ويب
                </button>
                <button
                  type="button"
                  onClick={() => setTarget('android')}
                  aria-pressed={target === 'android'}
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[10.5px] font-semibold transition ${target === 'android' ? 'bg-white/[0.09] text-white' : 'text-slate-400 hover:text-slate-200'}`}
                >
                  <Icon name="Smartphone" size={12} /> Android
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-1 rounded-xl border border-white/[0.08] bg-white/[0.02] p-1" role="group" aria-label="قالب البداية">
                {TEMPLATES.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTemplate(t.id)}
                    aria-pressed={template === t.id}
                    className={`rounded-lg px-2.5 py-1 text-[10.5px] font-semibold transition ${template === t.id ? 'bg-white/[0.09] text-white' : 'text-slate-400 hover:text-slate-200'}`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={start}
                className="ms-auto inline-flex items-center gap-1.5 rounded-xl bg-emerald-400 px-4 py-2 text-[12px] font-extrabold text-[#052e22] shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-300"
              >
                ابدأ البناء <Icon name="ArrowLeft" size={14} strokeWidth={2.4} />
              </button>
            </div>
          </div>
        </section>

        {/* أفكار وقوالب جاهزة — مكانها هنا في الصفحة الأولى حيث تُكتب الفكرة */}
        <section className="pb-10" aria-labelledby="ideas-title">
          <h2 id="ideas-title" className="text-[15px] font-extrabold text-slate-100">أفكار تبدأ بها</h2>
          <p className="mt-1 text-[11px] text-slate-500">اختر فكرة فتُكتب في بطاقة الإنشاء أعلاه — عدّلها بحرية ثم اضغط «ابدأ البناء».</p>
          <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {QUICK_IDEAS.map((idea) => (
              <button
                key={idea.title}
                type="button"
                onClick={() => pickPrompt(idea.text)}
                className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-3 text-right transition hover:border-emerald-300/30 hover:bg-white/[0.035]"
              >
                <span className="flex items-center gap-2">
                  <Icon name={idea.icon} size={14} className="shrink-0 text-emerald-300" />
                  <span className="text-[12px] font-bold text-slate-100">{idea.title}</span>
                </span>
                <span className="mt-1 block text-[10.5px] leading-relaxed text-slate-400">{idea.text}</span>
              </button>
            ))}
          </div>

          <p className="mb-1.5 mt-5 text-[11px] font-bold text-slate-400">قوالب جاهزة</p>
          <div className="flex flex-wrap gap-1.5">
            {QUICK_TEMPLATES.map((t) => (
              <button
                key={t.label}
                type="button"
                onClick={() => pickPrompt(t.text)}
                className="inline-flex items-center gap-1 rounded-full border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 text-[10.5px] font-semibold text-slate-300 transition hover:border-emerald-300/30 hover:text-emerald-200"
              >
                <Icon name={t.icon} size={11} /> {t.label}
              </button>
            ))}
          </div>

          <p className="mb-1.5 mt-4 text-[11px] font-bold text-slate-400">ألعاب قابلة للّعب</p>
          <div className="flex flex-wrap gap-1.5">
            {QUICK_GAMES.map((g) => (
              <button
                key={g.label}
                type="button"
                onClick={() => pickPrompt(g.text)}
                className="inline-flex items-center gap-1 rounded-full border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 text-[10.5px] font-semibold text-slate-300 transition hover:border-emerald-300/30 hover:text-emerald-200"
              >
                <Icon name={g.icon} size={11} /> {g.label}
              </button>
            ))}
          </div>
        </section>

        {/* المشاريع */}
        <section aria-labelledby="my-projects-title">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <h2 id="my-projects-title" className="text-lg font-extrabold text-slate-100">مشاريعك</h2>
            <div className="ms-auto flex items-center gap-2">
              <label className="relative">
                <span className="sr-only">بحث في المشاريع</span>
                <Icon name="Search" size={13} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="ابحث في المشاريع…"
                  className="w-44 rounded-xl border border-white/[0.08] bg-white/[0.03] py-1.5 pl-3 pr-8 text-[11px] text-slate-100 outline-none placeholder:text-slate-500 focus:border-emerald-300/40"
                />
              </label>
              <button type="button" onClick={onNew} className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.03] px-3 py-1.5 text-[11px] font-semibold text-slate-200 transition hover:border-emerald-300/30 hover:text-emerald-200">
                <Icon name="Plus" size={13} /> مشروع جديد
              </button>
            </div>
          </div>

          {!loaded ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true">
              {[0, 1, 2].map((i) => <div key={i} className="h-28 animate-pulse rounded-2xl border border-white/[0.06] bg-white/[0.02]" />)}
            </div>
          ) : filtered.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/[0.1] bg-white/[0.015] px-5 py-10 text-center">
              <Icon name="LayoutTemplate" size={26} className="mx-auto mb-2 text-slate-600" />
              <p className="text-[12px] font-semibold text-slate-300">{query.trim() ? 'لا مشاريع مطابقة لبحثك' : 'لا مشاريع بعد'}</p>
              <p className="mt-1 text-[11px] text-slate-500">ابدأ مشروعك الأول من بطاقة الإنشاء أعلاه — كل مشروع يُحفظ منفصلًا هنا.</p>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {filtered.map((project) => (
                <article
                  key={project.id}
                  className="group relative cursor-pointer rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4 transition hover:border-emerald-300/30 hover:bg-white/[0.035]"
                  onClick={() => onOpen(project.id)}
                >
                  <div className="flex items-start gap-2">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-emerald-300/20 bg-emerald-400/[0.07]">
                      <Icon name="Globe" size={15} className="text-emerald-300" />
                    </span>
                    <h3 className="min-w-0 flex-1 truncate pt-1 text-[13px] font-bold text-slate-100">{project.title}</h3>
                    <span className="relative shrink-0">
                      <button
                        type="button"
                        aria-label={`خيارات مشروع ${project.title}`}
                        onClick={(e) => { e.stopPropagation(); setMenuId(menuId === project.id ? null : project.id) }}
                        className="rounded-lg p-1 text-slate-500 transition hover:bg-white/[0.06] hover:text-slate-200"
                      >
                        <Icon name="MoreVertical" size={15} />
                      </button>
                      {menuId === project.id && (
                        <span className="absolute left-0 top-8 z-30 block w-40 rounded-xl border border-white/[0.1] bg-[#0D1220] p-1 shadow-2xl shadow-black/60">
                          <button type="button" onClick={(e) => { e.stopPropagation(); setMenuId(null); onOpen(project.id) }} className="flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-right text-[11px] text-slate-200 hover:bg-white/[0.06]">
                            <Icon name="FolderOpen" size={12} /> فتح المشروع
                          </button>
                          <button type="button" onClick={(e) => { e.stopPropagation(); handleMenuRename(project) }} className="flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-right text-[11px] text-slate-200 hover:bg-white/[0.06]">
                            <Icon name="Pencil" size={12} /> إعادة تسمية
                          </button>
                          <button type="button" onClick={(e) => { e.stopPropagation(); handleMenuDelete(project) }} className="flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-right text-[11px] text-rose-300 hover:bg-rose-400/10">
                            <Icon name="Trash2" size={12} /> حذف المشروع
                          </button>
                        </span>
                      )}
                    </span>
                  </div>
                  <p className="mt-2 line-clamp-2 min-h-[32px] text-[11px] leading-relaxed text-slate-400">
                    {project.snippet || 'مشروع فارغ — افتحه لبدء البناء'}
                  </p>
                  <div className="mt-3 flex items-center gap-1.5">
                    <span className="text-[10px] text-slate-500">{timeAgo(project.updatedAt)}</span>
                    <span className="ms-auto flex items-center gap-1.5">
                      {project.publishedUrl && <span className="rounded-md bg-emerald-400 px-1.5 py-0.5 text-[9px] font-extrabold text-[#052e22]">منشور</span>}
                      <span className={`rounded-md border px-1.5 py-0.5 text-[9px] font-bold ${project.fileCount > 0 ? 'border-emerald-300/30 text-emerald-300' : 'border-white/[0.12] text-slate-400'}`}>
                        {project.fileCount > 0 ? 'جاهز' : 'مسودة'}
                      </span>
                      <span className="rounded-md border border-white/[0.12] px-1.5 py-0.5 text-[9px] text-slate-400">{project.fileCount} ملف</span>
                    </span>
                  </div>
                </article>
              ))}
            </div>
          )}
          <p className="mt-6 text-center text-[10px] text-slate-600">كل مشروع يُحفظ منفصلًا في مساحة حسابك/جهازك — فتح أي مشروع لا يمسّ المشاريع الأخرى.</p>
        </section>
      </main>
    </div>
  )
}
