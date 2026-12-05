import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import Icon from './Icon'
import { useApp } from '../hooks/useAppState'
import { CLOUD_PROFILES, CLOUD_PROVIDERS, findCloudProvider, keyedCloudCheck } from '../engine'
import { listManusModels } from '../lib/manus-api'
import { clearProviderKey, readProviderKey, writeProviderKey } from '../lib/provider-key-store'
import { assessModel, loadCachedDeviceProfile, deviceKnown, FIT_TIERS } from '../lib/deviceProfile'
import { saveTextFile } from '../fileExport'

const BACKUP_SENSITIVE = /(token|sb-|pin_hash|bridge-token)/i
function collectBackupData() {
  const data = {}
  for (let i = 0; i < localStorage.length; i += 1) {
    const k = localStorage.key(i)
    if (!k || !k.startsWith('aios_') || BACKUP_SENSITIVE.test(k)) continue
    try { data[k] = JSON.parse(localStorage.getItem(k)) } catch { data[k] = localStorage.getItem(k) }
  }
  return data
}

function Coach({ title, steps }) {
  return (
    <div className="rounded-xl border border-white/[0.07] bg-[#060A13]/70 p-3">
      <p className="text-[11px] font-semibold text-slate-300 mb-2 flex items-center gap-1.5">
        <Icon name="Terminal" size={12} className="text-indigo-300" /> {title}
      </p>
      <ol className="space-y-1.5">
        {steps.map((s, i) => (
          <li key={i} className="text-[10.5px] text-slate-400 leading-relaxed flex gap-1.5">
            <span className="text-indigo-400 font-bold shrink-0">{i + 1}.</span>
            <span className="flex-1">{s.before}<code className="inline font-mono text-[10px] text-indigo-200 bg-indigo-500/10 px-1 py-0.5 rounded ltr">{s.code}</code>{s.after}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}

export default function SettingsModal({ open, onClose }) {
  const { settings, setSettings, ollama, refreshOllama, localReady, pushToast, lessons, addLesson, removeLesson } = useApp()
  const [checking, setChecking] = useState(false)
  const [lessonDraft, setLessonDraft] = useState('')
  const [keyCheck, setKeyCheck] = useState(null)
  const [keyBusy, setKeyBusy] = useState(false)
  const [keyDraft, setKeyDraft] = useState('')
  const [providerKeyPresent, setProviderKeyPresent] = useState(false)
  const [manusModels, setManusModels] = useState([])
  const [manusBusy, setManusBusy] = useState(false)
  const [manusError, setManusError] = useState('')
  const navigate = useNavigate()
  const deviceProfile = loadCachedDeviceProfile()
  const localFit = (() => {
    if (!settings.localModel || !deviceKnown(deviceProfile)) return null
    const meta = (ollama.models || []).find((m) => m.name === settings.localModel) || { name: settings.localModel }
    return assessModel(meta, deviceProfile, { numCtx: settings.numCtx })
  })()
  const backupInputRef = useRef(null)
  const exportBackup = async () => {
    const data = collectBackupData()
    const payload = { app: 'AIOS-BACKUP', version: 1, exportedAt: new Date().toISOString(), data }
    await saveTextFile(JSON.stringify(payload, null, 2), `aios-backup-${new Date().toISOString().slice(0, 10)}.json`, 'application/json;charset=utf-8')
    pushToast(`نُزّل النسخ الاحتياطي (${Object.keys(data).length} مفتاح محلي — دون أي رموز أو مفاتيح)`, 'ok')
  }
  const importBackup = async (file) => {
    try {
      const text = await file.text()
      const parsed = JSON.parse(text)
      if (parsed?.app !== 'AIOS-BACKUP' || !parsed?.data || typeof parsed.data !== 'object') {
        pushToast('ملف النسخ الاحتياطي غير صالح', 'error')
        return
      }
      const keys = Object.keys(parsed.data).filter((k) => k.startsWith('aios_') && !BACKUP_SENSITIVE.test(k))
      if (!keys.length) { pushToast('لا بيانات قابلة للاستيراد في الملف', 'warn'); return }
      if (!window.confirm(`استيراد النسخ الاحتياطي سيستبدل ${keys.length} إعدادًا محليًا حاليًا (الإعدادات، التعليم، التفضيلات…). البيانات السحابية لا تتأثر. متابعة؟`)) return
      for (const k of keys) {
        const v = parsed.data[k]
        localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v))
      }
      pushToast('استُورد النسخ الاحتياطي — يعاد تحميل التطبيق الآن', 'ok')
      setTimeout(() => window.location.reload(), 700)
    } catch {
      pushToast('تعذّر قراءة ملف النسخ الاحتياطي', 'error')
    }
  }

  useEffect(() => {
    if (!open || settings.provider !== 'cloud') return undefined
    let cancelled = false
    setManusBusy(true)
    setManusError('')
    listManusModels()
      .then((models) => {
        if (cancelled) return
        setManusModels(models)
        if (models.length && !models.some((model) => model.id === settings.cloudModel)) {
          setSettings({ cloudModel: models[0].id })
        }
      })
      .catch((error) => {
        if (!cancelled) setManusError(error?.message || 'تعذّر جلب كتالوج Manus.')
      })
      .finally(() => { if (!cancelled) setManusBusy(false) })
    return () => { cancelled = true }
  }, [open, settings.provider, setSettings])

  useEffect(() => {
    const providerId = settings.cloudProvider || 'openrouter'
    setProviderKeyPresent(!!readProviderKey(providerId))
    setKeyDraft('')
    setKeyCheck(null)
  }, [open, settings.cloudProvider])

  if (!open) return null
  const mount = document.getElementById('app-shell') || document.body
  const cloudProvider = findCloudProvider(settings.cloudProvider)
  const freshCloudModels = keyCheck?.ok && keyCheck.models?.length ? keyCheck.models : null
  const cloudModelIds = freshCloudModels || []

  const check = async () => {
    setChecking(true)
    const models = await refreshOllama()
    setChecking(false)
    pushToast(models.length ? `Ollama متصل — ${models.length} نموذج` : 'Ollama غير متصل', models.length ? 'ok' : 'warn')
  }

  const isLocal = settings.provider === 'local'

  return createPortal(
    <div
      className="fixed inset-0 z-[75] bg-black/75 backdrop-blur-sm flex items-end md:items-center justify-center p-0 md:p-6 anim-fade"
      style={{ height: 'var(--visual-height, 100dvh)' }}
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl glass rounded-t-3xl md:rounded-3xl overflow-hidden flex flex-col anim-pop"
        style={{ maxHeight: 'calc(var(--visual-height, 100dvh) - 1rem)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="shrink-0 flex items-center justify-between px-4 py-3 border-b border-white/[0.07]">
          <div className="flex items-center gap-2">
            <Icon name="Sliders" size={16} className="text-indigo-300" />
            <h2 className="text-[13.5px] font-bold text-white">الإعدادات المتقدمة</h2>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.07]">
            <Icon name="X" size={16} />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto scroll-thin p-4 space-y-3.5 pb-[calc(env(safe-area-inset-bottom,0px)+18px)]">
          {/* الهوية والمظهر */}
          <section className="rounded-2xl border border-white/[0.07] bg-white/[0.025] p-3.5">
            <h3 className="text-[12px] font-bold text-slate-200 mb-2.5 flex items-center gap-1.5">
              <Icon name="Palette" size={13} className="text-indigo-300" /> الهوية والمظهر
            </h3>
            <label className="block text-[10.5px] text-slate-400 mb-1">اسمك — يخاطبك به المساعد</label>
            <input
              value={settings.userName || ''}
              onChange={(e) => setSettings({ userName: e.target.value.slice(0, 40) })}
              placeholder="مثال: أحمد"
              className="field rounded-lg px-2.5 py-2 w-full text-[11.5px] text-slate-100 outline-none mb-2.5"
            />

            <label className="block text-[10.5px] text-slate-400 mb-1">لون التمييز</label>
            <div className="flex flex-wrap gap-1.5 mb-2.5">
              {[
                { id: 'blue', label: 'أزرق', cls: 'bg-blue-500' },
                { id: 'violet', label: 'بنفسجي', cls: 'bg-violet-500' },
                { id: 'emerald', label: 'زمردي', cls: 'bg-emerald-500' },
                { id: 'amber', label: 'عنبري', cls: 'bg-amber-500' },
                { id: 'rose', label: 'وردي', cls: 'bg-rose-500' },
              ].map((a) => {
                const on = (settings.accent || 'blue') === a.id
                return (
                  <button
                    key={a.id}
                    onClick={() => setSettings({ accent: a.id })}
                    className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg border text-[10.5px] transition-all ${on ? 'border-white/25 bg-white/[0.09] text-white' : 'border-white/[0.07] text-slate-400 hover:bg-white/[0.05]'}`}
                  >
                    <span className={`w-3 h-3 rounded-full ${a.cls}`} />
                    {a.label}
                    {on && <Icon name="Check" size={10} />}
                  </button>
                )
              })}
            </div>

            <div className="space-y-1.5">
              <button
                onClick={() => setSettings({ density: settings.density === 'compact' ? 'comfortable' : 'compact' })}
                className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg border border-white/[0.07] hover:bg-white/[0.04] transition-colors"
              >
                <span className="flex items-center gap-1.5 text-[11px] text-slate-200">
                  <Icon name="Type" size={12} className="text-sky-300" /> عرض مضغوط للنصوص الطويلة
                </span>
                <span className={`rounded-full p-0.5 transition-colors ${settings.density === 'compact' ? 'bg-sky-500/70' : 'bg-slate-700'}`} style={{ width: 34, height: 18 }}>
                  <span className={`block w-3.5 h-3.5 rounded-full bg-white transition-transform ${settings.density === 'compact' ? '-translate-x-3.5' : 'translate-x-0'}`} />
                </span>
              </button>
              <button
                onClick={() => setSettings({ reduceMotion: !settings.reduceMotion })}
                className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg border border-white/[0.07] hover:bg-white/[0.04] transition-colors"
              >
                <span className="flex items-center gap-1.5 text-[11px] text-slate-200">
                  <Icon name="Minimize" size={12} className="text-violet-300" /> تقليل الحركة والانتقالات
                </span>
                <span className={`rounded-full p-0.5 transition-colors ${settings.reduceMotion ? 'bg-violet-500/70' : 'bg-slate-700'}`} style={{ width: 34, height: 18 }}>
                  <span className={`block w-3.5 h-3.5 rounded-full bg-white transition-transform ${settings.reduceMotion ? '-translate-x-3.5' : 'translate-x-0'}`} />
                </span>
              </button>
              <button
                onClick={() => setSettings({ highContrast: !settings.highContrast })}
                className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg border border-white/[0.07] hover:bg-white/[0.04] transition-colors"
              >
                <span className="flex items-center gap-1.5 text-[11px] text-slate-200">
                  <Icon name="Eye" size={12} className="text-emerald-300" /> تباين عالٍ للنصوص الباهتة
                </span>
                <span className={`rounded-full p-0.5 transition-colors ${settings.highContrast ? 'bg-emerald-500/70' : 'bg-slate-700'}`} style={{ width: 34, height: 18 }}>
                  <span className={`block w-3.5 h-3.5 rounded-full bg-white transition-transform ${settings.highContrast ? '-translate-x-3.5' : 'translate-x-0'}`} />
                </span>
              </button>
            </div>
            <p className="text-[9.5px] text-slate-500 mt-2 leading-relaxed">
              الاسم يُحقن في تعليمات المساعد فيخاطبك به بدل الصيغ العامة. أما المظهر فيُحفظ على هذا الجهاز ويُطبّق فوراً.
            </p>
          </section>

          {/* محرّك التشغيل */}
          <section className="rounded-2xl border border-white/[0.07] bg-white/[0.025] p-3.5">
            <h3 className="text-[12px] font-bold text-slate-200 mb-2.5 flex items-center gap-1.5">
              <Icon name="Power" size={13} className="text-indigo-300" /> محرّك التشغيل
            </h3>
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => setSettings({ provider: 'local' })}
                className={`p-2.5 rounded-xl border text-right transition-all ${isLocal ? 'border-indigo-400/45 bg-indigo-500/[0.14]' : 'border-white/[0.08] hover:bg-white/[0.05]'}`}
              >
                <div className="flex items-center gap-1.5 mb-1">
                  <Icon name="Cpu" size={13} className={isLocal ? 'text-indigo-300' : 'text-slate-400'} />
                  <span className="text-[11.5px] font-semibold text-slate-100">محلي · Ollama</span>
                </div>
                <p className="text-[10px] text-slate-400 leading-relaxed">محلي ولا يتطلب رسوماً لمزوّد — يتطلب Ollama؛ الترخيص يختلف حسب النموذج</p>
              </button>
              <button
                onClick={() => setSettings({ provider: 'cloud' })}
                className={`p-2.5 rounded-xl border text-right transition-all ${settings.provider === 'cloud' ? 'border-sky-400/45 bg-sky-500/[0.14]' : 'border-white/[0.08] hover:bg-white/[0.05]'}`}
              >
                <div className="flex items-center gap-1.5 mb-1">
                  <Icon name="Cloud" size={13} className={settings.provider === 'cloud' ? 'text-sky-300' : 'text-slate-400'} />
                  <span className="text-[11.5px] font-semibold text-slate-100">Manus</span>
                </div>
                <p className="text-[10px] text-slate-400 leading-relaxed">بلا مفتاح مزوّد للمستخدم؛ يتطلب تهيئة الخادم والمنصة</p>
              </button>
            </div>

            {isLocal && (
              <div className="mt-2.5">
                <label className="block text-[10.5px] text-slate-400 mb-1">النموذج المحلي النشط</label>
                <div className="field rounded-lg px-2.5 py-2 flex items-center gap-2">
                  <Icon name="Cpu" size={13} className="text-indigo-300 shrink-0" />
                  <select
                    value={settings.localModel || ''}
                    onChange={(e) => setSettings({ localModel: e.target.value })}
                    className="bg-transparent outline-none w-full text-[11.5px] text-slate-100 ltr"
                    dir="ltr"
                  >
                    <option value="" className="bg-slate-900">— اختر نموذجاً —</option>
                    {ollama.models.map((m) => (
                      <option key={m.name} value={m.name} className="bg-slate-900">{m.name}</option>
                    ))}
                  </select>
                </div>
                {ollama.models.length === 0 && (
                  <p className="text-[10px] text-amber-300/90 mt-1.5">لا نماذج مكتشفة — شغّل Ollama ونزّل نموذجاً من مركز النماذج.</p>
                )}
              </div>
            )}
          </section>

          {/* ضبط التوليد */}
          <section className="rounded-2xl border border-white/[0.07] bg-white/[0.025] p-3.5">
            <h3 className="text-[12px] font-bold text-slate-200 mb-2.5 flex items-center gap-1.5">
              <Icon name="Gauge" size={13} className="text-indigo-300" /> ضبط التوليد
            </h3>
            <div className="flex items-center justify-between mb-1">
              <label className="text-[10.5px] text-slate-400">درجة الإبداع (Temperature)</label>
              <span className="text-[10.5px] font-mono text-indigo-200 bg-indigo-500/10 px-1.5 py-0.5 rounded">{Number(settings.temperature || 0).toFixed(2)}</span>
            </div>
            <input
              type="range" min="0" max="1.5" step="0.05"
              value={Number(settings.temperature) || 0}
              onChange={(e) => setSettings({ temperature: Number(e.target.value) })}
              className="w-full accent-indigo-500"
            />
            <div className="flex justify-between text-[9px] text-slate-600 mb-3">
              <span>دقيق</span><span>متوازن</span><span>إبداعي</span>
            </div>

            <label className="block text-[10.5px] text-slate-400 mb-1">طول السياق (num_ctx)</label>
            <select
              value={settings.numCtx}
              onChange={(e) => setSettings({ numCtx: Number(e.target.value) })}
              className="field rounded-lg px-2.5 py-2 w-full text-[11.5px] text-slate-100 bg-[#060A13] outline-none"
            >
              {[4096, 8192, 16384, 32768, 65536].map((n) => (
                <option key={n} value={n} className="bg-slate-900">{n.toLocaleString('en-US')} رمز</option>
              ))}
            </select>
            {localFit && (
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                <span className={`chip ${localFit.tier === 'ideal' ? 'chip-on' : localFit.tier === 'risk' ? 'border border-rose-400/30 bg-rose-500/10 text-rose-200' : (localFit.tier === 'tight' || localFit.tier === 'reduced') ? 'border border-amber-400/30 bg-amber-500/10 text-amber-200' : 'chip-accent'}`} title={localFit.reason}>
                  {FIT_TIERS[localFit.tier].short} على جهازك{localFit.footprint ? ` · ~${localFit.footprint.totalGB} ج.ب` : ''}
                </span>
                {localFit.recommendedCtx && localFit.recommendedCtx !== settings.numCtx && (
                  <button
                    type="button"
                    onClick={() => setSettings({ numCtx: localFit.recommendedCtx })}
                    className="text-[9.5px] px-2 py-1 rounded-lg border border-emerald-400/30 bg-emerald-500/10 text-emerald-100 hover:bg-emerald-500/20"
                  >
                    طبّق سياق الجهاز الموصى به: {localFit.recommendedCtx.toLocaleString('en-US')}
                  </button>
                )}
              </div>
            )}
            <p className="text-[9.5px] text-slate-500 mt-1.5 leading-relaxed">
              هذان الضبطان يُطبّقان على نماذج Ollama المحلية. المحرّك السحابي يدير هذه القيم تلقائياً.
              كما يقصّ المحرك السياق تلقائيًا لما يوصي به جهازك عند الحاجة حتى لا تتجاوز الذاكرة الآمنة.
            </p>

            <div className="mt-3 space-y-2">
              <button
                onClick={() => setSettings({ webSearch: !settings.webSearch })}
                className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg border border-white/[0.07] hover:bg-white/[0.04] transition-colors"
              >
                <span className="flex items-center gap-1.5 text-[11px] text-slate-200">
                  <Icon name="Search" size={12} className="text-emerald-300" /> بحث الويب الحقيقي
                </span>
                <span className={`w-8 h-4.5 rounded-full p-0.5 transition-colors ${settings.webSearch ? 'bg-emerald-500/70' : 'bg-slate-700'}`} style={{ width: 34, height: 18 }}>
                  <span className={`block w-3.5 h-3.5 rounded-full bg-white transition-transform ${settings.webSearch ? '-translate-x-3.5' : 'translate-x-0'}`} />
                </span>
              </button>
              <button
                onClick={() => setSettings({ autoSpeak: !settings.autoSpeak })}
                className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg border border-white/[0.07] hover:bg-white/[0.04] transition-colors"
              >
                <span className="flex items-center gap-1.5 text-[11px] text-slate-200">
                  <Icon name="Volume2" size={12} className="text-sky-300" /> قراءة الردود صوتياً تلقائياً
                </span>
                <span className={`rounded-full p-0.5 transition-colors ${settings.autoSpeak ? 'bg-sky-500/70' : 'bg-slate-700'}`} style={{ width: 34, height: 18 }}>
                  <span className={`block w-3.5 h-3.5 rounded-full bg-white transition-transform ${settings.autoSpeak ? '-translate-x-3.5' : 'translate-x-0'}`} />
                </span>
              </button>
              <button
                onClick={() => setSettings({ dataSaver: !settings.dataSaver })}
                className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg border border-white/[0.07] hover:bg-white/[0.04] transition-colors"
              >
                <span className="flex items-center gap-1.5 text-[11px] text-slate-200">
                  <Icon name="Zap" size={12} className="text-amber-300" /> الوضع الاقتصادي (ردود بلا بث مباشر)
                </span>
                <span className={`rounded-full p-0.5 transition-colors ${settings.dataSaver ? 'bg-amber-500/70' : 'bg-slate-700'}`} style={{ width: 34, height: 18 }}>
                  <span className={`block w-3.5 h-3.5 rounded-full bg-white transition-transform ${settings.dataSaver ? '-translate-x-3.5' : 'translate-x-0'}`} />
                </span>
              </button>
            </div>
            <p className="text-[9.5px] text-slate-500 mt-2 leading-relaxed">
              عند تفعيل البحث، يجلب التطبيق معلومات حديثة فعلياً ويضخّها في سياق النموذج المحلي قبل التوليد — مع روابط المصادر في الرد.
            </p>
          </section>

          {/* فئات النماذج */}
          <section className="rounded-2xl border border-white/[0.07] bg-white/[0.025] p-3.5">
            <h3 className="text-[12px] font-bold text-slate-200 mb-2.5 flex items-center gap-1.5">
              <Icon name="BrainCircuit" size={13} className="text-sky-300" /> اختيار النماذج
            </h3>
            <div className="grid grid-cols-3 gap-1.5 mb-2.5">
              <button
                onClick={() => setSettings({ provider: 'cloud' })}
                className={`px-2 py-2 rounded-lg border text-[10px] font-semibold ${settings.provider === 'cloud' ? 'border-sky-400/40 bg-sky-500/15 text-sky-200' : 'border-white/[0.08] text-slate-400'}`}
              >
                <span className="block">Manus</span><span className="block mt-0.5 text-[8.5px] opacity-75">بلا مفتاح مستخدم</span>
              </button>
              <button
                onClick={() => setSettings({ provider: 'local' })}
                className={`px-2 py-2 rounded-lg border text-[10px] font-semibold ${settings.provider === 'local' ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200' : 'border-white/[0.08] text-slate-400'}`}
              >
                <span className="block">محلي · Ollama</span><span className="block mt-0.5 text-[8.5px] opacity-75">بلا رسوم مزوّد</span>
              </button>
              <button
                onClick={() => setSettings({ provider: 'cloudkey', cloudProvider: settings.cloudProvider || 'openrouter' })}
                className={`px-2 py-2 rounded-lg border text-[10px] font-semibold ${settings.provider === 'cloudkey' ? 'border-indigo-400/40 bg-indigo-500/15 text-indigo-200' : 'border-white/[0.08] text-slate-400'}`}
              >
                <span className="block">مفتاحي</span><span className="block mt-0.5 text-[8.5px] opacity-75">حسب مزوّدك</span>
              </button>
            </div>

            {settings.provider === 'cloud' && (
              <div className="space-y-2">
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">نموذج Manus المتاح على الخادم</label>
                  <select
                    value={manusModels.some((model) => model.id === settings.cloudModel) ? settings.cloudModel : ''}
                    onChange={(e) => setSettings({ cloudModel: e.target.value })}
                    className="field rounded-lg px-2.5 py-2 w-full text-[11px] text-slate-100 bg-[#060A13] outline-none ltr"
                    dir="ltr"
                  >
                    <option value="" className="bg-slate-900">— حمّل قائمة الخادم —</option>
                    {manusModels.map((model) => (
                      <option key={model.id} value={model.id} className="bg-slate-900">{model.name || model.id}</option>
                    ))}
                  </select>
                </div>
                <button
                  onClick={async () => {
                    setManusBusy(true)
                    setManusError('')
                    try {
                      const models = await listManusModels()
                      setManusModels(models)
                      if (models.length && !models.some((model) => model.id === settings.cloudModel)) setSettings({ cloudModel: models[0].id })
                      if (!models.length) setManusError('لا توجد نماذج متاحة في استجابة الخادم.')
                    } catch (error) { setManusError(error?.message || 'تعذّر جلب كتالوج Manus.') }
                    finally { setManusBusy(false) }
                  }}
                  disabled={manusBusy}
                  className="w-full flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg border border-sky-400/25 bg-sky-500/10 text-sky-200 text-[10.5px] font-semibold disabled:opacity-50"
                >
                  {manusBusy ? <Icon name="Loader2" size={11} className="animate-spin" /> : <Icon name="RefreshCw" size={11} />}
                  جلب النماذج المتاحة من الخادم
                </button>
                {manusError && <p className="text-[10px] text-amber-300 leading-relaxed">{manusError}</p>}
                <p className="text-[9.5px] text-slate-500 leading-relaxed">
                  لا يحتاج إلى مفتاح مزوّد من المستخدم، لكنه يحتاج بوابة Manus وهوية موثوقة مضبوطة على الخادم. لا توجد حالياً مصادقة مستقلة لبوابة Manus قبل ربط مزوّد هوية معتمد؛ قد تُستهلك اعتمادات مشروع الاستضافة.
                </p>
                {CLOUD_PROFILES.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    <label className="block text-[10px] text-slate-400">أسلوب الرد</label>
                    <div className="flex flex-wrap gap-1">
                      {CLOUD_PROFILES.map((profile) => (
                        <button key={profile.id} onClick={() => setSettings({ cloudProfile: profile.id })} className={`chip ${(settings.cloudProfile || 'balanced') === profile.id ? 'chip-accent' : ''}`} title={profile.desc}>{profile.name}</button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {settings.provider === 'local' && (
              <p className="text-[9.5px] text-slate-500 leading-relaxed">
                يستخدم التطبيق النماذج المثبتة في Ollama على جهازك. لا توجد رسوم لمزوّد خدمة سحابية؛ قد توجد تكاليف جهاز وطاقة وتخزين، ويختلف ترخيص كل نموذج.
              </p>
            )}

            {settings.provider === 'cloudkey' && (
              <div className="space-y-2">
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">المزوّد</label>
                  <select
                    value={settings.cloudProvider || 'openrouter'}
                    onChange={(e) => {
                      const p = findCloudProvider(e.target.value)
                      setKeyCheck(null)
                      setSettings({ cloudProvider: p.id, cloudModel: p.id === 'pollinations' ? 'openai-fast' : '' })
                    }}
                    className="field rounded-lg px-2.5 py-2 w-full text-[11.5px] text-slate-100 bg-[#060A13] outline-none"
                  >
                    {CLOUD_PROVIDERS.map((p) => (
                      <option key={p.id} value={p.id} className="bg-slate-900">{p.name}</option>
                    ))}
                  </select>
                </div>
                {cloudProvider.id === 'pollinations' ? (
                  <p className="rounded-lg border border-emerald-400/25 bg-emerald-400/[0.06] px-2.5 py-2 text-[10.5px] leading-relaxed text-emerald-100">
                    لا يحتاج هذا المزود أي مفتاح أو حساب — اتصال مجاني مباشر بالنموذج الافتراضي <span dir="ltr" className="font-mono">openai-fast</span>. قد يبطئ تحت الضغط وتُحد الطلبات المتزامنة لأن الخدمة مجانية.
                  </p>
                ) : (
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">مفتاح API الشخصي</label>
                  <input
                    type="password"
                    value={keyDraft}
                    onChange={(e) => setKeyDraft(e.target.value.slice(0, 4096))}
                    placeholder={providerKeyPresent ? 'مفتاح موجود في ذاكرة الصفحة — أدخل قيمة جديدة للاستبدال' : `أدخل مفتاح ${cloudProvider.name}`}
                    autoComplete="new-password"
                    spellCheck={false}
                    className="field rounded-lg px-2.5 py-2 w-full text-[11px] text-slate-100 outline-none ltr"
                    dir="ltr"
                  />
                  <p className="text-[9px] text-slate-500 mt-1">{providerKeyPresent ? 'المفتاح موجود مؤقتاً في ذاكرة الصفحة فقط.' : 'المفتاح لا يُكتب في إعدادات التطبيق أو قاعدة البيانات.'}</p>
                  <div className="grid grid-cols-2 gap-1.5 mt-1.5">
                    <button
                      onClick={async () => {
                        if (!keyDraft.trim()) { pushToast('أدخل المفتاح أولاً', 'warn'); return }
                        try {
                          writeProviderKey(cloudProvider.id, keyDraft)
                          setProviderKeyPresent(true)
                          setKeyDraft('')
                          setKeyCheck(null)
                          pushToast('حُفظ المفتاح مؤقتاً في ذاكرة الصفحة', 'ok')
                        } catch (error) { pushToast(error?.message || 'تعذّر حفظ المفتاح', 'warn') }
                      }}
                      disabled={!keyDraft.trim()}
                      className="px-2.5 py-2 rounded-lg border border-indigo-400/25 bg-indigo-500/10 text-indigo-200 text-[10px] font-semibold disabled:opacity-40"
                    >حفظ في الذاكرة</button>
                    <button
                      onClick={() => {
                        clearProviderKey(cloudProvider.id)
                        setProviderKeyPresent(false)
                        setKeyDraft('')
                        setKeyCheck(null)
                        setSettings({ cloudModel: '' })
                        pushToast('حُذف المفتاح من ذاكرة الصفحة', 'ok')
                      }}
                      disabled={!providerKeyPresent}
                      className="px-2.5 py-2 rounded-lg border border-rose-400/20 text-rose-200 text-[10px] font-semibold disabled:opacity-40"
                    >حذف المفتاح</button>
                  </div>
                </div>
                )}
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">النموذج (يُجلب بعد حفظ المفتاح)</label>
                  <select
                    value={cloudModelIds.includes(settings.cloudModel) ? settings.cloudModel : ''}
                    onChange={(e) => setSettings({ cloudModel: e.target.value })}
                    className="field rounded-lg px-2.5 py-2 w-full text-[11.5px] text-slate-100 bg-[#060A13] outline-none ltr"
                    dir="ltr"
                  >
                    <option value="" className="bg-slate-900">— افحص المفتاح لجلب النماذج —</option>
                    {cloudModelIds.map((id) => (
                      <option key={id} value={id} className="bg-slate-900">{id}</option>
                    ))}
                  </select>
                </div>
                <button
                  onClick={async () => {
                    setKeyBusy(true)
                    setKeyCheck(null)
                    const providerId = settings.cloudProvider || 'openrouter'
                    try {
                      const res = await keyedCloudCheck(providerId)
                      setKeyCheck(res)
                      if (res.ok && res.models?.length && !res.models.includes(settings.cloudModel)) setSettings({ cloudModel: res.models[0] })
                    } finally { setKeyBusy(false) }
                  }}
                  disabled={keyBusy || (!providerKeyPresent && cloudProvider.id !== 'pollinations')}
                  className="w-full flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg border border-indigo-400/25 bg-indigo-500/10 text-indigo-200 text-[10.5px] font-semibold disabled:opacity-50"
                >
                  {keyBusy ? <Icon name="Loader2" size={11} className="animate-spin" /> : <Icon name="Key" size={11} />}
                  {cloudProvider.id === 'pollinations' ? 'فحص الاتصال وجلب النموذج' : 'فحص المفتاح وجلب النماذج الحية'}
                </button>
                {keyCheck && (
                  <p className={`text-[10px] leading-relaxed rounded-lg px-2 py-1.5 border ${keyCheck.ok ? 'text-emerald-300 border-emerald-400/25 bg-emerald-400/[0.06]' : 'text-amber-300 border-amber-400/25 bg-amber-400/[0.06]'}`}>
                    {keyCheck.ok
                      ? cloudProvider.id === 'pollinations' ? `الاتصال يعمل — ${keyCheck.models.length} نموذج متاح` : `المفتاح يعمل — ${keyCheck.models.length} نموذجاً متاحاً`
                      : keyCheck.error}
                  </p>
                )}
                <p className="text-[9.5px] text-slate-500 leading-relaxed">
                  {cloudProvider.desc}{' '}
                  {cloudProvider.id === 'pollinations' ? (
                    <>تُرسل الطلبات عبر خادم هذا التطبيق إلى Pollinations مباشرة بلا أي مفتاح. الخدمة مجانية عامة وقد تفرض حدودًا مؤقتة على الطلبات تحت الضغط.</>
                  ) : (
                    <>أنشئ المفتاح من{' '}
                    <a href={`https://${cloudProvider.keyHint}`} target="_blank" rel="noreferrer" className="text-indigo-300 underline" dir="ltr">{cloudProvider.keyHint}</a>.
                    {' '}يُحفظ المفتاح في ذاكرة الصفحة فقط، ويُرسل عبر خادم هذا التطبيق إلى المزوّد عند الطلب. لا يحفظه الخادم ولا يسجله، لكنه يظل متاحاً لشفرة الصفحة أثناء فتحها؛ استخدم اتصال HTTPS وخادماً تثق به، وسيُمحى المفتاح عند تحديث الصفحة.</>
                  )}
                </p>
              </div>
            )}

          </section>

          {/* التفكير والتوجيه الذكي */}
          <section className="rounded-2xl border border-white/[0.07] bg-white/[0.025] p-3.5">
            <h3 className="text-[12px] font-bold text-slate-200 mb-2.5 flex items-center gap-1.5">
              <Icon name="BrainCircuit" size={13} className="text-violet-300" /> التفكير والتوجيه الذكي
            </h3>
            <div className="space-y-2">
              <button
                onClick={() => setSettings({ showThinking: settings.showThinking === false })}
                className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg border border-white/[0.07] hover:bg-white/[0.04] transition-colors"
              >
                <span className="flex items-center gap-1.5 text-[11px] text-slate-200">
                  <Icon name="Brain" size={12} className="text-violet-300" /> عرض تفكير النموذج حياً
                </span>
                <span className={`rounded-full p-0.5 transition-colors ${settings.showThinking !== false ? 'bg-violet-500/70' : 'bg-slate-700'}`} style={{ width: 34, height: 18 }}>
                  <span className={`block w-3.5 h-3.5 rounded-full bg-white transition-transform ${settings.showThinking !== false ? '-translate-x-3.5' : 'translate-x-0'}`} />
                </span>
              </button>
              <button
                onClick={() => setSettings({ autoRoute: settings.autoRoute === false })}
                className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg border border-white/[0.07] hover:bg-white/[0.04] transition-colors"
              >
                <span className="flex items-center gap-1.5 text-[11px] text-slate-200">
                  <Icon name="Wand2" size={12} className="text-indigo-300" /> اختيار الأداة تلقائياً حسب السؤال
                </span>
                <span className={`rounded-full p-0.5 transition-colors ${settings.autoRoute !== false ? 'bg-indigo-500/70' : 'bg-slate-700'}`} style={{ width: 34, height: 18 }}>
                  <span className={`block w-3.5 h-3.5 rounded-full bg-white transition-transform ${settings.autoRoute !== false ? '-translate-x-3.5' : 'translate-x-0'}`} />
                </span>
              </button>
            </div>
            <p className="text-[9.5px] text-slate-500 mt-2 leading-relaxed">
              التفكير يظهر فقط للنماذج التي تبثّه (مثل نماذج الاستدلال المحلية). التوجيه التلقائي يعمل داخل جهازك بلا أي نداء شبكي.
            </p>
          </section>

          {/* الدروس المستفادة */}
          <section className="rounded-2xl border border-white/[0.07] bg-white/[0.025] p-3.5">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-[12px] font-bold text-slate-200 flex items-center gap-1.5">
                <Icon name="GraduationCap" size={13} className="text-amber-300" /> الدروس المستفادة
                <span className="text-[9.5px] px-1.5 py-0.5 rounded bg-amber-400/15 text-amber-200 font-normal">{lessons.length}</span>
              </h3>
            </div>
            <p className="text-[10px] text-slate-400 leading-relaxed mb-2">
              كل درس هنا يُحقن في بداية كل محادثة على هذا الجهاز، فلا يتكرر الخطأ. أضفها يدوياً أو من زر «لم يعجبني» تحت أي رد.
            </p>
            <div className="flex gap-1.5 mb-2">
              <input
                value={lessonDraft}
                onChange={(e) => setLessonDraft(e.target.value)}
                placeholder="درس جديد — مثال: استخدم دائماً التاريخ الهجري أيضاً"
                className="flex-1 bg-[#060A13] border border-white/[0.08] rounded-lg px-2 py-1.5 text-[10.5px] text-slate-100 outline-none"
                onKeyDown={async (e) => {
                  if (e.key !== 'Enter' || !lessonDraft.trim()) return
                  const ok = await addLesson({ lesson: lessonDraft, source: 'manual' })
                  if (ok) { setLessonDraft(''); pushToast('أُضيف الدرس', 'ok') }
                }}
              />
              <button
                onClick={async () => {
                  if (!lessonDraft.trim()) return
                  const ok = await addLesson({ lesson: lessonDraft, source: 'manual' })
                  if (ok) { setLessonDraft(''); pushToast('أُضيف الدرس', 'ok') }
                }}
                className="px-2.5 py-1.5 rounded-lg btn-primary text-white text-[10.5px] font-semibold"
              >
                إضافة
              </button>
            </div>
            <div className="space-y-1 max-h-[160px] overflow-y-auto scroll-thin">
              {lessons.length === 0 && <p className="text-[10px] text-slate-500 py-1">لا دروس بعد — سأبدأ التعلّم من أول تصحيح تعطيه لي.</p>}
              {lessons.map((l) => (
                <div key={l.id} className="flex items-start gap-1.5 px-2 py-1.5 rounded-lg bg-[#060A13]/70 border border-white/[0.06]">
                  <Icon name="Sparkles" size={10} className="text-amber-300/80 mt-0.5 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[10.5px] text-slate-200 leading-relaxed">{l.lesson}</p>
                    {l.mistake && <p className="text-[9px] text-slate-500 truncate mt-0.5">سياق: {l.mistake}</p>}
                  </div>
                  <button onClick={() => removeLesson(l.id)} className="p-1 text-slate-600 hover:text-rose-300 shrink-0" title="حذف">
                    <Icon name="Trash2" size={11} />
                  </button>
                </div>
              ))}
            </div>
          </section>

          {/* حالة الاتصال المحلي */}
          <section className="rounded-2xl border border-white/[0.07] bg-white/[0.025] p-3.5">
            <div className="flex items-center justify-between mb-2.5">
              <h3 className="text-[12px] font-bold text-slate-200 flex items-center gap-1.5">
                <Icon name="Activity" size={13} className="text-indigo-300" /> الاتصال المحلي
              </h3>
              <button onClick={check} className="flex items-center gap-1 text-[10.5px] text-indigo-300 hover:text-indigo-200">
                <Icon name="RefreshCw" size={11} className={checking ? 'animate-spin' : ''} /> فحص الآن
              </button>
            </div>

            <div className="flex items-center gap-2 px-2.5 py-2 rounded-lg bg-[#060A13]/70 border border-white/[0.06] mb-2.5">
              <span className={`w-2 h-2 rounded-full ${localReady ? 'bg-emerald-400 dot-live' : 'bg-rose-400'}`} />
              <div className="flex-1 min-w-0">
                <p className="text-[11px] text-slate-200 font-semibold">{localReady ? 'Ollama متصل' : 'Ollama غير متصل'}</p>
                <p className="text-[9.5px] text-slate-500 truncate ltr text-right" dir="ltr">
                  {localReady ? `${ollama.models.length} نموذج · localhost:11434` : (ollama.error || 'localhost:11434')}
                </p>
              </div>
            </div>

            <Coach
              title="تشغيل Ollama مع السماح لهذا التطبيق"
              steps={[
                { before: 'ثبّت Ollama من ', code: 'ollama.com', after: ' ثم افتح الطرفية.' },
                { before: 'شغّل الخادم مع السماح لمنشأ هذا التطبيق: ', code: `set OLLAMA_ORIGINS=${window.location.origin}`, after: ' (ويندوز) أو ' },
                { before: 'ثم ', code: 'ollama serve', after: ' وأبقِ النافذة مفتوحة.' },
                { before: 'نزّل نموذجاً إن لم يوجد: ', code: 'ollama pull llama3.2', after: '' },
              ]}
            />
            <p className="text-[9.5px] text-slate-500 mt-2 leading-relaxed">
              المتصفح يمنع أي موقع من الوصول لخدمات جهازك افتراضياً — السماح أعلاه ضروري. بعض المتصفحات (Safari) تحجب هذا الاتصال من موقع آمن؛ Chrome أو Edge يعملان بشكل أفضل.
            </p>
          </section>

          {/* النسخ الاحتياطي الكامل */}
          <section className="rounded-2xl border border-white/[0.07] bg-white/[0.025] p-3.5" aria-label="النسخ الاحتياطي الكامل">
            <h3 className="text-[12px] font-bold text-slate-200 mb-2 flex items-center gap-1.5">
              <Icon name="Save" size={13} className="text-emerald-300" /> النسخ الاحتياطي الكامل (على جهازك)
            </h3>
            <p className="text-[10px] text-slate-500 leading-relaxed mb-2">
              ملف JSON واحد بكل إعداداتك المحلية وتفضيلاتك وبيانات التعليم وسجل النشاط — دون رموز دخول أو مفاتيح مزودين (تُستبعد دائمًا). الاستيراد يستبدل الإعدادات المحلية الحالية بعد تأكيدك.
            </p>
            <div className="flex flex-wrap gap-1.5">
              <button type="button" onClick={exportBackup} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-400 px-3 py-1.5 text-[11px] font-extrabold text-[#052e22]">
                <Icon name="Download" size={11} /> تنزيل النسخ الاحتياطي
              </button>
              <button type="button" onClick={() => backupInputRef.current?.click()} className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 px-3 py-1.5 text-[11px] font-bold text-slate-200 hover:bg-white/[0.05]">
                <Icon name="Upload" size={11} /> استيراد نسخ احتياطي
              </button>
              <input
                ref={backupInputRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                aria-label="اختيار ملف النسخ الاحتياطي"
                onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) importBackup(f) }}
              />
            </div>
          </section>

          {/* روابط الإعدادات المركزية */}
          <section className="rounded-2xl border border-white/[0.07] bg-white/[0.025] p-3.5">
            <button
              onClick={() => { onClose(); navigate('/models') }}
              className="w-full mt-2 flex items-center justify-between px-2.5 py-2 rounded-lg border border-white/[0.08] hover:bg-white/[0.05] transition-colors"
            >
              <span className="text-[11px] text-slate-200">إدارة وتنزيل النماذج المحلية</span>
              <Icon name="ChevronLeft" size={13} className="text-slate-500" />
            </button>
            <button
              onClick={() => { onClose(); navigate('/admin') }}
              className="w-full mt-2 flex items-center justify-between px-2.5 py-2 rounded-lg border border-indigo-400/25 bg-indigo-500/10 hover:bg-indigo-500/20 transition-colors"
            >
              <span className="text-[11px] text-indigo-100">لوحة التحكم الإدارية — الملفات والنماذج والقدرات</span>
              <Icon name="Crown" size={13} className="text-indigo-300" />
            </button>
            <button
              onClick={() => { onClose(); navigate('/status') }}
              className="w-full mt-2 flex items-center justify-between px-2.5 py-2 rounded-lg border border-white/[0.08] hover:bg-white/[0.05] transition-colors"
            >
              <span className="text-[11px] text-slate-200">مركز الاتصال والتشخيص</span>
              <Icon name="Plug" size={13} className="text-slate-500" />
            </button>
          </section>
        </div>
      </div>
    </div>,
    mount,
  )
}
