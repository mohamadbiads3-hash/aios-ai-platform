import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import Icon from './Icon'
import { CAPABILITY_TABS, ALL_CAPABILITIES } from '../capabilities'

export default function CapabilitiesDrawer({ open, onClose, activeCapability, onActivate }) {
  const [tab, setTab] = useState('code')
  const [query, setQuery] = useState('')

  const items = useMemo(() => {
    const q = query.trim()
    if (q) return ALL_CAPABILITIES.filter((c) => c.title.includes(q) || c.desc.includes(q))
    const group = CAPABILITY_TABS.find((t) => t.id === tab)
    return group ? group.items : []
  }, [tab, query])

  if (!open) return null
  const mount = document.getElementById('app-shell') || document.body

  return createPortal(
    <div className="fixed inset-0 z-[70] flex anim-fade" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <div className="relative h-full w-full sm:w-[640px] max-w-full glass border-l-0 border-r-0 sm:border-r border-black/10 flex flex-col anim-slide"
        style={{ height: '100%' }}>
        {/* الرأس */}
        <div className="shrink-0 px-4 pt-[calc(env(safe-area-inset-top,0px)+14px)] pb-3 border-b border-black/[0.08]">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl grad-primary flex items-center justify-center shrink-0 shadow-lg shadow-blue-900/40">
                <Icon name="Zap" size={17} className="text-slate-900" strokeWidth={2.4} />
              </div>
              <div>
                <h2 className="text-[14.5px] font-extrabold text-slate-900 leading-tight">القدرات الخارقة</h2>
                <p className="text-[10.5px] text-slate-500 mt-0.5">أدوات متخصصة — المساعد يختارها تلقائياً، وفعّل واحدة يدوياً إن أردت التحكم</p>
              </div>
            </div>
            <button onClick={onClose} className="p-2 rounded-xl text-slate-500 hover:text-slate-900 hover:bg-black/[0.05] transition-colors">
              <Icon name="X" size={17} />
            </button>
          </div>

          <div className="field rounded-xl flex items-center gap-2 px-2.5 py-2 mt-3">
            <Icon name="Search" size={14} className="text-slate-500 shrink-0" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="ابحث في الأدوات…"
              className="bg-transparent outline-none w-full text-[12px] text-slate-900 placeholder:text-slate-500"
            />
            {query && (
              <button onClick={() => setQuery('')} className="text-slate-500 hover:text-slate-700">
                <Icon name="X" size={13} />
              </button>
            )}
          </div>

          {!query && (
            <div className="grid grid-cols-6 gap-1 mt-2.5">
              {CAPABILITY_TABS.map((t) => (
                <button
                  key={t.id}
                  onClick={() => setTab(t.id)}
                  className={[
                    'flex flex-col items-center gap-1 py-2 rounded-xl border transition-all text-[10.5px] font-semibold',
                    tab === t.id
                      ? 'border-indigo-400/35 bg-indigo-500/[0.14] text-indigo-700'
                      : 'border-black/[0.08] text-slate-500 hover:bg-black/[0.05] hover:text-slate-800',
                  ].join(' ')}
                >
                  <Icon name={t.icon} size={14} />
                  {t.short}
                  <span className="text-[9px] font-normal opacity-60">{t.items.length}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* الحالة */}
        {activeCapability && (
          <div className="shrink-0 mx-3 mt-2.5 flex items-center gap-2 px-3 py-2 rounded-xl border border-emerald-400/25 bg-emerald-400/[0.08]">
            <Icon name={activeCapability.icon} size={14} className="text-emerald-700 shrink-0" />
            <span className="text-[11.5px] text-emerald-700 flex-1 truncate">مفعّلة: {activeCapability.title}</span>
            <button onClick={() => onActivate(null)} className="text-[10.5px] text-emerald-700 hover:text-slate-900 px-2 py-0.5 rounded-lg bg-emerald-400/15">
              تعطيل
            </button>
          </div>
        )}

        {/* البطاقات */}
        <div className="flex-1 min-h-0 overflow-y-auto scroll-thin p-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {items.map((c, i) => {
              const active = activeCapability?.id === c.id
              return (
                <button
                  key={c.id}
                  onClick={() => onActivate(active ? null : c)}
                  className={[
                    'group text-right p-3 rounded-xl border transition-all duration-200 flex items-start gap-2.5',
                    active
                      ? 'border-indigo-400/45 bg-gradient-to-br from-indigo-500/[0.18] to-blue-500/[0.06] shadow-lg shadow-indigo-950/40'
                      : 'border-black/[0.08] bg-white/[0.025] hover:bg-white/[0.055] hover:border-black/[0.08]',
                  ].join(' ')}
                  style={{ animation: `fadeUp .3s ease both`, animationDelay: `${Math.min(i * 12, 240)}ms` }}
                >
                  <span className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border transition-colors ${c.super ? 'bg-amber-400/15 border-amber-300/35 text-amber-700' : active ? 'bg-indigo-500/25 border-indigo-400/40 text-indigo-700' : 'bg-black/[0.05] border-black/[0.08] text-slate-700 group-hover:text-indigo-700'}`}>
                    <Icon name={c.icon} size={14} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[12px] font-bold text-slate-900 leading-tight">{c.title}</span>
                      {c.super && (
                        <span className="text-[8.5px] px-1.5 py-0.5 rounded-md bg-amber-400/15 border border-amber-300/30 text-amber-700 font-bold">
                          تُدمج {c.bundle?.length || 0} قدرة
                        </span>
                      )}
                      {active && <Icon name="Check" size={11} className="text-emerald-600 shrink-0" />}
                    </span>
                    <span className="block text-[10.5px] text-slate-500 leading-relaxed mt-1">{c.desc}</span>
                    {c.super && c.powers?.length ? (
                      <span className="flex flex-wrap gap-1 mt-1.5">
                        {c.powers.map((p) => (
                          <span key={p} className="text-[8.5px] px-1.5 py-0.5 rounded bg-black/[0.05] border border-black/[0.08] text-slate-500">{p}</span>
                        ))}
                      </span>
                    ) : null}
                  </span>
                </button>
              )
            })}
          </div>
          {items.length === 0 && (
            <div className="text-center py-12">
              <Icon name="Search" size={22} className="mx-auto text-slate-600 mb-2" />
              <p className="text-[12px] text-slate-500">لا قدرة بهذا الاسم</p>
            </div>
          )}
        </div>

        <div className="shrink-0 px-4 py-2.5 border-t border-black/[0.08] pb-[calc(env(safe-area-inset-bottom,0px)+10px)]">
          <p className="text-[10px] text-slate-500 text-center leading-relaxed">
            {ALL_CAPABILITIES.length} أداة متخصصة + ٥ حزم خارقة (كل حزمة تُدمج خمس أدوات في ردّ واحد) — فعّلها أو دع التوجيه التلقائي يختار
          </p>
        </div>
      </div>
    </div>,
    mount,
  )
}
