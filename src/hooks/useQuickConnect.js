import { useCallback, useState } from 'react'
import { useApp } from './useAppState'
import { pcInfo } from '../engine'
import { BRIDGE_VERSION, BRIDGE_FILENAME } from '../bridgeScript'

/**
 * ربط سريع بالكمبيوتر: يفحص الجسر المحلي، وإن كان يعمل يفعّل تمرير الطلبات
 * عبره ويحدّث قائمة النماذج تلقائياً — بلا أي إعداد من المستخدم.
 */
export function useQuickConnect() {
  const { settings, setSettings, refreshOllama, checkServices, pushToast } = useApp()
  const [state, setState] = useState('idle') // idle | checking | online | outdated | offline
  const [info, setInfo] = useState(null)

  const connect = useCallback(async ({ silent = false } = {}) => {
    setState('checking')
    const i = await pcInfo()
    if (!i) {
      setState('offline')
      setInfo(null)
      if (!silent) pushToast('لم أجد الجسر على جهازك — نزّل bridge-v10.cjs وشغّله ثم اضغط الربط', 'warn')
      return false
    }
    setInfo(i)
    if (Number(i.version || 0) < BRIDGE_VERSION) {
      setState('outdated')
      if (!silent) pushToast(`الجسر متصل لكن إصداره v${Number(i.version || 0)} قديم؛ نزّل ${BRIDGE_FILENAME} v${BRIDGE_VERSION} وأوقف النسخة القديمة أولاً.`, 'warn')
      return false
    }
    setSettings({ relayServices: true })
    setState('online')
    if (!silent) pushToast('تم الربط بجهازك — النماذج والأوامر جاهزة الآن', 'ok')
    try { await refreshOllama(true) } catch { /* ignore */ }
    try { checkServices() } catch { /* ignore */ }
    return true
  }, [pushToast, refreshOllama, setSettings, checkServices])

  const endpoint = settings.bridgeHost || 'http://localhost:8090'
  return { state, info, connect, endpoint }
}
