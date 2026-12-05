import { useEffect, useRef, useState } from 'react'
import Icon from './Icon'

/**
 * لوحة التفكير الحيّة — تعرض ما يبثّه النموذج المحلي من تفكير داخلي أثناء التوليد.
 * لا تخترع تفكيراً: إن لم يُرجع النموذج شيئاً تبقى مخفية.
 */
export default function ThinkingPanel({ text, streaming = false, compact = false }) {
  const [open, setOpen] = useState(true)
  const wasStreaming = useRef(streaming)
  const ref = useRef(null)
  const body = String(text || '')

  useEffect(() => {
    if (wasStreaming.current && !streaming) setOpen(false)
    wasStreaming.current = streaming
  }, [streaming])

  useEffect(() => {
    if (open && ref.current) ref.current.scrollTop = ref.current.scrollHeight
  }, [body, open])

  if (!body.trim()) return null

  const chars = body.length
  const seconds = Math.max(1, Math.round(chars / 60))

  return (
    <div className="mb-2 rounded-xl border border-violet-400/20 bg-violet-500/[0.06] overflow-hidden">
      <button
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center gap-1.5 px-2.5 py-1.5 hover:bg-violet-500/10 transition-colors"
      >
        <Icon
          name={streaming ? 'BrainCircuit' : 'Brain'}
          size={12}
          className={streaming ? 'text-violet-300 animate-pulse' : 'text-violet-300/80'}
        />
        <span className="text-[10.5px] font-semibold text-violet-200">
          {streaming ? 'يفكّر الآن…' : 'سجل التفكير'}
        </span>
        <span className="text-[9px] text-violet-300/60">
          {streaming ? `${chars} حرف` : `${chars} حرف · ~${seconds}ث`}
        </span>
        <Icon
          name="ChevronDown"
          size={11}
          className={`ms-auto text-violet-300/70 transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>
      {open && (
        <div
          ref={ref}
          dir="auto"
          className={`px-2.5 pb-2 overflow-y-auto scroll-thin text-[10.5px] leading-relaxed text-violet-100/75 whitespace-pre-wrap ${compact ? 'max-h-[120px]' : 'max-h-[240px]'}`}
        >
          {body}
          {streaming && <span className="caret" />}
        </div>
      )}
    </div>
  )
}
