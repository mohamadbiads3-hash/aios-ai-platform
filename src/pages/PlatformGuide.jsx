import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Icon from '../components/Icon'
import { useApp } from '../hooks/useAppState'
import { CAPABILITY_TABS, ALL_CAPABILITIES, CAPABILITY_COUNT, normArabic } from '../capabilities'
import { CLOUD_PROVIDERS, CLOUD_PROFILES, DEFAULTS } from '../engine'

const SECTIONS = [
  {
    path: '/dashboard',
    icon: 'LayoutDashboard',
    title: 'لوحة القيادة',
    desc: 'مساحة موجزة للبدء والوصول السريع إلى المحادثات وأقسام التطبيق.',
    points: ['ابدأ محادثة أو افتح أدوات المنصة من التنقل الرئيسي.'],
  },
  {
    path: '/chat',
    icon: 'MessageSquare',
    title: 'المحادثة',
    desc: 'مساحة الحوار الرئيسية؛ الإمكانات المتاحة تعتمد على المحرك والإعدادات والخدمات المتصلة.',
    points: [
      'اختر محركاً محلياً أو Manus أو مزوّداً بمفتاحك من الإعدادات.',
      'بحث الويب يعتمد على تفعيل الإعداد وتوفر خدمة البحث.',
      'يمكن للتوجيه التلقائي اقتراح قدرة مناسبة من نص الطلب.',
      'نسخ الرد، إعادة التوليد، تعديل رسالتك، وتفريع محادثة جديدة من أي نقطة.',
      'إحصاءات كل رد: الزمن وتقدير الرموز، ولوحة تفكير قابلة للطي.',
    ],
  },
  {
    path: '/builder',
    icon: 'LayoutTemplate',
    title: 'استوديو البناء',
    desc: 'بناء تطبيقات ويب كاملة بخطة أولاً ثم كود متعدد الملفات مع معاينة حيّة.',
    points: [
      'المرحلة ١: خطة معروضة عليك — موافقة أو رفض أو إعادة توليد.',
      'المرحلة ٢: بحث ويب عند الحاجة إلى مصدر بيانات أو واجهة برمجية.',
      'المرحلة ٣: اختيار الأسلوب البصري والتقنية (HTML/CSS/JS أو Tailwind أو React).',
      'المرحلة ٤: كتابة الملفات واحداً بعد الآخر مع سجل لحظي لكل ملف.',
      'فحص تلقائي للكود بعد البناء وإصلاح ذاتي للملاحظات.',
      'طلبات التعديل تُطبَّق على الملفات الموجودة مع إضافة الجديد عند الحاجة.',
      'لقطات مشروع، تصدير واستيراد، تنزيل كل الملفات أو نسخة مدمجة، ومعاينة بملء الشاشة.',
    ],
  },
  {
    path: '/pc',
    icon: 'Monitor',
    title: 'التحكم بالكمبيوتر',
    desc: 'تحكم فعلي بجهازك عبر جسر محلي: أوامر، ملفات، فأرة، لوحة مفاتيح، نوافذ، وعمليات.',
    points: [
      'لوحة التحكم الكاملة: تحريك الفأرة، النقر، السحب، التمرير، وكتابة نص عربي.',
      'اختصارات جاهزة (حفظ، نسخ، لصق، تبديل نافذة، مدير المهام).',
      'إدارة النوافذ: عرض، تركيز، إغلاق، وتشغيل تطبيق بالاسم.',
      'الصوت، الحافظة، قفل الشاشة، السكون، إعادة التشغيل، والعمليات.',
      'لقطة شاشة حقيقية تظهر داخل اللوحة.',
      'مهمة بلغة عادية تتحول إلى خطوات تحكم تراجعها قبل التنفيذ.',
    ],
  },
  {
    path: '/models',
    icon: 'HardDrive',
    title: 'مركز النماذج',
    desc: 'اكتشاف نماذج Ollama المثبتة، تنزيل نماذج جديدة مع تقدّم حقيقي، وحذف وإدارة.',
    points: [
      'اكتشاف تلقائي لكل نموذج مع الحجم والدقة وعائلة النموذج.',
      'كتالوج نماذج مرتبة بحسب قدرة الجهاز مع تنزيل حقيقي وإلغاء.',
      'النماذج المحمّلة في الذاكرة الآن وإمكانية تحريرها.',
      'تشخيص دقيق حين لا يظهر أي نموذج، مع الحل المناسب لحالتك.',
    ],
  },
  {
    path: '/lab',
    icon: 'FlaskConical',
    title: 'مختبر النماذج والقياس',
    desc: 'صفحة المختبر المتاحة في التطبيق لاستكشاف النماذج وقياسها.',
    points: ['افتح المختبر لمراجعة وظائفه الفعلية وإمكاناته المتاحة.'],
  },
  {
    path: '/library',
    icon: 'Bookmark',
    title: 'المكتبة',
    desc: 'مساحة المكتبة والأوامر والمعرفة.',
    points: ['افتح المكتبة لاستعراض محتواها وأوامرها المحفوظة.'],
  },
  {
    path: '/admin',
    icon: 'Crown',
    title: 'لوحة الإدارة',
    desc: 'تحكم كامل بالتطبيق: ملفات المشروع، النماذج، الاتصال، والقدرات، والدروس.',
    points: [
      'قسم الملفات: تحرير يدوي أو بالذكاء الاصطناعي، إنشاء وحذف وتصدير.',
      'قسم النماذج: قائمة نماذج مخصّصة وإدارة النموذج النشط.',
      'قسم السحابة: مزوّدو النماذج ومسارات السلوك.',
      'قسم القدرات والدروس المستفادة من الأخطاء.',
    ],
  },
  {
    path: '/status',
    icon: 'Plug',
    title: 'مركز الاتصال والتشخيص',
    desc: 'فحص الخدمات المحلية والاتصال بها وعرض خطوات التشخيص.',
    points: ['افحص Ollama وComfyUI والجسر، وراجع الاتصال والعناوين من صفحة التشخيص.'],
  },
  {
    path: '/guide',
    icon: 'BookOpen',
    title: 'دليل المنصة',
    desc: 'هذه الصفحة: خريطة كاملة لكل ما في التطبيق، وقدراته، وحدوده الصريحة.',
    points: [
      'اسمك يُحفظ هنا ويُعرَّف به المساعد في كل محادثة.',
      'ابحث في كل قدرة بالعربية أو الإنجليزية.',
    ],
  },
]

const LIMITS = [
  'Ollama وComfyUI والجسر تعمل على حاسوبك — لا يمكن تشغيلها داخل الهاتف. الهاتف يتصل بها عبر الشبكة.',
  'البحث في الويب يحتاج موافقتك مرة واحدة على مصادر البحث (بطاقات الموافقة في المحادثة).',
  'المحادثات والإعدادات تُحفظ عبر قاعدة بيانات التطبيق؛ المزامنة تعتمد على اتصال التطبيق وخدمة التخزين، وليست تخزيناً محلياً حصراً.',
  'توليد الصور يستخدم ComfyUI المحلي عند توفره، وإلا يستخدم مسار Pollinations الاحتياطي المبرمج في التطبيق.',
  'مفتاح المزوّد الشخصي يُحفظ مؤقتاً في ذاكرة الصفحة، ويُرسل عبر خادم التطبيق إلى المزوّد عند الطلب؛ يُمحى عند تحديث الصفحة. استخدم HTTPS وخادماً تثق به.',
  'لا يمكن للتطبيق تشغيل فيديو مولَّد أو التحكم بتطبيقات أخرى على الهاتف — هذه حدود النظام لا حدود الكود.',
]

const SHORTCUTS = [
  { keys: 'Ctrl/⌘ + Shift + P', label: 'لوحة الأوامر' },
  { keys: 'Ctrl/⌘ + K', label: 'لوحة الأوامر خارج الاستوديو' },
  { keys: 'Ctrl/⌘ + N', label: 'محادثة جديدة (خارج حقول الكتابة)' },
  { keys: 'Ctrl/⌘ + .', label: 'تبديل وضع التركيز' },
  { keys: '?', label: 'فتح ورقة الاختصارات خارج حقول الكتابة' },
  { keys: '/', label: 'أوامر سريعة داخل حقل المحادثة' },
  { keys: 'Enter', label: 'إرسال الرسالة' },
  { keys: 'Shift + Enter', label: 'سطر جديد داخل الرسالة' },
  { keys: 'Esc', label: 'إغلاق نافذة أو إيقاف التوليد؛ يعتمد السلوك على السياق' },
]

function Card({ icon, title, desc, children, tone = 'text-indigo-300' }) {
  return (
    <section className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-3 md:p-4">
      <div className="flex items-center gap-2 mb-2">
        <Icon name={icon} size={13} className={tone} />
        <h2 className="text-[12.5px] font-bold text-slate-100 flex-1 min-w-0 truncate">{title}</h2>
        {children}
      </div>
      {desc && <p className="text-[10.5px] text-slate-400 leading-relaxed">{desc}</p>}
    </section>
  )
}

export default function PlatformGuide() {
  const { settings, setSettings, pushToast, services, checkServices, ollama } = useApp()
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [name, setName] = useState(settings.userName || '')
  const [checkingServices, setCheckingServices] = useState(false)

  const q = normArabic(query.trim())

  const caps = useMemo(() => {
    if (!q) return []
    return ALL_CAPABILITIES.filter((c) => normArabic(`${c.title} ${c.id} ${c.tag || ''} ${c.desc || ''} ${(c.powers || []).join(' ')}`).includes(q))
  }, [q])

  const visibleCaps = caps.slice(0, 40)

  const sections = useMemo(() => {
    if (!q) return SECTIONS
    return SECTIONS.filter((s) => normArabic(`${s.title} ${s.desc} ${(s.points || []).join(' ')}`).includes(q))
  }, [q])

  const saveName = () => {
    setSettings({ userName: name.trim().slice(0, 40) })
    pushToast(name.trim() ? `أهلاً ${name.trim()} — صار المساعد يعرف اسمك` : 'حُذف الاسم', 'ok')
  }

  const refreshServices = async () => {
    setCheckingServices(true)
    try { await checkServices() } finally { setCheckingServices(false) }
  }

  return (
    <div className="h-full overflow-y-auto scroll-thin">
      <div className="max-w-6xl mx-auto px-3 md:px-6 py-4 pb-[calc(env(safe-area-inset-bottom,0px)+30px)]">
        <div className="flex items-start justify-between gap-3 mb-3">
          <div className="min-w-0">
            <h1 className="text-lg md:text-xl font-extrabold text-white flex items-center gap-2">
              <span className="w-8 h-8 rounded-xl grad-primary flex items-center justify-center shrink-0">
                <Icon name="BookOpen" size={16} className="text-white" />
              </span>
              دليل المنصة
            </h1>
            <p className="text-[11px] text-slate-400 mt-1.5 leading-relaxed">
              كل ما يحتويه التطبيق في مكان واحد: الأقسام، القدرات ({CAPABILITY_COUNT})، النماذج، الاتصال، والحدود الصريحة.
            </p>
          </div>
          <div className="shrink-0 text-center rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 py-1.5">
            <p className="text-[15px] font-extrabold text-indigo-300 leading-none">{CAPABILITY_COUNT}</p>
            <p className="text-[8.5px] text-slate-500 mt-0.5">قدرة</p>
          </div>
        </div>

        {/* اسم المستخدم */}
        <div className="rounded-2xl border border-indigo-400/25 bg-indigo-500/[0.07] p-3 mb-3">
          <div className="flex items-center gap-2 mb-1.5">
            <Icon name="UserCheck" size={13} className="text-indigo-300" />
            <span className="text-[11.5px] font-bold text-slate-100 flex-1">من أنت؟</span>
            {settings.userName && <span className="chip">المساعد يعرف اسمك</span>}
          </div>
          <p className="text-[10.5px] text-slate-400 leading-relaxed mb-2">
            اكتب اسمك ليستخدمه المساعد في مخاطبتك؛ يُحفظ الاسم ضمن إعدادات التطبيق.
          </p>
          <div className="flex gap-1.5">
            <input
              aria-label="اسم المستخدم أو الفريق"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') saveName() }}
              placeholder="اسمك أو اسم فريقك"
              className="field rounded-lg flex-1 px-2.5 py-1.5 text-[11.5px] text-slate-100 outline-none"
            />
            <button type="button" onClick={saveName} className="btn-primary text-white text-[11px] font-semibold px-3 rounded-lg flex items-center gap-1">
              <Icon name="Save" size={11} /> حفظ
            </button>
          </div>
        </div>

        {/* البحث */}
        <div role="search" className="field rounded-xl flex items-center gap-2 px-2.5 py-2 mb-3">
          <Icon name="Search" size={13} className="text-slate-500 shrink-0" />
          <input
            type="search"
            aria-label="ابحث في أوصاف القدرات وأقسام التطبيق"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ابحث في القدرات وأوصافها والأقسام… (مثال: اختبار، طقس، ترجمة)"
            className="bg-transparent outline-none w-full text-[12px] text-slate-200"
          />
          {query && (
            <button type="button" aria-label="مسح البحث" onClick={() => setQuery('')} className="text-slate-500 hover:text-slate-300 shrink-0">
              <Icon name="X" size={12} />
            </button>
          )}
        </div>

        {q && (
          <section className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-3 mb-3">
            <p className="section-label mb-1.5" aria-live="polite">
              قدرات مطابقة: {caps.length}{caps.length > 40 ? ' (تُعرض أول ٤٠ نتيجة)' : ''}
            </p>
            {caps.length === 0 ? (
              <p className="text-[10.5px] text-slate-500">لا توجد قدرات مطابقة في الاسم أو الوصف — جرّب كلمة أقرب.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {visibleCaps.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => navigate('/chat')}
                    aria-label={`افتح المحادثة لاستخدام «${c.title}»؛ اختر القدرة من لوحة القدرات`}
                    title="يفتح المحادثة؛ اختر القدرة من لوحة القدرات هناك"
                    className="chip hover:border-indigo-400/40 hover:text-indigo-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-300"
                  >
                    {c.title}
                  </button>
                ))}
              </div>
            )}
            {caps.length > 0 && <p className="text-[9.5px] text-slate-500 mt-2">تفتح النتيجة المحادثة فقط؛ اختر القدرة هناك من لوحة القدرات لتفعيلها.</p>}
          </section>
        )}

        <div className="grid md:grid-cols-2 gap-3">
          {/* الأقسام */}
          <div className="space-y-2.5">
            <p className="section-label px-1">أقسام التطبيق</p>
            {q && <p className="text-[9.5px] text-slate-500 px-1" aria-live="polite">{sections.length} قسم مطابق من أصل {SECTIONS.length}</p>}
            {q && sections.length === 0 && <p className="text-[10px] text-slate-500 px-1">لا توجد أقسام مطابقة.</p>}
            {sections.map((s) => (
              <div key={s.path} className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-3">
                <div className="flex items-center gap-2 mb-1">
                  <span className="w-6 h-6 rounded-lg bg-white/[0.06] flex items-center justify-center shrink-0">
                    <Icon name={s.icon} size={12} className="text-indigo-300" />
                  </span>
                  <span className="text-[11.5px] font-bold text-slate-100 flex-1">{s.title}</span>
                  <button type="button" onClick={() => navigate(s.path)} aria-label={`افتح قسم ${s.title}`} className="text-[9.5px] px-2 py-0.5 rounded bg-white/[0.06] text-slate-300 hover:bg-white/[0.12] focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-300">
                    افتح
                  </button>
                </div>
                <p className="text-[10px] text-slate-400 leading-relaxed mb-1.5">{s.desc}</p>
                <ul className="space-y-0.5">
                  {s.points.map((p, i) => (
                    <li key={i} className="text-[9.5px] text-slate-500 leading-relaxed flex gap-1">
                      <Icon name="Check" size={8} className="text-emerald-400/70 shrink-0 mt-1" />
                      <span>{p}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>

          <div className="space-y-2.5">
            {/* حزم القدرات */}
            <section className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-3">
              <div className="flex items-center gap-2 mb-2">
                <Icon name="Blocks" size={13} className="text-violet-300" />
                <span className="text-[11.5px] font-bold text-slate-100 flex-1">حزم القدرات ({CAPABILITY_TABS.length})</span>
              </div>
              <div className="space-y-1.5">
                {CAPABILITY_TABS.map((t) => (
                  <div key={t.id} className="flex items-center gap-2">
                    <Icon name={t.icon} size={11} className="text-slate-400 shrink-0" />
                    <span className="text-[10.5px] text-slate-300 flex-1">{t.title}</span>
                    <span className="chip">{t.items.length}</span>
                  </div>
                ))}
              </div>
              <p className="text-[9.5px] text-slate-500 mt-2 leading-relaxed">
                القدرات تعليمات متخصصة؛ السلوك والنتيجة يعتمدان على المحرك والإعدادات، وبعض القدرات تحتاج خدمة أو مرفقاً متاحاً.
              </p>
            </section>

            {/* النماذج */}
            <section className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-3">
              <div className="flex items-center gap-2 mb-2">
                <Icon name="HardDrive" size={13} className="text-emerald-300" />
                <span className="text-[11.5px] font-bold text-slate-100 flex-1">النماذج</span>
              </div>
              <div className="space-y-1.5 mb-2">
                <div className="flex items-start gap-2">
                  <Icon name="Cpu" size={11} className="text-slate-400 shrink-0 mt-0.5" />
                  <p className="text-[10px] text-slate-400 leading-relaxed">
                    <span className="text-slate-200 font-semibold">محلي عبر Ollama:</span> تُرسل الطلبات إلى خدمة Ollama التي ضبطتها؛ العنوان الافتراضي {DEFAULTS.ollama}. الخصوصية مرتبطة بإعداد الاتصال ومكوّناتك المحلية.
                  </p>
                </div>
                <div className="flex items-start gap-2">
                  <Icon name="Cloud" size={11} className="text-slate-400 shrink-0 mt-0.5" />
                  <p className="text-[10px] text-slate-400 leading-relaxed">
                    <span className="text-slate-200 font-semibold">سحابي عبر Manus:</span> لا يحتاج مفتاح مزوّد من المستخدم، ويتطلب تهيئة بوابة Manus على الخادم. تتوفر أساليب رد ({CLOUD_PROFILES.length}).
                  </p>
                </div>
                <div className="flex items-start gap-2">
                  <Icon name="Key" size={11} className="text-slate-400 shrink-0 mt-0.5" />
                  <p className="text-[10px] text-slate-400 leading-relaxed">
                    <span className="text-slate-200 font-semibold">مزوّد بمفتاحك:</span> {CLOUD_PROVIDERS.map((p) => p.name).join('، ')} — المفتاح يبقى في ذاكرة الصفحة مؤقتاً، ويُرسل من خلالها إلى خادم التطبيق ثم للمزوّد عند الطلب؛ ليس مخزناً في إعدادات التطبيق أو قاعدة بياناتها.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-1">
                {CLOUD_PROVIDERS.map((p) => (
                  <span key={p.id} className="chip">{p.name}</span>
                ))}
              </div>
            </section>

            {/* الاتصال */}
            <Card icon="Plug" title="ما يعمل على حاسوبك" tone="text-amber-300">
              <div className="space-y-1 mt-1">
                {[
                  { name: 'Ollama', port: DEFAULTS.ollama, use: 'النماذج المحلية' },
                  { name: 'ComfyUI', port: DEFAULTS.comfy, use: 'توليد الصور محلياً' },
                  { name: 'الجسر', port: DEFAULTS.pc, use: 'التحكم بالكمبيوتر والملفات' },
                ].map((s) => (
                  <div key={s.name} className="flex items-center gap-2">
                    <span className="text-[10.5px] text-slate-300 w-16 shrink-0">{s.name}</span>
                    <span dir="ltr" className="ltr text-[9.5px] text-slate-500 flex-1 truncate text-left">{s.port}</span>
                    <span className="text-[9px] text-slate-600">{s.use}</span>
                  </div>
                ))}
              </div>
              <div className="mt-2 space-y-1.5" aria-live="polite">
                {[
                  { key: 'ollama', label: 'Ollama' },
                  { key: 'comfy', label: 'ComfyUI' },
                  { key: 'pc', label: 'الجسر' },
                ].map((service) => {
                  const checked = service.key === 'ollama' ? ollama.status !== 'checking' : services.checked
                  const available = service.key === 'ollama' ? ollama.status === 'online' : services[service.key]
                  return (
                    <div key={service.key} className="flex items-center gap-2 text-[9.5px]">
                      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${!checked ? 'bg-slate-600' : available ? 'bg-emerald-400' : 'bg-rose-400'}`} aria-hidden="true" />
                      <span className="text-slate-400">{service.label}:</span>
                      <span className="text-slate-500">{!checked ? 'جارٍ التحقق أو لم يكتمل بعد' : available ? 'متاح حسب آخر فحص' : 'غير متاح حسب آخر فحص'}</span>
                    </div>
                  )
                })}
              </div>
              <button type="button" onClick={refreshServices} disabled={checkingServices} aria-busy={checkingServices} className="mt-2 text-[9.5px] px-2 py-1 rounded bg-white/[0.06] text-slate-300 hover:bg-white/[0.12] disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-300">
                {checkingServices ? 'جارٍ فحص الخدمات…' : 'إعادة فحص الخدمات'}
              </button>
              <p className="text-[9.5px] text-slate-500 mt-2 leading-relaxed">
                يمكن الاتصال مباشرة أو تمرير الطلبات عبر الجسر عند تفعيل ذلك في إعدادات التشخيص؛ لا تُعرض حالة الاتصال على أنها متاحة قبل اكتمال الفحص.
              </p>
            </Card>

            {/* اختصارات */}
            <Card icon="Command" title="اختصارات لوحة المفاتيح" tone="text-slate-300">
              <div className="space-y-1 mt-1">
                {SHORTCUTS.map((s) => (
                  <div key={s.keys} className="flex items-center gap-2">
                    <span dir="ltr" className="ltr text-[9.5px] px-1.5 py-0.5 rounded bg-white/[0.06] text-slate-300 shrink-0">{s.keys}</span>
                    <span className="text-[10px] text-slate-400 flex-1">{s.label}</span>
                  </div>
                ))}
              </div>
            </Card>

            {/* الحدود */}
            <Card icon="ShieldCheck" title="حدود صريحة" tone="text-rose-300">
              <ul className="space-y-1 mt-1">
                {LIMITS.map((l, i) => (
                  <li key={i} className="text-[9.5px] text-slate-400 leading-relaxed flex gap-1.5">
                    <Icon name="AlertTriangle" size={9} className="text-amber-400/70 shrink-0 mt-0.5" />
                    <span>{l}</span>
                  </li>
                ))}
              </ul>
            </Card>
          </div>
        </div>
      </div>
    </div>
  )
}
