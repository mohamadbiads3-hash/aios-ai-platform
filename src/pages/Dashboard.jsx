import { useEffect, useMemo, useState } from 'react'
import { weatherLookup, currencyLookup, rssLookup } from '../weblive'
import { useNavigate } from 'react-router-dom'
import Icon from '../components/Icon'
import Chart from '../components/Chart'
import { DashboardBoosters } from '../components/boosters/DashboardChatBoost'
import { useApp } from '../hooks/useAppState'
import { useLive } from '../lib/useLive'
import { formatBytes } from '../engine'

function relTime(iso) {
  if (!iso) return ''
  const t = new Date(iso).getTime()
  if (Number.isNaN(t)) return ''
  const diff = Date.now() - t
  const min = Math.floor(diff / 60000)
  if (min < 1) return 'الآن'
  if (min < 60) return `قبل ${min} دقيقة`
  const hrs = Math.floor(min / 60)
  if (hrs < 24) return `قبل ${hrs} ساعة`
  const days = Math.floor(hrs / 24)
  if (days < 7) return `قبل ${days} يوم`
  return new Date(iso).toLocaleDateString('ar-EG-u-nu-latn', { day: '2-digit', month: '2-digit' })
}

function dayKey(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function summarizeCommand(command) {
  return String(command || '')
    .replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\b(Bearer\s+)[A-Za-z0-9._~+/-]+=*/gi, '$1[محجوب]')
    .replace(/\b(api[_-]?key|token|password|passwd|secret)\b(\s*[:=]\s*|\s+)(?:"[^"]*"|'[^']*'|[^\s;&]+)/gi, '$1$2[محجوب]')
    .replace(/([?&](?:api[_-]?key|token|password|secret)=)[^&\s]+/gi, '$1[محجوب]')
    .replace(/(https?:\/\/)[^/@\s]+@/gi, '$1[بيانات اعتماد محجوبة]@')
    .replace(/\/home\/[^/\s]+/g, '/home/[مستخدم]')
    .replace(/([A-Za-z]:\\Users\\)[^\\\s]+/g, '$1[مستخدم]')
    .trim()
    .slice(0, 60)
}

const RING_R = 34
const RING_C = 2 * Math.PI * RING_R

function ReadinessRing({ value, label }) {
  const v = Math.max(0, Math.min(100, Math.round(value)))
  return (
    <div className="relative w-[92px] h-[92px] shrink-0" role="meter" aria-label="مؤشر الجاهزية" aria-valuemin={0} aria-valuemax={100} aria-valuenow={v} aria-valuetext={`${v} من 100`}>
      <svg viewBox="0 0 84 84" className="w-full h-full -rotate-90" aria-hidden="true" focusable="false">
        <circle cx="42" cy="42" r={RING_R} fill="none" strokeWidth="7" className="gauge-track" />
        <circle
          cx="42" cy="42" r={RING_R} fill="none" strokeWidth="7" strokeLinecap="round"
          stroke="url(#readyGrad)"
          strokeDasharray={RING_C}
          strokeDashoffset={RING_C - (RING_C * v) / 100}
          className="gauge-fill"
        />
        <defs>
          <linearGradient id="readyGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="rgb(var(--color-primary))" />
            <stop offset="100%" stopColor="rgb(var(--color-secondary))" />
          </linearGradient>
        </defs>
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-[19px] font-extrabold text-white leading-none">{v}</span>
        <span className="text-[8.5px] text-slate-400 mt-0.5">{label}</span>
      </div>
    </div>
  )
}

function MorningBriefing() {
  const [city, setCity] = useState(() => { try { return localStorage.getItem('aios_dash_city') || 'القدس' } catch { return 'القدس' } })
  const [weather, setWeather] = useState(null)
  const [rates, setRates] = useState(null)
  const [now, setNow] = useState(() => new Date())
  const [alerts, setAlerts] = useState(() => { try { return JSON.parse(localStorage.getItem('aios_price_alerts') || '[]') } catch { return [] } })
  const [alertCur, setAlertCur] = useState('ILS')
  const [alertTarget, setAlertTarget] = useState('')

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30000)
    return () => clearInterval(t)
  }, [])

  useEffect(() => {
    let on = true
    ;(async () => {
      try { const w = await weatherLookup(`الطقس في ${city}`); if (on) setWeather(w) } catch { if (on) setWeather(null) }
      try { const c = await currencyLookup('سعر الدولار اليوم'); if (on) setRates(c) } catch { if (on) setRates(null) }
    })()
    return () => { on = false }
  }, [city])

  const saveAlerts = (next) => {
    setAlerts(next)
    try { localStorage.setItem('aios_price_alerts', JSON.stringify(next)) } catch { /* ignore */ }
  }
  const tz = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || '' } catch { return '' } })()
  const timeText = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit', hour12: false }).format(now)
  const dateText = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(now)
  const triggered = rates ? alerts.filter((a) => { const r = (rates.data?.rates || []).find((x) => x.code === a.code); return r && Number(r.rate) >= Number(a.target) }) : []

  return (
    <section className="card p-3.5 mb-3 anim-fade-up" aria-label="نشرة الصباح">
      <div className="flex flex-wrap items-center gap-2">
        <Icon name="CloudSun" size={14} className="text-amber-300" />
        <h2 className="text-[12px] font-bold text-slate-100">نشرة الصباح</h2>
        <span className="ms-auto text-[11px] font-bold text-slate-200">{timeText}</span>
        <span className="text-[10px] text-slate-500">{dateText}{tz ? ` · ${tz}` : ''}</span>
      </div>
      <div className="mt-2.5 grid gap-2 md:grid-cols-3">
        <div className="rounded-xl border border-white/[0.06] bg-black/20 p-3">
          <div className="flex items-center gap-1.5">
            <span className="text-[10.5px] font-extrabold text-slate-300">الطقس</span>
            <input
              value={city}
              onChange={(e) => { setCity(e.target.value); try { localStorage.setItem('aios_dash_city', e.target.value) } catch { /* ignore */ } }}
              aria-label="مدينة الطقس"
              className="field ms-auto w-28 rounded-lg px-2 py-1 text-[11px] text-slate-100 outline-none"
            />
          </div>
          {weather?.notes ? (
            <pre dir="auto" className="mt-1.5 max-h-32 overflow-hidden whitespace-pre-wrap break-words text-[11px] leading-relaxed text-slate-300">{weather.notes.split('\n').slice(0, 5).join('\n')}</pre>
          ) : (
            <p className="mt-1.5 text-[11px] text-slate-500">جارٍ جلب الطقس… أو المدينة غير موجودة — اكتب مدينة أخرى أعلاه.</p>
          )}
          {!!triggered.length && (
            <p className="mt-1.5 rounded-lg bg-amber-400/10 px-2 py-1 text-[10.5px] font-bold text-amber-100" role="alert">
              تنبيه سعر: {triggered.map((a) => `${a.code} وصل ${a.value}`).join('، ')}
            </p>
          )}
        </div>
        <div className="rounded-xl border border-white/[0.06] bg-black/20 p-3">
          <p className="text-[10.5px] font-extrabold text-slate-300">الدولار مقابل العملات {rates?.data?.date ? `(${rates.data.date})` : ''}</p>
          {rates?.data?.rates?.length ? (
            <ul className="mt-1.5 space-y-0.5 text-[11px] text-slate-300">
              {rates.data.rates.slice(0, 5).map((r) => <li key={r.code} className="flex justify-between"><span>{r.code}</span><b className="text-slate-100">{r.rate}</b></li>)}
            </ul>
          ) : (
            <p className="mt-1.5 text-[11px] text-slate-500">جارٍ جلب الأسعار…</p>
          )}
        </div>
        <div className="rounded-xl border border-white/[0.06] bg-black/20 p-3">
          <p className="text-[10.5px] font-extrabold text-slate-300">تنبيهات الأسعار (مقابل الدولار)</p>
          <div className="mt-1.5 flex gap-1.5">
            <select value={alertCur} onChange={(e) => setAlertCur(e.target.value)} aria-label="عملة التنبيه" className="field rounded-lg px-1.5 py-1 text-[11px] text-slate-100 outline-none">
              {['ILS', 'EGP', 'SAR', 'AED', 'JOD', 'KWD', 'EUR', 'GBP'].map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <input value={alertTarget} onChange={(e) => setAlertTarget(e.target.value)} inputMode="decimal" placeholder="السعر المستهدف" aria-label="السعر المستهدف للتنبيه" className="field min-w-0 flex-1 rounded-lg px-2 py-1 text-[11px] text-slate-100 outline-none" />
            <button
              type="button"
              disabled={!alertTarget}
              onClick={() => { saveAlerts([...alerts, { code: alertCur, target: alertTarget }]); setAlertTarget('') }}
              className="rounded-lg bg-emerald-400 px-2.5 py-1 text-[11px] font-extrabold text-[#052e22] disabled:opacity-40"
            >
              أضف
            </button>
          </div>
          {!!alerts.length && (
            <ul className="mt-1.5 space-y-1 text-[11px] text-slate-300">
              {alerts.map((a, i) => {
                const r = (rates?.data?.rates || []).find((x) => x.code === a.code)
                const hit = r && Number(r.rate) >= Number(a.target)
                return (
                  <li key={i} className="flex items-center gap-1.5">
                    <span className={hit ? 'font-black text-amber-200' : ''}>{a.code} ≥ {a.target}{r ? ` (الآن ${r.rate})` : ''}</span>
                    <button type="button" onClick={() => saveAlerts(alerts.filter((_, j) => j !== i))} aria-label={`حذف تنبيه ${a.code}`} className="ms-auto text-slate-500 hover:text-rose-300"><Icon name="X" size={11} /></button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </div>
    </section>
  )
}

function RssReader() {
  const { pushToast } = useApp()
  const [url, setUrl] = useState(() => { try { return localStorage.getItem('aios_rss_url') || 'https://news.google.com/rss?hl=ar&gl=EG&ceid=EG:ar' } catch { return '' } })
  const [items, setItems] = useState([])
  const [busy, setBusy] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const load = async (target) => {
    const feed = String(target ?? url).trim()
    if (!feed) return
    setBusy(true)
    try { localStorage.setItem('aios_rss_url', feed) } catch { /* ignore */ }
    const r = await rssLookup(feed).catch(() => null)
    if (r?.items?.length) { setItems(r.items); setLoaded(true) }
    else { setItems([]); setLoaded(true); pushToast('لم تُرجع الخلاصة عناصر — تحقق من الرابط (https عام) وحاول مجددًا', 'warn') }
    setBusy(false)
  }
  return (
    <section className="card p-3.5 anim-fade-up" aria-label="قارئ خلاصات RSS">
      <div className="flex items-center gap-1.5">
        <Icon name="Rss" size={14} className="text-orange-300" />
        <h2 className="text-[12px] font-bold text-slate-100">قارئ خلاصات RSS</h2>
        <span className="ms-auto text-[9.5px] text-slate-500">يجلب عبر خادم التطبيق عند حظر CORS</span>
      </div>
      <div className="mt-2 flex gap-1.5">
        <input value={url} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') load() }} dir="ltr" placeholder="https://example.com/feed.xml" aria-label="رابط خلاصة RSS" className="field min-w-0 flex-1 rounded-lg px-2 py-1.5 text-[11px] text-slate-100 outline-none text-left" />
        <button type="button" disabled={busy || !url.trim()} onClick={() => load()} className="rounded-lg bg-orange-400 px-3 py-1.5 text-[11px] font-extrabold text-[#431407] disabled:opacity-40 inline-flex items-center gap-1">
          <Icon name={busy ? 'Loader2' : 'RefreshCw'} size={11} className={busy ? 'animate-spin' : ''} /> قراءة
        </button>
      </div>
      <div className="mt-1.5 flex flex-wrap gap-1">
        {[['أخبار Google (عربي)', 'https://news.google.com/rss?hl=ar&gl=EG&ceid=EG:ar'], ['أخبار Google (إنجليزي)', 'https://news.google.com/rss?hl=en&gl=US&ceid=US:en']].map(([label, preset]) => (
          <button key={preset} type="button" onClick={() => { setUrl(preset); load(preset) }} className="rounded-full border border-white/[0.09] bg-white/[0.03] px-2 py-0.5 text-[9.5px] font-bold text-slate-300 hover:border-orange-300/40">{label}</button>
        ))}
      </div>
      {loaded && !items.length && !busy && <p className="mt-2 text-[11px] text-slate-500">لا عناصر — الصق رابط خلاصة RSS/Atom عام (https) ثم اضغط قراءة.</p>}
      {!!items.length && (
        <ul className="mt-2 space-y-1 max-h-44 overflow-y-auto scroll-thin">
          {items.slice(0, 10).map((it, i) => (
            <li key={i}>
              <a href={it.link} target="_blank" rel="noopener noreferrer" className="group flex items-start gap-1.5 rounded-lg px-1.5 py-1 hover:bg-white/[0.04]">
                <Icon name="ExternalLink" size={10} className="mt-0.5 shrink-0 text-slate-600 group-hover:text-orange-300" />
                <span className="min-w-0">
                  <span className="block truncate text-[11px] font-semibold text-slate-200 group-hover:text-white">{it.title}</span>
                  <span className="block text-[9px] text-slate-500">{it.source}{it.pubDate ? ` · ${it.pubDate}` : ''}</span>
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

const SHORTCUT_ROUTES = [
  ['/dashboard', 'لوحة القيادة'], ['/chat', 'المحادثة'], ['/builder', 'استوديو التطبيقات'], ['/education', 'التعليم'],
  ['/pc', 'التحكم بالكمبيوتر'], ['/models', 'النماذج المحلية'], ['/lab', 'مختبر النماذج'], ['/library', 'المكتبة'], ['/toolkit', 'صندوق الأدوات'], ['/settings', 'الإعدادات'],
]

function CustomQuickButtons() {
  const navigate = useNavigate()
  const [items, setItems] = useState(() => { try { return JSON.parse(localStorage.getItem('aios_dash_shortcuts') || '[]') } catch { return [] } })
  const [label, setLabel] = useState('')
  const [route, setRoute] = useState('/chat')
  const save = (next) => { setItems(next); try { localStorage.setItem('aios_dash_shortcuts', JSON.stringify(next)) } catch { /* quota */ } }
  return (
    <section className="card p-3.5 anim-fade-up" aria-label="أزراري السريعة المخصصة">
      <div className="flex items-center gap-1.5">
        <Icon name="Zap" size={14} className="text-amber-300" />
        <h2 className="text-[12px] font-bold text-slate-100">أزراري السريعة</h2>
        <span className="ms-auto text-[9.5px] text-slate-500">اختصاراتك الخاصة لأقسام تفتحها كثيرًا</span>
      </div>
      {!!items.length && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {items.map((it, i) => (
            <span key={i} className="inline-flex items-center gap-1 rounded-full border border-amber-300/25 bg-amber-400/[0.08] ps-2.5 pe-1 py-1">
              <button type="button" onClick={() => navigate(it.path)} className="text-[10.5px] font-bold text-amber-100">{it.label}</button>
              <button type="button" onClick={() => save(items.filter((_, j) => j !== i))} aria-label={`حذف الاختصار ${it.label}`} className="p-0.5 text-slate-500 hover:text-rose-300"><Icon name="X" size={10} /></button>
            </span>
          ))}
        </div>
      )}
      <div className="mt-2 flex flex-wrap gap-1.5">
        <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="اسم الزر…" aria-label="اسم الاختصار الجديد" className="field min-w-[110px] flex-1 rounded-lg px-2 py-1.5 text-[11px] text-slate-100 outline-none" />
        <select value={route} onChange={(e) => setRoute(e.target.value)} aria-label="قسم الاختصار" className="field rounded-lg px-1.5 py-1.5 text-[11px] text-slate-100 outline-none">
          {SHORTCUT_ROUTES.map(([p, t]) => <option key={p} value={p}>{t}</option>)}
        </select>
        <button type="button" disabled={!label.trim()} onClick={() => { save([...items, { label: label.trim().slice(0, 30), path: route }].slice(0, 12)); setLabel('') }} className="rounded-lg bg-amber-400 px-3 py-1.5 text-[11px] font-extrabold text-[#451a03] disabled:opacity-40">أضف</button>
      </div>
    </section>
  )
}

function CalculatorWidget() {
  const [expr, setExpr] = useState('')
  const [result, setResult] = useState('')
  const compute = () => {
    const e = expr.trim()
    if (!e || !/^[0-9+\-*/.()\s%]+$/.test(e) || e.length > 120) { setResult('تعبير غير صالح — أرقام وعمليات فقط'); return }
    try {
      const v = Function('"use strict";return(' + e.replace(/%/g, '/100') + ')')()
      if (typeof v !== 'number' || !Number.isFinite(v)) { setResult('نتيجة غير عددية'); return }
      setResult(`= ${Math.round(v * 1e10) / 1e10}`)
    } catch { setResult('خطأ في التعبير') }
  }
  return (
    <section className="card p-3.5 anim-fade-up" aria-label="آلة حاسبة سريعة">
      <div className="flex items-center gap-1.5">
        <Icon name="Calculator" size={14} className="text-sky-300" />
        <h2 className="text-[12px] font-bold text-slate-100">آلة حاسبة سريعة</h2>
        <span className="ms-auto text-[9.5px] text-slate-500" dir="ltr">0-9 + - * / ( ) %</span>
      </div>
      <div className="mt-2 flex gap-1.5">
        <input value={expr} onChange={(e) => setExpr(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') compute() }} dir="ltr" inputMode="decimal" placeholder="2 * (45 + 5) / 4" aria-label="تعبير حسابي" className="field min-w-0 flex-1 rounded-lg px-2 py-1.5 text-[12px] text-slate-100 outline-none text-left font-mono" />
        <button type="button" onClick={compute} className="rounded-lg bg-sky-400 px-3 py-1.5 text-[11px] font-extrabold text-[#082f49]">=</button>
        <button type="button" onClick={() => { setExpr(''); setResult('') }} aria-label="مسح الآلة الحاسبة" className="rounded-lg border border-white/10 px-2 py-1.5 text-slate-400 hover:text-slate-100"><Icon name="X" size={11} /></button>
      </div>
      {result && <p className="mt-1.5 text-[12px] font-bold text-sky-100 font-mono" dir="auto" aria-live="polite">{result}</p>}
    </section>
  )
}

function DailyReminderWidget() {
  const { pushToast } = useApp()
  const [cfg, setCfg] = useState(() => { try { return JSON.parse(localStorage.getItem('aios_daily_reminder') || '{"time":"09:00","enabled":false,"text":""}') } catch { return { time: '09:00', enabled: false, text: '' } } })
  const save = (next) => { setCfg(next); try { localStorage.setItem('aios_daily_reminder', JSON.stringify(next)) } catch { /* ignore */ } }
  const toggle = async () => {
    if (!cfg.enabled && 'Notification' in window && Notification.permission === 'default') {
      const perm = await Notification.requestPermission()
      if (perm !== 'granted') { pushToast('لم يُمنح إذن الإشعارات — سيظهر التذكير داخل التطبيق فقط', 'warn') }
    }
    save({ ...cfg, enabled: !cfg.enabled })
    pushToast(!cfg.enabled ? `فُعّل التذكير اليومي عند ${cfg.time}` : 'أُوقف التذكير اليومي', 'ok')
  }
  return (
    <section className="card p-3.5 anim-fade-up" aria-label="تذكير يومي">
      <div className="flex items-center gap-1.5">
        <Icon name="Bell" size={14} className="text-violet-300" />
        <h2 className="text-[12px] font-bold text-slate-100">تذكير يومي</h2>
        <span className="ms-auto text-[9.5px] text-slate-500">إشعار متصفح أو تنبيه داخل التطبيق في الوقت المحدد</span>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <input type="time" value={cfg.time} onChange={(e) => save({ ...cfg, time: e.target.value })} aria-label="وقت التذكير اليومي" className="field rounded-lg px-2 py-1.5 text-[12px] text-slate-100 outline-none" dir="ltr" />
        <input value={cfg.text || ''} onChange={(e) => save({ ...cfg, text: e.target.value })} placeholder="نص التذكير (اختياري)…" aria-label="نص التذكير اليومي" className="field min-w-[140px] flex-1 rounded-lg px-2 py-1.5 text-[11px] text-slate-100 outline-none" />
        <button type="button" onClick={toggle} aria-pressed={cfg.enabled} className={`rounded-lg px-3 py-1.5 text-[11px] font-extrabold ${cfg.enabled ? 'bg-violet-400 text-[#2e1065]' : 'border border-white/12 text-slate-200'}`}>
          {cfg.enabled ? 'مفعّل — اضغط للإيقاف' : 'تفعيل'}
        </button>
      </div>
    </section>
  )
}

export default function Dashboard() {
  const {
    user, settings, setSettings, conversations, loadingConversations, ollama, services, checkServices,
    localReady, lessons, createConversation, setActiveId, pushToast,
  } = useApp()
  const navigate = useNavigate()
  const [checkingServices, setCheckingServices] = useState(false)
  const [serviceCheckError, setServiceCheckError] = useState('')
  const { data: projects, loading: projectsLoading, error: projectsError, refetch: refetchProjects } = useLive('projects', { order: '-createdAt', limit: 60 })
  const { data: commands, loading: commandsLoading, error: commandsError, refetch: refetchCommands } = useLive('pcCommands', { order: '-createdAt', limit: 60 })

  const stats = useMemo(() => {
    const messages = conversations.reduce((s, c) => s + (c.messages?.length || 0), 0)
    const times = []
    for (const c of conversations) {
      for (const m of c.messages || []) {
        if (m.role === 'assistant' && Number(m.ms) > 0) times.push(Number(m.ms))
      }
    }
    const avg = times.length ? times.reduce((a, b) => a + b, 0) / times.length : null
    return {
      messages,
      avgMs: avg,
      replyCount: times.length,
      modelsSize: ollama.models.reduce((s, m) => s + (m.size || 0), 0),
    }
  }, [conversations, ollama.models])

  const activity7 = useMemo(() => {
    const labels = []
    const counts = []
    const map = new Map()
    for (const c of conversations) {
      const d = new Date(c.touchedAt || 0)
      if (Number.isNaN(d.getTime())) continue
      const k = dayKey(d)
      map.set(k, (map.get(k) || 0) + 1)
    }
    for (let i = 6; i >= 0; i--) {
      const d = new Date()
      d.setDate(d.getDate() - i)
      labels.push(d.toLocaleDateString('ar-EG-u-nu-latn', { weekday: 'short' }))
      counts.push(map.get(dayKey(d)) || 0)
    }
    return { labels, counts }
  }, [conversations])

  const readiness = useMemo(() => {
    const factors = []
    let score = 0
    const add = (ok, weight, label, to, destinationLabel) => { factors.push({ ok, label, weight, to, destinationLabel }); if (ok) score += weight }

    add(localReady, 26, 'نماذج محلية جاهزة عبر Ollama', '/status', 'التشخيص')
    add(settings.provider === 'cloud' || settings.provider === 'cloudkey', 12, 'محرّك سحابي مضبوط كبديل', '/chat', 'المحادثة')
    add(!!settings.webSearch, 10, 'بحث الويب الحقيقي مفعّل', '/chat', 'المحادثة')
    if (services.checked) add(services.pc === true, 14, 'جسر التحكم بالكمبيوتر متصل', '/pc', 'مركز الكمبيوتر')
    add(conversations.length > 0, 10, 'محادثات محفوظة', '/chat', 'المحادثة')
    add(lessons.length > 0, 8, 'دروس مستفادة محفوظة', '/library', 'المكتبة')
    add(!!String(settings.userName || '').trim(), 6, 'اسم المستخدم معرّف', '/chat', 'المحادثة')
    if (!projectsLoading && !projectsError) add((projects?.length || 0) > 0, 8, 'مشروع مبني في الاستوديو', '/builder', 'استوديو التطبيقات')
    add(!!settings.preset && settings.preset !== 'balanced', 6, 'ضبط توليد مخصّص', '/chat', 'المحادثة')

    return { score: Math.min(100, score), factors }
  }, [localReady, settings.provider, settings.webSearch, settings.userName, settings.preset, services.pc, services.checked, conversations.length, lessons.length, projects, projectsLoading, projectsError])

  const feed = useMemo(() => {
    const rows = []
    for (const c of conversations.slice(0, 12)) {
      rows.push({ icon: 'MessageSquare', text: c.title || 'محادثة', sub: `${(c.messages || []).length} رسالة`, at: c.touchedAt, to: '/chat', id: c.id, kind: 'conv' })
    }
    for (const p of (projects || []).slice(0, 6)) {
      rows.push({ icon: 'LayoutTemplate', text: p.direction ? String(p.direction).slice(0, 70) : 'تطبيق في الاستوديو', sub: 'استوديو التطبيقات', at: p.createdAt || p.updatedAt, to: '/builder' })
    }
    for (const c of (commands || []).slice(0, 6)) {
      rows.push({ icon: 'Terminal', text: summarizeCommand(c.command) || 'أمر على الكمبيوتر', sub: 'تحكم بالكمبيوتر', at: c.createdAt, to: '/pc' })
    }
    for (const l of lessons.slice(0, 4)) {
      rows.push({ icon: 'GraduationCap', text: l.lesson, sub: 'درس مستفاد', at: l.createdAt, to: '/library' })
    }
    return rows
      .filter((r) => r.at)
      .sort((a, b) => String(b.at).localeCompare(String(a.at)))
      .slice(0, 8)
  }, [conversations, projects, commands, lessons])

  const recommendations = useMemo(() => {
    const out = []
    if (!localReady) {
      out.push({
        icon: 'Cpu', tone: 'amber', title: 'تحقق من النماذج المحلية',
        desc: 'لا تظهر نماذج محلية جاهزة؛ افتح التشخيص للتحقق من اتصال Ollama وتوفر النماذج، أو أكمل على المحرّك السحابي.',
        cta: 'فتح التشخيص', run: () => navigate('/status'),
      })
    } else if (settings.provider !== 'local') {
      out.push({
        icon: 'Zap', tone: 'emerald', title: `${ollama.models.length} نموذج محلي جاهز ومهمل`,
        desc: 'أنت على المحرّك السحابي بينما لديك نماذج مجانية مثبّتة على جهازك.',
        cta: 'التبديل للمحلي', run: () => { setSettings({ provider: 'local' }); pushToast('تم التبديل إلى النماذج المحلية', 'ok') },
      })
    }
    if (services.checked && !services.pc) {
      out.push({
        icon: 'Monitor', tone: 'indigo', title: 'جسر الكمبيوتر غير مشغّل',
        desc: 'بدون الجسر لا يمكن تنفيذ أوامر على جهازك — شغّله مرة واحدة من مركز التحكم.',
        cta: 'مركز الكمبيوتر', run: () => navigate('/pc'),
      })
    }
    if (!lessons.length) {
      out.push({
        icon: 'GraduationCap', tone: 'violet', title: 'المساعد لم يتعلّم منك بعد',
        desc: 'أضف أول درس (أو اضغط «لم يعجبني» تحت أي رد) ليُحقن في كل محادثة قادمة.',
        cta: 'المكتبة', run: () => navigate('/library'),
      })
    }
    if (!String(settings.userName || '').trim()) {
      out.push({
        icon: 'UserCheck', tone: 'sky', title: 'عرّف المساعد باسمك',
        desc: 'اسم واحد فقط يجعل الردود تخاطبك مباشرة بدل الصيغ العامة.',
        cta: 'من الإعدادات', run: () => navigate('/chat'),
      })
    }
    return out.slice(0, 3)
  }, [localReady, settings.provider, settings.userName, services.pc, services.checked, lessons.length, ollama.models.length, navigate, setSettings, pushToast])

  const quick = [
    { icon: 'Plus', label: 'محادثة جديدة', run: () => { createConversation(); navigate('/chat') } },
    { icon: 'LayoutTemplate', label: 'ابنِ تطبيقاً', run: () => navigate('/builder') },
    { icon: 'Image', label: 'ولّد صورة', run: () => { window.dispatchEvent(new CustomEvent('aios:prompt', { detail: { text: 'ولّد صورة: ', capabilityId: 'image-gen' } })); navigate('/chat') } },
    { icon: 'Search', label: 'بحث ويب', run: () => { window.dispatchEvent(new CustomEvent('aios:prompt', { detail: { text: 'ابحث لي عن: ', capabilityId: 'web-search' } })); navigate('/chat') } },
    { icon: 'Bookmark', label: 'مكتبة الأوامر', run: () => navigate('/library') },
    { icon: 'FlaskConical', label: 'اختبر نموذجاً', run: () => navigate('/lab') },
  ]

  const hour = new Date().getHours()
  const greet = hour < 5 ? 'ليلة هادئة' : hour < 12 ? 'صباح الخير' : hour < 17 ? 'طاب نهارك' : 'مساء الخير'
  const displayName = String(settings.userName || '').trim() || (user?.displayName || user?.email || '').split('@')[0] || ''
  const handleServiceCheck = async () => {
    if (checkingServices) return
    setCheckingServices(true)
    setServiceCheckError('')
    try {
      await checkServices()
      pushToast('اكتمل فحص الخدمات؛ راجع حالة كل خدمة أدناه.', 'ok')
    } catch {
      setServiceCheckError('تعذّر إكمال فحص الخدمات. أعد المحاولة.')
      pushToast('تعذّر إكمال فحص الخدمات', 'info')
    } finally {
      setCheckingServices(false)
    }
  }

  const toneMap = {
    amber: 'text-amber-300 bg-amber-400/10 border-amber-400/25',
    emerald: 'text-emerald-300 bg-emerald-400/10 border-emerald-400/25',
    indigo: 'text-indigo-300 bg-indigo-400/10 border-indigo-400/25',
    violet: 'text-violet-300 bg-violet-400/10 border-violet-400/25',
    sky: 'text-sky-300 bg-sky-400/10 border-sky-400/25',
  }

  return (
    <div className="h-full overflow-y-auto scroll-thin">
      <div className="max-w-6xl mx-auto px-3 md:px-6 py-4 pb-[calc(env(safe-area-inset-bottom,0px)+34px)]">
        {/* الترحيب + الجاهزية */}
        <section className="relative overflow-hidden rounded-3xl border border-white/[0.08] mb-3 anim-fade-up">
          <div className="absolute inset-0 bg-gradient-to-bl from-indigo-500/[0.16] via-transparent to-sky-500/[0.08]" />
          <div className="relative p-4 md:p-5 flex items-center gap-4">
            <div className="min-w-0 flex-1">
              <p className="text-[10px] tracking-widest text-indigo-300/80 font-bold uppercase ltr">AI Operating System</p>
              <h1 className="text-lg md:text-2xl font-extrabold text-white leading-tight mt-1">
                {greet}{displayName ? `، ${displayName}` : ''}
              </h1>
              <p className="text-[11.5px] text-slate-300/90 mt-1.5 leading-relaxed max-w-lg">
                {localReady
                  ? `${ollama.models.length} نموذج محلي متصل · ${settings.webSearch ? 'بحث ويب فعّال' : 'بحث الويب متوقف'} · كل شيء تحت السيطرة.`
                  : 'المنصة تعمل سحابياً الآن — وصّل Ollama لتشغيل النماذج المحلية مجاناً على جهازك.'}
              </p>
              <div className="flex flex-wrap gap-1.5 mt-2.5">
                {[
                  { icon: settings.provider === 'local' ? 'Cpu' : 'Cloud', text: settings.provider === 'local' ? (settings.localModel || 'محلي') : 'سحابي', ok: settings.provider === 'local' ? localReady : true },
                  { icon: 'Search', text: settings.webSearch ? 'بحث ويب' : 'بلا بحث', ok: !!settings.webSearch },
                  { icon: 'Plug', text: services.checked ? (services.pc ? 'الجسر متصل' : 'الجسر غير متصل') : 'الجسر: بانتظار الفحص', ok: services.checked && !!services.pc },
                  { icon: 'GraduationCap', text: `${lessons.length} درس`, ok: lessons.length > 0 },
                ].map((s) => (
                  <span key={s.text} className={`flex items-center gap-1 text-[10px] px-2 py-1 rounded-lg border ${s.ok ? 'border-emerald-400/25 bg-emerald-400/[0.08] text-emerald-300' : 'border-white/10 bg-white/[0.03] text-slate-400'}`}>
                    <Icon name={s.icon} size={10} /> {s.text}
                  </span>
                ))}
              </div>
            </div>
            <div className="flex flex-col items-center gap-1">
              <ReadinessRing value={readiness.score} label="جاهزية" />
              {(projectsLoading || projectsError || !services.checked) && <span className="max-w-[110px] text-center text-[8px] text-slate-500" role="status">{projectsLoading ? 'المؤشر جزئي أثناء تحميل المشاريع' : projectsError ? 'المؤشر لا يشمل المشاريع لتعذر تحميلها' : 'المؤشر جزئي حتى اكتمال فحص الخدمات'}</span>}
            </div>
          </div>
        </section>

        <MorningBriefing />

        <div className="grid gap-2 mb-3 lg:grid-cols-2">
          <RssReader />
          <CustomQuickButtons />
          <CalculatorWidget />
          <DailyReminderWidget />
        </div>

        <section className="card p-3.5 mb-3 anim-fade-up flex flex-wrap items-center gap-2" aria-label="صندوق أدوات المنصة">
          <span className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-400/20 flex items-center justify-center shrink-0"><Icon name="Wrench" size={16} className="text-emerald-200" /></span>
          <div className="min-w-0 flex-1">
            <h2 className="text-[12px] font-bold text-slate-100">صندوق أدوات المنصة — 35 أداة محلية</h2>
            <p className="text-[10px] text-slate-500 leading-relaxed mt-0.5">نصوص وJSON وCSV وRegex وكلمات مرور وبصمات SHA وألوان وتباين ووحدات وحاسبات مالية وتواريخ ولوحة ألوان صور — تعمل في متصفحك دون خادم.</p>
          </div>
          <button type="button" onClick={() => navigate('/toolkit')} className="rounded-xl bg-emerald-400 px-3 py-2 text-[11px] font-extrabold text-[#052e22] hover:bg-emerald-300">افتح الصندوق</button>
        </section>

        {/* الإجراءات السريعة */}
        <div className="grid grid-cols-3 md:grid-cols-6 gap-2 mb-3">
          {quick.map((q, i) => (
            <button
              key={q.label}
              onClick={q.run}
              className="admin-tile anim-fade-up p-2.5 flex flex-col items-center gap-1.5 text-center"
              style={{ animationDelay: `${40 + i * 35}ms` }}
            >
              <span className="w-8 h-8 rounded-xl bg-indigo-500/15 border border-indigo-400/20 flex items-center justify-center text-indigo-300">
                <Icon name={q.icon} size={14} />
              </span>
              <span className="text-[10px] font-semibold text-slate-300 leading-tight">{q.label}</span>
            </button>
          ))}
        </div>

        {/* الأرقام */}
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2 mb-3">
          {[
            { label: 'محادثات محمّلة', value: loadingConversations ? '—' : conversations.length, detail: loadingConversations ? 'جارٍ التحميل' : 'من آخر 40 محادثة كحد أقصى', icon: 'MessageSquare', tone: 'text-indigo-300' },
            { label: 'الرسائل', value: loadingConversations ? '—' : stats.messages, detail: loadingConversations ? 'جارٍ التحميل' : 'ضمن المحادثات المحمّلة', icon: 'Files', tone: 'text-sky-300' },
            { label: 'نماذج مثبّتة', value: ollama.models.length, detail: 'النماذج التي أبلغ عنها Ollama', icon: 'Cpu', tone: 'text-emerald-300' },
            { label: 'حجم النماذج', value: formatBytes(stats.modelsSize), detail: 'إجمالي الأحجام المعلنة', icon: 'HardDrive', tone: 'text-amber-300' },
            { label: 'مشاريع محمّلة', value: projectsLoading ? '—' : projectsError ? '—' : (projects || []).length, detail: projectsLoading ? 'جارٍ التحميل' : projectsError ? 'تعذّر التحميل' : 'من أحدث 60 مشروعاً كحد أقصى', retry: projectsError ? refetchProjects : null, icon: 'LayoutTemplate', tone: 'text-violet-300' },
            { label: 'متوسط زمن الرد', value: loadingConversations ? '—' : stats.avgMs == null ? '—' : `${(stats.avgMs / 1000).toFixed(1)}ث`, detail: loadingConversations ? 'جارٍ التحميل' : stats.replyCount ? `${stats.replyCount} رداً مقاساً · آخر 40 محادثة` : 'لا توجد قياسات بعد', icon: 'Clock', tone: 'text-rose-300' },
          ].map((k) => (
            <div key={k.label} className="stat-tile px-2.5 py-2">
              <div className="flex items-center gap-1.5 mb-1">
                <Icon name={k.icon} size={11} className={k.tone} />
                <span className="text-[9.5px] text-slate-500">{k.label}</span>
              </div>
              <p className="text-[15px] font-extrabold text-slate-100 leading-none">{k.value}</p>
              {k.retry ? (
                <button onClick={k.retry} className="mt-1 text-[9px] text-rose-300 underline underline-offset-2" aria-label="إعادة محاولة تحميل المشاريع">{k.detail} · إعادة المحاولة</button>
              ) : <p className="text-[9px] text-slate-500 mt-1 leading-relaxed">{k.detail}</p>}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
          {/* العمود الأيمن: النشاط + التوصيات */}
          <div className="lg:col-span-2 space-y-3">
            <section className="card p-3.5">
              <div className="flex items-center gap-2 mb-2">
                <Icon name="BarChart3" size={13} className="text-indigo-300" />
                <h2 className="text-[12px] font-bold text-slate-100">نشاط المحادثات — ٧ أيام</h2>
                <span className="chip ms-auto">{activity7.counts.reduce((a, b) => a + b, 0)} محادثة</span>
              </div>
              {loadingConversations ? (
                <p className="text-center py-6 text-[11px] text-slate-400" role="status" aria-live="polite">جارٍ تحميل بيانات النشاط…</p>
              ) : activity7.counts.some((n) => n > 0) ? (
                <div className="rounded-xl overflow-hidden bg-white p-2">
                  <div role="img" aria-label="مخطط أعمدة يوضح عدد المحادثات لكل يوم خلال الأيام السبعة الماضية">
                    <Chart
                      spec={{
                        kind: 'bar',
                        series: [{ name: 'محادثات', data: activity7.counts }],
                        labels: activity7.labels,
                      }}
                    />
                  </div>
                  <table className="sr-only">
                    <caption>عدد المحادثات حسب اليوم، محسوباً من آخر 40 محادثة محمّلة كحد أقصى</caption>
                    <thead><tr><th scope="col">اليوم</th><th scope="col">عدد المحادثات</th></tr></thead>
                    <tbody>{activity7.labels.map((day, i) => <tr key={day}><th scope="row">{day}</th><td>{activity7.counts[i]}</td></tr>)}</tbody>
                  </table>
                  <p className="text-center text-[9px] text-slate-500 mt-1">الأعداد من آخر 40 محادثة محمّلة كحد أقصى.</p>
                </div>
              ) : (
                <div className="text-center py-6">
                  <Icon name="Radar" size={20} className="mx-auto text-slate-600 mb-1.5" />
                  <p className="text-[11px] text-slate-400">لا نشاط بعد — أول محادثة ستظهر هنا فوراً.</p>
                  <button onClick={() => { createConversation(); navigate('/chat') }} className="mt-2 btn-primary text-white text-[11px] font-semibold px-3 py-1.5 rounded-lg">
                    ابدأ محادثة
                  </button>
                </div>
              )}
            </section>

            <section className="card p-3.5">
              <div className="flex items-center gap-2 mb-2">
                <Icon name="Wand2" size={13} className="text-amber-300" />
                <h2 className="text-[12px] font-bold text-slate-100">توصيات لتحسين تجربتك</h2>
              </div>
              {recommendations.length === 0 ? (
                <p className="text-[11px] text-emerald-300/90 flex items-center gap-1.5">
                  <Icon name="CheckCircle2" size={12} /> كل شيء مضبوط — لا توصيات حالياً.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {recommendations.map((r) => (
                    <div key={r.title} className="flex items-start gap-2 p-2 rounded-xl border border-white/[0.06] bg-white/[0.02]">
                      <span className={`w-7 h-7 rounded-lg border flex items-center justify-center shrink-0 ${toneMap[r.tone] || toneMap.indigo}`}>
                        <Icon name={r.icon} size={13} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-[11.5px] font-bold text-slate-100">{r.title}</p>
                        <p className="text-[10px] text-slate-400 leading-relaxed mt-0.5">{r.desc}</p>
                      </div>
                      <button onClick={r.run} className="shrink-0 text-[10px] font-semibold text-indigo-300 hover:text-indigo-200 px-2 py-1 rounded-lg hover:bg-indigo-500/10">
                        {r.cta}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="card p-3.5">
              <div className="flex items-center gap-2 mb-2">
                <Icon name="History" size={13} className="text-sky-300" />
                <h2 className="text-[12px] font-bold text-slate-100">آخر ما جرى</h2>
              </div>
              {(projectsLoading || commandsLoading) && <p className="text-[10px] text-slate-400 pb-2" role="status" aria-live="polite">جارٍ تحميل بعض سجلات النشاط…</p>}
              {projectsError && <div className="text-[10px] text-rose-300 pb-2" role="alert">تعذّر تحميل المشاريع. <button onClick={refetchProjects} className="underline underline-offset-2">أعد المحاولة</button></div>}
              {commandsError && <div className="text-[10px] text-rose-300 pb-2" role="alert">تعذّر تحميل الأوامر. <button onClick={refetchCommands} className="underline underline-offset-2">أعد المحاولة</button></div>}
              {feed.length === 0 ? (
                <p className="text-[11px] text-slate-500 py-2">{projectsLoading || commandsLoading ? 'بانتظار اكتمال تحميل سجلات النشاط.' : projectsError || commandsError ? 'بعض مصادر النشاط غير متاحة حالياً؛ استخدم إعادة المحاولة أعلاه.' : 'لا نشاط مسجّل بعد.'}</p>
              ) : (
                <div className="space-y-0.5">
                  {feed.map((f, i) => (
                    <button
                      key={`${f.kind || f.icon}-${i}`}
                      onClick={() => {
                        if (f.kind === 'conv' && f.id) setActiveId(f.id)
                        navigate(f.to)
                      }}
                      className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-white/[0.04] text-right transition-colors"
                    >
                      <Icon name={f.icon} size={11} className="text-slate-500 shrink-0" />
                      <span className="text-[11px] text-slate-200 truncate flex-1">{f.text}</span>
                      <span className="text-[9px] text-slate-600 shrink-0">{f.sub}</span>
                      <span className="text-[9px] text-slate-600 shrink-0 w-[62px] text-left">{relTime(f.at)}</span>
                    </button>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* العمود الأيسر: الخدمات + تفصيل الجاهزية + متابعة */}
          <div className="space-y-3">
            <section className="card p-3.5">
              <div className="flex items-center gap-2 mb-2">
                <Icon name="Activity" size={13} className="text-emerald-300" />
                <h2 className="text-[12px] font-bold text-slate-100">حالة الخدمات</h2>
                <button
                  onClick={handleServiceCheck}
                  disabled={checkingServices}
                  aria-label={checkingServices ? 'جارٍ فحص الخدمات' : 'إعادة فحص الخدمات'}
                  title={checkingServices ? 'جارٍ فحص الخدمات' : 'إعادة فحص الخدمات'}
                  className="ms-auto text-slate-500 hover:text-slate-200 disabled:opacity-50 disabled:cursor-wait p-1"
                >
                  <Icon name="RefreshCw" size={11} className={checkingServices ? 'animate-spin' : ''} />
                </button>
              </div>
              <p className="text-[9px] text-slate-500 mb-1" role="status" aria-live="polite">
                {checkingServices ? 'جارٍ فحص الخدمات…' : serviceCheckError || (services.checked ? 'اكتمل الفحص؛ الحالات أدناه هي النتيجة الحالية.' : 'بانتظار نتيجة فحص الخدمات.')}
              </p>
              <div className="space-y-1">
                {[
                  { label: 'Ollama — توفر نماذج محلية', on: services.ollama, offlineLabel: 'غير متصل أو بلا نماذج', onlineLabel: 'نماذج متاحة', to: '/models' },
                  { label: 'ComfyUI — توليد الصور محلياً', on: services.comfy, offlineLabel: 'غير متصل', onlineLabel: 'متصل', to: '/models' },
                  { label: 'جسر التحكم بالكمبيوتر', on: services.pc, offlineLabel: 'غير متصل', onlineLabel: 'متصل', to: '/pc' },
                ].map((s) => (
                  <button key={s.label} onClick={() => navigate(s.to)} aria-label={`${s.label}: ${services.checked ? (s.on ? s.onlineLabel : s.offlineLabel) : 'بانتظار الفحص'}. فتح الصفحة المرتبطة`} className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-white/[0.04] text-right">
                    <span aria-hidden="true" className={`w-1.5 h-1.5 rounded-full shrink-0 ${services.checked && s.on ? 'bg-emerald-400 dot-live' : 'bg-slate-600'}`} />
                    <span className="text-[10.5px] text-slate-300 flex-1">{s.label}</span>
                    <span className={`text-[9px] shrink-0 ${!services.checked ? 'text-slate-500' : s.on ? 'text-emerald-300' : 'text-rose-300'}`}>{!services.checked ? 'بانتظار الفحص' : s.on ? s.onlineLabel : s.offlineLabel}</span>
                    <Icon name="ChevronLeft" size={11} className="text-slate-600" />
                  </button>
                ))}
              </div>
              {serviceCheckError && <p className="text-[10px] text-rose-300 mt-1" role="alert">{serviceCheckError}</p>}
              <button onClick={() => navigate('/status')} className="w-full mt-2 text-[10.5px] font-semibold text-indigo-300 hover:text-indigo-200 py-1.5 rounded-lg border border-indigo-400/25 bg-indigo-500/10 hover:bg-indigo-500/20 transition-colors">
                مركز الاتصال والتشخيص
              </button>
            </section>

            <section className="card p-3.5">
              <h2 className="text-[12px] font-bold text-slate-100 mb-2 flex items-center gap-1.5">
                <Icon name="Gauge" size={13} className="text-indigo-300" /> ما يرفع جاهزيتك
              </h2>
              <div className="space-y-1">
                {readiness.factors.map((f) => (
                  <div key={f.label} className="flex items-center gap-2">
                    <Icon name={f.ok ? 'Check' : 'Circle'} size={10} className={`shrink-0 ${f.ok ? 'text-emerald-400' : 'text-slate-600'}`} />
                    <span className={`text-[10px] flex-1 leading-relaxed ${f.ok ? 'text-slate-300' : 'text-slate-500'}`}>{f.label}</span>
                    {f.ok ? <span className="text-[9px] text-slate-600">+{f.weight}</span> : (
                      <button onClick={() => navigate(f.to)} aria-label={`افتح ${f.destinationLabel} لمعالجة: ${f.label}؛ قيمتها ${f.weight} نقاط`} className="text-[9px] text-indigo-300 hover:text-indigo-200 underline underline-offset-2">فتح {f.destinationLabel} · +{f.weight}</button>
                    )}
                  </div>
                ))}
              </div>
            </section>

            <section className="card p-3.5">
              <h2 className="text-[12px] font-bold text-slate-100 mb-2 flex items-center gap-1.5">
                <Icon name="ArrowLeft" size={13} className="text-sky-300" /> تابع من حيث توقفت
              </h2>
              <div className="space-y-0.5">
                {conversations.slice(0, 4).map((c) => (
                  <button
                    key={c.id}
                    onClick={() => { setActiveId(c.id); navigate('/chat') }}
                    className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-white/[0.04] text-right"
                  >
                    <Icon name="MessageSquare" size={11} className="text-slate-500 shrink-0" />
                    <span className="text-[10.5px] text-slate-300 truncate flex-1">{c.title || 'محادثة'}</span>
                    {c.pinned && <Icon name="Pin" size={9} className="text-amber-300 shrink-0" />}
                    <span className="text-[9px] text-slate-600 shrink-0">{relTime(c.touchedAt)}</span>
                  </button>
                ))}
                {loadingConversations && <p className="text-[10.5px] text-slate-400" role="status" aria-live="polite">جارٍ تحميل المحادثات…</p>}
                {!loadingConversations && conversations.length === 0 && <p className="text-[10.5px] text-slate-500">لا محادثات بعد.</p>}
              </div>
            </section>
          </div>
        </div>

        {/* أدوات إضافية في الأسفل حتى لا تؤخر المحتوى الأساسي */}
        <DashboardBoosters />
      </div>
    </div>
  )
}
