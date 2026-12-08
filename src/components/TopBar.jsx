import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Icon from './Icon'
import { useApp } from '../hooks/useAppState'
import { formatBytes, CLOUD_PROFILES, CLOUD_PROVIDERS, findCloudProfile, ollamaUnload, keyedCloudCheck } from '../engine'
import { readProviderKey, writeProviderKey } from '../lib/provider-key-store'
import { saveTextFile } from '../fileExport'
import { assessModel, loadCachedDeviceProfile, FIT_TIERS, deviceKnown } from '../lib/deviceProfile'

function useOutside(ref, onClose) {
  useEffect(() => {
    const handler = (e) => {
      if (ref.current && !ref.current.contains(e.target)) onClose()
    }
    document.addEventListener('mousedown', handler)
    document.addEventListener('touchstart', handler, { passive: true })
    return () => {
      document.removeEventListener('mousedown', handler)
      document.removeEventListener('touchstart', handler)
    }
  }, [ref, onClose])
}

export default function TopBar({ onOpenMenu, onOpenCapabilities, onOpenSettings, onOpenPalette }) {
  const {
    settings, setSettings, ollama, refreshOllama, conversations, activeId,
    pushToast, createConversation, localReady, notifications, clearNotifications,
  } = useApp()
  const navigate = useNavigate()
  const [modelOpen, setModelOpen] = useState(false)
  const [puterLoginOpen, setPuterLoginOpen] = useState(false)
  const [puterTokenDraft, setPuterTokenDraft] = useState('')
  const [pendingProvider, setPendingProvider] = useState(null)
  const [providerLoginOpen, setProviderLoginOpen] = useState(false)
  const [providerKeyDraft, setProviderKeyDraft] = useState('')
  const [bellOpen, setBellOpen] = useState(false)
  const [notifLastRead, setNotifLastRead] = useState(() => { try { return Number(localStorage.getItem('aios_notif_read_at') || 0) } catch { return 0 } })
  const bellRef = useRef(null)
  const unreadCount = notifications.filter((n) => n.at > notifLastRead).length
  const openBell = () => {
    setBellOpen((v) => !v)
    const now = Date.now()
    setNotifLastRead(now)
    try { localStorage.setItem('aios_notif_read_at', String(now)) } catch { /* ignore */ }
  }
  const [exportOpen, setExportOpen] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const modelRef = useRef(null)
  const exportRef = useRef(null)

  useOutside(modelRef, () => setModelOpen(false))
  useOutside(exportRef, () => setExportOpen(false))
  useOutside(bellRef, () => setBellOpen(false))

  const isLocal = settings.provider === 'local'

  const setProvider = async (provider) => {
    setSettings({ provider })
    if (provider === 'local' && ollama.status !== 'online') {
      const models = await refreshOllama()
      if (!models.length) pushToast('Ollama غير متصل — راجع تعليمات التشغيل في الإعدادات', 'warn')
      else pushToast(`تم الاتصال بـ Ollama — ${models.length} نموذج متاح`, 'ok')
    }
    if (provider === 'cloud') pushToast('تم التبديل إلى المحرّك السحابي', 'info')
  }

  const doRefresh = async () => {
    setRefreshing(true)
    const models = await refreshOllama()
    setRefreshing(false)
    if (models.length) pushToast(`تم العثور على ${models.length} نموذج محلي`, 'ok')
    else pushToast('لم يُعثر على Ollama على هذا الجهاز', 'warn')
  }

  const exportConversation = async (format) => {
    setExportOpen(false)
    const conv = conversations.find((c) => c.id === activeId)
    if (!conv || !conv.messages?.length) { pushToast('لا توجد محادثة مفتوحة لتصديرها', 'warn'); return }
    const stamp = new Date().toISOString().slice(0, 10)
    try {
      if (format === 'json') {
        const payload = {
          title: conv.title,
          exportedAt: new Date().toISOString(),
          model: conv.model || (isLocal ? settings.localModel : 'cloud'),
          messages: conv.messages.map((m) => ({ role: m.role, content: m.content, images: m.images || [] })),
        }
        await saveTextFile(JSON.stringify(payload, null, 2), `محادثة-${stamp}.json`, 'application/json')
      } else {
        const txt = conv.messages
          .map((m) => `${m.role === 'user' ? '👤 أنت' : '🤖 المساعد'}:\n${m.content}`)
          .join('\n\n────────────────\n\n')
        await saveTextFile(`# ${conv.title}\n\n${txt}`, `محادثة-${stamp}.txt`, 'text/plain')
      }
      pushToast('تم تصدير المحادثة', 'ok')
    } catch (err) {
      pushToast(err?.say || 'تعذّر تصدير المحادثة', 'error')
    }
  }

  const attach = () => {
    if (!activeId) createConversation()
    navigate('/chat')
    setTimeout(() => window.dispatchEvent(new CustomEvent('aios:attach')), 60)
  }

  const activeName = isLocal
    ? (settings.localModel || 'اختر نموذجاً محلياً')
    : (settings.cloudModel || 'المحرّك السحابي')

  const pickCloudProvider = async (providerId) => {
    const p = CLOUD_PROVIDERS.find((x) => x.id === providerId) || CLOUD_PROVIDERS[0]
    setModelOpen(false)
    setSettings({ provider: 'cloudkey', cloudProvider: p.id, cloudModel: p.id === 'pollinations' ? 'openai-fast' : '' })
    // جاهز فورًا: Pollinations بلا مفتاح
    if (p.ready || p.id === 'pollinations') {
      pushToast(`تم اختيار ${p.name} — جاهز فورًا بلا مفتاح`, 'ok')
      return
    }
    // مفتاح موجود في الجلسة؟ فعّل النموذج الأول حيًّا
    if (readProviderKey(p.id)) {
      try {
        const res = await keyedCloudCheck(p.id)
        if (res.ok && res.models?.length) {
          setSettings({ cloudProvider: p.id, cloudModel: res.models[0] })
          pushToast(`${p.name} جاهز — ${res.models.length} نموذج متاح`, 'ok')
          return
        }
        pushToast(res.error || 'المفتاح لا يعمل — أعد لصقه من الإعدادات', 'warn')
      } catch { /* تظهر رسالة أسفل */ }
      navigate('/settings')
      return
    }
    // لا مفتاح بعد: افتح صفحة دخول المزوّد الرسمية فورًا ثم لصق المفتاح
    const loginUrl = p.loginUrl || `https://${p.keyHint}`
    window.open(loginUrl, '_blank', 'noopener,noreferrer')
    setPendingProvider(p)
    setProviderLoginOpen(true)
  }

  return (
    <div className="shrink-0 z-30 glass border-b border-white/[0.07] pt-[env(safe-area-inset-top,0px)]">
      <div className="h-[54px] px-2.5 md:px-4 flex items-center gap-1.5 md:gap-2.5">
        <button
          onClick={onOpenMenu}
          className="md:hidden p-2 rounded-xl text-slate-300 hover:bg-white/[0.07] transition-colors"
          title="القائمة"
        >
          <Icon name="PanelLeftOpen" size={18} />
        </button>

        {/* اختيار النموذج */}
        <div className="relative min-w-0" ref={modelRef}>
          <button
            onClick={() => { setModelOpen((v) => !v); if (!modelOpen) refreshOllama(true) }}
            className="flex items-center gap-2 px-3 py-2 min-h-[42px] rounded-xl border border-white/10 bg-white/[0.04] hover:bg-white/[0.08] hover:border-white/20 transition-all max-w-[122px] sm:max-w-[190px] md:max-w-[290px]"
          >
            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${isLocal ? (localReady ? 'bg-emerald-400' : 'bg-rose-400') : 'bg-sky-400'}`} />
            <span className="text-[11.5px] md:text-[12.5px] font-semibold text-slate-100 truncate">{activeName}</span>
            <Icon name="ChevronDown" size={13} className={`text-slate-400 shrink-0 transition-transform ${modelOpen ? 'rotate-180' : ''}`} />
          </button>

          {modelOpen && (
            <div className="absolute top-[calc(100%+8px)] right-0 w-[300px] md:w-[350px] glass rounded-2xl shadow-2xl shadow-black/60 overflow-hidden anim-pop z-50">
              <div className="px-3 py-2.5 border-b border-white/[0.07] flex items-center justify-between">
                <span className="text-[11px] font-bold text-slate-300">اختيار النموذج</span>
                <button onClick={doRefresh} className="flex items-center gap-1 text-[10.5px] text-indigo-300 hover:text-indigo-200">
                  <Icon name="RefreshCw" size={11} className={refreshing ? 'animate-spin' : ''} /> تحديث
                </button>
              </div>

              <div className="max-h-[300px] overflow-y-auto scroll-thin p-1.5">
                {CLOUD_PROVIDERS.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => pickCloudProvider(p.id)}
                    className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-lg transition-colors ${settings.provider === 'cloudkey' && settings.cloudProvider === p.id ? 'bg-sky-500/12 border border-sky-400/25' : 'hover:bg-white/[0.05] border border-transparent'}`}
                  >
                    <span className="w-7 h-7 rounded-lg bg-gradient-to-br from-sky-500/30 to-indigo-500/20 border border-white/10 flex items-center justify-center shrink-0">
                      <Icon name="Cloud" size={13} className="text-sky-300" />
                    </span>
                    <span className="flex-1 text-right min-w-0">
                      <span className="block text-[12px] font-semibold text-slate-100 truncate">{p.name}</span>
                      <span className="block text-[10px] text-slate-400 truncate">
                        {p.id === 'pollinations' ? 'بلا مفتاح وبلا تنزيل — جاهز فورًا'
                          : p.id === 'puter' ? 'مجاني بتوكن Puter — أكثر من 500 نموذج'
                          : p.id === 'cerebras' ? 'سريع جدًا — بمفتاح مجاني'
                          : p.id === 'sambanova' ? 'مجاني بمفتاح'
                          : p.id === 'openai' ? 'بمفتاحك الشخصي'
                          : 'بمفتاحك — اختره ثم ضع المفتاح من الإعدادات'}
                      </span>
                    </span>
                    {settings.provider === 'cloudkey' && settings.cloudProvider === p.id && <Icon name="Check" size={13} className="text-sky-300" />}
                  </button>
                ))}

                <div className="px-2 pt-2 pb-1 flex items-center justify-between">
                  <span className="text-[10px] font-semibold text-slate-500">مسارات سحابية — بلا مفاتيح</span>
                  <span className="text-[9px] text-sky-300/80">{findCloudProfile(settings.cloudProfile).name}</span>
                </div>
                <div className="flex flex-wrap gap-1 px-1.5 pb-1.5">
                  {CLOUD_PROFILES.map((p) => (
                    <button
                      key={p.id}
                      onClick={() => { setSettings({ cloudProfile: p.id, provider: 'cloudkey', cloudProvider: settings.cloudProvider || 'pollinations', cloudModel: settings.cloudModel || 'openai-fast' }); setModelOpen(false) }}
                      className={`text-[9.5px] px-1.5 py-1 rounded-md border flex items-center gap-1 transition-colors ${settings.cloudProfile === p.id && settings.provider !== 'local' ? 'border-sky-400/40 bg-sky-500/15 text-sky-200' : 'border-white/[0.07] text-slate-400 hover:bg-white/[0.05]'}`}
                    >
                      <Icon name={p.icon} size={9} /> {p.name}
                    </button>
                  ))}
                </div>

                <div className="px-2 pt-1 pb-1 flex items-center justify-between">
                  <span className="text-[10px] font-semibold text-slate-500">نماذج Ollama المحلية</span>
                  <span className={`text-[9.5px] px-1.5 py-0.5 rounded ${ollama.status === 'online' ? 'text-emerald-300 bg-emerald-400/10' : 'text-rose-300 bg-rose-400/10'}`}>
                    {ollama.status === 'online' ? `${ollama.models.length} متاح` : 'غير متصل'}
                  </span>
                </div>

                {ollama.models.length === 0 && (
                  <p className="px-2.5 py-2 text-[10.5px] text-slate-500 leading-relaxed">
                    لا نماذج محلية مكتشفة. تأكد من تشغيل Ollama ثم اضغط تحديث.
                  </p>
                )}

                {ollama.models.map((m) => {
                  const dev = loadCachedDeviceProfile()
                  const fitA = deviceKnown(dev) ? assessModel(m, dev, { numCtx: settings.numCtx }) : null
                  return (
                  <button
                    key={m.name}
                    onClick={() => {
                      if (fitA?.tier === 'risk' && !window.confirm(`تحذير: هذا النموذج خطير على جهازك\n\n${fitA.reason}\n\nاختياره قد يعلّق الحاسوب. متابعة؟`)) return
                      if (settings.localModel && settings.localModel !== m.name) ollamaUnload(settings.localModel).catch(() => {})
                      setSettings({ provider: 'local', localModel: m.name, ...(fitA ? { numCtx: Math.min(settings.numCtx || 8192, fitA.recommendedCtx || 8192) } : {}) })
                      setModelOpen(false)
                    }}
                    className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg transition-colors ${isLocal && settings.localModel === m.name ? 'bg-indigo-500/15 border border-indigo-400/25' : 'hover:bg-white/[0.05] border border-transparent'}`}
                  >
                    <Icon name="Cpu" size={12} className="text-indigo-300 shrink-0" />
                    <span className="flex-1 text-right min-w-0">
                      <span className="block text-[11.5px] text-slate-100 truncate ltr text-right" dir="ltr">{m.name}</span>
                      <span className="block text-[9.5px] text-slate-500">{formatBytes(m.size)}{fitA?.footprint ? ` · ~${fitA.footprint.totalGB} ج.ب ذاكرة` : ''}</span>
                    </span>
                    {fitA && <span className={`chip shrink-0 ${fitA.tier === 'ideal' ? 'chip-on' : fitA.tier === 'risk' ? 'border border-rose-400/30 bg-rose-500/10 text-rose-200' : (fitA.tier === 'tight' || fitA.tier === 'reduced') ? 'border border-amber-400/30 bg-amber-500/10 text-amber-200' : 'chip-accent'}`} title={fitA.reason}>{FIT_TIERS[fitA.tier].short}</span>}
                    {isLocal && settings.localModel === m.name && <Icon name="Check" size={12} className="text-indigo-300" />}
                  </button>
                  )
                })}
              </div>

              <button
                onClick={() => { setModelOpen(false); navigate('/models') }}
                className="w-full flex items-center justify-center gap-1.5 px-3 py-2.5 border-t border-white/[0.07] text-[11.5px] font-semibold text-indigo-300 hover:bg-indigo-500/10 transition-colors"
              >
                <Icon name="Download" size={13} /> تنزيل وإدارة النماذج
              </button>
            </div>
          )}
        </div>

        {/* مفتاح المحلي/السحابي */}
        <div className="flex items-center rounded-xl border border-white/10 bg-white/[0.03] p-0.5 shrink-0">
          <button
            onClick={() => setProvider('local')}
            className={`px-2.5 md:px-3 py-1.5 min-h-[36px] rounded-[10px] text-[10.5px] md:text-[11px] font-semibold transition-all flex items-center gap-1 ${isLocal ? 'grad-primary text-white shadow-lg shadow-blue-900/40' : 'text-slate-400 hover:text-slate-200'}`}
          >
            <Icon name="Cpu" size={11} /> <span className="hidden sm:inline">محلي</span>
          </button>
          <button
            onClick={() => setProvider('cloudkey')}
            className={`px-2.5 md:px-3 py-1.5 min-h-[36px] rounded-[10px] text-[10.5px] md:text-[11px] font-semibold transition-all flex items-center gap-1 ${settings.provider === 'cloudkey' ? 'grad-primary text-white shadow-lg shadow-blue-900/40' : 'text-slate-400 hover:text-slate-200'}`}
          >
            <Icon name="Cloud" size={11} /> <span className="hidden sm:inline">بمفتاحي</span>
          </button>
        </div>

        <div className="flex-1" />

        <div className="relative shrink-0" ref={bellRef}>
          <button
            onClick={openBell}
            aria-expanded={bellOpen}
            aria-label={`الإشعارات${unreadCount ? ` (${unreadCount} غير مقروء)` : ''}`}
            title="الإشعارات (سجل تنبيهات المنصة)"
            className={`relative p-2.5 min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl border transition-all ${bellOpen ? 'border-amber-400/40 bg-amber-400/15 text-amber-200' : 'border-white/10 text-slate-400 hover:text-slate-200 hover:bg-white/[0.05]'}`}
          >
            <Icon name="Inbox" size={15} />
            {unreadCount > 0 && (
              <span className="absolute -top-1 -end-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-extrabold text-white">{unreadCount > 9 ? '9+' : unreadCount}</span>
            )}
          </button>
          {bellOpen && (
            <div className="absolute top-[calc(100%+8px)] end-0 w-[320px] max-w-[86vw] glass rounded-2xl overflow-hidden shadow-2xl shadow-black/60 anim-pop z-50">
              <div className="flex items-center gap-2 px-3 py-2.5 border-b border-white/[0.07]">
                <Icon name="Inbox" size={14} className="text-amber-300" />
                <span className="flex-1 text-[12px] font-bold text-slate-100">الإشعارات</span>
                {notifications.length ? (
                  <button type="button" onClick={() => clearNotifications()} className="text-[10px] font-bold text-rose-300 hover:text-rose-200">مسح الكل</button>
                ) : null}
              </div>
              <div className="max-h-[320px] overflow-y-auto scroll-thin p-1.5">
                {notifications.length ? notifications.map((n) => (
                  <div key={n.id} className="flex items-start gap-2 rounded-lg px-2.5 py-2 hover:bg-white/[0.04]">
                    <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.tone === 'error' ? 'bg-rose-400' : n.tone === 'ok' ? 'bg-emerald-400' : n.tone === 'warn' ? 'bg-amber-400' : 'bg-sky-400'}`} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[11.5px] leading-relaxed text-slate-200">{n.text}</span>
                      <span className="block text-[9px] text-slate-500" dir="ltr">{new Date(n.at).toLocaleString('ar-EG', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })}</span>
                    </span>
                  </div>
                )) : <p className="py-6 text-center text-[11px] text-slate-500">لا إشعارات بعد — ستظهر هنا تنبيهات الإنجاز والأخطاء والخدمات.</p>}
              </div>
            </div>
          )}
        </div>

        <button
          onClick={onOpenSettings}
          className="md:hidden p-2.5 min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl border border-white/10 text-slate-300"
          title="الإعدادات"
        >
          <Icon name="Sliders" size={15} />
        </button>
      </div>

      {(puterLoginOpen || providerLoginOpen) && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4" role="dialog" aria-modal="true" aria-label={`تسجيل دخول ${providerLoginOpen ? pendingProvider?.name : 'Puter'}`}>
          <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#0B1220] p-4 shadow-2xl anim-pop">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[13px] font-bold text-slate-100 flex items-center gap-1.5">
                <Icon name="Key" size={14} className="text-sky-300" /> تفعيل {providerLoginOpen ? pendingProvider?.name : 'Puter'}
              </span>
              <button onClick={() => { setPuterLoginOpen(false); setProviderLoginOpen(false); setPendingProvider(null) }} className="p-1.5 rounded-lg text-slate-400 hover:bg-white/[0.06]" aria-label="إغلاق">
                <Icon name="X" size={15} />
              </button>
            </div>
            <p className="text-[11px] leading-relaxed text-slate-400 mb-3">
              فتحنا لك صفحة <span dir="ltr">{providerLoginOpen ? (pendingProvider?.loginUrl || pendingProvider?.keyHint || '') : 'puter.com'}</span> في تبويب جديد — سجّل دخولك فيها،
              ثم الصق مفتاحك هنا. المفتاح يُحفظ في ذاكرة الصفحة فقط ويُرسل للخادم عند الطلب.
            </p>
            <label className="block text-[10.5px] text-slate-400 mb-1">مفتاح API</label>
            <input
              type="password"
              value={providerLoginOpen ? providerKeyDraft : puterTokenDraft}
              onChange={(e) => providerLoginOpen ? setProviderKeyDraft(e.target.value.slice(0, 4096)) : setPuterTokenDraft(e.target.value.slice(0, 4096))}
              placeholder={providerLoginOpen ? `الصق مفتاح ${pendingProvider?.name || ''} هنا` : 'الصق التوكن هنا بعد تسجيل الدخول في puter.com'}
              autoComplete="new-password"
              spellCheck={false}
              dir="ltr"
              className="field w-full rounded-lg px-2.5 py-2 text-[11px] text-slate-100 ltr outline-none"
            />
            <div className="grid grid-cols-2 gap-1.5 mt-3">
              <button
                onClick={async () => {
                  const pid = providerLoginOpen ? pendingProvider?.id : 'puter'
                  const token = (providerLoginOpen ? providerKeyDraft : puterTokenDraft).trim()
                  if (!pid || !token) { pushToast('الصق المفتاح أولاً', 'warn'); return }
                  try {
                    writeProviderKey(pid, token)
                    if (providerLoginOpen) setProviderKeyDraft(''); else setPuterTokenDraft('')
                    setSettings({ provider: 'cloudkey', cloudProvider: pid, cloudModel: '' })
                    setProviderLoginOpen(false); setPuterLoginOpen(false); setPendingProvider(null)
                    pushToast('تم حفظ المفتاح — جارٍ جلب النماذج…', 'ok')
                    const res = await keyedCloudCheck(pid)
                    if (res.ok && res.models?.length) {
                      setSettings({ cloudProvider: pid, cloudModel: res.models[0] })
                      pushToast(`المزوّد يعمل — ${res.models.length} نموذج متاح`, 'ok')
                    } else {
                      pushToast(res.error || 'لم يُقبل المفتاح — تأكد من تسجيل الدخول ونسخ المفتاح الصحيح', 'warn')
                    }
                  } catch (error) {
                    pushToast(error?.message || 'تعذّر حفظ المفتاح', 'warn')
                  }
                }}
                disabled={!(providerLoginOpen ? providerKeyDraft : puterTokenDraft).trim()}
                className="px-2.5 py-2 rounded-lg border border-indigo-400/25 bg-indigo-500/10 text-indigo-200 text-[11px] font-semibold disabled:opacity-40"
              >
                تفعيل المزوّد
              </button>
              <button
                onClick={() => { setPuterLoginOpen(false); setProviderLoginOpen(false); setPendingProvider(null) }}
                className="px-2.5 py-2 rounded-lg border border-white/[0.08] text-slate-300 text-[11px] font-semibold hover:bg-white/[0.05]"
              >
                لاحقًا
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  )
}
