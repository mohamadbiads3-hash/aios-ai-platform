import { Suspense, lazy, useEffect, useState } from 'react'
import { HashRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { createPortal } from 'react-dom'
import Icon from './components/Icon'
import Sidebar from './components/Sidebar'
import TopBar from './components/TopBar'
import HealthStrip from './components/HealthStrip'
import ShortcutsSheet from './components/ShortcutsSheet'
import CapabilitiesDrawer from './components/CapabilitiesDrawer'
import SettingsModal from './components/SettingsModal'
import CommandPalette from './components/CommandPalette'
import { AppProvider, useApp } from './hooks/useAppState'
import { findCapability } from './capabilities'
import AppErrorBoundary from './components/ErrorBoundary'

// Pages load on demand instead of one static bundle: the first paint only
// downloads the dashboard route, and heavy pages (Builder, Foundry with its
// WASM embedding stack) arrive when actually opened.
// Chunk-load failures right after a deploy (stale index vs new assets) get ONE
// automatic reload (guarded to once per 30s) instead of a dead error page.
function lazyRetry(factory) {
  return lazy(() => factory().catch((err) => {
    try {
      const key = 'aios_chunk_reload_at'
      const last = Number(sessionStorage.getItem(key) || 0)
      if (Date.now() - last > 30000) {
        sessionStorage.setItem(key, String(Date.now()))
        window.location.reload()
        return new Promise(() => {})
      }
    } catch { /* ignore */ }
    throw err
  }))
}
const Chat = lazyRetry(() => import('./pages/Chat'))
const WebSearch = lazyRetry(() => import('./pages/WebSearch'))
const Dashboard = lazyRetry(() => import('./pages/Dashboard'))
const Builder = lazyRetry(() => import('./pages/Builder'))
const OwnerConsole = lazyRetry(() => import('./pages/OwnerConsole'))
const PcControl = lazyRetry(() => import('./pages/PcControl'))
const ModelHub = lazyRetry(() => import('./pages/ModelHub'))
const ModelLab = lazyRetry(() => import('./pages/ModelLab'))
const ModelFoundry = lazyRetry(() => import('./pages/ModelFoundry'))
const AdminPanel = lazyRetry(() => import('./pages/AdminPanel'))
const Diagnostics = lazyRetry(() => import('./pages/Diagnostics'))
const PlatformGuide = lazyRetry(() => import('./pages/PlatformGuide'))
const ProductivityCenter = lazyRetry(() => import('./pages/ProductivityCenter'))
const SettingsPage = lazyRetry(() => import('./pages/SettingsPage'))

function PageLoading() {
  return (
    <div className="flex h-full items-center justify-center p-6">
      <div className="flex items-center gap-2 text-[12px] text-slate-500">
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-indigo-400/30 border-t-indigo-300" />
        جارٍ تحميل الصفحة…
      </div>
    </div>
  )
}

/* Keep-alive pages: mounted once visited and hidden (not unmounted) when
 * inactive, so long-running generation in the Builder/Chat (and any other
 * section) keeps running while the user moves around the app instead of
 * being aborted on navigation. */
const KEPT_PATHS = ['/dashboard', '/chat', '/search', '/builder', '/owner', '/pc', '/settings', '/models', '/lab', '/foundry', '/guide', '/admin', '/status']

const MOBILE_NAV = [
  { to: '/dashboard', label: 'القيادة', icon: 'LayoutDashboard' },
  { to: '/chat', label: 'المحادثة', icon: 'MessageSquare' },
  { to: '/search', label: 'بحث', icon: 'Search' },
  { to: '/builder', label: 'الاستوديو', icon: 'LayoutTemplate' },
  { to: '/pc', label: 'الكمبيوتر', icon: 'Monitor' },
]

function Toasts() {
  const { toasts, dismissToast } = useApp()
  if (!toasts.length) return null
  const mount = document.getElementById('app-shell') || document.body
  const tone = {
    ok: 'border-emerald-400/35 bg-emerald-500/[0.14] text-emerald-700',
    warn: 'border-amber-400/35 bg-amber-500/[0.14] text-amber-700',
    error: 'border-rose-400/35 bg-rose-500/[0.14] text-rose-600',
    info: 'border-indigo-400/35 bg-indigo-500/[0.14] text-indigo-700',
  }
  return createPortal(
    <div className="fixed z-[95] left-1/2 -translate-x-1/2 bottom-[calc(env(safe-area-inset-bottom,0px)+84px)] md:bottom-6 w-[calc(100%-24px)] max-w-sm space-y-1.5 pointer-events-none">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`pointer-events-auto flex items-start gap-2 px-3 py-2 rounded-xl border backdrop-blur-xl shadow-xl anim-pop ${tone[t.tone] || tone.info}`}
          onClick={() => dismissToast(t.id)}
        >
          <Icon name={t.tone === 'error' ? 'AlertTriangle' : t.tone === 'ok' ? 'Check' : 'Info'} size={13} className="shrink-0 mt-0.5" />
          <p className="text-[11.5px] leading-relaxed flex-1">{t.text}</p>
        </div>
      ))}
    </div>,
    mount,
  )
}

function Shell() {
  const { pushToast, createConversation } = useApp()
  const location = useLocation()
  const navigate = useNavigate()
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [focusMode, setFocusMode] = useState(false)
  const [capabilityId, setCapabilityId] = useState(null)
  const [visitedPages, setVisitedPages] = useState(() => new Set([location.pathname]))
  const [pinHash, setPinHash] = useState(() => { try { return localStorage.getItem('aios_pin_hash') || '' } catch { return '' } })
  const [pinUnlocked, setPinUnlocked] = useState(() => { try { return sessionStorage.getItem('aios_pin_unlocked') === '1' } catch { return false } })
  const [pinEntry, setPinEntry] = useState('')
  const [pinError, setPinError] = useState('')
  const [installEvt] = useState(null)
  const [droppedChatFiles, setDroppedChatFiles] = useState(null)
  const [dragActive, setDragActive] = useState(false)

  /* إفلات ملفات في أي مكان: صور/فيديو للمحادثة، ملفات نصية للاستوديو */
  useEffect(() => {
    let counter = 0
    const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files')
    const onDragEnter = (e) => { if (!hasFiles(e)) return; e.preventDefault(); counter += 1; setDragActive(true) }
    const onDragOver = (e) => { if (hasFiles(e)) e.preventDefault() }
    const onDragLeave = (e) => { if (!hasFiles(e)) return; counter -= 1; if (counter <= 0) { counter = 0; setDragActive(false) } }
    const onDrop = async (e) => {
      if (!hasFiles(e) || e.defaultPrevented) return
      e.preventDefault()
      counter = 0
      setDragActive(false)
      const files = [...(e.dataTransfer?.files || [])]
      if (!files.length) return
      const media = files.filter((f) => f.type.startsWith('image/') || f.type.startsWith('video/'))
      const texts = files.filter((f) => !media.includes(f) && (f.type.startsWith('text/') || /\.(txt|md|json|csv|html|css|js|jsx|ts|tsx|py|sql|yaml|yml|xml|log)$/i.test(f.name)))
      try {
        if (media.length) {
          setDroppedChatFiles(media)
          navigate('/chat')
        } else if (texts.length) {
          const f = texts[0]
          if (f.size > 512 * 1024) { pushToast('الملف النصي أكبر من 512KB — قلّصه أولًا', 'warn'); return }
          const text = await f.text()
          try { sessionStorage.setItem('aios_dropped_text', JSON.stringify({ name: f.name, text })) } catch { pushToast('تعذّر حفظ الملف مؤقتًا', 'warn'); return }
          navigate('/builder')
          pushToast('الملف بانتظارك في الاستوديو', 'ok')
        } else {
          pushToast('هذا النوع غير مدعوم بالإفلات — جرّب صورة/فيديو للمحادثة أو ملفًا نصيًا للاستوديو', 'warn')
        }
      } catch { pushToast('تعذّر معالجة الملفات المسقطة', 'warn') }
    }
    window.addEventListener('dragenter', onDragEnter)
    window.addEventListener('dragover', onDragOver)
    window.addEventListener('dragleave', onDragLeave)
    window.addEventListener('drop', onDrop)
    return () => {
      window.removeEventListener('dragenter', onDragEnter)
      window.removeEventListener('dragover', onDragOver)
      window.removeEventListener('dragleave', onDragLeave)
      window.removeEventListener('drop', onDrop)
    }
  }, [navigate, pushToast])

  useEffect(() => {
    const onPinChanged = () => {
      try { setPinHash(localStorage.getItem('aios_pin_hash') || '') } catch { /* ignore */ }
      try { setPinUnlocked(sessionStorage.getItem('aios_pin_unlocked') === '1') } catch { /* ignore */ }
    }
    window.addEventListener('aios-pin-changed', onPinChanged)
    return () => { window.removeEventListener('aios-pin-changed', onPinChanged) }
  }, [])

  const unlockPin = async () => {
    try {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(pinEntry))
      const hash = [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
      if (hash === pinHash) {
        try { sessionStorage.setItem('aios_pin_unlocked', '1') } catch { /* ignore */ }
        setPinUnlocked(true)
        setPinError('')
      } else {
        setPinError('رمز غير صحيح — حاول مجددًا')
      }
    } catch {
      setPinError('تعذّر التحقق من الرمز في هذا المتصفح')
    }
  }

  const capability = findCapability(capabilityId)
  const hideNav = location.pathname === '/chat' || location.pathname === '/builder'

  useEffect(() => { setSidebarOpen(false) }, [location.pathname])

  useEffect(() => {
    if (!KEPT_PATHS.includes(location.pathname)) return
    setVisitedPages((prev) => (prev.has(location.pathname) ? prev : new Set(prev).add(location.pathname)))
  }, [location.pathname])
  const isKeptPath = KEPT_PATHS.includes(location.pathname)

  const renderKeptPage = (path) => {
    switch (path) {
      case '/chat':
        return <Chat capabilityId={capabilityId} setCapabilityId={setCapabilityId} droppedFiles={droppedChatFiles} onDroppedHandled={() => setDroppedChatFiles(null)} />
      case '/search': return <WebSearch />
      case '/builder': return <Builder />
      case '/owner': return <OwnerConsole />
      case '/settings': return <SettingsPage onOpenAdvanced={() => setSettingsOpen(true)} />
      case '/pc': return <PcControl />
      case '/models': return <ModelHub />
      case '/lab': return <ModelLab />
      case '/foundry': return <ModelFoundry />
      case '/guide': return <PlatformGuide />
      case '/admin': return <AdminPanel />
      case '/status': return <Diagnostics />
      case '/dashboard':
      default: return <Dashboard />
    }
  }

  /* لوحة الأوامر والاختصارات العامة */
  useEffect(() => {
    const onKey = (e) => {
      const tag = (e.target?.tagName || '').toLowerCase()
      const typing = tag === 'input' || tag === 'textarea' || tag === 'select' || e.target?.isContentEditable
      const mod = e.metaKey || e.ctrlKey

      if (mod) {
        const key = e.key.toLowerCase()
        if (e.shiftKey && key === 'p') {
          e.preventDefault()
          setPaletteOpen((v) => !v)
          return
        }
        if (key === 'k' && window.location.hash.indexOf('builder') === -1) {
          e.preventDefault()
          setPaletteOpen((v) => !v)
          return
        }
        if (key === 'n' && !typing) {
          e.preventDefault()
          createConversation()
          navigate('/chat')
          return
        }
        if (key === '.') {
          e.preventDefault()
          setFocusMode((v) => !v)
          return
        }
        if (key === '/') {
          e.preventDefault()
          setShortcutsOpen((v) => !v)
          return
        }
      }

      if (typing) return
      if (e.altKey && !e.metaKey && !e.ctrlKey) {
        const m = /^Digit([1-9])$/.exec(e.code || '')
        if (m) {
          e.preventDefault()
          const routes = ['/dashboard', '/chat', '/builder', '/admin', '/pc', '/models', '/lab', '/status', '/settings']
          navigate(routes[Number(m[1]) - 1])
          return
        }
      }
      if (e.key === '?') {
        e.preventDefault()
        setShortcutsOpen(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [createConversation, navigate])

  /* التذكير اليومي: يفحص الوقت كل 30 ثانية ويطلق إشعار متصفح (أو تنبيه داخل التطبيق) مرة واحدة يوميًا */
  useEffect(() => {
    const check = () => {
      try {
        const cfg = JSON.parse(localStorage.getItem('aios_daily_reminder') || 'null')
        if (!cfg?.enabled || !cfg.time) return
        const now = new Date()
        const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
        const today = now.toDateString()
        if (hhmm !== cfg.time || cfg.lastFired === today) return
        localStorage.setItem('aios_daily_reminder', JSON.stringify({ ...cfg, lastFired: today }))
        const body = String(cfg.text || 'حان وقت جلستك اليومية في منصتك — راجع لوحة القيادة الآن.')
        if ('Notification' in window && Notification.permission === 'granted') {
          try { new Notification('AIOS — تذكير يومي', { body }) } catch { pushToast(body, 'info') }
        } else {
          pushToast(`تذكير: ${body}`, 'info')
        }
      } catch { /* التذكير اختياري */ }
    }
    check()
    const t = setInterval(check, 30000)
    return () => clearInterval(t)
  }, [pushToast])

  const handleActivate = (cap) => {
    setCapabilityId(cap?.id || null)
    setDrawerOpen(false)
    if (cap) {
      if (location.pathname !== '/chat') navigate('/chat')
      pushToast(`تم تفعيل: ${cap.title}`, 'ok')
    } else {
      pushToast('تم إيقاف القدرة', 'info')
    }
  }

  if (pinHash && !pinUnlocked) {
    return (
      <div dir="rtl" className="fixed inset-0 z-[120] flex items-center justify-center bg-[#f8f9fa] p-5">
        <div className="w-full max-w-sm rounded-3xl border border-black/[0.08] bg-black/[0.05] p-6 text-center shadow-2xl">
          <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-400 text-[#3a2a00]"><Icon name="Lock" size={24} /></span>
          <h1 className="mt-4 text-[18px] font-black text-slate-900">التطبيق مقفل</h1>
          <p className="mt-1 text-[12px] text-slate-500">أدخل رمز PIN للمتابعة إلى منصتك</p>
          <input
            type="password"
            inputMode="numeric"
            autoFocus
            value={pinEntry}
            onChange={(e) => setPinEntry(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') unlockPin() }}
            aria-label="رمز PIN"
            className="field mx-auto mt-4 w-full rounded-xl px-3 py-2.5 text-center text-[15px] tracking-[0.3em] text-slate-900 outline-none"
          />
          {!!pinError && <p role="alert" className="mt-2 text-[11.5px] font-bold text-rose-600">{pinError}</p>}
          <button type="button" onClick={unlockPin} className="mt-4 w-full rounded-xl bg-emerald-400 px-4 py-2.5 text-[13px] font-extrabold text-[#052e22] shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-300">فتح التطبيق</button>
        </div>
      </div>
    )
  }

  return (
    <div dir="rtl" className="h-full w-full flex overflow-hidden bg-[#f8f9fa] text-[#1a1a1a] relative">
      <a href="#main-content" className="sr-only focus:not-sr-only focus:absolute focus:right-3 focus:top-3 focus:z-[130] focus:rounded-lg focus:bg-emerald-400 focus:px-3 focus:py-2 focus:text-[12px] focus:font-extrabold focus:text-[#052e22]">تخطَّ إلى المحتوى الرئيسي</a>
      <div className="app-atmosphere" />
      <div className="app-grid" />

      <div className="relative z-10 flex w-full h-full">
        <Sidebar
          open={sidebarOpen}
          onClose={() => setSidebarOpen(false)}
          collapsed={collapsed}
          onToggleCollapse={() => setCollapsed((c) => !c)}
          onOpenSettings={() => navigate('/settings')}
          onOpenPalette={() => setPaletteOpen(true)}
          focusMode={focusMode}
          onToggleFocus={() => setFocusMode((v) => !v)}
          onOpenShortcuts={() => setShortcutsOpen(true)}
        />

        <div className="flex-1 min-w-0 flex flex-col h-full">
          <TopBar
            onOpenMenu={() => setSidebarOpen(true)}
            onOpenCapabilities={() => setDrawerOpen(true)}
            onOpenSettings={() => navigate('/settings')}
            onOpenPalette={() => setPaletteOpen(true)}
          />

          <HealthStrip onOpenSettings={() => navigate('/settings')} />

          <main id="main-content" className="flex-1 min-h-0 overflow-hidden relative">
            <AppErrorBoundary resetKey={location.pathname}>
            <Suspense fallback={<PageLoading />}>
            {KEPT_PATHS.filter((path) => visitedPages.has(path)).map((path) => (
              <div key={path} hidden={location.pathname !== path} aria-hidden={location.pathname !== path} className="h-full overflow-hidden">
                {renderKeptPage(path)}
              </div>
            ))}
            {!isKeptPath && (
            <Routes>
              <Route path="/" element={<Navigate to="/dashboard" replace />} />
              <Route path="/help" element={<ProductivityCenter />} />
              <Route path="/privacy" element={<ProductivityCenter />} />
              <Route path="/activity" element={<ProductivityCenter />} />
              <Route path="/setup" element={<ProductivityCenter />} />
              <Route path="/education" element={<Navigate to="/chat" replace />} />
              <Route path="*" element={<Navigate to="/dashboard" replace />} />
            </Routes>
            )}
            </Suspense>
            </AppErrorBoundary>
          </main>

          {/* شريط التنقل للهواتف */}
          {!hideNav && !focusMode && (
            <nav className="md:hidden shrink-0 border-t border-black/[0.08] bg-[#ffffff]/95 backdrop-blur-xl pb-[env(safe-area-inset-bottom,0px)]">
              <div className="flex items-stretch">
                {MOBILE_NAV.map((n) => {
                  const active = location.pathname === n.to
                  return (
                    <button
                      key={n.to}
                      onClick={() => navigate(n.to)}
                      className={`flex-1 flex flex-col items-center gap-1 py-2.5 transition-colors ${active ? 'text-indigo-700' : 'text-slate-500'}`}
                    >
                      <Icon name={n.icon} size={17} />
                      <span className="text-[9px] font-medium">{n.label}</span>
                      <span className={`h-0.5 w-5 rounded-full transition-colors ${active ? 'grad-primary' : 'bg-transparent'}`} />
                    </button>
                  )
                })}
              </div>
            </nav>
          )}
        </div>
      </div>

      {/* زر الخروج من وضع التركيز */}
      {focusMode && (
        <button
          onClick={() => setFocusMode(false)}
          className="fixed z-[70] bottom-[calc(env(safe-area-inset-bottom,0px)+14px)] left-3 flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl glass text-[10.5px] font-semibold text-slate-800 hover:text-slate-900 anim-pop"
          title="خروج من التركيز (Ctrl + .)"
        >
          <Icon name="Minimize2" size={12} /> خروج من التركيز
        </button>
      )}

      {/* أُزيل درج القدرات المنبثق — القدرات تعمل صامتًا، والتفعيل اليدوي عبر لوحة الأوامر */}
      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
      <ShortcutsSheet open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
      {dragActive && (
        <div className="pointer-events-none fixed inset-0 z-[120] flex items-center justify-center bg-[#f8f9fa]/85 backdrop-blur-sm">
          <div className="rounded-3xl border-2 border-dashed border-emerald-300/50 bg-emerald-400/[0.08] px-8 py-6 text-center">
            <Icon name="UploadCloud" size={34} className="mx-auto text-emerald-700" />
            <p className="mt-2 text-[15px] font-extrabold text-emerald-700">أفلت الملفات هنا</p>
            <p className="mt-1 text-[11.5px] text-slate-700">صور وفيديو ← المحادثة · ملفات نصية وكود ← الاستوديو</p>
          </div>
        </div>
      )}
      <Toasts />

      {/* أُزيل زر «ثبّت التطبيق» العائم المزعج — التثبيت متاح من قائمة المتصفح */}


    </div>
  )
}

export default function App() {
  return (
    <AppProvider>
      <HashRouter>
        <Shell />
      </HashRouter>
    </AppProvider>
  )
}
