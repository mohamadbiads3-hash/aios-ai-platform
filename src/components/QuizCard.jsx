import { useEffect, useMemo, useState } from 'react'
import Icon from './Icon'

export function parseLoose(raw) {
  const s = String(raw || '').trim()
  if (!s) return null
  try { return JSON.parse(s) } catch { /* التقط الجزء الصالح */ }
  const start = s.search(/[[{]/)
  if (start < 0) return null
  const end = Math.max(s.lastIndexOf('}'), s.lastIndexOf(']'))
  if (end <= start) return null
  try { return JSON.parse(s.slice(start, end + 1)) } catch { return null }
}

const TYPE_LABEL = {
  mcq: { text: 'اختيار متعدد', icon: 'ListChecks', cls: 'chip-accent' },
  truefalse: { text: 'صح / خطأ', icon: 'CheckCheck', cls: 'chip-on' },
  open: { text: 'سؤال مفتوح', icon: 'FileText', cls: '' },
}

/** يوحّد شكل السؤال الوارد من النموذج (ثلاثة أنماط مدعومة). */
function normalize(q, i) {
  const text = q.q || q.question || q.text || `سؤال ${i + 1}`
  const explain = q.explain || q.explanation || ''
  let type = String(q.type || '').toLowerCase()
  if (!type) {
    if (Array.isArray(q.choices) && q.choices.length) type = 'mcq'
    else if (typeof q.answer === 'boolean') type = 'truefalse'
    else if (typeof q.answer === 'string' && /^(صح|خطأ|true|false|صحيح|خطا)$/i.test(q.answer.trim())) type = 'truefalse'
    else if (typeof q.answer === 'number' || (typeof q.answer === 'string' && Array.isArray(q.choices))) type = 'mcq'
    else type = 'open'
  }
  if (type === 'tf' || type === 'boolean' || type === 'true_false') type = 'truefalse'
  if (type === 'multiple' || type === 'choice') type = 'mcq'

  if (type === 'truefalse') {
    let ans = q.answer
    if (typeof ans === 'string') ans = /^(صح|صحيح|true|نعم|1)$/i.test(ans.trim())
    return { ...q, type, q: text, explain, answer: !!ans }
  }
  if (type === 'mcq') {
    const choices = Array.isArray(q.choices) ? q.choices.map(String) : []
    let ans = q.answer
    if (typeof ans === 'string' && choices.length) {
      const idx = choices.findIndex((c) => c.trim() === ans.trim())
      ans = idx >= 0 ? idx : Number(ans)
    }
    return { ...q, type, q: text, explain, choices, answer: Number.isFinite(ans) ? ans : 0 }
  }
  return {
    ...q,
    type: 'open',
    q: text,
    explain,
    answer: String(q.answer ?? q.model_answer ?? q.sample ?? ''),
    keywords: Array.isArray(q.keywords) ? q.keywords.map(String) : [],
  }
}

export default function QuizCard({ raw, streaming }) {
  const data = useMemo(() => parseLoose(raw), [raw])
  const questions = useMemo(() => {
    const list = Array.isArray(data?.questions) ? data.questions : Array.isArray(data) ? data : []
    return list.map(normalize).filter((q) => q.q)
  }, [data])

  const [order, setOrder] = useState(null)
  const [picked, setPicked] = useState({})
  const [openText, setOpenText] = useState({})
  const [selfGrade, setSelfGrade] = useState({})
  const [checked, setChecked] = useState(false)
  const [active, setActive] = useState(0)

  useEffect(() => {
    setOrder(questions.map((_, i) => i))
    setPicked({})
    setOpenText({})
    setSelfGrade({})
    setChecked(false)
    setActive(0)
  }, [questions.length, data?.title])

  if (!questions.length) {
    return (
      <div className="my-3 rounded-2xl border border-indigo-400/25 bg-indigo-500/[0.07] p-4">
        <div className="flex items-center gap-2 text-indigo-700 text-sm">
          <Icon name="Loader2" size={16} className="animate-spin" /> جارٍ تكوين الاختبار التفاعلي…
        </div>
        {!streaming && <p className="text-xs text-slate-500 mt-1">لم أستطع قراءة بيانات الاختبار. اطلب إعادة التوليد.</p>}
      </div>
    )
  }

  const seq = order || questions.map((_, i) => i)
  const isAnswered = (qi) => {
    const q = questions[qi]
    if (q.type === 'open') return String(openText[qi] || '').trim().length > 0
    return picked[qi] !== undefined
  }
  const answeredAll = seq.every(isAnswered)
  const answeredCount = seq.filter(isAnswered).length

  const isCorrect = (qi) => {
    const q = questions[qi]
    if (q.type === 'open') return selfGrade[qi] === true
    return picked[qi] === q.answer
  }
  const closedQuestions = seq.filter((qi) => questions[qi].type !== 'open')
  const openQuestions = seq.filter((qi) => questions[qi].type === 'open')
  const autoScore = closedQuestions.filter((qi) => isCorrect(qi)).length
  const selfScore = openQuestions.filter((qi) => selfGrade[qi] === true).length

  const reset = (onlyWrong) => {
    if (!onlyWrong) {
      setPicked({})
      setOpenText({})
      setSelfGrade({})
      setChecked(false)
      setActive(0)
      return
    }
    const wrong = seq.filter((qi) => !isCorrect(qi))
    setOrder(wrong)
    setPicked({})
    setOpenText({})
    setSelfGrade({})
    setChecked(false)
    setActive(0)
  }

  const shuffle = () => {
    const arr = [...seq]
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[arr[i], arr[j]] = [arr[j], arr[i]]
    }
    setOrder(arr)
    setActive(0)
  }

  const pct = Math.round((answeredCount / seq.length) * 100)

  return (
    <div className="my-3 rounded-2xl border border-indigo-400/25 bg-gradient-to-br from-indigo-500/[0.09] to-blue-500/[0.04] p-3.5">
      {/* الرأس */}
      <div className="flex items-center justify-between gap-2 mb-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-8 h-8 rounded-xl grad-primary flex items-center justify-center shrink-0">
            <Icon name="ListChecks" size={16} className="text-slate-900" />
          </span>
          <div className="min-w-0">
            <h4 className="text-[13.5px] font-bold text-slate-900 truncate">{data?.title || 'اختبار تفاعلي'}</h4>
            <p className="text-[10.5px] text-slate-500">
              {questions.length} أسئلة · {questions.filter((q) => q.type === 'open').length} مفتوحة
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button onClick={shuffle} className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-700 hover:bg-black/[0.05]" title="خلط الترتيب">
            <Icon name="Repeat" size={13} />
          </button>
          {checked && (
            <div className="text-center px-2.5 py-1 rounded-xl bg-black/[0.05] border border-black/10">
              {openQuestions.length ? (
                <>
                  <div className="text-[10px] font-bold text-emerald-700 leading-tight">آلي {autoScore}/{closedQuestions.length}</div>
                  <div className="text-[9px] text-slate-500 mt-0.5">ذاتي {selfScore}/{openQuestions.length}</div>
                </>
              ) : (
                <>
                  <div className="text-[15px] font-extrabold text-emerald-700 leading-none">{autoScore}/{closedQuestions.length}</div>
                  <div className="text-[9px] text-slate-500 mt-0.5">النتيجة</div>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* التقدّم */}
      <div className="flex items-center gap-2 mb-2.5">
        <div className="flex-1 h-1 rounded-full bg-black/[0.05] overflow-hidden">
          <div className="h-full grad-primary transition-all duration-300" style={{ width: `${checked ? 100 : pct}%` }} />
        </div>
        <span className="text-[9.5px] text-slate-500 font-mono">{answeredCount}/{seq.length}</span>
      </div>

      {/* مشار إليها */}
      <div className="flex gap-1 mb-2 flex-wrap">
        {seq.map((qi, n) => {
          const done = isAnswered(qi)
          const state = checked ? (isCorrect(qi) ? 'ok' : 'bad') : done ? 'done' : 'idle'
          return (
            <button
              key={qi}
              onClick={() => { setActive(qi); document.getElementById(`q-${qi}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) }}
              className={`w-6 h-6 rounded-md text-[9.5px] font-bold border transition-all ${
                state === 'ok' ? 'border-emerald-400/60 bg-emerald-400/20 text-emerald-700'
                  : state === 'bad' ? 'border-rose-400/60 bg-rose-400/20 text-rose-600'
                    : state === 'done' ? 'border-indigo-400/50 bg-indigo-400/15 text-indigo-700'
                      : 'border-black/10 text-slate-500'
              }`}
            >
              {n + 1}
            </button>
          )
        })}
      </div>

      <div className="space-y-2.5">
        {seq.map((qi, n) => {
          const q = questions[qi]
          const correct = isCorrect(qi)
          const meta = TYPE_LABEL[q.type] || TYPE_LABEL.mcq
          return (
            <div
              key={qi}
              id={`q-${qi}`}
              className={`rounded-xl bg-[#ffffff]/70 border p-2.5 transition-colors ${checked ? (q.type === 'open' && selfGrade[qi] === undefined ? 'border-indigo-400/30' : correct ? 'border-emerald-400/30' : 'border-rose-400/30') : active === qi ? 'border-indigo-400/35' : 'border-black/[0.08]'}`}
            >
              <div className="flex items-center gap-1.5 mb-1.5">
                <span className="text-[10px] font-bold text-indigo-700">{n + 1}.</span>
                <span className={`chip ${meta.cls}`}>
                  <Icon name={meta.icon} size={8} /> {meta.text}
                </span>
                {checked && (
                  <span className={`chip ${q.type === 'open' && selfGrade[qi] === undefined ? '' : correct ? 'chip-on' : ''}`}>
                    <Icon name={q.type === 'open' && selfGrade[qi] === undefined ? 'CircleHelp' : correct ? 'Check' : 'X'} size={8} />
                    {q.type === 'open' && selfGrade[qi] === undefined ? 'بانتظار تقييمك' : correct ? (q.type === 'open' ? 'تقييمك: صحيح' : 'صحيح') : q.type === 'open' ? 'تقييمك: يحتاج مراجعة' : 'يحتاج مراجعة'}
                  </span>
                )}
              </div>

              <p className="text-[13px] text-slate-900 leading-relaxed mb-2">{q.q}</p>

              {q.type === 'mcq' && (
                <div className="grid gap-1.5">
                  {q.choices.map((c, ci) => {
                    const isPicked = picked[qi] === ci
                    const isRight = checked && ci === q.answer
                    const isWrong = checked && isPicked && ci !== q.answer
                    return (
                      <button
                        key={ci}
                        disabled={checked}
                        onClick={() => setPicked((p) => ({ ...p, [qi]: ci }))}
                        className={[
                          'text-right text-[12px] px-2.5 py-1.5 rounded-lg border transition-all duration-150 flex items-center gap-2',
                          isRight ? 'border-emerald-400/60 bg-emerald-400/12 text-emerald-700'
                            : isWrong ? 'border-rose-400/60 bg-rose-400/12 text-rose-600'
                              : isPicked ? 'border-indigo-400/60 bg-indigo-400/12 text-indigo-700'
                                : 'border-black/[0.08] bg-black/[0.05] text-slate-700 hover:border-black/15 hover:bg-black/[0.05]',
                        ].join(' ')}
                      >
                        <span className={[
                          'w-5 h-5 rounded-md flex items-center justify-center text-[10px] shrink-0 border',
                          isRight ? 'border-emerald-400/60 bg-emerald-400/20'
                            : isWrong ? 'border-rose-400/60 bg-rose-400/20'
                              : isPicked ? 'border-indigo-400/60 bg-indigo-400/20' : 'border-black/10',
                        ].join(' ')}>
                          {String.fromCharCode(65 + ci)}
                        </span>
                        <span className="flex-1">{c}</span>
                        {isRight && <Icon name="Check" size={12} />}
                        {isWrong && <Icon name="X" size={12} />}
                      </button>
                    )
                  })}
                </div>
              )}

              {q.type === 'truefalse' && (
                <div className="grid grid-cols-2 gap-1.5">
                  {[true, false].map((val) => {
                    const isPicked = picked[qi] === val
                    const isRight = checked && val === q.answer
                    const isWrong = checked && isPicked && val !== q.answer
                    return (
                      <button
                        key={String(val)}
                        disabled={checked}
                        onClick={() => setPicked((p) => ({ ...p, [qi]: val }))}
                        className={[
                          'text-[12px] py-2 rounded-lg border transition-all flex items-center justify-center gap-1.5 font-semibold',
                          isRight ? 'border-emerald-400/60 bg-emerald-400/12 text-emerald-700'
                            : isWrong ? 'border-rose-400/60 bg-rose-400/12 text-rose-600'
                              : isPicked ? 'border-indigo-400/60 bg-indigo-400/12 text-indigo-700'
                                : 'border-black/[0.08] bg-black/[0.05] text-slate-700 hover:border-black/15 hover:bg-black/[0.05]',
                        ].join(' ')}
                      >
                        <Icon name={val ? 'Check' : 'X'} size={12} /> {val ? 'صح' : 'خطأ'}
                      </button>
                    )
                  })}
                </div>
              )}

              {q.type === 'open' && (
                <div>
                  <textarea
                    value={openText[qi] || ''}
                    onChange={(e) => setOpenText((p) => ({ ...p, [qi]: e.target.value }))}
                    disabled={checked}
                    rows={2}
                    placeholder="اكتب إجابتك هنا…"
                    className="field rounded-lg w-full px-2.5 py-1.5 text-[16px] sm:text-[12px] text-slate-900 outline-none resize-y"
                  />
                  {checked && (
                    <div className="mt-2 rounded-lg border border-emerald-400/25 bg-emerald-400/[0.06] p-2">
                      <p className="text-[10px] font-bold text-emerald-700 mb-1 flex items-center gap-1">
                        <Icon name="Lightbulb" size={9} /> الإجابة النموذجية
                      </p>
                      <p className="text-[11.5px] text-slate-800 leading-relaxed whitespace-pre-wrap">{q.answer || '—'}</p>
                      {q.keywords.length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-1.5">
                          {q.keywords.map((k) => (
                            <span key={k} className={`chip ${String(openText[qi] || '').includes(k) ? 'chip-on' : ''}`}>{k}</span>
                          ))}
                        </div>
                      )}
                      <div className="flex items-center gap-1.5 mt-2">
                        <span className="text-[9.5px] text-slate-500">قيّم نفسك:</span>
                        <button
                          onClick={() => setSelfGrade((g) => ({ ...g, [qi]: true }))}
                          className={`text-[10px] px-2 py-0.5 rounded border ${selfGrade[qi] === true ? 'border-emerald-400/60 bg-emerald-400/20 text-emerald-700' : 'border-black/10 text-slate-700'}`}
                        >
                          أجبت صح
                        </button>
                        <button
                          onClick={() => setSelfGrade((g) => ({ ...g, [qi]: false }))}
                          className={`text-[10px] px-2 py-0.5 rounded border ${selfGrade[qi] === false ? 'border-rose-400/60 bg-rose-400/20 text-rose-600' : 'border-black/10 text-slate-700'}`}
                        >
                          لم أُجب
                        </button>
                      </div>
                      <p className="text-[9px] text-slate-500 mt-1">هذا تقييم ذاتي بعد عرض الإجابة النموذجية، وليس تصحيحاً آلياً لإجابتك.</p>
                    </div>
                  )}
                </div>
              )}

              {checked && q.explain && (
                <p className="mt-2 text-[11px] text-slate-500 border-t border-black/[0.08] pt-2 leading-relaxed">
                  <span className="text-indigo-700 font-semibold">الشرح: </span>{q.explain}
                </p>
              )}
            </div>
          )
        })}
      </div>

      <div className="flex gap-2 mt-3">
        {!checked ? (
          <button
            onClick={() => setChecked(true)}
            disabled={!answeredAll}
            className="btn-primary flex-1 text-[12px] font-semibold text-slate-900 py-2 rounded-xl disabled:opacity-40"
          >
            {answeredAll ? 'صحّح الاختبار' : `أجب عن جميع الأسئلة (${answeredCount}/${seq.length})`}
          </button>
        ) : (
          <>
            <button
              onClick={() => reset(true)}
              className="flex-1 text-[12px] font-semibold text-slate-800 py-2 rounded-xl border border-black/10 hover:bg-black/[0.05] transition-colors"
            >
              أعِد الأسئلة الخاطئة
            </button>
            <button
              onClick={() => reset(false)}
              className="flex-1 text-[12px] font-semibold text-slate-900 py-2 rounded-xl btn-primary"
            >
              إعادة الاختبار كاملاً
            </button>
          </>
        )}
      </div>
    </div>
  )
}
