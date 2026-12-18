import { useMemo, useState } from 'react'
import Icon from './Icon'
import { parseLoose } from './QuizCard'

export default function FlashCards({ raw, streaming }) {
  const data = useMemo(() => parseLoose(raw), [raw])
  const cards = useMemo(() => {
    const arr = Array.isArray(data) ? data : Array.isArray(data?.cards) ? data.cards : []
    return arr.filter((c) => c && (c.front || c.q))
  }, [data])

  const [index, setIndex] = useState(0)
  const [flipped, setFlipped] = useState(false)
  const [seen, setSeen] = useState(() => new Set())

  if (!cards.length) {
    return (
      <div className="my-3 rounded-2xl border border-sky-400/25 bg-sky-500/[0.07] p-4">
        <div className="flex items-center gap-2 text-sky-700 text-sm">
          <Icon name="Loader2" size={16} className="animate-spin" /> جارٍ تكوين البطاقات…
        </div>
        {!streaming && <p className="text-xs text-slate-500 mt-1">لم أستطع قراءة البطاقات. اطلب إعادة التوليد.</p>}
      </div>
    )
  }

  const card = cards[index]
  const front = card.front || card.q
  const back = card.back || card.a || ''

  const go = (dir) => {
    setFlipped(false)
    setIndex((i) => {
      const next = Math.min(cards.length - 1, Math.max(0, i + dir))
      return next
    })
  }

  const markKnown = () => {
    setSeen((s) => new Set(s).add(index))
    if (index < cards.length - 1) go(1)
  }

  return (
    <div className="my-3 rounded-2xl border border-sky-400/25 bg-gradient-to-br from-sky-500/[0.09] to-indigo-500/[0.04] p-4">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <span className="w-8 h-8 rounded-xl bg-gradient-to-br from-sky-400 to-indigo-500 flex items-center justify-center shrink-0">
            <Icon name="Layers" size={16} className="text-slate-900" />
          </span>
          <div>
            <h4 className="text-sm font-bold text-slate-900">بطاقات مراجعة</h4>
            <p className="text-[11px] text-slate-500">أتقنت {seen.size} من {cards.length}</p>
          </div>
        </div>
        <span className="text-[11px] text-slate-500 font-mono ltr">{index + 1}/{cards.length}</span>
      </div>

      <div
        onClick={() => setFlipped((f) => !f)}
        className="relative cursor-pointer select-none rounded-2xl border border-black/10 bg-[#ffffff]/85 min-h-[150px] flex flex-col items-center justify-center p-5 text-center transition-all duration-300 hover:border-sky-400/40"
      >
        <span className="absolute top-2 right-3 text-[10px] text-slate-500">
          {flipped ? 'الإجابة' : 'اسأل نفسك ثم اضغط'}
        </span>
        <p className={`text-[15px] leading-relaxed ${flipped ? 'text-sky-700' : 'text-slate-900 font-semibold'}`}>
          {flipped ? back : front}
        </p>
        <span className="absolute bottom-2 left-3 text-[10px] text-slate-500 flex items-center gap-1">
          <Icon name="Repeat" size={11} /> اقلب
        </span>
      </div>

      <div className="flex items-center gap-2 mt-3">
        <button
          onClick={() => go(-1)}
          disabled={index === 0}
          className="p-2 rounded-xl border border-black/10 text-slate-700 hover:bg-black/[0.05] disabled:opacity-30 transition-colors"
        >
          <Icon name="ChevronRight" size={16} />
        </button>
        <button
          onClick={markKnown}
          className="flex-1 text-[12.5px] font-semibold py-2 rounded-xl border border-emerald-400/30 text-emerald-700 hover:bg-emerald-400/10 transition-colors flex items-center justify-center gap-1.5"
        >
          <Icon name="Check" size={14} /> أتقنتها
        </button>
        <button
          onClick={() => go(1)}
          disabled={index === cards.length - 1}
          className="p-2 rounded-xl border border-black/10 text-slate-700 hover:bg-black/[0.05] disabled:opacity-30 transition-colors"
        >
          <Icon name="ChevronLeft" size={16} />
        </button>
      </div>

      <div className="flex gap-1 mt-3">
        {cards.map((_, i) => (
          <span
            key={i}
            className={`h-1 flex-1 rounded-full transition-colors ${
              i === index ? 'bg-sky-400' : seen.has(i) ? 'bg-emerald-400/60' : 'bg-black/[0.06]'
            }`}
          />
        ))}
      </div>
    </div>
  )
}
