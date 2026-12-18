import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import Icon from './Icon'

const GROUPS = [
  {
    title: 'التنقّل السريع',
    items: [
      { keys: ['Alt', '1..9'], label: 'تنقّل فوري: ١ لوحة القيادة · ٢ المحادثة · ٣ الاستوديو · ٤ التعليم · ٥ التحكم بالكمبيوتر · ٦ النماذج · ٧ المختبر · ٨ المكتبة · ٩ الإعدادات' },
      { keys: ['Ctrl', 'Shift', 'P'], label: 'لوحة الأوامر الشاملة' },
      { keys: ['Ctrl', 'K'], label: 'لوحة الأوامر (خارج الاستوديو)' },
      { keys: ['Ctrl', 'N'], label: 'محادثة جديدة' },
      { keys: ['Ctrl', '.'], label: 'وضع التركيز — إخفاء الشريط الجانبي' },
      { keys: ['؟'], label: 'هذه الورقة' },
      { keys: ['Esc'], label: 'إغلاق أي نافذة / إيقاف التوليد' },
    ],
  },
  {
    title: 'داخل المحادثة',
    items: [
      { keys: ['Enter'], label: 'إرسال الرسالة' },
      { keys: ['Shift', 'Enter'], label: 'سطر جديد داخل الرسالة' },
      { keys: ['/'], label: 'أوامر سريعة (بحث، صورة، اختبار…)' },
      { keys: ['Esc'], label: 'مسح حقل الكتابة' },
    ],
  },
  {
    title: 'بالماوس واللمس',
    items: [
      { keys: ['إفلات'], label: 'أفلت صورة أو ملفاً نصياً داخل المحادثة لإرفاقه' },
      { keys: ['ضغط مطوّل'], label: 'اضغط مطولاً على أي صورة مولّدة لحفظها' },
      { keys: ['سحب'], label: 'اسحب شريط النماذج أفقياً لتصفّح النماذج المثبّتة' },
    ],
  },
]

export default function ShortcutsSheet({ open, onClose }) {
  useEffect(() => {
    if (!open) return
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null
  const mount = document.getElementById('app-shell') || document.body

  return createPortal(
    <div
      className="fixed inset-0 z-[93] bg-black/75 backdrop-blur-sm flex items-end md:items-center justify-center p-0 md:p-6 anim-fade"
      style={{ height: 'var(--visual-height, 100dvh)' }}
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl glass rounded-t-3xl md:rounded-3xl overflow-hidden flex flex-col anim-pop"
        style={{ maxHeight: 'calc(var(--visual-height, 100dvh) - 1.5rem)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="shrink-0 flex items-center justify-between px-4 py-3 border-b border-black/[0.08]">
          <div className="flex items-center gap-2">
            <Icon name="Command" size={16} className="text-indigo-700" />
            <h2 className="text-[13.5px] font-bold text-slate-900">اختصارات لوحة المفاتيح</h2>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-black/[0.05]">
            <Icon name="X" size={16} />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto scroll-thin p-4 space-y-3.5 pb-[calc(env(safe-area-inset-bottom,0px)+18px)]">
          {GROUPS.map((g, gi) => (
            <section key={g.title} className="anim-fade-up" style={{ animationDelay: `${gi * 60}ms` }}>
              <h3 className="section-label mb-1.5">{g.title}</h3>
              <div className="space-y-1">
                {g.items.map((it) => (
                  <div key={it.label} className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-white/[0.025] border border-black/[0.08]">
                    <span className="flex items-center gap-1 shrink-0">
                      {it.keys.map((k) => (
                        <kbd
                          key={k}
                          className="text-[9.5px] font-mono text-slate-800 bg-[#f8fafc] border border-black/10 rounded px-1.5 py-0.5 min-w-[22px] text-center"
                        >
                          {k}
                        </kbd>
                      ))}
                    </span>
                    <span className="text-[11px] text-slate-700 flex-1 leading-relaxed">{it.label}</span>
                  </div>
                ))}
              </div>
            </section>
          ))}
          <p className="text-[9.5px] text-slate-500 leading-relaxed">
            على الهاتف تعمل الاختصارات باللوحة الخارجية فقط؛ كل الأوامر متاحة أيضاً من لوحة القيادة والشريط الجانبي.
          </p>
        </div>
      </div>
    </div>,
    mount,
  )
}
