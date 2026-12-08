import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Icon from '../components/Icon'
import { useApp } from '../hooks/useAppState'
import { useLive } from '../lib/useLive'
import { db } from '../lib/db'
import { ollamaChat, ollamaPs, ollamaUnload, formatBytes } from '../engine'
import { saveTextFile } from '../fileExport'

const PRESETS = [
  { id: 'precise', name: 'دقيق', icon: 'Target', desc: 'التزام حرفي بالتعليمات — للمهام الحساسة', temperature: 0.15, numCtx: 8192 },
  { id: 'balanced', name: 'متوازن', icon: 'Gauge', desc: 'الوضع الافتراضي المناسب لمعظم الأسئلة', temperature: 0.7, numCtx: 8192 },
  { id: 'creative', name: 'إبداعي', icon: 'Sparkles', desc: 'أفكار وصياغات متنوعة — للكتابة والعصف', temperature: 1.05, numCtx: 8192 },
  { id: 'code', name: 'برمجة', icon: 'Code2', desc: 'سياق أطول وقليل من الإبداع للكود', temperature: 0.25, numCtx: 16384 },
  { id: 'long', name: 'نصوص طويلة', icon: 'Files', desc: 'أقصى سياق لتلخيص المستندات', temperature: 0.5, numCtx: 32768 },
  { id: 'fast', name: 'سريع', icon: 'Zap', desc: 'سياق صغير لاستجابة أسرع على الأجهزة الضعيفة', temperature: 0.7, numCtx: 4096 },
]

const BENCH_PROMPT = 'اشرح باختصار الفرق بين النموذج المحلي والنموذج السحابي في ثلاث نقاط، ثم اكتب دالة بايثون تُعيد مجموع الأعداد الزوجية في قائمة.'

function Card({ children, className = '' }) {
  return <section className={`card p-3.5 ${className}`}>{children}</section>
}

function fmtDate(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return `${d.toLocaleDateString('ar-EG-u-nu-latn', { day: '2-digit', month: '2-digit' })} · ${d.toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' })}`
}

export default function ModelLab() {
  const { ollama, settings, setSettings, pushToast, localReady, conversations, recordActivity } = useApp()
  const navigate = useNavigate()
  const { data: benches, loading: benchesLoading, error: benchesError, refetch: refetchBenches } = useLive('benchmarks', { order: '-at', limit: 40 })

  const [device, setDevice] = useState({ mem: 0, cores: 0 })
  const [loaded, setLoaded] = useState([])
  const [memBusy, setMemBusy] = useState(false)

  const [benchModel, setBenchModel] = useState('')
  const [benchBusy, setBenchBusy] = useState(false)
  const [benchOut, setBenchOut] = useState('')
  const [benchResult, setBenchResult] = useState(null)
  const [benchError, setBenchError] = useState('')
  const [benchSaveState, setBenchSaveState] = useState('')
  const [clearBenchConfirm, setClearBenchConfirm] = useState(false)
  const [clearBenchBusy, setClearBenchBusy] = useState(false)
  const [memError, setMemError] = useState('')

  const [abA, setAbA] = useState('')
  const [abB, setAbB] = useState('')
  const [abPrompt, setAbPrompt] = useState('اكتب فقرة واحدة تشرح فيها فكرة «السياق الطويل» في نماذج اللغة لشخص غير تقني.')
  const [abBusy, setAbBusy] = useState(false)
  const [abResult, setAbResult] = useState(null)
  const [abRunInfo, setAbRunInfo] = useState(null)

  useEffect(() => {
    setDevice({
      mem: Number(navigator.deviceMemory || 0),
      cores: Number(navigator.hardwareConcurrency || 0),
    })
  }, [])

  useEffect(() => {
    if (!benchModel && ollama.models.length) setBenchModel(settings.localModel || ollama.models[0].name)
  }, [ollama.models, benchModel, settings.localModel])

  useEffect(() => {
    if (!abA && ollama.models.length) setAbA(ollama.models[0].name)
    if (!abB && ollama.models.length > 1) setAbB(ollama.models[1].name)
  }, [ollama.models, abA, abB])

  const refreshLoaded = useCallback(async () => {
    setMemBusy(true)
    setMemError('')
    try {
      setLoaded(await ollamaPs())
    } catch (err) {
      setMemError(err?.message || 'تعذّر تحديث حالة الذاكرة')
    } finally {
      setMemBusy(false)
    }
  }, [])

  useEffect(() => { refreshLoaded() }, [refreshLoaded])

  const totalSize = useMemo(() => ollama.models.reduce((s, m) => s + (m.size || 0), 0), [ollama.models])

  const recommendation = useMemo(() => {
    if (!device.mem || !ollama.models.length) return null
    const budget = device.mem * 1e9 * 0.6
    const fits = ollama.models.filter((m) => (m.size || 0) <= budget).sort((a, b) => (b.size || 0) - (a.size || 0))
    return fits[0] || null
  }, [device.mem, ollama.models])

  const fitOf = (size) => {
    if (!device.mem || !size) return { label: 'غير معروف', tone: 'slate' }
    const ratio = size / (device.mem * 1e9)
    if (ratio <= 0.4) return { label: 'خفيف على جهازك', tone: 'emerald' }
    if (ratio <= 0.65) return { label: 'مناسب', tone: 'sky' }
    if (ratio <= 0.9) return { label: 'ثقيل — قد يبطؤ', tone: 'amber' }
    return { label: 'قد لا يعمل', tone: 'rose' }
  }

  const usage = useMemo(() => {
    let local = 0
    let cloud = 0
    let chars = 0
    for (const c of conversations) {
      for (const m of c.messages || []) {
        if (m.role !== 'assistant') continue
        if (m.provider === 'local') local += 1
        else if (m.provider === 'cloud' || m.provider === 'cloudkey') cloud += 1
        chars += String(m.content || '').length
      }
    }
    return { local, cloud, chars, total: local + cloud }
  }, [conversations])

  const runBench = async () => {
    if (!benchModel) { pushToast('اختر نموذجاً محلياً أولاً', 'warn'); return }
    setBenchBusy(true)
    setBenchOut('')
    setBenchResult(null)
    setBenchError('')
    setBenchSaveState('')
    const started = performance.now()
    try {
      const text = await ollamaChat({
        model: benchModel,
        messages: [
          { role: 'system', content: 'أجب بالعربية بدقة وبلا حشو.' },
          { role: 'user', content: BENCH_PROMPT },
        ],
        temperature: 0.2,
        numCtx: 4096,
      })
      const ms = Math.round(performance.now() - started)
      const tokens = Math.max(1, Math.round(text.length / 3))
      const tps = Number((tokens / (ms / 1000)).toFixed(2))
      setBenchOut(text.slice(0, 900))
      setBenchResult({ model: benchModel, ms, chars: text.length, tokens, tps })
      recordActivity({ title: 'قياس نموذج محلي', area: 'مختبر النماذج', status: 'success', detail: 'عبر Ollama فقط' })
      pushToast(`اكتمل القياس المحلي — نحو ${tps} رمز/ثانية (تقديري)`, 'ok')
      try {
        await db.insert('benchmarks', {
          model: benchModel, ms, chars: text.length, tokens, tps,
          at: new Date().toISOString(),
        })
        setBenchSaveState('saved')
        refetchBenches()
      } catch (err) {
        setBenchSaveState('failed')
        pushToast(err?.message || 'اكتمل القياس لكن تعذّر حفظه في السجل', 'warn')
      }
    } catch (err) {
      setBenchError(err?.message || 'تعذّر إكمال القياس')
      recordActivity({ title: 'فشل قياس نموذج محلي', area: 'مختبر النماذج', status: 'error', detail: 'لم يُرسل احتياط سحابي' })
      pushToast(err?.message || 'تعذّر إكمال القياس', 'error')
    } finally {
      setBenchBusy(false)
    }
  }

  const runCompare = async () => {
    if (!abA || !abB) { pushToast('اختر نموذجين للمقارنة', 'warn'); return }
    if (abA === abB) { pushToast('اختر نموذجين مختلفين', 'warn'); return }
    if (!abPrompt.trim()) { pushToast('اكتب سؤال المقارنة', 'warn'); return }
    const temperature = Number(settings.temperature) || 0.7
    const numCtx = Number(settings.numCtx) || 8192
    setAbBusy(true)
    setAbResult(null)
    setAbRunInfo({ models: [abA, abB], prompt: abPrompt.trim(), temperature, numCtx })
    const out = []
    try {
      for (const model of [abA, abB]) {
        const t0 = performance.now()
        try {
          // eslint-disable-next-line no-await-in-loop
          const text = await ollamaChat({
            model,
            messages: [
              { role: 'system', content: 'أجب بالعربية بدقة وبلا حشو.' },
              { role: 'user', content: abPrompt.trim() },
            ],
            temperature,
            numCtx,
          })
          const ms = Math.round(performance.now() - t0)
          out.push({ model, text, ms, ok: true })
        } catch (err) {
          out.push({ model, text: err?.message || 'فشل التشغيل', ms: 0, ok: false })
        }
        setAbResult([...out])
      }
    } finally {
      setAbBusy(false)
      recordActivity({ title: 'مقارنة نموذجين محليين', area: 'مختبر النماذج', status: out.length === 2 && out.every((item) => item.ok) ? 'success' : 'error', detail: 'السؤال نفسه؛ تشغيل متتابع' })
      refreshLoaded()
    }
  }

  const applyPreset = (p) => {
    setSettings({ temperature: p.temperature, numCtx: p.numCtx, preset: p.id })
    pushToast(`طُبّق «${p.name}» — حرارة ${p.temperature} وسياق ${p.numCtx}`, 'ok')
  }

  const exportConfig = async () => {
    try {
      const payload = {
        kind: 'ai-os-model-config',
        exportedAt: new Date().toISOString(),
        settings: {
          provider: settings.provider,
          localModel: settings.localModel,
          temperature: settings.temperature,
          numCtx: settings.numCtx,
          preset: settings.preset,
          fallbackToCloud: settings.fallbackToCloud,
          autoUnloadAfter: settings.autoUnloadAfter,
          showThinking: settings.showThinking,
        },
        installedModels: ollama.models.map((m) => ({ name: m.name, size: m.size })),
      }
      await saveTextFile(JSON.stringify(payload, null, 2), `model-config-${new Date().toISOString().slice(0, 10)}.json`, 'application/json')
      pushToast('تم تنزيل تهيئة النماذج', 'ok')
    } catch (err) {
      pushToast(err?.say || 'تعذّر التصدير', 'error')
    }
  }

  const exportBenchmarks = async () => {
    try {
      const payload = {
        kind: 'ai-os-benchmark-export',
        exportedAt: new Date().toISOString(),
        note: 'يتضمن هذا الملف السجلات التي حمّلها التطبيق فقط (بحد أقصى 40 سجلاً).',
        benchmarks: benches || [],
      }
      await saveTextFile(JSON.stringify(payload, null, 2), `model-benchmarks-${new Date().toISOString().slice(0, 10)}.json`, 'application/json')
      pushToast(`تم تنزيل ${payload.benchmarks.length} من السجلات المعروضة`, 'ok')
    } catch (err) {
      pushToast(err?.message || 'تعذّر تنزيل سجل القياسات', 'error')
    }
  }

  const bestTps = useMemo(() => {
    const list = (benches || []).filter((b) => Number(b.tps) > 0)
    return list.length ? Math.max(...list.map((b) => Number(b.tps))) : 0
  }, [benches])

  const toneCls = {
    emerald: 'text-emerald-300 border-emerald-400/25 bg-emerald-400/10',
    sky: 'text-sky-300 border-sky-400/25 bg-sky-400/10',
    amber: 'text-amber-300 border-amber-400/25 bg-amber-400/10',
    rose: 'text-rose-300 border-rose-400/25 bg-rose-400/10',
    slate: 'text-slate-400 border-white/10 bg-white/[0.03]',
  }

  return (
    <div className="h-full overflow-y-auto scroll-thin">
      <div className="max-w-6xl mx-auto px-3 md:px-6 py-4 pb-[calc(env(safe-area-inset-bottom,0px)+34px)]">

        <div className="flex items-start justify-between gap-3 mb-3">
          <div className="min-w-0">
            <h1 className="text-lg md:text-xl font-extrabold text-white flex items-center gap-2">
              <span className="w-8 h-8 rounded-xl grad-primary flex items-center justify-center shrink-0">
                <Icon name="FlaskConical" size={15} className="text-white" />
              </span>
              مختبر النماذج
            </h1>
            <p className="text-[11px] text-slate-400 mt-1.5">
              قِس سرعة نماذجك وقارنها محلياً عبر Ollama، واضبطها لمهمتك وأدر ذاكرتها.
            </p>
          </div>
          <button onClick={() => navigate('/models')} className="shrink-0 flex items-center gap-1.5 px-2.5 py-2 rounded-xl border border-white/10 bg-white/[0.04] hover:bg-white/[0.08] text-[10.5px] font-semibold text-slate-300">
            <Icon name="HardDrive" size={12} /> مركز النماذج
          </button>
        </div>

        {!localReady && (
          <div className="rounded-2xl border border-amber-400/25 bg-amber-400/[0.07] p-3 mb-3 flex items-start gap-2">
            <Icon name="AlertTriangle" size={14} className="text-amber-300 shrink-0 mt-0.5" />
            <div className="flex-1 min-w-0">
              <p className="text-[11.5px] font-bold text-amber-100">القياس والمقارنة يحتاجان Ollama متصلاً</p>
              <p className="text-[10px] text-amber-200/80 mt-0.5 leading-relaxed">شغّل Ollama أو استخدم جسر التحكم ثم أعد الفحص. الإعدادات الجاهزة تعمل الآن فوراً.</p>
            </div>
            <button onClick={() => navigate('/status')} className="shrink-0 text-[10px] font-semibold px-2 py-1 rounded-lg bg-amber-400/20 text-amber-100">التشخيص</button>
          </div>
        )}

        <div className="grid lg:grid-cols-3 gap-3">
          <div className="lg:col-span-2 space-y-3">
            <Card>
              <div className="flex flex-wrap items-center gap-2 mb-2">
                <h2 className="text-[12px] font-bold text-slate-100 flex items-center gap-1.5">
                  <Icon name="Gauge" size={13} className="text-emerald-300" /> قياس سرعة النموذج
                </h2>
                <span className="chip">سؤال قياسي موحّد</span>
                <div className="flex-1" />
                <button onClick={refreshLoaded} disabled={memBusy} aria-label="تحديث قائمة النماذج المحمّلة في الذاكرة" className="text-[10px] text-slate-400 hover:text-slate-200 flex items-center gap-1 disabled:opacity-50">
                  <Icon name="RefreshCw" size={10} className={memBusy ? 'animate-spin' : ''} /> تحديث
                </button>
              </div>
              <div className="flex flex-col sm:flex-row gap-1.5">
                <select
                  value={benchModel}
                  onChange={(e) => setBenchModel(e.target.value)}
                  aria-label="اختر النموذج المحلي لقياس السرعة"
                  className="field rounded-lg px-2.5 py-2 text-[11.5px] text-slate-100 bg-[#060A13] outline-none ltr flex-1"
                  dir="ltr"
                >
                  <option value="" className="bg-slate-900">— اختر نموذجاً —</option>
                  {ollama.models.map((m) => (
                    <option key={m.name} value={m.name} className="bg-slate-900">{m.name} · {formatBytes(m.size)}</option>
                  ))}
                </select>
                <button
                  onClick={runBench}
                  disabled={benchBusy || !benchModel || !ollama.models.length}
                  aria-busy={benchBusy}
                  className="btn-primary text-white text-[11.5px] font-semibold px-3 py-2 rounded-lg flex items-center justify-center gap-1.5 disabled:opacity-40"
                >
                  {benchBusy ? <Icon name="Loader2" size={12} className="animate-spin" /> : <Icon name="Play" size={12} />}
                  {benchBusy ? 'جارٍ القياس…' : 'ابدأ القياس'}
                </button>
              </div>
              <p className="text-[9.5px] text-slate-500 mt-1.5 leading-relaxed">
                يُرسل نص اختبار ثابتاً إلى Ollama المحلي ويقيس الزمن الكلي. عدد الرموز والرموز/ث تقديريان (نحو ٣ أحرف لكل رمز) وليسا عدّاداً دقيقاً أو متوسطاً. هذا القياس لا يستخدم fallback سحابياً ولا يرسل نص الاختبار لمزوّد خارجي.
              </p>

              {benchBusy && <p className="mt-2 text-[10px] text-sky-300" role="status" aria-live="polite">جارٍ تشغيل الاختبار على {benchModel} محلياً…</p>}
              {!!benchError && <p className="mt-2 text-[10px] text-rose-300" role="alert">فشل القياس: {benchError}</p>}
              {benchResult && (
                <div className="mt-2 rounded-lg border border-emerald-400/20 bg-emerald-400/[0.05] p-2" role="status" aria-live="polite">
                  <p className="text-[10px] text-emerald-200 font-semibold">اكتمل القياس — {benchResult.model}</p>
                  <p className="text-[9.5px] text-slate-300 mt-0.5">الزمن الكلي: {(benchResult.ms / 1000).toFixed(2)}ث · {benchResult.chars} حرفاً · نحو {benchResult.tps} رمز/ث (تقديري)</p>
                  <p className={`text-[9px] mt-1 ${benchSaveState === 'failed' ? 'text-amber-300' : 'text-slate-500'}`}>
                    {benchSaveState === 'saved' ? 'حُفظ سجل القياس منفصلاً عن النتيجة المعروضة.' : benchSaveState === 'failed' ? 'النتيجة ظاهرة، لكن لم تُحفظ في السجل.' : 'جارٍ حفظ سجل القياس…'}
                  </p>
                  <button onClick={() => { setBenchResult(null); setBenchOut(''); setBenchError(''); setBenchSaveState('') }} className="mt-1 text-[9px] text-slate-400 hover:text-slate-200" aria-label="مسح نتيجة القياس الظاهرة فقط دون حذف سجل القياسات">مسح النتيجة الظاهرة فقط</button>
                </div>
              )}

              {!!benchOut && (
                <div className="mt-2 rounded-xl border border-white/[0.07] bg-[#04060C] p-2">
                  <p className="text-[9.5px] text-slate-500 mb-1">عيّنة من رد النموذج:</p>
                  <pre className="codeblock text-[10.5px] text-slate-300 whitespace-pre-wrap max-h-[140px] overflow-y-auto scroll-thin" dir="auto">{benchOut}</pre>
                </div>
              )}

              {(benches || []).length > 0 && (
                <div className="mt-2.5">
                  <p className="section-label mb-1.5">آخر القياسات المعروضة (بحد أقصى ٦ من آخر ٤٠ سجلاً)</p>
                  <p className="text-[9px] text-slate-500 mb-1.5">القائمة محصورة في أحدث ٤٠ سجلاً المحمّلة من التطبيق؛ مسح السجل أدناه يحذف هذه السجلات المحمّلة فقط، ولا يعني حذف سجل أقدم غير معروض.</p>
                  <button onClick={exportBenchmarks} className="mb-1.5 inline-flex items-center gap-1 rounded-lg border border-indigo-400/25 bg-indigo-500/10 px-2 py-1 text-[9.5px] text-indigo-200 hover:bg-indigo-500/20" aria-label={`تنزيل السجلات المحمّلة وعددها ${benches.length} بصيغة JSON`}>
                    <Icon name="Download" size={10} /> تنزيل السجل المعروض ({benches.length})
                  </button>
                  <div className="space-y-1">
                    {(benches || []).slice(0, 6).map((b) => (
                      <div key={b.id} className="flex items-center gap-2 px-2 py-1.5 rounded-lg bg-white/[0.025] border border-white/[0.05]">
                        <Icon name="Cpu" size={10} className="text-indigo-300 shrink-0" />
                        <span className="text-[10.5px] text-slate-200 truncate ltr flex-1 text-right" dir="ltr">{b.model}</span>
                        <span className="text-[9.5px] text-emerald-300 shrink-0">≈ {b.tps} رمز/ث</span>
                        <span className="text-[9.5px] text-slate-500 shrink-0">{(Number(b.ms) / 1000).toFixed(1)}ث</span>
                        <span className="text-[9px] text-slate-600 shrink-0 w-[74px] text-left">{fmtDate(b.at)}</span>
                      </div>
                    ))}
                  </div>
                  {bestTps > 0 && (
                    <p className="text-[9.5px] text-slate-500 mt-1.5">
                      أعلى سرعة تقديرية محفوظة ضمن السجلات المحمّلة: <span className="text-emerald-300 font-semibold">≈ {bestTps} رمز/ثانية</span>؛ ليست متوسطاً ولا حكماً عاماً على الأداء.
                    </p>
                  )}
                  {clearBenchConfirm ? (
                    <div className="mt-2 rounded-lg border border-rose-400/20 bg-rose-500/[0.06] p-2" role="group" aria-label="تأكيد مسح السجلات المحمّلة">
                      <p className="text-[9.5px] text-rose-200">تأكيد حذف {benches.length} سجلاً محمّلاً (حتى ٤٠)؟ لا يمكن التراجع عن الحذف.</p>
                      <div className="flex gap-2 mt-1.5">
                        <button disabled={clearBenchBusy} onClick={async () => {
                          setClearBenchBusy(true)
                          try {
                            for (const b of benches) await db.delete('benchmarks', b.id)
                            setClearBenchConfirm(false)
                            await refetchBenches()
                            pushToast('حُذفت سجلات القياس المحمّلة', 'ok')
                          } catch (err) {
                            pushToast(err?.message || 'تعذّر حذف كل السجلات المحمّلة', 'error')
                            refetchBenches()
                          } finally { setClearBenchBusy(false) }
                        }} className="text-[9.5px] text-rose-200 disabled:opacity-50" aria-busy={clearBenchBusy}>{clearBenchBusy ? 'جارٍ الحذف…' : 'تأكيد المسح'}</button>
                        <button disabled={clearBenchBusy} onClick={() => setClearBenchConfirm(false)} className="text-[9.5px] text-slate-400">إلغاء</button>
                      </div>
                    </div>
                  ) : (
                    <button
                      onClick={() => setClearBenchConfirm(true)}
                      className="mt-1.5 text-[9.5px] text-slate-500 hover:text-rose-300"
                      aria-label={`مسح السجلات المحمّلة وعددها ${benches.length}، بحد أقصى ٤٠`}
                    >
                      مسح السجلات المحمّلة ({benches.length})
                    </button>
                  )}
                </div>
              )}
              {benchesLoading && <p className="mt-2 text-[9.5px] text-slate-400" role="status" aria-live="polite">جارٍ تحميل سجل القياسات…</p>}
              {!!benchesError && <div className="mt-2" role="alert"><p className="text-[9.5px] text-rose-300">تعذّر تحميل سجل القياسات: {benchesError.message || 'خطأ غير معروف'}</p><button onClick={refetchBenches} className="text-[9px] text-sky-300 mt-1">إعادة المحاولة</button></div>}
              {!benchesLoading && !benchesError && !(benches || []).length && <p className="mt-2 text-[9.5px] text-slate-500">لا توجد سجلات قياس محفوظة بعد. نتيجة القياس الحالية تُعرض مستقلة عن السجل.</p>}
            </Card>

            <Card>
              <h2 className="text-[12px] font-bold text-slate-100 mb-2 flex items-center gap-1.5">
                <Icon name="GitCompare" size={13} className="text-sky-300" /> مقارنة نموذجين على نفس السؤال
              </h2>
              <p className="text-[9.5px] text-slate-500 mb-1.5">يُشغّل أ أولاً ثم ب بالتتابع، وليس بالتوازي. النتيجة تقيس زمن الرد الكامل وتقديراً بسيطاً للسرعة؛ لا تقيس جودة الإجابة ولا تقارن تكلفة السحابة أو حصصها. لا تُحفظ المقارنة في سجل القياسات.</p>
              <div className="grid grid-cols-2 gap-1.5 mb-1.5">
                <select value={abA} onChange={(e) => setAbA(e.target.value)} aria-label="النموذج أ، يُشغّل أولاً" className="field rounded-lg px-2 py-1.5 text-[10.5px] text-slate-100 bg-[#060A13] outline-none ltr" dir="ltr">
                  <option value="" className="bg-slate-900">النموذج أ</option>
                  {ollama.models.map((m) => <option key={m.name} value={m.name} className="bg-slate-900">{m.name}</option>)}
                </select>
                <select value={abB} onChange={(e) => setAbB(e.target.value)} aria-label="النموذج ب، يُشغّل ثانياً" className="field rounded-lg px-2 py-1.5 text-[10.5px] text-slate-100 bg-[#060A13] outline-none ltr" dir="ltr">
                  <option value="" className="bg-slate-900">النموذج ب</option>
                  {ollama.models.map((m) => <option key={m.name} value={m.name} className="bg-slate-900">{m.name}</option>)}
                </select>
              </div>
              <textarea
                value={abPrompt}
                onChange={(e) => setAbPrompt(e.target.value)}
                aria-label="نص سؤال المقارنة، يُرسل للنموذجين المحليين بالترتيب"
                rows={2}
                className="field rounded-lg px-2.5 py-2 w-full text-[11.5px] text-slate-100 outline-none resize-none scroll-thin"
                placeholder="سؤال المقارنة…"
                dir="auto"
              />
              <button
                onClick={runCompare}
                disabled={abBusy || ollama.models.length < 2}
                aria-busy={abBusy}
                className="mt-1.5 w-full btn-primary text-white text-[11.5px] font-semibold py-2 rounded-lg disabled:opacity-40 flex items-center justify-center gap-1.5"
              >
                {abBusy ? <Icon name="Loader2" size={12} className="animate-spin" /> : <Icon name="GitCompare" size={12} />}
                {abBusy ? 'جارٍ التشغيل بالتتابع…' : ollama.models.length < 2 ? 'تحتاج نموذجين مثبّتين' : 'شغّل المقارنة'}
              </button>

              {abBusy && <p className="mt-1.5 text-[9.5px] text-sky-300" role="status" aria-live="polite">جارٍ التشغيل محلياً بالتتابع: {abRunInfo?.models?.[abResult?.length || 0] || abA}…</p>}
              {!!abRunInfo && (
                <div className="mt-2 rounded-lg border border-white/[0.06] bg-white/[0.02] p-2" aria-label="إعدادات تشغيل المقارنة">
                  <p className="text-[9px] text-slate-400">ترتيب التشغيل: أ ثم ب · الحرارة: {abRunInfo.temperature} · السياق: {abRunInfo.numCtx.toLocaleString('en-US')} رمز · محلي عبر Ollama فقط، بلا fallback سحابي.</p>
                  <p className="text-[9px] text-slate-500 mt-1">السؤال المستخدم:</p>
                  <p className="text-[9.5px] text-slate-300 whitespace-pre-wrap" dir="auto">{abRunInfo.prompt}</p>
                </div>
              )}

              {!!abResult?.length && (
                <div className="grid sm:grid-cols-2 gap-2 mt-2" aria-live="polite" aria-busy={abBusy}>
                  {abResult.map((r) => (
                    <div key={r.model} className={`rounded-xl border p-2 ${r.ok ? 'border-white/[0.08] bg-white/[0.025]' : 'border-rose-400/25 bg-rose-500/[0.07]'}`}>
                      <div className="flex items-center gap-1.5 mb-1">
                        <Icon name="Cpu" size={10} className="text-indigo-300 shrink-0" />
                        <span className="text-[10px] text-slate-200 truncate ltr flex-1" dir="ltr">{r.model}</span>
                        <span className="text-[9px] text-slate-500 shrink-0">{r.ms ? `${(r.ms / 1000).toFixed(1)}ث · ≈${(Math.max(1, Math.round(r.text.length / 3)) / (r.ms / 1000)).toFixed(1)} رمز/ث` : 'فشل'}</span>
                      </div>
                      {!r.ok && <p className="text-[9px] text-rose-300" role="alert">تعذّر تشغيل هذا النموذج.</p>}
                      <pre className="codeblock text-[10px] text-slate-300 whitespace-pre-wrap max-h-[180px] overflow-y-auto scroll-thin" dir="auto">{r.text}</pre>
                    </div>
                  ))}
                  {abResult.length === 2 && abResult.every((r) => r.ok) && (
                    <div className="sm:col-span-2">
                      <p className="text-[10px] text-slate-400">
                        الأسرع: <span className="text-emerald-300 font-semibold" dir="ltr">{[...abResult].sort((a, b) => a.ms - b.ms)[0].model}</span>
                        {' '}· الأطول رداً: <span className="text-sky-300 font-semibold" dir="ltr">{[...abResult].sort((a, b) => b.text.length - a.text.length)[0].model}</span>
                      </p>
                    </div>
                  )}
                  {!abBusy && <button onClick={() => { setAbResult(null); setAbRunInfo(null) }} className="sm:col-span-2 text-[9px] text-slate-400 hover:text-slate-200 text-right" aria-label="مسح نتائج المقارنة الظاهرة فقط">مسح نتائج المقارنة الظاهرة</button>}
                </div>
              )}
            </Card>

            <Card>
              <h2 className="text-[12px] font-bold text-slate-100 mb-2 flex items-center gap-1.5">
                <Icon name="Sliders" size={13} className="text-violet-300" /> ضبط جاهز حسب المهمة
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                {PRESETS.map((p) => {
                  const on = settings.preset === p.id
                  return (
                    <button
                      key={p.id}
                      onClick={() => applyPreset(p)}
                      className={`text-right p-2 rounded-xl border transition-all ${on ? 'border-violet-400/45 bg-violet-500/[0.14]' : 'border-white/[0.07] hover:bg-white/[0.05]'}`}
                    >
                      <span className="flex items-center gap-1.5 mb-0.5">
                        <Icon name={p.icon} size={11} className={on ? 'text-violet-300' : 'text-slate-400'} />
                        <span className="text-[11px] font-bold text-slate-100">{p.name}</span>
                        {on && <Icon name="Check" size={10} className="text-violet-300 ms-auto" />}
                      </span>
                      <span className="block text-[9px] text-slate-500 leading-relaxed">{p.desc}</span>
                    </button>
                  )
                })}
              </div>
              <p className="text-[9.5px] text-slate-500 mt-2 leading-relaxed">
                الحرارة الحالية <span className="text-slate-300">{Number(settings.temperature || 0).toFixed(2)}</span> · السياق <span className="text-slate-300">{Number(settings.numCtx || 0).toLocaleString('en-US')}</span> رمز. تُطبّق على كل رد محلي.
              </p>
            </Card>
          </div>

          <div className="space-y-3">
            <Card>
              <h2 className="text-[12px] font-bold text-slate-100 mb-2 flex items-center gap-1.5">
                <Icon name="Cpu" size={13} className="text-indigo-300" /> جهازك والنماذج المناسبة
              </h2>
              <div className="space-y-1 mb-2">
                <div className="flex items-center justify-between text-[10.5px]">
                  <span className="text-slate-400">ذاكرة الجهاز</span>
                  <span className="text-slate-200 font-semibold">{device.mem ? `${device.mem} ج.ب` : 'غير متاحة للمتصفح'}</span>
                </div>
                <div className="flex items-center justify-between text-[10.5px]">
                  <span className="text-slate-400">أنوية المعالج</span>
                  <span className="text-slate-200 font-semibold">{device.cores || '—'}</span>
                </div>
                <div className="flex items-center justify-between text-[10.5px]">
                  <span className="text-slate-400">إجمالي النماذج المثبّتة</span>
                  <span className="text-slate-200 font-semibold">{formatBytes(totalSize)}</span>
                </div>
              </div>

              {recommendation ? (
                <div className="rounded-xl border border-emerald-400/25 bg-emerald-400/[0.07] p-2">
                  <p className="text-[9.5px] text-emerald-200/80 mb-0.5">الأنسب لجهازك</p>
                  <p className="text-[11.5px] font-bold text-emerald-100 ltr text-right truncate" dir="ltr">{recommendation.name}</p>
                  <button
                    onClick={() => { setSettings({ provider: 'local', localModel: recommendation.name }); pushToast(`اعتمدت ${recommendation.name}`, 'ok') }}
                    className="mt-1.5 w-full text-[10.5px] font-semibold text-white btn-primary py-1.5 rounded-lg"
                  >
                    اعتمده كنموذج افتراضي
                  </button>
                </div>
              ) : (
                <p className="text-[10px] text-slate-500 leading-relaxed">
                  {device.mem ? 'لا نموذج مثبّت يتناسب مع ذاكرة جهازك — ابدأ بنموذج صغير من مركز النماذج.' : 'المتصفح لا يكشف ذاكرة الجهاز هنا — التوصية تعمل تلقائياً على Chrome.'}
                </p>
              )}

              {ollama.models.length > 0 && (
                <div className="mt-2 space-y-1">
                  {ollama.models.slice(0, 5).map((m) => {
                    const f = fitOf(m.size)
                    return (
                      <div key={m.name} className="flex items-center gap-1.5">
                        <span className="text-[10px] text-slate-300 truncate ltr flex-1 text-right" dir="ltr">{m.name}</span>
                        <span className={`text-[8.5px] px-1 py-0.5 rounded border shrink-0 ${toneCls[f.tone]}`}>{f.label}</span>
                      </div>
                    )
                  })}
                </div>
              )}
            </Card>

            <Card>
              <div className="flex items-center gap-2 mb-2">
                <h2 className="text-[12px] font-bold text-slate-100 flex items-center gap-1.5">
                  <Icon name="Database" size={13} className="text-amber-300" /> الذاكرة المشغولة
                </h2>
                <button onClick={refreshLoaded} disabled={memBusy} aria-label="تحديث النماذج المحمّلة في الذاكرة" className="ms-auto text-slate-500 hover:text-slate-200 p-1 disabled:opacity-50">
                  <Icon name="RefreshCw" size={11} className={memBusy ? 'animate-spin' : ''} />
                </button>
              </div>
              {memBusy && loaded.length === 0 ? (
                <p className="text-[10px] text-slate-400" role="status" aria-live="polite">جارٍ فحص النماذج المحمّلة…</p>
              ) : memError ? (
                <div role="alert"><p className="text-[10px] text-rose-300">{memError}</p><button onClick={refreshLoaded} className="text-[9px] text-sky-300 mt-1">إعادة المحاولة</button></div>
              ) : loaded.length === 0 ? (
                <p className="text-[10px] text-slate-500">لا نماذج محمّلة في الذاكرة الآن.</p>
              ) : (
                <div className="space-y-1">
                  {loaded.map((l) => (
                    <div key={l.name} className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg bg-white/[0.025] border border-white/[0.05]">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 dot-live shrink-0" />
                      <span className="text-[10px] text-slate-200 truncate ltr flex-1 text-right" dir="ltr">{l.name}</span>
                      <span className="text-[9px] text-slate-500 shrink-0">{formatBytes(l.size)}</span>
                      <button
                        onClick={async () => { const ok = await ollamaUnload(l.name); pushToast(ok ? 'حُرّر من الذاكرة' : 'تعذّر التحرير', ok ? 'ok' : 'warn'); refreshLoaded() }}
                        className="p-1 rounded text-slate-500 hover:text-amber-300 shrink-0"
                        title="تحرير من الذاكرة"
                        aria-label={`تحرير ${l.name} من الذاكرة`}
                      >
                        <Icon name="Power" size={11} />
                      </button>
                    </div>
                  ))}
                  <button
                    onClick={async () => {
                      for (const l of loaded) { try { await ollamaUnload(l.name) } catch { /* تجاهل */ } }
                      pushToast('حُرّرت كل النماذج من الذاكرة', 'ok')
                      refreshLoaded()
                    }}
                    className="w-full mt-1 text-[10px] font-semibold text-amber-200 border border-amber-400/25 bg-amber-400/10 hover:bg-amber-400/20 py-1.5 rounded-lg"
                    aria-label="تحرير كل النماذج المحمّلة من الذاكرة"
                  >
                    تحرير الكل
                  </button>
                </div>
              )}
            </Card>

            <Card>
              <h2 className="text-[12px] font-bold text-slate-100 mb-2 flex items-center gap-1.5">
                <Icon name="ShieldCheck" size={13} className="text-emerald-300" /> صلابة التشغيل
              </h2>
              <button
                onClick={() => setSettings({ fallbackToCloud: settings.fallbackToCloud === false })}
                aria-pressed={settings.fallbackToCloud === true}
                className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg border border-white/[0.07] hover:bg-white/[0.04] mb-1.5"
              >
                <span className="flex items-center gap-1.5 text-[10.5px] text-slate-200">
                  <Icon name="Cloud" size={11} className="text-sky-300" /> إكمال الرد سحابياً عند فشل المحلي
                </span>
                <span className={`rounded-full p-0.5 transition-colors ${settings.fallbackToCloud === true ? 'bg-emerald-500/70' : 'bg-slate-700'}`} style={{ width: 34, height: 18 }}>
                  <span className={`block w-3.5 h-3.5 rounded-full bg-white transition-transform ${settings.fallbackToCloud === true ? '-translate-x-3.5' : 'translate-x-0'}`} />
                </span>
              </button>
              <p className="px-2 text-[9px] leading-relaxed text-slate-500">هذا الاحتياط للمحادثات العادية فقط: إذا فشل المحلي وكان نموذج سحابي مضبوطًا (بمفتاحك أو Pollinations)، فقد يُرسل التطبيق سياق المحادثة تلقائيًا إلى ذلك المزود عند تفعيل الخيار. تفعيل المفتاح موافقة مسبقة على هذا الإرسال وقد يستهلك اعتمادات المشروع. القياس والمقارنة أعلاه لا يستخدمان الاحتياط ولا يرسلان نص الاختبار سحابياً.</p>
              <button
                onClick={() => setSettings({ autoUnloadAfter: !settings.autoUnloadAfter })}
                aria-pressed={!!settings.autoUnloadAfter}
                className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg border border-white/[0.07] hover:bg-white/[0.04]"
              >
                <span className="flex items-center gap-1.5 text-[10.5px] text-slate-200">
                  <Icon name="Power" size={11} className="text-amber-300" /> تحرير النموذج من الرام بعد كل رد
                </span>
                <span className={`rounded-full p-0.5 transition-colors ${settings.autoUnloadAfter ? 'bg-amber-500/70' : 'bg-slate-700'}`} style={{ width: 34, height: 18 }}>
                  <span className={`block w-3.5 h-3.5 rounded-full bg-white transition-transform ${settings.autoUnloadAfter ? '-translate-x-3.5' : 'translate-x-0'}`} />
                </span>
              </button>
              <p className="text-[9px] text-slate-500 mt-1.5 leading-relaxed">
                التحرير بعد كل رد يوفر الذاكرة لكنه يُبطئ الرد التالي (إعادة تحميل النموذج).
              </p>
              <button onClick={exportConfig} className="w-full mt-2 text-[10.5px] font-semibold text-indigo-200 border border-indigo-400/25 bg-indigo-500/10 hover:bg-indigo-500/20 py-1.5 rounded-lg flex items-center justify-center gap-1.5">
                <Icon name="Download" size={11} /> تصدير تهيئة النماذج
              </button>
            </Card>

            <Card>
              <h2 className="text-[12px] font-bold text-slate-100 mb-2 flex items-center gap-1.5">
                <Icon name="BarChart3" size={13} className="text-rose-300" /> استخدامك الفعلي
              </h2>
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-xl border border-white/[0.07] bg-white/[0.025] px-2 py-1.5">
                  <p className="text-[9px] text-slate-500">ردود محلية</p>
                  <p className="text-[14px] font-extrabold text-emerald-300 leading-none">{usage.local}</p>
                </div>
                <div className="rounded-xl border border-white/[0.07] bg-white/[0.025] px-2 py-1.5">
                  <p className="text-[9px] text-slate-500">ردود سحابية</p>
                  <p className="text-[14px] font-extrabold text-sky-300 leading-none">{usage.cloud}</p>
                </div>
                <div className="rounded-xl border border-white/[0.07] bg-white/[0.025] px-2 py-1.5">
                  <p className="text-[9px] text-slate-500">حروف مولّدة</p>
                  <p className="text-[14px] font-extrabold text-slate-200 leading-none">{usage.chars > 1000 ? `${Math.round(usage.chars / 1000)}k` : usage.chars}</p>
                </div>
                <div className="rounded-xl border border-white/[0.07] bg-white/[0.025] px-2 py-1.5">
                  <p className="text-[9px] text-slate-500">الاستقلال المحلي</p>
                  <p className="text-[14px] font-extrabold text-violet-300 leading-none">{usage.total ? `${Math.round((usage.local / usage.total) * 100)}%` : '—'}</p>
                </div>
              </div>
              <div className="bar mt-2">
                <span style={{ width: `${usage.total ? Math.max(2, Math.round((usage.local / usage.total) * 100)) : 0}%` }} />
              </div>
              <p className="text-[9px] text-slate-500 mt-1.5 leading-relaxed">
                تُحسب من محادثاتك المحفوظة. الردود القديمة قبل هذا التحديث لا تحمل وسم المزوّد، لذلك قد تظهر النسبة أقل من الحقيقة.
              </p>
            </Card>
          </div>
        </div>
      </div>
    </div>
  )
}
