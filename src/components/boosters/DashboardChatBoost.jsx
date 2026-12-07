import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocation } from 'react-router-dom'
import Icon from '../Icon'
import { useApp } from '../../hooks/useAppState'
import {
  BoosterShell, ToolTabs, StatMini, NumField, CopyRow,
  boostBtn, boostPrimary, boostField, boostLabel, boostOut,
  useStoredState, downloadTextFile, copyText, flashMessageElement,
} from './BoostShared'
import {
  greetingForHour, hijriToday, conversationStats, conversationToMarkdown, conversationToHtml,
  extractLinks, extractCodeBlocks, extractTasks, extractiveSummary, countWords, frequentWords,
} from '../../lib/sectionBoosters'
import { loadMemories, saveMemories } from '../../lib/memory'
import { encodeSharePayload } from '../../lib/shareLink'

function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), intervalMs)
    return () => window.clearInterval(id)
  }, [intervalMs])
  return now
}

function beep() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext
    if (!Ctx) return
    const ctx = new Ctx()
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.frequency.value = 880
    gain.gain.setValueAtTime(0.12, ctx.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.5)
    osc.connect(gain).connect(ctx.destination)
    osc.start()
    osc.stop(ctx.currentTime + 0.55)
  } catch { /* ignore */ }
}

/* ================= لوحة القيادة: 15 ميزة ================= */

const QUOTES = [
  'البداية الصغيرة المتكررة تهزم الحماس الكبير المتقطع.',
  'من لا يخطط ليومه، يخطط ليومه للآخرين.',
  'العلم يُبنى بسؤال واحد جيد كل يوم.',
  'التركيز العميق ساعة واحدة أثمن من يوم مشتت.',
  'أنجز أصعب مهمة أولًا، وسيصبح باقي اليوم أخف.',
  'المراجعة المتباعدة تحوّل المعلومة إلى ملكة.',
  'خطوة صغيرة اليوم خير من نية كبيرة غدًا.',
  'جودة الأسئلة تحدد جودة الأجوبة.',
  'الاستمرارية تغلب الكمال دائمًا.',
  'اقرأ قليلًا كل يوم، وستدهشك السنة بعدها.',
  'النظام البسيط الذي تلتزم به أفضل من خطة مثالية لا تنفذ.',
  'كل خبير بدأ من حيث تقف الآن.',
  'وقتك هو عملتك الحقيقية — أنفقه بحكمة.',
  'التعلم الحقيقي يظهر عندما تشرح لغيرك.',
]

const SHORTCUTS = [
  { keys: 'Ctrl + Shift + P', desc: 'لوحة الأوامر العامة' },
  { keys: 'Ctrl + K', desc: 'لوحة الأوامر (خارج الاستوديو)' },
  { keys: 'Ctrl + N', desc: 'محادثة جديدة' },
  { keys: 'Ctrl + .', desc: 'وضع التركيز' },
  { keys: 'Ctrl + /', desc: 'ورقة الاختصارات' },
  { keys: 'Alt + 1 .. 9', desc: 'التنقل بين الأقسام' },
  { keys: '?', desc: 'فتح الاختصارات' },
  { keys: 'Esc', desc: 'إغلاق وضع العرض/النوافذ' },
]

const SECTION_NAMES = {
  '/dashboard': 'لوحة القيادة', '/chat': 'المحادثة', '/builder': 'الاستوديو', '/education': 'التعليم',
  '/pc': 'التحكم بالكمبيوتر', '/models': 'النماذج', '/lab': 'مختبر النماذج', '/foundry': 'المسبك',
  '/library': 'المكتبة', '/toolkit': 'الأدوات', '/settings': 'الإعدادات', '/admin': 'الإدارة', '/guide': 'الدليل', '/status': 'التشخيص',
}

function todayKey() {
  const d = new Date()
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`
}

function DashClock() {
  const now = useNow(1000)
  const hijri = hijriToday(now)
  return (
    <div className="grid gap-2 sm:grid-cols-3">
      <StatMini label="الوقت الآن" value={now.toLocaleTimeString('ar', { hour: '2-digit', minute: '2-digit', second: '2-digit' })} />
      <StatMini label="التاريخ الميلادي" value={now.toLocaleDateString('ar', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} />
      <StatMini label="التاريخ الهجري" value={hijri || '—'} hint={greetingForHour(now.getHours())} />
    </div>
  )
}

function DashQuote() {
  const [offset, setOffset] = useState(0)
  const idx = useMemo(() => {
    const start = new Date(new Date().getFullYear(), 0, 0)
    const day = Math.floor((Date.now() - start) / 86400000)
    return ((day + offset) % QUOTES.length + QUOTES.length) % QUOTES.length
  }, [offset])
  return (
    <div className="rounded-xl border border-amber-300/20 bg-amber-400/[0.06] p-3.5">
      <p className="text-[14px] font-bold leading-relaxed text-amber-100">{QUOTES[idx]}</p>
      <div className="mt-2 flex gap-1.5">
        <button type="button" className={boostBtn} onClick={() => setOffset((v) => v - 1)}>السابق</button>
        <button type="button" className={boostBtn} onClick={() => setOffset((v) => v + 1)}>التالي</button>
        <button type="button" className={boostBtn} onClick={() => setOffset(0)}>اقتباس اليوم</button>
      </div>
    </div>
  )
}

function DashFocus({ pushToast }) {
  const presets = [15, 25, 45, 90]
  const [minutes, setMinutes] = useState(25)
  const [remaining, setRemaining] = useState(25 * 60)
  const [running, setRunning] = useState(false)
  useEffect(() => {
    if (!running) return undefined
    const id = window.setInterval(() => {
      setRemaining((r) => {
        if (r <= 1) {
          setRunning(false)
          beep()
          pushToast('انتهت جلسة التركيز — خذ استراحة قصيرة', 'ok')
          return 0
        }
        return r - 1
      })
    }, 1000)
    return () => window.clearInterval(id)
  }, [running, pushToast])
  const mm = String(Math.floor(remaining / 60)).padStart(2, '0')
  const ss = String(remaining % 60).padStart(2, '0')
  const total = minutes * 60
  return (
    <div>
      <div className="flex flex-wrap items-center gap-1.5">
        {presets.map((p) => (
          <button key={p} type="button" className={minutes === p && !running ? boostPrimary : boostBtn} onClick={() => { setMinutes(p); setRemaining(p * 60); setRunning(false) }}>{p} دقيقة</button>
        ))}
        <button type="button" className={boostPrimary} disabled={remaining === 0} onClick={() => setRunning((v) => !v)}>{running ? 'إيقاف مؤقت' : 'بدء التركيز'}</button>
        <button type="button" className={boostBtn} onClick={() => { setRunning(false); setRemaining(minutes * 60) }}>تصفير</button>
      </div>
      <p className="mt-3 text-center text-[34px] font-black tabular-nums text-white" dir="ltr">{mm}:{ss}</p>
      <div className="mt-1 h-2 overflow-hidden rounded-full bg-white/[0.07]">
        <div className="h-full rounded-full bg-emerald-400 transition-all" style={{ width: `${total ? Math.round(((total - remaining) / total) * 100) : 0}%` }} />
      </div>
    </div>
  )
}

function DashStopwatch() {
  const [elapsed, setElapsed] = useState(0)
  const [running, setRunning] = useState(false)
  const [laps, setLaps] = useState([])
  const startRef = useRef(0)
  useEffect(() => {
    if (!running) return undefined
    startRef.current = Date.now() - elapsed
    const id = window.setInterval(() => setElapsed(Date.now() - startRef.current), 97)
    return () => window.clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running])
  const fmt = (ms) => {
    const s = Math.floor(ms / 1000)
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}.${String(Math.floor((ms % 1000) / 100))}`
  }
  return (
    <div>
      <p className="text-center text-[30px] font-black tabular-nums text-white" dir="ltr">{fmt(elapsed)}</p>
      <div className="mt-2 flex justify-center gap-1.5">
        <button type="button" className={boostPrimary} onClick={() => setRunning((v) => !v)}>{running ? 'إيقاف' : 'بدء'}</button>
        <button type="button" className={boostBtn} disabled={!running} onClick={() => setLaps((l) => [elapsed, ...l])}>لفة</button>
        <button type="button" className={boostBtn} onClick={() => { setRunning(false); setElapsed(0); setLaps([]) }}>تصفير</button>
      </div>
      {laps.length ? (
        <ol className="mt-3 space-y-1">
          {laps.map((lap, i) => <li key={i} className="flex justify-between rounded-lg bg-white/[0.03] px-2.5 py-1.5 text-[11px] text-slate-300"><span>لفة {laps.length - i}</span><span dir="ltr" className="tabular-nums">{fmt(lap)}</span></li>)}
        </ol>
      ) : null}
    </div>
  )
}

function DashNote({ pushToast }) {
  const [note, setNote] = useStoredState('aios_dash_note_v1', '')
  return (
    <div>
      <label className={boostLabel} htmlFor="dash-quicknote">ملاحظة سريعة (تُحفظ تلقائيًا على جهازك)</label>
      <textarea id="dash-quicknote" value={note} onChange={(e) => setNote(e.target.value)} rows={4} placeholder="اكتب فكرة سريعة…" className={`${boostField} resize-y`} />
      <p className="mt-1 text-[10px] text-slate-500">{countWords(note)} كلمة · {note.length} حرفًا</p>
      <CopyRow text={note} pushToast={pushToast} />
    </div>
  )
}

function uniqueId(prefix) {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
}

function DashTasks() {
  const [tasks, setTasks] = useStoredState('aios_dash_tasks_v1', [])
  const [draft, setDraft] = useState('')
  const add = () => {
    const text = draft.trim()
    if (!text) return
    setTasks((prev) => [{ id: uniqueId('task'), text, done: false }, ...prev])
    setDraft('')
  }
  const doneCount = tasks.filter((t) => t.done).length
  return (
    <div>
      <div className="flex gap-1.5">
        <input value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') add() }} placeholder="مهمة اليوم ثم Enter…" className={boostField} aria-label="مهمة جديدة" />
        <button type="button" className={boostPrimary} onClick={add}>إضافة</button>
      </div>
      <p className="mt-2 text-[10px] text-slate-500">{doneCount} من {tasks.length} منجزة</p>
      <ul className="mt-2 space-y-1.5">
        {tasks.map((t) => (
          <li key={t.id} className="flex items-center gap-2 rounded-lg border border-white/[0.06] bg-white/[0.02] px-2.5 py-1.5">
            <button type="button" aria-label={t.done ? 'إلغاء الإنجاز' : 'تعليم كمنجزة'} onClick={() => setTasks((prev) => prev.map((x) => x.id === t.id ? { ...x, done: !x.done } : x))} className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border text-[11px] ${t.done ? 'border-emerald-400 bg-emerald-400 text-[#052e22]' : 'border-white/20 text-transparent'}`}><Icon name="Check" size={11} strokeWidth={3} /></button>
            <span className={`flex-1 text-[12px] ${t.done ? 'text-slate-500 line-through' : 'text-slate-200'}`}>{t.text}</span>
            <button type="button" aria-label="حذف المهمة" className="text-slate-500 hover:text-rose-300" onClick={() => setTasks((prev) => prev.filter((x) => x.id !== t.id))}><Icon name="Trash2" size={13} /></button>
          </li>
        ))}
      </ul>
      {!tasks.length ? <p className="mt-2 text-[11px] text-slate-500">لا مهام بعد — أضف مهمتك الأولى.</p> : null}
      {tasks.length ? <button type="button" className={`${boostBtn} mt-2`} onClick={() => setTasks((prev) => prev.filter((t) => !t.done))}>مسح المنجزة</button> : null}
    </div>
  )
}

function DashHabits() {
  const defaults = [
    { id: 'water', name: 'أكواب ماء', count: 0, target: 8 },
    { id: 'move', name: 'دقائق حركة', count: 0, target: 30 },
    { id: 'study', name: 'دقائق مذاكرة', count: 0, target: 45 },
  ]
  const [state, setState] = useStoredState('aios_dash_habits_v1', { date: todayKey(), items: defaults })
  const items = state.date === todayKey() ? state.items : defaults
  useEffect(() => {
    if (state.date !== todayKey()) setState({ date: todayKey(), items: defaults })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const bump = (id, delta) => setState((prev) => {
    const base = prev.date === todayKey() ? prev.items : defaults
    return { date: todayKey(), items: base.map((it) => it.id === id ? { ...it, count: Math.max(0, it.count + delta) } : it) }
  })
  return (
    <div className="grid gap-2 sm:grid-cols-3">
      {items.map((it) => (
        <div key={it.id} className="rounded-xl border border-white/[0.07] bg-black/20 p-3 text-center">
          <p className="text-[11px] font-bold text-slate-300">{it.name}</p>
          <p className="mt-1 text-[18px] font-black text-white" dir="ltr">{it.count}<span className="text-[11px] text-slate-500"> / {it.target}</span></p>
          <label className="mt-1 block text-[9.5px] text-slate-500">الهدف
            <input type="number" min="1" value={it.target} onChange={(e) => setState((prev) => ({ date: todayKey(), items: (prev.date === todayKey() ? prev.items : defaults).map((x) => x.id === it.id ? { ...x, target: Math.max(1, Number(e.target.value) || 1) } : x) }))} className="mt-0.5 w-full rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1 text-center text-[11px] text-slate-100" dir="ltr" />
          </label>
          <div className="mt-2 flex justify-center gap-1.5">
            <button type="button" className={boostBtn} onClick={() => bump(it.id, -1)}>−</button>
            <button type="button" className={boostPrimary} onClick={() => bump(it.id, 1)}>+1</button>
            <button type="button" className={boostBtn} onClick={() => bump(it.id, 5)}>+5</button>
          </div>
        </div>
      ))}
      <p className="text-[10px] text-slate-500 sm:col-span-3">تتصفر العدادات تلقائيًا عند تغيّر اليوم.</p>
    </div>
  )
}

function DashGoal() {
  const [goal, setGoal] = useStoredState('aios_dash_goal_v1', { date: todayKey(), target: 100, current: 0 })
  const data = goal.date === todayKey() ? goal : { date: todayKey(), target: goal.target || 100, current: 0 }
  const pct = data.target > 0 ? Math.min(100, Math.round((data.current / data.target) * 100)) : 0
  const set = (patch) => setGoal({ ...data, ...patch, date: todayKey() })
  return (
    <div>
      <div className="grid gap-2 sm:grid-cols-2">
        <NumField label="هدف اليوم الرقمي" value={data.target} onChange={(v) => set({ target: Math.max(1, Number(v) || 1) })} />
        <NumField label="المُنجز حتى الآن" value={data.current} onChange={(v) => set({ current: Math.max(0, Number(v) || 0) })} />
      </div>
      <div className="mt-3 h-3 overflow-hidden rounded-full bg-white/[0.07]">
        <div className="h-full rounded-full bg-gradient-to-l from-emerald-400 to-teal-300 transition-all" style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-1.5 text-[11px] text-slate-400">{pct}% — أكملت {data.current} من {data.target}</p>
      <div className="mt-2 flex gap-1.5">
        <button type="button" className={boostBtn} onClick={() => set({ current: data.current + 1 })}>+1</button>
        <button type="button" className={boostBtn} onClick={() => set({ current: data.current + 5 })}>+5</button>
        <button type="button" className={boostBtn} onClick={() => set({ current: data.current + 10 })}>+10</button>
        <button type="button" className={boostBtn} onClick={() => set({ current: 0 })}>تصفير اليوم</button>
      </div>
    </div>
  )
}

function DashStorage() {
  const rows = useMemo(() => {
    try {
      return Object.keys(localStorage)
        .map((key) => ({ key, bytes: ((localStorage.getItem(key) || '').length + key.length) * 2 }))
        .sort((a, b) => b.bytes - a.bytes)
        .slice(0, 12)
    } catch { return [] }
  }, [])
  const total = rows.reduce((a, r) => a + r.bytes, 0)
  return (
    <div>
      <p className="text-[11px] text-slate-400">أكبر مفاتيح التخزين المحلي في متصفحك (تقريبي، تُحسب من النص المخزّن):</p>
      <ul className="mt-2 space-y-1">
        {rows.map((r) => (
          <li key={r.key} className="flex items-center gap-2 rounded-lg bg-white/[0.03] px-2.5 py-1.5 text-[11px]">
            <span className="min-w-0 flex-1 truncate text-slate-300" dir="ltr">{r.key}</span>
            <span className="shrink-0 font-bold text-slate-100" dir="ltr">{r.bytes >= 1024 ? `${(r.bytes / 1024).toFixed(1)} KB` : `${r.bytes} B`}</span>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-[10px] text-slate-500">المجموع التقريبي لهذه المفاتيح: {(total / 1024).toFixed(1)} KB</p>
    </div>
  )
}

function DashSections() {
  const location = useLocation()
  const [visits, setVisits] = useStoredState('aios_section_visits_v1', {})
  const lastRef = useRef('')
  useEffect(() => {
    const path = location.pathname
    if (!path || lastRef.current === path) return
    lastRef.current = path
    setVisits((prev) => ({ ...prev, [path]: (prev[path] || 0) + 1 }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname])
  const entries = Object.entries(visits).sort((a, b) => b[1] - a[1])
  return (
    <div>
      {entries.length ? (
        <ul className="space-y-1">
          {entries.map(([path, count]) => (
            <li key={path} className="flex items-center gap-2 rounded-lg bg-white/[0.03] px-2.5 py-1.5 text-[11px]">
              <span className="flex-1 text-slate-200">{SECTION_NAMES[path] || path}</span>
              <span className="font-bold text-emerald-200" dir="ltr">{count} مرة</span>
            </li>
          ))}
        </ul>
      ) : <p className="text-[11px] text-slate-500">تنقّل بين الأقسام وستظهر إحصائيات زياراتك هنا.</p>}
      {entries.length ? <button type="button" className={`${boostBtn} mt-2`} onClick={() => setVisits({})}>تصفير السجل</button> : null}
    </div>
  )
}

function DashCalculator() {
  const [expr, setExpr] = useState('')
  const [history, setHistory] = useStoredState('aios_dash_calc_history_v1', [])
  const [error, setError] = useState('')
  const press = (v) => { setError(''); setExpr((e) => (e === '0' && /[0-9.]/.test(v) ? v : e + v)) }
  const equals = () => {
    const clean = expr.replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-')
    if (!/^[0-9+\-*/.()% ]+$/.test(clean) || !clean.trim()) { setError('تعبير غير صالح'); return }
    try {
      // eslint-disable-next-line no-new-func
      const result = Function(`"use strict"; return (${clean})`)()
      if (typeof result !== 'number' || !Number.isFinite(result)) throw new Error('نتيجة غير عددية')
      const rounded = Math.round(result * 1000000) / 1000000
      setExpr(String(rounded))
      setHistory((h) => [`${expr} = ${rounded}`, ...h].slice(0, 6))
    } catch { setError('تعذّر الحساب — تحقق من التعبير') }
  }
  const keys = ['7', '8', '9', '/', '4', '5', '6', '×', '1', '2', '3', '-', '0', '.', '%', '+']
  return (
    <div>
      <input value={expr} onChange={(e) => setExpr(e.target.value.replace(/[^0-9+\-*/.()%×÷ ]/g, ''))} onKeyDown={(e) => { if (e.key === 'Enter') equals() }} placeholder="0" className={`${boostField} text-left text-[16px] font-bold tabular-nums`} dir="ltr" aria-label="شاشة الآلة الحاسبة" />
      {error ? <p role="alert" className="mt-1 text-[11px] font-bold text-rose-300">{error}</p> : null}
      <div className="mt-2 grid grid-cols-4 gap-1.5" dir="ltr">
        {keys.map((k) => (
          <button key={k} type="button" className={`${boostBtn} justify-center text-[14px]`} onClick={() => press(k)}>{k}</button>
        ))}
        <button type="button" className={`${boostBtn} justify-center`} onClick={() => { setExpr(''); setError('') }}>C</button>
        <button type="button" className={`${boostBtn} justify-center`} onClick={() => setExpr((e) => e.slice(0, -1))}>⌫</button>
        <button type="button" className={`${boostPrimary} col-span-2 justify-center`} onClick={equals}>= احسب</button>
      </div>
      {history.length ? (
        <ul className="mt-3 space-y-1">
          {history.map((h, i) => <li key={i} className="rounded-lg bg-white/[0.03] px-2.5 py-1 text-[11px] text-slate-300" dir="ltr">{h}</li>)}
        </ul>
      ) : null}
    </div>
  )
}

function DashShortcuts() {
  const [q, setQ] = useState('')
  const filtered = SHORTCUTS.filter((s) => !q || `${s.keys} ${s.desc}`.toLowerCase().includes(q.toLowerCase()))
  return (
    <div>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ابحث في الاختصارات…" className={boostField} aria-label="بحث الاختصارات" />
      <ul className="mt-2 space-y-1">
        {filtered.map((s) => (
          <li key={s.keys} className="flex items-center gap-2 rounded-lg bg-white/[0.03] px-2.5 py-1.5 text-[11px]">
            <kbd className="shrink-0 rounded-md border border-white/15 bg-black/30 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-200" dir="ltr">{s.keys}</kbd>
            <span className="text-slate-300">{s.desc}</span>
          </li>
        ))}
      </ul>
      {!filtered.length ? <p className="mt-2 text-[11px] text-slate-500">لا نتائج.</p> : null}
    </div>
  )
}

function DashServices() {
  const { services, checkServices, ollama } = useApp()
  const [checking, setChecking] = useState(false)
  const refresh = async () => { setChecking(true); try { await checkServices() } finally { setChecking(false) } }
  const row = (label, ok, hint) => (
    <div className="flex items-center gap-2 rounded-xl border border-white/[0.07] bg-black/20 px-3 py-2.5">
      <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${ok ? 'bg-emerald-400' : 'bg-rose-400'}`} />
      <span className="flex-1 text-[12px] font-bold text-slate-200">{label}</span>
      <span className="text-[10px] text-slate-500">{hint}</span>
    </div>
  )
  return (
    <div className="space-y-2">
      <div className="grid gap-2 sm:grid-cols-3">
        {row('Ollama (نماذج محلية)', services.ollama, ollama?.models?.length ? `${ollama.models.length} نموذج` : 'غير متصل')}
        {row('ComfyUI (صور محلية)', services.comfy, services.comfy ? 'متصل' : 'غير متصل')}
        {row('جسر التحكم بالحاسوب', services.pc, services.pc ? 'متصل' : 'غير متصل')}
      </div>
      <button type="button" className={boostBtn} disabled={checking} onClick={refresh}>
        <Icon name="RefreshCw" size={12} className={checking ? 'animate-spin' : ''} /> إعادة فحص الخدمات
      </button>
    </div>
  )
}

function DashAlarm({ pushToast }) {
  const [time, setTime] = useState('09:00')
  const [label, setLabel] = useState('')
  const [alarms, setAlarms] = useStoredState('aios_dash_alarms_v1', [])
  const now = useNow(1000)
  const firedRef = useRef('')
  useEffect(() => {
    const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
    for (const a of alarms) {
      const key = `${a.id}-${todayKey()}`
      if (a.time === hhmm && a.firedDate !== todayKey() && firedRef.current !== key) {
        firedRef.current = key
        beep()
        pushToast(`تنبيه: ${a.label || 'حان الموعد'}`, 'info')
        setAlarms((prev) => prev.map((x) => x.id === a.id ? { ...x, firedDate: todayKey() } : x))
      }
    }
  }, [now, alarms, pushToast, setAlarms])
  return (
    <div>
      <div className="grid gap-2 sm:grid-cols-[130px_1fr_auto]">
        <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className={boostField} aria-label="وقت التنبيه" dir="ltr" />
        <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="نص التنبيه (اختياري)" className={boostField} aria-label="نص التنبيه" />
        <button type="button" className={boostPrimary} onClick={() => { if (!time) return; setAlarms((p) => [{ id: uniqueId('alarm'), time, label: label.trim(), firedDate: '' }, ...p]); setLabel('') }}>إضافة</button>
      </div>
      <ul className="mt-2 space-y-1">
        {alarms.map((a) => (
          <li key={a.id} className="flex items-center gap-2 rounded-lg bg-white/[0.03] px-2.5 py-1.5 text-[11px]">
            <span className="font-mono font-bold text-emerald-200" dir="ltr">{a.time}</span>
            <span className="flex-1 text-slate-300">{a.label || 'تنبيه'}</span>
            <span className="text-[9.5px] text-slate-500">{a.firedDate === todayKey() ? 'انطلق اليوم' : 'مجدول اليوم'}</span>
            <button type="button" aria-label="حذف التنبيه" className="text-slate-500 hover:text-rose-300" onClick={() => setAlarms((p) => p.filter((x) => x.id !== a.id))}><Icon name="Trash2" size={13} /></button>
          </li>
        ))}
      </ul>
      {!alarms.length ? <p className="mt-2 text-[11px] text-slate-500">لا تنبيهات — ستعمل طالما المنصة مفتوحة.</p> : null}
    </div>
  )
}

function DashCurrency() {
  const [rates, setRates] = useStoredState('aios_dash_rates_v1', { USD: '', EUR: '' })
  const [amount, setAmount] = useState('')
  const [from, setFrom] = useState('USD')
  const [to, setTo] = useState('ILS')
  const rateOf = (code) => (code === 'ILS' ? 1 : Number(rates[code]) || 0)
  const amt = Number(amount) || 0
  const result = rateOf(from) > 0 && rateOf(to) > 0 && amt > 0 ? (amt * rateOf(from)) / rateOf(to) : null
  const cur = (code) => (
    <option key={code} value={code}>{code}</option>
  )
  return (
    <div>
      <div className="grid gap-2 sm:grid-cols-2">
        <NumField label="سعر صرف الدولار مقابل الشيكل (يدوي)" value={rates.USD} onChange={(v) => setRates((r) => ({ ...r, USD: v }))} hint="عيّنه بنفسك من مصدر موثوق" />
        <NumField label="سعر صرف اليورو مقابل الشيكل (يدوي)" value={rates.EUR} onChange={(v) => setRates((r) => ({ ...r, EUR: v }))} />
      </div>
      <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_110px_110px]">
        <NumField label="المبلغ" value={amount} onChange={setAmount} />
        <label className="block"><span className={boostLabel}>من</span><select value={from} onChange={(e) => setFrom(e.target.value)} className={boostField} dir="ltr">{['USD', 'EUR', 'ILS'].map(cur)}</select></label>
        <label className="block"><span className={boostLabel}>إلى</span><select value={to} onChange={(e) => setTo(e.target.value)} className={boostField} dir="ltr">{['USD', 'EUR', 'ILS'].map(cur)}</select></label>
      </div>
      <p className="mt-2 text-[13px] font-bold text-emerald-200" role="status">
        {result !== null ? `${amt} ${from} = ${Math.round(result * 100) / 100} ${to}` : 'أدخل الأسعار والمبلغ للحساب — الأسعار يدوية منك ولا تُجلب تلقائيًا.'}
      </p>
    </div>
  )
}

const DASH_TOOLS = [
  { id: 'clock', label: 'الساعة والتقويم', icon: 'Clock' },
  { id: 'quote', label: 'اقتباس اليوم', icon: 'Sparkles' },
  { id: 'focus', label: 'مؤقت تركيز', icon: 'Target' },
  { id: 'stopwatch', label: 'ساعة إيقاف', icon: 'Clock' },
  { id: 'note', label: 'ملاحظة سريعة', icon: 'PenTool' },
  { id: 'tasks', label: 'مهام اليوم', icon: 'ClipboardList' },
  { id: 'habits', label: 'عدادات عادات', icon: 'Heart' },
  { id: 'goal', label: 'هدف اليوم', icon: 'Target' },
  { id: 'storage', label: 'تخزين المتصفح', icon: 'HardDrive' },
  { id: 'sections', label: 'زيارات الأقسام', icon: 'Compass' },
  { id: 'calc', label: 'آلة حاسبة', icon: 'Calculator' },
  { id: 'shortcuts', label: 'الاختصارات', icon: 'Command' },
  { id: 'services', label: 'حالة الخدمات', icon: 'Activity' },
  { id: 'alarm', label: 'تنبيهات', icon: 'Clock' },
  { id: 'currency', label: 'محول عملات يدوي', icon: 'DollarSign' },
]

export function DashboardBoosters() {
  const { pushToast } = useApp()
  const [active, setActive] = useState('clock')
  return (
    <div className="mb-3">
      <BoosterShell id="dashboard" title="ميزات لوحة القيادة الذكية" icon="LayoutDashboard">
        <ToolTabs tools={DASH_TOOLS} active={active} onChange={setActive} />
        {active === 'clock' ? <DashClock /> : null}
        {active === 'quote' ? <DashQuote /> : null}
        {active === 'focus' ? <DashFocus pushToast={pushToast} /> : null}
        {active === 'stopwatch' ? <DashStopwatch /> : null}
        {active === 'note' ? <DashNote pushToast={pushToast} /> : null}
        {active === 'tasks' ? <DashTasks /> : null}
        {active === 'habits' ? <DashHabits /> : null}
        {active === 'goal' ? <DashGoal /> : null}
        {active === 'storage' ? <DashStorage /> : null}
        {active === 'sections' ? <DashSections /> : null}
        {active === 'calc' ? <DashCalculator /> : null}
        {active === 'shortcuts' ? <DashShortcuts /> : null}
        {active === 'services' ? <DashServices /> : null}
        {active === 'alarm' ? <DashAlarm pushToast={pushToast} /> : null}
        {active === 'currency' ? <DashCurrency /> : null}
      </BoosterShell>
    </div>
  )
}

/* ================= المحادثة: 15 ميزة ================= */

function useActiveMessages() {
  const { conversations, activeId } = useApp()
  return useMemo(() => {
    const conv = (conversations || []).find((c) => c.id === activeId)
    return { conv, messages: conv?.messages || [] }
  }, [conversations, activeId])
}

function ChatSearch() {
  const { messages } = useActiveMessages()
  const [q, setQ] = useState('')
  const matches = useMemo(() => {
    const needle = q.trim().toLowerCase()
    if (!needle) return []
    return messages
      .map((m, i) => ({ m, i }))
      .filter(({ m }) => String(m.content || '').toLowerCase().includes(needle))
      .slice(0, 30)
  }, [q, messages])
  return (
    <div>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ابحث في رسائل هذه المحادثة…" className={boostField} aria-label="بحث في المحادثة" />
      <p className="mt-1.5 text-[10px] text-slate-500" role="status">{q ? `${matches.length} نتيجة` : 'اكتب كلمة للبحث والقفز إلى الرسائل المطابقة.'}</p>
      <ul className="mt-2 space-y-1.5">
        {matches.map(({ m, i }) => (
          <li key={m.id || i}>
            <button type="button" className="w-full rounded-lg border border-white/[0.06] bg-white/[0.02] px-2.5 py-1.5 text-right transition hover:bg-white/[0.05]" onClick={() => flashMessageElement(m.id)}>
              <span className={`text-[9.5px] font-bold ${m.role === 'user' ? 'text-violet-300' : 'text-emerald-300'}`}>{m.role === 'user' ? 'أنت' : 'المساعد'} · رسالة {i + 1}</span>
              <span className="block truncate text-[11px] text-slate-300">{String(m.content || '').replace(/\s+/g, ' ').slice(0, 140)}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

function ChatQuestions({ pinned, onTogglePin }) {
  const { messages } = useActiveMessages()
  const questions = messages.filter((m) => m.role === 'user')
  if (!questions.length) return <p className="text-[11px] text-slate-500">لا أسئلة بعد في هذه المحادثة.</p>
  return (
    <ul className="max-h-64 space-y-1.5 overflow-y-auto scroll-thin pe-0.5">
      {questions.map((m, i) => (
        <li key={m.id || i} className="flex items-center gap-1.5">
          <button type="button" className="min-w-0 flex-1 truncate rounded-lg border border-white/[0.06] bg-white/[0.02] px-2.5 py-1.5 text-right text-[11px] text-slate-200 transition hover:bg-white/[0.05]" onClick={() => flashMessageElement(m.id)}>{String(m.content || '').replace(/\s+/g, ' ').slice(0, 120)}</button>
          <button type="button" aria-label={pinned.includes(m.id) ? 'إلغاء التثبيت' : 'تثبيت الرسالة'} aria-pressed={pinned.includes(m.id)} className={`shrink-0 rounded-lg border px-2 py-1.5 ${pinned.includes(m.id) ? 'border-amber-300/40 bg-amber-400/15 text-amber-200' : 'border-white/[0.08] text-slate-400 hover:bg-white/[0.06]'}`} onClick={() => onTogglePin(m.id)}>
            <Icon name="Pin" size={12} />
          </button>
        </li>
      ))}
    </ul>
  )
}

function ChatPinned({ pinned, onTogglePin }) {
  const { messages } = useActiveMessages()
  const list = messages.filter((m) => pinned.includes(m.id))
  if (!list.length) return <p className="text-[11px] text-slate-500">لا رسائل مثبتة — ثبّت أي سؤال من قائمة «أسئلتك».</p>
  return (
    <ul className="max-h-64 space-y-1.5 overflow-y-auto scroll-thin pe-0.5">
      {list.map((m) => (
        <li key={m.id} className="flex items-center gap-1.5 rounded-lg border border-amber-300/20 bg-amber-400/[0.05] px-2.5 py-1.5">
          <button type="button" className="min-w-0 flex-1 truncate text-right text-[11px] text-slate-200" onClick={() => flashMessageElement(m.id)}>{String(m.content || '').replace(/\s+/g, ' ').slice(0, 140)}</button>
          <button type="button" aria-label="إلغاء تثبيت الرسالة" className="shrink-0 text-amber-300 hover:text-amber-100" onClick={() => onTogglePin(m.id)}><Icon name="Pin" size={12} /></button>
        </li>
      ))}
    </ul>
  )
}

function ChatToolPanel({ active, pinned, onTogglePin, pushToast }) {
  const { conv, messages } = useActiveMessages()
  const [summaryCount, setSummaryCount] = useState(5)
  const [checkedTasks, setCheckedTasks] = useState({})
  const title = conv?.title || 'محادثة AIOS'
  const markdown = useMemo(() => conversationToMarkdown(messages, title), [messages, title])
  const html = useMemo(() => conversationToHtml(messages, title), [messages, title])
  const stats = useMemo(() => conversationStats(messages), [messages])
  const links = useMemo(() => extractLinks(messages.map((m) => m.content || '').join('\n')), [messages])
  const codes = useMemo(() => extractCodeBlocks(messages.map((m) => m.content || '').join('\n')), [messages])
  const tasks = useMemo(() => extractTasks(messages.map((m) => m.content || '').join('\n')), [messages])
  const summary = useMemo(() => {
    const assistantText = messages.filter((m) => m.role !== 'user').map((m) => m.content || '').join('\n')
    return extractiveSummary(assistantText, summaryCount)
  }, [messages, summaryCount])

  if (!messages.length && !['archive'].includes(active)) {
    return <p className="text-[11px] text-slate-500">ابدأ محادثة أولًا ثم ستعمل هذه الميزة على رسائلها.</p>
  }
  switch (active) {
    case 'search':
      return <ChatSearch />
    case 'exportMd':
      return (
        <div>
          <p className="text-[11px] leading-relaxed text-slate-400">تصدير كامل للمحادثة الحالية بصيغة Markdown (عناوين لكل رسالة).</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <button type="button" className={boostPrimary} onClick={() => downloadTextFile('aios-chat.md', markdown, 'text/markdown;charset=utf-8')}><Icon name="Download" size={12} /> تنزيل Markdown</button>
            <button type="button" className={boostBtn} onClick={() => copyText(markdown, pushToast)}><Icon name="Copy" size={12} /> نسخ</button>
          </div>
        </div>
      )
    case 'exportHtml':
      return (
        <div>
          <p className="text-[11px] leading-relaxed text-slate-400">صفحة HTML منسّقة للمحادثة تُفتح في أي متصفح.</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <button type="button" className={boostPrimary} onClick={() => downloadTextFile('aios-chat.html', html, 'text/html;charset=utf-8')}><Icon name="Download" size={12} /> تنزيل HTML</button>
            <button type="button" className={boostBtn} onClick={() => copyText(html, pushToast)}><Icon name="Copy" size={12} /> نسخ HTML</button>
          </div>
        </div>
      )
    case 'copyAll':
      return (
        <div>
          <p className="text-[11px] text-slate-400">{stats.messages} رسالة · {stats.words} كلمة · {stats.tokens} رمز تقديري تقريبًا</p>
          <div className="mt-2"><button type="button" className={boostPrimary} onClick={() => copyText(markdown, pushToast, 'نُسخت المحادثة كاملة')}><Icon name="Copy" size={12} /> نسخ المحادثة كاملة</button></div>
        </div>
      )
    case 'stats':
      return (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <StatMini label="رسائل" value={stats.messages} hint={`${stats.userCount} سؤالًا · ${stats.assistantCount} ردًا`} />
          <StatMini label="كلمات" value={stats.words} />
          <StatMini label="رموز تقديرية" value={stats.tokens} hint="تقريب للحجم السياقي" />
          <StatMini label="متوسط طول الرد" value={`${stats.avgAssistantChars} حرفًا`} />
          <StatMini label="روابط" value={stats.links} />
          <StatMini label="كتل كود" value={stats.codeBlocks} />
          <StatMini label="عناصر مهام" value={stats.tasks} />
          <StatMini label="أحرف إجمالية" value={stats.chars} />
        </div>
      )
    case 'summary':
      return (
        <div>
          <div className="mb-2 flex items-center gap-2">
            <label className="text-[11px] font-bold text-slate-400" htmlFor="chat-summary-count">عدد الجمل</label>
            <select id="chat-summary-count" value={summaryCount} onChange={(e) => setSummaryCount(Number(e.target.value))} className="field rounded-lg px-2 py-1 text-[11px] text-slate-100">
              <option value={3}>3</option><option value={5}>5</option><option value={8}>8</option>
            </select>
          </div>
          <p className={boostOut}>{summary || 'لا نص كافٍ لتلخيصه بعد.'}</p>
          <CopyRow text={summary} pushToast={pushToast} />
        </div>
      )
    case 'links':
      return links.length ? (
        <div>
          <ul className="max-h-56 space-y-1 overflow-y-auto scroll-thin">
            {links.map((u, i) => (
              <li key={i} className="flex items-center gap-1.5 rounded-lg bg-white/[0.03] px-2.5 py-1.5">
                <a href={u} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate text-[11px] text-sky-300 hover:underline" dir="ltr">{u}</a>
                <button type="button" aria-label="نسخ الرابط" className="shrink-0 text-slate-400 hover:text-white" onClick={() => copyText(u, pushToast)}><Icon name="Copy" size={12} /></button>
              </li>
            ))}
          </ul>
          <CopyRow text={links.join('\n')} pushToast={pushToast} label="نسخ كل الروابط" />
        </div>
      ) : <p className="text-[11px] text-slate-500">لا روابط في هذه المحادثة بعد.</p>
    case 'codes':
      return codes.length ? (
        <div className="max-h-72 space-y-2 overflow-y-auto scroll-thin pe-0.5">
          {codes.map((block, i) => (
            <div key={i} className="overflow-hidden rounded-xl border border-white/[0.08]">
              <div className="flex items-center justify-between bg-white/[0.04] px-2.5 py-1.5">
                <span className="text-[10px] font-bold text-slate-300" dir="ltr">{block.lang}</span>
                <button type="button" className={boostBtn} onClick={() => copyText(block.code, pushToast)}><Icon name="Copy" size={11} /> نسخ</button>
              </div>
              <pre className="max-h-44 overflow-auto scroll-thin whitespace-pre-wrap bg-black/30 p-2.5 text-[10.5px] leading-relaxed text-slate-200" dir="auto">{block.code}</pre>
            </div>
          ))}
        </div>
      ) : <p className="text-[11px] text-slate-500">لا مقاطع كود في الردود بعد.</p>
    case 'questions':
      return <ChatQuestions pinned={pinned} onTogglePin={onTogglePin} />
    case 'pinned':
      return <ChatPinned pinned={pinned} onTogglePin={onTogglePin} />
    case 'reader':
      return (
        <div>
          <div className="max-h-72 space-y-2 overflow-y-auto scroll-thin pe-0.5">
            {messages.map((m, i) => (
              <div key={m.id || i} className={`rounded-lg px-2.5 py-2 ${m.role === 'user' ? 'bg-violet-500/[0.08]' : 'bg-white/[0.03]'}`}>
                <p className={`text-[9.5px] font-bold ${m.role === 'user' ? 'text-violet-300' : 'text-emerald-300'}`}>{m.role === 'user' ? 'أنت' : 'المساعد'}</p>
                <p className="mt-0.5 whitespace-pre-wrap text-[11.5px] leading-relaxed text-slate-200">{m.content}</p>
              </div>
            ))}
          </div>
          <CopyRow text={markdown} pushToast={pushToast} label="نسخ النص النظيف" />
        </div>
      )
    case 'print':
      return (
        <div>
          <p className="text-[11px] leading-relaxed text-slate-400">يفتح نسخة مهيأة للطباعة أو الحفظ PDF من متصفحك.</p>
          <button type="button" className={`${boostPrimary} mt-2`} onClick={() => {
            const w = window.open('', '_blank')
            if (!w) { pushToast('المتصفح منع فتح نافذة الطباعة', 'warn'); return }
            w.document.write(html)
            w.document.close()
            w.focus()
            window.setTimeout(() => w.print(), 350)
          }}><Icon name="FileText" size={12} /> طباعة / حفظ PDF</button>
        </div>
      )
    case 'share':
      return (
        <div>
          <p className="text-[11px] leading-relaxed text-slate-400">مشاركة خلاصة المحادثة عبر قائمة المشاركة في جهازك، أو نسخها.</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <button type="button" className={boostPrimary} onClick={async () => {
              const text = `${title}\n\n${summary || markdown.slice(0, 2000)}`
              try {
                if (navigator.share) await navigator.share({ title, text })
                else await copyText(text, pushToast, 'نُسخت خلاصة المحادثة')
              } catch (e) { if (e?.name !== 'AbortError') copyText(text, pushToast, 'نُسخت خلاصة المحادثة') }
            }}><Icon name="Send" size={12} /> مشاركة</button>
            <button type="button" className={boostBtn} onClick={() => copyText(markdown, pushToast)}><Icon name="Copy" size={12} /> نسخ كاملة</button>
          </div>
        </div>
      )
    case 'tasks':
      return tasks.length ? (
        <ul className="space-y-1.5">
          {tasks.map((t, i) => (
            <li key={i} className="flex items-center gap-2 rounded-lg bg-white/[0.03] px-2.5 py-1.5 text-[12px]">
              <input type="checkbox" checked={Boolean(checkedTasks[i])} onChange={(e) => setCheckedTasks((p) => ({ ...p, [i]: e.target.checked }))} aria-label={`إنجاز: ${t.text}`} className="h-4 w-4 shrink-0 accent-emerald-400" />
              <span className={checkedTasks[i] ? 'text-slate-500 line-through' : 'text-slate-200'}>{t.text}</span>
            </li>
          ))}
        </ul>
      ) : <p className="text-[11px] text-slate-500">لم تُكتشف عناصر قائمة في الردود.</p>
    case 'archive':
      return (
        <div>
          <p className="text-[11px] leading-relaxed text-slate-400">تنزيل كل محادثاتك (العناوين والرسائل) كملف JSON احتياطي على جهازك.</p>
          <button type="button" className={`${boostPrimary} mt-2`} onClick={() => downloadTextFile('aios-conversations-backup.json', JSON.stringify(conv ? [conv] : [], null, 2), 'application/json;charset=utf-8')}>
            <Icon name="Download" size={12} /> تنزيل نسخة المحادثة الحالية JSON
          </button>
        </div>
      )
    default:
      return null
  }
}

const CHAT_TOOLS = [
  { id: 'search', label: 'بحث في المحادثة', icon: 'Search' },
  { id: 'exportMd', label: 'تصدير Markdown', icon: 'Download' },
  { id: 'exportHtml', label: 'تصدير HTML', icon: 'FileCode2' },
  { id: 'copyAll', label: 'نسخ المحادثة', icon: 'Copy' },
  { id: 'stats', label: 'إحصائيات', icon: 'BarChart3' },
  { id: 'summary', label: 'تلخيص مستخرج', icon: 'Sparkles' },
  { id: 'links', label: 'الروابط', icon: 'Link2' },
  { id: 'codes', label: 'أكواد الردود', icon: 'Code2' },
  { id: 'questions', label: 'أسئلتك', icon: 'MessageSquare' },
  { id: 'pinned', label: 'المثبتة', icon: 'Pin' },
  { id: 'reader', label: 'وضع القراءة', icon: 'BookOpen' },
  { id: 'print', label: 'طباعة', icon: 'FileText' },
  { id: 'share', label: 'مشاركة', icon: 'Send' },
  { id: 'tasks', label: 'مهام الردود', icon: 'ClipboardList' },
  { id: 'archive', label: 'أرشيف JSON', icon: 'FileArchive' },
]

const PROMPT_TEMPLATES = [
  { label: 'شرح مبسط', text: 'اشرح لي التالي ببساطة مع مثال عملي: ' },
  { label: 'تلخيص تنفيذي', text: 'لخّص التالي في ٥ نقاط تنفيذية مع توصية واضحة: ' },
  { label: 'جدول مقارنة', text: 'قارن التالي في جدول (المعيار | الخيار الأول | الثاني | الثالث): ' },
  { label: 'خطة عمل', text: 'ابنِ خطة عمل عملية من ٧ خطوات واضحة لـ: ' },
  { label: 'كود كامل', text: 'اكتب كودًا كاملًا قابلًا للتشغيل مع شرح مختصر لـ: ' },
  { label: 'صياغة احترافية', text: 'أعد صياغة التالي بأسلوب احترافي واضح ومختصر: ' },
  { label: 'أسئلة متابعة', text: 'اقترح ٥ أسئلة متابعة ذكية حول: ' },
  { label: 'ترجمة أدبية', text: 'ترجم التالي ترجمة أدبية تحافظ على الأسلوب والتنسيق: ' },
  { label: 'تحليل نقدي', text: 'حلّل التالي تحليلًا نقديًا: نقاط قوة وضعف ومخاطر وتوصية: ' },
  { label: 'سيناريو منشور', text: 'اكتب سكربت منشور قصير (هوك قوي ثم محتوى ثم دعوة لفعل) عن: ' },
]

export function ChatBoosters({ onQuickSend, onInsertDraft }) {
  const { pushToast, activeId, conversations, updateConversation, createConversation, setActiveId, settings, setSettings } = useApp()
  const { conv, messages } = useActiveMessages()
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState('search')
  const [compact, setCompact] = useState(() => { try { return localStorage.getItem('aios_chat_compact') === '1' } catch { return false } })
  const [memories, setMemories] = useState([])
  useEffect(() => { if (open) setMemories(loadMemories()) }, [open])
  const importRef = useRef(null)
  useEffect(() => {
    document.body.classList.toggle('chat-density-compact', compact)
    try { localStorage.setItem('aios_chat_compact', compact ? '1' : '0') } catch { /* ignore */ }
  }, [compact])
  useEffect(() => {
    const openDrawer = () => setOpen(true)
    window.addEventListener('aios-open-chat-tools', openDrawer)
    return () => window.removeEventListener('aios-open-chat-tools', openDrawer)
  }, [])
  const pinned = messages.filter((m) => m.pinned).map((m) => m.id)
  const togglePin = (id) => {
    if (!activeId) return
    const target = messages.find((m) => m.id === id)
    const next = messages.map((m) => (m.id === id ? { ...m, pinned: !m.pinned } : m))
    updateConversation(activeId, { messages: next })
    pushToast(target?.pinned ? 'أُلغي تثبيت الرسالة' : 'ثُبّتت الرسالة', 'ok')
  }
  const lastAssistant = [...messages].reverse().find((m) => m.role !== 'user' && m.content)
  const followUps = useMemo(() => {
    if (!lastAssistant?.content) return []
    const text = String(lastAssistant.content)
    const out = []
    for (const t of extractTasks(text).slice(0, 2)) out.push(`نفّذ هذه المهمة: ${t.text}`)
    const questions = text.split('\n').map((s) => s.trim()).filter((s) => s.includes('؟') || s.includes('?')).slice(0, 2)
    for (const q of questions) out.push(`أجب عن هذا: ${q.slice(0, 140)}`)
    for (const f of frequentWords(text, 3)) out.push(`اشرح لي أكثر عن «${f.word}»`)
    return [...new Set(out)].slice(0, 4)
  }, [lastAssistant])
  const needLast = () => {
    if (!lastAssistant?.content) { pushToast('لا يوجد رد بعد لتطبيق هذا الإجراء عليه', 'warn'); return false }
    return true
  }
  const quick = (text) => { setOpen(false); onQuickSend?.(text) }
  const duplicateConv = () => {
    if (!conv) { pushToast('لا محادثة حالية', 'warn'); return }
    const nid = createConversation({ title: `${conv.title || 'محادثة'} (نسخة)`, messages: conv.messages || [], capabilityId: conv.capabilityId || null })
    if (nid) setActiveId(nid)
    setOpen(false)
    pushToast('كُرّرت المحادثة في نسخة جديدة', 'ok')
  }
  const onImportFile = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      const data = JSON.parse(await file.text())
      const rawConv = Array.isArray(data) ? data[0] : data
      const rawMessages = Array.isArray(rawConv?.messages) ? rawConv.messages : (Array.isArray(data?.messages) ? data.messages : [])
      const clean = rawMessages.map((m, idx) => ({
        id: `imp_${Date.now()}_${idx}`,
        role: m.role === 'user' ? 'user' : 'assistant',
        content: String(m.content || ''),
        ...(Array.isArray(m.attachments) ? { attachments: m.attachments.filter((a) => a && typeof a.url === 'string').map((a) => ({ kind: a.kind || 'image', name: a.name || 'مرفق', url: a.url, size: a.size })) } : {}),
        ...(m.pinned ? { pinned: true } : {}),
        ...(m.error ? { error: true } : {}),
      })).filter((m) => m.content || m.attachments?.length)
      if (!clean.length) throw new Error('empty')
      const nid = createConversation({ title: String(rawConv?.title || 'محادثة مستوردة').slice(0, 80), messages: clean })
      if (nid) setActiveId(nid)
      setOpen(false)
      pushToast(`استُوردت المحادثة (${clean.length} رسالة)`, 'ok')
    } catch {
      pushToast('تعذّر استيراد الملف — تأكد أنه JSON محادثة مُصدّر من المنصة', 'warn')
    }
  }
  const sectionTitle = 'mb-1.5 text-[11px] font-extrabold text-slate-400'
  return (
    <>
      <style>{`body.chat-density-compact [data-msg] p { font-size: 12px !important; line-height: 1.55 !important; }`}</style>

      {open && createPortal((
        <div className="fixed inset-0 z-[85]" role="dialog" aria-modal="true" aria-label="أدوات المحادثة">
          <button type="button" aria-label="إغلاق الأدوات" className="absolute inset-0 bg-black/60" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 end-0 w-[min(400px,94vw)] overflow-y-auto scroll-thin border-s border-white/10 bg-[#0B0F16] p-4 shadow-2xl">
            <div className="mb-3 flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-400 text-[#052e22]"><Icon name="Sparkles" size={16} /></span>
              <div className="min-w-0 flex-1">
                <h2 className="text-[13px] font-extrabold text-white">أدوات المحادثة</h2>
                <p className="text-[10px] text-slate-500">بحث وتصدير وإجراءات سريعة — القدرات تعمل صامتًا في الخلفية</p>
              </div>
              <button type="button" onClick={() => setOpen(false)} aria-label="إغلاق" className="rounded-lg border border-white/10 p-1.5 text-slate-400 hover:bg-white/[0.06] hover:text-white"><Icon name="X" size={15} /></button>
            </div>

            <p className={sectionTitle}>إجراءات سريعة على الرد الأخير</p>
            <div className="mb-4 flex flex-wrap gap-1.5">
              <button type="button" className={boostBtn} onClick={() => { if (!messages.length) { pushToast('المحادثة فارغة بعد', 'warn'); return } quick(`لخّص هذه المحادثة في نقاط مرقمة قصيرة مع أهم القرارات والمهام:\n\n${messages.map((m) => `${m.role === 'user' ? 'أنا' : 'المساعد'}: ${String(m.content || '').slice(0, 300)}`).join('\n').slice(0, 6000)}`) }}>لخّص المحادثة</button>
              <button type="button" className={boostBtn} onClick={() => { if (needLast()) quick(`ترجم الرد التالي إلى الإنجليزية مع الحفاظ على التنسيق:\n\n${String(lastAssistant.content).slice(0, 6000)}`) }}>ترجم آخر رد</button>
              <button type="button" className={boostBtn} onClick={() => { if (needLast()) quick(`حوّل المعلومات في الرد التالي إلى جدول Markdown واضح:\n\n${String(lastAssistant.content).slice(0, 6000)}`) }}>حوّله لجدول</button>
              <button type="button" className={boostBtn} onClick={() => { if (needLast()) quick(`اشرح الرد التالي بأسلوب أبسط خطوة بخطوة مع مثال عملي:\n\n${String(lastAssistant.content).slice(0, 6000)}`) }}>بسّطه أكثر</button>
              <button type="button" className={boostBtn} onClick={() => { if (needLast()) quick(`استخرج قائمة مهام عملية من الرد التالي مرتبة بالأولوية مع أول خطوة لكل مهمة:\n\n${String(lastAssistant.content).slice(0, 6000)}`) }}>مهام من الرد</button>
            </div>

            {followUps.length ? (
              <>
                <p className={sectionTitle}>متابعة مقترحة</p>
                <div className="mb-4 flex flex-wrap gap-1.5">
                  {followUps.map((f) => (
                    <button key={f} type="button" className={boostBtn} onClick={() => { setOpen(false); onInsertDraft?.(`${f} `) }}>{f}</button>
                  ))}
                </div>
              </>
            ) : null}

            <p className={sectionTitle}>قوالب جاهزة</p>
            <div className="mb-4 flex flex-wrap gap-1.5">
              {PROMPT_TEMPLATES.map((t) => (
                <button key={t.label} type="button" className={boostBtn} onClick={() => { setOpen(false); onInsertDraft?.(t.text) }}>{t.label}</button>
              ))}
            </div>

            <p className={sectionTitle}>إعدادات العرض</p>
            <div className="mb-4 space-y-1.5">
              <label className="flex items-center gap-2 rounded-lg bg-white/[0.03] px-2.5 py-2 text-[12px] text-slate-200">
                <input type="checkbox" checked={settings.showThinking !== true} onChange={(e) => setSettings({ showThinking: e.target.checked ? false : true })} className="h-4 w-4 accent-emerald-400" />
                إخفاء خطوات التفكير الداخلية
              </label>
              <label className="flex items-center gap-2 rounded-lg bg-white/[0.03] px-2.5 py-2 text-[12px] text-slate-200">
                <input type="checkbox" checked={compact} onChange={(e) => setCompact(e.target.checked)} className="h-4 w-4 accent-emerald-400" />
                كثافة عرض مضغوطة للرسائل
              </label>
            </div>

            <p className={sectionTitle}>ذاكرتي (ما تعلّمته عنك)</p>
            {memories.length ? (
              <div className="mb-4 space-y-1.5">
                <ul className="space-y-1">
                  {memories.map((m, i) => (
                    <li key={`${m.key}_${m.value}_${i}`} className="flex items-center gap-2 rounded-lg bg-white/[0.03] px-2.5 py-1.5 text-[11px]">
                      <span className="shrink-0 font-bold text-emerald-200">{m.label}</span>
                      <span className="min-w-0 flex-1 truncate text-slate-200">{m.value}</span>
                      <button type="button" aria-label={`حذف ${m.label}: ${m.value}`} onClick={() => { const next = memories.filter((x) => x !== m); saveMemories(next); setMemories(next) }} className="shrink-0 text-slate-500 hover:text-rose-300"><Icon name="Trash2" size={12} /></button>
                    </li>
                  ))}
                </ul>
                <button type="button" className={boostBtn} onClick={() => { saveMemories([]); setMemories([]); pushToast('مُسحت الذاكرة بالكامل', 'ok') }}>مسح الذاكرة</button>
              </div>
            ) : <p className="mb-4 text-[10.5px] leading-relaxed text-slate-500">لا ذاكرة بعد — قل مثلًا «اسمي أحمد» أو «هدفي أن أتعلم البرمجة» في محادثتك وسأحفظه هنا وأستخدمه في ردودي القادمة.</p>}

            <p className={sectionTitle}>المحادثة الحالية</p>
            <div className="mb-4 flex flex-wrap gap-1.5">
              <button type="button" className={boostBtn} disabled={!conv} onClick={() => { updateConversation(activeId, { pinned: !conv.pinned }); pushToast(conv.pinned ? 'أُلغي تثبيت المحادثة من القائمة' : 'ثُبّتت المحادثة في أعلى القائمة', 'ok') }}>
                <Icon name="Pin" size={12} /> {conv?.pinned ? 'إلغاء التثبيت' : 'تثبيت المحادثة'}
              </button>
              <button type="button" className={boostBtn} disabled={!conv} onClick={() => { updateConversation(activeId, { archived: !conv.archived }); setOpen(false); pushToast(conv.archived ? 'استُعيدت المحادثة من الأرشيف' : 'أُرشفت المحادثة — تجدها في «المحادثات المؤرشفة» بالشريط الجانبي', 'ok') }}>
                <Icon name="FileArchive" size={12} /> {conv?.archived ? 'استعادة من الأرشيف' : 'أرشفة المحادثة'}
              </button>
              <button type="button" className={boostBtn} disabled={!conv} onClick={duplicateConv}><Icon name="Copy" size={12} /> تكرار المحادثة</button>
              <button type="button" className={boostBtn} onClick={() => importRef.current?.click()}><Icon name="Download" size={12} /> استيراد JSON</button>
              <button type="button" className={boostBtn} disabled={!conv} onClick={async () => {
                try {
                  const payload = {
                    title: conv.title || 'محادثة مشاركة',
                    messages: (conv.messages || []).slice(-30).map((m) => ({ role: m.role, content: String(m.content || '').slice(0, 1500), attachments: (m.attachments || []).filter((a) => a && typeof a.url === 'string' && (a.kind === 'image' || a.kind === 'video')).map((a) => ({ kind: a.kind, name: a.name, url: a.url, size: a.size })) })),
                  }
                  const code = await encodeSharePayload(payload)
                  const link = `${window.location.origin}${window.location.pathname}#/chat?shared=${encodeURIComponent(code)}`
                  await copyText(link, pushToast, 'نُسخ رابط مشاركة المحادثة')
                  if (link.length > 6000) pushToast('تنبيه: الرابط طويل جدًا وقد تقصّه بعض تطبيقات المراسلة', 'warn')
                } catch { pushToast('تعذّر إنشاء رابط المشاركة', 'warn') }
              }}><Icon name="Link2" size={12} /> رابط مشاركة</button>
              <button type="button" className={boostBtn} onClick={() => downloadTextFile('aios-all-conversations.json', JSON.stringify(conversations || [], null, 2), 'application/json;charset=utf-8')}><Icon name="Download" size={12} /> تصدير الكل JSON</button>
              <input ref={importRef} type="file" accept=".json,application/json" className="hidden" onChange={onImportFile} aria-label="استيراد محادثة JSON" />
            </div>

            <p className={sectionTitle}>أدوات المحادثة</p>
            <ToolTabs tools={CHAT_TOOLS} active={active} onChange={setActive} />
            <ChatToolPanel active={active} pinned={pinned} onTogglePin={togglePin} pushToast={pushToast} />
          </aside>
        </div>
      ), document.body)}
    </>
  )
}
