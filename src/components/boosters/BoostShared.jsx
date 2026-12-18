import { useCallback, useEffect, useState } from 'react'
import Icon from '../Icon'

export const boostBtn = 'inline-flex items-center gap-1.5 rounded-lg border border-black/10 bg-black/[0.05] px-2.5 py-1.5 text-[11px] font-semibold text-slate-800 transition hover:bg-black/[0.05] disabled:opacity-40'
export const boostPrimary = 'inline-flex items-center gap-1.5 rounded-lg bg-emerald-400 px-3 py-1.5 text-[11px] font-extrabold text-[#052e22] transition hover:bg-emerald-300 disabled:opacity-40'
export const boostField = 'field w-full rounded-xl px-3 py-2 text-[12px] text-slate-900 outline-none'
export const boostLabel = 'block text-[10.5px] font-bold text-slate-500 mb-1'
export const boostOut = 'w-full max-h-72 overflow-auto scroll-thin whitespace-pre-wrap break-words rounded-xl border border-black/[0.08] bg-slate-100 p-3 text-[11.5px] leading-relaxed text-slate-800'

export function useStoredState(key, initial) {
  const [value, setValue] = useState(() => {
    try {
      const raw = localStorage.getItem(key)
      return raw === null ? initial : JSON.parse(raw)
    } catch {
      return initial
    }
  })
  useEffect(() => {
    try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* ignore */ }
  }, [key, value])
  return [value, setValue]
}

export function downloadTextFile(filename, text, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([String(text ?? '')], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 4000)
}

export async function copyText(text, pushToast, okMessage = 'نُسخ إلى الحافظة') {
  try {
    await navigator.clipboard.writeText(String(text ?? ''))
    pushToast?.(okMessage, 'ok')
    return true
  } catch {
    pushToast?.('تعذّر النسخ التلقائي — انسخ يدويًا', 'warn')
    return false
  }
}

export function flashMessageElement(id) {
  const el = document.querySelector(`[data-msg="${CSS.escape(String(id))}"]`)
  if (!el) return false
  el.scrollIntoView({ behavior: 'smooth', block: 'center' })
  const prev = el.style.boxShadow
  el.style.boxShadow = '0 0 0 2px #fbbf24'
  el.style.borderRadius = '16px'
  window.setTimeout(() => { el.style.boxShadow = prev; el.style.borderRadius = '' }, 1800)
  return true
}

export function BoosterShell({ id, title, icon = 'Sparkles', count = 15, children, defaultOpen = false }) {
  const storageKey = `aios_boost_open_${id}`
  const [open, setOpen] = useState(() => {
    try { return localStorage.getItem(storageKey) === '1' } catch { return defaultOpen }
  })
  const toggle = useCallback(() => {
    setOpen((v) => {
      const next = !v
      try { localStorage.setItem(storageKey, next ? '1' : '0') } catch { /* ignore */ }
      return next
    })
  }, [storageKey])
  return (
    <section className="overflow-hidden rounded-2xl border border-emerald-400/[0.18] bg-gradient-to-b from-emerald-500/[0.05] to-white/[0.02]" aria-label={title}>
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="flex w-full items-center gap-2 px-3.5 py-2.5 text-right"
      >
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-400 text-[#052e22]">
          <Icon name={icon} size={16} strokeWidth={2.2} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[12.5px] font-extrabold text-slate-900">{title}</span>
          <span className="block text-[10px] text-slate-500">{count} ميزة تعمل محليًا على جهازك</span>
        </span>
        <span className="shrink-0 rounded-full border border-emerald-300/30 bg-emerald-400/10 px-2 py-0.5 text-[9.5px] font-bold text-emerald-700">{count} ميزة</span>
        <Icon name="ChevronDown" size={15} className={`shrink-0 text-slate-500 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open ? <div className="border-t border-black/[0.08] p-3.5">{children}</div> : null}
    </section>
  )
}

export function ToolTabs({ tools, active, onChange }) {
  return (
    <div className="mb-3 flex gap-1.5 overflow-x-auto scroll-thin pb-1" role="tablist" aria-label="اختر ميزة">
      {tools.map((tool) => (
        <button
          key={tool.id}
          type="button"
          role="tab"
          aria-selected={active === tool.id}
          onClick={() => onChange(tool.id)}
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition ${active === tool.id ? 'border-emerald-400/50 bg-emerald-500/[0.16] text-emerald-700' : 'border-black/[0.08] bg-black/[0.05] text-slate-500 hover:bg-black/[0.05]'}`}
        >
          <Icon name={tool.icon || 'Sparkles'} size={12} /> {tool.label}
        </button>
      ))}
    </div>
  )
}

export function StatMini({ label, value, hint }) {
  return (
    <div className="rounded-xl border border-black/[0.08] bg-slate-100 px-3 py-2.5">
      <p className="text-[9.5px] font-bold text-slate-500">{label}</p>
      <p className="mt-1 text-[14px] font-extrabold leading-none text-slate-900" dir="auto">{value}</p>
      {hint ? <p className="mt-1 text-[9.5px] text-slate-500">{hint}</p> : null}
    </div>
  )
}

export function NumField({ label, value, onChange, step = 'any', min, hint }) {
  return (
    <label className="block">
      <span className={boostLabel}>{label}</span>
      <input
        type="number"
        value={value}
        step={step}
        min={min}
        onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))}
        className={boostField}
        dir="ltr"
      />
      {hint ? <span className="mt-0.5 block text-[9.5px] text-slate-500">{hint}</span> : null}
    </label>
  )
}

export function CopyRow({ text, pushToast, downloadName, downloadMime, label = 'نسخ الناتج' }) {
  if (!text) return null
  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      <button type="button" className={boostBtn} onClick={() => copyText(text, pushToast)}>
        <Icon name="Copy" size={12} /> {label}
      </button>
      {downloadName ? (
        <button type="button" className={boostBtn} onClick={() => downloadTextFile(downloadName, text, downloadMime)}>
          <Icon name="Download" size={12} /> تنزيل
        </button>
      ) : null}
    </div>
  )
}
