import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Icon from './Icon'
import { useApp } from '../hooks/useAppState'

/**
 * شريط صحة النظام — لا يظهر إلا عند وجود عائق حقيقي يمنع الردود.
 * قابل للإغلاق، ويعود للظهور إن تغيّرت الحالة.
 */
export default function HealthStrip({ onOpenSettings }) {
  const { settings, ollama } = useApp()
  const navigate = useNavigate()
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false))
  const [dismissed, setDismissed] = useState('')

  useEffect(() => {
    const up = () => setOnline(true)
    const down = () => setOnline(false)
    window.addEventListener('online', up)
    window.addEventListener('offline', down)
    return () => {
      window.removeEventListener('online', up)
      window.removeEventListener('offline', down)
    }
  }, [])

  const issue = useMemo(() => {
    if (!online) {
      return {
        key: 'offline',
        tone: 'rose',
        icon: 'WifiOff',
        text: 'لا يوجد اتصال بالإنترنت — الردود السحابية متوقفة مؤقتاً.',
        action: null,
      }
    }
    if (settings.provider === 'cloudkey' && !settings.cloudModel) {
      return {
        key: settings.provider,
        tone: 'amber',
        icon: 'Key',
        text: 'اختر نموذجًا سحابيًا من الإعدادات — أو فعّل Puter المجاني بتوكن حسابك، أو ثبّت نموذجًا محليًا.',
        action: { label: 'اضبطه', run: () => onOpenSettings?.() },
      }
    }
    if (settings.provider === 'local' && ollama.status === 'offline' && !ollama.models.length) {
      return {
        key: 'local',
        tone: 'amber',
        icon: 'Cpu',
        text: 'الوضع المحلي مفعّل وOllama غير متصل — إما تشغّله أو تحوّل للسحابي.',
        action: { label: 'التشخيص', run: () => navigate('/status') },
      }
    }
    return null
  }, [online, settings.provider, settings.cloudModel, ollama.status, ollama.models.length, navigate, onOpenSettings])

  if (!issue || dismissed === issue.key) return null

  const tone = issue.tone === 'rose'
    ? 'border-rose-400/30 bg-rose-500/[0.12] text-rose-600'
    : 'border-amber-400/30 bg-amber-500/[0.12] text-amber-700'

  return (
    <div className={`shrink-0 border-b ${tone}`}>
      <div className="max-w-6xl mx-auto px-3 md:px-4 py-1.5 flex items-center gap-2">
        <Icon name={issue.icon} size={12} className="shrink-0" />
        <p className="text-[10.5px] leading-relaxed flex-1">{issue.text}</p>
        {issue.action && (
          <button
            onClick={issue.action.run}
            className="shrink-0 text-[10px] font-bold px-2 py-1 rounded-md bg-black/[0.06] hover:bg-black/[0.06] transition-colors"
          >
            {issue.action.label}
          </button>
        )}
        <button
          onClick={() => setDismissed(issue.key)}
          className="shrink-0 p-1 rounded-md hover:bg-black/[0.06] transition-colors"
          title="إخفاء"
        >
          <Icon name="X" size={12} />
        </button>
      </div>
    </div>
  )
}
