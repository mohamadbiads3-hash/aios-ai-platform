import { useEffect, useRef } from 'react'
import Icon from '../../components/Icon'

/**
 * Live build log strip (per-file start/complete lines, errors, checks).
 * Extracted verbatim from Builder.jsx; auto-scrolls to the newest line.
 */
export default function BuildLogPanel({ showLog, busy, log, onHide }) {
  const endRef = useRef(null)

  useEffect(() => {
    const el = endRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [log])

  if (!showLog || !(log.length > 0 || busy)) return null

  return (
    <div className="shrink-0 border-t border-white/[0.06] bg-[#060A13]/60">
      <div className="flex items-center gap-1.5 px-3 pt-1.5">
        <Icon name="ListTree" size={10} className="text-violet-300" />
        <span className="text-[9.5px] font-bold text-slate-400">سجل البناء لحظة بلحظة</span>
        <button onClick={onHide} className="ms-auto text-[9px] text-slate-500 hover:text-slate-300">إخفاء</button>
      </div>
      <div ref={endRef} className="max-h-[96px] overflow-y-auto scroll-thin px-3 py-1 space-y-1">
        {log.length === 0 && <p className="text-[10px] text-slate-500">بانتظار أول ملف…</p>}
        {log.map((e) => (
          <div key={e.id} className="flex items-start gap-1.5 text-[10px] leading-relaxed">
            <Icon
              name={e.tone === 'done' ? 'Check' : e.tone === 'fail' ? 'AlertTriangle' : e.tone === 'end' ? 'Flag' : 'FileCode2'}
              size={10}
              className={`mt-0.5 shrink-0 ${e.tone === 'done' ? 'text-emerald-400' : e.tone === 'fail' ? 'text-rose-400' : e.tone === 'end' ? 'text-indigo-300' : 'text-violet-300'}`}
            />
            <span className={e.tone === 'fail' ? 'text-rose-200' : 'text-slate-300'}>{e.text}</span>
            <span className="text-[8.5px] text-slate-600 ms-auto shrink-0">{e.at}</span>
          </div>
        ))}
      </div>
    </div>
  )
}
