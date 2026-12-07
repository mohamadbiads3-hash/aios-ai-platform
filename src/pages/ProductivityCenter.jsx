import { useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import Icon from '../components/Icon'
import { useApp } from '../hooks/useAppState'
import { ALL_CAPABILITIES } from '../capabilities'

const EXAMPLES = [
  { id: 'research', group: 'بحث وتحليل', icon: 'Globe', title: 'بحث موثّق ثم خلاصة', desc: 'ابدأ بحثاً حديثاً مع طلب مصادر وتاريخها، ثم اطلب خلاصة عملية.', text: 'ابحث عن أحدث المعلومات الموثوقة حول [الموضوع]. اعرض خلاصة واضحة، واذكر تاريخ كل مصدر ورابطه، وميّز بين الحقائق وما لا يزال غير مؤكد.', keywords: 'بحث ويب مصدر' },
  { id: 'compare', group: 'بحث وتحليل', icon: 'GitCompare', title: 'مقارنة تساعد على القرار', desc: 'وازن الخيارات بمعايير ثابتة ومخاطر واضحة.', text: 'قارن بين [الخيار الأول] و[الخيار الثاني] من حيث الكلفة والوقت والمخاطر والملاءمة. لا تخترع أرقاماً؛ اذكر ما يلزم التحقق منه، ثم أعطني توصية مشروطة بهدف [الهدف].', keywords: 'قرار مقارنة تحليل' },
  { id: 'study', group: 'دراسة وكتابة', icon: 'GraduationCap', title: 'درس واختبار تدريبي', desc: 'اشرح المفهوم ثم اختبر الفهم بأسئلة متدرجة.', text: 'اشرح [الموضوع] للمبتدئ بأمثلة قصيرة، ثم أنشئ اختباراً من 6 أسئلة متدرجة. انتظر إجابتي قبل عرض الحلول، وبعدها صحّحها واشرح الأخطاء.', capabilityId: 'quiz-maker', keywords: 'تعلم شرح اختبار' },
  { id: 'translate', group: 'دراسة وكتابة', icon: 'Languages', title: 'ترجمة مع توطين', desc: 'حافظ على المعنى والنبرة، لا على ترتيب الكلمات فقط.', text: 'ترجم النص التالي إلى [اللغة المطلوبة] بصياغة طبيعية تناسب [الجمهور]. حافظ على الأسماء والمصطلحات التقنية، ثم أشر بإيجاز إلى أي تعبير يحتمل أكثر من معنى:\n\n[ألصق النص هنا]', capabilityId: 'translate', keywords: 'لغة ترجمة' },
  { id: 'code-review', group: 'برمجة وبناء', icon: 'Code2', title: 'مراجعة كود بالأولوية', desc: 'اطلب عيوباً قابلة للتحقق قبل اقتراح التغيير.', text: 'راجع الكود المرفق بحثاً عن أخطاء وظيفية أو أمنية أو حالات حدّية. رتّب الملاحظات حسب الخطورة مع ذكر الملف والسطر إن أمكن، ثم اقترح أصغر تعديل ممكن ولا تُعد كتابة الملفات غير المتأثرة.', capabilityId: 'code-review', keywords: 'كود برمجة أمن' },
  { id: 'build', group: 'برمجة وبناء', icon: 'LayoutTemplate', title: 'بناء تطبيق أولي', desc: 'افتح الاستوديو وابدأ من طلب واضح قابل للمعاينة.', text: 'أنشئ تطبيق ويب عربي متجاوباً لإدارة [الغرض]. أضف حالات فارغة ورسائل خطأ وإمكانية استخدام لوحة المفاتيح، واحفظ البيانات محلياً عند الحاجة. اشرح طريقة الاستخدام بعد البناء.', route: '/builder', keywords: 'إنشاء موقع تطبيق واجهة' },
  { id: 'image', group: 'إبداع', icon: 'Image', title: 'وصف صورة قابل للتوليد', desc: 'حدّد الموضوع والإضاءة والأسلوب بدلاً من وصف عام.', text: 'أنشئ صورة عن [الفكرة] بأسلوب [الأسلوب]، مع تكوين واضح وإضاءة [الإضاءة] وخلفية متناسقة. تجنّب النصوص والشعارات داخل الصورة.', capabilityId: 'image-gen', keywords: 'صورة تصميم رسم' },
  { id: 'plan', group: 'إنتاجية', icon: 'ListChecks', title: 'خطة أسبوع واقعية', desc: 'حوّل هدفاً إلى خطوات قصيرة ومؤشرات متابعة.', text: 'حوّل هدفي [الهدف] إلى خطة أسبوع واحد. لكل يوم مهمة قابلة للإنجاز خلال 30–60 دقيقة، ومؤشر بسيط لقياس التقدم، وخطة بديلة إذا فاتني يوم. لا تضف مهاماً غير ضرورية.', keywords: 'أسبوع مهمة خطة' },
  { id: 'email', group: 'إنتاجية', icon: 'Mail', title: 'رد مهني بثلاث نبرات', desc: 'قارن بين رد مختصر وودّي وحازم قبل الإرسال.', text: 'اكتب رداً على الرسالة التالية بثلاث نبرات: ودية، محايدة، وحازمة باحترام. لا تضف وعوداً أو معلومات غير موجودة، واجعل كل نسخة قابلة للمراجعة قبل إرسالها:\n\n[ألصق الرسالة هنا]', keywords: 'رسالة بريد كتابة' },
  { id: 'computer', group: 'إنتاجية', icon: 'Monitor', title: 'مهمة كمبيوتر للمراجعة', desc: 'اكتب الهدف في مساعد الكمبيوتر، راجع الخطة ووافق عليها بنفسك.', text: 'اعرض النوافذ المفتوحة ثم اسألني أي نافذة أريد استخدامها. لا تنفذ أي إجراء قبل أن تعرض خطة واضحة وتنتظر موافقتي.', route: '/pc', keywords: 'كمبيوتر تحكم جسر' },
]

const HELP_ITEMS = [
  { q: 'لماذا النماذج المحلية غير ظاهرة؟', a: 'افتح مركز الاتصال، افحص Ollama، وتأكد من عنوانه وإعداد CORS أو فعّل التمرير عبر الجسر. لا تعني حالة التطبيق السحابي أن Ollama متاح.', route: '/status', tags: 'ollama محلي اتصال نموذج' },
  { q: 'هل اختيار النموذج المحلي يجعل كل شيء محلياً؟', a: 'لا. المحادثات والإعدادات قد تُحفظ عبر خادم التطبيق، ورفع الصور يذهب إلى تخزين المشروع بعد موافقة منفصلة. افحص مسار كل ميزة وموافقتها قبل إدخال بيانات حساسة.', route: '/privacy', tags: 'خصوصية محلي بيانات صور تخزين' },
  { q: 'كيف أوقف الرد الجاري؟', a: 'في المحادثة استخدم زر الإيقاف أو Escape. قد يتوقف إنشاء الرد، لكن ذلك لا يسحب طلباً وصل بالفعل إلى خدمة خارجية ولا يتراجع عن أثر عملية خارجية.', route: '/chat', tags: 'إيقاف إلغاء توقف' },
  { q: 'كيف أعدّل مشروعاً مستورداً في الاستوديو؟', a: 'استورد مجلد المشروع أو ملفه، راجع قائمة الملفات والمعاينة، ثم اطلب تعديلات محددة. يحاول الاستوديو تعديل الملفات ذات الصلة بدلاً من إعادة إنشاء كل المشروع.', route: '/builder', tags: 'استيراد مجلد ملف builder' },
  { q: 'ماذا أفعل إذا فشل أمر الكمبيوتر؟', a: 'افتح حالة الخدمات للتأكد من اتصال الجسر. أعد مراجعة الخطوة الفاشلة، فالإيقاف يمنع الخطوات اللاحقة فقط؛ لا يضمن عكس ما نُفّذ بالفعل.', route: '/status', tags: 'كمبيوتر جسر shell خطأ' },
  { q: 'كيف أقارن نموذجين؟', a: 'افتح مختبر النماذج وشغّل المقارنة على نموذجين محليين مثبتين وبالسؤال نفسه. الزمن وعدد الأحرف ملاحظات تشغيل محلية وليست حكماً عاماً أو مقارنة أسعار سحابية.', route: '/lab', tags: 'نموذج سرعة مقارنة مختبر' },
  { q: 'أين أجد أوامر جاهزة؟', a: 'المكتبة تضم قوالب وأوامر محفوظة. معرض الأمثلة يوفر حالات بداية إضافية ويضع النص في المحادثة أو يفتح الأداة المناسبة دون إرسال تلقائي.', route: '/library', tags: 'قالب مثال أمر مكتبة' },
  { q: 'هل التذكيرات وسير العمل تنفذ تلقائياً؟', a: 'هذه الصفحة تحفظ وصفات عمل قابلة لإعادة الاستخدام داخل الجلسة فقط. تشغيلها يدوي؛ لا توجد جدولة تلقائية أو تنفيذ في الخلفية.', route: '/workflows', tags: 'تكرار أتمتة جدولة تلقائي' },
]

const WIZARD_STEPS = [
  { title: 'مرحباً', icon: 'Sparkles', text: 'سنضبط خيارات البداية فقط. لن نرسل طلباً إلى نموذج أو نربط جهازك تلقائياً.' },
  { title: 'اختر مسار الذكاء الاصطناعي', icon: 'Cpu', text: 'المحلي يتطلب Ollama متاحاً؛ والسحابي قد يرسل الطلبات إلى خدمة خارجية وفق المزود.' },
  { title: 'راجع الخصوصية', icon: 'ShieldCheck', text: 'المحادثات والإعدادات قد تُحفظ عبر خادم التطبيق. يمكنك معرفة التفاصيل والتحكم في مفاتيح الإرسال من مركز الخصوصية.' },
  { title: 'تحقق من الجاهزية', icon: 'Plug', text: 'افحص الخدمات المحلية يدوياً عند رغبتك. لا يُشغّل المعالج الجسر أو أي أمر على جهازك.' },
]

function normalize(value) {
  return String(value || '').normalize('NFKC').replace(/[\u064B-\u065F\u0670\u0640]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').toLocaleLowerCase('ar')
}

function Header({ icon, title, subtitle, action }) {
  return <div className="flex items-start gap-3 mb-4"><span className="w-9 h-9 rounded-xl grad-primary flex items-center justify-center shrink-0"><Icon name={icon} size={16} className="text-white" /></span><div className="min-w-0 flex-1"><h1 className="text-lg md:text-xl font-extrabold text-white">{title}</h1><p className="text-[11px] text-slate-400 mt-1 leading-relaxed">{subtitle}</p></div>{action}</div>
}

function PageLink({ to, children, icon = 'ArrowUpRight' }) {
  const navigate = useNavigate()
  return <button onClick={() => navigate(to)} className="inline-flex items-center gap-1 text-[10px] text-indigo-300 hover:text-indigo-200">{children}<Icon name={icon} size={10} /></button>
}

const WORKFLOW_RECIPES = [
  { title: 'صباح الإنتاجية', prompt: 'لخّص مهامي وأولويات اليوم في ٥ نقاط مرتبة بالأولوية مع أول خطوة لكل مهمة، واسألني عن أي نقص إن وجد.', cadence: 'يومي — تشغيل يدوي' },
  { title: 'مراجعة مسائية', prompt: 'راجع يومي: ما أنجزته، ما تعلمته، وما أؤجله للغد — في جدول قصير مع ٣ تحسينات لليوم التالي.', cadence: 'يومي — تشغيل يدوي' },
  { title: 'تحضير اجتماع', prompt: 'جهّز لي أجندة اجتماع من ٣٠ دقيقة: هدف واضح، نقاط نقاش مرتبة، قرارات متوقعة، ومهام بعد الاجتماع.', cadence: 'عند الحاجة' },
  { title: 'جلسة دراسة مركزة', prompt: 'علّمني الموضوع التالي بطريقة تفاعلية: شرح قصير ثم سؤال ثم تصحيح — ابدأ بالمفهوم الأول فقط وانتظر إجابتي.', cadence: 'يومي — تشغيل يدوي' },
  { title: 'تقرير أسبوعي', prompt: 'اكتب تقريرًا أسبوعيًا منظمًا: ملخص تنفيذي، أهم الإنجازات بالأرقام، العقبات، وخطة الأسبوع القادم.', cadence: 'أسبوعي — تشغيل يدوي' },
  { title: 'تنظيف البريد والمهام', prompt: 'رتّب قائمة مهامي وبريدي التالي إلى عاجلة/مهمة/لاحقة، واقترح أول ٣ إجراءات الآن مع صياغات ردود جاهزة للقصيرة منها.', cadence: 'شهري — تشغيل يدوي' },
]

export default function ProductivityCenter() {
  const location = useLocation()
  const navigate = useNavigate()
  const { settings, setSettings, pushToast, services, checkServices, conversations, activityLog, clearActivity, workflows, addWorkflow, removeWorkflow } = useApp()
  const path = location.pathname
  const [query, setQuery] = useState('')
  const [group, setGroup] = useState('الكل')
  const [draft, setDraft] = useState({ title: '', prompt: '', cadence: 'عند الحاجة' })
  const [step, setStep] = useState(0)
  const [checking, setChecking] = useState(false)
  const groups = ['الكل', ...new Set(EXAMPLES.map((item) => item.group))]
  const q = normalize(query.trim())
  const examples = useMemo(() => EXAMPLES.filter((item) => (group === 'الكل' || item.group === group) && (!q || normalize(`${item.title} ${item.desc} ${item.text} ${item.keywords}`).includes(q))), [group, q])
  const help = useMemo(() => HELP_ITEMS.filter((item) => !q || normalize(`${item.q} ${item.a} ${item.tags}`).includes(q)), [q])

  const putInChat = (text, capabilityId) => {
    window.dispatchEvent(new CustomEvent('aios:prompt', { detail: { text, capabilityId: capabilityId || null } }))
    navigate('/chat')
    pushToast('أُضيفت مسودة إلى المحادثة — راجعها قبل الإرسال', 'ok')
  }

  const saveWorkflow = () => {
    if (!draft.title.trim() || !draft.prompt.trim()) { pushToast('أدخل عنوان الوصفة ونصها أولاً', 'warn'); return }
    addWorkflow({ title: draft.title.trim(), prompt: draft.prompt.trim(), cadence: draft.cadence })
    setDraft({ title: '', prompt: '', cadence: 'عند الحاجة' })
    pushToast('حُفظت الوصفة في ذاكرة الجلسة؛ لا يوجد تشغيل أو تكرار تلقائي', 'ok')
  }

  const finishSetup = () => {
    setSettings({ onboardingComplete: true })
    pushToast('حُفظت إعدادات البداية', 'ok')
    navigate('/dashboard')
  }

  const titleMap = {
    '/examples': ['Sparkles', 'معرض الأمثلة', 'أفكار جاهزة قابلة للتعديل. اختيار المثال يملأ مسودة أو يفتح القسم المناسب ولا يرسلها تلقائياً.'],
    '/help': ['CircleHelp', 'مركز المساعدة', 'إجابات قصيرة مع روابط إلى صفحات التشخيص والدليل؛ ابحث هنا دون إنشاء نسخة أخرى من أدوات الدعم.'],
    '/privacy': ['ShieldCheck', 'مركز الخصوصية والصلاحيات', 'عرض صريح لمسارات البيانات والتحكم في خيارات الإرسال الموجودة فعلياً في التطبيق.'],
    '/activity': ['History', 'سجل النشاط', 'سجل مؤقت لهذه الجلسة، يكتفي بنوع العملية وحالتها ولا يحفظ نص الرسالة أو محتوى الملفات.'],
    '/workflows': ['Workflow', 'وصفات العمل المتكررة', 'احفظ خطوات أو طلبات تستخدمها يدوياً. لا يوجد تشغيل تلقائي أو جدولة خلفية في هذا المركز.'],
    '/setup': ['Compass', 'التهيئة الأولية', 'معالج قصير لإعداد الخيارات والتحقق؛ كل خطوة اختيارية ويمكنك تغييرها لاحقاً.'],
  }
  const header = titleMap[path] || titleMap['/help']

  return <div className="h-full overflow-y-auto scroll-thin"><div className="max-w-6xl mx-auto px-3 md:px-6 py-4 pb-[calc(env(safe-area-inset-bottom,0px)+34px)]"><Header icon={header[0]} title={header[1]} subtitle={header[2]} />

    {path === '/examples' && <>
      <div className="flex flex-wrap gap-1.5 mb-3" role="group" aria-label="تصفية أمثلة الاستخدام">{groups.map((item) => <button key={item} onClick={() => setGroup(item)} aria-pressed={group === item} className={`px-2.5 py-1 rounded-lg border text-[10px] ${group === item ? 'border-indigo-400/40 bg-indigo-500/15 text-indigo-200' : 'border-white/[0.08] text-slate-400'}`}>{item}</button>)}<label className="field flex items-center gap-1.5 px-2 py-1 rounded-lg ms-auto"><Icon name="Search" size={11} className="text-slate-500" /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="ابحث في الأمثلة" className="bg-transparent outline-none text-[10.5px] w-36" aria-label="ابحث في الأمثلة" /></label></div>
      <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-2.5">{examples.map((item) => <article key={item.id} className="rounded-2xl glass p-3.5 flex flex-col"><div className="flex items-center gap-2"><span className="w-7 h-7 rounded-lg bg-indigo-500/15 text-indigo-300 flex items-center justify-center"><Icon name={item.icon} size={13} /></span><h2 className="text-[11.5px] font-bold text-slate-100 flex-1">{item.title}</h2><span className="chip">{item.group}</span></div><p className="text-[10px] text-slate-400 mt-2 leading-relaxed">{item.desc}</p><pre className="mt-2 rounded-xl bg-black/25 border border-white/[0.06] p-2.5 text-[10px] text-slate-300 leading-relaxed whitespace-pre-wrap flex-1" dir="auto">{item.text}</pre><button onClick={() => item.route ? navigate(item.route) : putInChat(item.text, item.capabilityId)} className="mt-2 btn-primary text-white rounded-lg py-1.5 text-[10.5px] font-semibold flex justify-center items-center gap-1.5"><Icon name={item.route ? 'ArrowUpRight' : 'MessageSquare'} size={11} />{item.route ? 'افتح القسم المناسب' : 'ضعه في مسودة المحادثة'}</button></article>)}</div>
      {!examples.length && <p className="text-center text-[11px] text-slate-500 py-8">لا أمثلة تطابق البحث.</p>}
      <p className="text-[9.5px] text-slate-500 mt-3">بعض الطلبات تحتاج خدمة محلية أو موافقة نقل إلى مزود خارجي. راجع الطلب والموافقات قبل التنفيذ. قوالب المكتبة الحالية ما زالت متاحة في <PageLink to="/library">المكتبة</PageLink>.</p>
    </>}

    {path === '/help' && <>
      <label className="field flex items-center gap-2 rounded-xl px-3 py-2 mb-3"><Icon name="Search" size={13} className="text-slate-500" /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="اكتب المشكلة أو القسم" aria-label="ابحث في المساعدة" className="bg-transparent outline-none flex-1 text-[11.5px]" />{query && <button onClick={() => setQuery('')} aria-label="مسح البحث"><Icon name="X" size={12} /></button>}</label>
      <div className="grid md:grid-cols-2 gap-2">{help.map((item) => <article key={item.q} className="rounded-2xl glass p-3"><div className="flex gap-2"><Icon name="CircleHelp" size={13} className="text-indigo-300 mt-0.5 shrink-0" /><h2 className="text-[11.5px] font-bold text-slate-100">{item.q}</h2></div><p className="text-[10px] text-slate-400 leading-relaxed mt-1.5">{item.a}</p><div className="mt-2"><PageLink to={item.route}>افتح القسم المرتبط</PageLink></div></article>)}</div>
      <div className="rounded-xl border border-sky-400/20 bg-sky-500/[0.06] p-3 mt-3"><p className="text-[10.5px] text-sky-100 font-semibold">للتفاصيل الكاملة</p><p className="text-[10px] text-slate-400 mt-1">راجع دليل المنصة للحدود والقدرات، أو افتح التشخيص لنتيجة حديثة للخدمات. صفحة المساعدة لا تدّعي أنها تفحص جهازك.</p><div className="flex gap-4 mt-2"><PageLink to="/guide">دليل المنصة</PageLink><PageLink to="/status">حالة الخدمات</PageLink></div></div>
      {!help.length && <p className="text-center text-[11px] text-slate-500 py-8">لا نتائج. جرّب كلمة أقصر مثل «اتصال» أو «خصوصية».</p>}
    </>}

    {path === '/privacy' && <>
      <section className="rounded-2xl border border-amber-400/25 bg-amber-400/[0.07] p-3.5 mb-3"><div className="flex gap-2"><Icon name="TriangleAlert" size={14} className="text-amber-300 mt-0.5" /><div><h2 className="text-[11.5px] font-bold text-amber-100">المحلي لا يعني أن التطبيق كله محلي</h2><p className="text-[10px] text-amber-100/75 mt-1 leading-relaxed">اختيار Ollama يحدد محرك الرد المحلي فقط. قد تُحفظ المحادثات والإعدادات عبر قاعدة بيانات التطبيق. الصور المرفقة تُرفع إلى تخزين المشروع بعد موافقة مستقلة، وطلبات السحابة أو البحث تُرسل إلى خدماتها بحسب إعداداتك. لا تضع أسراراً أو بيانات حساسة قبل مراجعة مسارها.</p></div></div></section>
      <div className="grid lg:grid-cols-2 gap-2.5">
        <section className="rounded-2xl glass p-3.5"><h2 className="text-[11.5px] font-bold text-slate-100 flex gap-2 items-center mb-2"><Icon name="Sliders" size={13} className="text-indigo-300" /> مفاتيح التحكم الفعلية</h2>{[
          { key: 'provider', label: 'مسار الرد', icon: settings.provider === 'local' ? 'Cpu' : 'Cloud', value: settings.provider === 'local' ? 'محلي' : 'سحابي', desc: 'يختار مزود الرد الافتراضي؛ لا يغيّر تخزين المحادثات أو رفع الملفات.' },
          { key: 'webSearch', label: 'بحث الويب', icon: 'Globe', value: settings.webSearch ? 'مفعّل' : 'متوقف', desc: 'عند تشغيله قد يُرسل استعلام البحث إلى خدمة البحث.' },
          { key: 'fallbackToCloud', label: 'احتياط سحابي عند فشل المحلي', icon: 'Cloud', value: settings.fallbackToCloud ? 'مفعّل' : 'متوقف', desc: 'قد يرسل سياق المحادثة إلى السحابة بعد موافقة تظهر عند الإرسال.' },
        ].map((item) => <div key={item.key} className="border-t border-white/[0.06] py-2"><div className="flex items-center gap-2"><Icon name={item.icon} size={12} className="text-slate-400" /><span className="text-[10.5px] text-slate-200 flex-1">{item.label}</span>{item.key === 'provider' ? <select value={settings.provider} onChange={(e) => setSettings({ provider: e.target.value })} className="field rounded-lg px-2 py-1 text-[9.5px] bg-[#080c16]" aria-label="اختيار مسار الرد"><option value="local">محلي</option><option value="cloud">سحابي</option><option value="cloudkey">بمفتاح مزود</option></select> : <button type="button" aria-pressed={!!settings[item.key]} onClick={() => setSettings({ [item.key]: !settings[item.key] })} className={`rounded-full px-2 py-1 text-[9px] border ${settings[item.key] ? 'text-amber-200 border-amber-400/25 bg-amber-400/10' : 'text-emerald-200 border-emerald-400/20 bg-emerald-400/[0.07]'}`}>{item.value}</button>}</div><p className="text-[9.5px] text-slate-500 mt-1 ms-5">{item.desc}</p></div>)}<p className="text-[9px] text-slate-500 mt-1">تُحفظ هذه المفاتيح مع إعدادات التطبيق الحالية. إيقاف البحث أو الاحتياط لا يمحو بيانات سبق حفظها.</p></section>
        <section className="rounded-2xl glass p-3.5"><h2 className="text-[11.5px] font-bold text-slate-100 flex gap-2 items-center mb-2"><Icon name="Database" size={13} className="text-sky-300" /> ماذا يحدث للبيانات؟</h2><ul className="space-y-2">{[
          ['المحادثات', 'تُحفظ في قاعدة بيانات التطبيق؛ لا يضمن اختيار المحلي تخزيناً محلياً حصراً.'],
          ['النصوص والمرفقات', 'النص المحلي يُرسل إلى خدمة Ollama المضبوطة. السحابي يخضع لموافقة النقل الظاهرة. الصور تُرفع للتخزين قبل اختيار إرسالها للنموذج.'],
          ['المفاتيح الشخصية', 'مفتاح المزوّد يبقى في ذاكرة الصفحة بحسب دليل المنصة، ويُمرر عبر خادم التطبيق عند الطلب. استخدم HTTPS وخادماً تثق به.'],
          ['الصلاحيات على الكمبيوتر', 'الجسر يعمل بصلاحيات حسابك. الخطة تُعرض للمراجعة وتطلب موافقة حديثة؛ الإيقاف يوقف الخطوات اللاحقة ولا يعكس أثر أمر بدأ.'],
        ].map(([title, text]) => <li key={title} className="text-[10px] text-slate-400 leading-relaxed"><b className="text-slate-200">{title}: </b>{text}</li>)}</ul><div className="mt-3 flex flex-wrap gap-4"><PageLink to="/guide">سياسات وحدود المنصة</PageLink><PageLink to="/status">إعداد الاتصال</PageLink></div></section>
      </div>
    </>}

    {path === '/activity' && <>
      <div className="flex items-center gap-2 mb-2"><span className="chip">{activityLog.length} نشاط محفوظ على جهازك</span><span className="flex-1" />{activityLog.length > 0 && <button onClick={clearActivity} className="text-[10px] text-rose-300 border border-rose-400/20 rounded-lg px-2 py-1">مسح سجل الجلسة</button>}</div>
      <div className="rounded-xl border border-sky-400/20 bg-sky-500/[0.05] p-2.5 mb-3 text-[9.5px] text-slate-400">السجل مؤقت ويُفقد عند تحديث الصفحة. لا تُسجل فيه نصوص الطلبات أو مخرجاتها أو مسارات الملفات أو أوامر الطرفية.</div>
      {activityLog.length ? <div className="space-y-1.5">{activityLog.map((item) => <article key={item.id} className="rounded-xl glass px-3 py-2.5 flex items-center gap-2"><span className={`w-2 h-2 rounded-full ${item.status === 'error' ? 'bg-rose-400' : item.status === 'success' ? 'bg-emerald-400' : 'bg-amber-400'}`} /><div className="min-w-0 flex-1"><p className="text-[10.5px] text-slate-200">{item.title}</p><p className="text-[9px] text-slate-500">{item.area}{item.detail ? ` · ${item.detail}` : ''}</p></div><time className="text-[9px] text-slate-500 shrink-0" dir="ltr">{new Date(item.at).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}</time></article>)}</div> : <div className="rounded-2xl glass p-8 text-center"><Icon name="History" size={23} className="mx-auto text-slate-600 mb-2" /><p className="text-[11px] text-slate-300 font-semibold">لا نشاط مسجل بعد في هذه الجلسة</p><p className="text-[10px] text-slate-500 mt-1">سيظهر هنا نوع التشغيل ونتيجته دون تسجيل محتوى الطلبات.</p></div>}
      <p className="text-[9.5px] text-slate-500 mt-3">عدد المحادثات المحملة: {conversations.length}. افتح الشريط الجانبي للعودة إلى محادثة محفوظة؛ سجل النشاط ليس نسخة من تاريخ المحادثة.</p>
    </>}

    {path === '/workflows' && <>
      <section className="rounded-xl border border-amber-400/25 bg-amber-400/[0.06] p-3 mb-3"><p className="text-[10.5px] text-amber-100 font-semibold">تشغيل يدوي فقط</p><p className="text-[9.5px] text-amber-100/70 mt-1">هذه الوصفات تحفظ في ذاكرة الجلسة، ولا تُجدول ولا تنفذ في الخلفية. الضغط على «استخدام» ينقل النص إلى مسودة المحادثة لتراجعه وترسله بنفسك. خطط الكمبيوتر لا تُنفذ دون موافقة منفصلة.</p></section>
      <div className="mb-3">
        <h2 className="text-[11px] font-bold text-slate-200">وصفات جاهزة — نقرة واحدة تضيفها</h2>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {WORKFLOW_RECIPES.map((r) => (
            <button key={r.title} type="button" onClick={() => { if (addWorkflow(r)) pushToast(`أُضيفت وصفة: ${r.title}`, 'ok') }} className="inline-flex items-center gap-1.5 rounded-full border border-violet-300/25 bg-violet-400/[0.08] px-2.5 py-1 text-[10.5px] font-bold text-violet-100 hover:bg-violet-400/[0.16]">
              <Icon name="Plus" size={11} /> {r.title} · {r.cadence}
            </button>
          ))}
        </div>
      </div>
      <div className="grid lg:grid-cols-3 gap-3"><div className="lg:col-span-2 space-y-2">{workflows.length ? workflows.map((item) => <article key={item.id} className="rounded-2xl glass p-3"><div className="flex items-center gap-2"><Icon name="Repeat" size={13} className="text-violet-300" /><h2 className="text-[11.5px] text-slate-100 font-bold flex-1">{item.title}</h2><span className="chip">{item.cadence}</span></div><p className="text-[10px] text-slate-400 mt-1.5 whitespace-pre-wrap" dir="auto">{item.prompt}</p><div className="flex gap-2 mt-2"><button onClick={() => putInChat(item.prompt)} className="btn-primary text-white rounded-lg px-2.5 py-1.5 text-[10px] flex items-center gap-1"><Icon name="MessageSquare" size={10} />استخدم يدوياً</button><button onClick={() => removeWorkflow(item.id)} className="text-[10px] text-rose-300 rounded-lg px-2 py-1.5 border border-rose-400/15">حذف</button></div></article>) : <div className="rounded-2xl glass p-6 text-center"><Icon name="Workflow" size={22} className="mx-auto text-slate-600 mb-2" /><p className="text-[11px] text-slate-300">لا توجد وصفات محفوظة في هذه الجلسة</p><p className="text-[9.5px] text-slate-500 mt-1">اكتب وصفة على اليمين لتعيد استخدامها يدوياً.</p></div>}</div>
      <div className="rounded-2xl glass p-3.5 h-fit"><h2 className="text-[11.5px] font-bold text-slate-100 mb-2">وصفة قابلة لإعادة الاستخدام</h2><label className="block text-[9.5px] text-slate-400 mb-1">العنوان<input value={draft.title} onChange={(e) => setDraft((s) => ({ ...s, title: e.target.value }))} maxLength={80} className="field mt-1 rounded-lg w-full px-2 py-1.5 text-[10.5px]" placeholder="مثال: مراجعة أسبوعية" /></label><label className="block text-[9.5px] text-slate-400 mb-1.5">نص الطلب<textarea value={draft.prompt} onChange={(e) => setDraft((s) => ({ ...s, prompt: e.target.value }))} maxLength={3000} rows={5} className="field mt-1 rounded-lg w-full px-2 py-1.5 text-[10.5px] resize-y" placeholder="اكتب الخطوات أو الطلب…" /></label><label className="block text-[9.5px] text-slate-400">الإيقاع المقترح (تذكير وصفي فقط)<select value={draft.cadence} onChange={(e) => setDraft((s) => ({ ...s, cadence: e.target.value }))} className="field mt-1 rounded-lg w-full px-2 py-1.5 text-[10px] bg-[#080c16]"><option>عند الحاجة</option><option>يومي — تشغيل يدوي</option><option>أسبوعي — تشغيل يدوي</option><option>شهري — تشغيل يدوي</option></select></label><button onClick={saveWorkflow} className="w-full mt-2 btn-primary text-white rounded-lg py-2 text-[10.5px] font-semibold">حفظ في الجلسة</button><div className="mt-3 text-[9px] text-slate-500">إذا أردت جدولة خارجية لاحقاً، استخدم إعدادات الجدولة المتاحة مع مراجعة صلاحياتها؛ لا تربط هذه الوصفات بها تلقائياً.</div></div></div>
    </>}

    {path === '/setup' && <>
      <div className="grid lg:grid-cols-[minmax(0,1fr)_280px] gap-3"><section className="rounded-2xl glass p-4 md:p-6"><div className="flex items-center gap-2 mb-2"><span className="chip">الخطوة {step + 1} من {WIZARD_STEPS.length}</span><span className="flex-1" /><button onClick={finishSetup} className="text-[10px] text-slate-400 hover:text-white">تجاوز المعالج</button></div><div className="h-1 rounded-full bg-white/[0.06] mb-5"><div className="h-1 rounded-full grad-primary transition-all" style={{ width: `${((step + 1) / WIZARD_STEPS.length) * 100}%` }} /></div><Icon name={WIZARD_STEPS[step].icon} size={22} className="text-indigo-300 mb-2" /><h2 className="text-base font-bold text-white">{WIZARD_STEPS[step].title}</h2><p className="text-[11px] text-slate-400 mt-2 leading-relaxed">{WIZARD_STEPS[step].text}</p>
        {step === 0 && <div className="mt-4 rounded-xl bg-white/[0.03] border border-white/[0.06] p-3"><p className="text-[10px] text-slate-300">ستُحفظ تفضيلات المزود في إعدادات التطبيق. المعالج لا يرسل رسالة اختبار ولا يطلب مفتاحاً.</p></div>}
        {step === 1 && <div className="mt-4 space-y-2"><label className="block text-[10px] text-slate-300">مسار الرد<select value={settings.provider || 'cloud'} onChange={(e) => setSettings({ provider: e.target.value })} className="field mt-1 w-full rounded-lg bg-[#080c16] px-2.5 py-2"><option value="local">Ollama محلي</option><option value="cloud">سحابي عبر التطبيق</option><option value="cloudkey">مزود بمفتاح</option></select></label><p className="text-[9px] text-slate-500">إذا اخترت محلياً، افتح التشخيص بعد ذلك للتحقق من اتصال Ollama. لا يوجد fallback تلقائي إلى السحابة ما لم تفعّله بنفسك.</p></div>}
        {step === 2 && <div className="mt-4 space-y-2">{[{ key: 'webSearch', label: 'السماح ببحث الويب عند الحاجة' }, { key: 'fallbackToCloud', label: 'السماح باحتياط سحابي عند فشل المحلي' }].map((item) => <label key={item.key} className="flex items-center gap-2 rounded-xl border border-white/[0.07] p-2.5 text-[10px] text-slate-300"><input type="checkbox" checked={!!settings[item.key]} onChange={(e) => setSettings({ [item.key]: e.target.checked })} className="accent-indigo-500" />{item.label}</label>)}<PageLink to="/privacy">اقرأ شرح الخصوصية الكامل</PageLink></div>}
        {step === 3 && <div className="mt-4"><div className="grid grid-cols-3 gap-1.5">{[{ key: 'ollama', label: 'Ollama' }, { key: 'comfy', label: 'ComfyUI' }, { key: 'pc', label: 'الجسر' }].map((service) => <div key={service.key} className="rounded-xl border border-white/[0.07] p-2 text-center"><span className={`mx-auto mb-1 block w-2 h-2 rounded-full ${services.checked ? services[service.key] ? 'bg-emerald-400' : 'bg-rose-400' : 'bg-slate-600'}`} /><p className="text-[9px] text-slate-400">{service.label}</p><p className="text-[8px] text-slate-500">{!services.checked ? 'لم يُفحص' : services[service.key] ? 'متاح' : 'غير متصل'}</p></div>)}</div><button disabled={checking} onClick={async () => { setChecking(true); try { await checkServices() } finally { setChecking(false) } }} className="mt-2 rounded-lg border border-white/10 px-3 py-1.5 text-[10px] text-slate-200 disabled:opacity-50">{checking ? 'جارٍ الفحص…' : 'افحص الخدمات الآن'}</button><p className="text-[9px] text-slate-500 mt-2">الفحص يرسل طلبات اتصال للخدمات المحلية المحددة ولا ينفّذ أوامر على الكمبيوتر.</p></div>}
        <div className="flex justify-between gap-2 mt-6 pt-3 border-t border-white/[0.06]"><button disabled={step === 0} onClick={() => setStep((n) => Math.max(0, n - 1))} className="rounded-lg border border-white/10 px-3 py-2 text-[10px] text-slate-300 disabled:opacity-40">السابق</button>{step < WIZARD_STEPS.length - 1 ? <button onClick={() => setStep((n) => n + 1)} className="btn-primary text-white rounded-lg px-4 py-2 text-[10px] font-semibold">التالي</button> : <button onClick={finishSetup} className="btn-primary text-white rounded-lg px-4 py-2 text-[10px] font-semibold">إنهاء والعودة</button>}</div>
      </section><aside className="rounded-2xl border border-indigo-400/20 bg-indigo-500/[0.06] p-3.5 h-fit"><h3 className="text-[11px] font-bold text-slate-100 mb-2">تقدر تغيّر الإعدادات لاحقاً</h3><div className="space-y-2"><PageLink to="/status">الاتصال والتشخيص</PageLink><br /><PageLink to="/privacy">الخصوصية</PageLink><br /><PageLink to="/guide">الدليل الكامل</PageLink></div><p className="text-[9px] text-slate-500 mt-3">إكمال المعالج يحفظ علامة التهيئة في الإعدادات الحالية.</p></aside></div>
    </>}
  </div></div>
}
