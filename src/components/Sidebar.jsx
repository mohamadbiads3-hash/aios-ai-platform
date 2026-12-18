import { useMemo, useState } from 'react'
import { NavLink, useNavigate } from 'react-router-dom'
import Icon from './Icon'
import { useApp } from '../hooks/useAppState'

const WORKSPACES = [
  { to: '/dashboard', title: 'لوحة القيادة', short: 'القيادة', icon: 'LayoutDashboard' },
  { to: '/chat', title: 'المحادثة الذكية', short: 'المحادثة', icon: 'MessageSquare' },
  { to: '/search', title: 'محرك البحث', short: 'البحث', icon: 'Search' },
  { to: '/builder', title: 'استوديو بناء التطبيقات', short: 'الاستوديو', icon: 'LayoutTemplate' },
  { to: '/pc', title: 'مركز التحكم بالكمبيوتر', short: 'الكمبيوتر', icon: 'Monitor' },
  { to: '/settings', title: 'الإعدادات المركزية', short: 'الإعدادات', icon: 'Settings' },
  { to: '/foundry', title: 'مختبر التصنيع السحابي للنماذج', short: 'مصنع النماذج', icon: 'FlaskConical' },
  { to: '/admin', title: 'لوحة التحكم الإدارية', short: 'الإدارة', icon: 'Crown' },
  { to: '/activity', title: 'سجل نشاط الجلسة', short: 'النشاط', icon: 'History' },
  { to: '/setup', title: 'التهيئة الأولية', short: 'التهيئة', icon: 'Compass' },
]

function relTime(iso) {
  if (!iso) return ''
  const then = new Date(iso).getTime()
  if (Number.isNaN(then)) return ''
  const diff = Date.now() - then
  const min = Math.floor(diff / 60000)
  if (min < 1) return 'الآن'
  if (min < 60) return `قبل ${min} د`
  const hrs = Math.floor(min / 60)
  if (hrs < 24) return `قبل ${hrs} س`
  const days = Math.floor(hrs / 24)
  if (days < 7) return `قبل ${days} ي`
  return new Date(iso).toLocaleDateString('ar-EG-u-nu-latn', { day: '2-digit', month: '2-digit' })
}

export default function Sidebar({ open, onClose, collapsed, onToggleCollapse, onOpenSettings, onOpenPalette, focusMode, onToggleFocus, onOpenShortcuts }) {
  const {
    settings, ollama, conversations, activeId, setActiveId,
    createConversation, deleteConversation, services, checkServices, updateConversation,
  } = useApp()
  const [query, setQuery] = useState('')
  const [showArchived, setShowArchived] = useState(false)
  const navigate = useNavigate()

  const filtered = useMemo(() => {
    const q = query.trim()
    const inView = conversations.filter((c) => !!c.archived === showArchived)
    const base = q
      ? inView.filter((c) =>
        (c.title || '').includes(q) || (c.messages || []).some((m) => String(m.content || '').includes(q)),
      )
      : inView
    return [...base].sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned))
  }, [conversations, query, showArchived])
  const archivedCount = conversations.filter((c) => c.archived).length

  const isLocal = settings.provider === 'local'
  const online = ollama.status === 'online' && ollama.models.length > 0
  const dotColor = isLocal
    ? (online ? 'bg-emerald-400 dot-live' : 'bg-rose-400')
    : 'bg-sky-400 dot-live'
  const statusText = isLocal
    ? (online ? `متصل بـ Ollama · ${ollama.models.length} نموذج` : 'Ollama غير متصل')
    : 'الوضع السحابي'

  const activeModel = isLocal
    ? (settings.localModel || 'لم يُختر نموذج')
    : 'المحرّك السحابي المدمج'

  return (
    <>
      {open && <div className="fixed inset-0 z-40 bg-black/65 backdrop-blur-sm md:hidden" onClick={onClose} />}
      <aside
        className={[
          'fixed md:static inset-y-0 right-0 z-50 flex flex-col shrink-0',
          'border-l border-black/[0.08] bg-[#ffffff]/95 md:bg-[#ffffff]/80 backdrop-blur-xl',
          'transition-[transform,width] duration-300 ease-out',
          open ? 'translate-x-0' : 'translate-x-full md:translate-x-0',
          collapsed ? 'md:w-[78px]' : 'md:w-[280px]',
          'w-[286px]',
          focusMode ? 'md:hidden' : '',
        ].join(' ')}
      >
        {/* الشعار */}
        <div className="flex items-center gap-2.5 px-4 pt-[calc(env(safe-area-inset-top,0px)+14px)] pb-3">
          <div className="w-9 h-9 rounded-xl grad-primary flex items-center justify-center shrink-0 shadow-[0_8px_22px_-8px_rgba(59,130,246,.9)]">
            <Icon name="Zap" size={18} className="text-slate-900" strokeWidth={2.4} />
          </div>
          {!collapsed && (
            <div className="min-w-0 flex-1">
              <h1 className="text-[13.5px] font-extrabold text-slate-900 leading-tight tracking-tight">AI Operating System</h1>
              <div className="flex items-center gap-1.5 mt-0.5">
                <span className={`w-1.5 h-1.5 rounded-full ${dotColor}`} />
                <span className="text-[10.5px] text-slate-500 truncate">{statusText}</span>
              </div>
            </div>
          )}
          <button
            onClick={onToggleCollapse}
            className="hidden md:flex p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-black/[0.05] transition-colors"
            title={collapsed ? 'توسيع' : 'طيّ'}
          >
            <Icon name={collapsed ? 'PanelLeftOpen' : 'PanelLeftClose'} size={16} />
          </button>
          <button onClick={onClose} className="md:hidden p-1.5 rounded-lg text-slate-500 hover:bg-black/[0.05]">
            <Icon name="X" size={16} />
          </button>
        </div>

        {/* محادثة جديدة */}
        <div className="px-3 pb-2">
          <button
            onClick={() => { createConversation(); navigate('/chat'); onClose?.() }}
            className={[
              'btn-primary w-full text-slate-900 rounded-xl flex items-center justify-center gap-2 font-semibold transition-all',
              collapsed ? 'md:px-0 md:py-2.5 text-[13px] px-3 py-2.5' : 'px-3 py-2.5 text-[13px]',
            ].join(' ')}
            title="محادثة جديدة"
          >
            <Icon name="Plus" size={16} strokeWidth={2.6} />
            <span className={collapsed ? 'md:hidden' : ''}>محادثة جديدة</span>
          </button>
        </div>

        {/* مساحات العمل */}
        <nav className="px-2 pt-1 space-y-0.5">
          {WORKSPACES.map((w) => (
            <NavLink
              key={w.to}
              to={w.to}
              onClick={onClose}
              className={({ isActive }) => [
                'group flex items-center gap-2.5 rounded-xl transition-all duration-150 relative',
                collapsed ? 'md:justify-center md:px-0 px-3' : 'px-3',
                'py-3 min-h-[46px]',
                isActive
                  ? 'bg-gradient-to-l from-indigo-500/[0.18] to-blue-500/[0.08] text-slate-900 border border-indigo-400/20'
                  : 'text-slate-500 hover:text-slate-900 hover:bg-white/[0.045] border border-transparent',
              ].join(' ')}
              title={w.title}
            >
              {({ isActive }) => (
                <>
                  {isActive && <span className="absolute right-0 top-1/2 -translate-y-1/2 w-[3px] h-5 rounded-full grad-primary" />}
                  <Icon name={w.icon} size={17} className={isActive ? 'text-indigo-700' : ''} />
                  <span className={`text-[12.5px] font-medium flex-1 truncate ${collapsed ? 'md:hidden' : ''}`}>{w.title}</span>
                  {w.badge && (
                    <span className={`text-[9.5px] font-bold px-1.5 py-0.5 rounded-md bg-indigo-500/25 text-indigo-700 ${collapsed ? 'md:hidden' : ''}`}>
                      {w.badge}
                    </span>
                  )}
                </>
              )}
            </NavLink>
          ))}
        </nav>

        {/* المحادثات */}
        <div className={`mt-3 flex-1 min-h-0 flex flex-col ${collapsed ? 'md:hidden' : ''}`}>
          <div className="flex items-center justify-between px-4 pb-1">
            <span className="text-[10px] font-semibold text-slate-500 tracking-wide">المحادثات المحفوظة</span>
            <span className="text-[10px] text-slate-600">{filtered.length}</span>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto scroll-thin px-2 pb-2 space-y-0.5">
            <button
              type="button"
              onClick={() => setShowArchived((v) => !v)}
              aria-pressed={showArchived}
              className={`w-full flex items-center gap-1.5 px-2 py-1 rounded-lg text-[9.5px] font-bold transition-colors ${showArchived ? 'bg-amber-400/15 text-amber-700' : 'text-slate-500 hover:text-slate-700 hover:bg-black/[0.05]'}`}
            >
              <Icon name="Archive" size={10} /> {showArchived ? 'عرض المحادثات الحالية' : `المحادثات المؤرشفة${archivedCount ? ` (${archivedCount})` : ''}`}
            </button>
            {filtered.length === 0 && (
              <div className="text-center px-3 py-6">
                <Icon name="MessageSquare" size={20} className="mx-auto text-slate-600 mb-1.5" />
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  {showArchived && !archivedCount ? 'لا محادثات مؤرشفة بعد' : conversations.length ? 'لا نتائج للبحث' : 'لا محادثات بعد — ابدأ الأولى'}
                </p>
              </div>
            )}
            {filtered.map((c) => (
              <div
                key={c.id}
                className={[
                  'group flex items-center gap-2 px-2.5 py-2 rounded-lg cursor-pointer transition-colors',
                  c.id === activeId ? 'bg-black/[0.05] text-slate-900' : 'text-slate-500 hover:bg-black/[0.05] hover:text-slate-800',
                ].join(' ')}
                onClick={() => { setActiveId(c.id); navigate('/chat'); onClose?.() }}
              >
                <Icon name="MessageSquare" size={13} className="shrink-0 opacity-60" />
                <div className="min-w-0 flex-1">
                  <p className="text-[11.5px] truncate leading-tight">{c.title || 'محادثة'}</p>
                  <p className="text-[9.5px] text-slate-600 mt-0.5">{relTime(c.touchedAt)}</p>
                </div>
                <button
                  onClick={(e) => { e.stopPropagation(); updateConversation(c.id, { pinned: !c.pinned }) }}
                  className={`p-1 rounded transition-all ${c.pinned ? 'text-amber-700' : 'opacity-0 group-hover:opacity-100 text-slate-500 hover:text-amber-700'}`}
                  title={c.pinned ? 'إلغاء التثبيت' : 'تثبيت المحادثة'}
                >
                  <Icon name="Pin" size={11} />
                </button>
                <button
                  onClick={(e) => { e.stopPropagation(); updateConversation(c.id, { archived: !c.archived }) }}
                  className="opacity-0 group-hover:opacity-100 p-1 rounded text-slate-500 hover:text-amber-700 hover:bg-amber-500/10 transition-all"
                  title={c.archived ? 'استعادة من الأرشيف' : 'أرشفة المحادثة'}
                  aria-label={c.archived ? 'استعادة المحادثة من الأرشيف' : 'أرشفة المحادثة'}
                >
                  <Icon name="Archive" size={11} />
                </button>
                <button
                  onClick={(e) => { e.stopPropagation(); deleteConversation(c.id) }}
                  className="opacity-0 group-hover:opacity-100 p-1 rounded text-slate-500 hover:text-rose-600 hover:bg-rose-500/10 transition-all"
                  title="حذف"
                >
                  <Icon name="Trash2" size={12} />
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* التذييل */}
        <div className="border-t border-black/[0.08] p-2.5 space-y-1.5 pb-[calc(env(safe-area-inset-bottom,0px)+10px)]">
          <button
            onClick={onOpenSettings}
            className={`w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-slate-500 hover:text-slate-900 hover:bg-black/[0.05] transition-colors ${collapsed ? 'md:justify-center' : ''}`}
            title="الإعدادات"
          >
            <Icon name="Settings" size={16} />
            <span className={`text-[12px] font-medium ${collapsed ? 'md:hidden' : ''}`}>الإعدادات</span>
          </button>


        </div>
      </aside>
    </>
  )
}
