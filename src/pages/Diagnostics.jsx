import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Icon from '../components/Icon'
import { useApp } from '../hooks/useAppState'
import { diagnose, getEndpoints, appOrigin } from '../engine'
import { saveTextFile } from '../fileExport'
import QuickConnect from '../components/QuickConnect'
import { BRIDGE_SCRIPT, BRIDGE_VERSION, BRIDGE_FILENAME, START_WINDOWS, START_UNIX, COMFY_SETUP, renderBridgeScript } from '../bridgeScript'
import { supabaseConfigured } from '../lib/supabaseClient'
import { auth } from '../lib/auth'
import { readProviderKey } from '../lib/provider-key-store'

const SERVICES = [
  {
    id: 'ollama',
    title: 'Ollama — النماذج المحلية',
    icon: 'Cpu',
    port: '11434',
    why: 'المصدر الذي تُكتشف منه نماذجك المثبّتة وتُشغَّل المحادثات محلياً.',
    fixTitle: 'اسمح بمنشأ هذا الموقع',
    fixNote: 'Ollama يقبل فقط طلبات من منشأه محلياً افتراضياً. أضف منشأ هذا التطبيق ثم أعد تشغيله.',
  },
  {
    id: 'comfy',
    title: 'ComfyUI — توليد الصور',
    icon: 'Image',
    port: '8188',
    why: 'محرّك الصور المحلي بنموذج flux. عند غيابه لا تُولّد صور ولا يُرسَل الوصف لأي خدمة خارجية.',
    fixTitle: 'شغّل ComfyUI مع رؤوس CORS',
    fixNote: 'بدون هذا الخيار يمنع المتصفح قراءة الصور من الخادم المحلي.',
  },
  {
    id: 'pc',
    title: 'جسر التحكم — أوامر الكمبيوتر',
    icon: 'Monitor',
    port: '8090',
    why: 'برنامج صغير على جهازك ينفّذ الأوامر ويقرأ الملفات، ويمرّر Ollama وComfyUI أيضاً.',
    fixTitle: 'نزّل الجسر وشغّله',
    fixNote: 'المتصفح لا يستطيع تنفيذ أي أمر على جهازك بنفسه — الجسر هو القناة الوحيدة الممكنة.',
  },
]

const HOST_FIELDS = [
  { key: 'ollamaHost', label: 'Ollama', placeholder: 'http://localhost:11434', icon: 'Cpu' },
  { key: 'comfyHost', label: 'ComfyUI', placeholder: 'http://localhost:8188', icon: 'Image' },
  { key: 'bridgeHost', label: 'الجسر', placeholder: 'http://localhost:8090', icon: 'Monitor' },
]

function validateHost(value, label) {
  const raw = String(value || '').trim()
  if (!raw) return { error: `أدخل عنوان ${label}، مثل http://localhost:11434.` }
  const candidate = /^[a-z][a-z\d+.-]*:\/\//i.test(raw) ? raw : `http://${raw}`
  let url
  try {
    url = new URL(candidate)
  } catch {
    return { error: `عنوان ${label} غير صالح. أدخل اسم مضيفاً أو عنواناً مثل http://localhost:11434.` }
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { error: `استخدم http:// أو https:// لعنوان ${label}.` }
  }
  if (!url.hostname || url.username || url.password) {
    return { error: `عنوان ${label} يحتاج اسم مضيف صالحاً، ولا تُضمّن اسم مستخدم أو كلمة مرور.` }
  }
  if (url.pathname !== '/' || url.search || url.hash) {
    return { error: `أدخل أصل الخدمة فقط لعنوان ${label} من دون مسار أو استعلام؛ مثال: http://localhost:11434.` }
  }
  return { value: `${url.protocol}//${url.host}` }
}

async function copyText(text) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return
    } catch {
      throw new Error('تعذّر الوصول إلى الحافظة. جرّب اتصالاً آمناً (HTTPS) أو انسخ النص يدوياً.')
    }
  }
  const field = document.createElement('textarea')
  field.value = text
  field.setAttribute('readonly', '')
  field.style.position = 'fixed'
  field.style.opacity = '0'
  document.body.appendChild(field)
  let copied = false
  try {
    field.select()
    copied = document.execCommand('copy')
  } finally {
    field.remove()
  }
  if (!copied) throw new Error('الحافظة غير متاحة. استخدم اتصالاً آمناً أو انسخ النص يدوياً.')
}

function CopyLine({ text, label }) {
  const { pushToast } = useApp()
  return (
    <button
      type="button"
      aria-label={label ? `نسخ ${label}` : 'نسخ النص إلى الحافظة'}
      onClick={() => { copyText(text).then(() => pushToast('تم النسخ', 'ok')).catch((err) => pushToast(err?.message || 'تعذّر النسخ — جرّب اتصالاً آمناً أو انسخ النص يدوياً', 'error')) }}
      className="group w-full flex items-center gap-2 text-right codeblock text-[10.5px] text-indigo-200 bg-[#050810] border border-white/[0.07] rounded-lg px-2 py-1.5 hover:border-indigo-400/40 transition-colors"
    >
      <Icon name="Copy" size={10} className="shrink-0 text-slate-500 group-hover:text-indigo-300" />
      <span dir="ltr" className="ltr flex-1 truncate text-left">{text}</span>
      {label && <span className="text-[9px] text-slate-500 shrink-0">{label}</span>}
    </button>
  )
}

function StatusDot({ ok, pending }) {
  if (pending) return <span aria-hidden="true" className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
  return <span aria-hidden="true" className={`w-2 h-2 rounded-full ${ok ? 'bg-emerald-400 dot-live' : 'bg-rose-400'}`} />
}

export default function Diagnostics() {
  const { settings, setSettings, pushToast, ollama, services, checkServices, refreshOllama, recordActivity, user } = useApp()
  const navigate = useNavigate()
  const [results, setResults] = useState({})
  const [busy, setBusy] = useState({})
  const [checkingAll, setCheckingAll] = useState(false)
  const [savingHosts, setSavingHosts] = useState(false)
  const [hostErrors, setHostErrors] = useState({})
  const [form, setForm] = useState({
    ollamaHost: settings.ollamaHost || 'http://localhost:11434',
    comfyHost: settings.comfyHost || 'http://localhost:8188',
    bridgeHost: settings.bridgeHost || 'http://localhost:8090',
    relayServices: !!settings.relayServices,
  })

  // ── فحص تفعيل السحابة والنماذج ──
  const [cloudChecking, setCloudChecking] = useState(false)
  const [cloudHealth, setCloudHealth] = useState(null) // true | false | null (لم يُفحص)
  const [cloudManus, setCloudManus] = useState(null) // not-configured | auth-required | not-allowed | ready | unreachable
  const [cloudModelsCount, setCloudModelsCount] = useState(0)

  const probeCloud = useCallback(async () => {
    setCloudChecking(true)
    const base = String(import.meta.env.VITE_LLM_API_BASE || '').trim().replace(/\/$/, '')
    let healthOk = false
    try {
      const h = await fetch(`${base}/healthz`, { cache: 'no-store' })
      healthOk = h.ok && (h.headers.get('content-type') || '').includes('application/json')
    } catch { healthOk = false }
    setCloudHealth(healthOk)
    if (!healthOk) {
      setCloudManus('unreachable')
      setCloudChecking(false)
      return
    }
    try {
      const token = auth.getToken()
      const r = await fetch(`${base}/api/llm/models`, {
        headers: { Accept: 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        cache: 'no-store',
      })
      const data = await r.json().catch(() => ({}))
      const code = data?.error?.code
      if (r.ok) {
        setCloudManus('ready')
        setCloudModelsCount(Array.isArray(data.models) ? data.models.length : 0)
      } else if (code === 'AUTH_NOT_CONFIGURED') setCloudManus('not-configured')
      else if (code === 'USER_NOT_ALLOWED') setCloudManus('not-allowed')
      else if (r.status === 401) setCloudManus('auth-required')
      else setCloudManus('unreachable')
    } catch {
      setCloudManus('unreachable')
    } finally {
      setCloudChecking(false)
    }
  }, [])

  useEffect(() => { probeCloud() }, [probeCloud, user?.id])

  const hasProviderKey = ['openrouter', 'groq', 'gemini'].some((id) => Boolean(readProviderKey(id)))

  useEffect(() => {
    setForm({
      ollamaHost: settings.ollamaHost || 'http://localhost:11434',
      comfyHost: settings.comfyHost || 'http://localhost:8188',
      bridgeHost: settings.bridgeHost || 'http://localhost:8090',
      relayServices: !!settings.relayServices,
    })
  }, [settings.ollamaHost, settings.comfyHost, settings.bridgeHost, settings.relayServices])

  const ep = useMemo(() => getEndpoints(), [settings.ollamaHost, settings.comfyHost, settings.bridgeHost, settings.relayServices])

  const test = useCallback(async (id) => {
    setBusy((b) => ({ ...b, [id]: true }))
    try {
      const r = await diagnose(id)
      setResults((prev) => ({ ...prev, [id]: r }))
      recordActivity({ title: `فحص خدمة ${SERVICES.find((service) => service.id === id)?.title || 'محلية'}`, area: 'التشخيص', status: r.ok ? 'success' : 'error', detail: r.ok ? 'الاتصال ناجح' : 'تحتاج مراجعة' })
    } catch (err) {
      setResults((prev) => ({ ...prev, [id]: { ok: false, steps: [{ label: 'خطأ', ok: false, detail: err?.message || 'فشل' }], hints: [] } }))
      recordActivity({ title: `تعذّر فحص خدمة ${SERVICES.find((service) => service.id === id)?.title || 'محلية'}`, area: 'التشخيص', status: 'error', detail: 'لم تُسجّل تفاصيل الاتصال' })
    } finally {
      setBusy((b) => ({ ...b, [id]: false }))
    }
  }, [recordActivity])

  const testAll = async () => {
    if (checkingAll) return
    setCheckingAll(true)
    try {
      for (const s of SERVICES) {
        // eslint-disable-next-line no-await-in-loop
        await test(s.id)
      }
      await checkServices()
      await refreshOllama(true)
      pushToast('انتهى الفحص', 'info')
    } finally {
      setCheckingAll(false)
    }
  }

  const saveHosts = async (nextForm = form) => {
    const checked = Object.fromEntries(HOST_FIELDS.map(({ key, label }) => [key, validateHost(nextForm[key], label)]))
    const errors = Object.fromEntries(Object.entries(checked).filter(([, item]) => item.error).map(([key, item]) => [key, item.error]))
    if (Object.keys(errors).length) {
      setHostErrors(errors)
      pushToast('تحقّق من عناوين الخدمات المظلّلة قبل الحفظ.', 'error')
      return
    }
    setHostErrors({})
    setResults({})
    setSavingHosts(true)
    setSettings({
      ollamaHost: checked.ollamaHost.value,
      comfyHost: checked.comfyHost.value,
      bridgeHost: checked.bridgeHost.value,
      relayServices: !!nextForm.relayServices,
    })
    pushToast('تم حفظ العناوين — جارٍ إعادة فحص الخدمات.', 'ok')
    window.setTimeout(async () => {
      try {
        await Promise.all([checkServices(), refreshOllama(true)])
      } finally {
        setSavingHosts(false)
      }
    }, 300)
  }

  const download = async (text, name, mime = 'text/plain') => {
    try {
      await saveTextFile(text, name, mime)
      pushToast(`تم تنزيل ${name}`, 'ok')
    } catch (err) {
      pushToast(err?.say || 'تعذّر التنزيل — انسخ النص بدلاً منه', 'error')
    }
  }

  const origin = appOrigin()
  const secure = typeof window !== 'undefined' && window.isSecureContext
  const completedChecks = SERVICES.filter((service) => results[service.id])
  const passedChecks = completedChecks.filter((service) => results[service.id].ok).length

  return (
    <div className="h-full overflow-y-auto scroll-thin">
      <div className="max-w-5xl mx-auto px-3 md:px-6 py-4 pb-[calc(env(safe-area-inset-bottom,0px)+30px)]">
        <div className="flex items-start justify-between gap-3 mb-4">
          <div>
            <h1 className="text-lg md:text-xl font-extrabold text-white flex items-center gap-2">
              <span className="w-8 h-8 rounded-xl grad-primary flex items-center justify-center shrink-0">
                <Icon name="Sliders" size={16} className="text-white" />
              </span>
              مركز الاتصال والتشخيص
            </h1>
            <p className="text-[11px] text-slate-400 mt-1.5 leading-relaxed">
              كل خدمة محلية تُفحص فحصاً حقيقياً: هل تعمل؟ هل يمنع المتصفح قراءتها؟ وما الخطوة التالية بدقة.
            </p>
          </div>
          <button type="button" onClick={testAll} disabled={checkingAll || savingHosts} aria-busy={checkingAll} className="shrink-0 btn-primary text-white text-[11px] font-semibold px-3 py-2 rounded-xl flex items-center gap-1.5 disabled:opacity-60 disabled:cursor-wait">
            <Icon name="RefreshCw" size={12} className={checkingAll ? 'animate-spin' : ''} /> {checkingAll ? 'جارٍ فحص الخدمات…' : 'فحص الكل'}
          </button>
        </div>

        <div className="mb-3">
          <QuickConnect onDone={testAll} />
        </div>

        <section className="rounded-2xl border border-indigo-400/20 bg-indigo-500/[0.06] p-3 mb-3" aria-live="polite">
          <div className="flex flex-wrap items-center gap-2">
            <Icon name="Activity" size={13} className="text-indigo-300" />
            <h2 className="text-[11px] font-bold text-slate-100">ملخص الفحص</h2>
            <span className="chip">{completedChecks.length} من {SERVICES.length} خدمات مفحوصة</span>
            {completedChecks.length > 0 && <span className={`chip ${passedChecks === completedChecks.length ? 'chip-on' : ''}`}>{passedChecks} متصلة · {completedChecks.length - passedChecks} تحتاج مراجعة</span>}
            <button type="button" onClick={() => navigate('/help')} className="ms-auto inline-flex items-center gap-1 text-[10px] text-indigo-300 hover:text-indigo-200">
              مركز المساعدة <Icon name="ArrowUpRight" size={10} />
            </button>
          </div>
          <p className="text-[9.5px] text-slate-400 mt-1.5">{completedChecks.length ? 'النتيجة محسوبة من آخر فحص تفصيلي لكل خدمة؛ افتح بطاقة الخدمة لمعرفة الخطوة التالية.' : 'ابدأ بفحص خدمة أو اضغط «فحص الكل» لعرض نتيجة حديثة.'} يُسجّل سجل النشاط حالة الفحص فقط، لا عناوين الاتصال أو تفاصيل الخطأ.</p>
        </section>

        {/* سياق التشغيل */}
        <div className="rounded-2xl glass p-3 mb-3">
          <div className="flex items-center gap-2 mb-2">
            <Icon name="Info" size={13} className="text-indigo-300" />
            <h2 className="text-[11.5px] font-bold text-slate-100">سياق التشغيل</h2>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <span className="chip">
              <Icon name="Link2" size={9} /> <span dir="ltr" className="ltr">{origin || '—'}</span>
            </span>
            <span className={`chip ${secure ? 'chip-on' : ''}`}>
              <Icon name={secure ? 'Lock' : 'AlertTriangle'} size={9} /> {secure ? 'سياق آمن (HTTPS)' : 'غير آمن'}
            </span>
            <span className={`chip ${ep.relay ? 'chip-accent' : ''}`}>
              <Icon name="Workflow" size={9} /> {ep.relay ? 'الطلبات تمرّ عبر الجسر' : 'اتصال مباشر'}
            </span>
            <span className={`chip ${ollama.status === 'online' ? 'chip-on' : ''}`} aria-live="polite">
              <Icon name="Cpu" size={9} /> {ollama.status === 'checking' ? 'حالة Ollama قيد الفحص' : ollama.status === 'online' ? 'Ollama متصل' : 'Ollama غير متصل'}
            </span>
            <span className={`chip ${ollama.status === 'online' && ollama.models.length ? 'chip-accent' : ''}`} aria-live="polite">
              <Icon name="Layers" size={9} /> {ollama.status === 'online' ? (ollama.models.length ? `${ollama.models.length} نموذج مثبت` : 'لا توجد نماذج مثبتة') : 'قائمة النماذج غير متاحة'}
            </span>
          </div>
          <p className="text-[10px] text-slate-500 mt-2 leading-relaxed">
            المتصفح يمنع صفحة عامة من قراءة ردود خدمة على جهازك إلا إذا سمحت الخدمة بمنشأ الموقع.
            لذلك يوجد مساران: اتصال مباشر بعد السماح للمنشأ المحدد، أو تمرير الطلبات عبر الجسر (يُنصح به — يعمل مع
            كل الخدمات دفعة واحدة ويجتاز قيود الشبكة الخاصة في Chrome). لا تسمح بـ CORS لجميع المواقع؛ استخدم منشأ هذا التطبيق أو الجسر.
          </p>
        </div>

        {/* تفعيل السحابة والنماذج */}
        <section className="rounded-2xl glass p-3.5 mb-3" aria-labelledby="cloud-activation-title">
          <div className="flex items-center gap-2 mb-1">
            <Icon name="Cloud" size={13} className="text-cyan-300" />
            <h2 id="cloud-activation-title" className="text-[11.5px] font-bold text-slate-100">تفعيل السحابة والنماذج</h2>
            <button type="button" onClick={probeCloud} disabled={cloudChecking} className="ms-auto inline-flex items-center gap-1 text-[10px] text-cyan-300 hover:text-cyan-200 disabled:opacity-60">
              <Icon name="RefreshCw" size={11} className={cloudChecking ? 'animate-spin' : ''} /> إعادة الفحص
            </button>
          </div>
          <p className="text-[10px] text-slate-500 leading-relaxed mb-2.5">
            مساران للسحابة: نماذج Manus عبر بوابة الخادم (تتطلب جلسة Supabase + قائمة مسموحين)، أو مزوّد بمفتاحك أنت
            (OpenRouter/Groq/Gemini — يُحفظ في ذاكرة الصفحة فقط ويُرسل للخادم لكل طلب دون تخزين). القائمة أدناه تُظهر ما ينقصك الآن بالضبط.
          </p>
          <div className="space-y-1.5">
            {[
              {
                ok: supabaseConfigured,
                title: 'Supabase مُعدّ في الواجهة',
                hint: supabaseConfigured ? 'الحسابات والمزامنة السحابية مفعّلة.' : 'أضف VITE_SUPABASE_URL وVITE_SUPABASE_PUBLISHABLE_KEY إلى .env.local (محليًا) أو متغيرات Vercel ثم أعد البناء/التشغيل — انظر SUPABASE-SETUP.md.',
              },
              {
                ok: Boolean(user?.id),
                title: 'تسجيل الدخول',
                hint: user?.id ? `مسجل بحساب ${user.email || ''}.` : 'سجّل الدخول من «الإعدادات ← الحساب والتخزين السحابي» — بدونه تبقى البيانات على هذا الجهاز فقط.',
              },
              {
                ok: cloudHealth === true,
                pending: cloudChecking || cloudHealth === null,
                title: 'خادم النماذج متصل (Express أو وظائف Vercel)',
                hint: cloudHealth === true ? 'نقطة الصحة /healthz ترد بشكل سليم.' : 'محليًا شغّل npm run dev:full (واجهة + خادم على 8787)، وعلى Vercel تأكد من نشر مجلد api/ مع متغيرات Supabase.',
              },
              {
                ok: cloudManus === 'ready' || cloudManus === 'auth-required' || cloudManus === 'not-allowed',
                pending: cloudChecking,
                title: 'مصادقة Manus مُعدّة على الخادم',
                hint: cloudManus === 'ready'
                  ? `بوابة Manus جاهزة${cloudModelsCount ? ` — ${cloudModelsCount} نموذج متاح` : ''}.`
                  : cloudManus === 'not-allowed'
                    ? 'الخادم جاهز لكن حسابك ليس في قائمة المسموحين — انسخ معرّفك (sub) من بطاقة الحساب وأضفه إلى LLM_ALLOWED_SUBJECTS في بيئة الخادم.'
                    : cloudManus === 'auth-required'
                      ? 'عقد JWT السحابي مُعدّ على الخادم؛ سجّل الدخول للتحقق من صلاحية حسابك.'
                      : 'اضبط SUPABASE_URL وLLM_ALLOWED_SUBJECTS في بيئة الخادم (العقد يُشتق تلقائيًا من Supabase) إضافة إلى بيانات بوابة Forge إن توفرت.',
              },
              {
                ok: cloudManus === 'ready',
                pending: cloudChecking || cloudManus === 'auth-required' || cloudManus === 'unreachable' || cloudManus === null,
                title: 'حسابك مسموح له بنماذج Manus',
                hint: cloudManus === 'ready' ? 'يمكنك اختيار «المحرك السحابي» في المحادثة الآن.' : 'يُتحقق منه تلقائيًا بعد تسجيل الدخول واتصال الخادم.',
              },
              {
                ok: hasProviderKey,
                title: 'مفتاح مزوّد (OpenRouter / Groq / Gemini)',
                hint: hasProviderKey ? 'يوجد مفتاح في ذاكرة الصفحة — مسار المفاتيح جاهز متى سجّلت الدخول واتصل الخادم.' : 'الصق مفتاح أي مزوّد من الإعدادات لاستخدام نماذجه السحابية بمفتاحك (لا يُخزّن ولا يُسجّل على الخادم).',
              },
            ].map((item) => (
              <div key={item.title} className="flex items-start gap-2 rounded-xl border border-white/[0.06] bg-black/20 px-2.5 py-2">
                <span className="mt-1 shrink-0"><StatusDot ok={item.ok} pending={item.pending} /></span>
                <span className="min-w-0">
                  <span className="block text-[11px] font-semibold text-slate-200">{item.title}</span>
                  <span className="block text-[9.5px] leading-relaxed text-slate-500 mt-0.5">{item.hint}</span>
                </span>
              </div>
            ))}
          </div>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            <button type="button" onClick={() => navigate('/settings')} className="inline-flex items-center gap-1 rounded-lg border border-cyan-300/20 bg-cyan-400/[0.07] px-2.5 py-1.5 text-[10px] font-semibold text-cyan-200 hover:bg-cyan-400/[0.12]">
              <Icon name="Cloud" size={11} /> الحساب ومفاتيح المزوّدين
            </button>
            <button type="button" onClick={() => navigate('/chat')} className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-[10px] font-semibold text-slate-300 hover:bg-white/[0.08]">
              <Icon name="MessageSquare" size={11} /> تجربة المحادثة
            </button>
          </div>
        </section>

        {/* العناوين */}
        <div className="rounded-2xl glass p-3.5 mb-3">
          <div className="flex items-center gap-2 mb-2.5">
            <Icon name="Server" size={13} className="text-sky-300" />
            <h2 className="text-[11.5px] font-bold text-slate-100">عناوين الخدمات</h2>
            <span className="text-[9.5px] text-slate-500 ms-auto">تُحفظ مع إعداداتك</span>
          </div>
          <div className="grid sm:grid-cols-3 gap-2">
            {HOST_FIELDS.map(({ key, label, placeholder, icon }) => (
              <label key={key} className="block">
                <span className="flex items-center gap-1 text-[10px] text-slate-400 mb-1">
                  <Icon name={icon} size={10} /> {label}
                </span>
                <input
                  value={form[key]}
                  onChange={(e) => {
                    const value = e.target.value
                    setForm((f) => ({ ...f, [key]: value }))
                    setHostErrors((prev) => ({ ...prev, [key]: '' }))
                  }}
                  onBlur={() => {
                    const checked = validateHost(form[key], label)
                    setHostErrors((prev) => ({ ...prev, [key]: checked.error || '' }))
                  }}
                  placeholder={placeholder}
                  aria-label={`عنوان ${label}`}
                  aria-invalid={!!hostErrors[key]}
                  aria-describedby={hostErrors[key] ? `${key}-error` : `${key}-hint`}
                  dir="ltr"
                  className="field rounded-lg w-full px-2 py-1.5 text-[11px] text-slate-100 ltr text-left outline-none"
                />
                <span id={hostErrors[key] ? `${key}-error` : `${key}-hint`} className={`block text-[9px] mt-1 leading-relaxed ${hostErrors[key] ? 'text-rose-300' : 'text-slate-500'}`}>
                  {hostErrors[key] || 'أدخل http:// أو https:// أو اسم المضيف والمنفذ؛ بلا مسار.'}
                </span>
              </label>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2 mt-2.5">
            <button
              type="button"
              aria-pressed={form.relayServices}
              onClick={() => setForm((f) => ({ ...f, relayServices: !f.relayServices }))}
              className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-[10.5px] font-semibold transition-all ${form.relayServices ? 'border-emerald-400/35 bg-emerald-400/10 text-emerald-200' : 'border-white/10 bg-white/[0.03] text-slate-400'}`}
            >
              <span className={`w-6 h-3.5 rounded-full transition-colors relative ${form.relayServices ? 'bg-emerald-500/70' : 'bg-slate-600'}`}>
                <span className={`absolute top-0.5 w-2.5 h-2.5 rounded-full bg-white transition-all ${form.relayServices ? 'right-0.5' : 'right-3'}`} />
              </span>
              تمرير الطلبات عبر الجسر
            </button>
            <button type="button" onClick={() => saveHosts()} disabled={savingHosts || checkingAll} aria-busy={savingHosts} className="btn-primary text-white text-[10.5px] font-semibold px-3 py-1.5 rounded-lg flex items-center gap-1 disabled:opacity-60 disabled:cursor-wait">
              <Icon name={savingHosts ? 'Loader2' : 'Save'} size={11} className={savingHosts ? 'animate-spin' : ''} /> {savingHosts ? 'جارٍ الحفظ والفحص…' : 'حفظ وتطبيق'}
            </button>
            {savingHosts && <span className="text-[9.5px] text-sky-200" role="status" aria-live="polite">تم الحفظ؛ يعاد فحص عناوين الخدمات الجديدة.</span>}
            {form.relayServices && (
              <span className="text-[9.5px] text-slate-500">يحتاج الجسر مشغّلاً — يمرّر Ollama إلى <span dir="ltr" className="ltr">{ep.pc}/ollama</span></span>
            )}
          </div>
        </div>

        {/* الخدمات */}
        <div className="space-y-2.5">
          {SERVICES.map((s) => {
            const r = results[s.id]
            const serviceOn = s.id === 'ollama' ? ollama.status === 'online' : s.id === 'comfy' ? services.comfy : services.pc
            const on = r ? r.ok : serviceOn
            const pending = !!busy[s.id] || (!r && s.id === 'ollama' && ollama.status === 'checking') || (!r && s.id !== 'ollama' && !services.checked)
            return (
              <section key={s.id} className="rounded-2xl glass p-3.5">
                <div className="flex items-center gap-2.5">
                  <span className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 border ${on ? 'bg-emerald-400/10 border-emerald-400/25' : 'bg-white/[0.04] border-white/[0.08]'}`}>
                    <Icon name={s.icon} size={14} className={on ? 'text-emerald-300' : 'text-slate-400'} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <StatusDot ok={on} pending={pending} />
                      <h3 className="text-[12px] font-bold text-slate-100 truncate">{s.title}</h3>
                    </div>
                    <p className="text-[9px] text-slate-500 mt-0.5" aria-live="polite">{pending ? 'جارٍ التحقق من الاتصال…' : on ? 'الخدمة متصلة' : 'الخدمة غير متصلة'}</p>
                    <p className="text-[10px] text-slate-500 mt-0.5 leading-relaxed">{s.why}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => test(s.id)}
                    disabled={busy[s.id] || savingHosts}
                    aria-label={`إعادة فحص ${s.title}`}
                    aria-busy={!!busy[s.id]}
                    className="shrink-0 text-[10.5px] font-semibold px-2.5 py-1.5 rounded-lg border border-white/10 bg-white/[0.04] hover:bg-white/[0.08] text-slate-200 flex items-center gap-1 disabled:opacity-60 disabled:cursor-wait"
                  >
                    <Icon name="ScanSearch" size={11} className={busy[s.id] ? 'animate-spin' : ''} /> فحص
                  </button>
                </div>

                {r && (
                  <div className="mt-2.5 rounded-xl border border-white/[0.07] bg-black/25 p-2.5">
                    <div className="space-y-1">
                      {r.steps.map((st, i) => (
                        <div key={i} className="flex items-start gap-1.5 text-[10px] leading-relaxed">
                          <Icon name={st.ok ? 'Check' : 'X'} size={10} className={`mt-0.5 shrink-0 ${st.ok ? 'text-emerald-400' : 'text-rose-400'}`} />
                          <span className="text-slate-400">
                            <span className="text-slate-300 font-semibold">{st.label}: </span>{st.detail}
                          </span>
                        </div>
                      ))}
                    </div>

                    {!r.ok && (
                      <div className="mt-2 pt-2 border-t border-white/[0.06]">
                        <p className="text-[10.5px] font-bold text-amber-200 mb-1 flex items-center gap-1">
                          <Icon name="Wrench" size={11} /> {s.fixTitle}
                        </p>
                        <p className="text-[9.5px] text-slate-500 mb-1.5 leading-relaxed">{s.fixNote}</p>
                        <div className="space-y-1">
                          {r.hints.filter((h) => !h.includes('*')).map((h, i) => <CopyLine key={i} text={h} />)}
                        </div>
                        {s.id === 'pc' && (
                          <div className="flex flex-wrap gap-1.5 mt-2">
                            <button onClick={() => download(renderBridgeScript(), BRIDGE_FILENAME, 'text/javascript')} className="text-[10px] px-2 py-1 rounded-lg btn-primary text-white font-semibold flex items-center gap-1">
                              <Icon name="Download" size={10} />bridge-v10.cjs · v10
                            </button>
                            <button onClick={() => download(START_WINDOWS, 'start-bridge.bat', 'application/bat')} className="text-[10px] px-2 py-1 rounded-lg border border-white/12 text-slate-200 hover:bg-white/[0.07] flex items-center gap-1">
                              <Icon name="Download" size={10} />start-bridge.bat
                            </button>
                            <button onClick={() => download(START_UNIX, 'start-bridge.sh', 'text/x-shellscript')} className="text-[10px] px-2 py-1 rounded-lg border border-white/12 text-slate-200 hover:bg-white/[0.07] flex items-center gap-1">
                              <Icon name="Download" size={10} />start-bridge.sh
                            </button>
                          </div>
                        )}
                        {s.id === 'comfy' && (
                          <div className="mt-1.5"><CopyLine text={COMFY_SETUP} label="من مجلد ComfyUI" /></div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </section>
            )
          })}
        </div>

        {/* الجسر */}
        <section className="rounded-2xl glass p-3.5 mt-3">
          <div className="flex items-center gap-2 mb-1.5">
            <Icon name="Terminal" size={13} className="text-violet-300" />
            <h2 className="text-[11.5px] font-bold text-slate-100">جسر التحكم v{BRIDGE_VERSION} — النسخة المطلوبة</h2>
          </div>
          <p className="text-[10px] text-slate-400 leading-relaxed mb-2">
            الملف المطلوب هو bridge-v10.cjs (v10) ويعمل بـ Node.js. استبدل أي نسخة أقدم وأوقفها قبل تشغيل هذا الملف. ينفّذ أوامرك، يقرأ ويكتب الملفات، ويمرّر Ollama وComfyUI — فيكفي تشغيله
            لتصل كل الخدمات. شغّله مرة واحدة وأبقِ نافذته مفتوحة.
          </p>
          <div className="grid sm:grid-cols-3 gap-1.5 mb-2">
            {[
              '١. ثبّت Node.js من nodejs.org (إصدار LTS)',
              `٢. نزّل ${BRIDGE_FILENAME} وstart-bridge.bat في مجلد واحد`,
              '٣. شغّل start-bridge.bat ثم اضغط «فحص»',
            ].map((t) => (
              <div key={t} className="text-[10px] text-slate-300 bg-white/[0.03] border border-white/[0.06] rounded-lg px-2 py-1.5 leading-relaxed">{t}</div>
            ))}
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" onClick={() => download(renderBridgeScript(), BRIDGE_FILENAME, 'text/javascript')} className="text-[10.5px] px-2.5 py-1.5 rounded-lg btn-primary text-white font-semibold flex items-center gap-1.5">
              <Icon name="Download" size={11} /> تنزيل bridge-v10.cjs · v10
            </button>
            <button
              type="button"
              aria-label="نسخ كود الجسر إلى الحافظة"
              onClick={() => { copyText(renderBridgeScript()).then(() => pushToast('نُسخ كود الجسر', 'ok')).catch((err) => pushToast(err?.message || 'تعذّر النسخ — جرّب اتصالاً آمناً أو انسخ النص يدوياً', 'error')) }}
              className="text-[10.5px] px-2.5 py-1.5 rounded-lg border border-white/12 text-slate-200 hover:bg-white/[0.07] flex items-center gap-1.5"
            >
              <Icon name="Copy" size={11} /> نسخ الكود
            </button>
            <button type="button" disabled={savingHosts || checkingAll} onClick={() => { const nextForm = { ...form, relayServices: true }; setForm(nextForm); saveHosts(nextForm) }} className="text-[10.5px] px-2.5 py-1.5 rounded-lg border border-emerald-400/30 bg-emerald-400/10 text-emerald-200 font-semibold flex items-center gap-1.5 disabled:opacity-60 disabled:cursor-wait">
              <Icon name="Workflow" size={11} /> تفعيل التمرير عبر الجسر
            </button>
          </div>
          <p className="text-[9.5px] text-amber-300/80 mt-2 leading-relaxed flex gap-1.5">
            <Icon name="AlertTriangle" size={11} className="shrink-0 mt-0.5" />
            الجسر ينفّذ أي أمر يُرسل إليه بصلاحيات حسابك. لا تفتحه على شبكة مشتركة، وأغلقه عند الانتهاء.
            التطبيق لا يرسل شيئاً من نفسه — كل أمر يمرّ ببطاقة تأكيد عندك.
          </p>
        </section>

        {/* لِمَ لا يعمل مباشرة */}
        <section className="rounded-2xl border border-white/[0.07] bg-white/[0.02] p-3.5 mt-3">
          <h2 className="text-[11.5px] font-bold text-slate-100 mb-1.5 flex items-center gap-1.5">
            <Icon name="ShieldCheck" size={13} className="text-slate-400" /> لِمَ كل هذا؟ (بصراحة)
          </h2>
          <ul className="space-y-1 text-[10px] text-slate-400 leading-relaxed list-disc ps-4">
            <li>المتصفح لا يسمح لصفحة على الإنترنت بفتح منفذ على جهازك دون إذن الخدمة نفسها (CORS).</li>
            <li>Chrome يضيف قيد «الشبكة الخاصة» ويرفض الردود التي لا تحمل رأساً خاصاً — لذلك الجسر أفضل مسار.</li>
            <li>الخدمات الثلاث تعمل على جهازك أنت؛ من يفتح رابط التطبيق من جهاز آخر لن يرى نماذجك (وهذا صحيح ومقصود).</li>
            <li>ولا يمكن تجاوز هذا من داخل التطبيق: أي «حل» يزعم غير ذلك سيكون وهمياً.</li>
          </ul>
        </section>
      </div>
    </div>
  )
}
