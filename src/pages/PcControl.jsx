import { useCallback, useEffect, useState } from 'react'
import ControlDeck from '../components/ControlDeck'
import QuickConnect from '../components/QuickConnect'
import { pcInfo, pcPing } from '../engine'

export default function PcControl() {
  const [online, setOnline] = useState(false)
  const [info, setInfo] = useState(null)
  const [checking, setChecking] = useState(false)
  const [showSetup, setShowSetup] = useState(false)

  const checkConnection = useCallback(async () => {
    setChecking(true)
    try {
      const connected = await pcPing()
      setOnline(connected)
      if (connected) {
        try { setInfo(await pcInfo()) } catch { setInfo(null) }
      } else {
        setInfo(null)
      }
      return connected
    } catch {
      setOnline(false)
      setInfo(null)
      return false
    } finally {
      setChecking(false)
    }
  }, [])

  useEffect(() => {
    let mounted = true
    checkConnection().then((connected) => {
      if (mounted && connected) setShowSetup(false)
    })
    return () => { mounted = false }
  }, [checkConnection])

  return (
    <main className="h-full min-h-0 overflow-y-auto scroll-thin" aria-label="مساعد الكمبيوتر عبر المحادثة">
      <div className="mx-auto w-full max-w-6xl px-2 pb-5 pt-3 sm:px-5 sm:pt-5">
        {showSetup && (
          <div className="relative mb-3">
            <button
              type="button"
              onClick={() => setShowSetup(false)}
              aria-label="إغلاق إعداد الاتصال"
              className="absolute end-2 top-2 z-10 flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.08] bg-black/20 text-slate-400 hover:bg-white/[0.06] hover:text-white"
            >
              <span aria-hidden="true">×</span>
            </button>
            <QuickConnect
              conversationOnly
              onDone={() => { setShowSetup(false); checkConnection() }}
            />
          </div>
        )}
        <ControlDeck
          online={online}
          info={info}
          conversationOnly
          onConnect={() => setShowSetup(true)}
        />
        <div className="sr-only" aria-live="polite">
          {checking ? 'جارٍ التحقق من اتصال الكمبيوتر' : online ? 'الكمبيوتر متصل' : 'الكمبيوتر غير متصل'}
        </div>
      </div>
    </main>
  )
}
