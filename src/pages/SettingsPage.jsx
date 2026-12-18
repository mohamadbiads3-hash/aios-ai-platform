import { useNavigate } from 'react-router-dom'
import Icon from '../components/Icon'
import { useApp } from '../hooks/useAppState'
import CloudAccount from '../components/CloudAccount'

const GROUPS = [
  {
    title: 'النماذج والذكاء الاصطناعي',
    description: 'إدارة المحركات والنماذج المحلية والقياس.',
    items: [
      { title: 'إعدادات النماذج والمزوّدات', description: 'اختيار المحرك السحابي أو المحلي، النماذج، والمفاتيح المتاحة.', icon: 'Sliders', action: 'advanced' },
      { title: 'مركز النماذج المحلية', description: 'إدارة النماذج المثبتة، التنزيل، والاتصال بـ Ollama.', icon: 'HardDrive', to: '/models' },
      { title: 'مختبر النماذج والقياس', description: 'تشغيل المقارنات ومراجعة سجل القياسات وتصديره.', icon: 'FlaskConical', to: '/lab' },
    ],
  },
  {
    title: 'الاتصال والمنصة',
    description: 'حالة الخدمات ودليل الاستخدام والقدرات المتاحة.',
    items: [
      { title: 'الاتصال والتشخيص', description: 'فحص الخدمات والاتصالات وحالة المكوّنات.', icon: 'Plug', to: '/status' },
      { title: 'دليل المنصة وكل القدرات', description: 'استعراض الأقسام وحزم القدرات والبحث في إمكانات المنصة.', icon: 'BookOpen', to: '/guide' },
    ],
  },
  {
    title: 'المساعدة والخصوصية',
    description: 'المساعدة، الخصوصية، والأذونات المتاحة في التطبيق.',
    items: [
      { title: 'مركز المساعدة', description: 'الوصول إلى الإرشادات والأسئلة الشائعة والدعم.', icon: 'CircleHelp', to: '/help' },
      { title: 'الخصوصية والصلاحيات', description: 'مراجعة معلومات الخصوصية والصلاحيات المرتبطة بالتطبيق.', icon: 'ShieldCheck', to: '/privacy' },
    ],
  },
]

export default function SettingsPage({ onOpenAdvanced }) {
  const { settings } = useApp()
  const navigate = useNavigate()
  const providerLabel = settings.provider === 'local' ? 'محلي' : 'سحابي'

  return (
    <section className="h-full overflow-y-auto px-4 py-5 md:px-8 md:py-7" dir="rtl">
      <div className="mx-auto max-w-6xl">
        <header className="mb-5 md:mb-7">
          <div className="flex items-center gap-2 text-indigo-700 mb-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl border border-indigo-400/20 bg-indigo-500/10">
              <Icon name="Settings" size={16} />
            </span>
            <span className="text-[10px] font-bold tracking-[0.16em] text-indigo-700/80">مركز التحكم</span>
          </div>
          <h1 className="text-2xl md:text-3xl font-extrabold tracking-tight text-slate-900">الإعدادات</h1>
          <p className="mt-1.5 max-w-2xl text-xs md:text-sm leading-6 text-slate-500">مكان واحد لإعداد النماذج والاتصال والتشخيص والقدرات والمساعدة والخصوصية.</p>
        </header>

        <CloudAccount />

        <div className="grid gap-3 mb-5">
          <section className="rounded-2xl border border-indigo-400/20 bg-gradient-to-br from-indigo-500/[0.12] to-sky-500/[0.04] p-4 md:p-5">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-400/15 text-indigo-700"><Icon name="Brain" size={19} /></span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-bold text-slate-900">المحرّك النشط</h2>
                  <span className="rounded-full border border-indigo-300/20 bg-indigo-300/10 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">{providerLabel}</span>
                </div>
                <p className="mt-1 text-[11px] leading-5 text-slate-500">{settings.provider === 'local' ? (settings.localModel || 'لم يتم اختيار نموذج محلي') : 'المحرّك السحابي المدمج'}</p>
                <button type="button" onClick={onOpenAdvanced} className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-indigo-300/20 bg-indigo-300/10 px-3 py-2 text-[11px] font-semibold text-indigo-700 transition hover:bg-indigo-300/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-300">
                  <Icon name="Sliders" size={13} /> إعدادات النماذج والمزوّدات
                </button>
              </div>
            </div>
          </section>

        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          {GROUPS.map((group) => (
            <section key={group.title} className="rounded-2xl border border-black/[0.08] bg-[#ffffff]/80 p-3.5 md:p-4">
              <div className="mb-3 px-1">
                <h2 className="text-[13px] font-bold text-slate-900">{group.title}</h2>
                <p className="mt-0.5 text-[10.5px] leading-5 text-slate-500">{group.description}</p>
              </div>
              <div className="space-y-2">
                {group.items.map((item) => (
                  <button
                    key={item.title}
                    type="button"
                    onClick={() => item.action === 'advanced' ? onOpenAdvanced?.() : navigate(item.to)}
                    aria-label={`${item.title}: ${item.description}`}
                    className="group flex w-full items-center gap-3 rounded-xl border border-black/[0.08] bg-black/[0.05] px-3 py-3 text-right transition hover:border-indigo-300/20 hover:bg-indigo-400/[0.06] focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-300"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-black/[0.08] bg-black/[0.05] text-indigo-700 group-hover:bg-indigo-400/10"><Icon name={item.icon} size={16} /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[11.5px] font-semibold text-slate-900">{item.title}</span>
                      <span className="mt-0.5 block text-[10px] leading-4 text-slate-500">{item.description}</span>
                    </span>
                    <Icon name="ChevronLeft" size={15} className="shrink-0 text-slate-600 transition group-hover:-translate-x-0.5 group-hover:text-indigo-700" />
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>

      </div>
    </section>
  )
}
