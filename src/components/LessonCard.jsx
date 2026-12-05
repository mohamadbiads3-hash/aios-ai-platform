import { useMemo, useState } from 'react'
import Icon from './Icon'
import { useApp } from '../hooks/useAppState'

/**
 * بطاقة درس مستفاد — تظهر عندما يخرج النموذج درساً بصيغة ```lesson
 * وزرها يحفظ الدرس فعلياً ليُحقن في كل محادثة قادمة.
 */
export default function LessonCard({ raw }) {
  const { addLesson, pushToast } = useApp()
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)

  const lessons = useMemo(() => {
    const text = String(raw || '')
    const start = text.indexOf('[')
    const objStart = text.indexOf('{')
    const parse = (s, e) => {
      if (s === -1 || e === -1) return null
      try {
        const parsed = JSON.parse(text.slice(s, e + 1))
        if (Array.isArray(parsed)) return parsed
        if (parsed && typeof parsed === 'object') return [parsed]
      } catch { /* غير قابل للتحليل */ }
      return null
    }
    const asArray = text.trim().startsWith('[') ? parse(start, text.lastIndexOf(']')) : null
    return asArray || parse(objStart, text.lastIndexOf('}')) || []
  }, [raw])

  if (!lessons.length) {
    return <pre className="codeblock my-2 p-3 rounded-xl bg-[#0A0F1C]/90 border border-white/10 overflow-x-auto text-slate-300">{String(raw).trim()}</pre>
  }

  const save = async () => {
    setBusy(true)
    let ok = false
    for (const l of lessons) {
      const lesson = String(l?.lesson || l?.rule || l?.fix || '').trim()
      if (!lesson) continue
      // eslint-disable-next-line no-await-in-loop
      const done = await addLesson({ mistake: String(l?.mistake || l?.error || '').slice(0, 250), lesson, source: 'model' })
      if (done) ok = true
    }
    setBusy(false)
    setSaved(ok)
    pushToast(ok ? 'حُفظ الدرس — سيُطبّق في كل رد قادم' : 'لم أجد درساً قابلاً للحفظ', ok ? 'ok' : 'warn')
  }

  return (
    <div className="my-3 rounded-2xl border border-amber-400/25 bg-amber-400/[0.06] overflow-hidden">
      <div className="flex items-center gap-1.5 px-3 py-2 border-b border-amber-400/15">
        <Icon name="Brain" size={13} className="text-amber-300" />
        <span className="text-[11.5px] font-bold text-amber-100">درس مستفاد</span>
        <span className="text-[9.5px] text-amber-300/70">{lessons.length}</span>
        <button
          onClick={save}
          disabled={busy || saved}
          className={`ms-auto flex items-center gap-1 px-2 py-1 rounded-lg text-[10.5px] font-semibold transition-colors ${
            saved ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-400/20 text-amber-100 hover:bg-amber-400/30'
          }`}
        >
          <Icon name={saved ? 'Check' : busy ? 'Loader2' : 'Save'} size={11} className={busy ? 'animate-spin' : ''} />
          {saved ? 'محفوظ' : 'احفظ الدرس'}
        </button>
      </div>
      <div className="p-3 space-y-2">
        {lessons.map((l, i) => (
          <div key={i} className="text-[11.5px] leading-relaxed">
            {(l.mistake || l.error) && (
              <p className="text-amber-200/70 mb-0.5">
                <span className="text-amber-300/90 font-semibold">الخطأ: </span>{l.mistake || l.error}
              </p>
            )}
            <p className="text-slate-100">
              <span className="text-emerald-300 font-semibold">القاعدة: </span>{l.lesson || l.rule || l.fix}
            </p>
          </div>
        ))}
      </div>
    </div>
  )
}
