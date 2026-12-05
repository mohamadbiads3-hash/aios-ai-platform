import Icon from '../../components/Icon'

/**
 * Plan approval card shown before any code is written: the model's plan
 * (steps, expected files, design, research need, risks) with approve /
 * regenerate / reject actions. Extracted verbatim from Builder.jsx.
 */
export default function PlanPanel({ planBusy, plan, onApprove, onRedo, onReject }) {
  return (
    <>
      {planBusy && (
        <div className="rounded-xl border border-indigo-400/25 bg-indigo-500/[0.07] px-3 py-2 mb-1.5 flex items-center gap-2">
          <Icon name="Loader2" size={12} className="animate-spin text-indigo-300 shrink-0" />
          <span className="text-[11px] text-indigo-200">أُعدّ خطة العمل قبل كتابة أي كود…</span>
        </div>
      )}

      {plan && (
        <div className="rounded-2xl border border-indigo-400/30 bg-[#0B1020]/95 px-3 py-2.5 mb-1.5 anim-pop">
          <div className="flex items-center gap-1.5 mb-1.5">
            <Icon name="ListChecks" size={12} className="text-indigo-300 shrink-0" />
            <span className="text-[11.5px] font-bold text-slate-100 flex-1 min-w-0 truncate">{plan.title}</span>
            <span className="chip shrink-0">{plan.isEdit ? 'تعديل مشروع' : 'مشروع جديد'}</span>
          </div>
          {plan.summary && <p className="text-[10.5px] text-slate-400 leading-relaxed mb-1.5">{plan.summary}</p>}
          <ol className="space-y-1 mb-1.5">
            {plan.steps.map((s, i) => (
              <li key={i} className="flex items-start gap-1.5 text-[10.5px] text-slate-300 leading-relaxed">
                <span className="w-4 h-4 rounded bg-white/[0.08] text-[9px] flex items-center justify-center shrink-0 mt-0.5">{i + 1}</span>
                <span className="flex-1 min-w-0">{s}</span>
              </li>
            ))}
          </ol>
          {plan.files.length > 0 && (
            <div className="flex flex-wrap gap-1 mb-1.5">
              {plan.files.map((f) => <span key={f} dir="ltr" className="chip ltr">{f}</span>)}
            </div>
          )}
          {plan.design && (
            <p className="text-[10px] text-violet-300/90 leading-relaxed mb-1 flex gap-1">
              <Icon name="Palette" size={10} className="shrink-0 mt-0.5" /> {plan.design}
            </p>
          )}
          {plan.needsWeb && (
            <p className="text-[10px] text-emerald-300/90 leading-relaxed mb-1 flex gap-1">
              <Icon name="Globe2" size={10} className="shrink-0 mt-0.5" /> سأبحث في الويب: {plan.searchQuery || 'مصدر خارجي'}
            </p>
          )}
          {plan.risks.length > 0 && (
            <ul className="mb-1">
              {plan.risks.map((r, i) => (
                <li key={i} className="text-[9.5px] text-amber-300/85 leading-relaxed flex gap-1">
                  <Icon name="AlertTriangle" size={9} className="shrink-0 mt-0.5" /> {r}
                </li>
              ))}
            </ul>
          )}
          <div className="flex gap-1.5 mt-2">
            <button onClick={onApprove} className="flex-1 btn-primary text-white text-[11px] py-1.5 rounded-lg font-semibold flex items-center justify-center gap-1">
              <Icon name="Check" size={11} /> موافقة وابدأ
            </button>
            <button onClick={onRedo} className="px-2.5 btn-ghost text-[10.5px] rounded-lg flex items-center gap-1" title="أعد توليد الخطة">
              <Icon name="RotateCcw" size={10} /> إعادة
            </button>
            <button onClick={onReject} className="px-2.5 btn-ghost text-[10.5px] rounded-lg text-rose-300 flex items-center gap-1">
              <Icon name="X" size={10} /> رفض
            </button>
          </div>
        </div>
      )}
    </>
  )
}
