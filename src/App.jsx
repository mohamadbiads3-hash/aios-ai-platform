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
const Chat = lazy(() => import('./pages/Chat'))
const Dashboard = lazy(() => import('./pages/Dashboard'))
const Builder = lazy(() => import('./pages/Builder'))
const Education = lazy(() => import('./pages/Education'))
const PcControl = lazy(() => import('./pages/PcControl'))
const ModelHub = lazy(() => import('./pages/ModelHub'))
const ModelLab = lazy(() => import('./pages/ModelLab'))
const ModelFoundry = lazy(() => import('./pages/ModelFoundry'))
const Library = lazy(() => import('./pages/Library'))
const AdminPanel = lazy(() => import('./pages/AdminPanel'))
const Diagnostics = lazy(() => import('./pages/Diagnostics'))
const PlatformGuide = lazy(() => import('./pages/PlatformGuide'))
const ProductivityCenter = lazy(() => import('./pages/ProductivityCenter'))
const SettingsPage = lazy(() => import('./pages/SettingsPage'))

function PageLoading() {
  return (
    <div className="flex h-full items-center justify-center p-6">
      <div className="flex items-center gap-2 text-[12px] text-slate-400">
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
const KEPT_PATHS = ['/dashboard', '/chat', '/builder', '/education', '/pc', '/settings', '/models', '/lab', '/foundry', '/library', '/guide', '/examples', '/admin', '/status']

const MOBILE_NAV = [
  { to: '/dashboard', label: 'القيادة', icon: 'LayoutDashboard' },
  { to: '/chat', label: 'المحادثة', icon: 'MessageSquare' },
  { to: '/builder', label: 'الاستوديو', icon: 'LayoutTemplate' },
  { to: '/education', label: 'التعليم', icon: 'GraduationCap' },
  { to: '/pc', label: 'الكمبيوتر', icon: 'Monitor' },
  { to: '/settings', label: 'الإعدادات', icon: 'Settings' },
]

function Toasts() {
  const { toasts, dismissToast } = useApp()
  if (!toasts.length) return null
  const mount = document.getElementById('app-shell') || document.body
  const tone = {
    ok: 'border-emerald-400/35 bg-emerald-500/[0.14] text-emerald-100',
    warn: 'border-amber-400/35 bg-amber-500/[0.14] text-amber-100',
    error: 'border-rose-400/35 bg-rose-500/[0.14] text-rose-100',
    info: 'border-indigo-400/35 bg-indigo-500/[0.14] text-indigo-100',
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
        return <Chat capabilityId={capabilityId} setCapabilityId={setCapabilityId} />
      case '/builder': return <Builder />
      case '/education': return <Education />
      case '/settings': return <SettingsPage onOpenAdvanced={() => setSettingsOpen(true)} />
      case '/pc': return <PcControl />
      case '/models': return <ModelHub />
      case '/lab': return <ModelLab />
      case '/foundry': return <ModelFoundry />
      case '/library': return <Library />
      case '/guide': return <PlatformGuide />
      case '/examples': return <ProductivityCenter />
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
      if (e.key === '?') {
        e.preventDefault()
        setShortcutsOpen(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [createConversation, navigate])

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

  return (
    <div dir="rtl" className="h-full w-full flex overflow-hidden bg-[#070A12] text-slate-200 relative">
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

          <main className="flex-1 min-h-0 overflow-hidden relative">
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
              <Route path="/workflows" element={<ProductivityCenter />} />
              <Route path="/setup" element={<ProductivityCenter />} />
              <Route path="*" element={<Navigate to="/dashboard" replace />} />
            </Routes>
            )}
            </Suspense>
            </AppErrorBoundary>
          </main>

          {/* شريط التنقل للهواتف */}
          {!hideNav && !focusMode && (
            <nav className="md:hidden shrink-0 border-t border-white/[0.07] bg-[#080C16]/95 backdrop-blur-xl pb-[env(safe-area-inset-bottom,0px)]">
              <div className="flex items-stretch">
                {MOBILE_NAV.map((n) => {
                  const active = location.pathname === n.to
                  return (
                    <button
                      key={n.to}
                      onClick={() => navigate(n.to)}
                      className={`flex-1 flex flex-col items-center gap-1 py-2.5 transition-colors ${active ? 'text-indigo-300' : 'text-slate-500'}`}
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
          className="fixed z-[70] bottom-[calc(env(safe-area-inset-bottom,0px)+14px)] left-3 flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl glass text-[10.5px] font-semibold text-slate-200 hover:text-white anim-pop"
          title="خروج من التركيز (Ctrl + .)"
        >
          <Icon name="Minimize2" size={12} /> خروج من التركيز
        </button>
      )}

      <CapabilitiesDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        activeCapability={capability}
        onActivate={handleActivate}
      />
      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
      <ShortcutsSheet open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
      <Toasts />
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
