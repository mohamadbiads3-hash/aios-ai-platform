import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Icon from '../components/Icon'
import QuickConnect from '../components/QuickConnect'
import { ModelsBoosters } from '../components/boosters/PcModelsBoost'
import { useApp } from '../hooks/useAppState'
import {
  ollamaPull, ollamaDelete, ollamaPs, ollamaUnload, ollamaVersion,
  formatBytes, formatSpeed, formatEta, getEndpoints,
  diagnose, relayState, pcExec, pcInfo, freeLocalModelMemory, ollamaChat,
} from '../engine'
import {
  assessModel, recommendModel, detectDeviceProfile, loadCachedDeviceProfile,
  browserDeviceInfo, getMemoryMode, setMemoryMode, MEMORY_MODES, FIT_TIERS, deviceKnown,
} from '../lib/deviceProfile'

const CATALOG = [
  { name: 'qwen2.5:0.5b', title: 'Qwen 2.5 نصف مليار', gb: 0.4, tag: 'خفيف', ram: '٢ ج.ب', desc: 'نموذج محادثة بالغ الخفة للأجهزة محدودة الموارد.' },
  { name: 'llama3.2:1b', title: 'Llama 3.2 صغير', gb: 1.3, tag: 'خفيف', ram: '٤ ج.ب', desc: 'نموذج ميتا الخفيف — توازن جيد بين السرعة والفهم.' },
  { name: 'gemma3:1b', title: 'Gemma 3 صغير', gb: 0.8, tag: 'خفيف', ram: '٣ ج.ب', desc: 'نموذج جوجل الاقتصادي للمهام اليومية.' },
  { name: 'tinyllama', title: 'TinyLlama', gb: 0.6, tag: 'خفيف', ram: '٣ ج.ب', desc: 'استجابة خفيفة للأجهزة ذات الذاكرة المحدودة.' },
  { name: 'qwen2.5-coder:7b', title: 'Qwen 2.5 Coder', gb: 4.7, tag: 'برمجة', ram: '8 ج.ب', desc: 'أقوى نموذج برمجة بحجم صغير — سريع على الأجهزة المتوسطة.' },
  { name: 'qwen2.5-coder:1.5b', title: 'Qwen 2.5 Coder Tiny', gb: 1.0, tag: 'برمجة', ram: '4 ج.ب', desc: 'أخفّ نموذج للبرمجة — يعمل على الأجهزة الضعيفة.' },
  { name: 'qwen3:8b', title: 'Qwen 3', gb: 5.2, tag: 'عام', ram: '10 ج.ب', desc: 'نموذج عربي/إنجليزي متوازن مع تفكير منطقي جيد.' },
  { name: 'qwen3-coder:30b', title: 'Qwen 3 Coder', gb: 19, tag: 'برمجة', ram: '24 ج.ب', desc: 'للمشاريع الكبيرة وإعادة الهيكلة — يحتاج ذاكرة وفيرة.' },
  { name: 'gemma3:27b', title: 'Gemma 3', gb: 17, tag: 'عام', ram: '22 ج.ب', desc: 'نموذج جوجل المفتوح بفهم قوي للسياق الطويل.' },
  { name: 'gemma3:4b', title: 'Gemma 3 صغير', gb: 3.3, tag: 'عام', ram: '6 ج.ب', desc: 'اقتصادي وسريع، مناسب للحاسوب المحمول.' },
  { name: 'llama3.3:70b', title: 'Llama 3.3', gb: 43, tag: 'متقدم', ram: '64 ج.ب', desc: 'أعلى جودة محلية — يتطلب جهازاً قوياً أو كرت شاشة كبير.' },
  { name: 'llama3.2:3b', title: 'Llama 3.2', gb: 2.0, tag: 'عام', ram: '6 ج.ب', desc: 'خفيف جداً — أفضل بداية لجهاز بذاكرة ٨ ج.ب.' },
  { name: 'deepseek-r1:8b', title: 'DeepSeek R1', gb: 4.9, tag: 'تفكير', ram: '10 ج.ب', desc: 'يشرح خطوات استنتاجه — ممتاز للرياضيات والتحليل.' },
  { name: 'deepseek-r1:1.5b', title: 'DeepSeek R1 صغير', gb: 1.1, tag: 'تفكير', ram: '4 ج.ب', desc: 'نسخة خفيفة تعرض التفكير أيضاً — بداية ممتازة.' },
  { name: 'llava:7b', title: 'LLaVA', gb: 4.7, tag: 'صور', ram: '10 ج.ب', desc: 'يقرأ الصور المرفقة ويصفها — رؤية حاسوبية محلياً.' },
  { name: 'phi4:14b', title: 'Phi-4', gb: 9.1, tag: 'عام', ram: '16 ج.ب', desc: 'نموذج مايكروسوفت المكثّف — دقيق واقتصادي.' },
  { name: 'nomic-embed-text', title: 'Nomic Embed', gb: 0.3, tag: 'تضمين', ram: '2 ج.ب', desc: 'نموذج تضمين للبحث الدلالي داخل التطبيقات.' },
]

const TAGS = ['الكل', 'خفيف', 'برمجة', 'عام', 'تفكير', 'صور', 'متقدم', 'تضمين']
const MAX_CONCURRENT_PULLS = 2

function Card({ children, className = '', ...rest }) {
  return <section className={`rounded-2xl glass p-3.5 ${className}`} {...rest}>{children}</section>
}

export default function ModelHub() {
  const {
    ollama, refreshOllama, settings, setSettings, pushToast, services,
  } = useApp()
  const navigate = useNavigate()
  const [refreshing, setRefreshing] = useState(false)
  const [version, setVersion] = useState('')
  const [loaded, setLoaded] = useState([])
  const [query, setQuery] = useState('')
  const [catalogQuery, setCatalogQuery] = useState('')
  const [sort, setSort] = useState('name')
  const [tag, setTag] = useState('الكل')
  const [pulls, setPulls] = useState({})
  const [confirmDelete, setConfirmDelete] = useState(null)
  const [customName, setCustomName] = useState('')
  const [diag, setDiag] = useState(null)
  const [diagBusy, setDiagBusy] = useState(false)
  const [device, setDevice] = useState(() => loadCachedDeviceProfile() || browserDeviceInfo())
  const [deviceBusy, setDeviceBusy] = useState(false)
  const [latencyText, setLatencyText] = useState('')
  const [latencyBusy, setLatencyBusy] = useState(false)
  const lastUsedMap = (() => { try { return JSON.parse(localStorage.getItem('aios_model_last_used') || '{}') } catch { return {} } })()
  const [memMode, setMemModeState] = useState(() => getMemoryMode())
  const controllers = useRef({})
  const stats = useRef({})
  const ollamaConnected = ollama.status === 'online'

  const refresh = useCallback(async (silent) => {
    setRefreshing(true)
    const models = await refreshOllama(silent)
    const [ps, v] = await Promise.all([ollamaPs().catch(() => []), ollamaVersion()])
    setLoaded(ps)
    setVersion(v)
    setRefreshing(false)
    return models
  }, [refreshOllama])

  useEffect(() => { refresh() }, [refresh])

  const installedMap = useMemo(() => {
    const m = new Map()
    for (const x of ollama.models) m.set(x.name, x)
    return m
  }, [ollama.models])

  const totalSize = useMemo(() => ollama.models.reduce((s, m) => s + (m.size || 0), 0), [ollama.models])

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    let list = ollama.models.filter((m) => !q || m.name.toLowerCase().includes(q))
    if (sort === 'size') list = [...list].sort((a, b) => b.size - a.size)
    else if (sort === 'recent') list = [...list].sort((a, b) => String(b.modified || '').localeCompare(String(a.modified || '')))
    else list = [...list].sort((a, b) => a.name.localeCompare(b.name))
    return list
  }, [ollama.models, query, sort])

  const catalog = useMemo(() => {
    const q = catalogQuery.trim().toLowerCase()
    return CATALOG.filter((c) => (tag === 'الكل' || c.tag === tag)
      && (!q || `${c.name} ${c.title} ${c.desc} ${c.tag}`.toLowerCase().includes(q)))
  }, [tag, catalogQuery])

  const isInstalled = (name) => {
    if (installedMap.has(name)) return true
    const base = name.split(':')[0]
    return [...installedMap.keys()].some((k) => k.split(':')[0] === base && k === name)
  }

  const startPull = async (name, meta = {}) => {
    const clean = String(name || '').trim()
    if (!clean) { pushToast('اكتب اسم النموذج أولاً', 'warn'); return }
    if (!meta.skipFitConfirm) {
      try {
        const a = assessModel({ name: clean }, device, { numCtx: settings.numCtx, mode: memMode })
        if (a.tier === 'risk' && !window.confirm(`تحذير ملاءمة الجهاز\n\n${a.reason}\n\nهل تريد تنزيل ‎${clean}‎ رغم ذلك؟`)) return
      } catch { /* التقدير اختياري */ }
    }
    if (pulls[clean]?.active) return
    if (Object.keys(controllers.current).length >= MAX_CONCURRENT_PULLS) {
      pushToast(`يمكن تنزيل نموذجين بالتزامن كحد أقصى`, 'warn')
      return
    }
    const ctrl = new AbortController()
    controllers.current[clean] = ctrl
    stats.current[clean] = { lastAt: Date.now(), lastDone: 0, speed: 0 }
    setPulls((p) => ({
      ...p,
      [clean]: { active: true, percent: 0, status: 'بدء التنزيل…', completed: 0, total: 0, speed: 0, eta: 0, title: meta.title || clean },
    }))
    try {
      await ollamaPull({
        name: clean,
        signal: ctrl.signal,
        onProgress: (info) => {
          const st = stats.current[clean] || { lastAt: Date.now(), lastDone: 0, speed: 0 }
          const now = Date.now()
          const dt = (now - st.lastAt) / 1000
          if (dt >= 0.7 && info.completed > st.lastDone) {
            const inst = (info.completed - st.lastDone) / dt
            st.speed = st.speed ? st.speed * 0.6 + inst * 0.4 : inst
            st.lastAt = now
            st.lastDone = info.completed
          }
          const remaining = info.total ? Math.max(0, info.total - info.completed) : 0
          const eta = st.speed > 0 && remaining ? remaining / st.speed : 0
          setPulls((p) => ({
            ...p,
            [clean]: {
              active: info.status !== 'success',
              percent: info.percent || 0,
              status: info.status,
              completed: info.completed || 0,
              total: info.total || 0,
              speed: st.speed || 0,
              eta,
              title: meta.title || clean,
            },
          }))
        },
      })
      setPulls((p) => ({ ...p, [clean]: { ...(p[clean] || {}), active: false, percent: 100, status: 'success', done: true } }))
      await refresh(true)
      pushToast(`تم تنزيل ${clean} — أُضيف لقائمة الاستخدام`, 'ok')
      if (meta.autoSelect) setSettings({ provider: 'local', localModel: clean })
      setTimeout(() => setPulls((p) => { const n = { ...p }; delete n[clean]; return n }), 5000)
    } catch (err) {
      const aborted = err?.name === 'AbortError' || /abort/i.test(err?.message || '')
      setPulls((p) => ({
        ...p,
        [clean]: {
          ...(p[clean] || {}), active: false, percent: aborted ? (p[clean]?.percent || 0) : 0,
          status: aborted ? 'ملغى' : 'فشل', cancelled: aborted,
          error: aborted ? '' : (err?.message || 'فشل التنزيل'),
          hint: aborted ? '' : (err?.hint || ''),
        },
      }))
      const message = err?.hint ? `${err?.message || 'فشل التنزيل'} — ${err.hint}` : (err?.message || 'فشل التنزيل')
      pushToast(aborted ? 'تم إلغاء التنزيل' : message, aborted ? 'info' : 'error')
    } finally {
      delete controllers.current[clean]
    }
  }

  const cancelPull = (name) => {
    try { controllers.current[name]?.abort() } catch { /* ignore */ }
  }

  const removeModel = async (name) => {
    try {
      await ollamaDelete(name)
      pushToast(`تم حذف ${name}`, 'ok')
      setConfirmDelete(null)
      if (settings.localModel === name) setSettings({ localModel: '' })
      await refresh(true)
    } catch (err) {
      pushToast(err?.message || 'تعذّر حذف النموذج', 'error')
    }
  }

  const unload = async (name) => {
    const ok = await ollamaUnload(name)
    pushToast(ok ? `تم تحرير ${name} من الذاكرة` : 'تعذّر تحرير النموذج — قد يكون Ollama قديماً', ok ? 'ok' : 'warn')
    refresh(true)
  }

  const runDiag = async () => {
    setDiagBusy(true)
    try {
      const d = await diagnose('ollama')
      setDiag(d)
      if (d.ok) {
        pushToast(d.viaBridge ? 'نجح الاتصال عبر الجسر — سيُستخدم تلقائياً' : 'Ollama يعمل بشكل مباشر', 'ok')
        await refresh(true)
      } else {
        pushToast('وجدت سبب المشكلة — التفاصيل أدناه', 'warn')
      }
    } catch (err) {
      pushToast(err?.message || 'تعذّر التشخيص', 'error')
    } finally {
      setDiagBusy(false)
    }
  }

  const detectDevice = async () => {
    setDeviceBusy(true)
    try {
      const platform = /Win/i.test(navigator.userAgent || '') ? 'win32' : 'linux'
      const exec = async (cmd) => {
        const r = await pcExec(cmd, undefined, { shell: platform === 'win32' ? 'powershell.exe' : undefined })
        return String(r.output || '')
      }
      const profile = await detectDeviceProfile({ exec, platform })
      setDevice(profile)
      if (profile.source === 'bridge') {
        pushToast(`اكتُشف جهازك: رام ‎${profile.ramGB || '—'}‎ ج.ب · كرت شاشة ‎${profile.gpuName || '—'}‎ · ‎${profile.cores || '—'}‎ خيطًا`, 'ok')
      } else {
        pushToast('الجسر غير متصل — اكتُفينا بمعلومات المتصفح التقريبية. شغّل الجسر من التحكم بالكمبيوتر لدقة كاملة.', 'warn')
      }
      return profile
    } catch (err) {
      pushToast(err?.message || 'تعذّر اكتشاف الجهاز', 'error')
      return null
    } finally {
      setDeviceBusy(false)
    }
  }

  const measureLatency = async () => {
    const model = settings.localModel
    if (!model) { pushToast('اختر نموذجًا محليًا أولًا لقياس زمن استجابته', 'warn'); return }
    setLatencyBusy(true)
    setLatencyText('')
    const t0 = Date.now()
    let firstAt = 0
    try {
      const reply = await ollamaChat({
        model,
        messages: [{ role: 'user', content: 'اكتب جملة قصيرة واحدة عن الشتاء.' }],
        temperature: 0.2,
        numCtx: 4096,
        numPredict: 384,
        modelMeta: ollama.models.find((x) => x.name === model) || { name: model },
        onToken: () => { if (!firstAt) firstAt = Date.now() },
        onThinking: (t) => { if (!firstAt && !String(t || '').startsWith('تفريغ')) firstAt = Date.now() },
      })
      const total = ((Date.now() - t0) / 1000).toFixed(1)
      const firstTxt = firstAt ? ((firstAt - t0) / 1000).toFixed(1) : '—'
      setLatencyText(`النموذج ‎${model}‎: أول رمز بعد ${firstTxt}ث · الإجابة الكاملة في ${total}ث (شامل تحميل النموذج عند الحاجة) — الرد: ${String(reply || '').replace(/\s+/g, ' ').slice(0, 80)}`)
    } catch (err) {
      setLatencyText(`فشل القياس: ${err?.message || 'خطأ'}`)
    } finally {
      setLatencyBusy(false)
    }
  }

  const freeNow = async () => {
    try {
      pushToast('جارٍ تفريغ ذاكرة النماذج المحلية…', 'info')
      const r = await freeLocalModelMemory({ freeComfy: true })
      const parts = []
      if (r.freedOllama.length) parts.push(`Ollama: ${r.freedOllama.join('، ')}`)
      if (r.freedComfy) parts.push('نماذج ComfyUI من VRAM')
      pushToast(parts.length ? `فُرّغت الذاكرة — ${parts.join(' · ')}` : 'لا نماذج محمّلة حاليًا في الذاكرة', parts.length ? 'ok' : 'info')
      await refresh(true)
    } catch (err) {
      pushToast(err?.message || 'تعذّر التفريغ', 'error')
    }
  }

  const applyRecommendation = (dev = device) => {
    if (!ollama.models.length) { pushToast('لا نماذج مثبتة بعد — نزّل نموذجًا أولاً', 'warn'); return }
    const rec = recommendModel(ollama.models, dev, { numCtx: settings.numCtx, mode: memMode })
    if (!rec.model) { pushToast(rec.reason, 'error'); return }
    if (settings.localModel && settings.localModel !== rec.model.name) ollamaUnload(settings.localModel).catch(() => {})
    setSettings({ provider: 'local', localModel: rec.model.name, numCtx: rec.assessment.recommendedCtx })
    pushToast(`${rec.reason} — طُبّق في المحادثة.`, 'ok')
  }

  const selectModelSafe = (m) => {
    const a = assessModel(m, device, { numCtx: settings.numCtx, mode: memMode })
    if (a.tier === 'risk') {
      const ok = window.confirm(`تحذير: هذا النموذج خطير على جهازك\n\n${a.reason}\n\nقد يعلّق الحاسوب أو يبطئه بشدة. هل تريد اختياره رغم ذلك؟`)
      if (!ok) return
    } else if (a.tier === 'tight') {
      pushToast(`انتبه: النموذج ثقيل على جهازك — ${a.reason}`, 'warn')
    } else if (a.tier === 'reduced') {
      pushToast(`سيعمل هذا النموذج بسياق مخفّض آمن (${(a.recommendedCtx || 4096).toLocaleString('en-US')}) — أبطأ لكن دون تعليق الجهاز`, 'info')
    }
    if (settings.localModel && settings.localModel !== m.name) ollamaUnload(settings.localModel).catch(() => {})
    setSettings({ provider: 'local', localModel: m.name, numCtx: Math.min(settings.numCtx || 8192, a.recommendedCtx || 8192) })
    pushToast(`تم اختيار ${m.name} بسياق آمن لجهازك (${(a.recommendedCtx || settings.numCtx || 8192).toLocaleString('en-US')})`, 'ok')
  }

  const changeMemMode = (mode) => {
    setMemModeState(mode)
    setMemoryMode(mode)
    pushToast(`وضع الذاكرة: ${MEMORY_MODES[mode].label} — ${MEMORY_MODES[mode].desc}`, 'ok')
  }

  const retryPull = (name, meta = {}) => {
    setPulls((p) => { const n = { ...p }; delete n[name]; return n })
    setTimeout(() => startPull(name, meta), 30)
  }

  const activePulls = Object.entries(pulls).filter(([, v]) => v.active)
  const failedPulls = Object.entries(pulls).filter(([, v]) => !v.active && v.error)
  const cancelledPulls = Object.entries(pulls).filter(([, v]) => !v.active && v.cancelled)
  const cancelAll = () => {
    for (const key of Object.keys(controllers.current)) {
      try { controllers.current[key].abort() } catch { /* تجاهل */ }
    }
  }
  const hasDevice = deviceKnown(device)
  const fitChip = (a) => {
    const t = FIT_TIERS[a.tier] || FIT_TIERS.unknown
    const toneCls = t.tone === 'emerald' ? 'chip-on' : t.tone === 'rose' ? 'border border-rose-400/30 bg-rose-500/10 text-rose-600' : t.tone === 'amber' ? 'border border-amber-400/30 bg-amber-500/10 text-amber-700' : t.tone === 'sky' ? 'chip-accent' : ''
    return <span className={`chip ${toneCls}`} title={a.reason}>{t.short}</span>
  }
  const currentAssessment = useMemo(() => {
    const m = ollama.models.find((x) => x.name === settings.localModel)
    return m ? assessModel(m, device, { numCtx: settings.numCtx, mode: memMode }) : null
  }, [ollama.models, settings.localModel, settings.numCtx, device, memMode])

  return (
    <div className="h-full overflow-y-auto scroll-thin">
      <div className="max-w-6xl mx-auto px-3 md:px-6 py-4 pb-[calc(env(safe-area-inset-bottom,0px)+30px)]">
        <div className="mb-3">
          <ModelsBoosters />
        </div>
        {/* رأس */}
        <div className="flex items-start justify-between gap-3 mb-3">
          <div className="min-w-0">
            <h1 className="text-lg md:text-xl font-extrabold text-slate-900 flex items-center gap-2">
              <span className="w-8 h-8 rounded-xl grad-primary flex items-center justify-center shrink-0">
                <Icon name="HardDrive" size={16} className="text-slate-900" />
              </span>
              مركز النماذج المحلية
            </h1>
            <p className="text-[11px] text-slate-500 mt-1.5">
              يدير النماذج على مضيف Ollama المتصل؛ وعند استخدام الهاتف لا يعني ذلك تنزيل ملف النموذج مباشرة إلى الهاتف من المتصفح.
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={() => refresh()}
              className="flex items-center gap-1.5 px-2.5 py-2 rounded-xl border border-black/10 bg-black/[0.05] hover:bg-black/[0.05] text-[10.5px] font-semibold text-slate-700 transition-all"
            >
              <Icon name="RefreshCw" size={12} className={refreshing ? 'animate-spin' : ''} /> فحص
            </button>
            <button
              onClick={() => navigate('/status')}
              className="p-2 rounded-xl border border-black/10 bg-black/[0.05] hover:bg-black/[0.05] text-slate-700"
              title="مركز الاتصال والتشخيص"
            >
              <Icon name="Sliders" size={13} />
            </button>
            <button
              onClick={() => navigate('/lab')}
              className="p-2 rounded-xl border border-violet-400/25 bg-violet-500/10 hover:bg-violet-500/20 text-violet-700"
              title="مختبر النماذج — قياس ومقارنة"
            >
              <Icon name="FlaskConical" size={13} />
            </button>
          </div>
        </div>

        {/* بطاقات الحالة */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mb-3">
          {[
            { label: 'النماذج المثبّتة', value: ollama.models.length, icon: 'Layers', tone: 'text-indigo-700' },
            { label: 'المساحة المستخدمة', value: formatBytes(totalSize), icon: 'HardDrive', tone: 'text-sky-700' },
            { label: 'محمّل في الذاكرة', value: loaded.length, icon: 'Cpu', tone: 'text-emerald-700' },
            { label: 'تنزيلات جارية', value: activePulls.length, icon: 'Download', tone: 'text-amber-700' },
          ].map((k) => (
            <div key={k.label} className="rounded-xl border border-black/[0.08] bg-white/[0.025] px-2.5 py-2">
              <div className="flex items-center gap-1.5 mb-1">
                <Icon name={k.icon} size={11} className={k.tone} />
                <span className="text-[9.5px] text-slate-500">{k.label}</span>
              </div>
              <p className="text-[15px] font-extrabold text-slate-900 leading-none">{k.value}</p>
            </div>
          ))}
        </div>

        {/* الحالة */}
        <div role="status" aria-live="polite" className={`rounded-2xl border p-3.5 mb-3 ${ollamaConnected ? 'border-emerald-400/25 bg-emerald-400/[0.06]' : 'border-amber-400/25 bg-amber-400/[0.06]'}`}>
          <div className="flex items-center gap-2.5">
            <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${ollamaConnected ? 'bg-emerald-400 dot-live' : 'bg-amber-400'}`} />
            <div className="flex-1 min-w-0">
              <p className="text-[12px] font-bold text-slate-900">
                {ollamaConnected
                  ? `Ollama متصل${version ? ` · v${version}` : ''} — ${ollama.models.length ? `${ollama.models.length} نموذج مثبّت` : 'لا توجد نماذج مثبّتة بعد'}`
                  : ollama.status === 'checking' ? 'جارٍ فحص Ollama…' : 'Ollama غير متصل على هذا الجهاز'}
              </p>
              <p className="text-[10px] text-slate-500 mt-0.5 leading-relaxed">
                {ollamaConnected
                  ? `${ollama.models.length ? 'قائمة النماذج منفصلة عن حالة الاتصال.' : 'الاتصال يعمل ويمكنك تنزيل نموذج للبدء.'} يُقرأ مباشرة من ${getEndpoints().ollamaEffective}${getEndpoints().relay ? ' (عبر الجسر)' : ''}`
                  : ollama.error || 'شغّل Ollama واسمح بمنشأ هذا الموقع — التفاصيل في مركز الاتصال.'}
              </p>
            </div>
            {!ollamaConnected && (
              <button onClick={() => navigate('/status')} className="shrink-0 text-[10.5px] font-semibold px-2.5 py-1.5 rounded-lg btn-primary text-slate-900 flex items-center gap-1">
                <Icon name="Wrench" size={11} /> حلّها
              </button>
            )}
          </div>
            {!ollamaConnected && (
              <div className="mt-2.5 grid sm:grid-cols-3 gap-1.5">
              { [`set OLLAMA_ORIGINS=${window.location.origin}`, 'ollama serve', 'ollama pull llama3.2:3b'].map((c) => (
                <button
                  key={c}
                  onClick={() => { navigator.clipboard.writeText(c); pushToast('تم النسخ', 'ok') }}
                  className="codeblock text-[10px] text-indigo-700 bg-[#f8fafc] border border-black/[0.08] rounded-lg px-2 py-1.5 hover:border-indigo-400/40 transition-colors text-left ltr"
                  dir="ltr"
                >
                  {c}
                </button>
              ))}
            </div>
          )}

          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <button
              onClick={runDiag}
              disabled={diagBusy}
              className="text-[10.5px] px-2.5 py-1.5 rounded-lg border border-indigo-400/30 bg-indigo-500/10 text-indigo-700 hover:bg-indigo-500/20 flex items-center gap-1.5 disabled:opacity-50"
            >
              {diagBusy ? <Icon name="Loader2" size={11} className="animate-spin" /> : <Icon name="Stethoscope" size={11} />}
              تشخيص دقيق للمشكلة
            </button>
            <span className="text-[9.5px] text-slate-500">
              يكشف: الخدمة مغلقة؟ أم المتصفح يمنع القراءة؟ أم الجسر يحلّها؟
            </span>
          </div>

          {diag && (
            <div className="mt-2 rounded-xl border border-black/[0.08] bg-[#f8fafc]/80 p-2.5">
              <div className="flex items-center gap-1.5 mb-1.5">
                <Icon name={diag.ok ? 'CheckCircle2' : 'AlertTriangle'} size={12} className={diag.ok ? 'text-emerald-600' : 'text-amber-600'} />
                <span className="text-[11px] font-bold text-slate-900">
                  {diag.ok
                    ? (diag.viaBridge ? 'تم الحل عبر جسر التحكم — كل شيء جاهز' : 'الاتصال المباشر يعمل')
                    : diag.corsBlocked ? 'Ollama يعمل، لكن المتصفح يمنع قراءة رده' : 'لم أجد Ollama على هذا الجهاز'}
                </span>
              </div>
              <div className="space-y-1">
                {diag.steps.map((s, i) => (
                  <div key={i} className="flex gap-1.5 text-[10px]">
                    <Icon name={s.ok ? 'Check' : 'X'} size={9} className={`shrink-0 mt-0.5 ${s.ok ? 'text-emerald-600' : 'text-rose-600'}`} />
                    <span className="text-slate-500"><span className="text-slate-700">{s.label}: </span>{s.detail}</span>
                  </div>
                ))}
              </div>
              {!diag.ok && diag.hints.length > 0 && (
                <div className="mt-2 space-y-1">
                  <p className="text-[9.5px] text-slate-500">نفّذ أحد هذه الأوامر ثم أعد الفحص:</p>
                  {diag.hints.map((h) => (
                    <button
                      key={h}
                      onClick={() => { navigator.clipboard.writeText(h); pushToast('تم النسخ', 'ok') }}
                      dir="ltr"
                      className="codeblock w-full text-left text-[10px] text-indigo-700 bg-[#f1f5f9] border border-black/[0.08] rounded-lg px-2 py-1.5 hover:border-indigo-400/40 ltr"
                    >
                      {h}
                    </button>
                  ))}
                  <p className="text-[9.5px] text-emerald-700/80 leading-relaxed">
                    الأسهل: شغّل جسر التحكم من مركز التحكم بالكمبيوتر مرة واحدة — يمرّر Ollama تلقائياً بلا أي أمر إضافي.
                  </p>
                </div>
              )}
              {relayState() === 'active' && (
                <p className="text-[9.5px] text-emerald-700/80 mt-1.5">التمرير التلقائي عبر الجسر مُفعّل الآن.</p>
              )}
            </div>
          )}
        </div>

        {/* ملاءمة الجهاز */}
        <Card className="mb-3" aria-label="ملاءمة النماذج لقدرات الجهاز">
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <Icon name="Gauge" size={13} className="text-emerald-700" />
            <h2 className="text-[12px] font-bold text-slate-900">ملاءمة النماذج لجهازك</h2>
            <span className={`chip ${hasDevice ? 'chip-on' : ''}`}>{hasDevice ? (device.source === 'bridge' ? 'بيانات حقيقية من الجهاز' : 'بيانات المتصفح التقريبية') : 'جهاز غير مكتشف بعد'}</span>
            <div className="flex-1" />
            <div className="flex items-center gap-1" role="group" aria-label="وضع الذاكرة">
              {Object.entries(MEMORY_MODES).map(([id, m]) => (
                <button
                  key={id}
                  onClick={() => changeMemMode(id)}
                  aria-pressed={memMode === id}
                  className={`text-[9.5px] px-2 py-1 rounded-lg border ${memMode === id ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-700' : 'border-black/[0.08] text-slate-500 hover:bg-black/[0.05]'}`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-1.5 text-[10.5px]">
            <div className="rounded-lg bg-black/[0.05] border border-black/[0.08] px-2 py-1.5"><span className="text-slate-500 block text-[9px]">المعالج</span><b className="text-slate-900">{device.cores ? `‎${device.cores}‎ خيطًا` : '—'}</b>{device.cpuName ? <span className="block text-[9px] text-slate-500 truncate" title={device.cpuName}>{device.cpuName}</span> : null}</div>
            <div className="rounded-lg bg-black/[0.05] border border-black/[0.08] px-2 py-1.5"><span className="text-slate-500 block text-[9px]">الذاكرة (RAM)</span><b className="text-slate-900">{device.ramGB ? `‎${device.ramGB}‎ ج.ب كلّية` : '—'}</b>{device.freeRamGB != null ? <span className="block text-[9px] text-slate-500">حر الآن ‎{device.freeRamGB}‎ ج.ب</span> : null}</div>
            <div className="rounded-lg bg-black/[0.05] border border-black/[0.08] px-2 py-1.5"><span className="text-slate-500 block text-[9px]">كرت الشاشة</span><b className="text-slate-900 truncate block" title={device.gpuName || ''}>{device.gpuName || '—'}</b>{device.vramGB ? <span className="block text-[9px] text-slate-500">VRAM ‏‎{device.vramGB}‎ ج.ب{device.freeVramGB != null ? ` · حر ‎${device.freeVramGB}‎ ج.ب` : ''}</span> : null}</div>
            <div className="rounded-lg bg-black/[0.05] border border-black/[0.08] px-2 py-1.5"><span className="text-slate-500 block text-[9px]">آخر اكتشاف</span><b className="text-slate-900">{device.probedAt ? new Date(device.probedAt).toLocaleString('ar-EG-u-nu-latn') : '—'}</b><span className="block text-[9px] text-slate-500">{MEMORY_MODES[memMode].desc}</span></div>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <button onClick={detectDevice} disabled={deviceBusy} className="text-[10.5px] px-2.5 py-1.5 rounded-lg border border-emerald-400/30 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/20 flex items-center gap-1.5 disabled:opacity-50">
              {deviceBusy ? <Icon name="Loader2" size={11} className="animate-spin" /> : <Icon name="Cpu" size={11} />} اكتشاف قدرات الجهاز
            </button>
            <button onClick={() => applyRecommendation()} disabled={!ollama.models.length} className="text-[10.5px] px-2.5 py-1.5 rounded-lg btn-primary text-slate-900 font-semibold flex items-center gap-1.5 disabled:opacity-40">
              <Icon name="Sparkles" size={11} /> اختر الأنسب لجهازي تلقائيًا
            </button>
            <button onClick={freeNow} className="text-[10.5px] px-2.5 py-1.5 rounded-lg border border-amber-400/30 bg-amber-500/10 text-amber-700 hover:bg-amber-500/20 flex items-center gap-1.5">
              <Icon name="Trash2" size={11} /> تفريغ ذاكرة النماذج الآن
            </button>
            <button onClick={measureLatency} disabled={latencyBusy} className="text-[10.5px] px-2.5 py-1.5 rounded-lg border border-sky-400/30 bg-sky-500/10 text-sky-700 hover:bg-sky-500/20 flex items-center gap-1.5 disabled:opacity-50">
              {latencyBusy ? <Icon name="Loader2" size={11} className="animate-spin" /> : <Icon name="Timer" size={11} />} قياس زمن استجابة النموذج الحالي
            </button>
            {latencyText && <span className="w-full text-[10px] text-sky-700" role="status">{latencyText}</span>}
            <span className="text-[9.5px] text-slate-500">يختار أكبر نموذج مثبّت يتسع بأمان في ذاكرتك، ويضبط طول السياق معه. التقدير محافظ ويتغير مع البرامج المفتوحة (ComfyUI/الألعاب).</span>
          </div>
          {currentAssessment && (currentAssessment.tier === 'tight' || currentAssessment.tier === 'risk' || currentAssessment.tier === 'reduced') && (
            <p className="mt-2 rounded-lg border border-amber-400/30 bg-amber-500/[0.08] px-2.5 py-1.5 text-[10.5px] text-amber-700" role="alert">
              النموذج الحالي ‎{settings.localModel}‎ ‎{FIT_TIERS[currentAssessment.tier].label}‎ — {currentAssessment.reason}
            </p>
          )}
        </Card>

        {(activePulls.length > 0 || failedPulls.length > 0 || cancelledPulls.length > 0) && (
          <Card className="mb-3">
            <div className="flex flex-wrap items-center gap-2 mb-2">
              <Icon name="Download" size={13} className="text-amber-700" />
              <h2 className="text-[12px] font-bold text-slate-900">طابور التنزيلات</h2>
              <span className="chip">{activePulls.length} جارٍ · {failedPulls.length} فشل · {cancelledPulls.length} ملغى</span>
              <div className="flex-1" />
              {activePulls.length > 0 && (
                <button onClick={cancelAll} className="text-[10px] text-rose-600 hover:text-rose-600 border border-rose-400/25 bg-rose-500/10 px-2 py-1 rounded-lg">
                  إلغاء الكل
                </button>
              )}
              {failedPulls.length + cancelledPulls.length > 0 && (
                <button
                  onClick={() => [...failedPulls, ...cancelledPulls].forEach(([name, p]) => retryPull(name, { title: p.title }))}
                  className="text-[10px] text-indigo-700 hover:text-indigo-700 border border-indigo-400/25 bg-indigo-500/10 px-2 py-1 rounded-lg"
                >
                  إعادة المحاولة للمتوقف
                </button>
              )}
            </div>
            <div className="space-y-2">
              {[...activePulls, ...failedPulls, ...cancelledPulls].map(([name, p]) => (
                <div key={name}>
                  <div className="flex items-center gap-1.5 mb-0.5">
                    <span className="text-[10px] text-slate-700 truncate ltr flex-1 text-right" dir="ltr">{name}</span>
                    <span className="text-[9px] text-slate-500 shrink-0">{p.active ? `${p.percent || 0}%` : p.cancelled ? 'ملغى' : 'فشل'}</span>
                  </div>
                  <PullBar pull={p} onCancel={() => cancelPull(name)} onRetry={() => retryPull(name, { title: p.title })} />
                </div>
              ))}
            </div>
          </Card>
        )}

        <div className="mb-3">
          <QuickConnect onDone={() => refresh(true)} />
        </div>

        {/* تنزيل بنموذج مخصص */}
        <Card className="mb-3">
          <div className="flex items-center gap-2 mb-2">
            <Icon name="Download" size={13} className="text-indigo-700" />
            <h2 className="text-[12px] font-bold text-slate-900">تنزيل أي نموذج بالاسم</h2>
            <span className="text-[9.5px] text-slate-500 ms-auto">من مكتبة Ollama</span>
          </div>
          <div className="flex gap-1.5">
            <input
              value={customName}
              aria-label="اسم نموذج Ollama المراد تنزيله"
              onChange={(e) => setCustomName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') startPull(customName, { autoSelect: true }) }}
              placeholder="mistral:7b أو qwen2.5:14b أو أي اسم بالوسم"
              dir="ltr"
              className="field rounded-lg flex-1 px-2.5 py-2 text-[11.5px] text-slate-900 outline-none ltr text-left"
            />
            <button
              onClick={() => startPull(customName, { autoSelect: true })}
              disabled={!customName.trim() || (activePulls.length >= MAX_CONCURRENT_PULLS && !pulls[customName.trim()]?.active)}
              className="btn-primary text-slate-900 text-[11px] font-semibold px-3 rounded-lg flex items-center gap-1 disabled:opacity-40"
            >
              <Icon name="Download" size={11} /> تنزيل
            </button>
          </div>
          {pulls[customName.trim()] && (
            <PullBar
              pull={pulls[customName.trim()]}
              onCancel={() => cancelPull(customName.trim())}
              onRetry={() => retryPull(customName.trim(), { autoSelect: true })}
            />
          )}
        </Card>

        {/* المثبّتة */}
        <Card className="mb-3">
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <h2 className="text-[12px] font-bold text-slate-900 flex items-center gap-1.5">
              <Icon name="Check" size={13} className="text-emerald-700" /> النماذج المثبّتة
            </h2>
            <span className="chip">{ollama.models.length}</span>
            <div className="flex-1" />
            <div className="field rounded-lg flex items-center gap-1.5 px-2 py-1 w-[140px] sm:w-[180px]">
              <Icon name="Search" size={11} className="text-slate-500 shrink-0" />
              <input
                value={query}
                aria-label="البحث في النماذج المثبّتة"
                onChange={(e) => setQuery(e.target.value)}
                placeholder="بحث…"
                className="bg-transparent outline-none w-full text-[11px] text-slate-800 placeholder:text-slate-500"
              />
            </div>
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value)}
              className="field rounded-lg px-1.5 py-1 text-[10.5px] text-slate-700 bg-[#f8fafc] outline-none"
            >
              <option value="name">بالاسم</option>
              <option value="size">بالحجم</option>
              <option value="recent">الأحدث</option>
            </select>
          </div>

          {ollama.models.length === 0 ? (
            <div className="text-center py-7">
              <div className="w-12 h-12 rounded-2xl border border-black/10 bg-black/[0.05] flex items-center justify-center mx-auto mb-2">
                <Icon name="Cpu" size={20} className="text-slate-600" />
              </div>
              <p className="text-[11.5px] text-slate-700 font-semibold">لا نماذج مثبّتة بعد</p>
              <p className="text-[10px] text-slate-500 mt-1 max-w-[300px] mx-auto leading-relaxed">
                ابدأ بنموذج خفيف مثل <span dir="ltr" className="ltr text-indigo-700">llama3.2:3b</span> — أقل من ٢ ج.ب ويعمل على معظم الأجهزة.
              </p>
              <button onClick={() => startPull('llama3.2:3b', { autoSelect: true })} className="mt-2.5 btn-primary text-slate-900 text-[11px] font-semibold px-3 py-1.5 rounded-lg inline-flex items-center gap-1.5">
                <Icon name="Download" size={11} /> تنزيل نموذج البداية
              </button>
            </div>
          ) : visible.length === 0 ? (
            <p className="text-[11px] text-slate-500 text-center py-5">لا نتائج للبحث</p>
          ) : (
            <div className="space-y-1.5">
              {visible.map((m) => {
                const isActive = settings.localModel === m.name && settings.provider === 'local'
                const inRam = loaded.find((l) => l.name === m.name)
                const fitA = assessModel(m, device, { numCtx: settings.numCtx, mode: memMode })
                return (
                  <div key={m.name} className="group flex items-center gap-2 px-2.5 py-2 rounded-xl border border-black/[0.08] bg-black/[0.05] hover:bg-black/[0.05] transition-colors">
                    <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 border ${isActive ? 'bg-indigo-500/20 border-indigo-400/30 text-indigo-700' : 'bg-black/[0.05] border-black/[0.08] text-slate-500'}`}>
                      <Icon name="Cpu" size={13} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[11.5px] font-semibold text-slate-900 truncate ltr text-right" dir="ltr">{m.name}</p>
                      <p className="text-[9.5px] text-slate-500">
                        {formatBytes(m.size)}
                        {m.params ? ` · ${m.params}` : ''}
                        {m.quant ? ` · ${m.quant}` : ''}
                        {inRam ? ` · في الذاكرة${inRam.size ? ` · محمّل ${formatBytes(inRam.size)}` : ''}${inRam.vram ? ` · VRAM ${formatBytes(inRam.vram)}` : ''}${inRam.until && Number.isFinite(Date.parse(inRam.until)) ? ` · حتى ${new Date(inRam.until).toLocaleTimeString()}` : ''}` : ''}
                        {fitA.footprint ? ` · ذاكرة متوقعة ~${fitA.footprint.totalGB} ج.ب` : ''}
                        {lastUsedMap[m.name] ? ` · آخر استخدام ${new Date(lastUsedMap[m.name]).toLocaleDateString('ar-EG-u-nu-latn', { day: '2-digit', month: '2-digit' })} ${new Date(lastUsedMap[m.name]).toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' })}` : ''}
                      </p>
                    </div>
                    {hasDevice && fitChip(fitA)}
                    {isActive && <span className="chip chip-accent">نشط</span>}
                    {inRam && (
                      <button onClick={() => unload(m.name)} className="p-1.5 rounded-lg text-slate-500 hover:text-amber-700 hover:bg-amber-500/10" title="تحرير من الذاكرة" aria-label={`تحرير ${m.name} من الذاكرة`}>
                        <Icon name="Power" size={12} />
                      </button>
                    )}
                    <button
                      onClick={() => { navigator.clipboard.writeText(m.name); pushToast('نُسخ اسم النموذج', 'ok') }}
                      className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-black/[0.05] opacity-0 group-hover:opacity-100"
                      title="نسخ الاسم"
                      aria-label={`نسخ اسم ${m.name}`}
                    >
                      <Icon name="Copy" size={12} />
                    </button>
                    <button
                      onClick={() => selectModelSafe(m)}
                      disabled={isActive}
                      className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-700 hover:bg-indigo-500/10 disabled:opacity-30"
                      title="استخدام"
                      aria-label={`استخدام ${m.name}`}
                    >
                      <Icon name="Play" size={12} />
                    </button>
                    {confirmDelete === m.name ? (
                      <div role="group" aria-label={`تأكيد حذف ${m.name}`} className="flex items-center gap-1">
                        <span className="sr-only">سيُحذف النموذج نهائياً من القرص: {m.name}</span>
                        <button onClick={() => removeModel(m.name)} className="text-[9.5px] px-1.5 py-1 rounded bg-rose-500/25 text-rose-600 hover:bg-rose-500/40" aria-label={`تأكيد حذف ${m.name} من القرص`}>حذف</button>
                        <button onClick={() => setConfirmDelete(null)} className="text-[9.5px] px-1.5 py-1 rounded bg-black/[0.06] text-slate-700">إلغاء</button>
                      </div>
                    ) : (
                      <button
                        onClick={() => setConfirmDelete(m.name)}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-500/10"
                        title="حذف من القرص"
                        aria-label={`حذف ${m.name} من القرص`}
                      >
                        <Icon name="Trash2" size={12} />
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </Card>

        {/* الكتالوج */}
        <Card>
          <div className="flex flex-wrap items-center gap-1.5 mb-2">
            <h2 className="text-[12px] font-bold text-slate-900 flex items-center gap-1.5">
              <Icon name="Download" size={13} className="text-indigo-700" /> كتالوج النماذج
            </h2>
            <div className="field rounded-lg flex items-center gap-1.5 px-2 py-1 w-[140px] sm:w-[180px]">
              <Icon name="Search" size={11} className="text-slate-500 shrink-0" />
              <input
                value={catalogQuery}
                onChange={(e) => setCatalogQuery(e.target.value)}
                aria-label="البحث في كتالوج النماذج"
                placeholder="بحث في الكتالوج…"
                className="bg-transparent outline-none w-full text-[11px] text-slate-800 placeholder:text-slate-500"
              />
            </div>
            <div className="flex-1" />
            <div className="flex gap-1 overflow-x-auto scroll-thin">
              {TAGS.map((t) => (
                <button
                  key={t}
                  onClick={() => setTag(t)}
                  aria-pressed={tag === t}
                  className={`shrink-0 text-[10px] px-2 py-1 rounded-lg border transition-colors ${tag === t ? 'border-indigo-400/40 bg-indigo-500/15 text-indigo-700' : 'border-black/[0.08] text-slate-500 hover:bg-black/[0.05]'}`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>

          {catalog.length === 0 ? (
            <p className="text-[11px] text-slate-500 text-center py-5" role="status">لا نتائج في الكتالوج لهذا البحث أو التصنيف</p>
          ) : <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {catalog.map((c) => {
              const pull = pulls[c.name]
              const installed = isInstalled(c.name)
              const fitA = assessModel({ name: c.name, gb: c.gb }, device, { numCtx: settings.numCtx, mode: memMode })
              return (
                <div key={c.name} className="rounded-xl border border-black/[0.08] bg-white/[0.025] p-2.5 flex flex-col">
                  <div className="flex items-start gap-1.5">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[11.5px] font-bold text-slate-900">{c.title}</span>
                        <span className="chip chip-accent">{c.tag}</span>
                      </div>
                      <p className="text-[9.5px] text-slate-500 mt-0.5 ltr text-right" dir="ltr">{c.name}</p>
                    </div>
                    {installed && <Icon name="Check" size={13} className="text-emerald-600 shrink-0" />}
                  </div>
                  <p className="text-[10px] text-slate-500 leading-relaxed mt-1.5 flex-1">{c.desc}</p>
                  <div className="flex items-center gap-1.5 mt-1.5 mb-1.5">
                    <span className="chip" title="حجم تقريبي للتنزيل"><Icon name="HardDrive" size={8} /> نحو {c.gb} ج.ب</span>
                    <span className="chip" title="تقدير تقريبي لذاكرة التشغيل؛ يتغير بحسب التكميم والسياق"><Icon name="Cpu" size={8} /> RAM نحو {c.ram}</span>
                    {hasDevice && fitChip(fitA)}
                  </div>

                  {pull ? (
                    <PullBar
                      pull={pull}
                      onCancel={() => cancelPull(c.name)}
                      onRetry={() => retryPull(c.name, { title: c.title })}
                    />
                  ) : (
                    <button
                      onClick={() => {
                        if (fitA.tier === 'risk' && !window.confirm(`تحذير ملاءمة الجهاز\n\n${fitA.reason}\n\nتنزيله وتشغيله قد يعلّق جهازك. هل تريد التنزيل رغم ذلك؟`)) return
                        startPull(c.name, { title: c.title, skipFitConfirm: true })
                      }}
                      disabled={installed || (activePulls.length >= MAX_CONCURRENT_PULLS && !pull?.active)}
                      className={`w-full py-1.5 rounded-lg text-[10.5px] font-semibold flex items-center justify-center gap-1 transition-all ${installed ? 'bg-black/[0.05] text-slate-500 cursor-default' : 'btn-primary text-slate-900'}`}
                    >
                      <Icon name={installed ? 'Check' : 'Download'} size={11} />
                      {installed ? 'مثبّت' : 'تنزيل النموذج'}
                    </button>
                  )}
                </div>
              )
            })}
          </div>}
          <p className="text-[9.5px] text-slate-500 mt-2.5 leading-relaxed">
            التنزيل يجري عبر Ollama مباشرة على جهازك ببثّ حقيقي للتقدّم. تأكد من توفّر المساحة قبل تنزيل
            النماذج الكبيرة. يمكنك إلغاء أي تنزيل في أي وقت. الحد الأقصى تنزيلان متزامنان.
            تقدير الذاكرة المعروض تقريبي ويتغير بحسب التكميم وطول السياق والإعدادات؛ لا يضمن ملاءمة النموذج لكل جهاز.
          </p>

          <div className="mt-2.5 rounded-xl border border-black/[0.08] bg-[#f8fafc]/60 p-2.5">
            <p className="text-[10.5px] font-bold text-slate-800 mb-1.5 flex items-center gap-1.5">
              <Icon name="Info" size={11} className="text-amber-700" /> لماذا لا يتنزّل النموذج؟
            </p>
            <ul className="space-y-1">
              {[
                'المتصفح يمنع قراءة رد Ollama — شغّل جسر التحكم من البطاقة أعلاه وسيمرّر التنزيل تلقائياً.',
                'النموذج أكبر من ذاكرة مضيف Ollama أو مساحة قرصه — ابدأ من النماذج الخفيفة (أقل من ٢ ج.ب).',
                'Ollama مغلق — تحقق من ظهور أيقونته بجانب الساعة ثم أعد الفحص.',
                'الشبكة تنقطع أثناء التنزيل الكبير — أعد المحاولة أو نزّل نموذجاً أصغر.',
              ].map((t) => (
                <li key={t} className="text-[9.5px] text-slate-500 leading-relaxed flex gap-1.5">
                  <span className="text-indigo-600 shrink-0">•</span>
                  <span className="flex-1">{t}</span>
                </li>
              ))}
            </ul>
          </div>
        </Card>

        {/* السحابة */}
        <Card className="mt-3">
          <h2 className="text-[12px] font-bold text-slate-900 mb-2 flex items-center gap-1.5">
            <Icon name="Cloud" size={13} className="text-sky-700" /> النماذج السحابية
          </h2>
          <div className={`rounded-xl border p-2.5 flex items-center gap-2 ${settings.provider === 'cloudkey' && settings.cloudProvider === 'puter' ? 'border-sky-400/30 bg-sky-400/[0.08]' : 'border-black/[0.08] bg-black/[0.05]'}`}>
            <span className="w-8 h-8 rounded-lg bg-gradient-to-br from-sky-500/30 to-indigo-500/20 border border-black/10 flex items-center justify-center shrink-0">
              <Icon name="Cloud" size={14} className="text-sky-700" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[11.5px] font-bold text-slate-900">السحابي المجاني · Puter</p>
              <p className="text-[9.5px] text-slate-500">أكثر من 500 نموذج مجانًا بتوكن حساب Puter الخاص بك — يُحفظ في متصفحك فقط، أو استخدم «مفتاحي» مع مزوّدك الخاص.</p>
            </div>
            {settings.provider === 'cloudkey' && settings.cloudProvider === 'puter' ? (
              <span className="chip chip-on">نشط</span>
            ) : (
              <button onClick={() => setSettings({ provider: 'cloudkey', cloudProvider: 'puter', cloudModel: 'gpt-4o-mini' })} className="text-[10px] px-2 py-1 rounded-lg btn-primary text-slate-900 font-semibold">
                استخدام
              </button>
            )}
          </div>
          {services.comfy === false && (
            <p className="text-[9.5px] text-slate-500 mt-2 leading-relaxed">
              ComfyUI غير متصل — توليد الصور سيعمل تلقائياً عبر مسار الصور السحابي المجاني الاحتياطي.
            </p>
          )}
        </Card>
      </div>
    </div>
  )
}

function PullBar({ pull, onCancel, onRetry }) {
  const err = !!pull.error
  const done = pull.status === 'success'
  return (
    <div className="mt-1" aria-live="polite">
      <div className="flex items-center justify-between text-[9.5px] mb-1 gap-1">
        <span className={`truncate ${err ? 'text-rose-600' : done ? 'text-emerald-700' : 'text-slate-500'}`}>
          {pull.error || (pull.status === 'success' ? 'اكتمل' : pull.status)}
          {pull.total ? ` — ${formatBytes(pull.completed)} / ${formatBytes(pull.total)}` : ''}
        </span>
        <span className="font-mono text-indigo-700 shrink-0">{pull.percent || 0}%</span>
      </div>
      {!!pull.hint && <p className="text-[9px] text-amber-700/80 leading-relaxed mb-1" role="alert">{pull.hint}</p>}
      <div className="bar" role="progressbar" aria-label={`تقدم تنزيل ${pull.title || 'النموذج'}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.max(0, pull.percent || 0))}>
        <span style={{ width: `${Math.max(pull.percent || 0, 2)}%`, backgroundImage: err ? 'none' : undefined, backgroundColor: err ? '#E11D48' : undefined }} />
      </div>
      <div className="flex items-center justify-between mt-1">
        <span className="text-[9px] text-slate-500">
          {pull.active && pull.speed ? `${formatSpeed(pull.speed)} · متبقٍ ${formatEta(pull.eta)}` : pull.active ? 'جارٍ الاتصال…' : ''}
        </span>
        {pull.active && (
          <button onClick={onCancel} className="text-[9.5px] text-rose-600 hover:text-rose-600 flex items-center gap-1">
            <Icon name="X" size={9} /> إلغاء
          </button>
        )}
        {(err || pull.cancelled) && onRetry && (
          <button onClick={onRetry} className="text-[9.5px] text-indigo-700 hover:text-indigo-700 flex items-center gap-1">
            <Icon name="RefreshCw" size={9} /> إعادة المحاولة
          </button>
        )}
      </div>
    </div>
  )
}
