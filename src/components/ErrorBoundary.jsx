import React from 'react'

/**
 * Error boundaries for the standalone app.
 *
 * Two variants:
 *  - `root` (full-screen): wraps the whole app in main.jsx. Its primary
 *    action goes to the dashboard (by setting the hash route) instead of
 *    reloading the same crashing URL — the old template boundary only had
 *    "reload", which looped forever when the crash was route-specific.
 *  - route (inline card): one boundary per route in App.jsx, reset whenever
 *    the pathname changes, so a crashed page never takes the shell down.
 */
export default class AppErrorBoundary extends React.Component {
  state = { error: null }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error) {
    try {
      if (window.__previewReport) window.__previewReport(error?.message || String(error), 'react-error-boundary')
    } catch { /* reporting must never break the fallback UI */ }
    console.error('[ErrorBoundary]', error)
  }

  componentDidUpdate(prevProps) {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null })
    }
  }

  goHome = () => {
    try { window.location.hash = '#/dashboard' } catch { /* ignore */ }
    if (this.props.variant === 'root') {
      try { window.location.reload() } catch { /* ignore */ }
    }
    this.setState({ error: null })
  }

  reload = () => {
    try { window.location.reload() } catch { /* ignore */ }
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children

    const message = error?.message || String(error)
    const details = (
      <details className="mt-3 w-full max-w-md">
        <summary className="cursor-pointer text-[11px] text-slate-500">التفاصيل التقنية</summary>
        <pre dir="ltr" className="mt-2 whitespace-pre-wrap break-words text-left text-[11px] leading-relaxed rounded-xl border border-black/10 bg-slate-100 p-3 text-slate-500">{message}</pre>
      </details>
    )
    const actions = (
      <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
        <button
          type="button"
          onClick={this.goHome}
          className="grad-primary rounded-xl px-4 py-2 text-[12px] font-bold text-slate-900 shadow-lg hover:opacity-90"
        >
          العودة إلى لوحة القيادة
        </button>
        <button
          type="button"
          onClick={this.reload}
          className="rounded-xl border border-black/10 bg-black/[0.05] px-4 py-2 text-[12px] font-semibold text-slate-800 hover:bg-black/[0.05]"
        >
          إعادة التحميل
        </button>
      </div>
    )

    if (this.props.variant === 'root') {
      return (
        <div dir="rtl" className="min-h-[100dvh] flex flex-col items-center justify-center gap-1 bg-[#f8f9fa] p-6 text-center text-slate-800">
          <h2 className="text-lg font-extrabold">حدث خطأ ما</h2>
          <p className="text-[12px] leading-relaxed text-slate-500">تعطّل التطبيق أثناء التحميل. جرّب العودة إلى لوحة القيادة.</p>
          {actions}
          {details}
        </div>
      )
    }

    return (
      <div dir="rtl" className="h-full overflow-y-auto scroll-thin p-4">
        <div className="mx-auto mt-10 flex max-w-lg flex-col items-center rounded-2xl border border-rose-400/25 bg-rose-500/[0.06] p-6 text-center">
          <h2 className="text-base font-extrabold text-rose-600">حدث خطأ ما في هذه الصفحة</h2>
          <p className="mt-1 text-[12px] leading-relaxed text-slate-500">
            توقفت هذه الصفحة عن العمل دون أن تتأثر بقية الأقسام أو بياناتك المحفوظة.
          </p>
          {actions}
          {details}
        </div>
      </div>
    )
  }
}
