import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './index.css'
import AppErrorBoundary from './components/ErrorBoundary'
import { installStorageNotice } from './lib/_storage-notice'

/**
 * Standalone entry point.
 *
 * This file was slimmed down from the former hosting-platform shell template
 * (~680 lines of Whacka badge / private-app gate / Capacitor / service-worker
 * update machinery that was inert without platform env vars). What remains is
 * what the standalone app actually needs:
 *  - theme-color sync for mobile browser chrome
 *  - the iOS keyboard/visualViewport fix
 *  - the "browser blocks storage" notice (local-first mode depends on it)
 *  - an offline service worker registration (public/sw.js, production only)
 *  - a root error boundary whose escape hatch is the dashboard, not a reload
 *    loop on the crashing URL
 *
 * Error capture before module evaluation lives in index.html (plain script),
 * so ESM linking errors are still reported. See PROJECT-ANALYSIS-AR.md.
 */

// ── Sync theme-color meta with CSS --color-bg (fallback to --color-primary) ──
;(() => {
  function sync() {
    try {
      const style = getComputedStyle(document.documentElement)
      let raw = style.getPropertyValue('--color-bg').trim()
      if (!raw) raw = style.getPropertyValue('--color-primary').trim()
      if (raw) {
        const rgb = raw.split(/\s+/).map(Number)
        if (rgb.length === 3 && rgb.every((n) => !isNaN(n))) {
          const hex = '#' + rgb.map((n) => n.toString(16).padStart(2, '0')).join('')
          const meta = document.querySelector('meta[name="theme-color"]')
          if (meta) meta.setAttribute('content', hex)
        }
      }
    } catch { /* ignore */ }
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => requestAnimationFrame(sync))
  } else {
    requestAnimationFrame(sync)
  }
})()

// ── iOS keyboard fix: track visualViewport so #root stays within the visible area ──
;(() => {
  const vv = window.visualViewport
  const root = document.getElementById('root')
  if (!vv || !root) return

  const doc = document.documentElement

  const sync = () => {
    const kbH = Math.max(0, Math.round(window.innerHeight - vv.height))
    doc.style.setProperty('--keyboard-height', kbH + 'px')
    doc.style.setProperty('--visual-height', vv.height + 'px')

    if (vv.offsetTop === 0 && vv.height >= window.innerHeight - 1) {
      root.style.height = ''
    } else {
      root.style.height = vv.height + 'px'
    }
  }

  vv.addEventListener('resize', sync)
  vv.addEventListener('scroll', sync)

  const pin = () => {
    if (window.scrollY !== 0) window.scrollTo(0, 0)
    if (document.documentElement.scrollTop !== 0) document.documentElement.scrollTop = 0
    if (document.body.scrollTop !== 0) document.body.scrollTop = 0
  }
  window.addEventListener('scroll', pin, { passive: false })

  // Prevent iOS scroll-into-view flash on keyboard-triggering inputs.
  document.addEventListener('touchend', (e) => {
    const el = e.target
    const dominated = el.tagName === 'TEXTAREA' ||
      (el.tagName === 'INPUT' && /^(text|search|url|email|password|number|tel)$/.test(el.type))
    if (!dominated || document.activeElement === el) return
    e.preventDefault()
    el.focus({ preventScroll: true })
  }, false)

  sync()
})()

// Clear proxy retry backoff counter (set by preview error pages)
try { sessionStorage.removeItem('_pr') } catch { /* iframe sandbox */ }

// Honest notice when the browser blocks site storage — in local-first mode the
// visitor would otherwise be signed out on every reopen with no explanation.
installStorageNotice()

// Register the offline service worker (public/sw.js, production only): caches
// the app shell and same-origin assets so the installed PWA works offline.
// Skipped in dev (avoids stale Vite modules) and inside frames (previews/embeds).
try {
  if (import.meta.env.PROD && 'serviceWorker' in navigator && window.self === window.top) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => {})
    })
  }
} catch { /* cross-origin iframe, skip */ }

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <AppErrorBoundary variant="root">
      <App />
    </AppErrorBoundary>
  </React.StrictMode>,
)
