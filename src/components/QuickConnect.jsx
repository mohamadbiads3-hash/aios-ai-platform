import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Icon from './Icon'
import { useApp } from '../hooks/useAppState'
import { useQuickConnect } from '../hooks/useQuickConnect'
import { BRIDGE_SCRIPT, BRIDGE_VERSION, BRIDGE_FILENAME, START_WINDOWS, START_UNIX } from '../bridgeScript'
import { saveTextFile } from '../fileExport'
import { setBridgeToken, hasBridgeToken } from '../engine'

function bridgeScriptForOrigin() {
  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  return BRIDGE_SCRIPT.replace("'__AIOS_APP_ORIGIN__'", JSON.stringify(origin))
}

function Cmd({ text, note }) {
  const { pushToast } = useApp()
  return (
    <button
      onClick={() => navigator.clipboard.writeText(text).then(() => pushToast('تم النسخ', 'ok')).catch(() => pushToast('تعذّر النسخ', 'error'))}
      className="group w-full flex items-center gap-2 codeblock text-[10.5px] text-indigo-700 bg-[#f8fafc] border border-black/[0.08] rounded-lg px-2 py-1.5 hover:border-indigo-400/45 transition-colors"
      dir="ltr"
    >
      <Icon name="Copy" size={10} className="shrink-0 text-slate-500 group-hover:text-indigo-700" />
      <span className="ltr flex-1 truncate text-left">{text}</span>
      {note && <span className="text-[9px] text-slate-500 shrink-0" dir="rtl">{note}</span>}
    </button>
  )
}

export default function QuickConnect({ onDone, conversationOnly = false }) {
  const { settings, setSettings, pushToast } = useApp()
  const { state, info, connect, endpoint } = useQuickConnect()
  const [host, setHost] = useState(settings.bridgeHost || 'http://localhost:8090')
  const [showAdvanced, setShowAdvanced] = useState(false)
  const [pairingToken, setPairingToken] = useState('')
  const [paired, setPaired] = useState(() => hasBridgeToken())
  const navigate = useNavigate()

  const online = state === 'online'
  const outdated = state === 'outdated'
  const busy = state === 'checking'

  const downloadBridge = async () => {
    try {
      await saveTextFile(bridgeScriptForOrigin(), BRIDGE_FILENAME, 'text/javascript')
      pushToast(`تم تنزيل ${BRIDGE_FILENAME} v${BRIDGE_VERSION} — أوقف النسخة القديمة ثم شغّل الملف الجديد`, 'ok')
    } catch (err) {
      pushToast(err?.say || 'تعذّر التنزيل هنا — افتح التطبيق المنشور', 'error')
    }
  }

  const oneCommand = async () => {
    // أمر جاهز: ينتقل إلى مجلد التنزيلات ويشغّل الجسر الذي نزّلته للتو
    const cmd = 'cd /d "%USERPROFILE%\\Downloads" && node bridge-v10.cjs'
    try {
      await navigator.clipboard.writeText(cmd)
      pushToast('تم نسخ أمر التشغيل — نزّل الملف أولاً ثم الصق الأمر', 'ok')
    } catch {
      pushToast('تعذّر النسخ — نزّل الملف ثم نفّذ: node bridge-v10.cjs', 'error')
    }
  }

  return (
    <section className="rounded-2xl border border-black/[0.08] bg-white/[0.025] p-3.5">
      <div className="flex items-center gap-2 mb-1">
        <span className="w-8 h-8 rounded-xl grad-primary flex items-center justify-center shrink-0">
          <Icon name="Link2" size={15} className="text-slate-900" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-[12.5px] font-bold text-slate-900">ربط الكمبيوتر بثوانٍ</h3>
          <p className="text-[10px] text-slate-500">عملية واحدة: تنزيل، تشغيل، ثم اربط — والباقي تلقائي.</p>
        </div>
        <span className={`shrink-0 flex items-center gap-1 text-[10px] px-2 py-1 rounded-lg border ${
          online ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-700'
            : outdated ? 'border-amber-400/30 bg-amber-400/10 text-amber-700'
              : state === 'offline' ? 'border-rose-400/30 bg-rose-400/10 text-rose-600'
              : 'border-black/10 bg-black/[0.05] text-slate-500'
        }`}>
          <span className={`w-1.5 h-1.5 rounded-full ${online ? 'bg-emerald-400 dot-live' : outdated ? 'bg-amber-400' : state === 'offline' ? 'bg-rose-400' : 'bg-slate-500'}`} />
          {busy ? 'يفحص…' : online ? `متصل · v${info?.version || BRIDGE_VERSION}` : outdated ? `قديم · v${info?.version || 0} (المطلوب v${BRIDGE_VERSION})` : state === 'offline' ? 'غير متصل' : 'جاهز للربط'}
        </span>
      </div>

      <div className="grid sm:grid-cols-3 gap-1.5 mt-2.5">
        {[
          { n: 1, icon: 'Download', title: `نزّل ${BRIDGE_FILENAME}`, desc: `الجسر المطلوب حالياً هو v${BRIDGE_VERSION}؛ استبدل النسخة القديمة.` },
          { n: 2, icon: 'Terminal', title: 'شغّله', desc: 'أمر واحد في نافذة الطرفية، واتركها مفتوحة.' },
          { n: 3, icon: 'KeyRound', title: 'اقترن ثم اربط', desc: 'الصق الرمز الظاهر في الطرفية أدناه؛ يبقى في جلسة التبويب فقط.' },
        ].map((s) => (
          <div key={s.n} className="rounded-xl border border-black/[0.08] bg-[#f8fafc]/60 px-2.5 py-2">
            <div className="flex items-center gap-1.5 mb-1">
              <span className="w-4 h-4 rounded-md bg-indigo-500/20 text-indigo-700 text-[9px] font-bold flex items-center justify-center">{s.n}</span>
              <Icon name={s.icon} size={11} className="text-indigo-700" />
              <span className="text-[10.5px] font-bold text-slate-800">{s.title}</span>
            </div>
            <p className="text-[9.5px] text-slate-500 leading-relaxed">{s.desc}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-1.5 mt-2.5">
        <button onClick={() => connect()} className="btn-primary text-slate-900 text-[11px] font-semibold px-3 py-1.5 rounded-lg flex items-center gap-1.5">
          {busy ? <Icon name="Loader2" size={12} className="animate-spin" /> : <Icon name="Zap" size={12} />}
          اربط الآن تلقائياً
        </button>
        <button onClick={downloadBridge} className="text-[11px] px-2.5 py-1.5 rounded-lg border border-black/10 bg-black/[0.05] hover:bg-black/[0.05] text-slate-800 flex items-center gap-1.5">
          <Icon name="Download" size={12} /> تنزيل bridge-v10.cjs · v10
        </button>
        <button onClick={oneCommand} className="text-[11px] px-2.5 py-1.5 rounded-lg border border-indigo-400/25 bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-700 flex items-center gap-1.5">
          <Icon name="Command" size={12} /> أمر تشغيل كامل
        </button>
        <button onClick={() => setShowAdvanced((v) => !v)} className="text-[10.5px] text-slate-500 hover:text-slate-700 flex items-center gap-1 ms-auto">
          <Icon name="Sliders" size={11} /> متقدّم
        </button>
      </div>

      <div className="mt-2 flex gap-1.5">
        <input
          type="password"
          autoComplete="off"
          aria-label="رمز اقتران الجسر المحلي"
          value={pairingToken}
          onChange={(e) => setPairingToken(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && pairingToken.trim()) { if (setBridgeToken(pairingToken)) { setPairingToken(''); setPaired(true); connect() } else pushToast('رمز الاقتران غير صالح', 'error') } }}
          placeholder={paired ? 'رمز محفوظ لهذه الجلسة؛ أدخل رمزاً جديداً للتبديل' : 'ألصق رمز الجسر من الطرفية'}
          className="field rounded-lg flex-1 min-w-0 px-2 py-1.5 text-[10px] ltr text-left"
        />
        <button
          onClick={() => { if (setBridgeToken(pairingToken)) { setPairingToken(''); setPaired(true); connect() } else pushToast('رمز الاقتران غير صالح', 'error') }}
          disabled={!pairingToken.trim()}
          className="rounded-lg px-2.5 py-1.5 bg-indigo-500/20 border border-indigo-400/20 text-indigo-700 text-[10px] disabled:opacity-40"
        >تحقق واربط</button>
        {paired && <button onClick={() => { setBridgeToken(''); setPaired(false); pushToast('أُزيل الرمز من جلسة التبويب', 'info') }} className="rounded-lg px-2 py-1.5 border border-black/10 text-slate-700 text-[10px]">نسيان</button>}
      </div>
      <p className="text-[9px] text-slate-500 mt-1">لا تشارك الرمز. هذا الملف هو جسر v10؛ أعد تنزيله عند تغيير نطاق التطبيق، ولن يقبل نطاقات أخرى.</p>

      {showAdvanced && (
        <div className="mt-2 space-y-1.5">
          <div className="flex gap-1.5">
            <input
              value={host}
              onChange={(e) => setHost(e.target.value)}
              dir="ltr"
              placeholder="http://localhost:8090"
              className="field rounded-lg flex-1 px-2 py-1.5 text-[11px] text-slate-900 outline-none ltr text-left"
            />
            <button
              onClick={() => { setSettings({ bridgeHost: host }); pushToast('تم تحديث عنوان الجسر', 'ok') }}
              className="text-[10.5px] px-2.5 py-1.5 rounded-lg btn-primary text-slate-900 font-semibold"
            >
              حفظ
            </button>
          </div>
          <Cmd text="node bridge-v10.cjs" note="بعد التنزيل" />
          <div className="grid sm:grid-cols-2 gap-1.5">
            <button
              onClick={() => saveTextFile(START_WINDOWS, 'start-bridge.bat', 'text/plain').catch(() => pushToast('تعذّر التنزيل', 'error'))}
              className="text-[10px] px-2 py-1.5 rounded-lg border border-black/10 text-slate-700 hover:bg-black/[0.05] flex items-center justify-center gap-1"
            >
              <Icon name="Download" size={10} /> start-bridge.bat (ويندوز)
            </button>
            <button
              onClick={() => saveTextFile(START_UNIX, 'start-bridge.sh', 'text/plain').catch(() => pushToast('تعذّر التنزيل', 'error'))}
              className="text-[10px] px-2 py-1.5 rounded-lg border border-black/10 text-slate-700 hover:bg-black/[0.05] flex items-center justify-center gap-1"
            >
              <Icon name="Download" size={10} /> start-bridge.sh (ماك/لينكس)
            </button>
          </div>
          <p className="text-[9.5px] text-slate-500 leading-relaxed">
            العنوان الحالي: <span dir="ltr" className="ltr text-slate-500">{endpoint}</span> — إن كان المنفذ 8090 مستخدماً،
            شغّل الجسر بمنفذ آخر واكتبه هنا.
          </p>
        </div>
      )}

      {outdated && (
        <div className="mt-2.5 rounded-xl border border-amber-400/25 bg-amber-400/[0.07] px-2.5 py-2 anim-fade">
          <p className="text-[10.5px] font-bold text-amber-700">تم العثور على جسر قديم v{info?.version || 0} — المطلوب v{BRIDGE_VERSION}</p>
          <p className="text-[9.5px] text-amber-700/80 leading-relaxed mt-1">نزّل {BRIDGE_FILENAME}، أوقف نافذة الجسر القديمة، ثم شغّل الملف الجديد وأدخل رمز الاقتران الجديد.</p>
          <button onClick={downloadBridge} className="mt-1.5 text-[10px] px-2.5 py-1 rounded-lg btn-primary text-slate-900 font-semibold flex items-center gap-1"><Icon name="Download" size={10} /> تنزيل v{BRIDGE_VERSION}</button>
        </div>
      )}

      {online && (
        <div className="mt-2.5 rounded-xl border border-emerald-400/25 bg-emerald-400/[0.07] px-2.5 py-2 anim-fade">
          <div className="flex items-center gap-1.5 mb-0.5">
            <Icon name="CheckCircle2" size={12} className="text-emerald-700" />
            <span className="text-[11px] font-bold text-emerald-700">متصل بجهازك الآن</span>
          </div>
          <p className="text-[9.5px] text-emerald-700/80 leading-relaxed">
            {info?.platform ? `النظام: ${info.platform} · جسر v${info.version || BRIDGE_VERSION} · ` : `جسر v${info?.version || BRIDGE_VERSION} · `}
            {conversationOnly ? 'اتصال المحادثة جاهز لإرسال الخطط بعد مراجعتها.' : 'تمرير الطلبات مُفعّل تلقائياً — يمكنك تنزيل النماذج وتنفيذ الأوامر فوراً.'}
          </p>
          <div className="flex gap-1.5 mt-1.5">
            {!conversationOnly && (
              <>
                <button onClick={() => navigate('/pc')} className="text-[10px] px-2 py-1 rounded-lg bg-emerald-500/20 text-emerald-700 border border-emerald-400/25">
                  فتح مركز الكمبيوتر
                </button>
                <button onClick={() => navigate('/models')} className="text-[10px] px-2 py-1 rounded-lg bg-black/[0.05] text-slate-800 border border-black/10">
                  النماذج المحلية
                </button>
              </>
            )}
            {onDone && <button onClick={onDone} className="text-[10px] px-2 py-1 rounded-lg bg-black/[0.05] text-slate-700 border border-black/10">{conversationOnly ? 'إغلاق إعداد الاتصال' : 'تم'}</button>}
          </div>
        </div>
      )}
    </section>
  )
}
