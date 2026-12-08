import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Icon from './Icon'
import Markdown from './Markdown'
import { saveTextFile, saveBlobFile } from '../fileExport'
import { encodeSharePayload, decodeSharePayload } from '../lib/shareLink'
import {
  fsrsSchedule, ebbinghausPoints, buildStudyPlan, clozeFromText, weaknessRadar,
  computeBadges, karnaughGrid, dictationDiff, generateCrossword,
} from '../lib/educationLab'

const FSRS_KEY = 'aios_edu_fsrs_v1'
const LAB_STATS_KEY = 'aios_edu_lab_stats_v1'
const LAB_TOPICS_KEY = 'aios_edu_lab_topics_v1'
const primaryBtn = 'btn-primary text-white rounded-lg px-3.5 py-2 text-[12px] font-bold inline-flex items-center gap-1.5 disabled:opacity-40'
const ghostBtn = 'inline-flex items-center gap-1.5 rounded-lg border border-white/[0.09] bg-white/[0.03] px-3 py-2 text-[12px] font-bold text-slate-200 hover:text-white disabled:opacity-40 transition'
const fieldCls = 'w-full rounded-xl border border-white/[0.09] bg-white/[0.03] px-3 py-2 text-[12.5px] text-slate-100 outline-none'
const labelCls = 'block text-[10.5px] font-bold text-slate-400 mb-1'

function loadJson(key, fallback) {
  try { const v = JSON.parse(localStorage.getItem(key) || 'null'); return v ?? fallback } catch { return fallback }
}
function saveJson(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* quota */ }
}
function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function Card({ icon, title, children }) {
  return (
    <section className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4">
      <h3 className="flex items-center gap-2 text-[13px] font-extrabold text-white mb-3">
        <span className="w-7 h-7 rounded-lg bg-indigo-500/15 border border-indigo-400/20 flex items-center justify-center text-indigo-300"><Icon name={icon} size={14} /></span>
        {title}
      </h3>
      {children}
    </section>
  )
}

function LabQuiz({ questions, onFinish, timeLimitSec = 0 }) {
  const [idx, setIdx] = useState(0)
  const [picked, setPicked] = useState(null)
  const [score, setScore] = useState(0)
  const [finished, setFinished] = useState(false)
  const [left, setLeft] = useState(timeLimitSec)
  const resultsRef = useRef([])

  const finish = useCallback((finalScore) => {
    setFinished(true)
    onFinish?.(finalScore, questions.length, resultsRef.current)
  }, [onFinish, questions.length])

  useEffect(() => {
    if (!timeLimitSec || finished) return
    if (left <= 0) { finish(score); return }
    const t = window.setTimeout(() => setLeft((v) => v - 1), 1000)
    return () => window.clearTimeout(t)
  }, [left, timeLimitSec, finished, finish, score])

  if (!questions?.length) return <p className="text-[12px] text-slate-400">لا أسئلة بعد.</p>
  if (finished) {
    return (
      <div className="rounded-xl border border-emerald-400/25 bg-emerald-400/[0.07] p-4 text-center">
        <p className="text-[16px] font-black text-white">نتيجتك: {score} من {questions.length}</p>
        <p className="text-[11.5px] text-slate-300 mt-1">{score === questions.length ? 'علامة كاملة — أحسنت!' : 'راجع التفسيرات بالأسفل ثم أعد المحاولة.'}</p>
        <button type="button" onClick={() => { setIdx(0); setPicked(null); setScore(0); setFinished(false); setLeft(timeLimitSec); resultsRef.current = [] }} className={`${primaryBtn} mt-3`}>إعادة الاختبار</button>
      </div>
    )
  }
  const q = questions[idx]
  const isPicked = picked !== null
  return (
    <div>
      <div className="flex items-center gap-2 text-[10.5px] text-slate-400">
        <span>سؤال {idx + 1} من {questions.length}</span>
        <span className="flex-1" />
        {timeLimitSec > 0 && <span className={left < 30 ? 'text-rose-300 font-bold' : ''} dir="ltr">{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</span>}
        <span>النقاط: {score}</span>
      </div>
      <div className="h-1.5 rounded-full bg-white/[0.06] mt-2 overflow-hidden"><div className="h-full grad-primary transition-all" style={{ width: `${((idx) / questions.length) * 100}%` }} /></div>
      <p className="mt-3 text-[14px] font-bold text-white leading-relaxed">{q.q}</p>
      <div className="mt-2.5 space-y-1.5">
        {q.options.map((op, oi) => {
          const isRight = oi === q.answerIndex
          const isPickedOpt = picked === oi
          const cls = !isPicked
            ? 'border-white/[0.09] bg-white/[0.03] hover:border-indigo-300/40'
            : isRight ? 'border-emerald-400/50 bg-emerald-400/[0.12] text-emerald-100'
              : isPickedOpt ? 'border-rose-400/50 bg-rose-500/[0.12] text-rose-100' : 'border-white/[0.07] bg-white/[0.02] opacity-60'
        return (
          <button
            key={oi}
            type="button"
            disabled={isPicked}
            onClick={() => {
              setPicked(oi)
              const ok = oi === q.answerIndex
              if (ok) setScore((v) => v + 1)
              resultsRef.current.push({ topic: q.topic || 'عام', ok })
            }}
            className={`w-full text-right rounded-xl border px-3 py-2.5 text-[12.5px] font-semibold text-slate-100 transition ${cls}`}
          >
            {op}
          </button>
        )
        })}
      </div>
      {isPicked && (
        <div className="mt-3">
          {q.explanation && <p className="rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 py-2 text-[11.5px] leading-relaxed text-slate-300">{q.explanation}</p>}
          <button
            type="button"
            className={`${primaryBtn} mt-2.5`}
            onClick={() => {
              if (idx + 1 < questions.length) { setIdx(idx + 1); setPicked(null) }
              else finish(score + (picked === q.answerIndex ? 0 : 0))
            }}
          >
            {idx + 1 < questions.length ? 'السؤال التالي' : 'عرض النتيجة'}
          </button>
        </div>
      )}
    </div>
  )
}

const GEO_DATA = [
  ['القاهرة', 30.04, 31.24], ['الرياض', 24.71, 46.68], ['دبي', 25.2, 55.27], ['بغداد', 33.31, 44.36],
  ['دمشق', 33.51, 36.29], ['بيروت', 33.89, 35.5], ['القدس', 31.77, 35.23], ['عمّان', 31.95, 35.93],
  ['الجزائر', 36.75, 3.06], ['الرباط', 34.02, -6.84], ['تونس', 36.81, 10.18], ['طرابلس', 32.9, 13.19],
  ['نواكشوط', 18.09, -15.98], ['الخرطوم', 15.5, 32.53], ['لندن', 51.51, -0.13], ['باريس', 48.85, 2.35],
  ['برلين', 52.52, 13.4], ['مدريد', 40.42, -3.7], ['روما', 41.9, 12.5], ['موسكو', 55.76, 37.62],
  ['أنقرة', 39.93, 32.86], ['طهران', 35.69, 51.42], ['نيودلهي', 28.61, 77.21], ['بكين', 39.9, 116.4],
  ['طوكيو', 35.68, 139.69], ['جاكرتا', -6.21, 106.85], ['سيدني', -33.87, 151.21], ['نيويورك', 40.71, -74.01],
  ['لوس أنجلوس', 34.05, -118.24], ['بوينس آيرس', -34.6, -58.38],
]

const TOOLS = [
  { id: 'plan', label: 'خطة مذاكرة وتقدم', icon: 'Calendar' },
  { id: 'fsrs', label: 'مراجعة متباعدة ذكية', icon: 'Brain' },
  { id: 'generator', label: 'مختبر اختبارات', icon: 'ListChecks' },
  { id: 'texttools', label: 'أسئلة من نص وقارئ', icon: 'BookOpen' },
  { id: 'teach', label: 'اشرح وصحّح خطواتك', icon: 'MessageSquare' },
  { id: 'podcast', label: 'بودكاست وقصة تفاعلية', icon: 'Mic' },
  { id: 'physics', label: 'مختبر فيزياء ودوال', icon: 'FlaskConical' },
  { id: 'drawpad', label: 'لوحة معادلات', icon: 'PenTool' },
  { id: 'games', label: 'ألعاب كلمات وسباق سرعة', icon: 'Gamepad2' },
  { id: 'compare', label: 'مقارنة وقاموس', icon: 'Layers' },
  { id: 'viz', label: 'خريطة وخط زمني ومفاهيم', icon: 'Globe' },
  { id: 'dictation', label: 'إملاء وتسميع', icon: 'Volume2' },
  { id: 'voice', label: 'صوت المعلم والترجمة', icon: 'Languages' },
  { id: 'imagework', label: 'صورة إلى أسئلة وتصحيح', icon: 'Image' },
  { id: 'prints', label: 'ملخص وشهادة وتقرير', icon: 'Award' },
  { id: 'sharepack', label: 'مشاركة وحزم درس', icon: 'Share2' },
  { id: 'focus', label: 'تركيز وإدارة وقت', icon: 'Clock' },
]

export default function EducationLab({ ask, askVision, pushToast, topic: initialTopic = '', sourceText: initialSource = '' }) {
  const [tool, setTool] = useState('fsrs')
  const [busyLab, setBusyLab] = useState('')
  const [stats, setStats] = useState(() => loadJson(LAB_STATS_KEY, { reviews: 0, quizzes: 0, perfectQuizzes: 0, pomo: 0, plans: 0, certs: 0, attempts: [] }))
  const [deck, setDeck] = useState(() => loadJson(FSRS_KEY, []))
  const [topicsProg, setTopicsProg] = useState(() => loadJson(LAB_TOPICS_KEY, []))
  const [voices, setVoices] = useState([])
  const [focusOn, setFocusOn] = useState(false)

  useEffect(() => {
    const load = () => { try { setVoices(window.speechSynthesis?.getVoices() || []) } catch { /* ignore */ } }
    load()
    try { window.speechSynthesis?.addEventListener?.('voiceschanged', load) } catch { /* ignore */ }
    return () => { try { window.speechSynthesis?.removeEventListener?.('voiceschanged', load) } catch { /* ignore */ } }
  }, [])

  const bumpStats = useCallback((patch, attempts) => {
    setStats((prev) => {
      const next = { ...prev, ...patch }
      if (attempts?.length) next.attempts = [...(prev.attempts || []), ...attempts].slice(-500)
      saveJson(LAB_STATS_KEY, next)
      return next
    })
  }, [])

  const saveDeck = useCallback((next) => { setDeck(next); saveJson(FSRS_KEY, next) }, [])

  const speakText = useCallback((text, { lang = 'ar-SA', pitch = 1, rate = 1, voiceURI = '' } = {}) => new Promise((resolve) => {
    if (!('speechSynthesis' in window)) { pushToast('المتصفح لا يدعم النطق الصوتي', 'warn'); resolve(); return }
    const chunks = String(text || '').match(/[^.!?؟\n]{1,180}(?:[.!?؟]|$)/g) || [String(text || '')]
    let i = 0
    const next = () => {
      if (i >= chunks.length) { resolve(); return }
      const u = new SpeechSynthesisUtterance(chunks[i]); i += 1
      u.lang = lang; u.pitch = pitch; u.rate = rate
      const v = voices.find((x) => x.voiceURI === voiceURI) || voices.find((x) => (x.lang || '').startsWith(lang.slice(0, 2)))
      if (v) u.voice = v
      u.onend = next; u.onerror = next
      window.speechSynthesis.speak(u)
    }
    next()
  }), [voices, pushToast])

  const stopSpeak = useCallback(() => { try { window.speechSynthesis?.cancel() } catch { /* ignore */ } }, [])

  const withBusy = async (label, fn) => {
    setBusyLab(label)
    try { return await fn() } catch (e) { pushToast(`تعذّر: ${e?.message || e?.say || 'خطأ'}`, 'warn'); return null } finally { setBusyLab('') }
  }

  const askJson = async (system, user) => {
    const raw = await ask(system, user)
    const sStr = String(raw || '')
    const s = sStr.indexOf('{'); const e = sStr.lastIndexOf('}')
    if (s < 0 || e <= s) throw new Error('لم يرجع النموذج JSON صالحًا — جرّب نموذجًا أقوى أو صياغة أبسط')
    return JSON.parse(sStr.slice(s, e + 1))
  }

  const startRecognition = (cb) => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition
    if (!SR) { pushToast('هذا المتصفح لا يدعم التعرف الصوتي — اكتب يدويًا', 'warn'); return null }
    const r = new SR()
    r.lang = 'ar-SA'; r.interimResults = false
    r.onresult = (e) => cb(e.results[0][0].transcript)
    r.onerror = () => pushToast('تعذّر التعرف الصوتي', 'warn')
    try { r.start() } catch { /* ignore */ }
    return r
  }

  const xp = (stats.reviews || 0) * 10 + (stats.quizzes || 0) * 50 + (stats.perfectQuizzes || 0) * 100 + (stats.pomo || 0) * 30 + (stats.plans || 0) * 20
  const level = Math.floor(Math.sqrt(xp / 100)) + 1
  const levelBase = (level - 1) * (level - 1) * 100
  const levelNext = level * level * 100
  const badges = computeBadges(stats)
  const dueCount = deck.filter((c) => !c.due || c.due <= Date.now()).length
  const topicsDone = topicsProg.filter((t) => t.done).length
  const topicsPct = topicsProg.length ? Math.round((topicsDone / topicsProg.length) * 100) : 0

  // حالات الأدوات
  const [planDate, setPlanDate] = useState(() => { const d = new Date(Date.now() + 14 * 86400000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` })
  const [planTopics, setPlanTopics] = useState('')
  const [planMinutes, setPlanMinutes] = useState(60)
  const [planOut, setPlanOut] = useState(null)
  const [newTopicProg, setNewTopicProg] = useState('')

  const [cardFront, setCardFront] = useState('')
  const [cardBack, setCardBack] = useState('')
  const [reviewQueue, setReviewQueue] = useState([])
  const [reviewIdx, setReviewIdx] = useState(0)
  const [revealed, setRevealed] = useState(false)
  const [cardImg, setCardImg] = useState({})

  const [genMode, setGenMode] = useState('diagnostic')
  const [genTopic, setGenTopic] = useState(initialTopic || '')
  const [genCount, setGenCount] = useState(10)
  const [genMinutes, setGenMinutes] = useState(10)
  const [genQuestions, setGenQuestions] = useState([])
  const [genRun, setGenRun] = useState(0)

  const [textSource, setTextSource] = useState(initialSource || '')
  const [clozeOut, setClozeOut] = useState(null)
  const [clozeShow, setClozeShow] = useState(false)
  const [readerSel, setReaderSel] = useState('')
  const [readerQA, setReaderQA] = useState('')

  const [teachText, setTeachText] = useState('')
  const [teachOut, setTeachOut] = useState('')

  const [podcastTopic, setPodcastTopic] = useState(initialTopic || '')
  const [podcastLines, setPodcastLines] = useState([])
  const [podcastIdx, setPodcastIdx] = useState(-1)
  const [storyTopic, setStoryTopic] = useState('')
  const [story, setStory] = useState(null)
  const [storyNode, setStoryNode] = useState(null)

  const [physAngle, setPhysAngle] = useState(45)
  const [physSpeed, setPhysSpeed] = useState(22)
  const [physGravity, setPhysGravity] = useState(9.8)
  const [physRun, setPhysRun] = useState(0)
  const physRef = useRef(null)
  const [plotExpr, setPlotExpr] = useState('sin(x)*x')
  const [plotX0, setPlotX0] = useState('1')
  const [plotRun, setPlotRun] = useState(0)

  const drawRef = useRef(null)
  const drawingRef = useRef(false)

  const [cwWords, setCwWords] = useState('CSS: لغة تنسيق الصفحات\nHTML: لغة بناء الصفحات\nAPI: واجهة برمجة التطبيقات\nDOM: شجرة عناصر الصفحة')
  const [crossword, setCrossword] = useState(null)
  const [cwAnswers, setCwAnswers] = useState({})
  const [cwChecked, setCwChecked] = useState(false)

  const [raceOn, setRaceOn] = useState(false)
  const [raceQ, setRaceQ] = useState(null)
  const [raceInput, setRaceInput] = useState('')
  const [raceLeft, setRaceLeft] = useState(60)
  const [raceScore, setRaceScore] = useState(0)
  const [raceStreak, setRaceStreak] = useState(0)
  const [raceMsg, setRaceMsg] = useState('')

  const [cmpA, setCmpA] = useState('')
  const [cmpB, setCmpB] = useState('')
  const [cmpOut, setCmpOut] = useState('')
  const [glossaryText, setGlossaryText] = useState('')
  const [glossary, setGlossary] = useState([])

  const [geoTarget, setGeoTarget] = useState(null)
  const [geoScore, setGeoScore] = useState(0)
  const [geoTried, setGeoTried] = useState(0)
  const [geoMsg, setGeoMsg] = useState('')
  const [geoShowLabels, setGeoShowLabels] = useState(false)

  const [tlTopic, setTlTopic] = useState('')
  const [tlEvents, setTlEvents] = useState([])
  const [tlMinYear, setTlMinYear] = useState(-3000)
  const [tlSel, setTlSel] = useState(null)
  const [mapNodes, setMapNodes] = useState([
    { id: 1, label: 'التمثيل الضوئي', x: 30, y: 30 },
    { id: 2, label: 'ضوء الشمس', x: 12, y: 14 },
    { id: 3, label: 'ثاني أكسيد الكربون', x: 70, y: 16 },
    { id: 4, label: 'الجلوكوز', x: 48, y: 62 },
    { id: 5, label: 'الأكسجين', x: 76, y: 58 },
  ])
  const [newNodeLabel, setNewNodeLabel] = useState('')
  const dragRef = useRef(null)

  const [karVars, setKarVars] = useState(3)
  const [karMinterms, setKarMinterms] = useState('0,1,2,5,7')

  const [dictSentence, setDictSentence] = useState('العلم في الصغر كالنقش على الحجر')
  const [dictInput, setDictInput] = useState('')
  const [dictResult, setDictResult] = useState(null)

  const [recTarget, setRecTarget] = useState('بسم الله الرحمن الرحيم')
  const [recTranscript, setRecTranscript] = useState('')
  const [recHidden, setRecHidden] = useState(false)

  const [teacherVoiceURI, setTeacherVoiceURI] = useState('')
  const [teacherText, setTeacherText] = useState(initialTopic || '')
  const [teacherRate, setTeacherRate] = useState(1)
  const [translateText, setTranslateText] = useState('')
  const [translateLang, setTranslateLang] = useState('en')
  const [translated, setTranslated] = useState('')

  const [imgFileB64, setImgFileB64] = useState('')
  const [imgMode, setImgMode] = useState('questions')
  const [imgOut, setImgOut] = useState('')

  const [cheatTopic, setCheatTopic] = useState(initialTopic || '')
  const [cheatOut, setCheatOut] = useState('')
  const [certName, setCertName] = useState('')
  const [certCourse, setCertCourse] = useState('')

  const [shareCode, setShareCode] = useState('')
  const [importCode, setImportCode] = useState('')
  const [sharedSet, setSharedSet] = useState(null)

  const [focusMin, setFocusMin] = useState(25)
  const [focusLeft, setFocusLeft] = useState(25 * 60)
  const [focusRunning, setFocusRunning] = useState(false)
  const [examSections, setExamSections] = useState([{ name: 'القسم الأول', minutes: 15 }])
  const [examIdx, setExamIdx] = useState(-1)
  const [examLeft, setExamLeft] = useState(0)

  // رسم مختبر المقذوفات (ثابت + حركة عند الإطلاق)
  useEffect(() => {
    const cv = physRef.current
    if (!cv) return
    const g = cv.getContext('2d')
    const W = cv.width; const H = cv.height
    const groundY = H - 36
    const ox = 54
    const rad = (physAngle * Math.PI) / 180
    const vx = physSpeed * Math.cos(rad); const vy = physSpeed * Math.sin(rad)
    const range = (physSpeed ** 2 * Math.sin(2 * rad)) / physGravity
    const maxH = (vy ** 2) / (2 * physGravity)
    const flight = (2 * vy) / physGravity
    const scale = Math.min((W - ox - 30) / Math.max(range, 10), (groundY - 34) / Math.max(maxH, 5))
    const drawScene = (prog) => {
      g.fillStyle = '#0B101E'; g.fillRect(0, 0, W, H)
      g.strokeStyle = 'rgba(148,163,184,.16)'; g.lineWidth = 1
      for (let i = 0; i <= 12; i += 1) { g.beginPath(); g.moveTo(ox + i * ((W - ox) / 12), 20); g.lineTo(ox + i * ((W - ox) / 12), groundY); g.stroke() }
      for (let i = 0; i <= 6; i += 1) { g.beginPath(); g.moveTo(ox, 20 + i * ((groundY - 20) / 6)); g.lineTo(W, 20 + i * ((groundY - 20) / 6)); g.stroke() }
      g.strokeStyle = '#34d399'; g.lineWidth = 3
      g.beginPath(); g.moveTo(0, groundY); g.lineTo(W, groundY); g.stroke()
      g.strokeStyle = 'rgba(129,140,248,.35)'; g.lineWidth = 1; g.setLineDash([5, 5])
      g.beginPath(); g.moveTo(ox, groundY - maxH * scale); g.lineTo(ox + range * scale, groundY - maxH * scale); g.stroke()
      g.setLineDash([])
      g.fillStyle = '#94a3b8'; g.font = '11px sans-serif'
      g.fillText(`max ${maxH.toFixed(1)}m`, ox + 8, groundY - maxH * scale - 6)
      g.fillStyle = '#475569'
      g.fillRect(ox - 14, groundY - 10, 28, 10)
      g.beginPath(); g.moveTo(ox - 14, groundY); g.lineTo(ox + 14, groundY); g.lineTo(ox, groundY - 22); g.closePath(); g.fillStyle = '#64748b'; g.fill()
      const tEnd = prog * flight
      g.strokeStyle = '#818cf8'; g.lineWidth = 2.5; g.beginPath()
      for (let t = 0; t <= tEnd; t += flight / 60) {
        const x = vx * t; const y = vy * t - 0.5 * physGravity * t * t
        const px = ox + x * scale; const py = groundY - Math.max(0, y) * scale
        if (t === 0) g.moveTo(px, py); else g.lineTo(px, py)
      }
      g.stroke()
      const bx = vx * tEnd; const by = Math.max(0, vy * tEnd - 0.5 * physGravity * tEnd * tEnd)
      g.fillStyle = '#fbbf24'
      g.beginPath(); g.arc(ox + bx * scale, groundY - by * scale, 7, 0, Math.PI * 2); g.fill()
      if (prog >= 1) {
        g.fillStyle = '#fbbf24'; g.font = 'bold 13px sans-serif'
        g.fillText(`range ${range.toFixed(1)}m`, ox + range * scale - 60, groundY - 12)
      }
    }
    drawScene(0)
    if (!physRun) return undefined
    let raf = 0
    const t0 = performance.now()
    const durMs = Math.min(3500, 500 + flight * 450)
    const step = (now) => {
      const p = Math.min(1, (now - t0) / durMs)
      drawScene(p)
      if (p < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [physRun, physAngle, physSpeed, physGravity, tool])

  // تهيئة لوحة الرسم بخلفية بيضاء داخل الرسم نفسه (لتصدير PNG صحيح)
  useEffect(() => {
    if (tool !== 'drawpad' || !drawRef.current) return
    const cv = drawRef.current
    const g = cv.getContext('2d')
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, cv.width, cv.height)
  }, [tool])

  const lastQuizRef = useRef(null)
  const lastPlanRef = useRef('')

  // مؤقت التركيز
  useEffect(() => {
    if (!focusRunning) return
    const t = window.setInterval(() => {
      setFocusLeft((v) => {
        if (v <= 1) {
          setFocusRunning(false)
          bumpStats({ pomo: (stats.pomo || 0) + 1 })
          pushToast('انتهت جلسة التركيز — أحسنت!', 'ok')
          return 0
        }
        return v - 1
      })
    }, 1000)
    return () => window.clearInterval(t)
  }, [focusRunning]) // eslint-disable-line react-hooks/exhaustive-deps

  // مؤقت أقسام الامتحان
  useEffect(() => {
    if (examIdx < 0) return
    if (examLeft <= 0) {
      try {
        const ctx = new (window.AudioContext || window.webkitAudioContext)()
        const o = ctx.createOscillator(); o.frequency.value = 880
        o.connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 0.35)
      } catch { /* ignore */ }
      if (examIdx + 1 < examSections.length) {
        setExamIdx(examIdx + 1)
        setExamLeft(examSections[examIdx + 1].minutes * 60)
        pushToast(`انتقل إلى: ${examSections[examIdx + 1].name}`, 'warn')
      } else {
        setExamIdx(examSections.length)
        pushToast('انتهى وقت الامتحان التجريبي', 'ok')
      }
      return
    }
    const t = window.setTimeout(() => setExamLeft((v) => v - 1), 1000)
    return () => window.clearTimeout(t)
  }, [examIdx, examLeft, examSections, pushToast])

  // سباق السرعة
  useEffect(() => {
    if (!raceOn) return
    if (raceLeft <= 0) { setRaceOn(false); pushToast(`انتهى السباق — نتيجتك ${raceScore}`, 'ok'); return }
    const t = window.setTimeout(() => setRaceLeft((v) => v - 1), 1000)
    return () => window.clearTimeout(t)
  }, [raceOn, raceLeft, raceScore, pushToast])

  const newRaceQ = useCallback(() => {
    const ops = ['+', '−', '×', '÷']
    const op = ops[Math.floor(Math.random() * ops.length)]
    let a = 0; let b = 0; let ans = 0
    if (op === '+') { a = 12 + Math.floor(Math.random() * 80); b = 7 + Math.floor(Math.random() * 60); ans = a + b }
    else if (op === '−') { a = 30 + Math.floor(Math.random() * 90); b = 5 + Math.floor(Math.random() * (a - 6)); ans = a - b }
    else if (op === '×') { a = 3 + Math.floor(Math.random() * 12); b = 3 + Math.floor(Math.random() * 12); ans = a * b }
    else { b = 3 + Math.floor(Math.random() * 12); ans = 3 + Math.floor(Math.random() * 12); a = b * ans }
    setRaceQ({ text: `${a} ${op} ${b}`, ans })
    setRaceInput(''); setRaceMsg('')
  }, [])

  const checkRace = () => {
    if (!raceQ || !raceOn) return
    const ok = Number(raceInput.trim()) === raceQ.ans
    bumpStats({}, [{ topic: 'حساب ذهني', ok }])
    if (ok) { setRaceScore((s) => s + 1); setRaceStreak((s) => s + 1); setRaceMsg('صح! أحسنت') }
    else { setRaceMsg(`خطأ — الجواب هو ${raceQ.ans}`); setRaceStreak(0) }
    newRaceQ()
  }

  const startReview = (mode) => {
    const due = deck.filter((c) => !c.due || c.due <= Date.now()).sort((a, b) => (a.due || 0) - (b.due || 0))
    const pool = mode === 'flash' ? (due.length ? due : [...deck].sort(() => Math.random() - 0.5)).slice(0, 10) : due
    if (!pool.length) { pushToast(deck.length ? 'لا بطاقات مستحقة الآن — عد لاحقًا' : 'أضف بطاقات أولًا', 'warn'); return }
    setReviewQueue(pool); setReviewIdx(0); setRevealed(false)
  }

  const gradeCard = (grade) => {
    const card = reviewQueue[reviewIdx]
    if (!card) return
    const sched = fsrsSchedule(card, grade)
    const next = deck.map((c) => (c.id === card.id ? { ...c, ...sched } : c))
    saveDeck(next)
    bumpStats({ reviews: (stats.reviews || 0) + 1 }, [{ topic: 'بطاقات', ok: grade >= 2 }])
    setRevealed(false)
    if (reviewIdx + 1 < reviewQueue.length) setReviewIdx(reviewIdx + 1)
    else { setReviewQueue([]); setReviewIdx(0); pushToast('أنهيت جلسة المراجعة — أحسنت!', 'ok') }
  }

  const genQuiz = () => withBusy('يجهّز الاختبار…', async () => {
    const topic = genTopic.trim() || initialTopic || 'موضوع عام'
    const modePrompts = {
      diagnostic: 'اختبار تشخيصي قصير يكشف الفجوات قبل الدرس: أسئلة تأسيسية متدرجة من الأسهل.',
      pastpaper: 'أسئلة على نمط امتحانات وزارية رسمية سابقة: صياغة رسمية،distractors معقولة، وتدرج صعوبة.',
      tf: 'أسئلة صح وخطأ فقط مع تفسير لكل إجابة.',
      mock: 'محاكاة امتحان رسمي كامل: أسئلة شاملة بمستويات متدرجة كأقسام امتحان حقيقي.',
    }
    const data = await askJson(
      'أنت واضع اختبارات محترف. أعد JSON فقط بالشكل {"questions":[{"q":"...","options":["...","...","...","..."],"answerIndex":0,"explanation":"...","topic":"..."}]} دون أي نص حوله.',
      `${modePrompts[genMode] || modePrompts.diagnostic}\nالموضوع: ${topic}\nعدد الأسئلة: ${genCount}\n${genMode === 'tf' ? 'كل سؤال خياراه ["صح","خطأ"] وanswerIndex صفر للصح وواحد للخطأ.' : ''}`,
    )
    const qs = (data.questions || []).filter((q) => q.q && Array.isArray(q.options) && q.options.length >= 2).map((q) => ({
      q: String(q.q), options: q.options.map(String), answerIndex: Math.min(Math.max(0, Number(q.answerIndex) || 0), q.options.length - 1),
      explanation: String(q.explanation || ''), topic: String(q.topic || topic),
    }))
    if (!qs.length) throw new Error('لم يرجع النموذج أسئلة صالحة')
    lastQuizRef.current = { title: topic, questions: qs }
    setGenQuestions(qs); setGenRun((v) => v + 1)
    return qs
  })

  const ebb = useMemo(() => ebbinghausPoints(14), [])
  const ebbPath = useMemo(() => ebb.map((p, i) => `${i === 0 ? 'M' : 'L'}${(i * 22).toFixed(1)},${(64 - p.retention * 0.6).toFixed(1)}`).join(' '), [ebb])
  const radar = useMemo(() => weaknessRadar(stats.attempts || []), [stats.attempts])
  const radarPts = useMemo(() => {
    const rows = radar.slice(0, 8)
    if (rows.length < 3) return null
    const cx = 90; const cy = 80; const R = 62
    return rows.map((r, i) => {
      const ang = (Math.PI * 2 * i) / rows.length - Math.PI / 2
      const rad = R * (r.accuracy / 100)
      return { topic: r.topic, acc: r.accuracy, x: cx + rad * Math.cos(ang), y: cy + rad * Math.sin(ang), lx: cx + (R + 14) * Math.cos(ang), ly: cy + (R + 14) * Math.sin(ang) }
    })
  }, [radar])

  const onFileToB64 = (file, cb) => {
    const reader = new FileReader()
    reader.onload = () => cb(String(reader.result || '').split(',')[1] || '')
    reader.readAsDataURL(file)
  }

  const downloadCert = () => {
    const cv = document.createElement('canvas'); cv.width = 1200; cv.height = 850
    const g = cv.getContext('2d')
    const grad = g.createLinearGradient(0, 0, 1200, 850)
    grad.addColorStop(0, '#0B101E'); grad.addColorStop(1, '#131A2E')
    g.fillStyle = grad; g.fillRect(0, 0, 1200, 850)
    g.strokeStyle = '#D4AF37'; g.lineWidth = 6; g.strokeRect(36, 36, 1128, 778)
    g.strokeStyle = 'rgba(255,255,255,.25)'; g.lineWidth = 1.5; g.strokeRect(54, 54, 1092, 742)
    g.fillStyle = '#F3E5B8'; g.font = 'bold 54px serif'; g.textAlign = 'center'
    g.fillText('شهادة إتمام', 600, 200)
    g.fillStyle = '#E2E8F0'; g.font = '32px serif'
    g.fillText('تشهد منصة AIOS بأن', 600, 310)
    g.fillStyle = '#FFFFFF'; g.font = 'bold 56px serif'
    g.fillText(certName.trim() || 'اسم الطالب', 600, 410)
    g.fillStyle = '#E2E8F0'; g.font = '32px serif'
    g.fillText('قد أتمّ بنجاح مسار', 600, 500)
    g.fillStyle = '#F3E5B8'; g.font = 'bold 44px serif'
    g.fillText(certCourse.trim() || 'دورة تعليمية', 600, 575)
    g.fillStyle = '#94A3B8'; g.font = '26px serif'
    g.fillText(`AI Operating System • ${new Date().toLocaleDateString('ar-EG-u-nu-latn')}`, 600, 700)
    g.beginPath(); g.arc(1010, 680, 52, 0, Math.PI * 2); g.fillStyle = '#D4AF37'; g.fill()
    g.fillStyle = '#3A2A00'; g.font = 'bold 30px serif'; g.fillText('AIOS', 1010, 692)
    cv.toBlob(async (blob) => {
      if (blob) { await saveBlobFile(blob, `شهادة-${(certCourse || 'دورة').trim() || 'إتمام'}.png`); bumpStats({ certs: (stats.certs || 0) + 1 }); pushToast('نُزّلت الشهادة كصورة', 'ok') }
    }, 'image/png')
  }

  if (focusOn) {
    return (
      <div className="mt-4 rounded-3xl border border-indigo-400/25 bg-indigo-500/[0.05] p-8 text-center">
        <p className="text-[12px] font-bold text-indigo-200">وضع التركيز — كل الأدوات مخفية الآن</p>
        <p className="mt-4 text-[56px] font-black text-white leading-none" dir="ltr">{String(Math.floor(focusLeft / 60)).padStart(2, '0')}:{String(focusLeft % 60).padStart(2, '0')}</p>
        <p className="mt-2 text-[11.5px] text-slate-400">ركّز على مادتك. عند الانتهاء ستُحسب الجلسة في إحصائياتك.</p>
        <div className="mt-5 flex justify-center gap-2">
          <button type="button" onClick={() => setFocusRunning((v) => !v)} className={primaryBtn}>{focusRunning ? 'إيقاف مؤقت' : 'تشغيل'}</button>
          <button type="button" onClick={() => { setFocusRunning(false); setFocusOn(false) }} className={ghostBtn}>الخروج من التركيز</button>
        </div>
      </div>
    )
  }

  const currentCard = reviewQueue[reviewIdx]

  return (
    <div className="mt-4 space-y-4">
      {/* شريط الإحصائيات */}
      <div className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="w-8 h-8 rounded-xl bg-amber-400/15 border border-amber-300/25 flex items-center justify-center text-amber-200"><Icon name="Zap" size={15} /></span>
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-extrabold text-white">مستوى {level} <span className="text-slate-400 font-semibold">· {xp} نقطة خبرة</span></p>
            <div className="h-1.5 rounded-full bg-white/[0.07] mt-1.5 overflow-hidden"><div className="h-full grad-primary transition-all" style={{ width: `${Math.min(100, ((xp - levelBase) / Math.max(1, levelNext - levelBase)) * 100)}%` }} /></div>
          </div>
          <span className="chip">مستحق اليوم: {dueCount}</span>
          <span className="chip">تقدم المنهج: {topicsPct}%</span>
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {badges.map((b) => (
            <span key={b.id} title={`${b.desc} (${Math.min(b.target, b.goal)}/${b.goal})`} className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold border ${b.unlocked ? 'border-amber-300/40 bg-amber-400/10 text-amber-100' : 'border-white/[0.08] bg-white/[0.02] text-slate-500'}`}>
              <Icon name="Award" size={11} /> {b.title}
            </span>
          ))}
        </div>
      </div>

      {/* اختيار الأداة */}
      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="أدوات مختبر التعلم">
        {TOOLS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tool === t.id} onClick={() => setTool(t.id)} className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[11.5px] font-bold transition ${tool === t.id ? 'bg-emerald-400 text-[#052e22] shadow-lg shadow-emerald-500/20' : 'border border-white/[0.09] bg-white/[0.03] text-slate-300 hover:text-white'}`}>
            <Icon name={t.icon} size={13} /> {t.label}
          </button>
        ))}
        {busyLab && <span className="ms-auto inline-flex items-center gap-1.5 rounded-full border border-indigo-400/30 bg-indigo-500/10 px-3 py-2 text-[11px] font-bold text-indigo-200"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-indigo-300" /> {busyLab}</span>}
      </div>

      {tool === 'plan' && (
        <div className="space-y-4">
          <Card icon="Calendar" title="خطة مذاكرة عكسية من موعد الامتحان">
            <div className="grid gap-3 sm:grid-cols-3">
              <div><label className={labelCls} htmlFor="lab-exam-date">تاريخ الامتحان</label><input id="lab-exam-date" type="date" value={planDate} onChange={(e) => setPlanDate(e.target.value)} className={fieldCls} /></div>
              <div><label className={labelCls} htmlFor="lab-minutes">دقائق المذاكرة يوميًا</label><input id="lab-minutes" type="number" min="15" max="480" step="15" value={planMinutes} onChange={(e) => setPlanMinutes(Number(e.target.value) || 60)} className={fieldCls} /></div>
              <div className="flex items-end"><button type="button" className={`${primaryBtn} w-full justify-center`} onClick={() => {
                const topics = planTopics.split('\n').map((s) => s.trim()).filter(Boolean)
                if (!topics.length) { pushToast('اكتب المواضيع — كل موضوع في سطر', 'warn'); return }
                const plan = buildStudyPlan({ examISO: planDate, topics, minutesPerDay: planMinutes })
                setPlanOut(plan)
                lastPlanRef.current = plan.days.map((d) => `## ${d.date}\n${d.items.map((it) => `- [${it.kind}] ${it.topic} (${it.minutes} دقيقة)`).join('\n')}`).join('\n\n')
                bumpStats({ plans: (stats.plans || 0) + 1 })
              }}>ولّد الخطة</button></div>
            </div>
            <label className={`${labelCls} mt-3`} htmlFor="lab-topics">المواضيع (كل موضوع في سطر)</label>
            <textarea id="lab-topics" value={planTopics} onChange={(e) => setPlanTopics(e.target.value)} rows={4} placeholder={'الخلية ووظائفها\nالتمثيل الضوئي\nالديناميكا الحرارية'} className={fieldCls} />
            {planOut && (
              <div className="mt-3">
                <div className="flex items-center gap-2 flex-wrap">
                  <p className="text-[11.5px] font-bold text-slate-200">الخطة حتى {planOut.examDate} ({planOut.totalDays} يومًا)</p>
                  <button type="button" className={ghostBtn} onClick={async () => { await saveTextFile(`# خطة مذاكرة حتى ${planOut.examDate}\n\n${lastPlanRef.current}`, `خطة-مذاكرة-${planOut.examDate}.md`, 'text/markdown;charset=utf-8'); pushToast('نُزّلت الخطة كملف', 'ok') }}>تنزيل الخطة</button>
                </div>
                <div className="mt-2 max-h-[320px] overflow-y-auto scroll-thin space-y-1.5 pe-1">
                  {planOut.days.map((d) => (
                    <div key={d.date} className="rounded-xl border border-white/[0.07] bg-black/20 px-3 py-2">
                      <p className="text-[11px] font-extrabold text-indigo-200" dir="ltr">{d.date}</p>
                      <p className="text-[11px] text-slate-300 mt-0.5 leading-relaxed">{d.items.map((it) => `${it.kind === 'مراجعة' ? 'مراجعة' : 'جديد'}: ${it.topic} (${it.minutes}د)`).join(' · ')}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </Card>

          <Card icon="Target" title="خريطة تقدم المنهج">
            <div className="flex flex-wrap gap-2">
              <input value={newTopicProg} onChange={(e) => setNewTopicProg(e.target.value)} placeholder="أضف وحدة أو موضوعًا…" className={`${fieldCls} flex-1 min-w-[180px]`} />
              <button type="button" className={primaryBtn} onClick={() => {
                if (!newTopicProg.trim()) return
                const next = [...topicsProg, { name: newTopicProg.trim(), done: false }]
                setTopicsProg(next); saveJson(LAB_TOPICS_KEY, next); setNewTopicProg('')
              }}>إضافة</button>
            </div>
            <div className="h-2 rounded-full bg-white/[0.07] mt-3 overflow-hidden"><div className="h-full bg-emerald-400 transition-all" style={{ width: `${topicsPct}%` }} /></div>
            <p className="text-[11px] text-slate-400 mt-1.5">{topicsDone} من {topicsProg.length} مكتمل ({topicsPct}%)</p>
            <div className="mt-2 space-y-1">
              {topicsProg.map((t, i) => (
                <label key={i} className="flex items-center gap-2 rounded-lg border border-white/[0.06] px-2.5 py-1.5 text-[12px] text-slate-200 cursor-pointer hover:bg-white/[0.03]">
                  <input type="checkbox" checked={t.done} onChange={() => { const next = topicsProg.map((x, xi) => xi === i ? { ...x, done: !x.done } : x); setTopicsProg(next); saveJson(LAB_TOPICS_KEY, next) }} className="accent-emerald-400" />
                  <span className={t.done ? 'line-through text-slate-500' : ''}>{t.name}</span>
                </label>
              ))}
              {!topicsProg.length && <p className="text-[11.5px] text-slate-500">لا وحدات بعد — أضف وحدات منهجك الرئيسي وتابع إنجازها.</p>}
            </div>
          </Card>
        </div>
      )}

      {tool === 'fsrs' && (
        <div className="space-y-4">
          <Card icon="Brain" title="مراجعة متباعدة ذكية (FSRS مبسط)">
            <div className="grid gap-2 sm:grid-cols-2">
              <input value={cardFront} onChange={(e) => setCardFront(e.target.value)} placeholder="وجه البطاقة (سؤال/مصطلح)…" className={fieldCls} />
              <input value={cardBack} onChange={(e) => setCardBack(e.target.value)} placeholder="الظهر (الجواب)…" className={fieldCls} />
            </div>
            <div className="flex flex-wrap gap-2 mt-3">
              <button type="button" className={primaryBtn} disabled={!cardFront.trim() || !cardBack.trim()} onClick={() => {
                saveDeck([...deck, { id: `${Date.now()}`, front: cardFront.trim(), back: cardBack.trim(), ease: 2.5, interval: 0, reps: 0, due: Date.now() }])
                setCardFront(''); setCardBack('')
              }}>إضافة بطاقة</button>
              <button type="button" className={ghostBtn} onClick={() => startReview('due')}>مراجعة المستحق اليوم ({dueCount})</button>
              <button type="button" className={ghostBtn} onClick={() => startReview('flash')}>جلسة سريعة 5 دقائق</button>
            </div>

            {currentCard ? (
              <div className="mt-4 rounded-2xl border border-indigo-400/25 bg-indigo-500/[0.06] p-4 text-center">
                <p className="text-[10px] font-bold text-indigo-200">بطاقة {reviewIdx + 1} من {reviewQueue.length}</p>
                <p className="mt-2 text-[17px] font-extrabold text-white leading-relaxed">{currentCard.front}</p>
                {cardImg[currentCard.id] && <img src={cardImg[currentCard.id]} alt="" className="mx-auto mt-3 max-h-44 rounded-xl border border-white/10" loading="lazy" />}
                {revealed ? (
                  <>
                    <p className="mt-3 text-[14px] leading-relaxed text-emerald-100">{currentCard.back}</p>
                    <div className="mt-4 flex flex-wrap justify-center gap-2">
                      <button type="button" onClick={() => gradeCard(0)} className="rounded-lg border border-rose-400/40 bg-rose-500/10 px-3 py-2 text-[11.5px] font-bold text-rose-200">نسيت (10د)</button>
                      <button type="button" onClick={() => gradeCard(1)} className="rounded-lg border border-amber-400/40 bg-amber-500/10 px-3 py-2 text-[11.5px] font-bold text-amber-200">صعب</button>
                      <button type="button" onClick={() => gradeCard(2)} className="rounded-lg border border-emerald-400/40 bg-emerald-500/10 px-3 py-2 text-[11.5px] font-bold text-emerald-200">جيد</button>
                      <button type="button" onClick={() => gradeCard(3)} className="rounded-lg border border-sky-400/40 bg-sky-500/10 px-3 py-2 text-[11.5px] font-bold text-sky-200">سهل</button>
                    </div>
                  </>
                ) : (
                  <button type="button" onClick={() => setRevealed(true)} className={`${primaryBtn} mt-4`}>اقلب البطاقة</button>
                )}
              </div>
            ) : (
              <p className="mt-3 text-[12px] text-slate-400">{deck.length ? 'لا جلسة جارية — ابدأ مراجعة المستحق أو الجلسة السريعة.' : 'أضف بطاقتك الأولى بالأعلى وابدأ المراجعة المتباعدة.'}</p>
            )}

            <div className="mt-4 grid gap-3 lg:grid-cols-2">
              <div className="rounded-xl border border-white/[0.07] bg-black/20 p-3">
                <p className="text-[11px] font-bold text-slate-300 mb-1">منحنى النسيان (احتفاظ % خلال 14 يومًا)</p>
                <svg viewBox="0 0 320 72" className="w-full h-20" role="img" aria-label="منحنى نسيان أسي">
                  <path d={ebbPath} fill="none" stroke="#818cf8" strokeWidth="2" />
                  <line x1="0" y1="64" x2="320" y2="64" stroke="rgba(255,255,255,.18)" />
                </svg>
                <p className="text-[10px] text-slate-500">المراجعة في موعدها تعيد المنحنى للأعلى — هذا ما تفعله الجدولة بالأعلى.</p>
              </div>
              <div className="max-h-44 overflow-y-auto scroll-thin pe-1 space-y-1">
                {deck.slice().sort((a, b) => (a.due || 0) - (b.due || 0)).slice(0, 14).map((c) => (
                  <div key={c.id} className="flex items-center gap-2 rounded-lg border border-white/[0.06] px-2.5 py-1.5">
                    <span className="flex-1 min-w-0"><span className="block truncate text-[11.5px] font-bold text-slate-100">{c.front}</span><span className="block text-[9.5px] text-slate-500">تالية: {!c.due || c.due <= Date.now() ? 'الآن' : new Date(c.due).toLocaleDateString('ar-EG-u-nu-latn')} · فاصل {c.interval || 0} يوم</span></span>
                    <button type="button" title="صورة توضيحية للبطاقة" aria-label="توليد صورة للبطاقة" className="text-slate-400 hover:text-indigo-200 p-1" onClick={() => setCardImg((prev) => ({ ...prev, [c.id]: `https://image.pollinations.ai/prompt/${encodeURIComponent(c.front)}?width=640&height=360&nologo=true&seed=${c.id}` }))}><Icon name="Image" size={13} /></button>
                    <button type="button" title="حذف" aria-label="حذف البطاقة" className="text-slate-500 hover:text-rose-300 p-1" onClick={() => saveDeck(deck.filter((x) => x.id !== c.id))}><Icon name="Trash2" size={13} /></button>
                  </div>
                ))}
                {!deck.length && <p className="text-[11px] text-slate-500">لا بطاقات بعد.</p>}
              </div>
            </div>
          </Card>

          <Card icon="BarChart3" title="رادار نقاط الضعف من محاولاتك">
            {radar.length === 0 ? (
              <p className="text-[12px] text-slate-400">لا محاولات مسجلة بعد — أنجز اختبارًا أو سباق سرعة في هذا المختبر وستظهر نقاط ضعفك هنا.</p>
            ) : radarPts ? (
              <div className="flex flex-wrap items-center gap-4">
                <svg viewBox="0 0 180 160" className="w-48 h-44 shrink-0" role="img" aria-label="رادار دقة المواضيع">
                  <polygon points={radarPts.map((p) => `${p.lx},${p.ly}`).join(' ')} fill="none" stroke="rgba(255,255,255,.15)" />
                  <polygon points={radarPts.map((p) => `${p.x},${p.y}`).join(' ')} fill="rgba(129,140,248,.35)" stroke="#818cf8" strokeWidth="1.5" />
                  {radarPts.map((p, i) => <text key={i} x={p.lx} y={p.ly} fill="#cbd5e1" fontSize="8" textAnchor="middle">{p.topic.slice(0, 10)}</text>)}
                </svg>
                <div className="flex-1 min-w-[180px] space-y-1">
                  {radar.slice(0, 8).map((r) => (
                    <p key={r.topic} className="flex items-center gap-2 text-[11px] text-slate-300"><span className="flex-1 truncate">{r.topic}</span><span className="text-slate-500">{r.correct}/{r.total}</span><b className={r.accuracy < 50 ? 'text-rose-300' : r.accuracy < 75 ? 'text-amber-200' : 'text-emerald-300'}>{r.accuracy}%</b></p>
                  ))}
                </div>
              </div>
            ) : (
              <div className="space-y-1.5">
                {radar.map((r) => (
                  <div key={r.topic} className="flex items-center gap-2">
                    <span className="w-28 truncate text-[11px] text-slate-300">{r.topic}</span>
                    <span className="flex-1 h-2 rounded-full bg-white/[0.07] overflow-hidden"><span className={`block h-full ${r.accuracy < 50 ? 'bg-rose-400' : r.accuracy < 75 ? 'bg-amber-400' : 'bg-emerald-400'}`} style={{ width: `${r.accuracy}%` }} /></span>
                    <span className="text-[10.5px] text-slate-400">{r.correct}/{r.total}</span>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {tool === 'generator' && (
        <Card icon="ListChecks" title="مختبر اختبارات: تشخيصي، وزاري، صواب/خطأ، محاكاة">
          <div className="flex flex-wrap gap-1.5 mb-3">
            {[['diagnostic', 'تشخيصي قبل الدرس'], ['pastpaper', 'نمط وزاري'], ['tf', 'صح وخطأ'], ['mock', 'محاكاة امتحان']].map(([id, label]) => (
              <button key={id} type="button" onClick={() => setGenMode(id)} className={`rounded-full px-3 py-2 text-[11px] font-bold border transition ${genMode === id ? 'border-emerald-400/50 bg-emerald-400/15 text-emerald-100' : 'border-white/[0.09] text-slate-400 hover:text-white'}`}>{label}</button>
            ))}
          </div>
          <div className="grid gap-2 sm:grid-cols-[1fr_110px_110px]">
            <input value={genTopic} onChange={(e) => setGenTopic(e.target.value)} placeholder="موضوع الاختبار…" className={fieldCls} />
            <select value={genCount} onChange={(e) => setGenCount(Number(e.target.value))} className={fieldCls} aria-label="عدد الأسئلة">
              {[5, 10, 15, 20].map((n) => <option key={n} value={n}>{n} أسئلة</option>)}
            </select>
            {genMode === 'mock' && <input type="number" min="1" max="180" value={genMinutes} onChange={(e) => setGenMinutes(Number(e.target.value) || 10)} className={fieldCls} aria-label="دقائق المحاكاة" />}
          </div>
          <div className="flex flex-wrap gap-2 mt-3">
            <button type="button" className={primaryBtn} disabled={!!busyLab} onClick={genQuiz}>توليد الاختبار بالنموذج</button>
            {genQuestions.length > 0 && (
              <button type="button" className={ghostBtn} onClick={async () => {
                const html = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>${esc(genTopic || 'اختبار')}</title><style>body{font-family:sans-serif;max-width:760px;margin:24px auto;line-height:1.9;color:#111}h1{font-size:20px}li{margin:10px 0}.opt{display:block;margin-inline-start:18px}</style></head><body><h1>${esc(genTopic || 'اختبار تدريبي')}</h1><ol>${genQuestions.map((q) => `<li><b>${esc(q.q)}</b>${q.options.map((o) => `<span class="opt">${esc(o)}</span>`).join('')}</li>`).join('')}</ol><hr><h2>مفتاح الإجابات للمعلم</h2><ol>${genQuestions.map((q) => `<li>${esc(q.options[q.answerIndex] || '')}${q.explanation ? ` — ${esc(q.explanation)}` : ''}</li>`).join('')}</ol></body></html>`
                await saveTextFile(html, `اختبار-${(genTopic || 'تدريب').slice(0, 30)}.html`, 'text/html;charset=utf-8')
                pushToast('نُزّل الاختبار الورقي مع مفتاح الإجابات', 'ok')
              }}>تنزيل ورقي + المفتاح</button>
            )}
          </div>
          {genQuestions.length > 0 && (
            <div className="mt-4">
              <LabQuiz
                key={genRun}
                questions={genQuestions}
                timeLimitSec={genMode === 'mock' ? genMinutes * 60 : 0}
                onFinish={(score, total, results) => {
                  bumpStats({ quizzes: (stats.quizzes || 0) + 1, perfectQuizzes: (stats.perfectQuizzes || 0) + (score === total ? 1 : 0) }, results)
                  pushToast(`أنهيت الاختبار: ${score}/${total}`, score === total ? 'ok' : 'info')
                }}
              />
              <p className="text-[10.5px] text-slate-500 mt-2">وضع المحاكاة يسلّم تلقائيًا عند انتهاء الوقت — تدرّب على إدارة وقت كل قسم.</p>
            </div>
          )}
        </Card>
      )}

      {tool === 'texttools' && (
        <div className="space-y-4">
          <Card icon="BookOpen" title="أسئلة وCloze من أي نص تلصقه">
            <label className={labelCls} htmlFor="lab-source">نص الدرس</label>
            <textarea id="lab-source" value={textSource} onChange={(e) => setTextSource(e.target.value)} rows={6} placeholder="الصق نص الدرس هنا…" className={fieldCls} />
            <div className="flex flex-wrap gap-2 mt-3">
              <button type="button" className={primaryBtn} disabled={!clozeOut && false} onClick={() => {
                if (textSource.trim().length < 40) { pushToast('الصق نصًا أطول قليلًا', 'warn'); return }
                setClozeOut(clozeFromText(textSource, 6)); setClozeShow(false)
              }}>ولّد فراغات (Cloze)</button>
              <button type="button" className={ghostBtn} disabled={!!busyLab} onClick={() => withBusy('يولّد أسئلة من النص…', async () => {
                if (textSource.trim().length < 40) { pushToast('الصق نص الدرس أولًا', 'warn'); return null }
                const data = await askJson('أنت واضع أسئلة. أعد JSON فقط {"questions":[{"q":"","options":["","","",""],"answerIndex":0,"explanation":"","topic":""}]}', `ولّد 6 أسئلة اختيار من متعدد من النص التالي مع التفسير:\n\n${textSource.slice(0, 10000)}`)
                const qs = (data.questions || []).filter((q) => q.q && Array.isArray(q.options)).map((q) => ({ q: String(q.q), options: q.options.map(String), answerIndex: Math.min(Math.max(0, Number(q.answerIndex) || 0), q.options.length - 1), explanation: String(q.explanation || ''), topic: 'من نص' }))
                if (qs.length) { lastQuizRef.current = { title: 'أسئلة من نص', questions: qs }; setGenQuestions(qs); setGenRun((v) => v + 1); setTool('generator') }
                return qs
              })}>أسئلة من النص (في مختبر الاختبارات)</button>
            </div>
            {clozeOut && (
              <div className="mt-3 rounded-xl border border-white/[0.08] bg-black/20 p-3">
                <p className="whitespace-pre-wrap text-[13px] leading-8 text-slate-100">{clozeOut.text}</p>
                <button type="button" onClick={() => setClozeShow((v) => !v)} className={`${ghostBtn} mt-2`}>{clozeShow ? 'إخفاء الأجوبة' : 'إظهار الأجوبة'}</button>
                {clozeShow && <p className="mt-2 text-[12px] text-emerald-200 leading-relaxed">{clozeOut.answers.map((a) => `${a.blank}. ${a.word}`).join(' · ')}</p>}
              </div>
            )}
          </Card>

          <Card icon="BookOpen" title="قارئ المحدد: ظلّل أي فقرة وولّد منها سؤالًا أو بطاقة">
            <div
              className="rounded-xl border border-white/[0.09] bg-white/[0.02] p-3 text-[13px] leading-8 text-slate-100 max-h-56 overflow-y-auto scroll-thin"
              onMouseUp={() => { const sel = window.getSelection()?.toString()?.trim(); if (sel) setReaderSel(sel) }}
              onKeyUp={() => { const sel = window.getSelection()?.toString()?.trim(); if (sel) setReaderSel(sel) }}
            >
              {textSource.trim() ? textSource.split('\n').map((line, i) => <p key={i} className="mb-2">{line || ' '}</p>) : <p className="text-slate-500">الصق نصًا في الأعلى ثم ظلّل أي جزء منه هنا…</p>}
            </div>
            {readerSel && (
              <div className="mt-3 rounded-xl border border-indigo-400/25 bg-indigo-500/[0.06] px-3 py-2.5">
                <p className="text-[11.5px] text-indigo-100 leading-relaxed line-clamp-3">المحدد: {readerSel.slice(0, 240)}</p>
                <div className="flex flex-wrap gap-2 mt-2.5">
                  <button type="button" className={primaryBtn} disabled={!!busyLab} onClick={() => withBusy('يولّد سؤالًا من المحدد…', async () => {
                    const out = await ask('أنت معلم. من النص المحدد التالي ولّد سؤال فهم واحدًا مع جوابه وتفسير قصير. صيغة الرد:\nالسؤال: ...\nالجواب: ...\nالتفسير: ...', readerSel)
                    setReaderQA(out); return out
                  })}>سؤال عن المحدد</button>
                  <button type="button" className={ghostBtn} onClick={() => {
                    saveDeck([...deck, { id: `${Date.now()}`, front: `اشرح: ${readerSel.slice(0, 90)}…`, back: readerSel.slice(0, 600), ease: 2.5, interval: 0, reps: 0, due: Date.now() }])
                    pushToast('أُضيف المحدد كبطاقة في المراجعة المتباعدة', 'ok')
                  }}>بطاقة من المحدد</button>
                </div>
                {readerQA && <div className="mt-2.5"><Markdown text={readerQA} /></div>}
              </div>
            )}
          </Card>
        </div>
      )}

      {tool === 'teach' && (
        <Card icon="MessageSquare" title="اشرح للمساعد وصحّح خطوات حلك">
          <label className={labelCls} htmlFor="lab-teach">اشرح المفهوم بصوتك أو كتابة، أو الصق خطوات حلك</label>
          <textarea id="lab-teach" value={teachText} onChange={(e) => setTeachText(e.target.value)} rows={6} placeholder="مثال: التمثيل الضوئي هو العملية التي يستخدم فيها النبات ضوء الشمس لتحويل الماء وثاني أكسيد الكربون إلى جلوكوز وأكسجين…" className={fieldCls} />
          <div className="flex flex-wrap gap-2 mt-3">
            <button type="button" className={ghostBtn} onClick={() => startRecognition((t) => setTeachText((prev) => `${prev} ${t}`.trim()))}><Icon name="Mic" size={13} /> إملاء صوتي</button>
            <button type="button" className={primaryBtn} disabled={!!busyLab || !teachText.trim()} onClick={() => withBusy('يقيّم فهمك…', async () => {
              const out = await ask('أنت معلم صبور. الطالب شرح لك الموضوع التالي بنفسه. قيّم فهمه: ما الصحيح؟ ما الناقص أو الخاطئ؟ ثم اسأله سؤال تحقق واحدًا. كن مشجعًا ومختصرًا.', teachText)
              setTeachOut(out); return out
            })}>قيّم فهمي</button>
            <button type="button" className={ghostBtn} disabled={!!busyLab || !teachText.trim()} onClick={() => withBusy('يدقّق الخطوات…', async () => {
              const out = await ask('أنت مصحح خطوات حل. افحص كل خطوة في الحل التالي: حدّد الخطوة الخاطئة الأولى إن وجدت واشرح الصواب، ثم أعطِ الحكم النهائي باختصار.', teachText)
              setTeachOut(out); return out
            })}>دقّق خطوات الحل</button>
          </div>
          {teachOut && <div className="mt-3 rounded-xl border border-white/[0.08] bg-black/20 p-3"><Markdown text={teachOut} /></div>}
        </Card>
      )}

      {tool === 'podcast' && (
        <div className="space-y-4">
          <Card icon="Mic" title="بودكاست درس: حوار معلم وطالب بصوتين">
            <div className="flex flex-wrap gap-2">
              <input value={podcastTopic} onChange={(e) => setPodcastTopic(e.target.value)} placeholder="موضوع الدرس…" className={`${fieldCls} flex-1 min-w-[200px]`} />
              <button type="button" className={primaryBtn} disabled={!!busyLab} onClick={() => withBusy('يكتب سيناريو البودكاست…', async () => {
                const data = await askJson('أنت كاتب بودكاست تعليمي. أعد JSON فقط {"lines":[{"speaker":"المعلم","text":"..."},{"speaker":"الطالب","text":"..."}]} حوارًا قصيرًا تعليميًا يسأل فيه الطالب ويجيب المعلم.', `اكتب حوار بودكاست من 8-12 سطرًا حول: ${podcastTopic || initialTopic || 'موضوع عام'}`)
                setPodcastLines((data.lines || []).filter((l) => l.text)); setPodcastIdx(-1); return data
              })}>كتابة السيناريو</button>
              <button type="button" className={ghostBtn} disabled={!podcastLines.length} onClick={() => stopSpeak()}>إيقاف</button>
            </div>
            {podcastLines.length > 0 && (
              <>
                <button type="button" className={`${primaryBtn} mt-3`} onClick={async () => {
                  for (let i = 0; i < podcastLines.length; i += 1) {
                    setPodcastIdx(i)
                    const line = podcastLines[i]
                    // eslint-disable-next-line no-await-in-loop
                    await speakText(line.text, { pitch: line.speaker === 'المعلم' ? 0.85 : 1.35, rate: 1 })
                  }
                  setPodcastIdx(-1)
                }}>تشغيل البودكاست كاملًا</button>
                <div className="mt-3 space-y-1.5 max-h-72 overflow-y-auto scroll-thin pe-1">
                  {podcastLines.map((l, i) => (
                    <p key={i} className={`rounded-lg px-3 py-2 text-[12.5px] leading-relaxed border ${podcastIdx === i ? 'border-indigo-400/40 bg-indigo-500/10 text-white' : 'border-white/[0.06] bg-white/[0.02] text-slate-300'}`}>
                      <b className={l.speaker === 'المعلم' ? 'text-indigo-200' : 'text-amber-200'}>{l.speaker}:</b> {l.text}
                    </p>
                  ))}
                </div>
              </>
            )}
          </Card>

          <Card icon="BookOpen" title="قصة تعليمية تفاعلية (اختر مسارك)">
            <div className="flex flex-wrap gap-2">
              <input value={storyTopic} onChange={(e) => setStoryTopic(e.target.value)} placeholder="موضوع القصة التعليمية…" className={`${fieldCls} flex-1 min-w-[200px]`} />
              <button type="button" className={primaryBtn} disabled={!!busyLab} onClick={() => withBusy('ينسج القصة…', async () => {
                const data = await askJson('أنت كاتب قصص تفاعلية تعليمية. أعد JSON فقط {"start":"n1","nodes":[{"id":"n1","text":"...","choices":[{"label":"...","next":"n2"}]}]} قصة من 5-7 عقد تركز مفهومًا تعليميًا، وعقد النهاية بلا choices.', `اكتب قصة تفاعلية تعليمية عن: ${storyTopic || initialTopic || 'الفضول العلمي'}`)
                const nodes = data.nodes || []
                const start = nodes.find((n) => n.id === data.start) || nodes[0]
                if (!start) throw new Error('لم ترجع عقد قصة صالحة')
                setStory({ nodes }); setStoryNode(start); return data
              })}>ولّد القصة</button>
              {storyNode && <button type="button" className={ghostBtn} onClick={() => { const s = story.nodes.find((n) => n.id === story.start) || story.nodes[0]; setStoryNode(s) }}>من البداية</button>}
            </div>
            {storyNode && (
              <div className="mt-3 rounded-2xl border border-white/[0.08] bg-black/20 p-4">
                <p className="text-[14px] leading-8 text-slate-100 whitespace-pre-wrap">{storyNode.text}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {(storyNode.choices || []).map((c, i) => (
                    <button key={i} type="button" className={primaryBtn} onClick={() => { const nx = story.nodes.find((n) => n.id === c.next); if (nx) setStoryNode(nx); else pushToast('نهاية هذا المسار', 'info') }}>{c.label}</button>
                  ))}
                  {!(storyNode.choices || []).length && <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-3 py-1.5 text-[11px] font-bold text-emerald-100"><Icon name="Check" size={12} /> نهاية القصة — تعلمتَ من مسارك</span>}
                </div>
              </div>
            )}
          </Card>
        </div>
      )}

      {tool === 'physics' && (
        <div className="space-y-4">
          <Card icon="FlaskConical" title="مختبر مقذوفات وسقوط حر">
            <canvas ref={physRef} width={720} height={360} className="w-full rounded-xl border border-white/10 bg-[#0B101E]" />
            <div className="grid gap-3 sm:grid-cols-3 mt-3">
              <div><label className={labelCls}>زاوية الانطلاق: {physAngle}°</label><input type="range" min="5" max="85" value={physAngle} onChange={(e) => setPhysAngle(Number(e.target.value))} className="w-full accent-indigo-400" /></div>
              <div><label className={labelCls}>السرعة الابتدائية: {physSpeed} م/ث</label><input type="range" min="5" max="60" value={physSpeed} onChange={(e) => setPhysSpeed(Number(e.target.value))} className="w-full accent-indigo-400" /></div>
              <div><label className={labelCls}>الجاذبية</label>
                <select value={physGravity} onChange={(e) => setPhysGravity(Number(e.target.value))} className={fieldCls}>
                  <option value={9.8}>الأرض 9.8</option><option value={1.6}>القمر 1.6</option><option value={3.7}>المريخ 3.7</option><option value={24.8}>المشتري 24.8</option>
                </select>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 mt-3">
              <button type="button" className={primaryBtn} onClick={() => setPhysRun((v) => v + 1)}>إطلاق</button>
              <span className="text-[11.5px] text-slate-300">
                المدى الأقصى: <b dir="ltr">{((physSpeed ** 2 * Math.sin(2 * physAngle * Math.PI / 180)) / physGravity).toFixed(1)}m</b> ·
                أقصى ارتفاع: <b dir="ltr">{(((physSpeed * Math.sin(physAngle * Math.PI / 180)) ** 2) / (2 * physGravity)).toFixed(1)}m</b> ·
                زمن الطيران: <b dir="ltr">{((2 * physSpeed * Math.sin(physAngle * Math.PI / 180)) / physGravity).toFixed(1)}s</b>
              </span>
            </div>
            <p className="text-[11px] text-slate-500 mt-2">غيّر الزاوية والسرعة والجاذبية وراقب الفرق — جرّب على القمر والمريخ والمشتري.</p>
          </Card>

          <Card icon="BarChart3" title="راسم دوال رياضية">
            <div className="flex flex-wrap gap-2">
              <input dir="ltr" value={plotExpr} onChange={(e) => setPlotExpr(e.target.value)} placeholder="sin(x)*x" className={`${fieldCls} flex-1 min-w-[200px] text-left`} />
              <input dir="ltr" value={plotX0} onChange={(e) => setPlotX0(e.target.value)} placeholder="x0 للمماس" className="w-28 rounded-xl border border-white/[0.09] bg-white/[0.03] px-3 py-2 text-[12.5px] text-slate-100 outline-none" />
              <button type="button" className={primaryBtn} onClick={() => setPlotRun((v) => v + 1)}>ارسم</button>
            </div>
            <PlotCanvas expr={plotExpr} x0={plotX0} runKey={plotRun} />
            <p className="text-[10.5px] text-slate-500 mt-1.5" dir="ltr">y = {plotExpr || '—'} · الدوال المدعومة: sin cos tan sqrt abs log exp · استخدم ^ للأسس</p>
          </Card>
        </div>
      )}

      {tool === 'drawpad' && (
        <Card icon="PenTool" title="لوحة رسم المعادلات والمسودات">
          <canvas
            ref={drawRef}
            width={760}
            height={320}
            className="w-full rounded-xl border border-white/15 bg-white touch-none cursor-crosshair"
            onPointerDown={(e) => { drawingRef.current = true; e.currentTarget.setPointerCapture(e.pointerId); const r = e.currentTarget.getBoundingClientRect(); const g = e.currentTarget.getContext('2d'); g.beginPath(); g.moveTo((e.clientX - r.left) * (760 / r.width), (e.clientY - r.top) * (320 / r.height)) }}
            onPointerMove={(e) => {
              if (!drawingRef.current) return
              const r = e.currentTarget.getBoundingClientRect(); const g = e.currentTarget.getContext('2d')
              g.lineWidth = 3; g.lineCap = 'round'; g.strokeStyle = '#0f172a'
              g.lineTo((e.clientX - r.left) * (760 / r.width), (e.clientY - r.top) * (320 / r.height)); g.stroke()
            }}
            onPointerUp={() => { drawingRef.current = false }}
          />
          <div className="flex flex-wrap gap-2 mt-3">
            <button type="button" className={ghostBtn} onClick={() => { const cv = drawRef.current; if (cv) { const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height) } }}>مسح اللوحة</button>
            <button type="button" className={ghostBtn} onClick={async () => { const cv = drawRef.current; if (!cv) return; const blob = await new Promise((res) => cv.toBlob(res, 'image/png')); if (blob) { await saveBlobFile(blob, 'مسودة-معادلة.png'); pushToast('نُزّلت المسودة كصورة', 'ok') } }}>تنزيل PNG</button>
            <button type="button" className={primaryBtn} disabled={!!busyLab} onClick={() => withBusy('يقرأ المعادلة من الرسم…', async () => {
              const cv = drawRef.current
              if (!cv) return null
              const b64 = cv.toDataURL('image/png').split(',')[1]
              if (!askVision) throw new Error('تحليل الصور غير متاح حاليًا في هذه الصفحة')
              const out = await askVision('اقرأ المعادلة أو الحل الرياضي في هذه الصورة المرسومة بخط اليد. اكتب المعادلة نصيًا ثم تحقق من صحتها خطوة بخطوة باختصار.', b64)
              setTeachOut(out); setTool('teach'); return out
            })}>اقرأ المعادلة بالذكاء</button>
          </div>
          <p className="text-[10.5px] text-slate-500 mt-2">ارسم المعادلة أو خطوات حلك هنا ثم «اقرأ المعادلة» — القراءة تحتاج نموذج رؤية محليًا (Ollama)؛ عند غيابه ستصلك رسالة واضحة.</p>
        </Card>
      )}

      {tool === 'games' && (
        <div className="space-y-4">
          <Card icon="Gamepad2" title="كلمات متقاطعة من كلماتك">
            <label className={labelCls} htmlFor="lab-cw">الكلمات والتعاريف (كلمة: تعريف — كل سطر كلمة)</label>
            <textarea id="lab-cw" value={cwWords} onChange={(e) => setCwWords(e.target.value)} rows={4} className={fieldCls} />
            <div className="flex flex-wrap gap-2 mt-3">
              <button type="button" className={primaryBtn} onClick={() => {
                const words = cwWords.split('\n').map((l) => { const [w, c] = l.split(/[:：=]/); return { word: (w || '').trim(), clue: (c || '').trim() } }).filter((w) => w.word.length >= 3)
                if (!words.length) { pushToast('اكتب كلمتين على الأقل', 'warn'); return }
                setCrossword(generateCrossword(words)); setCwAnswers({}); setCwChecked(false)
              }}>ولّد الشبكة</button>
              {crossword && <button type="button" className={ghostBtn} onClick={() => setCwChecked(true)}>تحقق من الحل</button>}
            </div>
            {crossword && (
              <div className="mt-3 overflow-x-auto scroll-thin pb-1">
                <CrosswordGrid data={crossword} answers={cwAnswers} setAnswers={setCwAnswers} checked={cwChecked} />
                <div className="mt-2 grid gap-1 sm:grid-cols-2">
                  {crossword.placed.filter((p) => !p.unplaced).map((p, i) => <p key={i} className="text-[11.5px] text-slate-300"><b className="text-indigo-200">{i + 1}.</b> {p.clue || p.word} <span className="text-slate-500">({p.word.length})</span></p>)}
                </div>
                {crossword.placed.some((p) => p.unplaced) && <p className="text-[10.5px] text-amber-200 mt-1">كلمات لم تجد تقاطعًا ولم توضع: {crossword.placed.filter((p) => p.unplaced).map((p) => p.word).join('، ')}</p>}
              </div>
            )}
          </Card>

          <Card icon="Zap" title="سباق سرعة: حساب ذهني في 60 ثانية">
            {!raceOn && !raceQ && <p className="text-[12px] text-slate-400">اضغط البدء وستظهر مسائل حساب ذهني متتالية — أجب بسرعة وصح، وكل إجابة صحيحة تبني سلسلتك.</p>}
            {raceQ && (
              <div className="text-center">
                <p className="text-[12px] text-slate-400">الوقت المتبقي: <b className={raceLeft < 15 ? 'text-rose-300' : 'text-slate-100'} dir="ltr">{raceLeft}s</b> · النقاط {raceScore} · السلسلة {raceStreak}</p>
                <p className="mt-2 text-[34px] font-black text-white" dir="ltr">{raceQ.text} = ؟</p>
                <div className="flex justify-center gap-2 mt-3">
                  <input dir="ltr" inputMode="numeric" value={raceInput} autoFocus={raceOn} onChange={(e) => setRaceInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') checkRace() }} placeholder="جوابك…" className="w-36 rounded-xl border border-white/[0.12] bg-white/[0.04] px-3 py-2 text-center text-[16px] font-bold text-white outline-none" />
                  <button type="button" className={primaryBtn} onClick={checkRace}>تحقق</button>
                </div>
                {raceMsg && <p className={`mt-2 text-[12px] font-bold ${raceMsg.startsWith('صح') ? 'text-emerald-300' : 'text-rose-300'}`}>{raceMsg}</p>}
              </div>
            )}
            {!raceOn && (
              <button type="button" className={`${primaryBtn} mt-3`} onClick={() => { setRaceScore(0); setRaceStreak(0); setRaceLeft(60); setRaceOn(true); newRaceQ() }}>ابدأ السباق (60 ثانية)</button>
            )}
          </Card>
        </div>
      )}

      {tool === 'compare' && (
        <div className="space-y-4">
          <Card icon="Layers" title="جدول مقارنة ذكي بين مفهومين">
            <div className="grid gap-2 sm:grid-cols-2">
              <input value={cmpA} onChange={(e) => setCmpA(e.target.value)} placeholder="المفهوم الأول…" className={fieldCls} />
              <input value={cmpB} onChange={(e) => setCmpB(e.target.value)} placeholder="المفهوم الثاني…" className={fieldCls} />
            </div>
            <button type="button" className={`${primaryBtn} mt-3`} disabled={!!busyLab || !cmpA.trim() || !cmpB.trim()} onClick={() => withBusy('يبني جدول المقارنة…', async () => {
              const out = await ask(`قارن بين «${cmpA}» و«${cmpB}» في جدول Markdown بصف أول هو وجه المقارنة (التعريف، المكونات، الأمثلة، الاستخدامات) وعمودان للمفهومين. أعد الجدول فقط.`, 'قارن بينهما الآن')
              setCmpOut(out); return out
            })}>ولّد الجدول</button>
            {cmpOut && <div className="mt-3 overflow-x-auto scroll-thin"><MarkdownTable text={cmpOut} /></div>}
          </Card>

          <Card icon="BookOpen" title="قاموس مصطلحات من نصك">
            <label className={labelCls} htmlFor="lab-gloss">الصق نص الدرس لاستخراج مصطلحاته</label>
            <textarea id="lab-gloss" value={glossaryText} onChange={(e) => setGlossaryText(e.target.value)} rows={4} placeholder="نص الدرس…" className={fieldCls} />
            <button type="button" className={`${primaryBtn} mt-3`} disabled={!!busyLab || glossaryText.trim().length < 40} onClick={() => withBusy('يستخرج المصطلحات…', async () => {
              const data = await askJson('أنت خبير مصطلحات. أعد JSON فقط {"terms":[{"term":"...","definition":"..."}]} بأهم مصطلحات النص مع تعريفات قصيرة واضحة.', `استخرج مصطلحات هذا النص:\n\n${glossaryText.slice(0, 10000)}`)
              setGlossary((data.terms || []).filter((t) => t.term)); return data
            })}>استخرج المصطلحات</button>
            {glossary.length > 0 && (
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {glossary.map((g, i) => (
                  <div key={i} className="rounded-xl border border-white/[0.08] bg-white/[0.025] p-3">
                    <p className="text-[12.5px] font-extrabold text-indigo-100">{g.term}</p>
                    <p className="text-[11.5px] leading-relaxed text-slate-300 mt-1">{g.definition}</p>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {tool === 'viz' && (
        <div className="space-y-4">
          <Card icon="Globe" title="خريطة جغرافية تفاعلية: انقر العاصمة المطلوبة">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-[12.5px] text-slate-200">النقاط: <b>{geoScore}</b> · المحاولات: {geoTried}</p>
              <span className="flex-1" />
              <label className="flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer"><input type="checkbox" checked={geoShowLabels} onChange={(e) => setGeoShowLabels(e.target.checked)} className="accent-indigo-400" /> إظهار الأسماء (وضع التعلم)</label>
              <button type="button" className={primaryBtn} onClick={() => setGeoTarget(GEO_DATA[Math.floor(Math.random() * GEO_DATA.length)][0])}>سؤال جديد</button>
            </div>
            {geoTarget && <p className="mt-2 text-[14px] font-extrabold text-white">أين تقع عاصمة: <span className="text-indigo-200">{geoTarget}</span>؟</p>}
            {geoMsg && <p className={`mt-1 text-[12px] font-bold ${geoMsg.startsWith('صح') ? 'text-emerald-300' : 'text-rose-300'}`}>{geoMsg}</p>}
            <div className="relative mt-3 h-64 rounded-2xl border border-white/[0.09] bg-[radial-gradient(ellipse_at_50%_40%,#13213d_0%,#0B101E_70%)] overflow-hidden">
              {GEO_DATA.map(([name, lat, lon]) => {
                const x = ((lon + 180) / 360) * 100
                const y = ((90 - lat) / 180) * 100
                const isTarget = geoTarget === name
                return (
                  <button
                    key={name}
                    type="button"
                    title={name}
                    aria-label={name}
                    onClick={() => {
                      if (!geoTarget) { setGeoMsg(`هذه ${name} — ابدأ سؤالًا جديدًا للاختبار`); return }
                      setGeoTried((v) => v + 1)
                      if (isTarget) { setGeoScore((v) => v + 1); setGeoMsg(`صح! ${name} هي فعلًا هذه النقطة`); setGeoTarget(null) }
                      else setGeoMsg(`هذه ${name} — حاول مجددًا`)
                    }}
                    className="absolute -translate-x-1/2 -translate-y-1/2 group"
                    style={{ left: `${x}%`, top: `${y}%` }}
                  >
                    <span className={`block h-2.5 w-2.5 rounded-full border ${isTarget && geoShowLabels ? 'bg-emerald-300 border-emerald-100' : 'bg-sky-300/80 border-sky-100/70 group-hover:bg-amber-300'}`} />
                    {geoShowLabels && <span className="absolute left-1/2 top-2.5 -translate-x-1/2 whitespace-nowrap text-[8.5px] text-slate-200">{name}</span>}
                  </button>
                )
              })}
            </div>
            <p className="text-[10.5px] text-slate-500 mt-1.5">خريطة تدريبية مبسطة بنقاط العواصم على شبكة خطوط الطول والعرض — فعّل «إظهار الأسماء» للتعلم أولًا.</p>
          </Card>

          <Card icon="History" title="خط زمني تفاعلي للأحداث">
            <div className="flex flex-wrap gap-2">
              <input value={tlTopic} onChange={(e) => setTlTopic(e.target.value)} placeholder="موضوع الخط الزمني… (مثل: تاريخ الدولة الأموية)" className={`${fieldCls} flex-1 min-w-[200px]`} />
              <button type="button" className={primaryBtn} disabled={!!busyLab} onClick={() => withBusy('يبني الخط الزمني…', async () => {
                const data = await askJson('أنت مؤرخ. أعد JSON فقط {"events":[{"year":1969,"label":"...","desc":"..."}]} أحداثًا مرتبة زمنيًا مع سنة رقمية ووصف سطر واحد.', `ابنِ خطًا زمنيًا عن: ${tlTopic || initialTopic}`)
                const evs = (data.events || []).filter((e) => Number.isFinite(Number(e.year))).sort((a, b) => Number(a.year) - Number(b.year))
                setTlEvents(evs)
                if (evs.length) setTlMinYear(Number(evs[0].year))
                return data
              })}>ولّد الخط الزمني</button>
            </div>
            {tlEvents.length > 0 && (
              <>
                <div className="flex items-center gap-2 mt-3">
                  <span className="text-[11px] text-slate-400">من سنة</span>
                  <input type="range" min={Number(tlEvents[0].year)} max={Number(tlEvents[tlEvents.length - 1].year)} value={tlMinYear} onChange={(e) => setTlMinYear(Number(e.target.value))} className="flex-1 accent-indigo-400" />
                  <b className="text-[12px] text-indigo-200" dir="ltr">{tlMinYear}</b>
                </div>
                <div className="mt-3 relative ps-5">
                  <span className="absolute right-[5px] top-1 bottom-1 w-px bg-white/[0.12]" />
                  {tlEvents.filter((e) => Number(e.year) >= tlMinYear).map((e, i) => (
                    <button key={i} type="button" onClick={() => setTlSel(e)} className="relative block w-full text-right py-1.5 group">
                      <span className="absolute -right-5 top-2.5 h-2.5 w-2.5 rounded-full bg-indigo-400 border border-indigo-100/50" />
                      <span className="text-[12px] font-extrabold text-white" dir="ltr">{e.year}</span>{' '}
                      <span className="text-[12px] text-slate-200 group-hover:text-indigo-100">{e.label}</span>
                    </button>
                  ))}
                </div>
                {tlSel && <p className="mt-2 rounded-xl border border-indigo-400/25 bg-indigo-500/[0.07] px-3 py-2.5 text-[12.5px] leading-relaxed text-indigo-50"><b dir="ltr">{tlSel.year}</b> — {tlSel.desc || tlSel.label}</p>}
              </>
            )}
          </Card>

          <Card icon="Brain" title="خريطة مفاهيم قابلة للسحب">
            <div
              className="relative h-64 rounded-2xl border border-white/[0.09] bg-black/20 overflow-hidden touch-none"
              onPointerMove={(e) => {
                const drag = dragRef.current
                if (!drag) return
                const r = e.currentTarget.getBoundingClientRect()
                const x = Math.max(8, Math.min(92, ((e.clientX - r.left) / r.width) * 100))
                const y = Math.max(10, Math.min(88, ((e.clientY - r.top) / r.height) * 100))
                setMapNodes((prev) => prev.map((n) => (n.id === drag.id ? { ...n, x, y } : n)))
              }}
              onPointerUp={() => { dragRef.current = null }}
            >
              <svg className="absolute inset-0 h-full w-full" viewBox="0 0 100 64" preserveAspectRatio="none">
                {mapNodes.slice(1).map((n) => <line key={n.id} x1={mapNodes[0].x} y1={mapNodes[0].y * 0.64} x2={n.x} y2={n.y * 0.64} stroke="rgba(129,140,248,.4)" strokeWidth="0.4" />)}
              </svg>
              {mapNodes.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onPointerDown={(e) => { dragRef.current = { id: n.id }; e.currentTarget.setPointerCapture?.(e.pointerId) }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 cursor-grab active:cursor-grabbing rounded-xl border border-indigo-300/30 bg-indigo-500/15 px-2.5 py-1.5 text-[10.5px] font-bold text-indigo-50 shadow-lg whitespace-nowrap"
                  style={{ left: `${n.x}%`, top: `${n.y}%` }}
                >
                  {n.label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-2 mt-3">
              <input value={newNodeLabel} onChange={(e) => setNewNodeLabel(e.target.value)} placeholder="عقدة مرتبطة جديدة…" className={`${fieldCls} flex-1 min-w-[180px]`} />
              <button type="button" className={ghostBtn} onClick={() => {
                if (!newNodeLabel.trim()) return
                setMapNodes((prev) => [...prev, { id: Date.now(), label: newNodeLabel.trim(), x: 20 + Math.random() * 60, y: 18 + Math.random() * 55 }])
                setNewNodeLabel('')
              }}>إضافة عقدة</button>
              <button type="button" className={ghostBtn} disabled={!!busyLab} onClick={() => withBusy('يولّد خريطة المفاهيم…', async () => {
                const data = await askJson('أنت مصمم خرائط مفاهيم. أعد JSON فقط {"center":"...","nodes":["...","..."]} عقدًا مرتبطة بالمفهوم المركزي.', `ابنِ خريطة مفاهيم حول: ${initialTopic || 'التمثيل الضوئي'}`)
                const center = String(data.center || initialTopic || 'المفهوم')
                const nodes = [
                  { id: 1, label: center, x: 50, y: 45 },
                  ...(data.nodes || []).filter(Boolean).slice(0, 8).map((label, i) => {
                    const ang = (Math.PI * 2 * i) / Math.max(1, Math.min(8, (data.nodes || []).length || 1))
                    return { id: i + 2, label: String(label), x: Math.max(10, Math.min(90, 50 + 36 * Math.cos(ang))), y: Math.max(14, Math.min(84, 45 + 34 * Math.sin(ang))) }
                  }),
                ]
                setMapNodes(nodes); return data
              })}>ولّد من النموذج</button>
            </div>
            <p className="text-[10.5px] text-slate-500 mt-1.5">اسحب أي عقدة لترتيب الخريطة. العقدة الأولى هي المركز وكل الباقي مرتبط بها.</p>
          </Card>
        </div>
      )}

      {tool === 'dictation' && (
        <div className="space-y-4">
          <Card icon="Volume2" title="تدريب إملاء عربي">
            <p className="rounded-xl border border-white/[0.08] bg-black/20 px-3 py-2.5 text-[14px] font-bold text-white">{dictSentence}</p>
            <div className="flex flex-wrap gap-2 mt-3">
              <button type="button" className={ghostBtn} onClick={() => speakText(dictSentence, { rate: 0.85 })}><Icon name="Volume2" size={13} /> استمع للإملاء</button>
              <button type="button" className={ghostBtn} onClick={() => speakText(dictSentence, { rate: 0.6 })}>استمع ببطء</button>
            </div>
            <input value={dictInput} onChange={(e) => setDictInput(e.target.value)} placeholder="اكتب ما سمعته…" className={`${fieldCls} mt-3`} />
            <button type="button" className={`${primaryBtn} mt-3`} onClick={() => setDictResult(dictationDiff(dictSentence, dictInput))}>قارن إجابتي</button>
            {dictResult && (
              <div className="mt-3">
                <p className="text-[12.5px] font-bold text-slate-100">نتيجتك: {dictResult.percent}% ({dictResult.correct}/{dictResult.total} كلمات صحيحة)</p>
                <p className="mt-2 flex flex-wrap gap-1.5">
                  {dictResult.words.map((w, i) => (
                    <span key={i} className={`rounded-lg px-2 py-1 text-[12px] font-bold border ${w.status === 'ok' ? 'border-emerald-400/35 bg-emerald-400/10 text-emerald-100' : w.status === 'missing' ? 'border-slate-400/30 bg-white/[0.04] text-slate-400 line-through' : w.status === 'extra' ? 'border-amber-400/35 bg-amber-400/10 text-amber-100' : 'border-rose-400/40 bg-rose-500/10 text-rose-100'}`} title={w.typed ? `كتبتَ: ${w.typed}` : ''}>{w.word}</span>
                  ))}
                </p>
              </div>
            )}
          </Card>

          <Card icon="Mic" title="تسميع وحفظ بتصحيح صوتي">
            <label className={labelCls} htmlFor="lab-rec">النص المراد تسميعه</label>
            <textarea id="lab-rec" value={recTarget} onChange={(e) => setRecTarget(e.target.value)} rows={2} className={fieldCls} />
            <p className={`mt-3 rounded-xl border border-white/[0.08] bg-black/20 px-3 py-2.5 text-[14px] leading-7 text-slate-100 ${recHidden ? 'blur-sm select-none' : ''}`}>{recTarget}</p>
            <div className="flex flex-wrap gap-2 mt-3">
              <button type="button" className={ghostBtn} onClick={() => setRecHidden((v) => !v)}>{recHidden ? 'إظهار النص' : 'إخفاء النص (من الذاكرة)'}</button>
              <button type="button" className={primaryBtn} onClick={() => startRecognition((t) => setRecTranscript((prev) => `${prev} ${t}`.trim()))}><Icon name="Mic" size={13} /> ابدأ التسميع الصوتي</button>
              {recTranscript && <button type="button" className={ghostBtn} onClick={() => setRecTranscript('')}>مسح</button>}
            </div>
            {recTranscript && (
              <div className="mt-3 rounded-xl border border-white/[0.08] bg-black/20 p-3">
                <p className="text-[12px] leading-relaxed text-slate-200"><b className="text-indigo-200">سُمِع:</b> {recTranscript}</p>
                <p className="mt-1.5 text-[12px] font-bold text-emerald-200">تطابق الكلمات: {dictationDiff(recTarget, recTranscript).percent}%</p>
                <p className="text-[10.5px] text-slate-500 mt-1">المقارنة تقريبية بالكلمات بعد تطبيع الهمزات والتاء المربوطة — راجع الأخطاء المظللة في أداة الإملاء بالأعلى.</p>
              </div>
            )}
          </Card>
        </div>
      )}

      {tool === 'voice' && (
        <div className="space-y-4">
          <Card icon="Mic" title="صوت المعلم: اختر الصوت واقرأ أي درس">
            <label className={labelCls} htmlFor="lab-voice">الصوت</label>
            <select id="lab-voice" value={teacherVoiceURI} onChange={(e) => setTeacherVoiceURI(e.target.value)} className={fieldCls}>
              <option value="">افتراضي (حسب اللغة)</option>
              {voices.map((v) => <option key={v.voiceURI} value={v.voiceURI}>{v.name} — {v.lang}</option>)}
            </select>
            <label className={`${labelCls} mt-3`} htmlFor="lab-teacher-text">نص القراءة</label>
            <textarea id="lab-teacher-text" value={teacherText} onChange={(e) => setTeacherText(e.target.value)} rows={4} placeholder="الصق شرح الدرس هنا…" className={fieldCls} />
            <div className="flex flex-wrap items-center gap-2 mt-3">
              <label className="text-[11px] text-slate-300">السرعة {teacherRate.toFixed(2)}</label>
              <input type="range" min="0.6" max="1.6" step="0.1" value={teacherRate} onChange={(e) => setTeacherRate(Number(e.target.value))} className="w-36 accent-indigo-400" />
              <button type="button" className={primaryBtn} onClick={() => speakText(teacherText, { voiceURI: teacherVoiceURI, rate: teacherRate })}>تشغيل القراءة</button>
              <button type="button" className={ghostBtn} onClick={() => stopSpeak()}>إيقاف</button>
            </div>
            {!voices.length && <p className="text-[11px] text-slate-500 mt-2">لم يرجع المتصفح أصواتًا بعد — جرّب التشغيل وسيُستخدم الصوت الافتراضي للغة.</p>}
          </Card>

          <Card icon="Languages" title="ترجمة درس مع نطق">
            <label className={labelCls} htmlFor="lab-translate">النص المراد ترجمته</label>
            <textarea id="lab-translate" value={translateText} onChange={(e) => setTranslateText(e.target.value)} rows={4} placeholder="الصق فقرة من الدرس…" className={fieldCls} />
            <div className="flex flex-wrap items-center gap-2 mt-3">
              <select value={translateLang} onChange={(e) => setTranslateLang(e.target.value)} className="rounded-xl border border-white/[0.09] bg-white/[0.03] px-3 py-2 text-[12px] text-slate-100 outline-none" aria-label="لغة الترجمة">
                <option value="en">الإنجليزية</option><option value="fr">الفرنسية</option><option value="tr">التركية</option><option value="es">الإسبانية</option>
              </select>
              <button type="button" className={primaryBtn} disabled={!!busyLab || translateText.trim().length < 10} onClick={() => withBusy('يترجم الدرس…', async () => {
                const langNames = { en: 'الإنجليزية', fr: 'الفرنسية', tr: 'التركية', es: 'الإسبانية' }
                const out = await ask(`ترجم النص التالي إلى ${langNames[translateLang]} حصرًا دون أي شرح إضافي.`, translateText)
                setTranslated(out); return out
              })}>ترجم الآن</button>
              {translated && <button type="button" className={ghostBtn} onClick={() => speakText(translated, { lang: translateLang === 'en' ? 'en-US' : translateLang === 'fr' ? 'fr-FR' : translateLang === 'tr' ? 'tr-TR' : 'es-ES' })}>اسمع النطق</button>}
            </div>
            {translated && <div className="mt-3 rounded-xl border border-white/[0.08] bg-black/20 p-3"><Markdown text={translated} /></div>}
          </Card>
        </div>
      )}

      {tool === 'imagework' && (
        <Card icon="Image" title="من صورة: أسئلة من صفحة كتاب أو تصحيح إجابتك المكتوبة">
          <div className="flex flex-wrap gap-2 mb-3">
            {[['questions', 'أسئلة من الصورة'], ['correct', 'صحّح إجابتي في الصورة']].map(([id, label]) => (
              <button key={id} type="button" onClick={() => setImgMode(id)} className={`rounded-full px-3 py-2 text-[11px] font-bold border transition ${imgMode === id ? 'border-emerald-400/50 bg-emerald-400/15 text-emerald-100' : 'border-white/[0.09] text-slate-400 hover:text-white'}`}>{label}</button>
            ))}
          </div>
          <input
            type="file"
            accept="image/*"
            aria-label="اختر صورة صفحة الكتاب أو ورقة الإجابة"
            className="block w-full text-[11.5px] text-slate-300 file:me-2 file:rounded-lg file:border-0 file:bg-indigo-500/20 file:px-3 file:py-2 file:text-[11.5px] file:font-bold file:text-indigo-100"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (!f) return
              onFileToB64(f, setImgFileB64)
            }}
          />
          {imgFileB64 && <img src={`data:image/png;base64,${imgFileB64}`} alt="الصورة المرفوعة" className="mt-3 max-h-56 rounded-xl border border-white/10" />}
          <button type="button" className={`${primaryBtn} mt-3`} disabled={!!busyLab || !imgFileB64} onClick={() => withBusy('يحلّل الصورة…', async () => {
            const prompt = imgMode === 'questions'
              ? 'اقرأ محتوى هذه الصفحة ثم ولّد 5 أسئلة اختيار من متعدد مع الإجابة والتفسير لكل سؤال.'
              : 'صحّح الإجابة المكتوبة في هذه الصورة: حدّد الصحيح والخطأ سطرًا بسطر، ثم اعرض الصواب الكامل، واختم بدرجة تقريبية من 10 وتعليق مشجع.'
            if (!askVision) throw new Error('تحليل الصور غير متاح حاليًا في هذه الصفحة')
            const out = await askVision(prompt, imgFileB64)
            setImgOut(out); return out
          })}>{imgMode === 'questions' ? 'ولّد أسئلة من الصورة' : 'صحّح إجابتي'}</button>
          <p className="text-[10.5px] text-slate-500 mt-2">تحليل الصور يعمل بنموذج رؤية محلي (Ollama) — عند الوضع السحابي سيخبرك بوضوح أن الرؤية غير مفعّلة عبر البوابة الحالية.</p>
          {imgOut && <div className="mt-3 rounded-xl border border-white/[0.08] bg-black/20 p-3"><Markdown text={imgOut} /></div>}
        </Card>
      )}

      {tool === 'prints' && (
        <div className="space-y-4">
          <Card icon="FileText" title="ورقة ملخص صفحة واحدة للطباعة">
            <div className="flex flex-wrap gap-2">
              <input value={cheatTopic} onChange={(e) => setCheatTopic(e.target.value)} placeholder="موضوع الملخص…" className={`${fieldCls} flex-1 min-w-[200px]`} />
              <button type="button" className={primaryBtn} disabled={!!busyLab} onClick={() => withBusy('يلخّص في صفحة واحدة…', async () => {
                const out = await ask('لخّص الموضوع التالي في ورقة واحدة مركزة: عناوين قصيرة ونقاط مكثفة وقوانين وصيغ مهمة فقط، بصيغة Markdown جاهزة للطباعة دون مقدمات.', cheatTopic || initialTopic)
                setCheatOut(out); return out
              })}>ولّد الملخص</button>
              {cheatOut && (
                <button type="button" className={ghostBtn} onClick={async () => {
                  const html = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>${esc(cheatTopic || 'ملخص')}</title><style>body{font-family:sans-serif;max-width:780px;margin:24px auto;line-height:1.9;color:#111}h1{font-size:20px}pre{white-space:pre-wrap;font-family:inherit}</style></head><body><h1>${esc(cheatTopic || 'ملخص درس')}</h1><pre>${esc(cheatOut)}</pre></body></html>`
                  await saveTextFile(html, `ملخص-${(cheatTopic || 'درس').slice(0, 30)}.html`, 'text/html;charset=utf-8')
                  pushToast('نُزّلت ورقة الملخص جاهزة للطباعة', 'ok')
                }}>تنزيل للطباعة</button>
              )}
            </div>
            {cheatOut && <div className="mt-3 rounded-xl border border-white/[0.08] bg-black/20 p-3 max-h-96 overflow-y-auto scroll-thin"><Markdown text={cheatOut} /></div>}
          </Card>

          <Card icon="Award" title="شهادة إتمام قابلة للتنزيل">
            <div className="grid gap-2 sm:grid-cols-2">
              <input value={certName} onChange={(e) => setCertName(e.target.value)} placeholder="اسم الطالب…" className={fieldCls} />
              <input value={certCourse} onChange={(e) => setCertCourse(e.target.value)} placeholder="اسم الدورة أو الوحدة…" className={fieldCls} />
            </div>
            <button type="button" className={`${primaryBtn} mt-3`} onClick={downloadCert}>إصدار الشهادة كصورة PNG</button>
          </Card>

          <Card icon="FileText" title="تقرير تقدم أسبوعي (جاهز للمشاركة)">
            <p className="text-[12px] text-slate-400 leading-relaxed">يجمع نشاطك في هذا المختبر: مراجعات متباعدة، اختبارات، جلسات تركيز، ودقة المواضيع — بتنسيق جاهز للإرسال لولي الأمر أو المعلم.</p>
            <button type="button" className={`${primaryBtn} mt-3`} onClick={async () => {
              const weak = radar.slice(0, 3).map((r) => `${r.topic} (${r.accuracy}%)`).join('، ') || 'لا بيانات كافية بعد'
              const txt = `# تقرير تقدم — ${new Date().toLocaleDateString('ar-EG-u-nu-latn')}\n\n- نقاط الخبرة: ${xp} (المستوى ${level})\n- بطاقات المراجعة المتباعدة: ${stats.reviews || 0} مراجعة · المستحق الآن: ${dueCount}\n- اختبارات منجزة: ${stats.quizzes || 0} (منها كاملة العلامة: ${stats.perfectQuizzes || 0})\n- جلسات تركيز مكتملة: ${stats.pomo || 0}\n- خطط مذاكرة أُنشئت: ${stats.plans || 0} · شهادات: ${stats.certs || 0}\n- تقدم المنهج: ${topicsPct}% (${topicsDone}/${topicsProg.length} وحدة)\n- أضعف المواضيع حاليًا: ${weak}\n`
              await saveTextFile(txt, `تقرير-تقدم-${new Date().toISOString().slice(0, 10)}.md`, 'text/markdown;charset=utf-8')
              pushToast('نُزّل تقرير التقدم', 'ok')
            }}>تنزيل التقرير</button>
          </Card>
        </div>
      )}

      {tool === 'sharepack' && (
        <div className="space-y-4">
          <Card icon="Share2" title="مشاركة مجموعة أسئلة كرابط وكود">
            <p className="text-[12px] text-slate-400 leading-relaxed">ولّد اختبارًا في «مختبر الاختبارات» أولًا، ثم أنشئ كود مشاركة يفتح الأسئلة عند أي شخص — واعرضه كبطاقة QR لتصحيح ذاتي سريع.</p>
            <button type="button" className={primaryBtn} disabled={!lastQuizRef.current?.questions?.length} onClick={async () => {
              const code = await encodeSharePayload({ kind: 'edu-set', title: lastQuizRef.current.title, questions: lastQuizRef.current.questions })
              setShareCode(code)
              try { await navigator.clipboard.writeText(code); pushToast('نُسخ كود المشاركة', 'ok') } catch { pushToast('ظهر الكود — انسخه يدويًا', 'info') }
            }}>إنشاء كود المشاركة من آخر اختبار</button>
            {!lastQuizRef.current?.questions?.length && <p className="text-[10.5px] text-slate-500 mt-2">لا اختبار مولّدًا بعد في هذه الجلسة.</p>}
            {shareCode && (
              <div className="mt-3 flex flex-wrap gap-4 items-start">
                <textarea readOnly value={shareCode} rows={4} className={`${fieldCls} flex-1 min-w-[220px] text-[10px]`} aria-label="كود مشاركة الأسئلة" />
                <div className="text-center">
                  <img src={`https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(shareCode)}`} alt="بطاقة QR لكود الأسئلة" className="rounded-xl border border-white/15 bg-white p-1.5" width="150" height="150" />
                  <p className="text-[9.5px] text-slate-500 mt-1">بطاقة QR (تُنشأ عبر خدمة خارجية)</p>
                </div>
              </div>
            )}
            <label className={`${labelCls} mt-4`} htmlFor="lab-import-code">استيراد مجموعة أسئلة بكود</label>
            <textarea id="lab-import-code" value={importCode} onChange={(e) => setImportCode(e.target.value)} rows={3} placeholder="الصق كود المشاركة هنا…" className={fieldCls} />
            <button type="button" className={`${ghostBtn} mt-2`} disabled={!importCode.trim()} onClick={async () => {
              try {
                const data = await decodeSharePayload(importCode.trim())
                if (data?.kind !== 'edu-set' || !Array.isArray(data.questions)) throw new Error('الكود ليس مجموعة أسئلة صالحة')
                setSharedSet(data); lastQuizRef.current = { title: data.title, questions: data.questions }; setGenQuestions(data.questions)
                pushToast('استُوردت مجموعة الأسئلة — جرّبها الآن', 'ok')
              } catch (e) { pushToast(`تعذّر فتح الكود: ${e?.message || 'كود غير صالح'}`, 'warn') }
            }}>فتح مجموعة الأسئلة</button>
            {sharedSet && (
              <div className="mt-3">
                <p className="text-[12px] font-bold text-slate-100 mb-2">المجموعة المستوردة: {sharedSet.title}</p>
                <LabQuiz questions={sharedSet.questions} onFinish={(score, total, results) => { bumpStats({ quizzes: (stats.quizzes || 0) + 1, perfectQuizzes: (stats.perfectQuizzes || 0) + (score === total ? 1 : 0) }, results) }} />
              </div>
            )}
          </Card>

          <Card icon="Download" title="حزمة الدرس الكاملة (ملف واحد)">
            <p className="text-[12px] text-slate-400 leading-relaxed">تجميع واحد: خطة المذاكرة إن وُجدت + بطاقات المراجعة المتباعدة + آخر اختبار مع مفتاح إجاباته — ملف Markdown واحد جاهز للطباعة أو المشاركة.</p>
            <button type="button" className={`${primaryBtn} mt-3`} onClick={async () => {
              const parts = [`# حزمة درس — ${genTopic || initialTopic || 'تدريب'}\n`]
              if (lastPlanRef.current) parts.push(`## خطة المذاكرة\n\n${lastPlanRef.current}\n`)
              if (deck.length) parts.push(`## بطاقات المراجعة (${deck.length})\n\n${deck.map((c, i) => `${i + 1}. **س:** ${c.front}\n   **ج:** ${c.back}`).join('\n')}\n`)
              const lq = lastQuizRef.current
              if (lq?.questions?.length) parts.push(`## اختبار (${lq.title})\n\n${lq.questions.map((q, i) => `${i + 1}. ${q.q}\n${(q.options || []).map((o, oi) => `   - ${o}`).join('\n')}\n   **الإجابة:** ${q.options?.[q.answerIndex] ?? ''}`).join('\n')}\n`)
              if (glossary.length) parts.push(`## قاموس المصطلحات\n\n${glossary.map((g) => `- **${g.term}**: ${g.definition}`).join('\n')}\n`)
              if (parts.length === 1) { pushToast('ولّد خطة أو بطاقات أو اختبارًا أولًا لتجميع الحزمة', 'warn'); return }
              await saveTextFile(parts.join('\n'), `حزمة-درس-${new Date().toISOString().slice(0, 10)}.md`, 'text/markdown;charset=utf-8')
              pushToast('نُزّلت حزمة الدرس الكاملة', 'ok')
            }}>تنزيل الحزمة الكاملة</button>
          </Card>
        </div>
      )}

      {tool === 'focus' && (
        <div className="space-y-4">
          <Card icon="Clock" title="وضع التركيز الصارم ومؤقت أقسام الامتحان">
            <p className="text-[12px] text-slate-400 leading-relaxed">وضع التركيز يخفي كل أدوات المختبر ويبقي مؤقتًا واحدًا فقط — أغلق كل شيء وركّز على مادتك حتى انتهاء الجلسة.</p>
            <div className="flex flex-wrap items-center gap-2 mt-3">
              {[15, 25, 50].map((m) => (
                <button key={m} type="button" onClick={() => { setFocusMin(m); setFocusLeft(m * 60); setFocusRunning(false) }} className={`rounded-full px-3.5 py-2 text-[11.5px] font-bold border transition ${focusMin === m ? 'border-emerald-400/50 bg-emerald-400/15 text-emerald-100' : 'border-white/[0.09] text-slate-400 hover:text-white'}`}>{m} دقيقة</button>
              ))}
              <button type="button" className={primaryBtn} onClick={() => { setFocusLeft(focusMin * 60); setFocusOn(true); setFocusRunning(true) }}>دخول وضع التركيز</button>
            </div>

            <div className="border-t border-white/[0.07] mt-5 pt-4">
              <p className="text-[12px] font-extrabold text-white mb-2">مؤقت أقسام الامتحان (إدارة الوقت)</p>
              <div className="space-y-1.5">
                {examSections.map((sec, i) => (
                  <div key={i} className={`flex items-center gap-2 rounded-xl border px-3 py-2 ${examIdx === i ? 'border-amber-400/40 bg-amber-400/[0.08]' : 'border-white/[0.07] bg-white/[0.02]'}`}>
                    <span className="flex-1 text-[12px] font-bold text-slate-100">{sec.name}</span>
                    <span className="text-[10.5px] text-slate-400" dir="ltr">{sec.minutes}m</span>
                    {examIdx === i && <span className="text-[12px] font-black text-amber-200" dir="ltr">{Math.floor(examLeft / 60)}:{String(examLeft % 60).padStart(2, '0')}</span>}
                    <button type="button" aria-label="حذف القسم" className="text-slate-500 hover:text-rose-300 p-1" onClick={() => setExamSections(examSections.filter((_, xi) => xi !== i))}><Icon name="Trash2" size={13} /></button>
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap gap-2 mt-2">
                <button type="button" className={ghostBtn} onClick={() => setExamSections([...examSections, { name: `القسم ${examSections.length + 1}`, minutes: 10 }])}>+ قسم</button>
                <button type="button" className={primaryBtn} onClick={() => { if (!examSections.length) return; setExamIdx(0); setExamLeft(examSections[0].minutes * 60) }}>بدء الأقسام</button>
                {examIdx >= 0 && <button type="button" className={ghostBtn} onClick={() => { setExamIdx(-1); setExamLeft(0) }}>إيقاف</button>}
              </div>
              {examIdx >= examSections.length && examSections.length > 0 && <p className="mt-2 text-[12px] font-bold text-emerald-200">اكتملت كل أقسام الامتحان التجريبي بنجاح.</p>}
            </div>
          </Card>
        </div>
      )}

      {tool === 'dictation' && null}
    </div>
  )
}

function drawPlot(canvas, expr, x0) {
  if (!canvas) return
  const g = canvas.getContext('2d')
  const W = canvas.width; const H = canvas.height
  g.fillStyle = '#0B101E'; g.fillRect(0, 0, W, H)
  g.strokeStyle = 'rgba(148,163,184,.25)'; g.lineWidth = 1
  for (let i = 0; i <= 20; i += 1) { g.beginPath(); g.moveTo((W / 20) * i, 0); g.lineTo((W / 20) * i, H); g.stroke() }
  for (let i = 0; i <= 10; i += 1) { g.beginPath(); g.moveTo(0, (H / 10) * i); g.lineTo(W, (H / 10) * i); g.stroke() }
  g.strokeStyle = 'rgba(226,232,240,.7)'
  g.beginPath(); g.moveTo(W / 2, 0); g.lineTo(W / 2, H); g.stroke()
  g.beginPath(); g.moveTo(0, H / 2); g.lineTo(W, H / 2); g.stroke()
  let fn
  try {
    const cleaned = String(expr || '').replace(/\^/g, '**')
    if (/[^0-9x\.\+\-\*\/\(\)\s\%a-zA-Z]/.test(cleaned)) return
    fn = new Function('x', 'Math', `"use strict"; return (${cleaned || '0'})`) // eslint-disable-line no-new-func
  } catch { return }
  const evalAt = (x) => { try { const v = fn(x, Math); return Number.isFinite(v) ? v : null } catch { return null } }
  const samples = []
  for (let px = 0; px <= W; px += 4) {
    const x = ((px / W) * 24) - 12
    const y = evalAt(x)
    if (y != null && Math.abs(y) < 1e4) samples.push([px, y])
  }
  if (!samples.length) return
  const ys = samples.map((s) => s[1])
  const yMin = Math.min(...ys, -2); const yMax = Math.max(...ys, 2)
  const Y = (y) => H - ((y - yMin) / (yMax - yMin)) * H
  g.strokeStyle = '#818cf8'; g.lineWidth = 2.5; g.beginPath()
  samples.forEach(([px, y], i) => { if (i === 0) g.moveTo(px, Y(y)); else g.lineTo(px, Y(y)) })
  g.stroke()
  const x0n = Number(x0)
  if (Number.isFinite(x0n)) {
    const y0 = evalAt(x0n)
    const slope = (evalAt(x0n + 1e-4) - evalAt(x0n - 1e-4)) / 2e-4
    if (y0 != null && Number.isFinite(slope)) {
      const px0 = ((x0n + 12) / 24) * W
      g.strokeStyle = 'rgba(245,158,11,.9)'; g.lineWidth = 1.5; g.beginPath()
      const yAt = (x) => y0 + slope * (x - x0n)
      g.moveTo(Math.max(0, px0 - 90), Y(yAt((Math.max(0, px0 - 90) / W) * 24 - 12)))
      g.lineTo(Math.min(W, px0 + 90), Y(yAt((Math.min(W, px0 + 90) / W) * 24 - 12)))
      g.stroke()
      g.fillStyle = '#fbbf24'
      g.beginPath(); g.arc(px0, Y(y0), 4, 0, Math.PI * 2); g.fill()
    }
  }
}

function PlotCanvas({ expr, x0, runKey }) {
  const ref = useRef(null)
  useEffect(() => { drawPlot(ref.current, expr, x0) }, [expr, x0, runKey])
  return <canvas ref={ref} width={760} height={340} className="w-full rounded-xl border border-white/10 bg-[#0B101E] mt-3" />
}

function CrosswordGrid({ data, answers, setAnswers, checked }) {
  const minX = Math.min(...data.cells.map((c) => c.x), 0)
  const minY = Math.min(...data.cells.map((c) => c.y), 0)
  const w = Math.max(...data.cells.map((c) => c.x)) - minX + 1
  const h = Math.max(...data.cells.map((c) => c.y)) - minY + 1
  const map = new Map(data.cells.map((c) => [`${c.x},${c.y}`, c.ch]))
  return (
    <div className="inline-block" dir="ltr">
      {Array.from({ length: h }, (_, ry) => (
        <div key={ry} className="flex gap-1 mb-1">
          {Array.from({ length: w }, (_, rx) => {
            const x = rx + minX; const y = ry + minY
            const ch = map.get(`${x},${y}`)
            if (!ch) return <span key={rx} className="w-8 h-8 rounded-md bg-white/[0.03]" />
            const val = answers[`${x},${y}`] || ''
            const ok = checked && val.toUpperCase() === ch.toUpperCase()
            const bad = checked && val && val.toUpperCase() !== ch.toUpperCase()
            return (
              <input
                key={rx}
                value={val}
                maxLength={1}
                aria-label={`حرف في الصف ${ry + 1} العمود ${rx + 1}`}
                onChange={(e) => setAnswers((prev) => ({ ...prev, [`${x},${y}`]: e.target.value.slice(-1) }))}
                className={`w-8 h-8 rounded-md border text-center text-[14px] font-black outline-none ${ok ? 'border-emerald-400 bg-emerald-400/15 text-emerald-100' : bad ? 'border-rose-400 bg-rose-500/15 text-rose-100' : 'border-white/[0.14] bg-white/[0.04] text-white'}`}
              />
            )
          })}
        </div>
      ))}
    </div>
  )
}

function MarkdownTable({ text }) {
  const lines = String(text || '').split('\n').filter((l) => l.includes('|'))
  if (!lines.length) return <Markdown text={text} />
  const rows = lines.filter((l) => !/^\s*\|?[\s:|-]+\|?\s*$/.test(l)).map((l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim()))
  if (!rows.length) return <Markdown text={text} />
  return (
    <table className="w-full border-collapse rounded-xl overflow-hidden text-[12px]">
      <thead><tr>{rows[0].map((h, i) => <th key={i} className="bg-indigo-500/20 text-indigo-50 font-extrabold px-3 py-2 text-right border border-white/[0.08]">{h}</th>)}</tr></thead>
      <tbody>{rows.slice(1).map((r, ri) => <tr key={ri}>{r.map((c, ci) => <td key={ci} className="px-3 py-2 text-slate-200 border border-white/[0.07] bg-white/[0.02] leading-relaxed">{c}</td>)}</tr>)}</tbody>
    </table>
  )
}
